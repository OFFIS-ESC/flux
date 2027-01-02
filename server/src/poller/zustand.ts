// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Gemeinsamer Zustand: aktuelle Werte, Tageswerte, Einstellungen, Verbindungen und Ausgabewerte.

import { MIN_INTERVAL_SEC } from "../config.js";
import * as db from "../db.js";
import { is42cRole, type SourceConfig } from "../quellen/sources.js";
import type { DayData, LiveData, Settings, Sink } from "../types.js";
import { currentDrosselung } from "./regelwerk.js";
import { computeSinks } from "./senken.js";
import { broadcast, startTimers } from "./takt.js";
import { clearVsAnchor } from "./viertelstunden.js";

export const live: LiveData = {
  gridPower: 0,
  gridInTotal: 0,
  gridOutTotal: 0,
  pvPower: 0,
  pvDcPower: 0,
  batteryOutPower: 0,
  batteryInPower: 0,
  batteryInPvPower: 0,
  sharing42cPowerNow: 0,
  sharing42cPowerNowOther: 0,
  sharing42cEnergyDay: 0,
  pvTo42cPower: 0,
  batteryTo42cPower: 0,
  batterySoC: 0,
  batterySocs: [],
  batteryVoltage: 0,
  tankUpTemp: null,
  tankDownTemp: null,
  restPvKwh: 0,
  consumers: [],
};

export const day: DayData = {
  gridDayBezug: 0,
  gridDayEingespeist: 0,
  pvDay: 0,
  pvDcDay: 0,
  batteryOutDay: 0,
  batteryInDay: 0,
  batteryInPvDay: 0,
  speicherHausDay: 0,
  energyDayConsumed: 0,
  hausverbrauchDayMonoton: 0,
  pvConsumedDayMonoton: 0,
  energyAutarkie: 0,
  costsAdded: 0,
  tagesBezugskosten: 0,
  tagesEinspeiseverguetung: 0,
  tagesSharingVerguetung: 0,
  pvTo42cEnergy: 0,
  batteryTo42cEnergy: 0,
};

export let settings: Settings = db.loadSettings();
export let sources: SourceConfig[] = db.loadSources();
export let sinks: Sink[] = db.loadSinks();

// --- Zeit ---
export function now(): { date: string; time: string; hours: number; minutes: number } {
  const d = new Date();
  const hours = d.getHours();
  const minutes = d.getMinutes();
  const time = d.toTimeString().slice(0, 8);
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return { date, time, hours, minutes };
}

// Lokaler ISO-Zeitstempel mit Sekundengenauigkeit (YYYY-MM-DDTHH:MM:SS), z.B.
// für die zeitpunktgenaue Persistenz der Wärmepumpen-Datenreihen.
export function nowSecondsIso(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(
    d.getMinutes(),
  )}:${p(d.getSeconds())}`;
}

// --- Quellen-Helfer ---
export function sourceById(id: string): SourceConfig | undefined {
  return sources.find((s) => s.id === id);
}

// Ist eine Quelle aktuell aktiv? Nur noch das eigene enabled-Häkchen.
export function sourceEnabled(src: SourceConfig): boolean {
  return src.enabled;
}

// --- Aktionen ---
export function setCosts(value: number): void {
  settings.strompreis = value;
  db.saveSetting("strompreis", value);
}

// Speichert geänderte Energiekosten-Einstellungen und lädt sie neu, damit
// die Berechnungen (effektiver Strompreis, Einspeisung) sofort greifen.
export function saveEnergySettings(patch: Partial<Settings>): void {
  db.saveSettings(patch);
  settings = db.loadSettings();
  broadcast(); // geänderte Settings (z.B. Chart-Farben) sofort an Clients senden
}

// Welcher §14a-Lasttarif gilt zur gegebenen Zeit?
// Standard gilt immer, außer ein Hoch-/Niedriglastfenster trifft auf die
// aktuelle Uhrzeit UND das aktuelle Quartal zu.
function activeLastTarif(einstellungen: Settings, date: Date): "standard" | "hoch" | "niedrig" {
  const minute = date.getHours() * 60 + date.getMinutes();
  const quarter = Math.floor(date.getMonth() / 3) + 1; // 1..4
  const inWindow = (w: { startMin: number; endMin: number }) =>
    // über Mitternacht
    w.startMin <= w.endMin ? minute >= w.startMin && minute < w.endMin : minute >= w.startMin || minute < w.endMin;
  for (const w of einstellungen.lastWindows) {
    if (!w.quarters.includes(quarter)) continue;
    if (inWindow(w)) return w.kind; // "hoch" | "niedrig"
  }
  return "standard";
}

// Effektiver Strompreis (€/kWh) zur gegebenen Zeit.
// Basis ist der eingegebene Strompreis (Fixtarif) bzw. die Summe aus
// Beschaffung + Steuern/Abgaben brutto (dyn. Tarif). In diesem Basispreis ist
// das Standardlast-Netzentgelt bereits enthalten. Ist §14a Modul 3 aktiv, wird
// die Differenz Hoch/Niedrig zum Standard auf-/abgeschlagen.
export function computeStrompreis(einstellungen: Settings, date = new Date()): number {
  let basis: number;
  if (einstellungen.tarifMode === "dyn") {
    // Netto-Bestandteile inkl. Standardlast-Netzentgelt (dieses ist beim
    // Fixtarif schon im Gesamtpreis enthalten; beim dyn. Tarif rechnen wir es
    // hier hinzu). Die §14a-Korrektur unten arbeitet mit der Differenz zum
    // Standard, daher ist die Basis konsistent das Standard-Netzentgelt.
    const nettoCt =
      einstellungen.beschaffung +
      einstellungen.stromsteuer +
      einstellungen.konzessionsabgabe +
      einstellungen.aufschlagNetznutzung +
      einstellungen.offshoreUmlage +
      einstellungen.kwkgUmlage +
      einstellungen.netzentgeltStandard;

    const bruttoCt = nettoCt * (1 + einstellungen.umsatzsteuer / 100);
    basis = bruttoCt / 100; // ct -> €
  } else {
    basis = einstellungen.strompreis; // Fixtarif: Gesamtpreis inkl. allem
  }

  if (!einstellungen.paragraf14aAktiv) return basis;

  // §14a: Differenz des aktuellen Netzentgelts zum Standard (brutto, €/kWh).
  // Die Differenz bei dyn. Tarif ebenfalls mit USt., beim Fixtarif ist die
  // USt. konzeptionell schon im Gesamtpreis – wir schlagen die Netto-Differenz
  // brutto auf, da Netzentgelte gesetzlich der USt. unterliegen.
  const tarif = activeLastTarif(einstellungen, date);
  let diffCt = 0;
  if (tarif === "hoch") {
    diffCt = einstellungen.netzentgeltHoch - einstellungen.netzentgeltStandard;
  } else if (tarif === "niedrig") {
    diffCt = einstellungen.netzentgeltNiedrig - einstellungen.netzentgeltStandard;
  }

  const diffBruttoEur = (diffCt * (1 + einstellungen.umsatzsteuer / 100)) / 100;
  return basis + diffBruttoEur;
}

// Aufgezeichnete Drosselungen aller Wechselrichter löschen.
export function resetDrosselungen(): void {
  db.clearDrosselungen();
  for (const k of Object.keys(currentDrosselung)) delete currentDrosselung[k];
}

// Aufgezeichnete Drosselungen eines Wechselrichters löschen.
export function resetDrosselungenForSource(sourceId: string): void {
  db.clearDrosselungenForSource(sourceId);
  delete currentDrosselung[sourceId];
}

// Alle Tageswerte löschen.
export function resetHistory(): void {
  db.clearHistory();
}

// Tageswerte eines Monats (JJJJ-MM) löschen.
export function deleteHistoryMonth(month: string): void {
  db.deleteHistoryMonth(month);
}

// Quellen-Konfiguration aktualisieren (ganze Liste).
export function setSources(next: SourceConfig[]): void {
  // Vor dem Überschreiben prüfen, ob sich bei einer emulierten §42c-Quelle die
  // Skalierung (jahresverbrauch) oder das Profil (emuProfile) geändert hat. Der
  // emulierte kumulierte Zählerstand skaliert direkt damit; sinkt er (z.B.
  // 3500 -> 2500 kWh/a), passt der bisherige VS-Anker nicht mehr und würde über
  // Monate 0-Werte liefern (negatives, auf 0 geklemmtes Delta). In dem Fall die
  // zugehörigen Anker verwerfen, damit beim nächsten Messwert frisch auf den
  // aktuellen (niedrigeren) Stand verankert wird und der Lastgang sofort wieder
  // korrekt weiterläuft.
  const prevById = new Map(sources.map((s) => [s.id, s]));
  for (const quelle of next) {
    if (!is42cRole(quelle.role) || quelle.mock !== "emu") continue;
    const prev = prevById.get(quelle.id);
    if (!prev) continue;
    const skalGeaendert = (prev.jahresverbrauch ?? 0) !== (quelle.jahresverbrauch ?? 0);
    const profilGeaendert = (prev.emuProfile ?? "") !== (quelle.emuProfile ?? "");
    if (skalGeaendert || profilGeaendert) {
      clearVsAnchor(`vs.42c.${quelle.id}`);
      clearVsAnchor(`vs.42cOut.${quelle.id}`);
      const aenderungen: string[] = [];
      if (skalGeaendert) {
        aenderungen.push(`Jahresverbrauch ${prev.jahresverbrauch ?? 0}->${quelle.jahresverbrauch ?? 0} kWh`);
      }
      if (profilGeaendert) aenderungen.push(`Profil ${prev.emuProfile ?? "-"}->${quelle.emuProfile ?? "-"}`);

      db.addLog(
        db.LOG_LEVELS.info,
        "sharing",
        `§42c-Quelle '${quelle.label}': ${aenderungen.join(", ")} geändert – Lastgang-Anker neu gesetzt.`,
      );
    }
  }

  sources = next.map((s) => ({
    ...s,
    intervalSec: Math.max(MIN_INTERVAL_SEC, Math.round(s.intervalSec) || 5),
    timeoutMs: Math.max(200, Math.round(s.timeoutMs) || 3000),
  }));

  db.saveSources(sources);
  startTimers();
}

// Quellen im Arbeitsspeicher. Im laufenden Betrieb statt db.loadSources verwenden.
export function getSources(): SourceConfig[] {
  return sources;
}

// --- Senken (emulierter Shelly Pro 3EM) ---
export function getSinks(): Sink[] {
  return sinks;
}

// Senken speichern, sofort neu berechnen und anzeigen.
export function setSinks(list: Sink[]): void {
  db.saveSinks(list);
  sinks = db.loadSinks();
  computeSinks();
  broadcast();
}

// Energy-Sharing: Verteilungsmodus (Settings) und statische Quoten je
// externer Quelle in einem Schritt aktualisieren.
export function updateSharingConfig(
  mode: "dynamisch" | "statisch" | undefined,
  quoten: Record<string, number> | undefined,
): void {
  if (mode) saveEnergySettings({ sharingMode: mode });
  if (quoten) {
    sources = sources.map((s) =>
      is42cRole(s.role) && quoten[s.id] != null ? { ...s, sharingQuote: quoten[s.id] } : s,
    );
    db.saveSources(sources);
  }
}

// Namen der Räume, denen Geräte zugeordnet werden.
export function getRooms(): string[] {
  return db.loadRooms();
}

// Raumnamen speichern.
export function setRooms(rooms: string[]): void {
  db.saveRooms(rooms);
}
