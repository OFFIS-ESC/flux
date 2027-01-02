// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Daten aus einer älteren Datenbank übernehmen. Läuft beim Laden, nachdem alle Tabellen da sind.

import { meldungVon } from "../gemeinsam/fehlermeldung.js";
import fs from "node:fs";
import path from "node:path";
import { DATEN } from "../config.js";
import { addLog, LOG_LEVELS } from "./protokoll.js";
import { loadSources } from "./quellen.js";
import { db } from "./verbindung.js";

// --- Einmalige Datenübernahme aus einer vorherigen Version (hems_old.db) ---
// Liegt neben der aktuellen hems.db eine Datei "hems_old.db", werden daraus die
// Daten und Einstellungen in die neue DB übernommen. Es wird NICHT die ganze
// Datei kopiert (neue Versionen können zusätzliche Spalten/Tabellen haben),
// sondern je Tabelle nur die Spalten-Schnittmenge (alt ∩ neu). So bleibt das
// neue Schema unangetastet. Nach erfolgreicher Übernahme wird hems_old.db in
// hems_old.imported.<zeitstempel>.db umbenannt, damit die Übernahme nicht bei
// jedem Start erneut läuft.
export interface OldDbImportResult {
  imported: boolean;
  tables: Array<{ table: string; rows: number }>;
  error?: string;
}

let oldDbImportResult: OldDbImportResult = { imported: false, tables: [] };

// Ergebnis der einmaligen Übernahme aus einer älteren Datenbank.
export function getOldDbImportResult(): OldDbImportResult {
  return oldDbImportResult;
}

function migrateFromOldDb() {
  const oldPath = path.join(DATEN, "hems_old.db");
  if (!fs.existsSync(oldPath)) return;

  // Tabellen, die übernommen werden. settings zuerst (Einstellungen), dann die
  // Zeitreihen/Stammdaten. Nur Tabellen, die es in beiden DBs gibt, werden
  // angefasst; fehlende werden übersprungen.
  const TABLES = [
    "settings",
    "history",
    "resets",
    "viertelstunden",
    "pv_viertelstunden",
    "consumer_viertelstunden",
    "sharing_viertelstunden",
    "wasser_viertelstunden",
    "waerme_viertelstunden",
    "brennstoff_viertelstunden",
    "brennstoff_stand",
    "brennstoff_ablesung",
    "brennstoff_lieferung",
    "wasser_zaehler",
    "warmwasser_data",
    "warmwasser_weitere",
    "wp_data",
    "wp_power",
    "wp_kpi_tag",
    "wp_kpi_weitere",
    "drosselungen",
    "spotpreise",
    "pv_prognose",
    "logs",
    "rule_log",
    "bauplan",
    // Anomalie-Erkennung (Verlauf + Feedback) und EEBUS-Protokolle: müssen bei der
    // Versionsübernahme mitkommen, sonst ist die Anomalie-Liste nach dem Update leer.
    "anomalie_log",
    "anomalie_feedback",
    "eebus_logs",
    // Generische Geräte-Datenreihen (Luftsensor, Lüftung, 3D-Drucker, ...).
    "device_data",
    "device_power",
    // Zugangskontrolle-Protokoll.
    "access_log",
    // Verschickte Push-Nachrichten.
    "push_log",
    // CO₂-Bilanz (Netzintensität × Netzbezug je Viertelstunde).
    "co2_log",
    // Spritpreis-Verlauf.
    "fuel_log",
    "wetter_stunde",
    // Fahrzeug-Positionsverlauf.
    "vehicle_pos",
    // HeishaMon-Schreibprotokoll (Steuerbefehle).
    "heisha_log",
    // Wärmepumpen-Einstellungsprofile (Sichern/Wiederherstellen).
    "wp_profile",
    // Wochen-Fahrplan der Wärmepumpe.
    "wp_schedule",
  ];

  const tableCols = (attach: string, table: string): string[] => {
    try {
      const rows = db.prepare(`PRAGMA ${attach}table_info(${table})`).all() as Array<{ name: string }>;
      return rows.map((r) => r.name);
    } catch {
      return [];
    }
  };

  try {
    db.exec(`ATTACH DATABASE '${oldPath.replace(/'/g, "''")}' AS old`);
  } catch (e) {
    oldDbImportResult = { imported: false, tables: [], error: `ATTACH fehlgeschlagen: ${meldungVon(e)}` };
    return;
  }

  const übernommen: Array<{ table: string; rows: number }> = [];
  try {
    // Prüfen, welche Tabellen in der alten DB existieren.
    const oldTables = new Set(
      (db.prepare("SELECT name FROM old.sqlite_master WHERE type='table'").all() as Array<{ name: string }>).map(
        (r) => r.name,
      ),
    );

    for (const tabelle of TABLES) {
      if (!oldTables.has(tabelle)) continue;
      const neuCols = tableCols("", tabelle); // Spalten der neuen DB
      const altCols = tableCols("old.", tabelle); // Spalten der alten DB
      const common = neuCols.filter((c) => altCols.includes(c));
      if (common.length === 0) continue;
      const colList = common.map((c) => `"${c}"`).join(", ");
      // INSERT OR REPLACE: bei Primärschlüssel-Konflikt gewinnt der alte Wert
      // (die neue DB ist beim Erststart ohnehin leer). Nur gemeinsame Spalten.
      const before = (db.prepare(`SELECT COUNT(*) AS c FROM "${tabelle}"`).get() as { c: number }).c;
      db.exec(`INSERT OR REPLACE INTO "${tabelle}" (${colList}) SELECT ${colList} FROM old."${tabelle}"`);
      const after = (db.prepare(`SELECT COUNT(*) AS c FROM "${tabelle}"`).get() as { c: number }).c;
      übernommen.push({ table: tabelle, rows: after - before });
    }

    oldDbImportResult = { imported: true, tables: übernommen };
  } catch (e) {
    oldDbImportResult = { imported: false, tables: übernommen, error: meldungVon(e) };
  } finally {
    try {
      db.exec("DETACH DATABASE old");
    } catch {
      /* ignore */
    }
  }

  // Alte Datei nach erfolgreicher Übernahme wegräumen, damit sie nicht bei jedem
  // Start erneut eingelesen wird.
  if (oldDbImportResult.imported) {
    try {
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      fs.renameSync(oldPath, path.join(DATEN, `hems_old.imported.${stamp}.db`));
    } catch {
      /* ignore */
    }
  }
}

// JETZT sind alle Tabellen angelegt – Übernahme aus hems_old.db durchführen.
// (Muss nach ALLEN CREATE-TABLE-Statements stehen, damit jede Ziel-Tabelle
// existiert und die Daten – auch Anomalie/EEBUS-Logs – übernommen werden.)
migrateFromOldDb();

// Einmalige Migration der Wärmepumpen-Datenreihen in die verallgemeinerte
// device_data/device_power-Struktur. Idempotent: läuft nur, solange noch
// wp_data/wp_power-Zeilen existieren und eine WP-Quelle bekannt ist.
(function migrateWpToDevice() {
  try {
    const hatWp = db.prepare("SELECT COUNT(*) AS c FROM wp_data").get()?.c ?? 0;
    const hatWpPower = db.prepare("SELECT COUNT(*) AS c FROM wp_power").get()?.c ?? 0;
    if (hatWp === 0 && hatWpPower === 0) return;
    const wpSrc = loadSources().find((s) => s.deviceType === "heatpump");
    if (!wpSrc) return; // ohne bekannte Quelle nicht migrieren (später erneut)
    const wpId = wpSrc.id;
    db.exec("BEGIN");
    try {
      db.prepare(
        `INSERT INTO device_data (source_id, ts, label, value)
         SELECT ?, ts, label, value FROM wp_data
         WHERE NOT EXISTS (
           SELECT 1 FROM device_data d WHERE d.source_id = ? AND d.ts = wp_data.ts AND d.label = wp_data.label
         )`,
      ).run(wpId, wpId);

      db.prepare(
        `INSERT INTO device_power (source_id, ts, value)
         SELECT ?, ts, value FROM wp_power
         WHERE NOT EXISTS (
           SELECT 1 FROM device_power p WHERE p.source_id = ? AND p.ts = wp_power.ts
         )`,
      ).run(wpId, wpId);

      db.exec("DELETE FROM wp_data");
      db.exec("DELETE FROM wp_power");
      db.exec("COMMIT");
      addLog(LOG_LEVELS.info, "migration", `Waermepumpen-Daten in device_data/device_power migriert (Quelle ${wpId})`);
    } catch (e) {
      try {
        db.exec("ROLLBACK");
      } catch {
        /* ignore */
      }

      addLog(LOG_LEVELS.warn, "migration", `WP->device-Migration fehlgeschlagen: ${meldungVon(e)}`);
    }
  } catch {
    /* Tabellen evtl. noch nicht da */
  }
})();
