// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Lüftungsanlage Vallox über valloxesp (MQTT).
import { beschreibe } from "../schnittstelle.js";

export default beschreibe({
  rolle: "vallox",
  name: "Lüftungsanlage Vallox",
  kurz: "Lüftung",
  symbol: "luefter",
  info: "Anbindung über valloxesp. FLUX liest <Topic>/state und <Topic>/temp und steuert über <Topic>/set.",
  mqtt: true,
  verbraucher: true,
  eigeneBedienung: true,
  eingaben: () => [{ art: "text", f: "geraeteMqttTopic", l: "Basis-Topic", p: "vallox", std: "vallox" }],
  messpunkte: {
    on: { name: "Zustand", zeige: (an) => (an ? "an" : "aus") },
    speed: { name: "Stufe" },
    mode: { name: "Modus", zeige: (modus) => modus || undefined },
    tempInside: { name: "Innen", einheit: "°C" },
    tempOutside: { name: "Außen", einheit: "°C" },
    tempIncoming: { name: "Zuluft", einheit: "°C" },
    tempExhaust: { name: "Abluft", einheit: "°C" },
    heating: { name: "Heizung", zeige: (heizt) => (heizt ? "aktiv" : undefined) },
    fault: { name: "Störung", zeige: (gestoert) => (gestoert ? "ja" : undefined) },
    serviceNeeded: { name: "Wartung", zeige: (faellig) => (faellig ? "fällig" : undefined) },
  },
  befehle: {
    an: { name: "Lüftung", art: "schalter", punkt: "on", mdi: "fan" },
    stufe: { name: "Lüfterstufe", art: "zahl", punkt: "speed", min: 1, max: 8, schritt: 1, mdi: "fan" },
  },
});
