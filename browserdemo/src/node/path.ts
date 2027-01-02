// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ersatz für „node:path“.
export function join(...teile: string[]): string {
  const ergebnis: string[] = [];
  for (const teil of teile.join("/").split("/")) {
    if (teil === "..") ergebnis.pop();
    else if (teil && teil !== ".") ergebnis.push(teil);
  }
  return `/${ergebnis.join("/")}`;
}

export const dirname = (pfad: string): string => pfad.replace(/\/[^/]*$/, "") || "/";
export const basename = (pfad: string): string => pfad.split("/").pop() ?? "";
export const resolve = join;
export const sep = "/";
export default { join, dirname, basename, resolve, sep };
