// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Verbindet Regeln und Urlaubsmodus, ohne dass sich die beiden Module gegenseitig laden müssen.
export const urlaubMelder: { laeuft: () => boolean } = { laeuft: () => false };
