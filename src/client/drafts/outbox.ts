import type { Checkpoint } from "@/domain/checkpoint";
import type { DraftApiRequest } from "@/domain/draft-api";
import { mergeConflict } from "./conflicts";

export type FrozenMutation = { localEditCount: number } & (
  | { operation: "create"; request: DraftApiRequest<"create"> }
  | { operation: "update"; request: DraftApiRequest<"update"> }
  | { operation: "resolve"; request: DraftApiRequest<"resolve">; localBeforeResolve: Checkpoint }
);

export type DraftTerminal = "DRAFT_DELETED" | "DRAFT_SUBMITTED" | "DRAFT_NOT_FOUND" | "WRITE_REJECTED";

export type SyncMetadata = {
  acknowledged: Checkpoint | null;
  dirty: boolean;
  localEditCount: number;
  outbox: FrozenMutation | null;
};

export function freezeDraftMutation(
  draft: SyncMetadata,
  working: Checkpoint,
  mutationId: string,
): FrozenMutation {
  const baseRevision = draft.acknowledged?.revision ?? 0;
  const checkpoint = { ...working, revision: baseRevision, baseRevision };
  const envelope = { localEditCount: draft.localEditCount };

  if (baseRevision === 0) {
    return { ...envelope, operation: "create", request: { mutationId, baseRevision, checkpoint } };
  }
  return { ...envelope, operation: "update", request: { mutationId, baseRevision, checkpoint } };
}

export function applyDraftAcknowledgement(
  draft: SyncMetadata,
  working: Checkpoint | null,
  mutation: FrozenMutation,
  confirmed: Checkpoint,
): { acknowledged: Checkpoint; working: Checkpoint | null; dirty: boolean } | null {
  if (draft.outbox?.request.mutationId !== mutation.request.mutationId
    || confirmed.draftId !== mutation.request.checkpoint.draftId
    || confirmed.revision !== mutation.request.baseRevision + 1) return null;

  const acknowledged = draft.acknowledged && draft.acknowledged.revision >= confirmed.revision
    ? draft.acknowledged
    : confirmed;
  const dirty = !working || draft.localEditCount > mutation.localEditCount;
  const newerWorking = working && (dirty && mutation.operation === "resolve"
    ? mergeConflict(mutation.localBeforeResolve, working, acknowledged).checkpoint
    : { ...working, revision: acknowledged.revision, baseRevision: acknowledged.revision });
  return {
    acknowledged,
    working: dirty ? newerWorking : acknowledged,
    dirty,
  };
}
