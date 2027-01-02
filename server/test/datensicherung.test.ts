// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Sichern und Einlesen: Was hinausgeht, muss vollständig wieder hineinkommen.
import "./hilfen.js";
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";

const X = await import("../src/betrieb/dataexport.js");
const E = await import("../src/betrieb/importexport.js");
const db = await import("../src/db.js");
const d = db.default;
after(() => db.schliesse());
const TAB = X.DATA_TABLES;

const leere = () => {
  for (const t of TAB) d.exec(`DELETE FROM ${t.table}`);
};

beforeEach(leere);

// Jede Tabelle bekommt für einen Tag einen Datensatz mit Werten passend zum Spaltentyp.
const info = (t: string) =>
  d.prepare(`PRAGMA table_info(${t})`).all() as Array<{ name: string; type: string; pk: number }>;

function fuelle(tag: string, zusatz = ""): void {
  for (const t of TAB) {
    const sp = info(t.table).filter((c) => !(c.name === "id" && c.pk));
    const w = sp.map((c, i) => {
      if (c.name === t.timeCol) return t.kind === "date" ? tag : `${tag}T12:00${t.kind === "vs" ? "" : ":00"}`;
      if (/REAL|INT/.test(c.type)) return i + 0.5;
      return `${c.name}${zusatz}`;
    });

    d.prepare(`INSERT INTO ${t.table} (${sp.map((c) => c.name)}) VALUES (${sp.map(() => "?")})`).run(...w);
  }
}

const inhalt = () =>
  Object.fromEntries(
    TAB.map((t) => [
      t.table,
      (d.prepare(`SELECT * FROM ${t.table}`).all() as any[])
        .map(({ id: _i, ...r }) => ({ ...r }))
        .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    ]),
  );

test("Messwerte: der Export kennt jede Spalte, und das Einlesen findet vorhandene Datensätze", () => {
  for (const t of TAB) {
    assert.deepEqual(
      [...t.columns].sort(),
      info(t.table)
        .map((c) => c.name)
        .sort(),
      `Spalten von ${t.table}`,
    );

    if (!t.columns.includes("id")) {
      assert.deepEqual(
        [...t.conflict].sort(),
        info(t.table)
          .filter((c) => c.pk)
          .map((c) => c.name)
          .sort(),
        `Schlüssel von ${t.table}`,
      );
    }
  }
});

test("Messwerte: sichern, leeren, einlesen ergibt denselben Bestand", () => {
  fuelle("2026-03-10");
  const vorher = inhalt();
  const datei = JSON.parse(JSON.stringify({ hemsDataExport: true, ...X.buildDataExport("2026-03-10", "2026-03-10") }));
  assert.ok(
    Object.values(datei.counts).every((n) => n === 1),
    JSON.stringify(datei.counts),
  );

  for (const art of ["skip", "overwrite"] as const) {
    leere();
    X.applyDataImport(datei, art);
    assert.deepEqual(inhalt(), vorher, `${art} in leere Datenbank`);
    const n = X.applyDataImport(datei, art);
    assert.deepEqual(inhalt(), vorher, `${art} noch einmal: nichts doppelt`);
    if (art === "skip") {
      assert.equal(
        Object.values(n).reduce((a, b) => a + b, 0),
        0,
        "nichts geschrieben",
      );
    }
  }

  // Vorhandene behalten oder ersetzen
  d.exec("UPDATE viertelstunden SET bezogen = 99");
  X.applyDataImport(datei, "skip");
  assert.equal((inhalt().viertelstunden[0] as any).bezogen, 99);
  X.applyDataImport(datei, "overwrite");
  assert.deepEqual(inhalt(), vorher);
  assert.throws(() => X.applyDataImport({ tables: {} }, "skip"), /gültige/);
  assert.throws(() => X.inspectDataImport(null), /gültige/);
});

test("Messwerte: ein Tag reicht von 00:15 bis Mitternacht, Nachbartage bleiben unberührt", () => {
  for (const ts of [
    "2026-03-10T00:00",
    "2026-03-10T00:15",
    "2026-03-10T23:45",
    "2026-03-11T00:00",
    "2026-03-11T00:15",
  ]) {
    db.saveViertelstunde({ ts, eingespeist: 0, bezogen: 1, verbrauch: 1 } as any);
  }

  assert.equal(X.countDataExport("2026-03-10", "2026-03-10").counts.viertelstunden, 3);
  assert.equal(X.dayDetail("2026-03-10").parts.find((p) => p.table === "viertelstunden")!.count, 3);
  assert.deepEqual(
    X.dataCalendar(2026).map((t) => [t.date, t.vsSlots]),
    [
      ["2026-03-09", 1],
      ["2026-03-10", 3],
      ["2026-03-11", 1],
    ],
  );

  X.deleteDataRange("2026-03-10", "2026-03-10");
  assert.deepEqual(
    (inhalt().viertelstunden as any[]).map((r) => r.ts),
    ["2026-03-10T00:00", "2026-03-11T00:15"],
  );
});

test("Löschen: Börsenpreise, Ablesungen und Lieferungen bleiben, alles andere im Zeitraum geht", () => {
  fuelle("2026-03-10");
  fuelle("2026-03-12", "b");
  X.deleteDataRange("2026-03-09", "2026-03-11");
  const n = Object.entries(inhalt()).map(([k, v]) => [k, v.length]);
  for (const [k, v] of n) {
    assert.equal(
      v,
      ["spotpreise", "brennstoff_ablesung", "brennstoff_lieferung"].includes(k as string) ? 2 : 1,
      String(k),
    );
  }
});

test("Zeitumstellung: im März 92 Viertelstunden, sonst 96", () => {
  assert.deepEqual(
    ["2026-03-29", "2026-03-28", "2026-10-25", "2027-03-28", "2027-10-31"].map(X.expectedSlotsForDay),
    [92, 96, 96, 92, 96],
  );
});

test("Datenbankkonsole erkennt, was verändert", () => {
  for (const s of [
    "SELECT 1",
    " select 'delete'",
    "EXPLAIN SELECT 1",
    "WITH a AS (SELECT 1) SELECT * FROM a",
    "PRAGMA table_info(x)",
    "-- drop\nSELECT 1",
  ]) {
    assert.equal(X.sqlSchreibt(s), false, s);
  }

  for (const s of [
    "DELETE FROM x",
    "WITH a AS (SELECT 1) DELETE FROM x",
    "PRAGMA user_version = 3",
    "/* */ DROP TABLE x",
    "",
    "VACUUM",
  ]) {
    assert.equal(X.sqlSchreibt(s), true, s);
  }
});

test("Einstellungen: alles sichern und in ein leeres FLUX einlesen", () => {
  const alle = E.SECTIONS.map((s) => s.key);
  const leer = E.buildExport(alle);
  db.saveSources([
    {
      id: "q1",
      label: "Zähler",
      role: "grid",
      url: "http://10.0.0.1",
      enabled: false,
      intervalSec: 5,
      timeoutMs: 500,
      fields: [],
    },
  ] as any);

  db.saveRooms(["Bad"]);
  db.saveRules([{ id: "r", name: "Regel" }] as any);
  db.saveRuleGroups([{ id: "g", name: "Gruppe" }] as any);
  db.saveNtfyChannels([
    { id: "k1", name: "Handy", server: "https://ntfy.sh", topic: "geheim", priority: 3, enabled: true },
  ] as any);
  db.saveNotifyRouting({ "rule:r": ["k1"] });
  db.setWpSchedule([{ tage: [0, 6], zeit: "05:30", aktionen: [{ set: "SetHeatpump", value: 1 }], aktiv: true }]);
  db.saveWpProfile("Winter", { a: 1 }, "2026-01-01T00:00:00Z");
  db.setSettingRaw("wpSchedulerAktiv", "1");
  db.setSettingRaw("pvStandort", JSON.stringify({ lat: 53, lon: 8, label: "x" }));
  db.saveAccessEntries([{ id: "a", name: "Tag", art: "card", wert: "1", aktiv: true }] as any);
  db.setSettingRaw("menuConfig", '[{"id":"x"}]');
  db.saveSettings({ einspeiseverguetung: 0.0812 } as any);
  db.setSettingRaw("zugriffPasswort", "geheimer-pruefwert");
  db.setSettingRaw("mqttZugang", '{"x":1}');
  const datei = JSON.parse(JSON.stringify(E.buildExport(alle)));
  assert.doesNotMatch(JSON.stringify(datei), /geheimer-pruefwert|mqttZugang/, "Zugänge gehören nicht in die Datei");
  assert.deepEqual(E.inspectImport(datei).sections, alle);
  for (const k of alle) assert.ok(E.countSection(k) >= 0, k);

  E.applyImport(leer, alle, "replace");
  db.setSettingRaw("pvStandort", "");
  db.setSettingRaw("menuConfig", "");
  db.setSettingRaw("wpSchedulerAktiv", "0");
  assert.deepEqual(db.loadNtfyChannels(), []);
  assert.deepEqual(db.getWpSchedule(), []);
  const angewandt = E.applyImport(datei, alle, "replace");
  assert.deepEqual([...angewandt].sort(), [...alle].sort());
  assert.deepEqual(JSON.parse(JSON.stringify(E.buildExport(alle).sections)), datei.sections);
  assert.equal(db.getSettingRaw("wpSchedulerAktiv"), "0", "Einlesen schaltet den Fahrplan nicht ein");
  E.applyImport(datei, alle, "merge");
  assert.deepEqual(
    JSON.parse(JSON.stringify(E.buildExport(alle).sections)),
    datei.sections,
    "zweites Einlesen verdoppelt nichts",
  );

  // Dateien aus älteren Versionen kennen die Kanäle nicht und dürfen sie nicht löschen.
  E.applyImport(
    { hemsExport: true, sections: { benachrichtigungen: { enabled: true } } },
    ["benachrichtigungen"],
    "replace",
  );

  assert.equal(db.loadNtfyChannels().length, 1);
  assert.throws(() => E.inspectImport({ sections: {} }), /gültige/);
});
