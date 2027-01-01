// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Jeder Testlauf bekommt eine eigene leere Datenbank. Muss vor allen anderen
// Modulen geladen werden, weil die Datenbank beim Import geöffnet wird.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

process.env.FLUX_DATEN = mkdtempSync(path.join(tmpdir(), "flux-test-"));
process.env.TZ = "Europe/Berlin";
