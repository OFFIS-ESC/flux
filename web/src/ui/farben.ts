// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Bedeutungsfarben: Gleiches hat auf allen Seiten dieselbe Farbe.
export const WP_FARBEN = {
  heizen: "#d9534f",
  warmwasser: "#f0ad4e",
  warmwasserText: "#c77f14",
  kuehlen: "#5bc0de",
  standby: "#9aa4b0",
  pv: "#f2b01e",
  speicher: "#5b8db8",
} as const;

// Wärmeerzeuger, auf allen Wärmeseiten gleich
export const WAERME_FARBEN: Record<string, string> = {
  wp: WP_FARBEN.heizen,
  heizstab: "#8e6fc0",
  solar: WP_FARBEN.pv,
  gas: "#3f7f93",
  fluessiggas: "#5f9f8a",
  oel: "#7a5c43",
  pellets: "#b58a4a",
  scheitholz: "#96683a",
  hackschnitzel: "#a87f4f",
  fernwaerme: "#b0487a",
  sonstig: "#6b7a83",
};

export const WASSER_FARBE = "#3b7dd8";
export const LADE_FARBEN = { sonne: "#f2b01e", netz: "#5a7fa5", unterwegs: "#8e6fb0" } as const;
// Leitungen in den Liveansichten von Wärmepumpe und Heizung
export const ROHR_FARBEN = { warm: "#e8732c", kalt: "#2f73c0", luft: "#3a9bd4", aus: "#c9ccd2" } as const;
