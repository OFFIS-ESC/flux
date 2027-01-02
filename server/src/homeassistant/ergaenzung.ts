// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Fehlende Größen bei Geräten aus Home Assistant ergänzen.
//
// Viele melden dort nur eine von beiden: Steckdosen im Energie-Dashboard oft nur Kilowattstunden,
// Zähler mancher Hersteller nur Watt. Für die Auswertungen braucht FLUX beides.
//   nur Leistung   FLUX führt einen eigenen Zählerstand und schreibt ihn mit der Leistung fort.
//   nur Zähler     Der Zuwachs wird gebucht, die angezeigte Leistung ist daraus gemittelt. Zum
//                  Regeln taugt sie nicht, das verhindert isFreshForControl().

import * as db from "../db.js";
import type { Metric, SourceConfig } from "../quellen/sources.js";
import { ausZaehler, bucheEnergie } from "../poller/viertelstunden.js";

type Werte = Partial<Record<Metric, number>>;
const hat = (s: SourceConfig, m: Metric) => (s.fields ?? []).some((f) => f.metric === m);
const istAktiv = (s: SourceConfig) => s.enabled !== false;

const leistung = new Map<string, { w: number; ts: number; gesichert: number }>();
const stand = new Map<string, number>();

// Eigener Zählerstand in kWh. Nach einer Lücke zählen höchstens zehn Minuten.
function zaehle(
  id: string,
  art: string,
  watt: number,
  vor: { w: number; ts: number } | undefined,
  jetzt: number,
  sichern: boolean,
): number {
  const k = `ha.e.${id}.${art}`;
  const alt = stand.get(k) ?? db.getReset(k, 0);
  const neu = alt + (vor && watt > 0 ? ((watt / 1000) * Math.min(jetzt - vor.ts, 600_000)) / 3_600_000 : 0);
  stand.set(k, neu);
  if (sichern) db.setReset(k, neu);
  return neu;
}

function ausLeistung(quelle: SourceConfig, alle: SourceConfig[], werte: Werte, jetzt: number): void {
  const aktuelleLeistung = werte.power;
  if (aktuelleLeistung == null) return;
  const woanders = (m: Metric) => alle.some((x) => x.id !== quelle.id && x.role === "grid" && istAktiv(x) && hat(x, m));
  const vor = leistung.get(quelle.id);
  const sichern = !vor || jetzt - vor.gesichert > 60_000;
  const vorigeLeistung = vor?.w ?? aktuelleLeistung;
  const zaehleMit = (art: string, watt: number) => zaehle(quelle.id, art, watt, vor, jetzt, sichern);
  if (quelle.role === "grid") {
    if (!hat(quelle, "gridInTotal") && !woanders("gridInTotal")) werte.gridInTotal = zaehleMit("ein", vorigeLeistung);
    if (!hat(quelle, "gridOutTotal") && !woanders("gridOutTotal"))
      werte.gridOutTotal = zaehleMit("aus", -vorigeLeistung);
  } else if (quelle.role === "grid42c") {
    if (!hat(quelle, "gridInTotal")) werte.gridInTotal = zaehleMit("ein", vorigeLeistung);
  } else if (quelle.role === "pv" || quelle.role === "batteryIn") {
    if (!hat(quelle, "energyTotal")) werte.energyTotal = zaehleMit("ein", vorigeLeistung);
  } else if (quelle.role === "batteryOut") {
    if (!hat(quelle, "energyTotal") && !hat(quelle, "energyReturnTotal"))
      werte.energyTotal = zaehleMit("ein", vorigeLeistung);
  } else if (quelle.role === "acBattery" && !hat(quelle, "energyTotal") && !hat(quelle, "energyReturnTotal")) {
    werte.energyReturnTotal = zaehleMit("aus", -vorigeLeistung);
    werte.energyTotal = zaehleMit("ein", vorigeLeistung) + werte.energyReturnTotal;
  } else {
    return;
  }

  leistung.set(quelle.id, { w: aktuelleLeistung, ts: jetzt, gesichert: sichern ? jetzt : vor!.gesichert });
}

// Zählerstand beobachten: Zuwachs seit der letzten Änderung und mittlere Leistung in dieser Zeit.
interface Lauf {
  stand: number;
  ts: number;
  w: number;
  dauer: number;
}

const lauf = new Map<string, Lauf>();

function beobachte(
  schluessel: string,
  neu: number,
  jetzt: number,
  buche?: (kwh: number, von: number, bis: number) => void,
): number {
  let bisher = lauf.get(schluessel);
  if (!bisher) {
    const s = db.getReset(`ha.z.${schluessel}`, -1);
    const ts = db.getReset(`ha.zt.${schluessel}`, 0);
    bisher =
      s >= 0 && jetzt - ts < 3_600_000 ? { stand: s, ts, w: 0, dauer: 0 } : { stand: neu, ts: jetzt, w: 0, dauer: 0 };
    lauf.set(schluessel, bisher);
  }

  const merke = () => {
    db.setReset(`ha.z.${schluessel}`, bisher!.stand);
    db.setReset(`ha.zt.${schluessel}`, bisher!.ts);
  };
  if (db.getReset(`ha.zt.${schluessel}`, 0) === 0) merke();
  // Ein Tageszähler beginnt neu. Eine 0 kann auch ein Aussetzer sein und ändert deshalb nichts.
  if (neu !== bisher.stand && neu > 0) {
    const kwh = neu > bisher.stand ? neu - bisher.stand : neu < bisher.stand * 0.5 ? neu : 0;
    const von = Math.max(bisher.ts, jetzt - 3_600_000);
    const stunden = Math.max(1, jetzt - von) / 3_600_000;
    const gut = kwh > 0 && kwh / Math.max(stunden, 1 / 60) <= 100;
    if (gut) {
      buche?.(kwh, Math.min(von, jetzt - 1000), jetzt);
      bisher.w = (kwh / Math.max(stunden, 1 / 360)) * 1000;
      bisher.dauer = jetzt - von;
    } else {
      bisher.w = 0;
      bisher.dauer = 0;
    }

    bisher.stand = neu;
    bisher.ts = jetzt;
    merke();
  }

  return jetzt - bisher.ts > Math.max(120_000, bisher.dauer * 2) ? 0 : bisher.w; // länger still als üblich: Gerät ist aus
}

function ausStand(quelle: SourceConfig, alle: SourceConfig[], werte: Werte, jetzt: number): boolean {
  const beobachteMit = (art: string, x: number | undefined, buche?: (kwh: number, von: number, bis: number) => void) =>
    x == null ? 0 : beobachte(`${quelle.id}.${art}`, x, jetzt, buche);

  if ((quelle.role === "consumer" || quelle.role === "evcc") && werte.energyTotal != null) {
    werte.power = beobachteMit("e", werte.energyTotal, (k, a, z) => bucheEnergie("verbrauch", quelle.id, k, a, z));
  } else if (quelle.role === "pv" && werte.energyTotal != null) {
    werte.power = beobachteMit("e", werte.energyTotal, (k, a, z) => bucheEnergie("pv", quelle.id, k, a, z));
  } else if (quelle.role === "acBattery" && werte.energyTotal != null) {
    const aus = beobachteMit("aus", werte.energyReturnTotal);
    werte.power = Math.max(0, beobachteMit("e", werte.energyTotal) - aus) - aus;
  } else if (
    quelle.role === "grid" &&
    werte.gridInTotal != null &&
    !alle.some((x) => x.id !== quelle.id && x.role === "grid" && istAktiv(x) && (x.powerSourceId || hat(x, "power")))
  ) {
    werte.power = beobachteMit("ein", werte.gridInTotal) - beobachteMit("aus", werte.gridOutTotal);
  } else {
    return false;
  }

  return true;
}

// Fehlende Leistung oder fehlenden Zählerstand in `werte` ergänzen, direkt nach dem Lesen der Quelle.
export function ergaenze(quelle: SourceConfig, alle: SourceConfig[], werte: Werte, jetzt = Date.now()): void {
  if (quelle.powerSourceId || hat(quelle, "power")) {
    ausZaehler.delete(quelle.id);
    if (!quelle.powerSourceId) ausLeistung(quelle, alle, werte, jetzt);
    return;
  }

  if (ausStand(quelle, alle, werte, jetzt)) {
    ausZaehler.add(quelle.id);
  } else {
    ausZaehler.delete(quelle.id);
  }
}
