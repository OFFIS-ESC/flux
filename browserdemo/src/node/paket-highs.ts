// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Der Rechenkern für Fahrplan und Ladeplaner. Im Browser muss er wissen, wo seine WebAssembly-Datei liegt.
import ladeHighs from "highs-paket";
import adresse from "highs-wasm";

export default () => ladeHighs({ locateFile: () => adresse });
