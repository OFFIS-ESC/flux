// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Saugroboter: Daten vom Server und gemeinsame Texte.

import { useCallback, useEffect, useState } from "react";
import type { Punkt } from "../../../server/src/gemeinsam/anlage/grundriss";
import { sende } from "../rahmen/server";
import type { Passung } from "../../../server/src/gemeinsam/sauger/lage";

export type Art = "saugen" | "wischen" | "beides" | "nacheinander";

export const ARTEN: Array<{ v: Art; l: string }> = [
  { v: "saugen", l: "Saugen" },
  { v: "wischen", l: "Wischen" },
  { v: "beides", l: "Beides" },
];

export const ARTNAME: Record<Art, string> = {
  saugen: "Saugen",
  wischen: "Wischen",
  beides: "Saugen und wischen",
  nacheinander: "Erst saugen, dann wischen",
};

export const ARTFARBE: Record<Art, string> = {
  saugen: "#b5651d",
  wischen: "#2b78b8",
  beides: "#3f7d4e",
  nacheinander: "#3f7d4e",
};

export const SAUGSTUFEN: Array<[number, string]> = [
  [0, "Leise"],
  [1, "Standard"],
  [2, "Stark"],
  [3, "Turbo"],
];

export const WASSERSTUFEN: Array<[number, string]> = [
  [1, "Wenig"],
  [2, "Mittel"],
  [3, "Viel"],
];

export interface Auswahl {
  raeume: string[];
  art: Art;
  saug: number;
  wasser: number;
  mal: number;
}

export interface Auftrag extends Auswahl {
  id: string;
  name: string;
}

export interface Termin {
  id: string;
  tag: number;
  zeit: string;
  auftrag: string;
  an: boolean;
  aus?: string;
}

export interface Raum {
  id: string;
  name: string;
  geschoss: string;
  punkte: Punkt[] | null;
  kalt: boolean;
}

export interface Robo {
  id: string;
  label: string;
  modell: string;
  lage: "reinigt" | "pausiert" | "rueckweg" | "station" | "bereit" | "fehler" | "offline" | "unbekannt";
  text: string;
  fehler: string | null;
  hinweis: string | null;
  akku: number | null;
  laedt: boolean;
  art: Art | null;
  m2: number | null;
  minuten: number | null;
  auftrag: string | null;
  raeume: string[];
  wartet: string[];
  genial: boolean;
  gesamt: { m2: number | null; minuten: number | null; fahrten: number | null };
  verschleiss: Record<string, number>;
  kann: { arten: Art[]; mal: number; zonen: boolean; teppiche: boolean; app: string };
  karte: null | { id: number; passt: boolean; bereit: boolean };
  karteFehler: string | null;
  geschoss: string | null;
  erreicht: string[];
  gruppen: string[][];
}

export interface Stand {
  sauger: Robo[];
  raeume: Raum[];
  letzte: Record<string, string>;
  auftraege: Auftrag[];
  plan: Termin[];
  imUrlaub: boolean;
  naechster: { am: number; auftrag: string } | null;
}

export interface Zonen {
  linien: number[][];
  sperr: number[][];
  keinWisch: number[][];
  teppiche: number[][];
  keinTeppich: number[][];
}

export interface Zuordnung {
  geschoss: string;
  passung: Passung;
  raeume: Record<string, string[]>;
}

export interface RoboKarte {
  id: number;
  name: string;
  raster: number;
  links: number;
  unten: number;
  b: number;
  h: number;
  abschnitte: Array<{ id: number; name: string; m2: number; umrisse: Punkt[][] }>;
  zonen: Zonen;
  erkannt: Punkt[][];
  station: [number, number, number] | null;
  roboter: [number, number, number] | null;
  weg: Punkt[][];
  zuordnung: Zuordnung | null;
}

const ORDNUNG = ["keller", "eg", "og1", "og2", "og3", "dach", ""];

const GESCHOSS: Record<string, [string, string]> = {
  keller: ["Keller", "Keller"],
  eg: ["Erdgeschoss", "EG"],
  og1: ["1. Obergeschoss", "OG"],
  og2: ["2. Obergeschoss", "2. OG"],
  og3: ["3. Obergeschoss", "3. OG"],
  dach: ["Dachgeschoss", "DG"],
  "": ["Ohne Geschoss", "?"],
};

// Geschosse der Räume von unten nach oben.
export const geschosse = (r: Raum[]): string[] => ORDNUNG.filter((g) => r.some((x) => x.geschoss === g));
// Name eines Geschosses, auf Wunsch kurz.
export const geschossName = (g: string, kurz = false): string => (GESCHOSS[g] ?? [g, g])[kurz ? 1 : 0];
// Arbeitet der Roboter gerade an einem Auftrag?
export const aktiv = (r: Robo): boolean => r.lage === "reinigt" || r.lage === "pausiert";

// Vor wie vielen Tagen war das? Kurz, für Karte und Listen.
export function vorTagen(t: string | undefined): string {
  if (!t) return "";
  const d = new Date(t);
  const n = Math.round((new Date().setHours(12, 0, 0, 0) - new Date(d).setHours(12, 0, 0, 0)) / 86400_000);
  return n <= 0 ? "heute" : n === 1 ? "gestern" : n < 100 ? `vor ${n} Tagen` : "";
}

// Was die Roboter im Haus zusammen können. Danach richtet sich, was zur Auswahl steht.
export function kannHaus(l: Robo[]) {
  const wischt = l.some((r) => r.kann.arten.some((a) => a !== "saugen"));
  const arten = ARTEN.filter(
    ({ v }) => v === "saugen" || (wischt && (v === "beides" || l.some((r) => r.kann.arten.includes("wischen")))),
  );
  const je = (a: Art) => l.some((r) => r.kann.arten.includes(a));
  return { arten, wischt, mal: Math.max(1, ...l.map((r) => r.kann.mal)), ablauf: je("beides") && je("nacheinander") };
}

// Wo man außerhalb von FLUX etwas an den Robotern einstellt, ohne Doppeltes: „in der App des Herstellers“, „in
// Valetudo“.
export const ausserhalb = (l: Robo[]): string =>
  [...new Set(l.map((r) => r.kann.app))].join(" und ") || "in der App des Herstellers";

// Was ein Auftrag tut, in einer Zeile.
export const auftragText = (a: Auswahl, raeume: Raum[]): string => {
  const n = a.raeume.map((id) => raeume.find((r) => r.id === id)?.name ?? "gelöschter Raum");
  return `${ARTNAME[a.art]}, ${n.length > 3 ? `${n.length} Räume` : n.join(", ")}`;
};

// Kennung für neue Aufträge und Termine.
export const neueKennung = (): string => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// Stand aller Roboter, alle fünf Sekunden frisch. `tue` schickt etwas und übernimmt den Stand aus der Antwort.
export function useSauger(takt = 5000) {
  const [stand, setStand] = useState<Stand | null>(null);
  const [fehler, setFehler] = useState(false);
  const lade = useCallback(async () => {
    try {
      const r = await fetch("api/sauger");
      const j = await r.json();
      if (!r.ok) throw 0;
      setStand(j);
      setFehler(false);
    } catch {
      setFehler(true);
    }
  }, []);

  useEffect(() => {
    void lade();
    const t = setInterval(() => {
      if (!document.hidden) void lade();
    }, takt);
    return () => clearInterval(t);
  }, [lade, takt]);

  const tue = useCallback(
    async (pfad: string, body: unknown): Promise<any> => {
      const r = await sende(`api/sauger/${pfad}`, body);
      if (r.sauger) {
        setStand(r);
      } else {
        void lade();
      }

      return r;
    },
    [lade],
  );

  return { s: stand, fehler, lade, tue };
}

export type Tue = ReturnType<typeof useSauger>["tue"];

// Karte eines Roboters. Solange sie offen ist, holt der Server auch Ort und Weg.
export function useKarte(id: string | null, takt = 10_000): [RoboKarte | null, () => Promise<void>] {
  const [geladen, setGeladen] = useState<{ id: string; karte: RoboKarte } | null>(null);
  const lade = useCallback(async () => {
    if (!id) return;
    try {
      const j = await (await fetch(`api/sauger/${encodeURIComponent(id)}/karte`)).json();
      setGeladen(j.ok ? { id, karte: j.karte } : null);
    } catch {
      /* nächster Versuch */
    }
  }, [id]);

  useEffect(() => {
    void lade();
    const t = setInterval(() => {
      if (!document.hidden) void lade();
    }, takt);
    return () => clearInterval(t);
  }, [lade, takt]);

  return [geladen && geladen.id === id ? geladen.karte : null, lade];
}
