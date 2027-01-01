// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Saugroboter von Dreame und Mova: Nummern der Messwerte und Befehle (MIOT, „siid.piid“) und ihre Bedeutung auf
// Deutsch. Die Kenntnis des Protokolls stammt aus github.com/Tasshack/dreame-vacuum (MIT, Copyright (c) 2022 Tasshack)
// und github.com/didiervanuffelen/Homey.Mova (MIT, Copyright (c) 2026 Didier).

// Was der Roboter tun soll. „nacheinander“ saugt erst den ganzen Auftrag und wischt danach.
export type Art = "saugen" | "wischen" | "beides" | "nacheinander";

export const ARTEN: Record<Art, string> = {
  saugen: "Saugen",
  wischen: "Wischen",
  beides: "Saugen und wischen",
  nacheinander: "Erst saugen, dann wischen",
};

// Ist das eine bekannte Art der Reinigung?
export const istArt = (x: unknown): x is Art => typeof x === "string" && x in ARTEN;

export const WERTE = {
  zustand: [2, 1],
  fehler: [2, 2],
  akku: [3, 1],
  laden: [3, 2],
  status: [4, 1],
  minuten: [4, 2],
  flaeche: [4, 3],
  saugstufe: [4, 4],
  wasser: [4, 5],
  aufgabe: [4, 7],
  modus: [4, 23],
  station: [4, 25],
  anheben: [4, 45],
  automatik: [4, 50],
  buerste: [9, 2],
  seitenbuerste: [10, 2],
  filter: [11, 1],
  gesamtMin: [12, 2],
  gesamtZahl: [12, 3],
  gesamtM2: [12, 4],
  sensor: [16, 1],
  mopp: [18, 1],
} as const;

export type Wertname = keyof typeof WERTE;
export const KARTE = { daten: [6, 1], objekt: [6, 3], liste: [6, 8] } as const;

export const BEFEHLE = {
  start: [2, 1],
  pause: [2, 2],
  basis: [3, 1],
  auftrag: [4, 1],
  stopp: [4, 2],
  quittieren: [4, 3],
  waschen: [4, 4],
  karteHolen: [6, 1],
  karteAendern: [6, 2],
  orten: [7, 1],
  absaugen: [15, 1],
  buerste: [9, 1],
  seitenbuerste: [10, 1],
  filter: [11, 1],
  sensor: [16, 1],
  mopp: [18, 1],
} as const;

export type Befehl = keyof typeof BEFEHLE;

export const VERSCHLEISS: Array<[Extract<Wertname, Befehl>, string]> = [
  ["buerste", "Hauptbürste"],
  ["seitenbuerste", "Seitenbürste"],
  ["filter", "Filter"],
  ["sensor", "Sensoren reinigen"],
  ["mopp", "Wischpads"],
];

const ZUSTAND: Record<number, string> = {
  1: "Saugt",
  2: "Bereit",
  3: "Pausiert",
  4: "Fehler",
  5: "Fährt zur Station",
  6: "Lädt",
  7: "Wischt",
  8: "Trocknet die Wischpads",
  9: "Wäscht die Wischpads",
  10: "Fährt zum Waschen",
  11: "Erstellt eine Karte",
  12: "Saugt und wischt",
  13: "Geladen",
  14: "Aktualisiert sich",
  16: "Station wird zurückgesetzt",
  17: "Holt die Wischpads",
  18: "Legt die Wischpads ab",
  19: "Prüft das Wasser",
  20: "Füllt Wasser nach",
  21: "Waschen pausiert",
  22: "Wird abgesaugt",
  23: "Ferngesteuert",
  24: "Lädt",
  25: "Reinigt nach",
  26: "Folgt einer Person",
  27: "Reinigt eine Stelle",
  28: "Fährt zum Absaugen",
  29: "Wartet auf einen Auftrag",
  30: "Station reinigt sich",
  31: "Fährt zum Abpumpen",
  32: "Pumpt ab",
  33: "Pumpt ab",
  34: "Wird geleert",
  35: "Trocknet den Staubbeutel",
  36: "Trocknen pausiert",
  37: "Reinigt nach",
  38: "Reinigt nach",
  97: "Arbeitet einen Kurzbefehl ab",
  98: "Überwacht",
  99: "Überwachung pausiert",
  101: "Erste Grundreinigung",
  102: "Grundreinigung pausiert",
};

// Zustand des Geräts in Worten.
export const zustandText = (z: number | undefined): string => (z == null ? "Unbekannt" : (ZUSTAND[z] ?? "Beschäftigt"));

// Meldungen zu Fehlernummern. Hinweise (`H`) sind Bitten, keine Störung.
const FEHLER: Array<[number[], string]> = [
  [[1, 6, 2], "Der Roboter meldet einen Absturz. Stelle ihn auf ebenen Boden."],
  [[3, 5], "Der Stoßfänger klemmt."],
  [[8, 9], "Staubbehälter oder Wassertank fehlt."],
  [[10, 105, 107, 116, 213], "Der Frischwassertank ist leer oder fehlt."],
  [[11, 101, 104, 121], "Der Staubbeutel ist voll."],
  [[102, 103], "Der Deckel der Station ist offen."],
  [[12], "Die Hauptbürste klemmt."],
  [[13], "Die Seitenbürste klemmt."],
  [[14], "Das Gebläse ist gestört."],
  [[15, 16, 31, 32, 228], "Ein Antriebsrad klemmt."],
  [[17, 18, 47, 63, 64, 80, 81, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 200, 226], "Der Roboter steckt fest."],
  [[19, 21, 28], "Der Roboter lädt nicht. Prüfe die Ladekontakte."],
  [[20, 75], "Der Akku ist leer."],
  [[29, 22], "Der Akku ist gestört."],
  [[48, 49, 79, 217], "Der Laserturm ist blockiert."],
  [[51], "Der Filter ist verstopft."],
  [[59, 65, 66, 67], "Der Roboter steht in einer Sperrzone."],
  [[61, 62], "Der Weg zum Ziel ist versperrt."],
  [[78], "Der Roboter steht in einem ausgeblendeten Raum."],
  [[71, 72, 201, 202], "Ein Wischpad klemmt oder ist abgefallen."],
  [[74, 85, 120, 126, 127, 215], "Die Wischpads fehlen oder sitzen nicht richtig."],
  [[76, 86, 106, 108, 118, 214], "Der Schmutzwassertank ist voll oder fehlt."],
  [[109, 110, 125, 227], "Das Schmutzwasser läuft nicht ab."],
  [[119, 124, 129], "Das Waschbrett der Station ist gestört oder verschmutzt."],
  [[117, 128], "Die Station ist nicht erreichbar."],
  [[1000], "Der Roboter findet nicht zur Station zurück."],
];

const HINWEIS: Array<[number[], string]> = [
  [[68, 69, 70], "Nimm die Wischpads ab oder reinige sie."],
  [[111, 112, 114], "Die Wischpads sollten gereinigt werden."],
];

const LEER = new Set([0, -1, 30, 38, 44, 46, 54, 56, 57, 122]);

// Fehlernummer in Worten. `null`, wenn nichts zu tun ist.
export function fehlerText(n: number | undefined): { text: string; hinweis: boolean } | null {
  if (n == null || LEER.has(n)) return null;
  const h = HINWEIS.find(([l]) => l.includes(n));
  if (h) return { text: h[1], hinweis: true };
  return {
    text: FEHLER.find(([l]) => l.includes(n))?.[1] ?? `Störung ${n}. Näheres steht in der App des Herstellers.`,
    hinweis: false,
  };
}

export type Lage = "reinigt" | "pausiert" | "rueckweg" | "station" | "bereit" | "fehler";
const PAUSE = new Set([6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 21, 23, 24, 31, 32, 33]);

// Grober Zustand aus Aufgabe, Zustand und Fehler. Solange eine Aufgabe offen ist, gilt auch das Waschen zwischendurch
// als Reinigung.
export function lageVon(werte: Partial<Record<Wertname, number>>): Lage {
  const aufgabe = werte.aufgabe ?? 0;
  const zustand = werte.zustand ?? 2;
  const fehler = fehlerText(werte.fehler);
  if (fehler && !fehler.hinweis && (zustand === 4 || aufgabe === 0)) return "fehler";
  if (aufgabe > 0) return PAUSE.has(aufgabe) || zustand === 3 ? "pausiert" : "reinigt";
  if (zustand === 5) return "rueckweg";
  if ([8, 9, 10, 16, 19, 20, 21, 22, 28, 30, 31, 32, 33, 34, 35, 36].includes(zustand)) return "station";
  if ([1, 7, 12, 25, 27, 37, 38].includes(zustand)) return "reinigt";
  if (zustand === 3) return "pausiert";
  return "bereit";
}

// Die unteren zwei Bits des Betriebsmodus. Roboter, die die Wischpads anheben, vertauschen Saugen und „beides“.
const ROH: Record<Art, number> = { saugen: 0, wischen: 1, beides: 2, nacheinander: 3 };

// Eingestellte Art aus dem Betriebsmodus des Geräts.
export const artVon = (roh: number | undefined, hebt: boolean): Art | null => {
  if (roh == null) return null;
  const b = roh & 3;
  const n = hebt && (b === 0 || b === 2) ? 2 - b : b;
  return (Object.keys(ROH) as Art[]).find((a) => ROH[a] === n)!;
};

// Neuer Betriebsmodus. Die übrigen Bits (wie oft gewaschen wird, wie viel Wasser) bleiben stehen.
export const rohVon = (art: Art, hebt: boolean, bisher = 0): number => {
  const n = ROH[art];
  return (bisher & ~3) | (hebt && (n === 0 || n === 2) ? 2 - n : n);
};

// Hebt dieser Roboter die Wischpads an? Station mit Selbstreinigung und Absaugung oder die Meldung des Geräts selbst.
export const hebtAn = (modell: string, w: Partial<Record<Wertname, number>>): boolean =>
  w.anheben != null || /^(mova|dreame)\.vacuum\.(r2519|r2475|r9427|s70|v70|r59796|r9540)/.test(modell);

export const SAUGSTUFEN = ["Leise", "Standard", "Stark", "Turbo"];
export const WASSERSTUFEN = ["Wenig", "Mittel", "Viel"];
// Feuchte der Wischpads bei neueren Geräten, 1 bis 32, für die Stufen 1 bis 3.
export const FEUCHTE = [5, 16, 27];
