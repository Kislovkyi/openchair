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

test("the day fits on one sheet of paper", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#race")).toBeEnabled({ timeout: 60_000 });
  const salon = page.frameLocator("#salon iframe");
  const all = await salon.locator("[data-appt]:visible").count();
  expect(all).toBeGreaterThan(5);

  // the same as in a print dialog: A4 or Letter turned to the side, without the margins of 10 mm
  await page.emulateMedia({ media: "print" });
  const paper = (mm: number) => (mm / 25.4) * 96;
  for (const [width, height] of [[277, 190], [259, 196]]) {
    await page.locator("#salon iframe").evaluate((frame, w) => (frame.style.width = `${w}mm`), width);
    const sheet = await salon.locator("html").evaluate((html) => ({ width: html.scrollWidth, height: html.querySelector("#root")!.scrollHeight }));
    expect(sheet.width).toBeLessThanOrEqual(paper(width) + 1);
    expect(sheet.height).toBeLessThanOrEqual(paper(height));

    await expect(salon.locator("[data-appt]:visible")).toHaveCount(all);
    const ends = await salon.locator("[data-appt]:visible").evaluateAll((list) => list.map((a) => a.getBoundingClientRect().bottom + scrollY));
    expect(Math.max(...ends)).toBeLessThanOrEqual(paper(height));
  }
  // nothing to press on paper
  await expect(salon.locator("button:visible:not([data-appt]), a:visible, input:visible")).toHaveCount(0);
});
