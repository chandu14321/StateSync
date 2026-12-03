import { randomBytes } from "node:crypto";
import { createAuthBoundary } from "@/server/auth";
import { provisionDemoAccount } from "@/server/auth/demo";
import { readAuthSettings } from "@/server/auth/settings";
import type { PrismaClient } from "@/server/generated/prisma/client";

export async function createDraftTestIdentity(db: PrismaClient) {
  const identifier = `drafts-${randomBytes(10).toString("hex")}`;
  const passcode = randomBytes(24).toString("hex");
  const { userId } = await provisionDemoAccount(db, identifier, passcode);
  return { userId, identifier, passcode };
}

export function createDraftTestAuth(db: PrismaClient, origin: string) {
  const auth = createAuthBoundary(readAuthSettings({
    APP_ORIGIN: origin, AUTH_SECRET: randomBytes(32).toString("hex"),
    STATESYNC_DEPLOYMENT: "judging", DEMO_AUTH_ENABLED: "true",
  })!, db);

  return {
    requireOwner: auth.requireOwner,

    async session({ identifier, passcode }: { identifier: string; passcode: string }) {
      const csrf = await auth.handle(new Request(`${origin}/api/auth/csrf`));
      const { csrfToken } = await csrf.json();
      const cookie = csrf.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
      const response = await auth.handle(new Request(`${origin}/api/auth/callback/demo`, {
        method: "POST",
        headers: { Origin: origin, Cookie: cookie },
        body: new URLSearchParams({ identifier, passcode, csrfToken, callbackUrl: origin }),
      }));
      const issued = response.headers.getSetCookie()
        .find((value) => value.startsWith("__Secure-authjs.session-token="))?.split(";", 1)[0];
      if (!issued) throw new Error("Synthetic Auth.js session was not issued.");
      return issued;
    },
  };
}