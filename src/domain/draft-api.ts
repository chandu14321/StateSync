import { z } from "zod";
import {
  CHECKLIST_ITEMS,
  checkpointSchema,
  draftIdSchema,
  revisionSchema,
  stepSchema,
  submissionCheckpointSchema,
  timestampSchema,
} from "./checkpoint";

const mutationIdSchema = z.uuid();
const serverRevisionSchema = revisionSchema.min(1);
const statusSchema = z.enum(["draft", "submitted"]);

const writeIdsSchema = z.strictObject({
  mutationId: mutationIdSchema,
  baseRevision: serverRevisionSchema,
});

const snapshotWriteSchema = z.strictObject({
  mutationId: mutationIdSchema,
  baseRevision: revisionSchema,
  checkpoint: checkpointSchema,
}).refine(({ baseRevision, checkpoint }) => (
  checkpoint.revision === baseRevision && checkpoint.baseRevision === baseRevision
), {
  path: ["checkpoint"],
  message: "The outgoing checkpoint must use the acknowledged base revision.",
});

const createRequestSchema = snapshotWriteSchema.safeExtend({ baseRevision: z.literal(0) });
const syncRequestSchema = snapshotWriteSchema.safeExtend({ baseRevision: serverRevisionSchema });

const acknowledgedCheckpointSchema = checkpointSchema.safeExtend({ revision: serverRevisionSchema })
  .refine(({ revision, baseRevision }) => baseRevision === revision - 1, {
    path: ["baseRevision"],
    message: "The committed checkpoint must record the prior revision.",
  });
const acknowledgementSchema = z.strictObject({ checkpoint: acknowledgedCheckpointSchema });
const createResponseSchema = z.strictObject({
  checkpoint: acknowledgedCheckpointSchema.safeExtend({ revision: z.literal(1) }),
});
const draftSummarySchema = z.strictObject({
  draftId: draftIdSchema,
  title: z.string().max(120),
  revision: serverRevisionSchema,
  status: statusSchema,
  step: stepSchema,
  completedCount: z.int().min(0).max(CHECKLIST_ITEMS.length),
  updatedAt: timestampSchema,
});

const submissionReceiptSchema = z.strictObject({
  submissionId: z.uuid(),
  draftId: draftIdSchema,
  revision: serverRevisionSchema,
  submittedAt: timestampSchema,
});

const draftDetailSchema = z.discriminatedUnion("status", [
  acknowledgementSchema.extend({ status: z.literal("draft") }),
  z.strictObject({
    status: z.literal("submitted"),
    checkpoint: acknowledgedCheckpointSchema.safeExtend({ data: submissionCheckpointSchema.shape.data }),
    receipt: submissionReceiptSchema,
  }),
]).refine((detail) => detail.status === "draft" || (
  detail.receipt.draftId === detail.checkpoint.draftId && detail.receipt.revision === detail.checkpoint.revision
), {
  path: ["receipt"],
  message: "The receipt must identify the submitted checkpoint.",
});

const revisionHistorySchema = z.array(acknowledgedCheckpointSchema).min(1).max(25)
  .refine((revisions) => revisions.every((checkpoint, index) => index === 0 || (
    checkpoint.draftId === revisions[0].draftId && checkpoint.revision < revisions[index - 1].revision
  )), {
    message: "Revision history must contain one draft in strictly newest-first order.",
  });

export const draftApiErrorSchema = z.strictObject({
  code: z.string().min(1),
  message: z.string().min(1),
  current: acknowledgedCheckpointSchema.optional(),
}).refine(({ code, current }) => (code === "STALE_REVISION") === (current !== undefined), {
  path: ["current"],
  message: "Only stale revision responses carry the current checkpoint, and they must include it.",
});

export const draftApiContracts = {
  list: { response: z.strictObject({ drafts: z.array(draftSummarySchema) }) },
  create: { request: createRequestSchema, response: createResponseSchema },
  get: { response: draftDetailSchema },
  update: { request: syncRequestSchema, response: acknowledgementSchema },
  resolve: { request: syncRequestSchema, response: acknowledgementSchema },
  revisions: { response: z.strictObject({
    revisions: revisionHistorySchema,
  }) },
  submit: { request: writeIdsSchema, response: z.strictObject({ receipt: submissionReceiptSchema }) },
  delete: { request: writeIdsSchema, response: z.strictObject({
    draftId: draftIdSchema,
    deletedAt: timestampSchema,
  }) },
} as const;

type DraftApiContracts = typeof draftApiContracts;
export type DraftApiOperation = keyof DraftApiContracts;
export type DraftApiWriteOperation = {
  [Operation in DraftApiOperation]: DraftApiContracts[Operation] extends { request: z.ZodType }
    ? Operation
    : never;
}[DraftApiOperation];

export type DraftApiRequest<Operation extends DraftApiWriteOperation> = z.infer<DraftApiContracts[Operation]["request"]>;
export type DraftApiResponse<Operation extends DraftApiOperation> = z.infer<DraftApiContracts[Operation]["response"]>;
export type DraftApiError = z.infer<typeof draftApiErrorSchema>;