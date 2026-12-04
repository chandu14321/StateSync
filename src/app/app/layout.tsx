import "./drafts.css";
import type { ReactNode } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Brand } from "@/components/entry/brand";
import { WorkspaceShell } from "@/components/entry/workspace-shell";
import { requireOwner } from "@/server/auth";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const cookie = (await headers()).get("cookie");
  if (!cookie) redirect("/sign-in");

  const access = await requireOwner(new Request("http://localhost/app", { headers: { cookie } }));
  if (!access.ok) {
    if (access.response.status === 401) redirect("/sign-in");
    return (
      <div className="public-frame">
        <header className="public-header"><Brand /></header>
        <main className="sign-in-layout">
          <section className="sign-in-panel">
            <h1 data-route-heading tabIndex={-1}>Workspace unavailable</h1>
            <p>StateSync could not check your session. Try opening your workspace again.</p>
            <form action="/app" method="get" className="entry-form"><button type="submit" className="button button-primary">Try again</button></form>
          </section>
        </main>
      </div>
    );
  }
  return <WorkspaceShell key={access.ownerId} ownerId={access.ownerId}>{children}</WorkspaceShell>;
}
