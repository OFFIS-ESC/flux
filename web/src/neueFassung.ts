// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Nach einem Update zeigt eine offene Seite sonst weiter die alte Oberfläche, vor allem auf dem Handy, das die Seite im
// Ruhezustand behält. Verglichen wird die Fassung, mit der diese Oberfläche gebaut wurde, mit der des Servers.
declare const __FASSUNG__: string;

const MERKER = "flux.neugeladen",
  TAKT = 60_000;

let getippt = false,
  laeuft = false;

async function pruefe(): Promise<void> {
  if (laeuft || document.hidden) return;
  laeuft = true;
  try {
    const antwort = await fetch("api/version", { cache: "no-store" });
    const fassung = antwort.ok ? (await antwort.json())?.version : null;
    // Angefangene Eingaben gehen vor, dann erst beim nächsten Seitenwechsel
    if (typeof fassung !== "string" || !fassung || fassung === __FASSUNG__ || getippt) return;
    // Je Fassung nur einmal, damit eine unpassende Oberfläche nicht endlos neu lädt. Ohne Speicher bleibt es beim
    // Alten.
    if (sessionStorage.getItem(MERKER) === fassung) return;
    sessionStorage.setItem(MERKER, fassung);
    location.reload();
  } catch {
    /* nicht erreichbar oder startet gerade neu */
  } finally {
    laeuft = false;
  }
}

// Nach einem Update die Seite neu laden, aber nicht, während jemand tippt.
export function achteAufNeueFassung(): void {
  window.addEventListener(
    "input",
    () => {
      getippt = true;
    },
    true,
  );

  window.addEventListener("hashchange", () => {
    getippt = false;
    void pruefe();
  });
  window.addEventListener("pageshow", () => void pruefe());
  document.addEventListener("visibilitychange", () => void pruefe());
  window.setInterval(pruefe, TAKT);
  void pruefe();
}
