import { notFound } from "next/navigation";
import { ConflictReview } from "@/components/drafts/conflict-review";
import { draftIdSchema } from "@/domain/checkpoint";

export default async function DraftConflictPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!draftIdSchema.safeParse(id).success) notFound();
  return <ConflictReview key={id} draftId={id} />;
}
