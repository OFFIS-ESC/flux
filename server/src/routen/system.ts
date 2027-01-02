// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstellen für Zustand, Version, Updates und Protokoll.

import { meldungVon } from "../gemeinsam/fehlermeldung.js";
import { Router } from "express";
import { DEMO, PORT } from "../config.js";
import * as db from "../db.js";
import { ergebnisGesehen, spieleEin } from "../betrieb/einspielen.js";
import { broadcast, getDiagnostics, getState, subscribe } from "../poller.js";
import { filtereState, rechteVon } from "../nutzer/rechte.js";
import { OhneSignatur } from "../signatur.js";
import {
  blendeAus,
  setzeNachts,
  setzeUpdateSuche,
  spieleNeuesteEin,
  sucheUpdate,
  updateStand,
} from "../betrieb/updates.js";
import { getStoerungen, hakeAb, schalteStumm } from "../betrieb/stoerungen.js";
import { APP_VERSION } from "../version.js";

export const router = Router();

// --- SSE: Live-State-Stream ---
router.get("/api/stream", (req, res) => {
  const rechte = rechteVon(req);
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });

  res.flushHeaders();

  // sofort aktuellen State senden
  res.write(`data: ${JSON.stringify(filtereState(getState(), rechte))}\n\n`);

  const unsubscribe = subscribe((state) => {
    res.write(`data: ${JSON.stringify(filtereState(state, rechte))}\n\n`);
  });

  // Heartbeat gegen Timeouts
  const wecker = setInterval(() => res.write(": ping\n\n"), 20000);

  req.on("close", () => {
    clearInterval(wecker);
    unsubscribe();
  });
});

// einmaliger State-Abruf (z.B. für initiales Laden ohne SSE)
router.get("/api/state", (req, res) => res.json(filtereState(getState(), rechteVon(req))));

// Diagnose: warum läuft die kWh-Aggregation (noch) nicht?
router.get("/api/diag", (_req, res) => res.json(getDiagnostics()));

// Störungen: ansehen, abhaken, stummschalten
router.get("/api/stoerungen", (req, res) =>
  res.json({
    ok: true,
    stoerungen:
      rechteVon(req).stufe === "verwalten" ? getStoerungen() : getStoerungen().map(({ detail: _d, ...s }) => s),
  }),
);

router.post("/api/stoerungen/erledigt", (req, res) => {
  const ok = hakeAb(String(req.body?.id ?? ""));
  broadcast();
  res
    .status(ok ? 200 : 409)
    .json(ok ? { ok } : { ok, error: "Diese Störung besteht noch. Du kannst sie stummschalten." });
});

router.post("/api/stoerungen/stumm", (req, res) => {
  const id = String(req.body?.id ?? "");
  if (!id) return void res.status(400).json({ ok: false, error: "id fehlt" });
  schalteStumm(id, req.body?.an !== false);
  broadcast();
  res.json({ ok: true });
});

// Fehler in der Oberfläche landen im Protokoll. Sonst sieht sie nur, wer die Konsole öffnet.
let gemeldet = 0;

setInterval(() => {
  gemeldet = 0;
}, 3600_000).unref();

router.post("/api/logs/oberflaeche", (req, res) => {
  if (gemeldet++ < 30) {
    db.addLog(
      db.LOG_LEVELS.error,
      "oberflaeche",
      `${String(req.body?.seite ?? "").slice(0, 60)}: ${String(req.body?.text ?? "").slice(0, 600)}`,
    );
  }

  res.json({ ok: true });
});

router.get("/api/version", (_req, res) => res.json({ version: APP_VERSION, demo: DEMO, port: PORT }));
router.get("/api/update", (_req, res) => res.json({ ok: true, ...updateStand(APP_VERSION) }));
router.post("/api/update/suchen", async (_req, res) => res.json({ ok: true, ...(await sucheUpdate(APP_VERSION)) }));

router.post("/api/update/gesehen", (req, res) => {
  if (req.body?.was === "ergebnis") {
    ergebnisGesehen();
  } else {
    blendeAus();
  }

  res.json({ ok: true, ...updateStand(APP_VERSION) });
});

router.post("/api/update/installieren", async (_req, res) => {
  try {
    await spieleNeuesteEin(APP_VERSION);
    res.json({ ok: true, ...updateStand(APP_VERSION) });
  } catch (e) {
    res.status(409).json({ ok: false, error: meldungVon(e) });
  }
});

router.post("/api/update/paket", async (req, res) => {
  // Eigene Kopfzeile: Fremde Webseiten können sie nicht mitschicken.
  if (req.headers["content-type"] !== "application/zip") {
    return void res.status(415).json({ ok: false, error: "Erwartet wird eine ZIP-Datei." });
  }
  const ohneSignatur = req.headers["x-flux-ohne-signatur"] === "ja"; // nach Rückfrage in der Oberfläche
  try {
    await spieleEin(
      { art: "datei", strom: req, gross: Number(req.headers["content-length"]) || 0, ohneSignatur },
      APP_VERSION,
    );
    res.json({ ok: true, ...updateStand(APP_VERSION) });
  } catch (e) {
    if (!res.headersSent) {
      res
        .status(409)
        .set("Connection", "close")
        .json({ ok: false, error: meldungVon(e), ohneSignatur: e instanceof OhneSignatur });
    }
  }
});

router.post("/api/update/einstellung", (req, res) => {
  if (typeof req.body?.an === "boolean") setzeUpdateSuche(req.body.an);
  if (typeof req.body?.nachts === "boolean") setzeNachts(req.body.nachts, req.body?.uhr);
  res.json({ ok: true, ...updateStand(APP_VERSION) });
});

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
