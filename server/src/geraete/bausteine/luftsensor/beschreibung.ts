// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Luftsensor für Feinstaub, Temperatur und Luftdruck.
import { beschreibe } from "../schnittstelle.js";

export default beschreibe({
  rolle: "airSensor",
  name: "Luftsensor",
  messwert: true,
  symbol: "luft",
  info: "Liest Feinstaub, Temperatur und Luftdruck über die lokale Schnittstelle des Sensors.",
  eigeneBedienung: true,
  eingaben: () => [
    { art: "text", f: "airHost", l: "Adresse", p: "192.168.1.190" },
    {
      art: "wahl",
      f: "luftOrt",
      l: "Hängt",
      std: "",
      o: [
        ["", "keine Angabe"],
        ["aussen", "draußen"],
        ["innen", "drinnen"],
      ],
    },
  ],
  messpunkte: {
    pm25: { name: "PM2.5", einheit: "µg/m³" },
    pm10: { name: "PM10", einheit: "µg/m³" },
    temperature: { name: "Temperatur", einheit: "°C" },
    pressure: { name: "Luftdruck", einheit: "hPa" },
    sdsWarmup: { name: "Feinstaubsensor", zeige: (warm) => (warm ? "Aufwärmphase" : undefined) },
    systemOk: { name: "System", zeige: (ok) => (ok === false ? "Fehler" : undefined) },
  },
});
