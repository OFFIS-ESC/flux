// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstellen für Ausgabewerte, die andere Geräte abholen (zum Beispiel als nachgebildeter Shelly).

import { meldungVon } from "../gemeinsam/fehlermeldung.js";
import { Router } from "express";
import * as db from "../db.js";
import { registerCtDevice } from "../geraete/marstekCloud.js";
import { getCtBalancerSnapshot } from "../geraete/marstekCt.js";
import {
  evalSinkFormula,
  getSinkOutputPower,
  getSinks,
  getSinkStatus,
  getSources,
  setCtFadeout,
  setCtNoAcCharge,
  setCtNoAcDischarge,
  setSinks,
  sinkFormulaVariables,
} from "../poller.js";

export const router = Router();

// --- Senken (emulierter Shelly Pro 3EM) ---
// Senken-Konfiguration lesen (inkl. verfügbarer Netz-Quellen für die Auswahl).
router.get("/api/sinks", (_req, res) => {
  const netzQuellen = getSources()
    .filter((src) => src.role === "grid")
    .map((src) => ({ id: src.id, label: src.label, enabled: src.enabled }));
  // Alle Quellen mit Leistungswert – für frei konfigurierbare Offsets einer Senke.
  const alleQuellen = getSources()
    .filter((src) => src.role !== "helper" && src.role !== "info" && src.role !== "waterTank")
    .map((src) => ({ id: src.id, label: src.label, role: src.role, enabled: src.enabled }));
  res.json({
    sinks: getSinks(),
    status: getSinkStatus(),
    netzQuellen,
    alleQuellen,
    formulaVariables: sinkFormulaVariables(),
    ctBalancer: getCtBalancerSnapshot(),
  });
});

// Formel einer Senke prüfen + Live-Wert berechnen (für die Vorschau im Editor).
router.post("/api/sinks/formula/check", (req, res) => {
  const formula = typeof req.body?.formula === "string" ? req.body.formula : "";
  const baseSourceId = typeof req.body?.baseSourceId === "string" ? req.body.baseSourceId : undefined;
  res.json(evalSinkFormula(formula, baseSourceId));
});

// Senken speichern (komplette Liste).
router.post("/api/sinks", (req, res) => {
  const list = req.body?.sinks;
  if (Array.isArray(list)) {
    setSinks(list);
    res.json({ ok: true, sinks: getSinks() });
  } else {
    res.status(400).json({ ok: false, error: "sinks-Array erwartet" });
  }
});

// Schaltet den CT-Ausfade-Modus (AC-Speicher sanft auf 0) sofort, ohne die ganze
// Senke neu speichern zu müssen – für den Schalter auf der Senkenseite.
router.post("/api/sinks/ctfade", (req, res) => {
  const on = req.body?.on === true;
  const ok = setCtFadeout(on);
  res.json({ ok, fadeout: on });
});

// Schaltet den CT-Modus "kein AC-Laden" (CT-Wert auf >= 0 begrenzen) sofort.
router.post("/api/sinks/ctnoac", (req, res) => {
  const on = req.body?.on === true;
  const ok = setCtNoAcCharge(on);
  res.json({ ok, noAcCharge: on });
});

// Schaltet den CT-Modus "kein AC-Entladen" (CT-Wert auf <= 0 begrenzen) sofort.
router.post("/api/sinks/ctnoacdischarge", (req, res) => {
  const on = req.body?.on === true;
  const ok = setCtNoAcDischarge(on);
  res.json({ ok, noAcDischarge: on });
});

// Einmalige Registrierung eines CT002/CT003 in der Marstek-Cloud. Die
// Zugangsdaten (mailbox/password) kommen NUR in diesem Request und werden
// weder geloggt noch gespeichert. Bei Erfolg wird die erzeugte/gefundene CT-MAC
// in die betreffende Senke übernommen (sinkId), damit der Emulator sich mit
// derselben Identität meldet, die die Cloud kennt.
router.post("/api/sinks/register-ct", async (req, res) => {
  const mailbox = String(req.body?.mailbox ?? "").trim();
  const password = String(req.body?.password ?? "");
  const deviceType = req.body?.deviceType === "ct003" ? "ct003" : "ct002";
  const sinkId = typeof req.body?.sinkId === "string" ? req.body.sinkId : undefined;
  if (!mailbox || !password) {
    return res.status(400).json({ ok: false, error: "Mailbox und Passwort sind erforderlich." });
  }

  try {
    const result = await registerCtDevice({ mailbox, password, deviceType });
    // Bei Erfolg CT-MAC in die Senke übernehmen (falls sinkId übergeben).
    if (result.ok && result.ctMac && sinkId) {
      const sinks = getSinks().map((s) => (s.id === sinkId ? { ...s, ctMac: result.ctMac } : s));
      setSinks(sinks);
    }
    // Zugangsdaten NICHT loggen – nur das Ergebnis (ohne Klartext-Credentials).
    db.addLog(
      db.LOG_LEVELS.info,
      "marstek-cloud",
      `CT-Registrierung ${deviceType}: ${result.ok ? "OK" : "fehlgeschlagen"}${result.alreadyExisted ? " (bereits vorhanden)" : ""}`,
    );

    res.json(result);
  } catch (e: any) {
    db.addLog(db.LOG_LEVELS.warn, "marstek-cloud", `CT-Registrierung fehlgeschlagen: ${meldungVon(e)}`);
    res.status(400).json({ ok: false, error: e?.message ?? "Registrierung fehlgeschlagen" });
  }
});

// Emulierter Shelly Pro 3EM (Gen2 RPC): liefert die momentane Wirkleistung
// einer Senke unter /sink/:id/rpc/EM.GetStatus, feldidentisch zum echten Gerät.
// total_act_power positiv = Bezug (vom Speicher auszuregeln).
function shellyEmStatus(power: number) {
  // Gleichmäßig auf drei Phasen aufgeteilt, wie es ein 3EM bei symmetrischer
  // Last melden würde. Spannung/Frequenz als plausible Festwerte.
  const aufTausendstel = (v: number) => Math.round(v * 1000) / 1000;
  const aufZehntel = (v: number) => Math.round(v * 10) / 10;
  const pPh = power / 3;
  const voltage = 230.0;
  const leistungsfaktor = 1.0;
  const iPh = aufTausendstel(Math.abs(pPh) / voltage); // Strombetrag je Phase
  const phase = (p: number) => ({
    current: iPh,
    voltage: voltage,
    act_power: aufZehntel(p),
    aprt_power: aufZehntel(Math.abs(p)),
    pf: leistungsfaktor,
    freq: 50.0,
  });

  const phaseA = phase(pPh);
  const phaseB = phase(pPh);
  const phaseC = phase(pPh);
  return {
    id: 0,
    a_current: phaseA.current,
    a_voltage: phaseA.voltage,
    a_act_power: phaseA.act_power,
    a_aprt_power: phaseA.aprt_power,
    a_pf: phaseA.pf,
    a_freq: phaseA.freq,
    b_current: phaseB.current,
    b_voltage: phaseB.voltage,
    b_act_power: phaseB.act_power,
    b_aprt_power: phaseB.aprt_power,
    b_pf: phaseB.pf,
    b_freq: phaseB.freq,
    c_current: phaseC.current,
    c_voltage: phaseC.voltage,
    c_act_power: phaseC.act_power,
    c_aprt_power: phaseC.aprt_power,
    c_pf: phaseC.pf,
    c_freq: phaseC.freq,
    n_current: null,
    total_current: aufTausendstel(Math.abs(power) / voltage),
    total_act_power: Math.round(power * 1000) / 1000,
    total_aprt_power: aufTausendstel(Math.abs(power)),
    user_calibrated_phase: [],
  };
}

// Gen2 RPC-Form: /sink/:id/rpc/EM.GetStatus  (echtes Gerät: ...?id=0)
router.get("/sink/:id/rpc/EM.GetStatus", (req, res) => {
  const power = getSinkOutputPower(req.params.id);
  if (power == null) return res.status(404).json({ error: "unknown sink" });
  res.json(shellyEmStatus(power));
});

// Generische RPC-URL mit ?method=EM.GetStatus (alternative Aufrufform).
router.get("/sink/:id/rpc", (req, res) => {
  const power = getSinkOutputPower(req.params.id);
  if (power == null) return res.status(404).json({ error: "unknown sink" });
  res.json(shellyEmStatus(power));
});
