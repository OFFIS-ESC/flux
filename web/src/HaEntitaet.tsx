// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Auswahl von Entitäten und Geräten aus Home Assistant für den Quellen-Editor.

import { useEffect, useId, useState } from "react";
import type { Quelle } from "./quellenModell";
import { Hinweisbox, Karte } from "./ui/Bausteine";
import { Feld } from "./ui/Formular";

export interface Entitaet { id: string; name: string; geraet: string | null; raum: string | null; wert: string; einheit: string; schaltbar: boolean }
interface Vorschlag { schluessel: string; name: string; raum: string | null; rolle: string; rolleText: string; hinweis?: string; werte: string[]; quelle: Partial<Quelle> }
interface Daten { verbunden: boolean; entitaeten: Entitaet[]; geraete: Vorschlag[] }

let cache: { am: number; p: Promise<Daten> } | null = null;
const hole = () => { if (!cache || Date.now() - cache.am > 20_000) { const p = fetch("api/homeassistant/entitaeten").then((r) => { if (!r.ok) throw 0; return r.json(); }); cache = { am: Date.now(), p }; p.catch(() => { cache = null; }); } return cache.p; };
// Gemerkte Liste der Entitäten verwerfen.
export const haNeuLaden = () => { cache = null; };
// Entitäten und Vorschläge aus Home Assistant laden. Alle Aufrufer teilen sich das Ergebnis.
export function useHa() { const [d, setD] = useState<Daten | null>(null), [fehler, setFehler] = useState(false); useEffect(() => { let ab = false; hole().then((x) => { if (!ab) setD(x); }).catch(() => { if (!ab) setFehler(true); }); return () => { ab = true; }; }, []); return { d, fehler }; }
const WERT: Record<string, string> = { on: "an", off: "aus", unavailable: "nicht verfügbar", unknown: "unbekannt" };
const zeige = (e: Entitaet) => `${WERT[e.wert] ?? e.wert} ${e.einheit}`.trim();

// `passt` stellt die Vorschläge zusammen. Eintippen lässt sich trotzdem jede Entität.
export function EntitaetFeld({ label, wert, onChange, breit, hinweis, schalter, passt }: { label: string; wert: string; breit?: boolean; hinweis?: string; schalter?: boolean; passt?: (e: Entitaet) => boolean; onChange: (v: string, e?: Entitaet) => void }) {
  const { d } = useHa(), id = useId(), l = (d?.entitaeten ?? []).filter((e) => !schalter || e.schaltbar), da = l.find((e) => e.id === wert.trim());
  const unbekannt = d?.verbunden && !!wert.trim() && /^[a-z_]+\.[a-z0-9_]+$/.test(wert.trim()) && !da;
  return (
    <Feld label={label} breit={breit} hinweis={da ? `${da.name}, zurzeit ${zeige(da)}` : unbekannt ? "Diese Entität gibt es in Home Assistant nicht." : hinweis}>
      <input className="ui-eingabe" list={id} value={wert} placeholder={schalter ? "switch.pumpe" : "sensor.…"} autoCapitalize="off" autoCorrect="off" spellCheck={false} aria-invalid={unbekannt || undefined} onChange={(e) => { const w = e.target.value; onChange(w, l.find((x) => x.id === w)); }} />
      <datalist id={id}>{(passt && l.some(passt) ? l.filter(passt) : l).map((e) => <option key={e.id} value={e.id}>{e.name} ({zeige(e)})</option>)}</datalist>
    </Feld>
  );
}

// Gerät aus Home Assistant als Quelle übernehmen.
export function HaAuswahl({ vorhanden, onWahl, onZu }: { vorhanden: Quelle[]; onWahl: (q: Partial<Quelle>) => void; onZu: () => void }) {
  const { d, fehler } = useHa(), [suche, setSuche] = useState(""), [n, setN] = useState(30), q = suche.trim().toLowerCase();
  const genutzt = new Set(vorhanden.flatMap((s) => [...((s.connection === "homeassistant" ? s.fields : s.haZusatz) ?? []).flatMap((f) => f.jsonPath.match(/[a-z_]+\.[a-z0-9_]+/g) ?? []), (s.connection === "homeassistant" && s.haSchalter) || ""]));
  const schon = (g: Vorschlag) => [...(g.quelle.fields ?? []).flatMap((f) => f.jsonPath.match(/[a-z_]+\.[a-z0-9_]+/g) ?? []), ...(g.quelle.haSchalter ? [g.quelle.haSchalter] : [])].some((x) => genutzt.has(x));
  const l = (d?.geraete ?? []).filter((g) => !q || `${g.name} ${g.raum ?? ""} ${g.rolleText} ${(g.quelle.fields ?? []).map((f) => f.jsonPath).join(" ")}`.toLowerCase().includes(q));
  return (
    <Karte titel="Geräte aus Home Assistant" rechts={<button type="button" className="ui-btn" onClick={onZu}>Schließen</button>}>
      <p className="ui-neben">FLUX schlägt Rolle und Werte vor. Nach dem Hinzufügen öffnet sich die Quelle, dort kannst du alles anpassen. Gespeichert wird erst mit „Speichern“.</p>
      {fehler && <Hinweisbox art="fehler">Die Geräte konnten nicht geladen werden.</Hinweisbox>}
      {d && !d.verbunden && <Hinweisbox art="fehler">Home Assistant ist gerade nicht verbunden. <a href="#/homeassistant">Verbindung ansehen</a></Hinweisbox>}
      {d?.verbunden && <>
        <input type="search" className="ui-eingabe" style={{ width: "100%" }} aria-label="Gerät suchen" placeholder={`${d.geraete.length} Geräte durchsuchen`} value={suche} onChange={(e) => { setSuche(e.target.value); setN(30); }} />
        {l.slice(0, n).map((g) => <div key={g.schluessel} className="ui-wahlzeile ha-zeile"><div><b>{g.name}</b><div className="ui-neben">{[g.rolleText, g.raum].filter(Boolean).join(", ")}: {g.werte.join(", ")}</div>{g.hinweis && <div className="ui-neben">{g.hinweis}</div>}</div>
          {schon(g) ? <span className="ui-neben" style={{ whiteSpace: "nowrap" }}>schon in FLUX</span> : <button type="button" className="ui-btn" onClick={() => onWahl(g.quelle)}>Hinzufügen</button>}</div>)}
        {l.length === 0 && <div className="ui-leer">Kein passendes Gerät.</div>}
        {l.length > n && <button type="button" className="ui-btn ui-abstand" onClick={() => setN(n + 50)}>Weitere anzeigen</button>}
      </>}
      {!d && !fehler && <div className="ui-leer">Geräte werden geladen …</div>}
    </Karte>
  );
}
