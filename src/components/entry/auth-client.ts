export async function postAuth(action: "signin/google" | "callback/demo" | "signout", fields: Record<string, string> = {}) {
  const csrf = await fetch("/api/auth/csrf", { cache: "no-store" });
  if (!csrf.ok) throw new Error("Sign-in service unavailable");
  const { csrfToken } = await csrf.json();
  if (typeof csrfToken !== "string") throw new Error("Missing form token");

  const callbackUrl = new URL(action === "signout" ? "/" : "/app", window.location.origin).href;
  const result = await fetch(`/api/auth/${action}`, {
    method: "POST",
    headers: { "X-Auth-Return-Redirect": "1" },
    body: new URLSearchParams({ ...fields, csrfToken, callbackUrl }),
  });
  if (!result.ok) throw new Error("Auth request failed");
  const { url } = await result.json();
  if (typeof url !== "string") throw new Error("Missing redirect");

  const target = new URL(url, window.location.origin);
  const local = target.origin === window.location.origin && target.href === callbackUrl;
  const google = action === "signin/google" && target.origin === "https://accounts.google.com" &&
    target.pathname.startsWith("/o/oauth2/");
  if (!local && !google) throw new Error("Auth request did not complete");
  return target.href;
}
