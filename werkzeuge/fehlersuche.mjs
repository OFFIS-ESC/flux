// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Sucht im ganzen Code nach typischen Fehlern, etwa vergessenen Promises, unbenutzten Namen oder fehlenden
// Abhängigkeiten in React. Die Regeln stehen in .oxlintrc.json.
//   npm run fehlersuche
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { installiere, WURZEL } from "./gemeinsam.mjs";

// Ergebnis: true, wenn nichts gefunden wurde.
export function sucheFehler() {
  for (const projekt of ["server", "web", "browserdemo", "browsertest"]) installiere(projekt);
  const pakete = path.join(WURZEL, "server/node_modules");
  const endung = process.platform === "win32" ? ".cmd" : "";
  const lauf = spawnSync(process.execPath, [path.join(pakete, "oxlint/bin/oxlint"), "--config", ".oxlintrc.json"], {
    cwd: WURZEL,
    stdio: "inherit",
    // Die Typprüfung ist ein eigenes Programm. Oxlint sucht es sonst im Hauptordner, dort gibt es keine Pakete.
    env: { ...process.env, OXLINT_TSGOLINT_PATH: path.join(pakete, ".bin", `tsgolint${endung}`) },
  });
  return lauf.status === 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = sucheFehler() ? 0 : 1;
}
