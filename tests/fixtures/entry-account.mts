import { randomBytes } from "node:crypto";
import { getTestDatabaseUrl } from "../../scripts/test-database";
import { createDatabase } from "../../src/server/db";
import { provisionDemoAccount } from "../../src/server/auth/demo";

const [operation, ownerId] = process.argv.slice(2);
if (operation !== "create" && (operation !== "remove" || !ownerId)) {
  throw new Error("Invalid entry account fixture operation.");
}

const origin = URL.parse(process.env.APP_ORIGIN ?? "");
if (process.env.STATESYNC_DEPLOYMENT !== "judging" || origin?.protocol !== "https:" ||
    !["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname)) {
  throw new Error("Entry account fixtures require a loopback HTTPS judging server.");
}

const db = createDatabase(getTestDatabaseUrl({ ...process.env, STATESYNC_DEPLOYMENT: "local" }));
try {
  if (operation === "create") {
    const identifier = `entry-${randomBytes(10).toString("hex")}`;
    const passcode = randomBytes(24).toString("hex");
    const { userId } = await provisionDemoAccount(db, identifier, passcode);
    process.stdout.write(JSON.stringify({ userId, identifier, passcode }));
  } else {
    await db.$transaction([
      db.demoSignInAttempt.deleteMany({ where: { bucket: ownerId } }),
      db.user.deleteMany({ where: { id: ownerId } }),
    ]);
  }
} finally {
  await db.$disconnect();
}
