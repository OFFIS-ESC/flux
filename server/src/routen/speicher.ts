// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstellen für Batteriespeicher.

import { Router } from "express";
import * as db from "../db.js";
import {
  getMarstekMode,
  type MarstekMode,
  marstekStructured,
  parseMarstekTarget,
  readMarstek,
  setMarstekMode,
} from "../geraete/marstek.js";
import {
  clearBalancerLog,
  getBalancerLogInfo,
  getBalancerLogRows,
  startBalancerLog,
  stopBalancerLog,
} from "../geraete/marstekCt.js";
import { readMarstekModbusControl, setMarstekModbusBackup, setMarstekModbusForce } from "../geraete/marstekModbus.js";
import { getLastRead, getSources } from "../poller.js";
import { getSwitchState, resolveSwitchChannel } from "../quellen/switch.js";
import { setZendureMode } from "../geraete/zendure.js";
import { effConnection, firstMarstek, isoToday, withTimeout } from "./gemeinsam.js";

export const router = Router();

// Liefert Status aller aktiven AC-Speicher, je nach Anbindung passend ausgelesen.
router.get("/api/acspeicher/status", async (_req, res) => {
  const _t0 = Date.now();
  const allSources = getSources();
  // Leistung (W) der per powerSourceId verknüpften Quelle als Anzeigefeld, damit
  // sie im zusammengefassten Speicher als dessen Leistung erscheint. null, wenn
  // keine Verknüpfung besteht oder kein aktueller Wert vorliegt.
  const linkedPowerFields = (src: any): Array<{ label: string; value: number; unit: string }> | null => {
    if (!src.powerSourceId) return null;
    const last = getLastRead(src.powerSourceId);
    const p = last?.values?.power;
    if (typeof p !== "number") return null;
    return [{ label: "Batterie-Leistung", value: p, unit: "W" }];
  };

  // IDs von Quellen, die nur als Leistungslieferant einer anderen Quelle dienen
  // (powerSourceId-Verknüpfung). Diese gehören zum verknüpfenden Gerät und
  // werden NICHT als eigener Speicher gelistet, sondern dort eingewoben.
  const linkedPowerIds = new Set(
    allSources.map((s) => s.powerSourceId).filter((id): id is string => typeof id === "string" && !!id),
  );
  const list = allSources.filter((s) => s.role === "acBattery" && s.enabled !== false && !linkedPowerIds.has(s.id));
  const speicher = await Promise.all(
    list.map(async (src) => {
      const conn = effConnection(src);
      // Schaltbare AC-Speicher (z. B. über einen zwischengeschalteten Shelly Pro
      // 2PM): Schaltzustand des zuständigen Kanals ermitteln, damit auf der
      // Speicher-Seite ein Ein/Aus-Schalter mit Zustandsanzeige erscheint –
      // unabhängig davon, ob die Anbindung eine eigene Modus-Steuerung bietet.
      const switchCh = resolveSwitchChannel(src);
      let switchState: boolean | null | undefined;
      let switchSourceId = src.id;
      let switchChannel = switchCh;
      let switchable = src.switchable === true;
      if (src.switchable) {
        switchState = await withTimeout(getSwitchState(src, switchCh), 800, null);
      } else if (src.powerSourceId) {
        // Hauptspeicher selbst nicht schaltbar, aber der verlinkte Speicher (der
        // die Leistung beisteuert, z. B. ein zwischengeschalteter Shelly) ist es:
        // dessen Schalter in die Kachel des Hauptspeichers einweben. Geschaltet
        // wird dann der verlinkte Speicher (switchSourceId), nicht der Haupt-
        // speicher.
        const linked = allSources.find((s) => s.id === src.powerSourceId) as any;
        if (linked?.switchable) {
          switchable = true;
          switchSourceId = linked.id;
          switchChannel = resolveSwitchChannel(linked);
          switchState = await withTimeout(getSwitchState(linked, switchChannel), 800, null);
        }
      }

      const base = {
        sourceId: src.id,
        label: src.label,
        connection: conn,
        switchable,
        switchSourceId,
        switchChannel,
        switchState,
      };

      try {
        if (conn === "udp") {
          const target = parseMarstekTarget(src.url, src.acUdpPort ?? 30000);
          if (!target) throw new Error("ungültige Adresse");
          const reading = await readMarstek(target.host, target.port, src.timeoutMs ?? 3000);
          const mode = await getMarstekMode(target.host, target.port, src.timeoutMs ?? 3000);
          const structured = marstekStructured(reading);
          if (mode?.mode && !structured.mode) structured.mode = mode.mode;
          return { ...base, control: "udp", ...structured, online: true };
        }

        if (conn === "modbus") {
          // Wie die REST/MQTT-Speicher: die zuletzt vom Poller geholten Modbus-
          // Werte aus dem Live-State nutzen, statt beim Seitenaufruf LIVE (zwei
          // sequenzielle Modbus-TCP-Roundtrips mit langem Timeout) abzufragen. Das
          // machte die Speicherseite sehr langsam, wenn das Gerät träge/nicht
          // erreichbar war. Der Poller liest diese Quelle ohnehin regelmäßig.
          const last = getLastRead(src.id);
          const linkedFields = linkedPowerFields(src);
          const display = last?.display ?? [];
          return {
            ...base,
            online: last != null,
            control: "modbus",
            fields: linkedFields ? [...linkedFields, ...display] : display,
            values: last?.values ?? {},
            modules: last?.modules ?? [],
            // Steuerungs-Infos (forceMode/chargeToSoc/backup) kommen nicht aus dem
            // normalen Poll. Sie werden bei Bedarf über die Steuer-Endpunkte
            // (force/backup) frisch geladen, nicht bei jedem Seitenaufruf.
            mode: null,
            forceMode: null,
            chargeToSoc: null,
            backup: null,
          };
        }

        // REST/MQTT: die zuletzt gepollten Werte aus dem Live-State nutzen.
        const last = getLastRead(src.id);
        // Zendure-Speicher (acModel "zendure" mit appKey+Serial) sind über MQTT
        // steuerbar; sonst reines Monitoring.
        const isZendure =
          (src as any).acModel === "zendure" && (src as any).zendureAppKey && (src as any).zendureSerial;
        return {
          ...base,
          online: last != null,
          control: isZendure ? "zendure" : "none",
          generic: true,
          fields: last?.display ?? [],
          values: last?.values ?? {},
        };
      } catch (e: any) {
        return { ...base, online: false, error: e?.message ?? String(e) };
      }
    }),
  );

  // Kürzel AC1/AC2/… in Listenreihenfolge anhängen (identisch zur SoC-Liste auf
  // der Übersicht), damit sich die Speicher dort leicht zuordnen lassen.
  speicher.forEach((sp: any, i) => {
    sp.kuerzel = `AC${i + 1}`;
  });
  const _dt = Date.now() - _t0;
  if (_dt > 1000) db.addLog(db.LOG_LEVELS.warn, "acspeicher", `Statusabruf dauerte ${_dt} ms (Geräte träge?)`);
  res.json({ configured: speicher.length > 0, speicher });
});

// DC-Speicher: Status aller dcBattery-Quellen. Die Momentanwerte ergeben sich
// aus den verlinkten Quellen (PV/Ladung + batteryOut/Entladung) plus optionalen
// schaltbaren Quellen, deren Schalter auf der Speicher-Seite erscheinen.
router.get("/api/dcspeicher/status", async (_req, res) => {
  const _t0 = Date.now();
  const list = getSources().filter((s) => s.role === "dcBattery" && s.enabled !== false);
  const allSources = getSources();
  const speicher = await Promise.all(
    list.map(async (src) => {
      const linkedPv = src.dcLinkedPv ? allSources.find((s) => s.id === src.dcLinkedPv) : undefined;
      const linkedBatt = src.dcLinkedBatteryOut ? allSources.find((s) => s.id === src.dcLinkedBatteryOut) : undefined;
      const linkedCharger = src.dcLinkedCharger ? allSources.find((s) => s.id === src.dcLinkedCharger) : undefined;
      const pvRead = linkedPv ? getLastRead(linkedPv.id) : null;
      const battRead = linkedBatt ? getLastRead(linkedBatt.id) : null;
      const chargerRead = linkedCharger ? getLastRead(linkedCharger.id) : null;

      // Momentanwerte zusammenstellen: alle Display-Felder der verlinkten Quellen,
      // jeweils mit Herkunft beschriftet.
      const fields: Array<{ label: string; value: number | boolean | string; unit: string; from?: string }> = [];
      if (pvRead) for (const d of pvRead.display) fields.push({ ...d, from: linkedPv!.label });
      if (battRead) for (const d of battRead.display) fields.push({ ...d, from: linkedBatt!.label });
      if (chargerRead) for (const d of chargerRead.display) fields.push({ ...d, from: linkedCharger!.label });

      // Abgeleitete Kernwerte: Ladeleistung (aus PV-Quelle), Entladeleistung (aus
      // batteryOut), SoC (falls eine der Quellen ihn liefert).
      const ladeW = pvRead?.values?.power ?? null;
      const entladeW = battRead?.values?.power ?? null;
      const soc = battRead?.values?.soc ?? pvRead?.values?.soc ?? null;

      // Schalter ergeben sich IMPLIZIT aus den verlinkten Quellen (PV, batteryOut,
      // AC-Ladegerät), soweit diese schaltbar sind – keine separate Schalterliste.
      const switchCandidates = [linkedPv, linkedBatt, linkedCharger].filter(
        (s): s is NonNullable<typeof s> => s != null && s.switchable === true,
      );
      // Duplikate (falls z. B. dieselbe Quelle mehrfach) entfernen.
      const seen = new Set<string>();
      const uniqueSwitches = switchCandidates.filter((s) => {
        if (seen.has(s.id)) return false;
        seen.add(s.id);
        return true;
      });

      // Je Schalter nur den zuständigen Kanal (switchChannel, Default 0) und
      // dessen aktuellen Zustand ermitteln. state = null, wenn nicht sicher lesbar.
      const switches = await Promise.all(
        uniqueSwitches.map(async (s) => {
          const ch = resolveSwitchChannel(s);
          const state = await withTimeout(getSwitchState(s, ch), 800, null);
          return { id: s.id, label: s.label, channel: ch, state };
        }),
      );

      // Weboberflächen-Links aller verlinkten Quellen einsammeln (für den Link-
      // Kasten auf der Speicher-Seite).
      const links: Array<{ url: string; label: string }> = [];
      for (const q of [linkedPv, linkedBatt, linkedCharger]) {
        for (const l of q?.extraLinks ?? []) {
          if (l?.url && l?.label) links.push({ url: l.url, label: l.label });
        }
      }

      return {
        id: src.id,
        label: src.label,
        linkedPv: linkedPv ? { id: linkedPv.id, label: linkedPv.label } : null,
        linkedBatteryOut: linkedBatt ? { id: linkedBatt.id, label: linkedBatt.label } : null,
        linkedCharger: linkedCharger ? { id: linkedCharger.id, label: linkedCharger.label } : null,
        online: pvRead != null || battRead != null || chargerRead != null,
        ladeW,
        entladeW,
        soc,
        fields,
        switches,
        links,
      };
    }),
  );

  // Kürzel DC1/DC2/… in Listenreihenfolge (analog AC), passend zur SoC-Liste.
  speicher.forEach((sp: any, i) => {
    sp.kuerzel = `DC${i + 1}`;
  });
  const _dt = Date.now() - _t0;
  if (_dt > 1000) db.addLog(db.LOG_LEVELS.warn, "dcspeicher", `Statusabruf dauerte ${_dt} ms (Geräte träge?)`);
  res.json({ configured: speicher.length > 0, speicher });
});

// Speicher-Wirkungsgrad / -verluste: stellt je Speicher Lade- gegen Entlademenge
// (viertelstunden-basiert, leistungsintegrierte Näherung). Query-Parameter:
//   von=YYYY-MM-DD  Stichtag (Beginn, inklusive) – Pflicht
//   bis=YYYY-MM-DD  Ende (inklusive), Standard heute
//   granularitaet=tag|monat  Standard monat
// Für jeden auswertbaren Speicher werden Lade- und Entlademengen je Periode
// summiert und der Wirkungsgrad (Entladung/Ladung) sowie der Verlust (1-Wg)
// ausgewiesen. Quellenzuordnung:
//   acBattery: Ladung = "<id>" (Bezug), Entladung = "<id>::feedin".
//   dcBattery: Ladung = dcLinkedPv (pv) + dcLinkedCharger (consumer),
//              Entladung = dcLinkedBatteryOut + "::feedin".
// Ein DC-Speicher ohne vollständig messbare Ladung (fehlendes dcLinkedPv) wird
// als nicht auswertbar markiert (evaluable=false).
router.get("/api/speicherverluste", (req, res) => {
  const isoDate = (x: unknown): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x);
  const von = isoDate(req.query.von) ? req.query.von : null;
  if (!von) {
    res.status(400).json({ error: "Parameter 'von' (YYYY-MM-DD) erforderlich." });
    return;
  }
  const bis = isoDate(req.query.bis) ? req.query.bis : isoToday();
  const granularitaet = req.query.granularitaet === "tag" ? "tag" : "monat";
  const { von: vonTs } = db.dayBounds(von);
  const { bis: bisTs } = db.dayBounds(bis);

  const allSources = getSources();
  // Rohdaten einmalig laden: Consumer-Tagessummen und PV-Tagessummen.
  const consumerTage = db.getConsumerTagesSummen(vonTs, bisTs); // {consumer, tag, kwh}
  const pvTage = db.getPvTagesSummen(vonTs, bisTs); // {source, tag, kwh}
  // Nachschlage-Indizes: quelle -> (tag -> kwh)
  const consIdx: Record<string, Record<string, number>> = {};
  for (const r of consumerTage) (consIdx[r.consumer] ??= {})[r.tag] = r.kwh;
  const pvIdx: Record<string, Record<string, number>> = {};
  for (const r of pvTage) (pvIdx[r.source] ??= {})[r.tag] = r.kwh;

  // Periodenschlüssel (Tag oder Monat) aus einem Tagesdatum.
  const periode = (tag: string) => (granularitaet === "tag" ? tag : tag.slice(0, 7));

  // Alle vorkommenden Tage über beide Quellen sammeln.
  const alleTage = new Set<string>();
  for (const r of consumerTage) alleTage.add(r.tag);
  for (const r of pvTage) alleTage.add(r.tag);

  type Reihe = { periode: string; ladung: number; entladung: number };
  const baueReihen = (
    ladeQuellen: { kind: "consumer" | "pv"; id: string }[],
    entladeConsumerId: string, // Basis-ID; Entladung liegt unter "<id>::feedin"
  ): Reihe[] => {
    const acc: Record<string, { ladung: number; entladung: number }> = {};
    for (const tag of alleTage) {
      const p = periode(tag);
      const bucket = (acc[p] ??= { ladung: 0, entladung: 0 });
      for (const q of ladeQuellen) {
        const v = q.kind === "pv" ? pvIdx[q.id]?.[tag] : consIdx[q.id]?.[tag];
        if (v) bucket.ladung += v;
      }
      const ent = consIdx[`${entladeConsumerId}::feedin`]?.[tag];
      if (ent) bucket.entladung += ent;
    }

    return Object.entries(acc)
      .map(([periode, v]) => ({ periode, ladung: v.ladung, entladung: v.entladung }))
      .sort((a, b) => a.periode.localeCompare(b.periode));
  };

  const speicher: any[] = [];
  // Reihenfolge wie im oberen Teil der Seite: zuerst alle AC-Speicher, dann alle
  // DC-Speicher. Daher zwei getrennte Durchläufe statt gemischter Quellenordnung.
  const acSources = allSources.filter((s) => s.role === "acBattery" && s.enabled !== false && !s.subordinateOf);
  const dcSources = allSources.filter((s) => s.role === "dcBattery" && s.enabled !== false);
  for (const quelle of acSources) {
    const reihen = baueReihen([{ kind: "consumer", id: quelle.id }], quelle.id);
    const hatDaten = reihen.some((r) => r.ladung > 0 || r.entladung > 0);
    speicher.push({
      id: quelle.id,
      label: quelle.label,
      typ: "AC",
      evaluable: true,
      hatDaten,
      hinweis: null,
      reihen: reihen.map(withWirkungsgrad),
    });
  }

  for (const quelle of dcSources) {
    const ladeQuellen: { kind: "consumer" | "pv"; id: string }[] = [];
    if (quelle.dcLinkedPv) ladeQuellen.push({ kind: "pv", id: quelle.dcLinkedPv });
    if (quelle.dcLinkedCharger) ladeQuellen.push({ kind: "consumer", id: quelle.dcLinkedCharger });
    const entladeId = quelle.dcLinkedBatteryOut;
    const evaluable = !!entladeId && !!quelle.dcLinkedPv;
    if (!entladeId) continue; // ohne Entladepfad gar nicht darstellbar
    const reihen = evaluable ? baueReihen(ladeQuellen, entladeId) : [];
    speicher.push({
      id: quelle.id,
      label: quelle.label,
      typ: "DC",
      evaluable,
      hatDaten: reihen.some((r) => r.ladung > 0 || r.entladung > 0),
      hinweis: evaluable
        ? null
        : "Nicht auswertbar: die Einspeicherung aus der Solaranlage wird bei diesem Speicher nicht gemessen (kein PV-Ladepfad verknüpft).",
      reihen: reihen.map(withWirkungsgrad),
    });
  }

  res.json({ von, bis, granularitaet, speicher });
});

// Ergänzt eine Reihe um Wirkungsgrad (%) und Verlust (%). Wirkungsgrad =
// Entladung/Ladung. Nur sinnvoll, wenn Ladung > 0; sonst null (z.B. Tage ohne
// Ladung oder wenn erst entladen wurde, was vorher geladen war).
function withWirkungsgrad(r: { periode: string; ladung: number; entladung: number }) {
  const wg = r.ladung > 0 ? (r.entladung / r.ladung) * 100 : null;
  return {
    periode: r.periode,
    ladung: Math.round(r.ladung * 1000) / 1000,
    entladung: Math.round(r.entladung * 1000) / 1000,
    wirkungsgradProzent: wg == null ? null : Math.round(wg * 10) / 10,
    verlustProzent: wg == null ? null : Math.round((100 - wg) * 10) / 10,
  };
}

// Modbus-Ansteuerung: Force-Modus (Laden/Entladen/Automatik) setzen.
router.post("/api/acspeicher/modbus/force", async (req, res) => {
  const sourceId = req.body?.sourceId as string;
  const src = getSources().find((s) => s.id === sourceId && s.role === "acBattery");
  if (!src || effConnection(src) !== "modbus") {
    return res.status(400).json({ ok: false, error: "kein Modbus-AC-Speicher mit dieser ID" });
  }
  const mode = req.body?.mode as "none" | "charge" | "discharge";
  if (!["none", "charge", "discharge"].includes(mode)) {
    return res.status(400).json({ ok: false, error: "ungültiger Modus" });
  }
  const powerW = typeof req.body?.powerW === "number" ? req.body.powerW : undefined;
  const toSoc = typeof req.body?.toSoc === "number" ? req.body.toSoc : undefined;
  const host = (src.url || "")
    .replace(/^\w+:\/\//, "")
    .replace(/[/:].*$/, "")
    .trim();

  try {
    await setMarstekModbusForce(host, src.modbusPort ?? 502, src.modbusUnitId ?? 1, src.timeoutMs ?? 4000, mode, {
      powerW,
      toSoc,
    });
    db.addLog(
      db.LOG_LEVELS.info,
      "acspeicher",
      `Modbus Force ${mode}${powerW != null ? ` (${powerW} W)` : ""} an ${src.label}`,
    );

    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ ok: false, error: e?.message ?? String(e) });
  }
});

// Modbus-Ansteuerung: Backup-Funktion schalten.
router.post("/api/acspeicher/modbus/backup", async (req, res) => {
  const sourceId = req.body?.sourceId as string;
  const src = getSources().find((s) => s.id === sourceId && s.role === "acBattery");
  if (!src || effConnection(src) !== "modbus") {
    return res.status(400).json({ ok: false, error: "kein Modbus-AC-Speicher mit dieser ID" });
  }
  const einschalten = req.body?.on === true;
  const host = (src.url || "")
    .replace(/^\w+:\/\//, "")
    .replace(/[/:].*$/, "")
    .trim();
  try {
    await setMarstekModbusBackup(
      host,
      src.modbusPort ?? 502,
      src.modbusUnitId ?? 1,
      src.timeoutMs ?? 4000,
      einschalten,
    );
    db.addLog(db.LOG_LEVELS.info, "acspeicher", `Modbus Backup ${einschalten ? "an" : "aus"} an ${src.label}`);
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ ok: false, error: e?.message ?? String(e) });
  }
});

// Modbus-Steuerungs-Status (forceMode/chargeToSoc/backup) EINES Speichers frisch
// vom Gerät lesen. Wird von der Speicherseite NACH dem schnellen Initial-Load
// nachgeladen (nicht-blockierend), damit die Seite sofort erscheint und der
// Betriebsmodus kurz darauf nachpoppt. Ein einzelner Speicher pro Aufruf hält
// die Modbus-Last gering.
router.get("/api/acspeicher/modbus/control-status", async (req, res) => {
  const sourceId = String(req.query?.sourceId ?? "");
  const src = getSources().find((s) => s.id === sourceId && s.role === "acBattery");
  if (!src || effConnection(src) !== "modbus") {
    return res.status(400).json({ ok: false, error: "kein Modbus-AC-Speicher mit dieser ID" });
  }
  const host = (src.url || "")
    .replace(/^\w+:\/\//, "")
    .replace(/[/:].*$/, "")
    .trim();

  try {
    const ctrl = await readMarstekModbusControl(
      host,
      src.modbusPort ?? 502,
      src.modbusUnitId ?? 1,
      src.timeoutMs ?? 4000,
    );

    const zwangsmodus = ctrl?.forceMode;
    const modeLabel =
      zwangsmodus === 1
        ? "Laden (erzwungen)"
        : zwangsmodus === 2
          ? "Entladen (erzwungen)"
          : zwangsmodus === 0
            ? "Automatik"
            : null;
    res.json({
      ok: true,
      mode: modeLabel,
      forceMode: zwangsmodus ?? null,
      chargeToSoc: ctrl?.chargeToSoc ?? null,
      backup: ctrl?.backup ?? null,
    });
  } catch (e: any) {
    res.status(200).json({ ok: false, error: e?.message ?? String(e) });
  }
});

// Zendure-Ansteuerung (MQTT): Laden/Entladen/Ruhe mit Leistung.
router.post("/api/acspeicher/zendure/mode", async (req, res) => {
  const sourceId = req.body?.sourceId as string;
  const src = getSources().find((s) => s.id === sourceId && s.role === "acBattery") as any;
  if (!src || src.acModel !== "zendure") {
    return res.status(400).json({ ok: false, error: "kein Zendure-AC-Speicher mit dieser ID" });
  }
  const mode = req.body?.mode as "charge" | "discharge" | "idle";
  if (!["charge", "discharge", "idle"].includes(mode)) {
    return res.status(400).json({ ok: false, error: "ungültiger Modus" });
  }
  // Leistung: explizit übergeben oder aus den Quell-Defaults.
  let powerW = typeof req.body?.powerW === "number" ? req.body.powerW : undefined;
  if (powerW == null) {
    powerW =
      mode === "charge" ? (src.zendureMaxChargeW ?? 800) : mode === "discharge" ? (src.zendureMaxDischargeW ?? 800) : 0;
  }
  try {
    await setZendureMode(src, mode, powerW, (m) => db.addLog(db.LOG_LEVELS.info, "zendure", m));
    db.addLog(db.LOG_LEVELS.info, "acspeicher", `Zendure ${mode}${powerW ? ` ${powerW} W` : ""} an ${src.label}`);
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ ok: false, error: e?.message ?? String(e) });
  }
});

router.get("/api/marstek/status", async (_req, res) => {
  const marstek = firstMarstek();
  if (!marstek) return res.json({ configured: false });
  try {
    const reading = await readMarstek(marstek.host, marstek.port, marstek.src.timeoutMs ?? 3000);
    const mode = await getMarstekMode(marstek.host, marstek.port, marstek.src.timeoutMs ?? 3000);
    const structured = marstekStructured(reading);
    if (mode?.mode && !structured.mode) structured.mode = mode.mode;
    res.json({ configured: true, sourceId: marstek.src.id, label: marstek.src.label, ...structured });
  } catch (e: any) {
    res.json({ configured: true, online: false, error: e?.message ?? String(e) });
  }
});

router.post("/api/marstek/mode", async (req, res) => {
  const marstek = firstMarstek();
  if (!marstek) return res.status(400).json({ ok: false, error: "keine AC-Batterie konfiguriert" });
  const mode = req.body?.mode as MarstekMode;
  const power = typeof req.body?.power === "number" ? req.body.power : undefined;
  const durationS = typeof req.body?.durationS === "number" ? req.body.durationS : undefined;
  if (!["Auto", "AI", "Manual", "Passive"].includes(mode)) {
    return res.status(400).json({ ok: false, error: "ungültiger Modus" });
  }

  try {
    const result = await setMarstekMode(
      marstek.host,
      marstek.port,
      mode,
      { power, durationS },
      marstek.src.timeoutMs ?? 4000,
    );
    db.addLog(
      result.ok ? db.LOG_LEVELS.info : db.LOG_LEVELS.warn,
      "marstek",
      `SetMode ${mode}${power != null ? ` (${power} W)` : ""}: ${result.ok ? "ok" : result.error}`,
    );

    res.json(result);
  } catch (e: any) {
    res.status(500).json({ ok: false, error: e?.message ?? String(e) });
  }
});

// Liste der per Modbus TCP angebundenen AC-Speicher (für Automatisierungsregeln,
// die den Speicher direkt laden/entladen sollen).
router.get("/api/acspeicher/modbus-list", (_req, res) => {
  const list = getSources()
    .filter((s: any) => s.role === "acBattery" && s.connection === "modbus")
    .map((s) => ({ id: s.id, label: s.label }));
  res.json(list);
});

// --- Balancer-Diagnose-Log (ab Knopfdruck, für Regelkreis-Analysen) ---
router.get("/api/balancer/log", (_req, res) => {
  const info = getBalancerLogInfo();
  if (!info) return res.json({ ok: false, error: "Balancer nicht aktiv (keine CT-Senke?)" });
  res.json({ ok: true, ...info });
});

router.post("/api/balancer/log/start", (_req, res) => {
  const ok = startBalancerLog();
  res.json({ ok, ...(getBalancerLogInfo() ?? {}) });
});

router.post("/api/balancer/log/stop", (_req, res) => {
  const ok = stopBalancerLog();
  res.json({ ok, ...(getBalancerLogInfo() ?? {}) });
});

router.post("/api/balancer/log/clear", (_req, res) => {
  const ok = clearBalancerLog();
  res.json({ ok, ...(getBalancerLogInfo() ?? {}) });
});

// CSV-Export der bisher aufgezeichneten Zeilen (zum Herunterladen und Analysieren).
router.get("/api/balancer/log/csv", (_req, res) => {
  const rows = getBalancerLogRows();
  const pad = (n: number) => String(n).padStart(2, "0");
  const fmtTs = (ms: number) => {
    const d = new Date(ms);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, "0")}`;
  };
  const head =
    "ts,ts_ms,ip,phase,modus,aktiverKey,gridReading,gesamtIst,gesamtZiel,reportedPower,zielAnteil,delta,stepLimited,soc,capDischargeW,capChargeW";

  const lines = rows.map((zeile) =>
    [
      fmtTs(zeile.ts),
      zeile.ts,
      zeile.ip,
      zeile.phase,
      zeile.modus,
      zeile.aktiverKey ?? "",
      zeile.gridReading,
      zeile.gesamtIst,
      zeile.gesamtZiel,
      zeile.reportedPower,
      zeile.zielAnteil,
      zeile.delta,
      zeile.stepLimited ? 1 : 0,
      zeile.soc ?? "",
      zeile.capDischargeW ?? "",
      zeile.capChargeW ?? "",
    ].join(","),
  );

  const csv = [head, ...lines].join("\n");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="balancer-log-${Date.now()}.csv"`);
  res.send(csv);
});
