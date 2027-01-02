// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstellen für Messquellen, Räume und Schalter.

import { erklaere } from "../betrieb/fehlertexte.js";
import { istSystem, SYSTEMNAME } from "../gemeinsam/systeme/ausdruck.js";
import { Router } from "express";
import { pollAir } from "../geraete/airsensor.js";
import { pollSauger } from "../sauger/sauger.js";
import * as db from "../db.js";
import { extractFields, readSource as testSource, zahlenAus } from "../quellen/fetcher.js";
import { getAllHubSubDevices } from "../geraete/ccu.js";
import { HEISHA_DEFAULT_NAMES, heishaFieldsFromNames } from "../geraete/heishamon.js";
import { ortVorschlag, uebernimmAlt } from "../quellen/zuordnung.js";
import { httpGetJson } from "../netzwerk/httpClient.js";
import { getAllHueSubDevices, hatLeuchten, schalteLeuchte } from "../geraete/hue.js";
import { testMqttSource } from "../netzwerk/mqttClient.js";
import { getRooms, getSources, getState, setRooms, setSources } from "../poller.js";
import { pollPrusa as pollPrusaTest } from "../geraete/prusa.js";
import type { SourceConfig } from "../quellen/sources.js";
import { resolveSwitchChannel, switchSource } from "../quellen/switch.js";
import { validateGridCoreValues } from "./gemeinsam.js";

export const router = Router();

// Quellen-Konfiguration lesen (für Editor) und schreiben
router.get("/api/sources", (_req, res) => res.json(getSources()));

router.post("/api/sources", (req, res) => {
  const next = req.body?.sources;
  if (!Array.isArray(next)) {
    return res.status(400).json({ ok: false, error: "sources-Array erwartet" });
  }
  // Netz-Validierung: Es dürfen beliebig viele aktive Netz-Quellen (Rolle
  // "grid") existieren, aber jeder Kernwert der Netzbilanz darf nur von GENAU
  // einer aktiven Quelle kommen – sonst würde er sich aufsummieren. Konkret:
  // höchstens eine aktive grid-Quelle mit Leistung (power – eigenes power-Feld
  // oder über eine verknüpfte Leistungsquelle powerSourceId), höchstens eine mit
  // Bezugszähler (gridInTotal) und höchstens eine mit Einspeisezähler
  // (gridOutTotal). So können sich z. B. ein Zähler mit den Zählerständen und ein
  // schneller Leistungsmesser die Netzrolle teilen.
  const gridErr = validateGridCoreValues(next);
  if (gridErr) return res.status(400).json({ ok: false, error: gridErr });
  // HeishaMon-Wärmepumpen: fields automatisch aus dem Katalog generieren (Kern-
  // Datenpunkte fest + die zusätzlich gewählten). So muss der Nutzer keine
  // JSON-Pfade mehr konfigurieren; der Rest der Pipeline nutzt weiter "fields".
  // Ein Browserfenster aus der Zeit vor v778 kennt die Zuordnungen noch nicht und schickt die Quellen ohne sie.
  const vorhanden = new Set(getSources().map((s) => s.id));
  next.forEach((s: any, i: number) => {
    if (s && !s.zuordnung && vorhanden.has(s.id)) next[i] = uebernimmAlt([s]).quellen[0];
  });
  for (const s of next) heishaFelder(s);
  setSources(next);
  res.json({ ok: true });
});

// Speicher-Reihenfolge per Drag&Drop ändern: erwartet geordnete ID-Listen für
// AC- und/oder DC-Speicher. Die betreffenden Quellen werden in der
// sourcesConfig in genau diese Reihenfolge gebracht (dauerhaft gespeichert);
// alle übrigen Quellen behalten ihre Position. Daraus ergibt sich automatisch
// die Reihenfolge der Speicher-Seite UND der SoC-Anzeige auf der Übersicht.
router.post("/api/speicher/reorder", (req, res) => {
  const acOrder: unknown = req.body?.acOrder;
  const dcOrder: unknown = req.body?.dcOrder;
  const isIdList = (x: unknown): x is string[] => Array.isArray(x) && x.every((v) => typeof v === "string");
  if (acOrder !== undefined && !isIdList(acOrder)) {
    return res.status(400).json({ ok: false, error: "acOrder muss eine ID-Liste sein" });
  }
  if (dcOrder !== undefined && !isIdList(dcOrder)) {
    return res.status(400).json({ ok: false, error: "dcOrder muss eine ID-Liste sein" });
  }

  const current = getSources();
  // Gewünschte Reihenfolge je Rolle als Rang-Map (id -> Position).
  const rankOf = (order: string[] | undefined): Map<string, number> => {
    const m = new Map<string, number>();
    (order ?? []).forEach((id, i) => m.set(id, i));
    return m;
  };

  const acRank = rankOf(isIdList(acOrder) ? acOrder : undefined);
  const dcRank = rankOf(isIdList(dcOrder) ? dcOrder : undefined);

  // Stabil neu ordnen: Wir sortieren NUR innerhalb der jeweiligen Speicher-Rolle
  // und lassen die absoluten Positionen der übrigen Quellen unangetastet. Dazu
  // sammeln wir die Indizes der acBattery- bzw. dcBattery-Quellen und füllen sie
  // in der neuen Reihenfolge wieder auf.
  const reorderRole = (
    list: SourceConfig[],
    isRole: (s: SourceConfig) => boolean,
    rank: Map<string, number>,
  ): SourceConfig[] => {
    if (rank.size === 0) return list;
    const slots: number[] = [];
    const items: SourceConfig[] = [];
    list.forEach((s, i) => {
      if (isRole(s)) {
        slots.push(i);
        items.push(s);
      }
    });

    // Nach gewünschtem Rang sortieren; unbekannte IDs hinten anhängen (stabil).
    items.sort((a, b) => {
      const ra = rank.has(a.id) ? rank.get(a.id)! : Number.MAX_SAFE_INTEGER;
      const rb = rank.has(b.id) ? rank.get(b.id)! : Number.MAX_SAFE_INTEGER;
      return ra - rb;
    });

    const out = [...list];
    slots.forEach((slotIdx, k) => {
      out[slotIdx] = items[k];
    });
    return out;
  };

  let next = current;
  next = reorderRole(next, (s) => s.role === "acBattery", acRank);
  next = reorderRole(next, (s) => s.role === "dcBattery", dcRank);
  setSources(next);
  res.json({ ok: true });
});

router.get("/api/rooms", (_req, res) => res.json(getRooms()));

router.post("/api/rooms", (req, res) => {
  const next = req.body?.rooms;
  if (Array.isArray(next)) {
    setRooms(next);
    res.json({ ok: true });
  } else {
    res.status(400).json({ ok: false, error: "rooms-Array erwartet" });
  }
});

// Schaltbare Quellen (für die Aktions-Auswahl in der Regel-UI).
router.get("/api/switchable", (_req, res) => {
  const list = getSources()
    .filter((s) => s.switchable)
    .map((s) => ({ id: s.id, label: s.label, channels: s.switchChannels ?? 1 }));
  res.json(list);
});

// Manuelles Testschalten eines Ausgangs.
router.post("/api/switch/test", async (req, res) => {
  const { sourceId, channel, on: einschalten } = req.body ?? {};
  const src = getSources().find((s) => s.id === sourceId);
  if (!src) return res.status(400).json({ ok: false, error: "Quelle nicht gefunden" });
  if (!src.switchable) return res.status(400).json({ ok: false, error: "Quelle ist nicht als schaltbar markiert" });
  // Kanal automatisch aus dem JSON-Pfad ableiten, falls keiner übergeben wurde.
  const kanal = channel != null && channel !== "" ? Number(channel) : resolveSwitchChannel(src);
  const ok = await switchSource(src, kanal || 0, !!einschalten);
  // Bei Fehlschlag: Schalt-Basis-URL zur Diagnose mitgeben (hilft, eine falsche
  // Abfrage-/Schalt-URL zu erkennen).
  if (!ok && (src.haSchalter || istSystem(src.connection))) {
    return res.json({
      ok: false,
      error: src.haSchalter
        ? `${SYSTEMNAME[istSystem(src.connection) ? src.connection : "homeassistant"]} hat ${src.haSchalter} nicht geschaltet. Den Grund findest du unter Logs.`
        : "Wähle bei der Quelle zuerst einen Schalter aus.",
    });
  }

  if (!ok) {
    const basis = (src.switchUrl && src.switchUrl.trim()) || src.url || "(keine)";
    return res.json({
      ok: false,
      error: `Schalten fehlgeschlagen. Schalt-Basis aus: ${basis}. Prüfe die Schalt-URL der Quelle.`,
    });
  }

  res.json({ ok: true });
});

// --- Hue: Untergeräte-Liste + Schalten einer Leuchte ---
router.get("/api/hue/devices", (_req, res) => {
  // Alle Hue-Untergeräte über alle Bridge-Quellen (für Auswahl/Anzeige).
  res.json({ ok: true, devices: getAllHueSubDevices() });
});

router.post("/api/hue/switch", async (req, res) => {
  const { sourceId, serviceId, on: einschalten, brightness, colorX, colorY } = req.body ?? {};
  const src = getSources().find((s) => s.id === sourceId && hatLeuchten(s));
  if (!src) return res.status(400).json({ ok: false, error: "Quelle der Leuchte nicht gefunden" });
  if (typeof serviceId !== "string") return res.status(400).json({ ok: false, error: "serviceId erwartet" });
  const antwort = await schalteLeuchte(
    src,
    serviceId,
    !!einschalten,
    brightness != null && brightness !== "" ? Number(brightness) : undefined,
    colorX != null && colorX !== "" ? Number(colorX) : undefined,
    colorY != null && colorY !== "" ? Number(colorY) : undefined,
  );

  res.json(antwort);
});

// Verfügbare (numerische/bool) Datenpunkt-Labels einer Quelle – für die Auswahl,
// welche persistiert werden sollen.
router.get("/api/source/datapoints", (req, res) => {
  const sourceId = typeof req.query?.sourceId === "string" ? req.query.sourceId : "";
  const zustand = getState();
  const src = zustand.sources?.find((s: any) => s.key === sourceId);
  const leistung = new Set(
    (getSources().find((s) => s.id === sourceId)?.fields ?? []).filter((f) => f.metric === "power").map((f) => f.label),
  ); // hat einen eigenen Schalter
  // Aktuell eingehende Datenpunkte (aus dem Live-State).
  const aktuell = (src?.values ?? [])
    .filter((v: any) => typeof v.value === "number" || typeof v.value === "boolean")
    .filter((v: any) => (v.label ?? "").trim() !== "" && !leistung.has(v.label))
    .map((v: any) => v.label as string);
  // Bereits jemals persistierte Datenpunkte (aus device_data) – so bleibt die
  // Auswahl vollständig, auch wenn das Gerät gerade weniger/andere Werte liefert
  // (z. B. ausgeschalteter Drucker) oder künftig neue Datenpunkte dazukommen.
  const gespeichert = db.getDeviceDataLabels(sourceId).filter((l) => l !== "_ElektrischW");
  // Obermenge, alphabetisch.
  const labels = [...new Set([...aktuell, ...gespeichert])].sort((a, b) => a.localeCompare(b));
  res.json({ ok: true, labels });
});

// Fühler einer Zentrale mit Vorschlag, ob sie innen oder außen hängen. Festlegen muss es der Nutzer.
router.get("/api/source/fuehler", (req, res) =>
  res.json({
    ok: true,
    fuehler: getAllHubSubDevices()
      .filter((d) => d.sourceId === req.query.sourceId && ["temperature", "humidity"].includes(d.kind))
      .map((d) => ({
        id: d.id,
        name: d.name,
        raum: d.room ?? null,
        art: d.kind,
        wert: d.wert,
        vorschlag: ortVorschlag(d),
      })),
    regler: [
      ...new Map(
        getAllHubSubDevices()
          .filter((d) => d.sourceId === req.query.sourceId && d.kind === "climate")
          .map((d) => [d.channelId, { id: d.channelId, name: d.name }]),
      ).values(),
    ],
  }),
);

// Liefert die in der Quellendefinition hinterlegten Links (extraLinks) aller
// Quellen mit einer der angefragten Rollen. Wird genutzt, um die Geräte-Links
// kontextabhängig auf den jeweiligen Seiten anzuzeigen (PV → Stromerzeugung,
// acBattery → AC-Speicher, heatpump/waterTank → Wärmepumpe & Warmwasser).
// Parameter: roles = kommaseparierte Rollenliste. Zusätzlich werden bei
// role=heatpump auch Quellen mit deviceType "heatpump" einbezogen.
router.get("/api/source-links", (req, res) => {
  const rolesParam = typeof req.query.roles === "string" ? req.query.roles : "";
  const roles = new Set(
    rolesParam
      .split(",")
      .map((r) => r.trim())
      .filter(Boolean),
  );

  const wantHeatpump = roles.has("heatpump");
  const out = getSources()
    .filter((s: any) => {
      const roleMatch = roles.has(s.role);
      const hpMatch = wantHeatpump && s.deviceType === "heatpump";
      return (roleMatch || hpMatch) && Array.isArray(s.extraLinks) && s.extraLinks.some((l: any) => l?.url);
    })
    .map((s: any) => ({
      id: s.id,
      label: s.label,
      links: (s.extraLinks ?? []).filter((l: any) => l?.url).map((l: any) => ({ url: l.url, label: l.label || l.url })),
    }));

  res.json({ sources: out });
});

// Einrichtungsassistent: alle Zahlen auflisten, die ein Gerät unter einer Adresse liefert.
function heishaFelder(quelle: any): void {
  if (
    quelle?.deviceType !== "heatpump" ||
    (quelle.wpAnbindung !== "heishamon" && quelle.wpAnbindung !== "heishamon-mqtt")
  )
    return;
  // Ohne eigenen Stromzähler nimmt FLUX die Stromaufnahme, die HeishaMon selbst angibt.
  quelle.fields = heishaFieldsFromNames([
    ...new Set([
      ...HEISHA_DEFAULT_NAMES,
      ...(quelle.powerSourceId ? [] : ["Heat_Power_Consumption", "DHW_Power_Consumption", "Cool_Power_Consumption"]),
      ...(Array.isArray(quelle.heishaNames) ? quelle.heishaNames : []),
    ]),
  ]);
}

router.post("/api/sources/werte", async (req, res) => {
  const url = String(req.body?.url ?? "").trim();
  if (!/^https?:\/\/[^/\s]+/i.test(url)) {
    return void res.status(400).json({ ok: false, error: "Die Adresse ist nicht vollständig." });
  }
  try {
    res.json({ ok: true, werte: zahlenAus(await httpGetJson(url, { timeoutMs: 6000, noCache: true })) });
  } catch (e) {
    const u = erklaere(e, { url });
    res.json({ ok: false, error: u.text, tun: u.tun, technisch: u.technisch });
  }
});

// Testabfrage einer (noch nicht gespeicherten) Quelle: liefert die per
// JSON-Pfad gelesenen Werte zurück, damit man die Konfiguration prüfen kann.
router.post("/api/sources/test", async (req, res) => {
  const src = req.body?.source;
  const nein = (e: unknown) => {
    const u = erklaere(e, src ?? {});
    return { ok: false, error: u.text, tun: u.tun, technisch: u.technisch };
  };
  // Felder, zu denen das Gerät nichts geliefert hat. Sonst fiele ein Tippfehler im Pfad erst später auf.
  const fehlend = (r: { display: Array<{ label: string }> }) =>
    (src.fields ?? [])
      .filter((f: any) => !r.display.some((d) => d.label === f.label))
      .map((f: any) => f.label || f.jsonPath);

  try {
    if (!src) {
      res.status(400).json({ ok: false, error: "source erwartet" });
      return;
    }
    heishaFelder(src);
    if ((src.connection ?? "rest") === "mqtt") {
      // MQTT: kurz verbinden und auf eine Nachricht warten, dann die Felder aus
      // der Payload extrahieren (analog zur laufenden Auswertung).
      if (!src.mqttUrl || !src.mqttTopic) {
        res.json(nein("mqttUrl und mqttTopic erwartet"));
        return;
      }
      const { raw } = await testMqttSource(src, Math.max(2000, src.timeoutMs ?? 8000));
      let doc: any;
      try {
        const parsed = JSON.parse(raw);
        doc = parsed !== null && typeof parsed === "object" ? parsed : { value: parsed };
      } catch {
        const n = Number(raw);
        doc = { value: Number.isFinite(n) ? n : raw };
      }

      const result = extractFields(src, doc);
      res.json({ ok: true, ...result, raw, fehlend: fehlend(result) });
      return;
    }

    // Geräte-spezifische Rollen: passendes Poll aufrufen und Erreichbarkeit melden.
    if (src.role === "airSensor") {
      const zustand = await pollAir({ host: src.airHost ?? "" });
      if (zustand.ok) {
        return void res.json({
          ok: true,
          values: {
            pm25: zustand.pm25,
            pm10: zustand.pm10,
            temperatur: zustand.temperature,
            luftdruck: zustand.pressure,
          },
        });
      }

      return void res.json(nein(zustand.error ?? "Sensor nicht erreichbar"));
    }

    if (src.role === "sauger") {
      const st = await pollSauger(src, true);
      return void res.json({
        ok: true,
        values: { zustand: st.text, akku: st.akku, karte: st.karte ? "vorhanden" : (st.karteFehler ?? "fehlt") },
      });
    }

    if (src.role === "prusa") {
      const zustand = await pollPrusaTest({
        host: src.prusaHost ?? "",
        auth: src.prusaAuth ?? "digest",
        apiKey: src.prusaApiKey,
        user: src.prusaUser,
        pass: src.prusaPass,
      });

      if (zustand.ok) {
        return void res.json({
          ok: true,
          values: { status: zustand.state, druck: zustand.jobDatei, fortschritt: zustand.jobFortschritt },
        });
      }

      return void res.json(nein(zustand.error ?? "Drucker nicht erreichbar"));
    }

    if (!src.url && !istSystem(src.connection)) {
      res.json(nein("source mit url erwartet"));
      return;
    }
    const result = await testSource(src);
    res.json({
      ok: true,
      ...result,
      fehlend: String(src.wpAnbindung ?? "").startsWith("heishamon") ? [] : fehlend(result),
    });
  } catch (e: any) {
    res.json(nein(e));
  }
});
