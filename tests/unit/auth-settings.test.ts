import { describe, expect, it } from "vitest";
import { getTestDatabaseUrl } from "../../scripts/test-database";
import { normalizeIdentifier, validPasscode } from "@/server/auth/passcode";
import { readAuthSettings } from "@/server/auth/settings";

const env = { APP_ORIGIN: "https://statesync.test", AUTH_SECRET: "s".repeat(32) };

describe("auth deployment configuration", () => {
  it("defaults production to regular auth and enables demo credentials only on an HTTPS judge deployment", () => {
    expect(readAuthSettings({ ...env, NODE_ENV: "production" })).toMatchObject({
      deployment: "regular", demoEnabled: false,
    });
    expect(readAuthSettings({
      ...env, NODE_ENV: "production", STATESYNC_DEPLOYMENT: "judging", DEMO_AUTH_ENABLED: "true",
      AUTH_GOOGLE_ID: "synthetic", AUTH_GOOGLE_SECRET: "synthetic",
    })).toMatchObject({ deployment: "judging", demoEnabled: true, google: undefined });
    expect(() => readAuthSettings({ ...env, NODE_ENV: "production", DEMO_AUTH_ENABLED: "true" })).toThrow();
    expect(() => readAuthSettings({
      ...env, STATESYNC_DEPLOYMENT: "judging", DEMO_AUTH_ENABLED: "true", APP_ORIGIN: "http://localhost:3000",
    })).toThrow();
    expect(() => readAuthSettings({ ...env, NODE_ENV: "production", STATESYNC_DEPLOYMENT: "test" })).toThrow();
    expect(() => readAuthSettings({ ...env, NODE_ENV: "production", STATESYNC_DEPLOYMENT: "local" })).toThrow();
  });

  it("accepts local loopback HTTP and rejects incomplete or malformed settings", () => {
    expect(readAuthSettings({})).toBeNull();
    expect(readAuthSettings({ ...env, APP_ORIGIN: "http://127.0.0.1:3440" })?.origin)
      .toBe("http://127.0.0.1:3440");
    for (const invalid of [
      { ...env, APP_ORIGIN: "https://statesync.test/" },
      { ...env, APP_ORIGIN: "http://statesync.test" },
      { ...env, AUTH_GOOGLE_ID: "unpaired" },
      { ...env, AUTH_SECRET: "short" },
    ]) expect(() => readAuthSettings(invalid)).toThrow();
  });

  it("refuses test commands on deployed modes or the local PostgreSQL database", () => {
    const local = "postgresql://local@127.0.0.1:55435/local";
    const test = "postgresql://tester@localhost:55435/disposable";
    const urls = { DATABASE_URL: local, TEST_DATABASE_URL: test };
    expect(getTestDatabaseUrl(urls)).toBe(test);
    expect(() => getTestDatabaseUrl({ ...urls, NODE_ENV: "production" })).toThrow();
    expect(() => getTestDatabaseUrl({ ...urls, STATESYNC_DEPLOYMENT: "judging" })).toThrow();
    expect(() => getTestDatabaseUrl({ ...urls, TEST_DATABASE_URL: "postgresql://tester@localhost:55435/local?schema=other" })).toThrow();
    expect(() => getTestDatabaseUrl({ ...urls, TEST_DATABASE_URL: "postgresql://tester@LOCALHOST.:55435/local" })).toThrow();
    expect(() => getTestDatabaseUrl({ DATABASE_URL: local })).toThrow();
  });
});

describe("demo input boundaries", () => {
  it("normalizes only ASCII identifiers", () => {
    expect(normalizeIdentifier("  Group-1  ")).toBe("group-1");
    expect(normalizeIdentifier("Key")).toBeNull();
  });

  it("enforces code-point and UTF-8 byte limits for passcodes", () => {
    expect(validPasscode("😀".repeat(6))).toBe(false);
    expect(validPasscode("😀".repeat(12))).toBe(true);
    expect(validPasscode("😀".repeat(32))).toBe(true);
    expect(validPasscode("😀".repeat(33))).toBe(false);
  });
});
