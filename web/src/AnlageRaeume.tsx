// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import { useCallback, useEffect, useState } from "react";
import { RaumFuehler } from "./AnlageMesswerte";
import { Aussenflaechen, HuelleUebersicht } from "./AnlageHuelle";
import { Angaben, TeilFormular, type Setze } from "./AnlageTeile";
import { grad, nf } from "./chartUtils";
import { HEIZFLAECHEN, aendere, aktiv, heizFelder, nachGeschoss, neueId, raumDazu, raumText, type Anlage, type Heizflaeche, type HeizflaechenArt, type Teil } from "./anlage/modell";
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

// Womit wird der Raum geheizt? Mehreres nebeneinander ist möglich.
function Heizflaechen({ t, setze }: { t: Teil; setze: Setze }) {
  const l = t.heizflaechen ?? [], neu = (f: (l: Heizflaeche[]) => Heizflaeche[]) => setze((a) => aendere(a, t.id, { heizflaechen: f(a.teile.find((x) => x.id === t.id)?.heizflaechen ?? []) }));
  return (<><h4 className="ui-zwischentitel">Womit wird der Raum geheizt?</h4>
    {l.map((h, i) => { const n = l.filter((x) => x.art === h.art); return <div key={h.id} className="an-heizflaeche"><div className="ui-wahlzeile"><b>{HEIZFLAECHEN[h.art].l}{n.length > 1 ? ` ${n.indexOf(h) + 1}` : ""}</b><button type="button" className="ui-btn" aria-label={`${HEIZFLAECHEN[h.art].l} ${i + 1} entfernen`} onClick={() => { if (!Object.keys(h.werte).length || window.confirm(`${HEIZFLAECHEN[h.art].l} mit allen Angaben entfernen?`)) neu((x) => x.filter((y) => y.id !== h.id)); }}>Entfernen</button></div>
      <Angaben liste={heizFelder(h)} werte={h.werte} onChange={(werte) => neu((x) => x.map((y) => (y.id === h.id ? { ...y, werte } : y)))} /></div>; })}
    <div className="ui-reihe ui-abstand"><select className="ui-auswahl" aria-label={`Heizfläche in ${t.name} hinzufügen`} value="" onChange={(e) => { const art = e.target.value as HeizflaechenArt; if (art) neu((x) => [...x, { id: neueId("hf"), art, werte: {} }]); }}><option value="">{l.length ? "Weitere hinzufügen …" : "Auswählen …"}</option>{Object.entries(HEIZFLAECHEN).map(([k, x]) => <option key={k} value={k}>{x.l}</option>)}</select></div></>);
}
// Räume nach Geschoss, jeder mit Maßen, Heizflächen, Messwerten und dem, was ihn versorgt.
export function RaumListe({ s, a, offenId, onWeg }: { s: AnlageStand; a: Anlage; offenId?: string | null; onWeg?: () => void }) {
  const da = a.teile.filter((t) => t.art === "raum"), g = nachGeschoss(da), m2 = da.reduce((n, t) => n + (typeof t.werte.flaeche === "number" ? t.werte.flaeche : 0), 0); if (!da.length) return null;
  return <><Karte titel="Räume" zusatz={`${da.length}${m2 ? `, zusammen ${nf(m2, 0)} m²` : ""}`}>{/* Eine flache Liste, damit ein Raum beim Wechsel des Geschosses aufgeklappt bleibt. */}{g.flatMap((x) => [...(g.length > 1 || x.geschoss !== "Ohne Geschoss" ? [<h4 key={`g:${x.geschoss}`} className="ui-zwischentitel">{x.geschoss}</h4>] : []), ...x.raeume.map((t) => { const v = aktiv(a).filter((y) => y.ziele.some((z) => z.zu === t.id)); return (
    <div key={t.id} id={`teil-${t.id}`}><Klappzeile key={offenId === t.id ? "auf" : "zu"} auf={offenId === t.id} ruht={t.status === "stillgelegt"} name={t.name} neben={[raumText(t), v.length ? `an ${v.map((y) => y.name).join(", ")}` : "noch an keinem Heizkreis", !t.fuehler?.length && "ohne Messwerte"].filter(Boolean).join(", ")}>
      <TeilFormular a={a} t={t} setze={s.setze} quellen={s.quellen} onWeg={onWeg} mitte={<>{t.werte.unbeheizt !== true && <><Aussenflaechen a={a} t={t} setze={s.setze} /><Heizflaechen t={t} setze={s.setze} /></>}<RaumFuehler t={t} s={s} /></>} /></Klappzeile></div>); })])}</Karte><HuelleUebersicht a={a} /></>;
}

export function RaeumeSchritt({ s, a }: { s: AnlageStand; a: Anlage }) {
  const { offen, alle } = useRaumVorschlaege(a), [name, setName] = useState(""), da = aktiv(a).filter((t) => t.art === "raum"), mitWert = offen.filter((r) => r.geraete.length > 0);
  const dazu = (l: RaumVorschlag[]) => { s.setze((x) => l.reduce((n, r) => raumDazu(n, r.name, r.geraete), x)); void merke(l.map((r) => r.name)); };
  const eigener = () => { const n = name.trim().slice(0, 60); if (!n) return; if (!da.some((t) => t.name.toLowerCase() === n.toLowerCase())) dazu([alle.find((r) => r.name.toLowerCase() === n.toLowerCase()) ?? { name: n, geraete: [], ist: null, soll: null, ventil: null }]); setName(""); };
  return (<>
    <RaumListe s={s} a={a} />
    <Karte titel={da.length ? "Weitere Räume" : "Welche Räume gibt es?"} info={<><p>Zur Wahl steht deine Raumliste und was deine Zentralen an Räumen melden, zum Beispiel Homematic oder Home Assistant. Thermostate und Fühler eines Raums kommen gleich mit und lassen sich danach ändern.</p><p>Klappe einen Raum auf, um Geschoss, Größe und Heizflächen einzutragen. Alles davon ist freiwillig.</p></>} rechts={mitWert.length > 1 && <button type="button" className="ui-btn haupt" onClick={() => dazu(mitWert)}>Alle {mitWert.length} mit Messwerten</button>}>
      {[...mitWert, ...offen.filter((r) => !r.geraete.length)].map((r) => <div key={r.name} className="an-ziel"><Haken an={false} label={r.name} onChange={() => dazu([r])} /><span className="ui-neben">{r.geraete.length ? werte(r) || "gerade kein Wert" : ""}</span></div>)}
      <div className="ui-reihe ui-abstand"><input className="ui-eingabe" style={{ flex: "1 1 180px", maxWidth: 280 }} aria-label="Anderer Raum" placeholder="Anderer Raum" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") eigener(); }} /><button type="button" className="ui-btn" disabled={!name.trim()} onClick={eigener}>Hinzufügen</button></div>
    </Karte></>);
}
