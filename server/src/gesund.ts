// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Antwortet FLUX noch? Diese Prüfung ruft Docker regelmäßig auf (siehe Dockerfile). Bewusst
// ohne config.ts, denn die legt im Demo-Modus einen Ordner an.
import { appOption } from "./betrieb/appOptionen.js";

const port = Number(process.env.FLUX_PORT) || appOption("port") || (process.env.FLUX_DEMO === "1" ? 3100 : 3000);

fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(8000) }).then(
  (r) => process.exit(r.ok ? 0 : 1),
  () => process.exit(1),
);
