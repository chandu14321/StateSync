"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useWorkspaceDrafts } from "./workspace-drafts";
import { forgetOfflineOwner, prepareOfflineWorkspace, rememberOfflineOwner } from "@/client/offline-workspace";

const sessionKey = "statesync:workspace-session";

let channelForDocument: BroadcastChannel | null | undefined;

function sessionChannel(): BroadcastChannel | null {
  if (channelForDocument !== undefined) return channelForDocument;
  try {
    channelForDocument = new BroadcastChannel(sessionKey);
  } catch {
    // Storage events and focus revalidation also handle account changes.
    channelForDocument = null;
  }
  return channelForDocument;
}

export function announceWorkspaceOwner(ownerId: string | null) {
  if (ownerId === null) forgetOfflineOwner();
  else rememberOfflineOwner(ownerId);
  const state = JSON.stringify(ownerId);
  try {
    window.localStorage.setItem(sessionKey, state);
  } catch {
    // Broadcast to other tabs even when localStorage is unavailable.
  }
  const channel = sessionChannel();
  try {
    channel?.postMessage(state);
  } catch {
    // A broadcast failure does not undo the session change.
  }
}

export function WorkspaceSession({ ownerId, children }: { ownerId: string; children: ReactNode }) {
  const { discardEditor, flush, sync } = useWorkspaceDrafts();
  const [state, setState] = useState<"active" | "checking" | "save-failed">("active");

  useEffect(() => {
    let stopped = false;
    let changing = false;
    const current = JSON.stringify(ownerId);
    const controller = new AbortController();
    const channel = sessionChannel();

    function receive(value: unknown) {
      if (typeof value !== "string" || value === current || changing || stopped) return;
      changing = true;
      setState("checking");
      if (value === "null") {
        discardEditor();
        window.location.reload();
        return;
      }
      void flush().then((saved) => {
        if (stopped) return;
        if (saved) window.location.reload();
        else setState("save-failed");
      });
    }

    function onStorage(event: StorageEvent) {
      if (event.key === sessionKey) receive(event.newValue);
    }

    async function verify() {
      if (changing || !navigator.onLine) return;
      try {
        const response = await fetch("/api/workspace-session", { cache: "no-store", signal: controller.signal });
        if (stopped) return;
        if (response.status === 401) sync?.expireSession();
        if (!response.ok) return;
        const session = await response.json();
        if (session.ownerId === ownerId) sync?.resumeSession();
        else if (typeof session.ownerId === "string") receive(JSON.stringify(session.ownerId));
      } catch {
        // Keep the active owner when the server cannot confirm the session.
      }
    }

    function onPageShow(event: PageTransitionEvent) {
      if (!event.persisted) return;
      try {
        receive(window.localStorage.getItem(sessionKey));
      } catch {
        // Continue with the server-side session check.
      }
      void verify();
    }

    function onSignal(event: MessageEvent<unknown>) {
      receive(event.data);
    }

    channel?.addEventListener("message", onSignal);
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", verify);
    window.addEventListener("pageshow", onPageShow);
    announceWorkspaceOwner(ownerId);
    void prepareOfflineWorkspace().catch(() => undefined);

    return () => {
      stopped = true;
      controller.abort();
      channel?.removeEventListener("message", onSignal);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", verify);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [discardEditor, flush, ownerId, sync]);

  async function retry() {
    setState("checking");
    if (await flush()) window.location.reload();
    else setState("save-failed");
  }

  return <>
    <div hidden={state !== "active"}>{children}</div>
    {state !== "active" && <main className="workspace-main">
      <section className="workspace-panel" aria-labelledby="workspace-session-title">
        <h1 id="workspace-session-title">Workspace account changed</h1>
        {state === "checking"
          ? <p role="status">Checking your workspace…</p>
          : <><p role="alert">Your previous account has edits that could not be saved on this device.</p>
            <button type="button" className="button button-secondary" onClick={() => void retry()}>Retry saving</button></>}
      </section>
    </main>}
  </>;
}
