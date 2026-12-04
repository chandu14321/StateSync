"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from "react";
import { createDraftSync } from "@/client/drafts/sync";

type FlushEdits = () => Promise<boolean>;
type DraftSync = ReturnType<typeof createDraftSync>;

const WorkspaceDrafts = createContext<{
  ownerId: string;
  offlineShell: boolean;
  sync: DraftSync | null;
  flush: FlushEdits;
  hasEditor: () => boolean;
  discardEditor: () => void;
  register: (flush: FlushEdits, discard: () => void) => () => void;
}>({
  ownerId: "",
  offlineShell: false,
  sync: null,
  flush: async () => true,
  hasEditor: () => false,
  discardEditor: () => {},
  register: () => () => {},
});

export function WorkspaceDraftProvider({ ownerId, offlineShell = false, children }: {
  ownerId: string;
  offlineShell?: boolean;
  children: ReactNode;
}) {
  const editor = useRef<{ flush: FlushEdits; discard: () => void } | null>(null);
  const sync = useMemo(() => createDraftSync(ownerId), [ownerId]);
  const value = useMemo(() => ({
    ownerId,
    offlineShell,
    sync,
    flush: () => editor.current?.flush() ?? Promise.resolve(true),
    hasEditor: () => editor.current !== null,
    discardEditor: () => editor.current?.discard(),
    register(flush: FlushEdits, discard: () => void) {
      const registration = { flush, discard };
      editor.current = registration;
      return () => {
        if (editor.current === registration) editor.current = null;
      };
    },
  }), [ownerId, offlineShell, sync]);

  useEffect(() => sync.start(), [sync]);
  return <WorkspaceDrafts.Provider value={value}>{children}</WorkspaceDrafts.Provider>;
}

export function useWorkspaceDrafts() {
  return useContext(WorkspaceDrafts);
}

const idle: ReturnType<DraftSync["getState"]> = { phase: "idle", drafts: {}, summaries: [], listFailed: false };
const serverState = () => idle;
const noSubscription = () => () => {};

export function useDraftSyncState() {
  const { sync } = useWorkspaceDrafts();
  return useSyncExternalStore(sync?.subscribe ?? noSubscription, sync?.getState ?? serverState, serverState);
}

export function WorkspaceDraftLink({ href, className, children }: {
  href: string;
  className?: string;
  children: ReactNode;
}) {
  const { offlineShell, flush, hasEditor } = useWorkspaceDrafts();
  const router = useRouter();
  if (offlineShell) return <a href={href} className={className} onClick={(event) => {
    if (!hasEditor() || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const destination = event.currentTarget.href;
    void flush().then((saved) => { if (saved) window.location.assign(destination); });
  }}>{children}</a>;
  return <Link href={href} className={className} onNavigate={(event) => {
    if (!hasEditor()) return;
    event.preventDefault();
    void flush().then((saved) => { if (saved) router.push(href); });
  }}>{children}</Link>;
}
