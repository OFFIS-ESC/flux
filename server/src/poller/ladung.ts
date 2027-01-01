// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Lädt ein Speicher über das Hausnetz, kommt der Strom aus der Sonne oder aus dem öffentlichen Netz. Der Zähler am
// Speicher unterscheidet das nicht. Für die Pfeile der Gesamtansicht teilt FLUX die Ladung hier auf.

import * as db from "../db.js";

// Anteil der Ladung aus Sonnenstrom in W. Der Sonnenstrom versorgt zuerst das Haus. Was zugleich aus dem Netz bezogen
// wird, gilt deshalb als Ladung aus dem Netz. Mehr als die Solaranlage liefert, kann es nie sein. `netz` ist beim
// Einspeisen negativ.
export const ladungAusSonne = (ladung: number, netz: number, pvAc: number): number =>
  Math.min(Math.max(0, ladung), Math.max(0, pvAc), Math.max(0, ladung - Math.max(0, netz)));

const KEY = "ladungSonneTag",
  SICHERN = 300_000;

let stand: { tag: string; alle: number; sonne: number } | null = null;
let letzter = 0;
let gesichert = 0;

// Welcher Anteil der heutigen Ladung kam aus der Sonne? Ein Anteil statt einer Menge: So stimmt er auch, wenn FLUX eine
// Zeit lang aus war.
export function sonnenanteilLadung(ladungW: number, sonneW: number, tag: string, jetzt = Date.now()): number {
  if (!stand) {
    try {
      stand = JSON.parse(db.getSettingRaw(KEY) || "null");
    } catch {
      stand = null;
    }
  }

  if (!stand || stand.tag !== tag) stand = { tag, alle: 0, sonne: 0 };
  const stunden = letzter ? (jetzt - letzter) / 3_600_000 : 0;
  letzter = jetzt;
  if (stunden > 0 && stunden < 0.5 && ladungW > 0) {
    stand.alle += ladungW * stunden;
    stand.sonne += Math.min(ladungW, sonneW) * stunden;
  }
  if (stand.alle > 0 && jetzt - gesichert > SICHERN) {
    gesichert = jetzt;
    db.setSettingRaw(KEY, JSON.stringify(stand));
  }
  return stand.alle > 0 ? stand.sonne / stand.alle : 0;
}
