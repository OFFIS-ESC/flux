// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstellen für Zustand, Version, Updates und Protokoll.

import { Router } from "express";
import { DEMO } from "../config.js";
import * as db from "../db.js";
import { ergebnisGesehen, spieleEin } from "../einspielen.js";
import { getDiagnostics, getState, subscribe } from "../poller.js";
import { OhneSignatur } from "../signatur.js";
import { blendeAus, setzeUpdateSuche, spieleNeuesteEin, sucheUpdate, updateStand } from "../updates.js";
import { APP_VERSION } from "../version.js";

export const router = Router();

// --- SSE: Live-State-Stream ---
router.get("/api/stream", (req, res) => {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  res.flushHeaders();

  // sofort aktuellen State senden
  res.write(`data: ${JSON.stringify(getState())}\n\n`);

  const unsubscribe = subscribe((state) => {
    res.write(`data: ${JSON.stringify(state)}\n\n`);
  });

  // Heartbeat gegen Timeouts
  const hb = setInterval(() => res.write(": ping\n\n"), 20000);

  req.on("close", () => {
    clearInterval(hb);
    unsubscribe();
  });
});

// einmaliger State-Abruf (z.B. für initiales Laden ohne SSE)
router.get("/api/state", (_req, res) => res.json(getState()));

// Diagnose: warum läuft die kWh-Aggregation (noch) nicht?
router.get("/api/diag", (_req, res) => res.json(getDiagnostics()));

router.get("/api/version", (_req, res) => res.json({ version: APP_VERSION, demo: DEMO }));
router.get("/api/update", (_req, res) => res.json({ ok: true, ...updateStand(APP_VERSION) }));
router.post("/api/update/suchen", async (_req, res) => res.json({ ok: true, ...(await sucheUpdate(APP_VERSION)) }));
router.post("/api/update/gesehen", (req, res) => { if (req.body?.was === "ergebnis") ergebnisGesehen(); else blendeAus(); res.json({ ok: true, ...updateStand(APP_VERSION) }); });
router.post("/api/update/installieren", async (_req, res) => { try { await spieleNeuesteEin(APP_VERSION); res.json({ ok: true, ...updateStand(APP_VERSION) }); } catch (e: any) { res.status(409).json({ ok: false, error: e?.message ?? String(e) }); } });
router.post("/api/update/paket", async (req, res) => {
  // Eigene Kopfzeile: Fremde Webseiten können sie nicht mitschicken.
  if (req.headers["content-type"] !== "application/zip") return void res.status(415).json({ ok: false, error: "Erwartet wird eine ZIP-Datei." });
  const ohneSignatur = req.headers["x-flux-ohne-signatur"] === "ja"; // nach Rückfrage in der Oberfläche
  try { await spieleEin({ art: "datei", strom: req, gross: Number(req.headers["content-length"]) || 0, ohneSignatur }, APP_VERSION); res.json({ ok: true, ...updateStand(APP_VERSION) }); }
  catch (e: any) { if (!res.headersSent) res.status(409).set("Connection", "close").json({ ok: false, error: e?.message ?? String(e), ohneSignatur: e instanceof OhneSignatur }); }
});
router.post("/api/update/einstellung", (req, res) => { setzeUpdateSuche(req.body?.an !== false); res.json({ ok: true, ...updateStand(APP_VERSION) }); });

// --- Debug / Logs ---
// Logs lesen: ?min=<level>&limit=<n>. Liefert auch Counts + Mindest-Level.
router.get("/api/logs", (req, res) => {
  const min = Number(req.query.min);
  const minLevel = Number.isFinite(min) ? min : 0;
  const limit = Math.min(5000, Number(req.query.limit) || 1000);
  res.json({
    logs: db.getLogs(minLevel, limit),
    counts: db.getLogCounts(),
    minStoreLevel: db.getLogMinLevel(),
  });
});
// Mindest-Speicher-Level setzen (welche Level überhaupt gespeichert werden).
router.post("/api/logs/level", (req, res) => {
  const level = Number(req.body?.level);
  if (level in db.LOG_LEVEL_NAME) {
    db.setLogMinLevel(level);
    res.json({ ok: true, minStoreLevel: db.getLogMinLevel() });
  } else {
    res.status(400).json({ ok: false, error: "Ungültiges Level." });
  }
});
// Alle Logs löschen.
router.delete("/api/logs", (_req, res) => {
  db.clearLogs();
  res.json({ ok: true });
});
