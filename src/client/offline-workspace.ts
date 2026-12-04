const offlineOwnerKey = "statesync:offline-owner";

export function getOfflineOwner(): string | null {
  try {
    return window.localStorage.getItem(offlineOwnerKey);
  } catch {
    return null;
  }
}

export function rememberOfflineOwner(ownerId: string): void {
  try {
    window.localStorage.setItem(offlineOwnerKey, ownerId);
  } catch {
    // A browser with local storage disabled cannot reopen a private partition offline.
  }
}

export function forgetOfflineOwner(): void {
  try {
    window.localStorage.removeItem(offlineOwnerKey);
  } catch {
    // Sign-out still closes the browser's server session.
  }
}

export function observeOfflineOwner(onChange: () => void): () => void {
  function onStorage(event: StorageEvent) {
    if (event.key === offlineOwnerKey || event.key === null) onChange();
  }
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}

export async function registerOfflineWorkspace(): Promise<ServiceWorkerRegistration | undefined> {
  if (!window.isSecureContext || !("serviceWorker" in navigator)) return;
  return navigator.serviceWorker.register("/statesync-worker.js", { updateViaCache: "none" });
}

export async function prepareOfflineWorkspace(): Promise<void> {
  let channel: MessageChannel | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    if (!await registerOfflineWorkspace()) return;
    await Promise.race([
      new Promise<void>((resolve) => { timeout = setTimeout(resolve, 30_000); }),
      (async () => {
        const worker = (await navigator.serviceWorker.ready).active;
        if (!worker) return;
        await new Promise<void>((resolve) => {
          channel = new MessageChannel();
          channel.port1.onmessage = () => resolve();
          worker.postMessage("prepare-offline-workspace", [channel.port2]);
        });
      })(),
    ]);
  } catch {
    // An unavailable cache doesn't interrupt the signed-in workspace.
  } finally {
    clearTimeout(timeout);
    channel?.port1.close();
  }
}
