// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Zählerstände zu Viertelstundenwerten verrechnen.

import * as db from "../db.js";
import { is42cRole, type SourceConfig } from "../quellen/sources.js";
import type { ConsumerEntry, ViertelstundeEntry } from "../types.js";
import { batteryOutMeter, energyMetricOf, lastRead } from "./messwerte.js";
import { lastCurTotals } from "./tageswerte.js";
import { now, sourceEnabled, sources } from "./zustand.js";

// Ende (obere Grenze) der aktuellen Viertelstunde als ISO-Local "YYYY-MM-DDTHH:MM".
export function viertelstundenEnde(d: Date): string {
  const mins = d.getMinutes();
  const slot = Math.floor(mins / 15) * 15 + 15;
  const dd = new Date(d);
  dd.setMinutes(slot, 0, 0);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${dd.getFullYear()}-${p(dd.getMonth() + 1)}-${p(dd.getDate())}T${p(dd.getHours())}:${p(dd.getMinutes())}`;
}

// --- Viertelstunden-Energieerfassung (Variante 2: aus Zählerdifferenzen) ---
// Methodik je abgeschlossener Viertelstunde:
//   eingespeist = Δ gridOut
//   bezogen     = Δ gridIn
//   verbrauch   = Δ pvTotal − Δ pvDcTotal + Δ batteryOutTotal − eingespeist + bezogen
// Der DC-Ladeanteil (Δ pvDcTotal) wird abgezogen, da diese Energie in die
// Batterie geladen und nicht im Haus verbraucht wird (sie kommt erst über
// batteryOut zurück und wird dann gezählt).
// Alle Δ mit Rücksprung-Schutz: springt ein Zähler zurück (aktuell < Anker),
// wird die Differenz dieser Größe für diese Viertelstunde 0 (statt negativ).
// Anker + laufender Slot werden in der resets-Tabelle gehalten, damit ein
// Neustart die laufende Viertelstunde nicht verfälscht.
export const VS_ANCHOR = {
  slot: "vs.slot", // verankerter Viertelstunden-Index (Minuten seit Epoche / 15)
  gridIn: "vs.gridIn",
  gridOut: "vs.gridOut",
  // PV, pvDc und Batterie werden PRO QUELLE verankert (vs.pv.<id> usw.), siehe
  // sumPerSourceVsDiff – kein globaler Summen-Anker mehr.
};

// Verbraucher-Energie durch Zeitintegration der Momentanleistung. Verbraucher
// liefern nur power (W), keinen Energiezähler – daher integrieren wir über die
// reale Zeit. consumerVsAccum sammelt die kWh der laufenden Viertelstunde je
// Gerät (beim VS-Wechsel weggeschrieben und geleert).
export const consumerVsAccum: Record<string, number> = {};
let lastConsumerTick = 0;

// Liefert die bisher in der LAUFENDEN Viertelstunde aufgelaufene Energie (kWh)
// eines Verbrauchers – für die Anzeige des angefangenen Slots im Tagesverlauf,
// bevor er beim VS-Wechsel weggeschrieben wird. Der zugehörige Slot-Index (0..95)
// wird mitgeliefert, damit die UI den Wert an der richtigen Stelle zeigt.
export function getConsumerCurrentSlot(id: string): { slotIndex: number; kwh: number } {
  const now = new Date();
  const minutes = now.getHours() * 60 + now.getMinutes();
  const slotIndex = Math.floor(minutes / 15);
  return { slotIndex, kwh: consumerVsAccum[id] ?? 0 };
}

// Tagessummen der bereits weggeschriebenen Verbraucher-Viertelstunden (heute),
// kurz gecacht (ein aggregate-Lauf fragt sonst je Verbraucher neu ab).
let consumerDaySumsCache: { date: string; ms: number; sums: Record<string, number> } | null = null;

// Heutiger Verbrauch aller Geräte (kWh), die laufende Viertelstunde eingeschlossen.
export function consumerDaySumsToday(): Record<string, number> {
  const heute = now().date;
  const nowMs = Date.now();
  if (consumerDaySumsCache && consumerDaySumsCache.date === heute && nowMs - consumerDaySumsCache.ms < 2000) {
    return consumerDaySumsCache.sums;
  }
  const { von, bis } = db.dayBounds(heute);
  const sums = db.getConsumerDaySums(von, bis);
  consumerDaySumsCache = { date: heute, ms: nowMs, sums };
  return sums;
}

// Quellen, deren Leistung nur aus dem Zählerstand gemittelt ist. Ihre Energie bucht
// bucheEnergie() aus dem Zähler, sie dürfen nicht zusätzlich integriert werden.
export const ausZaehler = new Set<string>();

// Verteilt einen Zuwachs des Zählers gleichmäßig auf die Zeit, in der er entstanden ist.
export function bucheEnergie(art: "verbrauch" | "pv", id: string, kwh: number, von: number, bis: number): void {
  const VIERTELSTUNDE = 900_000;
  const offen = db.getReset(VS_ANCHOR.slot, Math.floor(bis / VIERTELSTUNDE));
  const accum = art === "pv" ? pvVsAccum : consumerVsAccum;
  const dauer = Math.max(1, bis - von);
  for (let slot = Math.floor(von / VIERTELSTUNDE); slot <= Math.floor((bis - 1) / VIERTELSTUNDE); slot++) {
    const teil =
      (kwh * Math.max(0, Math.min(bis, (slot + 1) * VIERTELSTUNDE) - Math.max(von, slot * VIERTELSTUNDE))) / dauer;
    if (!(teil > 0)) continue;
    if (slot >= offen) {
      accum[id] = (accum[id] ?? 0) + teil;
    } else if (art === "pv") {
      db.savePvViertelstunde(slotEndIso(slot), id, teil, true);
    } else {
      db.saveConsumerViertelstunde(slotEndIso(slot), id, teil, true);
    }
  }
}

// Integriert die aktuellen Verbraucherleistungen in die VS-Akkumulatoren.
// Normale Verbraucher: nur positive Leistung (Verbrauch). Bidirektionale
// Speicher (AC-Batterie): Bezug (power>0) und Einspeisung (power<0) werden
// GETRENNT akkumuliert – der Einspeiseanteil unter der abgeleiteten ID
// "<id>::feedin", damit im Chart beide Richtungen ohne Saldierung darstellbar
// sind.
export function accumulateConsumers(consumers: ConsumerEntry[]): void {
  const nowMs = Date.now();
  if (lastConsumerTick > 0) {
    const dtH = (nowMs - lastConsumerTick) / 3_600_000;
    if (dtH > 0 && dtH < 0.5) {
      for (const verbraucher of consumers) {
        if (ausZaehler.has(verbraucher.id) && !verbraucher.bidirectional) continue;
        if (verbraucher.bidirectional) {
          if (verbraucher.power > 0) {
            consumerVsAccum[verbraucher.id] = (consumerVsAccum[verbraucher.id] ?? 0) + (verbraucher.power / 1000) * dtH;
          } else if (verbraucher.power < 0) {
            const fid = `${verbraucher.id}::feedin`;
            consumerVsAccum[fid] = (consumerVsAccum[fid] ?? 0) + (-verbraucher.power / 1000) * dtH;
          }
        } else if (verbraucher.power > 0) {
          consumerVsAccum[verbraucher.id] = (consumerVsAccum[verbraucher.id] ?? 0) + (verbraucher.power / 1000) * dtH;
        }
      }
    }
  }

  lastConsumerTick = nowMs;
}

// PV-Ertrag je Anlage in der laufenden Viertelstunde (kWh), analog zu den
// Verbrauchern. Beim VS-Wechsel weggeschrieben und geleert.
const pvVsAccum: Record<string, number> = {};
let lastPvTick = 0;

// Ertrag seit dem letzten Aufruf aus der Leistung (W) aufsummieren.
export function accumulatePv(erzeuger: Array<{ id: string; power: number }>): void {
  const nowMs = Date.now();
  if (lastPvTick > 0) {
    const dtH = (nowMs - lastPvTick) / 3_600_000;
    if (dtH > 0 && dtH < 0.5) {
      for (const p of erzeuger) {
        if (p.power > 0) pvVsAccum[p.id] = (pvVsAccum[p.id] ?? 0) + (p.power / 1000) * dtH;
      }
    }
  }

  lastPvTick = nowMs;
}

// Aufgelaufener PV-Ertrag der laufenden Viertelstunde je Anlage (für die Anzeige
// des angefangenen Slots im Tagesverlauf).
export function getPvCurrentSlot(id: string): { slotIndex: number; kwh: number } {
  const now = new Date();
  const minutes = now.getHours() * 60 + now.getMinutes();
  const slotIndex = Math.floor(minutes / 15);
  return { slotIndex, kwh: pvVsAccum[id] ?? 0 };
}

// laufender Viertelstunden-Index aus einem Date (lokal, 15-Minuten-Raster)
function slotIndex(d: Date): number {
  return Math.floor(d.getTime() / 1000 / 60 / 15);
}

// Ende-Zeitstempel eines Slots als lokaler ISO-String YYYY-MM-DDTHH:MM
export function slotEndIso(slot: number): string {
  const end = new Date((slot + 1) * 15 * 60 * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${end.getFullYear()}-${p(end.getMonth() + 1)}-${p(end.getDate())}T${p(end.getHours())}:${p(end.getMinutes())}`;
}

// Rücksprung-sichere Differenz
// Erststart-sichere Viertelstunden-Differenz pro Zähler.
// Analog zu dayDiff: Bevor ein Zähler-Anker seit Programmstart einmal frisch
// gesetzt wurde, liefert er 0 – so kann ein erst spät (z. B. nachts gar nicht)
// auslesbarer Wechselrichter beim ersten Wert niemals seinen kompletten
// historischen Zählerstand als Viertelstundenertrag verbuchen. Der Anker wird
// beim ersten verfügbaren Wert (>0) auf den aktuellen Stand gesetzt; ab dann
// wird der reguläre Zuwachs gezählt. Fehlt der Wert (Quelle nicht lesbar),
// bleibt der Anker ununberührt und die Differenz ist 0.
export const vsReanchored = new Set<string>();
// Zählt je Anker, wie viele aufeinanderfolgende Viertelstunden der Messwert
// unter dem Anker lag (ohne echten Reset auf ~0). Ein einzelner Rückgang kann
// eine Fehlmessung sein; ein ANHALTENDER Rückgang (mehrere VS) ist dagegen ein
// legitimer dauerhafter Rücksprung des zugrunde liegenden Zählerstands (z.B.
// emulierte §42c-Quelle nach Skalierungsänderung) -> dann neu verankern, damit
// nicht über Monate 0-Werte geliefert werden.
const vsBackwardCount = new Map<string, number>();
const VS_BACKWARD_REANCHOR = 3; // nach so vielen VS in Folge unter Anker: neu verankern

function vsDiff(anchorKey: string, current: number | undefined): number {
  // Kein Messwert vorhanden (Quelle gerade nicht lesbar): nichts beitragen,
  // Anker unverändert lassen (wird nachgeholt, sobald wieder Werte kommen).
  if (current == null) return 0;
  if (!vsReanchored.has(anchorKey)) {
    if (current > 0) {
      vsReanchored.add(anchorKey);
      db.setReset(anchorKey, current); // auf aktuellen Stand verankern
    }
    return 0; // erster Wert seit Start: kein Altbestand zählen
  }

  const anchor = db.getReset(anchorKey, -1);
  if (anchor < 0) {
    db.setReset(anchorKey, current);
    return 0;
  }
  // Kleine Toleranz gegen Fließkomma-/Messrauschen: Ein Rückgang von wenigen
  // Wh (z.B. 30.5524 -> 30.5519 kWh) ist kein echter Zähler-Rücksprung, sondern
  // Rundungs-/Messrauschen – auf 3 Nachkommastellen sehen beide Werte identisch
  // aus. Ohne Toleranz würde ein solcher Mikro-Rückgang über mehrere
  // Viertelstunden fälschlich eine Neuverankerung auslösen. 1 Wh Toleranz.
  const NOISE_KWH = 0.001;
  if (current >= anchor - NOISE_KWH) {
    const diff = Math.max(0, current - anchor);
    if (current > anchor) db.setReset(anchorKey, current); // Anker nur vorwärts nachführen
    vsBackwardCount.delete(anchorKey); // normaler Verlauf -> Rückwärts-Zähler weg
    return diff;
  }

  // current < anchor: entweder (a) vorübergehende Fehlmeldung 0 (z.B. ein
  // Wechselrichter meldet nachts 0 statt seines Gesamtstands) ODER (b) ein
  // echter Zähler-Reset (Shelly-Neustart -> Zähler beginnt wieder bei 0).
  //  - Fall (a): typischerweise EXAKT 0. Anker halten, 0 beitragen; beim
  //    nächsten echten Wert springt die Quelle auf ihren Gesamtstand zurück und
  //    darf diesen NICHT als Viertelstundenwert einschleusen.
  //  - Fall (b): der neue Stand ist positiv und klein und zählt von dort hoch.
  //    Dann ist dieser neue Stand selbst der Zuwachs seit dem Reset -> zählen,
  //    damit die in dieser VS geflossene Energie nicht verlorengeht.
  // Ein Reset wird nur angenommen, wenn der neue Stand DEUTLICH unter dem Anker
  // liegt (echter Rücksprung auf ~0), nicht bei einem kleinen Rückgang – so kann
  // eine einzelne Fehlmessung knapp unter dem Anker den Anker nicht nach unten
  // ziehen und beim Folgewert keinen Scheinzuwachs erzeugen.
  const wirktWieReset = current > 0 && current < anchor * 0.5;
  if (wirktWieReset) {
    db.addLog(
      db.LOG_LEVELS.debug,
      "poller",
      `Zaehler-Ruecksetzung (Viertelstunde) erkannt: ${anchorKey} von ${anchor.toFixed(3)} kWh auf ${current.toFixed(3)} kWh zurueckgesetzt; Zuwachs seit Reset wird weitergezaehlt.`,
    );

    db.setReset(anchorKey, current); // ab dem Reset-Stand neu weiterzählen
    vsBackwardCount.delete(anchorKey);
    return current;
  }

  // Kleiner/mittlerer Rückgang (zwischen ~50% und 100% des Ankers): kann eine
  // einzelne Fehlmessung sein -> zunächst Anker halten, 0 beitragen. Hält der
  // Rückgang aber über mehrere Viertelstunden an, ist es ein dauerhafter
  // Rücksprung des Zählerstands (z.B. §42c-Emu nach Skalierungsänderung) -> dann
  // neu verankern, damit nicht über Monate 0-Werte geliefert werden.
  const cnt = (vsBackwardCount.get(anchorKey) ?? 0) + 1;
  vsBackwardCount.set(anchorKey, cnt);
  if (cnt >= VS_BACKWARD_REANCHOR) {
    db.addLog(
      db.LOG_LEVELS.info,
      "poller",
      `Anhaltender Zaehler-Ruecksprung: ${anchorKey} liegt seit ${cnt} Viertelstunden unter dem Anker (${anchor.toFixed(3)} kWh, aktuell ${current.toFixed(3)} kWh) – Anker wird auf den aktuellen Stand neu gesetzt.`,
    );

    db.setReset(anchorKey, current);
    vsBackwardCount.delete(anchorKey);
    return 0; // in dieser VS noch nichts beitragen; ab jetzt zählt es wieder ab 0
  }

  return 0; // Ausfall/Fehlmeldung/kleiner Rückgang: Anker halten, nichts beitragen
}

// Viertelstunden-Delta einer Energie-Rolle, PRO QUELLE verankert und summiert.
// Wichtig gegenüber einem globalen Summen-Anker: Kommt eine einzelne Quelle
// (z.B. ein morgens wieder erreichbarer Wechselrichter) neu hinzu, verankert sie
// sich beim ersten eigenen Wert selbst und trägt 0 bei – ihr historischer
// Gesamtzählerstand kann so nicht als Viertelstundenwert der Summe erscheinen.
// key(id) bildet den quellenspezifischen Anker-Key.
function sumPerSourceVsDiff(
  predicate: (s: SourceConfig) => boolean,
  key: (id: string) => string,
  // Optionaler Endstand je Quelle (Slot-Snapshot). Fehlt er, wird der aktuelle
  // lastRead-Wert genutzt.
  endValues?: Record<string, number | undefined>,
): number {
  let sum = 0;
  for (const s of sources) {
    if (!sourceEnabled(s)) continue;
    if (!predicate(s)) continue;
    // Live-Fallback (kein Snapshot): batteryOut liest je nach Variante den
    // richtigen Einspeisezähler (bidirektional -> energyReturnTotal), alle
    // anderen Rollen energyTotal wie bisher.
    const live = s.role === "batteryOut" ? batteryOutMeter(s) : lastRead[s.id]?.values.energyTotal;
    const e = endValues ? endValues[s.id] : live;
    sum += vsDiff(key(s.id), e);
  }

  return sum;
}

// Schlüssel für den Zählerstand einer PV-Anlage zu Beginn der Viertelstunde.
export const vsPvKey = (id: string) => `vs.pv.${id}`;
// Wie vsPvKey, für PV am Gleichstromeingang eines Speichers.
export const vsPvDcKey = (id: string) => `vs.pvDc.${id}`;
// Wie vsPvKey, für den abgegebenen Strom eines Speichers.
export const vsBattKey = (id: string) => `vs.battOut.${id}`;
// AC-Speicher-Entladung (ret_aenergy) je Quelle, separat verankert von vsBattKey
// (das energyTotal der batteryOut-Rolle liest).
export const vsBattOutAcKey = (id: string) => `vs.battOutAc.${id}`;
// AC-Netzladung je Quelle (batteryIn: energyTotal; acBattery: aenergy-ret_aenergy).
// Diese Energie geht in die Batterie und wird über den Netzbezug bezahlt – sie
// darf NICHT als Hausverbrauch zählen und wird daher in der Verbrauchsbilanz
// abgezogen (siehe verbrauch-Formel).
const vsBattInKey = (id: string) => `vs.battIn.${id}`;

// Snapshot der zuletzt im laufenden Slot gesehenen Zählerstände. Beim
// Slot-Wechsel wird die abgeschlossene Viertelstunde aus DIESEM Stand (Ende des
// alten Slots) gebildet – nicht aus den bereits in den neuen Slot hineinreichenden
// aktuellen Werten. Das macht die Zuordnung robust gegen Timing-/Asynchronitäts-
// effekte (Quellen werden unabhängig gepollt): der Zuwachs zwischen Slot-Grenze
// und dem ersten Poll danach landet nicht mehr fälschlich in der alten VS.
let slotSnapshot: {
  slot: number;
  gridIn: number;
  gridOut: number;
  pv: Record<string, number | undefined>;
  pvDc: Record<string, number | undefined>;
  batt: Record<string, number | undefined>;
  acDischarge: Record<string, number | undefined>;
  battInCharge: Record<string, number | undefined>;
  s42cIn: Record<string, number | undefined>;
  s42cOut: Record<string, number | undefined>;
} | null = null;

// Aktuellen Zählerstand aller relevanten Größen als Snapshot des laufenden Slots
// festhalten (wird bei jedem aggregate-Lauf innerhalb desselben Slots erneuert).
function captureSlotSnapshot(
  slot: number,
  cur: {
    gridIn: number;
    gridOut: number;
  },
): void {
  const pv: Record<string, number | undefined> = {};
  const pvDc: Record<string, number | undefined> = {};
  const batt: Record<string, number | undefined> = {};
  const acDischarge: Record<string, number | undefined> = {};
  const battInCharge: Record<string, number | undefined> = {};
  const s42cIn: Record<string, number | undefined> = {};
  const s42cOut: Record<string, number | undefined> = {};
  for (const quelle of sources) {
    if (quelle.role === "pv") {
      pv[quelle.id] = lastRead[quelle.id]?.values.energyTotal;
      if (quelle.pvTarget === "dc") pvDc[quelle.id] = lastRead[quelle.id]?.values.energyTotal;
    }
    if (quelle.role === "batteryOut") batt[quelle.id] = batteryOutMeter(quelle);
    // AC-Speicher-Entladung über ret_aenergy (ggf. von der verknüpften Shelly).
    if (quelle.role === "acBattery") acDischarge[quelle.id] = energyMetricOf(quelle.id, "energyReturnTotal");
    // AC-Netzladung: reine batteryIn liefert die Ladeenergie direkt über
    // energyTotal; ein acBattery-Zähler zählt beide Richtungen in energyTotal
    // (aenergy), sodass der reine Ladeanteil = energyTotal - energyReturnTotal.
    if (quelle.role === "batteryIn") {
      battInCharge[quelle.id] = energyMetricOf(quelle.id, "energyTotal");
    } else if (quelle.role === "acBattery") {
      const tot = energyMetricOf(quelle.id, "energyTotal");
      const ret = energyMetricOf(quelle.id, "energyReturnTotal");
      battInCharge[quelle.id] = tot == null ? undefined : tot - (ret ?? 0);
    }

    if (is42cRole(quelle.role)) {
      s42cIn[quelle.id] = lastRead[quelle.id]?.values.gridInTotal;
      s42cOut[quelle.id] = lastRead[quelle.id]?.values.gridOutTotal;
    }
  }

  slotSnapshot = {
    slot,
    gridIn: cur.gridIn,
    gridOut: cur.gridOut,
    pv,
    pvDc,
    batt,
    acDischarge,
    battInCharge,
    s42cIn,
    s42cOut,
  };
}

// Setzt einen VS-Zähler-Anker NUR, wenn er noch fehlt (nicht in der DB, -1) und
// ein gültiger Messwert (> 0) vorliegt. Markiert ihn zugleich als reanchored,
// damit die reguläre vsDiff-Fortschreibung beim nächsten VS-Wechsel korrekt die
// Differenz ab diesem Stand bildet. Verändert einen bereits vorhandenen Anker
// NICHT (kein Vorwärtsschub – sonst würde die laufende VS-Erfassung verfälscht).
function initVsAnchorIfMissing(anchorKey: string, current: number | undefined): void {
  if (current == null || current <= 0) return;
  if (vsReanchored.has(anchorKey)) return;
  if (db.getReset(anchorKey, -1) >= 0) {
    vsReanchored.add(anchorKey);
    return;
  }
  db.setReset(anchorKey, current);
  vsReanchored.add(anchorKey);
}

// Verwirft einen VS-Anker vollständig, sodass vsDiff beim nächsten Messwert
// frisch auf den dann aktuellen Stand verankert (Zuwachs zählt ab da wieder ab
// 0). Nötig, wenn der zugrunde liegende "Zählerstand" legitim nach unten springt
// – z.B. wenn bei einer emulierten §42c-Quelle der Jahresverbrauch (Skalierung)
// oder das Profil geändert wird: der kumulierte Emu-Stand sinkt dann, und ein
// stehen gebliebener alter Anker würde über Monate 0-Werte liefern (geklemmtes
// negatives Delta).
export function clearVsAnchor(anchorKey: string): void {
  db.setReset(anchorKey, -1); // -1 = "kein Anker" (vsDiff verankert neu)
  vsReanchored.delete(anchorKey);
}

// Erster Start: Zählerstände als Anfang der laufenden Viertelstunde merken.
function verankereErstmals(
  nowSlot: number,
  cur: {
    gridIn: number;
    gridOut: number;
    pvTotal: number;
    batteryOutTotal: number;
    pvDcTotal: number;
  },
) {
  db.setReset(VS_ANCHOR.slot, nowSlot);
  // Vorhandene Zähler gleich verankern (fehlende werden später nachgezogen).
  vsDiff(VS_ANCHOR.gridIn, cur.gridIn);
  vsDiff(VS_ANCHOR.gridOut, cur.gridOut);
  // PV/Batterie pro Quelle verankern (je eigener Anker), damit ein einzeln
  // später hinzukommender Wechselrichter keinen Summensprung erzeugt.
  sumPerSourceVsDiff((s) => s.role === "pv", vsPvKey);
  sumPerSourceVsDiff((s) => s.role === "pv" && s.pvTarget === "dc", vsPvDcKey);
  sumPerSourceVsDiff((s) => s.role === "batteryOut", vsBattKey);
  // AC-Speicher-Entladung (ret_aenergy) ebenfalls je Quelle verankern.
  for (const s of sources) {
    if (sourceEnabled(s) && s.role === "acBattery") {
      vsDiff(vsBattOutAcKey(s.id), energyMetricOf(s.id, "energyReturnTotal"));
    }
  }

  // AC-Netzladung je Quelle verankern (batteryIn + acBattery-Ladeanteil).
  for (const s of sources) {
    if (!sourceEnabled(s)) continue;
    if (s.role === "batteryIn") {
      vsDiff(vsBattInKey(s.id), energyMetricOf(s.id, "energyTotal"));
    } else if (s.role === "acBattery") {
      const tot = energyMetricOf(s.id, "energyTotal");
      const ret = energyMetricOf(s.id, "energyReturnTotal");
      vsDiff(vsBattInKey(s.id), tot == null ? undefined : tot - (ret ?? 0));
    }
  }

  for (const s of sources) {
    if (!is42cRole(s.role)) continue;
    vsDiff(`vs.42c.${s.id}`, lastRead[s.id]?.values.gridInTotal);
    vsDiff(`vs.42cOut.${s.id}`, lastRead[s.id]?.values.gridOutTotal);
  }

  // PV-Leistungsintegral synchron zur Verankerung starten: alles, was vor dem
  // Setzen der Zähler-Anker (ab dem ersten aggregate-Tick) bereits in pvVsAccum
  // gelaufen ist, gehört noch NICHT zur ersten verankerten VS – sonst bekäme
  // diese einen PV-Vorlauf ohne Gegenstück in den Zählerdifferenzen und liefe
  // zu hoch. Daher hier zurücksetzen; die Integration beginnt exakt jetzt.
  for (const id of Object.keys(pvVsAccum)) delete pvVsAccum[id];
  lastPvTick = 0;
  captureSlotSnapshot(nowSlot, cur);
  return;
}

// Dieselbe Viertelstunde läuft noch: fehlende Anfangsstände nachtragen, zum Beispiel nach einem Neustart.
function ergaenzeAnker(
  cur: {
    gridIn: number;
    gridOut: number;
    pvTotal: number;
    batteryOutTotal: number;
    pvDcTotal: number;
  },
  nowSlot: number,
) {
  initVsAnchorIfMissing(VS_ANCHOR.gridIn, cur.gridIn);
  initVsAnchorIfMissing(VS_ANCHOR.gridOut, cur.gridOut);
  for (const quelle of sources) {
    if (sourceEnabled(quelle) && quelle.role === "pv") {
      initVsAnchorIfMissing(vsPvKey(quelle.id), lastRead[quelle.id]?.values.energyTotal);
      if (quelle.pvTarget === "dc")
        initVsAnchorIfMissing(vsPvDcKey(quelle.id), lastRead[quelle.id]?.values.energyTotal);
    }
    if (sourceEnabled(quelle) && quelle.role === "batteryOut") {
      initVsAnchorIfMissing(vsBattKey(quelle.id), lastRead[quelle.id]?.values.energyTotal);
    }
    if (sourceEnabled(quelle) && quelle.role === "acBattery") {
      initVsAnchorIfMissing(vsBattOutAcKey(quelle.id), energyMetricOf(quelle.id, "energyReturnTotal"));
    }
    // AC-Netzladung (batteryIn + acBattery-Ladeanteil): fehlte hier bisher,
    // wodurch der battIn-Anker nach einem Neustart INNERHALB einer VS auf -1
    // stehen blieb. Folge: Die in der laufenden VS geladene Energie wurde nicht
    // abgezogen, und beim ersten VS-Wechsel setzte vsDiff den Anker auf den
    // dann aktuellen (bereits erhöhten) Stand -> die Ladung der Vorgänger-VS
    // wanderte fälschlich in die neue VS (battInDelta zu hoch, Verbrauch auf 0
    // gedeckelt). Analog zu den übrigen Ankern hier nachziehen.
    if (sourceEnabled(quelle) && quelle.role === "batteryIn") {
      initVsAnchorIfMissing(vsBattInKey(quelle.id), energyMetricOf(quelle.id, "energyTotal"));
    }
    if (sourceEnabled(quelle) && quelle.role === "acBattery") {
      const tot = energyMetricOf(quelle.id, "energyTotal");
      const ret = energyMetricOf(quelle.id, "energyReturnTotal");
      initVsAnchorIfMissing(vsBattInKey(quelle.id), tot == null ? undefined : tot - (ret ?? 0));
    }

    if (is42cRole(quelle.role)) {
      initVsAnchorIfMissing(`vs.42c.${quelle.id}`, lastRead[quelle.id]?.values.gridInTotal);
      initVsAnchorIfMissing(`vs.42cOut.${quelle.id}`, lastRead[quelle.id]?.values.gridOutTotal);
    }
  }

  captureSlotSnapshot(nowSlot, cur);
  return;
}

// Bei jedem Durchlauf aufrufen: Ist eine Viertelstunde zu Ende, wird sie aus den Zählerständen (kWh) abgeschlossen.
export function checkViertelstunde(cur: {
  gridIn: number;
  gridOut: number;
  pvTotal: number;
  batteryOutTotal: number;
  pvDcTotal: number;
}): void {
  const nowSlot = slotIndex(new Date());
  const anchoredSlot = db.getReset(VS_ANCHOR.slot, -1);

  // Erststart oder noch kein Anker: jetzt verankern, nichts schreiben.
  // Der Slot-Anker (Zeitreferenz) wird sofort gesetzt – unabhängig davon, ob
  // schon alle Energiequellen lesbar sind. Die einzelnen Zähler-Anker werden
  // pro Zähler über vsDiff erststart-sicher gesetzt (siehe unten): ein nachts
  // nicht auslesbarer Wechselrichter blockiert damit nicht mehr die gesamte
  // Erfassung (insb. nicht die §42c-Sharing-Werte), kann aber später auch
  // keinen historischen Gesamtstand als Viertelstundenwert einschleusen.
  if (anchoredSlot < 0) {
    return verankereErstmals(nowSlot, cur);
  }

  // Noch in derselben Viertelstunde: aktuellen Stand als Slot-Snapshot festhalten
  // (Endstand-Kandidat für den Moment kurz vor der nächsten Slot-Grenze).
  if (nowSlot === anchoredSlot) {
    // Nach einem Neustart INNERHALB einer Viertelstunde ist der Slot-Anker aus
    // der DB bereits gesetzt (>= 0), sodass der Erststart-Zweig oben übersprungen
    // wird. Die einzelnen Zähler-Anker (vs.gridIn/gridOut/pv/...) können dabei
    // aber noch fehlen (-1), weil sie erst beim nächsten VS-Wechsel gesetzt
    // würden – der laufende Slot bliebe bis dahin leer. Fehlende Anker hier auf
    // den aktuellen Stand initialisieren (Zuwachs ab jetzt). WICHTIG: nur wenn
    // der Anker fehlt, damit im Normalbetrieb der Anker NICHT vorwärtsgeschoben
    // wird (das würde die abgeschlossene VS beim nächsten Wechsel verfälschen).
    return ergaenzeAnker(cur, nowSlot);
  }

  // Viertelstundenwechsel. Für die abgeschlossene VS die Endstände des ALTEN
  // Slots verwenden (Snapshot vom letzten Poll vor der Grenze), sofern vorhanden
  // und passend. So reicht der Zuwachs zwischen Grenze und erstem Poll danach
  // nicht mehr in die abgeschlossene VS hinein (robuste Zuordnung). Fehlt ein
  // Snapshot (z. B. direkt nach Start), wird auf die aktuellen Werte
  // zurückgegriffen – wie bisher.
  const snap = slotSnapshot && slotSnapshot.slot === anchoredSlot ? slotSnapshot : null;
  const endGridIn = snap ? snap.gridIn : cur.gridIn;
  const endGridOut = snap ? snap.gridOut : cur.gridOut;

  // Differenzen der abgeschlossenen Viertelstunde bilden.
  // vsDiff liefert 0, solange ein Zähler seit Start noch nicht verankert wurde,
  // und verankert ihn beim ersten verfügbaren Wert – nie ein Altbestand.
  const bezogen = vsDiff(VS_ANCHOR.gridIn, endGridIn);
  const eingespeist = vsDiff(VS_ANCHOR.gridOut, endGridOut);
  // PV/pvDc/Batterie pro Quelle verankert summieren (siehe sumPerSourceVsDiff):
  // so trägt ein morgens neu erreichbarer Wechselrichter seinen Gesamtstand
  // nicht als Viertelstundenwert bei, sondern verankert sich zunächst mit 0.
  // PV pro Quelle: je nach energySource entweder zählerbasiert (vsDiff, Default)
  // oder aus dem Leistungsintegral der laufenden VS (integrated). vsDiff wird für
  // integrated-Quellen dennoch aufgerufen (mit Ergebnis verworfen), damit der
  // Zähler-Anker weiterläuft und ein späteres Umschalten auf "counter" nahtlos
  // funktioniert. Das Integral wird nach dem Auslesen zurückgesetzt.
  // PV pro Quelle: je nach energySource entweder zählerbasiert (vsDiff, Default)
  // oder aus dem Leistungsintegral der laufenden VS. Für den integrierten Anteil
  // wird derselbe Akkumulator (pvVsAccum) genutzt, der auch den PV-Ertrag-
  // Tagesverlauf speist – er läuft in identischer Zeitbasis und wird am Ende
  // dieser Funktion (VS-Wechsel) geleert, sodass hier die Werte der GERADE
  // abgeschlossenen VS anliegen. vsDiff wird für integrated-Quellen dennoch
  // aufgerufen (Ergebnis verworfen), damit der Zähler-Anker weiterläuft und ein
  // späteres Umschalten auf "counter" nahtlos funktioniert.
  const pvIntegratedDelta = (onlyDc: boolean): number => {
    let sum = 0;
    for (const s of sources) {
      if (!sourceEnabled(s) || s.role !== "pv" || s.energySource !== "integrated") continue;
      if (onlyDc && s.pvTarget !== "dc") continue;
      sum += pvVsAccum[s.id] ?? 0;
    }

    return sum;
  };

  // Zählerbasierter Anteil (nur Quellen im counter-Modus tragen bei; integrated-
  // Quellen liefern hier 0, weil ihr Beitrag aus dem Integral kommt).
  const pvCounter = sumPerSourceVsDiff((s) => s.role === "pv" && s.energySource !== "integrated", vsPvKey, snap?.pv);
  const pvDcCounter = sumPerSourceVsDiff(
    (s) => s.role === "pv" && s.pvTarget === "dc" && s.energySource !== "integrated",
    vsPvDcKey,
    snap?.pvDc,
  );

  // Anker der integrated-Quellen trotzdem fortführen (Ergebnis verworfen).
  sumPerSourceVsDiff((s) => s.role === "pv" && s.energySource === "integrated", vsPvKey, snap?.pv);
  sumPerSourceVsDiff(
    (s) => s.role === "pv" && s.pvTarget === "dc" && s.energySource === "integrated",
    vsPvDcKey,
    snap?.pvDc,
  );

  const pvDelta = pvCounter + pvIntegratedDelta(false);
  const pvDcDelta = pvDcCounter + pvIntegratedDelta(true);
  // Batterie-Entladung dieser VS = batteryOut-Rolle (energyTotal) PLUS AC-Speicher
  // (acBattery, ret_aenergy). Der AC-Anteil wird separat verankert (vsBattOutAcKey)
  // und aus dem Snapshot (snap.acDischarge) bzw. dem aktuellen ret_aenergy-Stand
  // gebildet – so fließt die AC-Speicher-Entladung genauso zählerbasiert in die
  // Bilanz wie der DC-Speicher (batteryOut).
  let battDelta = sumPerSourceVsDiff((s) => s.role === "batteryOut", vsBattKey, snap?.batt);
  for (const s of sources) {
    if (!sourceEnabled(s) || s.role !== "acBattery" || s.subordinateOf) continue;
    const end = snap?.acDischarge ? snap.acDischarge[s.id] : energyMetricOf(s.id, "energyReturnTotal");
    battDelta += vsDiff(vsBattOutAcKey(s.id), end);
  }

  // AC-Netzladung dieser VS: die in AC-Speicher geladene Energie (batteryIn +
  // Ladeanteil von acBattery). Sie erhöht den Netzbezug (bzw. mindert die
  // Einspeisung), geht aber in die Batterie und NICHT ins Haus – daher unten von
  // verbrauch abgezogen. Kommt sonst als Hausverbrauch doppelt zum Tragen.
  let battInDelta = 0;
  for (const quelle of sources) {
    if (!sourceEnabled(quelle)) continue;
    // Untergeordnete Mess-Shellys (subordinateOf) NICHT eigenständig zählen: die
    // übergeordnete acBattery greift ihren Zähler bereits über powerSourceId ab.
    // Sonst würde die Ladung des Speichers doppelt abgezogen (Verbrauch zu tief,
    // bis auf 0 gedeckelt).
    if (quelle.subordinateOf) continue;
    if (quelle.role === "batteryIn") {
      const end = snap?.battInCharge ? snap.battInCharge[quelle.id] : energyMetricOf(quelle.id, "energyTotal");
      battInDelta += vsDiff(vsBattInKey(quelle.id), end);
    } else if (quelle.role === "acBattery") {
      let end: number | undefined;
      if (snap?.battInCharge) {
        end = snap.battInCharge[quelle.id];
      } else {
        const tot = energyMetricOf(quelle.id, "energyTotal");
        const ret = energyMetricOf(quelle.id, "energyReturnTotal");
        end = tot == null ? undefined : tot - (ret ?? 0);
      }

      battInDelta += vsDiff(vsBattInKey(quelle.id), end);
    }
  }

  // DC-Ladeanteil (pvDcDelta) und AC-Netzladung (battInDelta) abziehen: beide
  // Energien gehen in die Batterie, nicht ins Haus (sie kommen erst über
  // batteryOut/Entladung zurück und werden dann als Verbrauch gezählt).
  const verbrauch = pvDelta - pvDcDelta + battDelta - battInDelta - eingespeist + bezogen;

  // Aufteilung der Netzeinspeisung dieser VS nach Herkunft. Die Batterie speist
  // nur bei Bedarf ein, daher zählt die Batterie-Einspeisung (battDelta) zuerst
  // zur Netzeinspeisung; der Rest stammt aus PV-Überschuss. Gedeckelt, falls
  // battDelta größer als die tatsächliche Einspeisung ist (Batterie deckt dann
  // teils Hausverbrauch statt Netzeinspeisung).
  const eingespeistBatt = Math.max(0, Math.min(eingespeist, battDelta));
  const eingespeistPv = Math.max(0, eingespeist - eingespeistBatt);

  // Aufteilung des Hausverbrauchs dieser VS nach Herkunft:
  //   Netz-Anteil  = bezogen − AC-Netzladung (der Netzbezug, der nach Abzug der
  //                  in die Batterie geladenen Energie tatsächlich ins Haus geht)
  //   Speicher     = im Haus verbrauchte Batterie-Entladung (Entladung minus
  //                  dem ins Netz eingespeisten Batterie-Anteil), auf den
  //                  Eigenverbrauch gedeckelt
  //   PV-direkt    = restlicher Eigenverbrauch
  const bezogenHaus = Math.max(0, bezogen - battInDelta);
  const vGesamt = verbrauch > 0 ? verbrauch : 0;
  const eigenVerbrauch = Math.max(0, vGesamt - bezogenHaus);
  const battImHaus = Math.max(0, battDelta - eingespeistBatt);
  const verbrauchSpeicher = Math.max(0, Math.min(eigenVerbrauch, battImHaus));
  const verbrauchPv = Math.max(0, eigenVerbrauch - verbrauchSpeicher);

  const tsEnd = slotEndIso(anchoredSlot);
  const doppelt = tsEnd === slotEndIso(anchoredSlot - 4); // wiederholte Stunde im Herbst

  // Externe §42c-Zähler (Energy Sharing): je Quelle den Netto-Δ-Bezug dieser
  // Viertelstunde erfassen. Hat der Abnehmer eine eigene PV-Anlage und einen
  // Einspeisezähler (gridOutTotal), wird dessen Einspeisung gegengerechnet.
  // Der gespeicherte Bezug wird auf >= 0 geklemmt: speist der Abnehmer netto
  // ein, ist sein zu deckender Bedarf 0. Läuft unabhängig von der PV-Auslesung.
  let sharing42cGesamt = 0;
  for (const quelle of sources) {
    if (!is42cRole(quelle.role)) continue;
    const meterIn = snap ? snap.s42cIn[quelle.id] : lastRead[quelle.id]?.values.gridInTotal;
    if (meterIn == null) continue;
    let bezug = vsDiff(`vs.42c.${quelle.id}`, meterIn);

    // Optionale Einspeisung des Abnehmers gegenrechnen.
    const meterOut = snap ? snap.s42cOut[quelle.id] : lastRead[quelle.id]?.values.gridOutTotal;
    if (meterOut != null) {
      const eing = vsDiff(`vs.42cOut.${quelle.id}`, meterOut);
      bezug = Math.max(0, bezug - eing);
    }
    db.saveSharingViertelstunde(tsEnd, quelle.id, bezug, doppelt);
    sharing42cGesamt += bezug;
  }

  // An §42c-Abnehmer gelieferte Einspeisung dieser VS, aufgeteilt nach Herkunft.
  // Gedeckt wird höchstens meine Einspeisung; die Aufteilung folgt dem PV/Batt-
  // Verhältnis meiner Einspeisung (Batterie speist nur bei Bedarf ein).
  const gedeckt42c = Math.max(0, Math.min(sharing42cGesamt, eingespeist));
  const pvFrac = eingespeist > 0 ? eingespeistPv / eingespeist : 1;
  const eingespeist42cPv = gedeckt42c * pvFrac;
  const eingespeist42cBatt = gedeckt42c - eingespeist42cPv;

  db.saveViertelstunde(
    {
      ts: tsEnd,
      eingespeist,
      bezogen,
      verbrauch: vGesamt,
      eingespeistPv,
      eingespeistBatt,
      verbrauchPv,
      verbrauchSpeicher,
      eingespeist42cPv,
      eingespeist42cBatt,
    },
    doppelt,
  );

  // Verbraucher-Energie der abgeschlossenen Viertelstunde je Gerät wegschreiben
  // (zeitintegriert) und Akkumulator für die neue Viertelstunde leeren.
  for (const [id, kwh] of Object.entries(consumerVsAccum)) {
    if (kwh > 0) db.saveConsumerViertelstunde(tsEnd, id, kwh, doppelt);
    delete consumerVsAccum[id];
  }
  // PV-Ertrag je Anlage der abgeschlossenen Viertelstunde wegschreiben.
  for (const [id, kwh] of Object.entries(pvVsAccum)) {
    if (kwh > 0) db.savePvViertelstunde(tsEnd, id, kwh, doppelt);
    delete pvVsAccum[id];
  }

  // Anker auf die aktuelle Viertelstunde neu setzen. Die Zähler-Anker selbst
  // wurden bereits in vsDiff() auf den aktuellen Stand nachgeführt (nur für
  // tatsächlich gelesene Zähler – fehlende bleiben unverändert).
  db.setReset(VS_ANCHOR.slot, nowSlot);
  // Snapshot für den neuen (laufenden) Slot mit dem aktuellen Stand anlegen.
  captureSlotSnapshot(nowSlot, cur);
}

// Read-only-Variante von vsDiff: liest die Differenz zum Anker, OHNE den Anker
// zu verschieben oder Seiteneffekte auszulösen. Nur für die Anzeige des
// laufenden Slots – die echte Fortschreibung bleibt allein in vsDiff.
// Anders als vsDiff greift diese Variante direkt auf den persistierten Anker in
// der DB zu und ist NICHT von vsReanchored (In-Memory) abhängig: Nach einem
// Neustart ist dieses Set leer, während der Anker in der DB gültig bleibt –
// sonst würde der laufende Slot nach jedem Neustart fälschlich 0 liefern.
// currentViertelstunde() stellt vorab sicher, dass der aktuelle Slot dem
// verankerten Slot entspricht, sodass der Anker den korrekten VS-Start abbildet.
function vsDiffPeek(anchorKey: string, current: number | undefined): number {
  if (current == null) return 0;
  const anchor = db.getReset(anchorKey, -1);
  if (anchor < 0 || current < anchor) return 0;
  return current - anchor;
}

function sumPerSourceVsDiffPeek(predicate: (s: SourceConfig) => boolean, key: (id: string) => string): number {
  let sum = 0;
  for (const s of sources) {
    if (!sourceEnabled(s)) continue;
    if (!predicate(s)) continue;
    sum += vsDiffPeek(key(s.id), lastRead[s.id]?.values.energyTotal);
  }

  return sum;
}

// Die laufende (noch nicht abgeschlossene) Viertelstunde als
// ViertelstundeEntry berechnen – mit denselben Bilanz- und Aufteilungsformeln
// wie checkViertelstunde, aber read-only (keine Anker-Änderung, kein Schreiben).
// So kann der angefangene Slot im Tagesverlauf-Chart sichtbar gemacht werden,
// analog zu PV-Ertrag und Verbrauchern. Gibt null zurück, solange die Erfassung
// nicht bereit ist oder noch kein Zählerstand vorliegt.
export function currentViertelstunde(): ViertelstundeEntry | null {
  return computeCurrentViertelstunde().entry;
}

// Wie currentViertelstunde, gibt aber zusätzlich die Zwischenwerte und den Grund
// für ein null-Ergebnis zurück (für Diagnose über /api/viertelstunden/debug).
export function computeCurrentViertelstunde(): {
  entry: ViertelstundeEntry | null;
  debug: Record<string, unknown>;
} {
  const dbg: Record<string, unknown> = {};
  dbg.initDone = db.getInitDone();
  dbg.hasLastCurTotals = !!lastCurTotals;
  if (!db.getInitDone() || !lastCurTotals) {
    dbg.reason = "initDone/lastCurTotals fehlt";
    return { entry: null, debug: dbg };
  }
  const nowSlot = slotIndex(new Date());
  const anchoredSlot = db.getReset(VS_ANCHOR.slot, -1);
  dbg.nowSlot = nowSlot;
  dbg.anchoredSlot = anchoredSlot;
  if (anchoredSlot < 0 || nowSlot !== anchoredSlot) {
    dbg.reason = anchoredSlot < 0 ? "kein Slot-Anker" : "Slot-Wechsel (nowSlot != anchoredSlot)";
    return { entry: null, debug: dbg };
  }
  const cur = lastCurTotals;

  const bezogen = vsDiffPeek(VS_ANCHOR.gridIn, cur.gridIn);
  const eingespeist = vsDiffPeek(VS_ANCHOR.gridOut, cur.gridOut);
  const pvCounterPeek = sumPerSourceVsDiffPeek((s) => s.role === "pv" && s.energySource !== "integrated", vsPvKey);
  const pvDcCounterPeek = sumPerSourceVsDiffPeek(
    (s) => s.role === "pv" && s.pvTarget === "dc" && s.energySource !== "integrated",
    vsPvDcKey,
  );
  // Laufendes Leistungsintegral der integrated-Quellen (noch nicht abgeschlossene
  // VS) aus demselben Akkumulator wie der PV-Ertrag-Tagesverlauf (pvVsAccum),
  // damit die Live-Vorschau konsistent zur späteren Buchung ist.
  let pvIntPeek = 0,
    pvDcIntPeek = 0;
  for (const s of sources) {
    if (!sourceEnabled(s) || s.role !== "pv" || s.energySource !== "integrated") continue;
    const v = pvVsAccum[s.id] ?? 0;
    pvIntPeek += v;
    if (s.pvTarget === "dc") pvDcIntPeek += v;
  }

  const pvDelta = pvCounterPeek + pvIntPeek;
  const pvDcDelta = pvDcCounterPeek + pvDcIntPeek;
  // batteryOut-Entladung der laufenden VS als Vorschau. WICHTIG: denselben Zähler
  // verwenden wie die finale Bilanz (batteryOutMeter -> energyReturnTotal bei
  // bidirektionalen Speichern), NICHT pauschal energyTotal. Sonst misst die
  // Vorschau den Gesamtdurchsatz (Laden+Entladen) gegen einen auf die Entladung
  // gesetzten Anker und liefert einen viel zu hohen Wert (Speicher-Anteil zu
  // Beginn der VS massiv überhöht).
  let battDelta0 = 0;
  for (const s of sources) {
    if (!sourceEnabled(s) || s.role !== "batteryOut") continue;
    battDelta0 += vsDiffPeek(vsBattKey(s.id), batteryOutMeter(s));
  }
  let battDelta = battDelta0;
  // AC-Speicher-Entladung (ret_aenergy) hinzuziehen – Vorschau, ohne Anker zu
  // verschieben (konsistent zur abgeschlossenen VS in buildSlotEntry).
  for (const s of sources) {
    if (!sourceEnabled(s) || s.role !== "acBattery" || s.subordinateOf) continue;
    battDelta += vsDiffPeek(vsBattOutAcKey(s.id), energyMetricOf(s.id, "energyReturnTotal"));
  }
  // AC-Netzladung der laufenden VS als Vorschau (vsDiffPeek, ohne Anker zu
  // verschieben). MUSS hier – wie in der abgeschlossenen VS – vom Verbrauch
  // abgezogen werden, sonst wächst der PV-Verbrauchsanteil während der VS
  // fälschlich mit (die Ladeenergie geht in die Batterie, nicht ins Haus) und
  // bricht am VS-Ende ein, sobald die finale Bilanz den Abzug nachholt.
  let battInDelta = 0;
  const battInDetail: Record<string, { cur: number | null; anker: number; diff: number; role: string; sub?: boolean }> =
    {};

  for (const quelle of sources) {
    if (!sourceEnabled(quelle)) continue;
    // Untergeordnete Mess-Shelly: im Debug sichtbar lassen, aber NICHT zur Summe
    // addieren (die übergeordnete acBattery erfasst den Zähler via powerSourceId).
    const isSub = !!quelle.subordinateOf;
    if (quelle.role === "batteryIn") {
      const cur2 = energyMetricOf(quelle.id, "energyTotal");
      const diff = vsDiffPeek(vsBattInKey(quelle.id), cur2);
      if (!isSub) battInDelta += diff;
      battInDetail[quelle.id] = {
        cur: cur2 ?? null,
        anker: db.getReset(vsBattInKey(quelle.id), -1),
        diff,
        role: quelle.role,
        sub: isSub,
      };
    } else if (quelle.role === "acBattery") {
      const tot = energyMetricOf(quelle.id, "energyTotal");
      const ret = energyMetricOf(quelle.id, "energyReturnTotal");
      const end = tot == null ? undefined : tot - (ret ?? 0);
      const diff = vsDiffPeek(vsBattInKey(quelle.id), end);
      if (!isSub) battInDelta += diff;
      battInDetail[quelle.id] = {
        cur: end ?? null,
        anker: db.getReset(vsBattInKey(quelle.id), -1),
        diff,
        role: quelle.role,
        sub: isSub,
      };
    }
  }

  const verbrauch = pvDelta - pvDcDelta + battDelta - battInDelta - eingespeist + bezogen;
  dbg.battInDetail = battInDetail;
  // DC-Speicher-Diagnose: dcBattery-Quellen tragen selbst keinen Zähler bei,
  // sondern über ihre verlinkten Quellen – dcLinkedPv (fließt in pvDcDelta),
  // dcLinkedBatteryOut (Entladung, in battDelta) und dcLinkedCharger (AC-Ladung,
  // in battInDelta). Hier je DC-Speicher der Beitrag jeder Komponente mit rohem
  // Zählerstand, gesetztem Anker und Peek-Differenz. So lassen sich – analog zu
  // battInDetail – Verankerungs- oder Doppelzählungs-Inkonsistenzen erkennen.
  const dcDetail: Record<
    string,
    Record<string, { linked: string; cur: number | null; anker: number; diff: number }>
  > = {};

  for (const quelle of sources) {
    if (quelle.role !== "dcBattery" || !sourceEnabled(quelle)) continue;
    const comp: Record<string, { linked: string; cur: number | null; anker: number; diff: number }> = {};
    const add = (rolle: string, linkedId: string | undefined, key: (id: string) => string, cur: number | undefined) => {
      if (!linkedId) return;
      comp[rolle] = {
        linked: linkedId,
        cur: cur ?? null,
        anker: db.getReset(key(linkedId), -1),
        diff: vsDiffPeek(key(linkedId), cur),
      };
    };

    // PV (dc): Zähler energyTotal der verlinkten PV-Quelle, Anker vsPvDcKey.
    add(
      "pv",
      quelle.dcLinkedPv,
      vsPvDcKey,
      quelle.dcLinkedPv ? lastRead[quelle.dcLinkedPv]?.values.energyTotal : undefined,
    );
    // Entladung: batteryOut-Zähler (ggf. bidirektional), Anker vsBattKey.
    if (quelle.dcLinkedBatteryOut) {
      const outSrc = sources.find((x) => x.id === quelle.dcLinkedBatteryOut);
      add("batteryOut", quelle.dcLinkedBatteryOut, vsBattKey, outSrc ? batteryOutMeter(outSrc) : undefined);
    }
    // AC-Ladung: energyTotal des verlinkten Ladegeräts, Anker vsBattInKey.
    add(
      "charger",
      quelle.dcLinkedCharger,
      vsBattInKey,
      quelle.dcLinkedCharger ? energyMetricOf(quelle.dcLinkedCharger, "energyTotal") : undefined,
    );

    dcDetail[quelle.id] = comp;
  }

  dbg.dcDetail = dcDetail;
  dbg.curGridIn = cur.gridIn;
  dbg.ankerGridIn = db.getReset(VS_ANCHOR.gridIn, -1);
  dbg.curGridOut = cur.gridOut;
  dbg.ankerGridOut = db.getReset(VS_ANCHOR.gridOut, -1);
  dbg.bezogen = bezogen;
  dbg.eingespeist = eingespeist;
  dbg.pvDelta = pvDelta;
  dbg.battDelta = battDelta;
  dbg.battInDelta = battInDelta;
  // Einzelne PV-Integral-Stände (pvVsAccum) je integrated-Quelle – zeigt, ob die
  // Integration seit dem letzten VS-Wechsel korrekt bei 0 begonnen hat.
  dbg.pvVsAccum = Object.fromEntries(
    sources.filter((s) => s.role === "pv" && s.energySource === "integrated").map((s) => [s.id, pvVsAccum[s.id] ?? 0]),
  );

  const eingespeistBatt = Math.max(0, Math.min(eingespeist, battDelta));
  const eingespeistPv = Math.max(0, eingespeist - eingespeistBatt);
  const vGesamt = verbrauch > 0 ? verbrauch : 0;
  // Netz-Anteil des Verbrauchs = Netzbezug minus AC-Ladung (konsistent zur
  // finalen VS-Bilanz), da die aus dem Netz geladene Energie nicht ins Haus geht.
  const bezogenHaus = Math.max(0, bezogen - battInDelta);
  const eigenVerbrauch = Math.max(0, vGesamt - bezogenHaus);
  const battImHaus = Math.max(0, battDelta - eingespeistBatt);
  const verbrauchSpeicher = Math.max(0, Math.min(eigenVerbrauch, battImHaus));
  const verbrauchPv = Math.max(0, eigenVerbrauch - verbrauchSpeicher);
  dbg.vGesamt = vGesamt;

  let sharing42cGesamt = 0;
  for (const s of sources) {
    if (!is42cRole(s.role)) continue;
    const meterIn = lastRead[s.id]?.values.gridInTotal;
    if (meterIn == null) continue;
    let bezug = vsDiffPeek(`vs.42c.${s.id}`, meterIn);
    const meterOut = lastRead[s.id]?.values.gridOutTotal;
    if (meterOut != null) bezug = Math.max(0, bezug - vsDiffPeek(`vs.42cOut.${s.id}`, meterOut));
    sharing42cGesamt += bezug;
  }

  const gedeckt42c = Math.max(0, Math.min(sharing42cGesamt, eingespeist));
  const pvFrac = eingespeist > 0 ? eingespeistPv / eingespeist : 1;
  const eingespeist42cPv = gedeckt42c * pvFrac;
  const eingespeist42cBatt = gedeckt42c - eingespeist42cPv;

  if (vGesamt === 0 && eingespeist === 0 && bezogen === 0) {
    dbg.reason = "alle Werte 0 (Anker == aktueller Stand, noch nichts aufgelaufen)";
    return { entry: null, debug: dbg };
  }

  dbg.reason = "OK";
  return {
    entry: {
      ts: slotEndIso(nowSlot),
      eingespeist,
      bezogen,
      verbrauch: vGesamt,
      eingespeistPv,
      eingespeistBatt,
      verbrauchPv,
      verbrauchSpeicher,
      eingespeist42cPv,
      eingespeist42cBatt,
    },
    debug: dbg,
  };
}
