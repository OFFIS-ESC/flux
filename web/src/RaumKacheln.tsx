// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Temperatur, Sollwert und Ventilöffnung je Raum, in den Liveansichten und im Wärmeschema gleich.

import { grad, nf } from "./chartUtils";
import type { Raum } from "./gasheizungModell";
import { ROHR_FARBEN } from "./ui/farben";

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
      {raeume.map((r) => (
        <div
          key={r.id}
          style={{
            border: `${r.id === spitze ? 2 : 1}px solid ${r.id === spitze ? "var(--c-aktiv)" : "var(--c-bedienrand)"}`,
            borderRadius: 10,
            padding: "8px 10px",
            overflow: "hidden",
          }}
        >
          <div style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {r.name}
          </div>
          <div style={{ fontSize: "1.35em", fontWeight: 700 }}>{r.ist != null ? grad(r.ist) : "–"}</div>
          {(r.soll != null || r.ventil != null) && (
            <div className="ui-neben" style={{ display: "flex", justifyContent: "space-between" }}>
              <span>{r.soll != null ? `Soll ${nf(r.soll, 1)}` : ""}</span>
              <span>{r.ventil != null ? `Ventil ${nf(r.ventil, 0)} %` : ""}</span>
            </div>
          )}
          {r.ventil != null && (
            <div style={{ height: 5, borderRadius: 3, background: "var(--c-keins)", marginTop: 5 }}>
              <div
                style={{
                  height: 5,
                  borderRadius: 3,
                  width: `${r.ventil}%`,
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
