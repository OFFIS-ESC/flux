// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ersatz für „node:dns/promises“.
import { gesperrt } from "./ereignisse";

export const lookup = () => Promise.reject(gesperrt());
