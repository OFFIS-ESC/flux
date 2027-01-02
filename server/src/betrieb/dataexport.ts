// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Export/Import der gesammelten MESSDATEN über eine Zeitspanne.
//
// Getrennt vom Einstellungs-Export (importexport.ts): Hier geht es um die
// persistierten Verläufe – Viertelstundenwerte (Energie, Verbrauch, PV, Sharing,
// Wasser), Tagesbilanzen, Spotpreise, Drosselungen, Wärmepumpe, Warmwasser. Ziel
// ist, einen Datenbestand von Tag X bis Tag Y auf eine andere/neue Instanz zu
// übertragen.

import db, { dayBounds } from "../db.js";

export const DATA_EXPORT_VERSION = 1;

// Beschreibt eine exportierbare Datentabelle.
//   timeCol  – Spalte mit dem Zeitbezug
//   kind     – "ts": ISO-Zeitstempel (Filter über Datumspräfix YYYY-MM-DD),
//              "date": reines Tagesdatum YYYY-MM-DD
//              "vs": Ende einer Viertelstunde, der Tag reicht von 00:15 bis 00:00 des Folgetags
//   conflict – Spalten, an denen ein vorhandener Datensatz erkannt wird. Ohne "id" muss es
//              ein Primärschlüssel sein, geprüft in test/datensicherung.test.ts
interface DataTable {
  table: string;
  timeCol: string;
  kind: "ts" | "vs" | "date";
  columns: string[];
  conflict: string[];
}

// Reihenfolge bewusst: erst die feinen Viertelstundenwerte, dann Aggregate.
export const DATA_TABLES: DataTable[] = [
  {
    table: "viertelstunden",
    timeCol: "ts",
    kind: "vs",
    columns: [
      "ts",
      "eingespeist",
      "bezogen",
      "verbrauch",
      "eingespeistPv",
      "eingespeistBatt",
      "verbrauchPv",
      "verbrauchSpeicher",
      "eingespeist42cPv",
      "eingespeist42cBatt",
    ],
    conflict: ["ts"],
  },
  {
    table: "consumer_viertelstunden",
    timeCol: "ts",
    kind: "vs",
    columns: ["ts", "consumer", "verbrauch"],
    conflict: ["ts", "consumer"],
  },
  {
    table: "pv_viertelstunden",
    timeCol: "ts",
    kind: "vs",
    columns: ["ts", "source", "ertrag"],
    conflict: ["ts", "source"],
  },
  {
    table: "sharing_viertelstunden",
    timeCol: "ts",
    kind: "vs",
    columns: ["ts", "source", "bezogen"],
    conflict: ["ts", "source"],
  },
  { table: "wasser_viertelstunden", timeCol: "ts", kind: "vs", columns: ["ts", "liter"], conflict: ["ts"] },
  {
    table: "waerme_viertelstunden",
    timeCol: "ts",
    kind: "vs",
    columns: ["ts", "source", "kwh", "stand"],
    conflict: ["ts", "source"],
  },
  {
    table: "brennstoff_viertelstunden",
    timeCol: "ts",
    kind: "vs",
    columns: ["ts", "source", "menge", "ww"],
    conflict: ["ts", "source"],
  },
  {
    table: "brennstoff_ablesung",
    timeCol: "tag",
    kind: "date",
    columns: ["source", "tag", "stand"],
    conflict: ["source", "tag"],
  },
  {
    table: "brennstoff_lieferung",
    timeCol: "tag",
    kind: "date",
    columns: ["id", "art", "tag", "menge", "betrag"],
    conflict: ["art", "tag", "menge", "betrag"],
  },
  { table: "wp_data", timeCol: "ts", kind: "ts", columns: ["ts", "label", "value"], conflict: ["ts", "label"] },
  {
    table: "device_data",
    timeCol: "ts",
    kind: "ts",
    columns: ["source_id", "ts", "label", "value"],
    conflict: ["source_id", "ts", "label"],
  },
  {
    table: "device_power",
    timeCol: "ts",
    kind: "ts",
    columns: ["source_id", "ts", "value"],
    conflict: ["source_id", "ts"],
  },
  { table: "warmwasser_data", timeCol: "ts", kind: "ts", columns: ["ts", "tankUp", "tankDown"], conflict: ["ts"] },
  {
    table: "warmwasser_weitere",
    timeCol: "ts",
    kind: "ts",
    columns: ["source", "ts", "tankUp", "tankDown"],
    conflict: ["source", "ts"],
  },
  {
    table: "wp_kpi_weitere",
    timeCol: "tag",
    kind: "date",
    columns: [
      "source",
      "tag",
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
    ],
    conflict: ["source", "tag"],
  },
  {
    table: "wp_kpi_tag",
    timeCol: "tag",
    kind: "date",
    columns: [
      "tag",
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
      "takte",
      "abtauungen",
      "pvKwh",
      "pvSpeicherKwh",
      "aussenTempTag",
      "aussenTempBetrieb",
      "aussenTempHeiz",
      "aussenTempWw",
      "energiePumpeKwh",
      "endKompLief",
      "endAbtau",
      "kompHzMin",
      "kompHzMax",
      "kompHzMittel",
    ],
    conflict: ["tag"],
  },
  {
    table: "history",
    timeCol: "date",
    kind: "date",
    columns: [
      "date",
      "verbrauch",
      "pvSpeicher",
      "netzbezug",
      "eingespeist",
      "autarkie",
      "pvDirekt",
      "speicher",
      "eingespeist42cPv",
      "eingespeist42cSpeicher",
    ],
    conflict: ["date"],
  },
  { table: "spotpreise", timeCol: "date", kind: "date", columns: ["date", "prices", "fetched"], conflict: ["date"] },
  {
    table: "drosselungen",
    timeCol: "date",
    kind: "date",
    columns: ["id", "date", "value", "source"],
    conflict: ["date", "value", "source"],
  },
  {
    table: "pv_prognose",
    timeCol: "date",
    kind: "date",
    columns: ["date", "anlage_id", "anlage_name", "slots", "kwh_total", "updated_at"],
    conflict: ["date", "anlage_id", "updated_at"],
  },
  {
    table: "co2_log",
    timeCol: "ts",
    kind: "vs",
    columns: [
      "ts",
      "intensitaet",
      "netzbezugKwh",
      "emissionenG",
      "eingespeistKwh",
      "vermiedenEinspeisungG",
      "eigenverbrauchKwh",
      "vermiedenEigenG",
    ],
    conflict: ["ts"],
  },
  {
    table: "fuel_log",
    timeCol: "ts",
    kind: "ts",
    columns: ["source_id", "ts", "e5", "e10", "diesel"],
    conflict: ["source_id", "ts"],
  },
  {
    table: "wetter_stunde",
    timeCol: "ts",
    kind: "ts",
    columns: ["ts", "temperature", "cloudCover", "humidity", "sunshineMin", "solar", "stand"],
    conflict: ["ts"],
  },
  {
    table: "vehicle_pos",
    timeCol: "ts",
    kind: "ts",
    columns: ["source_id", "ts", "lat", "lon", "soc"],
    conflict: ["source_id", "ts"],
  },
  { table: "wasser_zaehler", timeCol: "ts", kind: "ts", columns: ["ts", "stand"], conflict: ["ts"] },
  {
    table: "sauger_reinigungen",
    timeCol: "start",
    kind: "ts",
    columns: ["quelle", "start", "minuten", "m2", "art", "raeume", "auftrag", "fertig"],
    conflict: ["quelle", "start"],
  },
  { table: "wp_power", timeCol: "ts", kind: "ts", columns: ["ts", "value"], conflict: ["ts"] },
  // Anomalie-Historie + Feedback: AUTOINCREMENT-id (beim Import weglassen, s.u.);
  // Conflict über ts, um dasselbe Ereignis nicht doppelt zu importieren.
  { table: "anomalie_log", timeCol: "ts", kind: "ts", columns: ["id", "ts", "data"], conflict: ["ts", "data"] },
  {
    table: "anomalie_feedback",
    timeCol: "ts",
    kind: "ts",
    columns: ["id", "anom_id", "ts", "feedback", "data"],
    conflict: ["anom_id", "ts"],
  },
];

// Menschlich lesbare Bezeichnungen (für die UI und den Import-Bericht).
export const DATA_TABLE_LABELS: Record<string, string> = {
  viertelstunden: "Energie-Viertelstundenwerte",
  consumer_viertelstunden: "Verbraucher-Viertelstundenwerte",
  pv_viertelstunden: "PV-Viertelstundenwerte",
  sharing_viertelstunden: "Sharing-Viertelstundenwerte",
  wasser_viertelstunden: "Wasser-Viertelstundenwerte",
  waerme_viertelstunden: "Wärme-Viertelstundenwerte",
  brennstoff_viertelstunden: "Brennstoff-Viertelstundenwerte",
  brennstoff_ablesung: "Abgelesene Brennstoffzähler",
  brennstoff_lieferung: "Brennstofflieferungen",
  sauger_reinigungen: "Reinigungen der Saugroboter",
  wp_data: "Wärmepumpen-Daten",
  device_data: "Messreihen der Geräte",
  device_power: "Leistung der Geräte (hochaufgelöst)",
  wp_kpi_tag: "Wärmepumpen-Kennzahlen (Tageswerte)",
  warmwasser_data: "Warmwasser-Temperaturen",
  warmwasser_weitere: "Temperaturen weiterer Speicher",
  wp_kpi_weitere: "Kennzahlen weiterer Wärmepumpen (Tageswerte)",
  history: "Tagesbilanzen",
  spotpreise: "Börsenstrompreise",
  drosselungen: "Drosselungen",
  pv_prognose: "PV-Ertragsprognose",
  co2_log: "CO₂-Bilanz (Netzintensität)",
  fuel_log: "Spritpreise (Verlauf)",
  vehicle_pos: "Fahrzeug-Positionsverlauf",
  wasser_zaehler: "Wasserzählerstände",
  wp_power: "Wärmepumpen-Leistung",
  anomalie_log: "Anomalie-Historie",
  anomalie_feedback: "Anomalie-Feedback",
  wetter_stunde: "Wetter (Stundenwerte)",
  access_log: "Protokoll der Zugangskontrolle",
  logs: "Log-Meldungen",
  rule_log: "Regel-Protokoll",
  push_log: "Push-Nachrichten",
};

// Grenzt einen [von,bis]-Tagesbereich auf die passende Filterbedingung ab.
// Für ts-Spalten wird das Präfix genutzt (ts >= "von" AND ts <= "bis"T23:59:59).
function rangeBounds(kind: DataTable["kind"], vonDate: string, bisDate: string): [string, string] {
  if (kind === "date") return [vonDate, bisDate];
  if (kind === "vs") return [dayBounds(vonDate).von, dayBounds(bisDate).bis + ":59"];
  return [vonDate, bisDate + "T23:59:59.999"];
}

export interface DataExportResult {
  version: number;
  exportedAt: string;
  von: string;
  bis: string;
  tables: Record<string, unknown[]>;
  counts: Record<string, number>;
}

// Zählt nur die Datensätze je Tabelle im Tagesbereich, ohne die Daten selbst zu
// laden – für die Export-Vorschau (schnell, auch bei großen Zeiträumen).
export function countDataExport(
  vonDate: string,
  bisDate: string,
): {
  von: string;
  bis: string;
  counts: Record<string, number>;
  total: number;
} {
  const counts: Record<string, number> = {};
  let total = 0;
  for (const dt of DATA_TABLES) {
    const [lo, hi] = rangeBounds(dt.kind, vonDate, bisDate);
    const r = db
      .prepare(`SELECT COUNT(*) c FROM ${dt.table} WHERE ${dt.timeCol} >= ? AND ${dt.timeCol} <= ?`)
      .get(lo, hi) as { c: number };
    counts[dt.table] = r.c;
    total += r.c;
  }

  return { von: vonDate, bis: bisDate, counts, total };
}

export interface ReihenUmfang {
  quelle: string;
  n: number;
  reihen: Array<{ tabelle: "device_data" | "device_power"; label: string; n: number }>;
}

// Woher kommen die Messreihen der Geräte? Datensätze je Quelle und Messwert, die größten zuerst.
export function reihenUmfang(vonDate: string, bisDate: string): ReihenUmfang[] {
  const [untergrenze, obergrenze] = rangeBounds("ts", vonDate, bisDate);
  const umfang = new Map<string, ReihenUmfang>();
  const plus = (quelle: string, r: ReihenUmfang["reihen"][number]) => {
    const x = umfang.get(quelle) ?? { quelle, n: 0, reihen: [] };
    x.n += r.n;
    x.reihen.push(r);
    umfang.set(quelle, x);
  };

  for (const r of db
    .prepare(
      "SELECT source_id q, label l, COUNT(*) n FROM device_data WHERE ts >= ? AND ts <= ? GROUP BY source_id, label",
    )
    .all(untergrenze, obergrenze) as unknown as Array<{ q: string; l: string; n: number }>) {
    plus(r.q, { tabelle: "device_data", label: r.l, n: r.n });
  }

  for (const r of db
    .prepare("SELECT source_id q, COUNT(*) n FROM device_power WHERE ts >= ? AND ts <= ? GROUP BY source_id")
    .all(untergrenze, obergrenze) as unknown as Array<{ q: string; n: number }>) {
    plus(r.q, { tabelle: "device_power", label: "Leistung", n: r.n });
  }

  return [...umfang.values()]
    .map((x) => ({ ...x, reihen: x.reihen.sort((a, b) => b.n - a.n) }))
    .sort((a, b) => b.n - a.n);
}

// Exportiert alle Datentabellen im Tagesbereich [vonDate, bisDate] (inklusive).
export function buildDataExport(vonDate: string, bisDate: string): DataExportResult {
  const tables: Record<string, unknown[]> = {};
  const counts: Record<string, number> = {};
  for (const tabelle of DATA_TABLES) {
    const [untergrenze, obergrenze] = rangeBounds(tabelle.kind, vonDate, bisDate);
    const rows = db
      .prepare(
        `SELECT ${tabelle.columns.join(", ")} FROM ${tabelle.table} WHERE ${tabelle.timeCol} >= ? AND ${tabelle.timeCol} <= ? ORDER BY ${tabelle.timeCol} ASC`,
      )
      .all(untergrenze, obergrenze) as unknown[];

    tables[tabelle.table] = rows;
    counts[tabelle.table] = rows.length;
  }

  return {
    version: DATA_EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    von: vonDate,
    bis: bisDate,
    tables,
    counts,
  };
}

// Prüft eine Import-Datei und liefert eine Übersicht, ohne zu schreiben. Zusätzlich
// wird ermittelt, wie viele Datensätze im Zielbereich bereits existieren (für die
// Überschreib-Rückfrage).
export function inspectDataImport(obj: any): {
  version: number;
  von: string;
  bis: string;
  counts: Record<string, number>; // enthaltene Datensätze je Tabelle
  existing: Record<string, number>; // bereits vorhandene im selben Bereich
  totalIncoming: number;
  totalExisting: number;
} {
  if (!obj || obj.hemsDataExport !== true) {
    throw new Error("Keine gültige HEMS-Datenexport-Datei");
  }
  const von = String(obj.von ?? "");
  const bis = String(obj.bis ?? "");
  const counts: Record<string, number> = {};
  const existing: Record<string, number> = {};
  let totalIncoming = 0;
  let totalExisting = 0;
  for (const tabelle of DATA_TABLES) {
    const rows = Array.isArray(obj.tables?.[tabelle.table]) ? obj.tables[tabelle.table] : [];
    counts[tabelle.table] = rows.length;
    totalIncoming += rows.length;
    if (rows.length > 0 && von && bis) {
      const [lo, hi] = rangeBounds(tabelle.kind, von, bis);
      const ex = db
        .prepare(`SELECT COUNT(*) c FROM ${tabelle.table} WHERE ${tabelle.timeCol} >= ? AND ${tabelle.timeCol} <= ?`)
        .get(lo, hi) as { c: number };
      existing[tabelle.table] = ex.c;
      totalExisting += ex.c;
    } else {
      existing[tabelle.table] = 0;
    }
  }

  return { version: Number(obj.version ?? 0), von, bis, counts, existing, totalIncoming, totalExisting };
}

// Importiert die Daten. mode "overwrite" ersetzt vorhandene Datensätze im
// Zielbereich (erst löschen, dann einfügen); mode "skip" fügt nur hinzu und lässt
// vorhandene Datensätze unangetastet (ON CONFLICT DO NOTHING). Gibt die Anzahl
// tatsächlich geschriebener Zeilen je Tabelle zurück.
export function applyDataImport(obj: any, mode: "overwrite" | "skip"): Record<string, number> {
  if (!obj || obj.hemsDataExport !== true) {
    throw new Error("Keine gültige HEMS-Datenexport-Datei");
  }
  const von = String(obj.von ?? "");
  const bis = String(obj.bis ?? "");
  const written: Record<string, number> = {};

  const runAll = db.prepare("BEGIN");
  runAll.run();
  try {
    for (const tabelle of DATA_TABLES) {
      const rows: any[] = Array.isArray(obj.tables?.[tabelle.table]) ? obj.tables[tabelle.table] : [];
      if (rows.length === 0) {
        written[tabelle.table] = 0;
        continue;
      }
      if (mode === "overwrite" && von && bis) {
        const [lo, hi] = rangeBounds(tabelle.kind, von, bis);
        db.prepare(`DELETE FROM ${tabelle.table} WHERE ${tabelle.timeCol} >= ? AND ${tabelle.timeCol} <= ?`).run(
          lo,
          hi,
        );
      }
      // Tabellen mit fortlaufender Nummer: Die Nummer wird neu vergeben, sonst träfe sie auf
      // fremde Datensätze. Ob es den Datensatz schon gibt, entscheidet dann sein Inhalt.
      const nummeriert = tabelle.columns.includes("id");
      const cols = tabelle.columns.filter((c) => c !== "id");
      const platzhalter = cols.map(() => "?").join(", ");
      const skip = mode === "skip";
      const pruefe = nummeriert && skip;
      const stmt = db.prepare(
        `INSERT ${!skip && !nummeriert ? "OR REPLACE " : ""}INTO ${tabelle.table} (${cols.join(", ")}) ${
          pruefe
            ? `SELECT ${platzhalter} WHERE NOT EXISTS (SELECT 1 FROM ${tabelle.table} WHERE ${tabelle.conflict.map((c) => `${c} IS ?`).join(" AND ")})`
            : `VALUES (${platzhalter})${skip ? ` ON CONFLICT(${tabelle.conflict.join(", ")}) DO NOTHING` : ""}`
        }`,
      );

      let eingefuegt = 0;
      for (const row of rows) {
        const wert = (c: string) => row[c] ?? null;
        try {
          eingefuegt += Number(stmt.run(...cols.map(wert), ...(pruefe ? tabelle.conflict.map(wert) : [])).changes ?? 0);
        } catch {
          /* einzelne Zeile überspringen */
        }
      }

      written[tabelle.table] = eingefuegt;
    }

    db.prepare("COMMIT").run();
  } catch (e) {
    try {
      db.prepare("ROLLBACK").run();
    } catch {
      /* ignore */
    }

    throw e;
  }

  return written;
}

// ---------------------------------------------------------------------------
// Kalender-Übersicht + gezieltes Löschen von Tagen/Zeiträumen
// ---------------------------------------------------------------------------

// Soll-Anzahl der Viertelstunden-Slots eines Tages unter Berücksichtigung der
// mitteleuropäischen Sommerzeit-Umstellung (Europe/Berlin):
//   - normaler Tag: 96
//   - Frühjahrsumstellung (letzter So im März): 92 (Stunde 02–03 fehlt)
//   - Herbstumstellung: auch 96. Die doppelte Stunde wird auf dieselben vier Zeitstempel addiert (db/viertelstunden.ts)
export function expectedSlotsForDay(dateStr: string): number {
  const [y, monat, tag] = dateStr.split("-").map(Number);
  // letzter Sonntag im Monat bestimmen
  const lastSunday = (year: number, month1: number): number => {
    const last = new Date(Date.UTC(year, month1, 0)).getUTCDate(); // letzter Tag
    const dow = new Date(Date.UTC(year, month1 - 1, last)).getUTCDay();
    return last - dow; // Tag des letzten Sonntags
  };

  if (monat === 3 && tag === lastSunday(y, 3)) return 92;
  return 96;
}

export interface DayInfo {
  date: string;
  vsSlots: number; // belegte Slots in viertelstunden
  vsExpected: number; // Soll-Slots (DST-korrekt)
  vsPercent: number; // 0..100
  hasOther: boolean; // gibt es Daten in anderen Datentabellen an diesem Tag?
}

// Liefert für ein Jahr je Tag mit Daten eine Info. Tage ganz ohne Daten sind
// NICHT enthalten (die UI stellt sie schlicht ausgegraut dar).
export function dataCalendar(year: number): DayInfo[] {
  const von = `${year}-01-01`;
  const bis = `${year}-12-31`;
  // Belegte Slots der Haupttabelle je Tag
  const vsRows = db
    .prepare("SELECT date(ts, '-15 minutes') d, COUNT(*) c FROM viertelstunden WHERE ts >= ? AND ts <= ? GROUP BY d")
    .all(...rangeBounds("vs", von, bis)) as Array<{ d: string; c: number }>;
  const vsMap = new Map(vsRows.map((r) => [r.d, r.c]));

  // Tage, an denen IRGENDEINE der übrigen ts-Datentabellen Werte hat
  const otherDays = new Set<string>();
  for (const tabelle of [
    "consumer_viertelstunden",
    "pv_viertelstunden",
    "sharing_viertelstunden",
    "wasser_viertelstunden",
    "wp_data",
    "warmwasser_data",
  ]) {
    const vs = tabelle.endsWith("_viertelstunden");
    const rows = db
      .prepare(
        `SELECT DISTINCT ${vs ? "date(ts, '-15 minutes')" : "substr(ts,1,10)"} d FROM ${tabelle} WHERE ts >= ? AND ts <= ?`,
      )
      .all(...rangeBounds(vs ? "vs" : "ts", von, bis)) as Array<{ d: string }>;

    for (const r of rows) otherDays.add(r.d);
  }

  // Tagesbasierte Tabellen (history, spotpreise) ebenfalls als „Daten vorhanden"
  for (const t of ["history", "spotpreise"]) {
    const rows = db.prepare(`SELECT DISTINCT date d FROM ${t} WHERE date >= ? AND date <= ?`).all(von, bis) as Array<{
      d: string;
    }>;
    for (const r of rows) otherDays.add(r.d);
  }

  const allDays = new Set<string>([...vsMap.keys(), ...otherDays]);
  const out: DayInfo[] = [];
  for (const tag of allDays) {
    const slots = vsMap.get(tag) ?? 0;
    const expected = expectedSlotsForDay(tag);
    out.push({
      date: tag,
      vsSlots: slots,
      vsExpected: expected,
      vsPercent: expected > 0 ? Math.round((slots / expected) * 1000) / 10 : 0,
      hasOther: otherDays.has(tag),
    });
  }

  out.sort((a, b) => a.date.localeCompare(b.date));
  return out;
}

// Detaillierte Datenmengen eines einzelnen Tages (für das Overlay): je Datenart
// die Anzahl Datensätze, für die Viertelstundentabellen zusätzlich der Prozent-
// Anteil belegter Slots.
export function dayDetail(dateStr: string): {
  date: string;
  expected: number;
  parts: Array<{ table: string; label: string; count: number; percent: number | null }>;
} {
  const expected = expectedSlotsForDay(dateStr);
  const parts: Array<{ table: string; label: string; count: number; percent: number | null }> = [];
  for (const tabelle of DATA_TABLES) {
    let count = 0;
    if (tabelle.kind !== "date") {
      const r = db
        .prepare(`SELECT COUNT(*) c FROM ${tabelle.table} WHERE ${tabelle.timeCol} >= ? AND ${tabelle.timeCol} <= ?`)
        .get(...rangeBounds(tabelle.kind, dateStr, dateStr)) as { c: number };
      count = r.c;
    } else {
      // Tages-basierte Tabellen: die Zeitspalte (z.B. "date" oder "tag") enthält
      // YYYY-MM-DD. Der Spaltenname variiert je Tabelle -> dt.timeCol nutzen.
      const r = db.prepare(`SELECT COUNT(*) c FROM ${tabelle.table} WHERE ${tabelle.timeCol} = ?`).get(dateStr) as {
        c: number;
      };
      count = r.c;
    }

    // Prozent nur für die Slot-basierten VS-Tabellen mit genau einem Wert je Slot
    // (viertelstunden, wasser_viertelstunden). Bei Tabellen mit mehreren Reihen je
    // Slot (consumer/pv/sharing je Quelle, wp_data je Label) ist ein Prozentsatz
    // nicht eindeutig -> null.
    const slotBased = tabelle.table === "viertelstunden" || tabelle.table === "wasser_viertelstunden";
    parts.push({
      table: tabelle.table,
      label: DATA_TABLE_LABELS[tabelle.table] ?? tabelle.table,
      count,
      percent: slotBased && expected > 0 ? Math.round((count / expected) * 1000) / 10 : null,
    });
  }

  return { date: dateStr, expected, parts };
}

// Löscht alle Messdaten im Tagesbereich [vonDate, bisDate] (inklusive) aus allen
// Datentabellen. Gibt die Anzahl gelöschter Zeilen je Tabelle zurück.
// Tabellen, die beim Löschen von Tagen/Zeiträumen NICHT entfernt werden.
// Börsenstrompreise sind externe Marktdaten, die sich nicht wiederbeschaffen
// lassen – sie bleiben immer erhalten, auch wenn alle eigenen Messdaten des Tages
// gelöscht werden. Abgelesene Zähler und Rechnungen für Brennstoffe ebenso.
const DELETE_PROTECTED = new Set(["spotpreise", "brennstoff_ablesung", "brennstoff_lieferung"]);

// Protokoll-Tabellen (Log-/Regelmeldungen). Sie gehören nicht zu den Messdaten
// (DATA_TABLES), werden bei einer Zeitraum-Löschung aber mit entfernt, damit auch
// die zugehörigen Log- und Regelprotokoll-Einträge desselben Zeitraums
// verschwinden. Beide haben eine ISO-Zeitspalte "ts".
const LOG_TABLES: Array<{ table: string; timeCol: string; label: string }> = [
  { table: "logs", timeCol: "ts", label: "Log-Meldungen" },
  { table: "rule_log", timeCol: "ts", label: "Regel-Protokoll" },
  { table: "access_log", timeCol: "ts", label: "Zugangskontrolle-Protokoll" },
  { table: "push_log", timeCol: "ts", label: "Push-Nachrichten" },
];

// Löscht alle Messdaten im Tagesbereich [vonDate, bisDate] (inklusive) aus allen
// Datentabellen – AUSSER den geschützten (Börsenstrompreise bleiben erhalten).
// Zusätzlich werden die Protokoll-Tabellen (Logs, Regel-Protokoll) im selben
// Zeitraum gelöscht. Gibt die Anzahl gelöschter Zeilen je Tabelle zurück.
export function deleteDataRange(vonDate: string, bisDate: string): Record<string, number> {
  const deleted: Record<string, number> = {};
  const hiTs = bisDate + "T23:59:59.999";
  db.prepare("BEGIN").run();
  try {
    for (const tabelle of DATA_TABLES) {
      if (DELETE_PROTECTED.has(tabelle.table)) continue; // z. B. spotpreise erhalten
      const [untergrenze, obergrenze] = rangeBounds(tabelle.kind, vonDate, bisDate);
      const before = (
        db
          .prepare(`SELECT COUNT(*) c FROM ${tabelle.table} WHERE ${tabelle.timeCol} >= ? AND ${tabelle.timeCol} <= ?`)
          .get(untergrenze, obergrenze) as { c: number }
      ).c;

      db.prepare(`DELETE FROM ${tabelle.table} WHERE ${tabelle.timeCol} >= ? AND ${tabelle.timeCol} <= ?`).run(
        untergrenze,
        obergrenze,
      );
      deleted[tabelle.table] = before;
    }

    // Protokoll-Tabellen im selben Zeitraum (ts als ISO-Zeitstempel).
    for (const lt of LOG_TABLES) {
      const before = (
        db
          .prepare(`SELECT COUNT(*) c FROM ${lt.table} WHERE ${lt.timeCol} >= ? AND ${lt.timeCol} <= ?`)
          .get(vonDate, hiTs) as { c: number }
      ).c;

      db.prepare(`DELETE FROM ${lt.table} WHERE ${lt.timeCol} >= ? AND ${lt.timeCol} <= ?`).run(vonDate, hiTs);
      deleted[lt.table] = before;
    }

    db.prepare("COMMIT").run();
  } catch (e) {
    try {
      db.prepare("ROLLBACK").run();
    } catch {
      /* ignore */
    }

    throw e;
  }

  return deleted;
}

// ---------------------------------------------------------------------------
// Direkte SQL-Ausführung (Abfragen und Eingriffe) für die Datenverwaltung
// ---------------------------------------------------------------------------

export interface SqlResult {
  kind: "rows" | "changes";
  columns?: string[];
  rows?: unknown[];
  rowCount?: number; // bei SELECT: Anzahl Zeilen
  changes?: number; // bei INSERT/UPDATE/DELETE: betroffene Zeilen
  truncated?: boolean; // bei SELECT: wurde die Ausgabe gekürzt?
}

const SQL_ROW_LIMIT = 5000; // Schutz gegen riesige Ergebnismengen in der UI

// Verändert die Anweisung die Datenbank? Texte und Kommentare zählen nicht mit.
// Im Zweifel "ja": dann fragt die Oberfläche nach, bevor etwas ausgeführt wird.
export function sqlSchreibt(sql: string): boolean {
  const abfrage = (sql ?? "")
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/"(?:[^"]|"")*"/g, '""')
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .trim();

  if (/^(select|explain|values)\b/i.test(abfrage)) return false;
  if (/^with\b/i.test(abfrage)) return /\b(insert|update|delete|replace)\b/i.test(abfrage);
  if (/^pragma\b/i.test(abfrage)) {
    return !/^pragma\s+(\w+\.)?(table_x?info|table_list|index_x?info|index_list|foreign_key_list|database_list|integrity_check|quick_check|compile_options)\b[^=]*$/i.test(
      abfrage,
    );
  }

  return true;
}

// Führt EINE SQL-Anweisung aus. SELECT/PRAGMA/EXPLAIN liefern Zeilen; alle
// übrigen (INSERT/UPDATE/DELETE/…) liefern die Anzahl betroffener Zeilen.
// Bewusst mächtig: direkte Eingriffe in die Datenbank sind ausdrücklich gewollt.
export function runSql(sql: string): SqlResult {
  const trimmed = (sql ?? "").trim().replace(/;+\s*$/, "");
  if (!trimmed) throw new Error("Leere Anweisung");
  // Mehrere Anweisungen unterbinden (ein Statement pro Aufruf), damit Ergebnis
  // und Fehlerbehandlung eindeutig bleiben.
  // (Semikolons in String-Literalen sind selten; für dieses Wartungswerkzeug
  // akzeptabel. Wir prüfen nur auf ein Semikolon mitten im Text.)
  if (/;\s*\S/.test(trimmed)) {
    throw new Error("Bitte nur EINE Anweisung pro Ausführung (kein Semikolon in der Mitte).");
  }
  const isRead = !sqlSchreibt(trimmed);
  if (isRead) {
    const stmt = db.prepare(trimmed);
    const all = stmt.all() as any[];
    const truncated = all.length > SQL_ROW_LIMIT;
    const rows = truncated ? all.slice(0, SQL_ROW_LIMIT) : all;
    const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
    return { kind: "rows", columns, rows, rowCount: all.length, truncated };
  }

  const info = db.prepare(trimmed).run();
  return { kind: "changes", changes: Number(info.changes ?? 0) };
}

// Liefert das Datenbankschema (Tabellen + Spalten) für die Hilfestellung.
export function sqlSchema(): Array<{ table: string; columns: Array<{ name: string; type: string }> }> {
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as Array<{ name: string }>;
  return tables.map((t) => ({
    table: t.name,
    columns: (db.prepare(`PRAGMA table_info(${t.name})`).all() as any[]).map((c) => ({
      name: c.name,
      type: c.type || "",
    })),
  }));
}
