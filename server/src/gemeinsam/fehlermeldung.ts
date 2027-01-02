// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Text eines abgefangenen Fehlers. In JavaScript lässt sich alles werfen, nicht nur ein Error.
export const meldungVon = (fehler: unknown): string =>
  String((fehler as { message?: unknown } | null | undefined)?.message ?? fehler);
