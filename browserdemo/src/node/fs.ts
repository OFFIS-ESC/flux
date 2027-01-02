// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ersatz für „node:fs“: Im Browser gibt es keine Dateien, nur die mitgelieferten Lastprofile.
import profile from "flux-server/emu_profiles.json?raw";

const fehlt = (pfad: string): never => {
  throw Object.assign(new Error(`${pfad} gibt es in der Demo nicht.`), { code: "ENOENT" });
};

export const readFileSync = (pfad: string): string =>
  pfad.endsWith("emu_profiles.json") ? profile : fehlt(String(pfad));
export const existsSync = (): boolean => false;
export const mkdtempSync = (anfang: string): string => `${anfang}browser`;
export const mkdirSync = (): void => {};
export const rmSync = (): void => {};
export const readdirSync = (): string[] => [];
// Viel freier Platz, damit keine Warnung erscheint.
export const statfsSync = () => ({ bavail: 1e8, bsize: 4096, blocks: 2e8 });
export const writeFileSync = fehlt;
export const renameSync = fehlt;
export const createReadStream = fehlt;
export const createWriteStream = fehlt;
export const promises = { open: fehlt };
export default {
  readFileSync,
  existsSync,
  mkdirSync,
  rmSync,
  readdirSync,
  statfsSync,
  writeFileSync,
  renameSync,
  createReadStream,
  createWriteStream,
  promises,
};
