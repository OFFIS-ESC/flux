// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Zugriff auf OpenStreetMap: Karte, Stecknadeln und Adresssuche.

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

// Stecknadel, auf Wunsch mit einem kurzen Text statt des Punkts in der Mitte.
export function nadel(farbe = "#2f6b00", text = ""): L.DivIcon {
  const umriss = "M15 39C9 28 2 23 2 14a13 13 0 0 1 26 0c0 9-7 14-13 25z";
  const mitte = text
    ? `<text x="15" y="18.5" text-anchor="middle" font-size="12" font-weight="700" fill="#fff">${text}</text>`
    : '<circle cx="15" cy="14" r="5" fill="#fff"/>';
  const form = `<path d="${umriss}" fill="${farbe}" stroke="#fff" stroke-width="2"/>`;
  return L.divIcon({
    className: "pv-nadel",
    iconSize: [30, 40],
    iconAnchor: [15, 39],
    html: `<svg viewBox="0 0 30 40" width="30" height="40">${form}${mitte}</svg>`,
  });
}
