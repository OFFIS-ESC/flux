// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Gemeinsamer Zugriff auf Werte anderer Hauszentralen, gleich ob Home Assistant, ioBroker oder openHAB.
//
// Jede Anbindung meldet sich hier mit `meldeAn` an und stellt ihre Werte in derselben Form bereit:
// Zustand als Text, Zahlen mit Einheit, „on“ und „off“ für Ja und Nein. Alles Weitere (Quellen lesen,
// Geräte vorschlagen, Hausgeräte, Schalten) arbeitet nur mit dieser Form und kennt das System nicht.
//
// Die Art eines Werts (`domaene`) folgt Home Assistant: sensor, binary_sensor, switch, light, cover,
// climate, device_tracker. Was ein Schloss, Tor oder eine Alarmanlage sein kann, bekommt „lock“ und
// wird damit weder angeboten noch geschaltet.

import { meldungVon } from "../gemeinsam/fehlermeldung.js";
import type { SourceConfig } from "../quellen/sources.js";
import { istSystem, SYSTEMNAME, zerlege, type SystemArt, type Teil } from "../gemeinsam/systeme/ausdruck.js";

export interface Zustand {
  entity_id: string;
  state: string;
  attributes: Record<string, any>;
  last_updated: string;
  am?: number;
  domaene?: string;
}

export interface HaEntitaet {
  id: string;
  name: string;
  geraet: string | null;
  geraetId: string | null;
  raum: string | null;
  wert: string;
  einheit: string;
  klasse: string | null;
  zaehler: boolean;
  schaltbar: boolean;
  nebensache: boolean;
  plattform?: string;
  domaene?: string;
}

export type Antwort = { ok: boolean; error?: string };

export interface Zugriff {
  an(): boolean; // vom Nutzer eingeschaltet
  bereit(): boolean; // verbunden, alle Werte gelesen
  zustand(id: string): Zustand | undefined;
  eigen(id: string): boolean; // stammt von diesem FLUX und darf nicht wieder eingelesen werden
  entitaeten(): Promise<HaEntitaet[]>;
  // wirft, wenn es nicht geklappt hat
  befehl(id: string, domain: string, service: string, daten: Record<string, unknown>): Promise<void>;
}

const angemeldet = new Map<SystemArt, Zugriff>();
// Anbindung bekannt machen. Jedes System ruft das beim Laden seines Moduls einmal auf.
export const meldeAn = (art: SystemArt, z: Zugriff): void => void angemeldet.set(art, z);
// Steht die Verbindung, und sind alle Werte gelesen?
export const systemBereit = (art: SystemArt): boolean => angemeldet.get(art)?.bereit() === true;

// Zu welcher anderen Hauszentrale gehört diese Quelle? null, wenn FLUX das Gerät selbst abfragt.
export const systemVon = (s: Pick<SourceConfig, "connection" | "hubTyp" | "role">): SystemArt | null =>
  istSystem(s.connection) ? s.connection : s.role === "ccuHub" && istSystem(s.hubTyp) ? s.hubTyp : null;

// Was nach Schloss, Tür, Tor oder Alarm klingt, bietet FLUX nicht zum Schalten an.
export const HEIKEL =
  /schloss|\block\b|unlock|t(ü|ue)r.?(ö|oe)ffner|door.?(opener|release|buzzer)|garage|\bgate\b|\btor\b|hoftor|alarm|siren|scharf|\barm(ed)?\b/i;

// Kennung und Name als Wörter, damit HEIKEL auch in „hm-rpc.0.KEYMATIC.LOCK“ etwas findet.
export const wortlaut = (e: { id: string; name: string }): string =>
  `${e.id.replace(/[._]/g, " ")} ${e.id.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[._]/g, " ")} ${e.name}`;

// Art eines Werts. Home Assistant schreibt sie in die Kennung, die anderen Anbindungen geben sie an.
export const domaene = (e: { id: string; domaene?: string }): string => e.domaene ?? e.id.split(".")[0];
export const SCHALTBAR = new Set(["switch", "light", "input_boolean", "fan"]);

// ---- Lesen -------------------------------------------------------------------
// Alles auf die Einheiten bringen, mit denen FLUX rechnet.
const UMRECHNUNG: Record<string, [string, number, number?]> = {
  kW: ["W", 1000],
  MW: ["W", 1e6],
  mW: ["W", 0.001],
  Wh: ["kWh", 0.001],
  MWh: ["kWh", 1000],
  GWh: ["kWh", 1e6],
  mV: ["V", 0.001],
  mA: ["A", 0.001],
  L: ["m³", 0.001],
  l: ["m³", 0.001],
  m3: ["m³", 1],
  "°F": ["°C", 5 / 9, -32],
  mi: ["km", 1.609344],
};

// Wert in die Einheit umrechnen, mit der FLUX rechnet, etwa kW in W oder Liter in m³.
export function normiert(wert: number, einheit?: string): { wert: number; einheit: string } {
  const u = einheit ? UMRECHNUNG[einheit] : undefined;
  return u ? { wert: (wert + (u[2] ?? 0)) * u[1], einheit: u[0] } : { wert, einheit: einheit ?? "" };
}

// Liefert dieser Wert gerade nichts?
export const fehlt = (z?: Zustand): boolean => !z || z.state === "unavailable" || z.state === "unknown";

function rohwert(art: SystemArt, teil: Teil): number | string | boolean {
  const zugriff = angemeldet.get(art)!;
  const zustand = zugriff.zustand(teil.id);
  const name = SYSTEMNAME[art];
  if (zugriff.eigen(teil.id)) throw new Error(`${teil.id} stammt von diesem FLUX und würde doppelt zählen`);
  if (!zustand) throw new Error(`${teil.id} gibt es in ${name} nicht`);
  if (fehlt(zustand)) throw new Error(`${teil.id} ist in ${name} gerade nicht verfügbar`);
  const roh = teil.attribut ? zustand.attributes?.[teil.attribut] : zustand.state;
  if (roh == null) throw new Error(`${teil.id} hat kein Attribut ${teil.attribut}`);
  if (roh === "on" || roh === true) return true;
  if (roh === "off" || roh === false) return false;
  const zahl = typeof roh === "number" ? roh : roh === "" ? NaN : Number(roh);
  return Number.isFinite(zahl)
    ? normiert(zahl, teil.attribut ? undefined : zustand.attributes?.unit_of_measurement).wert
    : String(roh);
}

// Liest die Felder einer Quelle. Fehlt ein Messwert, gilt die ganze Quelle als nicht
// gelesen, statt still mit 0 weiterzurechnen. Reine Anzeigewerte dürfen fehlen.
export function leseSystem(src: SourceConfig): { src: SourceConfig; doc: Record<string, unknown> } {
  const art = istSystem(src.connection) ? src.connection : "homeassistant";
  const zugriff = angemeldet.get(art);
  if (!zugriff?.bereit()) {
    throw new Error(
      zugriff?.an()
        ? `keine Verbindung zu ${SYSTEMNAME[art]}`
        : `Die Verbindung zu ${SYSTEMNAME[art]} ist nicht eingerichtet`,
    );
  }

  const brennstoff = src.role === "brennstoff";
  const doc: Record<string, unknown> = {};
  const fields = (src.fields ?? []).map((feld, i) => {
    try {
      const teile = zerlege(feld.jsonPath, art);
      const rohwerte = teile.map((t) => ({ t, w: rohwert(art, t) }));
      if (rohwerte.length === 1 && rohwerte[0].t.vz === 1) {
        doc[`w${i}`] = rohwerte[0].w;
      } else {
        const n = rohwerte.map((x) => (typeof x.w === "number" ? x.t.vz * x.w : NaN));
        const s = n.reduce((a, b) => a + b, 0);
        if (!Number.isFinite(s)) {
          throw new Error(`„${feld.jsonPath}“ lässt sich nicht berechnen, weil ein Wert keine Zahl ist`);
        }
        doc[`w${i}`] = s;
      }

      if (feld.metric !== "info" && (feld.valueType ?? "number") === "number" && typeof doc[`w${i}`] === "string") {
        throw new Error(`${feld.jsonPath} liefert keine Zahl, sondern „${doc[`w${i}`]}“`);
      }
      if (
        brennstoff &&
        feld.unit === "l" &&
        feld.scale == null &&
        teile.every((t) => /^(l|L|m³|m3)$/.test(zugriff.zustand(t.id)?.attributes?.unit_of_measurement ?? ""))
      ) {
        doc[`w${i}`] = Number(doc[`w${i}`]) * 1000; // Öl in Litern, nicht in m³
      }
    } catch (e) {
      delete doc[`w${i}`];
      if (feld.metric !== "info" || (brennstoff && i === 0)) throw e;
    } // ohne Zähler ist die Quelle nicht gelesen

    return { ...feld, jsonPath: `w${i}` };
  });

  return { src: { ...src, fields }, doc };
}

// Standort eines Autos. Ohne GPS ist nur „zuhause“ oder „unterwegs“ bekannt.
export function systemStandort(src: SourceConfig): { lat: number; lon: number } | null {
  const a = istSystem(src.connection)
    ? angemeldet.get(src.connection)?.zustand((src.fields ?? []).find((f) => f.zweck === "standort")?.jsonPath ?? "")
        ?.attributes
    : undefined;
  const lat = Number(a?.latitude);
  const lon = Number(a?.longitude);
  return a?.latitude != null && Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
}

// Alter der Leistungsmessung in ms. Gemeldet werden nur Änderungen. Ob ein Wert noch
// frisch ist, zeigt also nur sein letzter Zeitpunkt, wichtig für die Regelung der Speicher.
export function systemAlter(src: SourceConfig): number | null {
  const art = src.connection;
  const feld = (src.fields ?? []).find((x) => x.metric === "power");
  if (!feld || !istSystem(art) || !systemBereit(art)) return null;
  // Ab der ersten Änderung zählt die eigene Uhr, damit eine falsch gehende Uhr drüben nichts ausmacht.
  try {
    const t = zerlege(feld.jsonPath, art).map((x) => {
      const z = angemeldet.get(art)!.zustand(x.id);
      return z?.am ?? Date.parse(z?.last_updated ?? "");
    });
    return t.some(Number.isNaN) ? null : Date.now() - Math.max(...t);
  } catch {
    return null;
  }
}

// ---- Schalten ----------------------------------------------------------------
// Aktueller Zustand eines Werts samt Attributen.
export const zustand = (art: SystemArt, id: string): Zustand | undefined =>
  systemBereit(art) ? angemeldet.get(art)!.zustand(id) : undefined;

// Ist das Gerät an? null, wenn es weder an noch aus meldet.
export const schaltzustand = (art: SystemArt, id: string): boolean | null => {
  const s = zustand(art, id)?.state;
  return s === "on" ? true : s === "off" ? false : null;
};

// Gerät ein- oder ausschalten. Aufrufer übergeben nur, was der Nutzer ausgewählt hat.
export async function schalte(art: SystemArt, id: string, an: boolean): Promise<Antwort> {
  const z = zustand(art, id);
  if (
    z ? !SCHALTBAR.has(domaene({ id, domaene: z.domaene })) : art === "homeassistant" && !SCHALTBAR.has(domaene({ id }))
  ) {
    return { ok: false, error: `${id} darf FLUX nicht schalten` };
  }

  return befehl(art, id, "homeassistant", an ? "turn_on" : "turn_off");
}

// Befehl ausführen, benannt wie in Home Assistant. Ob das Gerät geschaltet werden darf, prüfen `schalte` und
// hausgeraete.ts vorher.
export async function befehl(
  art: SystemArt,
  id: string,
  domain: string,
  service: string,
  daten: Record<string, any> = {},
): Promise<Antwort> {
  const zugriff = angemeldet.get(art);
  const name = SYSTEMNAME[art];
  if (!zugriff?.bereit()) return { ok: false, error: `keine Verbindung zu ${name}` };
  if (zugriff.eigen(id)) return { ok: false, error: `${id} stammt von diesem FLUX` };
  if (fehlt(zugriff.zustand(id))) return { ok: false, error: `${id} ist in ${name} nicht verfügbar` };
  try {
    await zugriff.befehl(id, domain, service, daten);
    return { ok: true };
  } catch (e: any) {
    return {
      ok: false,
      error: /timeout/.test(e?.message) ? `${name} hat den Befehl nicht bestätigt` : meldungVon(e),
    };
  }
}

// Alle lesbaren Werte zur Auswahl, ohne die von FLUX selbst angelegten.
export const entitaeten = async (art: SystemArt): Promise<HaEntitaet[]> =>
  systemBereit(art) ? (await angemeldet.get(art)!.entitaeten()).map((e) => ({ ...e, domaene: domaene(e) })) : [];
