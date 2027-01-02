// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ersatz für „node:zlib“, gebraucht für die Karten der Saugroboter.
import { Buffer } from "buffer";
import { unzlibSync, zlibSync } from "fflate";
import { gesperrt } from "./ereignisse";

export const deflateSync = (daten: Uint8Array): Buffer => Buffer.from(zlibSync(daten));
export const inflateSync = (daten: Uint8Array): Buffer => Buffer.from(unzlibSync(daten));

// Nur zum Einspielen von Updates, das gibt es hier nicht.
const fehlt = (): never => {
  throw gesperrt();
};
export const crc32 = fehlt;
export const createInflateRaw = fehlt;
