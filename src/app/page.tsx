import Link from "next/link";
import { ArrowRight, Check, CloudCheck, Laptop, ShieldCheck, WifiOff } from "lucide-react";
import { Brand } from "@/components/entry/brand";
import { Ribbon } from "@/components/entry/ribbon";

const walkthrough = [
  ["Sign in on both devices", "Open the judging link on your laptop and phone. Use the same demo account identifier and passcode on both."],
  ["Save on your laptop", "Open the seeded campaign and make a change. Wait for the status to say Synced to your account."],
  ["Resume on your phone", "Open Continue to pick up the same campaign, step, and checklist. If the draft is already open, refresh it."],
];

export default function LandingPage() {
  return (
    <div className="public-frame">
      <header className="public-header"><Brand /><Link className="button button-secondary" href="/sign-in">Sign in</Link></header>
      <main id="main-content">
        <section className="entry-hero" aria-labelledby="landing-title">
          <div className="hero-copy">
            <h1 id="landing-title">Pick up where<br className="wide-break" /> you left off.</h1>
            <p>Plan your campaign, save your progress, and continue on another device. You can keep editing when your connection drops.</p>
            <div className="hero-actions">
              <Link className="button button-primary" href="/sign-in">Open workspace <ArrowRight size={16} aria-hidden="true" /></Link>
              <a className="text-action" href="#walkthrough">Demo walkthrough</a>
            </div>
          </div>
          <div className="hero-visual">
            <Ribbon />
            <figure className="campaign-preview">
              <figcaption>Campaign preview</figcaption>
              <div className="preview-title">
                <span className="preview-icon"><CloudCheck size={21} strokeWidth={1.75} aria-hidden="true" /></span>
                <div><strong>Spring launch</strong><span>Checklist · Step 2 of 3</span></div>
              </div>
              <div className="preview-progress" role="progressbar" aria-label="Example checklist progress" aria-valuemin={0} aria-valuemax={5} aria-valuenow={3}><span /></div>
              <div className="preview-meta"><span>3 of 5 complete</span><span className="synced"><Check size={14} aria-hidden="true" /> Synced to your account</span></div>
            </figure>
          </div>
        </section>
        <div className="benefits">
          <section><Laptop size={19} strokeWidth={1.75} aria-hidden="true" /><h2>Switch devices</h2><p>Pick up the same brief, step, and checklist when you sign in elsewhere.</p></section>
          <section><WifiOff size={19} strokeWidth={1.75} aria-hidden="true" /><h2>Keep editing offline</h2><p>Save changes on this device and sync them when you reconnect.</p></section>
          <section><ShieldCheck size={19} strokeWidth={1.75} aria-hidden="true" /><h2>Review before submitting</h2><p>Review competing edits and decide when your campaign is ready.</p></section>
        </div>
        <section id="walkthrough" className="walkthrough" tabIndex={-1} aria-labelledby="walkthrough-title">
          <h2 id="walkthrough-title">Try the two-device walkthrough</h2>
          <p>Use a laptop, a phone, and the credentials supplied with your judging link.</p>
          <ol>{walkthrough.map(([title, description]) => <li key={title}><strong>{title}</strong><p>{description}</p></li>)}</ol>
        </section>
      </main>
    </div>
  );
}
