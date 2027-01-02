// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstellen für PV-Anlagen, Prognose, Wetter und Ladeplaner.

import { meldungVon } from "../gemeinsam/fehlermeldung.js";
import { Router } from "express";
import { aussenLuft } from "../waerme/raeume.js";
import * as db from "../db.js";
import { ladeplaetze } from "../gemeinsam/ladeplaner/ladeort.js";
import {
  besuchteLadeorte,
  eigeneLadungen,
  ladeplanerConfigLesen,
  ladungenAusPlaner,
  loescheLadung,
  ohneLadeorte,
  speichereLadung,
  ladeplanerConfigSpeichern,
  loesePlan,
} from "../mobilitaet/ladeplaner.js";
import { hat, rechteVon } from "../nutzer/rechte.js";
import { getPvCurrentSlot, getSources } from "../poller.js";
import * as pvanlagen from "../strom/pvanlagen.js";
import { holeWetter } from "../auswertung/wetter.js";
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
  } catch (e) {
    res.status(502).json({ ok: false, error: meldungVon(e) });
  }
});

// Diagnose: rohe watts-Zeitstempel der ersten Anlage direkt von forecast.solar,
// plus wie der Server sie interpretiert (lokale Stunde). Zeigt, ob der Dienst in
// lokaler Zeit oder UTC liefert und ob die Zeitzone korrekt greift.
router.get("/api/pvanlagen/forecast/raw", async (_req, res) => {
  try {
    const roh = await pvanlagen.getForecastRaw();
    res.json({ ok: true, serverZeit: new Date().toString(), tzOffsetMin: new Date().getTimezoneOffset(), ...roh });
  } catch (e) {
    res.status(502).json({ ok: false, error: meldungVon(e) });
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
router.get("/api/ladeplaner/config", (req, res) => {
  const book = ladeplanerConfigLesen();
  res.json({ ok: true, book: hat(rechteVon(req), "standort") ? book : ohneLadeorte(book) });
});

router.post("/api/ladeplaner/config", (req, res) => {
  const book = req.body?.book;
  if (!book || typeof book !== "object") return res.status(400).json({ ok: false, error: "book fehlt" });
  try {
    ladeplanerConfigSpeichern(book);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ ok: false, error: meldungVon(e) });
  }
});

// Ladevorgänge unterwegs: aus dem Ladeplaner übernommen und von Hand eingetragen.
router.get("/api/ladeplaner/unterwegs", (req, res) => {
  const eigene = eigeneLadungen();
  res.json({
    ok: true,
    ladeplaner: ladungenAusPlaner(ladeplanerConfigLesen()),
    eigene: hat(rechteVon(req), "standort") ? eigene : ohneLadeorte(eigene),
  });
});

// Bewertete Ladeorte für die Karte. Braucht das Recht auf den Standort, siehe nutzer/rechte.ts.
router.get("/api/ladeplaner/orte", (_req, res) => {
  const besuche = besuchteLadeorte(ladeplanerConfigLesen(), eigeneLadungen());
  res.json({ ok: true, orte: ladeplaetze(besuche) });
});

router.post("/api/ladeplaner/unterwegs", (req, res) => {
  try {
    res.json({ ok: true, ladung: speichereLadung(req.body) });
  } catch (e) {
    res.status(400).json({ ok: false, error: meldungVon(e) });
  }
});

router.delete("/api/ladeplaner/unterwegs/:id", (req, res) => {
  loescheLadung(req.params.id);
  res.json({ ok: true });
});

router.post("/api/ladeplaner/solve", async (req, res) => {
  const st = req.body?.st;
  if (!st || typeof st !== "object") return res.status(400).json({ ok: false, error: "st fehlt" });
  try {
    const r = await loesePlan(st);
    res.json({ ok: true, r });
  } catch (e) {
    res.status(500).json({ ok: false, error: meldungVon(e) });
  }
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
  const a = aussenLuft();
  return { temp: a.temp, humidity: a.feuchte };
}

// Prüft, ob eine Wetter-Quelle (Rolle "weather") mit brauchbarer Konfiguration da ist.
export function hatWetterQuelle(): boolean {
  const ort = pvanlagen.getPvStandort();
  if (ort && Number.isFinite(ort.lat) && Number.isFinite(ort.lon)) return true; // dann holt FLUX das Wetter dafür
  const wq = getSources().find((s) => s.role === "weather" && s.enabled !== false);
  if (!wq) return false;
  return (
    !!(wq.wetterStationId && wq.wetterStationId.trim()) ||
    (Number.isFinite(wq.wetterLat) && Number.isFinite(wq.wetterLon))
  );
}

// Der Wetterdienst liefert Zeiten in UTC, gespeichert wird die Ortszeit.
const lokaleStunde = (ts: unknown) => {
  const d = new Date(String(ts));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:00`;
};

// Wetter am Standort des Hauses abrufen. Ohne Wetterquelle gilt der Standort der PV-Anlagen.
export async function holeWetterKonfiguriert(tage = 7, persistieren = true, rueckblickTage = 1): Promise<any> {
  const quelle = getSources().find((s) => s.role === "weather" && s.enabled !== false);
  let lat: number | undefined;
  let lon: number | undefined;
  let stationId: string | undefined;
  let label: string | undefined;
  if (quelle) {
    stationId = quelle.wetterStationId && quelle.wetterStationId.trim() ? quelle.wetterStationId.trim() : undefined;
    lat = Number.isFinite(quelle.wetterLat) ? quelle.wetterLat : undefined;
    lon = Number.isFinite(quelle.wetterLon) ? quelle.wetterLon : undefined;
    label = quelle.label;
  }

  if (stationId == null && (lat == null || lon == null)) {
    // Ohne eigene Wetterquelle gilt der Standort des Hauses.
    const standort = pvanlagen.getPvStandort();
    if (standort && Number.isFinite(standort.lat) && Number.isFinite(standort.lon)) {
      lat = standort.lat;
      lon = standort.lon;
      label = label ?? standort.label;
    }
  }

  if (stationId == null && (lat == null || lon == null)) {
    return { ok: false, error: "Für die Vorhersage fehlt noch der Standort", keineQuelle: true, stunden: [] };
  }
  const wetterVorhersage = await holeWetter(lat ?? 0, lon ?? 0, tage, stationId, rueckblickTage);
  if (
    wetterVorhersage.ok &&
    persistieren &&
    Array.isArray(wetterVorhersage.stunden) &&
    wetterVorhersage.stunden.length > 0
  ) {
    try {
      db.saveWetterStunden(
        wetterVorhersage.stunden.map((s) => ({
          ts: lokaleStunde(s.ts),
          temperature: s.temperature ?? null,
          cloudCover: s.cloudCover ?? null,
          solar: s.solar ?? null,
          humidity: s.humidity ?? null,
          sunshineMin: s.sunshine ?? null,
        })),
      );
    } catch {
      /* Persistierung optional */
    }
  }

  return { ...wetterVorhersage, standortLabel: label };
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
  const koerper = req.body ?? {};
  if (koerper.standort === null) {
    pvanlagen.setPvStandort(null);
    return res.json({ ok: true, standort: null });
  }
  const lat = Number(koerper.lat);
  const lon = Number(koerper.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return res.status(400).json({ ok: false, error: "Ungültige Koordinaten" });
  }
  const standort = { lat, lon, label: typeof koerper.label === "string" ? koerper.label : "" };
  pvanlagen.setPvStandort(standort);
  res.json({ ok: true, standort: standort });
});

router.get("/api/pvanlagen/prognose", (req, res) => {
  const date = String(req.query.date ?? "").trim() || new Date().toLocaleDateString("sv-SE");
  const prognose = pvanlagen.loadStoredPrognose(date);
  // Skalierte Rest-kWh nur für heute und nur wenn die Einstellung aktiv ist und
  // ein Faktor vorliegt. Sonst = unskaliert.
  let remainingKwhSkaliert = prognose.remainingKwh;
  let skalierungProzent = 0;
  const istHeute = date === isoToday();
  const aktiv = pvanlagen.getPrognoseSkalierungAktiv();
  if (istHeute && aktiv) {
    const sk = aktuelleSkalierung();
    if (sk.vorhanden) {
      remainingKwhSkaliert = prognose.remainingKwh * sk.faktor;
      skalierungProzent = sk.prozent;
    }
  }

  res.json({ ok: true, date, ...prognose, remainingKwhSkaliert, skalierungAktiv: aktiv, skalierungProzent });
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
    const prognose = pvanlagen.loadStoredPrognoseStand(date, stand);
    return res.json({
      ok: true,
      date,
      zeitpunkte,
      gewaehlt: stand,
      gesamtSlots: prognose.gesamtSlots,
      kwhTotal: prognose.kwhTotal,
      anlagen: prognose.anlagen,
    });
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
    .filter((s) => s.role === "pv" && (!!s.powerSourceId || (s.fields ?? []).some((f) => f.metric === "power")))
    .map((s) => ({ id: s.id, label: s.label }));
}

// PV-Ertrag je Anlage als Tagesverlauf (96 Viertelstunden-Slots).
router.get("/api/pv/day", (req, res) => {
  const date =
    typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : isoToday();
  const { von, bis } = db.dayBounds(date);
  const heute = date === isoToday();
  const anlagen = pvAnlagenMitLeistung();
  const series = anlagen.map((eintrag) => {
    const values = new Array(96).fill(0);
    for (const r of db.getPvViertelstunden(eintrag.id, von, bis)) {
      const [h, m] = r.ts.slice(11).split(":").map(Number);
      let idx = Math.round((h * 60 + m) / 15) - 1;
      if (idx < 0) idx = 95;
      if (idx >= 0 && idx < 96) values[idx] = r.ertrag;
    }

    if (heute) {
      const cur = getPvCurrentSlot(eintrag.id);
      if (cur.slotIndex >= 0 && cur.slotIndex < 96 && cur.kwh > 0) values[cur.slotIndex] = cur.kwh;
    }
    return { id: eintrag.id, label: eintrag.label, values, summe: values.reduce((a, b) => a + b, 0) };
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
  const [y, monat] = month.split("-").map(Number);
  const lastDay = new Date(y, monat, 0).getDate();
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
