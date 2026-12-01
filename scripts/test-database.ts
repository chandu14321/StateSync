type Environment = Readonly<Record<string, string | undefined>>;

function parseDatabase(url: string | undefined): URL {
  const parsed = url && URL.parse(url);
  if (!parsed || !["postgres:", "postgresql:"].includes(parsed.protocol) ||
    !parsed.hostname || parsed.pathname.length < 2) {
    throw new Error("Set DATABASE_URL and TEST_DATABASE_URL to distinct PostgreSQL databases.");
  }
  return parsed;
}

function databaseKey(url: URL): string {
  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
  return `${loopback ? "loopback" : hostname}:${url.port || "5432"}${decodeURIComponent(url.pathname)}`;
}

export function getTestDatabaseUrl(env: Environment): string {
  if (env.NODE_ENV === "production" || ["regular", "judging"].includes(env.STATESYNC_DEPLOYMENT ?? "")) {
    throw new Error("Test database commands are unavailable in deployed environments.");
  }
  const test = parseDatabase(env.TEST_DATABASE_URL);
  const local = parseDatabase(env.DATABASE_URL);
  if (databaseKey(local) === databaseKey(test)) {
    throw new Error("TEST_DATABASE_URL must identify a different PostgreSQL database.");
  }
  return test.toString();
}