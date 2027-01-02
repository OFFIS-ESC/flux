// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// API-Hilfe: Suche und Umschalter finden die richtigen Adressen, Beispiele tragen das heutige Datum.
import { expect, test } from "../haus";

test("Adressen suchen", async ({ page, oeffne }) => {
  await oeffne("hilfe-api");
  await page.getByLabel("Suche").fill("pv/day");
  const verweis = page.getByRole("link", { name: "/api/pv/day" });
  await expect(verweis).toHaveAttribute("href", /\/api\/pv\/day\?date=20\d\d-\d\d-\d\d$/);
  await page.getByText("Ändern", { exact: true }).click();
  await expect(verweis).toHaveCount(0);
  await page.getByLabel("Suche").fill("bausteine");
  await expect(page.getByText("/api/bausteine/schalten")).toBeVisible();
});
