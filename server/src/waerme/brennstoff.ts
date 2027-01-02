// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Brennstoffe und Fernwärme: Was wird verbraucht, was kostet es, wie viel ist noch da?
// Gespeichert wird die gemessene Menge (m³, l, kg, kWh). In Energie und Euro rechnet FLUX erst beim Auswerten um, damit
// ein nachgetragener Brennwert oder Preis auch rückwirkend stimmt. Die Strombilanz bleibt davon unberührt.
import { ueberWechsel } from "../strom/zaehler.js";
import * as db from "../db.js";
import { pickPeriode } from "../strom/periods.js";
import type { BrennstoffArt, SourceConfig, WwArt } from "../quellen/sources.js";
import type { BrennstoffWerte } from "../types.js";
import { erzeuger, speicherKwh, speicherVon, waermeerzeuger } from "./warmwasser.js";
import { bestaetigt, teilZu, versorgt } from "../anlage/stand.js";
import { feldMit, mitZweck, type Anzeige } from "../quellen/zuordnung.js";

// Vorgaben, alle in der Quelle änderbar. Der CO₂-Wert für Gas bezieht sich wie die Abrechnung auf den Brennwert.
// Nutzungsgrade sind Annahmen für übliche Anlagen.
export const BRENNSTOFFE: Record<
  BrennstoffArt,
  { label: string; einheit: string; kwhJe: number; co2: number; grad: number; vertrag: boolean }
> = {
  gas: { label: "Erdgas", einheit: "m³", kwhJe: 0, co2: 182, grad: 90, vertrag: true },
  fernwaerme: { label: "Fernwärme", einheit: "kWh", kwhJe: 1, co2: 280, grad: 100, vertrag: true },
  oel: { label: "Heizöl", einheit: "l", kwhJe: 10, co2: 266, grad: 85, vertrag: false },
  fluessiggas: { label: "Flüssiggas", einheit: "l", kwhJe: 6.6, co2: 239, grad: 90, vertrag: false },
  pellets: { label: "Pellets", einheit: "kg", kwhJe: 4.8, co2: 36, grad: 85, vertrag: false },
  // CO₂ wie bei den übrigen nach dem Infoblatt CO2-Faktoren des BAFA (Biomasse Holz, trocken: 0,027 t/MWh, 0,1126 t/t).
  // Der Heizwert von Hackschnitzeln gilt für etwa 30 % Wasser und ist wie die Nutzungsgrade eine Annahme.
  scheitholz: { label: "Scheitholz", einheit: "kg", kwhJe: 4.2, co2: 27, grad: 75, vertrag: false },
  hackschnitzel: { label: "Hackschnitzel", einheit: "kg", kwhJe: 3.4, co2: 27, grad: 80, vertrag: false },
};

const zwei = (n: number) => String(n).padStart(2, "0");
// Datum in Ortszeit als JJJJ-MM-TT.
export const tagIso = (d: Date) => `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`;

// Tage zu einem Datum addieren, auch negative.
export const plusTage = (tag: string, n: number) => {
  const [j, m, t] = tag.split("-").map(Number);
  return tagIso(new Date(j, m - 1, t + n));
};

// Tage von a bis b, unabhängig von der Zeitumstellung.
export const tageZwischen = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400_000);

// Alle Tage von bis, beide eingeschlossen.
export const alleTage = (von: string, bis: string) =>
  Array.from({ length: Math.max(0, tageZwischen(von, bis) + 1) }, (_, i) => plusTage(von, i));

const slotEnde = (ms: number) => {
  const d = new Date(Math.floor(ms / 900_000) * 900_000 + 900_000);
  return `${tagIso(d)}T${zwei(d.getHours())}:${zwei(d.getMinutes())}`;
};

export interface Zaehler {
  id: string;
  label: string;
  art: BrennstoffArt;
  einheit: string;
  messung: "zaehler" | "fuellstand" | "hand" | "laufzeit" | "leistung";
  geschaetzt: boolean;
  src: SourceConfig;
}

// Eingeschaltete Brennstoffquellen mit Art, Einheit und Messweise.
export function brennstoffZaehler(quellen: SourceConfig[] = db.loadSources()): Zaehler[] {
  return quellen
    .filter((s) => s.role === "brennstoff" && s.enabled !== false)
    .map((src) => {
      const art = src.bsArt && BRENNSTOFFE[src.bsArt] ? src.bsArt : "gas";
      const messung = src.bsMessung ?? "zaehler";
      return {
        id: src.id,
        label: src.label,
        art,
        einheit:
          art === "gas" && (src.bsEinheit === "kwh" || messung === "leistung") ? "kWh" : BRENNSTOFFE[art].einheit,
        messung,
        geschaetzt: ["hand", "laufzeit", "leistung"].includes(messung),
        src,
      };
    });
}

// Vertrag an einem Tag. null bei Brennstoffen, die geliefert werden.
export const vertragAm = (art: BrennstoffArt, tag: string): BrennstoffWerte | null =>
  BRENNSTOFFE[art].vertrag
    ? (pickPeriode(db.loadBrennstoffPerioden(art as "gas" | "fernwaerme"), tag)?.werte ?? null)
    : null;

const positiv = (v: unknown): number | null => (Number(v) > 0 ? Number(v) : null);

// Verträge je Tag nachzuschlagen heißt sonst, für jeden Tag die Einstellungen zu lesen.
export function vertraege(art: BrennstoffArt): (tag: string) => BrennstoffWerte | null {
  if (!BRENNSTOFFE[art].vertrag) return () => null;
  const l = db.loadBrennstoffPerioden(art as "gas" | "fernwaerme");
  return (tag) => pickPeriode(l, tag)?.werte ?? null;
}

// Kilowattstunden je Einheit des Zählers. Bei Gas Brennwert mal Zustandszahl aus dem Vertrag, 0 ohne diese Angaben.
export function kwhJe(z: Zaehler, v: BrennstoffWerte | null): number {
  if (z.art === "gas" && z.einheit === "kWh") return 1;
  if (z.art === "gas") return positiv(z.src.bsKwhJe) ?? (v?.brennwert ?? 0) * (v?.zustandszahl ?? 0);
  return z.art === "fernwaerme" ? 1 : (positiv(z.src.bsKwhJe) ?? BRENNSTOFFE[z.art].kwhJe);
}

// Boni gelten wie beim Strom als Gutschrift über die ersten 365 Tage ab Beginn des Zeitraums.
export function bonusJeTag(art: BrennstoffArt): (tag: string) => number {
  if (!BRENNSTOFFE[art].vertrag) return () => 0;
  const perioden = db.loadBrennstoffPerioden(art as "gas" | "fernwaerme");
  return (tag) => {
    const p = pickPeriode(perioden, tag);
    const n = p ? tageZwischen(p.gueltigAb, tag) : -1;
    return p && n >= 0 && n < 365
      ? ((Number(p.werte.sofortbonus) || 0) + (Number(p.werte.neukundenbonus) || 0)) / 365
      : 0;
  };
}

// Anteil des Brennstoffs, der als Wärme ankommt, 0 bis 1,1 (Brennwertnutzung bezogen auf den Heizwert).
export const nutzungsgrad = (z: Zaehler) =>
  Math.min(1.1, (positiv(z.src.bsNutzungsgrad) ?? BRENNSTOFFE[z.art].grad) / 100);

// CO₂ in Gramm je Kilowattstunde Brennstoff.
export const co2JeKwh = (z: Zaehler) =>
  z.src.bsCo2 != null && Number(z.src.bsCo2) >= 0 ? Number(z.src.bsCo2) : BRENNSTOFFE[z.art].co2;

// ---- Messen ---------------------------------------------------------------------
// Zählerstand: Die Differenz zum letzten Stand wird gebucht. Stand FLUX still, verteilt sie sich auf die Zeit
// dazwischen, damit der Verbrauch am richtigen Tag erscheint. Sprünge, die kein Hausanschluss leisten kann, zählen
// nicht.
const MAX_KW = 200;
const letzter = new Map<string, { stand: number; ts: number }>();
const leistung = new Map<string, { kw: number; ts: number; takt: number }>();
const hoeher = new Map<string, number>();
const spruenge = new Map<string, Array<{ ts: number; kwh: number }>>();
const gelesen = (id: string) => letzter.get(id) ?? db.getBrennstoffStand(id);
const heuteTag = () => tagIso(new Date());

function buche(id: string, menge: number, von: number, bis: number, ww: boolean | null): void {
  const teile: string[] = [];
  for (let t = Math.floor(Math.min(von, bis - 1) / 900_000) * 900_000; t < bis; t += 900_000) teile.push(slotEnde(t));
  const je = menge / teile.length;
  for (const ts of teile) db.addBrennstoff(ts, id, je, ww == null || teile.length > 2 ? null : ww ? je : 0);
}

// Neuen Zähler- oder Füllstand buchen. `warmwasser`: null heißt, der Zweck ist unbekannt.
export function verarbeiteBrennstoff(
  zaehler: Zaehler,
  stand: number,
  warmwasser: boolean | null = null,
  jetzt = Date.now(),
): void {
  if (
    !Number.isFinite(stand) ||
    stand < 0 ||
    (zaehler.messung !== "zaehler" && zaehler.messung !== "fuellstand") ||
    (zaehler.messung === "zaehler" && stand === 0)
  ) {
    return;
  }

  const vor = gelesen(zaehler.id);
  const merke = (s: number, dauerhaft: boolean) => {
    letzter.set(zaehler.id, { stand: s, ts: jetzt });
    if (dauerhaft) db.setBrennstoffStand(zaehler.id, s, jetzt);
  };
  if (!vor) return merke(stand, true);
  const neuerSlot = slotEnde(vor.ts) !== slotEnde(jetzt);
  const kwhJeEinheit = kwhJe(zaehler, vertragAm(zaehler.art, heuteTag())) || 1;
  const stunden = Math.max(0.25, (jetzt - vor.ts) / 3600_000);
  const moeglich = (m: number) => m * kwhJeEinheit <= MAX_KW * stunden;
  if (zaehler.messung === "zaehler") {
    const menge = stand - vor.stand;
    if (menge === 0) return merke(stand, neuerSlot);
    if (menge > 0 && moeglich(menge)) {
      buche(zaehler.id, menge, vor.ts, jetzt, warmwasser);
      // Leistung über die Sprünge der letzten Minute, weil Zähler oft nur alle paar Sekunden um 0,01 m³ weiterspringen.
      const alt = spruenge.get(zaehler.id) ?? [];
      const verlauf = alt.length && jetzt - alt[alt.length - 1].ts < 3600_000 ? alt : [];
      const davor = verlauf.length ? verlauf[verlauf.length - 1].ts : vor.ts;
      verlauf.push({ ts: jetzt, kwh: menge * kwhJeEinheit });
      while (verlauf.length > 2 && verlauf[1].ts <= jetzt - 60_000) verlauf.shift();
      spruenge.set(zaehler.id, verlauf);
      leistung.set(zaehler.id, {
        kw:
          verlauf.length < 2
            ? (menge * kwhJeEinheit) / Math.max(1 / 60, (jetzt - vor.ts) / 3600_000)
            : verlauf.slice(1).reduce((n, x) => n + x.kwh, 0) / Math.max(1 / 3600, (jetzt - verlauf[0].ts) / 3600_000),
        ts: jetzt,
        takt: jetzt - davor,
      });
    }

    return merke(stand, true); // auch nach Zählerwechsel
  }

  // Füllstand: Das Rauschen des Sensors darf nicht als Verbrauch zählen. Gebucht wird deshalb nur, was unter den bisher
  // tiefsten Stand fällt. Ein deutlicher Anstieg ist eine Lieferung, wenn er dreimal hintereinander gemessen wurde.
  if (stand < vor.stand) {
    hoeher.delete(zaehler.id);
    if (moeglich(vor.stand - stand)) buche(zaehler.id, vor.stand - stand, vor.ts, jetzt, warmwasser);
    return merke(stand, true);
  }

  if (stand > vor.stand + Math.max(20, vor.stand * 0.05)) {
    const n = (hoeher.get(zaehler.id) ?? 0) + 1;
    hoeher.set(zaehler.id, n);
    if (n >= 3) {
      hoeher.delete(zaehler.id);
      return merke(stand, true);
    }
  } else {
    hoeher.delete(zaehler.id);
  }

  merke(vor.stand, neuerSlot);
}

// Kein Brenner geht beliebig weit herunter: Läuft er, zählt mindestens die kleinste Leistung. Die Modulation reicht je
// nach Kessel von null oder von der kleinsten Stufe (bsNullIstMin) bis zur größten. Ob der Brenner bei 0 % läuft, sagt
// erst ein eigener Zustand. Ist der nicht bekannt, gilt 0 % als aus.
export function brennerKw(
  zaehler: Zaehler,
  wert: number | boolean,
  einheit: string,
  brennt: boolean | null = null,
): number {
  const zahl = Number(wert);
  const nenn = positiv(zaehler.src.bsLeistungKw) ?? 0;
  if (brennt === false) return 0;
  if (einheit === "W") return zahl / 1000;
  if (einheit === "kW") return zahl;
  if (einheit !== "%" && zahl <= 1) return zahl * nenn;
  const min = Math.min(nenn, positiv(zaehler.src.bsMinKw) ?? 0);
  const teil = Math.min(100, zahl) / 100;
  if (!(zahl > 0) && !brennt) return 0;
  return zaehler.src.bsNullIstMin ? min + (nenn - min) * teil : Math.max(min, nenn * teil);
}

// Läuft der Brenner? null, wenn kein eigener Zustand zugeordnet ist.
export const brennerZustand = (display: Anzeige[]): boolean | null => {
  const v = mitZweck(display, "brenner")?.value;
  return typeof v === "boolean" ? v : null;
};

// Nur der Brenner ist bekannt: Leistung in W oder kW, Modulation in % oder an und aus. FLUX rechnet daraus den
// Verbrauch. Nach einer Lücke zählen höchstens fünf Minuten, sonst liefe ein Kessel während eines Ausfalls weiter.
const zuletztBrenner = new Map<string, number>();

// Verbrauch aus der Brennerleistung seit dem letzten Aufruf buchen.
export function verarbeiteBrenner(
  zaehler: Zaehler,
  wert: number | boolean,
  einheit: string,
  warmwasser: boolean | null = null,
  jetzt = Date.now(),
  brennt: boolean | null = null,
): void {
  const zahl = Number(wert);
  if (!Number.isFinite(zahl) || zahl < 0) return;
  const kw = brennerKw(zaehler, wert, einheit, brennt);
  if (kw > MAX_KW) return;
  const vor = zuletztBrenner.get(zaehler.id);
  const kwhJeEinheit = kwhJe(zaehler, vertragAm(zaehler.art, heuteTag()));
  zuletztBrenner.set(zaehler.id, jetzt);
  leistung.set(zaehler.id, { kw, ts: jetzt, takt: 0 });
  if (vor == null || kw === 0 || !(kwhJeEinheit > 0)) return;
  const beginn = Math.max(vor, jetzt - 300_000);
  if (jetzt > beginn) buche(zaehler.id, (kw * (jetzt - beginn)) / 3600_000 / kwhJeEinheit, beginn, jetzt, warmwasser);
}

// Welcher Messwert ist der Zähler? Der erste, der nach Menge aussieht. Temperaturen und Zustände stehen nur daneben.
// Fehlt der Zähler gerade, darf keiner davon einspringen.
export function hauptwert(
  src: SourceConfig,
  display: Anzeige[],
): { label: string; value: number | boolean; unit: string } | null {
  const d = mitZweck(display, "haupt");
  if (!d) return null;
  const v = typeof d.value === "string" ? (d.value.trim() === "" ? NaN : Number(d.value)) : d.value;
  if (typeof v === "boolean") return src.bsMessung === "leistung" ? { ...d, value: v } : null;
  if (Number.isFinite(v)) return { ...d, value: v };
  return null;
}

// Merkstand einer Quelle verwerfen, etwa nach dem Löschen.
export function vergiss(id: string): void {
  zuletztBrenner.delete(id);
  letzter.delete(id);
  leistung.delete(id);
  spruenge.delete(id);
  hoeher.delete(id);
}

// ---- Verbrauch je Tag -----------------------------------------------------------
export interface TagVerbrauch {
  menge: number;
  ww: number | null;
}

// Laufzeit des Kessels: läuft er in einer Viertelstunde, zählt die eingetragene Leistung.
function ausLaufzeit(z: Zaehler, vonTs: string, bisTs: string, je: number): Array<{ ts: string; menge: number }> {
  const kw = positiv(z.src.bsLeistungKw);
  const g = z.src.bsErzeuger ? waermeerzeuger().find((x) => x.id === z.src.bsErzeuger) : null;
  if (!kw || !z.src.bsErzeuger || !(je > 0)) return [];
  const ab = g?.abW ?? 25;
  return db
    .getConsumerViertelstunden(z.src.bsErzeuger, vonTs, bisTs)
    .filter((q) => q.verbrauch * 4000 > ab)
    .map((q) => ({ ts: q.ts, menge: (kw * 0.25) / je }));
}

// Zwischen zwei Ablesungen verteilt sich der Verbrauch nach der Außentemperatur, dazu ein gleichbleibender Teil für
// Warmwasser. Ohne Wetterdaten zählt jeder Tag gleich.
const HEIZGRENZE = 15,
  SOCKEL_K = 1.5;

function ausAblesungen(zaehler: Zaehler, von: string, bis: string): Map<string, number> {
  const ablesungen = BRENNSTOFFE[zaehler.art].vertrag
    ? ueberWechsel(zaehler.id, db.getAblesungen(zaehler.id))
    : db.getAblesungen(zaehler.id);
  const out = new Map<string, number>();
  for (let i = 1; i < ablesungen.length; i++) {
    const vorige = ablesungen[i - 1];
    const naechste = ablesungen[i];
    const tage = alleTage(vorige.tag, plusTage(naechste.tag, -1));
    const menge = zaehler.src.bsArt && !BRENNSTOFFE[zaehler.art].vertrag ? null : naechste.stand - vorige.stand;
    if (naechste.tag <= von || vorige.tag > bis || !tage.length) continue;
    // Ein Vorrat nimmt ab, ein Zähler zu. Lieferungen dazwischen gehören zum Verbrauch dazu.
    const verbrauchteMenge =
      menge ??
      vorige.stand -
        naechste.stand +
        db
          .getLieferungen(zaehler.art)
          .filter((l) => l.tag >= vorige.tag && l.tag < naechste.tag)
          .reduce((s, l) => s + l.menge, 0);

    if (!(verbrauchteMenge > 0)) continue;
    const temperaturen = db.getTagesmittelTemperatur(vorige.tag, naechste.tag);
    const mitTemp = tage.every((d) => temperaturen.has(d));
    const gewichte = tage.map((d) => (mitTemp ? Math.max(0, HEIZGRENZE - temperaturen.get(d)!) + SOCKEL_K : 1));
    const summe = gewichte.reduce((s, v) => s + v, 0);
    tage.forEach((d, k) => {
      if (d >= von && d <= bis) out.set(d, (out.get(d) ?? 0) + (verbrauchteMenge * gewichte[k]) / summe);
    });
  }

  return out;
}

// Menge je Tag in der Einheit des Zählers, gleich wie gemessen wird. ww ist der Anteil für Warmwasser.
export function verbrauchJeTag(zaehler: Zaehler, von: string, bis: string): Map<string, TagVerbrauch> {
  const out = new Map<string, TagVerbrauch>();
  const anfang = db.dayBounds(von).von;
  const ende = db.dayBounds(bis).bis;
  if (zaehler.messung === "hand") {
    for (const [t, menge] of ausAblesungen(zaehler, von, bis)) out.set(t, { menge, ww: null });
  } else if (zaehler.messung === "laufzeit") {
    const vertragFuer = vertraege(zaehler.art);
    for (const r of ausLaufzeit(zaehler, anfang, ende, kwhJe(zaehler, vertragFuer(bis)))) {
      const t = tagIso(new Date(Date.parse(r.ts) - 60_000));
      const x = out.get(t);
      if (x) {
        x.menge += r.menge;
      } else {
        out.set(t, { menge: r.menge, ww: null });
      }
    }
  } else {
    for (const r of db.getBrennstoffTage(zaehler.id, anfang, ende)) out.set(r.tag, { menge: r.menge, ww: r.ww });
  }

  teileAuf(zaehler, out, von, bis);
  return out;
}

// ---- Heizung oder Warmwasser? ----------------------------------------------------
// Meldet die Quelle oder ihr Kessel, dass gerade Warmwasser bereitet wird? `null`: nicht zugeordnet.
export function machtWarmwasser(eigene: Anzeige[], kessel: Anzeige[] = []): boolean | null {
  const v = (mitZweck(eigene, "wwBetrieb") ?? mitZweck(kessel, "wwBetrieb"))?.value;
  return typeof v === "boolean" ? v : null;
}

// Das Feld, in dem die Quelle Warmwasserbetrieb meldet.
export const wwFeld = (s: SourceConfig) => feldMit(s, "wwBetrieb");

// Ein Brennstoffzähler, der Warmwasserbetrieb kennt, ist selbst ein Erzeuger. Hängt an ihm ein Kessel als eigenes
// Gerät, zählt der.
const WW_ARTEN: Record<BrennstoffArt, WwArt> = {
  gas: "gas",
  fluessiggas: "gas",
  oel: "oel",
  pellets: "sonstig",
  scheitholz: "sonstig",
  hackschnitzel: "sonstig",
  fernwaerme: "fernwaerme",
};

// Brennstoffzähler, die als Erzeuger von Warmwasser zählen.
export function wwZaehler(quellen: SourceConfig[] = db.loadSources()): Array<Zaehler & { wwArt: WwArt }> {
  const geraete = new Set(erzeuger(quellen).map((e) => e.id));
  return brennstoffZaehler(quellen)
    .filter(
      (z) =>
        ["zaehler", "fuellstand", "leistung"].includes(z.messung) &&
        !geraete.has(z.src.bsErzeuger ?? "") &&
        wwFeld(z.src),
    )
    .map((z) => ({ ...z, wwArt: WW_ARTEN[z.art] }));
}

// Viertelstunden, in denen Brennstoff für Warmwasser gebucht wurde, mit der gelieferten Wärme. `null`: Der Brennwert
// fehlt noch.
export function wwViertelstunden(
  zaehler: Zaehler,
  von: string,
  bis: string,
): Array<{ ts: string; kwh: number | null }> {
  const vertragFuer = vertraege(zaehler.art);
  const grad = nutzungsgrad(zaehler);
  return db
    .getBrennstoffVs(zaehler.id, von, bis)
    .filter((r) => (r.ww ?? 0) > 0)
    .map((r) => {
      const je = kwhJe(zaehler, vertragFuer(tagIso(new Date(Date.parse(r.ts) - 60_000))));
      return { ts: r.ts, kwh: je > 0 ? r.ww! * je * grad : null };
    });
}

// Genommen wird die beste vorhandene Angabe: Kessel nur für Warmwasser, gemeldete Betriebsart (schon beim Messen
// gebucht), Anstieg der Speichertemperatur, während der Kessel läuft, und zuletzt der eingetragene Anteil.
function teileAuf(zaehler: Zaehler, tage: Map<string, TagVerbrauch>, von: string, bis: string): void {
  if (![...tage.values()].some((x) => x.ww == null)) return;
  const geraet = zaehler.src.bsErzeuger ? waermeerzeuger().find((x) => x.id === zaehler.src.bsErzeuger) : null;
  const fest =
    zaehler.src.bsWwAnteil != null && Number(zaehler.src.bsWwAnteil) >= 0
      ? Math.min(100, Number(zaehler.src.bsWwAnteil)) / 100
      : null;
  // Laut Modell nur für die Heizung da: nichts davon ist Warmwasser.
  const anlage = bestaetigt();
  const teil = anlage && (teilZu(anlage, zaehler.id) ?? teilZu(anlage, zaehler.src.bsErzeuger ?? ""));
  const versorgung = anlage && teil ? versorgt(anlage, teil) : null;
  if (versorgung && !versorgung.warmwasser && fest == null) {
    for (const x of tage.values()) x.ww ??= 0;
    return;
  }
  if (versorgung ? !versorgung.heizung : geraet && !geraet.auchHeizung) {
    for (const x of tage.values()) x.ww ??= x.menge;
    return;
  }
  if (geraet && fest == null && !zaehler.geschaetzt) {
    const sp = ausSpeicher(zaehler, von, bis);
    if (sp) {
      for (const [t, x] of tage) x.ww ??= Math.min(x.menge, sp.get(t) ?? 0);
      return;
    }
  }

  if (fest != null) for (const x of tage.values()) x.ww ??= x.menge * fest;
}

function ausSpeicher(zaehler: Zaehler, von: string, bis: string): Map<string, number> | null {
  const anfang = db.dayBounds(von).von;
  const ende = db.dayBounds(bis).bis;
  const speicher = speicherVon(zaehler.src.bsErzeuger ?? zaehler.id);
  const temp = db.getWarmwasser(anfang, ende, speicher.id);
  if (temp.length < 2) return null;
  const waermeJeEinheit = kwhJe(zaehler, vertragAm(zaehler.art, bis)) * nutzungsgrad(zaehler);
  if (!(waermeJeEinheit > 0)) return null;
  // Läuft gleichzeitig ein anderer Erzeuger, ist der Anstieg nicht dem Kessel zuzuordnen.
  const andere = new Set<string>();
  for (const e of erzeuger()) {
    if (e.id !== zaehler.src.bsErzeuger && e.aktiv && speicherVon(e.id).id === speicher.id) {
      for (const q of db.getConsumerViertelstunden(e.id, anfang, ende))
        if (q.verbrauch * 4000 > e.abW) andere.add(q.ts);
    }
  }

  const verbrauch = new Map(db.getBrennstoffVs(zaehler.id, anfang, ende).map((r) => [r.ts, r.menge]));
  const anstieg = new Map<string, number>();
  let vor: number | null = null;
  for (const t of temp) {
    const k = speicherKwh(t.tankUp, t.tankDown, speicher);
    if (k != null && vor != null && k > vor) {
      const s = slotEnde(Date.parse(t.ts.replace(" ", "T")));
      anstieg.set(s, (anstieg.get(s) ?? 0) + k - vor);
    }
    if (k != null) vor = k;
  }

  const out = new Map<string, number>();
  for (const [ts, k] of anstieg) {
    const m = verbrauch.get(ts);
    if (!m || andere.has(ts)) continue;
    const t = tagIso(new Date(Date.parse(ts) - 60_000));
    out.set(t, (out.get(t) ?? 0) + Math.min(m, k / waermeJeEinheit));
  }

  return out;
}

// ---- Lieferungen und Vorrat --------------------------------------------------------
// Im Tank mischt sich alte und neue Ware. Verbraucht wird deshalb zum gleitenden Durchschnittspreis des Inhalts.
export interface Abschnitt {
  ab: string;
  euroJe: number;
  bestand: number;
}

// Durchschnittspreis des Lagerinhalts nach jeder Lieferung, in Euro je Einheit.
export function preisVerlauf(art: BrennstoffArt, zaehler = brennstoffZaehler()): Abschnitt[] {
  const lieferungen = db.getLieferungen(art);
  const zaehlerliste = zaehler.filter((x) => x.art === art);
  const out: Abschnitt[] = [];
  for (const lieferung of lieferungen) {
    const vor = out[out.length - 1];
    let rest = 0;
    if (vor) {
      const bis = plusTage(lieferung.tag, -1);
      rest = Math.max(
        0,
        vor.bestand - (bis >= vor.ab ? zaehlerliste.reduce((s, x) => s + summeMenge(x, vor.ab, bis), 0) : 0),
      );
    }
    out.push({
      ab: lieferung.tag,
      bestand: rest + lieferung.menge,
      euroJe:
        rest + lieferung.menge > 0 ? (rest * (vor?.euroJe ?? 0) + lieferung.betrag) / (rest + lieferung.menge) : 0,
    });
  }

  return out;
}

const summeMenge = (z: Zaehler, von: string, bis: string) =>
  [...verbrauchJeTag(z, von, bis).values()].reduce((s, x) => s + x.menge, 0);

// Vor der ersten Lieferung gilt deren Preis, damit alte Tage nicht kostenlos erscheinen.
export const preisAmTag = (l: Abschnitt[], tag: string): number | null =>
  l.length ? (l.filter((x) => x.ab <= tag).pop() ?? l[0]).euroJe : null;

export interface Vorrat {
  art: BrennstoffArt;
  label: string;
  einheit: string;
  menge: number;
  geschaetzt: boolean;
  jeTag: number | null;
  reichweiteTage: number | null;
  euroJe: number | null;
}

// Was noch im Lager ist und wie lange es reicht, je Brennstoff.
export function vorraete(zaehler = brennstoffZaehler()): Vorrat[] {
  const heute = heuteTag();
  return [...new Set(zaehler.filter((z) => !BRENNSTOFFE[z.art].vertrag).map((z) => z.art))].flatMap((art): Vorrat[] => {
    const zaehlerliste = zaehler.filter((x) => x.art === art);
    const pegel = zaehlerliste
      .filter((x) => x.messung === "fuellstand")
      .map((x) => gelesen(x.id)?.stand)
      .filter((x): x is number => x != null);
    const abschnitte = preisVerlauf(art, zaehler);
    const abschnitt = abschnitte[abschnitte.length - 1];
    let menge: number;
    if (pegel.length) {
      menge = pegel.reduce((s, x) => s + x, 0);
    } else {
      const hand = zaehlerliste.filter((x) => x.messung === "hand").flatMap((x) => db.getAblesungen(x.id).slice(-1));
      if (hand.length) {
        menge =
          hand.reduce((s, x) => s + x.stand, 0) +
          db
            .getLieferungen(art)
            .filter((d) => d.tag >= hand[0].tag)
            .reduce((s, d) => s + d.menge, 0);
      } else if (abschnitt) {
        menge = Math.max(
          0,
          abschnitt.bestand - zaehlerliste.reduce((s, x) => s + summeMenge(x, abschnitt.ab, heute), 0),
        );
      } else {
        return [];
      }
    }

    // Reichweite wie in den letzten 30 vollen Tagen, gezählt ab dem ersten Messwert.
    const ende = plusTage(heute, -1);
    const erster = zaehlerliste
      .map((x) => db.getErsterBrennstoffTag(x.id))
      .filter((x): x is string => !!x)
      .sort()[0];
    const von = erster && erster > plusTage(ende, -29) ? erster : plusTage(ende, -29);
    const tage = tageZwischen(von, ende) + 1;
    const jeTag = erster && tage >= 3 ? zaehlerliste.reduce((s, x) => s + summeMenge(x, von, ende), 0) / tage : null;
    return [
      {
        art,
        label: BRENNSTOFFE[art].label,
        einheit: BRENNSTOFFE[art].einheit,
        menge,
        geschaetzt: !pegel.length,
        jeTag,
        reichweiteTage: jeTag && jeTag > 0 ? Math.floor(menge / jeTag) : null,
        euroJe: preisAmTag(abschnitte, heute),
      },
    ];
  });
}

// Bestand der letzten Tage, rückwärts gerechnet aus dem heutigen.
export function bestandVerlauf(
  vorrat: Vorrat,
  von: string,
  zaehler = brennstoffZaehler(),
): Array<{ tag: string; menge: number; geliefert: number }> {
  const heute = heuteTag();
  const zaehlerliste = zaehler.filter((x) => x.art === vorrat.art);
  const jeZaehler = zaehlerliste.map((x) => verbrauchJeTag(x, von, heute));
  const lief = db.getLieferungen(vorrat.art);
  let menge = vorrat.menge;
  const out: Array<{ tag: string; menge: number; geliefert: number }> = [];
  for (const tag of alleTage(von, heute).reverse()) {
    const g = lief.filter((l) => l.tag === tag).reduce((s, l) => s + l.menge, 0);
    out.push({ tag, menge: Math.max(0, menge), geliefert: g });
    menge += jeZaehler.reduce((s, x) => s + (x.get(tag)?.menge ?? 0), 0) - g;
  }

  return out.reverse();
}

// ---- Kosten -------------------------------------------------------------------------
const tageImMonat = (tag: string) => {
  const [j, m] = tag.split("-").map(Number);
  return new Date(j, m, 0).getDate();
};

export interface TagBrennstoff {
  tag: string;
  menge: number;
  kwh: number;
  wwKwh: number | null;
  kosten: number | null;
  grund: number;
  bonus: number;
  co2Kg: number;
}

// `erster`: Den Grundpreis trägt je Vertrag nur ein Zähler.
export function tageskosten(
  brennstoffzaehler: Zaehler,
  von: string,
  bis: string,
  zaehler = brennstoffZaehler(),
): TagBrennstoff[] {
  const vertragFuer = vertraege(brennstoffzaehler.art);
  const bonus = bonusJeTag(brennstoffzaehler.art);
  const abschnitte = BRENNSTOFFE[brennstoffzaehler.art].vertrag ? [] : preisVerlauf(brennstoffzaehler.art, zaehler);
  const mengen = verbrauchJeTag(brennstoffzaehler, von, bis);
  const traegt = zaehler.find((x) => x.art === brennstoffzaehler.art)?.id === brennstoffzaehler.id;
  const ersterTag =
    db.getErsterBrennstoffTag(brennstoffzaehler.id) ?? (mengen.size ? [...mengen.keys()].sort()[0] : null);
  const heute = heuteTag();
  const co2 = co2JeKwh(brennstoffzaehler);
  if (!ersterTag) return [];
  return alleTage(von > ersterTag ? von : ersterTag, bis < heute ? bis : heute).map((tag) => {
    const brennstoffWerte = vertragFuer(tag);
    const kwhJeEinheit = kwhJe(brennstoffzaehler, brennstoffWerte);
    const tagVerbrauch = mengen.get(tag) ?? { menge: 0, ww: null };
    const kwh = tagVerbrauch.menge * kwhJeEinheit;
    const stueck = brennstoffWerte
      ? brennstoffWerte.arbeitspreisCt > 0
        ? brennstoffWerte.arbeitspreisCt / 100
        : null
      : (() => {
          const e = preisAmTag(abschnitte, tag);
          return e != null && kwhJeEinheit > 0 ? e / kwhJeEinheit : null;
        })();

    return {
      tag,
      menge: tagVerbrauch.menge,
      kwh,
      wwKwh: tagVerbrauch.ww == null ? null : tagVerbrauch.ww * kwhJeEinheit,
      kosten: stueck == null ? null : kwh * stueck,
      grund:
        brennstoffWerte && traegt
          ? (brennstoffWerte.grundpreisMonat || 0) / tageImMonat(tag) +
            ((brennstoffWerte.leistungspreisJahr || 0) * (brennstoffWerte.anschlussKw || 0)) / 365
          : 0,
      bonus: traegt ? bonus(tag) : 0,
      co2Kg: (kwh * co2) / 1000,
    };
  });
}

// Was eine Kilowattstunde Wärme aus diesem Brennstoff heute kostet, ohne Grundpreis.
export function waermepreisCt(z: Zaehler, zaehler = brennstoffZaehler()): number | null {
  const heute = heuteTag();
  const w = vertragAm(z.art, heute);
  const g = nutzungsgrad(z);
  if (w) return w.arbeitspreisCt > 0 ? w.arbeitspreisCt / g : null;
  const e = preisAmTag(preisVerlauf(z.art, zaehler), heute);
  const je = kwhJe(z, null);
  return e != null && je > 0 ? (e * 100) / je / g : null;
}

// ---- Gerade jetzt ---------------------------------------------------------------------
export interface BrennstoffLive {
  id: string;
  label: string;
  art: BrennstoffArt;
  einheit: string;
  kw: number | null;
  heuteMenge: number | null;
  heuteKwh: number | null;
  heuteKosten: number | null;
  vorrat: number | null;
  reichweiteTage: number | null;
}

let liveCache: { ts: number; w: BrennstoffLive[] } | null = null;

// Aktuelle Leistung und heutige Werte aller Brennstoffzähler. Gilt zehn Sekunden.
export function brennstoffLive(leistungW: (id: string) => number = () => 0, jetzt = Date.now()): BrennstoffLive[] {
  if (liveCache && jetzt - liveCache.ts < 10_000 && jetzt >= liveCache.ts) return liveCache.w;
  const alle = brennstoffZaehler();
  if (!alle.length) {
    liveCache = { ts: jetzt, w: [] };
    return [];
  }
  const heute = tagIso(new Date(jetzt));
  const alleVorraete = vorraete(alle);
  const brennstoffe = alle.map((zaehler): BrennstoffLive => {
    const leistungswert = leistung.get(zaehler.id);
    const tageswerte = zaehler.messung === "hand" ? null : (tageskosten(zaehler, heute, heute, alle)[0] ?? null);
    const vorrat = alleVorraete.find((x) => x.art === zaehler.art);
    const geraet = zaehler.src.bsErzeuger ? waermeerzeuger().find((x) => x.id === zaehler.src.bsErzeuger) : null;
    // Bleibt der Zähler länger stehen als zwischen den letzten Schritten, ist der Brenner aus.
    const kw =
      zaehler.messung === "laufzeit"
        ? zaehler.src.bsErzeuger && leistungW(zaehler.src.bsErzeuger) > (geraet?.abW ?? 25)
          ? positiv(zaehler.src.bsLeistungKw)
          : 0
        : zaehler.messung === "zaehler"
          ? leistungswert && jetzt - leistungswert.ts < Math.max(180_000, 2 * leistungswert.takt)
            ? leistungswert.kw
            : gelesen(zaehler.id)
              ? 0
              : null
          : zaehler.messung === "leistung"
            ? leistungswert && jetzt - leistungswert.ts < 300_000
              ? leistungswert.kw
              : null
            : null;

    return {
      id: zaehler.id,
      label: zaehler.label,
      art: zaehler.art,
      einheit: zaehler.einheit,
      kw,
      heuteMenge: tageswerte?.menge ?? null,
      heuteKwh: tageswerte?.kwh ?? null,
      heuteKosten: tageswerte?.kosten ?? null,
      vorrat: vorrat?.menge ?? null,
      reichweiteTage: vorrat?.reichweiteTage ?? null,
    };
  });

  liveCache = { ts: jetzt, w: brennstoffe };
  return brennstoffe;
}

// Zwischenstand verwerfen, damit geänderte Einstellungen sofort zu sehen sind.
export const neuRechnen = () => {
  liveCache = null;
};
