// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import { useCallback, useEffect, useState } from "react";
import { RaumFuehler } from "./AnlageMesswerte";
import { TeilFormular } from "./AnlageTeile";
import { grad } from "./chartUtils";
import { aktiv, raumDazu, type Anlage } from "./anlage/modell";
import type { AnlageStand } from "./anlageStand";
import { Haken } from "./ui/Formular";
import { Karte, Klappzeile } from "./ui/Bausteine";
import { sende } from "./wpSteuerung";

// Welche Räume werden beheizt oder gekühlt? Zur Wahl steht, was FLUX schon kennt: die eigene Raumliste und die Räume der
// Zentralen mit ihren Thermostaten und Fühlern.
export interface RaumVorschlag { name: string; geraete: string[]; ist: number | null; soll: number | null; ventil: number | null }
const werte = (r: RaumVorschlag) => [r.ist != null && grad(r.ist), r.soll != null && `Soll ${grad(r.soll)}`, r.ventil != null && `Ventil ${r.ventil} %`].filter(Boolean).join(", ");
export function useRaumVorschlaege(a: Anlage | null): { offen: RaumVorschlag[]; alle: RaumVorschlag[] } {
  const [alle, setAlle] = useState<RaumVorschlag[]>([]), lade = useCallback(() => { fetch("api/anlage/fuehler").then((r) => r.json()).then((j) => setAlle(j.raeume ?? [])).catch(() => {}); }, []);
  useEffect(() => { lade(); const t = setInterval(lade, 30000); return () => clearInterval(t); }, [lade]);
  const da = new Set((a ? a.teile : []).filter((t) => t.art === "raum").flatMap((t) => [t.name.toLowerCase(), ...(t.fuehler ?? [])]));
  return { alle, offen: alle.filter((r) => !da.has(r.name.toLowerCase()) && !r.geraete.some((g) => da.has(g))) };
}
// Neue Räume kommen auch in die Raumliste, aus der alle Geräte ihren Raum wählen.
async function merke(namen: string[]): Promise<void> { try { const l: string[] = await (await fetch("api/rooms")).json(), k = new Set(l.map((x) => x.trim().toLowerCase())), neu = namen.filter((n) => !k.has(n.toLowerCase())); if (Array.isArray(l) && neu.length) await sende("api/rooms", { rooms: [...l, ...neu] }); } catch { /* Die Anlage ist trotzdem gespeichert */ } }

export function RaeumeSchritt({ s, a }: { s: AnlageStand; a: Anlage }) {
  const { offen, alle } = useRaumVorschlaege(a), [name, setName] = useState(""), da = aktiv(a).filter((t) => t.art === "raum"), mitWert = offen.filter((r) => r.geraete.length > 0);
  const dazu = (l: RaumVorschlag[]) => { s.setze((x) => l.reduce((n, r) => raumDazu(n, r.name, r.geraete), x)); void merke(l.map((r) => r.name)); };
  const eigener = () => { const n = name.trim().slice(0, 60); if (!n) return; if (!da.some((t) => t.name.toLowerCase() === n.toLowerCase())) dazu([alle.find((r) => r.name.toLowerCase() === n.toLowerCase()) ?? { name: n, geraete: [], ist: null, soll: null, ventil: null }]); setName(""); };
  return (<>
    {da.length > 0 && <Karte titel="Räume deiner Anlage" zusatz={String(da.length)}>{da.map((t) => { const v = aktiv(a).filter((x) => x.ziele.some((z) => z.zu === t.id)); return (
      <Klappzeile key={t.id} name={t.name} neben={[v.length ? `an ${v.map((x) => x.name).join(", ")}` : "noch an keinem Heizkreis", t.fuehler?.length ? `${t.fuehler.length} ${t.fuehler.length === 1 ? "Gerät" : "Geräte"} mit Messwerten` : "ohne Messwerte"].join(", ")}><RaumFuehler t={t} s={s} /><TeilFormular a={a} t={t} setze={s.setze} quellen={s.quellen} /></Klappzeile>); })}</Karte>}
    <Karte titel={da.length ? "Weitere Räume" : "Welche Räume werden beheizt?"} info={<p>Zur Wahl steht deine Raumliste und was deine Zentralen an Räumen melden, zum Beispiel Homematic oder Home Assistant. Kreuze nur an, was geheizt oder gekühlt wird. Thermostate und Fühler eines Raums kommen gleich mit und lassen sich danach ändern.</p>} rechts={mitWert.length > 1 && <button type="button" className="ui-btn haupt" onClick={() => dazu(mitWert)}>Alle {mitWert.length} mit Messwerten</button>}>
      {[...mitWert, ...offen.filter((r) => !r.geraete.length)].map((r) => <div key={r.name} className="an-ziel"><Haken an={false} label={r.name} onChange={() => dazu([r])} /><span className="ui-neben">{r.geraete.length ? werte(r) || "gerade kein Wert" : ""}</span></div>)}
      <div className="ui-reihe ui-abstand"><input className="ui-eingabe" style={{ flex: "1 1 180px", maxWidth: 280 }} aria-label="Anderer Raum" placeholder="Anderer Raum" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") eigener(); }} /><button type="button" className="ui-btn" disabled={!name.trim()} onClick={eigener}>Hinzufügen</button></div>
    </Karte></>);
}
