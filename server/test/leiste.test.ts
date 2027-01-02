// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Untere Leiste am Handy: folgt dem Menü des Nutzers.
import assert from "node:assert/strict";
import { test } from "node:test";
import { leistenBereiche } from "../../web/src/rahmen/leiste.js";

type N = { id: string; label: string; children?: N[] };
const s = (id: string): N => ({ id, label: id });
const g = (id: string, label: string, ...c: N[]): N => ({ id, label, children: c });
const zeige = (...m: N[]) => Object.fromEntries(leistenBereiche(m).map((b) => [b.label, b.blaetter.map((n) => n.id)]));

test("verschobene Seiten erscheinen im neuen Bereich, in der Reihenfolge des Menüs", () => {
  assert.deepEqual(
    zeige(
      s(""),
      g("strom", "Strom", s("stromverbrauch"), s("pvanlagen"), s("verbraucher")),
      g("waermepumpe", "Wärme", s("wp-monitoring"), s("stromerzeugung")),
      g("einstellungen", "Einstellungen", s("quellen"), s("energiekosten")),
    ),
    { Strom: ["stromverbrauch", "pvanlagen", "verbraucher"], Wärme: ["wp-monitoring", "stromerzeugung"] },
  );
});

test("Untergruppen zählen mit, ein verschachtelter Bereich bleibt eigen", () => {
  assert.deepEqual(
    zeige(
      g(
        "strom",
        "Strom",
        s("stromverbrauch"),
        g("details", "Details", s("lastprofile")),
        g("wasser", "Wasser", s("wassertarif")),
      ),
    ),
    { Strom: ["stromverbrauch", "lastprofile"], Wasser: ["wassertarif"] },
  );
});

test("umbenannte, selbst angelegte und aufgelöste Gruppen", () => {
  assert.deepEqual(zeige(g("strom", "Energie", s("verbraucher"))), { Energie: ["verbraucher"] });
  const [b] = leistenBereiche([g("strom", "Strom und Speicher", s("verbraucher"))]);
  assert.deepEqual([b.label, b.titel], ["Strom", "Strom und Speicher"]);
  assert.deepEqual(zeige(g("x1", "Auto", s("elektroauto"), s("ladeplaner"), s("wetter"))), {
    Auto: ["elektroauto", "ladeplaner", "wetter"],
  });
  assert.deepEqual(zeige(s("stromverbrauch"), s("wetter"), g("einstellungen", "Einstellungen", s("verbraucher"))), {
    Strom: ["stromverbrauch"],
  });
  assert.deepEqual(zeige(g("sicherheit", "Sicherheit", s("urlaub"))), {});
  assert.deepEqual(zeige(g("sicherheit", "Sicherheit", s("urlaub"), s("anomalie"))), {
    Sicherheit: ["urlaub", "anomalie"],
  });
});

test("Eine Gruppe im Bereich bleibt flach und wird zur Zwischenüberschrift", () => {
  const [b] = leistenBereiche([
    g(
      "waermepumpe",
      "Wärme",
      s("waermeschema"),
      s("wp-energiefluss"),
      g("wp", "Wärmepumpe", s("wp-monitoring")),
      s("waermebilanz"),
    ),
  ]);

  assert.deepEqual(
    b.blaetter.map((n) => [n.id, n.unter]),
    [
      ["waermeschema", undefined],
      ["wp-energiefluss", undefined],
      ["wp-monitoring", "Wärmepumpe"],
      ["waermebilanz", undefined],
    ],
  );
});
