import { createHash, randomInt } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { checklistIdSchema, submissionCheckpointSchema, type Checkpoint } from "@/domain/checkpoint";
import { draftApiContracts, type DraftApiError, type DraftApiRequest } from "@/domain/draft-api";
import { Prisma, type PrismaClient } from "../generated/prisma/client";

const revisionLimit = 25;
const writeAttempts = 6;
const operations = {
  create: "CREATE", update: "UPDATE", resolve: "RESOLVE", submit: "SUBMIT", delete: "DELETE",
} as const;

type MutationOperation = keyof typeof operations;
type TerminalOperation = "submit" | "delete";
type WriteOperation = Exclude<MutationOperation, TerminalOperation>;
type TerminalRequest = DraftApiRequest<TerminalOperation>;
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

function requestFingerprint(request: WriteRequest | TerminalRequest): string {
  return createHash("sha256").update(JSON.stringify(canonicalJson(request))).digest("hex");
}

function acknowledged(checkpoint: Prisma.JsonValue) {
  return draftApiContracts.update.response.parse({ checkpoint }).checkpoint;
}

class RetryDraftWrite extends Error {}

function retryableWrite(error: unknown): boolean {
  if (error instanceof RetryDraftWrite) return true;
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return ["P2002", "P2034"].includes(error.code);
  }

  // The PostgreSQL adapter can surface COMMIT conflicts before Prisma maps them.
  if (!(error instanceof Error) || error.name !== "DriverAdapterError") return false;
  const cause = error.cause as { originalCode?: string } | undefined;
  return cause?.originalCode === "40001" || cause?.originalCode === "40P01" || cause?.originalCode === "23505";
}

async function matchingReceipt(
  tx: Transaction,
  ownerId: string,
  draftId: string,
  operation: MutationOperation,
  mutationId: string,
  fingerprint: string,
): Promise<Prisma.JsonValue | undefined> {
  const receipt = await tx.mutationReceipt.findUnique({
    where: { ownerId_mutationId: { ownerId, mutationId } },
  });
  if (!receipt) return undefined;
  if (receipt.draftId !== draftId || receipt.operation !== operations[operation] ||
    receipt.fingerprint !== fingerprint) throw idReused();
  return receipt.outcome;
}

function requireRevision(draft: { revision: number; checkpoint: Prisma.JsonValue }, baseRevision: number) {
  if (draft.revision !== baseRevision) {
    throw new DraftFailure(409, {
      code: "STALE_REVISION", message: "The current draft revision has changed.", current: acknowledged(draft.checkpoint),
    });
  }
}

async function appendRevision(tx: Transaction, checkpoint: Checkpoint) {
  const { draftId, revision } = checkpoint;
  await tx.draftRevision.create({ data: { draftId, revision, checkpoint } });
  if (revision > revisionLimit) {
    await tx.draftRevision.deleteMany({ where: { draftId, revision: { lte: revision - revisionLimit } } });
  }
}

async function runWrite<T>(db: PrismaClient, apply: (tx: Transaction) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.$transaction(apply, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (attempt >= writeAttempts || !retryableWrite(error)) throw error;
      const backoff = Math.min(10 * 2 ** (attempt - 1), 80);
      await delay(backoff + randomInt(backoff));
    }
  }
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

  const receipt = await matchingReceipt(tx, ownerId, draftId, operation, request.mutationId, fingerprint);
  if (receipt !== undefined) {
    if (!draft) throw notFound();
    return draftApiContracts.update.response.parse(receipt);
  }

  if (draft?.status === "SUBMITTED") throw draftSubmitted();
  if (draft && operation === "create") {
    throw new DraftFailure(409, { code: "DRAFT_EXISTS", message: "This draft already exists." });
  }
  if (draft) requireRevision(draft, request.baseRevision);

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

  await appendRevision(tx, checkpoint);

  const outcome = { checkpoint };
  await tx.mutationReceipt.create({
    data: { ownerId, draftId, mutationId: request.mutationId, operation: operations[operation], fingerprint, outcome },
  });
  return outcome;
}

async function terminalTransaction(
  tx: Transaction,
  ownerId: string,
  operation: TerminalOperation,
  draftId: string,
  request: TerminalRequest,
  fingerprint: string,
) {
  const { mutationId, baseRevision } = request;
  const draft = await tx.draft.findFirst({
    where: { id: draftId, ownerId },
    select: { status: true, revision: true, checkpoint: true },
  });

  if (!draft) {
    const failure = await missingDraft(tx, ownerId, draftId);
    if (operation === "delete" && failure.status === 410) {
      const receipt = await matchingReceipt(tx, ownerId, draftId, operation, mutationId, fingerprint);
      if (receipt !== undefined) return draftApiContracts.delete.response.parse(receipt);
    }
    throw failure;
  }

  const receipt = await matchingReceipt(tx, ownerId, draftId, operation, mutationId, fingerprint);
  if (receipt !== undefined) return draftApiContracts[operation].response.parse(receipt);
  if (operation === "submit" && draft.status === "SUBMITTED") throw draftSubmitted();
  requireRevision(draft, baseRevision);

  const now = new Date();
  const target = { id: draftId, ownerId, revision: baseRevision, status: draft.status };

  if (operation === "delete") {
    const deleted = await tx.draft.deleteMany({ where: target });
    if (deleted.count !== 1) throw new RetryDraftWrite();

    // The draft FK cascades remove its snapshots and submission.
    await tx.mutationReceipt.deleteMany({ where: { ownerId, draftId } });
    await tx.deletedDraft.create({ data: { draftId, ownerId, deletedAt: now } });
    const outcome = { draftId, deletedAt: now.toISOString() };
    await tx.mutationReceipt.create({
      data: { ownerId, draftId, mutationId, operation: "DELETE", fingerprint, outcome },
    });
    return outcome;
  }

  const valid = submissionCheckpointSchema.safeParse(acknowledged(draft.checkpoint));
  if (!valid.success) {
    throw new DraftFailure(422, { code: "INVALID_INPUT", message: "Complete the campaign brief before submitting." });
  }

  const revision = baseRevision + 1;
  const checkpoint = { ...valid.data, baseRevision, revision, updatedAt: now.toISOString() };
  const updated = await tx.draft.updateMany({
    where: target,
    data: { status: "SUBMITTED", revision, checkpoint, updatedAt: now },
  });
  if (updated.count !== 1) throw new RetryDraftWrite();

  await appendRevision(tx, checkpoint);
  const submission = await tx.submission.create({
    data: { draftId, revision, checkpoint, submittedAt: now },
    select: { id: true },
  });
  const outcome = { receipt: { submissionId: submission.id, draftId, revision, submittedAt: now.toISOString() } };
  await tx.mutationReceipt.create({
    data: { ownerId, draftId, mutationId, operation: "SUBMIT", fingerprint, outcome },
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
      if (Object.values(request.checkpoint.data.brief).some((text) => !text.isWellFormed() || text.includes("\0"))) {
        throw new DraftFailure(422, { code: "INVALID_INPUT", message: "The draft contains unsupported text." });
      }
      const fingerprint = requestFingerprint(request);
      return runWrite(db, (tx) => writeTransaction(tx, ownerId, operation, request, fingerprint));
    },

    async terminal(operation: TerminalOperation, draftId: string, input: TerminalRequest) {
      const request = draftApiContracts[operation].request.parse(input);
      const fingerprint = requestFingerprint(request);
      return runWrite(db, (tx) => terminalTransaction(tx, ownerId, operation, draftId, request, fingerprint));
    },
  };
}