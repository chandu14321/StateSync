import { requireOwner } from "@/server/auth";

export async function GET(request: Request) {
  const access = await requireOwner(request);
  if (!access.ok) return access.response;
  return Response.json({ ownerId: access.ownerId }, { headers: { "Cache-Control": "no-store" } });
}
