import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, expect, test as base, type BrowserContext, type Page, type Request } from "@playwright/test";
import type { Checkpoint } from "../../src/domain/checkpoint";
import type { DraftApiRequest, DraftApiResponse } from "../../src/domain/draft-api";

const configuredOrigin = URL.parse(process.env.APP_ORIGIN ?? "");
const loopbackJudging = configuredOrigin?.protocol === "https:" &&
  ["localhost", "127.0.0.1", "[::1]"].includes(configuredOrigin.hostname) &&
  process.env.STATESYNC_DEPLOYMENT === "judging";
const draftRoute = /\/app\/drafts\/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const offlineCache = "statesync-offline-v1";
const offlineShell = "/offline-workspace";

type Account = { userId: string; identifier: string; passcode: string };
type Update = DraftApiRequest<"update">;
type LocalState = {
  working: Checkpoint;
  acknowledged: Checkpoint | null;
  dirty: boolean;
  outbox: { request: { mutationId: string; baseRevision: number } } | null;
};

function fixtureAccount(operation: "create" | "remove", ...args: string[]) {
  return execFileSync(process.execPath, ["--import", "tsx", "tests/fixtures/entry-account.mts", operation, ...args], {
    encoding: "utf8",
  });
}

async function signIn(page: Page, account: Account) {
  if (new URL(page.url()).pathname !== "/sign-in") await page.goto("/sign-in");
  await expect(page.getByRole("heading", { name: "Demo sign-in" })).toBeVisible();
  try {
    await page.getByLabel("Account identifier").fill(account.identifier, { timeout: 5_000 });
    await page.getByLabel("Passcode").fill(account.passcode, { timeout: 5_000 });
  } catch {
    throw new Error("Could not enter the synthetic sign-in credentials.");
  }
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
  const dismiss = page.getByRole("button", { name: "Got it", exact: true });
  // Onboarding is already dismissed on repeated sign-ins to this profile.
  if (await dismiss.isVisible()) await dismiss.click();
}

type Workspace = {
  account: Account;
  page: Page;
  createAccount: () => Account;
  newDevice: (prepare?: (page: Page) => Promise<void>) => Promise<Page>;
  restartOffline: () => Promise<Page>;
};

const test = base.extend<{ workspace: Workspace }>({
  workspace: async ({ baseURL, browser }, provide) => {
    const profileDirectory = await mkdtemp(join(tmpdir(), "statesync-cloud-recovery-"));
    const accounts: Account[] = [];
    const devices: BrowserContext[] = [];
    let profile: BrowserContext | undefined;

    function createAccount() {
      const account = JSON.parse(fixtureAccount("create")) as Account;
      accounts.push(account);
      return account;
    }

    async function launchProfile(offline: boolean) {
      profile = await chromium.launchPersistentContext(profileDirectory, {
        baseURL,
        // The self-signed local server is also fetched by the service worker process.
        args: ["--ignore-certificate-errors"],
        ignoreHTTPSErrors: true,
        offline,
      });
      return profile.pages()[0] ?? profile.newPage();
    }

    try {
      const account = createAccount();
      const page = await launchProfile(false);
      await signIn(page, account);
      await provide({
        page,
        account,
        createAccount,
        newDevice: async (prepare) => {
          const context = await browser.newContext({
            baseURL,
            ignoreHTTPSErrors: true,
            viewport: { width: 390, height: 700 },
          });
          devices.push(context);
          const device = await context.newPage();
          await prepare?.(device);
          await signIn(device, account);
          return device;
        },
        restartOffline: async () => {
          await profile?.close();
          return launchProfile(true);
        },
      });
    } finally {
      try {
        await Promise.all([profile?.close(), ...devices.map((context) => context.close())]);
      } finally {
        try {
          for (const account of accounts) fixtureAccount("remove", account.userId, account.identifier);
        } finally {
          await rm(profileDirectory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
        }
      }
    }
  },
});

test.use({ trace: "off", screenshot: "off", video: "off", launchOptions: { args: ["--ignore-certificate-errors"] } });
test.skip(!loopbackJudging, "Requires the isolated loopback HTTPS judging test server");
test.describe.configure({ timeout: 90_000 });

const input = (page: Page, label: string) => page.getByLabel(label, { exact: true });
const synced = (page: Page) => page.getByText("Synced to your account", { exact: true });
const offlinePending = (page: Page) => page.getByText("Offline — changes pending", { exact: true });
const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });

async function createDraft(page: Page) {
  await page.getByRole("button", { name: "Create draft", exact: true }).click();
  await expect(page).toHaveURL(draftRoute);
  await expect(heading(page, "Brief")).toBeVisible();
  await expect(synced(page)).toBeVisible({ timeout: 15_000 });
  const url = page.url();
  const draftId = new URL(url).pathname.split("/").at(-1)!;
  return { url, draftId, api: "/api/drafts/" + draftId };
}

async function serverCheckpoint(page: Page, api: string) {
  const response = await page.request.get(api);
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toBe("no-store");
  const result: DraftApiResponse<"get"> = await response.json();
  return result.checkpoint;
}

function localState(page: Page, ownerId: string, draftId: string) {
  return page.evaluate(({ ownerId, draftId }) => new Promise<LocalState | undefined>((resolve, reject) => {
    const open = indexedDB.open("statesync-local-drafts");
    open.onupgradeneeded = () => open.transaction?.abort();
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("drafts", "readonly");
      const read = tx.objectStore("drafts").get([ownerId, draftId]);
      tx.oncomplete = () => {
        db.close();
        resolve(read.result);
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
    };
  }), { ownerId, draftId });
}

async function waitForOfflineShell(page: Page) {
  await expect.poll(() => page.evaluate(async ({ cacheName, shell }) => {
    const cache = await caches.open(cacheName);
    return Boolean(navigator.serviceWorker.controller && await cache.match(shell));
  }, { cacheName: offlineCache, shell: offlineShell }).catch(() => false), { timeout: 20_000 }).toBe(true);
}

async function chooseSignOut(page: Page) {
  const action = page.getByRole("button", { name: "Sign out", exact: true });
  if (!await action.isVisible()) await page.getByText("Account", { exact: true }).click();
  await action.click();
}

test("A03 a separate signed-in device restores the acknowledged campaign and excludes offline edits", async ({ workspace }) => {
  const { page } = workspace;
  const { api, draftId, url } = await createDraft(page);
  const fields = [
    ["Campaign name", "Workshop registrations"],
    ["Objective", "Sign up local business owners"],
    ["Target audience", "Local business owners"],
    ["Notes", "Confirmed brief notes"],
    ["Budget", "3000"],
    ["Cost per lead", "750"],
  ] as const;
  for (const [label, value] of fields) await input(page, label).fill(value);

  await page.getByRole("button", { name: "Continue", exact: true }).click();
  const checklistItem = "Request approval";
  await page.getByRole("checkbox", { name: "Draft creative", exact: true }).check();
  await page.getByRole("button", { name: "Select " + checklistItem, exact: true }).click();
  await expect.poll(async () => {
    const checkpoint = await serverCheckpoint(page, api);
    return checkpoint.view;
  }).toMatchObject({ step: 2, activeItemId: "approval" });
  await expect(synced(page)).toBeVisible({ timeout: 15_000 });

  await page.context().setOffline(true);
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await input(page, "Notes").fill("Private until this browser reconnects");
  await expect(offlinePending(page)).toBeVisible();
  await expect.poll(async () => (await localState(page, workspace.account.userId, draftId))?.working.data.brief.notes)
    .toBe("Private until this browser reconnects");

  const other = await workspace.newDevice();
  await other.getByRole("link", { name: "Continue draft", exact: true }).click();
  await expect(other).toHaveURL(url);
  await expect(heading(other, "Checklist")).toBeVisible();
  const active = other.getByRole("button", { name: "Select " + checklistItem, exact: true });
  await expect(active).toHaveAttribute("aria-pressed", "true");
  await expect(active).toBeInViewport();
  await expect(other.getByRole("checkbox", { name: "Draft creative", exact: true })).toBeChecked();
  await other.getByRole("button", { name: "Back", exact: true }).click();
  for (const [label, value] of fields) await expect(input(other, label)).toHaveValue(value);
  await expect(other.getByRole("status", { name: "Estimated leads", exact: true })).toHaveText("4");
});

test("A04 the warmed shell reopens pending work after a full offline Chromium restart", async ({ workspace }) => {
  const { page } = workspace;
  const { api, draftId, url } = await createDraft(page);
  const baseline = await serverCheckpoint(page, api);
  await waitForOfflineShell(page);
  const cachedPaths = await page.evaluate(async (name) => {
    const cache = await caches.open(name);
    return (await cache.keys()).map(({ url }) => {
      const parsed = new URL(url);
      return parsed.origin === location.origin ? parsed.pathname : url;
    });
  }, offlineCache);
  expect(cachedPaths).toContain(offlineShell);
  expect(cachedPaths.some((path) => path.startsWith("/_next/static/"))).toBe(true);
  expect(cachedPaths.filter((path) => path !== offlineShell && !path.startsWith("/_next/static/"))).toEqual([]);

  const notes = "Saved through an offline browser restart";
  await page.context().setOffline(true);
  await input(page, "Notes").fill(notes);
  await expect(offlinePending(page)).toBeVisible();
  await expect.poll(() => localState(page, workspace.account.userId, draftId)).toMatchObject({
    working: { data: { brief: { notes } } },
    acknowledged: { revision: baseline.revision },
    dirty: true,
  });
  await page.reload();
  await expect(input(page, "Notes")).toHaveValue(notes);
  await expect(offlinePending(page)).toBeVisible();

  const frozen = (await localState(page, workspace.account.userId, draftId))?.outbox;
  expect(frozen?.request.baseRevision).toBe(baseline.revision);
  expect(frozen?.request.mutationId).toBeTruthy();

  const reopened = await workspace.restartOffline();
  expect(await reopened.evaluate(() => navigator.onLine)).toBe(false);
  await reopened.goto(url);
  await expect(input(reopened, "Notes")).toHaveValue(notes);
  await expect(offlinePending(reopened)).toBeVisible();
  await expect.poll(() => localState(reopened, workspace.account.userId, draftId)).toMatchObject({
    working: { data: { brief: { notes } } },
    acknowledged: { revision: baseline.revision },
    dirty: true,
  });

  expect((await localState(reopened, workspace.account.userId, draftId))?.outbox).toEqual(frozen);

  const unknownUrl = new URL("/app/drafts/" + randomUUID(), url).href;
  await reopened.goto(unknownUrl);
  await expect(heading(reopened, "Draft unavailable")).toBeVisible();
  await expect(heading(reopened, "Draft unavailable")).toBeFocused();
  await reopened.goto("/app/drafts");
  await expect(heading(reopened, "My Drafts")).toBeFocused();
  await reopened.goto(url);
  await expect(input(reopened, "Notes")).toHaveValue(notes);

  await reopened.context().setOffline(false);
  await expect(synced(reopened)).toBeVisible({ timeout: 20_000 });
  await expect(reopened.getByText("Account", { exact: true })).toBeVisible();
  const other = await workspace.newDevice();
  await other.getByRole("link", { name: "Continue draft", exact: true }).click();
  await expect(other).toHaveURL(url);
  await expect(input(other, "Notes")).toHaveValue(notes);
  expect(await serverCheckpoint(other, api)).toMatchObject({
    revision: baseline.revision + 1,
    data: { brief: { notes } },
  });

  // Model a registered browser that has yet to warm the offline shell.
  await waitForOfflineShell(other);
  await other.context().setOffline(true);
  await other.evaluate(async ({ name, shell }) => {
    await (await caches.open(name)).delete(shell);
  }, { name: offlineCache, shell: offlineShell });
  await other.goto(unknownUrl);
  await expect(heading(other, "Workspace unavailable offline")).toBeVisible();
  await expect(other.getByText(/reconnect/i)).toBeVisible();
});

test("A05 an ambiguous real commit retries its frozen request and the late receipt preserves a newer edit", async ({ workspace }) => {
  const { page, account } = workspace;
  const { api, draftId } = await createDraft(page);
  const baseline = await serverCheckpoint(page, api);
  const firstName = "First committed campaign name";
  const newerName = "Newer name entered during sync";
  const releaseLostResponse = Promise.withResolvers<void>();
  const releaseNewerCommit = Promise.withResolvers<void>();
  const attempts: { raw: string | null; body: Update; response?: DraftApiResponse<"update"> }[] = [];

  await page.route("**" + api, async (route) => {
    if (route.request().method() !== "PATCH") return route.continue();
    const index = attempts.length;
    const attempt = { raw: route.request().postData(), body: route.request().postDataJSON() } as typeof attempts[number];
    attempts.push(attempt);
    if (index === 2) await releaseNewerCommit.promise;
    const response = await route.fetch();
    attempt.response = await response.json();
    if (index === 0) {
      await releaseLostResponse.promise;
      await route.abort("failed");
    } else {
      await route.fulfill({ response });
    }
  });

  try {
    await input(page, "Campaign name").fill(firstName);
    await expect.poll(() => attempts[0]?.response?.checkpoint?.revision, { timeout: 15_000 }).toBe(baseline.revision + 1);
    expect((await serverCheckpoint(page, api)).data.brief.name).toBe(firstName);

    await input(page, "Campaign name").fill(newerName);
    await expect.poll(() => localState(page, account.userId, draftId)).toMatchObject({
      working: { data: { brief: { name: newerName } } },
      acknowledged: { revision: baseline.revision },
      dirty: true,
    });
    expect(attempts).toHaveLength(1);
    releaseLostResponse.resolve();

    await expect.poll(() => attempts[2]?.body.baseRevision, { timeout: 20_000 }).toBe(baseline.revision + 1);
    expect(attempts[1].raw).toBe(attempts[0].raw);
    expect(attempts[1].response).toEqual(attempts[0].response);
    expect(attempts[2].body.mutationId).not.toBe(attempts[0].body.mutationId);
    expect(attempts[2].body.checkpoint.data.brief.name).toBe(newerName);
    await expect(input(page, "Campaign name")).toHaveValue(newerName);
    expect(await serverCheckpoint(page, api)).toMatchObject({
      revision: baseline.revision + 1,
      data: { brief: { name: firstName } },
    });

    const changedRequest = structuredClone(attempts[0].body);
    changedRequest.checkpoint.data.brief.name = "Changed under the original mutation ID";
    const response = await page.request.patch(api, {
      data: changedRequest,
      headers: { Origin: new URL(page.url()).origin },
    });
    expect(response.status()).toBe(409);
    expect(await response.json()).toMatchObject({ code: "MUTATION_ID_REUSED" });

    releaseNewerCommit.resolve();
    await expect(synced(page)).toBeVisible({ timeout: 15_000 });
    expect(await serverCheckpoint(page, api)).toMatchObject({
      revision: baseline.revision + 2,
      data: { brief: { name: newerName } },
    });
  } finally {
    releaseLostResponse.resolve();
    releaseNewerCommit.resolve();
    await page.unrouteAll({ behavior: "ignoreErrors" });
  }
});

test("A08 and A09 expiry, same-account recovery and pending sign-out preserve the owner boundary", async ({ workspace }) => {
  const { page, account } = workspace;
  const { api, draftId, url } = await createDraft(page);
  const baseline = await serverCheckpoint(page, api);
  await waitForOfflineShell(page);

  const context = page.context();
  await context.setOffline(true);
  await input(page, "Campaign name").fill("Pending when the session expires");
  await expect(offlinePending(page)).toBeVisible();
  await context.clearCookies({ name: /authjs\.session-token(?:\.\d+)?$/ });
  const expired = page.waitForResponse((response) => response.status() === 401 &&
    [api, "/api/workspace-session"].includes(new URL(response.url()).pathname));
  await context.setOffline(false);
  expect((await expired).headers()["cache-control"]).toBe("no-store");
  const unauthenticatedWrite = await page.request.patch(api, {
    data: {
      mutationId: randomUUID(),
      baseRevision: baseline.revision,
      checkpoint: {
        ...baseline,
        baseRevision: baseline.revision,
        data: { ...baseline.data, brief: { ...baseline.data.brief, name: "Unauthenticated write" } },
      },
    } satisfies Update,
    headers: { Origin: new URL(url).origin },
  });
  expect(unauthenticatedWrite.status()).toBe(401);
  expect(await unauthenticatedWrite.json()).toMatchObject({ code: "UNAUTHENTICATED" });
  const reauthenticate = page.getByRole("link", { name: "Sign in again", exact: true });
  await expect(reauthenticate.first()).toBeVisible({ timeout: 15_000 });

  const kept = "Edited after the server refused the expired session";
  await input(page, "Notes").fill(kept);
  await expect.poll(() => localState(page, account.userId, draftId)).toMatchObject({
    working: { data: { brief: { notes: kept } } },
    acknowledged: { revision: baseline.revision },
    dirty: true,
  });
  await page.reload();
  await expect(page).toHaveURL(url);
  await expect(input(page, "Notes")).toHaveValue(kept);
  await expect(reauthenticate.first()).toBeVisible({ timeout: 15_000 });

  const foreign = workspace.createAccount();
  const popupOpened = context.waitForEvent("page");
  await reauthenticate.first().click();
  const signInTab = await popupOpened;
  await signInTab.waitForURL(/\/sign-in/);
  const wrongAccountWrites: string[] = [];
  const recordWrites = (request: Request) => {
    const path = new URL(request.url()).pathname;
    if ((path === api && request.method() === "PATCH") ||
      (path === "/api/drafts" && request.method() === "POST" && request.postData()?.includes(draftId))) {
      wrongAccountWrites.push(path);
    }
  };
  context.on("request", recordWrites);
  try {
    await signIn(signInTab, foreign);
    await expect(signInTab.getByRole("link", { name: "Continue draft", exact: true })).toHaveCount(0);
    const list = await signInTab.request.get("/api/drafts");
    expect(list.status()).toBe(200);
    expect(await list.json()).toEqual({ drafts: [] });
    const read = await signInTab.request.get(api);
    expect(read.status()).toBe(404);
    expect(await read.json()).toMatchObject({ code: "NOT_FOUND" });
    await signInTab.goto(url);
    await expect(heading(signInTab, "Draft unavailable")).toBeVisible();
    await expect(input(page, "Notes")).toBeHidden({ timeout: 15_000 });
    expect(wrongAccountWrites).toEqual([]);
    await chooseSignOut(signInTab);
    await expect(signInTab).toHaveURL(/\/$/);
  } finally {
    context.off("request", recordWrites);
  }

  await signIn(signInTab, account);
  await signInTab.getByRole("link", { name: "Continue draft", exact: true }).click();
  await expect(signInTab).toHaveURL(url);
  await expect(input(signInTab, "Notes")).toHaveValue(kept);
  await expect(synced(signInTab)).toBeVisible({ timeout: 20_000 });
  const recovered = await serverCheckpoint(signInTab, api);
  expect(recovered.revision).toBeGreaterThan(baseline.revision);
  expect(recovered.data.brief).toMatchObject({ name: "Pending when the session expires", notes: kept });

  await context.route("**" + api, (route) => route.request().method() === "PATCH"
    ? route.abort("failed")
    : route.continue());
  const discarded = "Discarded only on explicit confirmation";
  await input(signInTab, "Notes").fill(discarded);
  await expect.poll(() => localState(signInTab, account.userId, draftId)).toMatchObject({
    working: { data: { brief: { notes: discarded } } },
    dirty: true,
  });
  await chooseSignOut(signInTab);
  const decision = signInTab.getByRole("dialog");
  await expect(decision).toBeVisible({ timeout: 15_000 });
  await expect(decision.getByRole("button", { name: "Keep working", exact: true })).toBeFocused();
  await signInTab.keyboard.press("Tab");
  await signInTab.keyboard.press("Tab");
  await expect(decision.getByRole("button", { name: "Close", exact: true })).toBeFocused();
  await decision.getByRole("button", { name: "Keep working", exact: true }).click();
  await expect(decision).toBeHidden();
  await expect(signInTab.getByRole("button", { name: "Sign out", exact: true })).toBeFocused();
  await expect(input(signInTab, "Notes")).toHaveValue(discarded);
  expect(await serverCheckpoint(signInTab, api)).toEqual(recovered);

  await chooseSignOut(signInTab);
  await decision.getByRole("button", { name: "Discard and sign out", exact: true }).click();
  await expect(signInTab).toHaveURL(/\/$/);
  expect((await signInTab.request.get("/api/workspace-session")).status()).toBe(401);
  await context.unrouteAll({ behavior: "ignoreErrors" });
  await signIn(signInTab, account);
  expect(await serverCheckpoint(signInTab, api)).toEqual(recovered);
  await signInTab.getByRole("link", { name: "Continue draft", exact: true }).click();
  await expect(input(signInTab, "Notes")).toHaveValue(kept);
});


test("sign-out from another tab requires a decision before discarding an unsaved edit", async ({ workspace }) => {
  const { page } = workspace;
  const { api } = await createDraft(page);
  const baseline = await serverCheckpoint(page, api);
  const peer = await page.context().newPage();
  await peer.goto("/app");
  await expect(peer.getByRole("link", { name: "Continue draft" })).toBeVisible();

  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args: Parameters<IDBObjectStore["put"]>) {
      if (this.name === "drafts") throw new DOMException("Storage is full", "QuotaExceededError");
      return put.apply(this, args);
    };
  });
  const notes = "In-memory notes in the other tab";
  await input(page, "Notes").fill(notes);
  await expect(page.getByText("Could not save on this device", { exact: true })).toBeVisible();

  await chooseSignOut(peer);
  const decision = peer.getByRole("dialog");
  await expect(decision).toBeVisible({ timeout: 15_000 });
  await decision.getByRole("button", { name: "Keep working", exact: true }).click();
  await expect(input(page, "Notes")).toHaveValue(notes);
  expect(await serverCheckpoint(peer, api)).toEqual(baseline);

  await chooseSignOut(peer);
  await decision.getByRole("button", { name: "Discard and sign out", exact: true }).click();
  await expect(peer).toHaveURL(/\/$/);
  await expect(input(page, "Notes")).toBeHidden();
});

test("a draft list error shows its reason and can be retried", async ({ workspace }) => {
  const { page } = workspace;
  let unavailable = true;
  await page.route("**/api/drafts", (route) => unavailable && route.request().method() === "GET"
    ? route.fulfill({ status: 503 })
    : route.continue());
  await page.goto("/app/drafts");
  const failure = page.getByText("Could not refresh drafts from your account.", { exact: true });
  await expect(failure).toBeVisible();
  const empty = page.getByText("No drafts are available here yet.", { exact: true });
  await expect(empty).toBeHidden();
  unavailable = false;
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(failure).toBeHidden();
  await expect(empty).toBeVisible();
});

test("a cloud draft stays discoverable while its detail request is unavailable", async ({ workspace }) => {
  const { page } = workspace;
  const { api, url } = await createDraft(page);
  const name = "Discoverable during a detail failure";
  await input(page, "Campaign name").fill(name);
  await expect.poll(async () => (await serverCheckpoint(page, api)).data.brief.name).toBe(name);
  let unavailable = true;
  const device = await workspace.newDevice(async (device) => {
    await device.route("**" + api, (route) => unavailable ? route.fulfill({ status: 503 }) : route.continue());
  });
  await device.goto("/app/drafts");
  await device.getByRole("link", { name: new RegExp(name) }).click();
  await expect(device).toHaveURL(url);
  await expect(device.getByText("This draft is on your account. Retry to open it on this device.")).toBeVisible();
  unavailable = false;
  await device.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(input(device, "Campaign name")).toHaveValue(name);
});

test("a stale server revision preserves queued work and opens pending review", async ({ workspace }) => {
  const { page, account } = workspace;
  const { api, draftId, url } = await createDraft(page);
  const baseline = await serverCheckpoint(page, api);
  await page.context().setOffline(true);
  await input(page, "Notes").fill("Local edit awaiting review");
  await expect(offlinePending(page)).toBeVisible();

  const peer = await workspace.newDevice();
  const remote = await peer.request.patch(api, {
    data: {
      mutationId: randomUUID(),
      baseRevision: baseline.revision,
      checkpoint: {
        ...baseline,
        baseRevision: baseline.revision,
        data: { ...baseline.data, brief: { ...baseline.data.brief, notes: "Competing server edit" } },
      },
    } satisfies Update,
    headers: { Origin: new URL(url).origin },
  });
  expect(remote.status()).toBe(200);

  await page.context().setOffline(false);
  const pending = page.getByRole("link", { name: "View pending review" });
  await expect(pending).toBeVisible({ timeout: 15_000 });
  await expect(input(page, "Notes")).toHaveValue("Local edit awaiting review");
  await expect.poll(() => localState(page, account.userId, draftId)).toMatchObject({
    dirty: true,
    working: { data: { brief: { notes: "Local edit awaiting review" } } },
    conflict: { data: { brief: { notes: "Competing server edit" } } },
    outbox: { request: { baseRevision: baseline.revision } },
  });

  await pending.click();
  await expect(page).toHaveURL(/\/app\/conflicts$/);
  await expect(heading(page, "Pending review")).toBeVisible();
  expect((await serverCheckpoint(peer, api)).data.brief.notes).toBe("Competing server edit");
});
