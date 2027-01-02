// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Solltemperaturen der Thermostate für die Heizlast. Gemerkt wird je Raum und Tag der höchste Sollwert, denn nachts und
// bei offenem Fenster stellen Thermostate herunter. Es zählt der Median der letzten Tage, ein einzelner heißer Abend
// verschiebt nichts.
import * as db from "../db.js";
import type { Anlage } from "../gemeinsam/anlage/modell.js";
import { ladeAnlage } from "../anlage/speicher.js";
import { raumGeraete, raumWerte } from "./raeume.js";

const SCHLUESSEL = "raumSoll",
  TAGE = 14,
  MIN = 14,
  MAX = 28; // darunter ist die Heizung aus oder im Urlaub, darüber stimmt der Wert nicht

const heute = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export type SollMerker = Record<string, Record<string, number>>; // Raum → Tag → höchster Sollwert

const lies = (): SollMerker => {
  try {
    const m = JSON.parse(db.getSettingRaw(SCHLUESSEL) || "{}");
    return m && typeof m === "object" && !Array.isArray(m) ? m : {};
  } catch {
    return {};
  }
};

// Mittlerer Wert der Liste, null bei leerer Liste.
export function median(l: number[]): number | null {
  const s = [...l].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null;
}

// Heutige Sollwerte eintragen: je Raum zählt der höchste des Tages.
export function trageEin(bisher: SollMerker, werte: Array<[string, number | null]>, tag: string): SollMerker {
  const neu: SollMerker = {};
  for (const [id, soll] of werte) {
    const t = { ...bisher[id] };
    if (soll != null && soll >= MIN && soll <= MAX) t[tag] = Math.max(t[tag] ?? 0, soll);
    const l = Object.entries(t)
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .slice(0, TAGE);
    if (l.length) neu[id] = Object.fromEntries(l);
  }

  return neu;
}

const raeume = (a: Anlage) => a.teile.filter((t) => t.art === "raum" && t.status === "betrieb" && t.fuehler?.length);

// Aktuelle Sollwerte aller Räume festhalten. Läuft alle zehn Minuten.
export function merkeSollwerte(): void {
  const anlage = ladeAnlage();
  const teile = anlage ? raeume(anlage) : [];
  if (!teile.length) return;
  const alle = raumGeraete();
  const alt = lies();
  const neu = trageEin(
    alt,
    teile.map((t) => [t.id, raumWerte(t.fuehler!, alle).soll]),
    heute(),
  );

  if (JSON.stringify(neu) !== JSON.stringify(alt)) db.setSettingRaw(SCHLUESSEL, JSON.stringify(neu));
}

// Übliche Solltemperatur je Raum aus den letzten Tagen.
export function thermostatSoll(): Map<string, number> {
  merkeSollwerte();
  return new Map(
    Object.entries(lies()).flatMap(([id, t]): Array<[string, number]> => {
      const m = median(Object.values(t));
      return m == null ? [] : [[id, Math.round(m * 2) / 2]];
    }),
  );
}

export type SollQuelle = "raum" | "thermostat" | "haus" | "norm";

// Anlage mit den Raumtemperaturen, mit denen gerechnet wird. Ein eigener Wert am Raum geht vor. Ohne den Schalter beim
// Haus bleibt alles, wie es ist.
export function mitThermostaten(
  anlage: Anlage,
  soll: () => Map<string, number> = thermostatSoll,
): { a: Anlage; quelle: Map<string, SollQuelle> } {
  const sollwerte = anlage.gebaeude.sollThermostat === true ? soll() : new Map<string, number>();
  const quelle = new Map<string, SollQuelle>();
  const teile = anlage.teile.map((t) => {
    if (t.art !== "raum") return t;
    const w = sollwerte.get(t.id);
    const eigen = typeof t.werte.soll === "number";
    quelle.set(
      t.id,
      eigen ? "raum" : w != null ? "thermostat" : typeof anlage.gebaeude.soll === "number" ? "haus" : "norm",
    );
    return eigen || w == null ? t : { ...t, werte: { ...t.werte, soll: w } };
  });

  return { a: { ...anlage, teile }, quelle };
}
