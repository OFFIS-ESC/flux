// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Was Seite und Hintergrundprogramm einander schicken.
export type VonSeite =
  | {
      art: "frage";
      id: number;
      methode: string;
      url: string;
      kopfzeilen: Record<string, string>;
      inhalt: ArrayBuffer;
    }
  | { art: "abbruch"; id: number };

export type AnSeite =
  | { art: "bereit" }
  | { art: "fehler"; text: string }
  | { art: "kopf"; id: number; status: number; kopfzeilen: Record<string, string> }
  | { art: "teil"; id: number; daten: Uint8Array }
  | { art: "ende"; id: number };
