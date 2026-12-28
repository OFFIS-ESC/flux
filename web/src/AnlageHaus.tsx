// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Das Gebäude selbst: Standort, Bauart und Größe. Steht in der Abfrage, auf der Übersicht und im Einrichtungsassistenten.

import { useEffect, useState } from "react";
import { AufbautenKarte } from "./AnlageHuelle";
import { Angaben } from "./AnlageTeile";
import type { AnlageStand } from "./anlageStand";
import { GEBAEUDE, wertText, type Anlage } from "./anlage/modell";
import { grad } from "./chartUtils";
import { StandortBlock } from "./StandortBlock";
import { Hinweisbox, Karte, Klappzeile, type Rueckmeldung } from "./ui/Bausteine";
import { Formular, ZahlFeld } from "./ui/Formular";
import { sende } from "./wpSteuerung";

const INFO = <p>Alles hier ist freiwillig. FLUX schätzt damit, wie viel Wärme das Haus und jeder Raum braucht, zu sehen auf der Seite Heizlast.</p>;
// Sind Außenflächen erfasst, ergeben sich die Fensterflächen aus den Räumen.
const liste = (a: Anlage) => GEBAEUDE.filter((f) => f.k !== "normaussen" && !(f.k.startsWith("fenster_") && a.teile.some((t) => t.flaechen?.length)));
const Felder = ({ s, a }: { s: AnlageStand; a: Anlage }) => <Angaben liste={liste(a)} werte={a.gebaeude} onChange={(gebaeude) => s.setze((x) => ({ ...x, gebaeude }))} />;

// Außentemperatur für die Heizlast: eigener Wert oder aus Wetterdaten. Der Abruf ist hier sichtbar und lässt sich wiederholen.
interface Wetter { standort: boolean; wetter: { wert: number; von: number; bis: number; am: string | null } | null; fehler: string | null }
function AussenKarte({ s, a, melde }: { s: AnlageStand; a: Anlage; melde: (m: Rueckmeldung) => void }) {
  const [w, setW] = useState<Wetter | null>(null), [laedt, setLaedt] = useState(false), hand = typeof a.gebaeude.normaussen === "number" ? a.gebaeude.normaussen : null;
  const setze = (v: number | "") => s.setze((x) => { const { normaussen: _n, ...g } = x.gebaeude; return { ...x, gebaeude: v === "" ? g : { ...g, normaussen: v } }; });
  useEffect(() => { fetch("api/anlage/aussentemperatur").then((r) => r.json()).then((j) => { if (j.ok) setW(j); }).catch(() => {}); }, []);
  const abrufen = async () => { setLaedt(true); const r = (await sende("api/anlage/aussentemperatur", {})) as any; setLaedt(false); if (r.ok) setW({ standort: true, wetter: r.wetter, fehler: null }); melde(r.ok ? { ok: true, text: `Aus den Wetterdaten ergeben sich ${grad(r.wetter.wert)}.` } : { ok: false, text: r.error ?? "Der Abruf hat nicht geklappt." }); };
  return <Karte titel="Außentemperatur für die Heizlast" zusatz={hand != null ? `${grad(hand)}, von Hand` : w?.wetter ? `${grad(w.wetter.wert)}, aus Wetterdaten` : undefined} info={<><p>Für diese Temperatur rechnet FLUX aus, wie viel Wärme das Haus braucht. Kennst du den Normwert für deinen Ort, etwa aus der Heizlastberechnung, trage ihn ein. Er geht immer vor.</p><p>Sonst nimmt FLUX das tiefste Zweitagesmittel, das an deinem Standort in 20 Jahren zehnmal erreicht wurde. Die Tageswerte kommen von Open-Meteo, übertragen wird nur der auf ein Zehntelgrad gerundete Standort.</p></>}>
    <Formular><ZahlFeld label="Eigener Wert" einheit="°C" min={-40} max={20} hinweis="leer lassen, dann gelten die Wetterdaten" wert={hand ?? ""} onChange={setze} /></Formular>
    {w && <div className="ui-wahlzeile"><div>{w.wetter ? <>Aus Wetterdaten: <b>{grad(w.wetter.wert)}</b></> : "Aus Wetterdaten: noch nicht abgerufen"}<div className="ui-neben">{!w.standort ? "Dafür fehlt der Standort, trage ihn oben ein." : w.wetter ? `Tagesmittel von ${w.wetter.von} bis ${w.wetter.bis}${w.wetter.am ? `, abgerufen am ${new Date(w.wetter.am).toLocaleDateString("de-DE")}` : ""}` : w.fehler ? `Der letzte Abruf ist fehlgeschlagen: ${w.fehler}` : "Der Abruf dauert ein paar Sekunden."}</div></div>
      <div className="ui-reihe">{w.wetter && hand != null && <button type="button" className="ui-btn" onClick={() => setze("")}>Diesen Wert nehmen</button>}<button type="button" className="ui-btn" disabled={laedt || !w.standort} onClick={abrufen}>{laedt ? "Wird abgerufen …" : w.wetter ? "Neu abrufen" : "Abrufen"}</button></div></div>}</Karte>;
}
export const HausSchritt = ({ s, a, melde }: { s: AnlageStand; a: Anlage; melde: (m: Rueckmeldung) => void }) => <><StandortBlock melde={melde} /><Karte titel="Dein Haus" info={INFO}><Felder s={s} a={a} /></Karte><AussenKarte s={s} a={a} melde={melde} /><AufbautenKarte s={s} a={a} /></>;
export function HausUebersicht({ s, a, melde }: { s: AnlageStand; a: Anlage; melde: (m: Rueckmeldung) => void }) {
  const alle = liste(a), da = alle.filter((f) => a.gebaeude[f.k] != null && a.gebaeude[f.k] !== "?"), kurz = da.slice(0, 4).map((f) => (f.typ === "wahl" ? wertText(f, a.gebaeude[f.k]) : `${f.l} ${wertText(f, a.gebaeude[f.k])}`)).join(", ");
  return <><Karte titel="Gebäude" zusatz={`${da.length} von ${alle.length} Angaben`} info={INFO}><Klappzeile name="Dein Haus" neben={kurz || "noch keine Angaben"}><Felder s={s} a={a} /></Klappzeile></Karte><StandortBlock melde={melde} /><AussenKarte s={s} a={a} melde={melde} /><AufbautenKarte s={s} a={a} /></>;
}
// Für Seiten, die den Standort brauchen, ihn aber nicht selbst erfassen.
export function StandortFehlt({ wofuer }: { wofuer: string }) {
  const [fehlt, setFehlt] = useState(false); useEffect(() => { fetch("api/pvanlagen/standort").then((r) => r.json()).then((j) => setFehlt(j.ok !== false && !j.standort)).catch(() => {}); }, []);
  return fehlt ? <Hinweisbox>Für {wofuer} fehlt der Standort. Trage ihn unter <a href="#/anlage">Gebäude & Anlagen</a> ein.</Hinweisbox> : null;
}
