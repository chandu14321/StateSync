import { DraftOverview } from "@/components/drafts/draft-overview";

export default function WorkspaceOverview() {
  return (
    <>
      <div className="workspace-heading">
        <h1 id="workspace-title" data-route-heading tabIndex={-1}>Overview</h1>
      </div>
      <DraftOverview />
    </>
  );
}
