// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Jede Art von Kachel, auch für Geräte, die es im Beispielhaus nicht gibt. Deren Antworten sind hier nachgestellt.
import { expect, test } from "../haus";

const GERAETE: Record<string, object[]> = {
  hue: [
    { sourceId: "hue", serviceId: "an", name: "Leselampe", room: "Flur", kind: "light", on: true, brightness: 60 },
    { sourceId: "hue", serviceId: "aus", name: "Kellerlicht", kind: "light", on: false },
  ],
  klima: [{ sourceId: "klima", label: "Klima Büro", ok: true, power: true, mode: "COOL", temp: 22, roomTemp: 24.5 }],
  vallox: [{ sourceId: "lueftung", label: "Lüftung OG", ok: true, on: true, speed: 3 }],
  prusa: [
    { sourceId: "druck", label: "Werkstatt", ok: true, jobAktiv: true, jobFortschritt: 43, jobRestzeitSek: 3599 },
  ],
  air: [{ sourceId: "luft", label: "Garten", ok: true, pm25: 4.2, pm10: 9.1, temperature: 3.4, pressure: 1014 }],
  ccu: [
    {
      id: "a:1",
      sourceId: "ccu",
      name: "Rollo",
      room: "Bad",
      kind: "shutter",
      datapoint: "shutterLevel",
      wert: 0.4,
      schaltbar: true,
    },
    {
      id: "b:1",
      sourceId: "ccu",
      name: "Steckdose",
      room: "Bad",
      kind: "switch",
      datapoint: "on",
      wert: true,
      schaltbar: true,
    },
    {
      id: "c:1",
      sourceId: "ccu",
      name: "Fühler",
      room: "Bad",
      kind: "temperature",
      datapoint: "actualTemperature",
      wert: 21.3,
    },
  ],
};
const BAUSTEINE = [
  { sourceId: "streifen", rolle: "wled", label: "Regal", ok: true, werte: { an: true, helligkeit: 50 } },
];
const KACHELN = [
  { id: "1", typ: "hue", sourceId: "hue", serviceId: "an" },
  { id: "2", typ: "hue", sourceId: "hue", serviceId: "aus" },
  { id: "3", typ: "klima", sourceId: "klima" },
  { id: "4", typ: "vallox", sourceId: "lueftung" },
  { id: "5", typ: "prusa", sourceId: "druck" },
  { id: "6", typ: "airSensor", sourceId: "luft" },
  { id: "7", typ: "hmGroup", sourceId: "ccu", iseId: "a:1" },
  { id: "8", typ: "hmGroup", sourceId: "ccu", iseId: "b:1" },
  { id: "9", typ: "hmGroup", sourceId: "ccu", iseId: "c:1" },
  { id: "10", typ: "geraet", sourceId: "streifen" },
  { id: "11", typ: "link", linkRoute: "wetter", linkLabel: "Zum Wetter" },
  { id: "12", typ: "rule", ruleId: "gibt-es-nicht" },
];

test("Kacheln zeigen den Zustand und schicken den richtigen Befehl", async ({ page, oeffne }) => {
  const befehle: Array<[string, unknown]> = [];
  await page.route("**/api/**", async (route) => {
    const anfrage = route.request();
    const pfad = new URL(anfrage.url()).pathname.replace("/api/", "");
    const art = pfad.replace("/devices", "");
    if (pfad.endsWith("/devices") && GERAETE[art]) return route.fulfill({ json: { ok: true, devices: GERAETE[art] } });
    if (pfad === "bausteine") return route.fulfill({ json: { ok: true, geraete: BAUSTEINE } });
    if (pfad === "tilefolders") return route.fulfill({ json: { ok: true, folders: [] } });
    if (pfad === "overviewtiles") {
      return route.fulfill({ json: { ok: true, tiles: KACHELN, eigene: false, persoenlich: true, personen: [] } });
    }
    if (anfrage.method() === "POST" && /switch|set|schalten/.test(pfad)) {
      befehle.push([pfad, anfrage.postDataJSON()]);
      return route.fulfill({ json: { ok: true } });
    }
    return route.continue();
  });
  await oeffne("");
  const kachel = (name: string) => page.locator(".kt-bereich .kt", { hasText: name }).first();

  await expect(kachel("Leselampe")).toBeVisible();
  await expect(kachel("Klima Büro")).toContainText("24,5");
  await expect(kachel("Werkstatt")).toContainText("43 %, noch 1:00 h");
  await expect(kachel("Garten")).toContainText("3,4");
  await expect(kachel("21,3")).toContainText("Bad");
  await expect(kachel("Regal")).toContainText("50 %");
  await expect(kachel("Regel entfernt")).toBeVisible();

  await kachel("Kellerlicht").getByRole("switch").click();
  await kachel("Lüftung OG").getByRole("switch").click();
  await kachel("Steckdose").getByRole("switch").click();
  await kachel("Regal").getByRole("switch").click();
  await expect
    .poll(() => befehle)
    .toEqual([
      ["hue/switch", { sourceId: "hue", serviceId: "aus", on: true }],
      ["vallox/set", { sourceId: "lueftung", feld: "power", wert: false }],
      ["ccu/switch", { sourceId: "ccu", iseId: "b:1", wert: false }],
      ["bausteine/schalten", { sourceId: "streifen", befehl: "an", wert: false }],
    ]);
});
