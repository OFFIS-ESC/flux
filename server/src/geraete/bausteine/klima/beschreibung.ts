// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Klimaanlage von Mitsubishi über mitsubishi2MQTT.
import { beschreibe, type Wert } from "../schnittstelle.js";

const nurMitText = (wert: Wert) => wert || undefined;

export default beschreibe({
  rolle: "mitsubishiAc",
  name: "Klimaanlage Mitsubishi",
  kurz: "Klimaanlage",
  symbol: "flocke",
  info: "Anbindung über mitsubishi2MQTT. FLUX liest <Topic>/settings und <Topic>/state und steuert über <Topic>/…/set.",
  mqtt: true,
  verbraucher: true,
  eigeneBedienung: true,
  eingaben: () => [
    { art: "text", f: "geraeteMqttTopic", l: "Basis-Topic", p: "mitsubishi2mqtt", std: "mitsubishi2mqtt" },
  ],
  messpunkte: {
    power: { name: "Zustand", zeige: (an) => (an ? "an" : "aus") },
    mode: { name: "Modus", zeige: nurMitText },
    action: { name: "Aktivität", zeige: nurMitText },
    temp: { name: "Ziel", einheit: "°C" },
    roomTemp: { name: "Raum", einheit: "°C" },
    fan: { name: "Lüfter", zeige: nurMitText },
    vane: { name: "Lamelle", zeige: nurMitText },
    wideVane: { name: "Lamelle seitl.", zeige: nurMitText },
    compressorFrequency: { name: "Kompressor", einheit: "Hz" },
  },
  befehle: {
    an: { name: "Klimaanlage", art: "schalter", punkt: "power" },
    betriebsart: {
      name: "Betriebsart",
      art: "auswahl",
      punkt: "mode",
      optionen: [
        ["AUTO", "Automatik"],
        ["HEAT", "Heizen"],
        ["COOL", "Kühlen"],
        ["DRY", "Entfeuchten"],
        ["FAN_ONLY", "Nur Lüfter"],
      ],
    },
    temperatur: { name: "Ziel", art: "zahl", punkt: "temp", einheit: "°C", min: 16, max: 31, schritt: 1 },
    luefter: {
      name: "Lüfterstufe",
      art: "auswahl",
      punkt: "fan",
      optionen: [
        ["AUTO", "Automatik"],
        ["QUIET", "Leise"],
        ["1", "Stufe 1"],
        ["2", "Stufe 2"],
        ["3", "Stufe 3"],
        ["4", "Stufe 4"],
      ],
    },
  },
});
