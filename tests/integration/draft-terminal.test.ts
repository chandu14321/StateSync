import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { draftApiContracts, draftApiErrorSchema, type DraftApiRequest } from "@/domain/draft-api";
import type { Checkpoint } from "@/domain/checkpoint";
import { createDatabase } from "@/server/db";
import { createDraftHandlers } from "@/server/drafts/routes";
import { getTestDatabaseUrl } from "../../scripts/test-database";
import { createDraftTestAuth, createDraftTestIdentity } from "../fixtures/draft-sessions";
import { draftCreateFixture, draftWriteFixture } from "../fixtures/drafts";

const origin = "https://terminal-drafts.statesync.test";
const testUrl = getTestDatabaseUrl(process.env);
const db = createDatabase(testUrl);
const peerDb = createDatabase(testUrl);
const auth = createDraftTestAuth(db, origin);
const api = createDraftHandlers({ getDatabase: () => db, requireOwner: auth.requireOwner });
const peer = createDraftHandlers({ getDatabase: () => peerDb, requireOwner: auth.requireOwner });
const ownerIds: string[] = [];
let ownerId: string;
let ownerCookie: string;
let peerCookie: string;
let foreignCookie: string;

function request(path: string, method: string, body?: unknown, cookie = ownerCookie, source = origin) {
  return new Request(`${origin}${path}`, {
    method,
    headers: { Origin: source, Cookie: cookie, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const newIntent = (baseRevision: number) => ({ mutationId: randomUUID(), baseRevision });

function terminal(
  operation: "submit" | "delete",
  id: string,
  intent: DraftApiRequest<"submit">,
  cookie = ownerCookie,
  handlers = api,
) {
  const path = `/api/drafts/${id}` + (operation === "submit" ? "/submit" : "");
  return handlers[operation](request(path, operation === "submit" ? "POST" : "DELETE", intent, cookie), id);
}

function save(id: string, body: DraftApiRequest<"update">, operation: "update" | "resolve" = "update", handlers = api) {
  return handlers[operation](request(`/api/drafts/${id}`, operation === "update" ? "PATCH" : "POST", body), id);
}

async function seed(valid = true) {
  const input = draftCreateFixture(randomUUID(), randomUUID());
  if (!valid) input.checkpoint.data.brief.budgetInput = "0.";
  const response = await api.create(request("/api/drafts", "POST", input));
  expect(response.status).toBe(201);
  return { input, checkpoint: draftApiContracts.create.response.parse(await response.json()).checkpoint };
}

async function success(response: Response) {
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  return response.json() as Promise<unknown>;
}

async function error(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  const payload = draftApiErrorSchema.parse(await response.json());
  expect(payload.code).toBe(code);
  return payload;
}

async function detail(id: string) {
  return draftApiContracts.get.response.parse(await success(await api.get(request(`/api/drafts/${id}`, "GET"), id)));
}

beforeAll(async () => {
  const rows = await db.$queryRaw<{ database: string }[]>`SELECT current_database() AS database`;
  expect(rows[0]?.database).toBe(decodeURIComponent(new URL(testUrl).pathname.slice(1)));
  const [owner, foreign] = await Promise.all([
    createDraftTestIdentity(db), createDraftTestIdentity(db),
  ]);
  ownerIds.push(owner.userId, foreign.userId);
  ownerId = owner.userId;
  [ownerCookie, peerCookie, foreignCookie] = await Promise.all([
    auth.session(owner), auth.session(owner), auth.session(foreign),
  ]);
});

afterAll(async () => {
  try {
    await db.demoSignInAttempt.deleteMany({ where: { bucket: { in: ownerIds } } });
    await db.user.deleteMany({ where: { id: { in: ownerIds } } });
  } finally {
    await Promise.all([db.$disconnect(), peerDb.$disconnect()]);
  }
});

describe("T10 PostgreSQL terminal draft routes", () => {
  it("submits the reviewed checkpoint once, including an incomplete checklist, and replays its receipt", async () => {
    const { checkpoint } = await seed();
    const id = checkpoint.draftId;
    const autosave = draftWriteFixture(checkpoint, randomUUID(), "saved without submitting");
    const saved = draftApiContracts.update.response.parse(await success(await save(id, autosave))).checkpoint;
    const resolution = draftWriteFixture(saved, randomUUID(), "resolved without submitting");
    const reviewed = draftApiContracts.resolve.response.parse(await success(await save(id, resolution, "resolve"))).checkpoint;
    expect(await db.submission.count({ where: { draftId: id } })).toBe(0);
    expect(Object.values(reviewed.data.checklist).filter(Boolean)).toHaveLength(3);
    const intent = newIntent(reviewed.revision);
    const original = draftApiContracts.submit.response.parse(await success(await terminal("submit", id, intent)));
    expect(original.receipt).toMatchObject({ draftId: id, revision: reviewed.revision + 1 });
    const recorded = await db.submission.findUniqueOrThrow({ where: { draftId: id } });
    expect(recorded.checkpoint).toEqual({
      ...reviewed, baseRevision: reviewed.revision, revision: original.receipt.revision,
      updatedAt: original.receipt.submittedAt,
    });
    expect(recorded.submittedAt.toISOString()).toBe(original.receipt.submittedAt);
    expect(await success(await terminal("submit", id, intent, peerCookie, peer))).toEqual(original);
    expect(await detail(id)).toEqual({ status: "submitted", receipt: original.receipt, checkpoint: recorded.checkpoint });
    await error(await terminal("submit", id, { ...intent, baseRevision: intent.baseRevision + 1 }), 409, "MUTATION_ID_REUSED");
    await error(await terminal("submit", id, newIntent(original.receipt.revision)), 409, "DRAFT_SUBMITTED");
    await error(await save(id, draftWriteFixture(reviewed, randomUUID(), "old autosave")), 409, "DRAFT_SUBMITTED");
    await error(await save(id, draftWriteFixture(reviewed, randomUUID(), "old resolution"), "resolve"), 409, "DRAFT_SUBMITTED");
    expect(await db.submission.count({ where: { draftId: id } })).toBe(1);
    expect(await db.draftRevision.count({ where: { draftId: id } })).toBe(original.receipt.revision);
  });

  it("rejects invalid submissions and stale terminal actions without a receipt or state change", async () => {
    const { checkpoint } = await seed(false);
    const id = checkpoint.draftId;
    await error(await terminal("submit", id, newIntent(1)), 422, "INVALID_INPUT");
    for (const operation of ["submit", "delete"] as const) {
      const stale = await error(await terminal(operation, id, newIntent(2)), 409, "STALE_REVISION");
      expect(stale.current).toEqual(checkpoint);
    }
    expect(await detail(id)).toEqual({ status: "draft", checkpoint });
    expect(await db.submission.count({ where: { draftId: id } })).toBe(0);
    expect(await db.deletedDraft.count({ where: { draftId: id } })).toBe(0);
    expect(await db.mutationReceipt.count({ where: { ownerId, draftId: id } })).toBe(1);
  });

  it("requires authentication and same-origin JSON containing only confirmed identifiers", async () => {
    const { checkpoint } = await seed();
    const id = checkpoint.draftId;
    for (const operation of ["submit", "delete"] as const) {
      const intent = newIntent(1);
      await error(await terminal(operation, id, intent, ""), 401, "UNAUTHENTICATED");
      await error(await terminal(operation, id, intent, foreignCookie), 404, "NOT_FOUND");
      await error(await terminal(operation, randomUUID(), intent, foreignCookie), 404, "NOT_FOUND");
      const method = operation === "submit" ? "POST" : "DELETE";
      await error(await api[operation](
        request("/api/drafts/item", method, intent, ownerCookie, "https://other.test"), id,
      ), 403, "INVALID_ORIGIN");
      for (const body of [undefined, { ...intent, checkpoint }, { ...intent, baseRevision: 0 }]) {
        await error(await api[operation](request("/api/drafts/item", method, body), id), 422, "INVALID_INPUT");
      }
    }
    await error(await api.update(request("/api/drafts/item", "PATCH", newIntent(1)), id), 422, "INVALID_INPUT");
    expect(await detail(id)).toEqual({ status: "draft", checkpoint });
    expect(await db.submission.count({ where: { draftId: id } })).toBe(0);
    expect(await db.deletedDraft.count({ where: { draftId: id } })).toBe(0);
  });

  it("deletes submitted content and all old receipts, preserves only a no-content retry, and prevents resurrection", async () => {
    const { checkpoint, input } = await seed();
    const id = checkpoint.draftId;
    const edit = draftWriteFixture(checkpoint, randomUUID(), "Synthetic retained draft content");
    const saved = draftApiContracts.update.response.parse(await success(await save(id, edit))).checkpoint;
    const submit = newIntent(saved.revision);
    const submission = draftApiContracts.submit.response.parse(await success(await terminal("submit", id, submit)));
    const unrelated = await seed();
    const intent = newIntent(submission.receipt.revision);
    const deleted = draftApiContracts.delete.response.parse(await success(await terminal("delete", id, intent)));
    expect(await success(await terminal("delete", id, intent, peerCookie, peer))).toEqual(deleted);
    await error(await terminal("delete", id, { ...intent, baseRevision: intent.baseRevision + 1 }), 409, "MUTATION_ID_REUSED");
    await error(await terminal("delete", id, newIntent(intent.baseRevision)), 410, "DRAFT_DELETED");
    await error(await terminal("submit", id, submit), 410, "DRAFT_DELETED");
    await error(await terminal("delete", id, intent, foreignCookie), 404, "NOT_FOUND");
    await error(await terminal("submit", id, submit, foreignCookie), 404, "NOT_FOUND");
    await error(await api.get(request("/api/drafts/item", "GET"), id), 410, "DRAFT_DELETED");
    await error(await api.revisions(request("/api/drafts/item/revisions", "GET"), id), 410, "DRAFT_DELETED");
    await error(await api.get(request("/api/drafts/item", "GET", undefined, foreignCookie), id), 404, "NOT_FOUND");
    await error(await api.create(request("/api/drafts", "POST", input)), 410, "DRAFT_DELETED");
    await error(await api.create(request("/api/drafts", "POST", { ...input, mutationId: randomUUID() }, foreignCookie)), 404, "NOT_FOUND");
    await error(await save(id, edit), 410, "DRAFT_DELETED");

    expect(await db.draft.findUnique({ where: { id } })).toBeNull();
    expect(await db.draftRevision.count({ where: { draftId: id } })).toBe(0);
    expect(await db.submission.count({ where: { draftId: id } })).toBe(0);
    expect(await db.deletedDraft.findUnique({ where: { draftId: id } }))
      .toEqual({ draftId: id, ownerId, deletedAt: new Date(deleted.deletedAt) });
    expect(await db.mutationReceipt.findMany({ where: { draftId: id } })).toEqual([{
      ownerId, draftId: id, mutationId: intent.mutationId, operation: "DELETE",
      fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/), outcome: deleted,
    }]);
    expect(await detail(unrelated.checkpoint.draftId)).toEqual({ status: "draft", checkpoint: unrelated.checkpoint });
  });

  it("requires a current deletion base for a never-submitted draft", async () => {
    const { checkpoint } = await seed();
    const id = checkpoint.draftId;
    const patch = draftWriteFixture(checkpoint, randomUUID(), "advanced before deletion");
    const advanced = draftApiContracts.update.response.parse(await success(await save(id, patch))).checkpoint;

    const stale = await error(await terminal("delete", id, newIntent(1)), 409, "STALE_REVISION");
    expect(stale.current).toEqual(advanced);
    expect(await db.deletedDraft.count({ where: { draftId: id } })).toBe(0);
    expect(await db.mutationReceipt.count({ where: { ownerId, draftId: id } })).toBe(2);

    const deleted = draftApiContracts.delete.response.parse(await success(await terminal("delete", id, newIntent(2))));
    expect(deleted.draftId).toBe(id);
    expect(await db.draft.findUnique({ where: { id } })).toBeNull();
    expect(await db.draftRevision.count({ where: { draftId: id } })).toBe(0);
    expect(await db.mutationReceipt.count({ where: { ownerId, draftId: id } })).toBe(1);
  });

  it("returns one receipt for simultaneous identical submit or delete intents", async () => {
    const { checkpoint } = await seed();
    const id = checkpoint.draftId;
    const submit = newIntent(1);
    const submitted = await Promise.all([
      terminal("submit", id, submit), terminal("submit", id, submit, peerCookie, peer),
    ]);
    const [one, two] = await Promise.all(submitted.map(success));
    expect(one).toEqual(two);
    expect(await db.submission.count({ where: { draftId: id } })).toBe(1);
    expect(await db.draftRevision.count({ where: { draftId: id } })).toBe(2);
    const remove = newIntent(2);
    const deleted = await Promise.all([
      terminal("delete", id, remove), terminal("delete", id, remove, peerCookie, peer),
    ]);
    const [first, second] = await Promise.all(deleted.map(success));
    expect(first).toEqual(second);
    expect(await db.deletedDraft.count({ where: { draftId: id } })).toBe(1);
    expect(await db.submission.count({ where: { draftId: id } })).toBe(0);
    expect(await db.mutationReceipt.count({ where: { ownerId, draftId: id } })).toBe(1);
  });

  it("allows only one winner in a submit, delete, or autosave race on the same revision", async () => {
    for (const pair of [["submit", "delete"], ["submit", "update"], ["delete", "update"]] as const) {
      const { checkpoint } = await seed();
      const id = checkpoint.draftId;
      const first = terminal(pair[0], id, newIntent(1));
      const second = pair[1] === "update"
        ? save(id, draftWriteFixture(checkpoint, randomUUID(), "concurrent autosave"), "update", peer)
        : terminal("delete", id, newIntent(1), peerCookie, peer);
      const responses = await Promise.all([first, second]);
      expect(responses.filter(({ ok }) => ok)).toHaveLength(1);
      const firstWon = responses[0].ok;
      const winner = pair[firstWon ? 0 : 1];
      const loser = responses[firstWon ? 1 : 0];
      if (winner === "delete") {
        await error(loser, 410, "DRAFT_DELETED");
        expect(await db.deletedDraft.count({ where: { draftId: id } })).toBe(1);
        expect(await db.draftRevision.count({ where: { draftId: id } })).toBe(0);
        expect(await db.mutationReceipt.count({ where: { ownerId, draftId: id } })).toBe(1);
      } else {
        const status = winner === "submit" && pair[1] === "update" ? "DRAFT_SUBMITTED" : "STALE_REVISION";
        const denied = await error(loser, 409, status);
        const latest = await detail(id);
        if (denied.current) expect(denied.current).toEqual(latest.checkpoint);
        expect(latest.checkpoint.revision).toBe(2);
        expect(await db.draftRevision.count({ where: { draftId: id } })).toBe(2);
        expect(await db.mutationReceipt.count({ where: { ownerId, draftId: id } })).toBe(2);
      }
      expect(await db.submission.count({ where: { draftId: id } })).toBe(winner === "submit" ? 1 : 0);
    }
  });

  it("rolls back the losing terminal operation on a cross-draft receipt collision", async () => {
    const left = (await seed()).checkpoint.draftId;
    const right = (await seed()).checkpoint.draftId;
    const intent = newIntent(1);
    const [submit, remove] = await Promise.all([
      terminal("submit", left, intent), terminal("delete", right, intent, peerCookie, peer),
    ]);
    expect([submit.status, remove.status].sort()).toEqual([200, 409]);
    await error(submit.ok ? remove : submit, 409, "MUTATION_ID_REUSED");

    if (submit.ok) {
      expect((await detail(left)).status).toBe("submitted");
      expect((await detail(right)).status).toBe("draft");
      expect(await db.deletedDraft.count({ where: { draftId: right } })).toBe(0);
      expect(await db.draftRevision.count({ where: { draftId: right } })).toBe(1);
    } else {
      expect((await detail(left)).status).toBe("draft");
      expect(await db.submission.count({ where: { draftId: left } })).toBe(0);
      expect(await db.draftRevision.count({ where: { draftId: left } })).toBe(1);
      expect(await db.deletedDraft.count({ where: { draftId: right } })).toBe(1);
    }
    expect(await db.mutationReceipt.count({ where: { ownerId, mutationId: intent.mutationId } })).toBe(1);
  });

  it("prunes on submission and preserves no history or content receipts after deleting a long-lived draft", async () => {
    let checkpoint: Checkpoint = (await seed()).checkpoint;
    const id = checkpoint.draftId;
    for (let revision = 2; revision <= 25; revision++) {
      const patch = draftWriteFixture(checkpoint, randomUUID(), `revision ${revision}`);
      checkpoint = draftApiContracts.update.response.parse(await success(await save(id, patch))).checkpoint;
    }
    const intent = newIntent(checkpoint.revision);
    const { receipt } = draftApiContracts.submit.response.parse(await success(await terminal("submit", id, intent)));
    const history = draftApiContracts.revisions.response.parse(await success(
      await api.revisions(request("/api/drafts/item/revisions", "GET"), id),
    )).revisions;
    expect(history.map(({ revision }) => revision)).toEqual(Array.from({ length: 25 }, (_, offset) => 26 - offset));
    expect(await db.mutationReceipt.count({ where: { ownerId, draftId: id } })).toBe(26);
    await success(await terminal("delete", id, newIntent(receipt.revision)));
    expect(await db.draftRevision.count({ where: { draftId: id } })).toBe(0);
    expect(await db.submission.count({ where: { draftId: id } })).toBe(0);
    expect(await db.mutationReceipt.count({ where: { ownerId, draftId: id } })).toBe(1);
  });
});