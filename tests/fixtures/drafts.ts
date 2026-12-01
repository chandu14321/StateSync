import { createLocalCheckpoint, type Checkpoint } from "@/domain/checkpoint";
import type { DraftApiRequest } from "@/domain/draft-api";

export function draftCreateFixture(draftId: string, mutationId: string): DraftApiRequest<"create"> {
  const checkpoint = createLocalCheckpoint(draftId, "2026-12-01T00:00:00.000Z");
  checkpoint.data.brief = {
    name: "Synthetic campaign",
    objective: "Find qualified leads",
    audience: "Local businesses",
    notes: "",
    budgetInput: "3000",
    costPerLeadInput: "750",
  };
  checkpoint.data.checklist = { creative: true, audience: true, budget: true, tracking: false, approval: false };
  checkpoint.view = { step: 2, activeItemId: "tracking", scrollAnchorId: "tracking" };

  return { mutationId, baseRevision: 0, checkpoint };
}

export function draftWriteFixture(
  acknowledged: Checkpoint,
  mutationId: string,
  notes: string,
): DraftApiRequest<"update"> {
  const checkpoint = structuredClone(acknowledged);
  checkpoint.baseRevision = acknowledged.revision;
  checkpoint.data.brief.notes = notes;
  return { mutationId, baseRevision: acknowledged.revision, checkpoint };
}