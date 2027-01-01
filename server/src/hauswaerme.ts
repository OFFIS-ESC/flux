// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Heizwärme des ganzen Hauses je Tag, aus allen Erzeugern zusammen: Wärmepumpen, Gas, Öl, Pellets und andere
// Brennstoffe, Fernwärme, BHKW und elektrische Direktheizung. Daraus ergibt sich der gemessene Verlustwert, siehe
// hauswerte.ts.
import * as db from "./db.js";
import { ERZEUGER, aktiv, type Teil } from "./anlage/modell.js";
import { bestaetigt, teilZu, versorgt } from "./anlage/stand.js";
import { alleTage, brennstoffZaehler, nutzungsgrad, plusTage, tagIso } from "./brennstoff.js";
import { heizwaermeTage } from "./routen/prognosedaten.js";
import { gerade, verlustwert, type Verlustwert } from "./verlustwert.js";
import { waermebilanz } from "./waermebilanz.js";
import { waermeerzeuger } from "./warmwasser.js";
import { wpAuswahl } from "./wpkpi.js";

export interface WaermeQuelle {
  name: string;
  art: "gemessen" | "nutzungsgrad" | "geschaetzt";
  grad?: number;
}

export interface HausWaerme {
  tage: Array<{ tag: string; aussen: number; kwh: number }>;
  quellen: WaermeQuelle[];
  ids: string[]; // Geräte, deren Wärme zählt, und ihre Verbindungen
  ohne: string[]; // heizen auch, liefern aber keine Wärme oder keinen Verbrauch
  mitWarmwasser: boolean; // Warmwasser ließ sich nicht abziehen
  ablesungen: string[] | null; // Tage, an denen abgelesen wurde. Dazwischen ist der Verlauf nur verteilt
}

interface Reihe {
  ids: string[];
  quelle: WaermeQuelle;
  je: Map<string, { kwh: number; ww: number | null }>;
  hand: string[] | null;
}

const HAND_ANTEIL = 0.25;

const SOMMER = 18;

// so viel Wärme darf von Hand abgelesen sein, ohne dass nur Ablesezeiträume zählen. Ab SOMMER °C im Mittel ist alles
// Warmwasser
const SOMMERTAGE = 10;

const median = (l: number[]) => {
  const s = [...l].sort((a, b) => a - b);
  return s[s.length >> 1];
};

function reihen(von: string, bis: string): { l: Reihe[]; stumm: string[] } {
  const quellen = db.loadSources();
  const a = bestaetigt();
  const zaehler = brennstoffZaehler(quellen);
  const erz = waermeerzeuger(quellen);
  const wps = new Set(wpAuswahl().map((id) => id ?? db.wpSourceId()));
  const l: Reihe[] = [];
  const stumm: string[] = [];
  const heizt = (ids: string[], sonst: boolean) => {
    const t = a && ids.map((id) => teilZu(a, id)).find(Boolean);
    const v = t ? versorgt(a!, t) : null;
    return v ? v.heizung : sonst;
  };

  const z = zaehler.filter((x) =>
    heizt([x.id, x.src.bsErzeuger ?? ""], erz.find((e) => e.id === x.src.bsErzeuger)?.auchHeizung ?? true),
  );
  const andere = erz.filter((e) => e.auchHeizung && e.aktiv && !e.ueberModus && !wps.has(e.id));
  if (!z.length && !andere.length) return { l, stumm };
  for (const b of waermebilanz(von, bis, quellen)) {
    const x = b.brennstoff ? z.find((y) => y.id === b.id) : undefined;
    if (b.brennstoff ? !x : !andere.some((e) => e.id === b.id)) continue;
    if (!b.tage.some((t) => t.waerme != null)) {
      stumm.push(b.label);
      continue;
    }
    const grad = x && nutzungsgrad(x);
    const art =
      b.waermeGemessen || !b.brennstoff
        ? ("gemessen" as const)
        : b.geschaetzt
          ? ("geschaetzt" as const)
          : ("nutzungsgrad" as const);

    l.push({
      ids: [b.id, x?.src.bsErzeuger ?? ""].filter(Boolean),
      quelle: { name: b.label, art, ...(grad && art !== "gemessen" ? { grad } : {}) },
      hand: x?.messung === "hand" ? db.getAblesungen(x.id).map((y) => y.tag) : null,
      je: new Map(b.tage.flatMap((t) => (t.waerme == null ? [] : [[t.tag, { kwh: t.waerme, ww: t.ww }] as const]))),
    });
  }

  return { l, stumm };
}

// Heizwärme des ganzen Hauses je Tag, über alle Erzeuger. Tage, an denen ein Erzeuger fehlt, zählen nicht.
export function rechneHausWaerme(anzahl: number, heute = tagIso(new Date())): HausWaerme {
  const gestern = plusTage(heute, -1);
  const wp = heizwaermeTage(anzahl);
  const wpTage = new Map(wp.map((t) => [t.tag, t]));
  const a = bestaetigt();
  const name = (id: string) =>
    (a && teilZu(a, id)?.name) || db.loadSources().find((s) => s.id === id)?.label || "Wärmepumpe";
  let von = plusTage(heute, -anzahl);
  let { l, stumm } = reihen(von, gestern);
  const wpHeizt = wp.some((t) => t.kwh > 0);
  const wpIds = wpAuswahl()
    .map((id) => id ?? db.wpSourceId())
    .filter((x): x is string => !!x);
  const summe = (r: Reihe[]) => r.reduce((n, x) => n + [...x.je.values()].reduce((m, t) => m + t.kwh, 0), 0);
  const alles = summe(l) + wp.reduce((n, t) => n + t.kwh, 0);
  const hand = l.filter((r) => r.hand);
  // Abgelesen wird selten, dafür zählt ein längerer Zeitraum. Eine kleine zweite Heizung darf nach der Außentemperatur
  // verteilt bleiben.
  const grob = hand.length > 0 && !wpHeizt && summe(hand) > HAND_ANTEIL * alles;
  if (grob) {
    von = plusTage(heute, -Math.max(anzahl, 730));
    l = reihen(von, gestern).l;
  }
  // Was für Warmwasser draufging, ist bei manchen Kesseln unbekannt. An warmen Tagen heizt niemand, also ist dann alles
  // Warmwasser.
  let mitWarmwasser = false;
  const offen = l.filter((r) => [...r.je.values()].some((t) => t.ww == null && t.kwh > 0));
  if (offen.length && !grob) {
    const ab = plusTage(heute, -365);
    const jahr = reihen(ab, gestern).l;
    const t = db.getTagesmittelTemperatur(ab, gestern);
    for (const r of offen) {
      const s = [...(jahr.find((x) => x.ids[0] === r.ids[0])?.je ?? [])]
        .filter(([d]) => (t.get(d) ?? -99) >= SOMMER)
        .map(([, x]) => x.kwh);
      const sockel = s.length >= SOMMERTAGE ? median(s) : null;
      if (sockel == null) {
        mitWarmwasser = true;
      } else {
        for (const x of r.je.values()) x.ww ??= Math.min(x.kwh, sockel);
      }
    }
  } else if (offen.length) {
    mitWarmwasser = true;
  }

  // Es zählen nur Tage, für die jeder Erzeuger aufgezeichnet ist.
  const erste = (m: Map<string, unknown>) => [...m.keys()].sort()[0];
  const ab = [von, ...l.map((r) => erste(r.je)), ...(wpHeizt ? [erste(wpTage)] : [])].filter(Boolean).sort().at(-1)!;
  const wetter = l.length ? db.getTagesmittelTemperatur(ab, gestern) : new Map<string, number>();
  const tage = (l.length || wpHeizt ? alleTage(ab, gestern) : []).flatMap((tag) => {
    const w = wpTage.get(tag);
    const aussen = w?.aussen ?? wetter.get(tag);
    if (aussen == null || (wpHeizt && !w)) return [];
    return [
      {
        tag,
        aussen,
        kwh:
          (w?.kwh ?? 0) +
          l.reduce((n, r) => {
            const x = r.je.get(tag);
            return n + (x ? Math.max(0, x.kwh - (x.ww ?? 0)) : 0);
          }, 0),
      },
    ];
  });

  const ids = [...l.flatMap((r) => r.ids), ...(wpHeizt ? wpIds : [])];
  const teile: Teil[] = a
    ? aktiv(a).filter(
        (t) =>
          t.status === "betrieb" &&
          ERZEUGER.includes(t.art) &&
          (t.art !== "klima" || t.werte.heizt === true) &&
          versorgt(a, t)?.heizung &&
          !t.quellen?.some((q) => ids.includes(q)),
      )
    : [];

  return {
    tage,
    ids,
    quellen: [
      ...(wpHeizt ? wpIds.map((id): WaermeQuelle => ({ name: name(id), art: "gemessen" })) : []),
      ...l.map((r) => r.quelle),
    ],
    ohne: a ? teile.map((t) => t.name) : stumm,
    mitWarmwasser,
    ablesungen: grob ? hand.map((r) => r.hand!).reduce((x, y) => x.filter((t) => y.includes(t))) : null,
  };
}

// Die Werte ändern sich nur einmal am Tag, gefragt wird alle paar Sekunden.
const gemerkt = new Map<number, { ab: number; stand: string; w: HausWaerme }>();

// Wie rechneHausWaerme, mit Zwischenspeicher.
export function hausWaerme(anzahl = 120): HausWaerme {
  const stand = `${new Date().toDateString()}|${db.getSettingRaw("anlage")?.length ?? 0}|${db.loadSources().length}`;
  const g = gemerkt.get(anzahl);
  if (g && g.stand === stand && Date.now() - g.ab < 600_000) return g.w;
  const w = rechneHausWaerme(anzahl);
  gemerkt.set(anzahl, { ab: Date.now(), stand, w });
  return w;
}

export interface HausVerlust extends Omit<Verlustwert, "grenze"> {
  grenze: number | null;
  abgelesen: boolean;
} // ohne Heizgrenze, solange Warmwasser darin steckt

// Wärmeverlust des Hauses (W je Kelvin) aus den gemessenen Tagen. null, solange zu wenige kalte Tage vorliegen.
export function verlustAus(w: Pick<HausWaerme, "tage" | "mitWarmwasser" | "ablesungen">): HausVerlust | null {
  let v: Verlustwert | null;
  if (w.ablesungen) {
    // Je Zeitraum zwischen zwei Ablesungen ein Wert, gewichtet nach Tagen. Der verteilte Verlauf dazwischen ist
    // angenommen und zählt nicht.
    const je = new Map(w.tage.map((t) => [t.tag, t]));
    const z = [...w.ablesungen].sort();
    const l = z.slice(1).flatMap((bis, i) => {
      const t = alleTage(z[i], plusTage(bis, -1)).map((d) => je.get(d));
      if (t.length < 3 || t.length > 62 || t.some((x) => !x)) return [];
      const m = (f: "aussen" | "kwh") => t.reduce((n, x) => n + x![f], 0) / t.length;
      return m("aussen") < 12 && m("kwh") > 0 ? [{ aussen: m("aussen"), kwh: m("kwh"), tage: t.length }] : [];
    });

    const warm = l.map((x) => x.aussen);
    v =
      l.length >= 4 && Math.max(...warm) - Math.min(...warm) >= 3
        ? gerade(l.flatMap((x) => Array.from({ length: x.tage }, () => x)))
        : null;
  } else {
    v = verlustwert(w.mitWarmwasser ? w.tage.filter((t) => t.aussen < 12) : w.tage);
  }

  return v && { ...v, grenze: w.mitWarmwasser ? null : v.grenze, abgelesen: !!w.ablesungen };
}
