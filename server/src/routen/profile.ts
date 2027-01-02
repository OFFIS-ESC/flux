// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstellen für Lastprofile.

import { Router } from "express";
import * as db from "../db.js";
import {
  dayProfile,
  exampleProfileCsv,
  getProfileData,
  listProfiles,
  parseProfileCsv,
  profileToCsv,
  setCustomProfiles,
} from "../strom/emu.js";
import { isoToday } from "./gemeinsam.js";

export const router = Router();

// --- Lastprofile (Emulations-Simulator) ---
// Liste aller verfügbaren Profile (eingebaut + benutzerdefiniert).
router.get("/api/profiles", (_req, res) => {
  res.json({ profiles: listProfiles() });
});

// Lastgang eines Profils für einen konkreten Tag (zur Visualisierung).
// Query: ?date=YYYY-MM-DD&jv=<Jahresverbrauch kWh> (jv optional, Default 1000)
router.get("/api/profiles/:name/day", (req, res) => {
  const name = req.params.name;
  if (!getProfileData(name)) return res.status(404).json({ error: "unknown profile" });
  const dateStr =
    typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : isoToday();
  const jv = Number(req.query.jv) > 0 ? Number(req.query.jv) : 1000;
  const [y, m, d] = dateStr.split("-").map(Number);
  const day = dayProfile(name, jv, new Date(y, m - 1, d));
  res.json({ name, date: dateStr, jahresverbrauch: jv, ...day });
});

// Download eines Profils im vollen CSV-Format.
router.get("/api/profiles/:name/download", (req, res) => {
  const csv = profileToCsv(req.params.name);
  if (csv == null) return res.status(404).json({ error: "unknown profile" });
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="lastprofil_${req.params.name}.csv"`);
  res.send(csv);
});

// Download einer leeren Vorlage (einfaches Format).
router.get("/api/profiles-template", (req, res) => {
  const dateiformat = String(req.query.format ?? "einfach");
  const format = dateiformat === "erweitert" || dateiformat === "vollstaendig" ? dateiformat : "einfach";
  const dateiname =
    format === "erweitert"
      ? "lastprofil_vorlage_erweitert.csv"
      : format === "vollstaendig"
        ? "lastprofil_vorlage_vollstaendig.csv"
        : "lastprofil_vorlage_einfach.csv";

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${dateiname}"`);
  res.send(exampleProfileCsv(format));
});

// Upload eines eigenen Profils. Body: { name, csv }.
router.post("/api/profiles", (req, res) => {
  const name = String(req.body?.name ?? "").trim();
  const csv = String(req.body?.csv ?? "");
  if (!name) return res.status(400).json({ ok: false, error: "Name fehlt." });
  if (!/^[A-Za-z0-9 _.\-]{1,40}$/.test(name)) {
    return res.status(400).json({
      ok: false,
      error: "Name darf nur Buchstaben, Ziffern, Leerzeichen, _ . - enthalten (max. 40).",
    });
  }

  const builtin = listProfiles().find((p) => p.name === name && p.builtin);
  if (builtin) return res.status(400).json({ ok: false, error: "Name ist ein eingebautes Profil." });
  try {
    const prof = parseProfileCsv(csv);
    const custom = db.loadCustomProfiles();
    custom[name] = prof;
    db.saveCustomProfiles(custom);
    setCustomProfiles(custom);
    res.json({ ok: true, profiles: listProfiles() });
  } catch (e: any) {
    res.status(400).json({ ok: false, error: e?.message ?? "Ungültiges Format." });
  }
});

// Löschen eines benutzerdefinierten Profils.
router.delete("/api/profiles/:name", (req, res) => {
  const name = req.params.name;
  const custom = db.loadCustomProfiles();
  if (!(name in custom)) return res.status(404).json({ ok: false, error: "Kein benutzerdefiniertes Profil." });
  delete custom[name];
  db.saveCustomProfiles(custom);
  setCustomProfiles(custom);
  res.json({ ok: true, profiles: listProfiles() });
});
