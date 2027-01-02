// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ladeorte: beim Ladevorgang Ort und Sterne angeben, auf der Karte wiederfinden und filtern.
import { expect, test, type Page } from "../haus";

// Kartenbilder und Ortssuche kommen sonst aus dem Internet.
test.beforeEach(async ({ page }) => {
  await page.route("https://tile.openstreetmap.org/**", (route) => route.fulfill({ status: 204 }));
  await page.route("https://nominatim.openstreetmap.org/**", (route) =>
    route.fulfill({ json: [{ lat: "53.14", lon: "8.21", display_name: "Oldenburg" }] }),
  );
});

const nadeln = (page: Page) => page.locator(".lo-karte .pv-nadel");
const sterne = (page: Page, was: string, zahl: number) =>
  page.getByRole("group", { name: was }).getByRole("button", { name: `${zahl} Stern` });

test("Nach Anbieter und Sternen filtern", async ({ page, oeffne }) => {
  await oeffne("ladeorte");
  await expect(nadeln(page)).toHaveCount(4);
  await page.getByRole("button", { name: "Anbieter A", exact: true }).click();
  await expect(nadeln(page)).toHaveCount(1);
  await page.getByRole("button", { name: "Anbieter A", exact: true }).click();
  await page.getByRole("button", { name: "ab 4 ★" }).click();
  await expect(nadeln(page)).toHaveCount(3);
  await nadeln(page).first().click();
  await expect(page.getByRole("link", { name: "In OpenStreetMap öffnen" })).toBeVisible();
});

test("Ladevorgang mit Ort eintragen", async ({ page, oeffne }) => {
  await oeffne("ladeorte");
  await page.getByRole("button", { name: "Ladevorgang eintragen" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Anbieter").fill("Anbieter C");
  await dialog.getByLabel("Geladen").fill("25");
  await dialog.getByLabel("Ort", { exact: false }).first().fill("Hafen Oldenburg");
  await dialog.getByRole("button", { name: "Ort suchen" }).click();
  await expect(dialog.locator(".pv-nadel")).toBeVisible();
  await sterne(page, "Ladeerlebnis", 5).click();
  await sterne(page, "Umgebung", 4).click();
  await dialog.getByRole("button", { name: "Speichern" }).click();
  await expect(nadeln(page)).toHaveCount(5);
  await expect(page.getByRole("img", { name: "4,5 von 5 Sternen" }).first()).toBeVisible();
});

test("Im Ladeplaner bewerten", async ({ page, oeffne }) => {
  await oeffne("ladeplaner");
  await page.getByRole("button", { name: /40 kWh/ }).click();
  await page.getByLabel("Datum").first().fill("2026-12-01");
  await page.getByRole("button", { name: "Von Hand eintragen" }).click();
  await page.getByRole("button", { name: /nur Geld/ }).click();
  await page.getByLabel("Menge").last().fill("20");
  await page.getByPlaceholder(/Rasthof/).fill("Rasthof West");
  await page.getByRole("button", { name: "Ort suchen" }).click();
  await sterne(page, "Umgebung", 1).click();
  await page.waitForResponse((antwort) => antwort.url().endsWith("/api/ladeplaner/config") && antwort.ok());
  await oeffne("ladeorte");
  await expect(page.getByText("Rasthof West")).toBeVisible();
});
