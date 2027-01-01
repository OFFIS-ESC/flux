// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Startet Server und Oberfläche zum Entwickeln, beide übernehmen Änderungen von selbst.
//   npm run dev                       mit dem erfundenen Beispielhaus, schaltet keine Geräte
//   npm run dev -- --daten ORDNER     mit eigener Datenbank, Regeln schalten dann echte Geräte
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { installiere, WURZEL } from "./gemeinsam.mjs";

const argumente = process.argv.slice(2);
const eigeneDaten = argumente[0] === "--daten" ? argumente[1] : undefined;
if (argumente.length && !eigeneDaten) {
  console.error("Aufruf: npm run dev   oder   npm run dev -- --daten ORDNER");
  process.exit(1);
}

// Der erste freie Port ab dem gewünschten. So stört eine laufende FLUX-Installation nicht.
function freierPort(ab) {
  return new Promise((fertig, fehler) => {
    const probe = createServer();
    probe.once("error", (e) => {
      if (e.code === "EADDRINUSE") fertig(freierPort(ab + 1));
      else fehler(e);
    });
    probe.listen(ab, () => probe.close(() => fertig(ab)));
  });
}

installiere("server");
installiere("web");

const port = await freierPort(3000);
const umgebung = { ...process.env, FLUX_PORT: String(port) };
delete umgebung.FLUX_DEMO;
if (eigeneDaten) {
  umgebung.FLUX_DATEN = path.resolve(process.env.INIT_CWD ?? process.cwd(), eigeneDaten);
  mkdirSync(umgebung.FLUX_DATEN, { recursive: true });
} else {
  umgebung.FLUX_DEMO = "1";
}

let endet = false;
const prozesse = [];

function beende(code) {
  if (endet) return;
  endet = true;
  for (const p of prozesse) p.kill();
  process.exitCode = code;
}

// Startet ein Programm aus node_modules. Endet eines der beiden, endet auch das andere.
function starte(projekt, programm, ...rest) {
  const datei = path.join(WURZEL, projekt, "node_modules", programm);
  const p = spawn(process.execPath, [datei, ...rest], {
    cwd: path.join(WURZEL, projekt),
    env: umgebung,
    stdio: ["ignore", "inherit", "inherit"],
  });
  p.on("exit", (code) => beende(code ?? 0));
  prozesse.push(p);
}

process.on("SIGINT", () => beende(0));
process.on("SIGTERM", () => beende(0));

console.log(`==> Server auf Port ${port}, ${eigeneDaten ? `Daten in ${umgebung.FLUX_DATEN}` : "Beispielhaus"}`);
console.log("==> Die Oberfläche öffnest du unter der Adresse, die gleich bei „Local“ steht. Strg+C beendet beides.");
starte("server", "tsx/dist/cli.mjs", "watch", "--disable-warning=ExperimentalWarning", "src/index.ts");
starte("web", "vite/bin/vite.js");
