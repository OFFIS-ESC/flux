// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Orte, an denen unterwegs geladen wurde, mit ihrer Bewertung. Server und Oberfläche nutzen beide diese Datei.

// Ort eines Ladevorgangs. Alle Angaben sind freiwillig, Sterne gehen von 1 bis 5.
export interface Ladeort {
  name: string;
  lat?: number;
  lon?: number;
  laden?: number; // Sterne für das Laden selbst
  umgebung?: number; // Sterne für die Umgebung, etwa Toilette und Einkaufen
  notiz?: string;
}

// Ein Besuch an einem Ladeort. `id` haben nur von Hand eingetragene Ladevorgänge.
export interface Besuch {
  id?: string;
  datum: string;
  anbieter: string;
  kwh: number;
  ort: Ladeort;
}

// Ladeort auf der Karte, zusammengefasst aus allen Besuchen. Bewertungen sind Mittelwerte.
export interface Ladeplatz {
  name: string;
  anbieter: string;
  lat?: number;
  lon?: number;
  laden: number | null;
  umgebung: number | null;
  sterne: number; // Mittel aus beiden Bewertungen
  besuche: Besuch[]; // der letzte zuerst
}

const GLEICHER_ORT_M = 75;

const mittel = (werte: Array<number | null | undefined>): number | null => {
  const da = werte.filter((wert): wert is number => wert != null);
  return da.length ? da.reduce((summe, wert) => summe + wert, 0) / da.length : null;
};

// Mittel aus Laden und Umgebung. Ohne Bewertung null.
export const gesamtSterne = (ort: Pick<Ladeort, "laden" | "umgebung">): number | null =>
  mittel([ort.laden, ort.umgebung]);

const zahlIn = (wert: unknown, von: number, bis: number): number | undefined =>
  typeof wert === "number" && wert >= von && wert <= bis ? wert : undefined;

// Übernimmt nur brauchbare Angaben. Bleibt nichts übrig, ist das Ergebnis undefined.
export function pruefeLadeort(eingabe: unknown): Ladeort | undefined {
  if (!eingabe || typeof eingabe !== "object") return undefined;
  const angaben = eingabe as Record<string, unknown>;
  const text = (wert: unknown, laenge: number) => (typeof wert === "string" ? wert.trim().slice(0, laenge) : "");
  const sterne = (wert: unknown) => (Number.isInteger(wert) ? zahlIn(wert, 1, 5) : undefined);
  const [lat, lon] = [zahlIn(angaben.lat, -90, 90), zahlIn(angaben.lon, -180, 180)];
  const [laden, umgebung] = [sterne(angaben.laden), sterne(angaben.umgebung)];
  const notiz = text(angaben.notiz, 500);
  const ort: Ladeort = {
    name: text(angaben.name, 120),
    ...(lat != null && lon != null && { lat, lon }),
    ...(laden && { laden }),
    ...(umgebung && { umgebung }),
    ...(notiz && { notiz }),
  };
  return ort.name || Object.keys(ort).length > 1 ? ort : undefined;
}

// Entfernung zweier Punkte in Metern, für kurze Strecken genau genug.
export function entfernung(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const grad = Math.PI / 180;
  const ost = (b.lon - a.lon) * Math.cos(((a.lat + b.lat) / 2) * grad);
  return Math.hypot(b.lat - a.lat, ost) * grad * 6_371_000;
}

const klein = (text: string) => text.trim().toLocaleLowerCase("de");
const hatPunkt = (ort: Ladeort): ort is Ladeort & { lat: number; lon: number } => ort.lat != null && ort.lon != null;

// Derselbe Anbieter am selben Punkt. Fehlt einem der beiden der Punkt, entscheidet der Name.
function gleicherPlatz(a: Besuch, b: Besuch): boolean {
  if (klein(a.anbieter) !== klein(b.anbieter)) return false;
  if (hatPunkt(a.ort) && hatPunkt(b.ort)) return entfernung(a.ort, b.ort) <= GLEICHER_ORT_M;
  return !!a.ort.name && klein(a.ort.name) === klein(b.ort.name);
}

// Fasst Besuche zu bewerteten Ladeplätzen zusammen, die besten zuerst. Ohne Bewertung erscheint ein Ort nicht.
export function ladeplaetze(besuche: Besuch[]): Ladeplatz[] {
  const gruppen: Besuch[][] = [];
  for (const besuch of [...besuche].sort((a, b) => b.datum.localeCompare(a.datum))) {
    const gruppe = gruppen.find((g) => g.some((anderer) => gleicherPlatz(anderer, besuch)));
    if (gruppe) gruppe.push(besuch);
    else gruppen.push([besuch]);
  }

  return gruppen
    .flatMap((gruppe): Ladeplatz[] => {
      const laden = mittel(gruppe.map((besuch) => besuch.ort.laden));
      const umgebung = mittel(gruppe.map((besuch) => besuch.ort.umgebung));
      const sterne = mittel([laden, umgebung]);
      if (sterne == null) return [];
      const punkt = gruppe.map((besuch) => besuch.ort).find(hatPunkt);
      const { anbieter } = gruppe[0];
      const name = gruppe.find((besuch) => besuch.ort.name)?.ort.name || anbieter;
      return [
        { name, anbieter, laden, umgebung, sterne, besuche: gruppe, ...(punkt && { lat: punkt.lat, lon: punkt.lon }) },
      ];
    })
    .sort((a, b) => b.sterne - a.sterne || a.name.localeCompare(b.name, "de"));
}
