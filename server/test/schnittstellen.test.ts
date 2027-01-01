// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Das ganze Programm mit dem Beispielhaus: Jede Adresse muss antworten, Unsinn darf nichts umwerfen, und
// was sich speichern lässt, muss unverändert zurückkommen. Neue Adressen werden von selbst mitgeprüft.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

const PORT = 3988;
const B = `http://127.0.0.1:${PORT}`;

Object.assign(process.env, {
  TZ: "Europe/Berlin",
  FLUX_DEMO: "1",
  FLUX_DATEN: mkdtempSync(path.join(tmpdir(), "flux-api-")),
  FLUX_PORT: String(PORT),
});

await import("../src/index.js");
const db = await import("../src/db.js");
const ordner = path.join(import.meta.dirname, "../src/routen");

const adressen = readdirSync(ordner).flatMap((d) =>
  [...readFileSync(path.join(ordner, d), "utf8").matchAll(/router\.(get|post|delete)\(\s*"([^"]+)"/g)].map((m) => ({
    m: m[1].toUpperCase(),
    p: m[2],
  })),
);

const ruf = async (p: string, body?: unknown, m = body === undefined ? "GET" : "POST") => {
  const r = await fetch(B + p, {
    method: m,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });

  const t = await r.text();
  let j: any = null;
  try {
    j = JSON.parse(t);
  } catch {
    /* kein JSON */
  }

  return { s: r.status, t, j };
};

const tag = (n = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

before(async () => {
  for (let i = 0; i < 60; i++) {
    const r = await ruf("/api/state").catch(() => null);
    if (r?.j?.sources?.filter((s: any) => s.lastSuccess).length > 8) return;
    await new Promise((ok) => setTimeout(ok, 500));
  }

  throw new Error("Beispielhaus liefert keine Werte");
});

after(() => {
  setTimeout(() => process.exit(process.exitCode ?? 0), 500);
}); // Zeitgeber des Programms laufen sonst weiter

test("lange Auswertungen halten die Regelung nicht auf", async () => {
  for (const p of ["/api/history/all", "/api/sharing/analysis"]) {
    const t = performance.now();
    const r = await ruf(p);
    const ms = performance.now() - t;
    assert.equal(r.s, 200);
    assert.ok(r.j.length > 300, `${r.j.length} Tage`);
    assert.ok(ms < 2500, `${p}: ${Math.round(ms)} ms bei ${r.j.length} Tagen`);
  }
});

// Bilder und Dauerverbindungen, und was Geräte braucht, die es im Beispielhaus nicht gibt
const OHNE = /stream|^\/sink\/|securityspy\/|marstek\/status|bauplan\//;

test("alle Abfragen antworten verständlich, mit und ohne Zeitraum", async () => {
  assert.ok(adressen.length > 250, `${adressen.length} Adressen`);
  const verbraucher = db.loadSources().find((s) => s.role === "consumer")!.id;
  const monat = tag().slice(0, 7);
  const jahr = tag().slice(0, 4);
  const angaben = {
    date: tag(),
    day: tag(),
    tag: tag(),
    von: tag(-20),
    bis: tag(),
    month: monat,
    monat,
    year: jahr,
    jahr,
    from: tag(-20),
    to: tag(),
    id: verbraucher,
    sourceId: verbraucher,
  };
  const z = `?${new URLSearchParams(angaben)}`;
  for (const { p } of adressen.filter((a) => a.m === "GET" && !OHNE.test(a.p))) {
    for (const zusatz of ["", z]) {
      const r = await ruf(
        p.replace(":id", verbraucher).replace(":name", "gibtsnicht").replace(":art", "openhab") + zusatz,
      );
      assert.ok(r.s === 200 || r.s === 400 || r.s === 404, `${p}: ${r.s} ${r.t.slice(0, 200)}`);
      if (r.s !== 200) assert.ok(r.j?.error, `${p} erklärt den Fehler nicht: ${r.t.slice(0, 200)}`);
      if (zusatz && r.s !== 200) {
        assert.match(
          p,
          /:name|modbus|trigger$|brennstoff\/tag$/,
          `${p} braucht mehr als einen Zeitraum: ${r.t.slice(0, 200)}`,
        );
      }

      assert.doesNotMatch(r.t, /\bNaN\b|\bInfinity\b|\[object Object\]/, p);
    }
  }
});

test("unsinnige Eingaben werden abgelehnt, ohne etwas umzuwerfen", async () => {
  const quellen = db.loadSources().length;
  for (const { p } of adressen.filter((a) => a.m === "POST" && !/^\/api\/update\//.test(a.p))) {
    for (const b of [{}, [], null, "text", { a: { b: 1 } }]) {
      const r = await ruf(p.replace(":id", "gibtsnicht"), b);
      assert.ok(r.s < 500 || (r.s === 502 && r.j?.error), `${p} ${JSON.stringify(b)}: ${r.s} ${r.t.slice(0, 200)}`);
    }
  }

  assert.equal(db.loadSources().length, quellen, "Quellen sind noch da");
  assert.equal((await ruf("/api/state")).s, 200);
});

test("Einstellungen: speichern, lesen, unverändert", async () => {
  const hin = async (p: string, wert: any, lies: (j: any) => any = (j) => j, schreib: (w: any) => any = (w) => w) => {
    const r = await ruf(p, schreib(wert));
    assert.equal(r.s, 200, `${p}: ${r.t.slice(0, 200)}`);
    assert.deepEqual(lies((await ruf(p)).j), wert, p);
  };

  await hin(
    "/api/rooms",
    ["Bad", "Küche"],
    (j) => j.rooms ?? j,
    (rooms) => ({ rooms }),
  );

  await hin("/api/pvanlagen/standort", { lat: 53.14, lon: 8.21, label: "Testort" }, (j) => j.standort ?? j);
  await hin(
    "/api/rules",
    [
      {
        id: "r1",
        name: "Test",
        enabled: false,
        onWhen: { op: "and", conditions: [] },
        offWhen: { op: "and", conditions: [] },
        onActions: [],
        offActions: [],
      },
    ],
    (j) =>
      (j.rules ?? j).map(({ id, name, enabled, onWhen, offWhen, onActions, offActions }: any) => ({
        id,
        name,
        enabled,
        onWhen,
        offWhen,
        onActions,
        offActions,
      })),
    (rules) => ({ rules }),
  );
});

test("Warmwasserseite: Gaszähler ohne eigenes Kesselgerät, mit Kosten nur für Warmwasser", async () => {
  const vorher = db.loadSources();
  const t = tag(-3);
  const wasser = vorher.find((s) => s.role === "water")!;
  const feld = {
    metric: "info",
    jsonPath: "gibtsnicht",
    label: "Warmwasser",
    unit: "",
    valueType: "bool",
    zweck: "wwBetrieb",
  };

  try {
    assert.equal(
      (
        await ruf("/api/sources", {
          sources: [
            ...vorher,
            {
              ...wasser,
              id: "gas",
              label: "Gaszähler",
              role: "brennstoff",
              bsArt: "gas",
              bsEinheit: "kwh",
              bsNutzungsgrad: 90,
              fields: [{ metric: "info", jsonPath: "main.value", label: "Zählerstand", unit: "kWh" }, feld],
            },
          ],
        })
      ).s,
      200,
    );

    assert.equal(
      (
        await ruf("/api/perioden/gas", {
          perioden: [
            {
              gueltigAb: "2000-01-01",
              werte: {
                arbeitspreisCt: 10,
                grundpreisMonat: 0,
                leistungspreisJahr: 0,
                anschlussKw: 0,
                brennwert: 0,
                zustandszahl: 0,
              },
            },
          ],
        })
      ).s,
      200,
    );

    db.addBrennstoff(`${t}T06:30`, "gas", 6, 0);
    db.addBrennstoff(`${t}T06:45`, "gas", 4, 4);
    const g = (await ruf(`/api/warmwasser/kpi?von=${t}&bis=${t}`)).j.erzeuger.find((e: any) => e.art === "gas");
    const rund = (n: number) => Math.round(n * 100) / 100;
    assert.deepEqual(
      [g.tage, g.stunden, rund(g.waermeKwh), rund(g.kosten), rund(g.preisCt)],
      [1, 0.25, 3.6, 0.4, 11.11],
    );
    const v = (await ruf(`/api/warmwasser/verlauf?von=${t}T00:00:00&bis=${t}T23:59:59`)).j;
    assert.ok(v.erzeuger.some((e: any) => e.id === "gas"));
    assert.equal(v.aktivitaet.gas.length, 1);
    assert.equal((await ruf("/api/state")).j.sources.find((s: any) => s.key === "gas").mitWarmwasser, true);
  } finally {
    await ruf("/api/sources", { sources: vorher });
  }
});

test("Datenbankkonsole: Eingriffe nur nach Bestätigung", async () => {
  assert.equal((await ruf("/api/data/sql", { sql: "SELECT COUNT(*) AS n FROM viertelstunden" })).j.rows.length, 1);
  assert.equal((await ruf("/api/data/sql", { sql: "DELETE FROM spotpreise" })).s, 409);
  assert.equal((await ruf("/api/data/sql", { sql: "Unsinn", bestaetigt: true })).s, 400);
  assert.ok((await ruf("/api/data/sql", { sql: "SELECT COUNT(*) AS n FROM spotpreise" })).t.match(/[1-9]/));
});

test("Bauplan: nur Bilder, je Geschoss eines, entfernen geht", async () => {
  const p = "/api/anlage/bauplan/eg";
  const png = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.alloc(200)]).toString("base64");
  assert.equal((await ruf(p)).s, 404);
  assert.equal((await ruf(p, { daten: Buffer.from("<svg onload=alert(1)>".repeat(20)).toString("base64") })).s, 400);
  assert.equal((await ruf("/api/anlage/bauplan/boden", { daten: png })).s, 400);
  assert.equal((await ruf(p, { daten: png })).s, 200);
  assert.equal((await ruf(p)).s, 200);
  assert.equal((await ruf(`${p}/entfernen`, {})).s, 200);
  assert.equal((await ruf(p)).s, 404);
});
