"use client";

import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { ChevronsUpDown, CircleUserRound, Files, GitCompareArrows, History, LayoutDashboard, Menu, Settings, Wifi, WifiOff, X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode, type SyntheticEvent } from "react";
import { Brand } from "./brand";
import { useWorkspaceDrafts, WorkspaceDraftProvider } from "@/components/drafts/workspace-drafts";
import { announceWorkspaceOwner, WorkspaceSession } from "@/components/drafts/workspace-session";
import { postAuth } from "./auth-client";

const sections = [
  { label: "Overview", href: "/app", icon: LayoutDashboard },
  { label: "My Drafts", href: "/app/drafts", icon: Files },
  { label: "Recent", href: "/app/recent", icon: History },
  { label: "Conflicts", href: "/app/conflicts", icon: GitCompareArrows },
  { label: "Settings", href: "/app/settings", icon: Settings },
];

function subscribeConnection(notify: () => void) {
  window.addEventListener("online", notify);
  window.addEventListener("offline", notify);
  return () => {
    window.removeEventListener("online", notify);
    window.removeEventListener("offline", notify);
  };
}

function subscribeOnboarding(notify: () => void) {
  window.addEventListener("storage", notify);
  return () => window.removeEventListener("storage", notify);
}

function Onboarding({ ownerId }: { ownerId: string }) {
  const key = `statesync:onboarded:${ownerId}`;
  const [dismissed, setDismissed] = useState(false);
  const seen = useSyncExternalStore(subscribeOnboarding, () => {
    try {
      return localStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  }, () => true);

  function dismiss() {
    try {
      localStorage.setItem(key, "1");
    } catch {
      // The explanation remains dismissible when browser storage is unavailable.
    }
    setDismissed(true);
    document.getElementById("workspace-title")?.focus();
  }

  if (dismissed || seen) return null;
  return (
    <section className="workspace-panel onboarding" aria-labelledby="onboarding-title">
      <h2 id="onboarding-title">How your drafts are saved</h2>
      <p>Edits are saved in this browser first. When you’re online, changes can sync to your private account so you can resume on another device. Sign in with the same account to continue.</p>
      <button type="button" className="button button-primary" onClick={dismiss}>Got it</button>
    </section>
  );
}

function closeOnEscape(event: KeyboardEvent<HTMLDetailsElement>) {
  if (event.key === "Escape" && event.currentTarget.open) {
    event.preventDefault();
    event.currentTarget.open = false;
    event.currentTarget.querySelector("summary")?.focus();
  }
}

function keepOneMenuOpen(event: SyntheticEvent<HTMLDetailsElement>) {
  const menu = event.currentTarget;
  if (!menu.open) return;
  const selector = menu.classList.contains("account-menu") ? ".mobile-navigation" : ".account-menu";
  const other = menu.closest(".workspace-header")?.querySelector<HTMLDetailsElement>(selector);
  if (other) other.open = false;
}

function WorkspaceNavigation({ activeHref, mobile = false }: { activeHref: string; mobile?: boolean }) {
  const { flush, hasEditor } = useWorkspaceDrafts();
  const router = useRouter();
  return (
    <nav aria-label="Workspace">
      {sections.map(({ href, icon: Icon, label }) => (
        <Link key={href} href={href} aria-current={activeHref === href ? "page" : undefined} onNavigate={(event) => {
          const close = () => {
            if (!mobile) return;
            const menu = document.querySelector<HTMLDetailsElement>(".mobile-navigation");
            if (menu) menu.open = false;
            if (activeHref === href) document.getElementById("workspace-title")?.focus();
          };
          if (!hasEditor()) {
            close();
            return;
          }
          event.preventDefault();
          void flush().then((saved) => {
            if (!saved) return;
            close();
            router.push(href);
          });
        }}>
          <Icon size={18} strokeWidth={1.75} aria-hidden="true" />{label}
        </Link>
      ))}
    </nav>
  );
}

function WorkspaceBrand() {
  const { flush, hasEditor } = useWorkspaceDrafts();
  const router = useRouter();
  return <Brand onNavigate={(event) => {
    if (!hasEditor()) return;
    event.preventDefault();
    void flush().then((saved) => { if (saved) router.push("/"); });
  }} />;
}

export function AccountMenu() {
  const { flush, sync, discardEditor } = useWorkspaceDrafts();
  const [state, setState] = useState<"idle" | "pending" | "error">("idle");
  const [confirm, setConfirm] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const account = useRef<HTMLDetailsElement>(null);
  const signOutAction = useRef<HTMLButtonElement>(null);
  const keepWorking = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (confirm) {
      dialog.current?.showModal();
      keepWorking.current?.focus();
    } else dialog.current?.close();
  }, [confirm]);

  async function signOut(force = false) {
    setState("pending");
    let destination: string | undefined;
    const commit = async () => { destination = await postAuth("signout"); };

    try {
      if (!force && !await flush()) {
        setConfirm(true);
        setState("idle");
        return;
      }
      if (sync) {
        if (!await sync.signOut(commit, force)) {
          setConfirm(true);
          setState("idle");
          return;
        }
      } else {
        await commit();
      }
    } catch {
      if (!destination) {
        setState("error");
        return;
      }
    }

    if (destination) {
      if (force) discardEditor();
      announceWorkspaceOwner(null);
      window.location.replace(destination);
    }
  }

  return (
    <details ref={account} className="account-menu" onKeyDown={closeOnEscape} onToggle={keepOneMenuOpen}>
      <summary className="button button-secondary"><CircleUserRound size={18} aria-hidden="true" /><span>Account</span><ChevronsUpDown size={13} aria-hidden="true" /></summary>
      <div className="menu-panel">
        <button ref={signOutAction} type="button" disabled={state === "pending"} onClick={() => void signOut()}>{state === "pending" ? "Signing out…" : "Sign out"}</button>
        {state === "error" && !confirm && <p className="entry-error" role="alert">Could not sign out. Try again.</p>}
      </div>
      <dialog ref={dialog} className="draft-signout-dialog" aria-labelledby="draft-signout-title"
        onCancel={(event) => { event.stopPropagation(); if (state === "pending") event.preventDefault(); else setConfirm(false); }}
        onKeyDown={(event) => {
          if (event.key === "Escape") event.stopPropagation();
          if (event.key !== "Tab") return;
          const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled");
          const first = buttons[0];
          const last = buttons[buttons.length - 1];
          if (event.shiftKey && document.activeElement === first && last) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last && first) {
            event.preventDefault();
            first.focus();
          }
        }}
        onClose={() => {
          setConfirm(false);
          if (account.current?.open && !signOutAction.current?.disabled) signOutAction.current?.focus();
          else account.current?.querySelector("summary")?.focus();
        }}>
        <button type="button" className="draft-dialog-close button button-secondary" aria-label="Close" disabled={state === "pending"} onClick={() => setConfirm(false)}><X size={16} aria-hidden="true" /></button>
        <h2 id="draft-signout-title">Unsynced changes</h2>
        <p>Keep working to save these changes to your account, or discard the changes on this device and sign out.</p>
        {state === "error" && <p className="entry-error" role="alert">Could not sign out. Try again.</p>}
        <div>
          <button ref={keepWorking} type="button" className="button button-secondary" disabled={state === "pending"} onClick={() => setConfirm(false)}>Keep working</button>
          <button type="button" className="button button-danger" disabled={state === "pending"} onClick={() => void signOut(true)}>{state === "pending" ? "Signing out…" : "Discard and sign out"}</button>
        </div>
      </dialog>
    </details>
  );
}

export function WorkspaceShell({ ownerId, children }: { ownerId: string; children: ReactNode }) {
  return <WorkspaceDraftProvider ownerId={ownerId}>
    <WorkspaceSession ownerId={ownerId}><ShellContents ownerId={ownerId}>{children}</ShellContents></WorkspaceSession>
  </WorkspaceDraftProvider>;
}

function ShellContents({ ownerId, children }: { ownerId: string; children: ReactNode }) {
  const path = usePathname();
  const active = sections.find(({ href }) => path === href) ??
    (path.endsWith("/conflict") ? sections[3] : path.startsWith("/app/drafts/") ? sections[1] : sections[0]);
  const online = useSyncExternalStore(subscribeConnection, () => navigator.onLine, () => null);

  return (
    <div className="workspace-shell">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <aside className="workspace-rail"><WorkspaceBrand /><WorkspaceNavigation activeHref={active.href} /></aside>
      <div className="workspace-body">
        <header className="workspace-header">
          <details className="mobile-navigation" onKeyDown={closeOnEscape} onToggle={keepOneMenuOpen}>
            <summary className="button button-secondary"><Menu size={18} aria-hidden="true" /> Menu</summary>
            <div className="menu-panel">
              <WorkspaceNavigation activeHref={active.href} mobile />
            </div>
          </details>
          <span className="workspace-context">{active.label}</span>
          <div className="workspace-tools">
            {online !== null && <span className="connection" role="status">
              {online ? <Wifi size={16} aria-hidden="true" /> : <WifiOff size={16} aria-hidden="true" />}
              <span>{online ? "Online" : "Offline"}</span>
            </span>}
            <AccountMenu />
          </div>
        </header>
        <main id="main-content" className="workspace-main" tabIndex={-1}>
          {children}
          <Onboarding ownerId={ownerId} />
        </main>
      </div>
    </div>
  );
}
