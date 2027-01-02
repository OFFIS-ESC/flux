// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Quellen: Für jede Rolle öffnet sich das Formular, und eine neue Quelle lässt sich speichern und löschen.
import { BESCHREIBUNGEN } from "../../server/src/geraete/bausteine/beschreibungen";
import { expect, test } from "../haus";

test("Jede Rolle hat ein Formular", async ({ page, oeffne }) => {
  await oeffne("quellen");
  await page.getByRole("button", { name: "Neue Quelle" }).click();
  const rolle = page.getByLabel("Rolle");
  const rollen = await rolle.locator("option").evaluateAll((l) => l.map((o) => (o as HTMLOptionElement).value));
  expect(rollen.length).toBeGreaterThan(20);
  for (const r of rollen) {
    await rolle.selectOption(r);
    await expect(rolle).toHaveValue(r);
    await expect(page.getByLabel("Bezeichnung").first(), r).toBeVisible();
  }
});

for (const b of BESCHREIBUNGEN) {
  test(`Gerätebaustein „${b.name}“ zeigt seine Eingaben`, async ({ page, oeffne }) => {
    await oeffne("quellen");
    await page.getByRole("button", { name: "Neue Quelle" }).click();
    await page.getByLabel("Rolle").selectOption(b.rolle);
    for (const eingabe of b.eingaben({})) {
      await expect(page.getByLabel(eingabe.l, { exact: false }).first(), eingabe.l).toBeVisible();
    }
  });
}

test("LED-Streifen anlegen, speichern und löschen", async ({ page, oeffne }) => {
  page.on("dialog", (d) => d.accept());
  await oeffne("quellen");
  await page.getByRole("button", { name: "Neue Quelle" }).click();
  await page.getByLabel("Rolle").selectOption("wled");
  await page.getByLabel("Bezeichnung").first().fill("Teststreifen");
  await page.getByLabel("Adresse").first().fill("192.0.2.1");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByRole("button", { name: "Speichern" })).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: /Teststreifen/ }).click();
  await expect(page.getByLabel("Adresse").first()).toHaveValue("192.0.2.1");
  await page.getByRole("button", { name: "Quelle löschen" }).click();
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByRole("button", { name: "Speichern" })).toHaveCount(0);
  await expect(page.getByText("Teststreifen")).toHaveCount(0);
});
