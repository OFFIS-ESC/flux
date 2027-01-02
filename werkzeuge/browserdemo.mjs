// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Baut die Demo, die ohne Server im Browser läuft. Ergebnis: browserdemo/dist, abzulegen auf jedem Webserver.
//   npm run demo:browser               bauen
//   npm run demo:browser -- --zeigen   bauen und unter http://localhost:4180/flux/ ansehen
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { installiere, WURZEL } from "./gemeinsam.mjs";

const DIST = path.join(WURZEL, "browserdemo/dist");

for (const projekt of ["server", "web", "browserdemo"]) installiere(projekt);
for (const projekt of ["web", "browserdemo"]) {
  const lauf = spawnSync("npm run -s build", { cwd: path.join(WURZEL, projekt), stdio: "inherit", shell: true });
  if (lauf.status !== 0) process.exit(1);
}

// Die Oberfläche bleibt, wie sie ist. Vor ihr startet nur das Programm der Demo.
cpSync(path.join(WURZEL, "web/dist"), DIST, { recursive: true });
const verzeichnis = path.join(DIST, ".vite");
const { file } = JSON.parse(readFileSync(path.join(verzeichnis, "manifest.json"), "utf8"))["src/seite.ts"];
rmSync(verzeichnis, { recursive: true });
const startseite = path.join(DIST, "index.html");
const html = readFileSync(startseite, "utf8");
const stelle = html.indexOf('<script type="module"');
if (stelle < 0) throw new Error("In der Oberfläche fehlt das Hauptprogramm.");
// Programme dieser Art laufen in der Reihenfolge, in der sie in der Seite stehen.
writeFileSync(
  startseite,
  `${html.slice(0, stelle)}<script type="module" src="./${file}"></script>\n    ${html.slice(stelle)}`,
);
console.log(`Fertig: ${path.relative(process.cwd(), DIST) || "."}`);

if (process.argv.includes("--zeigen")) {
  const ARTEN = {
    html: "text/html",
    js: "text/javascript",
    css: "text/css",
    wasm: "application/wasm",
    mjs: "text/javascript",
  };
  createServer((req, res) => {
    const pfad = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    const datei = path.join(DIST, pfad.replace(/^\/flux\//, "") || "index.html");
    if (!pfad.startsWith("/flux/") || !datei.startsWith(DIST) || !existsSync(datei)) return res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": ARTEN[path.extname(datei).slice(1)] ?? "application/octet-stream" });
    res.end(readFileSync(datei));
  }).listen(4180, "127.0.0.1", () => console.log("Demo unter http://localhost:4180/flux/"));
}
