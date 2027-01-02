// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Der Quellcode bleibt lesbar: keine neuen überlangen Zeilen, sehr langen Funktionen und nichtssagenden Namen.
// Die Obergrenzen sind der heutige Stand. Wer etwas aufteilt, senkt sie.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
// TypeScript 7 bringt keine Schnittstelle zum Lesen von Quellcode mehr mit, dieses Paket von Microsoft liefert sie.
import ts from "@typescript/typescript6";
import { dateien } from "../doku/erzeuge.js";

const LANGE_ZEILEN = 447; // über 120 Zeichen, meist ein langer Text
const LANGE_FUNKTIONEN = 95; // über 200 Zeilen

const UNGENAUE_TYPEN = 470; // `any`, es schaltet die Typprüfung ab
const KURZE_NAMEN = 0; // ein oder zwei Zeichen in Blöcken über 10 Zeilen

// Erlaubt sind gängige Abkürzungen, Zähler und Koordinaten.
const ERLAUBT = new Set("id ts db wp ww vs ha pv ok ip ms kw fs _ i j x y z dx dy x0 x1 x2 y0 y1 y2 X Y Z".split(" "));
// Die Osterformel rechnet mit den Buchstaben, mit denen sie überall steht.
const FORMELN = ["server/src/strom/emu.ts"];

const WURZEL = path.join(import.meta.dirname, "../..");
const alle = [...dateien("server/src"), ...dateien("web/src")].filter(
  (f) => !/signaturSchluessel\.ts$|\.d\.ts$/.test(f),
);
const lies = (f: string) => readFileSync(path.join(WURZEL, f), "utf8");

function langeFunktionen(datei: string, grenze: number): string[] {
  const quelle = ts.createSourceFile(datei, lies(datei), ts.ScriptTarget.Latest, true);
  const zeile = (pos: number) => quelle.getLineAndCharacterOfPosition(pos).line;
  const gefunden: string[] = [];
  const suche = (n: ts.Node) => {
    if (ts.isFunctionLike(n)) {
      const laenge = zeile(n.end) - zeile(n.getStart()) + 1;
      if (laenge > grenze) gefunden.push(`${datei}:${zeile(n.getStart()) + 1} (${laenge} Zeilen)`);
    }
    ts.forEachChild(n, suche);
  };
  suche(quelle);
  return gefunden;
}

// Der Bereich, in dem ein Name gilt: die Funktion bei Parametern, sonst der umgebende Block.
function geltungsbereich(n: ts.Node): ts.Node {
  if (ts.isParameter(n)) return n.parent;
  const grenzen = [ts.isBlock, ts.isSourceFile, ts.isForStatement, ts.isForOfStatement, ts.isCatchClause];
  let bereich = n.parent;
  while (!grenzen.some((istGrenze) => istGrenze(bereich))) bereich = bereich.parent;
  return bereich;
}

function kurzeNamen(datei: string): string[] {
  const quelle = ts.createSourceFile(datei, lies(datei), ts.ScriptTarget.Latest, true);
  const zeile = (pos: number) => quelle.getLineAndCharacterOfPosition(pos).line;
  const gefunden: string[] = [];
  const pruefe = (name: ts.BindingName, herkunft: ts.Node) => {
    if (!ts.isIdentifier(name)) {
      for (const teil of name.elements) if (ts.isBindingElement(teil)) pruefe(teil.name, herkunft);
      return;
    }
    if (name.text.length > 2 || ERLAUBT.has(name.text) || name.text.startsWith("_")) return;
    const bereich = geltungsbereich(herkunft);
    if (zeile(bereich.end) - zeile(bereich.getStart()) >= 10) {
      gefunden.push(`${datei}:${zeile(name.getStart()) + 1} „${name.text}“`);
    }
  };
  const suche = (n: ts.Node) => {
    const inFunktion = ts.isParameter(n) && "body" in n.parent && n.parent.body;
    if (ts.isVariableDeclaration(n) || inFunktion) pruefe((n as ts.VariableDeclaration).name, n);
    ts.forEachChild(n, suche);
  };
  suche(quelle);
  return gefunden;
}

test("Namen sagen, was gemeint ist", () => {
  const kurz = alle.filter((f) => !FORMELN.includes(f)).flatMap(kurzeNamen);
  assert.ok(kurz.length <= KURZE_NAMEN, `${kurz.length} statt höchstens ${KURZE_NAMEN}:\n${kurz.join("\n")}`);
});

test("Keine neuen Zeilen über 120 Zeichen", () => {
  const lang = alle.flatMap((f) =>
    lies(f)
      .split("\n")
      .flatMap((z, i) => (z.length > 120 ? [`${f}:${i + 1}`] : [])),
  );
  assert.ok(lang.length <= LANGE_ZEILEN, `${lang.length} statt höchstens ${LANGE_ZEILEN}:\n${lang.join("\n")}`);
});

test("Keine neuen Funktionen über 200 Zeilen", () => {
  const lang = alle.flatMap((f) => langeFunktionen(f, 200));
  assert.ok(lang.length <= LANGE_FUNKTIONEN, `${lang.length} statt höchstens ${LANGE_FUNKTIONEN}:\n${lang.join("\n")}`);
});

test("Keine Funktion über 400 Zeilen", () => {
  assert.deepEqual(
    alle.flatMap((f) => langeFunktionen(f, 400)),
    [],
  );
});

test("Kein neues any", () => {
  const ungenau = alle.flatMap((f) => {
    const quelle = ts.createSourceFile(f, lies(f), ts.ScriptTarget.Latest, true);
    const stellen: string[] = [];
    const suche = (n: ts.Node) => {
      if (n.kind === ts.SyntaxKind.AnyKeyword) {
        stellen.push(`${f}:${quelle.getLineAndCharacterOfPosition(n.getStart()).line + 1}`);
      }
      ts.forEachChild(n, suche);
    };
    suche(quelle);
    if (quelle.text.includes("@ts-" + "nocheck")) stellen.push(`${f}: Typprüfung abgeschaltet`);
    return stellen;
  });
  assert.ok(
    ungenau.length <= UNGENAUE_TYPEN,
    `${ungenau.length} statt höchstens ${UNGENAUE_TYPEN}. Nimm den genauen Typ oder unknown:\n${ungenau.join("\n")}`,
  );
});

test("Gemeinsame Dateien brauchen nichts aus Server oder Oberfläche", () => {
  const fremd = alle
    .filter((f) => f.startsWith("server/src/gemeinsam/"))
    .flatMap((f) => [...lies(f).matchAll(/from "([^"]+)"/g)].map((m) => ({ f, pfad: m[1] })))
    .filter(({ f, pfad }) => !path.posix.join(path.posix.dirname(f), pfad).startsWith("server/src/gemeinsam/"));
  assert.deepEqual(fremd, []);
});
