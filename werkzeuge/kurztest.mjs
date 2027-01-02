// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnelle Prüfung für zwischendurch: Form, Typen und die Tests, die den geänderten Dateien am nächsten stehen.
// Was sie auslässt, sagt sie am Ende. Alles prüft „npm test“, und GitHub bei jedem Pull Request.
//   npm run test:kurz                 alles, was sich gegenüber origin/main geändert hat
//   npm run test:kurz -- DATEI ...    die Tests zu diesen Dateien
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { sucheFehler } from "./fehlersuche.mjs";
import { installiere, WURZEL } from "./gemeinsam.mjs";

const HOECHSTENS = 12; // so viele Tests laufen, die nächsten zuerst
// Diese Tests lesen den Quellcode selbst und betreffen daher jede Änderung.
const IMMER = ["doku", "lesbarkeit", "hilfe"].map((n) => `server/test/${n}.test.ts`);

const git = (...a) =>
  execFileSync("git", a, { cwd: WURZEL, encoding: "utf8", stdio: "pipe" }).split("\n").filter(Boolean);

function geaendert() {
  let basis = "HEAD";
  try {
    [basis] = git("merge-base", "HEAD", "origin/main");
  } catch {
    // Ohne origin/main zählt nur, was noch nicht übertragen ist.
  }
  return [...git("diff", "--name-only", basis), ...git("ls-files", "--others", "--exclude-standard")];
}

// Alle Dateien, auf die eine Datei mit einem Pfad in Anführungszeichen verweist. Das findet auch nachgeladene Module.
function verweise(datei) {
  const text = readFileSync(path.join(WURZEL, datei), "utf8");
  const ziele = [];
  for (const [, pfad] of text.matchAll(/["'`](\.{1,2}\/[^"'`\s$]+)["'`]/g)) {
    const roh = path.posix.join(path.posix.dirname(datei), pfad);
    const ohne = roh.replace(/\.js$/, "");
    const treffer = [roh, `${ohne}.ts`, `${ohne}.tsx`].find((z) => {
      const voll = path.join(WURZEL, z);
      return !z.startsWith("..") && existsSync(voll) && statSync(voll).isFile();
    });
    if (treffer) ziele.push(treffer);
  }
  return ziele;
}

const gemerkt = new Map();
function verweiseVon(datei) {
  if (!gemerkt.has(datei)) gemerkt.set(datei, /\.(ts|tsx|mjs)$/.test(datei) ? verweise(datei) : []);
  return gemerkt.get(datei);
}

// Über wie viele Schritte erreicht ein Test eine der Dateien? Ohne Verbindung unendlich.
function abstand(test, dateien) {
  const gesehen = new Set([test]);
  let ebene = [test];
  for (let schritt = 0; ebene.length; schritt++) {
    if (ebene.some((d) => dateien.has(d))) return schritt;
    ebene = ebene.flatMap(verweiseVon).filter((d) => !gesehen.has(d) && gesehen.add(d));
  }
  return Infinity;
}

const fehler = [];
function pruefe(name, projekt, programm, ...argumente) {
  console.log(`\n==> ${name}`);
  const p = spawnSync(process.execPath, [path.join("node_modules", programm), ...argumente], {
    cwd: path.join(WURZEL, projekt),
    stdio: "inherit",
  });
  if (p.status !== 0) fehler.push(name);
}

const genannt = process.argv
  .slice(2)
  .map((d) => path.relative(WURZEL, path.resolve(process.env.INIT_CWD ?? process.cwd(), d)));
const fehlend = genannt.filter((d) => !existsSync(path.join(WURZEL, d)));
if (fehlend.length) {
  console.error(`Nicht gefunden: ${fehlend.join(", ")}`);
  process.exit(1);
}

const dateien = new Set((genannt.length ? genannt : geaendert()).map((d) => d.split(path.sep).join("/")));
if (!dateien.size) {
  console.log("Nichts geändert, nichts zu prüfen.");
  process.exit(0);
}

installiere("server");
installiere("web");

const formen = [...dateien].filter((d) => /\.(ts|tsx|css|mjs)$/.test(d) && existsSync(path.join(WURZEL, d)));
if (formen.length) {
  const regeln = ["--config", "../.prettierrc.json", "--ignore-path", "../.prettierignore"];
  pruefe("Form", "server", "prettier/bin/prettier.cjs", "--check", ...regeln, ...formen.map((d) => `../${d}`));
}

for (const projekt of ["server", "web"]) {
  // Gemeinsame Dateien nutzen beide.
  if ([...dateien].some((d) => d.startsWith(`${projekt}/`) || d.startsWith("server/src/gemeinsam/"))) {
    pruefe(`Typen ${projekt}`, projekt, "typescript/bin/tsc", "--noEmit", "-p", ".");
  }
}

if ([...dateien].some((d) => d.startsWith("browserdemo/"))) {
  installiere("browserdemo");
  pruefe("Typen browserdemo", "browserdemo", "typescript/bin/tsc", "--noEmit", "-p", ".");
}

console.log("\n==> Typische Fehler");
if (!sucheFehler()) fehler.push("Typische Fehler");

const betroffen = readdirSync(path.join(WURZEL, "server/test"))
  .filter((d) => d.endsWith(".test.ts"))
  .map((d) => `server/test/${d}`)
  .filter((d) => !IMMER.includes(d))
  .map((test) => ({ test, weit: abstand(test, dateien) }))
  .filter((t) => t.weit < Infinity)
  .sort((a, b) => a.weit - b.weit);
const auswahl = [...betroffen.slice(0, HOECHSTENS).map((t) => t.test), ...IMMER];
pruefe(
  `${auswahl.length} Testdateien`,
  "server",
  "tsx/dist/cli.mjs",
  "--test",
  "--test-reporter=dot",
  ...auswahl.map((t) => t.replace("server/", "")),
);

const ausgelassen = betroffen.length - HOECHSTENS;
if (ausgelassen > 0)
  console.log(`\n${ausgelassen} entfernter betroffene Testdateien ausgelassen, „npm test“ prüft alle.`);
console.log(fehler.length ? `\nNicht in Ordnung: ${fehler.join(", ")}` : "\nAlles in Ordnung.");
process.exitCode = fehler.length ? 1 : 0;
