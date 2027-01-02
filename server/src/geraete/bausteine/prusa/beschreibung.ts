// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// 3D-Drucker von Prusa über PrusaLink.
import { beschreibe, type Messpunkt, type Wert } from "../schnittstelle.js";

const rundeGrad = (wert: Wert) => Number(wert).toFixed(0);
const nurMitText = (wert: Wert) => wert || undefined;
const achse = (name: string): Messpunkt => ({ name, einheit: "mm" });

export default beschreibe({
  rolle: "prusa",
  name: "3D-Drucker Prusa",
  kurz: "3D-Drucker",
  symbol: "drucker",
  info:
    "Liest Druckauftrag und Zustand über PrusaLink. " +
    "Passwort oder API-Key stehen in den PrusaLink-Einstellungen des Druckers.",
  verbraucher: true,
  eigeneBedienung: true,
  eingaben: (quelle) => [
    { art: "text", f: "prusaHost", l: "Adresse", p: "192.168.1.180" },
    {
      art: "wahl",
      f: "prusaAuth",
      l: "Anmeldung",
      std: "digest",
      o: [
        ["digest", "Benutzer und Passwort"],
        ["apikey", "API-Key"],
      ],
    },
    ...(quelle.prusaAuth === "apikey"
      ? [{ art: "geheim", f: "prusaApiKey", l: "API-Key" } as const]
      : [
          { art: "text", f: "prusaUser", l: "Benutzername", p: "maker", std: "maker" } as const,
          { art: "geheim", f: "prusaPass", l: "Passwort" } as const,
        ]),
  ],
  messpunkte: {
    state: { name: "Status", zeige: nurMitText },
    jobDatei: { name: "Druck", zeige: nurMitText },
    jobFortschritt: { name: "Fortschritt", einheit: "%" },
    restzeitMin: { name: "Restzeit", einheit: "min" },
    tempNozzle: { name: "Düse", einheit: "°C", zeige: rundeGrad },
    tempBed: { name: "Bett", einheit: "°C", zeige: rundeGrad },
    axisX: achse("Achse X"),
    axisY: achse("Achse Y"),
    axisZ: achse("Achse Z"),
    flow: { name: "Flow", einheit: "%" },
    speed: { name: "Speed", einheit: "%" },
    fanHotend: { name: "Lüfter Hotend" },
    fanPrint: { name: "Lüfter Druck" },
  },
});
