// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Klickt die Oberfläche im Browser durch, mit dem erfundenen Beispielhaus. Braucht ein installiertes Chrome.
//   npm run test:browser                      alles, rund drei Minuten
//   npm run test:browser -- grundriss         nur browsertest/test/grundriss.spec.ts
//   npm run test:browser -- grundriss --ui    Schritt für Schritt zusehen
//   FLUX_BROWSER=msedge npm run test:browser  mit Edge statt Chrome
import { spawnSync } from "node:child_process";
import path from "node:path";
import { installiere, WURZEL } from "./gemeinsam.mjs";

// Führt ein Programm aus node_modules eines Teilprojekts aus und hört beim ersten Fehler auf.
function fuehreAus(projekt, programm, ...argumente) {
  const ordner = path.join(WURZEL, projekt);
  const lauf = spawnSync(process.execPath, [path.join(ordner, "node_modules", programm), ...argumente], {
    cwd: ordner,
    stdio: "inherit",
  });
  if (lauf.status !== 0) process.exit(lauf.status ?? 1);
}

for (const projekt of ["server", "browsertest"]) installiere(projekt);

console.log("==> Server und Oberfläche werden gebaut ...");
const npm = spawnSync("npm run -s build", { cwd: path.join(WURZEL, "server"), stdio: "inherit", shell: true });
if (npm.status !== 0) process.exit(1);
const demo = spawnSync(process.execPath, [path.join(WURZEL, "werkzeuge/browserdemo.mjs")], { stdio: "inherit" }); // mit Oberfläche
if (demo.status !== 0) process.exit(1);
fuehreAus("browsertest", "typescript/bin/tsc", "--noEmit");
fuehreAus("browsertest", "@playwright/test/cli.js", "test", ...process.argv.slice(2));
