// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Brennstoffe und Fernwärme: Was wird verbraucht, was kostet es, wie viel ist noch da?
// Gespeichert wird die gemessene Menge (m³, l, kg, kWh). In Energie und Euro rechnet FLUX erst beim Auswerten um, damit
// ein nachgetragener Brennwert oder Preis auch rückwirkend stimmt. Die Strombilanz bleibt davon unberührt.
import { ueberWechsel } from "./zaehler.js";
import * as db from "./db.js";
import { pickPeriode } from "./periods.js";
import type { BrennstoffArt, SourceConfig, WwArt } from "./sources.js";
import type { BrennstoffWerte } from "./types.js";
import { erzeuger, speicherKwh, speicherVon, waermeerzeuger } from "./warmwasser.js";
import { bestaetigt, teilZu, versorgt } from "./anlage/stand.js";
import { feldMit, mitZweck, type Anzeige } from "./zuordnung.js";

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
  const l = db.loadBrennstoffPerioden(art as "gas" | "fernwaerme");
  return (tag) => {
    const p = pickPeriode(l, tag);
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
  z: Zaehler,
  stand: number,
  warmwasser: boolean | null = null,
  jetzt = Date.now(),
): void {
  if (
    !Number.isFinite(stand) ||
    stand < 0 ||
    (z.messung !== "zaehler" && z.messung !== "fuellstand") ||
    (z.messung === "zaehler" && stand === 0)
  ) {
    return;
  }

  const vor = gelesen(z.id);
  const merke = (s: number, dauerhaft: boolean) => {
    letzter.set(z.id, { stand: s, ts: jetzt });
    if (dauerhaft) db.setBrennstoffStand(z.id, s, jetzt);
  };
  if (!vor) return merke(stand, true);
  const neuerSlot = slotEnde(vor.ts) !== slotEnde(jetzt);
  const je = kwhJe(z, vertragAm(z.art, heuteTag())) || 1;
  const h = Math.max(0.25, (jetzt - vor.ts) / 3600_000);
  const moeglich = (m: number) => m * je <= MAX_KW * h;
  if (z.messung === "zaehler") {
    const m = stand - vor.stand;
    if (m === 0) return merke(stand, neuerSlot);
    if (m > 0 && moeglich(m)) {
      buche(z.id, m, vor.ts, jetzt, warmwasser);
      // Leistung über die Sprünge der letzten Minute, weil Zähler oft nur alle paar Sekunden um 0,01 m³ weiterspringen.
      const alt = spruenge.get(z.id) ?? [];
      const l = alt.length && jetzt - alt[alt.length - 1].ts < 3600_000 ? alt : [];
      const davor = l.length ? l[l.length - 1].ts : vor.ts;
      l.push({ ts: jetzt, kwh: m * je });
      while (l.length > 2 && l[1].ts <= jetzt - 60_000) l.shift();
      spruenge.set(z.id, l);
      leistung.set(z.id, {
        kw:
          l.length < 2
            ? (m * je) / Math.max(1 / 60, (jetzt - vor.ts) / 3600_000)
            : l.slice(1).reduce((n, x) => n + x.kwh, 0) / Math.max(1 / 3600, (jetzt - l[0].ts) / 3600_000),
        ts: jetzt,
        takt: jetzt - davor,
      });
    }

    return merke(stand, true); // auch nach Zählerwechsel
  }

  // Füllstand: Das Rauschen des Sensors darf nicht als Verbrauch zählen. Gebucht wird deshalb nur, was unter den bisher
  // tiefsten Stand fällt. Ein deutlicher Anstieg ist eine Lieferung, wenn er dreimal hintereinander gemessen wurde.
  if (stand < vor.stand) {
    hoeher.delete(z.id);
    if (moeglich(vor.stand - stand)) buche(z.id, vor.stand - stand, vor.ts, jetzt, warmwasser);
    return merke(stand, true);
  }

  if (stand > vor.stand + Math.max(20, vor.stand * 0.05)) {
    const n = (hoeher.get(z.id) ?? 0) + 1;
    hoeher.set(z.id, n);
    if (n >= 3) {
      hoeher.delete(z.id);
      return merke(stand, true);
    }
  } else {
    hoeher.delete(z.id);
  }

  merke(vor.stand, neuerSlot);
}

// Kein Brenner geht beliebig weit herunter: Läuft er, zählt mindestens die kleinste Leistung. Die Modulation reicht je
// nach Kessel von null oder von der kleinsten Stufe (bsNullIstMin) bis zur größten. Ob der Brenner bei 0 % läuft, sagt
// erst ein eigener Zustand. Ist der nicht bekannt, gilt 0 % als aus.
export function brennerKw(z: Zaehler, wert: number | boolean, einheit: string, brennt: boolean | null = null): number {
  const n = Number(wert);
  const nenn = positiv(z.src.bsLeistungKw) ?? 0;
  if (brennt === false) return 0;
  if (einheit === "W") return n / 1000;
  if (einheit === "kW") return n;
  if (einheit !== "%" && n <= 1) return n * nenn;
  const min = Math.min(nenn, positiv(z.src.bsMinKw) ?? 0);
  const teil = Math.min(100, n) / 100;
  if (!(n > 0) && !brennt) return 0;
  return z.src.bsNullIstMin ? min + (nenn - min) * teil : Math.max(min, nenn * teil);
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
  z: Zaehler,
  wert: number | boolean,
  einheit: string,
  warmwasser: boolean | null = null,
  jetzt = Date.now(),
  brennt: boolean | null = null,
): void {
  const n = Number(wert);
  if (!Number.isFinite(n) || n < 0) return;
  const kw = brennerKw(z, wert, einheit, brennt);
  if (kw > MAX_KW) return;
  const vor = zuletztBrenner.get(z.id);
  const je = kwhJe(z, vertragAm(z.art, heuteTag()));
  zuletztBrenner.set(z.id, jetzt);
  leistung.set(z.id, { kw, ts: jetzt, takt: 0 });
  if (vor == null || kw === 0 || !(je > 0)) return;
  const ab = Math.max(vor, jetzt - 300_000);
  if (jetzt > ab) buche(z.id, (kw * (jetzt - ab)) / 3600_000 / je, ab, jetzt, warmwasser);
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
  return typeof v === "boolean"
    ? src.bsMessung === "leistung"
      ? { ...d, value: v }
      : null
    : Number.isFinite(v)
      ? { ...d, value: v }
      : null;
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

function ausAblesungen(z: Zaehler, von: string, bis: string): Map<string, number> {
  const a = BRENNSTOFFE[z.art].vertrag ? ueberWechsel(z.id, db.getAblesungen(z.id)) : db.getAblesungen(z.id);
  const out = new Map<string, number>();
  for (let i = 1; i < a.length; i++) {
    const x = a[i - 1];
    const y = a[i];
    const tage = alleTage(x.tag, plusTage(y.tag, -1));
    const menge = z.src.bsArt && !BRENNSTOFFE[z.art].vertrag ? null : y.stand - x.stand;
    if (y.tag <= von || x.tag > bis || !tage.length) continue;
    // Ein Vorrat nimmt ab, ein Zähler zu. Lieferungen dazwischen gehören zum Verbrauch dazu.
    const m =
      menge ??
      x.stand -
        y.stand +
        db
          .getLieferungen(z.art)
          .filter((l) => l.tag >= x.tag && l.tag < y.tag)
          .reduce((s, l) => s + l.menge, 0);

    if (!(m > 0)) continue;
    const t = db.getTagesmittelTemperatur(x.tag, y.tag);
    const mitTemp = tage.every((d) => t.has(d));
    const g = tage.map((d) => (mitTemp ? Math.max(0, HEIZGRENZE - t.get(d)!) + SOCKEL_K : 1));
    const summe = g.reduce((s, v) => s + v, 0);
    tage.forEach((d, k) => {
      if (d >= von && d <= bis) out.set(d, (out.get(d) ?? 0) + (m * g[k]) / summe);
    });
  }

  return out;
}

// Menge je Tag in der Einheit des Zählers, gleich wie gemessen wird. ww ist der Anteil für Warmwasser.
export function verbrauchJeTag(z: Zaehler, von: string, bis: string): Map<string, TagVerbrauch> {
  const out = new Map<string, TagVerbrauch>();
  const a = db.dayBounds(von).von;
  const b = db.dayBounds(bis).bis;
  if (z.messung === "hand") {
    for (const [t, menge] of ausAblesungen(z, von, bis)) out.set(t, { menge, ww: null });
  } else if (z.messung === "laufzeit") {
    const v = vertraege(z.art);
    for (const r of ausLaufzeit(z, a, b, kwhJe(z, v(bis)))) {
      const t = tagIso(new Date(Date.parse(r.ts) - 60_000));
      const x = out.get(t);
      if (x) {
        x.menge += r.menge;
      } else {
        out.set(t, { menge: r.menge, ww: null });
      }
    }
  } else {
    for (const r of db.getBrennstoffTage(z.id, a, b)) out.set(r.tag, { menge: r.menge, ww: r.ww });
  }

  teileAuf(z, out, von, bis);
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
export function wwViertelstunden(z: Zaehler, von: string, bis: string): Array<{ ts: string; kwh: number | null }> {
  const v = vertraege(z.art);
  const grad = nutzungsgrad(z);
  return db
    .getBrennstoffVs(z.id, von, bis)
    .filter((r) => (r.ww ?? 0) > 0)
    .map((r) => {
      const je = kwhJe(z, v(tagIso(new Date(Date.parse(r.ts) - 60_000))));
      return { ts: r.ts, kwh: je > 0 ? r.ww! * je * grad : null };
    });
}

// Genommen wird die beste vorhandene Angabe: Kessel nur für Warmwasser, gemeldete Betriebsart (schon beim Messen
// gebucht), Anstieg der Speichertemperatur, während der Kessel läuft, und zuletzt der eingetragene Anteil.
function teileAuf(z: Zaehler, tage: Map<string, TagVerbrauch>, von: string, bis: string): void {
  if (![...tage.values()].some((x) => x.ww == null)) return;
  const g = z.src.bsErzeuger ? waermeerzeuger().find((x) => x.id === z.src.bsErzeuger) : null;
  const fest =
    z.src.bsWwAnteil != null && Number(z.src.bsWwAnteil) >= 0 ? Math.min(100, Number(z.src.bsWwAnteil)) / 100 : null;
  // Laut Modell nur für die Heizung da: nichts davon ist Warmwasser.
  const a = bestaetigt();
  const t = a && (teilZu(a, z.id) ?? teilZu(a, z.src.bsErzeuger ?? ""));
  const v = a && t ? versorgt(a, t) : null;
  if (v && !v.warmwasser && fest == null) {
    for (const x of tage.values()) x.ww ??= 0;
    return;
  }
  if (v ? !v.heizung : g && !g.auchHeizung) {
    for (const x of tage.values()) x.ww ??= x.menge;
    return;
  }
  if (g && fest == null && !z.geschaetzt) {
    const sp = ausSpeicher(z, von, bis);
    if (sp) {
      for (const [t, x] of tage) x.ww ??= Math.min(x.menge, sp.get(t) ?? 0);
      return;
    }
  }

  if (fest != null) for (const x of tage.values()) x.ww ??= x.menge * fest;
}

function ausSpeicher(z: Zaehler, von: string, bis: string): Map<string, number> | null {
  const a = db.dayBounds(von).von;
  const b = db.dayBounds(bis).bis;
  const sp = speicherVon(z.src.bsErzeuger ?? z.id);
  const temp = db.getWarmwasser(a, b, sp.id);
  if (temp.length < 2) return null;
  const je = kwhJe(z, vertragAm(z.art, bis)) * nutzungsgrad(z);
  if (!(je > 0)) return null;
  // Läuft gleichzeitig ein anderer Erzeuger, ist der Anstieg nicht dem Kessel zuzuordnen.
  const andere = new Set<string>();
  for (const e of erzeuger()) {
    if (e.id !== z.src.bsErzeuger && e.aktiv && speicherVon(e.id).id === sp.id) {
      for (const q of db.getConsumerViertelstunden(e.id, a, b)) if (q.verbrauch * 4000 > e.abW) andere.add(q.ts);
    }
  }

  const verbrauch = new Map(db.getBrennstoffVs(z.id, a, b).map((r) => [r.ts, r.menge]));
  const anstieg = new Map<string, number>();
  let vor: number | null = null;
  for (const t of temp) {
    const k = speicherKwh(t.tankUp, t.tankDown, sp);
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
    out.set(t, (out.get(t) ?? 0) + Math.min(m, k / je));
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
  const l = db.getLieferungen(art);
  const z = zaehler.filter((x) => x.art === art);
  const out: Abschnitt[] = [];
  for (const d of l) {
    const vor = out[out.length - 1];
    let rest = 0;
    if (vor) {
      const bis = plusTage(d.tag, -1);
      rest = Math.max(0, vor.bestand - (bis >= vor.ab ? z.reduce((s, x) => s + summeMenge(x, vor.ab, bis), 0) : 0));
    }
    out.push({
      ab: d.tag,
      bestand: rest + d.menge,
      euroJe: rest + d.menge > 0 ? (rest * (vor?.euroJe ?? 0) + d.betrag) / (rest + d.menge) : 0,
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
    const z = zaehler.filter((x) => x.art === art);
    const pegel = z
      .filter((x) => x.messung === "fuellstand")
      .map((x) => gelesen(x.id)?.stand)
      .filter((x): x is number => x != null);
    const p = preisVerlauf(art, zaehler);
    const l = p[p.length - 1];
    let menge: number;
    if (pegel.length) {
      menge = pegel.reduce((s, x) => s + x, 0);
    } else {
      const hand = z.filter((x) => x.messung === "hand").flatMap((x) => db.getAblesungen(x.id).slice(-1));
      if (hand.length) {
        menge =
          hand.reduce((s, x) => s + x.stand, 0) +
          db
            .getLieferungen(art)
            .filter((d) => d.tag >= hand[0].tag)
            .reduce((s, d) => s + d.menge, 0);
      } else if (l) {
        menge = Math.max(0, l.bestand - z.reduce((s, x) => s + summeMenge(x, l.ab, heute), 0));
      } else {
        return [];
      }
    }

    // Reichweite wie in den letzten 30 vollen Tagen, gezählt ab dem ersten Messwert.
    const ende = plusTage(heute, -1);
    const erster = z
      .map((x) => db.getErsterBrennstoffTag(x.id))
      .filter((x): x is string => !!x)
      .sort()[0];
    const von = erster && erster > plusTage(ende, -29) ? erster : plusTage(ende, -29);
    const n = tageZwischen(von, ende) + 1;
    const jeTag = erster && n >= 3 ? z.reduce((s, x) => s + summeMenge(x, von, ende), 0) / n : null;
    return [
      {
        art,
        label: BRENNSTOFFE[art].label,
        einheit: BRENNSTOFFE[art].einheit,
        menge,
        geschaetzt: !pegel.length,
        jeTag,
        reichweiteTage: jeTag && jeTag > 0 ? Math.floor(menge / jeTag) : null,
        euroJe: preisAmTag(p, heute),
      },
    ];
  });
}

// Bestand der letzten Tage, rückwärts gerechnet aus dem heutigen.
export function bestandVerlauf(
  v: Vorrat,
  von: string,
  zaehler = brennstoffZaehler(),
): Array<{ tag: string; menge: number; geliefert: number }> {
  const heute = heuteTag();
  const z = zaehler.filter((x) => x.art === v.art);
  const je = z.map((x) => verbrauchJeTag(x, von, heute));
  const lief = db.getLieferungen(v.art);
  let m = v.menge;
  const out: Array<{ tag: string; menge: number; geliefert: number }> = [];
  for (const tag of alleTage(von, heute).reverse()) {
    const g = lief.filter((l) => l.tag === tag).reduce((s, l) => s + l.menge, 0);
    out.push({ tag, menge: Math.max(0, m), geliefert: g });
    m += je.reduce((s, x) => s + (x.get(tag)?.menge ?? 0), 0) - g;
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
export function tageskosten(z: Zaehler, von: string, bis: string, zaehler = brennstoffZaehler()): TagBrennstoff[] {
  const v = vertraege(z.art);
  const bonus = bonusJeTag(z.art);
  const p = BRENNSTOFFE[z.art].vertrag ? [] : preisVerlauf(z.art, zaehler);
  const m = verbrauchJeTag(z, von, bis);
  const traegt = zaehler.find((x) => x.art === z.art)?.id === z.id;
  const ab = db.getErsterBrennstoffTag(z.id) ?? (m.size ? [...m.keys()].sort()[0] : null);
  const heute = heuteTag();
  const co2 = co2JeKwh(z);
  if (!ab) return [];
  return alleTage(von > ab ? von : ab, bis < heute ? bis : heute).map((tag) => {
    const w = v(tag);
    const je = kwhJe(z, w);
    const x = m.get(tag) ?? { menge: 0, ww: null };
    const kwh = x.menge * je;
    const stueck = w
      ? w.arbeitspreisCt > 0
        ? w.arbeitspreisCt / 100
        : null
      : (() => {
          const e = preisAmTag(p, tag);
          return e != null && je > 0 ? e / je : null;
        })();

    return {
      tag,
      menge: x.menge,
      kwh,
      wwKwh: x.ww == null ? null : x.ww * je,
      kosten: stueck == null ? null : kwh * stueck,
      grund:
        w && traegt
          ? (w.grundpreisMonat || 0) / tageImMonat(tag) + ((w.leistungspreisJahr || 0) * (w.anschlussKw || 0)) / 365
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
  const v = vorraete(alle);
  const w = alle.map((z): BrennstoffLive => {
    const l = leistung.get(z.id);
    const t = z.messung === "hand" ? null : (tageskosten(z, heute, heute, alle)[0] ?? null);
    const vr = v.find((x) => x.art === z.art);
    const g = z.src.bsErzeuger ? waermeerzeuger().find((x) => x.id === z.src.bsErzeuger) : null;
    // Bleibt der Zähler länger stehen als zwischen den letzten Schritten, ist der Brenner aus.
    const kw =
      z.messung === "laufzeit"
        ? z.src.bsErzeuger && leistungW(z.src.bsErzeuger) > (g?.abW ?? 25)
          ? positiv(z.src.bsLeistungKw)
          : 0
        : z.messung === "zaehler"
          ? l && jetzt - l.ts < Math.max(180_000, 2 * l.takt)
            ? l.kw
            : gelesen(z.id)
              ? 0
              : null
          : z.messung === "leistung"
            ? l && jetzt - l.ts < 300_000
              ? l.kw
              : null
            : null;

    return {
      id: z.id,
      label: z.label,
      art: z.art,
      einheit: z.einheit,
      kw,
      heuteMenge: t?.menge ?? null,
      heuteKwh: t?.kwh ?? null,
      heuteKosten: t?.kosten ?? null,
      vorrat: vr?.menge ?? null,
      reichweiteTage: vr?.reichweiteTage ?? null,
    };
  });

  liveCache = { ts: jetzt, w };
  return w;
}

// Zwischenstand verwerfen, damit geänderte Einstellungen sofort zu sehen sind.
export const neuRechnen = () => {
  liveCache = null;
};
