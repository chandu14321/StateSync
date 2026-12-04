"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, CloudUpload, Plus } from "lucide-react";
import { localDraftStore, type LocalDraft } from "@/client/drafts/local-store";
import type { DraftApiResponse } from "@/domain/draft-api";
import { useDraftSyncState, useWorkspaceDrafts, WorkspaceDraftLink } from "./workspace-drafts";

export const stepNames = ["Brief", "Checklist", "Review"] as const;
const savedAt = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const filters = ["All", "Draft", "Submitted"] as const;
type Mode = "overview" | "drafts" | "recent" | "conflicts";
type Summary = DraftApiResponse<"list">["drafts"][number];
type DraftRow = {
  draftId: string;
  title: string;
  submitted: boolean;
  status: string;
  updatedAt?: string;
  step?: number;
  completedCount?: number;
};

function cloudRow(summary: Summary): DraftRow {
  return {
    ...summary,
    title: summary.title.trim() || "Untitled campaign",
    submitted: summary.status === "submitted",
    status: summary.status === "submitted" ? "Submitted" : "Synced to your account",
  };
}

function localRow(draft: LocalDraft): DraftRow {
  const checkpoint = draft.checkpoint;
  const submitted = draft.terminal === "DRAFT_SUBMITTED";
  const status = draft.problem ? "Recovery needed"
    : draft.conflict ? draft.outbox?.operation === "resolve" ? "Resolution pending" : "Needs review"
      : submitted ? "Submitted"
        : draft.terminal ? "Recovery needed"
          : draft.dirty ? "Saved on this device" : "Synced to your account";
  return {
    draftId: draft.draftId,
    title: checkpoint?.data.brief.name.trim() || "Untitled campaign",
    submitted,
    status,
    updatedAt: checkpoint?.updatedAt,
    step: checkpoint?.view.step,
    completedCount: checkpoint ? Object.values(checkpoint.data.checklist).filter(Boolean).length : undefined,
  };
}

function DraftMetadata({ draft }: { draft: DraftRow }) {
  return <>
    {draft.step && <p>{stepNames[draft.step - 1]} · {draft.completedCount} of 5 complete</p>}
    <p className="draft-timestamp">{draft.status}
      {draft.updatedAt && <> · <time dateTime={draft.updatedAt}>{savedAt.format(new Date(draft.updatedAt))}</time></>}
    </p>
  </>;
}

function DraftRows({ drafts, review = false }: { drafts: DraftRow[]; review?: boolean }) {
  return <ul className="draft-list">
    {drafts.map((draft) => <li key={draft.draftId}>
      <WorkspaceDraftLink href={`/app/drafts/${draft.draftId}${review ? "/conflict" : ""}`} className="draft-list-row">
        <div><strong>{draft.title}</strong><DraftMetadata draft={draft} /></div>
        <ArrowRight size={18} aria-hidden="true" />
      </WorkspaceDraftLink>
    </li>)}
  </ul>;
}

export function DraftOverview({ mode = "overview" }: { mode?: Mode }) {
  const { ownerId, sync, offlineShell } = useWorkspaceDrafts();
  const syncState = useDraftSyncState();
  const router = useRouter();
  const store = useMemo(() => localDraftStore(ownerId), [ownerId]);
  const [drafts, setDrafts] = useState<LocalDraft[]>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [creating, setCreating] = useState(false);
  const [readOnly, setReadOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<(typeof filters)[number]>("All");

  useEffect(() => {
    let current = true;
    let sequence = 0;
    async function load() {
      const requested = ++sequence;
      try {
        const records = await store.list();
        if (!current || requested !== sequence) return;
        setDrafts(records);
        setReadOnly(!store.canWrite());
      } catch {
        if (current) setError("Could not open drafts on this device.");
      }
    }
    void load();
    const unsubscribeStore = store.subscribe(() => void load());
    const unsubscribeSync = sync?.subscribe(() => void load());
    return () => {
      current = false;
      unsubscribeStore();
      unsubscribeSync?.();
    };
  }, [attempt, store, sync]);

  async function create() {
    setCreating(true);
    setError("");
    try {
      const draft = await store.create(crypto.randomUUID());
      void sync?.sync(draft.draftId);
      const href = `/app/drafts/${draft.draftId}`;
      // A full document navigation allows the service worker to serve the offline shell.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      if (offlineShell) window.location.assign(href);
      else router.push(href);
    } catch {
      setCreating(false);
      setError("Could not create a draft on this device. Try again.");
    }
  }

  function retry() {
    setError("");
    setAttempt((value) => value + 1);
    void sync?.retryList();
  }

  const listFailed = syncState.listFailed && syncState.phase !== "offline" && syncState.phase !== "session-expired";
  const localRows = drafts?.map(localRow) ?? [];
  const cloudRows = syncState.phase === "offline" || syncState.phase === "session-expired" ? [] : syncState.summaries.map(cloudRow);
  const rowsById = new Map(cloudRows.map((row) => [row.draftId, row]));
  for (const row of localRows) rowsById.set(row.draftId, row);
  const rows = [...rowsById.values()].sort((first, second) =>
    (Date.parse(second.updatedAt ?? "") || 0) - (Date.parse(first.updatedAt ?? "") || 0));
  const latest = localRows.find((draft) => !draft.submitted) ?? rows.find((draft) => !draft.submitted);
  const visible = rows.filter((draft) => draft.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()) &&
    (filter === "All" || (filter === "Submitted") === draft.submitted));
  const createButton = <button type="button" className={`button ${latest ? "button-secondary" : "button-primary"}`}
    disabled={creating || readOnly || drafts === undefined} onClick={() => void create()}>
    <Plus size={16} aria-hidden="true" />{creating ? "Creating draft…" : "Create draft"}
  </button>;

  if (mode === "conflicts") {
    const pending = drafts?.filter((draft) => draft.conflict);
    return <section className="workspace-panel draft-library" aria-label="Pending review">
      <h2>Pending review</h2>
      <p>Your local edits stay on this device while a draft is waiting for review.</p>
      {error && <p className="entry-error" role="alert">{error}</p>}
      {error && <button type="button" className="button button-secondary" onClick={retry}>Retry</button>}
      {!drafts && !error && <p role="status">Opening drafts…</p>}
      {pending?.length === 0 && <p>No drafts need review.</p>}
      {pending && pending.length > 0 && <DraftRows drafts={pending.map(localRow)} review />}
    </section>;
  }

  return <>
    {error && <p className="entry-error" role="alert">{error}</p>}
    {listFailed && <p className="entry-error" role="alert">Could not refresh drafts from your account.</p>}
    {(error || listFailed) && <button type="button" className="button button-secondary" onClick={retry}>Retry</button>}
    {syncState.phase === "offline" && <p className="draft-list-status" role="status">Showing drafts saved on this device.</p>}
    {syncState.phase === "session-expired" && <p className="draft-list-status" role="status">Sign in to the same account to sync. <a className="text-action" href="/sign-in" target="_blank" rel="noopener">Sign in again</a></p>}
    {mode === "overview" ? <div className="draft-overview">
      <section className="workspace-panel draft-continue" aria-labelledby="continue-title">
        <div className="draft-plate"><CloudUpload size={22} strokeWidth={1.75} aria-hidden="true" /></div>
        <h2 id="continue-title">{latest ? latest.title : "Start a campaign"}</h2>
        {latest && <>
          <DraftMetadata draft={latest} />
          <WorkspaceDraftLink className="button button-primary" href={`/app/drafts/${latest.draftId}`}>Continue draft <ArrowRight size={16} aria-hidden="true" /></WorkspaceDraftLink>
        </>}
        {!drafts && !error && !latest && <p role="status">Opening drafts…</p>}
        {drafts && !latest && <p>Create a draft to plan your brief and track your campaign checklist.</p>}
      </section>
      <section className="workspace-panel draft-overview-actions" aria-labelledby="new-draft-title">
        <h2 id="new-draft-title">New draft</h2>
        {readOnly && <p>Open StateSync in a browser that supports local storage and safe tab coordination to create a draft.</p>}
        {createButton}
      </section>
      {rows.length > 0 && <section className="workspace-panel draft-recent" aria-labelledby="recent-title">
        <h2 id="recent-title">Recent drafts</h2>
        <DraftRows drafts={rows.slice(0, 3)} />
      </section>}
    </div> : <section className="workspace-panel draft-library" aria-label={mode === "recent" ? "Recent drafts" : "My drafts"}>
      <div className="draft-library-tools">
        <label>Search drafts<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <div className="draft-filters" role="group" aria-label="Draft status">
          {filters.map((item) => <button key={item} type="button" aria-pressed={filter === item} onClick={() => setFilter(item)}>{item}</button>)}
        </div>
        {createButton}
      </div>
      {visible.length > 0 && <DraftRows drafts={visible} />}
      {visible.length === 0 && (rows.length || (drafts && !listFailed))
        ? <p>{rows.length ? "No drafts match this search." : "No drafts are available here yet."}</p>
        : null}
      {!drafts && !error && rows.length === 0 && <p role="status">Opening drafts…</p>}
    </section>}
  </>;
}
