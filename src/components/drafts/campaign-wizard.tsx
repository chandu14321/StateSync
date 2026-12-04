"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useDraftSyncState, useWorkspaceDrafts, WorkspaceDraftLink } from "./workspace-drafts";
import { AlertTriangle, ArrowLeft, ArrowRight, Check, CircleAlert, Clock, Lock } from "lucide-react";
import {
  CHECKLIST_ITEMS, estimateLeads, formatInrPaise, parseInrPaise, submissionCheckpointSchema,
  type CampaignBrief, type Checkpoint, type ChecklistId,
} from "@/domain/checkpoint";
import { stepNames } from "./draft-overview";
import { useDraftEditor } from "./use-draft-editor";

type Step = Checkpoint["view"]["step"];
const steps = [1, 2, 3] as const;
const fields = [
  { key: "name", label: "Campaign name", max: 120 },
  { key: "objective", label: "Objective", max: 240 },
  { key: "audience", label: "Target audience", max: 240 },
  { key: "budgetInput", label: "Budget", max: 32, amount: true },
  { key: "costPerLeadInput", label: "Cost per lead", max: 32, amount: true },
  { key: "notes", label: "Notes", max: 2_000, optional: true },
] as const;

function EditorHeading({ children }: { children: ReactNode }) {
  return <div className="workspace-heading draft-heading">
    <h1 id="workspace-title" data-route-heading tabIndex={-1}>{children}</h1>
  </div>;
}

function DraftUnavailable({ children, title, retry }: { children: ReactNode; title: string; retry?: () => void }) {
  useEffect(() => {
    if (document.activeElement === document.body && !window.location.hash) {
      document.getElementById("workspace-title")?.focus({ preventScroll: true });
    }
  }, []);

  return <>
    <EditorHeading>{title}</EditorHeading>
    <section className="workspace-panel">
      <p>{children}</p>
      {retry && <button className="button button-secondary" type="button" onClick={retry}>Retry</button>}
      <WorkspaceDraftLink href="/app" className="text-action draft-return">Back to Overview</WorkspaceDraftLink>
    </section>
  </>;
}

function BriefFields({ brief, disabled, change }: {
  brief: CampaignBrief;
  disabled: boolean;
  change: (name: keyof CampaignBrief, value: string) => void;
}) {
  return <fieldset className="draft-fields" disabled={disabled}>
    {fields.map((field) => {
      const amount = "amount" in field;
      const current = brief[field.key];
      const invalid = amount && current !== "" && parseInrPaise(current) === null;
      const props = {
        id: `brief-${field.key}`, maxLength: field.max, value: current,
        "aria-invalid": invalid || undefined,
        "aria-describedby": invalid || "optional" in field ? `hint-${field.key}` : undefined,
      };
      return <div key={field.key} className={amount ? "draft-field draft-field-amount" : "draft-field"}>
        <div className="draft-field-label">
          <label htmlFor={props.id}>{field.label}</label>
          {"optional" in field && <span id="hint-notes">Optional</span>}
        </div>
        {"optional" in field
          ? <textarea {...props} rows={3} onChange={(event) => change(field.key, event.currentTarget.value)} />
          : <div className={amount ? "draft-money" : undefined}>
              {amount && <span aria-hidden="true">₹</span>}
              <input {...props} inputMode={amount ? "decimal" : undefined} onChange={(event) => change(field.key, event.currentTarget.value)} />
            </div>}
        {invalid && <p className="draft-field-error" id={`hint-${field.key}`}>Enter INR up to ₹10,00,000 with at most two decimal places.</p>}
      </div>;
    })}
  </fieldset>;
}

function Checklist({ checkpoint, disabled, select, toggle }: {
  checkpoint: Checkpoint;
  disabled: boolean;
  select: (id: ChecklistId) => void;
  toggle: (id: ChecklistId, checked: boolean) => void;
}) {
  const count = Object.values(checkpoint.data.checklist).filter(Boolean).length;
  return <>
    <div className="draft-progress">
      <span>{count} of 5 complete</span>
      <progress value={count} max={5} aria-label="Checklist completion" />
    </div>
    <ul className="draft-checklist">
      {CHECKLIST_ITEMS.map(({ id, label }) => {
        const active = checkpoint.view.activeItemId === id;
        return <li key={id} id={`checklist-${id}`} data-active={active} tabIndex={-1}>
          <label className="draft-check">
            <input type="checkbox" disabled={disabled} checked={checkpoint.data.checklist[id]} onChange={(event) => toggle(id, event.currentTarget.checked)} />
            {label}
          </label>
          <button className="draft-select" aria-label={`Select ${label}`} aria-pressed={active} disabled={disabled} type="button" onClick={() => select(id)}>
            {active ? "Active" : "Select"}
          </button>
        </li>;
      })}
    </ul>
  </>;
}

function Review({ checkpoint, readOnly, edit }: { checkpoint: Checkpoint; readOnly: boolean; edit: (step: Step) => void }) {
  const { brief, checklist } = checkpoint.data;
  const validation = submissionCheckpointSchema.safeParse(checkpoint);
  const invalidKeys = new Set(validation.success ? [] : validation.error.issues.map(({ path }) => path[2]));
  return <>
    <dl className="draft-review">
      {fields.map((field) => {
        const text = brief[field.key];
        const paise = "amount" in field ? parseInrPaise(text) : null;
        return <div key={field.key}>
          <dt>{field.label}</dt><dd>{paise === null ? (text.trim() ? text : "Empty") : formatInrPaise(paise)}</dd>
          {invalidKeys.has(field.key) && <dd className="draft-field-error">Required for submission. Check this value.</dd>}
        </div>;
      })}
    </dl>
    <button type="button" className="text-action" onClick={() => edit(1)}>{readOnly ? "Open brief" : "Edit brief"}</button>
    <h3>Checklist summary</h3>
    <ul className="draft-review-checks">
      {CHECKLIST_ITEMS.map(({ id, label }) => <li key={id}><span>{label}</span><span>{checklist[id] ? "Complete" : "Incomplete"}</span></li>)}
    </ul>
    <button type="button" className="text-action" onClick={() => edit(2)}>Open checklist</button>
  </>;
}

export function CampaignWizard({ draftId }: { draftId: string }) {
  const { draft, status, readOnly, edit, flush, retryLoad } = useDraftEditor(draftId);
  const { sync } = useWorkspaceDrafts();
  const syncState = useDraftSyncState();
  const cloudPhase = syncState.phase === "offline" || syncState.phase === "session-expired"
    ? syncState.phase
    : syncState.drafts[draftId] ?? syncState.phase;
  const checkpoint = draft?.checkpoint;
  const problem = draft?.problem;
  const disabled = readOnly || Boolean(problem || draft?.terminal);
  const [previewStep, setPreviewStep] = useState<Step | null>(null);
  const step = (disabled ? previewStep : null) ?? checkpoint?.view.step;
  const activeItem = checkpoint?.view.activeItemId;
  const stepTitle = useRef<HTMLHeadingElement>(null);
  const shownStep = useRef<Step | undefined>(undefined);
  const focusStep = useRef(false);

  useEffect(() => {
    if (!step || shownStep.current === step) return;
    const restored = shownStep.current === undefined;
    shownStep.current = step;

    if (focusStep.current) {
      focusStep.current = false;
      stepTitle.current?.focus();
    } else if (restored && step === 2 && activeItem) {
      const row = document.getElementById(`checklist-${activeItem}`);
      row?.scrollIntoView({ block: "nearest" });
      if (document.activeElement === document.body) row?.focus({ preventScroll: true });
    } else if (restored && document.activeElement === document.body) {
      document.getElementById("workspace-title")?.focus();
    }
  }, [step, activeItem]);

  if (status === "loading") return <><EditorHeading>Campaign draft</EditorHeading><p role="status">Opening the draft on this device…</p></>;
  if (status === "unavailable") return <DraftUnavailable title="Draft unavailable" retry={retryLoad}>Could not read drafts on this device. Check browser storage and try again.</DraftUnavailable>;
  if (!draft && cloudPhase !== "offline" && cloudPhase !== "session-expired" &&
    syncState.summaries.some((summary) => summary.draftId === draftId)) {
    return <DraftUnavailable title="Draft unavailable" retry={() => void sync?.refresh(draftId, true)}>
      This draft is on your account. Retry to open it on this device.
    </DraftUnavailable>;
  }
  if (!draft || (!checkpoint && !problem)) return <DraftUnavailable title="Draft unavailable">This draft is unavailable on this device. Open Overview to choose another draft.</DraftUnavailable>;
  const message = problem === "unsupported-version"
    ? "This draft uses a newer checkpoint format. The original copy is preserved."
    : "This draft could not be read. The original copy is preserved.";
  if (!checkpoint || !step) return <DraftUnavailable title="Draft recovery">{message}</DraftUnavailable>;

  const estimate = estimateLeads(checkpoint.data.brief);

  function moveTo(next: Step) {
    if (next === step) return;
    focusStep.current = true;
    if (disabled) setPreviewStep(next);
    else void edit({ view: { step: next } }, true);
  }

  return <div className="draft-editor">
    <EditorHeading>{problem ? "Draft recovery" : checkpoint.data.brief.name.trim() || "Untitled campaign"}</EditorHeading>
    <ol className="draft-stepper" aria-label="Campaign steps">
      {steps.map((item) => <li key={item}>
        <button type="button" aria-current={step === item ? "step" : undefined} onClick={() => moveTo(item)}>
          <span>{item}</span>{stepNames[item - 1]}
        </button>
      </li>)}
    </ol>
    <div className="draft-status" role="status">
      {status === "saving" && <><Clock size={16} aria-hidden="true" />Saving locally</>}
      {status === "saved" && !disabled && <><Check size={16} aria-hidden="true" />Saved on this device</>}
      {disabled && <><Lock size={16} aria-hidden="true" />Read-only</>}
    </div>
    <div className="draft-cloud-status" role="status">
      {!problem && draft.conflict && <span>
        {draft.outbox?.operation === "resolve" ? "Resolution pending. Your local edits are preserved." : "Needs review. Your local edits are preserved."}
        {" "}<WorkspaceDraftLink className="text-action" href="/app/conflicts">View pending review</WorkspaceDraftLink>
      </span>}
      {!problem && !draft.conflict && draft.terminal && <span>{draft.terminal === "DRAFT_SUBMITTED" ? "Submitted · Read-only" : "This draft is unavailable on your account. Your local copy is preserved."}</span>}
      {!problem && !draft.conflict && !draft.terminal && cloudPhase === "session-expired" && <span>Sign in to the same account to sync. <a className="text-action" href="/sign-in" target="_blank" rel="noopener">Sign in again</a></span>}
      {!disabled && !draft.conflict && draft.dirty && cloudPhase === "offline" && <span>Offline — changes pending</span>}
      {!disabled && !draft.conflict && draft.dirty && cloudPhase === "syncing" && <span>Syncing</span>}
      {!disabled && !draft.conflict && draft.dirty && cloudPhase === "retry" && <span>Sync failed — retry available <button type="button" className="text-action" onClick={() => void sync?.sync(draftId)}>Retry sync</button></span>}
      {!disabled && !draft.conflict && !draft.dirty && draft.acknowledged?.revision === checkpoint.revision &&
        status === "saved" && <span className="synced"><Check size={16} aria-hidden="true" />Synced to your account</span>}
    </div>
    {problem && <p className="draft-notice" role="alert"><AlertTriangle size={16} aria-hidden="true" /><span>{message} You’re viewing the last supported copy.</span></p>}
    {readOnly && !problem && <p className="draft-notice" role="alert"><Lock size={16} aria-hidden="true" /><span>Use a browser with local storage and safe tab coordination to edit this draft.</span></p>}
    {status === "failed" && <div className="draft-notice draft-notice-error" role="alert">
      <CircleAlert size={16} aria-hidden="true" /><div><strong>Could not save on this device</strong><span>Your edits are still open. Retry before leaving this page.</span></div>
      <button type="button" className="button button-secondary" onClick={() => void flush()}>Retry</button>
    </div>}
    <div className="draft-workspace">
      <section className="workspace-panel draft-step" aria-labelledby="draft-step-title">
        <h2 id="draft-step-title" ref={stepTitle} data-route-heading tabIndex={-1}>{stepNames[step - 1]}</h2>
        {step === 1 && <BriefFields brief={checkpoint.data.brief} disabled={disabled} change={(key, value) => { void edit({ brief: { [key]: value } }); }} />}
        {step === 2 && <Checklist checkpoint={checkpoint} disabled={disabled}
          select={(id) => { void edit({ view: { activeItemId: id, scrollAnchorId: id } }, true); }}
          toggle={(id, checked) => { void edit({ checklist: { [id]: checked } }, true); }} />}
        {step === 3 && <Review checkpoint={checkpoint} readOnly={disabled} edit={moveTo} />}
      </section>
      <aside className="workspace-panel draft-estimate" aria-labelledby="estimate-title">
        <h2 id="estimate-title">Estimated leads</h2>
        <output aria-label="Estimated leads">{estimate === null ? "—" : new Intl.NumberFormat("en-IN").format(estimate)}</output>
        <p>{estimate === null ? "Enter valid budget and cost-per-lead amounts to see an estimate." : "Illustrative estimate. Actual advertising costs may vary."}</p>
      </aside>
    </div>
    {!disabled && <footer className="draft-actions">
      {step > 1 && <button className="button button-secondary" type="button" onClick={() => moveTo(step === 3 ? 2 : 1)}><ArrowLeft size={16} aria-hidden="true" /> Back</button>}
      {step < 3 && <button className="button button-primary" type="button" onClick={() => moveTo(step === 1 ? 2 : 3)}>Continue <ArrowRight size={16} aria-hidden="true" /></button>}
    </footer>}
  </div>;
}
