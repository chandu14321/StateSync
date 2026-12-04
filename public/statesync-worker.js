/* global self, caches, fetch, Request, Response, Headers, URL */
const cacheName = "statesync-offline-v1";
const shellPath = "/offline-workspace";
const staticPath = /^\/_next\/static\/[\w./%()[\]@,+~-]+\.(?:css|js|woff2)$/;
const draftPath = /^\/app\/drafts\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}(?:\/conflict)?$/i;

let warming;

function safeStaticUrl(value, base = self.location.origin) {
  const url = new URL(value.replaceAll("&amp;", "&"), base);
  if (url.origin === self.location.origin && staticPath.test(url.pathname)) {
    return url;
  }
  return null;
}

async function warmShell() {
  const response = await fetch(shellPath, {
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    headers: { Accept: "text/html" },
  });
  if (!response.ok || !response.headers.get("content-type")?.startsWith("text/html")) {
    throw new Error("Offline workspace is unavailable.");
  }

  const html = await response.text();
  if (!html.includes('id="statesync-offline-shell"')) {
    throw new Error("Unexpected offline workspace response.");
  }

  const urls = new Map();
  function collect(value, base) {
    const url = safeStaticUrl(value, base);
    if (url) urls.set(url.href, url);
  }
  for (const tag of html.matchAll(/<(?:script|link)\s[^>]+>/gi)) {
    const attribute = tag[0].match(/\s(?:src|href)="([^"]+)"/i);
    if (attribute) collect(attribute[1]);
  }

  const cache = await caches.open(cacheName);
  const assets = new Map();

  async function load(url) {
    const request = new Request(url.href, { credentials: "omit", redirect: "error", cache: "no-store" });
    const cached = await cache.match(request);
    const asset = cached?.headers.get("cache-control")?.includes("immutable") ? cached : await fetch(request);
    const type = asset.headers.get("content-type") ?? "";
    const expectedType = url.pathname.endsWith(".js") ? /javascript/
      : url.pathname.endsWith(".css") ? /^text\/css/
        : /^(?:font\/|application\/(?:font-|octet-stream))/;
    if (!asset.ok || !expectedType.test(type)) throw new Error("Offline workspace asset is unavailable.");
    if (url.pathname.endsWith(".css")) {
      for (const match of (await asset.clone().text()).matchAll(/url\(\s*["']?([^"')\s]+)["']?\s*\)/g)) {
        collect(match[1], url);
      }
    }
    assets.set(url.href, asset);
  }

  await Promise.all(Array.from(urls.values(), load));
  await Promise.all(Array.from(urls.values()).filter((url) => !assets.has(url.href)).map(load));
  await Promise.all(Array.from(assets, ([href, asset]) => cache.put(href, asset)));

  // Publish the neutral document only after its assets are available.
  const headers = new Headers({ "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  const csp = response.headers.get("Content-Security-Policy");
  if (csp) headers.set("Content-Security-Policy", csp);
  await cache.put(shellPath, new Response(html, { headers }));
}

function isWorkspacePath(path) {
  return path === "/app" || path === "/app/drafts" || path === "/app/recent" || path === "/app/conflicts" || draftPath.test(path);
}

async function offlineDocument() {
  try {
    const cache = await caches.open(cacheName);
    return (await cache.match(shellPath)) ?? unavailable();
  } catch {
    return unavailable();
  }
}

async function workspaceNavigation(request, path) {
  if (!self.navigator.onLine) return offlineDocument();
  let response;
  try {
    response = await fetch(request);
  } catch {
    return offlineDocument();
  }

  if (isWorkspacePath(path) && (response.type === "opaqueredirect" ||
      (response.redirected && new URL(response.url).pathname === "/sign-in"))) {
    // Preserve the server redirect unless an expired session can use a warmed shell.
    try {
      const cache = await caches.open(cacheName);
      const shell = await cache.match(shellPath);
      if (shell) {
        const session = await fetch("/api/workspace-session", { cache: "no-store", redirect: "error" });
        if (session.status === 401) return shell;
      }
    } catch {
      // Follow the original navigation if its redirect could not be confirmed.
    }
  }
  return response;
}

async function staticAsset(request) {
  const cached = await caches.open(cacheName).then((cache) => cache.match(request)).catch(() => undefined);
  if (cached && (!self.navigator.onLine || cached.headers.get("cache-control")?.includes("immutable"))) return cached;
  try {
    const response = await fetch(request);
    return response.ok || !cached ? response : cached;
  } catch (error) {
    if (cached) return cached;
    throw error;
  }
}

function unavailable() {
  return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Workspace unavailable offline | StateSync</title><style>body{background:#0d0d10;color:#f5f3f8;font:1rem/1.55 system-ui,sans-serif;margin:2rem}main{max-width:38rem;margin:10vh auto}h1{font-size:clamp(1.75rem,5vw,2.25rem);line-height:1.15}p{color:#c0bdcb}button{min-height:44px;background:#aa98ff;color:#100e18;border:0;border-radius:8px;padding:0 1rem;font:inherit;font-weight:600}button:focus-visible{outline:2px solid #c6bbff;outline-offset:3px}</style><main><h1>Workspace unavailable offline</h1><p>Reconnect, sign in to StateSync, and open your workspace on this device to prepare offline access.</p><form method="get"><button type="submit">Try again</button></form></main></html>', {
    status: 503,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("message", (event) => {
  if (event.data !== "prepare-offline-workspace" || !event.ports[0]) return;
  warming ??= warmShell().finally(() => { warming = undefined; });
  event.waitUntil(warming.then(
    () => event.ports[0].postMessage(true),
    () => event.ports[0].postMessage(false),
  ));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;

  const { pathname } = new URL(request.url);
  const path = pathname === "/" ? pathname : pathname.replace(/\/$/, "");
  if (request.mode === "navigate" && (isWorkspacePath(path) || path === shellPath)) {
    event.respondWith(workspaceNavigation(request, pathname));
    return;
  }

  if (["script", "style", "font"].includes(request.destination) && safeStaticUrl(request.url)) {
    // Only a neutral-shell preload can populate this cache.
    event.respondWith(staticAsset(request));
  }
});



