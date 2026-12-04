import Link from "next/link";
import { Brand } from "@/components/entry/brand";
import { SignInForm } from "@/components/entry/sign-in-form";
import { readAuthSettings } from "@/server/auth/settings";

export const dynamic = "force-dynamic";

function authMode() {
  try {
    const settings = readAuthSettings(process.env);
    if (settings?.demoEnabled) return { provider: "demo", judging: true } as const;
    if (settings?.google) return { provider: "google", judging: false } as const;
    return { provider: null, judging: settings?.deployment === "judging" } as const;
  } catch {
    return { provider: null, judging: false } as const;
  }
}

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { provider, judging } = authMode();
  const { error } = await searchParams;

  return (
    <div className="public-frame">
      <header className="public-header"><Brand /><Link className="button button-secondary" href="/">Back to home</Link></header>
      <main id="main-content" className="sign-in-layout">
        <section className="sign-in-panel">
          <h1 data-route-heading tabIndex={-1}>{judging ? "Demo sign-in" : "Sign in to StateSync"}</h1>
          <p>{judging ? "Enter the demo credentials supplied with your judging link." : "Sign in to open your private campaign workspace."}</p>
          {error && <p className="entry-error" role="alert">Sign-in could not be completed. Try again.</p>}
          {provider ? <SignInForm provider={provider} /> : <p className="entry-error" role="status">Sign-in is currently unavailable.</p>}
          {judging && <Link className="text-action" href="/#walkthrough">Two-device walkthrough</Link>}
        </section>
      </main>
    </div>
  );
}
