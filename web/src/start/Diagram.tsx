// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Energiefluss der Gesamtansicht: zeichnet Leistungen und Pfeile zwischen Netz, Haus, PV,
// Speicher, Auto und Wärmepumpe.

import { useEffect, useMemo, useRef, useState } from "react";
import { zahlText } from "../ui/chartUtils";
import type { Ausstattung } from "../rahmen/ausstattung";
import diagramSvg from "../diagram.svg?raw";
import { pos } from "./positions";
import type { FullState } from "../types";

const DIAGRAM_WIDTH = 800; // intrinsische Breite des Diagramms
const DIAGRAM_HOEHE = (DIAGRAM_WIDTH * 2629.636) / 2240.001;

// Ohne Energy Sharing fehlt der orange Pfeil. Seine Spur ist mit Fuge 82 Einheiten breit, um so viel rücken der
// hellgrüne und der rechte graue Pfeil nach innen. Beide sind danach das Spiegelbild der Pfeile links und liegen an
// derselben Stelle wie sonst der orange.
const orange = (a: Ausstattung) => a.abnehmer && (a.pv || a.speicher);

const ENG: Record<string, string> = {
  "flow-green":
    "M 1759.146,925.334 1710.146,964.834 H 1448.81 c -151,0 -273,-122 -273,-272 v -305 l 39.5,47 39.5,-47 v 305 c 0,106 87,193 194,193 H 1710.146 Z",
  "flow-grey-right":
    "M 1757.518,1090.334 1708.518,1050.834 H 1448.81 c -151,0 -273,122 -273,272 v 306 l 39.5,-47 39.5,47 v -306 c 0,-107 86,-193 193,-193 H 1708.518 Z",
};

// Zeichnung ohne das, was es im Haus nicht gibt. Fällt oben oder unten etwas weg, rückt der Rest zusammen.
function zeichnung(ausstattung: Ausstattung): string {
  const mitSpeicher = ausstattung.speicher;
  const weg = [
    !ausstattung.pv && ["flow-yellow", "flow-lightgrey"],
    !(ausstattung.pv && mitSpeicher) && ["flow-green"],
    !mitSpeicher && ["flow-grey-right", "flow-darkgreen"],
    !ausstattung.abnehmer && ["flow-grey-bottom"],
    !orange(ausstattung) && ["flow-orange-main"],
  ].flatMap((x) => x || []);

  let svgText = diagramSvg;
  for (const id of weg) svgText = svgText.replace(new RegExp(`<use xlink:href="#${id}"[^>]*></use>`, "g"), "");
  for (const [id, da] of [
    ["node-pv", ausstattung.pv],
    ["node-tank", ausstattung.tank],
    ["node-battery", mitSpeicher],
    ["node-households", ausstattung.abnehmer],
  ] as const) {
    if (!da) svgText = svgText.replace(new RegExp(`<g id="${id}">[\\s\\S]*?</g>`), "");
  }

  if (!orange(ausstattung)) {
    for (const [id, d] of Object.entries(ENG)) {
      svgText = svgText.replace(new RegExp(`(<g id="${id}">\\s*<path d=")[^"]*`), `$1${d}`);
    }
    // Das Kreuz ist jetzt schmaler: Haus, Strommast und Speicher auf seine Mitte setzen.
    svgText = svgText
      .replaceAll("1174.712", "1133.31")
      .replaceAll("1176.787", "1133.31")
      .replaceAll("1030.636", "1007.834");
  }

  // Der orange Pfeil hat zwei Zuflüsse, einen von der PV und einen vom Speicher.
  if (!ausstattung.pv)
    svgText = svgText.replace("m 1175.81,387.834 39.5,47 39.5,-47 V 2201", "m 1175.81,1499 h 79 V 2201");
  if (!mitSpeicher) svgText = svgText.replace(/<path d="M 1754\.93,1050\.834[^>]*><\/path>/, "");
  return `data:image/svg+xml,${encodeURIComponent(svgText)}`;
}

// Zahl mit fester Nachkommastelle wie Arduinos String(float) (2 Stellen).
// Robust gegen null/undefined/NaN, damit ein einzelner fehlender Wert
// nie das gesamte Rendering abbricht.
const zweiStellen = (n: number | null | undefined) => zahlText(Number.isFinite(n as number) ? (n as number) : 0, 2);
const ganzzahl = (n: number | null | undefined) =>
  Math.trunc(Number.isFinite(n as number) ? (n as number) : 0).toString();

export function Diagram({ state, ausstattung }: { state: FullState; ausstattung: Ausstattung }) {
  const bild = useMemo(
    () => zeichnung(ausstattung),
    [ausstattung.pv, ausstattung.speicher, ausstattung.tank, ausstattung.abnehmer],
  );
  const oben = ausstattung.pv || ausstattung.tank ? 0 : 240;
  const unten = ausstattung.abnehmer ? DIAGRAM_HOEHE : 760;
  const { live: livewerte, day: tageswerte, time } = state;
  const eng = !orange(ausstattung);

  // Responsive Skalierung: Diagramm bleibt intern 800px (Overlays sitzen
  // pixelgenau), wird aber per transform:scale auf die Containerbreite
  // heruntergerechnet. ResizeObserver ist zuverlässiger als CSS-vw-Einheiten.
  const wrapRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const element = wrapRef.current;
    if (!element) return;
    const update = () => {
      const w = element.clientWidth;
      setScale(Math.min(1, w / DIAGRAM_WIDTH));
    };
    update();
    const beobachter = new ResizeObserver(update);
    beobachter.observe(element);
    window.addEventListener("resize", update);
    return () => {
      beobachter.disconnect();
      window.removeEventListener("resize", update);
    };
  }, []);

  // Prognostizierter Rest-PV-Ertrag des heutigen Tages (aus gespeicherter
  // Prognose). Wird für die Anzeige unter dem Tagesertrag genutzt, alle 5 min
  // aktualisiert.
  const [restPvKwh, setRestPvKwh] = useState<number | null>(null);
  useEffect(() => {
    let abgebrochen = false;
    const load = () => {
      fetch("api/pvanlagen/prognose")
        .then((r) => (r.ok ? r.json() : null))
        .then((daten) => {
          if (abgebrochen) return;
          if (!daten?.ok || !daten.vorhanden) {
            setRestPvKwh(null);
            return;
          }
          // Skalierte Rest-Prognose nutzen, wenn die Einstellung aktiv ist und ein
          // Faktor vorliegt; sonst die unskalierte.
          const rest =
            daten.skalierungAktiv && typeof daten.remainingKwhSkaliert === "number"
              ? daten.remainingKwhSkaliert
              : daten.remainingKwh;
          setRestPvKwh(rest ?? null);
        })
        .catch(() => {
          if (!abgebrochen) setRestPvKwh(null);
        });
    };

    load();
    const wecker = setInterval(load, 5 * 60 * 1000);
    return () => {
      abgebrochen = true;
      clearInterval(wecker);
    };
  }, []);

  // Aggregierte Werte kommen jetzt fertig aus dem Backend (rollenbasiert).
  // gridPower: negativ = Einspeisung, positiv = Bezug.
  // pvDcPower (PV-Erzeuger mit Ziel DC-Batterieladung) wird abgezogen, da diese
  // Leistung in die Batterie geht und nicht im Haus verbraucht wird.
  const consumeNow = livewerte.pvPower - livewerte.pvDcPower + livewerte.gridPower + livewerte.batteryOutPower; // - l.batteryInPower;

  // Direkt im Haus verbrauchter PV-Anteil: AC-Erzeugung (ohne DC-Ladung)
  // abzüglich der Netzeinspeisung UND der AC-Batterieladung. Der DC-Ladeanteil
  // ist bereits ausgenommen (pvAc); die AC-Batterieladung (batteryInPower) geht
  // ebenfalls in den Speicher und zählt nicht als direkter Hausverbrauch.
  //
  // WICHTIG (§42c-Sharing): Der am Netzzähler gemessene Einspeiseanteil enthält
  // auch die Batterieleistung, die für externe §42c-Abnehmer ins Netz gespeist
  // wird (batteryTo42cPower). Diese stammt NICHT aus der PV und darf den
  // PV-Direktverbrauch nicht schmälern – sonst verschwindet der gelbe Pfeil,
  // sobald der Speicher fürs Sharing einspeist. Daher wird die abzuziehende
  // Einspeisung um den batteriebasierten Sharing-Anteil bereinigt.
  const pvAc = livewerte.pvPower - livewerte.pvDcPower;
  const battTo42c = Math.max(0, livewerte.batteryTo42cPower ?? 0);
  const einspeisungNow = livewerte.gridPower < 0 ? -livewerte.gridPower : 0;
  const pvEinspeisung = Math.max(0, einspeisungNow - battTo42c);
  const pvConsumePower = Math.max(0, pvAc - pvEinspeisung - Math.max(0, livewerte.batteryInPower));

  // Lädt ein Speicher über das Hausnetz, kommt der Strom je nach Lage aus der Sonne oder aus dem Netz.
  const ladeSonne = livewerte.pvDcPower + (livewerte.batteryInPvPower ?? 0);
  const ladeNetz = livewerte.batteryInPower - (livewerte.batteryInPvPower ?? 0);
  const ladeSonneTag = tageswerte.pvDcDay + (tageswerte.batteryInPvDay ?? 0);
  const ladeNetzTag = tageswerte.batteryInDay - (tageswerte.batteryInPvDay ?? 0);
  const pvGenNow = livewerte.pvPower;
  const pvGenDay = tageswerte.pvDay;
  // Direkt im Haus verbrauchter PV-Tagesertrag: AC-Erzeugung (ohne DC-Ladung)
  // abzüglich der Tageseinspeisung ins Netz.
  const pvConsumedDay = tageswerte.pvConsumedDayMonoton;

  // aktuelle Drosselung = jüngster Eintrag, falls < 100
  const lastDros = state.drosselungen[0]?.value ?? 101;

  return (
    <div
      ref={wrapRef}
      className="diagram-scaler"
      style={{ aspectRatio: `${DIAGRAM_WIDTH} / ${unten - oben}` }}
      onClick={() => {
        try {
          window.dispatchEvent(new Event("flux-close-folder"));
        } catch {
          /* ignore */
        }
      }}
    >
      <div
        className="diagram-inner"
        style={{
          position: "relative",
          width: DIAGRAM_WIDTH,
          color: "var(--c-diagramm, #000)",
          textAlign: "center",
          transform: `scale(${scale}) translateY(${-oben}px)`,
          transformOrigin: "top left",
        }}
      >
        <img src={bild} alt="" style={{ width: "100%" }} />

        {/* Alle Speicher mit SoC + vorzeichenbehafteter Leistung untereinander
          (AC1, AC2, DC1, …), ab der bisherigen SoC-Position, aber 10 px tiefer.
          SoC ohne Nachkommastellen; Leistung mit „/" angehängt (>0 laden, <0
          entladen). Fehlender Wert wird mit „—" markiert. */}
        {livewerte.batterySocs && livewerte.batterySocs.length > 0 && (
          <div style={{ ...pos("batterySoC"), top: 438, textAlign: "right" }}>
            {livewerte.batterySocs.map((b) => {
              const socTxt = b.soc != null ? `${Math.round(b.soc)}%` : "\u2014";
              const pwrTxt = b.power != null ? `${Math.round(b.power)}W` : "\u2014";
              return (
                <div key={b.label} style={{ whiteSpace: "nowrap", textAlign: "right" }}>
                  {b.label}: {socTxt} / {pwrTxt}
                </div>
              );
            })}
          </div>
        )}

        {/* PV->Batterie, direkt am Laderegler oder über das Hausnetz: hellgrüner Pfeil PV -> Batterie.
          Ladeleistung waagerecht im Pfeil nahe der Spitze (Batterie),
          Tagesenergie hochkant im vertikalen Pfeilstück am oberen Ende.
          Weiße Schrift, damit sie auf dem grünen Pfeil lesbar ist. */}
        {ladeSonne > 1 && (
          <div
            style={{
              ...pos("batteryCharging"),
              color: "#fff",
              fontSize: "var(--fs-diagram-value)",
              fontWeight: 600,
              whiteSpace: "nowrap",
            }}
          >
            {ganzzahl(ladeSonne)} W
          </div>
        )}
        {ladeSonneTag >= 0.01 && (
          <div
            style={{
              ...pos("batteryChargedDay"),
              ...(eng ? { left: 423 } : {}),
              color: "#fff",
              fontSize: "var(--fs-diagram-value)",
              fontWeight: 600,
              whiteSpace: "nowrap",
              writingMode: "vertical-rl",
            }}
          >
            {zweiStellen(ladeSonneTag)} kWh
          </div>
        )}
        {livewerte.batteryOutPower > 1 && (
          <div
            style={{
              ...pos("batteryFeedin"),
              color: "#fff",
              fontSize: "var(--fs-diagram-value)",
              fontWeight: 600,
              whiteSpace: "nowrap",
            }}
          >
            {ganzzahl(livewerte.batteryOutPower - livewerte.batteryTo42cPower)} W
          </div>
        )}
        {tageswerte.batteryOutDay >= 0.01 && (
          <div
            style={{
              ...pos("batteryFeedinDay"),
              color: "#fff",
              fontSize: "var(--fs-diagram-value)",
              fontWeight: 600,
              whiteSpace: "nowrap",
            }}
          >
            {zweiStellen(tageswerte.batteryOutDay - tageswerte.batteryTo42cEnergy)} kWh
          </div>
        )}

        {/* Batterie-Netzladung (batteryIn): grauer Pfeil Netz -> Batterie.
          Momentanleistung waagerecht im Pfeil nahe der Spitze (Batterie),
          Tagesenergie hochkant im vertikalen Pfeilstück am anderen Ende.
          Weiße Schrift, damit sie auf dem grauen Pfeil lesbar ist. */}
        {ladeNetz > 1 && (
          <div
            style={{
              ...pos("batteryInPower"),
              ...(eng ? { top: 384 } : {}),
              color: "#fff",
              fontSize: "var(--fs-diagram-value)",
              fontWeight: 600,
              whiteSpace: "nowrap",
            }}
          >
            {ganzzahl(ladeNetz)} W
          </div>
        )}
        {ladeNetzTag >= 0.01 && (
          <div
            style={{
              ...pos("batteryInDay"),
              ...(eng ? { left: 423 } : {}),
              color: "#fff",
              fontSize: "var(--fs-diagram-value)",
              fontWeight: 600,
              whiteSpace: "nowrap",
              writingMode: "vertical-rl",
            }}
          >
            {zweiStellen(ladeNetzTag)} kWh
          </div>
        )}

        {/* Verbrauch */}
        {consumeNow > 0 && <div style={pos("consume")}>{ganzzahl(consumeNow)} W</div>}
        {tageswerte.hausverbrauchDayMonoton > 0.01 && (
          <div style={pos("consumedDay")}>{zweiStellen(tageswerte.hausverbrauchDayMonoton)} kWh</div>
        )}

        {/* PV */}
        {lastDros < 100 && <div style={pos("pvDrosselt")}>&#9888; {zweiStellen(lastDros)} %</div>}
        {livewerte.pvPower > 0 && (
          <div style={{ ...pos("pvGenerating"), textAlign: "right", whiteSpace: "nowrap" }}>{ganzzahl(pvGenNow)} W</div>
        )}
        {pvGenDay > 0 && <div style={pos("pvGeneratedDay")}>{zweiStellen(pvGenDay)} kWh</div>}
        {ausstattung.pv && restPvKwh != null && restPvKwh >= 0.05 && (
          <div style={{ ...pos("pvRest"), textAlign: "right", whiteSpace: "nowrap" }}>
            <span className="sun-icon">☀️</span> Rest-Prognose: {zweiStellen(restPvKwh)} kWh
          </div>
        )}
        {pvConsumePower > 0 && (
          <div
            style={{
              ...pos("pvConsume"),
              color: "#fff",
              fontSize: "var(--fs-diagram-value)",
              fontWeight: 600,
              whiteSpace: "nowrap",
            }}
          >
            {ganzzahl(pvConsumePower)} W
          </div>
        )}
        {pvConsumedDay >= 0.01 && (
          <div
            style={{
              ...pos("pvConsumedDay"),
              color: "#fff",
              fontSize: "var(--fs-diagram-value)",
              fontWeight: 600,
              whiteSpace: "nowrap",
              writingMode: "vertical-rl",
            }}
          >
            {zweiStellen(pvConsumedDay)} kWh
          </div>
        )}
        {livewerte.gridPower + livewerte.sharing42cPowerNow < 0 && (
          <div
            style={{
              ...pos("pvFeedin"),
              color: "#fff",
              fontSize: "var(--fs-diagram-value)",
              fontWeight: 600,
              whiteSpace: "nowrap",
              writingMode: "vertical-rl",
            }}
          >
            {ganzzahl(livewerte.gridPower * -1 - livewerte.sharing42cPowerNow)} W
          </div>
        )}
        {tageswerte.gridDayEingespeist - livewerte.sharing42cEnergyDay >= 0.01 && (
          <div
            style={{
              ...pos("pvFeedinDay"),
              color: "#fff",
              fontSize: "var(--fs-diagram-value)",
              fontWeight: 600,
              whiteSpace: "nowrap",
              writingMode: "vertical-rl",
            }}
          >
            {zweiStellen(tageswerte.gridDayEingespeist - livewerte.sharing42cEnergyDay)} kWh
          </div>
        )}
        {/* Einspeisevergütung (pvEarnedDay) ausgeblendet – §42c separat unten:
      {d.tagesEinspeiseverguetung >= 0.01 && (
        <div style={{ ...pos("pvEarnedDay"), textAlign: "left", whiteSpace: "nowrap" }}>
          {f2(d.tagesEinspeiseverguetung)} €
        </div>
      )} */}

        {/* Netz */}
        {livewerte.gridPower > 0 && (
          <div
            style={{
              ...pos("grid"),
              color: "#fff",
              fontSize: "var(--fs-diagram-value)",
              fontWeight: 600,
              whiteSpace: "nowrap",
            }}
          >
            {ganzzahl(livewerte.gridPower)} W
          </div>
        )}
        {tageswerte.gridDayBezug >= 0.01 && (
          <div
            style={{
              ...pos("gridDay"),
              color: "#fff",
              fontSize: "var(--fs-diagram-value)",
              fontWeight: 600,
              whiteSpace: "nowrap",
              writingMode: "vertical-rl",
            }}
          >
            {zweiStellen(tageswerte.gridDayBezug)} kWh
          </div>
        )}
        {/* Netzbezugskosten am Pfeil ausgeblendet – Kostenaufstellung rechts:
      {d.gridDayBezug > 0.01 && (
        <div style={pos("gridCostsDay")}>
          {f2(d.tagesBezugskosten)} €
        </div>
      )} */}
        {livewerte.gridInTotal >= 0.01 && (
          <div style={pos("gridTotalIn")}>
            <span className="grid-arrow bezug">⬆️</span> {zweiStellen(livewerte.gridInTotal)} kWh
          </div>
        )}
        {livewerte.gridOutTotal >= 0.01 && (
          <div style={pos("gridTotalOut")}>
            <span className="grid-arrow einspeisung">⬇️</span> {zweiStellen(livewerte.gridOutTotal)} kWh
          </div>
        )}
        {(ausstattung.pv || ausstattung.speicher) && tageswerte.energyAutarkie > 0 && (
          <div style={{ ...pos("gridAutarkieDay"), textAlign: "right", whiteSpace: "nowrap" }}>
            Autarkie: {zweiStellen(tageswerte.energyAutarkie)} %
          </div>
        )}
        <div style={{ ...pos("gridCostsPerkWh"), textAlign: "right", whiteSpace: "nowrap" }}>
          Strompreis: {zweiStellen(state.effektiverStrompreis * 100)} ct/kWh
        </div>

        {/* Kostenaufstellung rechts neben dem Netzsymbol: Bezugskosten,
          Einspeisevergütung und §42c-Vergütung (beide senken die Kosten, daher
          negativ) sowie die resultierenden Tageskosten. Rechtsbündig. */}
        {tageswerte.tagesBezugskosten >= 0.01 && (
          <div style={{ ...pos("gridBezugskosten"), textAlign: "right", whiteSpace: "nowrap" }}>
            Bezugskosten: {zweiStellen(tageswerte.tagesBezugskosten)} &#8364;
          </div>
        )}
        {tageswerte.tagesEinspeiseverguetung >= 0.01 && (
          <div style={{ ...pos("gridEinspeiseverg"), textAlign: "right", whiteSpace: "nowrap" }}>
            Einspeisevergütung: -{zweiStellen(tageswerte.tagesEinspeiseverguetung)} &#8364;
          </div>
        )}
        {tageswerte.tagesSharingVerguetung >= 0.01 && (
          <div style={{ ...pos("gridSharingVerg"), textAlign: "right", whiteSpace: "nowrap" }}>
            §42c Vergütung: -{zweiStellen(tageswerte.tagesSharingVerguetung)} &#8364;
          </div>
        )}
        {Math.abs(
          tageswerte.tagesBezugskosten - tageswerte.tagesEinspeiseverguetung - tageswerte.tagesSharingVerguetung,
        ) >= 0.01 && (
          <div style={{ ...pos("gridCostsDaySum"), textAlign: "right", whiteSpace: "nowrap" }}>
            Tageskosten:{" "}
            {zweiStellen(
              tageswerte.tagesBezugskosten - tageswerte.tagesEinspeiseverguetung - tageswerte.tagesSharingVerguetung,
            )}{" "}
            &#8364;
          </div>
        )}

        {/* §42c Energy Sharing (orangener Pfeil Netz -> §42c-Haus):
          sharing42cPowerNow = durch eigene Einspeisung gedeckter Anteil,
          sharing42cPowerNowOther = vom Reststromlieferanten gedeckter Rest. */}
        {livewerte.sharing42cPowerNow > 0 && (
          <div
            style={{
              ...pos("sharing42cPower"),
              color: "#fff",
              fontSize: "var(--fs-diagram-value)",
              fontWeight: 600,
              whiteSpace: "nowrap",
              writingMode: "vertical-rl",
            }}
          >
            {ganzzahl(livewerte.sharing42cPowerNow)} W
          </div>
        )}
        {livewerte.sharing42cPowerNowOther > 0 && (
          <div
            style={{
              ...pos("sharing42cPowerOther"),
              color: "#fff",
              fontSize: "var(--fs-diagram-value)",
              fontWeight: 600,
              whiteSpace: "nowrap",
              writingMode: "vertical-rl",
            }}
          >
            {ganzzahl(livewerte.sharing42cPowerNowOther)} W
          </div>
        )}
        {livewerte.sharing42cEnergyDay > 0.01 && (
          <div
            style={{
              ...pos("sharing42cEnergyDay"),
              color: "#fff",
              fontSize: "var(--fs-diagram-value)",
              fontWeight: 600,
              whiteSpace: "nowrap",
              writingMode: "vertical-rl",
            }}
          >
            {zweiStellen(livewerte.sharing42cEnergyDay)} kWh
          </div>
        )}

        {tageswerte.pvTo42cEnergy >= 0.01 && (
          <div
            style={{
              ...pos("pvTo42cEnergy"),
              color: "#fff",
              fontSize: "var(--fs-diagram-value)",
              fontWeight: 600,
              whiteSpace: "nowrap",
              writingMode: "vertical-rl",
            }}
          >
            {zweiStellen(tageswerte.pvTo42cEnergy)} kWh
          </div>
        )}
        {livewerte.pvTo42cPower > 0 && (
          <div
            style={{
              ...pos("pvTo42cPower"),
              color: "#fff",
              fontSize: "var(--fs-diagram-value)",
              fontWeight: 600,
              whiteSpace: "nowrap",
              writingMode: "vertical-rl",
            }}
          >
            {ganzzahl(livewerte.pvTo42cPower)} W
          </div>
        )}
        {tageswerte.batteryTo42cEnergy >= 0.01 && (
          <div
            style={{
              ...pos("batteryTo42cEnergy"),
              color: "#fff",
              fontSize: "var(--fs-diagram-value)",
              fontWeight: 600,
              whiteSpace: "nowrap",
            }}
          >
            {zweiStellen(tageswerte.batteryTo42cEnergy)} kWh
          </div>
        )}
        {livewerte.batteryTo42cPower > 0 && (
          <div
            style={{
              ...pos("batteryTo42cPower"),
              color: "#fff",
              fontSize: "var(--fs-diagram-value)",
              fontWeight: 600,
              whiteSpace: "nowrap",
            }}
          >
            {ganzzahl(livewerte.batteryTo42cPower)} W
          </div>
        )}

        {/* §42c-Vergütung ausgeblendet:
      {d.tagesSharingVerguetung >= 0.01 && (
        <div style={{ ...pos("sharing42cVerguetung"), textAlign: "left", whiteSpace: "nowrap" }}>
          {f2(d.tagesSharingVerguetung)} €
        </div>
      )} */}

        {/* Wasser / Zeit */}
        {(livewerte.tankUpTemp ?? 0) > 1 && (
          <div style={pos("waterUp")}>&#128167; {zweiStellen(livewerte.tankUpTemp)} &#8451;</div>
        )}
        {(livewerte.tankDownTemp ?? 0) > 1 && (
          <div style={pos("waterDown")}>&#x1F321; {zweiStellen(livewerte.tankDownTemp)} &#8451;</div>
        )}
        <div
          style={{ ...pos("time"), ...(oben ? { top: oben + 10 } : {}), ...(ausstattung.tank ? {} : { right: 20 }) }}
        >
          {time}
        </div>
      </div>
    </div>
  );
}
