import { draftIdSchema } from "@/domain/checkpoint";
import { expectedDraftOwnerHeader } from "@/domain/draft-owner";
import { draftApiContracts, type DraftApiError } from "@/domain/draft-api";
import { requireOwner, type OwnerResult } from "../auth";
import { readBoundedBody } from "../bounded-body";
import { getDatabase } from "../db";
import type { PrismaClient } from "../generated/prisma/client";
import { createDraftService, DraftFailure } from "./service";

const maxDraftBodyBytes = 32 * 1024;
type Service = ReturnType<typeof createDraftService>;
type DraftWork = (service: Service) => Promise<unknown>;
type WriteOperation = "create" | "update" | "resolve";
type Dependencies = {
  getDatabase: () => PrismaClient;
  requireOwner: (request: Request) => Promise<OwnerResult>;
};

function privateJson(payload: unknown, status = 200): Response {
  return Response.json(payload, { status, headers: { "Cache-Control": "no-store" } });
}

function invalidInput(): DraftFailure {
  return new DraftFailure(422, { code: "INVALID_INPUT", message: "The draft request is invalid." });
}

function getDraftId(value: string): string {
  const parsed = draftIdSchema.safeParse(value);
  if (!parsed.success) throw invalidInput();
  return parsed.data.toLowerCase();
}

async function readDraftJson(request: Request): Promise<unknown> {
  if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw invalidInput();
  }
  try {
    const body = await readBoundedBody(request, maxDraftBodyBytes);
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body)) as unknown;
  } catch (error) {
    if (error instanceof RangeError) {
      throw new DraftFailure(413, { code: "REQUEST_TOO_LARGE", message: "The draft request is too large." });
    }
    throw invalidInput();
  }
}

export function createDraftHandlers(deps: Dependencies) {
  async function respond(request: Request, work: DraftWork, status = 200): Promise<Response> {
    try {
      const owner = await deps.requireOwner(request);
      if (!owner.ok) return owner.response;
      const expectedOwner = request.headers.get(expectedDraftOwnerHeader);
      if (expectedOwner !== null && expectedOwner !== owner.ownerId) {
        return privateJson({ code: "UNAUTHENTICATED", message: "Sign in to continue." }, 401);
      }
      const result = await work(createDraftService(deps.getDatabase(), owner.ownerId));
      return privateJson(result, status);
    } catch (error) {
      if (error instanceof DraftFailure) return privateJson(error.payload, error.status);
      const unavailable: DraftApiError = { code: "DRAFTS_UNAVAILABLE", message: "Drafts are temporarily unavailable." };
      return privateJson(unavailable, 503);
    }
  }

  function write(request: Request, operation: WriteOperation, routeId?: string) {
    return respond(request, async (service) => {
      const draftId = routeId === undefined ? undefined : getDraftId(routeId);
      const input = draftApiContracts[operation].request.safeParse(await readDraftJson(request));
      if (!input.success || (draftId && input.data.checkpoint.draftId.toLowerCase() !== draftId)) {
        throw invalidInput();
      }
      return service.write(operation, input.data);
    }, operation === "create" ? 201 : 200);
  }

  function terminal(request: Request, operation: "submit" | "delete", routeId: string) {
    return respond(request, async (service) => {
      const draftId = getDraftId(routeId);
      const input = draftApiContracts[operation].request.safeParse(await readDraftJson(request));
      if (!input.success) throw invalidInput();
      return service.terminal(operation, draftId, input.data);
    });
  }

  return {
    list: (request: Request) => respond(request, (service) => service.list()),
    create: (request: Request) => write(request, "create"),
    get: (request: Request, draftId: string) => respond(request, (service) => service.get(getDraftId(draftId))),
    update: (request: Request, draftId: string) => write(request, "update", draftId),
    resolve: (request: Request, draftId: string) => write(request, "resolve", draftId),
    submit: (request: Request, draftId: string) => terminal(request, "submit", draftId),
    delete: (request: Request, draftId: string) => terminal(request, "delete", draftId),
    revisions: (request: Request, draftId: string) => respond(request, (service) => service.revisions(getDraftId(draftId))),
  };
}

export const draftHandlers = createDraftHandlers({ getDatabase, requireOwner });