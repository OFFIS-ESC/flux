// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstellen für Brennstoffe und Wärmebilanz.
import { Router } from "express";
import {
  BRENNSTOFFE,
  bestandVerlauf,
  brennstoffZaehler,
  kwhJe,
  neuRechnen,
  plusTage,
  preisVerlauf,
  tagIso,
  tageZwischen,
  vertragAm,
  vorraete,
} from "../waerme/brennstoff.js";
import * as db from "../db.js";
import type { BrennstoffArt } from "../quellen/sources.js";
import { ueberWechsel } from "../strom/zaehler.js";
import { energiekosten, vergleichNeu, verlauf, waermebilanz } from "../waerme/waermebilanz.js";

export const router = Router();
const TAG = /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

const istTag = (v: unknown): v is string =>
  typeof v === "string" && TAG.test(v) && tagIso(new Date(`${v}T12:00:00`)) === v;

const zeitraum = (q: any): { von: string; bis: string } | null =>
  istTag(q.von) && istTag(q.bis) && q.von <= q.bis && tageZwischen(q.von, q.bis) <= 800
    ? { von: q.von, bis: q.bis }
    : null;

const geaendert = () => {
  neuRechnen();
  vergleichNeu();
};

const zahl = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(",", ".")) : NaN;
  return Number.isFinite(n) ? n : null;
};

router.get("/api/waerme/bilanz", (req, res) => {
  const zeitspanne = zeitraum(req.query);
  if (!zeitspanne) return res.status(400).json({ ok: false, error: "Zeitraum fehlt oder ist zu lang." });
  const zeilen = waermebilanz(zeitspanne.von, zeitspanne.bis);
  const raster = req.query.raster === "monat" ? "monat" : "tag";
  const temp = db.getTagesmittelTemperatur(zeitspanne.von, zeitspanne.bis);
  // Tagesverbrauch über der Außentemperatur. Aus Ablesungen verteilte Tage wären hier ein Zirkelschluss.
  const streu = zeilen
    .filter((x) => x.brennstoff)
    .map((x) => ({
      id: x.id,
      punkte:
        brennstoffZaehler().find((q) => q.id === x.id)?.messung === "hand"
          ? []
          : x.tage
              .filter((t) => temp.has(t.tag) && t.tag < tagIso(new Date()))
              .map((t) => ({ tag: t.tag, t: temp.get(t.tag)!, kwh: t.ein })),
    }));

  res.json({
    ok: true,
    ...zeitspanne,
    raster,
    zeilen: zeilen.map(({ tage: _t, ...x }) => x),
    verlauf: verlauf(zeilen, raster, zeitspanne.von, zeitspanne.bis),
    streu,
  });
});

router.get("/api/waerme/energiekosten", (req, res) => {
  const z = zeitraum(req.query);
  if (!z) return res.status(400).json({ ok: false, error: "Zeitraum fehlt oder ist zu lang." });
  res.json({ ok: true, ...energiekosten(z.von, z.bis) });
});

router.get("/api/brennstoff/tag", (req, res) => {
  const zaehler = brennstoffZaehler().find((x) => x.id === req.query.source);
  if (!zaehler || !istTag(req.query.date)) return res.status(400).json({ ok: false, error: "Zähler oder Tag fehlt." });
  const { von, bis } = db.dayBounds(req.query.date);
  const values = new Array(96).fill(0);
  if (["zaehler", "fuellstand", "leistung"].includes(zaehler.messung)) {
    for (const r of db.getBrennstoffVs(zaehler.id, von, bis)) {
      const [h, m] = r.ts.slice(11).split(":").map(Number);
      values[(Math.round((h * 60 + m) / 15) + 95) % 96] += r.menge;
    }
  }

  res.json({
    ok: true,
    einheit: zaehler.einheit,
    values,
    summe: values.reduce((a: number, x: number) => a + x, 0),
    kwhJe: kwhJe(zaehler, vertragAm(zaehler.art, req.query.date)),
  });
});

router.get("/api/brennstoff", (_req, res) => {
  const zaehlerliste = brennstoffZaehler();
  const alleVorraete = vorraete(zaehlerliste);
  const heute = tagIso(new Date());
  res.json({
    ok: true,
    arten: BRENNSTOFFE,
    zaehler: zaehlerliste.map((zaehler) => ({
      id: zaehler.id,
      label: zaehler.label,
      art: zaehler.art,
      einheit: zaehler.einheit,
      messung: zaehler.messung,
      geschaetzt: zaehler.geschaetzt,
      stand: db.getBrennstoffStand(zaehler.id),
      ablesungen:
        zaehler.messung === "hand"
          ? ((l) => {
              const f = BRENNSTOFFE[zaehler.art].vertrag
                ? new Map(ueberWechsel(zaehler.id, l).map((y) => [y.tag, y.stand]))
                : null;
              return l.map((y) => ({ ...y, laufend: f?.get(y.tag) ?? y.stand }));
            })(db.getAblesungen(zaehler.id))
          : [],
      kwhJe: kwhJe(zaehler, vertragAm(zaehler.art, heute)),
    })),
    lieferungen: db.getLieferungen(),
    vorrat: alleVorraete.map((x) => ({
      ...x,
      verlauf: bestandVerlauf(x, plusTage(heute, -364), zaehlerliste),
      preise: preisVerlauf(x.art, zaehlerliste),
    })),
  });
});

router.post("/api/brennstoff/ablesung", (req, res) => {
  const { source, tag } = req.body ?? {};
  const stand = zahl(req.body?.stand);
  const zaehler = brennstoffZaehler().find((x) => x.id === source && x.messung === "hand");
  if (!zaehler) {
    return res
      .status(400)
      .json({ ok: false, error: "Diesen Zähler gibt es nicht, oder er wird nicht von Hand abgelesen." });
  }

  if (!istTag(tag) || tag > tagIso(new Date())) {
    return res.status(400).json({ ok: false, error: "Gib ein Datum an, das nicht in der Zukunft liegt." });
  }
  if (stand == null || stand < 0) return res.status(400).json({ ok: false, error: "Gib den Stand als Zahl an." });
  if (BRENNSTOFFE[zaehler.art].vertrag) {
    const ablesungen = ueberWechsel(zaehler.id, [
      ...db.getAblesungen(zaehler.id).filter((x) => x.tag !== tag),
      { tag, stand },
    ]);
    const i = ablesungen.findIndex((x) => x.tag === tag);
    if (
      (i > 0 && ablesungen[i - 1].stand > ablesungen[i].stand) ||
      (ablesungen[i + 1] && ablesungen[i + 1].stand < ablesungen[i].stand)
    ) {
      return res.status(400).json({
        ok: false,
        error:
          "Der Stand passt nicht zu den Ablesungen davor und danach. Ein Zähler läuft nur vorwärts. Wurde er gewechselt, trage das zuerst unter Zähler ein.",
      });
    }
  }

  db.saveAblesung(zaehler.id, tag, stand);
  geaendert();
  res.json({ ok: true });
});

router.post("/api/brennstoff/ablesung/loeschen", (req, res) => {
  const ok = db.deleteAblesung(String(req.body?.source ?? ""), String(req.body?.tag ?? ""));
  geaendert();
  res.status(ok ? 200 : 404).json(ok ? { ok } : { ok, error: "Diese Ablesung gibt es nicht." });
});

router.post("/api/brennstoff/lieferung", (req, res) => {
  const { art, tag } = req.body ?? {};
  const menge = zahl(req.body?.menge);
  const betrag = zahl(req.body?.betrag);
  if (!(typeof art === "string" && Object.hasOwn(BRENNSTOFFE, art)) || BRENNSTOFFE[art as BrennstoffArt].vertrag) {
    return res.status(400).json({ ok: false, error: "Lieferungen gibt es nur für Heizöl, Flüssiggas und Pellets." });
  }
  if (!istTag(tag)) return res.status(400).json({ ok: false, error: "Gib das Datum der Lieferung an." });
  if (!menge || menge <= 0 || betrag == null || betrag < 0) {
    return res.status(400).json({ ok: false, error: "Gib Menge und Rechnungsbetrag an." });
  }
  db.saveLieferung({ art, tag, menge, betrag });
  geaendert();
  res.json({ ok: true });
});

router.post("/api/brennstoff/lieferung/loeschen", (req, res) => {
  const ok = db.deleteLieferung(Number(req.body?.id));
  geaendert();
  res.status(ok ? 200 : 404).json(ok ? { ok } : { ok, error: "Diese Lieferung gibt es nicht." });
});

for (const art of ["gas", "fernwaerme"] as const) {
  router.get(`/api/perioden/${art}`, (_req, res) => res.json(db.loadBrennstoffPerioden(art)));
  router.post(`/api/perioden/${art}`, (req, res) => {
    const perioden = req.body?.perioden;
    if (
      !Array.isArray(perioden) ||
      !perioden.length ||
      perioden.some((x: any) => !istTag(x?.gueltigAb) || !x?.werte || typeof x.werte !== "object")
    ) {
      return res.status(400).json({ ok: false, error: "perioden-Array erwartet" });
    }

    db.saveBrennstoffPerioden(art, perioden);
    geaendert();
    res.json({ ok: true });
  });
}
