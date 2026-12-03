import { Auth, type AuthConfig } from "@auth/core";
import { CredentialsSignin } from "@auth/core/errors";
import Credentials from "@auth/core/providers/credentials";
import Google from "@auth/core/providers/google";
import { PrismaAdapter } from "@auth/prisma-adapter";
import type { PrismaClient } from "../generated/prisma/client";
import { z } from "zod";
import { readBoundedBody } from "../bounded-body";
import { getDatabase } from "../db";
import { authorizeDemo } from "./demo";
import { readAuthSettings, type AuthSettings } from "./settings";

const basePath = "/api/auth";
const maxAuthBodyBytes = 16 * 1024;
const sessionLifetimeSeconds = 8 * 60 * 60;
const ownerSessionSchema = z.object({ user: z.object({ id: z.uuid() }) });
const safeMethods = ["GET", "HEAD", "OPTIONS"];

export type OwnerResult = { ok: true; ownerId: string } | { ok: false; response: Response };

function privateError(status: number, code: string, message: string): Response {
  return Response.json({ code, message }, { status, headers: { "Cache-Control": "no-store" } });
}

function privateResponse(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store");
  return new Response(response.body, { headers, status: response.status, statusText: response.statusText });
}

function unavailable() {
  return privateError(503, "AUTH_UNAVAILABLE", "Authentication is unavailable.");
}

function invalidOrigin() {
  return privateError(403, "INVALID_ORIGIN", "This request must come from StateSync.");
}

export function createAuthBoundary(settings: AuthSettings, db: PrismaClient) {
  const { origin, secret, google, demoEnabled } = settings;
  const providers: AuthConfig["providers"] = [];
  // StateSync needs Google identity after sign-in, but no Google API access tokens.
  if (google) providers.push(Google({ ...google, account: () => ({}) }));
  if (demoEnabled) {
    providers.push(Credentials({
      id: "demo",
      name: "Demo",
      credentials: {
        identifier: { label: "Account identifier" },
        passcode: { label: "Passcode", type: "password" },
      },
      authorize: (credentials) => authorizeDemo(db, credentials),
    }));
  }

  const config: AuthConfig = {
    adapter: PrismaAdapter(db),
    basePath,
    pages: { signIn: "/sign-in", error: "/sign-in" },
    trustHost: true,
    secret,
    useSecureCookies: origin.startsWith("https:"),
    session: { strategy: "jwt", maxAge: sessionLifetimeSeconds },
    providers,
    callbacks: {
      signIn({ account, profile }) {
        return account?.provider !== "google" || profile?.email_verified === true;
      },
      session({ session, token }) {
        const expires = new Date(Number(token.signedInAt) + sessionLifetimeSeconds * 1000).toISOString();
        return { ...session, expires, user: { ...session.user, id: token.sub } };
      },
    },
    logger: {
      error(error) {
        // Auth.js attaches request and provider information to some errors.
        if (!(error instanceof CredentialsSignin)) console.error("StateSync authentication failed.");
      },
      warn() {},
    },
  };

  async function runAuth(request: Request): Promise<Response> {
    let identityStoreUnavailable = false;
    const response = await Auth(request, {
      ...config,
      callbacks: {
        ...config.callbacks,
        async jwt({ token, user }) {
          if (user) return { ...token, signedInAt: Date.now() };
          if (!token.sub || typeof token.signedInAt !== "number" ||
            Date.now() >= token.signedInAt + sessionLifetimeSeconds * 1000) return null;

          try {
            const identity = await db.user.findUnique({
              where: { id: token.sub },
              select: { kind: true, demoCredential: { select: { revokedAt: true } } },
            });
            if (!identity) return null;
            if (identity.kind === "DEMO" &&
              (!demoEnabled || !identity.demoCredential || identity.demoCredential.revokedAt !== null)) {
              return null;
            }
            return token;
          } catch {
            identityStoreUnavailable = true;
            return null;
          }
        },
      },
    });

    // A temporary lookup failure must not discard the browser's valid session cookie.
    return identityStoreUnavailable ? unavailable() : response;
  }

  async function handle(request: Request): Promise<Response> {
    if (!safeMethods.includes(request.method) && request.headers.get("Origin") !== origin) return invalidOrigin();

    const { pathname, search } = new URL(request.url);
    const canonicalUrl = new URL(origin);
    canonicalUrl.pathname = pathname;
    canonicalUrl.search = search;
    let body: Uint8Array<ArrayBuffer> | undefined;
    try {
      body = await readBoundedBody(request, maxAuthBodyBytes);
    } catch (error) {
      return error instanceof RangeError
        ? privateError(413, "REQUEST_TOO_LARGE", "The authentication request is too large.")
        : privateError(400, "INVALID_REQUEST", "The authentication request could not be read.");
    }

    return privateResponse(await runAuth(new Request(canonicalUrl, {
      method: request.method,
      headers: request.headers,
      body,
    })));
  }

  async function requireOwner(request: Request): Promise<OwnerResult> {
    if (!safeMethods.includes(request.method) && request.headers.get("Origin") !== origin) {
      return { ok: false, response: invalidOrigin() };
    }

    const headers = new Headers();
    const cookie = request.headers.get("Cookie");
    if (cookie) headers.set("Cookie", cookie);

    const session = await runAuth(new Request(`${origin}${basePath}/session`, { headers }));
    if (!session.ok) return { ok: false, response: unavailable() };

    const parsed = ownerSessionSchema.safeParse(await session.json());
    return parsed.success
      ? { ok: true, ownerId: parsed.data.user.id }
      : { ok: false, response: privateError(401, "UNAUTHENTICATED", "Sign in to continue.") };
  }

  return { handle, requireOwner };
}

function getAuthBoundary() {
  try {
    const settings = readAuthSettings(process.env);
    if (settings) return createAuthBoundary(settings, getDatabase());
  } catch {
    console.error("StateSync authentication configuration is invalid.");
  }
  return null;
}

export async function handleAuthRequest(request: Request): Promise<Response> {
  const auth = getAuthBoundary();
  return auth ? auth.handle(request) : unavailable();
}

export async function requireOwner(request: Request): Promise<OwnerResult> {
  const auth = getAuthBoundary();
  return auth ? auth.requireOwner(request) : { ok: false, response: unavailable() };
}