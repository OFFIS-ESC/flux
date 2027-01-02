// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Saugroboter von Mova und Dreame über die Cloud des Herstellers, andere über Valetudo.
// Hauskarte, Aufträge und Wochenplan liegen in server/src/sauger, sie gehen über Messen und Schalten hinaus.
import { beschreibe, type Eingabe } from "../schnittstelle.js";

const VALETUDO: Eingabe[] = [
  { art: "text", f: "valetudoHost", l: "Adresse", p: "192.168.1.60" },
  { art: "text", f: "valetudoNutzer", l: "Benutzer", p: "nur falls eingerichtet" },
  { art: "geheim", f: "valetudoPasswort", l: "Passwort", p: "nur falls eingerichtet" },
];

const CLOUD: Eingabe[] = [
  {
    art: "wahl",
    f: "saugerRegion",
    l: "Region des Kontos",
    std: "eu",
    o: [
      ["eu", "Europa"],
      ["us", "Amerika"],
      ["sg", "Asien (Singapur)"],
      ["cn", "China"],
      ["kr", "Korea"],
      ["ru", "Russland"],
    ],
  },
  { art: "text", f: "saugerNutzer", l: "E-Mail" },
  { art: "geheim", f: "saugerPasswort", l: "Passwort" },
];

export default beschreibe({
  rolle: "sauger",
  name: "Saugroboter",
  symbol: "sauger",
  info:
    "Je Roboter legst du eine Quelle an, auch wenn sie von verschiedenen Herstellern sind. " +
    "Alle erscheinen gemeinsam auf der Seite „Saugroboter“.",
  eigeneBedienung: true,
  nurInFlux: true,
  eingaben: (quelle) => [
    {
      art: "wahl",
      f: "saugerMarke",
      l: "Anbindung",
      std: "mova",
      o: [
        ["mova", "Mova (Cloud)"],
        ["dreame", "Dreame (Cloud)"],
        ["valetudo", "Valetudo"],
      ],
    },
    ...(quelle.saugerMarke === "valetudo" ? VALETUDO : CLOUD),
  ],
  messpunkte: {
    zustand: { name: "Zustand" },
    akku: { name: "Akku", einheit: "%" },
    flaeche: { name: "Fläche", einheit: "m²" },
    dauer: { name: "Dauer", einheit: "min" },
    flaecheGesamt: { name: "Fläche insgesamt", einheit: "m²" },
    reinigungen: { name: "Reinigungen" },
    karte: { name: "Karte" }, // nur in der Testabfrage
  },
});
