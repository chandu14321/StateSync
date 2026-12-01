import { expect, test } from "@playwright/test";

test("loads the StateSync scaffold", async ({ page }) => {
  const response = await page.goto("/");

  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle("StateSync");
  await expect(page.getByRole("main").getByRole("heading", { name: "StateSync", level: 1 })).toBeVisible();
  await expect(page.getByText("The scaffold is running.")).toBeVisible();
});

test("fits the scaffold at the narrowest supported width", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "StateSync" })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
