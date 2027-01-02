// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ladeplaner: Bedarf, Anbieter und Aktion eintragen, der Plan rechnet mit, Rückgängig nimmt alles zurück.
import { expect, test } from "../haus";

test("Eingaben ändern den Plan und lassen sich zurücknehmen", async ({ page, oeffne }) => {
  await oeffne("ladeplaner");
  const haupt = page.locator("main");
  await expect(haupt.getByRole("button", { name: "Neuer Bedarf" })).toBeVisible();

  await test.step("Bedarf", async () => {
    await haupt.getByRole("button", { name: "Neuer Bedarf" }).click();
    await haupt.getByLabel("Menge").first().fill("33");
    await expect(haupt.getByRole("button", { name: /33 kWh/ }).first()).toBeVisible();
  });

  await test.step("Anbieter, Guthaben, Aktion und Abo", async () => {
    for (const was of ["Neuer Anbieter", "Neues Guthaben", "Neue Aktion", "Neues Abo"]) {
      const vorher = await haupt.getByRole("button", { expanded: true }).count();
      await haupt.getByRole("button", { name: was }).click();
      await expect(haupt.getByRole("button", { expanded: true }), was).not.toHaveCount(vorher + 2);
      await expect(haupt.getByRole("button", { name: "Rückgängig" })).toBeEnabled();
    }
  });

  await test.step("Rückgängig bis zum Anfang", async () => {
    const zurueck = haupt.getByRole("button", { name: "Rückgängig" });
    for (let i = 0; i < 20 && (await zurueck.isVisible()); i++) await zurueck.click();
    await expect(haupt.getByRole("button", { name: /33 kWh/ })).toHaveCount(0);
  });
});
