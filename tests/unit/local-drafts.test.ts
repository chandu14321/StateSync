import { describe, expect, it } from "vitest";
import { inspectLocalDraft, mergeLocalChanges, prepareLocalSave } from "@/client/drafts/local-store";
import { createLocalCheckpoint } from "@/domain/checkpoint";

const draftId = "568e4a1d-c787-4555-bdf4-a3d541855b4c";
const otherDraftId = "bd6990f2-c2af-4f74-878a-63604d1600d4";
const originalTime = "2026-12-03T12:00:00.000Z";
const firstSaveTime = "2026-12-03T12:00:01.000Z";
const laterSaveTime = "2026-12-03T12:00:02.000Z";
const original = createLocalCheckpoint(draftId, originalTime);

function stored(working: unknown = original): Parameters<typeof inspectLocalDraft>[0] {
  return {
    ownerId: "synthetic-account",
    draftId,
    working,
    lastSupported: original,
    updatedAt: originalTime,
    acknowledged: null,
    dirty: true,
    localEditCount: 0,
    outbox: null,
    conflict: null,
  };
}

describe("local draft checkpoints", () => {
  it("applies each tab's field changes against the latest stored checkpoint", () => {
    const first = prepareLocalSave(stored(), {
      brief: { budgetInput: "3000", costPerLeadInput: "750" },
      checklist: { creative: true },
      view: { step: 2 },
    }, firstSaveTime);
    const second = prepareLocalSave(first, {
      brief: { notes: "A different tab", objective: "Grow newsletter" },
      checklist: { tracking: true },
      view: { activeItemId: "tracking", scrollAnchorId: "tracking" },
    }, laterSaveTime);

    expect(inspectLocalDraft(second)).toMatchObject({
      draftId,
      problem: null,
      dirty: true,
      localEditCount: 2,
      checkpoint: {
        revision: 0,
        baseRevision: 0,
        updatedAt: laterSaveTime,
        data: {
          brief: { budgetInput: "3000", costPerLeadInput: "750", notes: "A different tab", objective: "Grow newsletter" },
          checklist: { creative: true, audience: false, tracking: true },
        },
        view: { step: 2, activeItemId: "tracking", scrollAnchorId: "tracking" },
      },
    });
    expect(second.lastSupported).toEqual(second.working);
    expect(first.working).toMatchObject({ view: { activeItemId: "creative" } });
  });

  it("normalizes obsolete stored view references without touching the raw checkpoint", () => {
    const working = { ...original, view: { step: 2, activeItemId: "retired", scrollAnchorId: "retired" } };
    const row = stored(working);

    expect(inspectLocalDraft(row)).toMatchObject({
      problem: null,
      checkpoint: { view: { step: 2, activeItemId: "creative" } },
    });
    expect(inspectLocalDraft(row).checkpoint?.view).not.toHaveProperty("scrollAnchorId");
    expect(row.working).toBe(working);
    expect(working.view).toEqual({ step: 2, activeItemId: "retired", scrollAnchorId: "retired" });

    const saved = prepareLocalSave(row, { checklist: { approval: true } }, firstSaveTime);
    expect(saved.working).toMatchObject({ view: { step: 2, activeItemId: "creative" } });
  });

  it("returns a supported read-only copy for later schemas and guards the original bytes", () => {
    const working = { ...original, schemaVersion: 42, futureContent: { items: ["preserve me"] } };
    const row = stored(working);

    expect(inspectLocalDraft(row)).toMatchObject({
      draftId,
      checkpoint: original,
      problem: "unsupported-version",
    });
    expect(() => prepareLocalSave(row, { brief: { name: "Replacement" } }, firstSaveTime)).toThrow(/recovered/);
    expect(row.working).toBe(working);
    expect(working.futureContent.items).toEqual(["preserve me"]);
    expect(row.localEditCount).toBe(0);
    expect(inspectLocalDraft({ ...row, lastSupported: null }).checkpoint).toBeNull();
  });

  it("does not display a checkpoint or fallback associated with another draft ID", () => {
    const foreign = createLocalCheckpoint(otherDraftId, originalTime);
    const row = { ...stored(foreign), lastSupported: foreign, acknowledged: foreign };

    expect(inspectLocalDraft(row)).toMatchObject({
      draftId,
      problem: "invalid",
      checkpoint: null,
      acknowledged: null,
    });
    expect(() => prepareLocalSave(row, {}, firstSaveTime)).toThrow(/recovered/);
    expect(row.working).toBe(foreign);
  });

  it("preserves the acknowledged base, frozen outbox and conflict across an edit", () => {
    const acknowledged = { ...original, revision: 4, baseRevision: 3 };
    const outbox = {
      operation: "update" as const,
      localEditCount: 7,
      request: {
        mutationId: "0a48aaca-3c67-4077-9f7a-36d7c1e6d3fa",
        baseRevision: 4,
        checkpoint: { ...acknowledged, baseRevision: 4 },
      },
    };
    const conflict = { candidate: acknowledged };
    const row = { ...stored(acknowledged), acknowledged, dirty: false, localEditCount: 7, outbox, conflict };
    const saved = prepareLocalSave(row, { brief: { budgetInput: "30." } }, firstSaveTime);

    expect(saved).toMatchObject({
      dirty: true,
      localEditCount: 8,
      working: { revision: 4, baseRevision: 4, data: { brief: { budgetInput: "30." } } },
    });
    expect(saved.acknowledged).toBe(acknowledged);
    expect(saved.outbox).toBe(outbox);
    expect(saved.conflict).toBe(conflict);
  });

  it("enforces the canonical draft constraints and can clear an optional scroll anchor", () => {
    const withAnchor = mergeLocalChanges(original, { view: { scrollAnchorId: "creative" } }, firstSaveTime);
    expect(mergeLocalChanges(withAnchor, { view: { scrollAnchorId: undefined } }, laterSaveTime).view)
      .not.toHaveProperty("scrollAnchorId");
    expect(() => mergeLocalChanges(original, { brief: { name: "a".repeat(121) } }, firstSaveTime)).toThrow();
  });
});
