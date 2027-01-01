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
  const [roh, k] = text.trim().replace(/^"|"$/g, "").split(",");
  const key = k || schluessel;
  const b = Buffer.from(roh.replace(/_/g, "/").replace(/-/g, "+"), "base64");
  if (!b.length) throw new Error("Die Karte ist leer");
  try {
    return inflateSync(b);
  } catch (e) {
    if (!key) throw new Error("Das Kartenformat ist unbekannt", { cause: e });
  }

  const aes = createHash("sha256").update(key).digest("hex").slice(0, 32);
  for (const iv of START) {
    try {
      const d = createDecipheriv("aes-256-cbc", aes, iv);
      d.setAutoPadding(false);
      return inflateSync(Buffer.concat([d.update(b), d.final()]));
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
export function umrisse(da: (x: number, y: number) => boolean, b: number, h: number, genau = 1.2): Ecke[][] {
  const kanten = new Map<number, number[]>();
  const B = b + 1;
  const ein = (x0: number, y0: number, x1: number, y1: number) => {
    const k = y0 * B + x0;
    const l = kanten.get(k);
    if (l) {
      l.push(y1 * B + x1);
    } else {
      kanten.set(k, [y1 * B + x1]);
    }
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < b; x++) {
      if (da(x, y)) {
        if (y === 0 || !da(x, y - 1)) ein(x, y, x + 1, y);
        if (x === b - 1 || !da(x + 1, y)) ein(x + 1, y, x + 1, y + 1);
        if (y === h - 1 || !da(x, y + 1)) ein(x + 1, y + 1, x, y + 1);
        if (x === 0 || !da(x - 1, y)) ein(x, y + 1, x, y);
      }
    }
  }

  const out: Ecke[][] = [];
  for (const [start] of kanten) {
    while (kanten.get(start)?.length) {
      const ring: Ecke[] = [];
      let k = start;
      do {
        ring.push([k % B, Math.floor(k / B)]);
        const l = kanten.get(k)!;
        k = l.pop()!;
      } while (k !== start && kanten.get(k)?.length);

      if (ring.length >= 12) out.push(vereinfache(ring, genau));
    }
  }

  return out.filter((r) => r.length > 2);
}

// Douglas-Peucker für einen geschlossenen Ring: zwei weit entfernte Punkte bleiben stehen, dazwischen fällt weg, was
// kaum abweicht.
function vereinfache(r: Ecke[], tol: number): Ecke[] {
  let weit = 0,
    d = -1;
  r.forEach(([x, y], i) => {
    const e = (x - r[0][0]) ** 2 + (y - r[0][1]) ** 2;
    if (e > d) {
      d = e;
      weit = i;
    }
  });

  const teil = (l: Ecke[]): Ecke[] => {
    const [a, z] = [l[0], l[l.length - 1]];
    const n = Math.hypot(z[0] - a[0], z[1] - a[1]) || 1;
    let m = 0,
      k = 0;
    for (let i = 1; i < l.length - 1; i++) {
      const e = Math.abs((z[0] - a[0]) * (a[1] - l[i][1]) - (a[0] - l[i][0]) * (z[1] - a[1])) / n;
      if (e > m) {
        m = e;
        k = i;
      }
    }

    return m <= tol ? [a, z] : [...teil(l.slice(0, k + 1)).slice(0, -1), ...teil(l.slice(k))];
  };

  return [...teil(r.slice(0, weit + 1)).slice(0, -1), ...teil([...r.slice(weit), r[0]]).slice(0, -1)];
}

// Gefahrener Weg als Linienzüge. „L“ zählt ab dem letzten Punkt, alle anderen Buchstaben beginnen einen neuen Zug.
function wegVon(tr: unknown): Ecke[][] {
  if (typeof tr !== "string") return [];
  const l: Ecke[][] = [];
  let p: Ecke = [0, 0];
  for (const m of tr.matchAll(/([MWSLl])(-?\d+),(-?\d+)/g)) {
    const x = Number(m[2]);
    const y = Number(m[3]);
    if (m[1] === "L") {
      p = [p[0] + x, p[1] + y];
      (l[l.length - 1] ?? (l.push([]), l[0])).push(p);
    } else {
      p = [x, y];
      if (m[1] === "l" && l.length) {
        l[l.length - 1].push(p);
      } else {
        l.push([p]);
      }
    }
  }

  return l.filter((z) => z.length > 1);
}

// Kopf und Angaben einer Datei, ohne die Zellen auszuwerten.
function kopf(r: Buffer) {
  if (r.length < KOPF) throw new Error("Die Karte ist unvollständig");
  const i = (n: number) => r.readInt16LE(n);
  const b = i(19);
  const h = i(21);
  const ende = KOPF + b * h;
  let j: any = {};
  try {
    j = JSON.parse(r.subarray(ende).toString("utf8"));
  } catch {
    /* ohne Angaben */
  }

  const ort = (v: unknown, x: number): [number, number, number] | null =>
    Array.isArray(v) && v.length > 1 ? punkt(v[0], v[1], v[2] ?? i(x + 4)) : punkt(i(x), i(x + 2), i(x + 4));

  return {
    id: i(0),
    voll: r.readInt8(4) === 73,
    raster: i(17) || 50,
    b,
    h,
    links: j.origin?.[0] ?? i(23),
    unten: j.origin?.[1] ?? i(25),
    zellen: r.subarray(KOPF, ende),
    j,
    roboter: ort(j.robot, 5),
    station: ort(j.charger, 11),
  };
}

// Gespeicherte Karte: Räume, Sperrzonen, Teppiche.
export function liesKarte(text: string, name = "", schluessel?: string): RoboKarte {
  const k = kopf(packeAus(text, schluessel));
  const { j, b, h } = k;
  const seg = j.seg_inf ?? {};
  const ids = Object.keys(seg).map(Number);
  // Zwei Schreibweisen: Neuere Geräte nutzen 5 Bits für den Raum und 2 für die Wand, ältere 6 und 1.
  const neu =
    ["saveMapId", "cover", "diff", "curtain"].some((x) => x in j) &&
    (!ids.length || Math.max(...ids) < 31) &&
    k.zellen.some((z) => (z & 0x20) !== 0);
  const zellen = new Uint8Array(b * h);
  const zahl = new Map<number, number>();
  for (let i = 0; i < zellen.length; i++) {
    const p = k.zellen[i];
    const s = neu ? p & 0x1f : p & 0x3f;
    const n = s > 0 && s < (neu ? 31 : 61) ? s : 0;
    if (n) {
      zellen[i] = n;
      zahl.set(n, (zahl.get(n) ?? 0) + 1);
    }
  }

  const weg = new Set<number>((Array.isArray(j.delsr) ? j.delsr : []).map(Number));
  const mm = ([x, y]: Ecke): Ecke => [k.links + x * k.raster, k.unten + y * k.raster];
  const abschnitte = [...zahl]
    .filter(([id, n]) => !weg.has(id) && n * k.raster ** 2 > 200_000)
    .sort(([a], [c]) => a - c)
    .map(([id, n]): Abschnitt => ({
      id,
      name: nameVon(seg[id]) || TYP[Number(seg[id]?.type)] || `Raum ${id}`,
      m2: Math.round((n * k.raster ** 2) / 1e5) / 10,
      umrisse: umrisse((x, y) => zellen[y * b + x] === id, b, h).map((r) => r.map(mm)),
    }));

  const vw = j.vw ?? {};
  const viereck = ([x0, y0, x1, y1]: number[]): Ecke[] => [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];

  const erkannt: Ecke[][] =
    j.carpet_polygon && Object.keys(j.carpet_polygon).length
      ? Object.values(j.carpet_polygon).flatMap((c: any) => {
          const p = c?.[0];
          if (!Array.isArray(p) || p.length < 6) return [];
          const e: Ecke[] = [];
          for (let i = 0; i + 1 < p.length; i += 2) e.push([p[i], p[i + 1]]);
          return [e];
        })
      : felder(Object.values(j.carpet_info ?? {})).map(viereck);

  return {
    id: k.id,
    name,
    raster: k.raster,
    links: k.links,
    unten: k.unten,
    b,
    h,
    zellen,
    abschnitte,
    zonen: {
      linien: felder(vw.line),
      sperr: felder(vw.rect),
      keinWisch: felder(vw.mop),
      teppiche: felder(vw.addcpt),
      keinTeppich: felder(vw.nocpt),
    },
    erkannt,
    station: k.station,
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
