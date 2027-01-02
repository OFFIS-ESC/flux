// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Vom Zustand der Geräte zu den Leitungen: Wo fließt gerade etwas, und in welche Richtung? Eine Leitung gilt nur dann
// als aktiv, wenn das aus Messwerten folgt. Liefert ein Gerät an zwei Ziele und meldet nicht, welches gerade dran ist,
// bleiben beide Leitungen offen (null). Hier wird nur gerechnet, gezeichnet wird in AnlagenSchema.tsx.

import { RAEUME, teil, type Anlage, type Teil } from "../../../server/src/gemeinsam/anlage/modell.js";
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
export function knotenLive(knoten: Knoten, live: Live): KnotenLive {
  if (knoten.id === "e_luft") return { an: null, wert: live.aussen != null ? grad(live.aussen) : "", neben: [] };
  if (knoten.id === RAEUME)
    return { an: null, wert: live.raum != null ? `im Mittel ${grad(live.raum)}` : "", neben: [] };
  const lebend = (knoten.teile ?? []).flatMap((id) => (live.teile[id] ? [live.teile[id]] : []));
  // Ein gemeinsamer Zähler kennt die Summe besser als die Geräte dahinter. Bei einem einzelnen Gerät geht dessen
  // eigener Wert vor.
  const zaehlerLive = knoten.zaehler ? live.teile[knoten.zaehler] : undefined;
  if (zaehlerLive?.w != null && (knoten.teile!.length > 1 || lebend[0]?.w == null))
    return { an: zaehlerLive.an, wert: zaehlerLive.wert ?? "", neben: [] };
  if (!lebend.length) return { an: null, wert: "", neben: [] };
  if (knoten.teile!.length === 1) {
    return {
      an: lebend[0].an,
      wert: `${lebend[0].schaetzung ? "≈ " : ""}${lebend[0].wert ?? ""}`,
      neben: lebend[0].neben ?? [],
    };
  }
  const laufende = lebend.filter((x) => x.an).length;
  const summe = lebend.reduce((s, x) => s + (x.w ?? 0), 0);
  return {
    an:
      laufende > 0
        ? true
        : lebend.length === knoten.teile!.length && lebend.every((x) => x.an === false)
          ? false
          : null,
    wert: laufende
      ? lebend.some((x) => x.w != null)
        ? watt(Math.max(0, summe))
        : `${laufende} an`
      : lebend.every((x) => x.an === false)
        ? "aus"
        : "",
    neben: [],
  };
}

const WARM = ["zapfstellen", "durchlauferhitzer", "frischwasser"];

const istWarm = (a: Anlage, zu: string): boolean | null => {
  const s = teil(a, zu);
  if (!s) return false;
  if (WARM.includes(s.art)) return true;
  if (s.art !== "speicher") return false;
  if (s.werte.inhalt === "trinkwasser") return true;
  if (s.werte.inhalt === "heizung") return false;
  return null;
};

// Welche Leitungen im Schema fließen gerade, und wie stark?
export function fluesse(anlage: Anlage, bild: Bild, live: Live, art: "waerme" | "strom"): Map<Kante, Fluss> {
  const out = new Map<Kante, Fluss>();
  const nachId = new Map(bild.knoten.map((k) => [k.id, k]));
  const teile = (id: string): Teil[] =>
    (nachId.get(id)?.teile ?? []).flatMap((x) => {
      const t = teil(anlage, x);
      return t ? [t] : [];
    });

  const flussAn = (id: string): Fluss => {
    const k = nachId.get(id);
    const v = k ? knotenLive(k, live).an : null;
    return v == null ? null : v ? 1 : 0;
  };

  // Von links nach rechts, damit Verteiler auf dem aufbauen, was sie erreicht.
  const kanten = [...bild.kanten].sort((x, y) => nachId.get(x.von)!.spalte - nachId.get(y.von)!.spalte);
  const rein = (id: string) => kanten.filter((x) => x.zu === id && x.farbe !== "daten").map((x) => out.get(x) ?? null);
  if (art === "waerme") {
    for (const kante of kanten) {
      const von = teile(kante.von);
      if (kante.geplant) {
        out.set(kante, 0);
        continue;
      }

      if (kante.von.startsWith("e_")) {
        // Wer kühlt, gibt Wärme an Luft oder Erdreich ab, statt sie zu holen.
        const anZiel = flussAn(kante.zu);
        const zielteile = teile(kante.zu).filter((x) => live.teile[x.id]?.an);
        out.set(
          kante,
          anZiel === 1 &&
            UMWELT[nachId.get(kante.von)!.energie ?? ""] &&
            zielteile.length > 0 &&
            zielteile.every((x) => live.teile[x.id]?.kuehlt)
            ? -1
            : anZiel,
        );

        continue;
      }

      const teil = von[0];
      if (!teil || teil.art === "speicher" || teil.art === "frischwasser") {
        out.set(kante, null);
        continue;
      } // gezapft oder entnommen wird ungemessen
      if (teil.art === "heizkreis") {
        const zu = oder(rein(kante.von));
        out.set(kante, zu === 1 && kante.zu !== RAEUME && flussAn(kante.zu) === 0 ? 0 : zu);
        continue;
      } // Ventil zu, kein Durchfluss

      const anQuelle = flussAn(kante.von);
      if (anQuelle !== 1) {
        out.set(kante, anQuelle);
        continue;
      }
      const ziele = [...new Set(von.flatMap((x) => x.ziele.map((z) => z.zu)))];
      const ziel = kante.zu === RAEUME ? RAEUME : (teile(kante.zu)[0]?.id ?? kante.zu);
      if (ziele.length < 2) {
        out.set(kante, 1);
        continue;
      }
      const ww = live.teile[teil.id]?.ww;
      const warm = istWarm(anlage, ziel);
      out.set(
        kante,
        warm != null && ziele.every((z) => istWarm(anlage, z) === warm)
          ? 1
          : ww == null || warm == null
            ? null
            : ww === warm
              ? 1
              : 0,
      );
    }
  } else {
    // Erst alles, was ein Gerät selbst misst, dann Wechselrichter aus dem, was an ihnen hängt.
    const vorz = (id: string): Fluss => {
      const leistungen =
        nachId
          .get(id)
          ?.teile?.map((x) => live.teile[x]?.w)
          .filter((x): x is number => x != null) ?? [];

      if (!leistungen.length) return flussAn(id) === 0 ? 0 : null;
      const watt = leistungen.reduce((x, y) => x + y, 0);
      return Math.abs(watt) <= 10 ? 0 : watt > 0 ? 1 : -1;
    };

    const direkt = (kante: Kante): Fluss | undefined => {
      const quellteil = teile(kante.von)[0];
      const zielteil = teile(kante.zu)[0];
      if (kante.geplant || kante.farbe === "daten") return 0;
      if (quellteil?.art === "netz") return vorz(kante.von);
      if (zielteil?.art === "batterie") return quellteil?.art === "pv" ? null : vorz(kante.zu);
      if (
        quellteil?.art === "pv" ||
        quellteil?.art === "wind" ||
        quellteil?.art === "bhkw" ||
        quellteil?.art === "wallbox"
      )
        return flussAn(kante.von);
      if (quellteil?.art === "batterie") {
        const x = vorz(kante.von);
        return x == null ? null : x === -1 ? 1 : x === 1 && kante.beide ? -1 : 0;
      }
      if (!zielteil) return undefined;
      return flussAn(kante.zu);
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
