// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Die Dokumentation des Quellcodes bleibt vollständig und passt zum Code.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { DOKUMENTE, beschreibung, dateien, gespeichert, ohneKommentar } from "../doku/erzeuge.js";

const alle = [...dateien("server/src"), ...dateien("web/src")];

test("Jede Quelldatei sagt am Anfang, wofür sie da ist", () => {
  assert.ok(alle.length > 300);
  assert.deepEqual(
    alle.filter((f) => !beschreibung(f)),
    [],
    "Beschreibung fehlt, direkt nach den Lizenzzeilen",
  );
});

test("Jede exportierte Funktion ist beschrieben", () => {
  assert.deepEqual(
    alle.flatMap((f) => ohneKommentar(f).map((n) => `${f}: ${n}`)),
    [],
    "Kommentar fehlt",
  );
});

test("Erzeugte Dokumente sind aktuell", () => {
  for (const [f, t] of Object.entries(DOKUMENTE)) {
    assert.ok(gespeichert(f) === t(), `${f} ist veraltet, bitte „npm run doku“ im Ordner server ausführen`);
  }
});

test("Verweise in der Entwicklerdokumentation führen auf vorhandene Dateien", () => {
  const falsch: string[] = [];
  for (const f of [
    "README.md",
    "CONTRIBUTING.md",
    "README.en.md",
    "CONTRIBUTING.en.md",
    "docs/ARCHITEKTUR.md",
    "docs/ERWEITERN.md",
    "docs/NEUES_GERAET.md",
    "docs/MODULE.md",
  ]) {
    const t = gespeichert(f);
    assert.ok(t, f);
    const da = (x: string) => existsSync(path.join("..", x));
    for (const m of t.matchAll(/\]\((?!https?:|#|mailto:)([^)#\s]+)/g)) {
      if (!da(path.posix.join(path.posix.dirname(f), m[1]))) falsch.push(`${f}: ${m[1]}`);
    }
    if (/ARCHITEKTUR|ERWEITERN/.test(f)) {
      for (const m of t.matchAll(/`((?:server|web|docs|eebus-sidecar|starter|homeassistant-app)\/[\w./-]+)`/g)) {
        if (!da(m[1])) falsch.push(`${f}: ${m[1]}`);
      }
    }
  }

  assert.deepEqual(falsch, []);
});
