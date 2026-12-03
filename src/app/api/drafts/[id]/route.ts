import { draftHandlers } from "@/server/drafts/routes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type DraftContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: DraftContext) {
  return draftHandlers.get(request, (await params).id);
}

export async function PATCH(request: Request, { params }: DraftContext) {
  return draftHandlers.update(request, (await params).id);
}
export async function DELETE(request: Request, { params }: DraftContext) {
  return draftHandlers.delete(request, (await params).id);
}
