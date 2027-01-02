// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstellen für Verlauf, Viertelstunden, CO₂-Bilanz, Rückblick und Wasser.

import { Router } from "express";
import { getLetzteCo2Intensitaet, holeCo2Historie } from "../strom/co2.js";
import { computeTagesKosten } from "../strom/costs.js";
import * as db from "../db.js";
import { ladevorgaenge } from "../mobilitaet/ladevorgaenge.js";
import {
  computeCurrentViertelstunde,
  currentDayHistory,
  currentViertelstunde,
  deleteHistoryMonth,
  getSources,
  newDay,
  day as pollerDay,
  resetDrosselungen,
  resetDrosselungenForSource,
  resetHistory,
  saveEnergySettings,
} from "../poller.js";
import { berechneRueckblick } from "../auswertung/rueckblick.js";
import { aggregateWpKpi } from "../waerme/wpkpi.js";
import { computeWwKpi } from "../waerme/wwkpi.js";
import { isoToday } from "./gemeinsam.js";

export const router = Router();

// vollständige Listen für die Unterseiten
// Tagesbilanz eines Tages (oder aller Tage mit Viertelstundenwerten) aus den
// persistierten Viertelstundenwerten neu aufbauen. Nützlich, wenn ein Tageswechsel
// durch einen Neustart gestört wurde und die aggregierte Tagesbilanz (z. B.
// "Verbrauch aus PV") nicht zu den – korrekten – Viertelstundenwerten passt.
router.post("/api/history/rebuild", (req, res) => {
  const date = typeof req.body?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.body.date) ? req.body.date : null;
  if (date) {
    const ok = db.rebuildHistoryFromViertelstunden(date, true);
    return res.json({ ok, rebuilt: ok ? [date] : [] });
  }
  // Ohne Datum: alle Tage, für die Viertelstundenwerte existieren, neu aufbauen.
  const tage = db.getViertelstundenTage();
  const rebuilt: string[] = [];
  for (const t of tage) {
    if (db.rebuildHistoryFromViertelstunden(t, true)) rebuilt.push(t);
  }
  res.json({ ok: true, rebuilt });
});

router.get("/api/history/all", (_req, res) => {
  const einstellungen = db.loadSettings();
  const rows = db.getAllHistory().map((eintrag) => {
    // Kosten werden viertelstundengenau on-the-fly berechnet (nicht persistiert).
    // Für Tage ohne Viertelstundenwerte ergeben sich entsprechend 0-Beträge.
    const kosten = computeTagesKosten(eintrag.date, einstellungen);
    // CO₂-Emissionen des Tages (g) aus der aufgezeichneten CO₂-Bilanz.
    const co2G = db.getCo2Summe(eintrag.date).emissionenG;
    return {
      ...eintrag,
      co2G,
      kosten: kosten.saldo,
      bezugskosten: kosten.bezugskosten,
      einspeiseverguetung: kosten.einspeiseverguetung,
      sharingVerguetung: kosten.sharingVerguetung,
      einsparung: kosten.einsparung,
      kostenAufschluesselung: {
        arbeitskosten: kosten.arbeitskosten,
        einspeiseverguetung: kosten.einspeiseverguetung,
        sharingVerguetung: kosten.sharingVerguetung,
        grundgebuehrAnteil: kosten.grundgebuehrAnteil,
        sofortbonusAnteil: kosten.sofortbonusAnteil,
        neukundenbonusAnteil: kosten.neukundenbonusAnteil,
        messstelleAnteil: kosten.messstelleAnteil,
        modul1Anteil: kosten.modul1Anteil,
      },
    };
  });

  // Laufenden (heutigen) Tag mit den bisher aufgelaufenen Werten ergänzen, damit
  // die Monatsstatistik auch den aktuellen, noch nicht abgeschlossenen Tag zeigt.
  // Steht er bereits in der History (z.B. nach zwischenzeitlichem Abschluss),
  // wird der vorhandene Eintrag durch die aktuelleren Live-Werte ersetzt.
  const today = currentDayHistory();
  if (today) {
    const kosten = computeTagesKosten(today.date, einstellungen);
    const co2G = db.getCo2Summe(today.date).emissionenG;
    const liveRow = {
      ...today,
      co2G,
      kosten: kosten.saldo,
      bezugskosten: kosten.bezugskosten,
      einspeiseverguetung: kosten.einspeiseverguetung,
      sharingVerguetung: kosten.sharingVerguetung,
      einsparung: kosten.einsparung,
      kostenAufschluesselung: {
        arbeitskosten: kosten.arbeitskosten,
        einspeiseverguetung: kosten.einspeiseverguetung,
        sharingVerguetung: kosten.sharingVerguetung,
        grundgebuehrAnteil: kosten.grundgebuehrAnteil,
        sofortbonusAnteil: kosten.sofortbonusAnteil,
        neukundenbonusAnteil: kosten.neukundenbonusAnteil,
        messstelleAnteil: kosten.messstelleAnteil,
        modul1Anteil: kosten.modul1Anteil,
      },
    };

    const idx = rows.findIndex((r) => r.date === today.date);
    if (idx >= 0) {
      rows[idx] = liveRow;
    } else {
      rows.push(liveRow);
    }
  }

  res.json(rows);
});

// --- Aktionen (REST-Endpunkte für Reset/Verwaltung) ---
router.post("/api/newDay", (_req, res) => {
  newDay();
  res.json({ ok: true });
});

// Gesamte Energiekosten-Einstellungen speichern (Body = Settings-Teilobjekt)
router.post("/api/energySettings", (req, res) => {
  const body = req.body;
  if (body && typeof body === "object") {
    saveEnergySettings(body);
    res.json({ ok: true });
  } else {
    res.status(400).json({ ok: false, error: "Objekt erwartet" });
  }
});

// --- CO₂ (ENTSO-E): Token-Konfiguration + Bilanz ---
router.get("/api/co2/config", (_req, res) => {
  const token = getSources().find((s) => s.role === "entsoe" && s.enabled !== false)?.entsoeToken ?? "";
  const intens = getLetzteCo2Intensitaet();
  const uebersicht = db.getCo2Uebersicht();
  res.json({
    ok: true,
    tokenGesetzt: token !== "",
    aktuelleIntensitaet: intens?.gPerKwh ?? null,
    stand: intens?.ts ?? null,
    daten: uebersicht,
  });
});

router.post("/api/co2/config", (req, res) => {
  const token = typeof req.body?.token === "string" ? req.body.token.trim() : "";
  db.setSettingRaw("entsoeToken", token);
  res.json({ ok: true });
});

router.get("/api/co2/tag", (req, res) => {
  const tag =
    typeof req.query?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
      ? req.query.date
      : new Date().toISOString().slice(0, 10);
  res.json({ ok: true, slots: db.getCo2Tag(tag) });
});

router.get("/api/co2/bilanz", (req, res) => {
  const ebene = req.query?.ebene === "monat" ? "monat" : "jahr";
  const jahr = req.query?.jahr != null ? Number(req.query.jahr) : new Date().getFullYear();
  const monat = req.query?.monat != null ? Number(req.query.monat) : new Date().getMonth();
  const prefix = ebene === "jahr" ? String(jahr) : `${jahr}-${String(monat + 1).padStart(2, "0")}`;
  res.json({ ok: true, ...db.getCo2Summe(prefix) });
});

// Rückwirkendes Befüllen der CO₂-Bilanz aus ENTSO-E-Historie (wie Börsenpreise
// nachladbar). Holt die historische Netzintensität und verrechnet sie mit dem
// bereits gespeicherten Viertelstunden-Netzbezug.
router.post("/api/co2/backfill", async (req, res) => {
  const token = getSources().find((s) => s.role === "entsoe" && s.enabled !== false)?.entsoeToken ?? "";
  if (!token) return res.status(400).json({ ok: false, error: "Kein ENTSO-E-Token konfiguriert" });
  const tage = Math.max(1, Math.min(366, Number(req.body?.tage) || 30));
  const bis = new Date();
  const von = new Date(bis.getTime() - tage * 24 * 3600 * 1000);
  try {
    // ENTSO-E in Monatsscheiben abrufen (robuster als ein Riesen-Request).
    const werte = new Map<string, number>();
    let cursor = new Date(von);
    while (cursor < bis) {
      const scheibeBis = new Date(Math.min(bis.getTime(), cursor.getTime() + 30 * 24 * 3600 * 1000));
      const r = await holeCo2Historie({ token }, cursor, scheibeBis);
      if (r.ok && r.werte) for (const [k, v] of r.werte) werte.set(k, v);
      cursor = scheibeBis;
    }

    if (werte.size === 0) return res.json({ ok: false, error: "Keine Intensitätsdaten von ENTSO-E erhalten" });
    // Historischen Netzbezug je Viertelstunde holen und verrechnen.
    const zweistellig = (n: number) => String(n).padStart(2, "0");
    const isoTs = (d: Date) =>
      `${d.getFullYear()}-${zweistellig(d.getMonth() + 1)}-${zweistellig(d.getDate())}T${zweistellig(d.getHours())}:${zweistellig(d.getMinutes())}`;
    const vs = db.getViertelstunden(isoTs(von), isoTs(bis));
    let geschrieben = 0;
    for (const v of vs) {
      const stundenKey = v.ts.slice(0, 13); // YYYY-MM-DDTHH
      const intens = werte.get(stundenKey);
      if (intens == null) continue;
      const ts = v.ts.length === 16 ? `${v.ts}:00` : v.ts;
      const eigen = (v.verbrauchPv ?? 0) + (v.verbrauchSpeicher ?? 0);
      db.saveCo2(ts, intens, v.bezogen ?? 0, v.eingespeist ?? 0, eigen);
      geschrieben++;
    }

    res.json({ ok: true, intensitaetStunden: werte.size, geschriebeneViertelstunden: geschrieben });
  } catch (e: any) {
    res.status(500).json({ ok: false, error: e?.message ?? "Backfill fehlgeschlagen" });
  }
});

// --- Jahres-/Monatsrückblick ("Energie-Wrapped") ---
router.get("/api/rueckblick", async (req, res) => {
  const ebene = req.query?.ebene === "monat" ? "monat" : "jahr";
  const jahr = req.query?.jahr != null ? Number(req.query.jahr) : new Date().getFullYear();
  const monat = req.query?.monat != null ? Number(req.query.monat) : new Date().getMonth();
  // evcc-Sessions holen (falls eine evcc-Quelle existiert).
  let sessions: Array<{ created: string; chargedEnergy: number; solarPercentage?: number }> = [];
  const evccSrc = getSources().find((s) => s.role === "evcc");
  if (evccSrc) {
    const r = await ladevorgaenge(evccSrc);
    if (r.ok) sessions = r.sessions;
  }

  // evcc kennt oft Ladedaten aus der Zeit VOR FLUX. Für einen konsistenten
  // Rückblick (Auto darf den gemessenen Gesamtverbrauch nicht übersteigen) nur
  // Ladungen an Tagen zählen, für die FLUX überhaupt Verbrauchsdaten (history) hat.
  {
    const fluxTage = new Set(db.getAllHistory().map((h) => h.date));
    if (fluxTage.size > 0) {
      sessions = sessions.filter((s) => {
        const d = new Date(s.created);
        if (isNaN(d.getTime())) return false;
        const p = (n: number) => String(n).padStart(2, "0");
        return fluxTage.has(`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`);
      });
    }
  }

  // Verfügbare Jahre aus der Historie.
  const jahre = [...new Set(db.getAllHistory().map((h) => Number(h.date.slice(0, 4))))]
    .filter((y) => Number.isFinite(y))
    .sort((a, b) => b - a);
  // Laufenden Tag (bis jetzt) aus den Live-Tagessummen zusammensetzen, damit der
  // Rückblick den aktuellen Tag mit einschließt (wie die anderen Seiten).
  const datum = new Date();
  const zweistellig = (n: number) => String(n).padStart(2, "0");
  const heuteDatum = `${datum.getFullYear()}-${zweistellig(datum.getMonth() + 1)}-${zweistellig(datum.getDate())}`;
  const pvGesamtHeute = pollerDay.pvDay ?? 0;
  const eingespeistHeute = pollerDay.gridDayEingespeist ?? 0;
  const pvEigenHeute = Math.max(0, pvGesamtHeute - eingespeistHeute); // grob: Erzeugung minus Einspeisung
  const verbrauchHeute = pollerDay.hausverbrauchDayMonoton ?? 0;
  const netzHeute = pollerDay.gridDayBezug ?? 0;
  const eigenHeute = Math.max(0, verbrauchHeute - netzHeute);
  const heuteEintrag =
    verbrauchHeute > 0 || pvGesamtHeute > 0
      ? ({
          date: heuteDatum,
          verbrauch: verbrauchHeute,
          netzbezug: netzHeute,
          eingespeist: eingespeistHeute,
          // pvDirekt + speicher = Eigenverbrauch; Aufteilung grob (für die Summen genügt es).
          pvDirekt: eigenHeute,
          speicher: 0,
          autarkie: verbrauchHeute > 0 ? (eigenHeute / verbrauchHeute) * 100 : 0,
          eingespeist42cPv: pollerDay.pvTo42cEnergy ?? 0,
          eingespeist42cSpeicher: pollerDay.batteryTo42cEnergy ?? 0,
        } as any)
      : null;

  const kennzahlen = berechneRueckblick(ebene, jahr, monat, sessions, heuteEintrag);

  // --- Verbrauchsaufteilung in Haushalt / Wärmepumpe / Auto (mit Autarkie) ---
  try {
    // Zeitbereich als Tage.
    const von = ebene === "jahr" ? `${jahr}-01-01` : `${jahr}-${String(monat + 1).padStart(2, "0")}-01`;
    const bisD = ebene === "jahr" ? new Date(jahr, 11, 31) : new Date(jahr, monat + 1, 0);
    const bis = `${bisD.getFullYear()}-${String(bisD.getMonth() + 1).padStart(2, "0")}-${String(bisD.getDate()).padStart(2, "0")}`;

    // Wärmepumpe: exakt aus WP-KPI (energieKwh gesamt, pvKwh davon aus PV).
    const wp = aggregateWpKpi(von, bis);
    // Warmwasser-Aufteilung (WP-Anteil vs. Heizstab vs. Solar).
    const ww = computeWwKpi(von, bis);
    const wpKwh = wp.energieKwh ?? 0;
    const wpAutark = wpKwh > 0 ? Math.min(100, ((wp.pvKwh ?? 0) / wpKwh) * 100) : 0;

    // Auto: exakt aus evcc-Sessions (geladene kWh + gewichteter Sonnenanteil).
    let autoKwh = 0,
      autoSonne = 0;
    // Sessions sind bereits global auf FLUX-Tage gefiltert (siehe oben).
    for (const s of sessions) {
      const d = new Date(s.created);
      const passt = ebene === "jahr" ? d.getFullYear() === jahr : d.getFullYear() === jahr && d.getMonth() === monat;
      if (!passt) continue;
      autoKwh += s.chargedEnergy;
      autoSonne += s.chargedEnergy * ((s.solarPercentage ?? 0) / 100);
    }

    const autoAutark = autoKwh > 0 ? (autoSonne / autoKwh) * 100 : 0;

    // Einzelgrößen der Wärmepumpe (nach Betriebsmodus getrennt) und des Heizstabs.
    const wpHeizKwh = wp.energieHeizKwh ?? 0; // WP für Heizen
    const wpWwKwh = wp.energieWwKwh ?? 0; // WP für Warmwasser, nach Betriebsart getrennt
    const wpWwExtra = Math.max(0, ww.energieWpKwh - wpWwKwh); // Wärmepumpen nur für Warmwasser, eigener Zähler
    const heizstabWwKwh = ww.energieHeizstabKwh ?? 0; // Heizstab (eigener Zähler)
    const warmwasserKwh = wpWwKwh + wpWwExtra + heizstabWwKwh; // Warmwasser gesamt

    // PV-Deckung je WP-Betriebsart anteilig an der WP-Gesamt-PV-Deckung.
    const wpPv = wp.pvKwh ?? 0;
    const heizPv = wpKwh > 0 ? wpPv * (wpHeizKwh / wpKwh) : 0;
    const wpWwPv = wpKwh > 0 ? wpPv * (wpWwKwh / wpKwh) : 0;
    // Heizstab ohne eigene PV-Zuordnung: über die Gesamt-Autarkie genaehert.
    const gesamtAutarkie = kennzahlen.verbrauch > 0 ? kennzahlen.eigenverbrauch / kennzahlen.verbrauch : 0;
    const heizstabPv = (heizstabWwKwh + wpWwExtra) * gesamtAutarkie;
    const warmwasserPv = wpWwPv + heizstabPv;

    // Haushalt-Rest = Gesamt - Heizen - Warmwasser(inkl. Heizstab) - Auto.
    const haushaltKwh = Math.max(0, kennzahlen.verbrauch - wpHeizKwh - warmwasserKwh - autoKwh);
    const haushaltEigen = Math.max(0, kennzahlen.eigenverbrauch - heizPv - warmwasserPv - autoSonne);
    const aut = (eigen: number, kwh: number) => (kwh > 0 ? Math.min(100, (eigen / kwh) * 100) : 0);

    kennzahlen.bereiche = {
      heizen: { kwh: wpHeizKwh, autarkie: aut(heizPv, wpHeizKwh) },
      warmwasser: {
        kwh: warmwasserKwh,
        autarkie: aut(warmwasserPv, warmwasserKwh),
        wpKwh: wpWwKwh + wpWwExtra,
        heizstabKwh: heizstabWwKwh,
      },
      auto: { kwh: autoKwh, autarkie: autoAutark },
      haushalt: { kwh: haushaltKwh, autarkie: aut(haushaltEigen, haushaltKwh) },
    };
  } catch {
    /* Bereiche optional */
  }

  // Echte CO₂-Bilanz aus co2_log, falls für den Zeitraum aufgezeichnet.
  const prefix = ebene === "jahr" ? String(jahr) : `${jahr}-${String(monat + 1).padStart(2, "0")}`;
  const co2 = db.getCo2Summe(prefix);
  if (co2.punkte > 0) {
    // Beide Vermeidungen jetzt viertelstundengenau aus co2_log (Energie × echte
    // Netzintensität zum jeweiligen Zeitpunkt), nicht mehr über Durchschnitt:
    //   (1) Eigenverbrauch (PV-direkt + Speicher), (2) Einspeisung.
    // Fallback auf Ø-Intensität nur, falls für den Zeitraum noch kein viertel-
    // stündlicher Eigenverbrauch aufgezeichnet wurde (z. B. alter Backfill).
    const vermiedenEigenKg =
      co2.vermiedenEigenG > 0
        ? co2.vermiedenEigenG / 1000
        : (kennzahlen.eigenverbrauch * co2.schnittIntensitaet) / 1000;
    const vermiedenEinspeisungKg = co2.vermiedenEinspeisungG / 1000;
    kennzahlen.co2VermiedenKg = vermiedenEigenKg;
    kennzahlen.co2Geschaetzt = false;
    (kennzahlen as any).co2VermiedenEinspeisungKg = vermiedenEinspeisungKg;
    (kennzahlen as any).co2VermiedenGesamtKg = vermiedenEigenKg + vermiedenEinspeisungKg;
    (kennzahlen as any).co2NetzEmissionenKg = co2.emissionenG / 1000;
    (kennzahlen as any).co2SchnittIntensitaet = Math.round(co2.schnittIntensitaet);
  }

  res.json({ ok: true, jahre, kennzahlen });
});

// --- Wasserverbrauch ---
router.get("/api/wasser/stand", (_req, res) => {
  const r = db.getLetzterWasserStand();
  res.json(r ?? { ts: null, stand: null });
});

router.get("/api/wasser/tag", (req, res) => {
  const date =
    typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : isoToday();
  const { von, bis } = db.dayBounds(date);
  const values = new Array(96).fill(0);
  for (const r of db.getWasserViertelstunden(von, bis)) {
    const [h, m] = r.ts.slice(11).split(":").map(Number);
    let idx = Math.round((h * 60 + m) / 15) - 1;
    if (idx < 0) idx = 95;
    if (idx >= 0 && idx < 96) values[idx] = r.liter;
  }

  res.json({ date, values, summe: values.reduce((a, b) => a + b, 0) });
});

router.get("/api/wasser/monat", (req, res) => {
  const month =
    typeof req.query.month === "string" && /^\d{4}-\d{2}$/.test(req.query.month)
      ? req.query.month
      : isoToday().slice(0, 7);
  const von = `${month}-01T00:00`;
  const bis = `${month}-31T23:59`;
  const tage = db.getWasserTagesverbrauch(von, bis);
  // Zeitversionierte Wasserkosten: die zum Monatsersten gültige Periode.
  const einstellungen = db.effectiveSettings(`${month}-01`);
  const preisProM3 = (einstellungen.wasserFrischEuroM3 ?? 0) + (einstellungen.wasserAbwasserEuroM3 ?? 0);
  const daysInMonth = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
  const grundpreisProTag = (einstellungen.wasserGrundpreisMonat ?? 0) / daysInMonth;
  const rows = tage.map((tag) => {
    const kubikmeter = tag.liter / 1000;
    const verbrauchskosten = kubikmeter * preisProM3;
    return {
      tag: tag.tag,
      liter: tag.liter,
      kosten: verbrauchskosten + grundpreisProTag,
      verbrauchskosten,
      grundpreis: grundpreisProTag,
    };
  });

  res.json({
    month,
    rows,
    preisFrisch: einstellungen.wasserFrischEuroM3,
    preisAbwasser: einstellungen.wasserAbwasserEuroM3,
    grundpreisMonat: einstellungen.wasserGrundpreisMonat,
  });
});

// Viertelstunden-Energiewerte eines Tages (?date=YYYY-MM-DD, Default heute).
router.get("/api/viertelstunden", (req, res) => {
  const date =
    typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : isoToday();
  // Slots des Tages: erstes Intervall endet 00:15, letztes (23:45–00:00)
  // endet am Folgetag um 00:00.
  const { von, bis } = db.dayBounds(date);
  const rows = db.getViertelstunden(von, bis);
  // Laufende (noch nicht abgeschlossene) Viertelstunde ergänzen, falls der
  // angefragte Tag heute ist – so ist der angefangene Slot im Tagesverlauf
  // sichtbar (analog zu PV-Ertrag und Verbrauchern). Der Wert steht noch nicht
  // in der DB (wird erst beim VS-Wechsel geschrieben).
  if (date === isoToday()) {
    const cur = currentViertelstunde();
    if (cur) {
      // Falls durch Timing bereits ein Eintrag mit diesem Zeitstempel existiert,
      // nicht doppeln.
      if (!rows.some((r) => r.ts === cur.ts)) rows.push(cur);
    }
  }

  res.json(rows);
});

// Diagnose: zeigt, warum der laufende Viertelstunden-Slot ggf. (noch) nicht
// geliefert wird (Zwischenwerte + Grund).
router.get("/api/viertelstunden/debug", (_req, res) => {
  res.json(computeCurrentViertelstunde().debug);
});

router.post("/api/resetDrosselungen", (req, res) => {
  const source = req.query.source;
  if (typeof source === "string" && source) {
    resetDrosselungenForSource(source);
  } else {
    resetDrosselungen();
  }

  res.json({ ok: true });
});

router.post("/api/resetTagesstatistiken", (_req, res) => {
  resetHistory();
  res.json({ ok: true });
});

router.post("/api/deleteMonth", (req, res) => {
  const month = req.query.month ?? req.body?.month;
  if (typeof month === "string" && /^\d{4}-\d{2}$/.test(month)) {
    deleteHistoryMonth(month);
    res.json({ ok: true });
  } else {
    res.status(400).json({ ok: false, error: "month=YYYY-MM erwartet" });
  }
});
