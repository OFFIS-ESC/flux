// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import { useMemo, useState } from "react";
import type { Anlage } from "./anlage/modell";
import { stromBild, waermeBild, type Bild, type Knoten } from "./anlage/schema";
import { Karte, Umschalter } from "./ui/Bausteine";
import { dfarbe, useDesign } from "./ui/design";

// Zeichnet das Bild aus anlage/schema.ts. Ein Haus bekommt hier keine eigene Behandlung.
const FARBEN: Record<string, string> = { strom: "#b98500", sonne: "#d99000", gas: "#8a6d00", fluessiggas: "#8a6d00", oel: "#7a4b2a", pellets: "#8b5a2b", holz: "#8b5a2b", kohle: "#555f66", wasserstoff: "#3b7f8c", fernwaerme: "#a8327d", brennstoff: "#8a6d00", waerme: "#d9601a", wasser: "#2f6fb5", luft: "#2a8a86", daten: "#6b7780" };
const kurz = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

function Kasten({ k, an, onWahl }: { k: Knoten; an: boolean; onWahl?: (id: string) => void }) {
  const wahl = k.teil && onWahl ? () => onWahl(k.teil!) : undefined, farbe = k.energie ? dfarbe(FARBEN[k.energie]) : "var(--c-bedienrand)", mitte = k.x + k.w / 2, y = k.ports ? k.y : k.y + (k.h - 48) / 2;
  return (
    <g role={wahl ? "button" : undefined} tabIndex={wahl ? 0 : undefined} aria-label={wahl ? `${k.titel} bearbeiten` : undefined} className={wahl ? "an-kasten" : undefined} onClick={wahl} onKeyDown={wahl && ((e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); wahl(); } })}>
      <title>{k.titel}</title>
      <rect x={k.x} y={k.y} width={k.w} height={k.h} rx={10} fill={an ? "var(--c-gewaehlt)" : "var(--c-karte)"} stroke={an ? "var(--c-aktiv)" : farbe} strokeWidth={an ? 2.2 : k.energie ? 2 : 1.4} strokeDasharray={k.geplant ? "6 4" : undefined} />
      <text x={mitte} y={y + (k.unter ? 21 : 29)} textAnchor="middle" fontSize={14} fontWeight={650} fill="var(--c-text)">{kurz(k.titel, 19)}</text>
      {k.unter && <text x={mitte} y={y + 37} textAnchor="middle" fontSize={12} fill="var(--c-neben)">{kurz(k.unter, 24)}</text>}
      {k.marke && <g><rect x={k.x + k.w - 50} y={k.y - 9} width={44} height={18} rx={9} fill="var(--c-karte)" stroke={dfarbe(FARBEN.daten)} strokeWidth={1.2} /><text x={k.x + k.w - 28} y={k.y + 4} textAnchor="middle" fontSize={11} fontWeight={600} fill="var(--c-text)">{k.marke}</text></g>}
      {k.ports?.map((p, i) => <g key={p.id}>
        {p.art === "fehlt" && <rect x={k.x + 5} y={k.y + 45 + i * 24} width={k.w - 10} height={22} rx={6} fill="var(--c-hinweis)" stroke="var(--c-hinweis-rand)" />}
        <circle cx={k.x} cy={k.y + 56 + i * 24} r={3.5} fill={p.art === "belegt" ? "var(--c-text)" : "var(--c-karte)"} stroke="var(--c-text)" strokeWidth={1.2} />
        <text x={k.x + 11} y={k.y + 60 + i * 24} fontSize={12} fill={p.art === "fehlt" ? "var(--c-hinweis-text)" : p.art === "frei" ? "var(--c-neben)" : "var(--c-text)"} fontWeight={p.art === "fehlt" ? 650 : 400}>{kurz(p.l, 24)}</text></g>)}
    </g>
  );
}

export function Zeichnung({ b, titel, gewaehlt, onWahl }: { b: Bild; titel: string; gewaehlt?: string | null; onWahl?: (id: string) => void }) {
  useDesign(); if (!b.knoten.length) return <div className="ui-leer">Hier ist noch nichts eingetragen.</div>;
  const farben = [...new Set(b.kanten.map((x) => x.farbe))];
  return (
    <div className="an-bild"><svg viewBox={`0 0 ${b.w} ${b.h}`} style={{ minWidth: Math.min(b.w, 780) * 0.86, maxWidth: b.w * 1.1 }} role="group" aria-label={titel}>
      <defs>{farben.map((f) => <marker key={f} id={`an-${f}`} viewBox="0 0 10 10" refX={9} refY={5} markerWidth={5.5} markerHeight={5.5} orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill={dfarbe(FARBEN[f])} /></marker>)}</defs>
      {b.spalten.map((s) => s.l && <text key={s.x} x={s.x} y={16} textAnchor="middle" fontSize={12} fill="var(--c-neben)">{s.l}</text>)}
      {b.kanten.map((x) => <path key={`${x.von}|${x.zu}|${x.port ?? ""}`} d={x.d} fill="none" stroke={dfarbe(FARBEN[x.farbe])} strokeWidth={x.farbe === "daten" ? 1.6 : 2} strokeDasharray={x.geplant ? "6 4" : x.farbe === "daten" ? "2 4" : undefined} markerEnd={`url(#an-${x.farbe})`} markerStart={x.beide ? `url(#an-${x.farbe})` : undefined} />)}
      {b.knoten.map((k) => <Kasten key={k.id} k={k} an={!!k.teil && k.teil === gewaehlt} onWahl={onWahl} />)}
    </svg></div>
  );
}

export function AnlagenSchema({ a, gewaehlt, onWahl }: { a: Anlage; gewaehlt?: string | null; onWahl?: (id: string) => void }) {
  const [v, setV] = useState<"waerme" | "strom">("waerme"), w = useMemo(() => waermeBild(a), [a]), s = useMemo(() => stromBild(a), [a]);
  const art = v === "waerme" && !w.knoten.length && s.knoten.length ? "strom" : v === "strom" && !s.knoten.length && w.knoten.length ? "waerme" : v, b = art === "waerme" ? w : s;
  return (
    <Karte titel="Schema" info={<p>Das Bild entsteht aus deinen Angaben. Gestrichelt ist, was erst geplant ist. In der Ansicht Strom sind Messdaten und Steuerbefehle gepunktet. Geräte mit der Marke § 14a oder § 9 darf der Netzbetreiber über die Steuerbox begrenzen. {onWahl ? "Tippe auf ein Gerät, um es zu bearbeiten." : ""}</p>} rechts={<Umschalter label="Ansicht" optionen={[{ v: "waerme" as const, l: "Wärme" }, { v: "strom" as const, l: "Strom" }]} wert={art} onChange={setV} />}>
      <Zeichnung b={b} titel={art === "waerme" ? "Schema der Wärmeseite" : "Schema der Stromseite"} gewaehlt={gewaehlt} onWahl={onWahl} /></Karte>
  );
}
