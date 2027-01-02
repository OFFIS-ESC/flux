// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Messwerte und Kennzahlen von Geräten, Wärmepumpe und Warmwasser.

import type { WpKpiTagRow } from "../waerme/wpkpi.js";
import { insertDeviceDataStmt } from "./geraete.js";
import { loadSources, quellenStand } from "./quellen.js";
import { db, getSetting, setSetting } from "./verbindung.js";

// --- Heartbeat-Konstante für die intelligente Persistierung ---
// Ein unveränderter Zustand wird spätestens nach WP_HEARTBEAT_MS erneut als
// Stützpunkt geschrieben. Der Abstand entspricht dem Integrations-Deckel der
// KPI-Berechnung (max. 300 s), damit die Energieintegration exakt bleibt.
const WP_HEARTBEAT_MS = 5 * 60 * 1000;

// Label der elektrischen Leistungsaufnahme (wird separat gespeichert).
const L_ELEKTRISCH = "_ElektrischW";

// Verallgemeinerte, intelligente Persistierung je Gerät (aus der WP-Logik).
// - Die elektrische Leistung (_ElektrischW) wird entkoppelt in device_power
//   geschrieben (eigene Änderungserkennung + Heartbeat, auf ganze Watt gerundet).
// - Die übrigen Datenpunkte gehen in device_data, ebenfalls mit Änderungserkennung
//   + Heartbeat, damit unveränderte Zustände die Reihe nicht unnötig füllen.
const insertDevicePowerStmt = db.prepare(
  `INSERT INTO device_power (source_id, ts, value) VALUES (?, ?, ?)
   ON CONFLICT(source_id, ts) DO UPDATE SET value = excluded.value`,
);

const lastDevicePower = new Map<string, { v: number; ms: number }>();
const lastDeviceWritten = new Map<string, Record<string, number>>();
const lastDeviceWriteMs = new Map<string, number>();

function deviceSeriesUnveraendert(sourceId: string, zustand: Record<string, number>): boolean {
  const prev = lastDeviceWritten.get(sourceId);
  if (!prev) return false;
  const keys = Object.keys(zustand);
  if (keys.length !== Object.keys(prev).length) return false;
  for (const k of keys) if (prev[k] !== zustand[k]) return false;
  return true;
}

// Messwerte eines Geräts speichern, aber nur bei Änderung und mindestens alle fünf Minuten. Die Leistung geht in eine
// eigene, feinere Reihe.
export function saveDeviceDataSmart(sourceId: string, ts: string, series: Record<string, number>): void {
  const jetztMs = Date.now();
  // 1) Elektrische Leistung entkoppeln (device_power).
  if (L_ELEKTRISCH in series) {
    const pW = Math.round(series[L_ELEKTRISCH]);
    const prev = lastDevicePower.get(sourceId);
    const unveraendert = prev != null && prev.v === pW;
    if (!unveraendert || jetztMs - (prev?.ms ?? 0) >= WP_HEARTBEAT_MS) {
      insertDevicePowerStmt.run(sourceId, ts, pW);
      lastDevicePower.set(sourceId, { v: pW, ms: jetztMs });
    }
  }

  // 2) Restliche Zustandsdaten (ohne Leistung) in device_data.
  const zustand: Record<string, number> = {};
  for (const [k, v] of Object.entries(series)) if (k !== L_ELEKTRISCH) zustand[k] = v;
  if (Object.keys(zustand).length === 0) return;
  if (
    deviceSeriesUnveraendert(sourceId, zustand) &&
    jetztMs - (lastDeviceWriteMs.get(sourceId) ?? 0) < WP_HEARTBEAT_MS
  ) {
    return;
  }

  db.exec("BEGIN");
  try {
    for (const [label, value] of Object.entries(zustand)) {
      if (Number.isFinite(value)) insertDeviceDataStmt.run(sourceId, ts, label, value);
    }
    db.exec("COMMIT");
    lastDeviceWritten.set(sourceId, { ...zustand });
    lastDeviceWriteMs.set(sourceId, jetztMs);
  } catch (e) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* ignore */
    }

    throw e;
  }
}

// Welches Gerät liegt in den Tabellen ohne Quellenangabe? Das wird einmal festgehalten. Sonst wechselte es, sobald
// jemand die Verbindungen umsortiert, und die Verläufe zweier Geräte gerieten durcheinander. Fehlt das Gerät später,
// rückt ein anderes nach, aber nur, wenn es noch keine eigenen Aufzeichnungen hat. So geht die Reihe weiter, wenn
// jemand die Verbindung löscht und neu anlegt.
function hauptgeraet(
  schluessel: string,
  ids: string[],
  tabelle: "wp_kpi_weitere" | "warmwasser_weitere",
): string | null {
  const fest = getSetting(schluessel);
  if (fest && ids.includes(fest)) return fest;
  const neu = ids.find((id) => !db.prepare(`SELECT 1 FROM ${tabelle} WHERE source = ? LIMIT 1`).get(id));
  if (!neu) return fest || null;
  setSetting(schluessel, neu);
  return neu;
}

let haupt: { n: number; wp?: string | null; tank?: string | null } = { n: -1 };
const stand = () => (haupt.n === quellenStand.n ? haupt : (haupt = { n: quellenStand.n }));

// Hauptgerät unter den Wärmepumpen. Nur dessen Auswertung liegt in der Tabelle wp_kpi_tag.
export function wpSourceId(): string | null {
  const heutigerStand = stand();
  return heutigerStand.wp !== undefined
    ? heutigerStand.wp
    : (heutigerStand.wp = hauptgeraet(
        "wpHauptgeraet",
        loadSources()
          .filter((s) => s.deviceType === "heatpump")
          .map((s) => s.id),
        "wp_kpi_weitere",
      ));
}

// Hauptspeicher für Warmwasser.
export function tankSourceId(): string | null {
  const heutigerStand = stand();
  return heutigerStand.tank !== undefined
    ? heutigerStand.tank
    : (heutigerStand.tank = hauptgeraet(
        "tankHauptgeraet",
        loadSources()
          .filter((s) => s.role === "waterTank")
          .sort((a, b) => Number(b.enabled !== false) - Number(a.enabled !== false))
          .map((s) => s.id),
        "warmwasser_weitere",
      ));
}

// Alle Wärmepumpen, das Hauptgerät zuerst.
export function wpIds(): string[] {
  const h = wpSourceId();
  return loadSources()
    .filter((s) => s.deviceType === "heatpump")
    .map((s) => s.id)
    .sort((a, b) => Number(b === h) - Number(a === h));
}

// Leistungsreihe (jetzt device_power mit WP-source_id) für einen Zeitraum lesen.
export function getWpPower(vonTs: string, bisTs: string, id = wpSourceId()): Array<{ ts: string; value: number }> {
  if (!id) return [];
  return db
    .prepare("SELECT ts, value FROM device_power WHERE source_id = ? AND ts >= ? AND ts <= ? ORDER BY ts ASC")
    .all(id, vonTs, bisTs) as unknown as Array<{ ts: string; value: number }>;
}

// Jüngster Wert je WP-Datenreihe seit `seitTs` (für die Live-Statusanzeige).
// Map label -> { value, ts }.
export function getWpLatest(seitTs: string, id = wpSourceId()): Map<string, { value: number; ts: string }> {
  const m = new Map<string, { value: number; ts: string }>();
  if (!id) return m;
  const rows = db
    .prepare("SELECT ts, label, value FROM device_data WHERE source_id = ? AND ts >= ? ORDER BY ts ASC")
    .all(id, seitTs) as any[];
  for (const r of rows) m.set(r.label, { value: r.value, ts: r.ts });
  return m;
}

// Jüngster elektrischer Leistungswert der WP seit `seitTs`.
export function getWpPowerLatest(seitTs: string, id = wpSourceId()): { value: number; ts: string } | null {
  if (!id) return null;
  const r = db
    .prepare("SELECT ts, value FROM device_power WHERE source_id = ? AND ts >= ? ORDER BY ts DESC LIMIT 1")
    .get(id, seitTs) as any;
  return r ? { value: r.value, ts: r.ts } : null;
}

// Tagesdaten: je Datenreihe die Zeitpunkte + Werte in [vonTs, bisTs] (device_data).
export function getWpData(
  vonTs: string,
  bisTs: string,
  id = wpSourceId(),
): Array<{ ts: string; label: string; value: number }> {
  if (!id) return [];
  return db
    .prepare("SELECT ts, label, value FROM device_data WHERE source_id = ? AND ts >= ? AND ts <= ? ORDER BY ts ASC")
    .all(id, vonTs, bisTs) as unknown as Array<{ ts: string; label: string; value: number }>;
}

// Alle jemals gespeicherten Datenreihen-Labels der WP (device_data).
export function getWpLabels(id = wpSourceId()): string[] {
  if (!id) return [];
  return (
    db
      .prepare("SELECT DISTINCT label FROM device_data WHERE source_id = ? ORDER BY label ASC")
      .all(id) as unknown as Array<{ label: string }>
  ).map((r) => r.label);
}

// Chart-Voreinstellungen der Wärmepumpen-Seite (welche Reihen sichtbar sind und
// welcher Achse sie zugeordnet werden). Als JSON in den Settings abgelegt, damit
// die Auswahl über Neuladen und Sitzungen erhalten bleibt.
export function getWpPrefs(): { visible: Record<string, boolean>; axisOf: Record<string, string> } {
  const raw = getSetting("wpChartPrefs");
  if (!raw) return { visible: {}, axisOf: {} };
  try {
    const p = JSON.parse(raw);
    return {
      visible: p.visible && typeof p.visible === "object" ? p.visible : {},
      axisOf: p.axisOf && typeof p.axisOf === "object" ? p.axisOf : {},
    };
  } catch {
    return { visible: {}, axisOf: {} };
  }
}

// Auswahl und Achsen im Tagesverlauf speichern.
export function saveWpPrefs(prefs: { visible: Record<string, boolean>; axisOf: Record<string, string> }): void {
  setSetting("wpChartPrefs", JSON.stringify(prefs));
}

// --- Warmwasserspeicher-Temperaturen (Verlauf) ---------------------------------
const insertWarmwasserStmt = db.prepare(
  `INSERT INTO warmwasser_data (ts, tankUp, tankDown) VALUES (?, ?, ?)
   ON CONFLICT(ts) DO UPDATE SET tankUp = excluded.tankUp, tankDown = excluded.tankDown`,
);

// Einen Messpunkt (oben/unten °C) speichern. null-Werte werden als NULL abgelegt.
//
// Änderungserkennung mit Heartbeat (analog zu saveWpData): Ein Messpunkt wird
// nur geschrieben, wenn sich tankUp oder tankDown geändert hat, oder wenn seit
// dem letzten Schreiben mindestens WP_HEARTBEAT_MS vergangen sind. Die Warmwasser-
// Daten werden nur visualisiert und für den letzten Speicherwärme-Wert genutzt
// (keine Integration), daher ist das unkritisch; der Heartbeat hält den
// Temperaturverlauf ohne größere Lücken.
const lastWw = new Map<string, { up: number | null; down: number | null; ms: number }>();

const insertWarmwasserWeitereStmt = db.prepare(
  "INSERT OR REPLACE INTO warmwasser_weitere (source, ts, tankUp, tankDown) VALUES (?, ?, ?, ?)",
);

const istHauptTank = (id: string | null | undefined) => !id || id === tankSourceId();

// Temperaturen des Speichers (°C) speichern, nur bei Änderung oder in größeren Abständen.
export function saveWarmwasser(
  ts: string,
  tankUp: number | null,
  tankDown: number | null,
  id: string | null = tankSourceId(),
): void {
  const jetztMs = Date.now();
  const schluessel = id ?? "";
  const letzter = lastWw.get(schluessel);
  if (letzter && letzter.up === tankUp && letzter.down === tankDown && jetztMs - letzter.ms < WP_HEARTBEAT_MS) return;
  if (istHauptTank(id)) {
    insertWarmwasserStmt.run(ts, tankUp, tankDown);
  } else {
    insertWarmwasserWeitereStmt.run(id, ts, tankUp, tankDown);
  }

  lastWw.set(schluessel, { up: tankUp, down: tankDown, ms: jetztMs });
}

const warmwasserRangeStmt = db.prepare(
  "SELECT ts, tankUp, tankDown FROM warmwasser_data WHERE ts >= ? AND ts <= ? ORDER BY ts ASC",
);

// Verlauf im Zeitfenster [vonTs, bisTs].
export function getWarmwasser(
  vonTs: string,
  bisTs: string,
  id: string | null = tankSourceId(),
): Array<{ ts: string; tankUp: number | null; tankDown: number | null }> {
  return (istHauptTank(id)
    ? warmwasserRangeStmt.all(vonTs, bisTs)
    : db
        .prepare(
          "SELECT ts, tankUp, tankDown FROM warmwasser_weitere WHERE source = ? AND ts >= ? AND ts <= ? ORDER BY ts ASC",
        )
        .all(id, vonTs, bisTs)) as unknown as Array<{
    ts: string;
    tankUp: number | null;
    tankDown: number | null;
  }>;
}

const warmwasserLatestStmt = db.prepare("SELECT ts, tankUp, tankDown FROM warmwasser_data ORDER BY ts DESC LIMIT 1");

// Zuletzt gespeicherte Speichertemperaturen (oben/unten) oder null.
export function getLatestWarmwasser(
  id: string | null = tankSourceId(),
): { ts: string; tankUp: number | null; tankDown: number | null } | null {
  return (
    ((istHauptTank(id)
      ? warmwasserLatestStmt.get()
      : db
          .prepare("SELECT ts, tankUp, tankDown FROM warmwasser_weitere WHERE source = ? ORDER BY ts DESC LIMIT 1")
          .get(id)) as any) ?? null
  );
}

// --- Wärmepumpen-KPI (Tagesaggregate) ---
const wpKpiUpsertStmt = db.prepare(
  `INSERT INTO wp_kpi_tag (
     tag, kompressorH, heizH, wwH, energieKwh, energieStandbyKwh, energieHeizKwh, energieWwKwh, energieKuehlKwh,
     waermeKwh, waermeHeizKwh, waermeWwKwh, kaelteKwh, energiePumpeKwh, takte, abtauungen, pvKwh, pvSpeicherKwh,
     aussenTempTag, aussenTempBetrieb, aussenTempHeiz, aussenTempWw, endKompLief, endAbtau, kompHzMin,
     kompHzMax, kompHzMittel
   )
   VALUES (
     @tag, @kompressorH, @heizH, @wwH, @energieKwh, @energieStandbyKwh, @energieHeizKwh, @energieWwKwh,
     @energieKuehlKwh, @waermeKwh, @waermeHeizKwh, @waermeWwKwh, @kaelteKwh, @energiePumpeKwh, @takte,
     @abtauungen, @pvKwh, @pvSpeicherKwh, @aussenTempTag, @aussenTempBetrieb, @aussenTempHeiz, @aussenTempWw,
     @endKompLief, @endAbtau, @kompHzMin, @kompHzMax, @kompHzMittel
   )
   ON CONFLICT(tag) DO UPDATE SET
     kompressorH=excluded.kompressorH, heizH=excluded.heizH, wwH=excluded.wwH, energieKwh=excluded.energieKwh,
     energieStandbyKwh=excluded.energieStandbyKwh, energieHeizKwh=excluded.energieHeizKwh,
     energieWwKwh=excluded.energieWwKwh, energieKuehlKwh=excluded.energieKuehlKwh, waermeKwh=excluded.waermeKwh,
     waermeHeizKwh=excluded.waermeHeizKwh, waermeWwKwh=excluded.waermeWwKwh, kaelteKwh=excluded.kaelteKwh,
     energiePumpeKwh=excluded.energiePumpeKwh, takte=excluded.takte, abtauungen=excluded.abtauungen,
     pvKwh=excluded.pvKwh, pvSpeicherKwh=excluded.pvSpeicherKwh, aussenTempTag=excluded.aussenTempTag,
     aussenTempBetrieb=excluded.aussenTempBetrieb, aussenTempHeiz=excluded.aussenTempHeiz,
     aussenTempWw=excluded.aussenTempWw, endKompLief=excluded.endKompLief, endAbtau=excluded.endAbtau,
     kompHzMin=excluded.kompHzMin, kompHzMax=excluded.kompHzMax, kompHzMittel=excluded.kompHzMittel`,
);

const KPI_SPALTEN = [
  "kompressorH",
  "heizH",
  "wwH",
  "energieKwh",
  "energieStandbyKwh",
  "energieHeizKwh",
  "energieWwKwh",
  "energieKuehlKwh",
  "waermeKwh",
  "waermeHeizKwh",
  "waermeWwKwh",
  "kaelteKwh",
  "energiePumpeKwh",
  "takte",
  "abtauungen",
  "pvKwh",
  "pvSpeicherKwh",
  "aussenTempTag",
  "aussenTempBetrieb",
  "aussenTempHeiz",
  "aussenTempWw",
  "endKompLief",
  "endAbtau",
  "kompHzMin",
  "kompHzMax",
  "kompHzMittel",
];

const istHauptWp = (id: string | null | undefined) => !id || id === wpSourceId();

// Kennzahlen eines Tages speichern. Weitere Wärmepumpen stehen in wp_kpi_weitere.
export function saveWpKpiTag(
  kennzahlen: {
    tag: string;
    kompressorH: number;
    heizH: number;
    wwH: number;
    energieKwh: number;
    energieStandbyKwh: number;
    energieHeizKwh: number;
    energieWwKwh: number;
    energieKuehlKwh: number;
    waermeKwh: number;
    waermeHeizKwh: number;
    waermeWwKwh: number;
    kaelteKwh: number;
    energiePumpeKwh: number;
    takte: number;
    abtauungen: number;
    pvKwh: number;
    pvSpeicherKwh: number;
    aussenTempTag: number | null;
    aussenTempBetrieb: number | null;
    aussenTempHeiz: number | null;
    aussenTempWw: number | null;
    endKompLief: number;
    endAbtau: number;
    kompHzMin?: number | null;
    kompHzMax?: number | null;
    kompHzMittel?: number | null;
  },
  id: string | null = wpSourceId(),
): void {
  if (istHauptWp(id)) {
    wpKpiUpsertStmt.run({ kompHzMin: null, kompHzMax: null, kompHzMittel: null, ...kennzahlen });
  } else {
    db.prepare(
      `INSERT OR REPLACE INTO wp_kpi_weitere (source, tag, ${KPI_SPALTEN.join(", ")}) VALUES (?, ?, ${KPI_SPALTEN.map(() => "?").join(", ")})`,
    ).run(id, kennzahlen.tag, ...KPI_SPALTEN.map((s) => ((kennzahlen as any)[s] ?? null) as number | null));
  }
}

// Tage mit Laufzeit, für die die Kompressorfrequenz noch nie bestimmt wurde, und das Nachtragen allein dieser drei
// Werte.
export const wpTageOhneHz = (): Array<{ id: string | null; tag: string }> => [
  ...(
    db
      .prepare("SELECT tag FROM wp_kpi_tag WHERE kompHzMittel IS NULL AND kompressorH > 0 ORDER BY tag DESC")
      .all() as Array<{ tag: string }>
  ).map((r) => ({ id: wpSourceId(), tag: r.tag })),
  ...(
    db
      .prepare(
        "SELECT source, tag FROM wp_kpi_weitere WHERE kompHzMittel IS NULL AND kompressorH > 0 ORDER BY tag DESC",
      )
      .all() as Array<{ source: string; tag: string }>
  ).map((r) => ({ id: r.source, tag: r.tag })),
];

// Kompressorfrequenz zu einem gespeicherten Tag nachtragen.
export function updateWpKpiHz(
  tag: string,
  id: string | null,
  frequenz: { kompHzMin: number; kompHzMax: number; kompHzMittel: number },
): void {
  if (istHauptWp(id)) {
    db.prepare("UPDATE wp_kpi_tag SET kompHzMin = ?, kompHzMax = ?, kompHzMittel = ? WHERE tag = ?").run(
      frequenz.kompHzMin,
      frequenz.kompHzMax,
      frequenz.kompHzMittel,
      tag,
    );
  } else {
    db.prepare(
      "UPDATE wp_kpi_weitere SET kompHzMin = ?, kompHzMax = ?, kompHzMittel = ? WHERE source = ? AND tag = ?",
    ).run(frequenz.kompHzMin, frequenz.kompHzMax, frequenz.kompHzMittel, id, tag);
  }
}

// Aktualisiert NUR den Heizkreispumpenverbrauch eines Tages (für den einmaligen Backfill).
export function updateWpKpiPumpe(tag: string, energiePumpeKwh: number): void {
  // nur alte Tagessätze des Hauptgeräts
  db.prepare("UPDATE wp_kpi_tag SET energiePumpeKwh = ? WHERE tag = ?").run(energiePumpeKwh, tag);
}

const wpKpiGetStmt = db.prepare("SELECT * FROM wp_kpi_tag WHERE tag = ?");

// Kennzahlen eines Tages.
export function getWpKpiTag(tag: string, id: string | null = wpSourceId()): WpKpiTagRow | null {
  return (
    ((istHauptWp(id)
      ? wpKpiGetStmt.get(tag)
      : db.prepare("SELECT * FROM wp_kpi_weitere WHERE source = ? AND tag = ?").get(id, tag)) as
      WpKpiTagRow | undefined) ?? null
  );
}

const wpKpiRangeStmt = db.prepare("SELECT * FROM wp_kpi_tag WHERE tag >= ? AND tag <= ? ORDER BY tag ASC");

// Aktualisiert NUR die modusgetrennte Außentemperatur eines Tages (für den Backfill).
export function updateWpKpiAussenTemp(tag: string, heiz: number | null, ww: number | null): void {
  db.prepare("UPDATE wp_kpi_tag SET aussenTempHeiz = ?, aussenTempWw = ? WHERE tag = ?").run(heiz, ww, tag);
}

// Kennzahlen je Tag in einem Zeitraum.
export function getWpKpiRange(vonTag: string, bisTag: string, id: string | null = wpSourceId()): WpKpiTagRow[] {
  return (istHauptWp(id)
    ? wpKpiRangeStmt.all(vonTag, bisTag)
    : db
        .prepare("SELECT * FROM wp_kpi_weitere WHERE source = ? AND tag >= ? AND tag <= ? ORDER BY tag ASC")
        .all(id, vonTag, bisTag)) as unknown as WpKpiTagRow[];
}
