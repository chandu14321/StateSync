"use client";

import { usePathname } from "next/navigation";
import Link from "next/link";
import { ChevronsUpDown, CircleUserRound, Files, GitCompareArrows, History, LayoutDashboard, Menu, Settings, Wifi, WifiOff } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode, type SyntheticEvent } from "react";
import { Brand } from "./brand";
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
  return (
    <nav aria-label="Workspace">
      {sections.map(({ href, icon: Icon, label }) => (
        <Link key={href} href={href} aria-current={activeHref === href ? "page" : undefined} onNavigate={() => {
          if (!mobile) return;
          const menu = document.querySelector<HTMLDetailsElement>(".mobile-navigation");
          if (menu) menu.open = false;
          if (activeHref === href) document.getElementById("workspace-title")?.focus();
        }}>
          <Icon size={18} strokeWidth={1.75} aria-hidden="true" />{label}
        </Link>
      ))}
    </nav>
  );
}

function AccountMenu() {
  const [state, setState] = useState<"idle" | "pending" | "error">("idle");

  async function signOut() {
    setState("pending");
    try {
      window.location.replace(await postAuth("signout"));
    } catch {
      setState("error");
    }
  }

  return (
    <details className="account-menu" onKeyDown={closeOnEscape} onToggle={keepOneMenuOpen}>
      <summary className="button button-secondary"><CircleUserRound size={18} aria-hidden="true" /><span>Account</span><ChevronsUpDown size={13} aria-hidden="true" /></summary>
      <div className="menu-panel">
        <button type="button" disabled={state === "pending"} onClick={signOut}>{state === "pending" ? "Signing out…" : "Sign out"}</button>
        {state === "error" && <p className="entry-error" role="alert">Could not sign out. Try again.</p>}
      </div>
    </details>
  );
}

export function WorkspaceShell({ ownerId, children }: { ownerId: string; children: ReactNode }) {
  const path = usePathname();
  const active = sections.find(({ href }) => path === href) ?? sections[0];
  const online = useSyncExternalStore(subscribeConnection, () => navigator.onLine, () => null);
  const previous = useRef(path);

  useEffect(() => {
    if (previous.current !== path) {
      previous.current = path;
      document.getElementById("workspace-title")?.focus();
    }
  }, [path]);

  return (
    <div className="workspace-shell">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <aside className="workspace-rail"><Brand /><WorkspaceNavigation activeHref={active.href} /></aside>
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
