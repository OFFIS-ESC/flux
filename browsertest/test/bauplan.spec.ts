// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Bauplan als PDF laden: gezeichnet, als Fax gescannt und als JPEG 2000 gescannt. Die Pläne in plaene/ sind erfunden,
// auf jedem ist links oben eine Fläche schwarz und rechts daneben alles weiß.
import path from "node:path";
import { expect, test, type Page } from "../haus";

const PLAENE = path.join(import.meta.dirname, "../plaene");

// Lädt einen Plan hoch und fängt das Bild ab, das FLUX speichern würde.
async function ladePlan(page: Page, datei: string): Promise<string> {
  const gespeichert = page.waitForRequest(/\/api\/anlage\/bauplan\/[^/]+$/);
  await page.route(/\/api\/anlage\/bauplan\/[^/]+$/, (route) =>
    route.request().method() === "POST" ? route.fulfill({ json: { ok: true } }) : route.fallback(),
  );
  await page.locator('input[type="file"]').first().setInputFiles(path.join(PLAENE, datei));
  return (await gespeichert).postDataJSON().daten;
}

// Helligkeit von 0 bis 255 an einer Stelle des Bildes, angegeben als Anteil der Breite und Höhe.
const helligkeit = (page: Page, daten: string, x: number, y: number) =>
  page.evaluate(
    async ([jpeg, links, oben]) => {
      const bild = new Image();
      bild.src = `data:image/jpeg;base64,${jpeg}`;
      await bild.decode();
      const leinwand = document.createElement("canvas");
      [leinwand.width, leinwand.height] = [bild.naturalWidth, bild.naturalHeight];
      const stift = leinwand.getContext("2d")!;
      stift.drawImage(bild, 0, 0);
      return stift.getImageData(links * leinwand.width, oben * leinwand.height, 1, 1).data[0];
    },
    [daten, x, y] as const,
  );

test.beforeEach(async ({ page, oeffne }) => {
  await oeffne("anlage");
  await page.getByRole("button", { name: "Bearbeiten" }).first().click();
  await page.getByRole("button", { name: "Grundriss", exact: true }).click();
  await expect(page.locator(".gr-raum").first()).toBeVisible();
});

for (const [art, datei] of [
  ["Gezeichneter Plan auf der zweiten Seite", "zwei-seiten.pdf"],
  ["Als Fax gescannter Plan", "scan-fax.pdf"],
  ["Als JPEG 2000 gescannter Plan", "scan-jpeg2000.pdf"],
]) {
  test(art, async ({ page }) => {
    page.on("dialog", (frage) => void frage.accept("2"));
    const daten = await ladePlan(page, datei);
    expect(await helligkeit(page, daten, 0.3, 0.25)).toBeLessThan(40);
    expect(await helligkeit(page, daten, 0.7, 0.25)).toBeGreaterThan(220);
  });
}
