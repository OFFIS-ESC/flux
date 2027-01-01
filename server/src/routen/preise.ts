// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstellen für Kosten, Tarife, Börsenpreise und Energy Sharing.

import { Router } from "express";
import { computeBoersenStatistik, computeJahresvergleich, verfuegbareJahre } from "../boersenstatistik.js";
import { computeSharingAnalysis, computeTagBezugVergleich, computeTagesKosten } from "../costs.js";
import * as db from "../db.js";
import { pickPeriode } from "../periods.js";
import { currentDayHistory, getSources, saveEnergySettings, setCosts } from "../poller.js";
import { computeSharingDay } from "../sharing.js";
import { is42cRole } from "../sources.js";
import { fetchSpotpreise, spotSourceUrl } from "../spotprices.js";
import { isoToday } from "./gemeinsam.js";

export const router = Router();

// Periodenweite Kostenaufstellung ("Stromabrechnung") für einen wählbaren
// Datumsbereich [von, bis]. Summiert die viertelstundengenauen Tageskosten und
// deren Bestandteile über alle Tage im Bereich. Da computeTagesKosten die
// anteiligen Fixkosten (Grundgebühr, Messstelle, Boni, §14a Modul 1) bereits je
// Tag liefert, ergibt die Summe über die Tage automatisch die korrekte
// Periodensumme (z.B. Grundgebühr × Monate über die Tagesanteile). Der heutige
// (laufende) Tag wird mit den bisher aufgelaufenen Werten berücksichtigt.
//
// Zusätzlich werden die Tage nach ihrer Stromtarif-Periode gruppiert. Erstreckt
// sich der Zeitraum über mehrere Perioden (Tarifwechsel), erscheint jede Periode
// separat mit eigener bezogener Energie, eigenem mittleren Arbeitspreis und
// eigenen Kostenbestandteilen. So bleibt bei einem Anbieter-/Tarifwechsel
// nachvollziehbar, welcher Preis wann galt.
router.get("/api/abrechnung", (req, res) => {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  const von = typeof req.query.von === "string" && re.test(req.query.von) ? req.query.von : null;
  const bis = typeof req.query.bis === "string" && re.test(req.query.bis) ? req.query.bis : null;
  if (!von || !bis || von > bis) {
    res.status(400).json({ error: "von/bis (YYYY-MM-DD) erforderlich, von <= bis" });
    return;
  }
  const s = db.loadSettings();
  const heute = currentDayHistory();
  const stPerioden = db.loadStromtarifPerioden();

  // Menge aller Tage mit Daten im Bereich: History-Tage + ggf. heutiger Tag.
  const tage = new Set<string>();
  for (const h of db.getAllHistory()) if (h.date >= von && h.date <= bis) tage.add(h.date);
  if (heute && heute.date >= von && heute.date <= bis) tage.add(heute.date);

  // Leerer, additiver Aggregator für einen Satz Kostenbestandteile.
  const leer = () => ({
    tage: 0,
    ersterTag: null as string | null,
    letzterTag: null as string | null,
    bezogenKwh: 0,
    eingespeistKwh: 0,
    arbeitskosten: 0,
    modul3Effekt: 0,
    modul3EffektHoch: 0,
    modul3EffektNiedrig: 0,
    modul3KwhHoch: 0,
    modul3KwhNiedrig: 0,
    modul3KwhStandard: 0,
    grundgebuehr: 0,
    messstelle: 0,
    sofortbonus: 0,
    neukundenbonus: 0,
    modul1: 0,
    einspeiseverguetung: 0,
    einspeiseverguetungAlt: 0,
    eingespeistKwhNegativ: 0,
    sharingVerguetung: 0,
    saldo: 0,
    einsparung: 0,
    einsparungPv: 0,
    einsparungSpeicher: 0,
    eigenKwhPv: 0,
    eigenKwhSpeicher: 0,
  });

  type Agg = ReturnType<typeof leer>;
  const addTag = (a: Agg, tk: ReturnType<typeof computeTagesKosten>, d: string) => {
    a.tage++;
    if (a.ersterTag === null || d < a.ersterTag) a.ersterTag = d;
    if (a.letzterTag === null || d > a.letzterTag) a.letzterTag = d;
    a.bezogenKwh += tk.bezogenKwh;
    a.eingespeistKwh += tk.eingespeistKwh;
    a.arbeitskosten += tk.arbeitskosten;
    a.modul3Effekt += tk.modul3Effekt;
    a.modul3EffektHoch += tk.modul3EffektHoch;
    a.modul3EffektNiedrig += tk.modul3EffektNiedrig;
    a.modul3KwhHoch += tk.modul3KwhHoch;
    a.modul3KwhNiedrig += tk.modul3KwhNiedrig;
    a.modul3KwhStandard += tk.modul3KwhStandard;
    a.grundgebuehr += tk.grundgebuehrAnteil;
    a.messstelle += tk.messstelleAnteil;
    a.sofortbonus += tk.sofortbonusAnteil;
    a.neukundenbonus += tk.neukundenbonusAnteil;
    a.modul1 += tk.modul1Anteil;
    a.einspeiseverguetung += tk.einspeiseverguetung;
    a.einspeiseverguetungAlt += tk.einspeiseverguetungAlt;
    a.eingespeistKwhNegativ += tk.eingespeistKwhNegativ;
    a.sharingVerguetung += tk.sharingVerguetung;
    a.saldo += tk.saldo;
    a.einsparung += tk.einsparung;
    a.einsparungPv += tk.einsparungPv;
    a.einsparungSpeicher += tk.einsparungSpeicher;
    a.eigenKwhPv += tk.eigenKwhPv;
    a.eigenKwhSpeicher += tk.eigenKwhSpeicher;
  };

  const gesamt = leer();
  // Gruppierung nach Stromtarif-Periode (Schlüssel = gueltigAb der Periode).
  const proPeriode = new Map<string, Agg>();
  const periodeInfo = new Map<string, { gueltigAb: string; anbieter: string; tarifMode: string; strompreis: number }>();

  const tageSortiert = [...tage].sort();
  for (const d of tageSortiert) {
    const tk = computeTagesKosten(d, s);
    addTag(gesamt, tk, d);
    // Zugehörige Stromtarif-Periode bestimmen.
    const p = pickPeriode(stPerioden, d);
    const key = p ? p.gueltigAb : "?";
    if (!proPeriode.has(key)) {
      proPeriode.set(key, leer());
      periodeInfo.set(key, {
        gueltigAb: p ? p.gueltigAb : "?",
        anbieter: p?.werte.anbieterName ?? "",
        tarifMode: p?.werte.tarifMode ?? "",
        strompreis: p?.werte.strompreis ?? 0,
      });
    }

    addTag(proPeriode.get(key)!, tk, d);
  }

  // Mittlerer Arbeitspreis (ct/kWh, brutto) = Arbeitskosten / bezogene kWh.
  const mittelCt = (a: Agg) => (a.bezogenKwh > 0 ? (a.arbeitskosten / a.bezogenKwh) * 100 : 0);
  // Mittlerer Einspeisepreis (ct/kWh) = Vergütung / eingespeiste kWh.
  const einspeiseMittelCt = (a: Agg) => (a.eingespeistKwh > 0 ? (a.einspeiseverguetung / a.eingespeistKwh) * 100 : 0);

  const perioden = [...proPeriode.keys()].sort().map((key) => {
    const a = proPeriode.get(key)!;
    const info = periodeInfo.get(key)!;
    return {
      ...info,
      ...a,
      arbeitspreisMittelCt: mittelCt(a),
      einspeiseMittelCt: einspeiseMittelCt(a),
    };
  });

  res.json({
    von,
    bis,
    tageMitDaten: gesamt.tage,
    ersterTag: gesamt.ersterTag,
    letzterTag: gesamt.letzterTag,
    // Gesamtsummen (flach, für die Hauptaufstellung):
    arbeitskosten: gesamt.arbeitskosten,
    bezogenKwh: gesamt.bezogenKwh,
    arbeitspreisMittelCt: mittelCt(gesamt),
    modul3Effekt: gesamt.modul3Effekt,
    modul3EffektHoch: gesamt.modul3EffektHoch,
    modul3EffektNiedrig: gesamt.modul3EffektNiedrig,
    modul3KwhHoch: gesamt.modul3KwhHoch,
    modul3KwhNiedrig: gesamt.modul3KwhNiedrig,
    modul3KwhStandard: gesamt.modul3KwhStandard,
    grundgebuehr: gesamt.grundgebuehr,
    messstelle: gesamt.messstelle,
    sofortbonus: gesamt.sofortbonus,
    neukundenbonus: gesamt.neukundenbonus,
    modul1: gesamt.modul1,
    einspeiseverguetung: gesamt.einspeiseverguetung,
    einspeiseverguetungAlt: gesamt.einspeiseverguetungAlt,
    eingespeistKwhNegativ: gesamt.eingespeistKwhNegativ,
    eegRegelung: s.eegRegelung,
    eingespeistKwh: gesamt.eingespeistKwh,
    einspeiseMittelCt: einspeiseMittelCt(gesamt),
    sharingVerguetung: gesamt.sharingVerguetung,
    saldo: gesamt.saldo,
    einsparung: gesamt.einsparung,
    einsparungPv: gesamt.einsparungPv,
    einsparungSpeicher: gesamt.einsparungSpeicher,
    eigenKwhPv: gesamt.eigenKwhPv,
    eigenKwhSpeicher: gesamt.eigenKwhSpeicher,
    // Aufsplittung nach Stromtarif-Periode (nur relevant, wenn > 1 Eintrag):
    perioden,
    mehrperiodig: perioden.length > 1,
  });
});

// Vergleich der reinen Tagesbezugskosten (ohne Einspeisevergütung) zwischen
// Fixtarif und dynamischem Tarif für einen wählbaren Zeitraum. Je Tag werden
// beide Preisvarianten auf denselben tatsächlichen Netzbezug angewandt, sodass
// sichtbar wird, welches Tarifmodell für den eigenen Lastgang günstiger gewesen
// wäre. Der heutige (laufende) Tag wird einbezogen, falls im Bereich.
router.get("/api/tarifvergleich", (req, res) => {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  const von = typeof req.query.von === "string" && re.test(req.query.von) ? req.query.von : null;
  const bis = typeof req.query.bis === "string" && re.test(req.query.bis) ? req.query.bis : null;
  if (!von || !bis || von > bis) {
    res.status(400).json({ error: "von/bis (YYYY-MM-DD) erforderlich, von <= bis" });
    return;
  }
  const s = db.loadSettings();
  const heute = currentDayHistory();
  const tage = new Set<string>();
  for (const h of db.getAllHistory()) if (h.date >= von && h.date <= bis) tage.add(h.date);
  if (heute && heute.date >= von && heute.date <= bis) tage.add(heute.date);

  // E-Auto-/Wallbox-Quellen (evcc) für die Lastverschiebungs-Potenzialanalyse.
  const evccIds = getSources()
    .filter((x) => x.role === "evcc")
    .map((x) => x.id);

  // Diagnose: ?diag=1 zeigt, welche evcc-Quellen erkannt wurden und wie viel
  // Ladeenergie je Quelle im Zeitraum gefunden wird (für LV-Fehlersuche).
  if (req.query?.diag != null) {
    const info = evccIds.map((id) => {
      const src = getSources().find((x) => x.id === id);
      let kwh = 0;
      for (const d of [...tage]) {
        const b = db.dayBounds(d);
        for (const c of db.getConsumerViertelstunden(id, b.von, b.bis)) kwh += c.verbrauch;
      }
      return { id, name: src?.label ?? id, ladeKwh: Math.round(kwh * 100) / 100 };
    });

    return res.json({ ok: true, evccGefunden: evccIds.length, quellen: info });
  }

  const tageSortiert = [...tage].sort();
  const rows = tageSortiert.map((d) => computeTagBezugVergleich(d, s, evccIds));
  const summe = rows.reduce(
    (a, r) => ({
      bezogenKwh: a.bezogenKwh + r.bezogenKwh,
      fix: a.fix + r.fix,
      fixM3: a.fixM3 + r.fixM3,
      fixM3Lv: a.fixM3Lv + r.fixM3Lv,
      dyn: a.dyn + r.dyn,
      dynM3: a.dynM3 + r.dynM3,
    }),
    { bezogenKwh: 0, fix: 0, fixM3: 0, fixM3Lv: 0, dyn: 0, dynM3: 0 },
  );

  res.json({
    von,
    bis,
    tageMitDaten: rows.length,
    rows,
    summe,
  });
});

// Wirtschaftlichkeitsanalyse Energy Sharing vs. klassische Einspeisung: je Tag
// mit Sharing-Aktivität den tatsächlichen Sharing-Erlös, den hypothetischen
// klassischen Einspeise-Erlös für dieselbe Energie und den Mehrerlös. Der
// heutige (laufende) Tag wird mit den bisher aufgelaufenen Werten ergänzt.
router.get("/api/sharing/analysis", (_req, res) => {
  const s = db.loadSettings();
  const dates = db.getSharingDates();
  const today = isoToday();
  if (!dates.includes(today)) dates.push(today);
  const rows = dates.map((d) => computeSharingAnalysis(d, s));
  res.json(rows);
});

// Börsenstrompreis-Statistik (v. a. negative Preise) – selbst berechnet aus den
// gespeicherten Spotpreisen.
router.get("/api/boerse/statistik", (req, res) => {
  const jahrParam = req.query.jahr ? Number(req.query.jahr) : undefined;
  const jahr = Number.isFinite(jahrParam) ? jahrParam : undefined;
  res.json({
    ...computeBoersenStatistik(jahr),
    verfuegbareJahre: verfuegbareJahre(),
    jahresvergleich: computeJahresvergleich(2020),
  });
});

router.post("/api/setCosts", (req, res) => {
  const costs = Number(req.query.costs);
  if (Number.isFinite(costs)) setCosts(costs);
  res.json({ ok: true });
});

// --- Zeitversionierte Kostenperioden ---
router.get("/api/perioden/stromtarif", (_req, res) => res.json(db.loadStromtarifPerioden()));
router.get("/api/perioden/modul1", (_req, res) => res.json(db.loadModul1Perioden()));
router.get("/api/perioden/modul3", (_req, res) => res.json(db.loadModul3Perioden()));
router.get("/api/perioden/wasser", (_req, res) => res.json(db.loadWasserPerioden()));

router.post("/api/perioden/stromtarif", (req, res) => {
  if (!Array.isArray(req.body?.perioden)) return res.status(400).json({ ok: false, error: "perioden-Array erwartet" });
  db.saveStromtarifPerioden(req.body.perioden);
  res.json({ ok: true });
});

router.post("/api/perioden/modul1", (req, res) => {
  if (!Array.isArray(req.body?.perioden)) return res.status(400).json({ ok: false, error: "perioden-Array erwartet" });
  db.saveModul1Perioden(req.body.perioden);
  res.json({ ok: true });
});

router.post("/api/perioden/modul3", (req, res) => {
  if (!Array.isArray(req.body?.perioden)) return res.status(400).json({ ok: false, error: "perioden-Array erwartet" });
  db.saveModul3Perioden(req.body.perioden);
  res.json({ ok: true });
});

router.post("/api/perioden/wasser", (req, res) => {
  if (!Array.isArray(req.body?.perioden)) return res.status(400).json({ ok: false, error: "perioden-Array erwartet" });
  db.saveWasserPerioden(req.body.perioden);
  res.json({ ok: true });
});

// Spotpreise eines Tages liefern. ?date=YYYY-MM-DD (Default: heute).
// Sind die Daten noch nicht gespeichert, wird einmalig versucht, sie zu holen.
router.get("/api/spotpreise", async (req, res) => {
  const date =
    typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : isoToday();
  let rec = db.getSpotpreise(date);
  if (!rec || rec.prices.length === 0) {
    rec = await fetchSpotpreise(date);
  }
  res.json({ ...(rec ?? { date, prices: [], fetched: "" }), sourceUrl: spotSourceUrl(date) });
});

// Liste der Tage, für die Preise vorliegen (z.B. zum Markieren im Kalender)
router.get("/api/spotpreise/dates", (_req, res) => res.json(db.getSpotpreisDates()));

// Spätestes verfügbares Börsenpreis-Datum (für die Folgetag-Navigation).
router.get("/api/spotpreise/latest", (_req, res) => res.json({ latest: db.getSpotpreisLatest() }));

// Energy-Sharing-Modus setzen (statisch/dynamisch).
router.post("/api/sharing/config", (req, res) => {
  const { mode } = req.body ?? {};
  if (mode === "statisch" || mode === "dynamisch") {
    saveEnergySettings({ sharingMode: mode });
  }
  res.json({ ok: true });
});

// Abnehmer lesen.
router.get("/api/abnehmer", (_req, res) => res.json(db.loadAbnehmer()));

// Abnehmer speichern (komplette Liste; Quoten werden auf Summe ≤ 100 gedeckelt).
router.post("/api/abnehmer", (req, res) => {
  const list = req.body?.abnehmer;
  if (Array.isArray(list)) {
    db.saveAbnehmer(list);
    res.json({ ok: true, abnehmer: db.loadAbnehmer(true) });
  } else {
    res.status(400).json({ ok: false, error: "abnehmer-Array erwartet" });
  }
});

// Energy-Sharing-Analyse eines Tages, basierend auf den Abnehmern.
router.get("/api/sharing", (req, res) => {
  const date =
    typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : isoToday();
  const s = db.loadSettings();
  // Auch deaktivierte Abnehmer mit aufgezeichneten Werten, damit vergangene Tage
  // vollständig bleiben. Die Oberfläche kennzeichnet sie als inaktiv.
  const abnehmer = db.loadAbnehmer(true);
  const slots = computeSharingDay(date, abnehmer, s.sharingMode);
  const abnehmerQuellen = new Set(abnehmer.map((a) => a.sourceId));
  // §42c-Quellen mit Rolle (für Anzeige in der Abnehmerliste).
  const quellen = getSources()
    .filter((src) => is42cRole(src.role) && abnehmerQuellen.has(src.id))
    .map((src) => ({
      id: src.id,
      label: src.label,
      enabled: src.enabled,
      role: src.role,
    }));

  res.json({ date, mode: s.sharingMode, abnehmer, quellen, slots });
});

// Erzwungener Neu-Download für einen Tag (überschreibt vorhandene Daten).
router.post("/api/spotpreise/reload", async (req, res) => {
  const date =
    typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : isoToday();
  const rec = await fetchSpotpreise(date);
  res.json(rec ?? { date, prices: [], fetched: "" });
});
