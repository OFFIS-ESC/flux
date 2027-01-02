// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Netzsteuerung: Einstellungen speichern, steuerbares Gerät eintragen und eine Vorgabe ohne Steuerbox nachstellen.
import { expect, test } from "../haus";

test("Warnschwelle speichern", async ({ page, oeffne }) => {
  await oeffne("eebus");
  await page.getByLabel("Warnen ab").fill("77");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Einstellungen gespeichert.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Warnen ab")).toHaveValue("77");
});

test("Änderungen verwerfen", async ({ page, oeffne }) => {
  page.on("dialog", (d) => d.accept()); // Rückfrage vor dem Verwerfen
  await oeffne("eebus");
  const feld = page.getByLabel("Warnen ab");
  const vorher = await feld.inputValue();
  await feld.fill("66");
  await page.getByRole("button", { name: "Verwerfen" }).click();
  await expect(feld).toHaveValue(vorher);
});

test("Vorgabe nachstellen und aufheben", async ({ page, oeffne }) => {
  await oeffne("eebus");
  const empfang = page.getByRole("switch", { name: "Empfang in FLUX" });
  if ((await empfang.getAttribute("aria-checked")) !== "true") {
    await empfang.click();
    await page.getByRole("button", { name: "Speichern" }).click();
    await expect(page.getByText("Einstellungen gespeichert.")).toBeVisible();
  }
  await page.getByText("Ohne Steuerbox testen").click();
  const vorgaben = page.locator("section", { hasText: "Aktuelle Vorgaben" }).first();
  await page.getByRole("button", { name: "Vorgabe setzen" }).click();
  await expect(vorgaben).toContainText(/4[.,]?200 W|4,2 kW/);
  await page.getByRole("button", { name: "Vorgabe aufheben" }).click();
  await expect(vorgaben).not.toContainText(/4[.,]?200 W|4,2 kW/);
});
