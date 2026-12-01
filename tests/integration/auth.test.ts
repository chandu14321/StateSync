import { randomBytes } from "node:crypto";
import { encode } from "@auth/core/jwt";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { afterAll, describe, expect, it, vi } from "vitest";
import { getTestDatabaseUrl } from "../../scripts/test-database";
import { createAuthBoundary } from "@/server/auth";
import { DEMO_ATTEMPT_LIMIT, provisionDemoAccount, revokeDemoAccount } from "@/server/auth/demo";
import { readAuthSettings } from "@/server/auth/settings";
import { createDatabase } from "@/server/db";

const origin = "https://judging.statesync.test";
const testUrl = getTestDatabaseUrl(process.env);
const db = createDatabase(testUrl);
const baseEnv = { APP_ORIGIN: origin, AUTH_SECRET: randomBytes(32).toString("hex") };
const judge = createAuthBoundary(readAuthSettings({
  ...baseEnv, STATESYNC_DEPLOYMENT: "judging", DEMO_AUTH_ENABLED: "true",
})!, db);
const createdUsers: string[] = [];

type Boundary = ReturnType<typeof createAuthBoundary>;

function makeRequest(path: string, options?: RequestInit) {
  return new Request(`${origin}${path}`, options);
}

function cookies(response: Response): string[] {
  return response.headers.getSetCookie().map((cookie) => cookie.split(";", 1)[0]);
}

function sessionCookie(response: Response): string {
  return cookies(response).find((cookie) => cookie.startsWith("__Secure-authjs.session-token=")) ?? "";
}

async function postWithCsrf(boundary: Boundary, action: string, fields: Record<string, string>, cookie = "") {
  const csrf = await boundary.handle(makeRequest("/api/auth/csrf", { headers: { Cookie: cookie } }));
  expect(csrf.ok).toBe(true);
  const { csrfToken } = await csrf.json();
  return boundary.handle(makeRequest(`/api/auth/${action}`, {
    method: "POST",
    headers: { Origin: origin, Cookie: [...cookies(csrf), cookie].filter(Boolean).join("; ") },
    body: new URLSearchParams({ csrfToken, callbackUrl: origin, ...fields }),
  }));
}

function demoSignIn(identifier: string, passcode: string, boundary = judge) {
  return postWithCsrf(boundary, "callback/demo", { identifier, passcode });
}

async function demoFixture() {
  const identifier = `fixture-${randomBytes(10).toString("hex")}`;
  const passcode = randomBytes(24).toString("hex");
  const { userId } = await provisionDemoAccount(db, identifier, passcode);
  createdUsers.push(userId);
  return { identifier, passcode, userId };
}

afterAll(async () => {
  try {
    await db.demoSignInAttempt.deleteMany({ where: { bucket: { in: createdUsers } } });
    await db.user.deleteMany({ where: { id: { in: createdUsers } } });
  } finally {
    await db.$disconnect();
  }
});

describe("T05 authentication on disposable PostgreSQL", () => {
  it("runs against the configured test database with the auth migration applied", async () => {
    const rows = await db.$queryRaw<{ database: string }[]>`SELECT current_database() AS database`;
    expect(rows[0]?.database).toBe(decodeURIComponent(new URL(testUrl).pathname.slice(1)));
    const migrations = await db.$queryRaw<{ migration_name: string }[]>`
      SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
    `;
    expect(migrations.map(({ migration_name }) => migration_name)).toContain("20261201000000_auth_identity");
  });

  it("derives owner from the authenticated session and denies unauthenticated work", async () => {
    const request = makeRequest("/api/drafts/future-item", {
      headers: { "X-Owner-Id": "anonymous", "X-Test-User": "ignored" },
    });
    const missing = await judge.requireOwner(request);
    expect(missing.ok).toBe(false);
    if (missing.ok) throw new Error("Unauthenticated request had an owner.");
    expect(missing.response.status).toBe(401);
    expect(missing.response.headers.get("Cache-Control")).toBe("no-store");

    const [first, second] = await Promise.all([demoFixture(), demoFixture()]);
    const signedIn = await demoSignIn(first.identifier, first.passcode);
    const cookie = sessionCookie(signedIn);
    expect(cookie).not.toBe("");
    const owned = await judge.requireOwner(makeRequest(`/api/drafts/${second.userId}`, {
      headers: { Cookie: cookie, "X-Owner-Id": second.userId },
    }));
    expect(owned).toEqual({ ok: true, ownerId: first.userId });
    expect(await judge.requireOwner(makeRequest("/api/drafts", {
      method: "POST", headers: { Cookie: cookie, Origin: origin },
    }))).toEqual({ ok: true, ownerId: first.userId });

    const crossOrigin = await judge.requireOwner(makeRequest("/api/drafts", {
      method: "POST", headers: { Cookie: cookie, Origin: "https://other.statesync.test" },
    }));
    expect(crossOrigin.ok).toBe(false);
    if (!crossOrigin.ok) expect(crossOrigin.response.status).toBe(403);
  });

  it("issues independent host-scoped sessions for the same judge and signs one out", async () => {
    const { identifier, passcode, userId } = await demoFixture();
    const [laptop, phone] = await Promise.all([demoSignIn(identifier, passcode), demoSignIn(identifier, passcode)]);
    const laptopCookie = sessionCookie(laptop);
    const phoneCookie = sessionCookie(phone);
    expect(laptopCookie).toBeTruthy();
    expect(phoneCookie).toBeTruthy();
    expect(laptopCookie).not.toBe(phoneCookie);

    for (const response of [laptop, phone]) {
      expect(response.status).toBe(302);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      const header = response.headers.getSetCookie().find((cookie) => cookie.startsWith("__Secure-authjs.session-token="));
      expect(header).toMatch(/; HttpOnly(?:;|$)/i);
      expect(header).toMatch(/; Secure(?:;|$)/i);
      expect(header).toMatch(/; SameSite=Lax(?:;|$)/i);
      expect(header).not.toMatch(/; Domain=/i);
    }
    for (const cookie of [laptopCookie, phoneCookie]) {
      const session = await judge.handle(makeRequest("/api/auth/session", { headers: { Cookie: cookie } }));
      expect(session.headers.get("Cache-Control")).toBe("no-store");
      expect(await session.json()).toMatchObject({ user: { id: userId } });
    }

    const signedOut = await postWithCsrf(judge, "signout", {}, laptopCookie);
    expect(signedOut.headers.getSetCookie().find((value) => value.startsWith("__Secure-authjs.session-token=")))
      .toMatch(/Max-Age=0/i);
    expect(await judge.requireOwner(makeRequest("/api/drafts", { headers: { Cookie: phoneCookie } })))
      .toEqual({ ok: true, ownerId: userId });
  });

  it("rejects wrong passcodes, unknown groups, revoked groups, and disabled providers", async () => {
    const { identifier, passcode, userId } = await demoFixture();
    const stored = await db.demoCredential.findUniqueOrThrow({ where: { identifier } });
    expect(stored.passcodeHash).toMatch(/^[a-f0-9]{32}:[a-f0-9]{128}$/);
    expect(stored.passcodeHash).not.toContain(passcode);
    for (const response of [
      await demoSignIn(identifier, randomBytes(24).toString("hex")),
      await demoSignIn(`unknown-${randomBytes(10).toString("hex")}`, passcode),
    ]) {
      expect(sessionCookie(response)).toBe("");
      expect(response.headers.get("Location")).toContain("CredentialsSignin");
    }
    const signedIn = await demoSignIn(identifier, passcode);
    const active = sessionCookie(signedIn);
    expect(active).toBeTruthy();

    const disabled = createAuthBoundary(readAuthSettings({
      ...baseEnv, STATESYNC_DEPLOYMENT: "judging", DEMO_AUTH_ENABLED: "false",
    })!, db);
    const providers = await disabled.handle(makeRequest("/api/auth/providers"));
    expect(await providers.json()).not.toHaveProperty("demo");
    expect(sessionCookie(await demoSignIn(identifier, passcode, disabled))).toBe("");
    expect((await disabled.requireOwner(makeRequest("/api/drafts", { headers: { Cookie: active } }))).ok).toBe(false);

    await revokeDemoAccount(db, identifier);
    expect(sessionCookie(await demoSignIn(identifier, passcode))).toBe("");
    expect((await judge.requireOwner(makeRequest("/api/drafts", { headers: { Cookie: active } }))).ok).toBe(false);
    expect(await db.user.findUnique({ where: { id: userId } })).not.toBeNull();
  });

  it("atomically limits concurrent attempts and accepts a valid sign-in after the window", async () => {
    const { identifier, passcode, userId } = await demoFixture();
    const wrong = randomBytes(24).toString("hex");
    await Promise.all(Array.from({ length: DEMO_ATTEMPT_LIMIT + 3 }, async () => {
      const response = await demoSignIn(identifier, wrong);
      expect(sessionCookie(response)).toBe("");
    }));
    expect((await db.demoSignInAttempt.findUniqueOrThrow({ where: { bucket: userId } })).attempts)
      .toBe(DEMO_ATTEMPT_LIMIT);
    expect(sessionCookie(await demoSignIn(identifier, passcode))).toBe("");

    await db.demoSignInAttempt.update({
      where: { bucket: userId }, data: { windowStart: new Date(Date.now() - 16 * 60_000) },
    });
    expect(sessionCookie(await demoSignIn(identifier, passcode))).toBeTruthy();
    expect((await db.demoSignInAttempt.findUniqueOrThrow({ where: { bucket: userId } })).attempts).toBe(1);
  });

  it("checks same-origin requests, CSRF, and request size", async () => {
    for (const headers of [new Headers(), new Headers({ Origin: "https://other.statesync.test" })]) {
      const forbidden = await judge.handle(makeRequest("/api/auth/signout", { method: "POST", headers }));
      expect(forbidden.status).toBe(403);
      expect(forbidden.headers.get("Cache-Control")).toBe("no-store");
    }
    const { identifier, passcode } = await demoFixture();
    const noCsrf = await judge.handle(makeRequest("/api/auth/callback/demo", {
      method: "POST", headers: { Origin: origin }, body: new URLSearchParams({ identifier, passcode }),
    }));
    expect(sessionCookie(noCsrf)).toBe("");
    expect(noCsrf.headers.get("Location")).toContain("MissingCSRF");

    const oversized = await judge.handle(makeRequest("/api/auth/callback/demo", {
      method: "POST", headers: { Origin: origin }, body: "x".repeat(16 * 1024 + 1),
    }));
    expect(oversized.status).toBe(413);
  });

  it("keeps the initial sign-in expiry when refreshing a session and denies an expired login", async () => {
    const { identifier, passcode, userId } = await demoFixture();
    const cookie = sessionCookie(await demoSignIn(identifier, passcode));
    expect(cookie).toBeTruthy();
    const first = await judge.handle(makeRequest("/api/auth/session", { headers: { Cookie: cookie } }));
    const firstSession = await first.json();
    const refreshed = await judge.handle(makeRequest("/api/auth/session", {
      headers: { Cookie: sessionCookie(first) },
    }));
    expect(await refreshed.json()).toMatchObject({ user: { id: userId }, expires: firstSession.expires });

    const cookieName = "__Secure-authjs.session-token";
    const expired = await encode({
      secret: baseEnv.AUTH_SECRET,
      salt: cookieName,
      token: { sub: userId, signedInAt: Date.now() - 8 * 60 * 60_000 - 60_000 },
    });
    const owner = await judge.requireOwner(makeRequest("/api/drafts", {
      headers: { Cookie: `${cookieName}=${expired}` },
    }));
    expect(owner.ok).toBe(false);
    if (!owner.ok) expect(owner.response.status).toBe(401);
  });

  it("fails closed during a transient identity lookup error without discarding the session", async () => {
    const { identifier, passcode, userId } = await demoFixture();
    const cookie = sessionCookie(await demoSignIn(identifier, passcode));
    expect(cookie).toBeTruthy();

    const lookup = vi.spyOn(db.user, "findUnique");
    lookup.mockRejectedValueOnce(new Error("Synthetic identity store failure."));
    try {
      const response = await judge.handle(makeRequest("/api/auth/session", { headers: { Cookie: cookie } }));
      expect(response.status).toBe(503);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(response.headers.getSetCookie()).toHaveLength(0);
      expect(await response.json()).toEqual({ code: "AUTH_UNAVAILABLE", message: "Authentication is unavailable." });

      lookup.mockRejectedValueOnce(new Error("Synthetic identity store failure."));
      const duringOutage = await judge.requireOwner(makeRequest("/api/drafts", { headers: { Cookie: cookie } }));
      expect(duringOutage.ok).toBe(false);
      if (!duringOutage.ok) expect(duringOutage.response.status).toBe(503);
    } finally {
      lookup.mockRestore();
    }
    expect(await judge.requireOwner(makeRequest("/api/drafts", { headers: { Cookie: cookie } })))
      .toEqual({ ok: true, ownerId: userId });
  });

  it("exposes only Google on the regular deployment and persists a regular provider identity", async () => {
    const settings = readAuthSettings({
      ...baseEnv,
      STATESYNC_DEPLOYMENT: "regular",
      AUTH_GOOGLE_ID: "synthetic-client",
      AUTH_GOOGLE_SECRET: randomBytes(16).toString("hex"),
    })!;
    const regular = createAuthBoundary(settings, db);
    const providers = await regular.handle(makeRequest("/api/auth/providers"));
    expect(await providers.json()).toEqual({ google: expect.objectContaining({
      id: "google", callbackUrl: `${origin}/api/auth/callback/google`,
    }) });

    const adapter = PrismaAdapter(db);
    const email = `${randomBytes(12).toString("hex")}@example.test`;
    const user = await adapter.createUser!({ id: randomBytes(8).toString("hex"), email, emailVerified: new Date() });
    createdUsers.push(user.id);
    await adapter.linkAccount!({
      userId: user.id, type: "oidc", provider: "google", providerAccountId: randomBytes(12).toString("hex"),
    });
    expect(await adapter.getUserByEmail!(email)).toMatchObject({ id: user.id });
    expect(await db.user.findUnique({ where: { id: user.id } })).toMatchObject({ kind: "REGULAR" });
    expect((await regular.requireOwner(makeRequest("/api/drafts", {
      headers: { "X-Test-User": user.id },
    }))).ok).toBe(false);
  });
});