"use client";

import { useState, type FormEvent } from "react";
import { ArrowRight, LoaderCircle, LogIn } from "lucide-react";
import { postAuth } from "./auth-client";

export function SignInForm({ provider }: { provider: "demo" | "google" }) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const values = new FormData(event.currentTarget);
    setPending(true);
    setFailed(false);
    try {
      const url = provider === "demo"
        ? await postAuth("callback/demo", {
            identifier: String(values.get("identifier") ?? ""),
            passcode: String(values.get("passcode") ?? ""),
          })
        : await postAuth("signin/google");
      window.location.assign(url);
    } catch {
      setFailed(true);
      setPending(false);
    }
  }

  return (
    <form method="post" className="entry-form" onSubmit={submit} aria-busy={pending}>
      {provider === "demo" && (
        <>
          <label htmlFor="identifier">Account identifier
            <input id="identifier" name="identifier" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={64} required />
          </label>
          <label htmlFor="passcode">Passcode
            <input id="passcode" name="passcode" type="password" autoComplete="current-password" maxLength={128} required />
          </label>
        </>
      )}
      {failed && <p className="entry-error" role="alert">
        {provider === "demo" ? "Could not sign in. Check your demo credentials or try again later." : "Could not connect to Google. Try signing in again."}
      </p>}
      <button type="submit" className="button button-primary" disabled={pending}>
        {pending ? <LoaderCircle className="spinner" size={16} aria-hidden="true" /> : <LogIn size={16} aria-hidden="true" />}
        {provider === "demo" ? (pending ? "Signing in…" : "Sign in") : (pending ? "Connecting…" : "Continue with Google")}
        {!pending && <ArrowRight size={16} className="form-arrow" aria-hidden="true" />}
      </button>
    </form>
  );
}
