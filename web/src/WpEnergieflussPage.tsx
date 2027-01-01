// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.
// Liveansicht der Wärmepumpe. Das Bild steht in WpSchema.tsx und richtet sich nach der Anlage, hier stehen Abruf,
// Kurzfassung fürs Handy und die Listen darunter. Werte: /api/waermepumpe/flow.

import type { Raum } from "./gasheizungModell";
import { useGeraetewahl } from "./ui/geraetewahl";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { HeizungLive } from "./HeizungLive";
import { nf } from "./chartUtils";
import { bildKessel } from "./gasheizungModell";
import { HausKarte } from "./HausKarte";
import { AnsichtLink } from "./einrichtungStart";
import { Hinweisbox, Karte, Kennzahl, Kennzahlen, Seite, Umschalter, Weblinks, Werteliste } from "./ui/Bausteine";
import { bereinigt, betrieb, f, wt, type Werte, type WwAnlage } from "./WpSchema";
import { ERKLAERUNG, QUELLE, VOLL, variante, type WpBau } from "./wpBau";

interface FlowResp { ok: boolean; hatQuelle: boolean; erreichbar?: boolean; serie?: string; heishamon?: boolean; bau?: WpBau; werte?: Werte; warmwasser?: WwAnlage; raeume?: Raum[] }
const MERKER = "fluxHeizungAnsicht";
// Merken, ob die Liveansicht Wärmepumpe oder Kessel zeigt.
export const merkeHeizung = (v: "wp" | "gas"): void => { try { localStorage.setItem(MERKER, v); } catch { /* ohne Merker */ } };
export function WpEnergieflussPage() {
  const [resp, setResp] = useState<FlowResp | null>(null);
  const [fehler, setFehler] = useState(false);
  const g = useGeraetewahl("waermepumpe", { nur: (x) => x.bild === true });
  const timer = useRef<number | null>(null);
  // Heizt neben der Wärmepumpe ein Kessel oder Fernwärme, hat er seine eigene Ansicht. Die Wahl merkt sich der Browser.
  const [ansicht, setAnsicht] = useState<"wp" | "gas">(() => { try { return localStorage.getItem(MERKER) === "gas" ? "gas" : "wp"; } catch { return "wp"; } });
  const zweiter = bildKessel(resp?.warmwasser?.kessel ?? []), beides = resp?.hatQuelle === true && !!zweiter, zeigeGas = ansicht === "gas" && (beides || !resp);
  const umschalter = <>{!zeigeGas && g.wahl}{beides && <Umschalter label="Ansicht" optionen={[{ v: "wp", l: "Wärmepumpe" }, { v: "gas", l: zweiter!.label }]} wert={ansicht} onChange={(v) => { setAnsicht(v); try { localStorage.setItem(MERKER, v); } catch { /* ohne Merker */ } }} />}</>;

  const laden = () => {
    fetch(`api/waermepumpe/flow?${g.frage.slice(1)}`).then((r) => r.json()).then((j: FlowResp) => { setResp(j); setFehler(false); })
      .catch(() => setFehler(true));
  };
  useEffect(() => {
    laden();
    timer.current = window.setInterval(laden, 5000);
    return () => { if (timer.current) window.clearInterval(timer.current); };
  }, [g.frage]);
  // Ohne Angaben aus der Anlage gilt ein Monoblock im Freien.
  const bau: WpBau = resp?.bau ?? { ...VOLL, solar: false, heizstab: false, tank: false, tauscher: [] }, art = variante(bau), ww = resp?.warmwasser ?? null, heisha = resp?.heishamon !== false;
  const raeume = resp?.raeume ?? [], ohneQuelle = resp?.ok === true && !resp.hatQuelle, w: Werte | null = resp?.werte ? bereinigt(resp.werte) : null;
  const erreichbar = resp?.erreichbar !== false, { modus, thermW, elektrW, cop, kuehlen, solarAktiv: solarLaeuft, stabAktiv } = betrieb(w, erreichbar), mitStab = bau.heizstab, mitSolar = bau.solar, solarAktiv = mitSolar && solarLaeuft, heizstabAktiv = mitStab && stabAktiv, kessel = ww?.kessel?.[0] ?? null, geraet = heisha ? "HeishaMon" : "Die Wärmepumpe";
  const nt = (v: number | null | undefined, e: string, d = 1) => (v == null ? "–" : `${f(v, d)} ${e}`);
  const zeile = (k: string, v: string, hinweis?: string): [string, ReactNode] => [k, <>{v}{hinweis && <span className="ui-neben"> {hinweis}</span>}</>];
  const tau = w?.zeitkonstanteH ?? null;

  if (ohneQuelle || zeigeGas) return <HeizungLive aktionen={umschalter} />;
  return (
    <Seite titel="Wärmepumpe live" aktionen={umschalter} info={<>
      <p>Das Bild zeigt, wie die Wärmepumpe gerade arbeitet: links der Kältekreis, rechts das Haus mit Heizung{bau.tank && " und Warmwasser"}. {ERKLAERUNG[art]}</p>
      <p>Gezeichnet wird, was unter <a href="#/anlage">Gebäude & Anlagen</a> steht: Bauart, Wärmequelle, Speicher mit Wärmetauschern, Heizstab, Solarthermie, Puffer, Heizflächen und Räume. Neue Werte kommen alle fünf Sekunden.</p>
      <AnsichtLink />
    </>}>
      {!erreichbar && <Hinweisbox art="fehler">{geraet} liefert gerade keine Daten. Zu sehen ist der letzte bekannte Stand.</Hinweisbox>}
      {fehler && !resp && <Hinweisbox art="fehler">Die Werte konnten nicht geladen werden.</Hinweisbox>}
      <Kennzahlen>
        <Kennzahl label="Betrieb" wert={w ? modus : "–"} neben={w?.kompressorHz ? `Verdichter ${f(w.kompressorHz, 0)} Hz` : undefined} />
        <Kennzahl label="COP jetzt" wert={cop != null ? nf(cop, 1) : "–"} />
        <Kennzahl label={kuehlen ? "Kälte" : "Wärme"} wert={f(thermW, 0)} einheit="W" />
        <Kennzahl label="Strom" wert={f(elektrW, 0)} einheit="W" neben={!w || elektrW == null ? undefined : w.elektrischW != null ? "gemessen" : "von HeishaMon geschätzt"} />
      </Kennzahlen>
      <HausKarte w={w} bau={bau} ww={ww} raeume={raeume} erreichbar={erreichbar} />
      <div className="ui-spalten">
        <Karte titel="Heizkreis" info={<p>Vorlauf ist das Wasser zum Haus, Rücklauf das zurückkommende. Aus dem Unterschied (Spreizung) und dem Durchfluss ergibt sich die abgegebene Leistung.</p>}>
          <Werteliste zeilen={[zeile("Vorlauf", nt(w?.vorlauf, "°C"), w?.vorlaufZiel != null ? `Ziel ${f(w.vorlaufZiel)}` : undefined), zeile("Rücklauf", nt(w?.ruecklauf, "°C")), zeile("Spreizung", nt(w?.spreizung, "K")), zeile("Durchfluss", nt(w?.durchfluss, "l/min")), w?.pumpeW != null && zeile("Umwälzpumpe", wt(w.pumpeW)), zeile("Heizleistung", wt(w?.heizThermW)), w?.wasserdruck != null && zeile("Wasserdruck", nt(w.wasserdruck, "bar"))]} />
        </Karte>
        <Karte titel="Warmwasser" info={<p>Hier stehen die Geräte, die als Warmwassererzeuger eingetragen sind. Die gespeicherte Wärme wird wie auf der Seite Warmwasser berechnet.</p>}>
          <Werteliste zeilen={[w?.wwObenC != null && zeile(w.wwUntenC != null ? "Speicher oben" : "Speicher", nt(w.wwObenC, "°C")), w?.wwUntenC != null && zeile("Speicher unten", nt(w.wwUntenC, "°C")), w?.wwIst != null && zeile("Fühler der Wärmepumpe", nt(w.wwIst, "°C"), w.wwZiel != null ? `Ziel ${f(w.wwZiel, 0)}` : undefined), w?.wwSpeicherKwh != null && zeile("Gespeicherte Wärme", nt(w.wwSpeicherKwh, "kWh")), mitStab && zeile("Heizstab", heizstabAktiv ? wt(w?.heizstabW) : "aus"), mitSolar && zeile("Solarthermie, Pumpe", solarAktiv ? wt(w?.solarThermPumpeW) : "aus"), ...(ww?.erzeuger ?? []).filter((e) => !["heizstab", "solar"].includes(e.art)).map((e) => zeile(e.label, e.an ? "läuft" : "aus"))]} />
        </Karte>
        {kessel && <Karte titel="Weitere Wärmeerzeuger"><Werteliste zeilen={ww!.kessel!.map((k) => zeile(k.label, k.kw == null ? "–" : k.kw > 0 ? `${nf(k.kw, 1)} kW` : "aus", [k.heizung && "Heizung", k.warmwasser && "Warmwasser"].filter(Boolean).join(" und ")))} />{ww!.kessel!.filter((k) => !k.extra).length > 1 && <p className="ui-neben">Das Schema zeigt davon den ersten.</p>}<p className="ui-neben">Kosten und Vergleich stehen in der <a href="#/waermebilanz">Wärmebilanz</a>.</p></Karte>}
        <Karte titel="Kältekreis" info={<p>Der Verdichter bringt das Kältemittel auf hohen Druck und hohe Temperatur (Heißgas). Am Wärmetauscher gibt es die Wärme an das Heizwasser ab, am Verdampfer nimmt es neue auf, aus {QUELLE[bau.quelle ?? "luft"] === "Außenluft" ? "der Außenluft" : bau.quelle === "abluft" ? "der Abluft" : "der Wärmequelle"}. „–“ bedeutet, dass die Wärmepumpe keinen Wert liefert.</p>}>
          <Werteliste zeilen={[zeile("Außentemperatur", nt(w?.aussen, "°C")), zeile("Verdichter", w?.kompressorHz == null && w ? (w.kompressorAn ? "läuft" : "aus") : nt(w?.kompressorHz, w?.kompressorEinheit ?? "Hz", 0), w?.kompressorStrom != null ? `${f(w.kompressorStrom)} A` : undefined), art !== "erde" && (heisha || w?.luefterRpm != null) && zeile("Lüfter", nt(w?.luefterRpm, "U/min", 0), w?.luefter2Rpm ? `zweiter ${f(w.luefter2Rpm, 0)}` : undefined), (heisha || w?.hochdruck != null) && zeile("Hochdruck", nt(w?.hochdruck, "kgf/cm²")), (heisha || w?.niederdruck != null) && zeile("Niederdruck", nt(w?.niederdruck, "kgf/cm²")), (heisha || w?.heissgas != null) && zeile("Heißgas", nt(w?.heissgas, "°C")), (heisha || w?.hexAustritt != null) && zeile("Wärmetauscher, Austritt", nt(w?.hexAustritt, "°C")), (heisha || w?.verdampferAus != null) && zeile("Verdampfer, Austritt", nt(w?.verdampferAus, "°C")), (heisha || w?.aussenrohr != null) && zeile("Außenrohr", nt(w?.aussenrohr, "°C")), w?.innenrohr != null && zeile("Innenrohr", nt(w.innenrohr, "°C")), w?.bypass != null && zeile("Bypass, Austritt", nt(w.bypass, "°C")), w?.soleEin != null && zeile("Sole vom Erdreich", nt(w.soleEin, "°C")), w?.soleAus != null && zeile("Sole zum Erdreich", nt(w.soleAus, "°C")), w?.ipm != null && zeile("Leistungselektronik", nt(w.ipm, "°C"))]} />
        </Karte>
        <Karte titel="Gebäude" info={<p>Grundlage sind deine Angaben unter <a href="#/anlage">Gebäude & Anlagen</a> und die gemessene Heizwärme, wie auf der Seite <a href="#/heizlast">Heizlast</a>. Wie die Werte entstehen, steht am Ende der Seite.</p>}>
          <Werteliste zeilen={[zeile("Raumtemperatur", nt(w?.raum, "°C"), w?.raumAnzahl ? `${w.raumAnzahl} ${w.raumAus === "raeume" ? (w.raumAnzahl === 1 ? "Raum" : "Räume") : w.raumAnzahl === 1 ? "Sensor" : "Sensoren"}` : undefined), zeile("Wärmeverlust jetzt", wt(w?.verlustW), w?.verlustW != null && w.innenErsatz != null ? `ohne Raumfühler, mit ${f(w.innenErsatz, 0)} °C innen` : undefined), w?.bedarfW != null && zeile("davon Heizung", wt(w.bedarfW), w.heizgrenze != null ? `Heizgrenze ${f(w.heizgrenze)} °C` : undefined), w?.uaWperK != null && zeile("Wärmeverlust je Grad", `${f(w.uaWperK, 0)} W/K`, w.uaAus === "berechnet" ? "berechnet" : w.uaBerechnet != null ? `gemessen, berechnet ${f(w.uaBerechnet, 0)}` : "gemessen"), zeile("Sonne durch Fenster", wt(w?.solarW), w?.solarWm2 == null ? undefined : w.solarFenster ? `bei ${f(w.solarWm2, 0)} W/m²` : "Fenster nicht eingetragen"), zeile("Im Gebäude gespeichert", nt(w?.speicherKwh, "kWh", 0)), zeile("Zeitkonstante", nt(tau, "h", 0), w?.tauQuelle === "gemessen" ? "gemessen" : w?.tauQuelle ? "aus der Bauweise" : undefined)]} />
        </Karte>
      </div>
      <details className="ui-karte ui-klapp">
        <summary>So werden die Gebäudewerte geschätzt</summary>
        <div className="ui-stapel">
          <p><b>Wärmeverlust.</b> Verlust je Grad mal dem Unterschied zwischen Raum- und Außentemperatur. {w?.uaAus === "berechnet" ? "Der Verlust je Grad kommt aus der Gebäudehülle, weil noch Messwerte der Wärmepumpe fehlen." : "Der Verlust je Grad kommt aus der Heizwärme kalter Tage: So viel mehr Wärme braucht das Haus, wenn es draußen ein Grad kälter wird."} Die Seite <a href="#/heizlast">Heizlast</a> zeigt denselben Wert und vergleicht ihn mit der Rechnung aus Wänden, Fenstern und Dach.</p>
          <p><b>Heizung.</b> Einen Teil des Verlusts decken Menschen, Geräte und Sonne. Heizen muss die Wärmepumpe erst unterhalb der Heizgrenze: Verlust je Grad mal Abstand zur Heizgrenze. Das ist ein Tagesmittel, im Augenblick kann sie mehr oder weniger liefern.</p>
          <p><b>Zeitkonstante.</b> Sie beschreibt, wie schnell das Haus ohne Heizung auskühlt. Nach einer Zeitkonstante ist der Temperaturunterschied zur Außenluft auf 37 % gefallen, nach drei auf rund 5 %. {tau != null && `Bei ${f(tau, 0)} Stunden und 16 Grad Unterschied kühlt das Haus anfangs um etwa ${f(16 / tau, 1)} Grad je Stunde aus. `}{w?.tauQuelle === "gemessen" ? <>Ermittelt wird sie aus nächtlichen Pausen der Wärmepumpe ohne Sonne{w?.abkuehlSegmente != null && `, bisher ${w.abkuehlSegmente} Pausen mit zusammen ${f(w.abkuehlStunden, 0)} Stunden`}{w?.abkuehlSpanne != null && `. Die Einzelwerte liegen zwischen ${f(w.abkuehlSpanne[0], 0)} und ${f(w.abkuehlSpanne[1], 0)} Stunden (R² ${f(w.abkuehlR2, 2)})`}.</> : <>Bisher gibt es zu wenige auswertbare Pausen{w?.abkuehlHinweis ? ` (${w.abkuehlHinweis})` : ""}. {w?.tauQuelle ? "Deshalb rechnet FLUX mit der üblichen Speicherfähigkeit für Bauweise und beheizte Fläche deines Hauses." : <>Trage Bauweise und Fläche unter <a href="#/anlage">Gebäude & Anlagen</a> ein, dann rechnet FLUX mit üblichen Werten.</>}</>}</p>
          <p><b>Im Gebäude gespeichert.</b> Wärmeverlust je Grad mal Zeitkonstante ergibt, wie viel Wärme Wände, Estrich und Einrichtung je Grad aufnehmen. Mal dem Unterschied zwischen innen und außen ist das die gespeicherte Wärme.</p>
          <p><b>Sonne durch Fenster.</b> {w?.solarFenster ? <>Sonneneinstrahlung aus den Wetterdaten, umgerechnet auf die eingetragenen Fenster deines Hauses mit Richtung, g-Wert und Verschattung, für den aktuellen Sonnenstand.{(w.solarOhneRichtung ?? 0) > 0 && ` ${w.solarOhneRichtung} weitere zählen nicht mit, weil die Himmelsrichtung fehlt.`}</> : <>Dafür fehlen die Fenster mit Himmelsrichtung. Trage sie unter <a href="#/anlage">Gebäude & Anlagen</a> bei den Räumen ein.</>} Die Solarthermie ist darin nicht enthalten.</p>
        </div>
      </details>
      <Weblinks roles="heatpump" titel="Weboberfläche der Wärmepumpe" />
    </Seite>
  );
}
