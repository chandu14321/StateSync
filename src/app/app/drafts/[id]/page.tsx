import { notFound } from "next/navigation";
import { CampaignWizard } from "@/components/drafts/campaign-wizard";
import { draftIdSchema } from "@/domain/checkpoint";

export default async function DraftPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!draftIdSchema.safeParse(id).success) notFound();
  return <CampaignWizard key={id} draftId={id} />;
}
