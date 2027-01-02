// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ersatz für „node:stream/promises“, gebraucht nur beim Einspielen von Updates.
import { gesperrt } from "./ereignisse";

export const pipeline = () => Promise.reject(gesperrt());
