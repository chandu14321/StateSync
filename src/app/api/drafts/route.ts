import { draftHandlers } from "@/server/drafts/routes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = draftHandlers.list;
export const POST = draftHandlers.create;