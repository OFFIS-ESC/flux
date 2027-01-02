// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstellen für Vorgaben des Netzbetreibers (§ 14a, § 9), Anomalien und externe Energiemanager.

import { meldungVon } from "../gemeinsam/fehlermeldung.js";
import { Router } from "express";
import {
  bewerteAnomalie,
  getAnomalieConfig,
  getAnomalieFeedbackProtokoll,
  getAnomalieHistorie,
  getAnomalieStatus,
  getAnomalieVorschlaege,
  getBaselineTransparenz,
  quittiereAnomalie,
  saveAnomalieConfig,
  wendeVorschlagAn,
} from "../auswertung/anomaly.js";
import * as db from "../db.js";
import {
  applyIncomingFailsafe,
  applyIncomingHeartbeat,
  applyIncomingLimit,
  clearEebusLog,
  getEebusLog,
  getEebusState,
  getSidecarHttp,
  serializeEebusConfig,
  setConnectionState,
  setEebusConfig,
  setEigenerSki,
  setSidecarHttp,
  simulateEvent,
} from "../strom/eebus.js";
import { beschreibungFuerSenke, EXTHEMS_VARIABLE_NAMEN, HEMS_GROESSEN } from "../strom/extHems.js";
import { validateFormula } from "../regeln/formula.js";
import { netzvorgabe, wechselrichterAus } from "../anlage/netz.js";
import { bestaetigt, teilZu } from "../anlage/stand.js";
import {
  getLpcMonitorConfig,
  getLpcMonitorLog,
  getLpcMonitorStatus,
  serializeLpcMonitorConfig,
  setLpcMonitorConfig,
} from "../strom/lpcMonitor.js";
import {
  erkenneInverterAusQuellen,
  getLppControlConfig,
  getLppControlLog,
  getLppRegelStatus,
  serializeLppControlConfig,
  setLppControlConfig,
  testInverterWrite,
} from "../strom/lppControl.js";
import { getSources } from "../poller.js";

export const router = Router();

// --- EEBUS: Empfang von Steuerbefehlen einer Steuerbox (§14a/§9) ---
router.get("/api/eebus/state", (_req, res) => {
  res.json({ ok: true, state: getEebusState() });
});

router.get("/api/eebus/log", (req, res) => {
  const limit = Number(req.query?.limit ?? 200) || 200;
  res.json({ ok: true, log: getEebusLog(limit) });
});

router.post("/api/eebus/log/clear", (_req, res) => {
  clearEebusLog();
  res.json({ ok: true });
});

router.post("/api/eebus/config", (req, res) => {
  const koerper = req.body ?? {};
  const cfg: any = {};
  if (typeof koerper.enabled === "boolean") cfg.enabled = koerper.enabled;
  if (typeof koerper.steuerboxSki === "string") cfg.steuerboxSki = koerper.steuerboxSki.trim() || null;
  if (typeof koerper.eigenerSki === "string") cfg.eigenerSki = koerper.eigenerSki.trim() || null;
  if (koerper.lpcFailsafe && typeof koerper.lpcFailsafe === "object") {
    cfg.lpcFailsafe = {
      wert: Number(koerper.lpcFailsafe.wert) || 0,
      dauerSek: Number(koerper.lpcFailsafe.dauerSek) || 7200,
    };
  }
  if (koerper.lppFailsafe && typeof koerper.lppFailsafe === "object") {
    cfg.lppFailsafe = {
      wert: Number(koerper.lppFailsafe.wert) || 0,
      dauerSek: Number(koerper.lppFailsafe.dauerSek) || 7200,
    };
  }
  const zustand = setEebusConfig(cfg);
  db.setSettingRaw("eebusConfig", serializeEebusConfig());
  res.json({ ok: true, state: zustand });
});

// Simulator-Eingang (für Tests ohne echte Steuerbox).
router.post("/api/eebus/simulate", (req, res) => {
  const kind = String(req.body?.kind ?? "").trim();
  const useCase = req.body?.useCase === "lpp" ? "lpp" : "lpc";
  const wert = Number(req.body?.wert) || 0;
  const dauerSek = req.body?.dauerSek == null ? null : Number(req.body.dauerSek) || 0;
  if (!kind) return res.status(400).json({ ok: false, error: "kind erwartet" });
  simulateEvent(kind, useCase, wert, dauerSek);
  res.json({ ok: true, state: getEebusState() });
});

// Ingest-Endpunkt: der EEBUS-Sidecar meldet hier empfangene Steuerbefehle.
// Dies ist die interne Empfangsschnittstelle, die der Go-Sidecar bedient.
router.post("/api/eebus/ingest", (req, res) => {
  const koerper = req.body ?? {};
  const kind = String(koerper.kind ?? "").trim();
  const useCase = koerper.useCase === "lpp" ? "lpp" : "lpc";
  const wert = Number(koerper.wert) || 0;
  const dauerSek = koerper.dauerSek == null ? null : Number(koerper.dauerSek) || 0;
  try {
    switch (kind) {
      case "limit":
        applyIncomingLimit(useCase, !!koerper.aktiv, wert, dauerSek);
        break;
      case "failsafe":
        applyIncomingFailsafe(useCase, wert, dauerSek ?? 7200);
        break;
      case "heartbeat":
        applyIncomingHeartbeat();
        break;
      case "connect":
        setConnectionState(true, typeof koerper.ski === "string" ? koerper.ski : undefined);
        break;
      case "disconnect":
        setConnectionState(false);
        break;
      case "own":
        if (typeof koerper.ownSki === "string") setEigenerSki(koerper.ownSki);
        break;
      default:
        return res.status(400).json({ ok: false, error: "unbekanntes kind" });
    }

    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ ok: false, error: meldungVon(e) });
  }
});

// Status des Sidecars abfragen (eigener SKI, Verbindungszustand) – wird an den
// Sidecar durchgereicht, sofern er läuft.
router.get("/api/eebus/sidecar/status", async (_req, res) => {
  try {
    const r = await fetch(`${getSidecarHttp()}/status`, { signal: AbortSignal.timeout(3000) });
    const d = await r.json();
    res.json({ ok: true, sidecar: d, running: true });
  } catch {
    res.json({ ok: true, running: false });
  }
});

// SKI der Steuerbox an den Sidecar weiterreichen.
router.post("/api/eebus/sidecar/config", async (req, res) => {
  const remoteSki = typeof req.body?.remoteSki === "string" ? req.body.remoteSki.trim() : "";
  if (typeof req.body?.sidecarHttp === "string" && req.body.sidecarHttp.trim()) {
    setSidecarHttp(req.body.sidecarHttp.trim());
  }

  try {
    const antwort = await fetch(`${getSidecarHttp()}/config`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ remoteSki }),
      signal: AbortSignal.timeout(3000),
    });

    const daten = await antwort.json();
    res.json({ ok: true, sidecar: daten });
  } catch (e) {
    res.status(502).json({ ok: false, error: `Sidecar nicht erreichbar: ${meldungVon(e)}` });
  }
});

// Was Gebäude & Anlagen zu den Wechselrichtern sagt, und welche dort angekreuzten Anlagen in der Liste fehlen.
function ausAnlage() {
  const eingerichtete = getLppControlConfig().inverter;
  const wechselrichter = Object.fromEntries(
    eingerichtete.flatMap((i) => {
      const x = wechselrichterAus(i.sourceId);
      return x ? [[i.id, x]] : [];
    }),
  );

  const vorhanden = new Set(Object.values(wechselrichter).map((x) => x.teil));
  return {
    anlage: wechselrichter,
    begrenzt: netzvorgabe().einspeisung.map((t) => ({
      id: t.id,
      name: t.name,
      inListe: vorhanden.has(t.id) || t.ziele.some((z) => vorhanden.has(z.zu)),
    })),
  };
}

// --- §9-Umsetzung (LPP-Einspeisedrosselung, Live-Regelung mehrerer WR) ---
router.get("/api/lppcontrol/config", (_req, res) => {
  res.json({
    ok: true,
    config: getLppControlConfig(),
    log: getLppControlLog(100),
    regel: getLppRegelStatus(),
    ...ausAnlage(),
  });
});

router.post("/api/lppcontrol/config", (req, res) => {
  const koerper = req.body ?? {};
  const patch: any = {};
  for (const k of ["enabled", "scharf", "persistent"] as const)
    if (typeof koerper[k] === "boolean") patch[k] = koerper[k];
  for (const k of ["reserveW", "regelIntervalSek"] as const) {
    if (koerper[k] != null && Number.isFinite(Number(koerper[k]))) patch[k] = Number(koerper[k]);
  }
  if (Array.isArray(koerper.inverter)) patch.inverter = koerper.inverter;
  const cfg = setLppControlConfig(patch);
  db.setSettingRaw("lppControlConfig", serializeLppControlConfig());
  res.json({ ok: true, config: cfg });
});

// Test-Schreibvorgang für einen bestimmten WR (respektiert Dry-Run/Scharf).
router.post("/api/lppcontrol/test", async (req, res) => {
  const invId = typeof req.body?.invId === "string" ? req.body.invId : "";
  const prozent = Number(req.body?.prozent);
  if (!invId || !Number.isFinite(prozent)) {
    return res.status(400).json({ ok: false, error: "invId und prozent erwartet" });
  }
  const r = await testInverterWrite(invId, prozent);
  res.json(r);
});

// Steuerbare Wechselrichter automatisch aus den Quellen erkennen (Vorschlag).
router.get("/api/lppcontrol/erkennen", (_req, res) => {
  const vorschlag = erkenneInverterAusQuellen(getSources());
  res.json({ ok: true, inverter: vorschlag });
});

// --- Anomalie-Erkennung (eigenständiges Subsystem) ---
router.get("/api/anomalie/status", (_req, res) => {
  // Objektlisten für die Konfigurations-UI: überwachbare Verbraucher (für
  // Baseline-Übersteuerung und Urlaubs-Auswahl) und Wasserzähler.
  const verbraucher = getSources()
    .filter((s) => s.role === "consumer" && s.enabled !== false)
    .map((s) => ({ id: s.id, label: s.label }));
  const wasserzaehler = getSources()
    .filter((s) => s.role === "water" && s.enabled !== false)
    .map((s) => ({ id: s.id, label: s.label }));

  res.json({
    ok: true,
    status: getAnomalieStatus(),
    config: getAnomalieConfig(),
    historie: getAnomalieHistorie(100),
    objekte: { verbraucher, wasserzaehler },
    baselineTransparenz: getBaselineTransparenz(verbraucher),
    feedbackProtokoll: getAnomalieFeedbackProtokoll(50),
    vorschlaege: getAnomalieVorschlaege(),
  });
});

// Stufe 4: einen Verbesserungsvorschlag per Ein-Klick übernehmen.
router.post("/api/anomalie/vorschlag", (req, res) => {
  const id = req.body?.id;
  if (typeof id !== "string") return res.status(400).json({ ok: false, error: "id erwartet" });
  const ok = wendeVorschlagAn(id);
  res.json({ ok, config: getAnomalieConfig(), vorschlaege: getAnomalieVorschlaege() });
});

router.post("/api/anomalie/config", (req, res) => {
  const koerper = req.body ?? {};
  const cur = getAnomalieConfig();
  const next = { ...cur };
  if (typeof koerper.enabled === "boolean") next.enabled = koerper.enabled;
  if (koerper.vorschlagSchwelle != null && Number.isFinite(Number(koerper.vorschlagSchwelle))) {
    next.vorschlagSchwelle = Math.max(2, Number(koerper.vorschlagSchwelle));
  }

  if (Array.isArray(koerper.detektoren)) {
    next.detektoren = cur.detektoren.map((detektor) => {
      const patch = koerper.detektoren.find((x: any) => x?.id === detektor.id);
      if (!patch) return detektor;
      return {
        ...detektor,
        enabled: typeof patch.enabled === "boolean" ? patch.enabled : detektor.enabled,
        params: { ...detektor.params, ...(patch.params && typeof patch.params === "object" ? patch.params : {}) },
        ignoriert: Array.isArray(patch.ignoriert)
          ? patch.ignoriert.filter((s: unknown) => typeof s === "string")
          : detektor.ignoriert,
        erzwungen: Array.isArray(patch.erzwungen)
          ? patch.erzwungen.filter((s: unknown) => typeof s === "string")
          : detektor.erzwungen,
        urlaubStart:
          patch.urlaubStart !== undefined
            ? typeof patch.urlaubStart === "string"
              ? patch.urlaubStart
              : null
            : detektor.urlaubStart,
        urlaubEnde:
          patch.urlaubEnde !== undefined
            ? typeof patch.urlaubEnde === "string"
              ? patch.urlaubEnde
              : null
            : detektor.urlaubEnde,
        ueberwachteVerbraucher: Array.isArray(patch.ueberwachteVerbraucher)
          ? patch.ueberwachteVerbraucher.filter((s: unknown) => typeof s === "string")
          : detektor.ueberwachteVerbraucher,
        ueberwacheWasser:
          typeof patch.ueberwacheWasser === "boolean" ? patch.ueberwacheWasser : detektor.ueberwacheWasser,
        ueberwachteHue: Array.isArray(patch.ueberwachteHue)
          ? patch.ueberwachteHue.filter((s: unknown) => typeof s === "string")
          : detektor.ueberwachteHue,
      };
    });
  }

  saveAnomalieConfig(next);
  res.json({ ok: true, config: getAnomalieConfig() });
});

router.post("/api/anomalie/quittieren", (req, res) => {
  const id = req.body?.id;
  if (typeof id !== "string") return res.status(400).json({ ok: false, error: "id erwartet" });
  const ok = quittiereAnomalie(id);
  res.json({ ok, status: getAnomalieStatus() });
});

// Feedback zu einer Anomalie geben (Stufe 3): "richtig" | "unwichtig" | "fehlalarm".
// Quittiert zugleich, wenn die Anomalie noch aktiv ist. Funktioniert auch für
// bereits beendete Anomalien (in der Historie).
router.post("/api/anomalie/feedback", (req, res) => {
  const id = req.body?.id;
  const feedback = req.body?.feedback;
  if (typeof id !== "string") return res.status(400).json({ ok: false, error: "id erwartet" });
  if (feedback !== "richtig" && feedback !== "unwichtig" && feedback !== "fehlalarm") {
    return res.status(400).json({ ok: false, error: "feedback muss richtig|unwichtig|fehlalarm sein" });
  }
  const ok = bewerteAnomalie(id, feedback);
  res.json({
    ok,
    status: getAnomalieStatus(),
    historie: getAnomalieHistorie(100),
    feedbackProtokoll: getAnomalieFeedbackProtokoll(50),
  });
});

// --- §14a-Überwachung (LPC): SteuVE-Bezug gegen Limit prüfen (nur Anzeige) ---
router.get("/api/lpcmonitor/config", (_req, res) => {
  const est = getEebusState();
  res.json({
    ok: true,
    config: getLpcMonitorConfig(),
    status: getLpcMonitorStatus(est.lpc.aktiv, est.lpc.wert),
    log: getLpcMonitorLog(100),
    steuerbox: netzvorgabe().box,
    // Früher hier eingetragene Geräte, die bei der Steuerbox nicht angekreuzt sind.
    nurHier: ((v) =>
      v.bezug.length
        ? getLpcMonitorConfig()
            .steuve.filter((s) => !v.bezug.some((t) => t.quellen?.includes(s.sourceId)))
            .map((s) => ({ ...s, teil: ((a) => (a ? teilZu(a, s.sourceId)?.id : undefined))(bestaetigt()) }))
        : [])(netzvorgabe()),
  });
});

router.post("/api/lpcmonitor/config", (req, res) => {
  const koerper = req.body ?? {};
  const patch: any = {};
  if (typeof koerper.enabled === "boolean") patch.enabled = koerper.enabled;
  if (koerper.warnschwelleProzent != null && Number.isFinite(Number(koerper.warnschwelleProzent))) {
    patch.warnschwelleProzent = Number(koerper.warnschwelleProzent);
  }
  if (Array.isArray(koerper.steuve)) {
    patch.steuve = koerper.steuve
      .filter((s: any) => s && typeof s.sourceId === "string")
      .map((s: any) => ({
        id: String(s.id ?? `steuve_${Math.random().toString(36).slice(2, 8)}`),
        name: String(s.name ?? ""),
        sourceId: String(s.sourceId),
      }));
  }

  const cfg = setLpcMonitorConfig(patch);
  db.setSettingRaw("lpcMonitorConfig", serializeLpcMonitorConfig());
  res.json({ ok: true, config: cfg });
});

// --- extHems: Datenbereitstellung an externe HEMS ---
// Kuratierte Liste der bereitstellbaren Größen (für die Auswahl im Frontend).
router.get("/api/exthems/groessen", (_req, res) => {
  res.json({ ok: true, groessen: HEMS_GROESSEN, variablen: EXTHEMS_VARIABLE_NAMEN });
});

// Prüft eine benutzerdefinierte Formel-Größe gegen die erlaubten Variablen.
router.post("/api/exthems/formel/check", (req, res) => {
  const formel = typeof req.body?.formel === "string" ? req.body.formel : "";
  const r = validateFormula(formel, EXTHEMS_VARIABLE_NAMEN);
  res.json(r);
});

// Generiert die verständliche Schnittstellenbeschreibung für eine Senke (per
// gepostetem Sink-Objekt, damit auch ungespeicherte Entwürfe beschreibbar sind).
router.post("/api/exthems/beschreibung", (req, res) => {
  const sink = req.body?.sink;
  if (!sink || typeof sink !== "object") {
    return res.status(400).json({ ok: false, error: "sink-Objekt erwartet" });
  }
  try {
    res.json({ ok: true, text: beschreibungFuerSenke(sink) });
  } catch (e) {
    res.status(500).json({ ok: false, error: meldungVon(e) });
  }
});
