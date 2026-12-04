import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, expect, test as base, type BrowserContext, type Page } from "@playwright/test";

const configuredOrigin = URL.parse(process.env.APP_ORIGIN ?? "");
const loopbackJudging = configuredOrigin?.protocol === "https:" &&
  ["localhost", "127.0.0.1", "[::1]"].includes(configuredOrigin.hostname) &&
  process.env.STATESYNC_DEPLOYMENT === "judging";

const databaseName = "statesync-local-drafts";
const storeName = "drafts";
const storageFaultKey = "statesync-e2e-storage-fault";
const draftRoute = /\/app\/drafts\/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const fields = [
  ["Campaign name", "Spring lead campaign"],
  ["Objective", "Gather interest in the spring workshop"],
  ["Target audience", "Local small-business owners"],
  ["Notes", "Use the spring creative"],
  ["Budget", "3000"],
  ["Cost per lead", "750"],
] as const;
const completedItems = ["Draft creative", "Review budget", "Verify tracking"] as const;
const remainingItems = ["Confirm audience", "Request approval"] as const;

type Account = { userId: string; identifier: string; passcode: string };
type Profile = {
  page: Page;
  restart: () => Promise<Page>;
};

function account(operation: "create" | "remove", ...args: string[]) {
  return execFileSync(process.execPath, ["--import", "tsx", "tests/fixtures/entry-account.mts", operation, ...args], {
    encoding: "utf8",
  });
}

async function signIn(page: Page, identity: Account) {
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { name: "Demo sign-in" })).toBeVisible();
  const identifier = page.getByLabel("Account identifier");
  const passcode = page.getByLabel("Passcode");
  await expect(identifier).toBeVisible();
  await expect(passcode).toBeVisible();
  try {
    await identifier.fill(identity.identifier, { timeout: 5_000 });
    await passcode.fill(identity.passcode, { timeout: 5_000 });
  } catch {
    throw new Error("Could not enter the synthetic sign-in credentials.");
  }
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
  await page.getByRole("button", { name: "Got it", exact: true }).click();
}

const test = base.extend<{ profile: Profile }>({
  profile: async ({ baseURL }, provide) => {
    const profileDirectory = await mkdtemp(join(tmpdir(), "statesync-recovery-"));
    let identity: Account | undefined;
    let context: BrowserContext | undefined;

    async function launch() {
      const nextContext = await chromium.launchPersistentContext(profileDirectory, {
        baseURL,
        ignoreHTTPSErrors: true,
      });
      context = nextContext;
      await nextContext.addInitScript(({ storageFaultKey, storeName }) => {
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (value, key) {
          if (this.name === storeName && sessionStorage.getItem(storageFaultKey) === "quota") {
            throw new DOMException("Synthetic storage quota failure", "QuotaExceededError");
          }
          return key === undefined ? put.call(this, value) : put.call(this, value, key);
        };
      }, { storageFaultKey, storeName });
      return nextContext.pages()[0] ?? nextContext.newPage();
    }

    try {
      identity = JSON.parse(account("create")) as Account;
      const page = await launch();
      await signIn(page, identity);
      await provide({
        page,
        restart: async () => {
          await context?.close();
          return launch();
        },
      });
    } finally {
      try {
        await context?.close();
      } finally {
        await Promise.all([
          rm(profileDirectory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }),
          Promise.resolve().then(() => identity && account("remove", identity.userId, identity.identifier)),
        ]);
      }
    }
  },
});

test.use({ trace: "off", screenshot: "off", video: "off" });
test.skip(!loopbackJudging, "Requires the isolated loopback HTTPS judging test server");
test.describe.configure({ timeout: 90_000 });

function saveStatus(page: Page) {
  return page.getByText("Saved on this device", { exact: true });
}

async function createDraft(page: Page) {
  await page.getByRole("button", { name: "Create draft", exact: true }).click();
  await expect(page).toHaveURL(draftRoute);
  await expect(page.getByRole("heading", { name: "Brief", exact: true })).toBeVisible();
  await expect(saveStatus(page)).toBeVisible();
}

async function expectChecklist(page: Page) {
  await expect(page.getByRole("heading", { name: "Checklist", exact: true })).toBeVisible();
  const active = page.getByRole("button", { name: "Select Request approval", exact: true });
  await expect(active).toHaveAttribute("aria-pressed", "true");
  await expect(active).toBeInViewport();
  for (const item of completedItems) {
    await expect(page.getByRole("checkbox", { name: item, exact: true })).toBeChecked();
  }
  for (const item of remainingItems) {
    await expect(page.getByRole("checkbox", { name: item, exact: true })).not.toBeChecked();
  }
}

test("A01 restores the saved campaign and checklist after refresh and a full Chromium restart", async ({ profile }) => {
  const { page } = profile;
  await createDraft(page);
  await expect(page.getByLabel("Cost per lead", { exact: true })).toHaveValue("500");
  for (const [label, value] of fields.slice(0, -1)) {
    await page.getByLabel(label, { exact: true }).fill(value);
  }

  const estimate = page.getByRole("status", { name: "Estimated leads", exact: true });
  await expect(estimate).toHaveText("6");
  await page.getByLabel("Cost per lead", { exact: true }).fill("750");
  await expect(estimate).toHaveText("4");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  for (const item of completedItems) {
    await page.getByRole("checkbox", { name: item, exact: true }).check();
  }
  const active = page.getByRole("button", { name: "Select Request approval", exact: true });
  await active.focus();
  await page.keyboard.press("Enter");
  await expect(saveStatus(page)).toBeVisible();
  const draftUrl = page.url();
  await page.reload();
  await expectChecklist(page);

  const reopenedPage = await profile.restart();
  await reopenedPage.setViewportSize({ width: 390, height: 700 });
  await reopenedPage.goto("/app");
  await expect(reopenedPage.getByRole("heading", { name: "Overview", exact: true })).toBeVisible();
  await reopenedPage.getByRole("link", { name: "Continue draft", exact: true }).click();
  await expect(reopenedPage).toHaveURL(draftUrl);
  await expectChecklist(reopenedPage);

  await reopenedPage.getByRole("button", { name: "Back", exact: true }).click();
  for (const [label, value] of fields) {
    await expect(reopenedPage.getByLabel(label, { exact: true })).toHaveValue(value);
  }
  const restoredEstimate = reopenedPage.getByRole("status", { name: "Estimated leads", exact: true });
  await expect(restoredEstimate).toHaveText("4");
  await reopenedPage.getByLabel("Budget", { exact: true }).fill("3000.");
  await expect(restoredEstimate).toHaveText("—");
  await expect(saveStatus(reopenedPage)).toBeVisible();
  await reopenedPage.reload();
  await expect(reopenedPage.getByLabel("Budget", { exact: true })).toHaveValue("3000.");
  await expect(restoredEstimate).toHaveText("—");
  await reopenedPage.getByRole("button", { name: "Continue", exact: true }).click();
  await expectChecklist(reopenedPage);
  await reopenedPage.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(reopenedPage.getByRole("heading", { name: "Review", exact: true })).toBeVisible();
});

test("A02 keeps visible edits after IndexedDB rejects a write and saves them on retry", async ({ profile: { page } }) => {
  await createDraft(page);
  await page.evaluate((key) => sessionStorage.setItem(key, "quota"), storageFaultKey);
  const input = page.getByLabel("Campaign name", { exact: true });
  const value = "Still visible after quota failure";
  await input.fill(value);
  const failure = page.getByText("Could not save on this device", { exact: true });
  await expect(failure).toBeVisible();
  await expect(input).toHaveValue(value);
  await expect(saveStatus(page)).toHaveCount(0);

  await page.evaluate((key) => sessionStorage.removeItem(key), storageFaultKey);
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(saveStatus(page)).toBeVisible();
  await expect(failure).toHaveCount(0);
  await page.reload();
  await expect(input).toHaveValue(value);
});

type StoredCheckpointChange = "obsolete-view" | "unsupported-version" | "read";

function checkpointInStorage(page: Page, change: StoredCheckpointChange) {
  return page.evaluate(({ databaseName, storeName, change }) => new Promise<unknown>((resolve, reject) => {
    const open = indexedDB.open(databaseName);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const transaction = db.transaction(storeName, change === "read" ? "readonly" : "readwrite");
      const store = transaction.objectStore(storeName);
      const read = store.getAll();
      let checkpoint: unknown;
      transaction.onabort = () => {
        db.close();
        reject(transaction.error ?? new Error("Synthetic checkpoint transaction aborted."));
      };
      transaction.oncomplete = () => {
        db.close();
        resolve(checkpoint);
      };

      read.onsuccess = () => {
        const draftId = location.pathname.split("/").at(-1);
        const row = read.result.find((entry) => entry.draftId === draftId);
        if (!row) {
          transaction.abort();
          return;
        }

        checkpoint = row.working;
        if (change === "obsolete-view") {
          row.working = {
            ...row.working,
            view: { step: 2, activeItemId: "removed-item", scrollAnchorId: "removed-anchor" },
          };
        } else if (change === "unsupported-version") {
          row.working = {
            ...row.working,
            schemaVersion: 99,
            futureContent: "Must survive recovery untouched",
          };
        }

        if (change !== "read") {
          checkpoint = row.working;
          store.put(row);
        }
      };
    };
  }), { databaseName, storeName, change });
}

test("A12 restores a valid selection and preserves an unsupported checkpoint", async ({ profile: { page } }) => {
  await createDraft(page);
  await page.getByLabel("Campaign name", { exact: true }).fill("Saved supported content");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Checklist", exact: true })).toBeVisible();
  await expect(saveStatus(page)).toBeVisible();
  await checkpointInStorage(page, "obsolete-view");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Checklist", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Select Draft creative", exact: true })).toHaveAttribute("aria-pressed", "true");

  const unsupported = await checkpointInStorage(page, "unsupported-version");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Draft recovery", exact: true })).toBeVisible();
  await expect(page.getByText(/This draft uses a newer checkpoint format/)).toBeVisible();
  await expect(page.getByText(/original copy is preserved/i)).toBeVisible();
  await expect(saveStatus(page)).toHaveCount(0);
  expect(await checkpointInStorage(page, "read")).toEqual(unsupported);
});

test("A13 concurrent edits to different fields survive in both tabs", async ({ profile: { page } }) => {
  await createDraft(page);
  const secondTab = await page.context().newPage();
  await secondTab.goto(page.url());
  await expect(saveStatus(secondTab)).toBeVisible();
  const name = "Campaign name from the first tab";
  const notes = "Campaign notes from the second tab";

  await Promise.all([
    page.getByLabel("Campaign name", { exact: true }).fill(name),
    secondTab.getByLabel("Notes", { exact: true }).fill(notes),
  ]);
  for (const tab of [page, secondTab]) {
    await expect(tab.getByLabel("Campaign name", { exact: true })).toHaveValue(name);
    await expect(tab.getByLabel("Notes", { exact: true })).toHaveValue(notes);
    await expect(saveStatus(tab)).toBeVisible();
  }

  await Promise.all([page.reload(), secondTab.reload()]);
  for (const tab of [page, secondTab]) {
    await expect(tab.getByLabel("Campaign name", { exact: true })).toHaveValue(name);
    await expect(tab.getByLabel("Notes", { exact: true })).toHaveValue(notes);
  }
});

test("A13 a remote step change leaves failed local input visible and preserves both changes", async ({ profile: { page } }) => {
  await createDraft(page);
  const secondTab = await page.context().newPage();
  await secondTab.goto(page.url());
  await expect(saveStatus(secondTab)).toBeVisible();

  await page.evaluate((key) => sessionStorage.setItem(key, "quota"), storageFaultKey);
  const objective = page.getByLabel("Objective", { exact: true });
  await objective.fill("Keep this objective visible");
  await expect(page.getByText("Could not save on this device", { exact: true })).toBeVisible();

  await secondTab.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(secondTab.getByRole("heading", { name: "Checklist", exact: true })).toBeVisible();
  await expect(saveStatus(secondTab)).toBeVisible();
  await expect(objective).toHaveValue("Keep this objective visible");
  await expect(objective).toBeFocused();
  await expect(page.getByRole("heading", { name: "Brief", exact: true })).toBeVisible();

  await page.evaluate((key) => sessionStorage.removeItem(key), storageFaultKey);
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(saveStatus(page)).toBeVisible();
  await expect(objective).toHaveValue("Keep this objective visible");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Checklist", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(objective).toHaveValue("Keep this objective visible");
});

test("an account switch hides the previous account's draft in an existing tab", async ({ profile: { page } }) => {
  await createDraft(page);
  const privateName = "First account's private draft";
  await page.getByLabel("Campaign name", { exact: true }).fill(privateName);
  await expect(saveStatus(page)).toBeVisible();
  const draftUrl = page.url();
  const ownerCheck = await page.request.get("/api/workspace-session");
  expect(ownerCheck.ok()).toBe(true);
  expect(ownerCheck.headers()["cache-control"]).toBe("no-store");
  expect(ownerCheck.headers()["set-cookie"]).toBeUndefined();

  const secondTab = await page.context().newPage();
  await secondTab.goto("/app");
  await secondTab.getByText("Account", { exact: true }).click();
  await secondTab.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(secondTab).toHaveURL(/\/$/);

  const signedOut = await secondTab.request.get("/api/workspace-session");
  expect(signedOut.status()).toBe(401);
  expect(signedOut.headers()["cache-control"]).toBe("no-store");

  const other = JSON.parse(account("create")) as Account;
  try {
    await signIn(secondTab, other);
    const nextOwner = await secondTab.request.get("/api/workspace-session");
    expect(await nextOwner.json()).toEqual({ ownerId: other.userId });
    expect(nextOwner.headers()["set-cookie"]).toBeUndefined();
    await expect(page.getByRole("heading", { name: privateName })).toBeHidden();
    await page.goto(draftUrl);
    await expect(page.getByRole("heading", { name: "Draft unavailable" })).toBeVisible();
    await expect(secondTab.getByRole("link", { name: "Continue draft" })).toHaveCount(0);
  } finally {
    account("remove", other.userId, other.identifier);
  }
});
