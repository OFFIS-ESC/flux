// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Bereiche der unteren Leiste am Handy. Jeder gehört zu einer Gruppe des Menüs und zeigt, was dort liegt,
// auch dorthin verschobene Seiten. `seiten` hilft nur, wenn es die Gruppe nicht mehr gibt: Dann zählt die
// Gruppe, in der die meisten dieser Seiten liegen, und ohne eine solche Gruppe zählen die Seiten selbst.

import type { MenuNode } from "./Menu";

export const BEREICHE = [
  {
    id: "strom",
    gruppe: "strom",
    label: "Strom",
    symbol: "blitz",
    seiten: [
      "stromschema",
      "verbraucher",
      "stromverbrauch",
      "stromerzeugung",
      "boersenstrompreis",
      "marstek",
      "energysharing",
      "smgw",
      "energiekosten",
      "eebus",
      "rueckblick",
    ],
  },
  {
    id: "waerme",
    gruppe: "waermepumpe",
    label: "Wärme",
    symbol: "waerme",
    seiten: [
      "waermeschema",
      "wp-energiefluss",
      "wp-monitoring",
      "wp-messwertverlauf",
      "wp-steuerung",
      "wp-fahrplan",
      "waermebilanz",
      "heizlast",
      "warmwasser",
      "brennstofftarif",
    ],
  },
  { id: "wasser", gruppe: "wasser", label: "Wasser", symbol: "tropfen", seiten: ["wasserverbrauch", "wassertarif"] },
  {
    id: "mobilitaet",
    gruppe: "mobilitaet",
    label: "Mobilität",
    symbol: "auto",
    seiten: ["elektroauto", "spritpreise", "ladeplaner", "ladeorte"],
  },
  {
    id: "sicherheit",
    gruppe: "sicherheit",
    label: "Sicherheit",
    symbol: "schild",
    seiten: ["kameras", "zugangskontrolle", "urlaub"],
  },
] as const;

const ANDERE = ["einstellungen", "hilfe"]; // haben keinen Platz in der Leiste
const PLATZ = 12; // so viele Zeichen passen unter ein Symbol

export interface Bereich {
  id: string;
  label: string;
  titel: string;
  symbol: (typeof BEREICHE)[number]["symbol"];
  blaetter: Blatt[];
}

export type Blatt = MenuNode & { unter?: string }; // `unter`: Name der Gruppe innerhalb des Bereichs

// Bereiche der unteren Leiste, abgeleitet aus dem Menü des Nutzers.
export function leistenBereiche(menue: MenuNode[]): Bereich[] {
  const gruppen: MenuNode[] = [];
  const sammle = (l: MenuNode[]) => {
    for (const n of l) {
      if (n.children) {
        gruppen.push(n);
        sammle(n.children);
      }
    }
  };

  sammle(menue);
  const zugehoerig = new Map<string, MenuNode>();
  for (const b of BEREICHE) {
    const g = gruppen.find((x) => x.id === b.gruppe);
    if (g) zugehoerig.set(b.id, g);
  }

  for (const b of BEREICHE) {
    if (!zugehoerig.has(b.id)) {
      const treffer = (g: MenuNode) => g.children!.filter((c) => (b.seiten as readonly string[]).includes(c.id)).length;
      const frei = gruppen
        .filter((g) => !ANDERE.includes(g.id) && ![...zugehoerig.values()].includes(g) && treffer(g) > 0)
        .sort((x, y) => treffer(y) - treffer(x))[0];
      if (frei) zugehoerig.set(b.id, frei);
    }
  }

  const vergeben = new Set(zugehoerig.values());
  // Liegt ein Bereich in einem anderen, zeigt nur er selbst seine Seiten.
  // Alles steht flach auf einem Blatt, Gruppen sind dort nur Zwischenüberschriften.
  const blaetter = (l: MenuNode[], unter?: string): Blatt[] =>
    l.flatMap((n) =>
      n.children ? (vergeben.has(n) ? [] : blaetter(n.children, n.label)) : [unter ? { ...n, unter } : n],
    );
  const rest = blaetter(menue.filter((n) => !ANDERE.includes(n.id)));
  return BEREICHE.map((bereich) => {
    const menuepunkt = zugehoerig.get(bereich.id);
    const titel = menuepunkt?.label || bereich.label;
    return {
      id: bereich.id,
      symbol: bereich.symbol,
      titel,
      label: titel.length <= PLATZ ? titel : bereich.label,
      blaetter: menuepunkt
        ? blaetter(menuepunkt.children!)
        : rest.filter((n) => (bereich.seiten as readonly string[]).includes(n.id)),
    };
    // allein lohnt er keinen eigenen Bereich, dann führt der Weg über das Menü
  }).filter((b) => b.blaetter.some((n) => n.id !== "urlaub"));
}
