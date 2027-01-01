// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Vom Zustand der Geräte zu den Leitungen: Wo fließt gerade etwas, und in welche Richtung? Eine Leitung gilt nur dann
// als aktiv, wenn das aus Messwerten folgt. Liefert ein Gerät an zwei Ziele und meldet nicht, welches gerade dran ist,
// bleiben beide Leitungen offen (null). Hier wird nur gerechnet, gezeichnet wird in AnlagenSchema.tsx.

import { RAEUME, teil, type Anlage, type Teil } from "./modell.js";
import { UMWELT, type Bild, type Kante, type Knoten } from "./schema.js";

export interface TeilLive {
  an: boolean | null;
  w?: number;
  ww?: boolean | null;
  kuehlt?: true;
  wert?: string;
  schaetzung?: true;
  neben?: string[];
  raum?: { ist: number | null; soll: number | null; ventil: number | null };
}

export interface Live {
  teile: Record<string, TeilLive>;
  aussen: number | null;
  raum: number | null;
}

export type Fluss = 1 | -1 | 0 | null; // vorwärts, rückwärts, ruht, unbekannt

export interface KnotenLive {
  an: boolean | null;
  wert: string;
  neben: string[];
}

const watt = (w: number) =>
  w >= 1000
    ? `${(w / 1000).toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kW`
    : `${Math.round(w)} W`;

const grad = (v: number) => `${v.toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} °C`;
const oder = (l: Fluss[]): Fluss => (l.some((x) => x === 1) ? 1 : l.length && l.every((x) => x === 0) ? 0 : null);

// Zustand eines Kästchens, auch wenn es mehrere gleiche Geräte zusammenfasst.
export function knotenLive(k: Knoten, l: Live): KnotenLive {
  if (k.id === "e_luft") return { an: null, wert: l.aussen != null ? grad(l.aussen) : "", neben: [] };
  if (k.id === RAEUME) return { an: null, wert: l.raum != null ? `im Mittel ${grad(l.raum)}` : "", neben: [] };
  const t = (k.teile ?? []).flatMap((id) => (l.teile[id] ? [l.teile[id]] : []));
  // Ein gemeinsamer Zähler kennt die Summe besser als die Geräte dahinter. Bei einem einzelnen Gerät geht dessen
  // eigener Wert vor.
  const z = k.zaehler ? l.teile[k.zaehler] : undefined;
  if (z?.w != null && (k.teile!.length > 1 || t[0]?.w == null)) return { an: z.an, wert: z.wert ?? "", neben: [] };
  if (!t.length) return { an: null, wert: "", neben: [] };
  if (k.teile!.length === 1) {
    return { an: t[0].an, wert: `${t[0].schaetzung ? "≈ " : ""}${t[0].wert ?? ""}`, neben: t[0].neben ?? [] };
  }
  const an = t.filter((x) => x.an).length;
  const w = t.reduce((s, x) => s + (x.w ?? 0), 0);
  return {
    an: an > 0 ? true : t.length === k.teile!.length && t.every((x) => x.an === false) ? false : null,
    wert: an
      ? t.some((x) => x.w != null)
        ? watt(Math.max(0, w))
        : `${an} an`
      : t.every((x) => x.an === false)
        ? "aus"
        : "",
    neben: [],
  };
}

const WARM = ["zapfstellen", "durchlauferhitzer", "frischwasser"];

const istWarm = (a: Anlage, zu: string): boolean | null => {
  const s = teil(a, zu);
  return !s
    ? false
    : WARM.includes(s.art)
      ? true
      : s.art !== "speicher"
        ? false
        : s.werte.inhalt === "trinkwasser"
          ? true
          : s.werte.inhalt === "heizung"
            ? false
            : null;
};

// Welche Leitungen im Schema fließen gerade, und wie stark?
export function fluesse(a: Anlage, b: Bild, l: Live, art: "waerme" | "strom"): Map<Kante, Fluss> {
  const out = new Map<Kante, Fluss>();
  const kn = new Map(b.knoten.map((k) => [k.id, k]));
  const teile = (id: string): Teil[] =>
    (kn.get(id)?.teile ?? []).flatMap((x) => {
      const t = teil(a, x);
      return t ? [t] : [];
    });

  const an = (id: string): Fluss => {
    const k = kn.get(id);
    const v = k ? knotenLive(k, l).an : null;
    return v == null ? null : v ? 1 : 0;
  };

  // Von links nach rechts, damit Verteiler auf dem aufbauen, was sie erreicht.
  const kanten = [...b.kanten].sort((x, y) => kn.get(x.von)!.spalte - kn.get(y.von)!.spalte);
  const rein = (id: string) => kanten.filter((x) => x.zu === id && x.farbe !== "daten").map((x) => out.get(x) ?? null);
  if (art === "waerme") {
    for (const e of kanten) {
      const von = teile(e.von);
      if (e.geplant) {
        out.set(e, 0);
        continue;
      }

      if (e.von.startsWith("e_")) {
        // Wer kühlt, gibt Wärme an Luft oder Erdreich ab, statt sie zu holen.
        const v = an(e.zu);
        const z = teile(e.zu).filter((x) => l.teile[x.id]?.an);
        out.set(
          e,
          v === 1 && UMWELT[kn.get(e.von)!.energie ?? ""] && z.length > 0 && z.every((x) => l.teile[x.id]?.kuehlt)
            ? -1
            : v,
        );

        continue;
      }

      const t = von[0];
      if (!t || t.art === "speicher" || t.art === "frischwasser") {
        out.set(e, null);
        continue;
      } // gezapft oder entnommen wird ungemessen
      if (t.art === "heizkreis") {
        const zu = oder(rein(e.von));
        out.set(e, zu === 1 && e.zu !== RAEUME && an(e.zu) === 0 ? 0 : zu);
        continue;
      } // Ventil zu, kein Durchfluss

      const v = an(e.von);
      if (v !== 1) {
        out.set(e, v);
        continue;
      }
      const ziele = [...new Set(von.flatMap((x) => x.ziele.map((z) => z.zu)))];
      const ziel = e.zu === RAEUME ? RAEUME : (teile(e.zu)[0]?.id ?? e.zu);
      if (ziele.length < 2) {
        out.set(e, 1);
        continue;
      }
      const ww = l.teile[t.id]?.ww;
      const w = istWarm(a, ziel);
      out.set(
        e,
        w != null && ziele.every((z) => istWarm(a, z) === w) ? 1 : ww == null || w == null ? null : ww === w ? 1 : 0,
      );
    }
  } else {
    // Erst alles, was ein Gerät selbst misst, dann Wechselrichter aus dem, was an ihnen hängt.
    const vorz = (id: string): Fluss => {
      const t =
        kn
          .get(id)
          ?.teile?.map((x) => l.teile[x]?.w)
          .filter((x): x is number => x != null) ?? [];

      if (!t.length) return an(id) === 0 ? 0 : null;
      const w = t.reduce((x, y) => x + y, 0);
      return Math.abs(w) <= 10 ? 0 : w > 0 ? 1 : -1;
    };

    const direkt = (e: Kante): Fluss | undefined => {
      const v = teile(e.von)[0];
      const z = teile(e.zu)[0];
      if (e.geplant || e.farbe === "daten") return 0;
      if (v?.art === "netz") return vorz(e.von);
      if (z?.art === "batterie") return v?.art === "pv" ? null : vorz(e.zu);
      if (v?.art === "pv" || v?.art === "wind" || v?.art === "bhkw" || v?.art === "wallbox") return an(e.von);
      if (v?.art === "batterie") {
        const x = vorz(e.von);
        return x == null ? null : x === -1 ? 1 : x === 1 && e.beide ? -1 : 0;
      }
      if (!z) return undefined;
      return an(e.zu);
    };

    for (const e of kanten) {
      const x = direkt(e);
      if (x !== undefined) out.set(e, x);
    }
    for (const e of [...kanten].reverse()) {
      if (!out.has(e)) out.set(e, teile(e.von)[0]?.art === "wechselrichter" ? oder(rein(e.von)) : null);
    }
  }

  return out;
}
