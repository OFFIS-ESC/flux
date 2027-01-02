// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstellen zum Sichern, Einlesen und Ansehen von Einstellungen und Messwerten.

import { meldungVon } from "../gemeinsam/fehlermeldung.js";
import { Router } from "express";
import {
  applyDataImport,
  buildDataExport,
  countDataExport,
  DATA_TABLE_LABELS,
  dataCalendar,
  dayDetail,
  deleteDataRange,
  inspectDataImport,
  runSql,
  sqlSchema,
  sqlSchreibt,
  reihenUmfang,
} from "../betrieb/dataexport.js";
import { getAllHubSubDevices } from "../geraete/ccu.js";
import * as db from "../db.js";
import { loadEebusConfig } from "../strom/eebus.js";
import {
  applyImport,
  buildExport,
  countSection,
  type ImportMode,
  inspectImport,
  SECTIONS,
} from "../betrieb/importexport.js";
import { loadLpcMonitorConfig } from "../strom/lpcMonitor.js";
import { loadLppControlConfig } from "../strom/lppControl.js";
import { getSources, setSources } from "../poller.js";
import { validateGridCoreValues } from "./gemeinsam.js";

export const router = Router();

// --- Import/Export der Einstellungen ---
router.get("/api/settings/sections", (_req, res) => {
  // Verfügbare Bereiche inkl. Info, wie viele Datensätze vorhanden sind.
  res.json(SECTIONS.map((s) => ({ key: s.key, label: s.label, count: countSection(s.key) })));
});

router.post("/api/settings/export", (req, res) => {
  const sel = Array.isArray(req.body?.sections) ? req.body.sections : SECTIONS.map((s) => s.key);
  const known = new Set(SECTIONS.map((s) => s.key));
  const sections = sel.filter((k: any) => known.has(k));
  res.json(buildExport(sections));
});

router.post("/api/settings/import/inspect", (req, res) => {
  try {
    const info = inspectImport(req.body?.data);
    const labels = SECTIONS.filter((s) => info.sections.includes(s.key));
    res.json({ ok: true, version: info.version, sections: labels });
  } catch (e: any) {
    res.status(400).json({ ok: false, error: e?.message ?? "ungültige Datei" });
  }
});

router.post("/api/settings/import", (req, res) => {
  try {
    const obj = req.body?.data;
    inspectImport(obj); // validiert Format
    const known = new Set(SECTIONS.map((s) => s.key));
    const sel = Array.isArray(req.body?.sections) ? req.body.sections.filter((k: any) => known.has(k)) : [];
    const mode: ImportMode = req.body?.mode === "replace" ? "replace" : "merge";

    // Wird die Quellen-Konfiguration importiert, vorab die Eindeutigkeit der
    // Netz-Quelle (Rolle "grid") prüfen – wie beim normalen Speichern.
    if (sel.includes("quellen") && Array.isArray(obj.sections?.quellen)) {
      let candidate = obj.sections.quellen;
      if (mode === "merge") {
        const byId = new Map(getSources().map((x) => [x.id, x]));
        for (const x of candidate) byId.set(x.id, x);
        candidate = [...byId.values()];
      }

      const gridErr = validateGridCoreValues(candidate);
      if (gridErr) {
        return res.status(400).json({
          ok: false,
          error: `Import abgebrochen: ${gridErr}`,
        });
      }
    }

    const applied = applyImport(obj, sel, mode, (list) => setSources(list as any));
    // Falls EEBUS-Konfigurationen importiert wurden, die laufenden Module sofort
    // neu laden, damit die Änderungen ohne Neustart wirksam werden.
    if (applied.includes("eebus")) {
      try {
        loadEebusConfig(db.getSettingRaw("eebusConfig") ?? null);
      } catch {
        /* ignore */
      }

      try {
        loadLppControlConfig(db.getSettingRaw("lppControlConfig") ?? null);
      } catch {
        /* ignore */
      }

      try {
        loadLpcMonitorConfig(db.getSettingRaw("lpcMonitorConfig") ?? null);
      } catch {
        /* ignore */
      }
    }

    db.addLog(db.LOG_LEVELS.info, "settings", `Import (${mode}): ${applied.join(", ") || "nichts"}`);
    res.json({ ok: true, applied });
  } catch (e: any) {
    res.status(400).json({ ok: false, error: e?.message ?? "Import fehlgeschlagen" });
  }
});

// --- Daten-Export/Import über Zeitspanne (Messdaten, getrennt von Einstellungen) ---
router.get("/api/data/export", (req, res) => {
  const von = String(req.query?.von ?? "").trim();
  const bis = String(req.query?.bis ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(von) || !/^\d{4}-\d{2}-\d{2}$/.test(bis)) {
    return res.status(400).json({ ok: false, error: "von/bis als YYYY-MM-DD erwartet" });
  }
  if (von > bis) return res.status(400).json({ ok: false, error: "Startdatum liegt nach Enddatum" });
  const data = buildDataExport(von, bis);
  db.addLog(
    db.LOG_LEVELS.info,
    "data",
    `Datenexport ${von}..${bis}: ${Object.values(data.counts).reduce((a, b) => a + b, 0)} Datensätze`,
  );

  res.json({ hemsDataExport: true, ...data });
});

// Vorschau: nur die Datensatzzahlen je Tabelle für den Zeitraum (ohne die Daten
// selbst zu laden) – für die Anzeige "wie viele Daten enthalten sind", analog zum
// Einstellungs-Export.
router.get("/api/data/export/preview", (req, res) => {
  const von = String(req.query?.von ?? "").trim();
  const bis = String(req.query?.bis ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(von) || !/^\d{4}-\d{2}-\d{2}$/.test(bis)) {
    return res.status(400).json({ ok: false, error: "von/bis als YYYY-MM-DD erwartet" });
  }
  if (von > bis) return res.status(400).json({ ok: false, error: "Startdatum liegt nach Enddatum" });
  res.json({ ok: true, ...countDataExport(von, bis), labels: DATA_TABLE_LABELS });
});

// Umfang der Gerätereihen je Quelle und Messwert. Eigener Aufruf, weil das Zählen bei Millionen Werten dauert.
router.get("/api/data/export/reihen", (req, res) => {
  const von = String(req.query?.von ?? "").trim();
  const bis = String(req.query?.bis ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(von) || !/^\d{4}-\d{2}-\d{2}$/.test(bis) || von > bis) {
    return res.status(400).json({ ok: false, error: "von/bis als YYYY-MM-DD erwartet" });
  }
  const quellen = new Map(getSources().map((s) => [s.id, s.label]));
  const punkte = new Map(
    getAllHubSubDevices().map((d) => [
      `${d.sourceId}|${d.id}`,
      d.room && !d.name.includes(d.room) ? `${d.room}, ${d.name}` : d.name,
    ]),
  );

  const intern: Record<string, string> = { _ModusCode: "Betriebsart", _Laeuft: "Kompressor läuft" };
  res.json({
    ok: true,
    quellen: reihenUmfang(von, bis).map((x) => ({
      n: x.n,
      name: quellen.get(x.quelle) ?? "Gelöschte Quelle",
      geloescht: !quellen.has(x.quelle),
      reihen: x.reihen.map((r) => ({
        n: r.n,
        fein: r.tabelle === "device_power",
        label: punkte.get(`${x.quelle}|${r.label}`) ?? intern[r.label] ?? r.label,
      })),
    })),
  });
});

router.post("/api/data/import/inspect", (req, res) => {
  try {
    const info = inspectDataImport(req.body?.data);
    res.json({ ok: true, ...info, labels: DATA_TABLE_LABELS });
  } catch (e: any) {
    res.status(400).json({ ok: false, error: e?.message ?? "Ungültige Datei" });
  }
});

router.post("/api/data/import", (req, res) => {
  try {
    const obj = req.body?.data;
    const mode = req.body?.mode === "overwrite" ? "overwrite" : "skip";
    const written = applyDataImport(obj, mode);
    const total = Object.values(written).reduce((a, b) => a + b, 0);
    db.addLog(db.LOG_LEVELS.info, "data", `Datenimport (${mode}): ${total} Datensätze geschrieben`);
    res.json({ ok: true, written, labels: DATA_TABLE_LABELS });
  } catch (e: any) {
    res.status(400).json({ ok: false, error: e?.message ?? "Import fehlgeschlagen" });
  }
});

// Kalender-Übersicht eines Jahres: je Tag mit Daten die Slot-Fülle.
router.get("/api/data/calendar", (req, res) => {
  const year = Number(req.query?.year);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    return res.status(400).json({ ok: false, error: "year (2000..2100) erwartet" });
  }
  res.json({ ok: true, year, days: dataCalendar(year) });
});

// Detail eines einzelnen Tages (für das Overlay).
router.get("/api/data/day", (req, res) => {
  const date = String(req.query?.date ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ ok: false, error: "date als YYYY-MM-DD erwartet" });
  }
  try {
    res.json({ ok: true, ...dayDetail(date), labels: DATA_TABLE_LABELS });
  } catch (e) {
    res.status(500).json({ ok: false, error: meldungVon(e) });
  }
});

// Messdaten eines Tagesbereichs löschen.
router.post("/api/data/delete", (req, res) => {
  const von = String(req.body?.von ?? "").trim();
  const bis = String(req.body?.bis ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(von) || !/^\d{4}-\d{2}-\d{2}$/.test(bis)) {
    return res.status(400).json({ ok: false, error: "von/bis als YYYY-MM-DD erwartet" });
  }
  if (von > bis) return res.status(400).json({ ok: false, error: "Startdatum liegt nach Enddatum" });
  const deleted = deleteDataRange(von, bis);
  const total = Object.values(deleted).reduce((a, b) => a + b, 0);
  db.addLog(db.LOG_LEVELS.warn, "data", `Datenlöschung ${von}..${bis}: ${total} Datensätze entfernt`);
  res.json({ ok: true, deleted, labels: DATA_TABLE_LABELS });
});

// Datenbankschema (Tabellen + Spalten) für die SQL-Hilfestellung.
router.get("/api/data/sql/schema", (_req, res) => {
  try {
    res.json({ ok: true, schema: sqlSchema() });
  } catch (e) {
    res.status(500).json({ ok: false, error: meldungVon(e) });
  }
});

// Direkte SQL-Ausführung (Abfragen und Eingriffe). Bewusst mächtig.
router.post("/api/data/sql", (req, res) => {
  const sql = String(req.body?.sql ?? "");
  // Eingriffe nur mit ausdrücklicher Bestätigung.
  if (sqlSchreibt(sql) && req.body?.bestaetigt !== true) {
    return res.status(409).json({
      ok: false,
      bestaetigen: true,
      error: "Diese Anweisung verändert die Datenbank und muss bestätigt werden.",
    });
  }

  try {
    const result = runSql(sql);
    if (result.kind === "changes") {
      db.addLog(db.LOG_LEVELS.warn, "sql", `SQL-Eingriff: ${result.changes} Zeile(n) betroffen | ${sql.slice(0, 200)}`);
    }
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(400).json({ ok: false, error: meldungVon(e) });
  }
});
