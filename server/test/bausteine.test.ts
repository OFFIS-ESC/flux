// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Geräte aus geraete/bausteine: Aufbau aller Beschreibungen, Lesen und Schalten am Beispiel eines LED-Streifens.
import "./hilfen.js";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, test } from "node:test";

const { BESCHREIBUNGEN } = await import("../src/geraete/bausteine/beschreibungen.js");
const { bausteinStand, leseBaustein, schalteBaustein } = await import("../src/geraete/bausteine/bausteine.js");
const { ANBINDUNGEN } = await import("../src/geraete/bausteine/anbindungen.js");

const db = await import("../src/db.js");

after(() => {
  db.schliesse();
  setTimeout(() => process.exit(process.exitCode ?? 0), 300);
}); // Zeitgeber der Geräteanbindungen laufen sonst weiter

test("Jede Beschreibung ist in sich stimmig", () => {
  const rollen = BESCHREIBUNGEN.map((b) => b.rolle);
  assert.equal(new Set(rollen).size, rollen.length, "Rolle doppelt vergeben");
  for (const b of BESCHREIBUNGEN) {
    const namen = Object.values(b.messpunkte).map((p) => p.name);
    assert.ok(namen.length, `${b.rolle}: keine Messpunkte`);
    // Aufgezeichnet wird unter dem Namen, zwei gleiche würden sich vermischen.
    assert.equal(new Set(namen).size, namen.length, `${b.rolle}: Name eines Messpunkts doppelt`);
    for (const [schluessel, befehl] of Object.entries(b.befehle ?? {})) {
      assert.ok(befehl.punkt in b.messpunkte, `${b.rolle}.${schluessel}: Messpunkt ${befehl.punkt} fehlt`);
      if (befehl.art === "zahl") {
        assert.ok(befehl.min! < befehl.max!, `${b.rolle}.${schluessel}: min und max fehlen oder sind vertauscht`);
      }
    }
    assert.equal(!!b.befehle, !!ANBINDUNGEN[b.rolle].schalte, `${b.rolle}: Befehle und schalte gehören zusammen`);
  }
});

test("LED-Streifen: lesen, schalten, Grenzen und Ausfall", async () => {
  const licht = { on: false, bri: 128 };
  const empfangen: unknown[] = [];
  const geraet = http.createServer((anfrage, antwort) => {
    let text = "";
    anfrage.on("data", (x) => (text += x));
    anfrage.on("end", () => {
      if (anfrage.method === "POST") {
        empfangen.push(JSON.parse(text));
        Object.assign(licht, JSON.parse(text));
      }
      antwort.end(JSON.stringify(anfrage.url === "/json/info" ? { leds: { pwr: 420 } } : licht));
    });
  });
  await new Promise<void>((fertig) => geraet.listen(0, "127.0.0.1", fertig));
  const wledAdresse = `127.0.0.1:${(geraet.address() as AddressInfo).port}`;
  const quelle = {
    id: "streifen",
    label: "Regal",
    role: "wled",
    enabled: true,
    timeoutMs: 1000,
    fields: [],
    wledAdresse,
  };
  const q = quelle as any;

  assert.deepEqual(await leseBaustein(q), [
    { label: "Licht", value: "aus", unit: "" },
    { label: "Helligkeit", value: 50, unit: "%" },
    { label: "Stromaufnahme laut WLED", value: 420, unit: "mA" },
  ]);
  await schalteBaustein(q, "an", true);
  await schalteBaustein(q, "helligkeit", 500);
  assert.deepEqual(empfangen, [{ on: true }, { on: true, bri: 255 }]);
  assert.equal(bausteinStand("streifen")?.werte.helligkeit, 100);
  await assert.rejects(schalteBaustein(q, "an", "ja"), /ein oder aus/);
  await assert.rejects(schalteBaustein(q, "helligkeit", Number.NaN), /Zahl/);
  await assert.rejects(schalteBaustein(q, "toString", true), /gibt es nicht/);
  assert.equal(empfangen.length, 2);

  geraet.closeAllConnections();
  await new Promise((fertig) => geraet.close(fertig));
  await assert.rejects(leseBaustein(q));
  assert.equal(bausteinStand("streifen")?.ok, false);
});

test("Geräte mit verknüpfter Strommessung stehen in der Verbraucherliste", async () => {
  const P = await import("../src/poller.js");
  const { lastRead } = await import("../src/poller/messwerte.js");
  const { recomputeDay } = await import("../src/poller/tageswerte.js");
  const { live } = await import("../src/poller/zustand.js");
  const quelle = (id: string, role: string, x: object = {}) =>
    ({ id, label: id, role, url: "", enabled: true, intervalSec: 5, timeoutMs: 500, fields: [], ...x }) as any;
  const mitMessung = BESCHREIBUNGEN.filter((b) => b.verbraucher).map((b) => b.rolle);
  P.setSources([
    quelle("strom", "consumer", { subordinateOf: "egal" }),
    ...mitMessung.map((rolle) => quelle(rolle, rolle, { powerSourceId: "strom" })),
    quelle("ohne", "wled"),
  ]);
  lastRead.strom = { values: { power: 30 }, display: [] } as any;
  for (const id of [...mitMessung, "ohne"]) lastRead[id] = { values: {}, display: [] } as any;
  recomputeDay();
  assert.deepEqual(
    live.consumers.map((c) => [c.id, c.power]),
    mitMessung.map((rolle) => [rolle, 30]),
  );
  P.setSources([]);
});
