"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { registerOfflineWorkspace } from "@/client/offline-workspace";

export function EntryRouteFocus() {
  const pathname = usePathname();
  const previous = useRef<string | null>(null);

  useEffect(() => { void registerOfflineWorkspace().catch(() => undefined); }, []);

  useEffect(() => {
    const from = previous.current;
    if (from === pathname) return;
    previous.current = pathname;

    // Preserve a fresh landing visit's tab order and native in-page links.
    if ((pathname === "/" && from === null) || window.location.hash) return;
    document.querySelector<HTMLElement>("main h1[data-route-heading]")?.focus({ preventScroll: true });
  }, [pathname]);

  return null;
}
