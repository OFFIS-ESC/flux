// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.
// Brennstoffe in der Gesamtansicht. Bewusst ein eigener Knoten unter dem Stromdiagramm und nicht mit dessen Linien
// verbunden: Gas und Fernwärme fließen nicht durch das Stromnetz des Hauses.

import { nf } from "./chartUtils";
import type { BrennstoffLive } from "./types";
import { Symbol } from "./ui/Bausteine";
import { dfarbe, useDesign } from "./ui/design";
import { WAERME_FARBEN } from "./ui/farben";

export function WaermeKnoten({ l }: { l: BrennstoffLive[] }) {
  useDesign();
  if (!l.length) return null;
  return (
    <div className="wk-reihe">
      {l.map((b) => {
        const an = (b.kw ?? 0) > 0;
        const f = dfarbe(WAERME_FARBEN[b.art] ?? WAERME_FARBEN.sonstig);
        return (
          <a key={b.id} className="wk-knoten" href="#/waermebilanz" style={{ borderColor: f }}>
            <span
              className="wk-symbol"
              style={{ background: an ? f : "transparent", color: an ? "var(--c-karte)" : f, borderColor: f }}
            >
              <Symbol name="flamme" groesse={22} />
            </span>
            <span className="wk-text">
              <b>{b.label}</b>
              <span className="ui-neben">{b.kw == null ? "" : an ? `läuft mit ${nf(b.kw, 1)} kW` : "aus"}</span>
            </span>
            <span className="wk-werte">
              {b.heuteMenge != null && (
                <span>
                  heute{" "}
                  <b>
                    {nf(b.heuteMenge, 1)} {b.einheit}
                  </b>
                  {b.einheit !== "kWh" && b.heuteKwh != null ? `, ${nf(b.heuteKwh, 0)} kWh` : ""}
                </span>
              )}
              {b.heuteKosten != null && <span>{nf(b.heuteKosten, 2)} €</span>}
              {b.vorrat != null && (
                <span>
                  Vorrat{" "}
                  <b>
                    {nf(b.vorrat, 0)} {b.einheit}
                  </b>
                  {b.reichweiteTage != null ? `, noch ${b.reichweiteTage} Tage` : ""}
                </span>
              )}
            </span>
          </a>
        );
      })}
    </div>
  );
}
