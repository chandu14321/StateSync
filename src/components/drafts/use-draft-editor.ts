"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { localDraftStore, type DraftChanges, type LocalDraft } from "@/client/drafts/local-store";
import type { Checkpoint } from "@/domain/checkpoint";
import { useWorkspaceDrafts } from "./workspace-drafts";

function combine(older: DraftChanges, newer: DraftChanges): DraftChanges {
  return {
    brief: { ...older.brief, ...newer.brief },
    checklist: { ...older.checklist, ...newer.checklist },
    view: { ...older.view, ...newer.view },
  };
}

function applyChanges(checkpoint: Checkpoint, changes: DraftChanges): Checkpoint {
  return {
    ...checkpoint,
    data: {
      brief: { ...checkpoint.data.brief, ...changes.brief },
      checklist: { ...checkpoint.data.checklist, ...changes.checklist },
    },
    view: { ...checkpoint.view, ...changes.view },
  };
}

type Status = "loading" | "saved" | "saving" | "failed" | "unavailable";

export function useDraftEditor(draftId: string) {
  const { ownerId, register, sync } = useWorkspaceDrafts();
  const store = useMemo(() => localDraftStore(ownerId), [ownerId]);
  const [draft, setDraft] = useState<LocalDraft | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [readOnly, setReadOnly] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const committed = useRef<LocalDraft | null>(null);
  const displayStep = useRef<Checkpoint["view"]["step"] | null>(null);
  const pending = useRef<DraftChanges | null>(null);
  const inFlight = useRef<DraftChanges | null>(null);
  const saving = useRef<Promise<boolean> | null>(null);
  const releaseEdits = useRef<(() => void) | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const firstEdit = useRef<number | null>(null);
  const reading = useRef(0);

  const visible = useCallback(() => {
    const source = committed.current;
    const changes = pending.current || inFlight.current;
    if (!source?.checkpoint || (!changes && displayStep.current === null)) {
      setDraft(source);
      return;
    }
    const baseline: DraftChanges = displayStep.current === null ? {} : { view: { step: displayStep.current } };
    const editing = combine(inFlight.current ?? {}, pending.current ?? {});
    setDraft({ ...source, checkpoint: applyChanges(source.checkpoint, combine(baseline, editing)) });
  }, []);

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    firstEdit.current = null;
    if (saving.current) return saving.current;
    if (!pending.current) return Promise.resolve(true);
    setStatus("saving");

    saving.current = (async () => {
      while (pending.current) {
        const changes = pending.current;
        pending.current = null;
        inFlight.current = changes;
        try {
          const result = await store.save(draftId, changes);
          void sync?.sync(draftId);
          if (result.localEditCount >= (committed.current?.localEditCount ?? 0)) {
            committed.current = result;
          }
          inFlight.current = null;
          visible();
        } catch {
          pending.current = combine(changes, pending.current ?? {});
          inFlight.current = null;
          setStatus("failed");
          visible();
          return false;
        }
      }
      releaseEdits.current?.();
      releaseEdits.current = undefined;
      setStatus("saved");
      return true;
    })().finally(() => { saving.current = null; });

    return saving.current;
  }, [draftId, store, sync, visible]);

  useEffect(() => register(flush, () => {
    clearTimeout(timer.current);
    pending.current = null;
    inFlight.current = null;
    releaseEdits.current?.();
    releaseEdits.current = undefined;
  }), [flush, register]);
  useEffect(() => sync?.track(draftId), [draftId, sync]);

  useEffect(() => {
    let active = true;

    async function refresh(initial = false) {
      const request = ++reading.current;
      try {
        const result = await store.read(draftId);
        if (!active || request !== reading.current) return;
        if ((pending.current || inFlight.current) && (!result?.checkpoint || result.problem)) return;
        if (result && result.localEditCount < (committed.current?.localEditCount ?? 0)) return;
        const previousStep = committed.current?.checkpoint?.view.step;
        if (previousStep && result?.checkpoint && previousStep !== result.checkpoint.view.step &&
            !pending.current?.view?.step && !inFlight.current?.view?.step &&
            (pending.current || inFlight.current || document.activeElement?.closest(".draft-step"))) {
          displayStep.current ??= previousStep;
        }
        committed.current = result;
        visible();
        setReadOnly(!store.canWrite());
        setStatus((previous) => previous === "loading" || previous === "unavailable" ? "saved" : previous);
      } catch {
        if (active && initial) setStatus("unavailable");
      }
    }

    void refresh(true);
    const unsubscribe = store.subscribe((updatedDraft) => {
      if (updatedDraft === draftId) void refresh();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [draftId, loadAttempt, store, visible]);

  useEffect(() => {
    function protectPendingEdits(event: BeforeUnloadEvent) {
      if (!pending.current && !inFlight.current) return;
      event.preventDefault();
    }
    window.addEventListener("beforeunload", protectPendingEdits);
    return () => {
      window.removeEventListener("beforeunload", protectPendingEdits);
      releaseEdits.current?.();
      releaseEdits.current = undefined;
      clearTimeout(timer.current);
    };
  }, []);

  function edit(changes: DraftChanges, immediately = false) {
    releaseEdits.current ??= sync?.holdEdits();
    if (changes.view?.step !== undefined) displayStep.current = null;
    pending.current = combine(pending.current ?? {}, changes);
    setStatus("saving");
    visible();
    if (immediately) return flush();
    clearTimeout(timer.current);
    const now = Date.now();
    firstEdit.current ??= now;
    timer.current = setTimeout(() => void flush(), Math.min(300, Math.max(0, 1_000 - (now - firstEdit.current))));
  }

  return { draft, status, readOnly, edit, flush, retryLoad: () => setLoadAttempt((attempt) => attempt + 1) };
}
