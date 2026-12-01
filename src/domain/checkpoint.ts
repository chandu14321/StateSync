import { z } from "zod";

export const CHECKLIST_ITEMS = [
  { id: "creative", label: "Draft creative" },
  { id: "audience", label: "Confirm audience" },
  { id: "budget", label: "Review budget" },
  { id: "tracking", label: "Verify tracking" },
  { id: "approval", label: "Request approval" },
] as const;

export const CHECKPOINT_VERSION = 1;
export const DEFAULT_COST_PER_LEAD_INPUT = "500";
export const MAX_AMOUNT_PAISE = 100_000_000;

export const draftIdSchema = z.uuid();
export const revisionSchema = z.int().nonnegative();
export const timestampSchema = z.iso.datetime({ offset: true });
export const stepSchema = z.literal([1, 2, 3]);
export const checklistIdSchema = z.enum(CHECKLIST_ITEMS.map(({ id }) => id));
export type ChecklistId = z.infer<typeof checklistIdSchema>;

const draftBriefSchema = z.strictObject({
  name: z.string().max(120),
  objective: z.string().max(240),
  audience: z.string().max(240),
  notes: z.string().max(2_000),
  budgetInput: z.string().max(32),
  costPerLeadInput: z.string().max(32),
});

export const checkpointViewSchema = z.strictObject({
  step: stepSchema,
  activeItemId: checklistIdSchema,
  scrollAnchorId: checklistIdSchema.optional(),
});

const checkpointDataSchema = z.strictObject({
  brief: draftBriefSchema,
  checklist: z.record(checklistIdSchema, z.boolean()),
});

const checkpointContentSchema = z.strictObject({
  schemaVersion: z.literal(CHECKPOINT_VERSION),
  draftId: draftIdSchema,
  revision: revisionSchema,
  baseRevision: revisionSchema,
  updatedAt: timestampSchema,
  data: checkpointDataSchema,
}).refine(({ revision, baseRevision }) => baseRevision <= revision, {
  path: ["baseRevision"],
  message: "Base revision cannot exceed the checkpoint revision.",
});

export const checkpointSchema = checkpointContentSchema.safeExtend({ view: checkpointViewSchema });

export type Checkpoint = z.infer<typeof checkpointSchema>;
export type CampaignBrief = Checkpoint["data"]["brief"];

export function parseInrPaise(input: string): number | null {
  if (input.length > 32) return null;

  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(input.trim());
  if (!match) return null;

  const paise = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return paise > 0 && paise <= MAX_AMOUNT_PAISE ? paise : null;
}

export function estimateLeads({ budgetInput, costPerLeadInput }: Pick<CampaignBrief, "budgetInput" | "costPerLeadInput">): number | null {
  const budget = parseInrPaise(budgetInput);
  const costPerLead = parseInrPaise(costPerLeadInput);
  if (budget === null || costPerLead === null) return null;

  return Math.floor(budget / costPerLead);
}

const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

export function formatInrPaise(paise: number): string {
  return inrFormatter.format(paise / 100);
}

const submissionBriefSchema = draftBriefSchema.superRefine((brief, context) => {
  for (const field of ["name", "objective", "audience"] as const) {
    if (!brief[field].trim()) {
      context.addIssue({ code: "custom", path: [field], message: "Required for submission." });
    }
  }

  for (const field of ["budgetInput", "costPerLeadInput"] as const) {
    if (parseInrPaise(brief[field]) === null) {
      context.addIssue({
        code: "custom",
        path: [field],
        message: "Enter a positive INR amount up to ₹10,00,000 with at most two decimal places.",
      });
    }
  }
});

export const submissionCheckpointSchema = checkpointSchema.safeExtend({
  data: checkpointDataSchema.extend({ brief: submissionBriefSchema }),
});

export function createLocalCheckpoint(draftId: string, updatedAt: string): Checkpoint {
  return checkpointSchema.parse({
    schemaVersion: CHECKPOINT_VERSION,
    draftId,
    revision: 0,
    baseRevision: 0,
    updatedAt,
    data: {
      brief: {
        name: "",
        objective: "",
        audience: "",
        notes: "",
        budgetInput: "",
        costPerLeadInput: DEFAULT_COST_PER_LEAD_INPUT,
      },
      checklist: { creative: false, audience: false, budget: false, tracking: false, approval: false },
    },
    view: { step: 1, activeItemId: CHECKLIST_ITEMS[0].id },
  });
}

const storedCheckpointSchema = checkpointContentSchema.safeExtend({ view: z.unknown().optional() });
const storedVersionSchema = z.object({ schemaVersion: z.int().positive() });
const storedViewSchema = z.object({
  step: stepSchema.catch(1),
  activeItemId: checklistIdSchema.catch(CHECKLIST_ITEMS[0].id),
  scrollAnchorId: checklistIdSchema.optional().catch(undefined),
});

export type CheckpointRestoreResult =
  | { status: "restored"; checkpoint: Checkpoint }
  | { status: "unsupported-version"; version: number; raw: unknown }
  | { status: "invalid"; raw: unknown };

export function restoreCheckpoint(raw: unknown): CheckpointRestoreResult {
  const header = storedVersionSchema.safeParse(raw);
  if (header.success && header.data.schemaVersion !== CHECKPOINT_VERSION) {
    return { status: "unsupported-version", version: header.data.schemaVersion, raw };
  }

  const stored = storedCheckpointSchema.safeParse(raw);
  if (!stored.success) return { status: "invalid", raw };

  const storedView = storedViewSchema.safeParse(stored.data.view);
  const { step, activeItemId, scrollAnchorId } = storedView.success
    ? storedView.data
    : { step: 1 as const, activeItemId: CHECKLIST_ITEMS[0].id, scrollAnchorId: undefined };
  const view = { step, activeItemId, ...(scrollAnchorId === undefined ? {} : { scrollAnchorId }) };
  return { status: "restored", checkpoint: { ...stored.data, view } };
}