// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Kleine Befehle für das Terminal:  ~/FLUX/flux status | neustart | log | passwort
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PORT, gesundheit, lies, pfade, schreib } from "./gemeinsam.mjs";

// Ein Aktualisieren von Node.js verschiebt oft das Programm, der feste Pfad bleibt gültig.
const NODE = process.env.FLUX_NODE || process.execPath;
const P = pfade(path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const stand = lies(P.stand, {});
const befehl = process.argv[2] ?? "status";
const mac = process.platform === "darwin";

if (befehl === "status") {
  const g = await gesundheit();
  const e = lies(P.ergebnis);
  console.log(
    g
      ? `FLUX ${g.version} läuft: http://localhost:${PORT}`
      : `FLUX ${stand.aktuell} antwortet nicht. Mehr dazu:  flux log`,
  );

  if (g?.quellen) console.log(`Quellen mit aktuellen Messwerten: ${g.quellen.frisch} von ${g.quellen.an}`);
  if (e) {
    console.log(
      e.ok ? `Letztes Update: ${e.von} auf ${e.nach}` : `Letztes Update auf ${e.nach} nicht gelungen: ${e.grund}`,
    );
  }

  if (lies(path.join(P.heim, "autostart.json"))?.art === "anmeldung") {
    console.log("Anhalten: das Terminalfenster von FLUX mit Strg+C beenden");
  } else {
    console.log(
      `Anhalten:  ${mac ? "sudo launchctl bootout system/de.offis.flux" : "sudo systemctl stop flux"}\nStarten:   ${mac ? "sudo launchctl bootstrap system /Library/LaunchDaemons/de.offis.flux.plist" : "sudo systemctl start flux"}`,
    );
  }
} else if (befehl === "neustart") {
  schreib(P.auftrag, { art: "neustart" });
  console.log("FLUX startet neu.");
} else if (befehl === "log") {
  spawnSync("tail", ["-n", "60", "-f", path.join(P.log, "flux.log")], { stdio: "inherit" });
} else if (befehl === "passwort") {
  spawnSync(NODE, ["--disable-warning=ExperimentalWarning", "dist/passwortReset.js", ...process.argv.slice(3)], {
    cwd: path.join(P.versionen, stand.aktuell, "server"),
    stdio: "inherit",
    env: { ...process.env, FLUX_DATEN: P.daten },
  });
} else {
  console.log("Befehle: status, neustart, log, passwort");
  process.exit(1);
}
