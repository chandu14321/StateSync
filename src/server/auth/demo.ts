import type { PrismaClient } from "../generated/prisma/client";
import { hashPasscode, normalizeIdentifier, validPasscode, verifyPasscode } from "./passcode";

export const DEMO_ATTEMPT_LIMIT = 5;

export async function provisionDemoAccount(db: PrismaClient, rawIdentifier: string, passcode: string) {
  const identifier = normalizeIdentifier(rawIdentifier);
  if (!identifier) throw new Error("Demo account identifier is invalid.");
  const passcodeHash = await hashPasscode(passcode);

  return db.demoCredential.create({
    data: { identifier, passcodeHash, user: { create: { kind: "DEMO", name: "Demo account" } } },
    select: { userId: true },
  });
}

export async function revokeDemoAccount(db: PrismaClient, rawIdentifier: string) {
  const identifier = normalizeIdentifier(rawIdentifier);
  if (!identifier) throw new Error("Demo account identifier is invalid.");
  await db.demoCredential.updateMany({
    where: { identifier, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

async function reserveAttempt(db: PrismaClient, bucket: string): Promise<boolean> {
  const rows = await db.$queryRaw<{ attempts: number }[]>`
    INSERT INTO "DemoSignInAttempt" AS existing ("bucket", "attempts", "windowStart")
    VALUES (${bucket}, 1, CURRENT_TIMESTAMP)
    ON CONFLICT ("bucket") DO UPDATE SET
      "attempts" = CASE
        WHEN existing."windowStart" <= CURRENT_TIMESTAMP - INTERVAL '15 minutes' THEN 1
        ELSE existing."attempts" + 1
      END,
      "windowStart" = CASE
        WHEN existing."windowStart" <= CURRENT_TIMESTAMP - INTERVAL '15 minutes' THEN CURRENT_TIMESTAMP
        ELSE existing."windowStart"
      END
    WHERE existing."windowStart" <= CURRENT_TIMESTAMP - INTERVAL '15 minutes'
      OR existing."attempts" < ${DEMO_ATTEMPT_LIMIT}
    RETURNING "attempts"
  `;
  return rows.length === 1;
}

export async function authorizeDemo(db: PrismaClient, credentials: Record<string, unknown>) {
  const identifier = normalizeIdentifier(credentials.identifier);
  const passcode = credentials.passcode;
  if (!identifier) return null;

  const credential = await db.demoCredential.findUnique({
    where: { identifier },
    select: { userId: true, passcodeHash: true, revokedAt: true, user: { select: { name: true, kind: true } } },
  });
  const active = credential?.user.kind === "DEMO" && !credential.revokedAt ? credential : null;
  // Unknown identifiers share one bucket, so they cannot create unbounded rows.
  if (!await reserveAttempt(db, active?.userId ?? "unknown") || !validPasscode(passcode)) return null;
  const matches = await verifyPasscode(passcode, active?.passcodeHash);
  if (!active || !matches) return null;

  return { id: active.userId, name: active.user.name };
}