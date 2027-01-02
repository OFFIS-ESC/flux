// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Dunkle Ansicht: Text bleibt auf jeder dieser Seiten lesbar, also deutlich heller als der Grund.
import { expect, test } from "../haus";

test("Dunkel umschalten und merken", async ({ page, oeffne }) => {
  await oeffne("profil");
  await page.getByRole("button", { name: "Dunkel" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-design", "dunkel");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-design", "dunkel");
  await expect(page.locator("main .ui-karte").first()).toBeVisible();
  const [schrift, grund] = await page.evaluate(() => {
    const hell = (farbe: string) => (farbe.match(/\d+/g) ?? []).slice(0, 3).reduce((n, x) => n + Number(x), 0);
    const karte = document.querySelector("main .ui-karte")!;
    return [hell(getComputedStyle(karte).color), hell(getComputedStyle(karte).backgroundColor)];
  });
  expect(schrift - grund).toBeGreaterThan(250);
});
