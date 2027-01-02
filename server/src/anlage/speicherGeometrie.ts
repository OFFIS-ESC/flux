// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Maße des Speichers: Volumen und Höhe der Fühler. Abgefragt werden sie unter „Gebäude & Anlagen“, gerechnet wird mit
// ihnen bei der Quelle des Speichers (warmwasser.ts). Hat ein Speicher eine solche Quelle, gilt überall deren Stand. So
// zeigen beide Seiten immer dasselbe.
import * as db from "../db.js";
import { getSources } from "../poller.js";
import type { SourceConfig } from "../quellen/sources.js";
import type { Anlage, Teil } from "../gemeinsam/anlage/modell.js";

const FELDER = [
  ["liter", "speicherLiter", 1, 10_000],
  ["fuehlerOben", "fuehlerObenPct", 0, 100],
  ["fuehlerUnten", "fuehlerUntenPct", 0, 100],
  ["bezug", "speicherBezugC", 0, 60],
] as const;

const quelleZu = (t: Teil): SourceConfig | undefined =>
  t.art === "speicher" ? getSources().find((s) => s.role === "waterTank" && t.quellen?.includes(s.id)) : undefined;

// Modell mit den Maßen, die bei den Quellen stehen.
export function mitGeometrie(anlage: Anlage): Anlage {
  return {
    ...anlage,
    teile: anlage.teile.map((teil) => {
      const quelle = quelleZu(teil);
      if (!quelle) return teil;
      return {
        ...teil,
        werte: {
          ...teil.werte,
          ...Object.fromEntries(
            FELDER.flatMap(([k, f]) => {
              const n = quelle[f];
              return n != null && Number.isFinite(Number(n)) ? [[k, Number(n)]] : [];
            }),
          ),
        },
      };
    }),
  };
}

// Geänderte Maße an die Quellen weitergeben. Eine Angabe fällt dort nur weg, wenn der Nutzer sie geleert hat („?“), nie
// weil sie im Modell noch fehlt. true, wenn sich etwas geändert hat.
export function uebernimmGeometrie(anlage: Anlage): boolean {
  let neu = false;
  for (const teil of anlage.teile) {
    const quelle = quelleZu(teil);
    if (!quelle) continue;
    for (const [schluessel, feld, min, max] of FELDER) {
      const wert = teil.werte[schluessel];
      if (wert === "?") {
        if (quelle[feld] != null) {
          delete quelle[feld];
          neu = true;
        }
      } else if (typeof wert === "number" && wert >= min && wert <= max && Number(quelle[feld]) !== wert) {
        quelle[feld] = wert;
        neu = true;
      }
    }
  }

  if (neu) db.saveSources(getSources());
  return neu;
}
