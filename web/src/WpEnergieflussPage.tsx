// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import { RaumKacheln } from "./RaumKacheln";
import type { Raum } from "./gasheizungModell";
import { useGeraetewahl } from "./ui/geraetewahl";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { HeizungLive } from "./HeizungLive";
import { nf } from "./chartUtils";
import { gasKessel } from "./gasheizungModell";
import { Hinweisbox, Karte, Kennzahl, Kennzahlen, Seite, Symbol, Umschalter, Weblinks, Werteliste } from "./ui/Bausteine";
import { DEMO_RAEUME, INAKTIV, KALT, LUFT, STROM, WARM, WPF_CSS, WpSchema, bereinigt, betrieb, demoWerte, f, wasserFarben, wt, type Betrieb, type Kessel, type Werte, type WwAnlage } from "./WpSchema";
import { ERKLAERUNG, NAME, QUELLE, UEBERGABE, VOLL, variante, type Variante, type WpBau } from "./wpBau";

// Liveansicht der Wärmepumpe. Das Bild steht in WpSchema.tsx und richtet sich nach der Anlage, hier stehen Abruf,
// Kurzfassung fürs Handy, Vorführung und die Listen darunter. Werte: /api/waermepumpe/flow.

interface FlowResp { ok: boolean; hatQuelle: boolean; erreichbar?: boolean; serie?: string; heishamon?: boolean; bau?: WpBau; werte?: Werte; warmwasser?: WwAnlage; raeume?: Raum[] }
const MERKER = "fluxHeizungAnsicht";
// Was die Vorführung je Bauart zeigt, dazu jeweils ein paar Unterschiede im Haus.
const MUSTER: Record<Variante, Partial<WpBau>> = {
  mono: {}, innen: { bauform: "mono_innen" },
  split: { bauform: "split", solar: false, heizstab: false, tauscher: [{ lage: "ganz", typ: "wendel", von: "wp" }], uebergabe: "heizkoerper", raumregelung: "einzelraum" },
  hydro: { bauform: "hydrosplit", solar: false, tauscher: [{ lage: "ganz", typ: "wendel", von: "wp" }], puffer: { einbindung: "ruecklauf", liter: 50 }, raumregelung: "einzelraum" },
  erde: { quelle: "sole", bauform: "mono_innen", solar: false, tauscher: [{ lage: "ganz", typ: "wendel", von: "wp" }], puffer: { einbindung: "parallel", liter: 200 } },
};
export const merkeHeizung = (v: "wp" | "gas"): void => { try { localStorage.setItem(MERKER, v); } catch { /* ohne Merker */ } };
export function WpEnergieflussPage() {
  const [resp, setResp] = useState<FlowResp | null>(null);
  const [fehler, setFehler] = useState(false);
  const [demo, setDemo] = useState(false);
  const [tick, setTick] = useState(0), [muster, setMuster] = useState<Variante | null>(null), g = useGeraetewahl("waermepumpe", { nur: (x) => x.bild === true });
  const timer = useRef<number | null>(null);
  const demoTimer = useRef<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  // Heizt neben der Wärmepumpe ein Gaskessel, hat er seine eigene Ansicht. Die Wahl merkt sich der Browser.
  const [ansicht, setAnsicht] = useState<"wp" | "gas">(() => { try { return localStorage.getItem(MERKER) === "gas" ? "gas" : "wp"; } catch { return "wp"; } });
  const beides = resp?.hatQuelle === true && !!gasKessel(resp.warmwasser?.kessel ?? []), zeigeGas = ansicht === "gas" && (beides || !resp);
  const umschalter = <>{!zeigeGas && !demo && g.wahl}{beides && <Umschalter label="Ansicht" optionen={[{ v: "wp", l: "Wärmepumpe" }, { v: "gas", l: "Gasheizung" }]} wert={ansicht} onChange={(v) => { setAnsicht(v); setDemo(false); try { localStorage.setItem(MERKER, v); } catch { /* ohne Merker */ } }} />}</>;

  // Das ausführliche Schema braucht Platz. Auf schmalen Anzeigen steht dafür eine
  // eigene, hochkant gezeichnete Fassung.
  const rahmen = useRef<HTMLDivElement | null>(null);
  const [schmal, setSchmal] = useState(() => window.innerWidth < 1000);
  useEffect(() => { const el = rahmen.current; if (!el) return; const m = () => setSchmal(el.clientWidth < 760); m(); const ro = new ResizeObserver(m); ro.observe(el); return () => ro.disconnect(); }, [zeigeGas]);

  // Grafik als PNG herunterladen: SVG klonen, Styles einbetten, über ein Canvas
  // rastern. Fängt den aktuellen (statischen) Animationszustand ab.
  const downloadGrafik = () => {
    const svg = svgRef.current;
    if (!svg) return;
    const W = 2600, H = Math.round(W * svg.viewBox.baseVal.height / svg.viewBox.baseVal.width);
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("width", String(W));
    clone.setAttribute("height", String(H));
    const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
    style.textContent = WPF_CSS;
    clone.insertBefore(style, clone.firstChild);
    const xml = new XMLSerializer().serializeToString(clone);
    const url = URL.createObjectURL(new Blob([xml], { type: "image/svg+xml;charset=utf-8" }));
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = W; canvas.height = H;
      const ctx = canvas.getContext("2d");
      if (ctx) { ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, W, H); ctx.drawImage(img, 0, 0, W, H); }
      URL.revokeObjectURL(url);
      canvas.toBlob((blob) => {
        if (!blob) return;
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "wp-liveansicht.png";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      }, "image/png");
    };
    img.src = url;
  };

  const laden = () => {
    fetch(`api/waermepumpe/flow?${g.frage.slice(1)}`).then((r) => r.json()).then((j: FlowResp) => { setResp(j); setFehler(false); })
      .catch(() => setFehler(true));
  };
  useEffect(() => {
    laden();
    timer.current = window.setInterval(laden, 5000);
    return () => { if (timer.current) window.clearInterval(timer.current); };
  }, [g.frage]);
  useEffect(() => {
    if (demo) { demoTimer.current = window.setInterval(() => setTick((t) => t + 1), 1500); }
    return () => { if (demoTimer.current) { window.clearInterval(demoTimer.current); demoTimer.current = null; } };
  }, [demo]);

  // Die Vorführung zeigt jede Bauart und alles, was es dazu geben kann, sonst zählt die eigene Anlage.
  const eigen = resp?.bau ?? { ...VOLL, solar: false, heizstab: false, tank: false, tauscher: [] }, art = demo ? muster ?? variante(eigen) : variante(eigen);
  const bau: WpBau = demo ? { ...VOLL, ...MUSTER[art] } : eigen, ww = demo ? null : resp?.warmwasser ?? null, heisha = demo || resp?.heishamon !== false;
  const raeume = demo ? DEMO_RAEUME : resp?.raeume ?? [], ohneQuelle = resp?.ok === true && !resp.hatQuelle && !demo;
  const w: Werte | null = demo ? demoWerte(tick, art !== "erde") : resp?.werte ? bereinigt(resp.werte) : null;
  const erreichbar = demo ? true : (resp?.erreichbar !== false), b = betrieb(w, erreichbar), { modus, thermW, elektrW, cop, kuehlen } = b, mitStab = bau.heizstab, mitSolar = bau.solar, solarAktiv = bau.solar && b.solarAktiv, heizstabAktiv = bau.heizstab && b.stabAktiv, kessel = ww?.kessel?.[0] ?? null;
  const schema = <WpSchema bild={svgRef} w={w} bau={bau} ww={ww} raeume={raeume} erreichbar={erreichbar} />, kompakt = <Kompakt kessel={kessel} w={w} b={b} bau={bau} />, geraet = heisha ? "HeishaMon" : "Die Wärmepumpe";
  const nt = (v: number | null | undefined, e: string, d = 1) => (v == null ? "–" : `${f(v, d)} ${e}`);
  const zeile = (k: string, v: string, hinweis?: string): [string, ReactNode] => [k, <>{v}{hinweis && <span className="ui-neben"> {hinweis}</span>}</>];
  const tau = w?.zeitkonstanteH ?? null;

  if (ohneQuelle || zeigeGas) return <HeizungLive aktionen={umschalter} onVorfuehrung={() => setDemo(true)} />;
  return (
    <Seite titel="Wärmepumpe live" aktionen={umschalter} info={<>
      <p>Das Bild zeigt, wie die Wärmepumpe gerade arbeitet: links der Kältekreis, rechts das Haus mit Heizung{bau.tank && " und Warmwasser"}. {ERKLAERUNG[art]}</p>
      <p>Gezeichnet wird, was unter <a href="#/anlage">Anlage</a> steht: Bauart, Wärmequelle, Speicher mit Wärmetauschern, Heizstab, Solarthermie, Puffer, Heizflächen und Räume. Neue Werte kommen alle fünf Sekunden.</p>
      <p>Steht die Wärmepumpe, zeigt die Vorführung mit Beispielwerten nacheinander Heizen, Warmwasser, Abtauen und Kühlen, auf Wunsch auch für eine andere Bauart.</p>
    </>}>
      <style>{WPF_CSS}</style>
      {!erreichbar && !demo && <Hinweisbox art="fehler">{geraet} liefert gerade keine Daten. Zu sehen ist der letzte bekannte Stand.</Hinweisbox>}
      {fehler && !resp && !demo && <Hinweisbox art="fehler">Die Werte konnten nicht geladen werden.</Hinweisbox>}
      {demo && <Hinweisbox>Vorführung mit Beispielwerten, nicht deine Anlage.</Hinweisbox>}
      <Kennzahlen>
        <Kennzahl label="Betrieb" wert={w ? modus : "–"} neben={w?.kompressorHz ? `Verdichter ${f(w.kompressorHz, 0)} Hz` : undefined} />
        <Kennzahl label="COP jetzt" wert={cop != null ? nf(cop, 1) : "–"} />
        <Kennzahl label={kuehlen ? "Kälte" : "Wärme"} wert={f(thermW, 0)} einheit="W" />
        <Kennzahl label="Strom" wert={f(elektrW, 0)} einheit="W" neben={demo || !w || elektrW == null ? undefined : w.elektrischW != null ? "gemessen" : "von HeishaMon geschätzt"} />
      </Kennzahlen>
      <div ref={rahmen}>
        <Karte titel="Anlage" rechts={<>{demo && <select className="ui-auswahl" aria-label="Bauart in der Vorführung" value={art} onChange={(e) => setMuster(e.target.value as Variante)}>{(Object.keys(NAME) as Variante[]).map((v) => <option key={v} value={v}>{NAME[v]}</option>)}</select>}<button type="button" className="ui-btn" onClick={() => setDemo((d) => !d)}>{demo ? "Vorführung beenden" : "Vorführung"}</button>{!schmal && <button type="button" className="chart-download-btn" title="Als Bild herunterladen" aria-label="Als Bild herunterladen" onClick={downloadGrafik}><Symbol name="laden" groesse={17} /></button>}</>}>
          {schmal ? <>{kompakt}<details className="ui-klapp"><summary>Ausführliches Schema</summary><p className="ui-neben">Seitlich wischen, um alles zu sehen.</p><div className="ui-tabrahmen"><div style={{ width: 1100 }}>{schema}</div></div></details></> : schema}
          {raeume.length > 0 && (schmal || raeume.length > 12) && <RaumKacheln raeume={raeume} farbe={kuehlen ? KALT : WARM} fliesst={b.hausAktiv} />}
        </Karte>
      </div>
      <div className="ui-spalten">
        <Karte titel="Heizkreis" info={<p>Vorlauf ist das Wasser zum Haus, Rücklauf das zurückkommende. Aus dem Unterschied (Spreizung) und dem Durchfluss ergibt sich die abgegebene Leistung.</p>}>
          <Werteliste zeilen={[zeile("Vorlauf", nt(w?.vorlauf, "°C"), w?.vorlaufZiel != null ? `Ziel ${f(w.vorlaufZiel)}` : undefined), zeile("Rücklauf", nt(w?.ruecklauf, "°C")), zeile("Spreizung", nt(w?.spreizung, "K")), zeile("Durchfluss", nt(w?.durchfluss, "l/min")), w?.pumpeW != null && zeile("Umwälzpumpe", wt(w.pumpeW)), zeile("Heizleistung", wt(w?.heizThermW)), w?.wasserdruck != null && zeile("Wasserdruck", nt(w.wasserdruck, "bar"))]} />
        </Karte>
        <Karte titel="Warmwasser" info={<p>Hier stehen die Geräte, die als Warmwassererzeuger eingetragen sind. Die gespeicherte Wärme wird wie auf der Seite Warmwasser berechnet.</p>}>
          <Werteliste zeilen={[w?.wwObenC != null && zeile(w.wwUntenC != null ? "Speicher oben" : "Speicher", nt(w.wwObenC, "°C")), w?.wwUntenC != null && zeile("Speicher unten", nt(w.wwUntenC, "°C")), w?.wwIst != null && zeile("Fühler der Wärmepumpe", nt(w.wwIst, "°C"), w.wwZiel != null ? `Ziel ${f(w.wwZiel, 0)}` : undefined), w?.wwSpeicherKwh != null && zeile("Gespeicherte Wärme", nt(w.wwSpeicherKwh, "kWh")), mitStab && zeile("Heizstab", heizstabAktiv ? wt(w?.heizstabW) : "aus"), mitSolar && zeile("Solarthermie, Pumpe", solarAktiv ? wt(w?.solarThermPumpeW) : "aus"), ...(ww?.erzeuger ?? []).filter((e) => !["heizstab", "solar"].includes(e.art)).map((e) => zeile(e.label, e.an ? "läuft" : "aus"))]} />
        </Karte>
        {kessel && <Karte titel="Weitere Wärmeerzeuger"><Werteliste zeilen={ww!.kessel!.map((k) => zeile(k.label, k.kw == null ? "–" : k.kw > 0 ? `${nf(k.kw, 1)} kW` : "aus", [k.heizung && "Heizung", k.warmwasser && "Warmwasser"].filter(Boolean).join(" und ")))} />{ww!.kessel!.length > 1 && <p className="ui-neben">Das Schema zeigt davon den ersten.</p>}<p className="ui-neben">Kosten und Vergleich stehen in der <a href="#/waermebilanz">Wärmebilanz</a>.</p></Karte>}
        <Karte titel="Kältekreis" info={<p>Der Verdichter bringt das Kältemittel auf hohen Druck und hohe Temperatur (Heißgas). Am Wärmetauscher gibt es die Wärme an das Heizwasser ab, am Verdampfer nimmt es neue auf, aus {QUELLE[bau.quelle ?? "luft"] === "Außenluft" ? "der Außenluft" : bau.quelle === "abluft" ? "der Abluft" : "der Wärmequelle"}. „–“ bedeutet, dass die Wärmepumpe keinen Wert liefert.</p>}>
          <Werteliste zeilen={[zeile("Außentemperatur", nt(w?.aussen, "°C")), zeile("Verdichter", w?.kompressorHz == null && w ? (w.kompressorAn ? "läuft" : "aus") : nt(w?.kompressorHz, w?.kompressorEinheit ?? "Hz", 0), w?.kompressorStrom != null ? `${f(w.kompressorStrom)} A` : undefined), art !== "erde" && (heisha || w?.luefterRpm != null) && zeile("Lüfter", nt(w?.luefterRpm, "U/min", 0), w?.luefter2Rpm ? `zweiter ${f(w.luefter2Rpm, 0)}` : undefined), (heisha || w?.hochdruck != null) && zeile("Hochdruck", nt(w?.hochdruck, "kgf/cm²")), (heisha || w?.niederdruck != null) && zeile("Niederdruck", nt(w?.niederdruck, "kgf/cm²")), (heisha || w?.heissgas != null) && zeile("Heißgas", nt(w?.heissgas, "°C")), (heisha || w?.hexAustritt != null) && zeile("Wärmetauscher, Austritt", nt(w?.hexAustritt, "°C")), (heisha || w?.verdampferAus != null) && zeile("Verdampfer, Austritt", nt(w?.verdampferAus, "°C")), (heisha || w?.aussenrohr != null) && zeile("Außenrohr", nt(w?.aussenrohr, "°C")), w?.innenrohr != null && zeile("Innenrohr", nt(w.innenrohr, "°C")), w?.bypass != null && zeile("Bypass, Austritt", nt(w.bypass, "°C")), w?.soleEin != null && zeile("Sole vom Erdreich", nt(w.soleEin, "°C")), w?.soleAus != null && zeile("Sole zum Erdreich", nt(w.soleAus, "°C")), w?.ipm != null && zeile("Leistungselektronik", nt(w.ipm, "°C"))]} />
        </Karte>
        <Karte titel="Gebäude" info={<p>Die Raumtemperatur ist das Mittel der Innensensoren. Alle anderen Werte sind Schätzungen aus deinen Messdaten. Wie sie entstehen, steht am Ende der Seite.</p>}>
          <Werteliste zeilen={[zeile("Raumtemperatur", nt(w?.raum, "°C"), w?.raumAnzahl ? `${w.raumAnzahl} ${w.raumAnzahl === 1 ? "Sensor" : "Sensoren"}` : undefined), zeile("Wärmeverlust jetzt", wt(w?.verlustW)), w?.uaWperK != null && zeile("Wärmeverlust je Grad", `${f(w.uaWperK, 0)} W/K`), zeile("Heizgrenze", nt(w?.heizgrenze, "°C")), zeile("Sonne durch Fenster", wt(w?.solarW), w?.solarWm2 != null ? `bei ${f(w.solarWm2, 0)} W/m²` : undefined), zeile("Im Gebäude gespeichert", nt(w?.speicherKwh, "kWh", 0)), zeile("Zeitkonstante", nt(tau, "h", 0), demo ? undefined : w?.tauQuelle === "gemessen" ? "gemessen" : "Annahme")]} />
        </Karte>
      </div>
      <details className="ui-karte ui-klapp">
        <summary>So werden die Gebäudewerte geschätzt</summary>
        <div className="ui-stapel" style={{ maxWidth: "78ch" }}>
          <p><b>Wärmeverlust und Heizgrenze.</b> FLUX legt durch die Heizwärme der vergangenen Tage eine Ausgleichsgerade über der Außentemperatur: Q(T) = a · T + b in kWh je Tag.{w?.regA != null && w?.regB != null && ` Aktuell ist a = ${f(w.regA, 2)} und b = ${f(w.regB, 1)}.`} Über den Tag gemittelt ersetzt die Heizung genau den Wärmeverlust. Daraus folgen:</p>
          <ul className="ui-punkte">
            <li>Wärmeverlust jetzt = Q bei der aktuellen Außentemperatur, geteilt durch 24 Stunden</li>
            <li>Wärmeverlust je Grad (UA-Wert) = −a / 24 Stunden</li>
            <li>Heizgrenze = −b / a, also die Außentemperatur, ab der keine Heizwärme mehr nötig ist</li>
          </ul>
          <p><b>Zeitkonstante.</b> Sie beschreibt, wie schnell das Haus ohne Heizung auskühlt. Nach einer Zeitkonstante ist der Temperaturunterschied zur Außenluft auf 37 % gefallen, nach drei auf rund 5 %. {tau != null && `Bei ${f(tau, 0)} Stunden und 16 Grad Unterschied kühlt das Haus anfangs um etwa ${f(16 / tau, 1)} Grad je Stunde aus. `}{demo ? "In der Vorführung ist der Wert ein Beispiel." : w?.tauQuelle === "gemessen" ? <>Ermittelt wird sie aus nächtlichen Pausen der Wärmepumpe ohne Sonne{w?.abkuehlSegmente != null && `, bisher ${w.abkuehlSegmente} Pausen mit zusammen ${f(w.abkuehlStunden, 0)} Stunden`}{w?.abkuehlSpanne != null && `. Die Einzelwerte liegen zwischen ${f(w.abkuehlSpanne[0], 0)} und ${f(w.abkuehlSpanne[1], 0)} Stunden (R² ${f(w.abkuehlR2, 2)})`}.</> : `Bisher gibt es zu wenige auswertbare Pausen${w?.abkuehlHinweis ? ` (${w.abkuehlHinweis})` : ""}. Deshalb gilt der Richtwert von 48 Stunden für massive Häuser.`}</p>
          <p><b>Im Gebäude gespeichert.</b> Wärmeverlust je Grad mal Zeitkonstante ergibt, wie viel Wärme Wände, Estrich und Einrichtung je Grad aufnehmen. Mal dem Unterschied zwischen innen und außen ist das die gespeicherte Wärme.</p>
          <p><b>Sonne durch Fenster.</b> Aktuelle Sonneneinstrahlung mal einer angenommenen wirksamen Fensterfläche von 5 m². Die Solarthermie ist darin nicht enthalten.</p>
        </div>
      </details>
      <Weblinks roles="heatpump" titel="Weboberfläche der Wärmepumpe" />
    </Seite>
  );
}

// Hochkant gezeichnete Kurzfassung für schmale Anzeigen: Luft und Strom oben,
// Wärmepumpe in der Mitte, Heizung oder Warmwasser unten.
function Kompakt({ kessel, w, b, bau }: { kessel: Kessel | null; w: Werte | null; b: Betrieb; bau: WpBau }) {
  const { modus, cop, thermW, elektrW, quelleW, umkehr, hausAktiv: heizAktiv, wwAktiv, kompAn, dauer, fliesst } = b, c = wasserFarben(umkehr), fluss: CSSProperties = fliesst && dauer > 0 ? { animation: `wpf-flow ${dauer}s linear infinite` } : {};
  const solarAktiv = bau.solar && b.solarAktiv, heizstabAktiv = bau.heizstab && b.stabAktiv, luftW = quelleW ?? 0, erde = variante(bau) === "erde", fanAn = erde ? kompAn : !w?.abtauen && (kompAn || (w?.luefterRpm ?? 0) > 0), tank = bau.tank, hb = tank ? 172 : 356, hm = tank ? 88 : 180;
  const kAn = (kessel?.kw ?? 0) > 0, an = heizAktiv || wwAktiv, T = "var(--c-text)", N = "var(--c-neben)";
  const rohr = (d: string, farbe: string, ov: string | null) => <><path d={d} className="wpf-pipe" stroke={farbe} strokeWidth={9} />{ov && <path d={d} className="wpf-flow" stroke={ov} strokeWidth={4} style={fluss} />}</>;
  const pfeil = (x: number, farbe: string, aktiv: boolean, auf = false) => <path d={auf ? `M${x},94 V76 m-7,8 l7,-9 l7,9` : `M${x},72 V92 m-7,-8 l7,9 l7,-9`} fill="none" stroke={aktiv ? farbe : INAKTIV} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />;
  const kasten = (x: number, y: number, b: number, h: number, rand: string) => <rect x={x} y={y} width={b} height={h} rx={12} fill="var(--c-karte)" stroke={rand} strokeWidth={1.8} />;
  const text = (x: number, y: number, s: string, gross = 14, fett = false, farbe = T, anker: "middle" | "start" | "end" = "middle") => <text x={x} y={y} fontSize={gross} fontWeight={fett ? 700 : 400} fill={farbe} textAnchor={anker}>{s}</text>;
  const vlHeiz = "M110,190 V296", rlHeiz = "M150,296 V282 H250 V190", vlWw = "M110,190 V282 H214 V296", rlWw = "M250,296 V190";
  return (
    <svg viewBox={`0 0 360 ${kessel ? 496 : 412}`} className="wpf-kompakt" role="img" aria-label={`Wärmepumpe: ${modus}, Wärme ${wt(thermW)}, Strom ${wt(elektrW)}`} fontFamily="'Inter Variable', Helvetica, Arial, sans-serif">
      {kasten(2, 2, 172, 66, fanAn ? LUFT : "var(--c-bedienrand)")}{text(88, 21, QUELLE[bau.quelle ?? "luft"], 13, false, N)}{text(88, 41, erde && w?.soleEin != null ? `${f(w.soleEin)} °C` : erde ? (kompAn ? "läuft" : "aus") : `${f(w?.aussen)} °C`, 17, true)}{text(88, 59, fanAn && luftW > 0 ? wt(luftW) : " ", 13, false, N)}
      {kasten(186, 2, 172, 66, kompAn ? STROM : "var(--c-bedienrand)")}{text(272, 21, "Strom", 13, false, N)}{text(272, 41, wt(elektrW), 17, true)}{text(272, 59, w?.kompressorStrom ? `${f(w.kompressorStrom)} A` : " ", 13, false, N)}
      {pfeil(88, LUFT, fanAn && luftW > 0, umkehr)}{pfeil(272, STROM, kompAn)}
      {rohr(vlHeiz, INAKTIV, null)}{rohr(rlHeiz, INAKTIV, null)}{tank && rohr(vlWw, INAKTIV, null)}{rohr(rlWw, INAKTIV, null)}
      {an && rohr(wwAktiv ? rlWw : rlHeiz, c.rl, c.rlOv)}{an && rohr(wwAktiv ? vlWw : vlHeiz, c.vl, c.vlOv)}
      {kasten(24, 100, 312, 88, kompAn ? "var(--c-aktiv)" : "var(--c-bedienrand)")}{text(40, 124, "Wärmepumpe", 13, false, N, "start")}{text(40, 149, modus, 21, true, T, "start")}{text(40, 173, kompAn ? w?.kompressorHz != null ? `Verdichter ${f(w.kompressorHz, 0)} ${w.kompressorEinheit ?? "Hz"}` : "Verdichter läuft" : "Verdichter aus", 13, false, N, "start")}
      {text(320, 124, "COP", 13, false, N, "end")}{text(320, 153, cop != null ? nf(cop, 1) : "–", 27, true, "var(--c-gut)", "end")}
      {text(121, 211, "Vorlauf", 13, false, N, "start")}{text(121, 229, `${f(w?.vorlauf)} °C`, 15, true, T, "start")}
      {text(239, 211, "Rücklauf", 13, false, N, "end")}{text(239, 229, `${f(w?.ruecklauf)} °C`, 15, true, T, "end")}
      {w?.durchfluss != null && text(180, 258, `${f(w.durchfluss)} l/min`, 13, false, N)}
      {kasten(2, 300, hb, 108, heizAktiv ? c.vl : "var(--c-bedienrand)")}{text(hm, 321, tank ? "Heizung" : UEBERGABE[bau.uebergabe ?? ""] ?? "Heizung", 13, false, N)}{text(hm, 345, heizAktiv ? wt(thermW) : "aus", 19, true)}{text(hm, 370, `Raum ${f(w?.raum)} °C`, 14)}{text(hm, 392, w?.vorlaufZiel != null ? `Vorlaufziel ${f(w.vorlaufZiel, 0)} °C` : " ", 13, false, N)}
      {tank && <>{kasten(186, 300, 172, 108, wwAktiv ? c.vl : "var(--c-bedienrand)")}{text(272, 321, "Warmwasser", 13, false, N)}{text(272, 345, wwAktiv ? wt(thermW) : `${f(w?.wwObenC ?? w?.wwIst)} °C`, 19, true)}{text(272, 370, wwAktiv ? `${w?.wwUntenC != null ? "oben " : ""}${f(w?.wwObenC ?? w?.wwIst)} °C` : w?.wwUntenC != null ? `unten ${f(w.wwUntenC)} °C` : " ", 14)}{text(272, 392, heizstabAktiv ? `Heizstab ${wt(w?.heizstabW)}` : solarAktiv ? "Solarthermie läuft" : " ", 13, false, heizstabAktiv ? "var(--c-warnung)" : N)}</>}
      {kessel && <>{kessel.heizung && rohr("M88,432 V412", kAn ? WARM : INAKTIV, kAn ? "#ffd9b0" : null)}{kessel.warmwasser && rohr("M272,432 V412", kAn ? WARM : INAKTIV, kAn ? "#ffd9b0" : null)}
        {kasten(2, 434, 356, 60, kAn ? WARM : "var(--c-bedienrand)")}{text(18, 459, kessel.label, 14, false, N, "start")}{text(18, 481, [kessel.heizung && "Heizung", kessel.warmwasser && "Warmwasser"].filter(Boolean).join(" und "), 13, false, N, "start")}{text(342, 471, kessel.kw == null ? "–" : kAn ? `${nf(kessel.kw, 1)} kW` : "aus", 19, true, T, "end")}</>}
    </svg>
  );
}
