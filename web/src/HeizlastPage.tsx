// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Heizlast je Raum: Ergebnisse zur Gebäudehülle. Eingegeben wird unter „Gebäude & Anlagen“, gerechnet auf dem Server.

import { useEffect, useState } from "react";
import { grad, nf } from "./chartUtils";
import { darf } from "./rechte";
import { Hinweisbox, Karte, Kennzahl, Kennzahlen, Klappzeile, Seite, Werteliste } from "./ui/Bausteine";

interface RaumLast { id: string; name: string; m2: number | null; soll: number; wk: number | null; watt: number | null; wJeM2: number | null; anteile: Record<string, number>; fehlt: string[]; annahmen: string[] }
interface RaumFlaeche { id: string; name: string; watt: number; vorlauf: number | null; oberflaeche: number | null; zuWarm: boolean; spreizung: number | null; literH: number | null; schleifen: number; jeSchleife: number | null; hinweise: string[] }
interface Flaechen { raeume: RaumFlaeche[]; vorlauf: number | null; bestimmt: string | null; ohne: string[]; literH: number; punkte: Array<{ aussen: number; berechnet: number | null; haus: number | null; gemessen: number | null; kurve: number | null; heizung: number | null }> }
interface Vorlauf { vorlauf: number; spreizung: number; abweichung: number | null; tage: number }
interface KalteTage { tage: string[]; aussen: number | null; raeume: Array<{ id: string; name: string; soll: number; mittel: number; kaeltester: number; tage: number }>; ohne: string[]; spanne: number | null; mittel: number | null }
interface Daten { flaechen?: Flaechen; vorlauf?: Vorlauf | null; aussen: { wert: number; quelle: "hand" | "wetter" | "annahme"; von?: number; bis?: number; hinweis?: string }; gemessen: number | null; anteile: Record<string, string>; heizlast: { raeume: RaumLast[]; wk: number; watt: number; m2: number; anteile: Record<string, number>; vollstaendig: boolean; offen: number; luftwechsel: number; n50: { wert: number; angenommen: boolean }; bruecken: number } | null }

function Balken({ l }: { l: Array<[string, number]> }) {
  const max = Math.max(...l.map(([, w]) => w), 1), summe = l.reduce((n, [, w]) => n + w, 0) || 1;
  return <div className="hl-balken">{l.map(([n, w]) => <div key={n}><div className="hl-zeile"><span>{n}</span><span>{nf(w, 1)} W/K, {nf((100 * w) / summe, 0)} %</span></div><div className="hl-bahn"><span style={{ width: `${(100 * w) / max}%` }} /></div></div>)}</div>;
}
const g0 = (v: number | null) => (v == null ? "–" : `${nf(v, 0)} °C`);
function Heizflaechen({ f, aussen, alle, v }: { f: Flaechen; aussen: number; alle: boolean; v?: Vorlauf | null }) {
  if (!f.raeume.length) return <Karte titel="Reichen die Heizflächen?"><div className="ui-leer">Trage bei den Räumen die Heizflächen ein, zum Beispiel belegte Fläche und Verlegeabstand der Fußbodenheizung.</div></Karte>;
  const mitHaus = f.punkte.some((p) => p.haus != null), mitMessung = f.punkte.some((p) => p.gemessen != null), echt = f.punkte.some((p) => p.heizung != null), ist = (p: Flaechen["punkte"][number]) => (echt ? p.heizung : p.kurve), mitKurve = f.punkte.some((p) => ist(p) != null), kalt = f.punkte[0], hat = ist(kalt), was = echt ? "deine Heizung" : "deine Heizkurve";
  return <div className="ui-spalten"><Karte titel="Reichen die Heizflächen?" zusatz={`bei ${grad(aussen)} außen`} info={<><p>Zu jedem Raum steht die Vorlauftemperatur, mit der seine Heizfläche die Heizlast gerade deckt. Der Raum mit dem höchsten Wert bestimmt den Vorlauf für alle.</p><p>Der Durchfluss gilt für diesen gemeinsamen Vorlauf. Räume mit Reserve brauchen weniger Wasser. Damit lassen sich die Durchflussregler am Verteiler abgleichen.</p></>}>
      {f.raeume.map((r, i) => <Klappzeile key={r.id} name={r.name} neben={[i === 0 && f.raeume.length > 1 && "bestimmt den Vorlauf", r.jeSchleife != null ? `${nf(r.jeSchleife, 1)} l/min${r.schleifen > 1 ? " je Schleife" : ""}` : r.literH != null && `${nf(r.literH, 0)} l/h`, r.zuWarm && "Boden würde zu warm"].filter(Boolean).join(", ")} wert={r.vorlauf == null ? "reicht nicht" : g0(r.vorlauf)}>
        <Werteliste zeilen={[["Nötige Leistung der Heizfläche", `${nf(Math.round(r.watt / 10) * 10, 0)} W`], r.oberflaeche != null && ["Oberfläche des Bodens", g0(r.oberflaeche)], r.spreizung != null && ["Spreizung", `${nf(r.spreizung, 1)} K`], r.literH != null && ["Durchfluss", `${nf(r.literH, 0)} l/h`]]} />
        {r.zuWarm && <p className="ui-neben ui-abstand">Der Boden müsste wärmer werden als {r.oberflaeche! > 33 ? "zulässig" : "in Wohnräumen üblich (29 °C)"}. Die Fläche allein reicht am kältesten Tag nicht.</p>}{r.hinweise.length > 0 && <p className="ui-neben ui-abstand">{r.hinweise.join(". ")}.</p>}</Klappzeile>)}
      {f.ohne.length > 0 && <p className="ui-neben ui-abstand">Ohne auswertbare Heizfläche: {f.ohne.join(", ")}.</p>}</Karte>
    <Karte titel="Vorlauftemperatur" info={<><p><b>Jeder Raum</b> für sich: Vorlauf, den der anspruchsvollste Raum braucht, wenn ihm die anderen nicht helfen.</p><p><b>Ganzes Haus</b>: Vorlauf, bei dem alle Heizflächen zusammen die Heizlast decken. Das passt besser, wenn sich die Wärme verteilt, etwa durch eine Lüftungsanlage und offene Türen.</p><p><b>Nach Messung</b>: wie „ganzes Haus“, aber mit dem gemessenen Verlustwert. Gerechnet ist mit 5 K Spreizung.</p>{echt && <p><b>Deine Heizung</b>: was die Wärmepumpe wirklich liefert, umgerechnet auf 5 K Spreizung. Bei kleinerer Spreizung ist das Wasser im Mittel wärmer, der umgerechnete Wert liegt dann über dem gemessenen Vorlauf.</p>}</>}>
      <div className="ui-tabrahmen"><table className="ui-tab"><thead><tr><th scope="col">außen</th><th scope="col">jeder Raum</th>{mitHaus && <th scope="col">ganzes Haus</th>}{mitMessung && <th scope="col">nach Messung</th>}{mitKurve && <th scope="col">{was}</th>}</tr></thead><tbody>{f.punkte.map((p) => <tr key={p.aussen}><th scope="row">{grad(p.aussen)}</th><td>{g0(p.berechnet)}</td>{mitHaus && <td>{g0(p.haus)}</td>}{mitMessung && <td>{g0(p.gemessen)}</td>}{mitKurve && <td>{g0(ist(p))}</td>}</tr>)}</tbody></table></div>
      {!alle && <p className="ui-neben ui-abstand">Es fehlen noch Räume oder Heizflächen. Der Bedarf kann höher liegen.</p>}
      {echt && v && <p className="ui-neben ui-abstand">Gemessen beim Heizen an {v.tage} {v.tage === 1 ? "Tag" : "Tagen"}: Vorlauf im Mittel {grad(v.vorlauf)} bei {nf(v.spreizung, 1)} K Spreizung{v.abweichung != null && (Math.abs(v.abweichung) < 0.3 ? ", nah am Sollwert" : `, ${nf(Math.abs(v.abweichung), 1)} K ${v.abweichung > 0 ? "über" : "unter"} dem Sollwert`)}.</p>}
      {alle && hat != null && kalt.berechnet != null && <p className="ui-neben ui-abstand">{hat > kalt.berechnet + 2 ? `Am kältesten Tag liegt ${was} ${nf(hat - kalt.berechnet, 0)} K über dem berechneten Bedarf. Senke die Heizkurve nur in kleinen Schritten und beobachte die Räume.` : hat < (kalt.gemessen ?? kalt.haus ?? kalt.berechnet) - 1 ? `Am kältesten Tag liegt ${was} unter dem Bedarf. Bleiben alle Räume warm, helfen Sonne, Geräte oder andere Heizungen mit, oder das Haus braucht weniger als berechnet.` : `Am kältesten Tag passt ${was} zum Bedarf.`}</p>}
      <p className="ui-neben ui-abstand">Gesamter Durchfluss am kältesten Tag: {nf(f.literH, 0)} l/h. Das ist eine Schätzung, kein hydraulischer Abgleich nach Verfahren B.</p></Karte></div>;
}
const tagKurz = (t: string) => `${Number(t.slice(8, 10))}.${Number(t.slice(5, 7))}.`;
function Gemessen({ m }: { m: KalteTage }) {
  if (!m.tage.length || !m.raeume.length) return <Karte titel="An den kältesten Tagen gemessen"><p className="ui-neben">{!m.tage.length ? "Es sind noch keine Heiztage mit Außentemperatur aufgezeichnet." : <>Für keinen Raum sind an diesen Tagen Temperaturen aufgezeichnet. Ordne den Räumen Thermostate oder Fühler zu und wähle deren Temperatur bei der <a href="#/quellen">Quelle</a> zum Aufzeichnen aus.</>}</p></Karte>;
  const kuehl = m.raeume.filter((r) => r.mittel < r.soll - 0.7), warm = m.raeume.filter((r) => r.mittel > r.soll + 1.5), namen = (l: typeof kuehl) => l.map((r) => r.name).join(", "), diff = (x: number) => `${x > 0 ? "+" : ""}${nf(x, 1)} K`;
  return <Karte titel="An den kältesten Tagen gemessen" zusatz={`im Mittel ${grad(m.aussen!)} außen`} info={<><p>Mittlere Raumtemperatur an den {m.tage.length} kältesten Tagen der letzten 180 Tage: {m.tage.map(tagKurz).join(", ")}</p><p>„Kältester Tag“ ist das niedrigste Tagesmittel des Raums in dieser Zeit. Verglichen wird mit der Raumtemperatur, für die FLUX die Heizlast rechnet, nicht mit dem Thermostat.</p></>}>
    <div className="ui-tabrahmen"><table className="ui-tab"><thead><tr><th scope="col">Raum</th><th scope="col">im Mittel</th><th scope="col">kältester Tag</th><th scope="col">zum Ziel</th></tr></thead><tbody>{m.raeume.map((r) => <tr key={r.id}><th scope="row">{r.name}</th><td>{grad(r.mittel)}</td><td>{grad(r.kaeltester)}</td><td>{diff(r.mittel - r.soll)}</td></tr>)}</tbody></table></div>
    <p className="ui-neben ui-abstand">{kuehl.length ? `Zu kühl: ${namen(kuehl)}. Hier hilft mehr Durchfluss, und wenn alle Räume zu kühl sind, ein wärmerer Vorlauf.` : "Kein Raum war zu kühl."}{warm.length > 0 && ` Deutlich wärmer als das Ziel: ${namen(warm)}. Hier kann der Durchfluss kleiner sein.`}</p>
    {m.spanne != null && <p className="ui-neben ui-abstand">{m.spanne <= 1.5 ? `Zwischen dem wärmsten und dem kühlsten Raum liegen nur ${nf(m.spanne, 1)} K. Die Wärme verteilt sich im Haus, für den Vorlauf zählt deshalb die Spalte „ganzes Haus“.` : `Zwischen dem wärmsten und dem kühlsten Raum liegen ${nf(m.spanne, 1)} K.`}</p>}
    {m.ohne.length > 0 && <p className="ui-neben ui-abstand">Ohne aufgezeichnete Temperatur: {m.ohne.join(", ")}.</p>}</Karte>;
}
export function HeizlastPage() {
  const [d, setD] = useState<Daten | null>(null), [fehler, setFehler] = useState(false), lade = () => { setFehler(false); fetch("api/anlage/heizlast").then((r) => { if (!r.ok) throw 0; return r.json(); }).then(setD).catch(() => setFehler(true)); };
  const [messung, setMessung] = useState<KalteTage | null>(null);
  useEffect(() => { lade(); fetch("api/anlage/kalte-tage").then((r) => r.json()).then((j) => setMessung(j.messung ?? null)).catch(() => {}); }, []);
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
      {fertig.length > 0 && d.flaechen && <Heizflaechen f={d.flaechen} aussen={d.aussen.wert} alle={h.vollstaendig && !d.flaechen.ohne.length} v={d.vorlauf} />}
      {messung && <Gemessen m={messung} />}
      {fertig.length > 0 && <div className="ui-spalten"><Karte titel="Wohin geht die Wärme?"><Balken l={sortiert(h.anteile)} /></Karte>
        <Karte titel="Womit gerechnet wird"><Werteliste zeilen={[["Außentemperatur", grad(d.aussen.wert)], ["Wirksamer Luftwechsel", `${nf(h.luftwechsel, 2)} je Stunde`], ["Luftdichtheit n50", `${nf(h.n50.wert, 1)} je Stunde${h.n50.angenommen ? ", angenommen" : ""}`], ["Zuschlag für Wärmebrücken", `${nf(h.bruecken, 2)} W/(m²K)`]]} />
          <p className="ui-neben ui-abstand">{d.aussen.quelle === "hand" ? "Die Außentemperatur hast du unter Gebäude & Anlagen eingetragen." : d.aussen.quelle === "wetter" ? <>Die Außentemperatur ist das tiefste Zweitagesmittel, das an deinem Standort von {d.aussen.von} bis {d.aussen.bis} zehnmal erreicht wurde. Der Normwert aus DIN/TS 12831-1 kann davon abweichen, kennst du ihn, trage ihn beim Haus ein. Wetterdaten: <a style={{ color: "var(--c-aktiv)" }} href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo.com</a>, CC BY 4.0.</> : `Die Außentemperatur ist nur angenommen. ${d.aussen.hinweis ?? ""}`}</p></Karte></div>}
    </Seite>
  );
}
