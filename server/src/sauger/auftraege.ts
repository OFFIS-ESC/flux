// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Reinigungsaufträge und Wochenplan der Saugroboter. Aufträge nennen Räume des Hauses. Welcher Roboter fährt, ergibt
// sich aus der bestätigten Zuordnung seiner Karte, ein Auftrag über zwei Geschosse geht deshalb an zwei Roboter.
import { ladeAnlage } from "../anlage/stand.js";
import type { PlanRaum } from "../anlage/grundriss.js";
import * as db from "../db.js";
import type { Passung } from "./lage.js";
import { istArt, type Art } from "./protokoll.js";

export interface Auswahl {
  raeume: string[];
  art: Art;
  saug: number;
  wasser: number;
  mal: number;
} // saug 0 bis 3, wasser 1 bis 3, mal: Durchgänge

export interface Auftrag extends Auswahl {
  id: string;
  name: string;
}

// tag: 0 = Sonntag. aus: an diesem Datum fällt der Termin aus.
export interface Termin {
  id: string;
  tag: number;
  zeit: string;
  auftrag: string;
  an: boolean;
  aus?: string;
}

// Räume des Hauses je Abschnitt der Karte. Gilt erst, wenn der Nutzer sie gespeichert hat.
export interface Zuordnung {
  geschoss: string;
  passung: Passung;
  raeume: Record<string, string[]>;
}

export interface SaugerConfig {
  karten: Record<string, Record<string, Zuordnung>>;
  auftraege: Auftrag[];
  plan: Termin[];
  imUrlaub: boolean;
}

const SCHLUESSEL = "saugerConfig",
  ID = /^[\w-]{1,80}$/;

const zahl = (v: unknown, a: number, b: number, std: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : std;

const ganz = (v: unknown, a: number, b: number, std: number) => Math.round(zahl(v, a, b, std));

// Angaben zu einer Reinigung prüfen. `null`, wenn Räume oder Art fehlen.
export function liesAuswahl(x: any): Auswahl | null {
  const raeume = [
    ...new Set(
      (Array.isArray(x?.raeume) ? x.raeume : []).filter(
        (r: unknown): r is string => typeof r === "string" && ID.test(r),
      ),
    ),
  ].slice(0, 60) as string[];

  return raeume.length && istArt(x.art)
    ? { raeume, art: x.art, saug: ganz(x.saug, 0, 3, 1), wasser: ganz(x.wasser, 1, 3, 2), mal: ganz(x.mal, 1, 3, 1) }
    : null;
}

const liesAuftrag = (x: any): Auftrag | null => {
  const a = liesAuswahl(x);
  const name = String(x?.name ?? "")
    .trim()
    .slice(0, 60);
  return a && ID.test(String(x.id)) && name ? { id: x.id, name, ...a } : null;
};

const liesTermin = (x: any): Termin | null =>
  ID.test(String(x?.id)) &&
  ID.test(String(x?.auftrag)) &&
  Number.isInteger(x.tag) &&
  x.tag >= 0 &&
  x.tag <= 6 &&
  /^([01]\d|2[0-3]):[0-5]\d$/.test(String(x.zeit))
    ? {
        id: x.id,
        tag: x.tag,
        zeit: x.zeit,
        auftrag: x.auftrag,
        an: x.an !== false,
        ...(/^\d{4}-\d{2}-\d{2}$/.test(String(x.aus)) ? { aus: x.aus } : {}),
      }
    : null;

// Zuordnung einer Karte prüfen.
export function liesZuordnung(x: any): Zuordnung | null {
  const p = x?.passung;
  if (!p || !["dreh", "x", "y", "mass"].every((k) => typeof p[k] === "number" && Number.isFinite(p[k]))) return null;
  const raeume = Object.fromEntries(
    Object.entries(x.raeume ?? {})
      .filter(([k]) => /^\d{1,3}$/.test(k))
      .map(([k, l]) => [
        k,
        [...new Set((Array.isArray(l) ? l : []).filter((r) => typeof r === "string" && ID.test(r)))] as string[],
      ])
      .filter(([, l]) => l.length),
  );

  return {
    geschoss: String(x.geschoss ?? "").slice(0, 20),
    passung: { dreh: p.dreh, x: zahl(p.x, -500, 500, 0), y: zahl(p.y, -500, 500, 0), mass: zahl(p.mass, 0.5, 2, 1) },
    raeume,
  };
}

const da = <T>(x: T | null): x is T => x != null;

function pruefe(j: any): SaugerConfig {
  const auftraege = (Array.isArray(j?.auftraege) ? j.auftraege : [])
    .map(liesAuftrag)
    .filter(da)
    .slice(0, 100) as Auftrag[];
  const ids = new Set(auftraege.map((a) => a.id));
  return {
    karten: Object.fromEntries(
      Object.entries(j?.karten ?? {}).map(([s, k]) => [
        s,
        Object.fromEntries(
          Object.entries(k as object).flatMap(([id, z]) => {
            const r = liesZuordnung(z);
            return r ? [[id, r]] : [];
          }),
        ),
      ]),
    ),
    auftraege,
    plan: ((Array.isArray(j?.plan) ? j.plan : []).map(liesTermin).filter(da) as Termin[])
      .filter((t) => ids.has(t.auftrag))
      .slice(0, 300),
    imUrlaub: j?.imUrlaub === true,
  };
}

let cache: { roh: string; c: SaugerConfig } | null = null;

// Gespeicherte Aufträge, Termine und Kartenzuordnungen.
export function ladeConfig(): SaugerConfig {
  const r = db.getSettingRaw(SCHLUESSEL) || "{}";
  if (cache?.roh !== r) {
    let j: any = {};
    try {
      j = JSON.parse(r);
    } catch {
      /* wie leer */
    }

    cache = { roh: r, c: pruefe(j) };
  }

  return cache.c;
}

// Teile davon ändern. Ungültiges fällt weg, Termine ohne Auftrag ebenso.
export function aendereConfig(p: Partial<SaugerConfig>): SaugerConfig {
  db.setSettingRaw(SCHLUESSEL, JSON.stringify(pruefe({ ...ladeConfig(), ...p })));
  return ladeConfig();
}

// Alles ersetzen, für den Import.
export function ersetzeConfig(j: unknown): void {
  db.setSettingRaw(SCHLUESSEL, JSON.stringify(pruefe(j)));
}

export interface HausRaum {
  id: string;
  name: string;
  geschoss: string;
  punkte: PlanRaum["punkte"] | null;
  kalt: boolean;
}

// Räume des Hauses mit ihrem Umriss im Grundriss. Der Grundriss bestimmt Namen und Form.
export function hausRaeume(): HausRaum[] {
  const a = ladeAnlage();
  if (!a) return [];
  const plan = new Map(
    (a.plan?.stockwerke ?? []).flatMap((s) => s.raeume.map((r) => [r.raum, { g: s.geschoss, p: r.punkte }] as const)),
  );

  return a.teile
    .filter((t) => t.art === "raum" && t.status === "betrieb")
    .map((t) => {
      const g = String(t.werte.geschoss ?? "");
      const p = plan.get(t.id);
      return {
        id: t.id,
        name: t.name,
        geschoss: g,
        punkte: p && p.g === g ? p.p : null,
        kalt: t.werte.unbeheizt === true,
      };
    });
}

// Nächster Zeitpunkt eines Termins ab jetzt, ausgefallene Tage übersprungen.
export function naechster(t: Termin, jetzt = new Date()): Date | null {
  if (!t.an) return null;
  const [h, m] = t.zeit.split(":").map(Number);
  for (let n = 0; n < 15; n++) {
    const d = new Date(jetzt.getFullYear(), jetzt.getMonth(), jetzt.getDate() + n, h, m);
    if (d.getDay() === t.tag && d > jetzt && iso(d) !== t.aus) return d;
  }
  return null;
}

// Datum in Ortszeit.
export const iso = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const SPAET_MS = 15 * 60_000;

// Ist der Termin jetzt fällig? Bis 15 Minuten nach der Zeit, falls FLUX gerade neu startete. `lief` nennt den letzten
// Tag, an dem er startete.
export function faellig(t: Termin, lief: string | undefined, jetzt = new Date()): boolean {
  if (!t.an || jetzt.getDay() !== t.tag || lief === iso(jetzt) || t.aus === iso(jetzt)) return false;
  const [h, m] = t.zeit.split(":").map(Number);
  const v = jetzt.getTime() - new Date(jetzt.getFullYear(), jetzt.getMonth(), jetzt.getDate(), h, m).getTime();
  return v >= 0 && v < SPAET_MS;
}
