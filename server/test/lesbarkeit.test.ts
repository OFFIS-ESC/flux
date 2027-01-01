// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Der Quellcode bleibt lesbar: keine neuen überlangen Zeilen, keine neuen sehr langen Funktionen.
// Die Obergrenzen sind der heutige Stand. Wer etwas aufteilt, senkt sie, angehoben werden sie nicht.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import ts from "typescript";
import { dateien } from "../doku/erzeuge.js";

const LANGE_ZEILEN = 405; // über 120 Zeichen, meist ein langer Text
const LANGE_FUNKTIONEN = 97; // über 200 Zeilen

const WURZEL = path.join(import.meta.dirname, "../..");
const alle = [...dateien("server/src"), ...dateien("web/src")].filter((f) => !f.endsWith("signaturSchluessel.ts"));
const lies = (f: string) => readFileSync(path.join(WURZEL, f), "utf8");

function langeFunktionen(datei: string): string[] {
  const quelle = ts.createSourceFile(datei, lies(datei), ts.ScriptTarget.Latest, true);
  const zeile = (pos: number) => quelle.getLineAndCharacterOfPosition(pos).line;
  const gefunden: string[] = [];
  const suche = (n: ts.Node) => {
    if (ts.isFunctionLike(n)) {
      const laenge = zeile(n.end) - zeile(n.getStart()) + 1;
      if (laenge > 200) gefunden.push(`${datei}:${zeile(n.getStart()) + 1} (${laenge} Zeilen)`);
    }
    ts.forEachChild(n, suche);
  };
  suche(quelle);
  return gefunden;
}

test("Keine neuen Zeilen über 120 Zeichen", () => {
  const lang = alle.flatMap((f) =>
    lies(f)
      .split("\n")
      .flatMap((z, i) => (z.length > 120 ? [`${f}:${i + 1}`] : [])),
  );
  assert.ok(lang.length <= LANGE_ZEILEN, `${lang.length} statt höchstens ${LANGE_ZEILEN}:\n${lang.join("\n")}`);
});

test("Keine neuen Funktionen über 200 Zeilen", () => {
  const lang = alle.flatMap(langeFunktionen);
  assert.ok(lang.length <= LANGE_FUNKTIONEN, `${lang.length} statt höchstens ${LANGE_FUNKTIONEN}:\n${lang.join("\n")}`);
});

test("Gemeinsame Dateien sind in Server und Oberfläche gleich", () => {
  const anlage = ["modell", "huelle", "grundriss", "dach"].map((n) => `anlage/${n}`);
  for (const f of [...anlage, "systeme/ausdruck", "sauger/lage"]) {
    assert.ok(lies(`server/src/${f}.ts`) === lies(`web/src/${f}.ts`), `${f}.ts unterscheidet sich, bitte angleichen`);
  }
});
