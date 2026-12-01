import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { draftApiContracts, draftApiErrorSchema } from "@/domain/draft-api";
import type { Checkpoint } from "@/domain/checkpoint";
import { createAuthBoundary } from "@/server/auth";
import { provisionDemoAccount } from "@/server/auth/demo";
import { readAuthSettings } from "@/server/auth/settings";
import { createDatabase } from "@/server/db";
import { createDraftHandlers } from "@/server/drafts/routes";
import { getTestDatabaseUrl } from "../../scripts/test-database";
import { draftCreateFixture, draftWriteFixture } from "../fixtures/drafts";

const origin = "https://drafts-judging.statesync.test";
const testUrl = getTestDatabaseUrl(process.env);
const db = createDatabase(testUrl);
const peerDb = createDatabase(testUrl);
const auth = createAuthBoundary(readAuthSettings({
  APP_ORIGIN: origin, AUTH_SECRET: randomBytes(32).toString("hex"),
  STATESYNC_DEPLOYMENT: "judging", DEMO_AUTH_ENABLED: "true",
})!, db);
const handlers = createDraftHandlers({ getDatabase: () => db, requireOwner: auth.requireOwner });
const peer = createDraftHandlers({ getDatabase: () => peerDb, requireOwner: auth.requireOwner });
const ownerIds: string[] = [];
let ownerId: string;
let ownerCookie: string;
let resumeCookie: string;
let foreignId: string;
let foreignCookie: string;

function request(path: string, { method = "GET", cookie = "", body, source = origin }:
  { method?: string; cookie?: string; body?: unknown; source?: string } = {}) {
  const headers = new Headers({ Cookie: cookie, Origin: source });
  if (body !== undefined) headers.set("Content-Type", "application/json");
  return new Request(`${origin}${path}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function session(identifier: string, passcode: string) {
  const csrf = await auth.handle(request("/api/auth/csrf"));
  const { csrfToken } = await csrf.json();
  const cookie = csrf.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
  const response = await auth.handle(new Request(`${origin}/api/auth/callback/demo`, {
    method: "POST",
    headers: { Origin: origin, Cookie: cookie },
    body: new URLSearchParams({ identifier, passcode, csrfToken, callbackUrl: origin }),
  }));
  const issued = response.headers.getSetCookie()
    .find((value) => value.startsWith("__Secure-authjs.session-token="))?.split(";", 1)[0];
  if (!issued) throw new Error("Synthetic Auth.js session was not issued.");
  return issued;
}

async function identity() {
  const identifier = `drafts-${randomBytes(10).toString("hex")}`;
  const passcode = randomBytes(24).toString("hex");
  const { userId } = await provisionDemoAccount(db, identifier, passcode);
  ownerIds.push(userId);
  return { userId, identifier, passcode };
}

function create(body = draftCreateFixture(randomUUID(), randomUUID()), cookie = ownerCookie, api = handlers) {
  return api.create(request("/api/drafts", { method: "POST", body, cookie }));
}

async function seed(cookie = ownerCookie, draftId = randomUUID()) {
  const body = draftCreateFixture(draftId, randomUUID());
  const response = await create(body, cookie);
  expect(response.status).toBe(201);
  return { body, checkpoint: draftApiContracts.create.response.parse(await response.json()).checkpoint };
}

function update(body: ReturnType<typeof draftWriteFixture>, type: "update" | "resolve" = "update",
  cookie = ownerCookie, api = handlers) {
  const id = body.checkpoint.draftId;
  const path = type === "resolve" ? `/api/drafts/${id}/resolve` : `/api/drafts/${id}`;
  return api[type](request(path, { method: type === "resolve" ? "POST" : "PATCH", cookie, body }), id);
}

async function error(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  const payload = draftApiErrorSchema.parse(await response.json());
  expect(payload.code).toBe(code);
  return payload;
}

beforeAll(async () => {
  const rows = await db.$queryRaw<{ database: string }[]>`SELECT current_database() AS database`;
  expect(rows[0]?.database).toBe(decodeURIComponent(new URL(testUrl).pathname.slice(1)));
  const [owner, other] = await Promise.all([identity(), identity()]);
  ownerId = owner.userId;
  foreignId = other.userId;
  [ownerCookie, resumeCookie, foreignCookie] = await Promise.all([
    session(owner.identifier, owner.passcode), session(owner.identifier, owner.passcode),
    session(other.identifier, other.passcode),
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

describe("T07 PostgreSQL draft routes", () => {
  it("lists and restores the latest saved checkpoint for a second session on the same account", async () => {
    const { checkpoint } = await seed();
    const other = await seed(foreignCookie);
    const saved = draftWriteFixture(checkpoint, randomUUID(), "Acknowledged on the first device");
    saved.checkpoint.view = { step: 3, activeItemId: "approval" };
    const updated = await update(saved);
    expect(updated.status).toBe(200);
    const newest = draftApiContracts.update.response.parse(await updated.json()).checkpoint;
    expect(newest.revision).toBe(2);
    expect(newest.baseRevision).toBe(1);
    expect(newest.updatedAt).not.toBe(saved.checkpoint.updatedAt === "2026-12-01T00:00:00.000Z" ? saved.checkpoint.updatedAt : "");
    const response = await handlers.list(request("/api/drafts", { cookie: resumeCookie }));
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const list = draftApiContracts.list.response.parse(await response.json()).drafts;
    expect(list).toContainEqual({
      draftId: checkpoint.draftId, title: "Synthetic campaign", status: "draft",
      revision: 2, step: 3, completedCount: 3, updatedAt: newest.updatedAt,
    });
    expect(list.some((item) => item.draftId === other.checkpoint.draftId)).toBe(false);
    const detail = await handlers.get(request("/api/drafts/item", { cookie: resumeCookie }), checkpoint.draftId);
    expect(draftApiContracts.get.response.parse(await detail.json()))
      .toEqual({ status: "draft", checkpoint: newest });
    expect(newest.data.brief.costPerLeadInput).toBe("750");
    expect(newest.view.activeItemId).toBe("approval");
  });

  it("replays create, update and resolve using the original outcome after later saves", async () => {
    const { body, checkpoint } = await seed();
    expect(checkpoint.updatedAt).not.toBe(body.checkpoint.updatedAt);
    expect(await (await create(body)).json()).toEqual({ checkpoint });
    const patch = draftWriteFixture(checkpoint, randomUUID(), "first write");
    const first = await update(patch);
    const acknowledged = draftApiContracts.update.response.parse(await first.json()).checkpoint;
    const resolved = draftWriteFixture(acknowledged, randomUUID(), "reviewed write");
    const result = await update(resolved, "resolve");
    const latest = draftApiContracts.resolve.response.parse(await result.json()).checkpoint;
    expect(latest.revision).toBe(3);
    expect(await (await update(patch)).json()).toEqual({ checkpoint: acknowledged });

    const reordered = { checkpoint: resolved.checkpoint, mutationId: resolved.mutationId, baseRevision: resolved.baseRevision };
    expect(await (await update(reordered, "resolve")).json()).toEqual({ checkpoint: latest });
    await error(await update({ ...resolved, checkpoint: { ...resolved.checkpoint, updatedAt: "2026-11-01T00:00:00.000Z" } }, "resolve"),
      409, "MUTATION_ID_REUSED");
    await error(await update(resolved), 409, "MUTATION_ID_REUSED");
    await error(await create({ ...body, checkpoint: { ...body.checkpoint, updatedAt: "2026-11-01T00:00:00.000Z" } }),
      409, "MUTATION_ID_REUSED");
    await error(await create({ ...body, mutationId: randomUUID() }), 409, "DRAFT_EXISTS");
    expect(await db.draftRevision.count({ where: { draftId: checkpoint.draftId } })).toBe(3);
    expect(await db.submission.count({ where: { draftId: checkpoint.draftId } })).toBe(0);
  });

  it("lets only one concurrent update or resolve commit for a shared base", async () => {
    const { checkpoint } = await seed();
    const left = draftWriteFixture(checkpoint, randomUUID(), "first competing device");
    const right = draftWriteFixture(checkpoint, randomUUID(), "second competing device");
    const [one, two] = await Promise.all([
      update(left), update(right, "resolve", resumeCookie, peer),
    ]);
    expect([one.status, two.status].sort()).toEqual([200, 409]);
    const winner = draftApiContracts.update.response.parse(await (one.ok ? one : two).json()).checkpoint;
    const stale = await error(one.ok ? two : one, 409, "STALE_REVISION");
    expect(stale.current).toEqual(winner);
    expect(winner.revision).toBe(2);
    expect(winner.data.brief.notes).toBe(one.ok ? left.checkpoint.data.brief.notes : right.checkpoint.data.brief.notes);
    expect(await db.mutationReceipt.count({ where: { ownerId, draftId: checkpoint.draftId } })).toBe(2);

    const retry = draftWriteFixture(winner, randomUUID(), "review based on the winning revision");
    const retried = await update(retry, "resolve", resumeCookie, peer);
    expect(retried.status).toBe(200);
    expect(draftApiContracts.resolve.response.parse(await retried.json()).checkpoint.revision).toBe(3);
  });

  it("replays simultaneous identical create and PATCH requests across PostgreSQL clients", async () => {
    const body = draftCreateFixture(randomUUID(), randomUUID());
    const created = await Promise.all([create(body), create(body, resumeCookie, peer)]);
    expect(created.map(({ status }) => status)).toEqual([201, 201]);
    const [first, second] = await Promise.all(created.map(async (response) =>
      draftApiContracts.create.response.parse(await response.json()).checkpoint));
    expect(first).toEqual(second);
    const patch = draftWriteFixture(first, randomUUID(), "one frozen request");
    const updated = await Promise.all([update(patch), update(patch, "update", resumeCookie, peer)]);
    expect(updated.map(({ status }) => status)).toEqual([200, 200]);
    const [left, right] = await Promise.all(updated.map((response) => response.json()));
    expect(left).toEqual(right);
    expect(await db.draftRevision.count({ where: { draftId: first.draftId } })).toBe(2);
    expect(await db.mutationReceipt.count({ where: { ownerId, draftId: first.draftId } })).toBe(2);
  });

  it("rolls back the losing draft when two writes reuse one owner-scoped mutation ID", async () => {
    const [left, right] = await Promise.all([seed(), seed()]);
    const duplicate = randomUUID();
    const first = draftWriteFixture(left.checkpoint, duplicate, "attempt A");
    const second = draftWriteFixture(right.checkpoint, duplicate, "attempt B");
    const responses = await Promise.all([update(first), update(second, "update", resumeCookie, peer)]);
    expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
    await error(responses.find((response) => !response.ok)!, 409, "MUTATION_ID_REUSED");
    const rows = await db.draft.findMany({
      where: { id: { in: [left.checkpoint.draftId, right.checkpoint.draftId] } },
    });
    expect(rows.map(({ revision }) => revision).sort()).toEqual([1, 2]);
    const foreign = await seed(foreignCookie);
    expect((await update(draftWriteFixture(foreign.checkpoint, duplicate, "separate owner"), "update", foreignCookie)).status)
      .toBe(200);
  });

  it("returns identical no-content errors for foreign and unknown drafts and denies anonymous routes", async () => {
    const { checkpoint } = await seed();
    const id = checkpoint.draftId;
    const unknown = randomUUID();
    const patch = draftWriteFixture(checkpoint, randomUUID(), "foreign attempt");
    const exact = { code: "NOT_FOUND", message: "Draft not found." };
    for (const target of [id, unknown]) {
      expect(await error(await handlers.get(request("/api/drafts/item", { cookie: foreignCookie }), target), 404, "NOT_FOUND"))
        .toEqual(exact);
      expect(await error(await handlers.revisions(request("/api/drafts/item/revisions", { cookie: foreignCookie }), target), 404, "NOT_FOUND"))
        .toEqual(exact);
      const outgoing = { ...patch, checkpoint: { ...patch.checkpoint, draftId: target } };
      for (const type of ["update", "resolve"] as const) {
        expect(await error(await update(outgoing, type, foreignCookie), 404, "NOT_FOUND")).toEqual(exact);
      }
    }
    expect(await error(await create(draftCreateFixture(id, randomUUID()), foreignCookie), 404, "NOT_FOUND"))
      .toEqual(exact);

    for (const response of [
      await handlers.list(request("/api/drafts")), await create(undefined, ""),
      await handlers.get(request("/api/drafts/item"), id), await handlers.revisions(request("/api/drafts/item/revisions"), id),
      await update(patch, "update", ""), await update(patch, "resolve", ""),
    ]) await error(response, 401, "UNAUTHENTICATED");

    const foreignOrigin = request("/api/drafts", {
      method: "POST", cookie: ownerCookie, body: draftCreateFixture(randomUUID(), randomUUID()), source: "https://other.test",
    });
    await error(await handlers.create(foreignOrigin), 403, "INVALID_ORIGIN");
    expect(await db.draftRevision.count({ where: { draftId: id } })).toBe(1);
  });

  it("retains exactly 25 newest revisions including current and replays a pruned outcome", async () => {
    const { body, checkpoint } = await seed();
    let latest: Checkpoint = checkpoint;
    for (let revision = 2; revision <= 28; revision++) {
      const response = await update(draftWriteFixture(latest, randomUUID(), `synthetic revision ${revision}`));
      expect(response.status).toBe(200);
      latest = draftApiContracts.update.response.parse(await response.json()).checkpoint;
    }
    const result = await handlers.revisions(request("/api/drafts/item/revisions", { cookie: resumeCookie }), checkpoint.draftId);
    const history = draftApiContracts.revisions.response.parse(await result.json()).revisions;
    expect(history.map(({ revision }) => revision)).toEqual(Array.from({ length: 25 }, (_, offset) => 28 - offset));
    expect(history[0]).toEqual(latest);
    expect(await db.draftRevision.count({ where: { draftId: checkpoint.draftId } })).toBe(25);
    expect(await db.mutationReceipt.count({ where: { ownerId, draftId: checkpoint.draftId } })).toBe(28);
    expect(await (await create(body)).json()).toEqual({ checkpoint });
    expect(await db.draftRevision.count({ where: { draftId: checkpoint.draftId } })).toBe(25);
  });

  it("reads a submitted checkpoint and rejects edits; preserves the deleted-ID boundary", async () => {
    const { checkpoint } = await seed();
    const submittedAt = new Date();
    const submitted = { ...checkpoint, revision: 2, baseRevision: 1, updatedAt: submittedAt.toISOString() };
    const submission = await db.submission.create({ data: {
      draftId: checkpoint.draftId, revision: 2, checkpoint: submitted, submittedAt,
    } });
    await db.draft.update({
      where: { id: checkpoint.draftId }, data: { checkpoint: submitted, status: "SUBMITTED", revision: 2, updatedAt: submittedAt },
    });
    await db.draftRevision.create({ data: { draftId: checkpoint.draftId, revision: 2, checkpoint: submitted } });
    const response = await handlers.get(request("/api/drafts/item", { cookie: ownerCookie }), checkpoint.draftId);
    expect(draftApiContracts.get.response.parse(await response.json())).toEqual({
      status: "submitted", checkpoint: submitted,
      receipt: { submissionId: submission.id, draftId: checkpoint.draftId, revision: 2, submittedAt: submittedAt.toISOString() },
    });
    const edit = draftWriteFixture(submitted, randomUUID(), "attempt after submit");
    await error(await update(edit), 409, "DRAFT_SUBMITTED");
    await error(await update(edit, "resolve"), 409, "DRAFT_SUBMITTED");

    const deletedId = randomUUID();
    await db.deletedDraft.create({ data: { draftId: deletedId, ownerId, deletedAt: new Date() } });
    for (const [cookie, status, code] of [[ownerCookie, 410, "DRAFT_DELETED"], [foreignCookie, 404, "NOT_FOUND"]] as const) {
      await error(await handlers.get(request("/api/drafts/item", { cookie }), deletedId), status, code);
      await error(await create(draftCreateFixture(deletedId, randomUUID()), cookie), status, code);
    }
    expect(await db.draft.findUnique({ where: { id: deletedId } })).toBeNull();
    expect(await db.user.findUnique({ where: { id: foreignId } })).not.toBeNull();
  });

  it("validates route IDs, JSON encoding, size, and checkpoint envelopes before writing", async () => {
    const { checkpoint } = await seed();
    const patch = draftWriteFixture(checkpoint, randomUUID(), "validation fixture");
    const malformed = new Request(`${origin}/api/drafts`, {
      method: "POST", body: "{", headers: { Origin: origin, Cookie: ownerCookie, "Content-Type": "application/json" },
    });
    await error(await handlers.create(malformed), 422, "INVALID_INPUT");
    const mismatch = request("/api/drafts/item", { method: "PATCH", body: patch, cookie: ownerCookie });
    await error(await handlers.update(mismatch, randomUUID()), 422, "INVALID_INPUT");
    await error(await handlers.get(request("/api/drafts/invalid", { cookie: ownerCookie }), "invalid"), 422, "INVALID_INPUT");
    for (const body of [{ ...patch }, { ...draftCreateFixture(randomUUID(), randomUUID()), ownerId: foreignId }]) {
      await error(await handlers.create(request("/api/drafts", { method: "POST", body, cookie: ownerCookie })), 422, "INVALID_INPUT");
    }

    const oversized = new Request(`${origin}/api/drafts`, {
      method: "POST", body: "x".repeat(32 * 1024 + 1),
      headers: { Origin: origin, Cookie: ownerCookie, "Content-Type": "application/json" },
    });
    await error(await handlers.create(oversized), 413, "REQUEST_TOO_LARGE");
    expect(await db.draftRevision.count({ where: { draftId: checkpoint.draftId } })).toBe(1);
  });
});