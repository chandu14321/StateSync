import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { getTestDatabaseUrl } from "./test-database";

const env = process.env;

async function main() {
  const action = process.argv[2];
  if (action === "test-migrate") {
    const testUrl = getTestDatabaseUrl(env);
    const require = createRequire(import.meta.url);
    const cli = require.resolve("prisma/build/index.js");
    const run = spawnSync(process.execPath, [cli, "migrate", "deploy"], {
      env: { ...env, DATABASE_URL: testUrl },
      stdio: "inherit",
    });
    if (run.status !== 0) process.exitCode = run.status ?? 1;
    return;
  }

  if (action !== "test-seed" && action !== "provision" && action !== "revoke") {
    throw new Error("Unrecognized authentication database command.");
  }

  const { readAuthSettings } = await import("../src/server/auth/settings");
  const { createDatabase } = await import("../src/server/db");
  const { provisionDemoAccount, revokeDemoAccount } = await import("../src/server/auth/demo");
  const { normalizeIdentifier, verifyPasscode } = await import("../src/server/auth/passcode");
  const testSeed = action === "test-seed";
  if (!testSeed && !readAuthSettings(env)?.demoEnabled) {
    throw new Error("Demo account provisioning requires the dedicated judging deployment settings.");
  }
  const url = testSeed ? getTestDatabaseUrl(env) : env.DATABASE_URL;
  const identifier = normalizeIdentifier(env.DEMO_ACCOUNT_ID);
  if (!url || !identifier) throw new Error("Enter a database URL and demo account identifier.");

  const db = createDatabase(url);
  try {
    if (action === "revoke") {
      await revokeDemoAccount(db, identifier);
    } else {
      const passcode = env.DEMO_ACCOUNT_PASSCODE;
      if (!passcode) throw new Error("Supply the demo passcode via the process environment.");

      const existing = testSeed && await db.demoCredential.findUnique({ where: { identifier } });
      if (!existing) {
        await provisionDemoAccount(db, identifier, passcode);
      } else if (existing.revokedAt || !await verifyPasscode(passcode, existing.passcodeHash)) {
        throw new Error("A different fixture already uses that account identifier.");
      }
    }
    console.log("Authentication database command completed.");
  } finally {
    await db.$disconnect();
  }
}

main().catch(() => {
  console.error("Authentication database command failed. Check the documented inputs and database setup.");
  process.exitCode = 1;
});