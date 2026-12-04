"use client";

import { AlertTriangle, Check, GitCompareArrows } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { CHECKLIST_ITEMS } from "@/domain/checkpoint";
import { mergeConflict, type ConflictComparison, type ConflictField, type ConflictSide } from "@/client/drafts/conflicts";
import { localDraftStore, type LocalDraft } from "@/client/drafts/local-store";
import { stepNames } from "./draft-overview";
import { useDraftSyncState, useWorkspaceDrafts, WorkspaceDraftLink } from "./workspace-drafts";

const labels: Record<ConflictField, string> = {
  "brief.name": "Campaign name",
  "brief.objective": "Objective",
  "brief.audience": "Target audience",
  "brief.notes": "Notes",
  "brief.budgetInput": "Budget",
  "brief.costPerLeadInput": "Cost per lead",
  "view.step": "Wizard step",
  "view.activeItemId": "Active checklist item",
};

const sides = [
  { id: "local", label: "On this device" },
  { id: "remote", label: "On your account" },
] as const;
const saveFailure = "Could not save the resolution on this device.";

function itemName(id: string) {
  return CHECKLIST_ITEMS.find((item) => item.id === id)?.label ?? CHECKLIST_ITEMS[0].label;
}

function displayValue(field: ConflictField, value: string | number) {
  if (field === "view.step" && typeof value === "number") return stepNames[value - 1];
  if (field === "view.activeItemId") return itemName(String(value));
  const text = String(value);
  if (!text.trim()) return "Empty";
  return field === "brief.budgetInput" || field === "brief.costPerLeadInput" ? `₹${text}` : text;
}

type Selection = { field: ConflictField; side: ConflictSide; comparison: ConflictComparison };

export function ConflictReview({ draftId }: { draftId: string }) {
  const { ownerId, register, sync } = useWorkspaceDrafts();
  const syncState = useDraftSyncState();
  const store = useMemo(() => localDraftStore(ownerId), [ownerId]);
  const [draft, setDraft] = useState<LocalDraft | null>();
  const [readError, setReadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [selection, setSelection] = useState<Selection>();
  const [busy, setBusy] = useState(false);
  const [seenConflict, setSeenConflict] = useState(false);
  const pending = useRef<Promise<boolean> | null>(null);
  const unsaved = useRef<Selection | undefined>(undefined);
  const title = useRef<HTMLHeadingElement>(null);
  const confirmation = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (document.activeElement === document.body && !window.location.hash) {
      title.current?.focus({ preventScroll: true });
    }
  }, []);

  useEffect(() => {
    let active = true;
    let sequence = 0;
    async function load() {
      const requested = ++sequence;
      try {
        const value = await store.read(draftId);
        if (!active || requested !== sequence) return;
        if (value?.conflict) setSeenConflict(true);
        setDraft(value);
        setReadError(false);
      } catch {
        if (active && requested === sequence) setReadError(true);
      }
    }
    void load();
    const stop = store.subscribe((id) => { if (id === draftId) void load(); });
    const untrack = sync?.track(draftId);
    return () => {
      active = false;
      stop();
      untrack?.();
    };
  }, [attempt, draftId, store, sync]);

  useEffect(() => register(() => pending.current ?? Promise.resolve(!unsaved.current), () => {
    unsaved.current = undefined;
    setSelection(undefined);
  }), [register]);

  const saved = Boolean(draft && !draft.conflict && seenConflict && !draft.terminal);
  useEffect(() => { if (saved) confirmation.current?.focus({ preventScroll: true }); }, [saved]);

  const working = draft?.checkpoint;
  const remote = draft?.conflict;
  const review = draft?.review;
  const snapshots = draft?.conflictSnapshots;
  const choices = review?.choices ?? {};
  const merge = snapshots
    ? mergeConflict(snapshots.base, snapshots.local, snapshots.remote, choices)
    : null;
  const comparison = draft && remote ? { localEditCount: draft.localEditCount, remoteRevision: remote.revision } : null;
  const displayedSelection = selection?.comparison.localEditCount === comparison?.localEditCount &&
    selection?.comparison.remoteRevision === comparison?.remoteRevision ? selection : undefined;
  const offline = syncState.phase === "offline";
  const expired = syncState.phase === "session-expired";
  const durableResolution = draft?.outbox?.operation === "resolve";
  const retrying = syncState.drafts[draftId] === "retry";
  const recoverable = Boolean(merge && !draft?.terminal && !draft?.problem);
  const writable = recoverable && store.canWrite();
  const canChoose = writable && !durableResolution;
  const canSave = canChoose && !offline && !expired && merge?.complete && !busy && !displayedSelection;
  const draftHref = `/app/drafts/${draftId}`;

  function enqueue(write: () => Promise<boolean>, failure: string, after?: () => void) {
    setError("");
    setBusy(true);
    const task = (pending.current ?? Promise.resolve(true))
      .then(write)
      .then((accepted) => {
        if (accepted) after?.();
        else {
          after?.();
          setError("The draft changed while you were reviewing. Check the comparison again.");
        }
        return accepted;
      })
      .catch(() => {
        setError(failure);
        return false;
      });
    pending.current = task;
    void task.then(() => {
      if (pending.current !== task) return;
      pending.current = null;
      setBusy(false);
    });
  }

  function choose(choice: Selection) {
    if (!sync || !canChoose) return;
    unsaved.current = choice;
    setSelection(choice);
    enqueue(() => sync.chooseConflict(draftId, choice.comparison, choice.field, choice.side),
      "Could not save this choice on this device.",
      () => {
        if (unsaved.current === choice) unsaved.current = undefined;
        setSelection((current) => current === choice ? undefined : current);
      });
  }

  function save() {
    if (!comparison || !sync || !canSave) return;
    enqueue(() => sync.resolveConflict(draftId, comparison, choices), saveFailure);
  }

  function reload() {
    unsaved.current = undefined;
    setSelection(undefined);
    setError("");
    setAttempt((previous) => previous + 1);
  }

  function retry() {
    if (displayedSelection) choose(displayedSelection);
    else if (error === saveFailure) save();
    else reload();
  }

  return <>
    <div className="workspace-heading">
      <h1 id="workspace-title" ref={title} data-route-heading tabIndex={-1}>Review competing edits</h1>
    </div>
    <section className="workspace-panel conflict-review" aria-label="Conflict comparison">
      {saved ? <>
        <h2 ref={confirmation} tabIndex={-1}><Check size={20} aria-hidden="true" /> Resolution saved</h2>
        <p>Your account has the resolved draft.</p>
        <WorkspaceDraftLink href={draftHref} className="button button-primary">Open draft</WorkspaceDraftLink>
      </> : readError ? <>
        <p role="alert">Could not open this comparison on this device.</p>
        <button type="button" className="button button-secondary" onClick={reload}>Retry</button>
      </> : draft === undefined ? <p role="status">Opening comparison…</p>
      : !recoverable || !merge ? <>
        <h2><GitCompareArrows size={20} aria-hidden="true" /> {draft?.terminal ? "Draft unavailable on your account" : "No pending comparison"}</h2>
        <p>{draft?.terminal ? "Your local copy is still available." : "Check your pending reviews for other drafts."}</p>
        {draft?.terminal && <WorkspaceDraftLink href={draftHref} className="button button-secondary">Open draft</WorkspaceDraftLink>}
      </> : <>
        <h2>{working?.data.brief.name.trim() || "Untitled campaign"}</h2>
        <p>Choose the values to keep. Changes to different fields are included automatically.</p>
        {review?.requiresReviewAgain && <div className="draft-notice" role="status">
          <AlertTriangle size={18} aria-hidden="true" />
          <span>Your account copy changed again. Review the current values and confirm your choices.</span>
        </div>}
        {merge.conflicts.map(({ field, local, remote: accountValue }) => <fieldset key={field} className="conflict-field" disabled={!canChoose}>
          <legend>{labels[field]}</legend>
          <div className="conflict-values">
            {sides.map(({ id, label }) => {
              const checked = (displayedSelection?.field === field ? displayedSelection.side : choices[field]) === id;
              return <label key={id} className="conflict-value">
                <input type="radio" name={field} checked={checked} onChange={() => {
                  if (comparison) choose({ field, side: id, comparison });
                }} />
                <span className="conflict-value-copy">
                  <span className="conflict-source">{label}</span>
                  <span className="conflict-text">{displayValue(field, id === "local" ? local : accountValue)}</span>
                  {!checked && review?.suggestions[field] === id && <span className="conflict-suggestion">Previous choice</span>}
                </span>
              </label>;
            })}
          </div>
        </fieldset>)}
        <section className="conflict-resume" aria-label="Resume context">
          <h3>Resume context</h3>
          <dl>
            <div><dt>Step</dt><dd>{stepNames[merge.checkpoint.view.step - 1]}</dd></div>
            <div><dt>Checklist item</dt><dd>{itemName(merge.checkpoint.view.activeItemId)}</dd></div>
          </dl>
        </section>
        {error && <div className="draft-notice draft-notice-error" role="alert">
          <span>{error}</span>
          <button type="button" className="button button-secondary" disabled={busy} onClick={retry}>Retry</button>
          {displayedSelection && <button type="button" className="button button-secondary" onClick={reload}>Reload comparison</button>}
        </div>}
        {expired && <p role="status">Sign in to the same account to save the resolution. <a href="/sign-in" target="_blank" rel="noopener" className="text-action">Sign in again</a></p>}
        {offline && <p role="status">You can review choices offline. Reconnect to save the resolution.</p>}
        {!writable && <p role="status">Open StateSync in a browser with local storage and safe tab coordination to save your choices.</p>}
        {durableResolution && !offline && !expired && <p role="status">
          {retrying ? "Could not sync the resolution. Your choices are saved on this device." : "Syncing resolution…"}
          {retrying && <button type="button" className="button button-secondary" onClick={() => void sync?.sync(draftId)}>Retry sync</button>}
        </p>}
        {!durableResolution && <button type="button" className="button button-primary" disabled={!canSave} onClick={save}>Save resolution</button>}
      </>}
      <WorkspaceDraftLink href="/app/conflicts" className="text-action conflict-back">Back to pending review</WorkspaceDraftLink>
    </section>
  </>;
}
