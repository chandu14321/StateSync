import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { expect, test as base, type Page, type Response } from "@playwright/test";
import type { Checkpoint } from "../../src/domain/checkpoint";
import type { DraftApiRequest, DraftApiResponse } from "../../src/domain/draft-api";

const origin = URL.parse(process.env.APP_ORIGIN ?? "");
const loopbackJudging = origin?.protocol === "https:" &&
  ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname) &&
  process.env.STATESYNC_DEPLOYMENT === "judging";
const draftRoute = /\/app\/drafts\/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

type Account = { userId: string; identifier: string; passcode: string };
type Devices = { local: Page; peer: Page };
type Draft = { url: string; api: string; resolve: string };
type Write = DraftApiRequest<"update">;

const input = (page: Page, name: string) => page.getByLabel(name, { exact: true });
const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const pendingLink = (page: Page) => page.getByRole("link", { name: "View pending review", exact: true });
const synced = (page: Page) => page.getByText("Synced to your account", { exact: true });
const offlinePending = (page: Page) => page.getByText("Offline — changes pending", { exact: true });

function fixtureAccount(operation: "create" | "remove", ...args: string[]) {
  return execFileSync(process.execPath, ["--import", "tsx", "tests/fixtures/entry-account.mts", operation, ...args], {
    encoding: "utf8",
  });
}

async function signIn(page: Page, account: Account) {
  await page.goto("/sign-in");
  await expect(heading(page, "Demo sign-in")).toBeVisible();
  try {
    await input(page, "Account identifier").fill(account.identifier);
    await input(page, "Passcode").fill(account.passcode);
  } catch {
    throw new Error("Could not enter the synthetic sign-in credentials.");
  }
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
  await button(page, "Got it").click();
}

const test = base.extend<{ devices: Devices }>({
  devices: async ({ baseURL, browser }, provide) => {
    const account = JSON.parse(fixtureAccount("create")) as Account;
    try {
      const local = await browser.newContext({ baseURL, ignoreHTTPSErrors: true });
      try {
        const peer = await browser.newContext({ baseURL, ignoreHTTPSErrors: true });
        try {
          const pages = { local: await local.newPage(), peer: await peer.newPage() };
          await signIn(pages.local, account);
          await signIn(pages.peer, account);
          await provide(pages);
        } finally {
          await peer.close();
        }
      } finally {
        await local.close();
      }
    } finally {
      fixtureAccount("remove", account.userId, account.identifier);
    }
  },
});

test.use({ trace: "off", screenshot: "off", video: "off", launchOptions: { args: ["--ignore-certificate-errors"] } });
test.skip(!loopbackJudging, "Requires the isolated loopback HTTPS judging test server");
test.describe.configure({ timeout: 90_000 });

async function createDraft(page: Page): Promise<Draft> {
  await button(page, "Create draft").click();
  await expect(page).toHaveURL(draftRoute);
  await expect(heading(page, "Brief")).toBeVisible();
  await expect(synced(page)).toBeVisible({ timeout: 15_000 });
  const url = page.url();
  const api = new URL(url).pathname.replace(/^\/app/, "/api");
  return { url, api, resolve: api + "/resolve" };
}

async function serverCheckpoint(page: Page, draft: Draft) {
  const response = await page.request.get(draft.api);
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toBe("no-store");
  const result: DraftApiResponse<"get"> = await response.json();
  expect(result.status).toBe("draft");
  return result.checkpoint;
}

async function commitPeer(
  peer: Page,
  draft: Draft,
  base: Checkpoint,
  edit: (checkpoint: Checkpoint) => void,
) {
  const checkpoint = { ...structuredClone(base), baseRevision: base.revision };
  edit(checkpoint);
  const data: Write = { mutationId: randomUUID(), baseRevision: base.revision, checkpoint };
  const response = await peer.request.patch(draft.api, {
    data,
    headers: { Origin: new URL(draft.url).origin },
  });
  expect(response.status()).toBe(200);
  const result: DraftApiResponse<"update"> = await response.json();
  expect(result.checkpoint.revision).toBe(base.revision + 1);
  return result.checkpoint;
}

function waitForWrite(page: Page, path: string, method: "PATCH" | "POST", status: number) {
  return page.waitForResponse((response) => new URL(response.url()).pathname === path &&
    response.request().method() === method && response.status() === status, { timeout: 20_000 });
}

function writeBody(response: Response): Write {
  return response.request().postDataJSON() as Write;
}

async function reconnectWithStaleWrite(page: Page, draft: Draft, remote: Checkpoint) {
  const stale = waitForWrite(page, draft.api, "PATCH", 409);
  await page.context().setOffline(false);
  const response = await stale;
  expect(await response.json()).toMatchObject({ code: "STALE_REVISION", current: remote });
  return writeBody(response);
}

async function openReview(page: Page, draft: Draft, title: string) {
  await pendingLink(page).click();
  await expect(page).toHaveURL(/\/app\/conflicts$/);
  await expect(heading(page, "Pending review")).toBeVisible();
  await page.getByRole("link", { name: new RegExp(title) }).click();
  await expect(page).toHaveURL(draft.url + "/conflict");
  await expect(heading(page, "Review competing edits")).toBeVisible();
}

async function assertOption(page: Page, field: string, side: "On this device" | "On your account", value: string) {
  const group = page.getByRole("group", { name: field, exact: true });
  await expect(group.getByText(side, { exact: true })).toBeVisible();
  await expect(group.getByText(value, { exact: true })).toBeVisible();
  const radio = group.getByRole("radio", { name: side });
  await expect(radio).toBeVisible();
  return radio;
}

test("A06 merges unrelated fields and checklist changes with a new resolution against the committed base", async ({ devices }) => {
  const { local, peer } = devices;
  const draft = await createDraft(local);
  const base = await serverCheckpoint(peer, draft);

  await local.context().setOffline(true);
  await input(local, "Notes").fill("Measure calls from the workshop");
  await button(local, "Continue").click();
  await local.getByRole("checkbox", { name: "Draft creative", exact: true }).check();
  await expect(offlinePending(local)).toBeVisible();

  const remote = await commitPeer(peer, draft, base, (checkpoint) => {
    checkpoint.data.brief.objective = "Increase workshop sign-ups";
    checkpoint.data.checklist.tracking = true;
  });
  const resolve = waitForWrite(local, draft.resolve, "POST", 200);
  const rejected = await reconnectWithStaleWrite(local, draft, remote);
  expect(rejected.baseRevision).toBe(base.revision);

  const resolution = await resolve;
  expect(writeBody(resolution).mutationId).not.toBe(rejected.mutationId);
  expect(writeBody(resolution).baseRevision).toBe(remote.revision);
  const committed = await serverCheckpoint(peer, draft);
  expect(committed).toMatchObject({
    revision: remote.revision + 1,
    data: {
      brief: { notes: "Measure calls from the workshop", objective: "Increase workshop sign-ups" },
      checklist: { creative: true, tracking: true },
    },
    view: { step: 2 },
  });
  await expect(synced(local)).toBeVisible();
  await expect(pendingLink(local)).toHaveCount(0);
  await peer.goto(draft.url);
  await expect(heading(peer, "Checklist")).toBeVisible();
  await expect(peer.getByRole("checkbox", { name: "Draft creative", exact: true })).toBeChecked();
  await expect(peer.getByRole("checkbox", { name: "Verify tracking", exact: true })).toBeChecked();
});

test("A07 restores a saved choice after reload and requires confirmation again after a real stale resolution", async ({ devices }) => {
  const { local, peer } = devices;
  const draft = await createDraft(local);
  const base = await serverCheckpoint(peer, draft);
  const localName = "Device workshop campaign";
  const remoteName = "Account workshop campaign";
  const newerName = "Updated account workshop campaign";

  await local.context().setOffline(true);
  await input(local, "Campaign name").fill(localName);
  await input(local, "Notes").fill("Local workshop details");
  await expect(local.getByText("Saved on this device", { exact: true })).toBeVisible();
  await expect(offlinePending(local)).toBeVisible();

  const remote = await commitPeer(peer, draft, base, (checkpoint) => {
    checkpoint.data.brief.name = remoteName;
    checkpoint.data.brief.objective = "Increase workshop sign-ups";
  });
  const rejected = await reconnectWithStaleWrite(local, draft, remote);
  await expect(input(local, "Campaign name")).toHaveValue(localName);
  await openReview(local, draft, localName);

  const deviceChoice = await assertOption(local, "Campaign name", "On this device", localName);
  await assertOption(local, "Campaign name", "On your account", remoteName);
  const save = button(local, "Save resolution");
  await expect(save).toBeDisabled();
  await deviceChoice.check();
  await expect(save).toBeEnabled();
  await local.reload();
  await expect(deviceChoice).toBeChecked();
  await expect(save).toBeEnabled();
  expect(await serverCheckpoint(peer, draft)).toEqual(remote);

  await expect.poll(() => local.evaluate(async () => {
    const cache = await caches.open("statesync-offline-v1");
    return Boolean(navigator.serviceWorker.controller && await cache.match("/offline-workspace"));
  }), { timeout: 20_000 }).toBe(true);
  await local.context().setOffline(true);
  await local.reload();
  await expect(deviceChoice).toBeChecked();
  await expect(save).toBeDisabled();
  await local.context().setOffline(false);
  await expect(save).toBeEnabled();

  await local.route("**" + draft.resolve, async (route) => {
    await commitPeer(peer, draft, remote, (checkpoint) => {
      checkpoint.data.brief.name = newerName;
      checkpoint.data.brief.audience = "Returning participants";
    });
    await route.continue();
  }, { times: 1 });
  const stale = waitForWrite(local, draft.resolve, "POST", 409);
  await save.click();
  const response = await stale;
  const staleWrite = writeBody(response);
  expect(staleWrite.mutationId).not.toBe(rejected.mutationId);
  expect(staleWrite.baseRevision).toBe(remote.revision);
  expect(await response.json()).toMatchObject({
    code: "STALE_REVISION",
    current: {
      revision: remote.revision + 1,
      data: { brief: { name: newerName } },
    },
  });

  await expect(local.getByText(/changed again/i)).toBeVisible();
  await expect(local.getByText(/previous choice/i)).toBeVisible();
  await expect(deviceChoice).not.toBeChecked();
  await expect(save).toBeDisabled();
  await assertOption(local, "Campaign name", "On your account", newerName);
  await deviceChoice.check();
  const saved = waitForWrite(local, draft.resolve, "POST", 200);
  await save.click();
  const retry = writeBody(await saved);
  expect(retry.mutationId).not.toBe(staleWrite.mutationId);
  expect(retry.baseRevision).toBe(remote.revision + 1);
  expect(await serverCheckpoint(peer, draft)).toMatchObject({
    revision: remote.revision + 2,
    data: {
      brief: {
        name: localName,
        notes: "Local workshop details",
        objective: "Increase workshop sign-ups",
        audience: "Returning participants",
      },
    },
  });
  await expect(heading(local, "Resolution saved")).toBeVisible();
  await local.getByRole("link", { name: "Open draft", exact: true }).click();
  await expect(input(local, "Campaign name")).toHaveValue(localName);
});

test("A14 compares the labeled wizard step and active item on a narrow viewport and restores both devices", async ({ devices }) => {
  const { local, peer } = devices;
  await local.setViewportSize({ width: 320, height: 680 });
  const draft = await createDraft(local);
  await button(local, "Continue").click();
  await expect(heading(local, "Checklist")).toBeVisible();
  await expect(synced(local)).toBeVisible();
  const base = await serverCheckpoint(peer, draft);
  expect(base.view).toMatchObject({ step: 2, activeItemId: "creative" });

  await local.context().setOffline(true);
  await button(local, "Select Confirm audience").click();
  await button(local, "Back").click();
  await expect(heading(local, "Brief")).toBeVisible();
  await expect(local.getByText("Saved on this device", { exact: true })).toBeVisible();
  await expect(offlinePending(local)).toBeVisible();

  const remote = await commitPeer(peer, draft, base, (checkpoint) => {
    checkpoint.view = { step: 3, activeItemId: "approval", scrollAnchorId: "approval" };
  });
  await reconnectWithStaleWrite(local, draft, remote);
  await openReview(local, draft, "Untitled campaign");

  const stepField = "Wizard step";
  const itemField = "Active checklist item";
  await assertOption(local, stepField, "On this device", "Brief");
  const review = await assertOption(local, stepField, "On your account", "Review");
  const audience = await assertOption(local, itemField, "On this device", "Confirm audience");
  await assertOption(local, itemField, "On your account", "Request approval");

  const step = local.getByRole("group", { name: stepField, exact: true });
  const deviceLabel = await step.getByText("On this device", { exact: true }).boundingBox();
  const accountLabel = await step.getByText("On your account", { exact: true }).boundingBox();
  expect(deviceLabel).not.toBeNull();
  expect(accountLabel).not.toBeNull();
  expect(accountLabel!.y).toBeGreaterThan(deviceLabel!.y + deviceLabel!.height);
  expect(await local.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

  await review.focus();
  await expect(review).toBeFocused();
  await review.press("Space");
  await expect(review).toBeChecked();
  const save = button(local, "Save resolution");
  await expect(save).toBeDisabled();
  await audience.focus();
  await audience.press("Space");
  await expect(audience).toBeChecked();

  const resolve = waitForWrite(local, draft.resolve, "POST", 200);
  await save.press("Enter");
  const saved = await resolve;
  expect(writeBody(saved).checkpoint.view).toMatchObject({ step: 3, activeItemId: "audience" });
  expect(await serverCheckpoint(peer, draft)).toMatchObject({
    revision: remote.revision + 1,
    view: { step: 3, activeItemId: "audience" },
  });

  await expect(heading(local, "Resolution saved")).toBeVisible();
  await local.getByRole("link", { name: "Open draft", exact: true }).click();
  await peer.goto(draft.url);
  await expect(heading(local, "Review")).toBeVisible();
  await expect(heading(peer, "Review")).toBeVisible();

  await button(peer, "Open checklist").click();
  await expect(button(peer, "Select Confirm audience")).toHaveAttribute("aria-pressed", "true");
  await expect(synced(peer)).toBeVisible();
  await local.reload();
  await expect(heading(local, "Checklist")).toBeVisible();
  await expect(button(local, "Select Confirm audience")).toHaveAttribute("aria-pressed", "true");
});

test("A14 reconciles competing scroll anchors without opening review", async ({ devices }) => {
  const { local, peer } = devices;
  const draft = await createDraft(local);
  await button(local, "Continue").click();
  await expect(heading(local, "Checklist")).toBeVisible();
  await expect(synced(local)).toBeVisible();
  const base = await serverCheckpoint(peer, draft);
  expect(base.view).toEqual({ step: 2, activeItemId: "creative" });

  await local.context().setOffline(true);
  await button(local, "Select Draft creative").click();
  await expect(offlinePending(local)).toBeVisible();

  const remote = await commitPeer(peer, draft, base, (checkpoint) => {
    checkpoint.view.scrollAnchorId = "tracking";
  });
  const resolve = waitForWrite(local, draft.resolve, "POST", 200);
  const rejected = await reconnectWithStaleWrite(local, draft, remote);
  expect(rejected.checkpoint.view).toEqual({ ...base.view, scrollAnchorId: "creative" });

  const saved = await resolve;
  expect(writeBody(saved).mutationId).not.toBe(rejected.mutationId);
  await expect(synced(local)).toBeVisible();
  await expect(pendingLink(local)).toHaveCount(0);
  expect(await serverCheckpoint(peer, draft)).toMatchObject({
    revision: remote.revision + 1,
    data: base.data,
    view: { step: 2, activeItemId: "creative", scrollAnchorId: "creative" },
  });
});

test("a resolve committed before its response is dropped replays the same request without an extra revision", async ({ devices }) => {
  const { local, peer } = devices;
  const draft = await createDraft(local);
  const base = await serverCheckpoint(peer, draft);
  const localName = "Device replay campaign";
  const remoteName = "Account replay campaign";

  await local.context().setOffline(true);
  await input(local, "Campaign name").fill(localName);
  await expect(offlinePending(local)).toBeVisible();
  const remote = await commitPeer(peer, draft, base, (checkpoint) => {
    checkpoint.data.brief.name = remoteName;
  });
  const rejected = await reconnectWithStaleWrite(local, draft, remote);
  await openReview(local, draft, localName);
  const choice = await assertOption(local, "Campaign name", "On this device", localName);
  await choice.check();

  const attempts: { raw: string | null; body: Write; result?: DraftApiResponse<"resolve"> }[] = [];
  const releaseRetry = Promise.withResolvers<void>();
  await local.route("**" + draft.resolve, async (route) => {
    const attempt = {
      raw: route.request().postData(),
      body: route.request().postDataJSON() as Write,
    } as typeof attempts[number];
    const index = attempts.push(attempt) - 1;
    if (index > 0) await releaseRetry.promise;
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    attempt.result = await response.json();
    if (index === 0) await route.abort("failed");
    else await route.fulfill({ response });
  });

  try {
    await button(local, "Save resolution").click();
    await expect.poll(() => attempts[0]?.result?.checkpoint.revision, { timeout: 15_000 })
      .toBe(remote.revision + 1);
    expect(attempts[0].body.mutationId).not.toBe(rejected.mutationId);
    expect(await serverCheckpoint(peer, draft)).toEqual(attempts[0].result?.checkpoint);
    expect(attempts[0].result?.checkpoint.data.brief.name).toBe(localName);
    await expect.poll(() => attempts.length, { timeout: 20_000 }).toBe(2);
    expect(attempts[1].raw).toBe(attempts[0].raw);

    releaseRetry.resolve();
    await expect(heading(local, "Resolution saved")).toBeVisible({ timeout: 15_000 });
    expect(attempts[1].result).toEqual(attempts[0].result);
    expect(await serverCheckpoint(peer, draft)).toEqual(attempts[0].result?.checkpoint);
  } finally {
    releaseRetry.resolve();
    await local.unrouteAll({ behavior: "ignoreErrors" });
  }
});
