// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Kennzahlen der Warmwassererzeugung: an wie vielen Tagen lief welcher Erzeuger, wie viel Strom brauchte er und
// wie viel Wärme lieferte er. Welche Erzeuger es gibt, steht in warmwasser.ts.
import { wwViertelstunden, wwZaehler } from "./brennstoff.js";
import * as db from "../db.js";
import { ARTEN, erzeuger, speicher, speicherKwh, speicherVon, type Speicher, type WwGeraet } from "./warmwasser.js";
import { kannSchaetzen, solarWaermeTag } from "./solarwaerme.js";
import type { WwArt } from "../quellen/sources.js";
import { aggregateWpKpiRaw } from "./wpkpi.js";

// Aktuell gespeicherte Wärme aus den zuletzt gemessenen Temperaturen.
export function aktuelleSpeicherWaerme(id?: string | null): {
  kwh: number | null;
  tankUp: number | null;
  tankDown: number | null;
  formel: string | null;
  speicher: Speicher;
} {
  const s = speicher(undefined, id);
  const last = db.getLatestWarmwasser(s.id);
  const tankUp = last?.tankUp ?? null;
  const tankDown = last?.tankDown ?? null;
  return { kwh: speicherKwh(tankUp, tankDown, s), tankUp, tankDown, formel: s.formel, speicher: s };
}

const WP_TAG_KWH = 0.05; // darunter gilt ein Tag nicht als Warmwassertag der Wärmepumpe
const WAERME_VS_KWH = 0.05; // ab dieser Wärme je Viertelstunde (200 W) läuft ein Erzeuger auch ohne Strommessung

export interface WwZeile {
  art: WwArt;
  label: string;
  tage: number;
  anteil: number;
  stromKwh: number;
  waermeKwh: number | null;
  waermeGeschaetzt?: boolean;
  stunden: number;
  auchHeizung: boolean;
  ohneStrom?: boolean;
}

export interface WwKpi {
  von: string;
  bis: string;
  tageGesamt: number; // Tage mit irgendeiner WW-Erzeugung
  kalendertage: number; // Kalendertage im Zeitraum (bis max. heute) – Basis der Prozent-KPI
  erzeuger: WwZeile[]; // nur vorhandene
  // Bisherige Felder, für Programme, die sie schon lesen
  tageWp: number;
  tageHeizstab: number;
  tageSolar: number;
  anteilWp: number;
  anteilHeizstab: number;
  anteilSolar: number;
  energieHeizstabKwh: number;
  energieWpKwh: number;
  energieSolarKwh: number;
}

// Viertelstunden, in denen ein Gerät lief: nach Leistung oder, falls vorhanden, nach gelieferter Wärme.
// Der Zeitstempel ist das Ende der Viertelstunde, gezählt wird deshalb ihr Beginn.
interface Lauf {
  ts: string;
  laeuft: boolean;
  strom: number;
  waerme: number;
}

function laeufe(geraet: WwGeraet, von: string, bis: string): Lauf[] {
  const jeTag = new Map<string, Lauf>();
  const hole = (ts: string) => {
    let l = jeTag.get(ts);
    if (!l) jeTag.set(ts, (l = { ts, laeuft: false, strom: 0, waerme: 0 }));
    return l;
  };

  for (const q of db.getConsumerViertelstunden(geraet.id, von, bis)) {
    const l = hole(q.ts);
    l.strom = q.verbrauch;
    if (q.verbrauch * 4000 > geraet.abW) l.laeuft = true;
  }

  if (geraet.mitWaerme) {
    for (const q of db.getWaermeViertelstunden(geraet.id, von, bis)) {
      const l = hole(q.ts);
      l.waerme = q.kwh;
      if (q.kwh > WAERME_VS_KWH) l.laeuft = true;
    }
  }

  return [...jeTag.values()].sort((a, b) => a.ts.localeCompare(b.ts));
}

// Beim Brennstoffzähler zählt nur, was für Warmwasser gebucht ist. Seinen Strom kennt FLUX nicht.
const laeufeZaehler = (z: ReturnType<typeof wwZaehler>[number], von: string, bis: string): Lauf[] =>
  wwViertelstunden(z, von, bis).map((q) => ({ ts: q.ts, laeuft: true, strom: 0, waerme: q.kwh ?? 0 }));

// --- Aktivitäts-Intervalle der Warmwassererzeuger (für den Temperaturchart) ---

export interface AktivIntervall {
  von: string;
  bis: string;
} // lokale ISO-Zeitstempel

export type WwAktivitaet = Partial<Record<WwArt, AktivIntervall[]>>;

// Fasst Zeitpunkte, an denen eine Quelle "aktiv" ist, zu zusammenhängenden
// Intervallen zusammen. `punkte` müssen chronologisch sein; `luecke` (ms) gibt
// an, ab welcher Lücke ein neues Intervall beginnt.
function zuIntervallen(punkte: Array<{ ts: number; aktiv: boolean }>, luecke: number, dauer: number): AktivIntervall[] {
  const out: AktivIntervall[] = [];
  let start: number | null = null;
  let last: number | null = null;
  const fmt = (ms: number) => {
    const d = new Date(ms);
    const p = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  };

  for (const punkt of punkte) {
    if (punkt.aktiv) {
      if (start == null) {
        start = punkt.ts;
      } else if (last != null && punkt.ts - last > luecke) {
        out.push({ von: fmt(start), bis: fmt(last + dauer) });
        start = punkt.ts;
      }

      last = punkt.ts;
    } else if (start != null && last != null) {
      out.push({ von: fmt(start), bis: fmt(last + dauer) });
      start = null;
      last = null;
    }
  }

  if (start != null && last != null) out.push({ von: fmt(start), bis: fmt(last + dauer) });
  return out;
}

// Ermittelt für den Zeitraum, wann welcher Warmwassererzeuger aktiv war.
//  - Wärmepumpe: feine Reihe _ElektrischW aus wp_data, aber nur im
//    Warmwasserbetrieb (_ModusCode == 2), Schwelle > 50 W.
//  - alle anderen: Viertelstunden, in denen sie liefen.
// Mit `speicherId` nur die Geräte, die diesen Speicher laden. Das weiß FLUX aus dem Anlagenschema.
export function warmwasserAktivitaet(vonTs: string, bisTs: string, speicherId?: string | null): WwAktivitaet {
  const laedt = (id: string) => !speicherId || speicherVon(id).id === speicherId;
  const geraete = erzeuger().filter((g) => laedt(g.id));
  const zaehler = wwZaehler().filter((z) => laedt(z.src.bsErzeuger ?? z.id));
  const VIERTELSTUNDE = 15 * 60 * 1000;
  const out: WwAktivitaet = {};
  for (const art of new Set([
    ...geraete.filter((g) => !g.ueberModus).map((g) => g.art),
    ...zaehler.map((z) => z.wwArt),
  ])) {
    const aktivUm = new Map<number, boolean>();
    for (const g of geraete) {
      if (g.art === art && !g.ueberModus) {
        for (const l of laeufe(g, vonTs, bisTs)) {
          const ms = Date.parse(l.ts);
          aktivUm.set(ms, l.laeuft || (aktivUm.get(ms) ?? false));
        }
      }
    }

    for (const z of zaehler) {
      if (z.wwArt === art) for (const l of laeufeZaehler(z, vonTs, bisTs)) aktivUm.set(Date.parse(l.ts), true);
    }
    // Zeitstempel ist das Ende der Viertelstunde
    out[art] = zuIntervallen(
      [...aktivUm.entries()].sort((a, b) => a[0] - b[0]).map(([ts, aktiv]) => ({ ts: ts - VIERTELSTUNDE, aktiv })),
      VIERTELSTUNDE,
      VIERTELSTUNDE,
    );
  }

  const wps = geraete.filter((g) => g.ueberModus);
  if (wps.length) {
    out.wp = [...(out.wp ?? []), ...wps.flatMap((g) => wpAktivitaet(vonTs, bisTs, g.id))].sort((a, b) =>
      a.von.localeCompare(b.von),
    );
  }

  return out;
}

// Zeiten, in denen die Wärmepumpe Warmwasser gemacht hat.
export function wpAktivitaet(vonTs: string, bisTs: string, id: string): AktivIntervall[] {
  // Wärmepumpe (Warmwasserbetrieb): Modus aus wp_data, Leistung aus der
  // separaten Reihe wp_power. Für jeden Leistungspunkt wird der zuletzt bekannte
  // Betriebsmodus zugeordnet (Moduswechsel ist spätestens im nächsten Sample da).
  const wpRows = db.getWpData(vonTs, bisTs, id); // {ts,label,value} – für _ModusCode + Kompressor
  const modusByTs = new Map<string, number>();
  const kompByTs = new Map<string, number>(); // Kompressorfrequenz je Zeitpunkt
  for (const r of wpRows) {
    if (r.label === "_ModusCode") {
      modusByTs.set(r.ts, r.value);
    } else if (r.label === "Kompressorfrequenz" || r.label === "Compressor_Freq" || r.label === "_Laeuft") {
      kompByTs.set(r.ts, r.value);
    }
  }

  const modusTimes = [...modusByTs.keys()].sort();
  const modusMs = modusTimes.map((t) => Date.parse(t.replace(" ", "T")));
  // Letzter Eintrag bis zu einem Zeitpunkt, -1 wenn es keinen gibt.
  const letzterBis = (zeiten: number[], ms: number): number => {
    let unten = 0;
    let oben = zeiten.length;
    while (unten < oben) {
      const m = (unten + oben) >> 1;
      if (zeiten[m] <= ms) {
        unten = m + 1;
      } else {
        oben = m;
      }
    }

    return unten - 1;
  };

  const modusBei = (tsMs: number): number | undefined => {
    const k = letzterBis(modusMs, tsMs);
    return k < 0 ? undefined : modusByTs.get(modusTimes[k]);
  };
  // Kompressorfrequenz je Zeitpunkt (nächster Wert in einem kleinen Fenster), damit
  // "Kompressor läuft" sicher erkannt wird. Ein WW-Zyklus liegt nur vor, wenn der
  // Kompressor tatsächlich läuft – nicht schon, wenn nur das 3-Wege-Ventil auf WW
  // steht und die Begleitheizung (nachts, Kompressor-Stillstand) Leistung zieht.
  const kompTimes = [...kompByTs.keys()].sort();
  const kompMs = kompTimes.map((t) => Date.parse(t.replace(" ", "T")));
  const KOMP_FENSTER = 6 * 60 * 1000; // Toleranz für die Zuordnung (feines WP-Sampling)
  const kompLaeuftBei = (tsMs: number): boolean => {
    // nächstliegenden Kompressor-Messwert innerhalb des Fensters suchen.
    let bestDiff = Infinity;
    let bestVal = 0;
    const stelle = letzterBis(kompMs, tsMs);
    for (const k of [stelle, stelle + 1]) {
      const diff = k >= 0 && k < kompMs.length ? Math.abs(kompMs[k] - tsMs) : Infinity;
      if (diff < bestDiff) {
        bestDiff = diff;
        bestVal = kompByTs.get(kompTimes[k]) ?? 0;
      }
    }

    return bestDiff <= KOMP_FENSTER && bestVal > 0;
  };

  const powerRows = db.getWpPower(vonTs, bisTs, id); // {ts,value}
  const hatKompReihe = kompTimes.length > 0;
  const wpPunkte = powerRows.map((p) => {
    const ms = Date.parse(p.ts.replace(" ", "T"));
    const wwModus = modusBei(ms) === 2;
    // Warmwasser-Phase nur, wenn Modus=WW UND der Kompressor läuft. Fehlt die
    // Kompressor-Reihe ganz, fällt die Erkennung auf das alte Verhalten zurück.
    const kompLaeuft = hatKompReihe ? kompLaeuftBei(ms) : p.value > 50;
    return { ts: ms, aktiv: wwModus && kompLaeuft && p.value > 50 };
  });

  return zuIntervallen(wpPunkte, 6 * 60 * 1000, 0); // feine Messung, kleine Lücken erlaubt
}

// Kennzahlen zum Warmwasser in einem Zeitraum: Laufzeiten, Energie und Temperaturen je Erzeuger.
export function computeWwKpi(vonTag: string, bisTag: string): WwKpi {
  const von = `${vonTag}T00:15`;
  const ende = new Date(`${bisTag}T00:00:00`);
  ende.setDate(ende.getDate() + 1);
  const zweistellig = (n: number) => String(n).padStart(2, "0");
  const tagVon = (d: Date) => `${d.getFullYear()}-${zweistellig(d.getMonth() + 1)}-${zweistellig(d.getDate())}`;
  const bis = `${tagVon(ende)}T00:00`;
  // Ein laufender Zeitraum zählt nur bis heute, künftige Tage noch nicht.
  const heute = tagVon(new Date());
  const bisEffektiv = bisTag > heute ? heute : bisTag;
  const ersterTag = Date.parse(`${vonTag}T12:00:00Z`);
  const letzterTag = Date.parse(`${bisEffektiv}T12:00:00Z`);
  const kalendertage =
    Number.isNaN(ersterTag) || Number.isNaN(letzterTag) || letzterTag < ersterTag
      ? 0
      : Math.round((letzterTag - ersterTag) / 86400000) + 1;

  const geraete = erzeuger();
  const zaehler = wwZaehler();
  const alleTage = new Set<string>();
  const zeilen: WwZeile[] = [];
  for (const art of Object.keys(ARTEN) as WwArt[]) {
    const passende = geraete.filter((x) => x.art === art);
    const brennstoffzaehler = zaehler.filter((z) => z.wwArt === art);
    if (!passende.length && !brennstoffzaehler.length) continue;
    const tage = new Set<string>();
    const aktiveZeiten = new Set<string>();
    let stromKwh = 0;
    let waermeKwh = 0;
    let stunden = 0;
    let mitWaerme = false;
    let geschaetzt = false;
    const nimm = (l: Lauf) => {
      stromKwh += l.strom;
      waermeKwh += l.waerme;
      if (l.laeuft) {
        aktiveZeiten.add(l.ts);
        tage.add(tagVon(new Date(Date.parse(l.ts) - 900_000)));
      }
    };

    for (const x of passende) {
      if (x.ueberModus) continue;
      if (x.mitWaerme) mitWaerme = true;
      const strom = x.art === "dle" && !x.mitWaerme;
      if (strom) mitWaerme = true; // Strom wird vollständig zu Wärme
      laeufe(x, von, bis).forEach((l) => nimm(strom ? { ...l, waerme: l.strom } : l));
    }

    for (const z of brennstoffzaehler) {
      const l = laeufeZaehler(z, von, bis);
      l.forEach(nimm);
      if (l.some((q) => q.waerme > 0)) mitWaerme = geschaetzt = true;
    }

    for (const geraet of passende) {
      if (geraet.aktiv && kannSchaetzen(geraet)) {
        for (const t of tage) {
          const w = solarWaermeTag(geraet, t, heute);
          if (w != null) {
            waermeKwh += w;
            mitWaerme = geschaetzt = true;
          }
        }
      }
    }

    stunden += aktiveZeiten.size / 4;
    for (const geraet of passende) {
      if (geraet.ueberModus) {
        mitWaerme = true;
        for (const row of aggregateWpKpiRaw(vonTag, bisTag, geraet.id)) {
          const ww = row.energieWwKwh ?? 0;
          stromKwh += ww;
          waermeKwh += row.waermeWwKwh ?? 0;
          stunden += row.wwH ?? 0;
          if (ww >= WP_TAG_KWH) tage.add(row.tag);
        }
      }
    }

    for (const t of tage) alleTage.add(t);
    zeilen.push({
      art,
      label: ARTEN[art].label,
      tage: tage.size,
      anteil: kalendertage > 0 ? (100 * tage.size) / kalendertage : 0,
      stromKwh,
      waermeKwh: mitWaerme ? waermeKwh : null,
      ...(geschaetzt ? { waermeGeschaetzt: true } : {}),
      stunden,
      auchHeizung: passende.some((x) => x.auchHeizung && !x.ueberModus),
      ...(passende.length ? {} : { ohneStrom: true }),
    });
  }

  const zeileVon = (art: WwArt) => zeilen.find((x) => x.art === art);
  return {
    von: vonTag,
    bis: bisTag,
    tageGesamt: alleTage.size,
    kalendertage,
    erzeuger: zeilen,
    tageWp: zeileVon("wp")?.tage ?? 0,
    tageHeizstab: zeileVon("heizstab")?.tage ?? 0,
    tageSolar: zeileVon("solar")?.tage ?? 0,
    anteilWp: zeileVon("wp")?.anteil ?? 0,
    anteilHeizstab: zeileVon("heizstab")?.anteil ?? 0,
    anteilSolar: zeileVon("solar")?.anteil ?? 0,
    energieHeizstabKwh: zeileVon("heizstab")?.stromKwh ?? 0,
    energieWpKwh: zeileVon("wp")?.stromKwh ?? 0,
    energieSolarKwh: zeileVon("solar")?.stromKwh ?? 0,
  };
}
