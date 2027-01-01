// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Beim Update öffnet die neue Version die vorhandene Datenbank direkt. Eine neue
// Spalte braucht deshalb neben CREATE TABLE auch ein ALTER TABLE. Dieser Test legt eine
// Datenbank im Aufbau von v746 an und prüft, dass danach nichts fehlt.
// schema-v746.json bleibt unverändert, auch wenn neue Tabellen dazukommen.
import "./hilfen.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";

const datei = path.join(import.meta.dirname, "schema-v746.json");
const modul = path.join(import.meta.dirname, "../src/db.ts");

const oeffne = (daten: string) =>
  execFileSync(
    process.execPath,
    [
      "--disable-warning=ExperimentalWarning",
      "--import",
      "tsx",
      "-e",
      `import(${JSON.stringify(modul)}).then((m) => m.schliesse())`,
    ],
    { env: { ...process.env, FLUX_DATEN: daten }, cwd: path.join(import.meta.dirname, "..") },
  );

function spalten(daten: string): Record<string, string[]> {
  const d = new DatabaseSync(path.join(daten, "hems.db"));
  const t = d
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as Array<{ name: string }>;
  const s = Object.fromEntries(
    t.map(({ name }) => [
      name,
      (d.prepare(`PRAGMA table_info("${name}")`).all() as Array<{ name: string }>).map((c) => c.name).sort(),
    ]),
  );

  d.close();
  return s;
}

const ordner = () => mkdtempSync(path.join(tmpdir(), "flux-schema-"));

test("Eine Datenbank aus v746 bekommt alle neuen Spalten", () => {
  const neu = ordner();
  const alt = ordner();
  oeffne(neu);
  if (process.env.SCHEMA_SCHREIBEN) {
    const d = new DatabaseSync(path.join(neu, "hems.db"));
    fs.writeFileSync(
      datei,
      JSON.stringify(
        (
          d.prepare("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'").all() as any[]
        ).map((r) => r.sql),
        null,
        1,
      ),
    );

    d.close();
  }

  const d = new DatabaseSync(path.join(alt, "hems.db"));
  for (const sql of JSON.parse(fs.readFileSync(datei, "utf8"))) d.exec(sql);
  d.close();
  oeffne(alt);
  assert.deepEqual(spalten(alt), spalten(neu));
});
