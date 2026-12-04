import {
  checkpointSchema,
  createLocalCheckpoint,
  draftIdSchema,
  restoreCheckpoint,
  type CampaignBrief,
  type Checkpoint,
} from "@/domain/checkpoint";
import {
  mergeConflict,
  retainConflictSuggestions,
  type ConflictChoices,
  type ConflictComparison,
  type ConflictField,
  type ConflictSide,
  type ConflictSnapshots,
} from "./conflicts";
import {
  applyDraftAcknowledgement,
  freezeDraftMutation,
  type DraftTerminal,
  type FrozenMutation,
  type SyncMetadata,
} from "./outbox";

const DATABASE_NAME = "statesync-local-drafts";
const DATABASE_VERSION = 1;
const DRAFTS = "drafts";
const ACCOUNT_RECENCY = "account-recency";

export type DraftChanges = {
  brief?: Partial<CampaignBrief>;
  checklist?: Partial<Checkpoint["data"]["checklist"]>;
  view?: Partial<Checkpoint["view"]>;
};

export type LocalDraft = SyncMetadata & {
  draftId: string;
  checkpoint: Checkpoint | null;
  problem: "unsupported-version" | "invalid" | null;
  conflict: Checkpoint | null;
  conflictSnapshots: ConflictSnapshots | null;
  review: ConflictReview | null;
  terminal: DraftTerminal | null;
};

type ConflictReview = {
  choices: ConflictChoices;
  suggestions: ConflictChoices;
  requiresReviewAgain: boolean;
};

const initialReview: ConflictReview = { choices: {}, suggestions: {}, requiresReviewAgain: false };

type StoredLocalDraft = SyncMetadata & {
  conflict: unknown;
  review?: ConflictReview | null;
  terminal?: DraftTerminal | null;
  ownerId: string;
  draftId: string;
  updatedAt: string;
  working: unknown;
  lastSupported: unknown;
};

function supportedCopy(raw: unknown, draftId: string): Checkpoint | null {
  const restored = restoreCheckpoint(raw);
  return restored.status === "restored" && restored.checkpoint.draftId === draftId
    ? restored.checkpoint
    : null;
}

function comparisonCheckpoint(checkpoint: Checkpoint, raw: unknown): ConflictSnapshots["local"] {
  // Restoration supplies navigation defaults, but a legacy invalid reference must not become a review option.
  const view = typeof raw === "object" && raw !== null && "view" in raw ? raw.view : undefined;
  return { ...checkpoint, view };
}

export function inspectLocalDraft(row: StoredLocalDraft): LocalDraft {
  const { draftId, dirty, localEditCount, outbox, conflict } = row;
  const acknowledged = supportedCopy(row.acknowledged, draftId);
  const restored = restoreCheckpoint(row.working);
  const working = restored.status === "restored" && restored.checkpoint.draftId === draftId
    ? restored.checkpoint
    : null;
  const remote = supportedCopy(conflict, draftId);

  return {
    draftId,
    checkpoint: working ?? supportedCopy(row.lastSupported, draftId) ?? acknowledged,
    problem: working ? null : restored.status === "unsupported-version" ? restored.status : "invalid",
    acknowledged,
    dirty,
    localEditCount,
    outbox,
    conflict: remote,
    conflictSnapshots: acknowledged && working && remote ? {
      base: comparisonCheckpoint(acknowledged, row.acknowledged),
      local: comparisonCheckpoint(working, row.working),
      remote: comparisonCheckpoint(remote, conflict),
    } : null,
    review: remote ? row.review ?? initialReview : null,
    terminal: row.terminal ?? null,
  };
}

export function mergeLocalChanges(
  current: Checkpoint,
  changes: DraftChanges,
  updatedAt: string,
): Checkpoint {
  const view = { ...current.view, ...changes.view };
  if (view.scrollAnchorId === undefined) delete view.scrollAnchorId;

  return checkpointSchema.parse({
    ...current,
    baseRevision: current.revision,
    updatedAt,
    data: {
      brief: { ...current.data.brief, ...changes.brief },
      checklist: { ...current.data.checklist, ...changes.checklist },
    },
    view,
  });
}

export function prepareLocalSave(
  current: StoredLocalDraft,
  changes: DraftChanges,
  updatedAt: string,
): StoredLocalDraft & { working: Checkpoint } {
  const { problem, checkpoint, conflictSnapshots, review } = inspectLocalDraft(current);
  if (problem || !checkpoint || current.terminal) {
    throw new Error("This draft must be recovered before it can be edited.");
  }

  const working = mergeLocalChanges(checkpoint, changes, updatedAt);
  const saved = {
    ...current,
    updatedAt,
    working,
    lastSupported: working,
    dirty: true,
    localEditCount: current.localEditCount + 1,
  };
  if (!review || !conflictSnapshots || current.outbox?.operation === "resolve") return saved;

  const { base, local, remote } = conflictSnapshots;
  const previous = mergeConflict(base, local, remote).conflicts;
  const next = mergeConflict(base, working, remote).conflicts;
  const unchanged = next.filter((row) => previous.some((before) =>
    before.field === row.field && before.local === row.local && before.remote === row.remote));
  return {
    ...saved,
    review: {
      ...review,
      choices: retainConflictSuggestions(previous, unchanged, review.choices),
      suggestions: retainConflictSuggestions(previous, next, review.suggestions),
    },
  };
}

function matchesComparison(draft: LocalDraft, comparison: ConflictComparison): boolean {
  return !draft.terminal && draft.outbox?.operation !== "resolve"
    && draft.localEditCount === comparison.localEditCount
    && draft.conflict?.revision === comparison.remoteRevision;
}

export function freezeConflictResolution(draft: LocalDraft, explicit: boolean, expectedChoices?: ConflictChoices): FrozenMutation | null {
  const { checkpoint, conflictSnapshots, localEditCount, review } = draft;
  if (!checkpoint || !conflictSnapshots || !review) return null;
  const { base, local, remote } = conflictSnapshots;
  const result = mergeConflict(base, local, remote, review.choices);
  if (!result.complete || (!explicit && (review.requiresReviewAgain || result.conflicts.length > 0))) return null;
  if (expectedChoices && result.conflicts.some(({ field }) => expectedChoices[field] !== review.choices[field])) return null;

  return {
    operation: "resolve",
    localEditCount,
    localBeforeResolve: checkpoint,
    request: {
      mutationId: crypto.randomUUID(),
      baseRevision: remote.revision,
      checkpoint: result.checkpoint,
    },
  };
}

export function prepareConflictAfterStale(
  current: StoredLocalDraft,
  mutation: FrozenMutation,
  remote: Checkpoint,
): StoredLocalDraft {
  if (current.terminal || current.outbox?.request.mutationId !== mutation.request.mutationId
    || remote.draftId !== current.draftId || remote.revision <= mutation.request.baseRevision) return current;
  if (mutation.operation !== "resolve") return { ...current, conflict: remote, review: initialReview };

  const previous = inspectLocalDraft(current);
  const next = { ...current, outbox: null, conflict: remote };
  const comparisons = inspectLocalDraft(next).conflictSnapshots;
  let suggestions: ConflictChoices = {};
  if (previous.conflictSnapshots && previous.review && comparisons) {
    const { base, remote: previousRemote } = previous.conflictSnapshots;
    const before = mergeConflict(base, mutation.localBeforeResolve, previousRemote).conflicts;
    const after = mergeConflict(comparisons.base, comparisons.local, comparisons.remote).conflicts;
    suggestions = retainConflictSuggestions(before, after, {
      ...previous.review.suggestions,
      ...previous.review.choices,
    });
  }
  return { ...next, review: { choices: {}, suggestions, requiresReviewAgain: true } };
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    let blocked = false;
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(DRAFTS, { keyPath: ["ownerId", "draftId"] });
      store.createIndex(ACCOUNT_RECENCY, ["ownerId", "updatedAt"]);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      blocked = true;
      reject(new Error("The draft database is blocked by another tab."));
    };
    request.onsuccess = () => {
      const database = request.result;
      if (blocked) {
        database.close();
        return;
      }
      database.onversionchange = () => database.close();
      resolve(database);
    };
  });
}

async function transact<RequestResult, Result>(
  mode: IDBTransactionMode,
  requestRow: (store: IDBObjectStore) => IDBRequest<RequestResult>,
  onRow: (value: RequestResult, store: IDBObjectStore) => Result,
): Promise<Result> {
  const database = await openDatabase();
  try {
    return await new Promise<Result>((resolve, reject) => {
      const transaction = database.transaction(
        DRAFTS,
        mode,
        mode === "readwrite" ? { durability: "strict" } : undefined,
      );
      const store = transaction.objectStore(DRAFTS);
      let result: Result;
      let failure: unknown;

      function abort(error: unknown) {
        failure = error;
        transaction.abort();
      }

      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(failure ?? transaction.error ?? new Error("Draft transaction aborted."));

      try {
        const request = requestRow(store);
        request.onsuccess = () => {
          try {
            result = onRow(request.result, store);
          } catch (error) {
            abort(error);
          }
        };
      } catch (error) {
        abort(error);
      }
    });
  } finally {
    database.close();
  }
}

function coordinationAvailable(): boolean {
  return typeof indexedDB !== "undefined"
    && typeof navigator !== "undefined"
    && typeof navigator.locks?.request === "function"
    && typeof BroadcastChannel === "function";
}

export function localDraftStore(ownerId: string) {
  const channelName = JSON.stringify([DATABASE_NAME, ownerId]);
  const accountLock = JSON.stringify([DATABASE_NAME, ownerId, "account"]);

  function getRow(draftId: string) {
    return (store: IDBObjectStore): IDBRequest<StoredLocalDraft | undefined> => store.get([ownerId, draftId]);
  }

  function accountRange() {
    return IDBKeyRange.bound([ownerId, ""], [ownerId, "\uffff"]);
  }

  function announce(draftIds: string[]) {
    if (!draftIds.length) return;
    try {
      const channel = new BroadcastChannel(channelName);
      try {
        for (const id of draftIds) channel.postMessage(id);
      } finally {
        channel.close();
      }
    } catch {
      // The transaction committed even if this tab cannot announce it.
    }
  }

  async function change(
    draftId: string,
    update: (row: StoredLocalDraft | undefined) => StoredLocalDraft | undefined,
  ): Promise<LocalDraft | null> {
    draftIdSchema.parse(draftId);
    const lockName = JSON.stringify([DATABASE_NAME, ownerId, draftId]);
    return navigator.locks.request(lockName, async () => {
      const { draft, changed } = await transact("readwrite", getRow(draftId), (current, store) => {
        const next = update(current);
        const changed = next !== current;
        if (changed) {
          if (next) store.put(next);
          else store.delete([ownerId, draftId]);
        }
        return { draft: next ? inspectLocalDraft(next) : null, changed };
      });
      if (changed) announce([draftId]);
      return draft;
    });
  }

  function requireCoordination() {
    if (!coordinationAvailable()) {
      throw new Error("This browser cannot safely coordinate local draft writes.");
    }
  }

  async function writeLocal(
    draftId: string,
    update: (row: StoredLocalDraft | undefined) => StoredLocalDraft,
  ): Promise<LocalDraft> {
    requireCoordination();
    return navigator.locks.request(accountLock, { mode: "shared" }, async () => {
      const draft = await change(draftId, update);
      if (!draft) throw new Error("The local draft write did not return a draft.");
      return draft;
    });
  }

  return {
    canWrite: coordinationAvailable,
    create(draftId: string): Promise<LocalDraft> {
      return writeLocal(draftId, (current) => {
        if (current) return current;

        const updatedAt = new Date().toISOString();
        const working = createLocalCheckpoint(draftId, updatedAt);
        const draft = {
          ownerId,
          draftId,
          updatedAt,
          working,
          lastSupported: working,
          acknowledged: null,
          dirty: true,
          localEditCount: 0,
          outbox: null,
          conflict: null,
        };
        return { ...draft, outbox: freezeDraftMutation(draft, working, crypto.randomUUID()) };
      });
    },
    async read(draftId: string): Promise<LocalDraft | null> {
      if (!draftIdSchema.safeParse(draftId).success) return null;

      return transact("readonly", getRow(draftId), (row) => row ? inspectLocalDraft(row) : null);
    },
    latest(): Promise<LocalDraft | null> {
      return transact(
        "readonly",
        (store) => store.index(ACCOUNT_RECENCY).openCursor(accountRange(), "prev"),
        (cursor) => cursor ? inspectLocalDraft(cursor.value) : null,
      );
    },
    list(): Promise<LocalDraft[]> {
      return transact(
        "readonly",
        (store): IDBRequest<StoredLocalDraft[]> => store.index(ACCOUNT_RECENCY).getAll(accountRange()),
        (rows) => rows.reverse().map(inspectLocalDraft),
      );
    },
    save(draftId: string, changes: DraftChanges): Promise<LocalDraft> {
      return writeLocal(draftId, (current) => {
        if (!current) throw new Error("This draft does not exist in the current account.");

        const saved = prepareLocalSave(current, changes, new Date().toISOString());
        if (saved.outbox || saved.conflict) return saved;
        return { ...saved, outbox: freezeDraftMutation(saved, saved.working, crypto.randomUUID()) };
      });
    },
    async withSyncLock<Result>(draftId: string | null, work: () => Promise<Result>): Promise<Result> {
      requireCoordination();
      return navigator.locks.request(accountLock, { mode: "shared" }, () => {
        if (!draftId) return work();
        const lock = JSON.stringify([DATABASE_NAME, ownerId, "sync", draftId]);
        return navigator.locks.request(lock, work);
      });
    },
    async freeze(draftId: string): Promise<FrozenMutation | null> {
      const draft = await change(draftId, (current) => {
        if (!current || current.terminal || current.outbox?.operation === "resolve") return current;
        if (current.conflict) {
          const resolution = freezeConflictResolution(inspectLocalDraft(current), false);
          return resolution ? { ...current, outbox: resolution } : current;
        }
        if (!current.dirty || current.outbox) return current;
        const working = supportedCopy(current.working, draftId);
        return working ? { ...current, outbox: freezeDraftMutation(current, working, crypto.randomUUID()) } : current;
      });
      if (!draft || draft.problem || draft.terminal) return null;
      return !draft.conflict || draft.outbox?.operation === "resolve" ? draft.outbox : null;
    },
    async chooseConflict(draftId: string, comparison: ConflictComparison, field: ConflictField, side: ConflictSide) {
      let accepted = false;
      requireCoordination();
      await navigator.locks.request(accountLock, { mode: "shared" }, () => change(draftId, (current) => {
        if (!current || (side !== "local" && side !== "remote")) return current;
        const draft = inspectLocalDraft(current);
        if (!matchesComparison(draft, comparison) || !draft.conflictSnapshots || !draft.review) return current;
        const { base, local, remote } = draft.conflictSnapshots;
        if (!mergeConflict(base, local, remote).conflicts.some((conflict) => conflict.field === field)) return current;
        accepted = true;
        if (draft.review.choices[field] === side) return current;
        const choices = { ...draft.review.choices, [field]: side };
        return { ...current, review: { ...draft.review, choices } };
      }));
      return accepted;
    },
    async resolveConflict(draftId: string, comparison: ConflictComparison, expectedChoices: ConflictChoices) {
      let accepted = false;
      requireCoordination();
      await navigator.locks.request(accountLock, { mode: "shared" }, () => change(draftId, (current) => {
        if (!current) return current;
        const draft = inspectLocalDraft(current);
        if (!matchesComparison(draft, comparison)) return current;
        const resolution = freezeConflictResolution(draft, true, expectedChoices);
        if (!resolution) return current;
        accepted = true;
        return { ...current, outbox: resolution };
      }));
      return accepted;
    },
    async acknowledge(draftId: string, mutation: FrozenMutation, checkpoint: Checkpoint): Promise<void> {
      await change(draftId, (current) => {
        if (!current || current.terminal || (current.conflict && mutation.operation !== "resolve")) return current;
        const result = applyDraftAcknowledgement(current, supportedCopy(current.working, draftId), mutation, checkpoint);
        if (!result) return current;
        const { working, dirty, acknowledged } = result;
        const next = {
          ...current,
          acknowledged,
          dirty,
          updatedAt: working?.updatedAt ?? current.updatedAt,
          working: working ?? current.working,
          lastSupported: working ?? current.lastSupported,
          outbox: null,
          conflict: null,
          review: null,
        };
        if (!dirty || !working) return next;
        return { ...next, outbox: freezeDraftMutation(next, working, crypto.randomUUID()) };
      });
    },
    async acceptRemote(checkpoint: Checkpoint, status: "draft" | "submitted"): Promise<void> {
      const { draftId } = checkpoint;
      await change(draftId, (current) => {
        if (current?.terminal === "DRAFT_DELETED") return current;
        if (current && (current.dirty || current.outbox || current.conflict || !supportedCopy(current.working, draftId))) {
          if (status !== "submitted" || current.terminal === "DRAFT_SUBMITTED") return current;
          return { ...current, terminal: "DRAFT_SUBMITTED" };
        }
        if (current?.acknowledged && current.acknowledged.revision >= checkpoint.revision) return current;

        return {
          ownerId,
          draftId,
          updatedAt: checkpoint.updatedAt,
          working: checkpoint,
          lastSupported: checkpoint,
          acknowledged: checkpoint,
          dirty: false,
          localEditCount: current?.localEditCount ?? 0,
          outbox: null,
          conflict: null,
          terminal: status === "submitted" ? "DRAFT_SUBMITTED" : null,
        };
      });
    },
    async recordConflict(draftId: string, mutation: FrozenMutation, remote: Checkpoint): Promise<void> {
      await change(draftId, (current) => current ? prepareConflictAfterStale(current, mutation, remote) : current);
    },
    async recordTerminal(draftId: string, terminal: DraftTerminal): Promise<void> {
      await change(draftId, (current) => {
        if (!current || current.terminal === terminal) return current;
        if (terminal === "DRAFT_DELETED" && !current.dirty && !current.outbox && !current.conflict) return undefined;
        return { ...current, terminal };
      });
    },
    async clearAccount(approve: () => Promise<boolean> = async () => true): Promise<boolean> {
      requireCoordination();
      return navigator.locks.request(accountLock, async () => {
        if (!await approve()) return false;
        const ids = await transact(
          "readwrite",
          (store) => store.getAllKeys(accountRange()),
          (keys, store) => {
            for (const key of keys) store.delete(key);
            return keys.map((key) => (key as [string, string])[1]);
          },
        );
        announce(ids);
        return true;
      });
    },
    subscribe(listener: (draftId: string) => void): () => void {
      if (typeof BroadcastChannel !== "function") return () => {};
      const channel = new BroadcastChannel(channelName);
      channel.onmessage = ({ data }) => {
        const draftId = draftIdSchema.safeParse(data);
        if (draftId.success) listener(draftId.data);
      };
      return () => channel.close();
    },
  };
}
