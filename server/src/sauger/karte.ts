// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Gespeicherte und laufende Karte eines Saugroboters lesen. Der Roboter zählt in Millimetern, x nach rechts und y nach
// oben. Aufbau der Dateien nach github.com/Tasshack/dreame-vacuum (MIT, Copyright (c) 2022 Tasshack).
import { createDecipheriv, createHash } from "node:crypto";
import { inflateSync } from "node:zlib";

export type Ecke = [number, number];

export interface Abschnitt {
  id: number;
  name: string;
  m2: number;
  umrisse: Ecke[][];
} // Raum in der Karte des Roboters

// Was der Roboter meidet oder anders behandelt, so wie er es speichert: x0, y0, x1, y1 und weitere Angaben des Geräts.
export interface Zonen {
  linien: number[][];
  sperr: number[][];
  keinWisch: number[][];
  teppiche: number[][];
  keinTeppich: number[][];
}

export interface RoboKarte {
  id: number;
  name: string;
  raster: number;
  links: number;
  unten: number;
  b: number;
  h: number;
  zellen: Uint8Array; // Abschnitt je Zelle, 0 = nichts
  abschnitte: Abschnitt[];
  zonen: Zonen;
  erkannt: Ecke[][]; // erkannt: Teppiche, die der Roboter selbst gefunden hat
  station: [number, number, number] | null;
  roboter: [number, number, number] | null;
  weg: Ecke[][];
}

const KOPF = 27,
  NICHTS = 32767;

// Anfangswerte, mit denen die Hersteller Karten verschlüsseln. Welcher gilt, hängt vom Modell ab.
const START = [
  "3F0ji4ufBMaH1ThM",
  "4sCv3Q2BtbWVBIB2",
  "6PFiLPYMHLylp7RR",
  "8qnS9dqgT3CppGe1",
  "FmnfaI2pbem0k75t",
  "NRwnBj5FsNPgBNbT",
  "OFULk9To37qRdXY3",
  "RNO4p35b2QKaovHC",
  "dndRQ3z8ACjDdDMo",
  "nf3Zi2Mq8jD5AAOm",
  "ojxGnogHfVuefVfx",
  "qFKhvoAqRFTPfKN6",
  "wRy05fYLQJMRH6Mj",
];

// Kartendatei auspacken. Steht hinter einem Komma oder in `schluessel` ein Schlüssel, ist sie verschlüsselt.
export function packeAus(text: string, schluessel?: string): Buffer {
  const [roh, teile] = text.trim().replace(/^"|"$/g, "").split(",");
  const key = teile || schluessel;
  const puffer = Buffer.from(roh.replace(/_/g, "/").replace(/-/g, "+"), "base64");
  if (!puffer.length) throw new Error("Die Karte ist leer");
  try {
    return inflateSync(puffer);
  } catch (e) {
    if (!key) throw new Error("Das Kartenformat ist unbekannt", { cause: e });
  }

  const aes = createHash("sha256").update(key).digest("hex").slice(0, 32);
  for (const iv of START) {
    try {
      const d = createDecipheriv("aes-256-cbc", aes, iv);
      d.setAutoPadding(false);
      return inflateSync(Buffer.concat([d.update(puffer), d.final()]));
    } catch {
      /* nächster Anfangswert */
    }
  }

  throw new Error("Die Karte lässt sich nicht entschlüsseln");
}

const punkt = (x: number, y: number, a: number): [number, number, number] | null =>
  x === NICHTS || y === NICHTS ? null : [x, y, a];

const felder = (l: unknown): number[][] =>
  (Array.isArray(l) ? l : []).filter(
    (z) => Array.isArray(z) && z.length >= 4 && z.slice(0, 4).every((n: unknown) => typeof n === "number"),
  );

const nameVon = (v: any): string => {
  try {
    const t = v?.name ? Buffer.from(String(v.name), "base64").toString("utf8").trim() : "";
    return /\uFFFD/.test(t) ? String(v.name) : t;
  } catch {
    return "";
  }
};

const TYP = [
  "",
  "Wohnzimmer",
  "Schlafzimmer",
  "Arbeitszimmer",
  "Küche",
  "Esszimmer",
  "Bad",
  "Balkon",
  "Flur",
  "Hauswirtschaftsraum",
  "Ankleide",
  "Besprechung",
  "Büro",
  "Fitnessraum",
  "Hobbyraum",
  "Schlafzimmer",
];

// Umrisse einer Fläche aus Rasterzellen: den Rändern folgen, dann Ecken auf weniger als eine Zelle genau vereinfachen.
export function umrisse(
  belegt: (x: number, y: number) => boolean,
  breite: number,
  hoehe: number,
  genau = 1.2,
): Ecke[][] {
  const kanten = new Map<number, number[]>();
  const zeilenbreite = breite + 1;
  const ein = (x0: number, y0: number, x1: number, y1: number) => {
    const k = y0 * zeilenbreite + x0;
    const l = kanten.get(k);
    if (l) {
      l.push(y1 * zeilenbreite + x1);
    } else {
      kanten.set(k, [y1 * zeilenbreite + x1]);
    }
  };

  for (let y = 0; y < hoehe; y++) {
    for (let x = 0; x < breite; x++) {
      if (belegt(x, y)) {
        if (y === 0 || !belegt(x, y - 1)) ein(x, y, x + 1, y);
        if (x === breite - 1 || !belegt(x + 1, y)) ein(x + 1, y, x + 1, y + 1);
        if (y === hoehe - 1 || !belegt(x, y + 1)) ein(x + 1, y + 1, x, y + 1);
        if (x === 0 || !belegt(x - 1, y)) ein(x, y + 1, x, y);
      }
    }
  }

  const out: Ecke[][] = [];
  for (const [start] of kanten) {
    while (kanten.get(start)?.length) {
      const ring: Ecke[] = [];
      let knoten = start;
      do {
        ring.push([knoten % zeilenbreite, Math.floor(knoten / zeilenbreite)]);
        const l = kanten.get(knoten)!;
        knoten = l.pop()!;
      } while (knoten !== start && kanten.get(knoten)?.length);

      if (ring.length >= 12) out.push(vereinfache(ring, genau));
    }
  }

  return out.filter((r) => r.length > 2);
}

// Douglas-Peucker für einen geschlossenen Ring: zwei weit entfernte Punkte bleiben stehen, dazwischen fällt weg, was
// kaum abweicht.
function vereinfache(ecken: Ecke[], tol: number): Ecke[] {
  let weit = 0,
    groesster = -1;
  ecken.forEach(([x, y], i) => {
    const e = (x - ecken[0][0]) ** 2 + (y - ecken[0][1]) ** 2;
    if (e > groesster) {
      groesster = e;
      weit = i;
    }
  });

  const teil = (teilstueck: Ecke[]): Ecke[] => {
    const [anfang, ende] = [teilstueck[0], teilstueck[teilstueck.length - 1]];
    const laenge = Math.hypot(ende[0] - anfang[0], ende[1] - anfang[1]) || 1;
    let weitester = 0,
      stelle = 0;
    for (let i = 1; i < teilstueck.length - 1; i++) {
      const abstand =
        Math.abs(
          (ende[0] - anfang[0]) * (anfang[1] - teilstueck[i][1]) -
            (anfang[0] - teilstueck[i][0]) * (ende[1] - anfang[1]),
        ) / laenge;
      if (abstand > weitester) {
        weitester = abstand;
        stelle = i;
      }
    }

    return weitester <= tol
      ? [anfang, ende]
      : [...teil(teilstueck.slice(0, stelle + 1)).slice(0, -1), ...teil(teilstueck.slice(stelle))];
  };

  return [...teil(ecken.slice(0, weit + 1)).slice(0, -1), ...teil([...ecken.slice(weit), ecken[0]]).slice(0, -1)];
}

// Gefahrener Weg als Linienzüge. „L“ zählt ab dem letzten Punkt, alle anderen Buchstaben beginnen einen neuen Zug.
function wegVon(text: unknown): Ecke[][] {
  if (typeof text !== "string") return [];
  const wege: Ecke[][] = [];
  let ecke: Ecke = [0, 0];
  for (const treffer of text.matchAll(/([MWSLl])(-?\d+),(-?\d+)/g)) {
    const x = Number(treffer[2]);
    const y = Number(treffer[3]);
    if (treffer[1] === "L") {
      ecke = [ecke[0] + x, ecke[1] + y];
      (wege[wege.length - 1] ?? (wege.push([]), wege[0])).push(ecke);
    } else {
      ecke = [x, y];
      if (treffer[1] === "l" && wege.length) {
        wege[wege.length - 1].push(ecke);
      } else {
        wege.push([ecke]);
      }
    }
  }

  return wege.filter((z) => z.length > 1);
}

// Kopf und Angaben einer Datei, ohne die Zellen auszuwerten.
function kopf(puffer: Buffer) {
  if (puffer.length < KOPF) throw new Error("Die Karte ist unvollständig");
  const ganzzahl = (n: number) => puffer.readInt16LE(n);
  const breite = ganzzahl(19);
  const hoehe = ganzzahl(21);
  const ende = KOPF + breite * hoehe;
  let zusatz: any = {};
  try {
    zusatz = JSON.parse(puffer.subarray(ende).toString("utf8"));
  } catch {
    /* ohne Angaben */
  }

  const ort = (v: unknown, x: number): [number, number, number] | null =>
    Array.isArray(v) && v.length > 1
      ? punkt(v[0], v[1], v[2] ?? ganzzahl(x + 4))
      : punkt(ganzzahl(x), ganzzahl(x + 2), ganzzahl(x + 4));

  return {
    id: ganzzahl(0),
    voll: puffer.readInt8(4) === 73,
    raster: ganzzahl(17) || 50,
    b: breite,
    h: hoehe,
    links: zusatz.origin?.[0] ?? ganzzahl(23),
    unten: zusatz.origin?.[1] ?? ganzzahl(25),
    zellen: puffer.subarray(KOPF, ende),
    j: zusatz,
    roboter: ort(zusatz.robot, 5),
    station: ort(zusatz.charger, 11),
  };
}

// Gespeicherte Karte: Räume, Sperrzonen, Teppiche.
export function liesKarte(text: string, name = "", schluessel?: string): RoboKarte {
  const kopfdaten = kopf(packeAus(text, schluessel));
  const { j: zusatz, b: breite, h: hoehe } = kopfdaten;
  const seg = zusatz.seg_inf ?? {};
  const ids = Object.keys(seg).map(Number);
  // Zwei Schreibweisen: Neuere Geräte nutzen 5 Bits für den Raum und 2 für die Wand, ältere 6 und 1.
  const neu =
    ["saveMapId", "cover", "diff", "curtain"].some((x) => x in zusatz) &&
    (!ids.length || Math.max(...ids) < 31) &&
    kopfdaten.zellen.some((z) => (z & 0x20) !== 0);
  const zellen = new Uint8Array(breite * hoehe);
  const zahl = new Map<number, number>();
  for (let i = 0; i < zellen.length; i++) {
    const p = kopfdaten.zellen[i];
    const s = neu ? p & 0x1f : p & 0x3f;
    const n = s > 0 && s < (neu ? 31 : 61) ? s : 0;
    if (n) {
      zellen[i] = n;
      zahl.set(n, (zahl.get(n) ?? 0) + 1);
    }
  }

  const weg = new Set<number>((Array.isArray(zusatz.delsr) ? zusatz.delsr : []).map(Number));
  const inMillimeter = ([x, y]: Ecke): Ecke => [
    kopfdaten.links + x * kopfdaten.raster,
    kopfdaten.unten + y * kopfdaten.raster,
  ];
  const abschnitte = [...zahl]
    .filter(([id, n]) => !weg.has(id) && n * kopfdaten.raster ** 2 > 200_000)
    .sort(([a], [c]) => a - c)
    .map(([id, n]): Abschnitt => ({
      id,
      name: nameVon(seg[id]) || TYP[Number(seg[id]?.type)] || `Raum ${id}`,
      m2: Math.round((n * kopfdaten.raster ** 2) / 1e5) / 10,
      umrisse: umrisse((x, y) => zellen[y * breite + x] === id, breite, hoehe).map((r) => r.map(inMillimeter)),
    }));

  const sperren = zusatz.vw ?? {};
  const viereck = ([x0, y0, x1, y1]: number[]): Ecke[] => [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];

  const erkannt: Ecke[][] =
    zusatz.carpet_polygon && Object.keys(zusatz.carpet_polygon).length
      ? Object.values(zusatz.carpet_polygon).flatMap((c: any) => {
          const p = c?.[0];
          if (!Array.isArray(p) || p.length < 6) return [];
          const e: Ecke[] = [];
          for (let i = 0; i + 1 < p.length; i += 2) e.push([p[i], p[i + 1]]);
          return [e];
        })
      : felder(Object.values(zusatz.carpet_info ?? {})).map(viereck);

  return {
    id: kopfdaten.id,
    name,
    raster: kopfdaten.raster,
    links: kopfdaten.links,
    unten: kopfdaten.unten,
    b: breite,
    h: hoehe,
    zellen,
    abschnitte,
    zonen: {
      linien: felder(sperren.line),
      sperr: felder(sperren.rect),
      keinWisch: felder(sperren.mop),
      teppiche: felder(sperren.addcpt),
      keinTeppich: felder(sperren.nocpt),
    },
    erkannt,
    station: kopfdaten.station,
    roboter: null,
    weg: [],
  };
}

// Kartenverzeichnis des Roboters: alle gespeicherten Karten und welche gerade gilt.
export function liesListe(datei: string): {
  aktiv: number;
  karten: Array<{ text?: string; objekt?: string; name: string }>;
} {
  const j = JSON.parse(datei);
  return {
    aktiv: Number(j.curr_id),
    karten: (Array.isArray(j.mapstr) ? j.mapstr : [])
      .map((m: any) => ({ text: m.map || undefined, objekt: m.rismobj || undefined, name: String(m.name ?? "") }))
      .filter((m: { text?: string; objekt?: string }) => m.text || m.objekt),
  };
}

// Laufende Karte: wo der Roboter steht, welchen Weg er gefahren ist und, falls enthalten, die gespeicherte Karte
// dahinter.
export function liesLauf(
  text: string,
  schluessel?: string,
): { roboter: RoboKarte["roboter"]; station: RoboKarte["station"]; weg: Ecke[][]; gespeichert: string | null } {
  const k = kopf(packeAus(text, schluessel));
  return {
    roboter: k.roboter,
    station: k.station,
    weg: wegVon(k.j.tr),
    gespeichert: typeof k.j.rism === "string" && k.j.rism ? k.j.rism : null,
  };
}
