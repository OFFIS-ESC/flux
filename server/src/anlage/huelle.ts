// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Gebäudehülle: Aufbauten des Hauses und Außenflächen je Raum. Diese Datei liegt gleichlautend in server/src/anlage und
// web/src/anlage, test/heizlast.test.ts prüft das. Sie importiert nichts.

export type AufbauArt = "wand" | "fenster" | "tuer" | "dach" | "decke" | "boden" | "innenwand";

export interface Aufbau {
  id: string;
  art: AufbauArt;
  name: string;
  u?: number;
  vorlage?: boolean;
  g?: number;
  schichten?: Schicht[];
  hinterlueftet?: boolean;
  // g: Anteil der Sonnenenergie, der durchs Fenster kommt. Mit Schichten ergibt sich u daraus. u in W/(m²K), vorlage:
  // Pauschalwert, nicht vom Nutzer
}

export type FlaechenArt = "wand" | "dach" | "decke" | "boden" | "innenwand";
export type Grenze = "aussen" | "erdreich" | "unbeheizt";
export type Richtung = "n" | "no" | "o" | "so" | "s" | "sw" | "w" | "nw";

export interface Oeffnung {
  id: string;
  art: "fenster" | "tuer";
  breite?: number;
  hoehe?: number;
  anzahl?: number;
  aufbau?: string;
  verschattung?: Verschattung;
}

export interface Flaeche {
  id: string;
  art: FlaechenArt;
  grenzt: Grenze;
  richtung?: Richtung;
  neigung?: number;
  laenge?: number;
  hoehe?: number;
  m2?: number;
  aufbau?: string;
  azimut?: number;
  geschaetzt?: boolean;
  oeffnungen?: Oeffnung[];
}

export interface Schicht {
  id: string;
  name: string;
  dicke?: number;
  lambda?: number;
  r?: number;
  holz?: number;
} // dicke in cm, lambda in W/(mK), r statt beidem bei Luftschichten in m²K/W, holz: Anteil der Balken in %

export type Verschattung = "leicht" | "stark";

export const VERSCHATTUNG: Record<Verschattung, [string, number]> = {
  leicht: ["teilweise verschattet", 0.7],
  stark: ["stark verschattet", 0.4],
}; // Anteil der Sonne, der ankommt

export const AUFBAUTEN: Record<AufbauArt, string> = {
  wand: "Außenwand",
  fenster: "Fenster",
  tuer: "Außentür",
  dach: "Dach",
  decke: "Decke zum Dachraum",
  boden: "Boden oder Kellerdecke",
  innenwand: "Wand zu unbeheizt",
};

export const FLAECHEN: Record<FlaechenArt, { l: string; grenzt: Grenze[]; mitRichtung?: boolean; aufRaum?: boolean }> =
  {
    // aufRaum: üblicherweise so groß wie der Raum
    wand: { l: "Außenwand", grenzt: ["aussen", "erdreich"], mitRichtung: true },
    dach: { l: "Dachfläche", grenzt: ["aussen"], mitRichtung: true, aufRaum: true },
    decke: { l: "Decke", grenzt: ["unbeheizt", "aussen"], aufRaum: true },
    boden: { l: "Boden", grenzt: ["erdreich", "unbeheizt", "aussen"], aufRaum: true },
    innenwand: { l: "Wand zu unbeheiztem Raum", grenzt: ["unbeheizt"] },
  };

export const GRENZEN: Record<Grenze, string> = {
  aussen: "Außenluft",
  erdreich: "Erdreich",
  unbeheizt: "unbeheizten Raum",
};

export const RICHTUNGEN: Array<[Richtung, string]> = [
  ["n", "Norden"],
  ["no", "Nordosten"],
  ["o", "Osten"],
  ["so", "Südosten"],
  ["s", "Süden"],
  ["sw", "Südwesten"],
  ["w", "Westen"],
  ["nw", "Nordwesten"],
];

export const HOEHE = 2.5; // m, wenn beim Raum nichts steht

// ---- Flächen ---------------------------------------------------------------------
const rund = (x: number, n = 2) => Math.round(x * 10 ** n) / 10 ** n;
// Fläche von Fenstern oder Türen einer Art, alle Stück zusammen.
export const oeffnungM2 = (o: Oeffnung): number => (o.breite ?? 0) * (o.hoehe ?? 0) * (o.anzahl ?? 1);

// Fläche samt Fenstern und Türen: eingetragen oder aus Länge mal Höhe. null, wenn beides fehlt.
export function bruttoM2(f: Flaeche, raumhoehe = HOEHE): number | null {
  if (f.m2 != null) return f.m2;
  return f.laenge != null ? rund(f.laenge * (f.hoehe ?? raumhoehe)) : null;
}

// Fläche ohne Fenster und Türen.
export const nettoM2 = (f: Flaeche, raumhoehe = HOEHE): number | null => {
  const b = bruttoM2(f, raumhoehe);
  return b == null ? null : rund(Math.max(0, b - (f.oeffnungen ?? []).reduce((n, o) => n + oeffnungM2(o), 0)));
};

// Wohin zeigt die Fläche? 0 = Norden, 90 = Osten. Aus dem Grundriss genau, sonst Himmelsrichtung plus Drehung des
// Hauses.
export function azimutVon(f: Pick<Flaeche, "azimut" | "richtung">, drehung = 0): number | null {
  const i = RICHTUNGEN.findIndex(([r]) => r === f.richtung);
  const a = f.azimut ?? (i < 0 ? null : i * 45 + drehung);
  return a == null ? null : ((a % 360) + 360) % 360;
}

// Himmelsrichtung zu einem Winkel, 0° ist Norden, im Uhrzeigersinn.
export const richtungVon = (azimut: number): Richtung =>
  RICHTUNGEN[Math.round((((azimut % 360) + 360) % 360) / 45) % 8][0];

// ---- Schichten -------------------------------------------------------------------
// Übliche Bemessungswerte der Wärmeleitfähigkeit nach DIN 4108-4 und DIN EN ISO 10456, für genaue Werte zählt das
// Datenblatt. Drittes Feld: Gruppe in der Auswahl. Namen bleiben, wie sie sind, denn gespeicherte Schichten nennen sie.
export const MATERIALIEN: Array<[string, number, string]> = [
  ["Gipsputz", 0.7, "Putz und Platten"],
  ["Kalkzementputz", 1, "Putz und Platten"],
  ["Lehmputz", 0.8, "Putz und Platten"],
  ["Wärmedämmputz", 0.07, "Putz und Platten"],
  ["Gipskarton", 0.25, "Putz und Platten"],
  ["Gipsfaserplatte", 0.32, "Putz und Platten"],
  ["Holzwolle-Leichtbauplatte", 0.09, "Putz und Platten"],
  ["Fliesen", 1.3, "Putz und Platten"],
  ["Kalksandstein", 0.99, "Mauerwerk"],
  ["Kalksandstein, leicht", 0.7, "Mauerwerk"],
  ["Hochlochziegel", 0.5, "Mauerwerk"],
  ["Leichtziegel (1980er und 1990er)", 0.21, "Mauerwerk"],
  ["Wärmedämmziegel", 0.1, "Mauerwerk"],
  ["Vollziegel", 0.81, "Mauerwerk"],
  ["Klinker", 0.96, "Mauerwerk"],
  ["Porenbeton", 0.1, "Mauerwerk"],
  ["Porenbeton, älter", 0.21, "Mauerwerk"],
  ["Bims- oder Leichtbetonstein", 0.35, "Mauerwerk"],
  ["Hohlblockstein aus Beton", 0.92, "Mauerwerk"],
  ["Sandstein", 2.3, "Mauerwerk"],
  ["Kalkstein", 1.7, "Mauerwerk"],
  ["Granit", 2.8, "Mauerwerk"],
  ["Stampflehm", 1.1, "Mauerwerk"],
  ["Leichtlehm", 0.3, "Mauerwerk"],
  ["Beton", 2, "Beton, Estrich und Schüttung"],
  ["Stahlbeton", 2.3, "Beton, Estrich und Schüttung"],
  ["Zementestrich", 1.4, "Beton, Estrich und Schüttung"],
  ["Calciumsulfatestrich", 1.2, "Beton, Estrich und Schüttung"],
  ["Gussasphalt", 0.7, "Beton, Estrich und Schüttung"],
  ["Sand oder Schlacke", 0.7, "Beton, Estrich und Schüttung"],
  ["Blähtonschüttung", 0.16, "Beton, Estrich und Schüttung"],
  ["Mineralwolle", 0.035, "Dämmung"],
  ["Mineralwolle, älter", 0.045, "Dämmung"],
  ["EPS (Styropor)", 0.035, "Dämmung"],
  ["EPS, grau", 0.032, "Dämmung"],
  ["EPS, älter", 0.04, "Dämmung"],
  ["XPS", 0.035, "Dämmung"],
  ["PUR oder PIR", 0.024, "Dämmung"],
  ["Phenolharz", 0.022, "Dämmung"],
  ["Holzfaser", 0.042, "Dämmung"],
  ["Zellulose", 0.04, "Dämmung"],
  ["Kerndämmung, eingeblasen", 0.035, "Dämmung"],
  ["Schaumglas", 0.045, "Dämmung"],
  ["Perlite", 0.05, "Dämmung"],
  ["Calciumsilikat", 0.065, "Dämmung"],
  ["Kork", 0.045, "Dämmung"],
  ["Hanf", 0.043, "Dämmung"],
  ["Schafwolle", 0.04, "Dämmung"],
  ["Stroh", 0.052, "Dämmung"],
  ["Vakuumdämmung", 0.008, "Dämmung"],
  ["Holz", 0.13, "Holz"],
  ["Hartholz, Eiche oder Buche", 0.18, "Holz"],
  ["OSB", 0.13, "Holz"],
  ["Spanplatte", 0.14, "Holz"],
  ["Sperrholz", 0.17, "Holz"],
  ["Linoleum oder PVC", 0.17, "Beläge und Sonstiges"],
  ["Teppich", 0.06, "Beläge und Sonstiges"],
  ["Dach- oder Bitumenbahn", 0.23, "Beläge und Sonstiges"],
  ["Dachziegel", 1, "Beläge und Sonstiges"],
  ["Glas", 1, "Beläge und Sonstiges"],
];

const HOLZ = 0.13;

const UEBERGANG: Record<AufbauArt, [number, number]> = {
  wand: [0.13, 0.04],
  fenster: [0.13, 0.04],
  tuer: [0.13, 0.04],
  dach: [0.1, 0.04],
  decke: [0.1, 0.04],
  boden: [0.17, 0.04],
  innenwand: [0.13, 0.13],
}; // Übergang innen und außen

// U-Wert nach dem vereinfachten Verfahren der DIN EN ISO 6946. Balken in der Dämmung zählen über den oberen und unteren
// Grenzwert. Hinter einer belüfteten Luftschicht ist es windstill, dort gilt außen derselbe Übergang wie innen.
export function uWert(art: AufbauArt, schichten: Schicht[], hinterlueftet = false): number | null {
  const [innen, frei] = UEBERGANG[art];
  const aussen = hinterlueftet ? innen : frei;
  const widerstand = (s: Schicht, holz = false): number | null => {
    if (s.r != null) return s.r;
    const x = holz ? HOLZ : s.lambda;
    return s.dicke && x ? s.dicke / 100 / x : null;
  };

  if (!schichten.length || schichten.some((s) => widerstand(s) == null)) return null;
  const teil = (s: Schicht) => (s.r == null ? Math.min(100, s.holz ?? 0) / 100 : 0);
  const wege = schichten.reduce<Array<{ anteil: number; r: number }>>(
    (w, s) =>
      w.flatMap((x) => {
        const p = teil(s);
        return [
          { anteil: x.anteil * (1 - p), r: x.r + widerstand(s)! },
          ...(p ? [{ anteil: x.anteil * p, r: x.r + widerstand(s, true)! }] : []),
        ];
      }),
    [{ anteil: 1, r: innen + aussen }],
  );

  const oben = 1 / wege.reduce((n, x) => n + x.anteil / x.r, 0);
  const unten =
    innen +
    aussen +
    schichten.reduce((n, s) => {
      const p = teil(s);
      return n + (p ? 1 / ((1 - p) / widerstand(s)! + p / widerstand(s, true)!) : widerstand(s)!);
    }, 0);

  return rund(2 / (oben + unten), 3);
}

// Ohne Angabe aus dem U-Wert geschätzt: Je besser das Glas dämmt, desto weniger Sonne kommt durch.
export const gWert = (x: Pick<Aufbau, "g" | "u"> | undefined): number =>
  x?.g ?? (x?.u == null || x.u > 1.5 ? 0.7 : x.u > 1 ? 0.6 : 0.5);

// ---- Vorlagen --------------------------------------------------------------------
// Pauschalwerte je Baualter aus der „Bekanntmachung der Regeln zur Datenaufnahme und Datenverwendung im
// Wohngebäudebestand“ (Tabellen 2 und 3): Hochlochziegel oder Holzrahmen, Dach in Holz, Holzbalkendecke,
// Stahlbetonboden, Kunststofffenster. Ab 2009 das Referenzgebäude (EnEV 2009, GEG Anlage 1), saniert nach GEG Anlage 7,
// Effizienzhaus nach den Bauteilwerten für das KfW-Effizienzhaus 55. Die Wand zu unbeheizten Räumen folgt der
// Außenwand.
type Werte = Record<AufbauArt, number>;

const alt =
  (wand: number, holz: number, dach: number, decke: number, boden: number, fenster: number) =>
  (h: boolean): Werte => ({
    wand: h ? holz : wand,
    dach,
    decke,
    boden,
    fenster,
    tuer: 2.9,
    innenwand: h ? holz : wand,
  });

const fest = (w: Werte) => () => w;

const KLASSEN: Array<{ bis: number; l: string; werte: (holz: boolean) => Werte; bruecken: number; n50: number }> = [
  { bis: 1918, l: "bis 1918", werte: alt(1.4, 0.5, 2.6, 1.0, 1.6, 3.0), bruecken: 0.1, n50: 6 },
  { bis: 1948, l: "1919 bis 1948", werte: alt(1.4, 0.5, 1.4, 1.0, 1.6, 3.0), bruecken: 0.1, n50: 6 },
  { bis: 1957, l: "1949 bis 1957", werte: alt(1.4, 0.5, 1.4, 0.8, 2.3, 3.0), bruecken: 0.1, n50: 6 },
  { bis: 1968, l: "1958 bis 1968", werte: alt(1.4, 0.5, 1.4, 0.7, 1.2, 3.0), bruecken: 0.1, n50: 6 },
  { bis: 1978, l: "1969 bis 1978", werte: alt(1.0, 0.5, 0.8, 0.6, 1.2, 3.0), bruecken: 0.1, n50: 5 },
  { bis: 1983, l: "1979 bis 1983", werte: alt(0.8, 0.5, 0.7, 0.4, 0.8, 3.0), bruecken: 0.1, n50: 4 },
  { bis: 1994, l: "1984 bis 1994", werte: alt(0.6, 0.4, 0.5, 0.3, 0.6, 3.0), bruecken: 0.1, n50: 4 },
  { bis: 2008, l: "1995 bis 2008", werte: alt(0.5, 0.4, 0.3, 0.3, 0.6, 1.9), bruecken: 0.1, n50: 3 },
  {
    bis: 9999,
    l: "ab 2009",
    werte: fest({ wand: 0.28, dach: 0.2, decke: 0.2, boden: 0.35, fenster: 1.3, tuer: 1.8, innenwand: 0.35 }),
    bruecken: 0.05,
    n50: 1.5,
  },
];

const SANIERT = {
  l: "energetisch saniert",
  werte: fest({ wand: 0.24, dach: 0.24, decke: 0.24, boden: 0.3, fenster: 1.3, tuer: 1.8, innenwand: 0.3 }),
  bruecken: 0.1,
  n50: 3,
};

const EFFIZIENZ = {
  l: "Effizienzhaus 55",
  werte: fest({ wand: 0.2, dach: 0.14, decke: 0.14, boden: 0.25, fenster: 0.9, tuer: 1.2, innenwand: 0.25 }),
  bruecken: 0.05,
  n50: 1.5,
};

const JAHR: Record<string, number> = { vor1979: 1965, bis1995: 1988, bis2009: 2003, ab2009: 2012 };

// Was ist für dieses Haus üblich? `null`, solange weder Baujahr noch Standard bekannt sind.
export function vorlage(
  gebaeude: Record<string, unknown>,
): { l: string; werte: Werte; bruecken: number; n50: number } | null {
  const jahr =
    typeof gebaeude.baujahr === "number" && gebaeude.baujahr > 1000
      ? gebaeude.baujahr
      : JAHR[String(gebaeude.standard)];
  const katalog =
    gebaeude.standard === "effizienz"
      ? EFFIZIENZ
      : gebaeude.standard === "saniert"
        ? SANIERT
        : jahr
          ? KLASSEN.find((x) => jahr <= x.bis)!
          : null;

  return (
    katalog && {
      l: katalog.l,
      werte: katalog.werte(gebaeude.bauweise === "holz"),
      bruecken: katalog.bruecken,
      n50: katalog.n50,
    }
  );
}

// ---- Einlesen --------------------------------------------------------------------
const KENNUNG = /^[\w-]{1,80}$/;

const zahl = (v: unknown, bis: number): number | undefined =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= bis ? v : undefined;

const hat = (o: object, k: unknown): boolean => typeof k === "string" && Object.hasOwn(o, k);

const ohneLeer = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

const liste = (l: unknown, n: number): any[] =>
  Array.isArray(l)
    ? l.slice(0, n).filter((x, i, a) => x && KENNUNG.test(String(x.id)) && a.findIndex((y) => y?.id === x.id) === i)
    : [];

function liesU(roh: any): Pick<Aufbau, "u" | "schichten" | "hinterlueftet"> {
  if (!Array.isArray(roh.schichten)) return { u: zahl(roh.u, 10) };
  const schichten = liste(roh.schichten, 20).map((s) =>
    ohneLeer<Schicht>({
      id: String(s.id),
      name: typeof s.name === "string" ? s.name.slice(0, 60) : "",
      dicke: zahl(s.dicke, 500),
      lambda: zahl(s.lambda, 500),
      r: zahl(s.r, 20),
      holz: zahl(s.holz, 100),
    }),
  );

  const hinterlueftet = (roh.hinterlueftet === true && (roh.art === "dach" || roh.art === "wand")) || undefined;
  return { schichten, u: uWert(roh.art, schichten, hinterlueftet) ?? undefined, hinterlueftet };
}

// Gespeicherte Bauteilaufbauten prüfen. Unbekannte Arten fallen weg.
export const liesAufbauten = (roh: unknown): Aufbau[] =>
  liste(roh, 60)
    .filter((x) => hat(AUFBAUTEN, x.art))
    .map((x) =>
      ohneLeer({
        id: String(x.id),
        art: x.art as AufbauArt,
        name: (typeof x.name === "string" && x.name.trim().slice(0, 80)) || AUFBAUTEN[x.art as AufbauArt],
        ...liesU(x),
        vorlage: (x.vorlage === true && !Array.isArray(x.schichten)) || undefined,
        g: x.art === "fenster" ? zahl(x.g, 1) : undefined,
      }),
    );

// Gespeicherte Flächen eines Raums prüfen. Verweise auf fehlende Aufbauten fallen weg.
export function liesFlaechen(roh: unknown, aufbauten: Aufbau[]): Flaeche[] {
  const passt = (id: unknown, art: AufbauArt) =>
    aufbauten.some((a) => a.id === id && a.art === art) ? String(id) : undefined;

  return liste(roh, 40)
    .filter((x) => hat(FLAECHEN, x.art))
    .map((eintrag) => {
      const art = eintrag.art as FlaechenArt;
      const info = FLAECHEN[art];
      return ohneLeer<Flaeche>({
        id: String(eintrag.id),
        art,
        grenzt: info.grenzt.includes(eintrag.grenzt) ? eintrag.grenzt : info.grenzt[0],
        richtung: info.mitRichtung && RICHTUNGEN.some(([r]) => r === eintrag.richtung) ? eintrag.richtung : undefined,
        neigung: art === "dach" ? zahl(eintrag.neigung, 90) : undefined,
        laenge: zahl(eintrag.laenge, 200),
        hoehe: zahl(eintrag.hoehe, 30),
        m2: zahl(eintrag.m2, 10000),
        aufbau: passt(eintrag.aufbau, art),
        azimut: info.mitRichtung ? zahl(eintrag.azimut, 360) : undefined,
        geschaetzt: eintrag.geschaetzt === true || undefined,
        oeffnungen:
          art === "wand" || art === "dach"
            ? liste(eintrag.oeffnungen, 20)
                .filter((o) => o.art === "fenster" || o.art === "tuer")
                .map((o) =>
                  ohneLeer<Oeffnung>({
                    id: String(o.id),
                    art: o.art,
                    breite: zahl(o.breite, 50),
                    hoehe: zahl(o.hoehe, 20),
                    anzahl: zahl(o.anzahl, 50),
                    aufbau: passt(o.aufbau, o.art),
                    verschattung: hat(VERSCHATTUNG, o.verschattung) ? o.verschattung : undefined,
                  }),
                )
            : undefined,
      });
    });
}
