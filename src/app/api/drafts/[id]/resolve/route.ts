import { draftHandlers } from "@/server/drafts/routes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return draftHandlers.resolve(request, (await params).id);
}