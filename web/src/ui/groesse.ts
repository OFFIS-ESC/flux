// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Anzeigegröße der Bedienelemente (klein / mittel / groß).
//
// Die Wahl wird bewusst je Gerät im Browser gespeichert und nicht auf dem
// Server: Handy und Rechner brauchen meist unterschiedliche Größen. Die
// eigentlichen Maße stehen als CSS-Variablen in ui.css, umgeschaltet über das
// Attribut data-groesse am <html>-Element.

import { useEffect, useState } from "react";

export type Groesse = "klein" | "mittel" | "gross";

export const GROESSEN: Array<{ v: Groesse; l: string }> = [
  { v: "klein", l: "Klein" },
  { v: "mittel", l: "Mittel" },
  { v: "gross", l: "Groß" },
];

const KEY = "fluxGroesse";
const EVT = "fluxgroesse";

// Gewählte Größe dieses Geräts.
export function leseGroesse(): Groesse {
  try {
    const g = localStorage.getItem(KEY);
    if (g === "klein" || g === "mittel" || g === "gross") return g;
  } catch {
    /* Speicher gesperrt: Standard */
  }

  return "mittel";
}

// Größe auf die Seite übertragen.
export function wendeGroesseAn(g: Groesse = leseGroesse()): void {
  document.documentElement.dataset.groesse = g;
}

// Größe wählen und auf diesem Gerät merken.
export function setzeGroesse(g: Groesse): void {
  try {
    localStorage.setItem(KEY, g);
  } catch {
    /* nur für diese Sitzung */
  }

  wendeGroesseAn(g);
  window.dispatchEvent(new Event(EVT));
}

// Größe lesen und bei einem Wechsel neu zeichnen.
export function useGroesse(): Groesse {
  const lies = () => (document.documentElement.dataset.groesse as Groesse) || leseGroesse();
  const [groesse, setGroesse] = useState<Groesse>(lies);
  useEffect(() => {
    const h = () => setGroesse(lies());
    window.addEventListener(EVT, h);
    return () => window.removeEventListener(EVT, h);
  }, []);

  return groesse;
}

// iOS vergrößert die Seite beim Antippen eines Eingabefeldes, dessen Schrift
// kleiner als 16 px ist. maximum-scale=1 unterbindet genau das; das Aufziehen
// mit zwei Fingern bleibt auf iOS trotzdem möglich. Auf Android würde die
// Angabe das Zoomen sperren, deshalb nur auf iOS setzen.
export function verhindereEingabeZoom(): void {
  const ios =
    /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (!ios) return;
  document
    .querySelector('meta[name="viewport"]')
    ?.setAttribute("content", "width=device-width, initial-scale=1.0, maximum-scale=1.0");
}
