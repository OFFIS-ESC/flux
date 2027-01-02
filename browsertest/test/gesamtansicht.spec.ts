// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Gesamtansicht: Kacheln hinzufügen, in Ordner legen, verschieben und entfernen. Gespeichert wird im Beispielhaus.
import { expect, test } from "../haus";

test("Kachel hinzufügen, in einen Ordner legen und beides wieder entfernen", async ({ page, oeffne }) => {
  page.on("dialog", (d) => d.accept(d.type() === "prompt" ? "Testordner" : undefined));
  await oeffne("");
  const links = page.getByRole("region", { name: "Linke Kacheln" });
  await links
    .getByRole("button", { name: "Kacheln anpassen" })
    .or(page.getByRole("button", { name: "Kacheln anpassen" }))
    .first()
    .click();

  await test.step("Ordner anlegen und öffnen", async () => {
    await links.getByRole("button", { name: "Ordner", exact: true }).click();
    await links.getByRole("button", { name: "Ordner Testordner öffnen" }).click();
    await expect(links).toContainText("Dieser Ordner ist leer.");
  });

  await test.step("Kachel in den Ordner legen", async () => {
    await links.getByRole("button", { name: "Kachel", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Art der Kachel").selectOption("scene");
    await dialog.getByRole("button", { name: "Hinzufügen" }).click();
    await expect(links.getByRole("button", { name: "Kachel entfernen" })).toHaveCount(1);
  });

  await test.step("Kachel aus dem Ordner auf die andere Seite bringen", async () => {
    await links.getByRole("button", { name: "Aus dem Ordner nehmen, eine Ebene höher" }).click();
    await expect(links).toContainText("Dieser Ordner ist leer.");
    await links.getByRole("button", { name: "Eine Ebene höher", exact: true }).click();
    const rechts = page.getByRole("region", { name: "Rechte Kacheln" });
    const vorher = await rechts.getByRole("button", { name: "Kachel entfernen" }).count();
    await links.getByRole("button", { name: "Auf die rechte Seite" }).last().click();
    await expect(rechts.getByRole("button", { name: "Kachel entfernen" })).toHaveCount(vorher + 1);
  });

  await test.step("Ordner löschen, auch nach dem Neuladen ist er weg", async () => {
    await links.getByRole("button", { name: "Ordner Testordner öffnen" }).click();
    await links.getByRole("button", { name: "Löschen" }).click();
    await page.getByRole("button", { name: "Anpassen beenden" }).first().click();
    await page.reload();
    await expect(page.getByText("Fernseher und Router").first()).toBeVisible();
    await expect(page.getByText("Testordner")).toHaveCount(0);
  });
});
