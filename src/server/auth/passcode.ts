import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const saltBytes = 16;
const keyBytes = 64;

// A fixed dummy digest gives unknown and revoked accounts the same KDF work.
const dummyDigest = `${"0".repeat(saltBytes * 2)}:${"0".repeat(keyBytes * 2)}`;

export function normalizeIdentifier(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 64) return null;
  const identifier = input.trim();
  return /^[A-Za-z0-9][A-Za-z0-9-]{2,47}$/.test(identifier) ? identifier.toLowerCase() : null;
}

export function validPasscode(input: unknown): input is string {
  return typeof input === "string" && input.length <= 128 &&
    Buffer.byteLength(input) <= 128 && [...input].length >= 12;
}

function derive(passcode: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(passcode, salt, keyBytes, (error, key) => error ? reject(error) : resolve(key));
  });
}

export async function hashPasscode(passcode: string): Promise<string> {
  if (!validPasscode(passcode)) throw new Error("Passcode length is invalid.");
  const salt = randomBytes(saltBytes);
  return `${salt.toString("hex")}:${(await derive(passcode, salt)).toString("hex")}`;
}

export async function verifyPasscode(passcode: string, storedHash?: string): Promise<boolean> {
  const validHash = storedHash !== undefined && /^[a-f0-9]{32}:[a-f0-9]{128}$/.test(storedHash);
  const [salt, key] = (validHash ? storedHash : dummyDigest).split(":");
  const actual = await derive(passcode, Buffer.from(salt, "hex"));
  return timingSafeEqual(actual, Buffer.from(key, "hex")) && validHash;
}