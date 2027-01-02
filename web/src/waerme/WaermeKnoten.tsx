// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.
// Brennstoffe in der Gesamtansicht. Bewusst ein eigener Knoten unter dem Stromdiagramm und nicht mit dessen Linien
// verbunden: Gas und Fernwärme fließen nicht durch das Stromnetz des Hauses.

import { zahlText } from "../ui/chartUtils";
import type { BrennstoffLive } from "../types";
import { Symbol } from "../ui/Bausteine";
import { dfarbe, useDesign } from "../ui/design";
import { WAERME_FARBEN } from "../ui/farben";

export function WaermeKnoten({ brennstoffe }: { brennstoffe: BrennstoffLive[] }) {
  useDesign();
  if (!brennstoffe.length) return null;
  return (
    <div className="wk-reihe">
      {brennstoffe.map((live) => {
        const aktiv = (live.kw ?? 0) > 0;
        const farbe = dfarbe(WAERME_FARBEN[live.art] ?? WAERME_FARBEN.sonstig);
        return (
          <a key={live.id} className="wk-knoten" href="#/waermebilanz" style={{ borderColor: farbe }}>
            <span
              className="wk-symbol"
              style={{
                background: aktiv ? farbe : "transparent",
                color: aktiv ? "var(--c-karte)" : farbe,
                borderColor: farbe,
              }}
            >
              <Symbol name="flamme" groesse={22} />
            </span>
            <span className="wk-text">
              <b>{live.label}</b>
              <span className="ui-neben">
                {live.kw == null ? "" : aktiv ? `läuft mit ${zahlText(live.kw, 1)} kW` : "aus"}
              </span>
            </span>
            <span className="wk-werte">
              {live.heuteMenge != null && (
                <span>
                  heute{" "}
                  <b>
                    {zahlText(live.heuteMenge, 1)} {live.einheit}
                  </b>
                  {live.einheit !== "kWh" && live.heuteKwh != null ? `, ${zahlText(live.heuteKwh, 0)} kWh` : ""}
                </span>
              )}
              {live.heuteKosten != null && <span>{zahlText(live.heuteKosten, 2)} €</span>}
              {live.vorrat != null && (
                <span>
                  Vorrat{" "}
                  <b>
                    {zahlText(live.vorrat, 0)} {live.einheit}
                  </b>
                  {live.reichweiteTage != null ? `, noch ${live.reichweiteTage} Tage` : ""}
                </span>
              )}
            </span>
          </a>
        );
      })}
    </div>
  );
}
