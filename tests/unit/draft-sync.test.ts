import { describe, expect, it, vi } from "vitest";
import { draftNetwork, DraftRequestError } from "@/client/drafts/network";
import { applyDraftAcknowledgement, freezeDraftMutation, type SyncMetadata } from "@/client/drafts/outbox";
import { draftRetryDelay } from "@/client/drafts/sync";
import { createLocalCheckpoint, type Checkpoint } from "@/domain/checkpoint";
import { expectedDraftOwnerHeader } from "@/domain/draft-owner";
import { createDraftHandlers } from "@/server/drafts/routes";

const id = "568e4a1d-c787-4555-bdf4-a3d541855b4c";
const mutationId = "0a48aaca-3c67-4077-9f7a-36d7c1e6d3fa";
const time = "2026-12-03T12:00:00.000Z";
const initial = createLocalCheckpoint(id, time);
const revisionOne = { ...initial, revision: 1, baseRevision: 0 };
const revisionTwo = { ...initial, revision: 2, baseRevision: 1 };
const unacknowledged: SyncMetadata = {
  acknowledged: null, dirty: true, localEditCount: 1, outbox: null,
};

function withName(checkpoint: Checkpoint, name: string): Checkpoint {
  return { ...checkpoint, data: { ...checkpoint.data, brief: { ...checkpoint.data.brief, name } } };
}

describe("durable draft synchronization", () => {
  it("freezes the working snapshot and rewrites envelope revisions to the acknowledged base", () => {
    const create = freezeDraftMutation(unacknowledged, initial, mutationId);
    expect(create).toEqual({
      operation: "create", localEditCount: 1, request: { baseRevision: 0, checkpoint: initial, mutationId },
    });

    const working = withName(initial, "Latest local edits");
    const update = freezeDraftMutation({ ...unacknowledged, acknowledged: revisionTwo }, working, mutationId);
    expect(update).toMatchObject({
      operation: "update",
      request: { baseRevision: 2, checkpoint: { baseRevision: 2, revision: 2, data: working.data } },
    });
    expect(create.request.checkpoint).toEqual(initial);
    expect(working.revision).toBe(0);
  });

  it("advances the acknowledged revision while preserving working content and the active checklist item", () => {
    const outgoing = freezeDraftMutation(unacknowledged, initial, mutationId);
    const latest = {
      ...withName(initial, "An edit made during the request"),
      view: { step: 2 as const, activeItemId: "tracking" as const },
    };
    const result = applyDraftAcknowledgement(
      { ...unacknowledged, localEditCount: 2, outbox: outgoing },
      latest,
      outgoing,
      revisionOne,
    );
    expect(result).toEqual({
      acknowledged: revisionOne,
      dirty: true,
      working: { ...latest, revision: 1, baseRevision: 1 },
    });
  });

  it("does not roll an acknowledged base backward on an older replayed receipt", () => {
    const outgoing = freezeDraftMutation(unacknowledged, initial, mutationId);
    const latest = withName(revisionTwo, "A newer acknowledged campaign");
    expect(applyDraftAcknowledgement(
      { ...unacknowledged, acknowledged: latest, outbox: outgoing },
      initial,
      outgoing,
      revisionOne,
    )).toEqual({ acknowledged: latest, dirty: false, working: latest });
  });

  it("ignores unrelated responses and avoids replacing an unreadable working checkpoint", () => {
    const outgoing = freezeDraftMutation(unacknowledged, initial, mutationId);
    expect(applyDraftAcknowledgement(unacknowledged, initial, outgoing, revisionOne)).toBeNull();
    const matching = { ...unacknowledged, outbox: outgoing };
    expect(applyDraftAcknowledgement(matching, initial, outgoing, revisionTwo)).toBeNull();
    expect(applyDraftAcknowledgement(matching, null, outgoing, revisionOne)).toEqual({
      acknowledged: revisionOne, working: null, dirty: true,
    });
  });

  it("applies jitter, Retry-After and a hard retry cap", () => {
    expect(draftRetryDelay(0, 0, 0)).toBe(375);
    expect(draftRetryDelay(1, 0, 1)).toBe(1250);
    expect(draftRetryDelay(0, 2400, 0)).toBe(2400);
    expect(draftRetryDelay(100, 0, 1)).toBe(30_000);
    expect(draftRetryDelay(0, 60_000, 0)).toBe(30_000);
  });
});

describe("owner-bound draft transport", () => {
  it("sends the intended owner on reads and writes and retries identical request bytes", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ drafts: [] }))
      .mockResolvedValueOnce(Response.json({ status: "draft", checkpoint: revisionOne }))
      .mockRejectedValueOnce(new TypeError("The response was lost"))
      .mockResolvedValueOnce(Response.json({ checkpoint: revisionOne }, { status: 201 }))
      .mockResolvedValueOnce(Response.json({ checkpoint: revisionTwo }));
    const network = draftNetwork("expected-owner", fetcher);
    const create = freezeDraftMutation(unacknowledged, initial, mutationId);
    const update = freezeDraftMutation({ ...unacknowledged, acknowledged: revisionOne }, initial, mutationId);
    expect(await network.list()).toEqual({ drafts: [] });
    expect(await network.get(id)).toMatchObject({ checkpoint: revisionOne });
    await expect(network.write(id, create)).rejects.toMatchObject({ status: 0 });
    expect(await network.write(id, create)).toEqual(revisionOne);
    expect(await network.write(id, update)).toEqual(revisionTwo);

    expect(fetcher.mock.calls.map(([path, options]) => [path, options?.method])).toEqual([
      ["/api/drafts", "GET"], ["/api/drafts/" + id, "GET"],
      ["/api/drafts", "POST"], ["/api/drafts", "POST"], ["/api/drafts/" + id, "PATCH"],
    ]);
    const options = fetcher.mock.calls.map(([, init]) => init);
    expect(options[2]?.body).toBe(options[3]?.body);
    expect(options[2]?.body).toBe(JSON.stringify(create.request));
    for (const init of options) {
      expect(new Headers(init?.headers).get(expectedDraftOwnerHeader)).toBe("expected-owner");
      expect(init).toMatchObject({ cache: "no-store", credentials: "same-origin", redirect: "error" });
      expect(init?.signal).toBeInstanceOf(AbortSignal);
    }
  });

  it("retains status and validated failures for authentication, conflict and retry handling", async () => {
    const stale = { code: "STALE_REVISION", message: "Review the current draft.", current: revisionTwo };
    const network = draftNetwork("expected-owner", vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(Response.json(stale, { status: 409 }))
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { "Retry-After": "4" } })));
    await expect(network.get(id)).rejects.toBeInstanceOf(DraftRequestError);
    await expect(network.get(id)).rejects.toMatchObject({ status: 409, payload: stale });
    await expect(network.list()).rejects.toMatchObject({ status: 429, retryAfter: 4000 });
  });

  it("rejects crossed browser cookies before accessing storage for both reads and writes", async () => {
    const getDatabase = vi.fn((): never => { throw new Error("Unexpected database access"); });
    const routes = createDraftHandlers({
      getDatabase,
      requireOwner: async () => ({ ok: true, ownerId: "actual-owner" }),
    });
    const headers = { [expectedDraftOwnerHeader]: "previous-owner" };
    const wrongOwner = () => new Request("http://localhost/api/drafts/" + id, { headers });
    const read = await routes.get(wrongOwner(), id);
    const list = await routes.list(wrongOwner());
    const write = await routes.update(new Request(wrongOwner(), { method: "PATCH", body: "ignored" }), id);
    for (const response of [read, list, write]) {
      expect(response.status).toBe(401);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(await response.json()).toEqual({ code: "UNAUTHENTICATED", message: "Sign in to continue." });
    }
    expect(getDatabase).not.toHaveBeenCalled();
  });
});
