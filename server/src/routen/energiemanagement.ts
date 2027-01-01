// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstellen für Vorgaben des Netzbetreibers (§ 14a, § 9), Anomalien und externe Energiemanager.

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
} from "../anomaly.js";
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
} from "../eebus.js";
import { beschreibungFuerSenke, EXTHEMS_VARIABLE_NAMEN, HEMS_GROESSEN } from "../extHems.js";
import { validateFormula } from "../formula.js";
import { netzvorgabe, wechselrichterAus } from "../anlage/netz.js";
import { bestaetigt, teilZu } from "../anlage/stand.js";
import {
  getLpcMonitorConfig,
  getLpcMonitorLog,
  getLpcMonitorStatus,
  serializeLpcMonitorConfig,
  setLpcMonitorConfig,
} from "../lpcMonitor.js";
import {
  erkenneInverterAusQuellen,
  getLppControlConfig,
  getLppControlLog,
  getLppRegelStatus,
  serializeLppControlConfig,
  setLppControlConfig,
  testInverterWrite,
} from "../lppControl.js";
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
  const b = req.body ?? {};
  const cfg: any = {};
  if (typeof b.enabled === "boolean") cfg.enabled = b.enabled;
  if (typeof b.steuerboxSki === "string") cfg.steuerboxSki = b.steuerboxSki.trim() || null;
  if (typeof b.eigenerSki === "string") cfg.eigenerSki = b.eigenerSki.trim() || null;
  if (b.lpcFailsafe && typeof b.lpcFailsafe === "object") {
    cfg.lpcFailsafe = { wert: Number(b.lpcFailsafe.wert) || 0, dauerSek: Number(b.lpcFailsafe.dauerSek) || 7200 };
  }
  if (b.lppFailsafe && typeof b.lppFailsafe === "object") {
    cfg.lppFailsafe = { wert: Number(b.lppFailsafe.wert) || 0, dauerSek: Number(b.lppFailsafe.dauerSek) || 7200 };
  }
  const st = setEebusConfig(cfg);
  db.setSettingRaw("eebusConfig", serializeEebusConfig());
  res.json({ ok: true, state: st });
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
  const b = req.body ?? {};
  const kind = String(b.kind ?? "").trim();
  const useCase = b.useCase === "lpp" ? "lpp" : "lpc";
  const wert = Number(b.wert) || 0;
  const dauerSek = b.dauerSek == null ? null : Number(b.dauerSek) || 0;
  try {
    switch (kind) {
      case "limit":
        applyIncomingLimit(useCase, !!b.aktiv, wert, dauerSek);
        break;
      case "failsafe":
        applyIncomingFailsafe(useCase, wert, dauerSek ?? 7200);
        break;
      case "heartbeat":
        applyIncomingHeartbeat();
        break;
      case "connect":
        setConnectionState(true, typeof b.ski === "string" ? b.ski : undefined);
        break;
      case "disconnect":
        setConnectionState(false);
        break;
      case "own":
        if (typeof b.ownSki === "string") setEigenerSki(b.ownSki);
        break;
      default:
        return res.status(400).json({ ok: false, error: "unbekanntes kind" });
    }

    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ ok: false, error: e?.message ?? String(e) });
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
    const r = await fetch(`${getSidecarHttp()}/config`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ remoteSki }),
      signal: AbortSignal.timeout(3000),
    });

    const d = await r.json();
    res.json({ ok: true, sidecar: d });
  } catch (e: any) {
    res.status(502).json({ ok: false, error: `Sidecar nicht erreichbar: ${e?.message ?? e}` });
  }
});

// Was Gebäude & Anlagen zu den Wechselrichtern sagt, und welche dort angekreuzten Anlagen in der Liste fehlen.
function ausAnlage() {
  const c = getLppControlConfig().inverter;
  const wr = Object.fromEntries(
    c.flatMap((i) => {
      const x = wechselrichterAus(i.sourceId);
      return x ? [[i.id, x]] : [];
    }),
  );

  const da = new Set(Object.values(wr).map((x) => x.teil));
  return {
    anlage: wr,
    begrenzt: netzvorgabe().einspeisung.map((t) => ({
      id: t.id,
      name: t.name,
      inListe: da.has(t.id) || t.ziele.some((z) => da.has(z.zu)),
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
  const b = req.body ?? {};
  const patch: any = {};
  for (const k of ["enabled", "scharf", "persistent"] as const) if (typeof b[k] === "boolean") patch[k] = b[k];
  for (const k of ["reserveW", "regelIntervalSek"] as const) {
    if (b[k] != null && Number.isFinite(Number(b[k]))) patch[k] = Number(b[k]);
  }
  if (Array.isArray(b.inverter)) patch.inverter = b.inverter;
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
  const b = req.body ?? {};
  const cur = getAnomalieConfig();
  const next = { ...cur };
  if (typeof b.enabled === "boolean") next.enabled = b.enabled;
  if (b.vorschlagSchwelle != null && Number.isFinite(Number(b.vorschlagSchwelle))) {
    next.vorschlagSchwelle = Math.max(2, Number(b.vorschlagSchwelle));
  }

  if (Array.isArray(b.detektoren)) {
    next.detektoren = cur.detektoren.map((d) => {
      const patch = b.detektoren.find((x: any) => x?.id === d.id);
      if (!patch) return d;
      return {
        ...d,
        enabled: typeof patch.enabled === "boolean" ? patch.enabled : d.enabled,
        params: { ...d.params, ...(patch.params && typeof patch.params === "object" ? patch.params : {}) },
        ignoriert: Array.isArray(patch.ignoriert)
          ? patch.ignoriert.filter((s: any) => typeof s === "string")
          : d.ignoriert,
        erzwungen: Array.isArray(patch.erzwungen)
          ? patch.erzwungen.filter((s: any) => typeof s === "string")
          : d.erzwungen,
        urlaubStart:
          patch.urlaubStart !== undefined
            ? typeof patch.urlaubStart === "string"
              ? patch.urlaubStart
              : null
            : d.urlaubStart,
        urlaubEnde:
          patch.urlaubEnde !== undefined
            ? typeof patch.urlaubEnde === "string"
              ? patch.urlaubEnde
              : null
            : d.urlaubEnde,
        ueberwachteVerbraucher: Array.isArray(patch.ueberwachteVerbraucher)
          ? patch.ueberwachteVerbraucher.filter((s: any) => typeof s === "string")
          : d.ueberwachteVerbraucher,
        ueberwacheWasser: typeof patch.ueberwacheWasser === "boolean" ? patch.ueberwacheWasser : d.ueberwacheWasser,
        ueberwachteHue: Array.isArray(patch.ueberwachteHue)
          ? patch.ueberwachteHue.filter((s: any) => typeof s === "string")
          : d.ueberwachteHue,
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
  const b = req.body ?? {};
  const patch: any = {};
  if (typeof b.enabled === "boolean") patch.enabled = b.enabled;
  if (b.warnschwelleProzent != null && Number.isFinite(Number(b.warnschwelleProzent))) {
    patch.warnschwelleProzent = Number(b.warnschwelleProzent);
  }
  if (Array.isArray(b.steuve)) {
    patch.steuve = b.steuve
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
  } catch (e: any) {
    res.status(500).json({ ok: false, error: e?.message ?? String(e) });
  }
});
