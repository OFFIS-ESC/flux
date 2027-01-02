// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Typen für Dateien, die kein TypeScript sind: Stilvorlagen und was per „?url“ nur als Adresse eingebunden wird.

declare module "*?url" {
  const adresse: string;
  export default adresse;
}

declare module "*.css";
