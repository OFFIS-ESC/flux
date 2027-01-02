// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Demo-Modus: Das Beispielhaus muss in sich stimmen, und FLUX darf in dieser
// Betriebsart weder echte Daten anfassen noch Geräte oder das Internet erreichen.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const echt = mkdtempSync(path.join(tmpdir(), "flux-echt-"));
Object.assign(process.env, { TZ: "Europe/Berlin", FLUX_DEMO: "1", FLUX_DATEN: echt, FLUX_PORT: "3987" });
const { Haus, boersenpreis, strahlung } = await import("../src/demo/demoHaus.js");
const { DATEN } = await import("../src/config.js");
await import("../src/demo.js");
const db = await import("../src/db.js");
const { zahlenAus } = await import("../src/quellen/fetcher.js");
after(() => db.schliesse());

test("Beispielhaus: Energiebilanz geht über ein Jahr auf", () => {
  const h = new Haus(new Date(2025, 0, 1).getTime());
  const a = structuredClone(h.z);
  const soc = h.soc;
  h.rechne(new Date(2026, 0, 1).getTime());
  const d = (x: number, y: number) => x - y;
  const pv = d(h.z.pv[0] + h.z.pv[1], a.pv[0] + a.pv[1]);
  const ent = d(h.z.akkuEnt, a.akkuEnt);
  const lad = d(h.z.akku, a.akku) - ent;
  const bezug = d(h.z.bezug, a.bezug);
  const ein = d(h.z.einspeisung, a.einspeisung);
  const haus = d(h.z.haus, a.haus);
  assert.ok(Math.abs(pv + bezug + ent - ein - lad - haus) < 0.01);
  assert.ok(Math.abs(lad * 0.95 - ent / 0.95 - (h.soc - soc) * 10.2) < 0.5, "Speicher verliert nur die Umwandlung");
  assert.ok(pv > 9000 && pv < 14000, `PV ${pv}`);
  assert.ok(haus > 6000 && haus < 10000, `Haus ${haus}`);
  assert.ok(h.soc >= 0 && h.soc <= 1 && h.autoSoc > 0.1 && h.autoSoc <= 1 && h.warm > 30);
});

test("Beispielhaus: nachts keine Sonne, Preise im üblichen Bereich", () => {
  for (let m = 0; m < 12; m++) {
    assert.equal(strahlung(new Date(2026, m, 15, 0, 30).getTime()), 0);
    const p = boersenpreis(new Date(2026, m, 15, 19).getTime());
    assert.ok(p > -20 && p < 45, `${p}`);
  }
});

test("Demo nutzt eine eigene Datenbank mit Verlauf", () => {
  assert.notEqual(DATEN, echt);
  assert.deepEqual(readdirSync(echt), []);
  assert.ok(existsSync(path.join(DATEN, "hems.db")));
  assert.ok(db.getViertelstundenTage().length >= 400);
  assert.ok(db.loadSources().length > 10);
  for (const s of db.loadSources()) {
    assert.match(s.url || "http://localhost:3987/", /^http:\/\/(127\.0\.0\.1|localhost):3987\//);
  }
});

test("Demo zeigt eine vollständig erfasste, bestätigte Anlage", async () => {
  const { ladeAnlage } = await import("../src/anlage/speicher.js");
  const { pruefe, offen, fehlende } = await import("../src/gemeinsam/anlage/modell.js");
  const { entwurf } = await import("../src/anlage/speicher.js");
  const a = ladeAnlage()!;
  assert.equal(a.bestaetigt, true);
  assert.deepEqual(pruefe(a), []);
  assert.deepEqual(offen(a), []);
  assert.deepEqual(
    fehlende(a, entwurf()).map((t) => t.name),
    [],
  );
  assert.ok(a.teile.some((t) => t.art === "ofen" && t.ziele.length === 1));
});

test("Demo lässt keine Verbindung zu anderen Geräten oder ins Internet zu", async () => {
  let angekommen = 0;
  const s = http.createServer((_q, r) => {
    angekommen++;
    r.end("{}");
  });
  await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
  const port = (s.address() as net.AddressInfo).port;
  await assert.rejects(fetch(`http://127.0.0.1:${port}/`));
  await assert.rejects(fetch("http://192.168.1.50/"));
  await assert.rejects(fetch("https://ntfy.sh/x", { method: "POST" }));
  await assert.rejects(new Promise((ok, nein) => http.get(`http://127.0.0.1:${port}/`, ok).on("error", nein)));
  await assert.rejects(new Promise((ok, nein) => net.connect(port, "127.0.0.1", () => ok(1)).on("error", nein)));
  s.close();
  assert.equal(angekommen, 0);
});

test("Assistent findet Zahlen samt Pfad", () => {
  assert.deepEqual(
    zahlenAus({ "em:0": { total_act_power: -12.5, x: "a" }, l: [{ v: "7.5" }], n: null, b: true, "a.b": 3 }),
    [
      { pfad: "em:0.total_act_power", wert: -12.5 },
      { pfad: "l.0.v", wert: 7.5 },
    ],
  );
});
