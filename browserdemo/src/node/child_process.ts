// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ersatz für „node:child_process“: Andere Programme lassen sich nicht starten.
import { gesperrt } from "./ereignisse";

export function execFile(...werte: unknown[]): void {
  const fertig = werte.at(-1);
  if (typeof fertig === "function") setTimeout(() => fertig(gesperrt(), "", ""));
}
