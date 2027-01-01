// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Wärmebilanz: Wer hat wie viel Wärme geliefert, und was hat sie gekostet? Hier kommen Brennstoffe und elektrische
// Erzeuger zusammen. Verglichen werden nur Wärme, Euro und CO₂, nie Gas-Kilowattstunden mit Strom-Kilowattstunden.
import * as db from "./db.js";
import { alleTage, brennstoffZaehler, nutzungsgrad, tageskosten, tagIso, waermepreisCt } from "./brennstoff.js";
import { bezugspreisVS, computeTagesKosten, einspeiseVerguetungVS, preisAm } from "./costs.js";
import { kannSchaetzen, solarWaermeTag } from "./solarwaerme.js";
import type { SourceConfig } from "./sources.js";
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
  const s = stand();
  if (s !== cacheStand || stromCache.size > 20_000) {
    stromCache.clear();
    cacheStand = s;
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
    const { von: a, bis: b } = db.dayBounds(tag);
    const je = fehlt.map((id) => ({ id, v: db.getConsumerViertelstunden(id, a, b).filter((q) => q.verbrauch > 0) }));
    const leer = (): StromTag => ({ kwh: 0, netzKwh: 0, netzKosten: 0, eigenKwh: 0, eigenKosten: 0, co2Kg: 0 });
    const t = new Map(fehlt.map((id) => [id, leer()]));
    if (je.some((x) => x.v.length)) {
      const eff = db.effectiveSettings(tag);
      const spot = db.getSpotpreise(tag)?.prices ?? null;
      const haus = new Map(
        db
          .getViertelstunden(a, b)
          .map((v) => [
            v.ts,
            v.verbrauch > 0
              ? Math.min(1, Math.max(0, ((v.verbrauchPv ?? 0) + (v.verbrauchSpeicher ?? 0)) / v.verbrauch))
              : 0,
          ]),
      );

      const co2 = db.getCo2Summe(tag);
      const g = co2.punkte > 0 && co2.schnittIntensitaet > 0 ? co2.schnittIntensitaet : CO2_NETZ_ERSATZ;
      for (const { id, v } of je) {
        const x = t.get(id)!;
        for (const q of v) {
          const slot = new Date(Date.parse(q.ts) - 900_000);
          const ct = preisAm(spot, slot);
          const eigen = q.verbrauch * (haus.get(q.ts) ?? 0);
          const netz = q.verbrauch - eigen;
          x.kwh += q.verbrauch;
          x.netzKwh += netz;
          x.eigenKwh += eigen;
          x.netzKosten += netz * bezugspreisVS(eff, slot, ct);
          x.eigenKosten += eigen * einspeiseVerguetungVS(eff, ct);
          x.co2Kg += (netz * g) / 1000;
        }
      }
    }

    for (const [id, x] of t) {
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
  const a = db.dayBounds(von).von;
  const b = db.dayBounds(bis).bis;
  const heute = tagIso(new Date());
  const name = (id: string) => quellen.find((s) => s.id === id)?.label ?? id;
  const zeilen: BilanzZeile[] = [];
  const waermeJeTag = (id: string) => {
    const m = new Map<string, number>();
    for (const q of db.getWaermeViertelstunden(id, a, b)) {
      const t = tagIso(new Date(Date.parse(q.ts) - 60_000));
      m.set(t, (m.get(t) ?? 0) + q.kwh);
    }
    return m;
  };

  const zeile = (
    x: Omit<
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
    const s = (f: (t: TagWerte) => number) => x.tage.reduce((n, t) => n + f(t), 0);
    const teil = (f: (t: TagWerte) => number | null) => (x.tage.some((t) => f(t) != null) ? s((t) => f(t) ?? 0) : null);
    // Der Wärmepreis vergleicht nur Tage, an denen Kosten und Wärme bekannt sind.
    const mit = x.tage.filter((t) => t.kosten != null && t.waerme != null);
    const w = mit.reduce((n, t) => n + t.waerme!, 0);
    zeilen.push({
      ...x,
      ein: s((t) => t.ein),
      menge: s((t) => t.menge),
      waerme: teil((t) => t.waerme),
      ww: teil((t) => t.ww),
      kosten: teil((t) => t.kosten),
      grund: s((t) => t.grund),
      bonus: s((t) => t.bonus),
      wartung: (wartungJahr * x.tage.length) / 365,
      co2Kg: s((t) => t.co2Kg),
      netzKwh: s((t) => t.netzKwh),
      netzKosten: s((t) => t.netzKosten),
      eigenKwh: s((t) => t.eigenKwh),
      eigenKosten: s((t) => t.eigenKosten),
      preisCt: w > 0.5 ? (100 * mit.reduce((n, t) => n + t.kosten!, 0)) / w : null,
    });
  };

  const leer = { netzKwh: 0, netzKosten: 0, eigenKwh: 0, eigenKosten: 0 };
  const erz = waermeerzeuger(quellen);

  for (const z of zaehler) {
    const gem =
      z.art !== "fernwaerme" && z.src.bsErzeuger && erz.find((e) => e.id === z.src.bsErzeuger)?.mitWaerme
        ? waermeJeTag(z.src.bsErzeuger)
        : null;
    const grad = nutzungsgrad(z);
    zeile(
      {
        id: z.id,
        art: z.art,
        label: z.src.bsErzeuger ? (quellen.find((s) => s.id === z.src.bsErzeuger)?.label ?? z.label) : z.label,
        brennstoff: true,
        einheit: z.einheit,
        geschaetzt: z.geschaetzt,
        waermeGemessen: !!gem || z.art === "fernwaerme",
        tage: tageskosten(z, von, bis, zaehler).map((t) => {
          const waerme = gem ? (gem.get(t.tag) ?? 0) : t.kwh * grad;
          return {
            tag: t.tag,
            ein: t.kwh,
            menge: t.menge,
            waerme,
            ww: t.wwKwh == null ? null : t.kwh > 0 ? waerme * Math.min(1, t.wwKwh / t.kwh) : 0,
            kosten: t.kosten,
            grund: t.grund,
            bonus: t.bonus,
            co2Kg: t.co2Kg,
            ...leer,
          };
        }),
      },
      Number(z.src.bsWartungJahr) || 0,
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

  for (const e of andere) {
    const kpi = e.ueberModus
      ? new Map(aggregateWpKpiRaw(von, bis < heute ? bis : heute, e.id).map((r) => [r.tag, r]))
      : null;
    const gem = e.mitWaerme ? waermeJeTag(e.id) : null;
    const sonne = kannSchaetzen(e);
    const tage: TagWerte[] = [];
    for (const [tag, x] of strom.get(e.id)!) {
      const k = kpi?.get(tag);
      let anteil = 1;

      let waerme: number | null = null;

      let ww: number | null = null;

      if (kpi) {
        // Strom fürs Kühlen gehört nicht zur Wärme
        anteil = k && k.energieKwh > 0 ? Math.max(0, 1 - (k.energieKuehlKwh ?? 0) / k.energieKwh) : 1;
        waerme = k ? k.waermeKwh : 0;
        ww = k ? (k.waermeWwKwh ?? 0) : 0;
      } else {
        waerme = gem
          ? (gem.get(tag) ?? 0)
          : REIN_ELEKTRISCH.includes(e.art)
            ? x.kwh
            : sonne
              ? solarWaermeTag(e, tag, heute)
              : null;

        ww = !e.warmwasser ? 0 : e.auchHeizung ? null : waerme;
      }

      tage.push({
        tag,
        ein: x.kwh * anteil,
        menge: x.kwh * anteil,
        waerme,
        ww,
        kosten: (x.netzKosten + x.eigenKosten) * anteil,
        grund: 0,
        bonus: 0,
        co2Kg: x.co2Kg * anteil,
        netzKwh: x.netzKwh * anteil,
        netzKosten: x.netzKosten * anteil,
        eigenKwh: x.eigenKwh * anteil,
        eigenKosten: x.eigenKosten * anteil,
      });
    }

    while (tage.length && tage[0].ein <= 0 && !(tage[0].waerme! > 0)) tage.shift(); // vor der ersten Aufzeichnung
    if (tage.length) {
      zeile({
        id: e.id,
        art: e.art,
        label: name(e.id) || ARTEN[e.art].label,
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
export function verlauf(z: BilanzZeile[], raster: "tag" | "monat", von: string, bis: string): VerlaufPunkt[] {
  const m = new Map<string, VerlaufPunkt>();
  for (const t of alleTage(von, bis)) {
    const k = raster === "tag" ? t : t.slice(0, 7);
    if (!m.has(k)) m.set(k, { k, je: {}, grund: 0, bonus: 0 });
  }
  const plus = (a: number | null, b: number | null) => (a == null ? b : b == null ? a : a + b);
  for (const x of z) {
    for (const t of x.tage) {
      const p = m.get(raster === "tag" ? t.tag : t.tag.slice(0, 7));
      if (!p) continue;
      const j = (p.je[x.id] ??= { waerme: null, kosten: null, co2Kg: 0, ein: 0 });
      j.waerme = plus(j.waerme, t.waerme);
      j.kosten = plus(j.kosten, t.kosten);
      j.co2Kg += t.co2Kg;
      j.ein += t.ein;
      p.grund += t.grund;
      p.bonus += t.bonus;
    }
  }

  return [...m.values()];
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
  const s = db.loadSettings();
  const heute = tagIso(new Date());
  const da = new Map(db.getAllHistory().map((h) => [h.date, h.netzbezug ?? 0]));
  let strom = 0,
    verguetung = 0,
    co2StromKg = 0;
  for (const t of alleTage(von, bis < heute ? bis : heute)) {
    if (t !== heute && !da.has(t)) continue;
    const k = computeTagesKosten(t, s);
    strom += k.bezugskosten;
    verguetung += k.einspeiseverguetung + k.sharingVerguetung;
    const c = db.getCo2Summe(t);
    co2StromKg += c.punkte > 0 ? c.emissionenG / 1000 : ((da.get(t) ?? 0) * CO2_NETZ_ERSATZ) / 1000;
  }

  const b = waermebilanz(von, bis).filter((x) => x.brennstoff);
  return {
    strom,
    verguetung,
    brennstoff: b.reduce((n, x) => n + (x.kosten ?? 0), 0),
    grund: b.reduce((n, x) => n + x.grund, 0),
    bonus: b.reduce((n, x) => n + x.bonus, 0),
    wartung: b.reduce((n, x) => n + x.wartung, 0),
    co2BrennstoffKg: b.reduce((n, x) => n + x.co2Kg, 0),
    co2StromKg,
    preisFehlt: b.some((x) => x.ein > 0 && x.kosten == null),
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
  const r = wpAuswahl()
    .flatMap((id) => db.getWpKpiRange(seit, heute, id))
    .sort((x, y) => x.tag.localeCompare(y.tag))
    .filter((x) => x.waermeHeizKwh > 2 && x.energieHeizKwh > 0.5);
  const nah =
    aussen == null
      ? []
      : r.filter(
          (x) =>
            (x.aussenTempHeiz ?? x.aussenTempTag) != null &&
            Math.abs((x.aussenTempHeiz ?? x.aussenTempTag)! - aussen) <= 3,
        );

  const l = nah.length >= 3 ? nah : r.slice(-30);
  const w = l.reduce((n, x) => n + x.waermeHeizKwh, 0);
  const e = l.reduce((n, x) => n + x.energieHeizKwh, 0);
  return l.length >= 3 && e > 0 ? w / e : null;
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
  const { b, az } = vglCache;
  const strom = (ueberschussW > 500 ? verguetungEur : stromEur) * 100;
  const wp = az ? strom / az : null;
  return { wp, brennstoff: b, vorteil: wp != null && b != null ? b - wp : null, arbeitszahl: az };
}

// Zwischenstand verwerfen, damit geänderte Preise sofort gelten.
export const vergleichNeu = () => {
  vglCache = null;
};
