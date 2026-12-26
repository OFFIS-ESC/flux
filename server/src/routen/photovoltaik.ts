// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstellen für PV-Anlagen, Prognose, Wetter und Ladeplaner.

import { Router } from "express";
import { getAllAirStates } from "../airsensor.js";
import { getAllHubSubDevices } from "../ccu.js";
import * as db from "../db.js";
import { eigeneLadungen, ladeplanerConfigLesen, ladungenAusPlaner, loescheLadung, speichereLadung, ladeplanerConfigSpeichern, loesePlan } from "../ladeplaner.js";
import { getPvCurrentSlot, getSources } from "../poller.js";
import * as pvanlagen from "../pvanlagen.js";
import { holeWetter } from "../wetter.js";
import { isoToday } from "./gemeinsam.js";

export const router = Router();

// --- PV-Anlagendaten + Ertragsprognose ---
router.get("/api/pvanlagen", (_req, res) => {
  res.json(pvanlagen.loadPvAnlagen());
});
router.post("/api/pvanlagen", (req, res) => {
  const anlagen = req.body?.anlagen;
  if (!Array.isArray(anlagen)) {
    return res.status(400).json({ ok: false, error: "anlagen-Array erwartet" });
  }
  pvanlagen.savePvAnlagen(anlagen);
  res.json({ ok: true });
});
// Ertragsprognose (heute/morgen) für alle Anlagen. Ruft forecast.solar ab
// (kann je nach Anzahl Strings einige Sekunden dauern).
router.get("/api/pvanlagen/forecast", async (_req, res) => {
  try {
    const fc = await pvanlagen.getForecast();
    res.json({ ok: true, ...fc });
  } catch (e: any) {
    res.status(502).json({ ok: false, error: e?.message ?? String(e) });
  }
});
// Diagnose: rohe watts-Zeitstempel der ersten Anlage direkt von forecast.solar,
// plus wie der Server sie interpretiert (lokale Stunde). Zeigt, ob der Dienst in
// lokaler Zeit oder UTC liefert und ob die Zeitzone korrekt greift.
router.get("/api/pvanlagen/forecast/raw", async (_req, res) => {
  try {
    const roh = await pvanlagen.getForecastRaw();
    res.json({ ok: true, serverZeit: new Date().toString(), tzOffsetMin: new Date().getTimezoneOffset(), ...roh });
  } catch (e: any) {
    res.status(502).json({ ok: false, error: e?.message ?? String(e) });
  }
});
// Gespeicherte (persistierte) Prognose für einen Tag – ohne neuen Abruf. Dient
// dem Tagesverlauf-Chart und der PV-Anlagenseite, damit die zuletzt abgerufene
// Prognose einen Seitenwechsel/Neustart übersteht.
// Reale PV-Slot-Summen (über alle Anlagen mit Leistung) für einen Tag.
function realPvSlots(date: string): number[] {
  const { von, bis } = db.dayBounds(date);
  const slots = new Array(96).fill(0);
  for (const g of pvAnlagenMitLeistung()) {
    for (const r of db.getPvViertelstunden(g.id, von, bis)) {
      const [h, m] = r.ts.slice(11).split(":").map(Number);
      let idx = Math.round((h * 60 + m) / 15) - 1;
      if (idx < 0) idx = 95;
      if (idx >= 0 && idx < 96) slots[idx] += r.ertrag;
    }
  }
  return slots;
}
// Aktuellen Skalierungsfaktor für heute berechnen (real vs. Prognose).
function aktuelleSkalierung(): { faktor: number; prozent: number; vorhanden: boolean } {
  const today = isoToday();
  const gestern = new Date(Date.parse(today + "T12:00:00") - 86400000).toLocaleDateString("sv-SE");
  const now = new Date();
  const nowSlot = Math.floor((now.getHours() * 60 + now.getMinutes()) / 15);
  const s = pvanlagen.computePrognoseSkalierung(today, gestern, realPvSlots(today), realPvSlots(gestern), nowSlot);
  return { faktor: s.faktor, prozent: s.prozent, vorhanden: s.vorhanden };
}

// ---- Ladeplaner (Mobilität): Schnelllade-Optimierung per HiGHS ----
// Loest den MILP serverseitig (nicht mehr im Browser eingebettet) und haelt
// die Szenario-Einstellungen in der settings-Tabelle vor.
router.get("/api/ladeplaner/config", (_req, res) => {
  res.json({ ok: true, book: ladeplanerConfigLesen() });
});
router.post("/api/ladeplaner/config", (req, res) => {
  const book = req.body?.book;
  if (!book || typeof book !== "object") return res.status(400).json({ ok: false, error: "book fehlt" });
  try { ladeplanerConfigSpeichern(book); res.json({ ok: true }); }
  catch (e: any) { res.status(500).json({ ok: false, error: e?.message ?? String(e) }); }
});
// Ladevorgänge unterwegs: aus dem Ladeplaner übernommen und von Hand eingetragen.
router.get("/api/ladeplaner/unterwegs", (_req, res) => {
  res.json({ ok: true, ladeplaner: ladungenAusPlaner(ladeplanerConfigLesen()), eigene: eigeneLadungen() });
});
router.post("/api/ladeplaner/unterwegs", (req, res) => {
  try { res.json({ ok: true, ladung: speichereLadung(req.body) }); } catch (e: any) { res.status(400).json({ ok: false, error: e?.message ?? String(e) }); }
});
router.delete("/api/ladeplaner/unterwegs/:id", (req, res) => { loescheLadung(req.params.id); res.json({ ok: true }); });
router.post("/api/ladeplaner/solve", async (req, res) => {
  const st = req.body?.st;
  if (!st || typeof st !== "object") return res.status(400).json({ ok: false, error: "st fehlt" });
  try { const r = await loesePlan(st); res.json({ ok: true, r }); }
  catch (e: any) { res.status(500).json({ ok: false, error: e?.message ?? String(e) }); }
});
router.get("/api/pvanlagen/standort", (_req, res) => {
  res.json({ ok: true, standort: pvanlagen.getPvStandort() });
});
// Löst die Wetter-Konfiguration auf: bevorzugt eine aktive Quelle der Rolle "weather"
// (Station-ID oder Koordinaten), sonst Fallback auf den PV-Standort. Ruft die
// Vorhersage ab und persistiert die Stundenwerte (neue Prognose überschreibt alte).
// Gemessene Außen-Ist-Werte (Luftsensor für Temperatur, Homematic/CCU für Feuchte),
// falls konfiguriert. Für HEUTE der aktuelle Momentanwert; für vergangene Tage liegt
// keine persistierte Sensor-Historie vor, daher null.
function getGemesseneTageswerte(tag: string): { temp: number | null; humidity: number | null } {
  const heute = isoToday();
  if (tag !== heute) return { temp: null, humidity: null };
  let temp: number | null = null, humidity: number | null = null;
  try {
    // Außentemperatur aus einem Luftsensor (airsensor), erster mit Temperaturwert.
    for (const a of getAllAirStates()) { if (typeof a.temperature === "number") { temp = a.temperature; break; } }
  } catch { /* ignore */ }
  try {
    // Außenfeuchte aus der CCU (Homematic): ein humidity-Gerät, dessen Name/Raum auf
    // "außen"/"outdoor" hindeutet.
    for (const dev of getAllHubSubDevices() as any[]) {
      if (dev.kind !== "humidity") continue;
      const name = `${dev.name ?? ""} ${dev.room ?? ""}`.toLowerCase();
      if (!/au(ss|ß)en|outdoor|garten|terrasse/.test(name)) continue;
      const w = typeof dev.wert === "number" ? dev.wert : null;
      if (w != null) { humidity = w; break; }
    }
  } catch { /* ignore */ }
  return { temp, humidity };
}

// Prüft, ob eine Wetter-Quelle (Rolle "weather") mit brauchbarer Konfiguration da ist.
export function hatWetterQuelle(): boolean {
  const wq = getSources().find((s) => s.role === "weather" && s.enabled !== false);
  if (!wq) return false;
  return !!(wq.wetterStationId && wq.wetterStationId.trim()) || (Number.isFinite(wq.wetterLat) && Number.isFinite(wq.wetterLon));
}
// Der Wetterdienst liefert Zeiten in UTC, gespeichert wird die Ortszeit.
const lokaleStunde = (ts: unknown) => { const d = new Date(String(ts)), p = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:00`; };
export async function holeWetterKonfiguriert(tage = 7, persistieren = true, nurWennQuelle = false, rueckblickTage = 1): Promise<any> {
  const wq = getSources().find((s) => s.role === "weather" && s.enabled !== false);
  let lat: number | undefined, lon: number | undefined, stationId: string | undefined, label: string | undefined;
  if (wq) {
    stationId = wq.wetterStationId && wq.wetterStationId.trim() ? wq.wetterStationId.trim() : undefined;
    lat = Number.isFinite(wq.wetterLat) ? wq.wetterLat : undefined;
    lon = Number.isFinite(wq.wetterLon) ? wq.wetterLon : undefined;
    label = wq.label;
  }
  const hatQuelle = stationId != null || (lat != null && lon != null);
  // nurWennQuelle (für den automatischen Scheduler): ohne echte Wetter-Quelle NICHT
  // auf den PV-Standort ausweichen, sondern gar nicht abrufen.
  if (nurWennQuelle && !hatQuelle) {
    return { ok: false, error: "Keine Wetter-Quelle konfiguriert", keineQuelle: true, stunden: [] };
  }
  if (stationId == null && (lat == null || lon == null)) {
    // Fallback: PV-Standort (nur für manuelle Abfragen/Abwärtskompatibilität).
    const standort = pvanlagen.getPvStandort();
    if (standort && Number.isFinite(standort.lat) && Number.isFinite(standort.lon)) {
      lat = standort.lat; lon = standort.lon; label = label ?? standort.label;
    }
  }
  if (stationId == null && (lat == null || lon == null)) {
    return { ok: false, error: "Keine Wetter-Quelle und kein Standort konfiguriert", stunden: [] };
  }
  const w = await holeWetter(lat ?? 0, lon ?? 0, tage, stationId, rueckblickTage);
  if (w.ok && persistieren && Array.isArray(w.stunden) && w.stunden.length > 0) {
    try {
      db.saveWetterStunden(w.stunden.map((s: any) => ({
        ts: lokaleStunde(s.ts),
        temperature: s.temperature ?? null, cloudCover: s.cloudCover ?? null, solar: s.solar ?? null,
        humidity: s.humidity ?? null, sunshineMin: s.sunshine ?? null,
      })));
    } catch { /* Persistierung optional */ }
  }
  return { ...w, standortLabel: label };
}

// Wettervorhersage (DWD via Bright Sky) für die konfigurierte Wetter-Quelle / den Standort.
router.get("/api/wetter", async (req, res) => {
  const tage = req.query?.tage != null ? Number(req.query.tage) : 7;
  res.json({ ...(await holeWetterKonfiguriert(tage)), hatWetterQuelle: hatWetterQuelle() });
});
// Persistierte Wetter-Stundenwerte eines Tages (für den Historisches-Wetter-Chart).
router.get("/api/wetter/tag", (req, res) => {
  const rx = /^\d{4}-\d{2}-\d{2}$/;
  const tag = typeof req.query.tag === "string" && rx.test(req.query.tag) ? req.query.tag : isoToday();
  const stunden = db.getWetterStunden(`${tag}T00:00`, `${tag}T23:59`);
  const kennzahlen = db.getWetterTagKennzahlen(tag);
  // Gemessene Ist-Werte (Luftsensor außen) falls konfiguriert.
  const mess = getGemesseneTageswerte(tag);
  res.json({ ok: true, tag, stunden, ...kennzahlen, gemessen: mess, hatWetterQuelle: hatWetterQuelle() });
});
router.post("/api/pvanlagen/standort", (req, res) => {
  const b = req.body ?? {};
  if (b.standort === null) { pvanlagen.setPvStandort(null); return res.json({ ok: true, standort: null }); }
  const lat = Number(b.lat), lon = Number(b.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return res.status(400).json({ ok: false, error: "Ungültige Koordinaten" });
  }
  const s = { lat, lon, label: typeof b.label === "string" ? b.label : "" };
  pvanlagen.setPvStandort(s);
  res.json({ ok: true, standort: s });
});
router.get("/api/pvanlagen/prognose", (req, res) => {
  const date = String(req.query.date ?? "").trim() || new Date().toLocaleDateString("sv-SE");
  const p = pvanlagen.loadStoredPrognose(date);
  // Skalierte Rest-kWh nur für heute und nur wenn die Einstellung aktiv ist und
  // ein Faktor vorliegt. Sonst = unskaliert.
  let remainingKwhSkaliert = p.remainingKwh;
  let skalierungProzent = 0;
  const istHeute = date === isoToday();
  const aktiv = pvanlagen.getPrognoseSkalierungAktiv();
  if (istHeute && aktiv) {
    const sk = aktuelleSkalierung();
    if (sk.vorhanden) { remainingKwhSkaliert = p.remainingKwh * sk.faktor; skalierungProzent = sk.prozent; }
  }
  res.json({ ok: true, date, ...p, remainingKwhSkaliert, skalierungAktiv: aktiv, skalierungProzent });
});
// Historie der Tagesprognosen (je Tag der letzte Abruf).
router.get("/api/pvanlagen/prognose/historie", (req, res) => {
  const limit = Math.min(365, Math.max(1, Number(req.query.limit) || 90));
  res.json({ ok: true, tage: pvanlagen.listStoredPrognosen(limit) });
});
// Prognose-Verlauf eines Tages fuer den Slider: Liste der Zeitpunkte, zu denen
// es eine (veraenderte) Prognose gab. Optional ein bestimmter Stand ("stand"),
// dann werden zusaetzlich die Gesamt-Slots dieses Standes geliefert. Ohne
// "stand" liefert es nur die Zeitpunkte (und den letzten Stand als Default).
router.get("/api/pvanlagen/prognose/verlauf", (req, res) => {
  const date = String(req.query.date ?? "").trim() || new Date().toLocaleDateString("sv-SE");
  const zeitpunkte = pvanlagen.listPrognoseZeitpunkte(date);
  const stand = String(req.query.stand ?? "").trim();
  if (stand) {
    const p = pvanlagen.loadStoredPrognoseStand(date, stand);
    return res.json({ ok: true, date, zeitpunkte, gewaehlt: stand, gesamtSlots: p.gesamtSlots, kwhTotal: p.kwhTotal, anlagen: p.anlagen });
  }
  res.json({ ok: true, date, zeitpunkte, slotMax: pvanlagen.maxSlotTagesverlauf(date) });
});
// Skalierungsfaktor "an reale Produktion anpassen" für heute.
router.get("/api/pvanlagen/prognose/skalierung", (_req, res) => {
  const today = isoToday();
  const gestern = new Date(Date.parse(today + "T12:00:00") - 86400000).toLocaleDateString("sv-SE");
  const now = new Date();
  const nowSlot = Math.floor((now.getHours() * 60 + now.getMinutes()) / 15);
  const s = pvanlagen.computePrognoseSkalierung(today, gestern, realPvSlots(today), realPvSlots(gestern), nowSlot);
  res.json({ ok: true, ...s, aktiv: pvanlagen.getPrognoseSkalierungAktiv() });
});
// Einstellung "Prognose an reale Produktion anpassen" lesen/schreiben.
router.get("/api/pvanlagen/prognose/skalierung/einstellung", (_req, res) => {
  res.json({ ok: true, aktiv: pvanlagen.getPrognoseSkalierungAktiv() });
});
router.post("/api/pvanlagen/prognose/skalierung/einstellung", (req, res) => {
  const aktiv = req.body?.aktiv;
  if (typeof aktiv !== "boolean") return res.status(400).json({ ok: false, error: "aktiv (boolean) erwartet" });
  pvanlagen.setPrognoseSkalierungAktiv(aktiv);
  res.json({ ok: true, aktiv });
});


function pvAnlagenMitLeistung(): Array<{ id: string; label: string }> {
  return getSources()
    .filter((s: any) => s.role === "pv" && (!!s.powerSourceId || (s.fields ?? []).some((f: any) => f.metric === "power")))
    .map((s) => ({ id: s.id, label: s.label }));
}

// PV-Ertrag je Anlage als Tagesverlauf (96 Viertelstunden-Slots).
router.get("/api/pv/day", (req, res) => {
  const date =
    typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
      ? req.query.date
      : isoToday();
  const { von, bis } = db.dayBounds(date);
  const heute = date === isoToday();
  const anlagen = pvAnlagenMitLeistung();
  const series = anlagen.map((g) => {
    const values = new Array(96).fill(0);
    for (const r of db.getPvViertelstunden(g.id, von, bis)) {
      const [h, m] = r.ts.slice(11).split(":").map(Number);
      let idx = Math.round((h * 60 + m) / 15) - 1;
      if (idx < 0) idx = 95;
      if (idx >= 0 && idx < 96) values[idx] = r.ertrag;
    }
    if (heute) {
      const cur = getPvCurrentSlot(g.id);
      if (cur.slotIndex >= 0 && cur.slotIndex < 96 && cur.kwh > 0) values[cur.slotIndex] = cur.kwh;
    }
    return { id: g.id, label: g.label, values, summe: values.reduce((a, b) => a + b, 0) };
  });
  res.json({ date, heute, series });
});

// PV-Ertrag je Anlage als Tagesbilanz über einen Monat (YYYY-MM).
router.get("/api/pv/month", (req, res) => {
  const month =
    typeof req.query.month === "string" && /^\d{4}-\d{2}$/.test(req.query.month)
      ? req.query.month
      : isoToday().slice(0, 7);
  const von = `${month}-01T00:00`;
  const [y, mo] = month.split("-").map(Number);
  const lastDay = new Date(y, mo, 0).getDate();
  const bis = `${month}-${String(lastDay).padStart(2, "0")}T23:59`;
  const anlagenInfo = pvAnlagenMitLeistung();
  // tag -> { source -> kWh }
  const perDay = new Map<string, Record<string, number>>();
  for (const r of db.getPvTagesSummen(von, bis)) {
    if (!perDay.has(r.tag)) perDay.set(r.tag, {});
    perDay.get(r.tag)![r.source] = r.kwh;
  }
  const rows = [...perDay.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([tag, perSource]) => ({
      tag,
      perSource,
      summe: Object.values(perSource).reduce((a, b) => a + b, 0),
    }));
  res.json({ month, anlagen: anlagenInfo, rows });
});
