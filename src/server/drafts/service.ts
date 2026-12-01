import { createHash } from "node:crypto";
import { checklistIdSchema, type Checkpoint } from "@/domain/checkpoint";
import { draftApiContracts, type DraftApiError, type DraftApiRequest } from "@/domain/draft-api";
import { Prisma, type PrismaClient } from "../generated/prisma/client";

const revisionLimit = 25;
const writeAttempts = 5;
const operations = { create: "CREATE", update: "UPDATE", resolve: "RESOLVE" } as const;
type WriteOperation = keyof typeof operations;
type WriteRequest = DraftApiRequest<WriteOperation>;
type Transaction = Prisma.TransactionClient;

export class DraftFailure extends Error {
  constructor(readonly status: number, readonly payload: DraftApiError) {
    super(payload.code);
  }
}

function notFound(): DraftFailure {
  return new DraftFailure(404, { code: "NOT_FOUND", message: "Draft not found." });
}

function idReused(): DraftFailure {
  return new DraftFailure(409, { code: "MUTATION_ID_REUSED", message: "This mutation ID was already used." });
}

function draftSubmitted(): DraftFailure {
  return new DraftFailure(409, { code: "DRAFT_SUBMITTED", message: "This draft has been submitted." });
}

async function missingDraft(db: Transaction, ownerId: string, draftId: string): Promise<DraftFailure> {
  const marker = await db.deletedDraft.findFirst({ where: { draftId, ownerId }, select: { draftId: true } });
  return marker
    ? new DraftFailure(410, { code: "DRAFT_DELETED", message: "This draft was deleted." })
    : notFound();
}

function canonicalJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalJson);
  if (value === null || typeof value !== "object") return value;

  return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left < right ? -1 : left === right ? 0 : 1)
    .map(([key, entry]) => [key, canonicalJson(entry)]));
}

function requestFingerprint(request: WriteRequest): string {
  return createHash("sha256").update(JSON.stringify(canonicalJson(request))).digest("hex");
}

function acknowledged(checkpoint: Prisma.JsonValue) {
  return draftApiContracts.update.response.parse({ checkpoint }).checkpoint;
}

class RetryDraftWrite extends Error {}

function retryableWrite(error: unknown): boolean {
  return error instanceof RetryDraftWrite ||
    (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code));
}

async function writeTransaction(
  tx: Transaction,
  ownerId: string,
  operation: WriteOperation,
  request: WriteRequest,
  fingerprint: string,
) {
  const draftId = request.checkpoint.draftId.toLowerCase();
  const draft = await tx.draft.findFirst({
    where: operation === "create" ? { id: draftId } : { id: draftId, ownerId },
    select: { ownerId: true, status: true, revision: true, checkpoint: true },
  });

  if (draft && draft.ownerId !== ownerId) throw notFound();
  if (!draft && operation !== "create") throw await missingDraft(tx, ownerId, draftId);
  if (!draft) {
    // Reserve client-generated IDs permanently, including those deleted by another owner.
    const marker = await tx.deletedDraft.findUnique({ where: { draftId }, select: { ownerId: true } });
    if (marker) {
      if (marker.ownerId !== ownerId) throw notFound();
      throw new DraftFailure(410, { code: "DRAFT_DELETED", message: "This draft was deleted." });
    }
  }

  const receipt = await tx.mutationReceipt.findUnique({
    where: { ownerId_mutationId: { ownerId, mutationId: request.mutationId } },
  });
  if (receipt) {
    if (receipt.draftId !== draftId || receipt.operation !== operations[operation] ||
      receipt.fingerprint !== fingerprint) throw idReused();
    if (!draft) throw notFound();
    return draftApiContracts.update.response.parse(receipt.outcome);
  }

  if (draft?.status === "SUBMITTED") throw draftSubmitted();
  if (draft && operation === "create") {
    throw new DraftFailure(409, { code: "DRAFT_EXISTS", message: "This draft already exists." });
  }
  if (draft && draft.revision !== request.baseRevision) {
    throw new DraftFailure(409, {
      code: "STALE_REVISION", message: "This draft has a newer revision.", current: acknowledged(draft.checkpoint),
    });
  }

  const updatedAt = new Date();
  const checkpoint: Checkpoint = {
    ...request.checkpoint,
    draftId,
    baseRevision: request.baseRevision,
    revision: request.baseRevision + 1,
    updatedAt: updatedAt.toISOString(),
  };
  const data = { checkpoint, revision: checkpoint.revision, title: checkpoint.data.brief.name, updatedAt };
  if (operation === "create") {
    await tx.draft.create({ data: { ...data, id: draftId, ownerId } });
  } else {
    const updated = await tx.draft.updateMany({
      where: { id: draftId, ownerId, status: "DRAFT", revision: request.baseRevision },
      data,
    });
    if (updated.count !== 1) throw new RetryDraftWrite();
  }

  await tx.draftRevision.create({ data: { draftId, revision: checkpoint.revision, checkpoint } });
  if (checkpoint.revision > revisionLimit) {
    await tx.draftRevision.deleteMany({ where: { draftId, revision: { lte: checkpoint.revision - revisionLimit } } });
  }

  const outcome = { checkpoint };
  await tx.mutationReceipt.create({
    data: { ownerId, draftId, mutationId: request.mutationId, operation: operations[operation], fingerprint, outcome },
  });
  return outcome;
}

export function createDraftService(db: PrismaClient, ownerId: string) {
  return {
    async list() {
      const drafts = await db.draft.findMany({
        where: { ownerId },
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        select: { id: true, title: true, status: true, revision: true, checkpoint: true, updatedAt: true },
      });
      return draftApiContracts.list.response.parse({
        drafts: drafts.map((draft) => {
          const checkpoint = acknowledged(draft.checkpoint);
          return {
            draftId: draft.id, title: draft.title, status: draft.status === "DRAFT" ? "draft" : "submitted",
            revision: draft.revision, step: checkpoint.view.step,
            completedCount: checklistIdSchema.options.filter((item) => checkpoint.data.checklist[item]).length,
            updatedAt: draft.updatedAt.toISOString(),
          };
        }),
      });
    },

    async get(draftId: string) {
      return db.$transaction(async (tx) => {
        const draft = await tx.draft.findFirst({
          where: { id: draftId, ownerId },
          select: { status: true, checkpoint: true, submission: {
            select: { id: true, draftId: true, revision: true, submittedAt: true },
          } },
        });
        if (!draft) throw await missingDraft(tx, ownerId, draftId);
        const { submission } = draft;
        if (draft.status === "SUBMITTED" && !submission) throw new Error("Missing submission receipt.");
        return draftApiContracts.get.response.parse({
          status: draft.status === "DRAFT" ? "draft" : "submitted",
          checkpoint: draft.checkpoint,
          ...(submission && draft.status === "SUBMITTED" ? { receipt: {
            submissionId: submission.id, draftId: submission.draftId, revision: submission.revision,
            submittedAt: submission.submittedAt.toISOString(),
          } } : {}),
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    },

    async revisions(draftId: string) {
      return db.$transaction(async (tx) => {
        const draft = await tx.draft.findFirst({
          where: { id: draftId, ownerId },
          select: { revisions: {
            orderBy: { revision: "desc" }, take: revisionLimit, select: { checkpoint: true },
          } },
        });
        if (!draft) throw await missingDraft(tx, ownerId, draftId);
        return draftApiContracts.revisions.response.parse({
          revisions: draft.revisions.map(({ checkpoint }) => checkpoint),
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    },

    async write(operation: WriteOperation, input: WriteRequest) {
      const request = draftApiContracts[operation].request.parse(input);
      const fingerprint = requestFingerprint(request);
      for (let attempt = 1; ; attempt++) {
        try {
          return await db.$transaction(
            (tx) => writeTransaction(tx, ownerId, operation, request, fingerprint),
            { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
          );
        } catch (error) {
          if (attempt >= writeAttempts || !retryableWrite(error)) throw error;
        }
      }
    },
  };
}