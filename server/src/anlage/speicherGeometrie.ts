// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Maße des Speichers: Volumen und Höhe der Fühler. Abgefragt werden sie unter „Gebäude & Anlagen“, gerechnet wird mit
// ihnen bei der Quelle des Speichers (warmwasser.ts). Hat ein Speicher eine solche Quelle, gilt überall deren Stand. So
// zeigen beide Seiten immer dasselbe.
import * as db from "../db.js";
import { getSources } from "../poller.js";
import type { SourceConfig } from "../sources.js";
import type { Anlage, Teil } from "./modell.js";

const FELDER = [
  ["liter", "speicherLiter", 1, 10_000],
  ["fuehlerOben", "fuehlerObenPct", 0, 100],
  ["fuehlerUnten", "fuehlerUntenPct", 0, 100],
  ["bezug", "speicherBezugC", 0, 60],
] as const;

const quelleZu = (t: Teil): SourceConfig | undefined =>
  t.art === "speicher" ? getSources().find((s) => s.role === "waterTank" && t.quellen?.includes(s.id)) : undefined;

// Modell mit den Maßen, die bei den Quellen stehen.
export function mitGeometrie(a: Anlage): Anlage {
  return {
    ...a,
    teile: a.teile.map((t) => {
      const s = quelleZu(t);
      if (!s) return t;
      return {
        ...t,
        werte: {
          ...t.werte,
          ...Object.fromEntries(
            FELDER.flatMap(([k, f]) => {
              const n = s[f];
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
export function uebernimmGeometrie(a: Anlage): boolean {
  let neu = false;
  for (const t of a.teile) {
    const s = quelleZu(t);
    if (!s) continue;
    for (const [k, f, min, max] of FELDER) {
      const v = t.werte[k];
      if (v === "?") {
        if (s[f] != null) {
          delete s[f];
          neu = true;
        }
      } else if (typeof v === "number" && v >= min && v <= max && Number(s[f]) !== v) {
        s[f] = v;
        neu = true;
      }
    }
  }

  if (neu) db.saveSources(getSources());
  return neu;
}
