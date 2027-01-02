// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Zugriff auf OpenStreetMap: Karte und Adresssuche.

import L from "leaflet";

// OpenStreetMap verlangt, dass die Anfrage sagt, von welcher Seite sie kommt. In der Seitenleiste von Home Assistant
// verbietet dessen Vorgabe das, die Karte zeigt dann nur „Access blocked“. Deshalb legt FLUX es je Anfrage selbst fest.
// Gesendet wird nur die Herkunft, nicht die ganze Adresse.
const HERKUNFT = "strict-origin-when-cross-origin";

// Kartenbild von OpenStreetMap für Leaflet.
export const osmKarte = (k: L.Map) =>
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    referrerPolicy: HERKUNFT,
    attribution:
      '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>-Mitwirkende',
  }).addTo(k);

// Adresse suchen. Es wird nur der beste Treffer geholt.
export const osmSuche = async (q: string) => {
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`, {
    headers: { "Accept-Language": "de" },
    referrerPolicy: HERKUNFT,
  });
  if (!r.ok) throw new Error();
  return r.json();
};
