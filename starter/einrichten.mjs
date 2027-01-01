// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Einmalige Einrichtung, aufgerufen von einrichten.sh. Der bisherige FLUX-Ordner
// wird nur gelesen und bleibt vollständig liegen.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DatabaseSync } from "node:sqlite";
import { NAME, PORT, gesundheit, lies, pfade, schreib, versionVon, warte } from "./gemeinsam.mjs";

const sag = (t) => console.log(`==> ${t}`);

const halt = (t) => {
  console.error(`\nFEHLER: ${t}`);
  process.exit(1);
};

let o;

try {
  o = parseArgs({
    options: {
      von: { type: "string" },
      heim: { type: "string" },
      leer: { type: "boolean" },
      anmeldung: { type: "boolean" },
      entfernen: { type: "boolean" },
      "ohne-autostart": { type: "boolean" },
    },
  }).values;
} catch (e) {
  halt(e.message);
}

const [gross, klein] = process.versions.node.split(".").map(Number);

if (gross < 22 || (gross === 22 && klein < 13)) {
  halt(`Node.js ${process.versions.node} ist zu alt. Nötig ist mindestens 22.13.`);
}

if (process.getuid?.() === 0) halt("Bitte ohne sudo aufrufen. Nach dem Passwort wird nur gefragt, wo es nötig ist.");

const HIER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const P = pfade(path.resolve(o.heim ?? path.join(os.homedir(), "FLUX")));
const NODE = process.env.FLUX_NODE || process.execPath;
const mac = process.platform === "darwin";
const linux = process.platform === "linux";
const PLIST = `/Library/LaunchDaemons/${NAME}.plist`;
const AGENT = path.join(os.homedir(), "Library/LaunchAgents", `${NAME}.plist`);
const UNIT = "/etc/systemd/system/flux.service";
const still = (b, ...a) => spawnSync(b, a, { stdio: "ignore" }).status === 0;

const sudo = (...a) => {
  if (spawnSync("sudo", a, { stdio: "inherit" }).status !== 0) {
    throw new Error(`Der Befehl „sudo ${a.join(" ")}“ ist fehlgeschlagen.`);
  }
};

const xml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const plist = (inhalt) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>\n<key>Label</key><string>${NAME}</string>\n${inhalt}\n</dict></plist>\n`;

const text = (k, v) => `<key>${k}</key><string>${xml(v)}</string>`;
const liste = (k, w) => `<key>${k}</key><array>${w.map((x) => `<string>${xml(x)}</string>`).join("")}</array>`;

const belegt = () =>
  new Promise((ok) => {
    const s = net.connect(PORT, "127.0.0.1");
    s.on("connect", () => {
      s.destroy();
      ok(true);
    });
    s.on("error", () => ok(false));
    s.setTimeout(2000, () => {
      s.destroy();
      ok(false);
    });
  });

function entferneAutostart() {
  if (mac) {
    if (fs.existsSync(PLIST)) {
      sag("Schalte den bisherigen Autostart ab (dafür fragt macOS nach deinem Passwort)");
      spawnSync("sudo", ["launchctl", "bootout", `system/${NAME}`], { stdio: ["inherit", "inherit", "ignore"] });
      sudo("rm", "-f", PLIST);
    }

    if (fs.existsSync(AGENT)) {
      still("launchctl", "bootout", `gui/${process.getuid()}/${NAME}`);
      fs.rmSync(AGENT);
    }
  } else if (linux && fs.existsSync(UNIT)) {
    sudo("systemctl", "disable", "--now", "flux");
    sudo("rm", "-f", UNIT);
    sudo("systemctl", "daemon-reload");
  }
}

function richteAutostartEin() {
  const starter = path.join(P.starter, "starter.mjs");
  const suche = [
    ...new Set([path.dirname(NODE), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"]),
  ].join(":");
  const umgebung = { FLUX_HEIM: P.heim, FLUX_NODE: NODE, FLUX_PORT: String(PORT), HOME: os.homedir(), PATH: suche };
  if (mac && o.anmeldung) {
    // Programme aus dem Terminal dürfen ohne Rückfrage auf Geräte im Heimnetz zugreifen.
    const fenster = path.join(P.heim, "flux-fenster.command");
    const q = (s) => `'${s.replace(/'/g, "'\\''")}'`;
    fs.writeFileSync(
      fenster,
      `#!/bin/bash\n${Object.entries(umgebung)
        .map(([k, v]) => `export ${k}=${q(v)}`)
        .join("\n")}\necho "FLUX läuft, solange dieses Fenster offen ist."\nexec ${q(NODE)} ${q(starter)}\n`,
      { mode: 0o755 },
    );

    fs.mkdirSync(path.dirname(AGENT), { recursive: true });
    fs.writeFileSync(
      AGENT,
      plist(
        `${liste("ProgramArguments", ["/usr/bin/open", "-g", "-a", "Terminal", fenster])}\n<key>RunAtLoad</key><true/>`,
      ),
    );

    execFileSync("launchctl", ["bootstrap", `gui/${process.getuid()}`, AGENT], { stdio: "inherit" });
  } else if (mac) {
    const roh = path.join(P.heim, `${NAME}.plist`);
    fs.writeFileSync(
      roh,
      plist(
        [
          liste("ProgramArguments", [NODE, starter]),
          text("UserName", os.userInfo().username),
          text("WorkingDirectory", P.heim),
          `<key>EnvironmentVariables</key><dict>${Object.entries(umgebung)
            .map(([k, v]) => text(k, v))
            .join("")}</dict>`,
          "<key>RunAtLoad</key><true/>\n<key>KeepAlive</key><true/>\n<key>ExitTimeOut</key><integer>30</integer>\n<key>ProcessType</key><string>Interactive</string>",
          text("StandardErrorPath", path.join(P.log, "starter-fehler.log")),
        ].join("\n"),
      ),
    );

    sag("Richte den Autostart ein (dafür fragt macOS nach deinem Passwort)");
    sudo("install", "-o", "root", "-g", "wheel", "-m", "644", roh, PLIST);
    fs.rmSync(roh);
    sudo("launchctl", "bootstrap", "system", PLIST);
  } else {
    if (!still("systemctl", "--version")) {
      throw new Error("Auf diesem System fehlt systemd. Richte den Start von Hand ein, siehe Handbuch.");
    }
    const roh = path.join(P.heim, "flux.service");
    const q = (s) => `"${s.replace(/[\\"]/g, "\\$&").replace(/%/g, "%%")}"`;
    fs.writeFileSync(
      roh,
      `[Unit]\nDescription=FLUX\nAfter=network-online.target\nWants=network-online.target\n\n[Service]\nUser=${os.userInfo().username}\n${Object.entries(
        umgebung,
      )
        .map(([k, v]) => `Environment=${q(`${k}=${v}`)}`)
        .join(
          "\n",
        )}\nExecStart=${q(NODE)} ${q(starter)}\nRestart=always\nRestartSec=5\nKillMode=mixed\nTimeoutStopSec=30\n\n[Install]\nWantedBy=multi-user.target\n`,
    );

    sag("Richte den Autostart ein (dafür wird nach deinem Passwort gefragt)");
    sudo("install", "-o", "root", "-g", "root", "-m", "644", roh, UNIT);
    fs.rmSync(roh);
    sudo("systemctl", "daemon-reload");
    sudo("systemctl", "enable", "--now", "flux");
  }

  schreib(path.join(P.heim, "autostart.json"), { art: mac ? (o.anmeldung ? "anmeldung" : "system") : "systemd" });
}

if (!mac && !linux) halt("Die Einrichtung gibt es für macOS und Linux. Für Windows siehe Handbuch.");

if (o.entfernen) {
  entferneAutostart();
  sag(`Der Autostart ist aus. Deine Daten liegen weiter in ${P.daten}.`);
  process.exit(0);
}

const vorhanden = lies(P.stand);

if (!vorhanden) {
  const version = versionVon(HIER) ?? halt("Die Version ist nicht lesbar.");
  sag(`FLUX ${version} wird in ${P.heim} eingerichtet`);

  // --- Woher kommen die Daten? Im Zweifel nicht stillschweigend leer anfangen. ---
  const dbIn = (d) => [path.join(d, "server", "hems.db"), path.join(d, "hems.db")].find((f) => fs.existsSync(f));
  let quelle = null;
  if (o.von) {
    quelle = path.resolve(o.von);
    if (!dbIn(quelle)) halt(`In „${quelle}“ liegt keine FLUX-Datenbank.`);
  } else if (!o.leer) {
    const neben = path.dirname(HIER);
    const alter = (d) =>
      Math.max(
        ...["", "-wal"].map((e) => {
          try {
            return fs.statSync(dbIn(d) + e).mtimeMs;
          } catch {
            return 0;
          }
        }),
      );

    // Die zuletzt beschriebene Datenbank gehört zur Version, die zuletzt lief.
    quelle =
      fs
        .readdirSync(neben, { withFileTypes: true })
        .filter((e) => e.isDirectory() && /^(hems|flux)/i.test(e.name))
        .map((e) => path.join(neben, e.name))
        .filter(dbIn)
        .sort((a, b) => alter(b) - alter(a))[0] ?? null;

    if (!quelle) {
      halt(
        `Neben diesem Ordner liegt keine bisherige Version von FLUX.\nNenne ihren Ordner:   bash einrichten.sh --von "/pfad/zum/ordner"\nOder beginne leer:    bash einrichten.sh --leer`,
      );
    }
  }

  if (quelle) sag(`Deine Daten kommen aus „${quelle}“. Der Ordner bleibt unverändert liegen.`);

  // --- Bauen, falls das Paket nur den Quelltext enthält. FLUX läuft so lange weiter. ---
  const npm = (ordner, ...a) => execFileSync("npm", a, { cwd: path.join(HIER, ordner), stdio: "inherit" });
  try {
    if (!fs.existsSync(path.join(HIER, "web/dist/index.html"))) {
      sag("Baue die Oberfläche, das dauert ein paar Minuten");
      npm("web", "ci", "--no-audit", "--no-fund");
      npm("web", "run", "build");
    }

    if (!fs.existsSync(path.join(HIER, "server/dist/index.js"))) {
      sag("Baue den Server");
      npm("server", "ci", "--no-audit", "--no-fund");
      npm("server", "run", "build");
    } else if (!fs.existsSync(path.join(HIER, "server/node_modules/express"))) {
      npm("server", "ci", "--omit=dev", "--no-audit", "--no-fund");
    }
  } catch {
    halt("Das Bauen ist fehlgeschlagen. Es wurde nichts verändert.");
  }

  for (const d of [P.versionen, P.daten, P.sicherungen, P.starter, P.log]) fs.mkdirSync(d, { recursive: true });
  fs.chmodSync(P.daten, 0o700);
  fs.chmodSync(P.sicherungen, 0o700);
  const ziel = path.join(P.versionen, version);
  fs.rmSync(ziel, { recursive: true, force: true });
  fs.cpSync(HIER, ziel, {
    recursive: true,
    verbatimSymlinks: true,
    filter: (f) => {
      const r = path.relative(HIER, f);
      return (
        !/^(web\/node_modules|\.git)(\/|$)/.test(r) &&
        !/\.db(-wal|-shm)?$/.test(r) &&
        !/^eebus-sidecar\/.*\.(pem|key|crt|log|pid)$/.test(r)
      );
    },
  });

  for (const d of fs.readdirSync(path.join(HIER, "starter"))) {
    fs.copyFileSync(path.join(HIER, "starter", d), path.join(P.starter, d));
  }
  fs.writeFileSync(
    path.join(P.heim, "flux"),
    `#!/bin/bash\nexec "${NODE}" --disable-warning=ExperimentalWarning "$(cd "$(dirname "$0")" && pwd)/starter/flux.mjs" "$@"\n`,
    { mode: 0o755 },
  );

  if (await belegt()) {
    console.log(
      `\n    Alles ist vorbereitet. Bitte beende jetzt das laufende FLUX: Strg+C in seinem\n    Terminalfenster. Danach geht es hier von selbst weiter.\n`,
    );
    for (let i = 0; await belegt(); i++) {
      if (i > 1800) halt("FLUX läuft noch. Es wurde nichts übernommen, rufe die Einrichtung einfach noch einmal auf.");
      await warte(1000);
    }
    await warte(2000);
  }

  if (quelle) {
    sag("Übernehme die Daten");
    try {
      const alt = path.join(P.daten, "hems_old.db");
      for (const d of ["hems.db", "hems.db-wal", "hems.db-shm", "hems_old.db"]) {
        fs.rmSync(path.join(P.daten, d), { force: true });
      }
      const db = new DatabaseSync(dbIn(quelle));
      db.exec("PRAGMA busy_timeout = 10000");
      db.prepare("VACUUM INTO ?").run(alt);
      db.close();
    } catch (e) {
      halt(`Die Daten ließen sich nicht übernehmen: ${e.message}`);
    }

    const eebus = path.join(quelle, "eebus-sidecar");
    if (fs.existsSync(path.join(eebus, "flux-eebus-sidecar"))) {
      fs.mkdirSync(P.eebus, { recursive: true, mode: 0o700 });
      for (const d of fs.readdirSync(eebus)) {
        if (d === "flux-eebus-sidecar" || /\.(pem|crt|key)$/.test(d)) {
          fs.copyFileSync(path.join(eebus, d), path.join(P.eebus, d));
        }
      }

      sag("EEBUS-Dienst samt Zertifikaten übernommen");
    }
  }

  schreib(P.stand, { aktuell: version, vorher: null });
} else {
  sag(`FLUX ist in ${P.heim} schon eingerichtet (${vorhanden.aktuell}). Der Autostart wird neu angelegt.`);
}

if (o["ohne-autostart"]) {
  sag(`Fertig. Starten:  FLUX_HEIM="${P.heim}" node "${path.join(P.starter, "starter.mjs")}"`);
  process.exit(0);
}

try {
  entferneAutostart();
  richteAutostartEin();
} catch (e) {
  halt(
    `${e.message}\nDer Autostart ist nicht eingerichtet. Rufe die Einrichtung noch einmal auf, deine Daten sind schon übernommen.`,
  );
}

sag("Warte, bis FLUX antwortet und Messwerte ankommen");
let g = null;

for (let i = 0; i < 600 && !g?.version; i++) {
  await warte(1000);
  g = await gesundheit();
}

if (!g?.version) {
  halt(
    `FLUX antwortet nicht. Was los ist, steht in ${path.join(P.log, "flux.log")}.\nDein bisheriger Ordner ist unverändert, dort startet „bash start.sh“ die alte Version.`,
  );
}

for (let i = 0; i < 90 && g?.quellen?.an > 0 && !(g.quellen.frisch > 0); i++) {
  await warte(1000);
  g = (await gesundheit()) ?? g;
}

if (g.quellen?.an > 0 && !g.quellen.frisch) {
  console.log(`\n    FLUX ${g.version} läuft, erreicht aber keines deiner Geräte.`);
  if (mac && !o.anmeldung) {
    console.log(
      `    Wahrscheinlich sperrt macOS den Zugriff aufs Heimnetz. Sieh unter Systemeinstellungen,\n    Datenschutz & Sicherheit, Lokales Netzwerk nach, ob „node“ dort eingeschaltet ist.\n    Hilft das nicht, starte FLUX stattdessen in einem Terminalfenster nach der Anmeldung:\n\n        bash einrichten.sh --anmeldung\n`,
    );
  }

  process.exit(2);
}

// das Original liegt im alten Ordner
for (const d of fs.readdirSync(P.daten)) if (/^hems_old\.imported\..*\.db$/.test(d)) fs.rmSync(path.join(P.daten, d));

console.log(
  `\n    Fertig. FLUX ${g.version} läuft: http://localhost:${PORT}\n${g.quellen?.an ? "" : "    Beim ersten Öffnen lautet das Passwort: flux\n"}${g.quellen?.an ? `    Aktuelle Messwerte von ${g.quellen.frisch} Quellen, die übrigen folgen nach und nach.\n` : ""}    Nach einem Rechnerneustart startet es von selbst. Neue Versionen spielst du in FLUX ein,\n    dafür muss unter Einstellungen, Zugriffsschutz ein Passwort gesetzt sein.\n    Nachsehen im Terminal:  "${path.join(P.heim, "flux")}" status\n`,
);
