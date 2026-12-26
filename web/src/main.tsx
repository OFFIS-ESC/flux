// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter/wght.css";
import App from "./App";
import { wendeDesignAn } from "./ui/design";
import { verhindereEingabeZoom, wendeGroesseAn } from "./ui/groesse";

wendeGroesseAn();
wendeDesignAn();
verhindereEingabeZoom();

// Meldet der Server „nicht angemeldet“, erscheint die Anmeldung, egal welche Seite gefragt hat.
const holen = window.fetch.bind(window);
window.fetch = async (...a) => { const r = await holen(...a); if (r.status === 401) r.clone().json().then((j) => { if (j?.anmeldung) window.dispatchEvent(new Event("fluxabgemeldet")); }).catch(() => {}); return r; };

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
