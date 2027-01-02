// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Reinigungsaufträge und Wochenplan der Saugroboter. Aufträge nennen Räume des Hauses. Welcher Roboter fährt, ergibt
// sich aus der bestätigten Zuordnung seiner Karte, ein Auftrag über zwei Geschosse geht deshalb an zwei Roboter.
import { ladeAnlage } from "../anlage/stand.js";
import type { PlanRaum } from "../gemeinsam/anlage/grundriss.js";
import * as db from "../db.js";
import type { Passung } from "../gemeinsam/sauger/lage.js";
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
  KENNUNG = /^[\w-]{1,80}$/;

const zahl = (v: unknown, a: number, b: number, std: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : std;

const ganz = (v: unknown, a: number, b: number, std: number) => Math.round(zahl(v, a, b, std));

// Angaben zu einer Reinigung prüfen. `null`, wenn Räume oder Art fehlen.
export function liesAuswahl(roh: any): Auswahl | null {
  const raeume = [
    ...new Set(
      (Array.isArray(roh?.raeume) ? roh.raeume : []).filter(
        (r: unknown): r is string => typeof r === "string" && KENNUNG.test(r),
      ),
    ),
  ].slice(0, 60) as string[];

  return raeume.length && istArt(roh.art)
    ? {
        raeume,
        art: roh.art,
        saug: ganz(roh.saug, 0, 3, 1),
        wasser: ganz(roh.wasser, 1, 3, 2),
        mal: ganz(roh.mal, 1, 3, 1),
      }
    : null;
}

const liesAuftrag = (x: any): Auftrag | null => {
  const a = liesAuswahl(x);
  const name = String(x?.name ?? "")
    .trim()
    .slice(0, 60);
  return a && KENNUNG.test(String(x.id)) && name ? { id: x.id, name, ...a } : null;
};

const liesTermin = (roh: any): Termin | null =>
  KENNUNG.test(String(roh?.id)) &&
  KENNUNG.test(String(roh?.auftrag)) &&
  Number.isInteger(roh.tag) &&
  roh.tag >= 0 &&
  roh.tag <= 6 &&
  /^([01]\d|2[0-3]):[0-5]\d$/.test(String(roh.zeit))
    ? {
        id: roh.id,
        tag: roh.tag,
        zeit: roh.zeit,
        auftrag: roh.auftrag,
        an: roh.an !== false,
        ...(/^\d{4}-\d{2}-\d{2}$/.test(String(roh.aus)) ? { aus: roh.aus } : {}),
      }
    : null;

// Zuordnung einer Karte prüfen.
export function liesZuordnung(roh: any): Zuordnung | null {
  const passung = roh?.passung;
  if (
    !passung ||
    !["dreh", "x", "y", "mass"].every((k) => typeof passung[k] === "number" && Number.isFinite(passung[k]))
  )
    return null;
  const raeume = Object.fromEntries(
    Object.entries(roh.raeume ?? {})
      .filter(([k]) => /^\d{1,3}$/.test(k))
      .map(([k, l]) => [
        k,
        [...new Set((Array.isArray(l) ? l : []).filter((r) => typeof r === "string" && KENNUNG.test(r)))] as string[],
      ])
      .filter(([, l]) => l.length),
  );

  return {
    geschoss: String(roh.geschoss ?? "").slice(0, 20),
    passung: {
      dreh: passung.dreh,
      x: zahl(passung.x, -500, 500, 0),
      y: zahl(passung.y, -500, 500, 0),
      mass: zahl(passung.mass, 0.5, 2, 1),
    },
    raeume,
  };
}

const vorhanden = <T>(x: T | null): x is T => x != null;

function pruefe(jetzt: any): SaugerConfig {
  const auftraege = (Array.isArray(jetzt?.auftraege) ? jetzt.auftraege : [])
    .map(liesAuftrag)
    .filter(vorhanden)
    .slice(0, 100) as Auftrag[];
  const ids = new Set(auftraege.map((a) => a.id));
  return {
    karten: Object.fromEntries(
      Object.entries(jetzt?.karten ?? {}).map(([s, k]) => [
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
    plan: ((Array.isArray(jetzt?.plan) ? jetzt.plan : []).map(liesTermin).filter(vorhanden) as Termin[])
      .filter((t) => ids.has(t.auftrag))
      .slice(0, 300),
    imUrlaub: jetzt?.imUrlaub === true,
  };
}

let cache: { roh: string; c: SaugerConfig } | null = null;

// Gespeicherte Aufträge, Termine und Kartenzuordnungen.
export function ladeConfig(): SaugerConfig {
  const gespeichert = db.getSettingRaw(SCHLUESSEL) || "{}";
  if (cache?.roh !== gespeichert) {
    let j: any = {};
    try {
      j = JSON.parse(gespeichert);
    } catch {
      /* wie leer */
    }

    cache = { roh: gespeichert, c: pruefe(j) };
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
  const anlage = ladeAnlage();
  if (!anlage) return [];
  const plan = new Map(
    (anlage.plan?.stockwerke ?? []).flatMap((s) =>
      s.raeume.map((r) => [r.raum, { g: s.geschoss, p: r.punkte }] as const),
    ),
  );

  return anlage.teile
    .filter((t) => t.art === "raum" && t.status === "betrieb")
    .map((teil) => {
      const geschoss = String(teil.werte.geschoss ?? "");
      const umriss = plan.get(teil.id);
      return {
        id: teil.id,
        name: teil.name,
        geschoss: geschoss,
        punkte: umriss && umriss.g === geschoss ? umriss.p : null,
        kalt: teil.werte.unbeheizt === true,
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
