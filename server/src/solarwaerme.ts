// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Wärme der Solarthermie ohne Wärmemengenzähler, geschätzt aus dem Warmwasserspeicher: Läuft die Solarpumpe, stammt der
// Zuwachs der gespeicherten Wärme von der Sonne. Dazu kommt, was der Speicher in dieser Zeit an den Raum verliert.
// Wird währenddessen gezapft oder heizt ein anderes Gerät mit, sagt der Speicher nichts über die Sonne aus. Solche
// Viertelstunden bekommen den Mittelwert der nächsten brauchbaren davor und danach.
import { plusTage, wwViertelstunden, wwZaehler } from "./brennstoff.js";
import * as db from "./db.js";
import { erzeuger, speicherKwh, speicherVon, type Speicher, type WwGeraet } from "./warmwasser.js";
import { wpAktivitaet } from "./wwkpi.js";

const VS = 900_000,
  MAX_KWH = 2.5; // je Viertelstunde, also 10 kW. Mehr ist ein Messfehler.

const ZAPFUNG_KWH = 0.1; // fällt der Inhalt je Viertelstunde stärker, wurde gezapft
const NACHBARN = 4; // so viele Viertelstunden darf eine Lücke zum nächsten brauchbaren Wert haben
// 300 l bei 65 °C: rund 1,9 kWh am Tag
const verlustW = (liter: number, mittelC: number) => 0.1 * Math.sqrt(liter) * Math.max(0, mittelC - 20);

const cache = new Map<string, number>();
const staende = new Map<string, number>();

// Lässt sich die Solarwärme aus der Speichertemperatur schätzen? Nur ohne eigenen Wärmezähler.
export const kannSchaetzen = (g: WwGeraet, s = speicherVon(g.id)): boolean =>
  g.art === "solar" && !g.mitWaerme && !!s.formel;

// Geschätzte Wärme eines Tages in kWh. `null`: Die Pumpe lief, aber es gibt keine brauchbaren Temperaturen.
export function solarWaermeTag(g: WwGeraet, tag: string, heute: string): number | null {
  // Nur Geräte, die denselben Speicher laden, stören die Schätzung. Ohne Modell sind das alle.
  const s = speicherVon(g.id);
  const alle = erzeuger().filter((x) => x.id === g.id || speicherVon(x.id).id === s.id);
  const stand = JSON.stringify([
    s.id,
    s.formel,
    s.liter,
    alle.map((x) => [x.id, x.art, x.abW, x.aktiv]),
    wwZaehler().map((z) => z.id),
  ]);

  if (cache.size > 20_000 || staende.size > 200) {
    cache.clear();
    staende.clear();
  }
  if (!staende.has(stand)) staende.set(stand, staende.size);
  const key = `${g.id}|${tag}|${staende.get(stand)}`;
  const c = tag < heute ? cache.get(key) : undefined;
  if (c != null) return Number.isNaN(c) ? null : c;
  const w = rechne(g, tag, alle, s);
  if (tag < heute) cache.set(key, w ?? NaN);
  return w;
}

function rechne(g: WwGeraet, tag: string, alle: WwGeraet[], s: Speicher): number | null {
  if (!s.formel) return null;
  const { von, bis } = db.dayBounds(tag);
  const an = new Set(
    db
      .getConsumerViertelstunden(g.id, von, bis)
      .filter((q) => q.verbrauch * 4000 > g.abW)
      .map((q) => Date.parse(q.ts)),
  );

  if (!an.size) return 0;
  const l = db
    .getWarmwasser(`${tag}T00:00`, `${plusTage(tag, 1)}T00:01`, s.id)
    .map((t) => ({
      ms: Date.parse(t.ts.replace(" ", "T")),
      kwh: speicherKwh(t.tankUp, t.tankDown, s),
      mittel: ((t.tankUp ?? t.tankDown ?? 0) + (t.tankDown ?? t.tankUp ?? 0)) / 2,
    }))
    .filter((t) => t.kwh != null);

  if (l.length < 2) return null;
  const bei = (ms: number) => {
    let x: (typeof l)[number] | null = null;
    for (const t of l) {
      if (t.ms > ms) break;
      x = t;
    }
    return x && ms - x.ms < 3600_000 ? x : null;
  };

  // Andere Geräte, die gerade auch in den Speicher heizen. Der Heizstab lässt sich abziehen, sein Strom wird zu Wärme.
  const stab = new Map<number, number>();
  const fremd = new Set<number>();
  for (const e of alle) {
    if (e.id !== g.id && e.aktiv && !e.ueberModus) {
      for (const q of db.getConsumerViertelstunden(e.id, von, bis)) {
        if (q.verbrauch * 4000 > e.abW) {
          const ms = Date.parse(q.ts);
          if (e.art === "heizstab") {
            stab.set(ms, (stab.get(ms) ?? 0) + q.verbrauch);
          } else {
            fremd.add(ms);
          }
        }
      }
    }
  }

  for (const z of wwZaehler()) for (const q of wwViertelstunden(z, von, bis)) fremd.add(Date.parse(q.ts));
  for (const e of alle) {
    if (e.ueberModus && e.aktiv) {
      for (const i of wpAktivitaet(`${tag}T00:00:00`, `${tag}T23:59:59`, e.id)) {
        const a = Date.parse(i.von);
        const b = Date.parse(i.bis);
        for (const ms of an) if (b > ms - VS && a < ms) fremd.add(ms);
      }
    }
  }

  const wert = new Map<number, number | null>();
  for (const ms of [...an].sort((a, b) => a - b)) {
    const a = bei(ms - VS);
    const b = bei(ms);
    const d = a && b ? b.kwh! - a.kwh! - (stab.get(ms) ?? 0) : null;
    wert.set(
      ms,
      d == null || fremd.has(ms) || d < -ZAPFUNG_KWH || d > MAX_KWH
        ? null
        : d + (verlustW(s.liter ?? 300, b!.mittel) * 0.25) / 1000,
    );
  }

  if (![...wert.values()].some((x) => x != null)) return null;
  const nachbar = (ms: number, r: 1 | -1) => {
    for (let k = 1; k <= NACHBARN; k++) {
      const x = wert.get(ms + r * k * VS);
      if (x != null) return x;
    }
    return null;
  };

  let summe = 0;
  for (const [ms, x] of wert) {
    if (x != null) {
      summe += x;
      continue;
    }
    const n = [nachbar(ms, -1), nachbar(ms, 1)].filter((y): y is number => y != null);
    if (n.length) summe += Math.max(0, n.reduce((p, y) => p + y, 0) / n.length);
  }

  return Math.max(0, summe);
}
