// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Wie ist die Wärmepumpe gebaut, und wo steht im Detailbild was? Die Angaben kommen aus der bestätigten Anlage
// (server/src/anlage/wpBau.ts). Ohne sie gilt der Monoblock im Freien.

export type Lage = "oben" | "mitte" | "unten" | "ganz";

export interface Tauscher {
  lage: Lage;
  typ: "wendel" | "direkt" | "schicht" | "extern";
  von: "wp" | "solar" | "kessel" | null;
}

// Bausteine neben der Zentralheizung. Mehrere Geräte einer Art stehen zusammen. w, an, modus: was sie gerade tun, null
// = unbekannt.
export type ExtraArt = "ofen" | "direkt" | "dle" | "klima";

export interface Extra {
  art: ExtraArt;
  typ: string | null;
  anzahl: number;
  w: number | null;
  an: boolean | null;
  modus: "heizen" | "kuehlen" | null;
}

// Alles außer Wärmepumpen: Kessel, Fernwärmestation, BHKW
export type KesselArt =
  "gas" | "fluessiggas" | "oel" | "pellets" | "scheitholz" | "hackschnitzel" | "fernwaerme" | "bhkw";

export interface KesselBau {
  art: KesselArt;
  brennwert: boolean;
  kombi: boolean;
  direkt: boolean;
} // kombi: Warmwasser ohne Speicher, direkt: Fernwärme ohne Wärmetauscher

export interface WpBau {
  unpassend?: string[]; // warum das Detailbild diese Anlage nicht richtig zeigen würde, leer oder fehlend = es passt
  wwwp?: { an: boolean | null; w: number | null } | null; // Warmwasser-Wärmepumpe am Speicher
  ohne?: boolean; // keine Heizung mit Heizwasser
  extras?: Extra[];
  kessel?: KesselBau | null; // fehlt bei Wärmepumpen
  quelle: string | null;
  bauform: string | null;
  solarHeizt?: boolean; // Solarthermie am Kombispeicher, durch den auch der Rücklauf der Heizung läuft
  solar: boolean;
  heizstab: boolean;
  stabHoehe?: number;
  tank: boolean;
  tankArt: string | null;
  tauscher: Tauscher[]; // stabHoehe: 0 = Boden, 100 = Deckel
  puffer: { einbindung: "parallel" | "vorlauf" | "ruecklauf"; liter: number | null } | null;
  uebergabe: string | null;
  raumregelung: "keine" | "thermostat" | "einzelraum";
}

export type Variante = "ohne" | "kessel" | "mono" | "innen" | "split" | "hydro" | "erde";

export const VOLL: WpBau = {
  quelle: "luft",
  bauform: "mono_aussen",
  solar: true,
  heizstab: true,
  tank: true,
  tankArt: "trinkwasser",
  tauscher: [
    { lage: "oben", typ: "wendel", von: "wp" },
    { lage: "unten", typ: "wendel", von: "solar" },
  ],
  puffer: null,
  uebergabe: "fussboden",
  raumregelung: "keine",
};

const ERDE = ["sole", "wasser", "nahwaerme"];

// Welche der gezeichneten Heizungen passt?
export function variante(b: Pick<WpBau, "quelle" | "bauform" | "kessel" | "ohne">): Variante {
  if (b.ohne) return "ohne";
  if (b.kessel) return "kessel";
  if (ERDE.includes(b.quelle ?? "")) return "erde"; // steht im Haus, draußen liegt nur die Quelle
  if (b.quelle === "abluft" || b.bauform === "mono_innen") return "innen";
  return b.bauform === "split" || b.bauform === "multisplit" ? "split" : b.bauform === "hydrosplit" ? "hydro" : "mono";
}

export const STOFF: Record<KesselArt, { l: string; kurz: string; geraet: string; kreis: string }> = {
  gas: { l: "Erdgas", kurz: "Gas", geraet: "Gasheizung", kreis: "Kessel" },
  fluessiggas: { l: "Flüssiggas", kurz: "Flüssiggas", geraet: "Flüssiggasheizung", kreis: "Kessel" },
  oel: { l: "Heizöl", kurz: "Öl", geraet: "Ölheizung", kreis: "Kessel" },
  pellets: { l: "Pellets", kurz: "Pellets", geraet: "Pelletkessel", kreis: "Kessel" },
  scheitholz: { l: "Scheitholz", kurz: "Scheitholz", geraet: "Scheitholzkessel", kreis: "Kessel" },
  hackschnitzel: { l: "Hackschnitzel", kurz: "Hackschnitzel", geraet: "Hackschnitzelkessel", kreis: "Kessel" },
  fernwaerme: { l: "Fernwärme", kurz: "Fernwärme", geraet: "Fernwärmestation", kreis: "Netz" },
  bhkw: { l: "Brennstoff", kurz: "BHKW", geraet: "BHKW", kreis: "BHKW" },
};

// Ist das ein Brennstoff, zu dem es eine Zeichnung gibt?
export const istStoff = (x: string): x is KesselArt => x in STOFF;

export const NAME: Record<Variante, string> = {
  ohne: "Keine Zentralheizung",
  kessel: "Kessel",
  mono: "Monoblock",
  innen: "Monoblock innen",
  split: "Split",
  hydro: "Hydrosplit",
  erde: "Sole",
};

export const QUELLE: Record<string, string> = {
  luft: "Außenluft",
  sole: "Erdreich",
  wasser: "Grundwasser",
  abluft: "Abluft",
  nahwaerme: "Kalte Nahwärme",
};

export const UEBERGABE: Record<string, string> = {
  fussboden: "Fußbodenheizung",
  heizkoerper: "Heizkörper",
  wand: "Wandheizung",
  decke: "Deckenheizung",
  konvektor: "Gebläsekonvektoren",
  bauteil: "Betonkern",
  gemischt: "Fußboden und Heizkörper",
};

export const ERKLAERUNG: Record<Variante, string> = {
  kessel: "",
  ohne: "Hier gibt es keine Heizung mit Heizwasser. Die Geräte wärmen die Räume selbst.",
  mono: "Links steht die Außeneinheit mit dem ganzen Kältekreis, ins Haus führt nur Heizwasser.",
  innen: "Der ganze Kältekreis steht im Haus.",
  split:
    "Links steht die Außeneinheit mit Verdampfer und Verdichter. Das Kältemittel führt ins Haus, erst dort geht die Wärme an das Heizwasser über.",
  hydro:
    "Links steht die Außeneinheit mit dem ganzen Kältekreis. Ins Haus führt nur Heizwasser, Pumpe und Umschaltventil sitzen in der Inneneinheit.",
  erde: "Der ganze Kältekreis steht im Haus. Die Wärme kommt über den Kreis links aus dem Boden, deshalb gibt es weder Lüfter noch Abtauen.",
};

export const EXTRA: Record<ExtraArt, { l: string; viele: string }> = {
  ofen: { l: "Ofen", viele: "Öfen" },
  direkt: { l: "Elektroheizung", viele: "Elektroheizungen" },
  dle: { l: "Durchlauferhitzer", viele: "Durchlauferhitzer" },
  klima: { l: "Klimaanlage", viele: "Klimaanlagen" },
};

// Ohne Speicher und Kombitherme macht der Durchlauferhitzer das Warmwasser und bekommt den Platz an der Zapfstelle.
export const zapfDle = (b: WpBau): Extra | undefined =>
  b.tank || b.kessel?.kombi ? undefined : b.extras?.find((e) => e.art === "dle");

// Alle übrigen stehen oben im Haus nebeneinander, die Klimaanlage rechts an der Außenwand. In einem Haus ohne
// Heizwasser stehen elektrische Heizungen dort, wo sonst Heizkörper sind.
export function plaetze(bau: WpBau, mass: Pick<Mass, "raum">): Array<{ e: Extra; x: number }> {
  const zapf = zapfDle(bau);
  const links = bau.ohne ? mass.raum[0] : 764;
  let x = links;
  return (["ofen", "direkt", "dle", "klima"] as const).flatMap((art) => {
    const e = bau.extras?.find((y) => y.art === art);
    if (!e || e === zapf || (bau.ohne && art === "direkt")) return [];
    if (art === "klima") return [{ e, x: bau.solar ? 1092 : 1130 }];
    x += 108;
    return [{ e, x: x - 108 }];
  });
}

// Hält eine frei zusammengestellte Anlage stimmig: Ohne Speicher gibt es weder Heizstab noch Solarthermie, ein
// einzelner Wärmetauscher nimmt die ganze Höhe ein, und nur Gas- und Ölgeräte machen Warmwasser im Durchlauf.
export function stimmig(bau: WpBau): WpBau {
  const kombi = !!bau.kessel?.kombi && !bau.tank && ["gas", "fluessiggas", "oel"].includes(bau.kessel.art);
  const solar = bau.solar && bau.tank;
  const solarHeizt = solar && !bau.ohne && !!bau.solarHeizt;
  return {
    ...bau,
    solarHeizt,
    ...(bau.ohne ? { kessel: null, puffer: null } : {}),
    solar,
    heizstab: bau.heizstab && bau.tank,
    tankArt: !bau.tank
      ? null
      : solarHeizt
        ? "kombi"
        : bau.solarHeizt === false && bau.tankArt === "kombi"
          ? "trinkwasser"
          : (bau.tankArt ?? "trinkwasser"),
    ...(bau.kessel && !bau.ohne ? { kessel: { ...bau.kessel, kombi } } : {}),
    tauscher: !bau.tank
      ? []
      : bau.ohne
        ? solar
          ? [{ lage: "ganz", typ: "wendel", von: "solar" }]
          : []
        : solar
          ? [
              { lage: "oben", typ: "wendel", von: "wp" },
              { lage: "unten", typ: "wendel", von: "solar" },
            ]
          : [{ lage: "ganz", typ: "wendel", von: "wp" }],
  };
}

// Maße der Zeichnung. `hx` ist die linke Kante des Wärmetauschers zum Heizwasser, `wand` die linke Hauswand,
// `traufe` die Höhe, auf der das Dach beginnt, `rueck` die Steigleitung des Rücklaufs, `raum` der Platz für die Räume.
export interface Mass {
  v: Variante;
  hx: number;
  pumpe: number;
  wand: number;
  traufe: number;
  rueck: number;
  aussen: [number, number] | null;
  innen: [number, number] | null;
  raum: [number, number];
  links: number;
}

// Maße der Zeichnung, abhängig von Heizung und Speicher.
export function mass(bau: WpBau): Mass {
  const bauvariante = variante(bau);
  const rechts = bau.tank ? 1008 : bau.kessel?.kombi || zapfDle(bau) ? 1066 : 1226;
  const masse = {
    ohne: { hx: 0, pumpe: 0, wand: 250, traufe: 90, rueck: 0, aussen: null, innen: null, l: 300, links: 170 },
    kessel: {
      hx: 384,
      pumpe: 516,
      wand: 116,
      traufe: 90,
      rueck: 638,
      aussen: null,
      innen: [134, 626],
      l: 722,
      links: 0,
    },
    mono: { hx: 430, pumpe: 516, wand: 624, traufe: 186, rueck: 636, aussen: [44, 576], innen: null, l: 722, links: 0 },
    innen: {
      hx: 430,
      pumpe: 516,
      wand: 48,
      traufe: 90,
      rueck: 638,
      aussen: null,
      innen: [62, 626],
      l: 722,
      links: bau.quelle === "abluft" ? 0 : -70,
    },
    split: {
      hx: 500,
      pumpe: 604,
      wand: 448,
      traufe: 90,
      rueck: 672,
      aussen: [44, 430],
      innen: [460, 658],
      l: 722,
      links: 0,
    },
    hydro: {
      hx: 414,
      pumpe: 616,
      wand: 542,
      traufe: 90,
      rueck: 672,
      aussen: [44, 530],
      innen: [562, 752],
      l: 764,
      links: 0,
    },
    erde: { hx: 430, pumpe: 516, wand: 116, traufe: 90, rueck: 638, aussen: null, innen: [134, 626], l: 722, links: 0 },
  }[bauvariante] as {
    hx: number;
    pumpe: number;
    wand: number;
    traufe: number;
    rueck: number;
    aussen: [number, number] | null;
    innen: [number, number] | null;
    l: number;
    links: number;
  };

  // Beim Monoblock im Freien ist das Haus niedriger. Für weitere Geräte wird es so hoch wie sonst.
  const hoch = bauvariante === "mono" && plaetze(bau, { raum: [masse.l, rechts] }).length > 0;
  return {
    v: bauvariante,
    hx: masse.hx,
    pumpe: masse.pumpe,
    wand: masse.wand,
    traufe: hoch ? 90 : masse.traufe,
    rueck: masse.rueck,
    aussen: masse.aussen,
    innen: masse.innen,
    raum: [masse.l, rechts],
    links: masse.links,
  };
}

// Räume als Kästchen im Haus. Reicht die Höhe nicht, wächst das Haus nach unten um `mehr`.
export const RAUM_MAX = 12;

// Räume in Spalten und Zeilen verteilen. `mehr`: Räume, die keinen Platz fanden.
export function raumRaster(
  anzahl: number,
  mass: Mass,
): { spalten: number; zeilen: number; breite: number; mehr: number; gezeigt: number } {
  const platz = mass.raum[1] - mass.raum[0];
  const spalten = Math.max(1, Math.min(anzahl || 1, Math.floor((platz + 5) / 92)));
  const gezeigt = Math.min(anzahl, Math.max(RAUM_MAX, spalten * 3));
  const zeilen = Math.ceil(gezeigt / spalten);
  return {
    spalten,
    zeilen,
    breite: Math.min(120, (platz + 5) / spalten - 5),
    mehr: Math.max(0, zeilen * 47 - 97),
    gezeigt,
  };
}

// Passen nicht alle Räume ins Bild, bleiben zuerst die ohne Temperatur weg. Die Reihenfolge der gezeigten bleibt.
export function raumAuswahl<T extends { ist: number | null }>(l: T[], platz: number): { drin: T[]; rest: T[] } {
  const drin = new Set([...l.filter((x) => x.ist != null), ...l.filter((x) => x.ist == null)].slice(0, platz));
  return { drin: l.filter((x) => drin.has(x)), rest: l.filter((x) => !drin.has(x)) };
}

// Höhe der Anschlüsse eines Wärmetauschers im Speicher: Eintritt und Austritt.
// Einbauhöhe in Prozent als Höhe in der Zeichnung des Speichers.
export const stabVon = (pct: number): number => 456 - (Math.max(0, Math.min(100, pct)) / 100) * 196;

export const WENDEL: Record<Lage, [number, number]> = {
  oben: [276, 340],
  mitte: [330, 394],
  unten: [384, 448],
  ganz: [276, 448],
};
