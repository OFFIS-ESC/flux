// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Viertelstundenwerte von Haus, Geräten, PV und Energy Sharing.

import type { ViertelstundeEntry } from "../types.js";
import { db } from "./verbindung.js";

// Wenn im Herbst die Stunde ab 2 Uhr doppelt vorkommt, haben je zwei Viertelstunden
// denselben Zeitstempel. Mit zugabe = true wird die zweite zur ersten addiert, sonst ginge
// die Energie der ersten verloren.
function mitZugabe(sql: string, tabelle: string) {
  const plus = sql.replace(/(\w+)(\s*=\s*)excluded\.\1/g, `$1$2${tabelle}.$1 + excluded.$1`);
  const a = db.prepare(sql);
  const b = db.prepare(plus);
  return { run: (zugabe: boolean, ...w: Array<string | number>) => (zugabe ? b : a).run(...w) };
}

// --- Viertelstunden-Energiewerte ---
const upsertViertelstundeStmt = mitZugabe(
  `INSERT INTO viertelstunden (ts, eingespeist, bezogen, verbrauch, eingespeistPv, eingespeistBatt, verbrauchPv, verbrauchSpeicher, eingespeist42cPv, eingespeist42cBatt)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
   ON CONFLICT(ts) DO UPDATE SET
     eingespeist         = excluded.eingespeist,
     bezogen             = excluded.bezogen,
     verbrauch           = excluded.verbrauch,
     eingespeistPv       = excluded.eingespeistPv,
     eingespeistBatt     = excluded.eingespeistBatt,
     verbrauchPv         = excluded.verbrauchPv,
     verbrauchSpeicher   = excluded.verbrauchSpeicher,
     eingespeist42cPv    = excluded.eingespeist42cPv,
     eingespeist42cBatt  = excluded.eingespeist42cBatt`,
  "viertelstunden",
);

// Energie einer Viertelstunde (kWh) speichern. Zu `zugabe` siehe mitZugabe oben.
export function saveViertelstunde(viertelstunde: ViertelstundeEntry, zugabe = false): void {
  upsertViertelstundeStmt.run(
    zugabe,
    viertelstunde.ts,
    viertelstunde.eingespeist,
    viertelstunde.bezogen,
    viertelstunde.verbrauch,
    viertelstunde.eingespeistPv ?? 0,
    viertelstunde.eingespeistBatt ?? 0,
    viertelstunde.verbrauchPv ?? 0,
    viertelstunde.verbrauchSpeicher ?? 0,
    viertelstunde.eingespeist42cPv ?? 0,
    viertelstunde.eingespeist42cBatt ?? 0,
  );
}

// Viertelstundenwerte in einem Zeitbereich [vonTs, bisTs] (lokale ISO-Strings).
const viertelstundenRangeStmt = db.prepare(
  `SELECT ts, eingespeist, bezogen, verbrauch, eingespeistPv, eingespeistBatt, verbrauchPv, verbrauchSpeicher,
     eingespeist42cPv, eingespeist42cBatt
   FROM viertelstunden WHERE ts >= ? AND ts <= ? ORDER BY ts ASC`,
);

// Tagessummen der wichtigsten VS-Energiefelder in einem Zeitfenster. Wird für
// die konsistente Anzeige des PV-Eigenverbrauchs auf der Übersicht genutzt (aus
// den bereits sauber aufgeteilten Viertelstundenwerten statt aus einer live
// kumulierten Bilanz mit Monoton-Klemme).
const viertelstundenSummenStmt = db.prepare(
  `SELECT
     COALESCE(SUM(eingespeist),0)    AS eingespeist,
     COALESCE(SUM(bezogen),0)        AS bezogen,
     COALESCE(SUM(verbrauch),0)      AS verbrauch,
     COALESCE(SUM(eingespeistPv),0)  AS eingespeistPv,
     COALESCE(SUM(verbrauchPv),0)    AS verbrauchPv,
     COALESCE(SUM(verbrauchSpeicher),0) AS verbrauchSpeicher
   FROM viertelstunden WHERE ts >= ? AND ts <= ?`,
);

// Summen in kWh, beide Grenzen eingeschlossen.
export function getViertelstundenSummen(
  vonTs: string,
  bisTs: string,
): {
  eingespeist: number;
  bezogen: number;
  verbrauch: number;
  eingespeistPv: number;
  verbrauchPv: number;
  verbrauchSpeicher: number;
} {
  return viertelstundenSummenStmt.get(vonTs, bisTs) as any;
}

// Tagesgrenzen für End-Zeitstempel-basierte Viertelstunden.
// Eine Viertelstunde wird unter ihrem ENDE gespeichert (z.B. 23:45–00:00 des
// Tages X endet "X+1 T00:00"). Ein Kalendertag X umfasst daher die Intervalle
// mit Ende von "X T00:15" (erstes Intervall 00:00–00:15) bis einschließlich
// "X+1 T00:00" (letztes Intervall 23:45–00:00). Beide Grenzen inklusiv.
export function dayBounds(date: string): { von: string; bis: string } {
  const [y, m, d] = date.split("-").map(Number);
  const next = new Date(y, m - 1, d + 1);
  const p = (n: number) => String(n).padStart(2, "0");
  const nextStr = `${next.getFullYear()}-${p(next.getMonth() + 1)}-${p(next.getDate())}`;
  return { von: `${date}T00:15`, bis: `${nextStr}T00:00` };
}

// Viertelstunden des Hauses, beide Grenzen eingeschlossen. Grenzen eines Tages liefert dayBounds.
export function getViertelstunden(vonTs: string, bisTs: string): ViertelstundeEntry[] {
  return viertelstundenRangeStmt.all(vonTs, bisTs) as unknown as ViertelstundeEntry[];
}

// Je Stunde: erreichte Autarkie (aus den Viertelstunden gemittelt, gewichtet mit dem
// Verbrauch) gegen den Bewölkungsgrad (aus den persistierten Wetterdaten). Für den
// Autarkie-vs-Bewölkung-Scatterplot. Nur Stunden mit Verbrauch UND Bewölkungswert.
// Je Stunde: erreichte Autarkie gegen die Globalstrahlung (W/m²). NUR Stunden mit
// tatsächlicher Einstrahlung (solar > 0) – Nachtstunden ohne PV-Ertrag fallen raus.
// cloudCover wird zusätzlich mitgegeben (für Fallback/Info). Für den Scatterplot und
// die Autarkie-Schätzung der Fahrplanoptimierung.
// Schwelle, ab der eine Stunde als "mit Autoladung" gilt (schließt Wallbox-Standby aus).
const LADE_SCHWELLE_KWH = 0.1;

// Autarkie (%) und Globalstrahlung (W/m²) je Stunde. `ladeConsumerIds` markiert Stunden, in denen das Auto lud.
export function getAutarkieStrahlung(
  vonTs: string,
  bisTs: string,
  ladeConsumerIds: string[] = [],
): Array<{
  ts: string;
  autarkie: number;
  solar: number;
  cloudCover: number | null;
  verbrauch: number;
  ladeKwh: number;
  geladen: boolean;
}> {
  const rows = db
    .prepare(
      `SELECT substr(ts,1,13) AS stunde,
            SUM(verbrauch) AS verbr,
            SUM(CASE WHEN verbrauch > 0 THEN (verbrauchPv + verbrauchSpeicher) ELSE 0 END) AS eigen
     FROM viertelstunden WHERE ts >= ? AND ts <= ?
     GROUP BY substr(ts,1,13)`,
    )
    .all(vonTs, bisTs) as any[];

  const wetter = new Map<string, { solar: number | null; cloud: number | null }>();
  for (const w of db
    .prepare("SELECT substr(ts,1,13) AS stunde, solar, cloudCover FROM wetter_stunde WHERE ts >= ? AND ts <= ?")
    .all(vonTs, bisTs) as any[]) {
    wetter.set(w.stunde, { solar: w.solar ?? null, cloud: w.cloudCover ?? null });
  }

  // Je Stunde die parallel geladene Auto-Energie (Summe über alle evcc-Ladepunkte).
  const lade = new Map<string, number>();
  if (ladeConsumerIds.length > 0) {
    const platzhalter = ladeConsumerIds.map(() => "?").join(",");
    for (const l of db
      .prepare(
        `SELECT substr(ts,1,13) AS stunde, SUM(verbrauch) AS kwh
       FROM consumer_viertelstunden WHERE consumer IN (${platzhalter}) AND ts >= ? AND ts <= ?
       GROUP BY substr(ts,1,13)`,
      )
      .all(...ladeConsumerIds, vonTs, bisTs) as any[]) {
      lade.set(l.stunde, l.kwh ?? 0);
    }
  }

  const out: Array<{
    ts: string;
    autarkie: number;
    solar: number;
    cloudCover: number | null;
    verbrauch: number;
    ladeKwh: number;
    geladen: boolean;
  }> = [];

  for (const zeile of rows) {
    const wetterwert = wetter.get(zeile.stunde);
    // Nur Stunden mit echter Einstrahlung (solar > 0) berücksichtigen.
    if (!wetterwert || wetterwert.solar == null || !(wetterwert.solar > 0) || !(zeile.verbr > 0)) continue;
    const ladeKwh = lade.get(zeile.stunde) ?? 0;
    out.push({
      ts: `${zeile.stunde}:00`,
      autarkie: 100 * (zeile.eigen / zeile.verbr),
      solar: wetterwert.solar,
      cloudCover: wetterwert.cloud,
      verbrauch: zeile.verbr,
      ladeKwh,
      geladen: ladeKwh > LADE_SCHWELLE_KWH,
    });
  }

  return out;
}

// --- Energy-Sharing: 15-Min-Bezüge externer §42c-Zähler ---
const upsertSharingStmt = mitZugabe(
  `INSERT INTO sharing_viertelstunden (ts, source, bezogen) VALUES (?, ?, ?)
   ON CONFLICT(ts, source) DO UPDATE SET bezogen = excluded.bezogen`,
  "sharing_viertelstunden",
);

// Netzbezug eines Abnehmers beim Energy Sharing (kWh).
export function saveSharingViertelstunde(ts: string, source: string, bezogen: number, zugabe = false): void {
  upsertSharingStmt.run(zugabe, ts, source, bezogen);
  if (bezogen > 0 && sharingQuellen && !sharingQuellen.liste.includes(source)) sharingQuellen = null;
}

// In wie vielen Stunden lud das Auto, unabhängig davon, ob die Sonne schien?
export function getLadestunden(vonTs: string, bisTs: string, ids: string[]): { stunden: number; kwh: number } {
  if (!ids.length) return { stunden: 0, kwh: 0 };
  const l = db
    .prepare(
      `SELECT SUM(verbrauch) AS kwh FROM consumer_viertelstunden WHERE consumer IN (${ids.map(() => "?").join(",")}) AND ts >= ? AND ts <= ? GROUP BY substr(ts,1,13)`,
    )
    .all(...ids, vonTs, bisTs) as Array<{ kwh: number }>;

  return { stunden: l.filter((x) => x.kwh > LADE_SCHWELLE_KWH).length, kwh: l.reduce((s, x) => s + x.kwh, 0) };
}

// Alle Sharing-Bezüge eines Zeitbereichs (für alle Quellen), aufsteigend.
const sharingRangeStmt = db.prepare(
  "SELECT ts, source, bezogen FROM sharing_viertelstunden WHERE ts >= ? AND ts <= ? ORDER BY ts ASC",
);

// Netzbezug aller Abnehmer je Viertelstunde.
export function getSharingViertelstunden(
  vonTs: string,
  bisTs: string,
): Array<{ ts: string; source: string; bezogen: number }> {
  return sharingRangeStmt.all(vonTs, bisTs) as unknown as Array<{
    ts: string;
    source: string;
    bezogen: number;
  }>;
}

// Alle Kalendertage (YYYY-MM-DD), für die Sharing-Viertelstundenwerte vorliegen.
// Grundlage für die Wirtschaftlichkeitsanalyse (nur Tage mit Sharing-Aktivität).
const sharingDatesStmt = db.prepare(
  "SELECT DISTINCT substr(ts, 1, 10) AS d FROM sharing_viertelstunden ORDER BY d ASC",
);

// Alle Tage mit Werten von Abnehmern.
export function getSharingDates(): string[] {
  return (sharingDatesStmt.all() as unknown as Array<{ d: string }>).map((r) => r.d);
}

// Alle §42c-Quellen, für die tatsächlich ein Bezug aufgezeichnet wurde –
// unabhängig davon, ob die Quelle derzeit aktiv ist.
const sharingQuellenStmt = db.prepare("SELECT DISTINCT source FROM sharing_viertelstunden WHERE bezogen > 0");
// Die Abfrage liest die ganze Tabelle, und Auswertungen über viele Tage brauchen sie je Tag.
let sharingQuellen: { liste: string[]; bis: number } | null = null;

// Alle Abnehmer, zu denen es Werte gibt. Gilt für kurze Zeit.
export function getSharingQuellen(): string[] {
  if (!sharingQuellen || Date.now() > sharingQuellen.bis) {
    sharingQuellen = {
      liste: (sharingQuellenStmt.all() as unknown as Array<{ source: string }>).map((r) => r.source),
      bis: Date.now() + 60_000,
    };
  }

  return [...sharingQuellen.liste];
}

// --- Verbraucher: 15-Min-Energieverbrauch je Gerät ---
const upsertConsumerVsStmt = mitZugabe(
  `INSERT INTO consumer_viertelstunden (ts, consumer, verbrauch) VALUES (?, ?, ?)
   ON CONFLICT(ts, consumer) DO UPDATE SET verbrauch = excluded.verbrauch`,
  "consumer_viertelstunden",
);

// Verbrauch eines Geräts (kWh). Einspeisung steht unter „<id>::feedin“.
export function saveConsumerViertelstunde(ts: string, consumer: string, verbrauch: number, zugabe = false): void {
  upsertConsumerVsStmt.run(zugabe, ts, consumer, verbrauch);
}

const consumerVsRangeStmt = db.prepare(
  "SELECT ts, verbrauch FROM consumer_viertelstunden WHERE consumer = ? AND ts >= ? AND ts <= ? ORDER BY ts ASC",
);

// Verbrauch eines Geräts je Viertelstunde.
export function getConsumerViertelstunden(
  consumer: string,
  vonTs: string,
  bisTs: string,
): Array<{ ts: string; verbrauch: number }> {
  return consumerVsRangeStmt.all(consumer, vonTs, bisTs) as unknown as Array<{
    ts: string;
    verbrauch: number;
  }>;
}

const consumerDaySumStmt = db.prepare(
  "SELECT consumer, SUM(verbrauch) AS kwh FROM consumer_viertelstunden WHERE ts >= ? AND ts <= ? GROUP BY consumer",
);

// Verbrauch aller Geräte in einem Zeitraum (kWh).
export function getConsumerDaySums(vonTs: string, bisTs: string): Record<string, number> {
  const rows = consumerDaySumStmt.all(vonTs, bisTs) as unknown as Array<{
    consumer: string;
    kwh: number;
  }>;
  const out: Record<string, number> = {};
  for (const r of rows) out[r.consumer] = r.kwh;
  return out;
}

// Tagessummen je Consumer über einen Zeitraum: consumer -> (Tag -> kWh).
// Analog zu getPvTagesSummen, aber für consumer_viertelstunden. Nützlich für
// die Speicher-Wirkungsgrad-Auswertung (Lade-/Entlademengen je Tag/Monat).
const consumerDayPerSourceStmt = db.prepare(
  `SELECT consumer, substr(ts,1,10) AS tag, SUM(verbrauch) AS kwh
   FROM consumer_viertelstunden WHERE ts >= ? AND ts <= ? GROUP BY consumer, substr(ts,1,10)`,
);

// Verbrauch aller Geräte je Tag (kWh).
export function getConsumerTagesSummen(
  vonTs: string,
  bisTs: string,
): Array<{ consumer: string; tag: string; kwh: number }> {
  return consumerDayPerSourceStmt.all(vonTs, bisTs) as unknown as Array<{ consumer: string; tag: string; kwh: number }>;
}

// Verbrauch EINES Consumers über einen Zeitraum, gruppiert nach Kalendertag
// (substr 1..10 = YYYY-MM-DD) bzw. Kalendermonat (substr 1..7 = YYYY-MM).
// Für die Gesamtverbrauchs-Ansicht je Gerät (Monat = Tagesbalken, Jahr =
// Monatsbalken). Liefert bucket-Schlüssel -> kWh.
export function getConsumerBuckets(
  consumer: string,
  vonTs: string,
  bisTs: string,
  einteilung: "tag" | "monat",
): Array<{ bucket: string; kwh: number }> {
  const len = einteilung === "monat" ? 7 : 10;
  const stmt = db.prepare(
    `SELECT substr(ts,1,${len}) AS bucket, SUM(verbrauch) AS kwh
     FROM consumer_viertelstunden WHERE consumer = ? AND ts >= ? AND ts <= ?
     GROUP BY substr(ts,1,${len}) ORDER BY bucket ASC`,
  );

  return stmt.all(consumer, vonTs, bisTs) as unknown as Array<{ bucket: string; kwh: number }>;
}

// --- PV-Ertrag pro Anlage (Viertelstunden) ---
const upsertPvVsStmt = mitZugabe(
  `INSERT INTO pv_viertelstunden (ts, source, ertrag) VALUES (?, ?, ?)
   ON CONFLICT(ts, source) DO UPDATE SET ertrag = excluded.ertrag`,
  "pv_viertelstunden",
);

// Ertrag einer PV-Anlage (kWh).
export function savePvViertelstunde(ts: string, source: string, ertrag: number, zugabe = false): void {
  upsertPvVsStmt.run(zugabe, ts, source, ertrag);
}

const pvVsRangeStmt = db.prepare(
  "SELECT ts, ertrag FROM pv_viertelstunden WHERE source = ? AND ts >= ? AND ts <= ? ORDER BY ts ASC",
);

// Ertrag einer PV-Anlage je Viertelstunde.
export function getPvViertelstunden(
  source: string,
  vonTs: string,
  bisTs: string,
): Array<{ ts: string; ertrag: number }> {
  return pvVsRangeStmt.all(source, vonTs, bisTs) as unknown as Array<{ ts: string; ertrag: number }>;
}

// Tagessummen je PV-Anlage über einen Zeitraum: source -> (YYYY-MM-DD -> kWh).
const pvDayPerSourceStmt = db.prepare(
  `SELECT source, substr(ts,1,10) AS tag, SUM(ertrag) AS kwh
   FROM pv_viertelstunden WHERE ts >= ? AND ts <= ? GROUP BY source, substr(ts,1,10)`,
);

// Ertrag aller PV-Anlagen je Tag (kWh).
export function getPvTagesSummen(vonTs: string, bisTs: string): Array<{ source: string; tag: string; kwh: number }> {
  return pvDayPerSourceStmt.all(vonTs, bisTs) as unknown as Array<{ source: string; tag: string; kwh: number }>;
}

// Alle Consumer-Viertelstunden im Zeitraum (für PV-Abdeckungsrechnung).
const consumerVsAlleStmt = db.prepare(
  "SELECT ts, consumer, verbrauch FROM consumer_viertelstunden WHERE ts >= ? AND ts <= ? ORDER BY ts ASC",
);

// Verbrauch aller Geräte je Viertelstunde.
export function getConsumerViertelstundenAlle(
  vonTs: string,
  bisTs: string,
): Array<{ ts: string; consumer: string; verbrauch: number }> {
  return consumerVsAlleStmt.all(vonTs, bisTs) as unknown as Array<{ ts: string; consumer: string; verbrauch: number }>;
}

// PV-Erzeugung ALLER Anlagen je Viertelstunde (summiert).
const pvVsAlleStmt = db.prepare(
  "SELECT ts, SUM(ertrag) AS kwh FROM pv_viertelstunden WHERE ts >= ? AND ts <= ? GROUP BY ts",
);

// Ertrag aller PV-Anlagen zusammen je Viertelstunde.
export function getPvViertelstundenAlle(vonTs: string, bisTs: string): Array<{ ts: string; kwh: number }> {
  return pvVsAlleStmt.all(vonTs, bisTs) as unknown as Array<{ ts: string; kwh: number }>;
}
