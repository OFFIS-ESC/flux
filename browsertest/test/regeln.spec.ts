// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Automatisierung: Regel mit Bedingung und Aktion anlegen, speichern und löschen.
import { expect, test } from "../haus";

test("Regel anlegen, speichern und löschen", async ({ page, oeffne }) => {
  page.on("dialog", (d) => d.accept());
  await oeffne("automatisierung");
  await page.getByRole("button", { name: "Neue Regel in Regeln" }).click();
  await page.getByLabel("Name").first().fill("Testregel");

  await test.step("Jede Bedingung und jede Aktion hat Eingaben", async () => {
    for (const [knopf, auswahl] of [
      ["Bedingung hinzufügen", "Art der Bedingung"],
      ["Aktion hinzufügen", "Art der Aktion"],
    ]) {
      await page.getByRole("button", { name: knopf }).first().click();
      const art = page.getByLabel(auswahl).first();
      const arten = await art.locator("option").evaluateAll((l) => l.map((o) => (o as HTMLOptionElement).value));
      expect(arten.length).toBeGreaterThan(5);
      for (const a of arten) {
        await art.selectOption(a);
        await expect(art).toHaveValue(a);
      }
      await art.selectOption(arten[0]);
    }
  });

  await page.getByLabel("Art der Aktion").first().selectOption("switch");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByRole("button", { name: "Speichern" })).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: /^Testregel/ }).click();
  await page.getByRole("button", { name: "Regel löschen" }).click();
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Testregel")).toHaveCount(0);
});
