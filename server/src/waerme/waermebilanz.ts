// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Wärmebilanz: Wer hat wie viel Wärme geliefert, und was hat sie gekostet? Hier kommen Brennstoffe und elektrische
// Erzeuger zusammen. Verglichen werden nur Wärme, Euro und CO₂, nie Gas-Kilowattstunden mit Strom-Kilowattstunden.
import * as db from "../db.js";
import { alleTage, brennstoffZaehler, nutzungsgrad, tageskosten, tagIso, waermepreisCt } from "./brennstoff.js";
import { bezugspreisVS, computeTagesKosten, einspeiseVerguetungVS, preisAm } from "../strom/costs.js";
import { kannSchaetzen, solarWaermeTag } from "./solarwaerme.js";
import type { SourceConfig } from "../quellen/sources.js";
import { ARTEN, REIN_ELEKTRISCH, waermeerzeuger } from "./warmwasser.js";
import { aggregateWpKpiRaw, wpAuswahl } from "./wpkpi.js";

const CO2_NETZ_ERSATZ = 380; // g/kWh, wenn für den Tag keine Netzdaten vorliegen

interface TagWerte {
  tag: string;
  ein: number;
  menge: number;
  waerme: number | null;
  ww: number | null;
  kosten: number | null;
  grund: number;
  bonus: number;
  co2Kg: number;
  netzKwh: number;
  netzKosten: number;
  eigenKwh: number;
  eigenKosten: number;
}

// ---- Strom eines Erzeugers ---------------------------------------------------------
// Netzstrom zählt zum Bezugspreis seiner Viertelstunde, eigener Strom zur entgangenen Einspeisevergütung. Der Anteil
// eigenen Stroms ist der des ganzen Hauses in dieser Viertelstunde.
interface StromTag {
  kwh: number;
  netzKwh: number;
  netzKosten: number;
  eigenKwh: number;
  eigenKosten: number;
  co2Kg: number;
}

const stromCache = new Map<string, StromTag>();
let cacheStand = "";

const stand = () =>
  ["stromtarifPerioden", "modul1Perioden", "modul3Perioden", "einspeiseverguetung", "eegRegelung"]
    .map((k) => db.getSettingRaw(k) ?? "")
    .join("|");

function stromJeTag(ids: string[], von: string, bis: string): Map<string, Map<string, StromTag>> {
  const hausstand = stand();
  if (hausstand !== cacheStand || stromCache.size > 20_000) {
    stromCache.clear();
    cacheStand = hausstand;
  }
  const out = new Map(ids.map((id) => [id, new Map<string, StromTag>()]));
  const heute = tagIso(new Date());
  for (const tag of alleTage(von, bis < heute ? bis : heute)) {
    const fehlt = ids.filter((id) => {
      const c = tag < heute ? stromCache.get(`${id}|${tag}`) : undefined;
      if (c) out.get(id)!.set(tag, c);
      return !c;
    });

    if (!fehlt.length) continue;
    const { von: anfang, bis: ende } = db.dayBounds(tag);
    const jeVerbraucher = fehlt.map((id) => ({
      id,
      v: db.getConsumerViertelstunden(id, anfang, ende).filter((q) => q.verbrauch > 0),
    }));
    const leer = (): StromTag => ({ kwh: 0, netzKwh: 0, netzKosten: 0, eigenKwh: 0, eigenKosten: 0, co2Kg: 0 });
    const tage = new Map(fehlt.map((id) => [id, leer()]));
    if (jeVerbraucher.some((x) => x.v.length)) {
      const eff = db.effectiveSettings(tag);
      const spot = db.getSpotpreise(tag)?.prices ?? null;
      const haus = new Map(
        db
          .getViertelstunden(anfang, ende)
          .map((v) => [
            v.ts,
            v.verbrauch > 0
              ? Math.min(1, Math.max(0, ((v.verbrauchPv ?? 0) + (v.verbrauchSpeicher ?? 0)) / v.verbrauch))
              : 0,
          ]),
      );

      const co2 = db.getCo2Summe(tag);
      const grammJeKwh = co2.punkte > 0 && co2.schnittIntensitaet > 0 ? co2.schnittIntensitaet : CO2_NETZ_ERSATZ;
      for (const { id, v: werte } of jeVerbraucher) {
        const stromtag = tage.get(id)!;
        for (const viertelstunde of werte) {
          const slot = new Date(Date.parse(viertelstunde.ts) - 900_000);
          const preis = preisAm(spot, slot);
          const eigen = viertelstunde.verbrauch * (haus.get(viertelstunde.ts) ?? 0);
          const netz = viertelstunde.verbrauch - eigen;
          stromtag.kwh += viertelstunde.verbrauch;
          stromtag.netzKwh += netz;
          stromtag.eigenKwh += eigen;
          stromtag.netzKosten += netz * bezugspreisVS(eff, slot, preis);
          stromtag.eigenKosten += eigen * einspeiseVerguetungVS(eff, preis);
          stromtag.co2Kg += (netz * grammJeKwh) / 1000;
        }
      }
    }

    for (const [id, x] of tage) {
      out.get(id)!.set(tag, x);
      if (tag < heute) stromCache.set(`${id}|${tag}`, x);
    }
  }

  return out;
}

// ---- Bilanz ----------------------------------------------------------------------------
export interface BilanzZeile {
  id: string;
  art: string;
  label: string;
  brennstoff: boolean;
  einheit: string;
  geschaetzt: boolean;
  waermeGemessen: boolean;
  ein: number;
  menge: number; // Energie hinein (kWh Brennstoff oder Strom) und Menge in der Einheit des Zählers
  waerme: number | null;
  ww: number | null;
  kosten: number | null;
  grund: number;
  bonus: number;
  wartung: number;
  co2Kg: number;
  netzKwh: number;
  netzKosten: number;
  eigenKwh: number;
  eigenKosten: number;
  preisCt: number | null; // je kWh Wärme, ohne Grundpreis und Wartung
  tage: TagWerte[];
}

// Je Erzeuger: was hineinging, welche Wärme herauskam und was sie gekostet hat.
export function waermebilanz(von: string, bis: string, quellen: SourceConfig[] = db.loadSources()): BilanzZeile[] {
  const zaehler = brennstoffZaehler(quellen);
  const anfang = db.dayBounds(von).von;
  const ende = db.dayBounds(bis).bis;
  const heute = tagIso(new Date());
  const name = (id: string) => quellen.find((s) => s.id === id)?.label ?? id;
  const zeilen: BilanzZeile[] = [];
  const waermeJeTag = (id: string) => {
    const m = new Map<string, number>();
    for (const q of db.getWaermeViertelstunden(id, anfang, ende)) {
      const t = tagIso(new Date(Date.parse(q.ts) - 60_000));
      m.set(t, (m.get(t) ?? 0) + q.kwh);
    }
    return m;
  };

  const zeile = (
    angaben: Omit<
      BilanzZeile,
      | "ein"
      | "menge"
      | "waerme"
      | "ww"
      | "kosten"
      | "grund"
      | "bonus"
      | "wartung"
      | "co2Kg"
      | "netzKwh"
      | "netzKosten"
      | "eigenKwh"
      | "eigenKosten"
      | "preisCt"
    >,
    wartungJahr = 0,
  ): void => {
    const summe = (f: (t: TagWerte) => number) => angaben.tage.reduce((n, t) => n + f(t), 0);
    const teil = (f: (t: TagWerte) => number | null) =>
      angaben.tage.some((t) => f(t) != null) ? summe((t) => f(t) ?? 0) : null;
    // Der Wärmepreis vergleicht nur Tage, an denen Kosten und Wärme bekannt sind.
    const mit = angaben.tage.filter((t) => t.kosten != null && t.waerme != null);
    const waerme = mit.reduce((n, t) => n + t.waerme!, 0);
    zeilen.push({
      ...angaben,
      ein: summe((t) => t.ein),
      menge: summe((t) => t.menge),
      waerme: teil((t) => t.waerme),
      ww: teil((t) => t.ww),
      kosten: teil((t) => t.kosten),
      grund: summe((t) => t.grund),
      bonus: summe((t) => t.bonus),
      wartung: (wartungJahr * angaben.tage.length) / 365,
      co2Kg: summe((t) => t.co2Kg),
      netzKwh: summe((t) => t.netzKwh),
      netzKosten: summe((t) => t.netzKosten),
      eigenKwh: summe((t) => t.eigenKwh),
      eigenKosten: summe((t) => t.eigenKosten),
      preisCt: waerme > 0.5 ? (100 * mit.reduce((n, t) => n + t.kosten!, 0)) / waerme : null,
    });
  };

  const leer = { netzKwh: 0, netzKosten: 0, eigenKwh: 0, eigenKosten: 0 };
  const erz = waermeerzeuger(quellen);

  for (const brennstoffzaehler of zaehler) {
    const gem =
      brennstoffzaehler.art !== "fernwaerme" &&
      brennstoffzaehler.src.bsErzeuger &&
      erz.find((e) => e.id === brennstoffzaehler.src.bsErzeuger)?.mitWaerme
        ? waermeJeTag(brennstoffzaehler.src.bsErzeuger)
        : null;
    const grad = nutzungsgrad(brennstoffzaehler);
    zeile(
      {
        id: brennstoffzaehler.id,
        art: brennstoffzaehler.art,
        label: brennstoffzaehler.src.bsErzeuger
          ? (quellen.find((s) => s.id === brennstoffzaehler.src.bsErzeuger)?.label ?? brennstoffzaehler.label)
          : brennstoffzaehler.label,
        brennstoff: true,
        einheit: brennstoffzaehler.einheit,
        geschaetzt: brennstoffzaehler.geschaetzt,
        waermeGemessen: !!gem || brennstoffzaehler.art === "fernwaerme",
        tage: tageskosten(brennstoffzaehler, von, bis, zaehler).map((tageswerte) => {
          const waerme = gem ? (gem.get(tageswerte.tag) ?? 0) : tageswerte.kwh * grad;
          return {
            tag: tageswerte.tag,
            ein: tageswerte.kwh,
            menge: tageswerte.menge,
            waerme,
            ww:
              tageswerte.wwKwh == null
                ? null
                : tageswerte.kwh > 0
                  ? waerme * Math.min(1, tageswerte.wwKwh / tageswerte.kwh)
                  : 0,
            kosten: tageswerte.kosten,
            grund: tageswerte.grund,
            bonus: tageswerte.bonus,
            co2Kg: tageswerte.co2Kg,
            ...leer,
          };
        }),
      },
      Number(brennstoffzaehler.src.bsWartungJahr) || 0,
    );
  }

  // Elektrische Erzeuger und Solarthermie. Der Kessel eines Zählers steckt schon oben.
  const kessel = new Set(zaehler.map((z) => z.src.bsErzeuger).filter(Boolean));
  const andere = erz.filter((e) => !kessel.has(e.id) && !["gas", "oel", "fernwaerme"].includes(e.art) && e.aktiv);
  const strom = stromJeTag(
    andere.map((e) => e.id),
    von,
    bis,
  );

  for (const geraet of andere) {
    const kpi = geraet.ueberModus
      ? new Map(aggregateWpKpiRaw(von, bis < heute ? bis : heute, geraet.id).map((r) => [r.tag, r]))
      : null;
    const gem = geraet.mitWaerme ? waermeJeTag(geraet.id) : null;
    const sonne = kannSchaetzen(geraet);
    const tage: TagWerte[] = [];
    for (const [tag, stromtag] of strom.get(geraet.id)!) {
      const zeile = kpi?.get(tag);
      let anteil = 1;

      let waerme: number | null = null;

      let ww: number | null = null;

      if (kpi) {
        // Strom fürs Kühlen gehört nicht zur Wärme
        anteil = zeile && zeile.energieKwh > 0 ? Math.max(0, 1 - (zeile.energieKuehlKwh ?? 0) / zeile.energieKwh) : 1;
        waerme = zeile ? zeile.waermeKwh : 0;
        ww = zeile ? (zeile.waermeWwKwh ?? 0) : 0;
      } else {
        waerme = gem
          ? (gem.get(tag) ?? 0)
          : REIN_ELEKTRISCH.includes(geraet.art)
            ? stromtag.kwh
            : sonne
              ? solarWaermeTag(geraet, tag, heute)
              : null;

        ww = !geraet.warmwasser ? 0 : geraet.auchHeizung ? null : waerme;
      }

      tage.push({
        tag,
        ein: stromtag.kwh * anteil,
        menge: stromtag.kwh * anteil,
        waerme,
        ww,
        kosten: (stromtag.netzKosten + stromtag.eigenKosten) * anteil,
        grund: 0,
        bonus: 0,
        co2Kg: stromtag.co2Kg * anteil,
        netzKwh: stromtag.netzKwh * anteil,
        netzKosten: stromtag.netzKosten * anteil,
        eigenKwh: stromtag.eigenKwh * anteil,
        eigenKosten: stromtag.eigenKosten * anteil,
      });
    }

    while (tage.length && tage[0].ein <= 0 && !(tage[0].waerme! > 0)) tage.shift(); // vor der ersten Aufzeichnung
    if (tage.length) {
      zeile({
        id: geraet.id,
        art: geraet.art,
        label: name(geraet.id) || ARTEN[geraet.art].label,
        brennstoff: false,
        einheit: "kWh",
        geschaetzt: sonne,
        waermeGemessen: !!kpi || !!gem,
        tage,
      });
    }
  }

  return zeilen;
}

// Zusammengefasst je Tag oder Monat, für Balken.
export interface VerlaufPunkt {
  k: string;
  je: Record<string, { waerme: number | null; kosten: number | null; co2Kg: number; ein: number }>;
  grund: number;
  bonus: number;
}

// Bilanz je Tag oder Monat für das Diagramm.
export function verlauf(zeilen: BilanzZeile[], raster: "tag" | "monat", von: string, bis: string): VerlaufPunkt[] {
  const punkte = new Map<string, VerlaufPunkt>();
  for (const t of alleTage(von, bis)) {
    const k = raster === "tag" ? t : t.slice(0, 7);
    if (!punkte.has(k)) punkte.set(k, { k, je: {}, grund: 0, bonus: 0 });
  }
  const plus = (a: number | null, b: number | null) => (a == null ? b : b == null ? a : a + b);
  for (const zeile of zeilen) {
    for (const tagWerte of zeile.tage) {
      const verlaufPunkt = punkte.get(raster === "tag" ? tagWerte.tag : tagWerte.tag.slice(0, 7));
      if (!verlaufPunkt) continue;
      const anteil = (verlaufPunkt.je[zeile.id] ??= { waerme: null, kosten: null, co2Kg: 0, ein: 0 });
      anteil.waerme = plus(anteil.waerme, tagWerte.waerme);
      anteil.kosten = plus(anteil.kosten, tagWerte.kosten);
      anteil.co2Kg += tagWerte.co2Kg;
      anteil.ein += tagWerte.ein;
      verlaufPunkt.grund += tagWerte.grund;
      verlaufPunkt.bonus += tagWerte.bonus;
    }
  }

  return [...punkte.values()];
}

// Strom und Brennstoffe zusammen, für den Rückblick. Der Strom der Wärmepumpe steckt in den Stromkosten.
export function energiekosten(
  von: string,
  bis: string,
): {
  strom: number;
  verguetung: number;
  brennstoff: number;
  grund: number;
  bonus: number;
  wartung: number;
  co2BrennstoffKg: number;
  co2StromKg: number;
  preisFehlt: boolean;
} {
  const einstellungen = db.loadSettings();
  const heute = tagIso(new Date());
  const bezug = new Map(db.getAllHistory().map((h) => [h.date, h.netzbezug ?? 0]));
  let strom = 0,
    verguetung = 0,
    co2StromKg = 0;
  for (const t of alleTage(von, bis < heute ? bis : heute)) {
    if (t !== heute && !bezug.has(t)) continue;
    const k = computeTagesKosten(t, einstellungen);
    strom += k.bezugskosten;
    verguetung += k.einspeiseverguetung + k.sharingVerguetung;
    const c = db.getCo2Summe(t);
    co2StromKg += c.punkte > 0 ? c.emissionenG / 1000 : ((bezug.get(t) ?? 0) * CO2_NETZ_ERSATZ) / 1000;
  }

  const zeilen = waermebilanz(von, bis).filter((x) => x.brennstoff);
  return {
    strom,
    verguetung,
    brennstoff: zeilen.reduce((n, x) => n + (x.kosten ?? 0), 0),
    grund: zeilen.reduce((n, x) => n + x.grund, 0),
    bonus: zeilen.reduce((n, x) => n + x.bonus, 0),
    wartung: zeilen.reduce((n, x) => n + x.wartung, 0),
    co2BrennstoffKg: zeilen.reduce((n, x) => n + x.co2Kg, 0),
    co2StromKg,
    preisFehlt: zeilen.some((x) => x.ein > 0 && x.kosten == null),
  };
}

// ---- Vergleich für Regeln ---------------------------------------------------------------
// Preis einer Kilowattstunde Wärme gerade jetzt. Die Arbeitszahl kommt aus vergangenen Tagen mit ähnlicher
// Außentemperatur, denn eine Regel soll entscheiden, bevor die Wärmepumpe läuft.
export interface Preisvergleich {
  wp: number | null;
  brennstoff: number | null;
  vorteil: number | null;
  arbeitszahl: number | null;
}

// Arbeitszahl an vergangenen Tagen mit ähnlicher Außentemperatur. null bei zu wenigen Tagen.
export function arbeitszahlBei(aussen: number | null, heute = tagIso(new Date())): number | null {
  const seit = alleTage(heute, heute)[0].replace(/^\d{4}/, (j) => String(Number(j) - 1));
  const kennzahlen = wpAuswahl()
    .flatMap((id) => db.getWpKpiRange(seit, heute, id))
    .sort((x, y) => x.tag.localeCompare(y.tag))
    .filter((x) => x.waermeHeizKwh > 2 && x.energieHeizKwh > 0.5);
  const nah =
    aussen == null
      ? []
      : kennzahlen.filter(
          (x) =>
            (x.aussenTempHeiz ?? x.aussenTempTag) != null &&
            Math.abs((x.aussenTempHeiz ?? x.aussenTempTag)! - aussen) <= 3,
        );

  const auswahl = nah.length >= 3 ? nah : kennzahlen.slice(-30);
  const waerme = auswahl.reduce((n, x) => n + x.waermeHeizKwh, 0);
  const strom = auswahl.reduce((n, x) => n + x.energieHeizKwh, 0);
  return auswahl.length >= 3 && strom > 0 ? waerme / strom : null;
}

let vglCache: { ts: number; b: number | null; az: number | null; aussen: number | null } | null = null;

// Was kostet eine Kilowattstunde Wärme gerade aus Wärmepumpe und Brennstoff (Cent)? Strompreise in Euro, Überschuss in
// Watt.
export function preisvergleich(
  stromEur: number,
  verguetungEur: number,
  ueberschussW: number,
  aussen: number | null,
  jetzt = Date.now(),
): Preisvergleich {
  if (
    !vglCache ||
    jetzt - vglCache.ts > 300_000 ||
    jetzt < vglCache.ts ||
    Math.abs((vglCache.aussen ?? 99) - (aussen ?? 99)) > 1
  ) {
    const z = brennstoffZaehler();
    const p = z.map((x) => waermepreisCt(x, z)).filter((x): x is number => x != null);
    vglCache = { ts: jetzt, aussen, b: p.length ? Math.min(...p) : null, az: z.length ? arbeitszahlBei(aussen) : null };
  }

  // Reicht der Überschuss für einen üblichen Verdichter, zählt die entgangene Vergütung, sonst der Bezugspreis.
  const { b: basis, az: arbeitszahl } = vglCache;
  const strom = (ueberschussW > 500 ? verguetungEur : stromEur) * 100;
  const wp = arbeitszahl ? strom / arbeitszahl : null;
  return { wp, brennstoff: basis, vorteil: wp != null && basis != null ? basis - wp : null, arbeitszahl: arbeitszahl };
}

// Zwischenstand verwerfen, damit geänderte Preise sofort gelten.
export const vergleichNeu = () => {
  vglCache = null;
};
