type Environment = Readonly<Record<string, string | undefined>>;

export type AuthSettings = {
  origin: string;
  secret: string;
  deployment: "local" | "regular" | "judging";
  google?: { clientId: string; clientSecret: string };
  demoEnabled: boolean;
};

export function readAuthSettings(env: Environment): AuthSettings | null {
  // An unconfigured scaffold can still build and run.
  if (!env.AUTH_SECRET) return null;

  const { APP_ORIGIN, AUTH_SECRET, AUTH_GOOGLE_ID, AUTH_GOOGLE_SECRET } = env;
  const deployment = env.STATESYNC_DEPLOYMENT || (env.NODE_ENV === "production" ? "regular" : "local");
  if (deployment !== "local" && deployment !== "regular" && deployment !== "judging") {
    throw new Error("Invalid StateSync auth deployment.");
  }

  const url = APP_ORIGIN && URL.parse(APP_ORIGIN);
  if (!url || url.origin !== APP_ORIGIN || url.username || url.password) {
    throw new Error("APP_ORIGIN must be a canonical origin without a trailing slash.");
  }
  const localHttp = url.protocol === "http:" &&
    deployment === "local" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !localHttp) throw new Error("This auth deployment requires HTTPS.");
  if (deployment === "local" && env.NODE_ENV === "production") {
    throw new Error("Local auth configuration is unavailable in production.");
  }
  if (Buffer.byteLength(AUTH_SECRET) < 32) throw new Error("AUTH_SECRET must be at least 32 bytes.");
  if (Boolean(AUTH_GOOGLE_ID) !== Boolean(AUTH_GOOGLE_SECRET)) {
    throw new Error("Supply both Google OAuth settings together.");
  }
  if (env.DEMO_AUTH_ENABLED && !["true", "false"].includes(env.DEMO_AUTH_ENABLED)) {
    throw new Error("Invalid demo auth setting.");
  }
  if (env.DEMO_AUTH_ENABLED === "true" && deployment !== "judging") {
    throw new Error("Demo authentication requires the judging deployment.");
  }

  return {
    origin: url.origin,
    secret: AUTH_SECRET,
    deployment,
    google: deployment !== "judging" && AUTH_GOOGLE_ID && AUTH_GOOGLE_SECRET
      ? { clientId: AUTH_GOOGLE_ID, clientSecret: AUTH_GOOGLE_SECRET }
      : undefined,
    demoEnabled: deployment === "judging" && env.DEMO_AUTH_ENABLED === "true",
  };
}