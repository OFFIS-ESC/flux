// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Heizwärme des ganzen Hauses je Tag, aus allen Erzeugern zusammen: Wärmepumpen, Gas, Öl, Pellets und andere
// Brennstoffe, Fernwärme, BHKW und elektrische Direktheizung. Daraus ergibt sich der gemessene Verlustwert, siehe
// hauswerte.ts.
import * as db from "../db.js";
import { ERZEUGER, aktiv, type Teil } from "../gemeinsam/anlage/modell.js";
import { bestaetigt, teilZu, versorgt } from "../anlage/stand.js";
import { alleTage, brennstoffZaehler, nutzungsgrad, plusTage, tagIso } from "./brennstoff.js";
import { heizwaermeTage } from "../routen/prognosedaten.js";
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
  const anlage = bestaetigt();
  const zaehler = brennstoffZaehler(quellen);
  const erz = waermeerzeuger(quellen);
  const wps = new Set(wpAuswahl().map((id) => id ?? db.wpSourceId()));
  const ergebnis: Reihe[] = [];
  const stumm: string[] = [];
  const heizt = (ids: string[], sonst: boolean) => {
    const t = anlage && ids.map((id) => teilZu(anlage, id)).find(Boolean);
    const v = t ? versorgt(anlage!, t) : null;
    return v ? v.heizung : sonst;
  };

  const zaehlerliste = zaehler.filter((x) =>
    heizt([x.id, x.src.bsErzeuger ?? ""], erz.find((e) => e.id === x.src.bsErzeuger)?.auchHeizung ?? true),
  );
  const andere = erz.filter((e) => e.auchHeizung && e.aktiv && !e.ueberModus && !wps.has(e.id));
  if (!zaehlerliste.length && !andere.length) return { l: ergebnis, stumm };
  for (const zeile of waermebilanz(von, bis, quellen)) {
    const zaehler = zeile.brennstoff ? zaehlerliste.find((y) => y.id === zeile.id) : undefined;
    if (zeile.brennstoff ? !zaehler : !andere.some((e) => e.id === zeile.id)) continue;
    if (!zeile.tage.some((t) => t.waerme != null)) {
      stumm.push(zeile.label);
      continue;
    }
    const grad = zaehler && nutzungsgrad(zaehler);
    const art =
      zeile.waermeGemessen || !zeile.brennstoff
        ? ("gemessen" as const)
        : zeile.geschaetzt
          ? ("geschaetzt" as const)
          : ("nutzungsgrad" as const);

    ergebnis.push({
      ids: [zeile.id, zaehler?.src.bsErzeuger ?? ""].filter(Boolean),
      quelle: { name: zeile.label, art, ...(grad && art !== "gemessen" ? { grad } : {}) },
      hand: zaehler?.messung === "hand" ? db.getAblesungen(zaehler.id).map((y) => y.tag) : null,
      je: new Map(zeile.tage.flatMap((t) => (t.waerme == null ? [] : [[t.tag, { kwh: t.waerme, ww: t.ww }] as const]))),
    });
  }

  return { l: ergebnis, stumm };
}

// Heizwärme des ganzen Hauses je Tag, über alle Erzeuger. Tage, an denen ein Erzeuger fehlt, zählen nicht.
export function rechneHausWaerme(anzahl: number, heute = tagIso(new Date())): HausWaerme {
  const gestern = plusTage(heute, -1);
  const wp = heizwaermeTage(anzahl);
  const wpTage = new Map(wp.map((t) => [t.tag, t]));
  const anlage = bestaetigt();
  const name = (id: string) =>
    (anlage && teilZu(anlage, id)?.name) || db.loadSources().find((s) => s.id === id)?.label || "Wärmepumpe";
  let von = plusTage(heute, -anzahl);
  let { l: alleReihen, stumm } = reihen(von, gestern);
  const wpHeizt = wp.some((t) => t.kwh > 0);
  const wpIds = wpAuswahl()
    .map((id) => id ?? db.wpSourceId())
    .filter((x): x is string => !!x);
  const summe = (r: Reihe[]) => r.reduce((n, x) => n + [...x.je.values()].reduce((m, t) => m + t.kwh, 0), 0);
  const alles = summe(alleReihen) + wp.reduce((n, t) => n + t.kwh, 0);
  const hand = alleReihen.filter((r) => r.hand);
  // Abgelesen wird selten, dafür zählt ein längerer Zeitraum. Eine kleine zweite Heizung darf nach der Außentemperatur
  // verteilt bleiben.
  const grob = hand.length > 0 && !wpHeizt && summe(hand) > HAND_ANTEIL * alles;
  if (grob) {
    von = plusTage(heute, -Math.max(anzahl, 730));
    alleReihen = reihen(von, gestern).l;
  }
  // Was für Warmwasser draufging, ist bei manchen Kesseln unbekannt. An warmen Tagen heizt niemand, also ist dann alles
  // Warmwasser.
  let mitWarmwasser = false;
  const offen = alleReihen.filter((r) => [...r.je.values()].some((t) => t.ww == null && t.kwh > 0));
  if (offen.length && !grob) {
    const seit = plusTage(heute, -365);
    const jahr = reihen(seit, gestern).l;
    const temperaturen = db.getTagesmittelTemperatur(seit, gestern);
    for (const reihe of offen) {
      const summen = [...(jahr.find((x) => x.ids[0] === reihe.ids[0])?.je ?? [])]
        .filter(([d]) => (temperaturen.get(d) ?? -99) >= SOMMER)
        .map(([, x]) => x.kwh);
      const sockel = summen.length >= SOMMERTAGE ? median(summen) : null;
      if (sockel == null) {
        mitWarmwasser = true;
      } else {
        for (const x of reihe.je.values()) x.ww ??= Math.min(x.kwh, sockel);
      }
    }
  } else if (offen.length) {
    mitWarmwasser = true;
  }

  // Es zählen nur Tage, für die jeder Erzeuger aufgezeichnet ist.
  const erste = (m: Map<string, unknown>) => [...m.keys()].sort()[0];
  const anfaenge = [von, ...alleReihen.map((r) => erste(r.je)), ...(wpHeizt ? [erste(wpTage)] : [])]
    .filter(Boolean)
    .sort()
    .at(-1)!;
  const wetter = alleReihen.length ? db.getTagesmittelTemperatur(anfaenge, gestern) : new Map<string, number>();
  const tage = (alleReihen.length || wpHeizt ? alleTage(anfaenge, gestern) : []).flatMap((tag) => {
    const wpTag = wpTage.get(tag);
    const aussen = wpTag?.aussen ?? wetter.get(tag);
    if (aussen == null || (wpHeizt && !wpTag)) return [];
    return [
      {
        tag,
        aussen,
        kwh:
          (wpTag?.kwh ?? 0) +
          alleReihen.reduce((n, r) => {
            const x = r.je.get(tag);
            return n + (x ? Math.max(0, x.kwh - (x.ww ?? 0)) : 0);
          }, 0),
      },
    ];
  });

  const ids = [...alleReihen.flatMap((r) => r.ids), ...(wpHeizt ? wpIds : [])];
  const teile: Teil[] = anlage
    ? aktiv(anlage).filter(
        (t) =>
          t.status === "betrieb" &&
          ERZEUGER.includes(t.art) &&
          (t.art !== "klima" || t.werte.heizt === true) &&
          versorgt(anlage, t)?.heizung &&
          !t.quellen?.some((q) => ids.includes(q)),
      )
    : [];

  return {
    tage,
    ids,
    quellen: [
      ...(wpHeizt ? wpIds.map((id): WaermeQuelle => ({ name: name(id), art: "gemessen" })) : []),
      ...alleReihen.map((r) => r.quelle),
    ],
    ohne: anlage ? teile.map((t) => t.name) : stumm,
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
export function verlustAus(hauswaerme: Pick<HausWaerme, "tage" | "mitWarmwasser" | "ablesungen">): HausVerlust | null {
  let verlust: Verlustwert | null;
  if (hauswaerme.ablesungen) {
    // Je Zeitraum zwischen zwei Ablesungen ein Wert, gewichtet nach Tagen. Der verteilte Verlauf dazwischen ist
    // angenommen und zählt nicht.
    const jeTag = new Map(hauswaerme.tage.map((t) => [t.tag, t]));
    const ablesetage = [...hauswaerme.ablesungen].sort();
    const abschnitte = ablesetage.slice(1).flatMap((bis, i) => {
      const t = alleTage(ablesetage[i], plusTage(bis, -1)).map((d) => jeTag.get(d));
      if (t.length < 3 || t.length > 62 || t.some((x) => !x)) return [];
      const m = (f: "aussen" | "kwh") => t.reduce((n, x) => n + x![f], 0) / t.length;
      return m("aussen") < 12 && m("kwh") > 0 ? [{ aussen: m("aussen"), kwh: m("kwh"), tage: t.length }] : [];
    });

    const warm = abschnitte.map((x) => x.aussen);
    verlust =
      abschnitte.length >= 4 && Math.max(...warm) - Math.min(...warm) >= 3
        ? gerade(abschnitte.flatMap((x) => Array.from({ length: x.tage }, () => x)))
        : null;
  } else {
    verlust = verlustwert(hauswaerme.mitWarmwasser ? hauswaerme.tage.filter((t) => t.aussen < 12) : hauswaerme.tage);
  }

  return (
    verlust && {
      ...verlust,
      grenze: hauswaerme.mitWarmwasser ? null : verlust.grenze,
      abgelesen: !!hauswaerme.ablesungen,
    }
  );
}
