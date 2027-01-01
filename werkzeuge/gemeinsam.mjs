// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Gemeinsames der Entwicklerbefehle: Ordner finden und Pakete installieren, wenn sie fehlen oder veraltet sind.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const WURZEL = path.join(import.meta.dirname, "..");

// Installiert die Pakete eines Teilprojekts, aber nur, wenn sich package-lock.json seit dem letzten Mal geändert hat.
export function installiere(projekt) {
  const ordner = path.join(WURZEL, projekt);
  const merker = path.join(ordner, "node_modules", ".flux-stand");
  const stand = createHash("sha256")
    .update(readFileSync(path.join(ordner, "package-lock.json")))
    .digest("hex");
  if (existsSync(merker) && readFileSync(merker, "utf8") === stand) return;

  console.log(`==> Pakete für „${projekt}“ werden installiert ...`);
  // Unter Windows ist npm ein Skript und braucht die Eingabeaufforderung.
  const npm = spawnSync("npm ci --no-audit --no-fund", { cwd: ordner, stdio: "inherit", shell: true });
  if (npm.status !== 0) {
    console.error(`Die Installation in „${projekt}“ ist fehlgeschlagen.`);
    process.exit(1);
  }
  writeFileSync(merker, stand);
}
