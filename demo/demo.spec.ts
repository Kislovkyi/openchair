/** The demo in a real browser: `npm run demo:build && npm run demo:test`. */
import { expect, test, type Page } from "@playwright/test";

const outcome = async (page: Page) => {
  await expect(page.locator("#race")).toBeEnabled({ timeout: 60_000 });
  const screens = ["nora", "jonas"].map((id) => page.frameLocator(`#${id} iframe`));
  const booked = await Promise.all(screens.map((s) => s.getByText("You're booked!").count()));
  return booked.reduce((a, b) => a + b, 0);
};

test("two people, one chair: exactly one of them gets it", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page.locator("#race")).toBeEnabled({ timeout: 60_000 });

  await page.locator("#race").click();
  await expect(page.locator("#status")).toContainText("got it", { timeout: 60_000 });
  expect(await outcome(page)).toBe(1);
  await expect(page.locator(".lost")).toContainText('violates exclusion constraint "appointments_no_overlap"');
  await expect(page.locator(".lost li").last()).toHaveText("rollback");
  await expect(page.frameLocator("#salon iframe").locator("[data-appt]:visible", { hasText: /Nora Winter|Jonas Adler/ })).toHaveCount(1);

  // by hand it is just as impossible
  await page.getByRole("button", { name: "into the same chair" }).click();
  await expect(page.locator("#answer")).toContainText("23P01");

  // and without the rule the same code books both
  await page.getByRole("button", { name: "Remove the rule" }).click();
  await expect(page.locator("#answer")).toContainText("1 row changed");
  await page.locator("#race").click();
  await expect(page.locator("#status")).toContainText("Both are booked", { timeout: 60_000 });
  expect(await outcome(page)).toBe(2);
  expect(errors).toEqual([]);
});

test("a client can move and cancel through the link", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#race")).toBeEnabled({ timeout: 60_000 });
  await page.locator("#race").click();
  await expect(page.locator("#status")).toContainText("got it", { timeout: 60_000 });
  const winner = (await page.locator("#status").innerText()).startsWith("Nora") ? "nora" : "jonas";
  const phone = page.frameLocator(`#${winner} iframe`);
  await phone.getByRole("link", { name: "Manage appointment" }).click();
  await phone.getByRole("button", { name: "Cancel" }).click();
  await phone.getByRole("button", { name: "Yes" }).click();
  await expect(phone.locator('[role="status"]')).toContainText("cancelled");
  await expect(page.frameLocator("#salon iframe").locator("[data-appt]:visible", { hasText: /Nora Winter|Jonas Adler/ })).toHaveCount(0);
});
