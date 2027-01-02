// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ersatz für „node:os“.
export const tmpdir = (): string => "/tmp";
export const networkInterfaces = (): Record<string, never[]> => ({});
export default { tmpdir, networkInterfaces };
