import { draftHandlers } from "@/server/drafts/routes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return draftHandlers.revisions(request, (await params).id);
}