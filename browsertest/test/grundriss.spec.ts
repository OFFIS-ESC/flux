// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Grundriss: Räume mit der Maus verschieben, ihre Maße ändern und neue aufziehen. Gespeichert wird nichts.
import { expect, test, type Page } from "../haus";

test.beforeEach(async ({ page, oeffne }) => {
  await oeffne("anlage");
  await page.getByRole("button", { name: "Bearbeiten" }).first().click();
  await page.getByRole("button", { name: "Grundriss", exact: true }).click();
  await expect(page.locator(".gr-raum").first()).toBeVisible();
});

// Zieht ein Element um so viele Bildpunkte.
async function ziehe(page: Page, was: string, dx: number, dy: number) {
  const element = page.locator(was).first();
  await element.scrollIntoViewIfNeeded();
  const kasten = (await element.boundingBox())!;
  const [x, y] = [kasten.x + kasten.width / 2, kasten.y + kasten.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + dy / 2);
  await page.mouse.move(x + dx, y + dy);
  await page.mouse.up();
}

const umriss = (page: Page) => page.locator(".gr-raum.an").getAttribute("points");

test("Raum verschieben, drehen und zurücknehmen", async ({ page }) => {
  await page.getByRole("button", { name: /^Küche, / }).click({ force: true });
  await expect(page.getByLabel("Name des Raums")).toHaveValue("Küche");
  const anfang = await umriss(page);
  await ziehe(page, ".gr-raum.an", 60, 40);
  const verschoben = await umriss(page);
  expect(verschoben).not.toBe(anfang);
  await page.getByRole("button", { name: "Um 90° drehen" }).click();
  await expect.poll(() => umriss(page)).not.toBe(verschoben);
  await page.getByRole("button", { name: "Rückgängig" }).click();
  await expect.poll(() => umriss(page)).toBe(verschoben);
  await page.getByRole("button", { name: "Rückgängig" }).click();
  await expect.poll(() => umriss(page)).toBe(anfang);
});

test("Wandlänge eintippen und eine Wand teilen", async ({ page }) => {
  await page.getByRole("button", { name: /^Flur, / }).click({ force: true });
  const wand = page.getByLabel(/^Wand 1, /);
  await wand.fill("3,3");
  await wand.press("Enter");
  await expect(wand).toHaveValue("3,3");
  const ecken = await page.locator(".gr-ecke").count();
  await page.getByRole("button", { name: "Wand 1 teilen" }).click();
  await expect.poll(() => page.locator(".gr-ecke").count()).toBeGreaterThan(ecken);
});

test("Neuen Raum aufziehen", async ({ page }) => {
  const vorher = await page.locator(".gr-raum").count();
  await page.getByLabel("Name des neuen Raums").fill("Vorratskammer");
  await page.getByRole("button", { name: "Einzeichnen" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Vorratskammer" })).toBeVisible();
  await ziehe(page, ".gr-plan", 120, 90);
  await expect(page.locator(".gr-raum")).toHaveCount(vorher + 1);
  await expect(page.getByLabel("Name des Raums")).toHaveValue("Vorratskammer");
});
