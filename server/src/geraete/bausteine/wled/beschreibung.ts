// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Lichtsteuerung WLED für LED-Streifen.
import { beschreibe } from "../schnittstelle.js";

export default beschreibe({
  rolle: "wled",
  name: "LED-Streifen (WLED)",
  ungeprueft: true,
  kurz: "LED-Streifen",
  symbol: "lampe",
  info: "Liest und schaltet LED-Streifen mit WLED über das Heimnetz. In WLED ist dafür nichts einzustellen.",
  verbraucher: true,
  eingaben: () => [{ art: "text", f: "wledAdresse", l: "Adresse", p: "192.168.1.70" }],
  messpunkte: {
    an: { name: "Licht", zeige: (an) => (an ? "an" : "aus"), regel: true },
    helligkeit: { name: "Helligkeit", einheit: "%", regel: true },
    strom: { name: "Stromaufnahme laut WLED", einheit: "mA" },
  },
  befehle: {
    an: { name: "Licht", art: "schalter", punkt: "an", mdi: "led-strip-variant" },
    helligkeit: {
      name: "Helligkeit",
      art: "zahl",
      punkt: "helligkeit",
      mdi: "brightness-6",
      einheit: "%",
      min: 1,
      max: 100,
      schritt: 5,
    },
  },
});
