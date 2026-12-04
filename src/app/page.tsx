import Link from "next/link";
import { ArrowRight, Check, CloudCheck, GitCompareArrows, Laptop, Smartphone, WifiOff } from "lucide-react";
import { Brand } from "@/components/entry/brand";
import { Ribbon } from "@/components/entry/ribbon";
import { CHECKLIST_ITEMS, DEFAULT_COST_PER_LEAD_INPUT, estimateLeads } from "@/domain/checkpoint";
import styles from "./landing.module.css";

const completed = new Set(["creative", "audience", "budget"]);
const leads = estimateLeads({ budgetInput: "3000", costPerLeadInput: DEFAULT_COST_PER_LEAD_INPUT });
const walkthrough = [
  ["Sign in on both devices", "Open the judging link on your laptop and phone. Use the same demo account identifier and passcode on both."],
  ["Save on your laptop", "Open the seeded campaign and make a change. Wait for the status to say Synced to your account."],
  ["Resume on your phone", "Open Continue to pick up the same campaign, step, and checklist. If the draft is already open, refresh it."],
];

function DevicePreview({ phone = false }: { phone?: boolean }) {
  const Icon = phone ? Smartphone : Laptop;

  return (
    <div className={phone ? styles.phone : styles.laptop}>
      <p className={styles.deviceLabel}><Icon size={16} aria-hidden="true" /> {phone ? "Resume on phone" : "Start on laptop"}</p>
      <div className={styles.screen}>
        <p className={styles.step}>Step 2 of 3 <span>Checklist</span></p>
        <p className={styles.campaign}>Spring launch</p>
        <div className={styles.metrics}>
          <span>{completed.size} of {CHECKLIST_ITEMS.length} complete</span>
          <span><strong>{leads}</strong> estimated leads</span>
        </div>
        <progress aria-label="Checklist progress" value={completed.size} max={CHECKLIST_ITEMS.length} />
        <ul className={styles.checklist}>
          {CHECKLIST_ITEMS.map(({ id, label }) => {
            const done = completed.has(id);
            const active = id === "tracking";
            return (
              <li key={id} className={active ? styles.active : undefined}>
                <span className={styles.check} data-complete={done} aria-hidden="true">{done && <Check size={11} />}</span>
                <span className="sr-only">{done ? "Complete: " : "Incomplete: "}</span>{label}
                {active && <span className={styles.activeLabel}>Active</span>}
              </li>
            );
          })}
        </ul>
        <p className={styles.sync}><CloudCheck size={16} aria-hidden="true" /> {phone ? "Restored from account" : "Synced to your account"}</p>
      </div>
    </div>
  );
}

export default function LandingPage() {
  return (
    <div className="public-frame">
      <header className={`public-header ${styles.header}`}><Brand /><Link className="button button-secondary" href="/sign-in">Sign in</Link></header>
      <main id="main-content">
        <section aria-labelledby="landing-title">
          <div className={styles.intro}>
            <h1 id="landing-title" data-route-heading tabIndex={-1}>Pick up where<br className={styles.headlineBreak} /> you left off.</h1>
            <div className={styles.copy}>
              <p>Start on your laptop. Continue on your phone. StateSync restores your unfinished work, your progress, and the context you need to keep going.</p>
              <p className={styles.availability}>Cross-device recovery is in development.</p>
              <div className={styles.actions}>
                <Link className="button button-primary" href="/sign-in">Open workspace <ArrowRight size={16} aria-hidden="true" /></Link>
                <a className="text-action" href="#walkthrough">See how it works</a>
              </div>
            </div>
          </div>
          <figure className={styles.stage}>
            <div className={styles.mesh}><Ribbon /></div>
            <figcaption className={styles.caption}><strong>Example campaign handoff</strong><span>Illustrative estimate</span></figcaption>
            <div className={styles.devices}>
              <DevicePreview />
              <ArrowRight className={styles.handoff} size={22} aria-hidden="true" />
              <DevicePreview phone />
            </div>
          </figure>
        </section>
        <section className={styles.features} aria-label="Draft recovery capabilities">
          <div className={styles.resume}>
            <Laptop size={22} strokeWidth={1.75} aria-hidden="true" />
            <h2>Resume anywhere</h2>
            <p>Continue your unfinished workflow on another authorized device without rebuilding your progress.</p>
          </div>
          <div className={styles.feature}>
            <WifiOff size={20} strokeWidth={1.75} aria-hidden="true" />
            <div><h2>Keep working offline</h2><p>Local draft saving works in this browser. Offline workspace access and automatic sync on reconnect are in development.</p></div>
          </div>
          <div className={styles.feature}>
            <GitCompareArrows size={20} strokeWidth={1.75} aria-hidden="true" />
            <div><h2>Resolve changes safely</h2><p>Conflict review is planned so you can compare competing edits and choose what to keep.</p></div>
          </div>
        </section>
        <section id="walkthrough" className={styles.walkthrough} tabIndex={-1} aria-labelledby="walkthrough-title">
          <h2 id="walkthrough-title">Try the two-device walkthrough</h2>
          <p>These steps are for the judging demo. Use the credentials supplied with your judging link once cross-device recovery is available.</p>
          <ol>{walkthrough.map(([title, description]) => <li key={title}><strong>{title}</strong><p>{description}</p></li>)}</ol>
        </section>
      </main>
    </div>
  );
}
