import { DraftOverview } from "@/components/drafts/draft-overview";
import { notFound } from "next/navigation";

const sections: Record<string, string> = {
  drafts: "My Drafts", recent: "Recent", conflicts: "Conflicts", settings: "Settings",
};

export default async function WorkspaceSection({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  if (!Object.hasOwn(sections, section)) notFound();
  return <>
    <div className="workspace-heading"><h1 id="workspace-title" data-route-heading tabIndex={-1}>{sections[section]}</h1></div>
    {(section === "drafts" || section === "recent" || section === "conflicts") && <DraftOverview mode={section} />}
  </>;
}
