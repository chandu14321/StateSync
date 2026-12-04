import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";

const widths = [1440, 1024, 768, 390, 320];
const judging = process.env.STATESYNC_DEPLOYMENT === "judging";

async function fit(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

test("landing has a keyboard-accessible walkthrough and fits all breakpoints", async ({ page }, testInfo) => {
  await page.goto("/");
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await fit(page);
    await expect(page.getByRole("link", { name: "Open workspace" })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`landing-${width}.png`) });
  }
  const link = page.getByRole("link", { name: "See how it works" });
  await link.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#walkthrough$/);
  await expect(page.getByRole("heading", { name: "Try the two-device walkthrough" })).toBeInViewport();
  await page.getByRole("link", { name: "Open workspace" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/sign-in$/, { timeout: 20_000 });
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  await fit(page);
  await page.getByRole("link", { name: "Back to home" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Pick up where you left off." })).toBeFocused();
});

test("anonymous requests for the private workspace redirect to sign-in", async ({ page }) => {
  await page.goto("/app/drafts");
  await expect(page).toHaveURL(/\/sign-in$/, { timeout: 20_000 });
});

test("regular mode offers Google, shows a safe error, and starts Google OAuth from the keyboard", async ({ page }) => {
  test.skip(judging, "Google provider runs in the regular-mode Playwright server");
  let attempts = 0;
  await page.route("**/api/auth/csrf", (route) => route.fulfill({ json: { csrfToken: "synthetic-csrf" } }));
  await page.route("**/api/auth/signin/google", async (route) => {
    expect(route.request().method()).toBe("POST");
    expect(route.request().postDataJSON().csrfToken).toBeTruthy();
    attempts++;
    await route.fulfill(attempts === 1
      ? { status: 503, json: {} }
      : { json: { url: "https://accounts.google.com/o/oauth2/v2/auth" } });
  });
  await page.route("https://accounts.google.com/**", (route) => route.fulfill({ body: "Synthetic Google destination" }));
  await page.goto("/");
  await page.getByRole("link", { name: "Open workspace" }).click();
  await expect(page.getByLabel("Passcode")).toHaveCount(0);
  const button = page.getByRole("button", { name: "Continue with Google" });
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "Could not connect to Google" })).toBeVisible();
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/^https:\/\/accounts\.google\.com\/o\/oauth2\//);
});

test("judging mode signs in through Auth.js and provides a keyboard-accessible workspace", async ({ page }, testInfo) => {
  test.skip(!judging, "Requires the isolated HTTPS judging test server");
  const account = (operation: string, ...args: string[]) =>
    execFileSync(process.execPath, ["--import", "tsx", "tests/fixtures/entry-account.mts", operation, ...args], { encoding: "utf8" });
  const identity: { userId: string; identifier: string; passcode: string } = JSON.parse(account("create"));
  try {
    await page.goto("/");
    await page.getByRole("link", { name: "Open workspace" }).click();
    await expect(page.getByRole("heading", { name: "Demo sign-in" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue with Google" })).toHaveCount(0);

    const walkthrough = page.getByRole("link", { name: "Two-device walkthrough" });
    await walkthrough.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#walkthrough$/);
    await page.goBack();
    const identifier = page.getByLabel("Account identifier");
    const passcode = page.getByLabel("Passcode");
    await identifier.fill(identity.identifier);
    await passcode.fill("an-invalid-passcode");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("alert").filter({ hasText: "Could not sign in" })).toBeVisible();
    await expect(identifier).toHaveValue(identity.identifier);
    await passcode.fill(identity.passcode);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByRole("heading", { name: "Overview" })).toBeFocused();
    await expect(page.getByRole("heading", { name: "How your drafts are saved" })).toBeVisible();
    await page.getByRole("button", { name: "Got it" }).focus();
    await page.keyboard.press("Enter");
    await page.reload();
    await expect(page.getByRole("heading", { name: "How your drafts are saved" })).toHaveCount(0);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      await fit(page);
      await page.screenshot({ path: testInfo.outputPath(`workspace-${width}.png`) });
      if (width >= 1024) {
        await expect(page.getByRole("navigation", { name: "Workspace" })).toBeVisible();
      } else {
        const menu = page.getByText("Menu", { exact: true });
        await menu.focus();
        await page.keyboard.press("Enter");
        await expect(page.getByRole("link", { name: "My Drafts" })).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(menu).toBeFocused();
      }
    }
    await page.getByText("Menu", { exact: true }).click();
    await page.getByRole("link", { name: "Settings" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Settings" })).toBeFocused();
    const menu = page.getByText("Menu", { exact: true });
    await menu.click();
    await page.getByRole("link", { name: "Settings" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Settings" })).toBeFocused();
    await expect(page.getByRole("link", { name: "My Drafts" })).toBeHidden();
    await menu.click();
    await page.getByText("Account", { exact: true }).click();
    await expect(page.getByRole("link", { name: "My Drafts" })).toBeHidden();
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.goto("/app");
    await expect(page).toHaveURL(/\/sign-in$/, { timeout: 20_000 });
  } finally {
    account("remove", identity.userId, identity.identifier);
  }
});
