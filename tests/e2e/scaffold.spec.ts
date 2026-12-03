import { expect, test } from "@playwright/test";

test("loads the StateSync entry page", async ({ page }) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle("StateSync");
  await expect(page.getByRole("main").getByRole("heading", { name: "Pick up where you left off." })).toBeVisible();
});

test("fits the entry at the narrowest supported width", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
