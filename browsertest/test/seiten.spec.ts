// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Jede Seite der Oberfläche öffnet sich am Rechner und am Handy ohne Fehler.
import { readFileSync } from "node:fs";
import { expect, test } from "../haus";

const app = readFileSync(new URL("../../web/src/App.tsx", import.meta.url), "utf8");
const SEITEN = ["", ...new Set([...app.matchAll(/route === "([a-z0-9-]+)"/g)].map((m) => m[1]))];

test("Die Liste der Seiten ist vollständig gelesen", () => {
  expect(SEITEN.length).toBeGreaterThan(50);
});

for (const [geraet, width] of [
  ["Rechner", 1400],
  ["Handy", 390],
] as const) {
  test.describe(geraet, () => {
    test.use({ viewport: { width, height: 900 } });
    for (const seite of SEITEN) {
      test(seite || "Gesamtansicht", async ({ page, oeffne }) => {
        await oeffne(seite);
        const inhalt = page.locator("main");
        await expect.poll(async () => (await inhalt.innerText()).trim().length).toBeGreaterThan(20);
        await expect(inhalt).not.toContainText("Diese Seite kann gerade nicht angezeigt werden");
        await expect(inhalt.getByText("Wird geladen").filter({ visible: true })).toHaveCount(0);
        // Nichts ragt seitlich heraus. Breite Tabellen und Zeichnungen scrollen in sich.
        const zuBreit = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(zuBreit, "Seite ist breiter als der Bildschirm").toBeLessThanOrEqual(0);
      });
    }
  });
}
