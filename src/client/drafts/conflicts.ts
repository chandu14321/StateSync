import {
  CHECKLIST_ITEMS,
  checklistIdSchema,
  stepSchema,
  type CampaignBrief,
  type Checkpoint,
} from "@/domain/checkpoint";

type ViewField = "step" | "activeItemId";
export type ConflictField = `brief.${keyof CampaignBrief}` | `view.${ViewField}`;
export type ConflictSide = "local" | "remote";
export type ConflictChoices = Partial<Record<ConflictField, ConflictSide>>;
export type ConflictComparison = { localEditCount: number; remoteRevision: number };

type ConflictValue = string | Checkpoint["view"]["step"];
type ConflictRow = { field: ConflictField; local: ConflictValue; remote: ConflictValue };
type ConflictCheckpoint = Omit<Checkpoint, "view"> & { view?: unknown };
export type ConflictSnapshots = { base: ConflictCheckpoint; local: ConflictCheckpoint; remote: ConflictCheckpoint };

const briefFields = ["name", "objective", "audience", "notes", "budgetInput", "costPerLeadInput"] as const;

function viewValue(view: unknown, field: ViewField) {
  return typeof view === "object" && view !== null && field in view
    ? (view as Partial<Record<ViewField, unknown>>)[field]
    : undefined;
}

function selectValue<Value>(base: Value, local: Value, remote: Value, side: ConflictSide = "local"): Value {
  if (local === base) return remote;
  if (remote === base || local === remote) return local;
  return side === "remote" ? remote : local;
}

export function mergeConflict(
  base: ConflictCheckpoint,
  local: ConflictCheckpoint,
  remote: ConflictCheckpoint,
  choices: ConflictChoices = {},
): { checkpoint: Checkpoint; conflicts: ConflictRow[]; complete: boolean } {
  const conflicts: ConflictRow[] = [];

  function reconcile<Value extends ConflictValue>(
    field: ConflictField,
    baseValue: Value | undefined,
    localValue: Value | undefined,
    remoteValue: Value | undefined,
    fallback: Value,
  ): Value {
    if (localValue === undefined) return remoteValue ?? fallback;
    if (remoteValue === undefined) return localValue;
    if (localValue !== remoteValue && localValue !== baseValue && remoteValue !== baseValue) {
      conflicts.push({ field, local: localValue, remote: remoteValue });
    }
    return selectValue(baseValue, localValue, remoteValue, choices[field]) ?? fallback;
  }

  const brief = { ...local.data.brief };
  for (const field of briefFields) {
    const values = [base, local, remote].map((checkpoint) => checkpoint.data.brief[field]);
    brief[field] = reconcile(`brief.${field}`, values[0], values[1], values[2], "");
  }

  const checklist = { ...local.data.checklist };
  for (const { id } of CHECKLIST_ITEMS) {
    checklist[id] = selectValue(base.data.checklist[id], local.data.checklist[id], remote.data.checklist[id]);
  }

  const steps = [base, local, remote].map(({ view }) => stepSchema.safeParse(viewValue(view, "step")).data);
  const items = [base, local, remote].map(({ view }) => checklistIdSchema.safeParse(viewValue(view, "activeItemId")).data);
  const step = reconcile("view.step", steps[0], steps[1], steps[2], 1);
  const activeItemId = reconcile("view.activeItemId", items[0], items[1], items[2], CHECKLIST_ITEMS[0].id);

  return {
    checkpoint: {
      ...local,
      revision: remote.revision,
      baseRevision: remote.revision,
      data: { brief, checklist },
      view: { step, activeItemId, ...(step === 2 ? { scrollAnchorId: activeItemId } : {}) },
    },
    conflicts,
    complete: conflicts.every(({ field }) => choices[field] === "local" || choices[field] === "remote"),
  };
}

export function retainConflictSuggestions(
  previous: readonly ConflictRow[],
  current: readonly ConflictRow[],
  choices: ConflictChoices,
): ConflictChoices {
  const suggestions: ConflictChoices = {};
  for (const row of current) {
    const side = choices[row.field];
    const before = previous.find(({ field }) => field === row.field);
    if (side && before && before[side] === row[side]) suggestions[row.field] = side;
  }
  return suggestions;
}
