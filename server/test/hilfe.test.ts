// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Hilfe und Programm müssen zusammenpassen: Jede Schnittstelle ist beschrieben, jeder Verweis führt auf eine Seite.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { AENDERNDE_ADRESSEN } from "../../web/src/hilfe/apiAendern.js";
import { LESENDE_ADRESSEN } from "../../web/src/hilfe/apiLesen.js";

const dateien = (o: string): string[] =>
  readdirSync(o, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? dateien(path.join(o, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(o, e.name)] : [],
  );

const lies = (o: string) => dateien(o).map((f) => ({ f, t: readFileSync(f, "utf8") }));
const server = lies("src");
const web = lies("../web/src");
const gleich = (p: string) => p.split("?")[0].replace(/:\w+|\$\{[^}]+\}|<[^>]+>/g, "*");

test("API-Hilfe: Jede Adresse ist beschrieben, und jede beschriebene gibt es", () => {
  const da = new Set(
    server
      .filter((x) => !x.f.endsWith("demo.ts"))
      .flatMap((x) =>
        [...x.t.matchAll(/\b(?:router|app|r)\.(get|post|put|delete|patch)\(\s*(["`])(\/[^"`]+)\2/g)].map(
          (m) => `${m[1].toUpperCase()} ${gleich(m[3])}`,
        ),
      ),
  );

  const hilfe = new Set([
    ...LESENDE_ADRESSEN.flatMap((g) => g.adressen.map((a) => `GET ${gleich(a.path)}`)),
    ...AENDERNDE_ADRESSEN.flatMap((g) => g.adressen.map((a) => `${a.method} ${gleich(a.path)}`)),
  ]);

  assert.ok(da.size > 300 && hilfe.size > 300);
  // eine Adresse je Vertragsart, im Code gemeinsam angelegt
  const perioden = (x: string) => /\/api\/perioden\//.test(x);
  assert.deepEqual(
    [...da].filter((x) => !hilfe.has(x) && !perioden(x)),
    [],
    "nicht beschrieben",
  );

  assert.deepEqual(
    [...hilfe].filter((x) => !da.has(x) && !perioden(x)),
    [],
    "gibt es nicht",
  );
});

test("Verweise in Oberfläche und Meldungen führen auf vorhandene Seiten", () => {
  const seiten = new Set(
    [...web.find((x) => x.f.endsWith("App.tsx"))!.t.matchAll(/route === "([^"]*)"/g)].map((m) => m[1]),
  );
  assert.ok(seiten.size > 40);
  const falsch = [...web, ...server].flatMap(({ f, t }) =>
    [
      ...t.matchAll(/#\/([a-z][a-z0-9-]*)/g),
      ...t.matchAll(/seite=\{\[\s*"([^"]+)"/g),
      ...t.matchAll(/\bseite:\s*"([a-z][a-z0-9-]*)"(?! \|)/g),
    ]
      .filter((m) => !seiten.has(m[1]))
      .map((m) => `${path.basename(f)}: ${m[1]}`),
  );

  assert.deepEqual(falsch, []);
});
