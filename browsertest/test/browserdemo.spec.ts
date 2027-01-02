// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Die Demo ohne Server: Das Beispielhaus entsteht im Browser, Seiten, Schalter und Berechnungen funktionieren.
import { existsSync } from "node:fs";
import path from "node:path";
import { expect, test } from "../haus";

const DIST = path.join(import.meta.dirname, "../../browserdemo/dist");
const ADRESSE = "http://localhost:4180/flux/";

test.beforeEach(async ({ page }) => {
  // Die Dateien kommen direkt aus dem Ordner. Wie bei GitHub liegt die Seite in einem Unterordner.
  await page.route(`${ADRESSE}**`, (route) => {
    const name = new URL(route.request().url()).pathname.replace("/flux/", "") || "index.html";
    const datei = path.join(DIST, name);
    return existsSync(datei) ? route.fulfill({ path: datei }) : route.fulfill({ status: 404 });
  });
  await page.goto(ADRESSE);
  await expect(page.getByRole("link", { name: "FLUX installieren" })).toBeVisible({ timeout: 40_000 });
});

test("Messwerte laufen, und ein Gerät lässt sich schalten", async ({ page }) => {
  await expect(page.getByText("live", { exact: true })).toBeVisible();
  const schalter = page.getByRole("switch", { name: /Fernseher und Router/ }).first();
  const vorher = await schalter.getAttribute("aria-checked");
  await schalter.click();
  await expect(schalter).not.toHaveAttribute("aria-checked", vorher!);
});

test("Seiten mit viel Verlauf und der Fahrplan", async ({ page }) => {
  await page.goto(`${ADRESSE}#/stromverbrauch`);
  await expect(page.locator("main")).toContainText("Kosten im Monat", { timeout: 20_000 });
  await page.goto(`${ADRESSE}#/wp-fahrplan`);
  await page.getByRole("button", { name: "Berechnen" }).first().click();
  await expect(page.locator("main")).toContainText("Nötige Laufzeit");
});

test("Ein eigenes Bild bleibt im Browser", async ({ page }) => {
  await page.goto(`${ADRESSE}#/anlage`);
  await page.getByRole("button", { name: "Bearbeiten" }).first().click();
  await page.getByRole("button", { name: "Grundriss", exact: true }).click();
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles(path.join(import.meta.dirname, "../plaene/scan-fax.pdf"));
  await expect(page.locator('image[href^="blob:"]')).toBeAttached({ timeout: 15_000 });
});
