// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstellen für Zugang, Homematic-Geräte und Kameras.

import { Router } from "express";
import { getAllReaderStatus } from "../geraete/accessreader.js";
import {
  getAllHubSubDevices,
  getHubSnapshot,
  hubKonfig,
  loeseSirenAus,
  schalteHub,
  setAlarmModus,
} from "../geraete/ccu.js";
import * as db from "../db.js";
import { hat, rechteVon } from "../nutzer/rechte.js";
import { getMqttClientAnzahl, getMqttClients, istBrokerAktiv } from "../netzwerk/mqttbroker.js";
import { getExternalBrokerStatus } from "../netzwerk/mqttExtClient.js";
import { getSources } from "../poller.js";
import {
  fetchAllRecordings,
  fetchCameraImage,
  fetchRecordings,
  getAllSsCameras,
  getSsSnapshot,
  proxyCameraStream,
  proxyRecording,
} from "../geraete/securityspy.js";

import { loeseMerkerAb, schalteUrlaub, speichereUrlaub, urlaubStand } from "../regeln/urlaub.js";
import { hebeSperreAuf, pinSperre } from "../geraete/accesscontrol.js";

export const router = Router();

// --- Urlaubsmodus ---
const urlaubAntwort = () => ({
  ok: true,
  ...urlaubStand(),
  auswahl: {
    verbraucher: getSources()
      .filter((s) => s.role === "consumer" && s.enabled !== false)
      .map((s) => ({ id: s.id, label: s.label })),
    wasserzaehler: getSources().some((s) => s.role === "water" && s.enabled !== false),
  },
});

router.get("/api/urlaub", (_req, res) => res.json(urlaubAntwort()));

router.post("/api/urlaub", async (req, res) => {
  await speichereUrlaub(req.body);
  res.json(urlaubAntwort());
});

router.post("/api/urlaub/regel-abloesen", async (_req, res) => {
  const fehler = await loeseMerkerAb();
  if (fehler) return void res.status(400).json({ ok: false, error: fehler });
  res.json(urlaubAntwort());
});

router.post("/api/urlaub/schalten", async (req, res) => {
  const fehler = await schalteUrlaub(req.body ?? {});
  if (fehler) return void res.status(400).json({ ok: false, error: fehler });
  res.json(urlaubAntwort());
});

// --- Zugangskontrolle: Protokoll + Reader-Status (Schritt 1) ---
router.get("/api/access/log", (req, res) => {
  const limit = req.query?.limit != null ? Number(req.query.limit) : 200;
  res.json({ ok: true, eintraege: db.getAccessLog(limit) });
});

router.get("/api/access/status", (_req, res) => {
  const reader = getAllReaderStatus().map((leser) => {
    const src = getSources().find((s) => s.id === leser.sourceId);
    // Broker-Verbindungszustand für die Diagnose: extern -> Status der
    // FLUX-Client-Verbindung zum externen Broker; lokal -> läuft der eingebaute Broker.
    let mqtt: {
      extern: boolean;
      verbunden: boolean;
      offlineSeitMs?: number | null;
      fehler?: string | null;
      brokerLaeuft?: boolean;
      clients?: number;
      clientListe?: Array<{ id: string; seitMs: number }>;
    };

    if (src?.geraeteMqttExtern && src.geraeteMqttHost) {
      const bs = getExternalBrokerStatus(src.geraeteMqttHost, src.geraeteMqttPort ?? 1883);
      mqtt = {
        extern: true,
        verbunden: bs?.verbunden ?? false,
        offlineSeitMs: bs?.offlineSeitMs ?? null,
        fehler: bs?.letzterFehler ?? null,
      };
    } else {
      // Lokaler Broker: "verbunden" heißt hier, dass mindestens ein Client (der
      // Reader) am eingebauten Broker hängt. Zusätzlich, ob der Broker überhaupt läuft.
      const clients = getMqttClientAnzahl();
      mqtt = {
        extern: false,
        verbunden: istBrokerAktiv() && clients > 0,
        brokerLaeuft: istBrokerAktiv(),
        clients,
        clientListe: getMqttClients(),
      };
    }

    return { ...leser, label: src?.label ?? leser.sourceId, mqtt, gesperrtBis: pinSperre(leser.sourceId) };
  });

  res.json({ ok: true, reader });
});

router.post("/api/access/entsperren", (req, res) => {
  hebeSperreAuf(String(req.body?.sourceId ?? ""));
  res.json({ ok: true });
});

// Zugangs-Berechtigungen (Whitelist) lesen/speichern.
router.get("/api/access/entries", (_req, res) => {
  res.json({ ok: true, entries: db.loadAccessEntries() });
});

// Diagnose: rohe functionalChannels eines HCU-Geräts (Namenssuche) – zum Debuggen
// der Datenstruktur (z.B. wo windowState genau liegt). ?geraet=Namensteil
router.get("/api/ccu/raw", (req, res) => {
  const suche = String(req.query?.geraet ?? "").toLowerCase();
  // Sonderfall: ?alarm=1 zeigt den rohen SECURITY_AND_ALARM-Block des Home-Objekts
  // und alle SECURITY_ZONE-Gruppen – zur Diagnose der Alarm-Scharf-Erkennung.
  if (req.query?.alarm != null) {
    for (const quelle of getSources()) {
      if (quelle.role !== "ccuHub") continue;
      const snap = getHubSnapshot(quelle.id) as any;
      const state = snap?.rawState;
      if (!state) continue;
      const sec = state?.home?.functionalHomes?.SECURITY_AND_ALARM ?? null;
      const groups = state?.groups ?? {};
      const zonen = Object.keys(groups)
        .filter((gid) => String(groups[gid]?.type ?? "").toUpperCase() === "SECURITY_ZONE")
        .map((gid) => ({
          id: gid,
          label: groups[gid]?.label,
          zoneType: groups[gid]?.zoneType,
          active: groups[gid]?.active,
        }));

      return res.json({ ok: true, securityAndAlarm: sec, securityZones: zonen, abgeleitet: snap?.alarm ?? null });
    }

    return res.json({ ok: false, error: "Keine HCU-Quelle" });
  }

  // Sonderfall: ?gruppen=1 listet alle Gruppen mit Typ + Label + Mitgliederzahl.
  if (req.query?.gruppen != null) {
    for (const quelle of getSources()) {
      if (quelle.role !== "ccuHub") continue;
      const snap = getHubSnapshot(quelle.id) as any;
      const groups = snap?.rawState?.groups;
      if (!groups) continue;
      const liste = Object.keys(groups).map((gid) => ({
        id: gid,
        typ: groups[gid]?.type,
        label: groups[gid]?.label,
        metaGroupId: groups[gid]?.metaGroupId ?? null,
      }));

      return res.json({ ok: true, anzahl: liste.length, gruppen: liste });
    }

    return res.json({ ok: false, error: "Keine HCU-Quelle" });
  }

  // Sonderfall: ?alle=1 listet ALLE Geräte mit Label und modelType (zum Finden des
  // richtigen Gerätenamens, bevor man ?geraet= gezielt abfragt).
  if (req.query?.alle != null) {
    for (const quelle of getSources()) {
      if (quelle.role !== "ccuHub") continue;
      const snap = getHubSnapshot(quelle.id) as any;
      const state = snap?.rawState;
      if (!state?.devices) continue;
      const liste = Object.keys(state.devices).map((devId) => {
        const dev = state.devices[devId];
        const chTypen = Object.values(dev?.functionalChannels ?? {})
          .map((ch: any) => ch?.functionalChannelType)
          .filter(Boolean);
        return {
          id: devId,
          label: dev?.label,
          modelType: dev?.modelType,
          type: dev?.type,
          kanaltypen: [...new Set(chTypen)],
        };
      });

      return res.json({ ok: true, anzahl: liste.length, geraete: liste });
    }

    return res.json({ ok: false, error: "Keine HCU-Quelle" });
  }

  for (const quelle of getSources()) {
    if (quelle.role !== "ccuHub") continue;
    const snap = getHubSnapshot(quelle.id) as any;
    const state = snap?.rawState;
    if (!state?.devices) continue;
    for (const devId of Object.keys(state.devices)) {
      const dev = state.devices[devId];
      const label = (dev?.label || "").toLowerCase();
      if (suche && label.includes(suche)) {
        return res.json({ ok: true, label: dev.label, functionalChannels: dev.functionalChannels });
      }
    }
  }

  res.json({ ok: false, error: "Gerät nicht gefunden (?geraet=<Namensteil> oder ?alle=1 für die Geräteliste)" });
});

router.post("/api/access/entries", (req, res) => {
  const entries = req.body?.entries;
  if (!Array.isArray(entries)) return res.status(400).json({ ok: false, error: "entries-Array erwartet" });
  // Normalisierung. Einträge mit noch leerem Wert werden BEHALTEN (gültiger
  // Bearbeitungszustand); bei der Auswertung greifen sie ohnehin nicht.
  const clean = entries
    .filter((e: unknown) => e && typeof e === "object")
    .map((eintrag: any) => ({
      id: typeof eintrag.id === "string" ? eintrag.id : String(Date.now() + Math.random()),
      art: eintrag.art === "pin" ? "pin" : eintrag.art === "kombi" ? "kombi" : "card",
      wert: typeof eintrag.wert === "string" ? eintrag.wert : "",
      // Nur "kombi": zusätzlich einzugebende PIN und Zeitfenster (Sekunden).
      pinWert: eintrag.art === "kombi" && typeof eintrag.pinWert === "string" ? eintrag.pinWert : undefined,
      kombiTimeoutSek:
        eintrag.art === "kombi" && Number.isFinite(Number(eintrag.kombiTimeoutSek))
          ? Math.min(60, Math.max(2, Math.round(Number(eintrag.kombiTimeoutSek))))
          : undefined,
      name: typeof eintrag.name === "string" ? eintrag.name.slice(0, 80) : "",
      aktiv: eintrag.aktiv !== false,
      wochentage: Array.isArray(eintrag.wochentage)
        ? eintrag.wochentage.filter((n: any) => Number.isInteger(n) && n >= 0 && n <= 6)
        : undefined,
      vonUhr: typeof eintrag.vonUhr === "string" ? eintrag.vonUhr : undefined,
      bisUhr: typeof eintrag.bisUhr === "string" ? eintrag.bisUhr : undefined,
      ablauf: typeof eintrag.ablauf === "string" ? eintrag.ablauf : undefined,
      aktionen: Array.isArray(eintrag.aktionen) ? eintrag.aktionen : [],
      ausloeseRegeln: Array.isArray(eintrag.ausloeseRegeln) ? eintrag.ausloeseRegeln : undefined,
    }));

  db.saveAccessEntries(clean);
  res.json({ ok: true, entries: clean });
});

// --- SecuritySpy: Kameraliste + Live-Bild-Proxy ---
router.get("/api/securityspy/cameras", (_req, res) => {
  // Server-Infos je Quelle mitgeben (Name/Version), plus alle Kameras.
  const server: Record<string, unknown> = {};
  for (const s of getSources()) {
    if (s.role !== "securitySpy") continue;
    const snap = getSsSnapshot(s.id);
    if (snap) server[s.id] = { ok: snap.ok, serverName: snap.serverName, version: snap.version, error: snap.error };
  }

  res.json({ ok: true, cameras: getAllSsCameras(), server });
});

// Live-Bild einer Kamera proxen: die Zugangsdaten bleiben serverseitig, der
// Browser bekommt nur das JPEG. Aufruf: /api/securityspy/image?sourceId=..&cam=N
router.get("/api/securityspy/image", async (req, res) => {
  const sourceId = typeof req.query?.sourceId === "string" ? req.query.sourceId : "";
  const cam = Number(req.query?.cam);
  const src = getSources().find((s) => s.id === sourceId && s.role === "securitySpy");
  if (!src || !Number.isFinite(cam)) return res.status(400).end();
  const bild = await fetchCameraImage(
    { host: src.ssHost ?? "", port: src.ssPort, user: src.ssUser, pass: src.ssPass },
    cam,
  );
  if (!bild.ok || !bild.data) return res.status(502).end();
  res.setHeader("Content-Type", bild.contentType ?? "image/jpeg");
  res.setHeader("Cache-Control", "no-store");
  res.end(bild.data);
});

// Live-MJPEG-Stream einer Kamera proxen. Aufruf: /api/securityspy/stream?sourceId=..&cam=N
router.get("/api/securityspy/stream", (req, res) => {
  const sourceId = typeof req.query?.sourceId === "string" ? req.query.sourceId : "";
  const cam = Number(req.query?.cam);
  const src = getSources().find((s) => s.id === sourceId && s.role === "securitySpy");
  if (!src || !Number.isFinite(cam)) return res.status(400).end();
  proxyCameraStream({ host: src.ssHost ?? "", port: src.ssPort, user: src.ssUser, pass: src.ssPass }, cam, res, req);
});

// Aufnahmenliste einer SecuritySpy-Quelle (optional gefiltert nach Kamera/Alter).
router.get("/api/securityspy/recordings", async (req, res) => {
  const sourceId = typeof req.query?.sourceId === "string" ? req.query.sourceId : "";
  const src =
    getSources().find((s) => s.id === sourceId && s.role === "securitySpy") ??
    getSources().find((s) => s.role === "securitySpy");
  if (!src) return res.status(400).json({ ok: false, error: "Keine SecuritySpy-Quelle" });
  const cfg = { host: src.ssHost ?? "", port: src.ssPort, user: src.ssUser, pass: src.ssPass };
  const cam = req.query?.cam != null && req.query.cam !== "" ? Number(req.query.cam) : undefined;
  const tage = req.query?.tage != null ? Number(req.query.tage) : 7;
  let antwort: { ok: boolean; error?: string; recordings: unknown[] };
  if (cam != null) {
    antwort = await fetchRecordings(cfg, { cameraNum: cam, tage });
  } else {
    // "alle": jede bekannte Kamera einzeln abfragen und zusammenführen, weil
    // SecuritySpy ohne cameraNum keine zuverlässige Liste liefert.
    const snap = getSsSnapshot(src.id);
    const nummern = (snap?.cameras ?? []).map((c) => c.number);
    antwort = await fetchAllRecordings(cfg, nummern, { tage });
  }

  res.json({ ok: antwort.ok, error: antwort.error, sourceId: src.id, recordings: antwort.recordings });
});

// Eine Aufnahme abspielen/herunterladen (Proxy mit Range-Support fürs Spulen).
router.get("/api/securityspy/recording", (req, res) => {
  const sourceId = typeof req.query?.sourceId === "string" ? req.query.sourceId : "";
  const href = typeof req.query?.href === "string" ? req.query.href : "";
  const src = getSources().find((s) => s.id === sourceId && s.role === "securitySpy");
  if (!src || !href || !href.includes("getfile")) return res.status(400).end();
  proxyRecording({ host: src.ssHost ?? "", port: src.ssPort, user: src.ssUser, pass: src.ssPass }, href, res, req);
});

// --- Homematic CCU: Untergeräte-Liste + Datenpunkt schalten ---
router.get("/api/ccu/devices", (req, res) => {
  // Türschloss und Alarmanlage sieht nur, wer dafür freigegeben ist.
  if (!hat(rechteVon(req), "zugang")) {
    return res.json({
      ok: true,
      devices: getAllHubSubDevices().filter((d) => d.kind !== "lock"),
      alarm: {},
      automatisierungen: {},
    });
  }

  // Untergeräte + Alarm-Zustand + Automatisierungen je CCU-Quelle.
  const alarmProQuelle: Record<string, unknown> = {};
  const autoProQuelle: Record<string, unknown> = {};
  for (const s of getSources()) {
    if (s.role !== "ccuHub") continue;
    const snap = getHubSnapshot(s.id);
    if (snap?.alarm) alarmProQuelle[s.id] = snap.alarm;
    if (snap?.automatisierungen) autoProQuelle[s.id] = snap.automatisierungen;
  }

  res.json({ ok: true, devices: getAllHubSubDevices(), alarm: alarmProQuelle, automatisierungen: autoProQuelle });
});

router.post("/api/ccu/switch", async (req, res) => {
  const { sourceId, iseId, wert } = req.body ?? {};
  const src = getSources().find((s) => s.id === sourceId && s.role === "ccuHub");
  if (!src) return res.status(400).json({ ok: false, error: "CCU-Quelle nicht gefunden" });
  if (typeof iseId !== "string") return res.status(400).json({ ok: false, error: "iseId erwartet" });
  // wert: boolean (Schalter), Zahl 0..100 (Rollladen/Dimmer-Position), "stop"
  // oder Schloss-Zielstatus LOCKED/UNLOCKED/OPEN (HmIP-DLD, als String durchreichen).
  let zielwert: number | boolean | string;
  if (wert === "stop") {
    zielwert = "stop";
  } else if (typeof wert === "boolean") {
    zielwert = wert;
  } else if (wert === "true") {
    zielwert = true;
  } else if (wert === "false") {
    zielwert = false;
  } else if (typeof wert === "string" && ["LOCKED", "UNLOCKED", "OPEN"].includes(wert.toUpperCase())) {
    zielwert = wert.toUpperCase();
  } else {
    zielwert = Number(wert);
  }

  const antwort = await schalteHub(hubKonfig(src), iseId, zielwert);
  res.json(antwort);
});

// Homematic Alarm-Modus setzen (unscharf/anwesenheit/vollschutz).
router.post("/api/ccu/alarm", async (req, res) => {
  const { sourceId, modus } = req.body ?? {};
  const src = getSources().find((s) => s.id === sourceId && s.role === "ccuHub");
  if (!src) return res.status(400).json({ ok: false, error: "CCU-Quelle nicht gefunden" });
  if (modus !== "unscharf" && modus !== "anwesenheit" && modus !== "vollschutz") {
    return res.status(400).json({ ok: false, error: "modus muss unscharf|anwesenheit|vollschutz sein" });
  }

  const antwort = await setAlarmModus(
    {
      hubTyp: src.hubTyp,
      host: src.ccuHost ?? "",
      port: src.ccuPort,
      hcuAuthToken: src.hcuAuthToken,
      hcuSgtin: src.hcuSgtin,
    },
    modus,
  );

  res.json(antwort);
});

// Sirene manuell auslösen/beenden (sicherheitskritisch – Frontend fragt nach).
router.post("/api/ccu/sirene", async (req, res) => {
  const { sourceId, ausloesen } = req.body ?? {};
  const src = getSources().find((s) => s.id === sourceId && s.role === "ccuHub");
  if (!src) return res.status(400).json({ ok: false, error: "CCU-Quelle nicht gefunden" });
  const antwort = await loeseSirenAus(
    {
      hubTyp: src.hubTyp,
      host: src.ccuHost ?? "",
      port: src.ccuPort,
      hcuAuthToken: src.hcuAuthToken,
      hcuSgtin: src.hcuSgtin,
    },
    !!ausloesen,
  );

  res.json(antwort);
});
