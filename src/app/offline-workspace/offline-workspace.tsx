"use client";

import { FileText, GitCompareArrows, History, Layers2, LayoutDashboard, Menu, Wifi, WifiOff } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { getOfflineOwner, observeOfflineOwner, rememberOfflineOwner } from "@/client/offline-workspace";
import { AccountMenu } from "@/components/entry/workspace-shell";
import { CampaignWizard } from "@/components/drafts/campaign-wizard";
import { ConflictReview } from "@/components/drafts/conflict-review";
import { DraftOverview } from "@/components/drafts/draft-overview";
import { useWorkspaceDrafts, WorkspaceDraftProvider } from "@/components/drafts/workspace-drafts";
import { draftIdSchema } from "@/domain/checkpoint";

const sections = [
  { href: "/app", heading: "Overview", mode: "overview", icon: LayoutDashboard },
  { href: "/app/drafts", heading: "My Drafts", mode: "drafts", icon: FileText },
  { href: "/app/recent", heading: "Recent", mode: "recent", icon: History },
  { href: "/app/conflicts", heading: "Conflicts", mode: "conflicts", icon: GitCompareArrows },
] as const;

type WorkspaceScreen = { section: typeof sections[number]; draftId?: string; conflict?: boolean };

function currentScreen(): WorkspaceScreen | undefined {
  const path = window.location.pathname.replace(/\/$/, "");
  const section = sections.find(({ href }) => path === href);
  if (section) return { section };
  const match = path.match(/^\/app\/drafts\/([^/]+)(\/conflict)?$/);
  const draft = draftIdSchema.safeParse(match?.[1]);
  if (draft.success) return { section: match?.[2] ? sections[3] : sections[1], draftId: draft.data, conflict: Boolean(match?.[2]) };
}

async function confirmOwner(signal: AbortSignal): Promise<string | null | undefined> {
  if (!navigator.onLine) return;
  try {
    const response = await fetch("/api/workspace-session", {
      cache: "no-store",
      signal: AbortSignal.any([signal, AbortSignal.timeout(5_000)]),
    });
    if (response.status === 401) return null;
    if (response.ok) {
      const session = await response.json();
      if (typeof session.ownerId === "string" && session.ownerId) return session.ownerId;
    }
  } catch {
    // The existing local partition remains available when the service is unreachable.
  }
}

type Access = { ownerId: string; screen: WorkspaceScreen; expired: boolean };

export function OfflineWorkspace() {
  const [access, setAccess] = useState<Access | null | undefined>();

  useEffect(() => {
    const controller = new AbortController();
    const screen = currentScreen();

    async function open(): Promise<void> {
      if (!screen) {
        setAccess(null);
        return;
      }

      const remembered = getOfflineOwner();
      const verifiedOwner = await confirmOwner(controller.signal);
      if (controller.signal.aborted) return;
      if (getOfflineOwner() !== remembered) return open();
      if (typeof verifiedOwner === "string") rememberOfflineOwner(verifiedOwner);
      const ownerId = verifiedOwner || getOfflineOwner();

      if (ownerId) {
        setAccess({ ownerId, screen, expired: verifiedOwner === null });
      } else {
        setAccess(null);
        if (verifiedOwner === null) window.location.replace("/sign-in");
      }
    }

    void open();
    return () => controller.abort();
  }, []);

  return (
    <div id="statesync-offline-shell">
      {access ? (
        <WorkspaceDraftProvider key={access.ownerId} ownerId={access.ownerId} offlineShell>
          <LocalWorkspace access={access} />
        </WorkspaceDraftProvider>
      ) : (
        <main className="workspace-main">
          <section className="workspace-panel" aria-labelledby="workspace-title">
            <h1 id="workspace-title" tabIndex={-1} data-route-heading>{access === undefined ? "Opening workspace" : "Workspace unavailable offline"}</h1>
            {access === undefined ? (
              <p role="status">Checking for drafts on this device…</p>
            ) : (
              <>
                <p>Reconnect and sign in to StateSync to open your workspace on this device.</p>
                <form action="/app" method="get">
                  <button className="button button-primary" type="submit">Open workspace</button>
                </form>
              </>
            )}
          </section>
        </main>
      )}
    </div>
  );
}

function LocalWorkspace({ access }: { access: Access }) {
  const { ownerId, screen } = access;
  const { discardEditor, flush } = useWorkspaceDrafts();
  const [expired, setExpired] = useState(access.expired);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [accountChange, setAccountChange] = useState<"checking" | "save-failed" | null>(null);
  const sectionHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (document.activeElement === document.body && !window.location.hash) {
      sectionHeading.current?.focus({ preventScroll: true });
    }
  }, []);

  useEffect(() => {
    let changing = false;
    let attempt = 0;
    const controller = new AbortController();

    function accountChanged() {
      if (changing) return;
      changing = true;
      setAccountChange("checking");
      void flush().then((saved) => {
        if (controller.signal.aborted) return;
        if (saved) window.location.reload();
        else setAccountChange("save-failed");
      });
    }

    function checkMarker() {
      if (getOfflineOwner() !== ownerId) accountChanged();
    }

    async function checkSession() {
      checkMarker();
      if (changing) return;
      setOnline(navigator.onLine);
      const current = ++attempt;
      const verified = await confirmOwner(controller.signal);
      if (controller.signal.aborted || current !== attempt || changing) return;
      if (typeof verified === "string" && verified !== ownerId) {
        rememberOfflineOwner(verified);
        accountChanged();
        return;
      }
      if (verified !== undefined) setExpired(verified === null);
    }

    const stopObserving = observeOfflineOwner(() => {
      if (getOfflineOwner() === null) discardEditor();
      checkMarker();
    });
    for (const event of ["online", "offline", "focus", "pageshow"]) window.addEventListener(event, checkSession);
    // Account changes between the initial session check and this subscription still invalidate the view.
    void Promise.resolve().then(checkMarker);
    return () => {
      controller.abort();
      stopObserving();
      for (const event of ["online", "offline", "focus", "pageshow"]) window.removeEventListener(event, checkSession);
    };
  }, [discardEditor, flush, ownerId]);

  function navigate(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const href = event.currentTarget.href;
    void flush().then((saved) => { if (saved) window.location.assign(href); });
  }

  function navigation() {
    return <nav aria-label="Workspace">
      {sections.map(({ href, heading, icon: Icon }) => (
        <a key={href} href={href} onClick={navigate} aria-current={href === screen.section.href ? "page" : undefined}>
          <Icon size={18} strokeWidth={1.75} aria-hidden="true" />{heading}
        </a>
      ))}
    </nav>;
  }

  async function retry() {
    setAccountChange("checking");
    if (await flush()) window.location.reload();
    else setAccountChange("save-failed");
  }

  const onlineAccount = online && !expired;
  let view: ReactNode;
  if (screen.draftId && screen.conflict) {
    view = <ConflictReview key={screen.draftId} draftId={screen.draftId} />;
  } else if (screen.draftId) {
    view = <CampaignWizard key={screen.draftId} draftId={screen.draftId} />;
  } else {
    view = <>
      <div className="workspace-heading">
        <h1 id="workspace-title" ref={sectionHeading} data-route-heading tabIndex={-1}>{screen.section.heading}</h1>
      </div>
      <DraftOverview mode={screen.section.mode} />
    </>;
  }

  return <>
    <div className="workspace-shell" hidden={accountChange !== null} style={accountChange ? { display: "none" } : undefined}>
      <a className="skip-link" href="#main-content">Skip to content</a>
      <aside className="workspace-rail">
        <a className="brand" href={sections[0].href} onClick={navigate}>
          <span className="brand-icon"><Layers2 size={19} strokeWidth={1.75} aria-hidden="true" /></span>StateSync
        </a>
        {navigation()}
      </aside>
      <div className="workspace-body">
        <header className="workspace-header">
          <details className="mobile-navigation" onKeyDown={(event) => {
            if (event.key === "Escape" && event.currentTarget.open) {
              event.currentTarget.open = false;
              event.currentTarget.querySelector("summary")?.focus();
            }
          }}>
            <summary className="button button-secondary"><Menu size={18} aria-hidden="true" /> Menu</summary>
            <div className="menu-panel">{navigation()}</div>
          </details>
          <span className="workspace-context">{screen.section.heading}</span>
          <div className="workspace-tools">
            <span className="connection" role="status">
              {onlineAccount ? <Wifi size={16} aria-hidden="true" /> : <WifiOff size={16} aria-hidden="true" />}
              <span>{expired && online ? "Sign in required" : online ? "Online" : "Offline"}</span>
            </span>
            {onlineAccount && <AccountMenu />}
            {expired && online && <a href="/sign-in" className="button button-secondary" onClick={navigate}>Sign in</a>}
          </div>
        </header>
        <main id="main-content" className="workspace-main" tabIndex={-1}>{view}</main>
      </div>
    </div>
    {accountChange && <main className="workspace-main">
      <section className="workspace-panel" aria-labelledby="workspace-session-title">
        <h1 id="workspace-session-title">Workspace account changed</h1>
        {accountChange === "checking" ? <p role="status">Checking your workspace…</p> : <>
          <p role="alert">Your previous account has edits that could not be saved on this device.</p>
          <button className="button button-secondary" type="button" onClick={() => void retry()}>Retry saving</button>
        </>}
      </section>
    </main>}
  </>;
}



