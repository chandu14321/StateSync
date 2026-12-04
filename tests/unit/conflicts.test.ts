import { describe, expect, it, vi } from "vitest";
import { mergeConflict } from "@/client/drafts/conflicts";
import {
  freezeConflictResolution,
  inspectLocalDraft,
  mergeLocalChanges,
  prepareConflictAfterStale,
  prepareLocalSave,
  type DraftChanges,
} from "@/client/drafts/local-store";
import { draftNetwork } from "@/client/drafts/network";
import { applyDraftAcknowledgement, freezeDraftMutation } from "@/client/drafts/outbox";
import { createLocalCheckpoint, type Checkpoint } from "@/domain/checkpoint";
import { expectedDraftOwnerHeader } from "@/domain/draft-owner";

const id = "568e4a1d-c787-4555-bdf4-a3d541855b4c";
const time = "2026-12-04T12:00:00.000Z";
const initial = createLocalCheckpoint(id, time);
const base = { ...initial, revision: 1, view: { step: 2, activeItemId: "creative" } } satisfies Checkpoint;

function editing(changes: DraftChanges, from: Checkpoint = base): Checkpoint {
  return mergeLocalChanges(from, changes, time);
}

function atRevision(checkpoint: Checkpoint, revision: number): Checkpoint {
  return { ...checkpoint, revision, baseRevision: revision - 1 };
}

function conflicting(
  working: Checkpoint,
  conflict: Checkpoint,
  review?: Parameters<typeof inspectLocalDraft>[0]["review"],
): Parameters<typeof inspectLocalDraft>[0] {
  return {
    ownerId: "synthetic-account",
    draftId: id,
    working,
    lastSupported: working,
    updatedAt: time,
    acknowledged: base,
    dirty: true,
    localEditCount: 2,
    outbox: null,
    conflict,
    review,
  };
}

describe("three-way campaign comparison", () => {
  it("merges distinct edits, equal values, independent checklist changes, and a unilateral view", () => {
    const local = editing({
      brief: { objective: "Grow subscribers", notes: "Shared", costPerLeadInput: "79." },
      checklist: { audience: true },
      view: { activeItemId: "tracking" },
    });
    const remote = atRevision(editing({
      brief: { audience: "Returning readers", notes: "Shared", budgetInput: "3000" },
      checklist: { budget: true },
    }), 2);
    const result = mergeConflict(base, local, remote);
    expect(result).toMatchObject({
      complete: true, conflicts: [],
      checkpoint: {
        revision: 2, baseRevision: 2,
        data: {
          brief: {
            objective: "Grow subscribers", audience: "Returning readers", notes: "Shared",
            budgetInput: "3000", costPerLeadInput: "79.",
          },
          checklist: { audience: true, budget: true, tracking: false },
        },
        view: { step: 2, activeItemId: "tracking", scrollAnchorId: "tracking" },
      },
    });
  });

  it("requires independent choices for competing brief values and resume context", () => {
    const local = editing({
      brief: { name: "Local launch", costPerLeadInput: "30." },
      view: { step: 1, activeItemId: "audience" },
    });
    const remote = atRevision(editing({
      brief: { name: "Server launch", costPerLeadInput: "40", audience: "Subscribers" },
      view: { step: 3, activeItemId: "tracking" },
    }), 2);

    const comparison = mergeConflict(base, local, remote, {
      "brief.name": "remote", "brief.costPerLeadInput": "local", "view.step": "remote",
    });
    expect(comparison.complete).toBe(false);
    expect(comparison.conflicts).toEqual([
      { field: "brief.name", local: "Local launch", remote: "Server launch" },
      { field: "brief.costPerLeadInput", local: "30.", remote: "40" },
      { field: "view.step", local: 1, remote: 3 },
      { field: "view.activeItemId", local: "audience", remote: "tracking" },
    ]);
    const resolved = mergeConflict(base, local, remote, {
      "brief.name": "remote", "brief.costPerLeadInput": "local", "view.step": "remote", "view.activeItemId": "local",
    });
    expect(resolved.complete).toBe(true);
    expect(resolved.checkpoint.data.brief).toMatchObject({
      name: "Server launch", costPerLeadInput: "30.", audience: "Subscribers",
    });
    expect(resolved.checkpoint.view).toEqual({ step: 3, activeItemId: "audience" });
  });

  it("ignores anchor-only edits and favors valid navigation references before falling back", () => {
    const local = editing({ view: { scrollAnchorId: "tracking" } });
    const remote = atRevision(editing({ view: { scrollAnchorId: "budget" } }), 2);
    expect(mergeConflict(base, local, remote)).toMatchObject({
      complete: true, conflicts: [],
      checkpoint: { view: { step: 2, activeItemId: "creative", scrollAnchorId: "creative" } },
    });

    const invalid = { ...local, view: { step: 4, activeItemId: "retired" } };
    expect(mergeConflict(base, invalid, remote)).toMatchObject({
      complete: true, conflicts: [],
      checkpoint: { view: { step: 2, activeItemId: "creative", scrollAnchorId: "creative" } },
    });
    expect(mergeConflict(base, invalid, { ...remote, view: {} })).toMatchObject({
      complete: true, conflicts: [],
      checkpoint: { view: { step: 1, activeItemId: "creative" } },
    });
    const raw = { ...conflicting(local, remote), working: invalid };
    const stored = inspectLocalDraft(raw);
    expect(stored.checkpoint?.view).toEqual({ step: 1, activeItemId: "creative" });
    expect(freezeConflictResolution(stored, false)?.request.checkpoint.view).toEqual({
      step: 2, activeItemId: "creative", scrollAnchorId: "creative",
    });
  });
});

describe("durable conflict resolution", () => {
  it("does not freeze a different choice made by another tab", () => {
    const local = editing({ brief: { name: "Local launch" } });
    const remote = atRevision(editing({ brief: { name: "Server launch" } }), 2);
    const draft = inspectLocalDraft(conflicting(local, remote, {
      choices: { "brief.name": "remote" }, suggestions: {}, requiresReviewAgain: false,
    }));
    expect(freezeConflictResolution(draft, true, { "brief.name": "local" })).toBeNull();
    expect(freezeConflictResolution(draft, true, { "brief.name": "remote" })?.request.checkpoint.data.brief.name)
      .toBe("Server launch");
  });

  it("freezes automatic clean merge against the exact compared revision with a new ID", () => {
    const local = editing({ brief: { name: "Local launch" } });
    const remote = atRevision(editing({ brief: { audience: "Subscribers" } }), 2);
    const row = conflicting(local, remote);
    const original = freezeDraftMutation(row, local, crypto.randomUUID());
    const stale = prepareConflictAfterStale({ ...row, outbox: original, conflict: null }, original, remote);
    const resolution = freezeConflictResolution(inspectLocalDraft(stale), false);
    expect(stale.outbox).toEqual(original);
    expect(resolution).toMatchObject({
      operation: "resolve", localEditCount: 2, localBeforeResolve: local,
      request: { baseRevision: 2, checkpoint: { data: { brief: { name: "Local launch", audience: "Subscribers" } } } },
    });
    expect(resolution?.request.mutationId).not.toBe(original.request.mutationId);
  });

  it("keeps only suggestions with unchanged values when a reviewed write goes stale", () => {
    const local = editing({ brief: { name: "Local launch", objective: "Local objective" } });
    const remote = atRevision(editing({ brief: { name: "Server launch", objective: "Server objective" } }), 2);
    const row = conflicting(local, remote, {
      choices: { "brief.name": "remote", "brief.objective": "local" },
      suggestions: {},
      requiresReviewAgain: false,
    });
    expect(freezeConflictResolution(inspectLocalDraft(row), false)).toBeNull();
    const sent = freezeConflictResolution(inspectLocalDraft(structuredClone(row)), true)!;
    const during = prepareLocalSave({ ...row, outbox: sent }, { brief: { objective: "New local objective" } }, time);
    const advanced = atRevision(editing({ brief: { notes: "Added remotely" } }, remote), 3);
    const again = prepareConflictAfterStale(during, sent, advanced);
    expect(again.outbox).toBeNull();
    expect(again.review).toEqual({
      choices: {}, suggestions: { "brief.name": "remote" }, requiresReviewAgain: true,
    });
    expect(inspectLocalDraft(again).checkpoint?.data.brief.objective).toBe("New local objective");
    expect(freezeConflictResolution(inspectLocalDraft(again), true)).toBeNull();
  });

  it("requires explicit confirmation if advancing the remote leaves no competing rows", () => {
    const local = editing({ brief: { name: "Local launch" } });
    const remote = atRevision(editing({ brief: { name: "Server launch" } }), 2);
    const row = conflicting(local, remote, {
      choices: { "brief.name": "remote" }, suggestions: {}, requiresReviewAgain: false,
    });
    const sent = freezeConflictResolution(inspectLocalDraft(row), true)!;
    const advanced = atRevision(editing({ brief: { name: "Local launch", notes: "Added remotely" } }), 3);
    const again = inspectLocalDraft(prepareConflictAfterStale({ ...row, outbox: sent }, sent, advanced));

    expect(again.review).toEqual({ choices: {}, suggestions: {}, requiresReviewAgain: true });
    expect(freezeConflictResolution(again, false)).toBeNull();
    const confirmation = freezeConflictResolution(again, true);
    expect(confirmation?.request.baseRevision).toBe(3);
    expect(confirmation?.request.mutationId).not.toBe(sent.request.mutationId);
    expect(confirmation?.request.checkpoint.data.brief).toMatchObject({
      name: "Local launch", notes: "Added remotely",
    });
  });

  it("rebases a newer local edit over the successful resolve without undoing the reviewed values", () => {
    const local = editing({ brief: { name: "Local launch" }, view: { activeItemId: "tracking" } });
    const remote = atRevision(editing({ brief: { name: "Server launch", audience: "Subscribers" } }), 2);
    const row = conflicting(local, remote, {
      choices: { "brief.name": "remote" }, suggestions: {}, requiresReviewAgain: false,
    });
    const sent = freezeConflictResolution(inspectLocalDraft(row), true)!;
    const pending = prepareLocalSave({ ...row, outbox: sent }, { brief: { notes: "Late local edit" } }, time);
    const confirmed = atRevision(sent.request.checkpoint, 3);
    const acknowledged = applyDraftAcknowledgement(pending, pending.working, sent, confirmed);
    expect(acknowledged).toMatchObject({
      dirty: true, acknowledged: confirmed,
      working: {
        revision: 3, baseRevision: 3,
        data: { brief: { name: "Server launch", audience: "Subscribers", notes: "Late local edit" } },
        view: { step: 2, activeItemId: "tracking", scrollAnchorId: "tracking" },
      },
    });
  });

  it("retries an ambiguous resolution at the same owner-bound route with identical request bytes", async () => {
    const local = editing({ brief: { name: "Local launch" } });
    const remote = atRevision(editing({ brief: { audience: "Subscribers" } }), 2);
    const resolution = freezeConflictResolution(inspectLocalDraft(conflicting(local, remote)), false)!;
    const confirmed = atRevision(resolution.request.checkpoint, 3);
    const fetcher = vi.fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("Lost response"))
      .mockResolvedValueOnce(Response.json({ checkpoint: confirmed }));
    const network = draftNetwork("expected-owner", fetcher);
    await expect(network.write(id, resolution)).rejects.toMatchObject({ status: 0 });
    await expect(network.write(id, structuredClone(resolution))).resolves.toEqual(confirmed);

    for (const [path, options] of fetcher.mock.calls) {
      expect(path).toBe(`/api/drafts/${id}/resolve`);
      expect(options).toMatchObject({ method: "POST", body: JSON.stringify(resolution.request) });
      expect(new Headers(options?.headers).get(expectedDraftOwnerHeader)).toBe("expected-owner");
    }
  });
});
