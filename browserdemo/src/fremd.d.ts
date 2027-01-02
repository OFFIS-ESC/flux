// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Module, die erst beim Bauen feststehen, siehe vite.config.ts.
declare module "flux-server";
declare module "flux-server/emu_profiles.json?raw" {
  const text: string;
  export default text;
}
declare module "highs-paket" {
  export default function lade(angaben: { locateFile: () => string }): Promise<unknown>;
}
declare module "highs-wasm" {
  const adresse: string;
  export default adresse;
}
