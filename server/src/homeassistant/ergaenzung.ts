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
import type { Metric, SourceConfig } from "../sources.js";
import { ausZaehler, bucheEnergie } from "../poller/viertelstunden.js";

type Werte = Partial<Record<Metric, number>>;
const hat = (s: SourceConfig, m: Metric) => (s.fields ?? []).some((f) => f.metric === m);
const an = (s: SourceConfig) => s.enabled !== false;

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

function ausLeistung(s: SourceConfig, alle: SourceConfig[], v: Werte, jetzt: number): void {
  const p = v.power;
  if (p == null) return;
  const woanders = (m: Metric) => alle.some((x) => x.id !== s.id && x.role === "grid" && an(x) && hat(x, m));
  const vor = leistung.get(s.id);
  const sichern = !vor || jetzt - vor.gesichert > 60_000;
  const w = vor?.w ?? p;
  const z = (art: string, watt: number) => zaehle(s.id, art, watt, vor, jetzt, sichern);
  if (s.role === "grid") {
    if (!hat(s, "gridInTotal") && !woanders("gridInTotal")) v.gridInTotal = z("ein", w);
    if (!hat(s, "gridOutTotal") && !woanders("gridOutTotal")) v.gridOutTotal = z("aus", -w);
  } else if (s.role === "grid42c") {
    if (!hat(s, "gridInTotal")) v.gridInTotal = z("ein", w);
  } else if (s.role === "pv" || s.role === "batteryIn") {
    if (!hat(s, "energyTotal")) v.energyTotal = z("ein", w);
  } else if (s.role === "batteryOut") {
    if (!hat(s, "energyTotal") && !hat(s, "energyReturnTotal")) v.energyTotal = z("ein", w);
  } else if (s.role === "acBattery" && !hat(s, "energyTotal") && !hat(s, "energyReturnTotal")) {
    v.energyReturnTotal = z("aus", -w);
    v.energyTotal = z("ein", w) + v.energyReturnTotal;
  } else {
    return;
  }

  leistung.set(s.id, { w: p, ts: jetzt, gesichert: sichern ? jetzt : vor!.gesichert });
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
  k: string,
  neu: number,
  jetzt: number,
  buche?: (kwh: number, von: number, bis: number) => void,
): number {
  let l = lauf.get(k);
  if (!l) {
    const s = db.getReset(`ha.z.${k}`, -1);
    const ts = db.getReset(`ha.zt.${k}`, 0);
    l = s >= 0 && jetzt - ts < 3_600_000 ? { stand: s, ts, w: 0, dauer: 0 } : { stand: neu, ts: jetzt, w: 0, dauer: 0 };
    lauf.set(k, l);
  }

  const merke = () => {
    db.setReset(`ha.z.${k}`, l!.stand);
    db.setReset(`ha.zt.${k}`, l!.ts);
  };
  if (db.getReset(`ha.zt.${k}`, 0) === 0) merke();
  // Ein Tageszähler beginnt neu. Eine 0 kann auch ein Aussetzer sein und ändert deshalb nichts.
  if (neu !== l.stand && neu > 0) {
    const kwh = neu > l.stand ? neu - l.stand : neu < l.stand * 0.5 ? neu : 0;
    const von = Math.max(l.ts, jetzt - 3_600_000);
    const h = Math.max(1, jetzt - von) / 3_600_000;
    const gut = kwh > 0 && kwh / Math.max(h, 1 / 60) <= 100;
    if (gut) {
      buche?.(kwh, Math.min(von, jetzt - 1000), jetzt);
      l.w = (kwh / Math.max(h, 1 / 360)) * 1000;
      l.dauer = jetzt - von;
    } else {
      l.w = 0;
      l.dauer = 0;
    }

    l.stand = neu;
    l.ts = jetzt;
    merke();
  }

  return jetzt - l.ts > Math.max(120_000, l.dauer * 2) ? 0 : l.w; // länger still als üblich: Gerät ist aus
}

function ausStand(s: SourceConfig, alle: SourceConfig[], v: Werte, jetzt: number): boolean {
  const b = (art: string, x: number | undefined, buche?: (kwh: number, von: number, bis: number) => void) =>
    x == null ? 0 : beobachte(`${s.id}.${art}`, x, jetzt, buche);

  if ((s.role === "consumer" || s.role === "evcc") && v.energyTotal != null) {
    v.power = b("e", v.energyTotal, (k, a, z) => bucheEnergie("verbrauch", s.id, k, a, z));
  } else if (s.role === "pv" && v.energyTotal != null) {
    v.power = b("e", v.energyTotal, (k, a, z) => bucheEnergie("pv", s.id, k, a, z));
  } else if (s.role === "acBattery" && v.energyTotal != null) {
    const aus = b("aus", v.energyReturnTotal);
    v.power = Math.max(0, b("e", v.energyTotal) - aus) - aus;
  } else if (
    s.role === "grid" &&
    v.gridInTotal != null &&
    !alle.some((x) => x.id !== s.id && x.role === "grid" && an(x) && (x.powerSourceId || hat(x, "power")))
  ) {
    v.power = b("ein", v.gridInTotal) - b("aus", v.gridOutTotal);
  } else {
    return false;
  }

  return true;
}

// Fehlende Leistung oder fehlenden Zählerstand in `v` ergänzen, direkt nach dem Lesen der Quelle.
export function ergaenze(s: SourceConfig, alle: SourceConfig[], v: Werte, jetzt = Date.now()): void {
  if (s.powerSourceId || hat(s, "power")) {
    ausZaehler.delete(s.id);
    if (!s.powerSourceId) ausLeistung(s, alle, v, jetzt);
    return;
  }

  if (ausStand(s, alle, v, jetzt)) {
    ausZaehler.add(s.id);
  } else {
    ausZaehler.delete(s.id);
  }
}
