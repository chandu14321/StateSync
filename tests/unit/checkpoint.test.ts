import { describe, expect, it } from "vitest";
import {
  CHECKLIST_ITEMS,
  checkpointSchema,
  createLocalCheckpoint,
  estimateLeads,
  formatInrPaise,
  parseInrPaise,
  restoreCheckpoint,
  submissionCheckpointSchema,
} from "@/domain/checkpoint";
import { draftApiContracts, draftApiErrorSchema, type DraftApiRequest } from "@/domain/draft-api";

const draftId = "de0500df-e62c-4a8f-b401-78007b0ba219";
const mutationId = "bb42ef4d-66d4-4953-beca-25242cc8396c";
const submittedAt = "2026-12-01T12:00:00.000Z";

function completeBrief() {
  const checkpoint = createLocalCheckpoint(draftId, submittedAt);
  return {
    ...checkpoint,
    data: {
      ...checkpoint.data,
      brief: {
        ...checkpoint.data.brief,
        name: "Year-end campaign",
        objective: "Find qualified leads",
        audience: "Local businesses",
        budgetInput: "3000",
      },
    },
  };
}

describe("checkpoint v1", () => {
  it("accepts unfinished input locally and keeps snapshots independent", () => {
    const first = createLocalCheckpoint(draftId, submittedAt);
    first.data.brief.budgetInput = "12.";
    first.data.brief.costPerLeadInput = "-";
    first.data.checklist.budget = true;

    expect(checkpointSchema.parse(first)).toEqual(first);
    expect(submissionCheckpointSchema.safeParse(first).success).toBe(false);
    expect(createLocalCheckpoint(draftId, submittedAt)).toMatchObject({
      schemaVersion: 1,
      revision: 0,
      baseRevision: 0,
      data: { brief: { costPerLeadInput: "500" }, checklist: { budget: false } },
      view: { step: 1, activeItemId: "creative" },
    });
    expect(Object.keys(first.data.checklist)).toEqual(CHECKLIST_ITEMS.map(({ id }) => id));
  });

  it("rejects corrupt snapshot metadata, limits, and checklist structure", () => {
    const point = completeBrief();
    for (const candidate of [
      { ...point, draftId: "wrong" },
      { ...point, revision: -1 },
      { ...point, revision: 1.5 },
      { ...point, baseRevision: 1 },
      { ...point, updatedAt: "today" },
      { ...point, data: { ...point.data, checklist: { creative: true } } },
      { ...point, data: { ...point.data, checklist: { ...point.data.checklist, removed: true } } },
      { ...point, data: { ...point.data, brief: { ...point.data.brief, name: "x".repeat(121) } } },
    ]) {
      expect(checkpointSchema.safeParse(candidate).success).toBe(false);
    }
  });

  it("round-trips the saved inputs, step, and checklist and recalculates the A01 estimate", () => {
    const point = completeBrief();
    expect(estimateLeads(point.data.brief)).toBe(6);
    point.data.brief.costPerLeadInput = "750";
    point.data.checklist = { creative: true, audience: true, budget: true, tracking: false, approval: false };
    point.view = { step: 2, activeItemId: "tracking", scrollAnchorId: "tracking" };

    const result = restoreCheckpoint(JSON.parse(JSON.stringify(point)));
    expect(result).toEqual({ status: "restored", checkpoint: point });
    if (result.status !== "restored") throw new Error("Checkpoint did not restore");
    expect(estimateLeads(result.checkpoint.data.brief)).toBe(4);
    expect(submissionCheckpointSchema.safeParse(result.checkpoint).success).toBe(true);
  });

  it("normalizes obsolete view references without rewriting saved data", () => {
    const point = completeBrief();
    const raw = { ...point, view: { step: 2, activeItemId: "obsolete", scrollAnchorId: "old-row" } };
    expect(checkpointSchema.safeParse(raw).success).toBe(false);
    expect(restoreCheckpoint(raw)).toEqual({
      status: "restored",
      checkpoint: { ...point, view: { step: 2, activeItemId: "creative" } },
    });
    expect(restoreCheckpoint({ ...point, view: { step: 99, activeItemId: "approval" } })).toEqual({
      status: "restored",
      checkpoint: { ...point, view: { step: 1, activeItemId: "approval" } },
    });
    expect(raw.view.activeItemId).toBe("obsolete");
  });

  it("preserves unsupported and unreadable snapshots by reference for recovery", () => {
    const future = { schemaVersion: 23, futureContent: { value: "keep" } };
    const unreadable = { ...completeBrief(), data: null };

    expect(restoreCheckpoint(future)).toEqual({ status: "unsupported-version", version: 23, raw: future });
    expect(restoreCheckpoint(unreadable)).toEqual({ status: "invalid", raw: unreadable });
    for (const original of [future, unreadable]) {
      const result = restoreCheckpoint(original);
      if (result.status === "restored") throw new Error("Invalid content restored");
      expect(result.raw).toBe(original);
    }
  });
});

describe("INR and submission validation", () => {
  it.each([
    ["0.01", 1],
    [" 500.1 ", 50_010],
    ["1000000.00", 100_000_000],
  ])("parses %s as %i integer paise", (input, paise) => {
    expect(parseInrPaise(input)).toBe(paise);
  });

  it.each(["", "0", "-1", "+1", "1.", "1.001", "1e2", "₹500", "3,000", "1000000.01", "１", "1".repeat(33)])(
    "suppresses estimates and rejects submission when either amount is %j",
    (input) => {
      expect(parseInrPaise(input)).toBeNull();
      for (const field of ["budgetInput", "costPerLeadInput"] as const) {
        const point = completeBrief();
        point.data.brief[field] = input;
        expect(estimateLeads(point.data.brief)).toBeNull();
        expect(submissionCheckpointSchema.safeParse(point).success).toBe(false);
      }
    },
  );

  it("floors estimates, including zero, and uses INR grouping for display", () => {
    expect(estimateLeads({ budgetInput: "0.30", costPerLeadInput: "0.10" })).toBe(3);
    expect(estimateLeads({ budgetInput: "5.99", costPerLeadInput: "3" })).toBe(1);
    expect(estimateLeads({ budgetInput: "1", costPerLeadInput: "2" })).toBe(0);
    expect(formatInrPaise(100_000_000)).toBe("₹10,00,000");
  });

  it("requires filled brief text and permits an incomplete checklist", () => {
    const point = completeBrief();
    expect(submissionCheckpointSchema.safeParse(point).success).toBe(true);
    for (const field of ["name", "objective", "audience"] as const) {
      const invalid = { ...point, data: { ...point.data, brief: { ...point.data.brief, [field]: "  " } } };
      const result = submissionCheckpointSchema.safeParse(invalid);
      expect(result.success).toBe(false);
      if (!result.success) expect(result.error.issues[0].path).toEqual(["data", "brief", field]);
    }
  });
});

describe("shared draft API payloads", () => {
  const local = createLocalCheckpoint(draftId, submittedAt);
  const server = { ...local, revision: 1 };
  const working = { ...server, baseRevision: 1 };
  const submitted = { ...completeBrief(), revision: 1 };
  const ids = { mutationId, baseRevision: 1 };
  const receipt = {
    submissionId: "7f8c6c07-0c3c-4ae6-ad76-3fb06a1e4807",
    draftId,
    revision: 1,
    submittedAt,
  };
  const create: DraftApiRequest<"create"> = { mutationId, baseRevision: 0, checkpoint: local };

  it("parses request and response fixtures for all eight routes", () => {
    const { list, create: creation, get, update, resolve, revisions, submit, delete: deletion } = draftApiContracts;
    const summary = { draftId, title: "", revision: 1, status: "draft", step: 1, completedCount: 0, updatedAt: submittedAt };
    expect(list.response.safeParse({ drafts: [summary] }).success).toBe(true);
    expect(creation.request.parse(create)).toEqual(create);
    expect(get.response.safeParse({ status: "draft", checkpoint: server }).success).toBe(true);
    expect(get.response.safeParse({ status: "submitted", checkpoint: submitted, receipt }).success).toBe(true);
    for (const operation of [update, resolve]) {
      expect(operation.request.safeParse({ ...ids, checkpoint: working }).success).toBe(true);
    }
    for (const operation of [creation, update, resolve]) {
      expect(operation.response.parse({ checkpoint: server })).toEqual({ checkpoint: server });
    }
    expect(revisions.response.safeParse({ revisions: [server] }).success).toBe(true);
    expect(submit.request.parse(ids)).toEqual(ids);
    expect(submit.response.parse({ receipt })).toEqual({ receipt });
    expect(deletion.request.parse(ids)).toEqual(ids);
    expect(deletion.response.parse({ draftId, deletedAt: submittedAt })).toEqual({ draftId, deletedAt: submittedAt });
  });

  it("rejects invalid write identifiers, revision mismatches, and private or misplaced payload fields", () => {
    const { update, create: creation, submit, delete: deletion, get, revisions } = draftApiContracts;
    expect(creation.request.safeParse({ ...create, mutationId: "invalid" }).success).toBe(false);
    expect(creation.request.safeParse({ ...create, checkpoint: working }).success).toBe(false);
    expect(update.request.safeParse({ ...ids, checkpoint: server }).success).toBe(false);
    expect(update.response.safeParse({ checkpoint: local }).success).toBe(false);
    expect(submit.request.safeParse({ ...ids, checkpoint: server }).success).toBe(false);
    expect(deletion.request.safeParse({ mutationId, baseRevision: 0 }).success).toBe(false);
    expect(deletion.response.safeParse({ draftId, deletedAt: submittedAt, checkpoint: server }).success).toBe(false);
    expect(get.response.safeParse({ status: "submitted", checkpoint: server }).success).toBe(false);
    expect(revisions.response.safeParse({ revisions: Array.from({ length: 26 }, () => server) }).success).toBe(false);
  });

  it("requires coherent committed checkpoints, receipts, and newest-first history", () => {
    const { create, get, update, revisions } = draftApiContracts;
    const newer = { ...server, baseRevision: 1, revision: 2 };
    const foreign = { ...server, draftId: receipt.submissionId };

    expect(create.response.safeParse({ checkpoint: newer }).success).toBe(false);
    expect(update.response.safeParse({ checkpoint: working }).success).toBe(false);
    expect(update.response.safeParse({ checkpoint: newer }).success).toBe(true);
    expect(get.response.safeParse({ status: "submitted", checkpoint: { ...submitted, baseRevision: 1, revision: 2 }, receipt }).success).toBe(false);
    expect(get.response.safeParse({ status: "submitted", checkpoint: { ...submitted, draftId: foreign.draftId }, receipt }).success).toBe(false);
    expect(get.response.safeParse({ status: "submitted", checkpoint: server, receipt }).success).toBe(false);
    expect(revisions.response.safeParse({ revisions: [newer, server] }).success).toBe(true);
    for (const invalid of [[], [server, newer], [newer, newer], [newer, foreign]]) {
      expect(revisions.response.safeParse({ revisions: invalid }).success).toBe(false);
    }
  });

  it("parses stale-revision and ordinary error responses", () => {
    const stale = { code: "STALE_REVISION", message: "The draft changed.", current: server };
    expect(draftApiErrorSchema.parse(stale)).toEqual(stale);
    expect(draftApiErrorSchema.safeParse({ ...stale, current: undefined }).success).toBe(false);
    for (const code of ["NOT_FOUND", "DRAFT_DELETED"]) {
      expect(draftApiErrorSchema.safeParse({ code, message: "Draft unavailable." }).success).toBe(true);
      expect(draftApiErrorSchema.safeParse({ code, message: "Draft unavailable.", current: server }).success).toBe(false);
    }
  });
});