// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Auf welcher Seite der Gesamtansicht steht eine Kachel oder ein Ordner, links oder rechts neben den Stromflüssen?
// Gespeichert ist das bei der Kachel und beim obersten Ordner. Was in einem Ordner liegt, gehört zu dessen Seite.

export type Seitenname = "links" | "rechts";
export const SEITEN: Seitenname[] = ["links", "rechts"];
// Die gegenüberliegende Seite.
export const andere = (s: Seitenname): Seitenname => (s === "links" ? "rechts" : "links");

// Seite je Eintrag, in der Reihenfolge der Anzeige. Hat noch niemand etwas zugeordnet, steht die erste Hälfte links und
// die zweite rechts. Danach kommt Neues ohne Angabe nach rechts.
export function seitenVon(l: Array<{ id: string; seite?: Seitenname }>): Map<string, Seitenname> {
  const offen = !l.some((x) => x.seite);
  const halb = Math.ceil(l.length / 2);
  return new Map(l.map((x, i) => [x.id, x.seite ?? (offen && i < halb ? "links" : "rechts")]));
}
