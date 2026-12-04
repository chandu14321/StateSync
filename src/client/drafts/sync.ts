import { draftIdSchema } from "@/domain/checkpoint";
import type { DraftApiResponse } from "@/domain/draft-api";
import type { ConflictChoices, ConflictComparison, ConflictField, ConflictSide } from "./conflicts";
import { localDraftStore, type LocalDraft } from "./local-store";
import { draftNetwork, DraftRequestError } from "./network";
import type { DraftTerminal, FrozenMutation } from "./outbox";

export type DraftSyncPhase = "idle" | "syncing" | "offline" | "retry" | "session-expired" | "conflict" | "terminal";
type DraftSummary = DraftApiResponse<"list">["drafts"][number];

export type DraftSyncState = {
  phase: DraftSyncPhase;
  drafts: Readonly<Record<string, DraftSyncPhase>>;
  summaries: readonly DraftSummary[];
  listFailed: boolean;
};

const pollInterval = 15_000;
const maxRetryDelay = 30_000;
const maxFlushTime = 9_000;

export function draftRetryDelay(attempt: number, retryAfter: number, random = Math.random()): number {
  const exponential = 500 * 2 ** Math.min(attempt, 6);
  return Math.min(maxRetryDelay, Math.max(retryAfter, Math.round(exponential * (0.75 + 0.5 * random))));
}

function hasPending(draft: LocalDraft): boolean {
  return draft.dirty || Boolean(draft.outbox || draft.conflict);
}

function terminalCode(error: DraftRequestError): DraftTerminal | null {
  if (error.payload?.code === "DRAFT_DELETED") return "DRAFT_DELETED";
  if (error.payload?.code === "DRAFT_SUBMITTED") return "DRAFT_SUBMITTED";
  if (error.status === 404) return "DRAFT_NOT_FOUND";
  return null;
}

export function createDraftSync(ownerId: string) {
  const store = localDraftStore(ownerId);
  const network = draftNetwork(ownerId);
  const editLock = JSON.stringify(["statesync-local-drafts", ownerId, "unsaved-editor"]);
  const listeners = new Set<() => void>();
  const tracked = new Map<string, number>();
  const tasks = new Map<string, Promise<void>>();
  const retries = new Map<string, { attempt: number; timer?: ReturnType<typeof setTimeout> }>();
  let state: DraftSyncState = { phase: "idle", drafts: {}, summaries: [], listFailed: false };
  let running = false;
  let online = true;
  let expired = false;
  let closing = false;
  let closed = false;
  let checkingOwner = false;
  let signingOut = false;

  function publish(drafts = state.drafts, summaries = state.summaries, listFailed = state.listFailed) {
    const phases = Object.values(drafts);
    const phase = expired ? "session-expired"
      : !online ? "offline"
      : phases.includes("syncing") ? "syncing"
      : phases.includes("conflict") ? "conflict"
      : phases.includes("terminal") ? "terminal"
      : phases.includes("retry") || retries.size ? "retry"
      : "idle";
    if (phase === state.phase && drafts === state.drafts && summaries === state.summaries && listFailed === state.listFailed) return;
    state = { phase, drafts, summaries, listFailed };
    for (const notify of listeners) notify();
  }

  function setDraftPhase(id: string, phase: DraftSyncPhase) {
    if ((state.drafts[id] ?? "idle") === phase) {
      publish();
      return;
    }
    const drafts = { ...state.drafts };
    if (phase === "idle") delete drafts[id];
    else drafts[id] = phase;
    publish(drafts);
  }

  function cancelRetry(key: string) {
    clearTimeout(retries.get(key)?.timer);
    retries.delete(key);
  }

  function stopRetries() {
    for (const key of retries.keys()) cancelRetry(key);
  }

  function canRequest() {
    return running && online && !expired && !closing && !closed && store.canWrite();
  }

  function retry(key: string, work: () => void, error?: DraftRequestError) {
    if (!running || !canRequest()) return;
    const previous = retries.get(key);
    if (previous?.timer) return;
    const attempt = previous?.attempt ?? 0;
    const timer = setTimeout(() => {
      retries.set(key, { attempt: attempt + 1 });
      if (canRequest()) work();
    }, draftRetryDelay(attempt, error?.retryAfter ?? 0));
    retries.set(key, { attempt, timer });
    publish();
  }

  function expireSession() {
    expired = true;
    stopRetries();
    publish();
  }

  function resumeSession() {
    if (!expired || closed) return;
    expired = false;
    publish();
    if (running) refreshWorkspace();
  }

  function run(key: string, id: string | null, work: () => Promise<void>): Promise<void> {
    const active = tasks.get(key);
    if (active) return active;
    if (!canRequest() || retries.get(key)?.timer) return Promise.resolve();

    const task = store.withSyncLock(id, async () => {
      if (canRequest()) await work();
    }).catch((error: unknown) => {
      if (error instanceof DraftRequestError && error.status === 401) expireSession();
      else {
        if (key === "list") publish(state.drafts, state.summaries, true);
        if (key.startsWith("write:") && id) setDraftPhase(id, "retry");
        retry(key, () => restartTask(key, id), error instanceof DraftRequestError ? error : undefined);
      }
    }).finally(() => { tasks.delete(key); });
    tasks.set(key, task);
    return task;
  }

  function restartTask(key: string, id: string | null) {
    if (!id) void refreshList();
    else if (key.startsWith("write:")) void send(id);
    else void refresh(id);
  }

  async function writeFailed(id: string, mutation: FrozenMutation, error: unknown) {
    if (!(error instanceof DraftRequestError)) throw error;
    if (error.status === 401 || error.status === 0 || error.status === 408 || error.status === 429 || error.status >= 500) {
      throw error;
    }
    const key = "write:" + id;
    cancelRetry(key);
    const remote = error.payload?.current;
    if (error.status === 409 && error.payload?.code === "STALE_REVISION") {
      if (remote?.draftId !== id || remote.revision <= mutation.request.baseRevision) throw new DraftRequestError(503);
      await store.recordConflict(id, mutation, remote);
      return true;
    }
    await store.recordTerminal(id, terminalCode(error) ?? "WRITE_REJECTED");
    setDraftPhase(id, "terminal");
    if (error.payload?.code === "DRAFT_SUBMITTED" || error.payload?.code === "DRAFT_DELETED") void refreshList();
    return false;
  }

  function send(id: string): Promise<void> {
    const key = "write:" + id;
    return run(key, id, async () => {
      for (let count = 0; count < 4 && canRequest(); count += 1) {
        const mutation = await store.freeze(id);
        if (!mutation) {
          const local = await store.read(id);
          cancelRetry(key);
          setDraftPhase(id, local?.terminal ? "terminal" : local?.conflict ? "conflict" : "idle");
          return;
        }

        setDraftPhase(id, "syncing");
        try {
          const acknowledged = await network.write(id, mutation);
          await store.acknowledge(id, mutation, acknowledged);
          cancelRetry(key);
        } catch (error) {
          if (!await writeFailed(id, mutation, error)) return;
        }
      }

      setDraftPhase(id, "idle");
      // Yield the account lock before draining edits made during a long write streak.
      retry(key, () => void send(id));
    });
  }

  function refresh(rawId: string, retryNow = false): Promise<void> {
    const parsed = draftIdSchema.safeParse(rawId);
    if (!parsed.success) return Promise.resolve();
    const id = parsed.data;
    const key = "get:" + id;
    if (retryNow) cancelRetry(key);
    return run(key, id, async () => {
      try {
        const remote = await network.get(id);
        await store.acceptRemote(remote.checkpoint, remote.status);
        if (remote.status === "submitted") setDraftPhase(id, "terminal");
      } catch (error) {
        if (!(error instanceof DraftRequestError)) throw error;
        const terminal = terminalCode(error);
        if (!terminal) throw error;
        const local = await store.read(id);
        if (terminal !== "DRAFT_NOT_FOUND" || local?.acknowledged) {
          await store.recordTerminal(id, terminal);
          const remaining = await store.read(id);
          setDraftPhase(id, remaining?.terminal ? "terminal" : "idle");
        }
      }
      cancelRetry(key);
      publish();
    });
  }

  function refreshList(): Promise<void> {
    return run("list", null, async () => {
      const { drafts } = await network.list();
      cancelRetry("list");
      publish(state.drafts, drafts, false);
      const rows = await store.list();
      const summariesById = new Map(drafts.map((draft) => [draft.draftId, draft]));
      const localsById = new Map(rows.map((draft) => [draft.draftId, draft]));
      // Do not wait for another shared account lock while this one is held.
      for (const summary of drafts) {
        const local = localsById.get(summary.draftId);
        if (!local || summary.revision > (local.acknowledged?.revision ?? 0)) void refresh(summary.draftId);
      }
      for (const row of rows) {
        if (row.acknowledged && !summariesById.has(row.draftId)) void refresh(row.draftId);
      }
    });
  }

  function sync(id: string) {
    if (!draftIdSchema.safeParse(id).success) return Promise.resolve();
    cancelRetry("write:" + id);
    return send(id);
  }

  function chooseConflict(id: string, comparison: ConflictComparison, field: ConflictField, side: ConflictSide) {
    if (closed || closing || !store.canWrite() || !draftIdSchema.safeParse(id).success) return Promise.resolve(false);
    return store.chooseConflict(id, comparison, field, side);
  }

  async function resolveConflict(id: string, comparison: ConflictComparison, expectedChoices: ConflictChoices) {
    if (!canRequest() || !draftIdSchema.safeParse(id).success || !await store.resolveConflict(id, comparison, expectedChoices)) return false;
    const active = tasks.get("write:" + id);
    if (active) void active.then(() => sync(id));
    else void sync(id);
    return true;
  }

  function retryList() {
    cancelRetry("list");
    return refreshList();
  }

  function readLocal(): Promise<LocalDraft[]> {
    if (!store.canWrite()) return Promise.resolve([]);
    return store.list();
  }

  async function flush() {
    if (!store.canWrite()) return false;
    const drain = async () => {
      const pending = (await readLocal()).filter(hasPending);
      if (pending.length && canRequest()) await Promise.all(pending.map(({ draftId }) => sync(draftId)));
      return !(await readLocal()).some(hasPending);
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        drain().catch(() => false),
        new Promise<false>((resolve) => { timer = setTimeout(() => resolve(false), maxFlushTime); }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function verifyOwner() {
    if (!expired || !online || checkingOwner || closing || closed) return;
    checkingOwner = true;
    try {
      const response = await fetch("/api/workspace-session", {
        cache: "no-store",
        credentials: "same-origin",
        redirect: "error",
        signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) return;
      const result: unknown = await response.json();
      if (result && typeof result === "object" && "ownerId" in result && result.ownerId === ownerId) resumeSession();
    } catch {
      // Keep the queue paused until a same-account session has been verified.
    } finally {
      checkingOwner = false;
    }
  }

  function queue(id: string) {
    if (!canRequest() || retries.get("write:" + id)?.timer) return;
    void store.read(id).then((draft) => {
      if (draft?.terminal) setDraftPhase(id, "terminal");
      else if (draft?.dirty || draft?.outbox || draft?.conflict) void send(id);
      else if (!tasks.has("write:" + id)) setDraftPhase(id, "idle");
    }).catch(() => {});
  }

  function refreshWorkspace() {
    if (!online || closing || closed) return;
    if (expired) {
      void verifyOwner();
      return;
    }
    if (!store.canWrite()) return;
    void refreshList();
    for (const id of tracked.keys()) void refresh(id);
    void readLocal().then((rows) => {
      for (const draft of rows) queue(draft.draftId);
    }).catch(() => {});
  }

  function start() {
    if (running) return () => {};
    running = true;
    online = navigator.onLine;
    publish();

    function onOnline() {
      online = true;
      publish();
      refreshWorkspace();
    }
    function onOffline() {
      online = false;
      stopRetries();
      publish();
    }
    function onVisible() {
      if (document.visibilityState === "visible") refreshWorkspace();
    }

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("focus", refreshWorkspace);
    document.addEventListener("visibilitychange", onVisible);
    const timer = setInterval(onVisible, pollInterval);
    const unsubscribe = store.subscribe(queue);
    refreshWorkspace();

    return () => {
      running = false;
      stopRetries();
      clearInterval(timer);
      unsubscribe();
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("focus", refreshWorkspace);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }

  function track(id: string) {
    tracked.set(id, (tracked.get(id) ?? 0) + 1);
    void refresh(id);
    return () => {
      const count = tracked.get(id) ?? 1;
      if (count > 1) tracked.set(id, count - 1);
      else tracked.delete(id);
    };
  }

  async function discard() {
    closing = true;
    try {
      await store.clearAccount();
      closed = true;
      stopRetries();
      publish({}, [], false);
    } finally {
      closing = false;
    }
  }

  function holdEdits(): () => void {
    if (!store.canWrite()) return () => {};
    let release = () => {};
    const finished = new Promise<void>((resolve) => { release = resolve; });
    void navigator.locks.request(editLock, { mode: "shared" }, () => finished).catch(() => {});
    return release;
  }

  async function signOut(commit: () => Promise<void>, force = false) {
    if (closed || closing || signingOut) return false;
    signingOut = true;

    async function finish() {
      if (!force && !await flush()) return false;
      closing = true;
      const committed = await store.clearAccount(async () => {
        if (!force && (await readLocal()).some(hasPending)) return false;
        await commit();
        return true;
      });
      if (committed) {
        closed = true;
        stopRetries();
        publish({}, [], false);
      }
      return committed;
    }

    try {
      if (force) return await finish();
      if (!store.canWrite()) return false;
      // Wait for other editors to persist debounced text before examining the durable queue.
      return await navigator.locks.request(editLock, { signal: AbortSignal.timeout(4_000) }, finish);
    } catch (error) {
      if (error instanceof DOMException && (error.name === "TimeoutError" || error.name === "AbortError")) return false;
      throw error;
    } finally {
      closing = false;
      signingOut = false;
      if (!closed && running) refreshWorkspace();
    }
  }

  return {
    start,
    track,
    refresh,
    refreshList,
    retryList,
    sync,
    chooseConflict,
    resolveConflict,
    flush,
    discard,
    signOut,
    holdEdits,
    expireSession,
    resumeSession,
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
