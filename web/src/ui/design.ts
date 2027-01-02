// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Helle oder dunkle Ansicht. Wie die Größe je Gerät im Browser gespeichert.
// Die Farben selbst stehen als CSS-Variablen in ui.css, umgeschaltet über das
// Attribut data-design am <html>-Element. index.html setzt es schon vor dem
// ersten Zeichnen, damit die Seite beim Laden nicht hell aufblitzt.

import { useEffect, useState } from "react";

export type Design = "auto" | "hell" | "dunkel";

export const DESIGNS: Array<{ v: Design; l: string }> = [
  { v: "auto", l: "Automatisch" },
  { v: "hell", l: "Hell" },
  { v: "dunkel", l: "Dunkel" },
];

const KEY = "fluxDesign",
  EVT = "fluxdesign";

const system = window.matchMedia("(prefers-color-scheme: dark)");

// Gewählte Ansicht dieses Geräts.
export function leseDesign(): Design {
  try {
    const d = localStorage.getItem(KEY);
    if (d === "hell" || d === "dunkel") return d;
  } catch {
    /* Speicher gesperrt */
  }

  return "auto";
}

let gewaehlt = leseDesign();
// Ist gerade die dunkle Ansicht zu sehen?
export const istDunkel = () => document.documentElement.dataset.design === "dunkel";

// Ansicht auf die Seite übertragen, bei „auto“ nach dem Betriebssystem.
export function wendeDesignAn(): void {
  const dunkel = gewaehlt === "dunkel" || (gewaehlt === "auto" && system.matches);
  document.documentElement.dataset.design = dunkel ? "dunkel" : "hell";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dunkel ? "#1a2429" : "#2f6a00");
  window.dispatchEvent(new Event(EVT));
}

system.addEventListener("change", wendeDesignAn);

// Ansicht wählen und auf diesem Gerät merken.
export function setzeDesign(d: Design): void {
  gewaehlt = d;
  try {
    localStorage.setItem(KEY, d);
  } catch {
    /* nur für diese Sitzung */
  }

  wendeDesignAn();
}

// Ansicht lesen und bei einem Wechsel neu zeichnen. Nötig überall, wo dfarbe benutzt wird.
export function useDesign(): { design: Design; dunkel: boolean } {
  const lies = () => ({ design: gewaehlt, dunkel: istDunkel() });
  const [einstellung, setEinstellung] = useState(lies);
  useEffect(() => {
    const h = () => setEinstellung(lies());
    h();
    window.addEventListener(EVT, h);
    return () => window.removeEventListener(EVT, h);
  }, []);

  return einstellung;
}

// Datenfarben sind für hellen Grund gewählt. Zu dunkle werden in der dunklen
// Ansicht aufgehellt, bis sie sich vom Grund abheben. Der Farbton bleibt gleich.
const merker = new Map<string, string>();
const zurueck = new Map<string, string>();

const leucht = (r: number, g: number, b: number) =>
  [r, g, b].reduce(
    (a, v, i) => a + [0.2126, 0.7152, 0.0722][i] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4),
    0,
  );

const GRUND = leucht(0x1a / 255, 0x24 / 255, 0x29 / 255);

// Farbe für die dunkle Ansicht anpassen. In der hellen bleibt sie, wie sie ist.
export function dfarbe(hex: string): string {
  if (!istDunkel() || !/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex)) return hex;
  const bekannt = merker.get(hex);
  if (bekannt) return bekannt;
  const lang = hex.length === 4 ? "#" + Array.from(hex.slice(1), (c) => c + c).join("") : hex;
  let rgb = [1, 3, 5].map((i) => parseInt(lang.slice(i, i + 2), 16) / 255);
  for (let i = 0; i < 40 && (leucht(rgb[0], rgb[1], rgb[2]) + 0.05) / (GRUND + 0.05) < 4.2; i++) {
    rgb = rgb.map((v) => v + (1 - v) * 0.05);
  }
  const neu =
    "#" +
    rgb
      .map((v) =>
        Math.round(v * 255)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("");

  merker.set(hex, neu);
  if (neu !== lang.toLowerCase()) zurueck.set(neu, lang);
  return neu;
}

// Heruntergeladene Bilder haben immer weißen Grund: Farben der dunklen Ansicht
// und CSS-Variablen durch die hellen Werte ersetzen.
const HELL: Record<string, string> = {
  "--c-text": "#16262f",
  "--c-neben": "#4a5c65",
  "--c-karte": "#ffffff",
  "--c-raster": "#e3e9e6",
  "--c-null": "#b9c6bf",
  "--c-leer": "#f4f6f5",
  "--c-keins": "#e4e9e6",
  "--c-aktiv": "#2f6600",
  "--c-bedienrand": "#c5d1ca",
  "--c-gut": "#2b6e2f",
  "--c-warnung": "#b3261e",
};

// Farben einer Zeichnung auf die helle Ansicht zurücksetzen, für das Speichern als Bild.
export const helleFarben = (svg: string) =>
  svg.replace(/var\((--[\w-]+)\)/g, (m, v) => HELL[v] ?? m).replace(/#[0-9a-f]{6}\b/g, (h) => zurueck.get(h) ?? h);
