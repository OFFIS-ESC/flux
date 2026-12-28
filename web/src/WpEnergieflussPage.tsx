// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import { RaumKacheln } from "./RaumKacheln";
import type { Raum } from "./gasheizungModell";
import { useGeraetewahl } from "./ui/geraetewahl";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { HeizungLive } from "./HeizungLive";
import { nf } from "./chartUtils";
import { gasKessel, type Messwert } from "./gasheizungModell";
import { Hinweisbox, Karte, Kennzahl, Kennzahlen, Seite, Symbol, Umschalter, Weblinks, Werteliste } from "./ui/Bausteine";
import { ROHR_FARBEN } from "./ui/farben";

// Animierte Live-Darstellung der Wärmepumpe (Monoblock): Kältekreis der
// Außeneinheit (Luft → Lüfter → Verdampfer → Verdichter → Verflüssiger/
// Wärmetauscher) und wasserseitiger Austritt (Heat), weiter in den Wasserkreis
// und per 3-Wege-Ventil im Haus ins Heizsystem (Fußbodenheizung) oder in den
// Warmwasserspeicher. Zusätzlich abgeleitete Gebäudegrößen: Wärmeverluste (aus
// der Wärme-über-Außentemperatur-Regression), solare Erträge und thermische
// Speichermenge (beide geschätzt). Werte live aus HeishaMon (/api/waermepumpe/flow).

interface Werte {
  aussen: number | null; vorlauf: number | null; ruecklauf: number | null; vorlaufZiel: number | null;
  spreizung: number | null; durchfluss: number | null; kompressorHz: number | null; kompressorStrom: number | null;
  luefterRpm: number | null; luefter2Rpm: number | null; verdampferAus: number | null; heissgas: number | null;
  hexAustritt: number | null; aussenrohr: number | null; innenrohr: number | null; bypass: number | null;
  economizer: number | null; defrostTemp: number | null; ipm: number | null; hochdruck: number | null; niederdruck: number | null;
  heizThermW: number | null; heizElektrW: number | null; wwThermW: number | null; wwElektrW: number | null;
  // Gesamtaufnahme vom externen Messgerät (z. B. Shelly); fehlt sie, gilt der HeishaMon-Schätzwert.
  elektrischW?: number | null; elektrischQuelle?: string | null;
  wwIst: number | null; wwZiel: number | null; raum: number | null; raumAnzahl: number;
  pumpeDuty: number | null; wasserdruck: number | null; dreiWege: number | null;
  kompressorAn: boolean; abtauen: boolean; kuehlen: boolean; pumpeW: number | null; wpAn: boolean; modus: number | null;
  verlustW: number | null; uaWperK: number | null; heizgrenze: number | null;
  regA: number | null; regB: number | null;
  speicherKwh: number | null; speicherCwhK: number | null; zeitkonstanteH: number | null;
  tauQuelle: string | null; abkuehlSegmente: number | null; abkuehlStunden: number | null;
  abkuehlR2: number | null; abkuehlSpanne: [number, number] | null; abkuehlTage: number | null; abkuehlHinweis: string | null;
  solarW: number | null; solarWm2: number | null;
  wwObenC: number | null; wwUntenC: number | null; wwSpeicherKwh: number | null;
  heizstabW: number | null; heizstabAn: boolean;
  solarKollektorC: number | null; solarThermPumpeW: number | null; solarThermPumpeAn: boolean;
}
interface FlowResp { ok: boolean; hatQuelle: boolean; erreichbar?: boolean; serie?: string; werte?: Werte; warmwasser?: WwAnlage; raeume?: Raum[] }
interface Kessel { label: string; art: string; kw: number | null; heizung: boolean; warmwasser: boolean; brennerwert?: Messwert | null; werte?: Messwert[] }
interface WwAnlage { kessel?: Kessel[]; speicher: boolean; liter: number | null; vollKwh: number; wpMacht: boolean; erzeuger: Array<{ art: string; label: string; w: number; an: boolean }> }

const { warm: WARM, kalt: KALT, luft: LUFT, aus: INAKTIV } = ROHR_FARBEN; // Vorlauf und Wärme, Rücklauf und kaltes Kältemittel, Außenluft
const STROM = "#d9a400";  // Elektrische Energie
const SOLG = "#eab308";   // Solar
const VERL = "#b05a5a";   // Verluste

function f(v: number | null | undefined, d = 1): string {
  return v == null || !isFinite(v) ? "–" : nf(v, d);
}
// Fehlt ein Fühler, meldet HeishaMon Platzhalter wie -31, -128 oder Druck 0. Sie
// sollen nicht als Messwert erscheinen.
function bereinigt(w: Werte): Werte {
  const t = (v: number | null) => (v != null && v <= -30 ? null : v), p = (v: number | null) => (v != null && v <= 0 ? null : v);
  return { ...w, bypass: t(w.bypass), economizer: t(w.economizer), innenrohr: t(w.innenrohr), ipm: t(w.ipm), defrostTemp: t(w.defrostTemp), heissgas: t(w.heissgas), hochdruck: p(w.hochdruck), niederdruck: p(w.niederdruck), wasserdruck: p(w.wasserdruck) };
}
function wt(v: number | null | undefined): string {
  return v == null || !isFinite(v) ? "–" : `${Math.round(v).toLocaleString("de-DE")} W`;
}

// Demo-Datensatz – leicht variierend über den Tick, damit die Zahlen „leben".
// Durchläuft alle ~8 Ticks (12 s) die vier Betriebszustände Heizen → Warmwasser
// → Abtauen (Enteisung) → Kühlen, damit auch Ventilstellung, umgekehrte Farben
// und die Eiskristalle zu sehen sind. Die Fließanimation läuft über CSS.
function demoWerte(tick: number): Werte {
  const s = Math.sin(tick / 3);
  const phase = Math.floor(tick / 8) % 4;           // 0 Heizen, 1 Warmwasser, 2 Abtauen, 3 Kühlen
  const gemeinsam = {
    luefterRpm: Math.round(720 + s * 60), luefter2Rpm: 0, verdampferAus: 3.6,
    hexAustritt: 29.1, aussenrohr: 0.2, innenrohr: 7.2, bypass: 31, economizer: null, defrostTemp: 2, ipm: 48,
    kompressorStrom: Math.round((2.1 + s * 0.2) * 10) / 10,
    raumAnzahl: 6, pumpeDuty: 70, wasserdruck: 1.8, kompressorAn: true, wpAn: true, abtauen: false, kuehlen: false,
    verlustW: 1400, uaWperK: 120, heizgrenze: 16.7, regA: -2.88, regB: 48, speicherKwh: 100, speicherCwhK: 6240, zeitkonstanteH: 52,
    tauQuelle: "gemessen", abkuehlSegmente: 14, abkuehlStunden: 73, abkuehlR2: 0.94, abkuehlSpanne: [38, 61] as [number, number], abkuehlTage: 60, abkuehlHinweis: null,
    solarW: 650, solarWm2: 130, wwObenC: 52 + s * 0.4, wwUntenC: 44 + s * 0.3,
    // WW-Speicherwärme analog zur WW-Seite: 0.2295·T_u + 0.1068·T_o − 6.724
    wwSpeicherKwh: Math.round((0.2295 * (44 + s * 0.3) + 0.1068 * (52 + s * 0.4) - 6.724) * 10) / 10,
    solarKollektorC: null, solarThermPumpeW: Math.round(45 + s * 6), solarThermPumpeAn: true,
  };
  if (phase === 1) { // Warmwasser (WP + Heizstab)
    return {
      ...gemeinsam, aussen: 5.0, raum: 21.5, durchfluss: Math.round((14 + s) * 10) / 10, pumpeW: 42,
      vorlauf: 48 + s * 0.6, ruecklauf: 42 + s * 0.4, vorlaufZiel: 50, spreizung: Math.round((6 + s * 0.3) * 10) / 10,
      kompressorHz: Math.round(48 + s * 4), heissgas: Math.round(62 + s * 2),
      hochdruck: 24.5, niederdruck: 7.4, heizThermW: 0, heizElektrW: 0,
      wwThermW: Math.round(2800 + s * 200), wwElektrW: Math.round(720 + s * 60),
      wwIst: Math.round((47 + s) * 10) / 10, wwZiel: 50, dreiWege: 1, modus: 3, heizstabW: 1800, heizstabAn: true,
    };
  }
  if (phase === 2) { // Abtauen/Enteisung: Kreislauf umgekehrt, Wärme aus dem Heizkreis
    return {
      ...gemeinsam, aussen: 1.0, raum: 21.0, durchfluss: Math.round((20 + s) * 10) / 10, pumpeW: 87, luefterRpm: 0,
      vorlauf: 14 + s * 0.6, ruecklauf: 20 + s * 0.4, vorlaufZiel: 36, spreizung: Math.round((-6 + s * 0.3) * 10) / 10,
      kompressorHz: Math.round(62 + s * 3), heissgas: Math.round(40 + s * 2),
      hochdruck: 20.0, niederdruck: 9.5, heizThermW: Math.round(2200 + s * 150), heizElektrW: Math.round(1150 + s * 60),
      wwThermW: 0, wwElektrW: 0, wwIst: 47, wwZiel: 50, dreiWege: 0, modus: 0, heizstabW: null, heizstabAn: false,
      abtauen: true, solarThermPumpeAn: false, solarW: 0,
    };
  }
  if (phase === 3) { // Kühlen: Vorlauf kalt, Wärme wird nach außen abgegeben
    return {
      ...gemeinsam, aussen: 29.0, raum: 24.3, durchfluss: Math.round((14 + s) * 10) / 10, pumpeW: 40,
      vorlauf: 18 + s * 0.5, ruecklauf: 23 + s * 0.4, vorlaufZiel: 18, spreizung: Math.round((-5 + s * 0.3) * 10) / 10,
      kompressorHz: Math.round(40 + s * 4), heissgas: Math.round(70 + s * 2),
      hochdruck: 26.0, niederdruck: 10.5, heizThermW: Math.round(1800 + s * 150), heizElektrW: Math.round(520 + s * 50),
      wwThermW: 0, wwElektrW: 0, wwIst: 47, wwZiel: 50, dreiWege: 0, modus: 1, heizstabW: null, heizstabAn: false,
      kuehlen: true, verdampferAus: 12.0, hexAustritt: 14.0,
    };
  }
  // Heizen (Fußbodenheizung)
  return {
    ...gemeinsam, aussen: 5.0, raum: 21.5, durchfluss: Math.round((14 + s) * 10) / 10, pumpeW: 40,
    vorlauf: 35 + s * 0.6, ruecklauf: 30 + s * 0.4, vorlaufZiel: 36, spreizung: Math.round((5 + s * 0.3) * 10) / 10,
    kompressorHz: Math.round(35 + s * 4), heissgas: Math.round(49 + s * 2),
    hochdruck: 21.2, niederdruck: 7.0, heizThermW: Math.round(3000 + s * 300), heizElektrW: Math.round(600 + s * 60),
    wwThermW: 0, wwElektrW: 0, wwIst: 48, wwZiel: 50, dreiWege: 0, modus: 0, heizstabW: null, heizstabAn: false,
  };
}

const DEMO_RAEUME: Raum[] = [["Wohnzimmer", 21.6, 21.5, 42], ["Küche", 21.2, 21, 25], ["Bad", 22.4, 23, 78], ["Schlafzimmer", 18.9, 18, 0]].map(([name, ist, soll, ventil]) => ({ id: String(name), name: String(name), ist: Number(ist), soll: Number(soll), ventil: Number(ventil) }));
const MERKER = "fluxHeizungAnsicht";
export const merkeHeizung = (v: "wp" | "gas"): void => { try { localStorage.setItem(MERKER, v); } catch { /* ohne Merker */ } };
export function WpEnergieflussPage() {
  const [resp, setResp] = useState<FlowResp | null>(null);
  const [fehler, setFehler] = useState(false);
  const [demo, setDemo] = useState(false);
  const [tick, setTick] = useState(0), g = useGeraetewahl("waermepumpe", { nur: (x) => x.heishamon === true });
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
    const W = 2600, H = Math.round(W * (svg.viewBox.baseVal.height || 580) / 1300);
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

  const raeume = demo ? DEMO_RAEUME : resp?.raeume ?? [];
  const ohneQuelle = resp?.ok === true && !resp.hatQuelle && !demo;
  const w: Werte | null = demo ? demoWerte(tick) : resp?.werte ? bereinigt(resp.werte) : null;
  // Gezeichnet wird nur, was es im Haus gibt. Die Vorführung zeigt alles.
  const ww = demo ? null : resp?.warmwasser ?? null, hat = (art: string) => !ww || ww.erzeuger.some((e) => e.art === art);
  const mitStab = hat("heizstab"), mitSolar = hat("solar"), mitTank = !ww || ww.speicher || mitStab || mitSolar || w?.wwIst != null, mitWp = mitTank && (!ww || ww.wpMacht), vollKwh = ww?.vollKwh ?? 12;
  const erreichbar = demo ? true : (resp?.erreichbar !== false);

  const heizT = w?.heizThermW ?? 0, wwT = w?.wwThermW ?? 0;
  const wwModus = w?.dreiWege != null ? w.dreiWege > 0 : (wwT > 50 && wwT >= heizT);
  let modus = "Standby";
  if (w?.abtauen) { modus = "Abtauen"; }
  else if (w?.kuehlen) { modus = "Kühlen"; }
  else if (wwModus && (w?.kompressorAn || wwT > 50)) { modus = "Warmwasser"; }
  else if (heizT > 50 || (w?.kompressorAn && !wwModus)) { modus = "Heizen"; }
  else if (w?.kompressorAn) { modus = "Betrieb"; }

  const abtauen = (w?.abtauen ?? false) && erreichbar;
  const kuehlen = (w?.kuehlen ?? false) && erreichbar;
  const umkehr = abtauen || kuehlen;   // Kältekreis thermisch umgekehrt: Wasser kalt, Luft warm

  const thermW = wwModus ? wwT : heizT;
  const elektrW = w?.elektrischW ?? (wwModus ? (w?.wwElektrW ?? 0) : (w?.heizElektrW ?? 0));
  const cop = elektrW > 50 && thermW > 0 ? thermW / elektrW : null;
  // Heizen: Wärme wird der Außenluft entzogen (therm − elektr). Kühlen/Abtauen:
  // Wärme wird an die Außenluft abgegeben (therm + elektr).
  const luftW = umkehr ? thermW + elektrW : thermW - elektrW;

  const fl = w?.durchfluss ?? 0;
  const fliesst = (w?.kompressorAn || fl > 0.2) && erreichbar;
  const dauer = fl > 0.2 ? Math.max(0.6, Math.min(3, 18 / fl)) : 0;
  const rohr = Math.max(8, Math.min(16, 8 + (thermW / 1000) * 2.0));
  const fanAn = !(w?.abtauen) && (w?.kompressorAn || (w?.luefterRpm ?? 0) > 0) && erreichbar;
  const fanDauer = w?.luefterRpm && w.luefterRpm > 0 ? Math.max(0.35, Math.min(2.5, 1200 / w.luefterRpm)) : 1.1;
  const kompAn = (w?.kompressorAn ?? false) && erreichbar;
  const refDauer = Math.max(0.5, Math.min(1.8, 2000 / Math.max(600, (w?.kompressorHz ?? 35) * 16)));
  const spinStyle = (d: number, rev = false): CSSProperties => ({ animation: `wpf-spin ${d}s linear infinite${rev ? " reverse" : ""}`, transformBox: "fill-box", transformOrigin: "center" });

  const flowStyle = (active: boolean, rev = false): CSSProperties => active && fliesst && dauer > 0
    ? { animation: `wpf-flow ${dauer}s linear infinite${rev ? " reverse" : ""}` }
    : { strokeDashoffset: 0 };
  const refStyle = (rev = false): CSSProperties => kompAn
    ? { animation: `wpf-flow2 ${refDauer}s linear infinite${rev ? " reverse" : ""}` }
    : { strokeDashoffset: 0 };
  const hausAktiv = fliesst && !wwModus;
  const wwAktiv = fliesst && wwModus;
  const sonne = (w?.solarW ?? 0) > 20;

  // Farbschema je Betrieb. Bei Umkehr (Kühlen/Abtauen) ist das Wasser kalt und
  // die Luftseite warm – Vor-/Rücklauf und Wärmetauscher-Farben tauschen.
  const vlCol = umkehr ? KALT : WARM;                 // Vorlauf
  const vlOv = umkehr ? "#bcd6f2" : "#ffd9b0";
  const rlCol = umkehr ? WARM : KALT;                 // Rücklauf (bei Umkehr wärmer als VL)
  const rlOv = umkehr ? "#ffd9b0" : "#bcd6f2";
  const coilLuftCol = umkehr ? "#e0a86a" : "#7aa6cf"; // Luft-WT (Verdampfer): warm bei Umkehr
  const coilWasserCol = umkehr ? "#7aa6cf" : "#e0a86a"; // Wasser-WT: kalt bei Umkehr
  const refWarmCol = umkehr ? KALT : WARM;            // Kältemittel: „warmer" Pfad (Verdichter→Wasser-WT)
  const refKaltCol = umkehr ? WARM : KALT;
  const refWarmOv = umkehr ? "#a9c8ea" : "#f6c79a";
  const refKaltOv = umkehr ? "#f6c79a" : "#a9c8ea";

  const heizCol = hausAktiv ? vlCol : INAKTIV;
  const rueckCol = fliesst ? rlCol : INAKTIV;
  const wwCol = wwAktiv ? WARM : INAKTIV;
  const solarAktiv = (w?.solarThermPumpeAn ?? false);
  const solarCol = solarAktiv ? WARM : INAKTIV;
  const heizstabAktiv = w?.heizstabAn ?? false;
  const solDauer = 1.1;
  const flowStyle2: CSSProperties = solarAktiv ? { animation: `wpf-flow ${solDauer * 2}s linear infinite` } : { strokeDashoffset: 0 };

  const kessel = ww?.kessel?.[0] ?? null, kesselAn = (kessel?.kw ?? 0) > 0, hoehe = kessel ? 680 : 580;
  const schema = (
        <svg ref={svgRef} viewBox={`0 0 1300 ${hoehe}`} className="wpf-svg" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Live-Schema der Wärmepumpe">
        <defs>
          <marker id="wpf-aw" markerUnits="userSpaceOnUse" markerWidth="11" markerHeight="11" refX="8" refY="5.5" orient="auto"><path d="M0,0 L11,5.5 L0,11 Z" fill={WARM} /></marker>
          <marker id="wpf-ak" markerUnits="userSpaceOnUse" markerWidth="11" markerHeight="11" refX="8" refY="5.5" orient="auto"><path d="M0,0 L11,5.5 L0,11 Z" fill={KALT} /></marker>
          <marker id="wpf-al" markerUnits="userSpaceOnUse" markerWidth="16" markerHeight="16" refX="11" refY="8" orient="auto"><path d="M0,0 L16,8 L0,16 Z" fill={LUFT} /></marker>
          <marker id="wpf-ast" markerUnits="userSpaceOnUse" markerWidth="16" markerHeight="16" refX="11" refY="8" orient="auto"><path d="M0,0 L16,8 L0,16 Z" fill={STROM} /></marker>
          <marker id="wpf-as" markerUnits="userSpaceOnUse" markerWidth="16" markerHeight="16" refX="11" refY="8" orient="auto"><path d="M0,0 L16,8 L0,16 Z" fill={SOLG} /></marker>
          <marker id="wpf-av" markerUnits="userSpaceOnUse" markerWidth="16" markerHeight="16" refX="11" refY="8" orient="auto"><path d="M0,0 L16,8 L0,16 Z" fill={VERL} /></marker>
        </defs>

        {/* ============ MONOBLOCK (Außeneinheit mit integriertem Wärmetauscher) ============ */}
        <rect x="44" y="98" width="532" height="362" rx="14" className="wpf-box" />
        <text x="310" y="120" className="wpf-cap">Außeneinheit (Monoblock)</text>

        {/* Außentemperatur außerhalb (über) der Einheit, Lüfterdrehzahl oberhalb des Lüfters */}
        <text x="46" y="82" className="wpf-aussen">Außentemperatur {f(w?.aussen)} °C</text>
        <text x="126" y="234" className="wpf-val">Lüfter {f(w?.luefterRpm, 0)} U/min</text>
        {/* Lüfter */}
        <g style={fanAn ? spinStyle(fanDauer) : undefined}>
          {[0, 72, 144, 216, 288].map((a) => (<ellipse key={a} cx="126" cy="290" rx="10" ry="34" transform={`rotate(${a} 126 290)`} className="wpf-blade" />))}
          <circle cx="126" cy="290" r="10" className="wpf-hub" />
        </g>
        <circle cx="126" cy="290" r="46" className="wpf-fanring" />
        {/* Außenluft: Pfeil von unten kommend (wie die Stromzufuhr) */}
        <line x1="126" y1="548" x2="126" y2="342" stroke={LUFT} strokeWidth="8" markerEnd="url(#wpf-al)" />
        <text x="142" y="508" className="wpf-lbl wpf-l" fill={LUFT}>Außenluft</text>
        {luftW > 0 && <text x="142" y="524" className="wpf-val wpf-l" fill={LUFT}>{wt(luftW)}</text>}

        {/* Verdampfer (Luft-Wärmetauscher, links) */}
        <rect x="196" y="160" width="28" height="240" rx="7" className="wpf-coilcol" />
        <path d="M202,184 h16 M202,208 h16 M202,232 h16 M202,256 h16 M202,280 h16 M202,304 h16 M202,328 h16 M202,352 h16 M202,376 h16" className="wpf-coil-k" style={{ stroke: coilLuftCol }} />
        {/* Eiskristalle am Luft-WT während der Enteisung */}
        {abtauen && [180, 216, 252, 288, 324, 360].map((y, i) => (
          <path key={i} d={`M${i % 2 ? 207 : 213},${y - 6} v12 M${(i % 2 ? 207 : 213) - 5.2},${y - 3} l10.4,6 M${(i % 2 ? 207 : 213) - 5.2},${y + 3} l10.4,-6`} className="wpf-eis" />
        ))}
        <text x="210" y="152" className="wpf-sm">Verdampfer</text>
        <text x="210" y="418" className="wpf-sm">Verd.-Austritt {f(w?.verdampferAus)} °C</text>
        {w?.aussenrohr != null && <text x="210" y="434" className="wpf-xs">Außenrohr {f(w?.aussenrohr)} °C</text>}

        {/* Verflüssiger / Wärmetauscher (wasserseitig, rechts) */}
        <rect x="430" y="160" width="28" height="240" rx="7" className="wpf-coilcol" />
        <path d="M436,184 h16 M436,208 h16 M436,232 h16 M436,256 h16 M436,280 h16 M436,304 h16 M436,328 h16 M436,352 h16 M436,376 h16" className="wpf-coil-w" style={{ stroke: coilWasserCol }} />
        <text x="444" y="152" className="wpf-sm">Wärmetauscher {f(w?.hexAustritt)} °C</text>
        {w?.innenrohr != null && <text x="444" y="434" className="wpf-xs">Innenrohr {f(w?.innenrohr)} °C</text>}

        {/* Kältekreis – orthogonale Rohre + animierter Kältemittelfluss (Farben
            kehren bei Kühlen/Abtauen um) */}
        <path d="M346,398 H430 V160 H316" className="wpf-ref" stroke={refWarmCol} />
        <path d="M346,398 H430 V160 H316" className="wpf-refflow" stroke={refWarmOv} style={refStyle()} />
        <path d="M316,160 H224 V398 H286" className="wpf-ref" stroke={refKaltCol} />
        <path d="M316,160 H224 V398 H286" className="wpf-refflow" stroke={refKaltOv} style={refStyle()} />

        {/* Expansionsventil (oben Mitte) */}
        <path d="M304,150 L316,160 L304,170 Z M328,150 L316,160 L328,170 Z" className="wpf-xv" />
        <text x="316" y="142" className="wpf-sm">Expansionsventil</text>
        {/* Nieder-/Hochdruck unterhalb des Expansionsventils (links kalt, rechts warm) */}
        <text x="272" y="184" className="wpf-xs" fill={KALT}>Niederdruck</text>
        <text x="272" y="199" className="wpf-sm2" fill={KALT}>{f(w?.niederdruck, 1)} kgf</text>
        <text x="362" y="184" className="wpf-xs" fill={WARM}>Hochdruck</text>
        <text x="362" y="199" className="wpf-sm2" fill={WARM}>{f(w?.hochdruck, 1)} kgf</text>

        {/* Bypass: Abzweig von der Flüssigkeitsleitung (vor dem Expansionsventil) über
            ein kleines Drosselventil zur Saugseite; Fühler am Austritt. Dünn und
            gestrichelt ohne Fließanimation, weil HeishaMon keine Ventilstellung liefert. */}
        {w?.bypass != null && <>
          <path d="M406,160 V216 H224" className="wpf-bypass" />
          <path d="M364,209 L373,216 L364,223 Z M382,209 L373,216 L382,223 Z" className="wpf-xv" />
          <circle cx="242" cy="216" r="4" className="wpf-fuehler" />
          <text x="316" y="236" className="wpf-xs">Bypass-Austritt {f(w?.bypass)} °C</text>
        </>}

        {/* Verdichter (technisches Symbol: Kreis mit Trapez) */}
        <circle cx="316" cy="398" r="30" className={`wpf-comp ${kompAn ? "an" : ""}`} />
        <path d="M300,381 L300,415 L331,406 L331,390 Z" className={`wpf-comp-sym ${kompAn ? "an" : ""}`} />
        <text x="316" y="333" className="wpf-sm">Verdichter</text>
        <text x="316" y="353" className="wpf-val">{f(w?.kompressorHz, 0)} Hz</text>
        <text x="356" y="422" className="wpf-xs wpf-l">Heißgas {f(w?.heissgas, 0)} °C</text>

        {/* Stromzufuhr Außengerät (von außerhalb der Einheit) */}
        <line x1="316" y1="548" x2="316" y2="430" stroke={STROM} strokeWidth="6" markerEnd="url(#wpf-ast)" />
        <text x="330" y="508" className="wpf-lbl wpf-l" fill={STROM}>Stromaufnahme</text>
        <text x="330" y="524" className="wpf-val wpf-l" fill={STROM}>{wt(elektrW)}</text>
        <text x="330" y="540" className="wpf-xs wpf-l">{f(w?.kompressorStrom)} A</text>

        {/* COP */}
        <rect x="266" y="250" width="100" height="52" rx="8" className="wpf-copbox" />
        <text x="316" y="270" className="wpf-coplbl">COP</text>
        <text x="316" y="294" className="wpf-copval">{cop != null ? nf(cop, 1) : "–"}</text>

        {/* Wärmeübergang WT ↔ Wasser. Heizen: Wärme ins Wasser. Kühlen/Abtauen:
            Wärme wird dem Wasser entzogen (Richtung + Farbe kehren um). */}
        {[262, 290, 318].map((y) => (<line key={y} x1={umkehr ? 476 : 458} y1={y} x2={umkehr ? 458 : 476} y2={y} stroke={umkehr ? KALT : WARM} strokeWidth="4" markerEnd={umkehr ? "url(#wpf-ak)" : "url(#wpf-aw)"} opacity="0.8" />))}
        <text x="502" y="296" className="wpf-sm wpf-l" fill={umkehr ? KALT : WARM}>{abtauen ? "aus Heizkreis" : kuehlen ? "Kühlung" : "Wärme"}</text>
        <text x="502" y="311" className="wpf-sm wpf-l" fill={umkehr ? KALT : WARM}>{wt(thermW)}</text>

        {/* ============ Wasserkreis: Monoblock → Haus ============ */}
        {/* Vorlauf ins Haus (Farbe je Betrieb: Heizen warm, Kühlen/Abtauen kalt) */}
        <path d="M478,372 V232 H624" className="wpf-pipe" stroke={vlCol} style={{ strokeWidth: rohr }} />
        <path d="M478,372 V232 H624" className="wpf-flow" stroke={vlOv} style={{ strokeWidth: Math.max(2, rohr - 4), ...flowStyle(true) }} markerEnd={umkehr ? "url(#wpf-ak)" : "url(#wpf-aw)"} />
        <text x="618" y="216" className="wpf-lbl wpf-r" fill={vlCol}>Vorlauf {f(w?.vorlauf)} °C</text>
        <text x="584" y="330" className="wpf-sm2">ΔT = {f(w?.spreizung)} K</text>
        {/* Rücklauf aus dem Haus über die Pumpe zum WT (bei Umkehr wärmer als VL) */}
        <path d="M624,372 H478" className="wpf-pipe" stroke={rlCol} style={{ strokeWidth: Math.max(6, rohr - 2) }} />
        <path d="M624,372 H486" className="wpf-flow" stroke={rlOv} style={{ strokeWidth: Math.max(2, rohr - 6), ...flowStyle(true) }} markerEnd={umkehr ? "url(#wpf-aw)" : "url(#wpf-ak)"} />
        <text x="620" y="356" className="wpf-lbl wpf-r" fill={rlCol}>Rücklauf {f(w?.ruecklauf)} °C</text>
        {/* Umwälzpumpe mit rotierendem Laufrad; Leistungsaufnahme aus Durchfluss-Kennlinie */}
        <circle cx="516" cy="372" r="14" className={`wpf-pump ${fliesst ? "an" : ""}`} />
        <g style={fliesst && dauer > 0 ? spinStyle(Math.max(0.5, dauer / 2), true) : undefined}>
          <path d="M516,360 L516,384 M504,372 L528,372" className="wpf-pumpx" />
        </g>
        <text x="516" y="400" className="wpf-sm">Pumpe {f(w?.durchfluss)} l/min</text>
        {w?.pumpeW != null && <text x="516" y="415" className="wpf-xs">{wt(w?.pumpeW)}</text>}

        {/* ============ HAUS ============ */}
        <path d="M624,186 L934,66 L1244,186" className="wpf-roof" />
        <rect x="624" y="186" width="620" height="350" rx="10" className="wpf-house" />
        <text x="912" y="216" className="wpf-cap">Haus</text>

        {/* Eine Sonne, zwei Strahlen: auf die Solarthermie (Dach) und als solare
            Gewinne durch die Fenster (Schätzung). */}
        {(sonne || solarAktiv) && <>
          <circle cx="1012" cy="52" r="14" className="wpf-sun" />
          {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => { const r1 = 18, r2 = 25, rad = a * Math.PI / 180; return <line key={a} x1={1012 + r1 * Math.cos(rad)} y1={52 + r1 * Math.sin(rad)} x2={1012 + r2 * Math.cos(rad)} y2={52 + r2 * Math.sin(rad)} className="wpf-sunray" />; })}
          {/* Strahl 1: auf die Solarthermie-Kollektoren (rechtes Dach) */}
          {mitSolar && <path d="M1028,62 L1116,116" className="wpf-solar" markerEnd="url(#wpf-as)" />}
          {/* Strahl 2: solare Gewinne durch die Fenster (ins Haus) */}
          <path d="M998,64 L828,198" className="wpf-solar" markerEnd="url(#wpf-as)" />
        </>}
        <text x="980" y="150" className="wpf-sm" fill="#9a7b00">Solare Gewinne {wt(w?.solarW)}</text>
        <text x="980" y="166" className="wpf-xs" fill="#b9a24a">Fenster · geschätzt</text>

        {/* Vorlauf-Eintritt ins Haus → 3-Wege-Ventil */}
        <path d="M624,232 H702" className="wpf-pipe" stroke={fliesst ? vlCol : INAKTIV} style={{ strokeWidth: rohr }} />
        {fliesst && <path d="M624,232 H702" className="wpf-flow" stroke={vlOv} style={{ strokeWidth: Math.max(2, rohr - 4), ...flowStyle(true) }} markerEnd={umkehr ? "url(#wpf-ak)" : "url(#wpf-aw)"} />}

        {/* 3-Wege-Ventil (im Haus): Ausgang unten = Heizen, Ausgang rechts = Warmwasser */}
        {/* --- Heizkreis-Vorlauf: Ventil unten → Fußbodenheizung --- */}
        <path d="M702,247 V466 H716" className="wpf-pipe" stroke={heizCol} style={{ strokeWidth: 7 }} fill="none" />
        {hausAktiv && <path d="M702,247 V466 H716" className="wpf-flow" stroke={vlOv} style={{ strokeWidth: 3.5, ...flowStyle(true) }} fill="none" />}
        <circle cx="702" cy="232" r="15" className={`wpf-valve ${fliesst ? "an" : ""}`} />
        <path d={wwModus ? "M687,232 H719" : "M687,232 H702 V249"} className="wpf-valve-core" />
        <text x="702" y="214" className="wpf-xs2">3-Wege-Ventil</text>
        <text x="724" y="268" className="wpf-sm wpf-l" fill={wwModus ? KALT : WARM}>{wwModus ? "→ Warmwasser" : "→ Heizen"}</text>

        {/* ===== Warmwasserspeicher (im Haus): 2 Wärmetauscher, Heizstab, 2 Fühler ===== */}
        {mitTank && <>
        <rect x="1086" y="246" width="100" height="224" rx="14" className="wpf-tank" />
        <text x="1136" y="240" className="wpf-sm">WW-Speicher{ww?.liter ? ` ${ww.liter} l` : ""}</text>
        {/* --- WW-Vorlauf: Ventil rechts, dann von LINKS direkt an die obere Rohrwendel
               (über dem Speicher gezeichnet, damit der Anschluss sichtbar die Wendel erreicht) --- */}
        {mitWp && <>
        <path d="M717,232 H1070 V276 H1100" className="wpf-pipe" stroke={wwCol} style={{ strokeWidth: 7 }} fill="none" />
        {wwAktiv && <path d="M717,232 H1070 V276 H1100" className="wpf-flow" stroke="#ffd9b0" style={{ strokeWidth: 3.5, ...flowStyle(true) }} fill="none" markerEnd="url(#wpf-aw)" />}
        {/* Oberer WT (von der WP gespeist) – senkrechte Rohrwendel, Anschlüsse links */}
        <path d="M1100,276 L1178,292 L1100,308 L1178,324 L1100,340" className="wpf-wt" style={{ stroke: wwAktiv ? WARM : "#c6903f" }} />
        <text x="1140" y="266" className="wpf-xs2 wpf-tag-wp">WT oben · WP</text>
        </>}
        {/* Unterer WT (Solarthermie) – senkrechte Rohrwendel, Anschlüsse rechts */}
        {mitSolar && <>
        <path d="M1178,384 L1100,400 L1178,416 L1100,432 L1178,448" className="wpf-wt" style={{ stroke: solarAktiv ? "#d9542e" : "#c6903f" }} />
        <text x="1132" y="462" className="wpf-xs2 wpf-tag-sol">WT unten · Solar</text>
        </>}
        {/* Elektrischer Heizstab – mittig zwischen den WT, Flansch an der Wand */}
        {mitStab && <>
        <rect x="1181" y="355" width="8" height="14" rx="1" className={`wpf-heizstab-fl ${heizstabAktiv ? "an" : ""}`} />
        <path d="M1181,362 H1136" className={`wpf-heizstab ${heizstabAktiv ? "an" : ""}`} />
        <text x="1150" y="353" className="wpf-xs">Heizstab</text>
        {heizstabAktiv && <text x="1150" y="377" className="wpf-xs" fill={STROM}>{wt(w?.heizstabW)}</text>}
        </>}
        {/* Zwei Speicherfühler (per Shelly, wie auf der Warmwasser-Seite) */}
        {(w?.wwObenC != null || !ww) && <><circle cx="1092" cy="305" r="4" className="wpf-fuehler" />
        <text x="1078" y="309" className="wpf-xs wpf-r">{f(w?.wwObenC)} °C</text></>}
        {(w?.wwUntenC != null || !ww) && <><circle cx="1092" cy="412" r="4" className="wpf-fuehler" />
        <text x="1078" y="416" className="wpf-xs wpf-r">{f(w?.wwUntenC)} °C</text></>}
        {/* WW-Rücklauf (oberer WT, Austritt links unten) → gemeinsamer Rücklauf */}
        {mitWp && <path d="M1100,340 H1000 V514" className="wpf-pipe" stroke={wwAktiv ? KALT : INAKTIV} style={{ strokeWidth: 6 }} fill="none" />}
        {/* Thermisch gespeicherte Energie im WW-Speicher – Balken (analog zum Gebäude-Speicher) */}
        {w?.wwSpeicherKwh != null && <>
          <text x="1136" y="490" className="wpf-xs2">Therm. Speicher</text>
          <rect x="1091" y="498" width="90" height="22" rx="6" className="wpf-store" />
          <rect x="1094" y="501" width={Math.max(0, Math.min(84, (w?.wwSpeicherKwh ?? 0) / vollKwh * 84))} height="16" rx="4" className="wpf-store-fill" />
          <text x="1136" y="513" className="wpf-store-val">{f(w?.wwSpeicherKwh, 1)} kWh</text>
        </>}

        </>}

        {/* ===== Solarthermie: Kollektor auf dem Dach → unterer WT ===== */}
        {mitSolar && <>
        <path d="M1096,118 L1176,150 L1172,160 L1092,128 Z" className={`wpf-kollektor ${solarAktiv ? "an" : ""}`} />
        {[0, 1, 2, 3, 4].map((i) => { const t = 0.14 + i * 0.17; return <line key={i} x1={1096 + 80 * t} y1={118 + 32 * t} x2={1092 + 80 * t} y2={128 + 32 * t} className="wpf-koll-line" />; })}
        <text x="1128" y="104" className="wpf-sm" fill="#b06a3a">Solarthermie</text>
        {/* Solar-Vorlauf (heiß): Kollektor unten-rechts → am Speicher vorbei →
               oberer Anschluss unterer WT. Getrennt vom Rücklauf geführt. */}
        <path d="M1170,160 V178 H1206 V384 H1178" className="wpf-pipe" stroke={solarCol} style={{ strokeWidth: 6 }} fill="none" />
        {solarAktiv && <path d="M1170,160 V178 H1206 V384 H1178" className="wpf-flow" stroke="#ffd0b0" style={{ strokeWidth: 3, ...flowStyle2 }} fill="none" markerEnd="url(#wpf-aw)" />}
        {/* Solar-Rücklauf (kühl): unterer WT (rechts unten) → Wilo → Kollektor oben-rechts */}
        <path d="M1178,448 H1226 V148 H1176" className="wpf-pipe" stroke={solarAktiv ? KALT : INAKTIV} style={{ strokeWidth: 6 }} fill="none" />
        {solarAktiv && <path d="M1178,448 H1226 V148 H1176" className="wpf-flow" stroke="#bcd6f2" style={{ strokeWidth: 3, ...flowStyle2 }} fill="none" />}
        <circle cx="1226" cy="360" r="12" className={`wpf-pump ${solarAktiv ? "an" : ""}`} />
        <g style={solarAktiv ? spinStyle(solDauer) : undefined}><path d="M1226,350 v20 M1216,360 h20" className="wpf-pumpx" /></g>
        <text x="1244" y="352" className="wpf-xs wpf-l">Pumpe</text>
        <text x="1244" y="366" className="wpf-xs wpf-l" fill={solarAktiv ? STROM : undefined}>{solarAktiv ? wt(w?.solarThermPumpeW) : "aus"}</text>
        </>}

        {/* Fußbodenheizung (Heizkreis) */}
        <rect x="716" y="456" width="200" height="22" rx="5" className="wpf-floor" />
        {[732, 750, 768, 786, 804, 822, 840, 858, 876, 894].map((x) => (<line key={x} x1={x} y1="460" x2={x} y2="474" className="wpf-floor-fin" />))}
        <text x="812" y="496" className="wpf-sm">Fußbodenheizung · {wt(heizT)}</text>

        {/* ===== Gemeinsamer Rücklauf zum Monoblock =====
               Basis-Rohre je Abschnitt, damit nur der tatsächlich durchströmte
               Pfad animiert wird (Heizen: FBH→Monoblock; WW: Speicher→Monoblock). */}
        {/* FBH-Rücklauf: erst horizontal, dann im Winkel nach unten */}
        <path d="M916,466 H948 V514" className="wpf-pipe" stroke={hausAktiv ? rlCol : INAKTIV} style={{ strokeWidth: 6 }} fill="none" />
        {/* Abschnitt nur für WW (Speicher-Abzweig → FBH-Knoten) */}
        {mitWp && <path d="M1000,514 H948" className="wpf-pipe" stroke={wwAktiv ? KALT : INAKTIV} style={{ strokeWidth: 6 }} fill="none" />}
        {/* Gemeinsamer Abschnitt (Knoten → Monoblock) */}
        <path d="M948,514 H636 V372 H624" className="wpf-pipe" stroke={rueckCol} style={{ strokeWidth: Math.max(6, rohr - 2) }} fill="none" />
        {/* Animierte Überlagerung – nur der aktive Pfad */}
        {hausAktiv && <path d="M916,466 H948 V514 H636 V372 H624" className="wpf-flow" stroke={rlOv} style={{ strokeWidth: Math.max(2, rohr - 6), ...flowStyle(true) }} fill="none" markerEnd={umkehr ? "url(#wpf-aw)" : "url(#wpf-ak)"} />}
        {wwAktiv && <path d="M1100,340 H1000 V514 H636 V372 H624" className="wpf-flow" stroke="#bcd6f2" style={{ strokeWidth: Math.max(2, rohr - 6), ...flowStyle(true) }} fill="none" markerEnd="url(#wpf-ak)" />}

        {/* ===== Zweiter Wärmeerzeuger: Kessel oder Fernwärme, unter dem Haus ===== */}
        {kessel && <>
          {kessel.heizung && <><path d="M903,590 V478" className="wpf-pipe" stroke={kesselAn ? WARM : INAKTIV} style={{ strokeWidth: 7 }} />{kesselAn && <path d="M903,590 V478" className="wpf-flow" stroke="#ffd9b0" style={{ strokeWidth: 3.5, animation: "wpf-flow 1.6s linear infinite" }} />}</>}
          {kessel.warmwasser && mitTank && <><path d="M940,624 H1064 V452 H1086" className="wpf-pipe" stroke={kesselAn ? WARM : INAKTIV} style={{ strokeWidth: 7 }} />{kesselAn && <path d="M940,624 H1064 V452 H1086" className="wpf-flow" stroke="#ffd9b0" style={{ strokeWidth: 3.5, animation: "wpf-flow 1.6s linear infinite" }} />}</>}
          <rect x="740" y="590" width="200" height="70" rx="10" className={`wpf-tank ${kesselAn ? "an" : ""}`} />
          <path d="M768,646 c-12,-8 -8,-22 2,-32 c2,8 8,8 8,14 c4,-4 4,-8 3,-12 c10,10 8,24 -2,30 Z" fill={kesselAn ? "#e8732c" : "#c3cdda"} />
          <text x="796" y="620" className="wpf-lbl wpf-l">{kessel.label.length > 18 ? `${kessel.label.slice(0, 17)}…` : kessel.label}</text>
          <text x="796" y="643" className="wpf-val wpf-l">{kessel.kw == null ? "–" : kesselAn ? `${nf(kessel.kw, 1)} kW` : "aus"}</text>
        </>}

        {/* Raumtemperatur = Mittel der Homematic-Innensensoren */}
        <text x="828" y="300" className="wpf-room-lbl">Raum (Mittel der Sensoren)</text>
        <text x="828" y="338" className="wpf-room">{f(w?.raum)} °C</text>
        {w?.raumAnzahl ? <text x="828" y="356" className="wpf-xs">Mittel aus {w.raumAnzahl} Sensor{w.raumAnzahl === 1 ? "" : "en"}</text> : null}

        {/* Thermischer Speicher des Hauses (Schätzung) */}
        <g>
          <text x="828" y="384" className="wpf-xs2">Therm. Speicher</text>
          <rect x="753" y="390" width="150" height="26" rx="7" className="wpf-store" />
          <rect x="756" y="393" width={Math.max(0, Math.min(144, (w?.speicherKwh ?? 0) / 150 * 144))} height="20" rx="5" className="wpf-store-fill" />
          <text x="828" y="407" className="wpf-store-val">{f(w?.speicherKwh, 0)} kWh · geschätzt</text>
        </g>

        {/* Wärmeverluste des Hauses (aus Regression) – über das Dach nach oben */}
        <path d="M748,140 L720,100" className="wpf-verlust" markerEnd="url(#wpf-av)" />
        <text x="676" y="100" className="wpf-sm" fill={VERL}>Verluste</text>
        <text x="676" y="116" className="wpf-val" fill={VERL}>{wt(w?.verlustW)}</text>
        {w?.uaWperK != null && <text x="676" y="131" className="wpf-xs">UA {w.uaWperK} W/K</text>}
      </svg>
  );
  const kompakt = <Kompakt kessel={kessel} w={w} modus={modus} cop={cop} thermW={thermW} elektrW={elektrW} luftW={luftW} umkehr={umkehr} heizAktiv={hausAktiv} wwAktiv={wwAktiv} solarAktiv={solarAktiv} heizstabAktiv={heizstabAktiv}
    farben={{ vl: vlCol, vlOv, rl: rlCol, rlOv }} fluss={flowStyle(true)} fanAn={fanAn} kompAn={kompAn} />;
  const nt = (v: number | null | undefined, e: string, d = 1) => (v == null ? "–" : `${f(v, d)} ${e}`);
  const zeile = (k: string, v: string, hinweis?: string): [string, ReactNode] => [k, <>{v}{hinweis && <span className="ui-neben"> {hinweis}</span>}</>];
  const tau = w?.zeitkonstanteH ?? null;

  if (ohneQuelle || zeigeGas) return <HeizungLive aktionen={umschalter} onVorfuehrung={() => setDemo(true)} />;
  return (
    <Seite titel="Wärmepumpe live" aktionen={umschalter} info={<>
      <p>Das Bild zeigt, wie die Wärmepumpe gerade arbeitet: links die Außeneinheit mit dem Kältekreis, rechts das Haus mit Heizung und Warmwasser. Die Werte kommen alle fünf Sekunden von HeishaMon.</p>
      <p>Steht die Wärmepumpe, zeigt die Vorführung mit Beispielwerten nacheinander Heizen, Warmwasser, Abtauen und Kühlen.</p>
    </>}>
      <style>{WPF_CSS}</style>
      {!erreichbar && !demo && <Hinweisbox art="fehler">HeishaMon liefert gerade keine Daten. Zu sehen ist der letzte bekannte Stand.</Hinweisbox>}
      {fehler && !resp && !demo && <Hinweisbox art="fehler">Die Werte konnten nicht geladen werden.</Hinweisbox>}
      {demo && <Hinweisbox>Vorführung mit Beispielwerten, nicht deine Anlage.</Hinweisbox>}
      <Kennzahlen>
        <Kennzahl label="Betrieb" wert={w ? modus : "–"} neben={w?.kompressorHz ? `Verdichter ${f(w.kompressorHz, 0)} Hz` : undefined} />
        <Kennzahl label="COP jetzt" wert={cop != null ? nf(cop, 1) : "–"} />
        <Kennzahl label={kuehlen ? "Kälte" : "Wärme"} wert={w ? f(thermW, 0) : "–"} einheit="W" />
        <Kennzahl label="Strom" wert={w ? f(elektrW, 0) : "–"} einheit="W" neben={demo || !w ? undefined : w.elektrischW != null ? "gemessen" : "von HeishaMon geschätzt"} />
      </Kennzahlen>
      <div ref={rahmen}>
        <Karte titel="Anlage" rechts={<><button type="button" className="ui-btn" onClick={() => setDemo((d) => !d)}>{demo ? "Vorführung beenden" : "Vorführung"}</button>{!schmal && <button type="button" className="chart-download-btn" title="Als Bild herunterladen" aria-label="Als Bild herunterladen" onClick={downloadGrafik}><Symbol name="laden" groesse={17} /></button>}</>}>
          {schmal ? <>{kompakt}<details className="ui-klapp"><summary>Ausführliches Schema</summary><p className="ui-neben">Seitlich wischen, um alles zu sehen.</p><div className="ui-tabrahmen"><div style={{ width: 1100 }}>{schema}</div></div></details></> : schema}
          {raeume.length > 0 && <RaumKacheln raeume={raeume} farbe={kuehlen ? KALT : WARM} fliesst={hausAktiv} />}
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
        <Karte titel="Außeneinheit" info={<p>Der Verdichter bringt das Kältemittel auf hohen Druck und hohe Temperatur (Heißgas). Am Wärmetauscher gibt es die Wärme an das Heizwasser ab, am Verdampfer nimmt es neue aus der Außenluft auf. „–“ bedeutet, dass die Wärmepumpe keinen Wert liefert.</p>}>
          <Werteliste zeilen={[zeile("Außentemperatur", nt(w?.aussen, "°C")), zeile("Verdichter", nt(w?.kompressorHz, "Hz", 0), w?.kompressorStrom != null ? `${f(w.kompressorStrom)} A` : undefined), zeile("Lüfter", nt(w?.luefterRpm, "U/min", 0), w?.luefter2Rpm ? `zweiter ${f(w.luefter2Rpm, 0)}` : undefined), zeile("Hochdruck", nt(w?.hochdruck, "kgf/cm²")), zeile("Niederdruck", nt(w?.niederdruck, "kgf/cm²")), zeile("Heißgas", nt(w?.heissgas, "°C")), zeile("Wärmetauscher, Austritt", nt(w?.hexAustritt, "°C")), zeile("Verdampfer, Austritt", nt(w?.verdampferAus, "°C")), zeile("Außenrohr", nt(w?.aussenrohr, "°C")), w?.innenrohr != null && zeile("Innenrohr", nt(w.innenrohr, "°C")), w?.bypass != null && zeile("Bypass, Austritt", nt(w.bypass, "°C")), w?.ipm != null && zeile("Leistungselektronik", nt(w.ipm, "°C"))]} />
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
function Kompakt({ kessel, w, modus, cop, thermW, elektrW, luftW, umkehr, heizAktiv, wwAktiv, solarAktiv, heizstabAktiv, farben: c, fluss, fanAn, kompAn }: {
  kessel: Kessel | null; w: Werte | null; modus: string; cop: number | null; thermW: number; elektrW: number; luftW: number; umkehr: boolean; heizAktiv: boolean; wwAktiv: boolean; solarAktiv: boolean; heizstabAktiv: boolean;
  farben: { vl: string; vlOv: string; rl: string; rlOv: string }; fluss: CSSProperties; fanAn: boolean; kompAn: boolean;
}) {
  const kAn = (kessel?.kw ?? 0) > 0, an = heizAktiv || wwAktiv, T = "var(--c-text)", N = "var(--c-neben)";
  const rohr = (d: string, farbe: string, ov: string | null) => <><path d={d} className="wpf-pipe" stroke={farbe} strokeWidth={9} />{ov && <path d={d} className="wpf-flow" stroke={ov} strokeWidth={4} style={fluss} />}</>;
  const pfeil = (x: number, farbe: string, aktiv: boolean, auf = false) => <path d={auf ? `M${x},94 V76 m-7,8 l7,-9 l7,9` : `M${x},72 V92 m-7,-8 l7,9 l7,-9`} fill="none" stroke={aktiv ? farbe : INAKTIV} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />;
  const kasten = (x: number, y: number, b: number, h: number, rand: string) => <rect x={x} y={y} width={b} height={h} rx={12} fill="var(--c-karte)" stroke={rand} strokeWidth={1.8} />;
  const text = (x: number, y: number, s: string, gross = 14, fett = false, farbe = T, anker: "middle" | "start" | "end" = "middle") => <text x={x} y={y} fontSize={gross} fontWeight={fett ? 700 : 400} fill={farbe} textAnchor={anker}>{s}</text>;
  const vlHeiz = "M110,190 V296", rlHeiz = "M150,296 V282 H250 V190", vlWw = "M110,190 V282 H214 V296", rlWw = "M250,296 V190";
  return (
    <svg viewBox={`0 0 360 ${kessel ? 496 : 412}`} className="wpf-kompakt" role="img" aria-label={`Wärmepumpe: ${modus}, Wärme ${wt(thermW)}, Strom ${wt(elektrW)}`} fontFamily="'Inter Variable', Helvetica, Arial, sans-serif">
      {kasten(2, 2, 172, 66, fanAn ? LUFT : "var(--c-bedienrand)")}{text(88, 21, "Außenluft", 13, false, N)}{text(88, 41, `${f(w?.aussen)} °C`, 17, true)}{text(88, 59, fanAn && luftW > 0 ? wt(luftW) : " ", 13, false, N)}
      {kasten(186, 2, 172, 66, kompAn ? STROM : "var(--c-bedienrand)")}{text(272, 21, "Strom", 13, false, N)}{text(272, 41, wt(elektrW), 17, true)}{text(272, 59, w?.kompressorStrom ? `${f(w.kompressorStrom)} A` : " ", 13, false, N)}
      {pfeil(88, LUFT, fanAn && luftW > 0, umkehr)}{pfeil(272, STROM, kompAn)}
      {rohr(vlHeiz, INAKTIV, null)}{rohr(rlHeiz, INAKTIV, null)}{rohr(vlWw, INAKTIV, null)}{rohr(rlWw, INAKTIV, null)}
      {an && rohr(wwAktiv ? rlWw : rlHeiz, c.rl, c.rlOv)}{an && rohr(wwAktiv ? vlWw : vlHeiz, c.vl, c.vlOv)}
      {kasten(24, 100, 312, 88, kompAn ? "var(--c-aktiv)" : "var(--c-bedienrand)")}{text(40, 124, "Wärmepumpe", 13, false, N, "start")}{text(40, 149, modus, 21, true, T, "start")}{text(40, 173, kompAn ? `Verdichter ${f(w?.kompressorHz, 0)} Hz` : "Verdichter aus", 13, false, N, "start")}
      {text(320, 124, "COP", 13, false, N, "end")}{text(320, 153, cop != null ? nf(cop, 1) : "–", 27, true, "var(--c-gut)", "end")}
      {text(121, 211, "Vorlauf", 13, false, N, "start")}{text(121, 229, `${f(w?.vorlauf)} °C`, 15, true, T, "start")}
      {text(239, 211, "Rücklauf", 13, false, N, "end")}{text(239, 229, `${f(w?.ruecklauf)} °C`, 15, true, T, "end")}
      {text(180, 258, `${f(w?.durchfluss)} l/min`, 13, false, N)}
      {kasten(2, 300, 172, 108, heizAktiv ? c.vl : "var(--c-bedienrand)")}{text(88, 321, "Heizung", 13, false, N)}{text(88, 345, heizAktiv ? wt(thermW) : "aus", 19, true)}{text(88, 370, `Raum ${f(w?.raum)} °C`, 14)}{text(88, 392, w?.vorlaufZiel != null ? `Vorlaufziel ${f(w.vorlaufZiel, 0)} °C` : " ", 13, false, N)}
      {kasten(186, 300, 172, 108, wwAktiv ? c.vl : "var(--c-bedienrand)")}{text(272, 321, "Warmwasser", 13, false, N)}{text(272, 345, wwAktiv ? wt(thermW) : `${f(w?.wwObenC ?? w?.wwIst)} °C`, 19, true)}{text(272, 370, wwAktiv ? `${w?.wwUntenC != null ? "oben " : ""}${f(w?.wwObenC ?? w?.wwIst)} °C` : w?.wwUntenC != null ? `unten ${f(w.wwUntenC)} °C` : " ", 14)}{text(272, 392, heizstabAktiv ? `Heizstab ${wt(w?.heizstabW)}` : solarAktiv ? "Solarthermie läuft" : " ", 13, false, heizstabAktiv ? "var(--c-warnung)" : N)}
      {kessel && <>{kessel.heizung && rohr("M88,432 V412", kAn ? WARM : INAKTIV, kAn ? "#ffd9b0" : null)}{kessel.warmwasser && rohr("M272,432 V412", kAn ? WARM : INAKTIV, kAn ? "#ffd9b0" : null)}
        {kasten(2, 434, 356, 60, kAn ? WARM : "var(--c-bedienrand)")}{text(18, 459, kessel.label, 14, false, N, "start")}{text(18, 481, [kessel.heizung && "Heizung", kessel.warmwasser && "Warmwasser"].filter(Boolean).join(" und "), 13, false, N, "start")}{text(342, 471, kessel.kw == null ? "–" : kAn ? `${nf(kessel.kw, 1)} kW` : "aus", 19, true, T, "end")}</>}
    </svg>
  );
}

const WPF_CSS = `
.wpf-kompakt{display:block;width:100%;max-width:430px;height:auto;margin:0 auto 6px;}
.wpf-svg{width:100%;height:auto;display:block;background:linear-gradient(180deg,#fbfcfe,#eef2f7);border-radius:8px;}

.wpf-box{fill:#eef2f7;stroke:#cdd5e0;stroke-width:1.5;}
.wpf-cap{font-size:14px;fill:#56607a;text-anchor:middle;font-weight:700;}
.wpf-lbl{font-size:14px;fill:#55607a;font-weight:600;}
.wpf-val{font-size:15px;fill:#1a2330;font-weight:600;text-anchor:middle;}
.wpf-sm{font-size:13px;fill:#6b7589;text-anchor:middle;}
.wpf-sm2{font-size:13px;fill:#1a2330;font-weight:600;text-anchor:middle;}
.wpf-aussen{font-size:16px;fill:#1a2330;font-weight:700;}
.wpf-bypass{fill:none;stroke:#6f8fb3;stroke-width:2.2;stroke-dasharray:5 4;stroke-linejoin:round;}
.wpf-xs{font-size:12.5px;fill:#828da0;text-anchor:middle;}
.wpf-xs2{font-size:12.5px;fill:#6b7589;text-anchor:middle;}
.wpf-blade{fill:#8fb8d6;opacity:.9;}
.wpf-hub{fill:#5a7fa5;}
.wpf-fanring{fill:none;stroke:#c3d2e0;stroke-width:2;}
.wpf-coilcol{fill:#e7edf4;stroke:#aebccd;stroke-width:1.5;}
.wpf-coil-k{fill:none;stroke:#7aa6cf;stroke-width:2;}
.wpf-coil-w{fill:none;stroke:#e0a86a;stroke-width:2;}
.wpf-eis{stroke:#8fd0f0;stroke-width:2;stroke-linecap:round;fill:none;}
.wpf-xv{fill:#dfe7f0;stroke:#8aa0bb;stroke-width:1.5;}
.wpf-ref{fill:none;stroke-width:4;stroke-linecap:round;stroke-linejoin:round;opacity:.9;}
.wpf-refflow{fill:none;stroke-width:2.6;stroke-linecap:butt;stroke-dasharray:7 11;}
.wpf-comp{fill:#e7ecf3;stroke:#b7c2d2;stroke-width:2;}
.wpf-comp.an{fill:#fde8d2;stroke:#e8973c;}
.wpf-comp-sym{fill:#c3cdda;stroke:#9aa6b6;stroke-width:1.2;}
.wpf-comp-sym.an{fill:#e8973c;stroke:#c9742a;}
.wpf-copbox{fill:#fff;stroke:#d7dde6;stroke-width:1.5;}
.wpf-coplbl{font-size:13px;fill:#7a8398;text-anchor:middle;}
.wpf-copval{font-size:24px;fill:#0a7a37;text-anchor:middle;font-weight:700;}

.wpf-pipe{fill:none;stroke-linecap:round;stroke-linejoin:round;}
.wpf-flow{fill:none;stroke-linecap:butt;stroke-dasharray:10 14;}
@keyframes wpf-flow{to{stroke-dashoffset:-48;}}
@keyframes wpf-flow2{to{stroke-dashoffset:-36;}}
@keyframes wpf-spin{to{transform:rotate(360deg);}}

.wpf-pump{fill:#fff;stroke:#8aa0bb;stroke-width:2;}
.wpf-pump.an{stroke:#e8973c;}
.wpf-pumpx{stroke:#8aa0bb;stroke-width:2;fill:none;}
.wpf-valve{fill:#fff;stroke:#8aa0bb;stroke-width:2.5;}
.wpf-valve.an{stroke:#e8973c;}
.wpf-valve-core{fill:none;stroke:#e8732c;stroke-width:3;stroke-linecap:round;stroke-linejoin:round;}
.wpf-tank{fill:#eef2f7;stroke:#b7c2d2;stroke-width:2;}
.wpf-tank.an{fill:#fdeede;stroke:#e8973c;}
.wpf-coil{fill:none;stroke:#e8973c;stroke-width:2;}
.wpf-roof{fill:none;stroke:#8a98ac;stroke-width:3;stroke-linejoin:round;}
.wpf-house{fill:#fcfdff;stroke:#c3cdda;stroke-width:2;}
.wpf-room-lbl{font-size:13px;fill:#7a8398;text-anchor:middle;}
.wpf-room{font-size:28px;fill:#1a2330;text-anchor:middle;font-weight:700;}
.wpf-floor{fill:#f0e2d2;stroke:#e0a86a;stroke-width:1.5;}
.wpf-floor-fin{stroke:#e0a86a;stroke-width:2;}
.wpf-sun{fill:#fde68a;stroke:#eab308;stroke-width:1.5;}
.wpf-sunray{stroke:#eab308;stroke-width:2;stroke-linecap:round;}
.wpf-solar{fill:none;stroke:#eab308;stroke-width:6;stroke-dasharray:7 6;}
.wpf-verlust{fill:none;stroke:#b05a5a;stroke-width:6;stroke-dasharray:7 6;}
.wpf-store{fill:#fff;stroke:#cdb79a;stroke-width:1.5;}
.wpf-store-fill{fill:#f0d9b8;}
.wpf-store-val{font-size:12px;fill:#7a5b2a;text-anchor:middle;font-weight:600;}
.wpf-tank-div{stroke:#c7cdd8;stroke-width:1;stroke-dasharray:3 3;}
.wpf-tag-wp{fill:#9a6a2a;}
.wpf-tag-sol{fill:#b0502a;}
.wpf-wt{fill:none;stroke-width:2.4;stroke-linejoin:miter;stroke-linecap:round;}
.wpf-heizstab{fill:none;stroke:#9aa1ab;stroke-width:5;stroke-linecap:round;}
.wpf-heizstab.an{stroke:#d0402a;}
.wpf-heizstab-fl{fill:#aeb4bd;stroke:#8a909a;stroke-width:1;}
.wpf-heizstab-fl.an{fill:#e0a090;stroke:#c0503a;}
.wpf-heizstab-el{fill:none;stroke:#aeb4bd;stroke-width:2.5;stroke-linejoin:round;}
.wpf-heizstab-el.an{stroke:#d0402a;}
.wpf-fuehler{fill:#55607a;stroke:#fff;stroke-width:1;}
.wpf-kollektor{fill:#4a5663;stroke:#333c48;stroke-width:1.5;}
.wpf-kollektor.an{fill:#6a4a3a;stroke:#7a3f20;}
.wpf-koll-line{stroke:#aeb8c6;stroke-width:1.5;}
.wpf-pump-dir{fill:#e8732c;}
.wpf-l{text-anchor:start;}
.wpf-r{text-anchor:end;}

`;
