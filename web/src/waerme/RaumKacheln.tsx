// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Temperatur, Sollwert und Ventilöffnung je Raum, in den Liveansichten und im Wärmeschema gleich.

import { grad, zahlText } from "../ui/chartUtils";
import type { Raum } from "./gasheizungModell";
import { ROHR_FARBEN } from "../ui/farben";

// Kennung des Raums mit dem am weitesten geöffneten Ventil. null, wenn kein einzelner herausragt.
export const fuehrend = (l: Raum[]) => {
  const max = Math.max(0, ...l.map((r) => r.ventil ?? 0));
  const m = l.filter((r) => r.ventil === max);
  return max >= 5 && m.length === 1 ? m[0].id : null;
};

// Kacheln aller Räume.
export function RaumKacheln({
  raeume,
  farbe = ROHR_FARBEN.warm,
  fliesst,
}: {
  raeume: Raum[];
  farbe?: string;
  fliesst: boolean;
}) {
  const spitze = fuehrend(raeume);
  return (
    <div
      style={{ display: "grid", gap: 8, marginTop: 14, gridTemplateColumns: "repeat(auto-fill, minmax(138px, 1fr))" }}
    >
      {raeume.map((raum) => (
        <div
          key={raum.id}
          style={{
            border: `${raum.id === spitze ? 2 : 1}px solid ${raum.id === spitze ? "var(--c-aktiv)" : "var(--c-bedienrand)"}`,
            borderRadius: 10,
            padding: "8px 10px",
            overflow: "hidden",
          }}
        >
          <div style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {raum.name}
          </div>
          <div style={{ fontSize: "1.35em", fontWeight: 700 }}>{raum.ist != null ? grad(raum.ist) : "–"}</div>
          {(raum.soll != null || raum.ventil != null) && (
            <div className="ui-neben" style={{ display: "flex", justifyContent: "space-between" }}>
              <span>{raum.soll != null ? `Soll ${zahlText(raum.soll, 1)}` : ""}</span>
              <span>{raum.ventil != null ? `Ventil ${zahlText(raum.ventil, 0)} %` : ""}</span>
            </div>
          )}
          {raum.ventil != null && (
            <div style={{ height: 5, borderRadius: 3, background: "var(--c-keins)", marginTop: 5 }}>
              <div
                style={{
                  height: 5,
                  borderRadius: 3,
                  width: `${raum.ventil}%`,
                  background: fliesst ? farbe : ROHR_FARBEN.aus,
                  transition: "width .8s",
                }}
              />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
