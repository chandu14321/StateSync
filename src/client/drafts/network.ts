import type { ZodType } from "zod";
import { draftApiContracts, draftApiErrorSchema, type DraftApiError } from "@/domain/draft-api";
import { expectedDraftOwnerHeader } from "@/domain/draft-owner";
import type { FrozenMutation } from "./outbox";

type Operation = "list" | "get" | FrozenMutation["operation"];

export class DraftRequestError extends Error {
  constructor(
    readonly status: number,
    readonly payload: DraftApiError | null = null,
    readonly retryAfter: number = 0,
  ) {
    super(payload?.message ?? "The draft service is temporarily unavailable.");
  }
}

function retryAfterMilliseconds(value: string | null): number {
  if (!value) return 0;
  if (/^\d+$/.test(value)) return Number(value) * 1_000;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? Math.max(0, timestamp - Date.now()) : 0;
}

export function draftNetwork(ownerId: string, fetcher: typeof fetch = fetch) {
  async function request<Result>(
    kind: Operation,
    schema: ZodType<Result>,
    draftId?: string,
    mutation?: FrozenMutation,
  ): Promise<Result> {
    const draftPath = draftId ? "/api/drafts/" + encodeURIComponent(draftId) : "/api/drafts";
    const path = kind === "resolve" ? draftPath + "/resolve" : draftPath;
    const headers = new Headers({ [expectedDraftOwnerHeader]: ownerId });
    if (mutation) headers.set("Content-Type", "application/json");

    try {
      const response = await fetcher(path, {
        method: kind === "create" || kind === "resolve" ? "POST" : kind === "update" ? "PATCH" : "GET",
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(8_000),
        headers,
        body: mutation ? JSON.stringify(mutation.request) : undefined,
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const failure = draftApiErrorSchema.safeParse(body);
        throw new DraftRequestError(
          response.status,
          failure.success ? failure.data : null,
          retryAfterMilliseconds(response.headers.get("Retry-After")),
        );
      }
      const value = schema.safeParse(body);
      if (!value.success) throw new DraftRequestError(503);
      return value.data;
    } catch (error) {
      if (error instanceof DraftRequestError) throw error;
      throw new DraftRequestError(0);
    }
  }

  return {
    list: () => request("list", draftApiContracts.list.response),
    async get(draftId: string) {
      const detail = await request("get", draftApiContracts.get.response, draftId);
      if (detail.checkpoint.draftId !== draftId) throw new DraftRequestError(503);
      return detail;
    },
    async write(draftId: string, mutation: FrozenMutation) {
      const { operation } = mutation;
      const result = await request(
        operation,
        draftApiContracts[operation].response,
        operation === "create" ? undefined : draftId,
        mutation,
      );
      if (result.checkpoint.draftId !== draftId
        || result.checkpoint.revision !== mutation.request.baseRevision + 1) {
        throw new DraftRequestError(503);
      }
      return result.checkpoint;
    },
  };
}
