// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Heizlast je Raum: Ergebnisse zur Gebäudehülle. Eingegeben wird unter „Gebäude & Anlagen“, gerechnet auf dem Server.

import { useEffect, useState } from "react";
import { grad, nf } from "./chartUtils";
import { darf } from "./rechte";
import { Hinweisbox, Karte, Kennzahl, Kennzahlen, Klappzeile, Seite, Werteliste } from "./ui/Bausteine";

interface RaumLast { id: string; name: string; m2: number | null; soll: number; wk: number | null; watt: number | null; wJeM2: number | null; anteile: Record<string, number>; fehlt: string[]; annahmen: string[] }
interface Daten { aussen: { wert: number; quelle: "hand" | "wetter" | "annahme"; von?: number; bis?: number; hinweis?: string }; gemessen: number | null; anteile: Record<string, string>; heizlast: { raeume: RaumLast[]; wk: number; watt: number; m2: number; anteile: Record<string, number>; vollstaendig: boolean; offen: number; luftwechsel: number; n50: { wert: number; angenommen: boolean }; bruecken: number } | null }

function Balken({ l }: { l: Array<[string, number]> }) {
  const max = Math.max(...l.map(([, w]) => w), 1), summe = l.reduce((n, [, w]) => n + w, 0) || 1;
  return <div className="hl-balken">{l.map(([n, w]) => <div key={n}><div className="hl-zeile"><span>{n}</span><span>{nf(w, 1)} W/K, {nf((100 * w) / summe, 0)} %</span></div><div className="hl-bahn"><span style={{ width: `${(100 * w) / max}%` }} /></div></div>)}</div>;
}
export function HeizlastPage() {
  const [d, setD] = useState<Daten | null>(null), [fehler, setFehler] = useState(false), lade = () => { setFehler(false); fetch("api/anlage/heizlast").then((r) => { if (!r.ok) throw 0; return r.json(); }).then(setD).catch(() => setFehler(true)); };
  useEffect(lade, []);
  const info = <><p>Die Heizlast ist die Wärme, die ein Raum am kältesten Tag braucht, damit er warm bleibt. FLUX schätzt sie aus Wänden, Fenstern, Dach, Boden und Lüftung.</p><p>Das ist kein Nachweis nach DIN EN 12831 und kein Energieausweis. Sonne, Personen und Geräte zählen nicht mit, ebenso wenig die Wärme zwischen beheizten Räumen.</p></>;
  const h = d?.heizlast, bearbeiten = darf("verwalten") ? <a className="ui-btn" href="#/anlage">Angaben bearbeiten</a> : undefined, sortiert = (x: Record<string, number>): Array<[string, number]> => Object.entries(x).map(([k, w]): [string, number] => [d!.anteile[k], w]).sort((a, b) => b[1] - a[1]);
  if (!d || !h) return <Seite titel="Heizlast" info={info} aktionen={bearbeiten}>{fehler ? <Hinweisbox art="fehler">Die Heizlast konnte nicht geladen werden. <button type="button" className="ui-btn" onClick={lade}>Erneut versuchen</button></Hinweisbox> : <Karte><div className="ui-leer">{!d ? "Wird berechnet …" : "Es sind noch keine Räume eingetragen."}</div></Karte>}</Seite>;
  const fertig = h.raeume.filter((r) => r.watt != null).sort((a, b) => b.wJeM2! - a.wJeM2!), offen = h.raeume.filter((r) => r.watt == null), abw = d.gemessen && h.vollstaendig ? h.wk / d.gemessen - 1 : null;
  return (
    <Seite titel="Heizlast" info={info} aktionen={bearbeiten}>
      <Kennzahlen>
        <Kennzahl label={h.vollstaendig ? "Heizlast des Hauses" : "Heizlast, Zwischenstand"} wert={fertig.length ? nf(h.watt / 1000, 1) : "–"} einheit="kW" neben={h.vollstaendig ? undefined : `${fertig.length} von ${h.raeume.length} Räumen`} />
        <Kennzahl label="je Quadratmeter" wert={h.m2 ? nf(h.watt / h.m2, 0) : "–"} einheit="W/m²" />
        <Kennzahl label="Verlust berechnet" wert={fertig.length ? nf(h.wk, 0) : "–"} einheit="W/K" />
        <Kennzahl label="Verlust gemessen" wert={d.gemessen != null ? nf(d.gemessen, 0) : "–"} einheit="W/K" neben={d.gemessen != null ? "aus Wärme und Außentemperatur" : "keine Messwerte der Wärmepumpe"} />
      </Kennzahlen>
      {offen.length > 0 && <Karte titel="Noch unvollständig" zusatz={String(offen.length)}>{offen.map((r) => <div key={r.id} className="ui-posten"><div>{r.name}<div className="ui-neben">Es fehlt: {r.fehlt.join(", ")}</div></div></div>)}</Karte>}
      {abw != null && Math.abs(abw) > 0.25 && <Hinweisbox>Berechnet und gemessen liegen {nf(Math.abs(abw) * 100, 0)} % auseinander. {abw > 0 ? "Vielleicht dämmt das Haus besser als angenommen, einzelne Räume sind kühler, oder Sonne und Geräte heizen stark mit." : "Vielleicht fehlt eine Außenfläche, oder das Haus ist undichter als angenommen."} FLUX korrigiert nichts von selbst, prüfe zuerst U-Werte und Flächen.</Hinweisbox>}
      {fertig.length > 0 && <Karte titel="Räume" zusatz={`bei ${grad(d.aussen.wert)} außen`} info={<p>Sortiert nach Heizlast je Quadratmeter. Räume weit oben brauchen die höchste Vorlauftemperatur, wenn ihre Heizfläche nicht entsprechend größer ist.</p>}>{fertig.map((r) => (
        <Klappzeile key={r.id} name={r.name} neben={`${nf(r.m2!, 0)} m², ${nf(r.soll, 0)} °C, ${nf(r.wJeM2!, 0)} W/m²${r.annahmen.length ? ", teils geschätzt" : ""}`} wert={`${nf(Math.round(r.watt! / 10) * 10, 0)} W`}><Balken l={sortiert(r.anteile)} />{r.annahmen.length > 0 && <p className="ui-neben ui-abstand">Angenommen: {r.annahmen.join(", ")}.</p>}</Klappzeile>))}</Karte>}
      {fertig.length > 0 && <div className="ui-spalten"><Karte titel="Wohin geht die Wärme?"><Balken l={sortiert(h.anteile)} /></Karte>
        <Karte titel="Womit gerechnet wird"><Werteliste zeilen={[["Außentemperatur", grad(d.aussen.wert)], ["Wirksamer Luftwechsel", `${nf(h.luftwechsel, 2)} je Stunde`], ["Luftdichtheit n50", `${nf(h.n50.wert, 1)} je Stunde${h.n50.angenommen ? ", angenommen" : ""}`], ["Zuschlag für Wärmebrücken", `${nf(h.bruecken, 2)} W/(m²K)`]]} />
          <p className="ui-neben ui-abstand">{d.aussen.quelle === "hand" ? "Die Außentemperatur hast du unter Gebäude & Anlagen eingetragen." : d.aussen.quelle === "wetter" ? <>Die Außentemperatur ist das tiefste Zweitagesmittel, das an deinem Standort von {d.aussen.von} bis {d.aussen.bis} zehnmal erreicht wurde. Der Normwert aus DIN/TS 12831-1 kann davon abweichen, kennst du ihn, trage ihn beim Haus ein. Wetterdaten: <a style={{ color: "var(--c-aktiv)" }} href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo.com</a>, CC BY 4.0.</> : `Die Außentemperatur ist nur angenommen. ${d.aussen.hinweis ?? ""}`}</p></Karte></div>}
    </Seite>
  );
}
