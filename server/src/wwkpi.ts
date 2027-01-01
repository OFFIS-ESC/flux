// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Kennzahlen der Warmwassererzeugung: an wie vielen Tagen lief welcher Erzeuger, wie viel Strom brauchte er und
// wie viel Wärme lieferte er. Welche Erzeuger es gibt, steht in warmwasser.ts.
import { wwViertelstunden, wwZaehler } from "./brennstoff.js";
import * as db from "./db.js";
import { ARTEN, erzeuger, speicher, speicherKwh, speicherVon, type Speicher, type WwGeraet } from "./warmwasser.js";
import { kannSchaetzen, solarWaermeTag } from "./solarwaerme.js";
import type { WwArt } from "./sources.js";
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

function laeufe(g: WwGeraet, von: string, bis: string): Lauf[] {
  const m = new Map<string, Lauf>();
  const hole = (ts: string) => {
    let l = m.get(ts);
    if (!l) m.set(ts, (l = { ts, laeuft: false, strom: 0, waerme: 0 }));
    return l;
  };

  for (const q of db.getConsumerViertelstunden(g.id, von, bis)) {
    const l = hole(q.ts);
    l.strom = q.verbrauch;
    if (q.verbrauch * 4000 > g.abW) l.laeuft = true;
  }

  if (g.mitWaerme) {
    for (const q of db.getWaermeViertelstunden(g.id, von, bis)) {
      const l = hole(q.ts);
      l.waerme = q.kwh;
      if (q.kwh > WAERME_VS_KWH) l.laeuft = true;
    }
  }

  return [...m.values()].sort((a, b) => a.ts.localeCompare(b.ts));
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

  for (const pt of punkte) {
    if (pt.aktiv) {
      if (start == null) {
        start = pt.ts;
      } else if (last != null && pt.ts - last > luecke) {
        out.push({ von: fmt(start), bis: fmt(last + dauer) });
        start = pt.ts;
      }

      last = pt.ts;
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
  const da = erzeuger().filter((g) => laedt(g.id));
  const zaehler = wwZaehler().filter((z) => laedt(z.src.bsErzeuger ?? z.id));
  const VS = 15 * 60 * 1000;
  const out: WwAktivitaet = {};
  for (const art of new Set([...da.filter((g) => !g.ueberModus).map((g) => g.art), ...zaehler.map((z) => z.wwArt)])) {
    const an = new Map<number, boolean>();
    for (const g of da) {
      if (g.art === art && !g.ueberModus) {
        for (const l of laeufe(g, vonTs, bisTs)) {
          const ms = Date.parse(l.ts);
          an.set(ms, l.laeuft || (an.get(ms) ?? false));
        }
      }
    }

    for (const z of zaehler) {
      if (z.wwArt === art) for (const l of laeufeZaehler(z, vonTs, bisTs)) an.set(Date.parse(l.ts), true);
    }
    // Zeitstempel ist das Ende der Viertelstunde
    out[art] = zuIntervallen(
      [...an.entries()].sort((a, b) => a[0] - b[0]).map(([ts, aktiv]) => ({ ts: ts - VS, aktiv })),
      VS,
      VS,
    );
  }

  const wps = da.filter((g) => g.ueberModus);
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
  const letzterBis = (l: number[], ms: number): number => {
    let a = 0;
    let b = l.length;
    while (a < b) {
      const m = (a + b) >> 1;
      if (l[m] <= ms) {
        a = m + 1;
      } else {
        b = m;
      }
    }

    return a - 1;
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
    const n = letzterBis(kompMs, tsMs);
    for (const k of [n, n + 1]) {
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
  const p = (n: number) => String(n).padStart(2, "0");
  const tagVon = (d: Date) => `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  const bis = `${tagVon(ende)}T00:00`;
  // Ein laufender Zeitraum zählt nur bis heute, künftige Tage noch nicht.
  const heute = tagVon(new Date());
  const bisEffektiv = bisTag > heute ? heute : bisTag;
  const a = Date.parse(`${vonTag}T12:00:00Z`);
  const b = Date.parse(`${bisEffektiv}T12:00:00Z`);
  const kalendertage = Number.isNaN(a) || Number.isNaN(b) || b < a ? 0 : Math.round((b - a) / 86400000) + 1;

  const da = erzeuger();
  const zaehler = wwZaehler();
  const alleTage = new Set<string>();
  const zeilen: WwZeile[] = [];
  for (const art of Object.keys(ARTEN) as WwArt[]) {
    const g = da.filter((x) => x.art === art);
    const bs = zaehler.filter((z) => z.wwArt === art);
    if (!g.length && !bs.length) continue;
    const tage = new Set<string>();
    const an = new Set<string>();
    let stromKwh = 0;
    let waermeKwh = 0;
    let stunden = 0;
    let mitWaerme = false;
    let geschaetzt = false;
    const nimm = (l: Lauf) => {
      stromKwh += l.strom;
      waermeKwh += l.waerme;
      if (l.laeuft) {
        an.add(l.ts);
        tage.add(tagVon(new Date(Date.parse(l.ts) - 900_000)));
      }
    };

    for (const x of g) {
      if (x.ueberModus) continue;
      if (x.mitWaerme) mitWaerme = true;
      const strom = x.art === "dle" && !x.mitWaerme;
      if (strom) mitWaerme = true; // Strom wird vollständig zu Wärme
      laeufe(x, von, bis).forEach((l) => nimm(strom ? { ...l, waerme: l.strom } : l));
    }

    for (const z of bs) {
      const l = laeufeZaehler(z, von, bis);
      l.forEach(nimm);
      if (l.some((q) => q.waerme > 0)) mitWaerme = geschaetzt = true;
    }

    for (const x of g) {
      if (x.aktiv && kannSchaetzen(x)) {
        for (const t of tage) {
          const w = solarWaermeTag(x, t, heute);
          if (w != null) {
            waermeKwh += w;
            mitWaerme = geschaetzt = true;
          }
        }
      }
    }

    stunden += an.size / 4;
    for (const x of g) {
      if (x.ueberModus) {
        mitWaerme = true;
        for (const row of aggregateWpKpiRaw(vonTag, bisTag, x.id)) {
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
      auchHeizung: g.some((x) => x.auchHeizung && !x.ueberModus),
      ...(g.length ? {} : { ohneStrom: true }),
    });
  }

  const z = (art: WwArt) => zeilen.find((x) => x.art === art);
  return {
    von: vonTag,
    bis: bisTag,
    tageGesamt: alleTage.size,
    kalendertage,
    erzeuger: zeilen,
    tageWp: z("wp")?.tage ?? 0,
    tageHeizstab: z("heizstab")?.tage ?? 0,
    tageSolar: z("solar")?.tage ?? 0,
    anteilWp: z("wp")?.anteil ?? 0,
    anteilHeizstab: z("heizstab")?.anteil ?? 0,
    anteilSolar: z("solar")?.anteil ?? 0,
    energieHeizstabKwh: z("heizstab")?.stromKwh ?? 0,
    energieWpKwh: z("wp")?.stromKwh ?? 0,
    energieSolarKwh: z("solar")?.stromKwh ?? 0,
  };
}
