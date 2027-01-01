// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Protokoll von FLUX und der Steuerbox.

import { db, getSetting, setSetting } from "./verbindung.js";

// --- Logging (persistente Debug-Meldungen) ---
export const LOG_LEVELS = { debug: 10, info: 20, warn: 30, error: 40 } as const;
export type LogLevelName = keyof typeof LOG_LEVELS;

export const LOG_LEVEL_NAME: Record<number, LogLevelName> = {
  10: "debug",
  20: "info",
  30: "warn",
  40: "error",
};

const MAX_LOG_ROWS = 5000; // Ringpuffer-Obergrenze

export interface LogEntry {
  id: number;
  ts: string;
  level: number;
  levelName: LogLevelName;
  source: string;
  msg: string;
}

const insertLogStmt = db.prepare("INSERT INTO logs (ts, level, source, msg) VALUES (?, ?, ?, ?)");
let logRowEstimate = (db.prepare("SELECT COUNT(*) AS n FROM logs").get() as { n: number }).n;

// Mindest-Level, ab dem gespeichert wird (Default: info). Persistiert in Settings.
export function getLogMinLevel(): number {
  const v = Number(getSetting("logMinLevel"));
  return Number.isFinite(v) && v in LOG_LEVEL_NAME ? v : LOG_LEVELS.info;
}

// Ab welcher Stufe Meldungen gespeichert werden.
export function setLogMinLevel(level: number): void {
  if (level in LOG_LEVEL_NAME) setSetting("logMinLevel", level);
}

// --- EEBUS-Protokolle (Ansteuerung "lpp" + Ereignis "eebus") persistent ---
// Beide Protokolle waren früher reine RAM-Puffer und gingen bei jedem Neustart
// verloren. Sie werden jetzt in eebus_logs gespeichert (JSON je Eintrag), sodass
// sie Neustarts und DB-Migrationen überstehen. Ringpuffer je Art via LIMIT/DELETE.
const insertEebusLogStmt = db.prepare("INSERT INTO eebus_logs (kind, ts, data) VALUES (?, ?, ?)");

const trimEebusLogStmt = db.prepare(
  `DELETE FROM eebus_logs WHERE kind = ? AND id NOT IN (
     SELECT id FROM eebus_logs WHERE kind = ? ORDER BY id DESC LIMIT ?
   )`,
);

const loadEebusLogStmt = db.prepare("SELECT data FROM eebus_logs WHERE kind = ? ORDER BY id DESC LIMIT ?");

// Einen EEBUS-Log-Eintrag persistieren und den Ringpuffer (max) einhalten.
export function persistEebusLog(kind: "lpp" | "eebus", ts: string, data: unknown, max: number): void {
  try {
    insertEebusLogStmt.run(kind, ts, JSON.stringify(data));
    trimEebusLogStmt.run(kind, kind, max);
  } catch {
    /* Persistenz ist best-effort; RAM-Puffer bleibt maßgeblich */
  }
}

// Persistierte EEBUS-Log-Einträge laden (neueste zuerst), als geparste Objekte.
export function loadEebusLog(kind: "lpp" | "eebus", limit: number): unknown[] {
  try {
    const rows = loadEebusLogStmt.all(kind, limit) as unknown as Array<{ data: string }>;
    return rows
      .map((r) => {
        try {
          return JSON.parse(r.data);
        } catch {
          return null;
        }
      })
      .filter((x) => x != null);
  } catch {
    return [];
  }
}

// Alle persistierten Einträge einer Art löschen (für "Protokoll leeren").
const clearEebusLogStmt = db.prepare("DELETE FROM eebus_logs WHERE kind = ?");

// Protokoll der Steuerbox („eebus“) oder der Drosselung („lpp“) leeren.
export function clearEebusLogPersisted(kind: "lpp" | "eebus"): void {
  try {
    clearEebusLogStmt.run(kind);
  } catch {
    /* ignore */
  }
}

let logFehler: string | null = null;

// Letzter Fehler beim Schreiben ins Protokoll, danach gilt er als abgeholt.
export const nimmLogFehler = (): string | null => {
  const f = logFehler;
  logFehler = null;
  return f;
};

// Schreibt eine Logmeldung, sofern ihr Level >= Mindest-Speicher-Level ist.
export function addLog(level: number, source: string, msg: string): void {
  if (level < getLogMinLevel()) return;
  // Volle Platte oder gesperrte Datenbank: Eine Meldung, die nicht gespeichert werden
  // kann, darf den Betrieb nicht stoppen. pruefung.ts zeigt den Grund als Störung.
  try {
    insertLogStmt.run(new Date().toISOString(), level, source, msg);
  } catch (e: any) {
    console.error(`${source}: ${msg}`);
    logFehler = String(e?.message ?? e);
    return;
  }

  logRowEstimate++;
  // Ringpuffer: bei Überschreitung älteste Einträge kappen (selten, in Schüben).
  if (logRowEstimate > MAX_LOG_ROWS + 200) {
    db.exec(
      `DELETE FROM logs WHERE id IN (SELECT id FROM logs ORDER BY id ASC LIMIT ${logRowEstimate - MAX_LOG_ROWS})`,
    );
    logRowEstimate = MAX_LOG_ROWS;
  }
}

// Liest Logs (neueste zuerst), optional ab einem Mindest-Level gefiltert.
export function getLogs(minLevel = 0, limit = 1000): LogEntry[] {
  const rows = db
    .prepare("SELECT id, ts, level, source, msg FROM logs WHERE level >= ? ORDER BY id DESC LIMIT ?")
    .all(minLevel, limit) as Array<Omit<LogEntry, "levelName">>;
  return rows.map((r) => ({ ...r, levelName: LOG_LEVEL_NAME[r.level] ?? "info" }));
}

// Anzahl Logs je Level (für die Filter-Badges).
export function getLogCounts(): Record<LogLevelName, number> {
  const rows = db.prepare("SELECT level, COUNT(*) AS n FROM logs GROUP BY level").all() as Array<{
    level: number;
    n: number;
  }>;
  const out: Record<LogLevelName, number> = { debug: 0, info: 0, warn: 0, error: 0 };
  for (const r of rows) {
    const name = LOG_LEVEL_NAME[r.level];
    if (name) out[name] = r.n;
  }
  return out;
}

// Alle Meldungen löschen.
export function clearLogs(): void {
  db.exec("DELETE FROM logs");
  logRowEstimate = 0;
}
