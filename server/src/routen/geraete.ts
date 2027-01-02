// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstellen für Geräte: Wallbox, Fahrzeug, Lüftung, Klima, MQTT, Smart Meter Gateway und weitere.

import type { Tankstelle } from "../gemeinsam/geraete/zustand.js";
import { meldungVon } from "../gemeinsam/fehlermeldung.js";
import { bausteinStand, schalteBaustein } from "../geraete/bausteine/bausteine.js";
import { istBaustein } from "../geraete/bausteine/beschreibungen.js";
import { Router } from "express";
import { getAllAirStates } from "../geraete/airsensor.js";
import * as db from "../db.js";
import { ALS_APP, BROKER_PORT } from "../config.js";
import { hat, rechteVon } from "../nutzer/rechte.js";
import {
  evccSetAlwaysCharge,
  evccSetLimitSoc,
  evccSetMaxCurrent,
  evccSetMinCurrent,
  evccSetMode,
  evccSetPhases,
  getAllEvccStates,
} from "../geraete/evcc.js";
import { getFuelState, parseStationIds } from "../geraete/fuel.js";
import {
  acSetFan,
  acSetMode,
  acSetPower,
  acSetTemp,
  acSetVane,
  acSetWideVane,
  getAcState,
  getAllAcStates,
} from "../geraete/mitsubishiac.js";
import { getMqttStatus, getMqttTopics } from "../netzwerk/mqttbroker.js";
import { entferne, erneuere, istLeserThema, legeAn, mqttSchutz, setzeStufe } from "../netzwerk/mqttZugang.js";
import { ladevorgaenge } from "../mobilitaet/ladevorgaenge.js";
import { getPleosState } from "../geraete/pleos.js";
import { getSources, getState } from "../poller.js";
import { getAllPrusaStates } from "../geraete/prusa.js";
import { getSmgwState, readSmgwState, setSmgwState, TAF_KATALOG } from "../geraete/smgw.js";
import { getAllValloxStates, valloxSetPower, valloxSetSpeed } from "../geraete/vallox.js";

export const router = Router();

// --- MQTT-Broker: Status + Topics ---
router.get("/api/mqtt/status", (_req, res) => {
  res.json({ ok: true, an: BROKER_PORT > 0, app: ALS_APP, ...getMqttStatus(), port: BROKER_PORT || 1883 });
});

router.get("/api/mqtt/topics", (_req, res) => {
  res.json({
    ok: true, // Karten und PINs gehören nicht in diese Übersicht.
    topics: getMqttTopics().map((t) =>
      /\/(card|pin)$/.test(t.topic) && istLeserThema(t.topic) ? { ...t, lastPayload: "(verborgen)" } : t,
    ),
  });
});

// Anmeldung der Geräte am Broker. Das Passwort eines Zugangs gibt es nur beim Anlegen.
router.get("/api/mqtt/schutz", (_req, res) => res.json(mqttSchutz()));

router.post("/api/mqtt/schutz", (req, res) => {
  const s = req.body?.stufe;
  if (!["aus", "zugang", "alle"].includes(s)) {
    return void res.status(400).json({ ok: false, error: "Unbekannte Stufe" });
  }
  setzeStufe(s);
  res.json(mqttSchutz());
});

router.post("/api/mqtt/schutz/zugang", async (req, res) => {
  const r = await legeAn(String(req.body?.name ?? ""), req.body?.leser === true);
  res.status(r.ok ? 200 : 400).json(r);
});

router.post("/api/mqtt/schutz/zugang/:id/passwort", async (req, res) => {
  const r = await erneuere(req.params.id);
  res.status(r.ok ? 200 : 404).json(r);
});

router.delete("/api/mqtt/schutz/zugang/:id", (req, res) => {
  const ok = entferne(req.params.id);
  res.status(ok ? 200 : 404).json({ ok });
});

// --- Geräte aus geraete/bausteine: Stand und Befehle, für alle gleich ---
router.get("/api/bausteine", (_req, res) => {
  const geraete = getSources().flatMap((quelle) => {
    if (quelle.enabled === false || !istBaustein(quelle.role)) return [];
    const stand = bausteinStand(quelle.id);
    return [
      {
        sourceId: quelle.id,
        rolle: quelle.role,
        label: quelle.label,
        ok: stand?.ok ?? false,
        fehler: stand?.fehler,
        werte: stand?.werte ?? {},
      },
    ];
  });
  res.json({ ok: true, geraete });
});

router.post("/api/bausteine/schalten", async (req, res) => {
  const { sourceId, befehl, wert } = req.body ?? {};
  const quelle = getSources().find((s) => s.id === sourceId && istBaustein(s.role));
  if (!quelle) return void res.status(400).json({ ok: false, error: "Das Gerät gibt es nicht." });
  try {
    await schalteBaustein(quelle, String(befehl), wert);
    res.json({ ok: true });
  } catch (e) {
    res.json({ ok: false, error: meldungVon(e) });
  }
});

// --- Vallox-Lüftungsanlage: Zustände + Steuerung ---
router.get("/api/vallox/devices", (_req, res) => {
  const devices = getAllValloxStates().map((st) => {
    const src = getSources().find((s) => s.id === st.sourceId);
    return { ...st, label: src?.label ?? st.sourceId };
  });
  res.json({ ok: true, devices });
});

router.post("/api/vallox/set", async (req, res) => {
  const { sourceId, feld, wert } = req.body ?? {};
  const src = getSources().find((s) => s.id === sourceId && s.role === "vallox");
  if (!src) return res.status(400).json({ ok: false, error: "Vallox-Quelle nicht gefunden" });
  const cfg = {
    extern: src.geraeteMqttExtern,
    host: src.geraeteMqttHost,
    port: src.geraeteMqttPort,
    topic: src.geraeteMqttTopic ?? "vallox",
  };

  let antwort: { ok: boolean; error?: string };
  if (feld === "power") {
    antwort = valloxSetPower(cfg, wert === true || wert === "on" || wert === "ON");
  } else if (feld === "speed") {
    antwort = valloxSetSpeed(cfg, Number(wert));
  } else {
    antwort = { ok: false, error: "Unbekanntes Feld" };
  }

  res.json(antwort);
});

// --- Luftsensor: Zustände (für Kachel) ---
router.get("/api/air/devices", (_req, res) => {
  const devices = getAllAirStates().map((st) => {
    const src = getSources().find((s) => s.id === st.sourceId);
    return { ...st, label: src?.label ?? st.sourceId };
  });
  res.json({ ok: true, devices });
});

// --- Elektroauto (evcc): Live-Status + Steuerung ---
router.get("/api/evcc/devices", (_req, res) => {
  const devices = getAllEvccStates().map((st) => {
    const src = getSources().find((s) => s.id === st.sourceId);
    return { ...st, label: src?.label ?? st.sourceId };
  });
  res.json({ ok: true, devices });
});

router.post("/api/evcc/mode", async (req, res) => {
  const { sourceId, mode } = req.body ?? {};
  const src = getSources().find((s) => s.id === sourceId && s.role === "evcc");
  if (!src) return res.status(400).json({ ok: false, error: "evcc-Quelle nicht gefunden" });
  const r = await evccSetMode({ host: src.evccHost ?? "", loadpoint: src.evccLoadpoint }, String(mode));
  res.json(r);
});

router.post("/api/evcc/limitsoc", async (req, res) => {
  const { sourceId, soc } = req.body ?? {};
  const src = getSources().find((s) => s.id === sourceId && s.role === "evcc");
  if (!src) return res.status(400).json({ ok: false, error: "evcc-Quelle nicht gefunden" });
  const r = await evccSetLimitSoc({ host: src.evccHost ?? "", loadpoint: src.evccLoadpoint }, Number(soc));
  res.json(r);
});

router.post("/api/evcc/mincurrent", async (req, res) => {
  const { sourceId, ampere } = req.body ?? {};
  const src = getSources().find((s) => s.id === sourceId && s.role === "evcc");
  if (!src) return res.status(400).json({ ok: false, error: "evcc-Quelle nicht gefunden" });
  res.json(await evccSetMinCurrent({ host: src.evccHost ?? "", loadpoint: src.evccLoadpoint }, Number(ampere)));
});

router.post("/api/evcc/maxcurrent", async (req, res) => {
  const { sourceId, ampere } = req.body ?? {};
  const src = getSources().find((s) => s.id === sourceId && s.role === "evcc");
  if (!src) return res.status(400).json({ ok: false, error: "evcc-Quelle nicht gefunden" });
  res.json(await evccSetMaxCurrent({ host: src.evccHost ?? "", loadpoint: src.evccLoadpoint }, Number(ampere)));
});

router.post("/api/evcc/phases", async (req, res) => {
  const { sourceId, phasen } = req.body ?? {};
  const src = getSources().find((s) => s.id === sourceId && s.role === "evcc");
  if (!src) return res.status(400).json({ ok: false, error: "evcc-Quelle nicht gefunden" });
  res.json(await evccSetPhases({ host: src.evccHost ?? "", loadpoint: src.evccLoadpoint }, Number(phasen)));
});

// Diagnose: roher Loadpoint aus /api/state (um zu sehen, welche Felder die
// installierte evcc-Version tatsächlich liefert – z. B. alwaysCharge, phasesConfigured).
router.get("/api/evcc/raw", async (_req, res) => {
  const src = getSources().find((s) => s.role === "evcc" && s.enabled !== false);
  if (!src) return res.json({ ok: false, error: "Keine evcc-Quelle" });
  try {
    const base = (src.evccHost ?? "").includes("://") ? src.evccHost : `http://${src.evccHost}`;
    const antwort = await fetch(`${base!.replace(/\/+$/, "")}/api/state`);
    const daten: any = await antwort.json();
    const lps = daten?.loadpoints ?? daten?.result?.loadpoints ?? [];
    const ladepunkt = lps[(src.evccLoadpoint ?? 1) - 1] ?? {};
    // Nur die für uns relevanten Felder zeigen (kompakt).
    const relevant: Record<string, unknown> = {};
    for (const schluessel of [
      "mode",
      "alwaysCharge",
      "phasesConfigured",
      "phasesEnabled",
      "phasesActive",
      "minCurrent",
      "maxCurrent",
      "effectiveMinCurrent",
      "effectiveMaxCurrent",
      "chargerPhases1p3p",
    ]) {
      relevant[schluessel] = ladepunkt[schluessel];
    }

    res.json({ ok: true, relevant, alleFelder: Object.keys(ladepunkt) });
  } catch (e: any) {
    res.json({ ok: false, error: e?.message ?? "Abruf fehlgeschlagen" });
  }
});

router.post("/api/evcc/alwayscharge", async (req, res) => {
  const { sourceId, wert } = req.body ?? {};
  const src = getSources().find((s) => s.id === sourceId && s.role === "evcc");
  if (!src) return res.status(400).json({ ok: false, error: "evcc-Quelle nicht gefunden" });
  res.json(await evccSetAlwaysCharge({ host: src.evccHost ?? "", loadpoint: src.evccLoadpoint }, String(wert)));
});

// Ladehistorie (alle Ladevorgänge) einer evcc-Quelle.
router.get("/api/evcc/sessions", async (req, res) => {
  const sourceId = typeof req.query?.sourceId === "string" ? req.query.sourceId : "";
  const src = getSources().find((s) => (sourceId ? s.id === sourceId : s.role === "evcc") && s.role === "evcc");
  if (!src) return res.json({ ok: false, error: "Keine evcc-Quelle", sessions: [] });
  const r = await ladevorgaenge(src);
  res.json(r);
});

// --- Smart Meter Gateway (HAN-Schnittstelle, BSI TR-03109-1) ---
// Liefert den zuletzt gepollten Zustand aller SMGW-Quellen (für die SMGW-Seite)
// sowie den TAF-Referenzkatalog.
router.get("/api/smgw", (_req, res) => {
  const sources = getSources().filter((s) => s.role === "smgw");
  const quellen = sources.map((quelle) => {
    const zustand = getSmgwState(quelle.id);
    return {
      sourceId: quelle.id,
      label: quelle.label,
      enabled: quelle.enabled !== false,
      host: quelle.smgwHost ?? "",
      variant: quelle.smgwVariant ?? "ppc",
      state: zustand ?? null,
    };
  });

  res.json({ ok: true, quellen, tafKatalog: TAF_KATALOG });
});

// Verbindungstest/Sofortabruf einer SMGW-Quelle (für die Konfiguration und den
// „Jetzt abrufen"-Knopf). Liest live über die HAN-Schnittstelle und liefert den
// vollständigen Zustand zurück.
router.post("/api/smgw/test", async (req, res) => {
  const sourceId = typeof req.body?.sourceId === "string" ? req.body.sourceId : "";
  const src = getSources().find((s) => s.id === sourceId && s.role === "smgw");
  if (!src) return res.json({ ok: false, error: "Keine SMGW-Quelle gefunden" });
  try {
    const zustand = await readSmgwState({
      host: src.smgwHost ?? "",
      port: src.smgwPort,
      user: src.smgwUser ?? "",
      password: src.smgwPassword ?? "",
      variant: src.smgwVariant ?? "ppc",
      path: src.smgwPath,
      rejectUnauthorized: src.smgwRejectUnauthorized ?? false,
      timeoutMs: src.timeoutMs ?? 12000,
    });

    setSmgwState(src.id, zustand);
    res.json({ ok: true, state: zustand });
  } catch (fehler: any) {
    const msg = fehler?.message ?? "Abruf fehlgeschlagen";
    // Fehlerzustand hinterlegen, damit die SMGW-Seite den Grund anzeigt.
    setSmgwState(src.id, {
      ok: false,
      error: msg,
      at: Date.now(),
      variant: src.smgwVariant ?? "ppc",
      meters: [],
      tafs: [],
      profiles: [],
      logEntries: [],
    });

    res.json({ ok: false, error: msg });
  }
});

// --- Fahrzeugdaten (Pleos / Hyundai-Kia-Genesis) ---
router.get("/api/vehicle/devices", (req, res) => {
  const devices = getSources()
    .filter((q) => q.role === "pleosVehicle" && q.enabled !== false)
    .map((quelle) => {
      const zustand = getPleosState(quelle.id);
      // Tage bis Ablauf des API-Keys (für rechtzeitige Erinnerung).
      let tokenTageRest: number | null = null;
      if (quelle.pleosValidUntil) {
        const d = new Date(quelle.pleosValidUntil);
        if (!isNaN(d.getTime())) tokenTageRest = Math.round((d.getTime() - Date.now()) / 86400000);
      }

      return {
        sourceId: quelle.id,
        label: quelle.label ?? "Fahrzeug",
        brand: quelle.pleosBrand,
        persistPos: quelle.pleosPersistPos === true,
        validUntil: quelle.pleosValidUntil ?? null,
        tokenTageRest,
        ok: zustand?.ok ?? false,
        error: zustand?.error,
        ts: zustand?.ts,
        lat: zustand?.lat ?? null,
        lon: zustand?.lon ?? null,
        soc: zustand?.soc ?? null,
        rangeKm: zustand?.rangeKm ?? null,
        odometerKm: zustand?.odometerKm ?? null,
        charging: zustand?.charging ?? null,
        pluggedIn: zustand?.pluggedIn ?? null,
        limitSoc: zustand?.limitSoc ?? null,
      };
    });

  res.json({
    ok: true,
    devices: hat(rechteVon(req), "standort")
      ? devices
      : devices.map((d) => ({ ...d, lat: null, lon: null, persistPos: false })),
  });
});

// Diagnose: rohe Pleos-Teilantworten (um die echten Feldnamen zu sehen, falls
// Werte leer bleiben). Zeigt die zuletzt abgerufenen Rohdaten je Quelle.
router.get("/api/vehicle/raw", (req, res) => {
  const sourceId = typeof req.query?.sourceId === "string" ? req.query.sourceId : "";
  const s = getPleosState(sourceId);
  res.json({ ok: true, raw: s?.raw ?? null, stand: s?.ts ?? null });
});

router.get("/api/vehicle/track", (req, res) => {
  const sourceId = typeof req.query?.sourceId === "string" ? req.query.sourceId : "";
  const pad = (n: number) => String(n).padStart(2, "0");
  // Enddatum (bis, YYYY-MM-DD) + Spanne in Tagen; Zeitraum [bis-(tage-1) .. bis].
  const bisTag =
    typeof req.query?.bis === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.bis)
      ? req.query.bis
      : `${new Date().getFullYear()}-${pad(new Date().getMonth() + 1)}-${pad(new Date().getDate())}`;
  const tage = Math.max(1, Math.min(31, Number(req.query?.tage) || 1));
  const bisD = new Date(`${bisTag}T12:00:00`);
  const vonD = new Date(bisD.getTime() - (tage - 1) * 24 * 3600 * 1000);
  const von = `${vonD.getFullYear()}-${pad(vonD.getMonth() + 1)}-${pad(vonD.getDate())}T00:00:00`;
  const bis = `${bisTag}T23:59:59`;
  res.json({ ok: true, track: db.getVehiclePos(sourceId, von, bis) });
});

// --- Spritpreise (MTS-K / Tankerkönig) ---
router.get("/api/fuel/devices", (_req, res) => {
  // Alle konfigurierten fuel-Quellen auflisten (nicht nur die mit bereits
  // abgerufenem State), damit eine frisch angelegte Quelle sofort erscheint –
  // etwa in der Regel-Auswahl und im Kachel-Dialog. Der Preis-State wird, sobald
  // vorhanden, dazugemischt.
  // Je konfigurierter Tankstelle ein Device (zusammengesetzter Key src.id::stationId).
  const devices: Array<Tankstelle & { persist: boolean; ts?: number }> = [];
  for (const quelle of getSources().filter((x) => x.role === "fuel" && x.enabled !== false)) {
    const stationen = parseStationIds(quelle);
    const mehrere = stationen.length > 1;
    for (const stationId of stationen.length ? stationen : [""]) {
      const key = stationId ? `${quelle.id}::${stationId}` : quelle.id;
      const preise = getFuelState(key);
      // Blocktitel: Tankstellenname, sobald bekannt; sonst Quellen-Label (bei mehreren
      // Stationen mit Kürzel der UUID, damit sie unterscheidbar sind, bis der Name da ist).
      const label = preise?.stationName
        ? preise.stationName
        : mehrere
          ? `${quelle.label ?? "Tankstelle"} (${stationId.slice(0, 6)}…)`
          : (quelle.label ?? "Tankstelle");

      devices.push({
        sourceId: key,
        label,
        persist: quelle.fuelPersist === true,
        ok: preise?.ok ?? false,
        error: preise?.error,
        e5: preise?.e5 ?? null,
        e10: preise?.e10 ?? null,
        diesel: preise?.diesel ?? null,
        status: preise?.status,
        ts: preise?.ts,
        stationName: preise?.stationName,
      });
    }
  }

  res.json({ ok: true, devices });
});

router.get("/api/fuel/history", (req, res) => {
  const sourceId = typeof req.query?.sourceId === "string" ? req.query.sourceId : "";
  const tage = Math.max(1, Math.min(31, Number(req.query?.tage) || 7));
  // Optionales Enddatum (YYYY-MM-DD) für Vor-/Zurück-Navigation; das Fenster endet
  // dann am Ende dieses Tages. Ohne Parameter endet es jetzt.
  const bisParam =
    typeof req.query?.bis === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.bis) ? req.query.bis : null;
  const bis = bisParam ? new Date(`${bisParam}T23:59:59`) : new Date();
  const von = new Date(bis.getTime() - tage * 24 * 3600 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  const iso = (d: Date) =>
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
  res.json({ ok: true, history: db.getFuelHistory(sourceId, iso(von), iso(bis)) });
});

// Luftsensor-Tagesverlauf (persistierte device_data) für einen Zeitbereich.
router.get("/api/air/verlauf", (req, res) => {
  const von = typeof req.query?.von === "string" ? req.query.von : "";
  const bis = typeof req.query?.bis === "string" ? req.query.bis : "";
  // Ersten Luftsensor nehmen (falls mehrere existieren: optional per sourceId).
  const wunschId = typeof req.query?.sourceId === "string" ? req.query.sourceId : "";
  const airSrc = getSources().find((s) => s.role === "airSensor" && (!wunschId || s.id === wunschId));
  if (!airSrc) return res.json({ ok: false, error: "Kein Luftsensor konfiguriert", punkte: [] });
  const rows = db.getDeviceData(airSrc.id, von, bis);
  // Nach Zeitpunkt gruppieren: je ts ein Objekt mit den vier Messwerten.
  const proTs = new Map<string, any>();
  for (const r of rows) {
    if (!proTs.has(r.ts)) proTs.set(r.ts, { ts: r.ts });
    proTs.get(r.ts)[r.label] = r.value;
  }
  const punkte = [...proTs.values()].sort((a, b) => a.ts.localeCompare(b.ts));
  res.json({ ok: true, sourceId: airSrc.id, label: airSrc.label, punkte });
});

// --- Prusa 3D-Drucker: Zustände + verlinkter Schalter (für Kachel) ---
router.get("/api/prusa/devices", (_req, res) => {
  const fullState = getState();
  const devices = getAllPrusaStates().map((drucker) => {
    const src = getSources().find((s) => s.id === drucker.sourceId);
    // Die Schaltbarkeit ist bereits im State-Objekt des Druckers hinterlegt
    // (switchable + switchVia + switchState), inkl. der Auflösung über eine
    // verlinkte Leistungsquelle (powerSourceId). Diese direkt nutzen.
    const stateSrc = fullState.sources?.find((x) => x.key === drucker.sourceId) as any;
    let switchSourceId: string | undefined;
    let switchState: boolean | null | undefined;
    if (stateSrc?.switchable && stateSrc?.switchVia) {
      switchSourceId = stateSrc.switchVia;
      switchState = stateSrc.switchState ?? null;
    }
    return { ...drucker, label: src?.label ?? drucker.sourceId, switchSourceId, switchState };
  });

  res.json({ ok: true, devices });
});

// --- Mitsubishi-Klimaanlagen: Zustände + Steuerung ---
router.get("/api/klima/devices", (_req, res) => {
  const devices = getAllAcStates().map((st) => {
    const src = getSources().find((s) => s.id === st.sourceId);
    return { ...st, label: src?.label ?? st.sourceId };
  });
  res.json({ ok: true, devices });
});

router.post("/api/klima/set", async (req, res) => {
  const { sourceId, feld, wert } = req.body ?? {};
  const src = getSources().find((s) => s.id === sourceId && s.role === "mitsubishiAc");
  if (!src) return res.status(400).json({ ok: false, error: "Klima-Quelle nicht gefunden" });
  const cfg = {
    extern: src.geraeteMqttExtern,
    host: src.geraeteMqttHost,
    port: src.geraeteMqttPort,
    topic: src.geraeteMqttTopic ?? "mitsubishi2mqtt",
  };

  let antwort: { ok: boolean; error?: string };
  if (feld === "power") {
    const cur = getAcState(src.id);
    antwort = acSetPower(cfg, wert === true || wert === "ON" || wert === "on", cur?.mode);
  } else if (feld === "mode") {
    antwort = acSetMode(cfg, String(wert));
  } else if (feld === "temp") {
    antwort = acSetTemp(cfg, Number(wert));
  } else if (feld === "fan") {
    antwort = acSetFan(cfg, String(wert));
  } else if (feld === "vane") {
    antwort = acSetVane(cfg, String(wert));
  } else if (feld === "wideVane") {
    antwort = acSetWideVane(cfg, String(wert));
  } else {
    antwort = { ok: false, error: "Unbekanntes Feld" };
  }

  res.json(antwort);
});
