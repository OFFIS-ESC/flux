// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Merker, die einen Neustart überstehen müssen: Zählerstände bei Tagesbeginn, Regelzustände.

import { db, getSetting, setSetting } from "./verbindung.js";

// --- Reset-Anker ---
const getResetStmt = db.prepare("SELECT value FROM resets WHERE key = ?");

const setResetStmt = db.prepare(
  "INSERT INTO resets (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
);

// In-Memory-Spiegel der zuletzt geschriebenen/gelesenen Reset-Werte. Der Poller
// ruft setReset sehr häufig auf (mehrere Anker je Quelle, alle paar Sekunden),
// oft mit UNVERÄNDERTEM Wert (z. B. nachts stillstehende Zähler). Ohne Cache
// erzeugt jeder Aufruf einen DB-Write und damit unnötige SSD-Schreiblast. Mit
// dem Cache wird nur bei echter Wertänderung geschrieben.
const resetCache = new Map<string, number>();

// Gemerkte Zahl, meist ein Zählerstand, ab dem gezählt wird.
export function getReset(key: string, fallback = 0): number {
  const cached = resetCache.get(key);
  if (cached !== undefined) return cached;
  const row = getResetStmt.get(key) as { value: number } | undefined;
  const val = row?.value ?? fallback;
  // Nur einen tatsächlich vorhandenen DB-Wert cachen (nicht den Fallback, sonst
  // würde ein späteres setReset mit genau dem Fallback-Wert fälschlich als
  // "unverändert" übersprungen, obwohl noch nichts persistiert ist).
  if (row) resetCache.set(key, row.value);
  return val;
}

// Zahl dauerhaft merken. Geschrieben wird nur bei Änderung.
export function setReset(key: string, value: number): void {
  if (resetCache.get(key) === value) return; // unverändert -> kein DB-Write
  setResetStmt.run(key, value);
  resetCache.set(key, value);
}

// Letzter Tag, für den der Tageswechsel gelaufen ist.
export function getDayReset(): string {
  return getSetting("dayReset") ?? "";
}

// Tageswechsel für diesen Tag als erledigt merken.
export function setDayReset(date: string): void {
  setSetting("dayReset", date);
}

// Zuletzt per dailyTrigger (Tageswechsel-Regel) ausgelöster Kalendertag.
// Persistent, damit die Regel einen Neustart nicht als neuen Tageswechsel
// missversteht und nicht beim App-Start feuert.
export function getLastDailyTrigger(): string {
  return getSetting("lastDailyTrigger") ?? "";
}

// Tag merken, an dem die täglichen Aufgaben zuletzt liefen.
export function setLastDailyTrigger(date: string): void {
  setSetting("lastDailyTrigger", date);
}

// Generische, benannte Merker (z. B. für regel-spezifische Tages-Auslöser zu
// fester Uhrzeit). Key sollte eindeutig sein, etwa "dailyAt:<regelId>".
export function getNamedMarker(key: string): string {
  return getSetting(`marker:${key}`) ?? "";
}

// Beliebigen Merker setzen, etwa „diese Nachricht ging heute schon raus“.
export function setNamedMarker(key: string, value: string): void {
  setSetting(`marker:${key}`, value);
}

// Persistenter Aktiv-Zustand von Regeln (für zeitgesteuertes Auto-Off, das einen
// Neustart überstehen muss). Map ruleId -> Einschalt-Zeitstempel (ms).
export function getRuleActiveState(): Record<string, number> {
  try {
    const raw = getSetting("ruleActiveState");
    if (!raw) return {};
    const obj = JSON.parse(raw);
    return obj && typeof obj === "object" ? obj : {};
  } catch {
    return {};
  }
}

// Laufende Regeln merken, damit sie einen Neustart überstehen.
export function setRuleActiveState(state: Record<string, number>): void {
  setSetting("ruleActiveState", JSON.stringify(state));
}

// Sind die Anfangsstände der Zähler gesetzt?
export function getInitDone(): boolean {
  return getSetting("initDone") === "1";
}

// Anfangsstände der Zähler als gesetzt merken.
export function setInitDone(done: boolean): void {
  setSetting("initDone", done ? "1" : "0");
}
