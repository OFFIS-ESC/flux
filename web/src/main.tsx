// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Einstiegspunkt der Oberfläche.

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter/wght.css";
import App from "./App";
import { achteAufNeueFassung } from "./rahmen/neueFassung";
import { wendeDesignAn } from "./ui/design";
import { verhindereEingabeZoom, wendeGroesseAn } from "./ui/groesse";

wendeGroesseAn();
wendeDesignAn();
verhindereEingabeZoom();
achteAufNeueFassung();

// Meldet der Server „nicht angemeldet“, erscheint die Anmeldung, egal welche Seite gefragt hat.
const holen = window.fetch.bind(window);

window.fetch = async (...argumente) => {
  const antwort = await holen(...argumente);
  if (antwort.status === 401) {
    antwort
      .clone()
      .json()
      .then((j) => {
        if (j?.anmeldung) window.dispatchEvent(new Event("fluxabgemeldet"));
      })
      .catch(() => {});
  }

  return antwort;
};

// Programmfehler in der Oberfläche ins Protokoll des Servers schreiben (Hilfe, Debugging).
const schon = new Set<string>();

const melde = (e: unknown) => {
  const text = String((e as any)?.stack ?? (e as any)?.message ?? e).slice(0, 600);
  if (schon.has(text) || schon.size > 10) return;
  schon.add(text);
  holen("api/logs/oberflaeche", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ seite: location.hash || "Übersicht", text }),
  }).catch(() => {});
};

window.addEventListener("error", (e) => {
  if (e.error) melde(e.error);
});

window.addEventListener("unhandledrejection", (e) => melde(e.reason));
window.addEventListener("fluxseitenfehler", (e) => melde((e as CustomEvent).detail));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
