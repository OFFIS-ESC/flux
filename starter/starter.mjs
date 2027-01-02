// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Starter von FLUX. Läuft dauerhaft als Systemdienst und kümmert sich um drei Dinge:
//   1. FLUX (und den EEBUS-Dienst) starten und nach einem Absturz neu starten,
//   2. auf eine vorbereitete neue Version umschalten (auftrag.json),
//   3. zur bisherigen Version samt Datensicherung zurückkehren, wenn die neue nicht läuft.
// Vorbereitet (geladen, geprüft, entpackt) wird die neue Version von FLUX selbst.

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PORT, gesundheit, istVersion, lies, pfade, schreib, warte } from "./gemeinsam.mjs";

// Ein Aktualisieren von Node.js verschiebt oft das Programm, der feste Pfad bleibt gültig.
const NODE = process.env.FLUX_NODE || process.execPath;
const P = pfade(process.env.FLUX_HEIM || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));

// Fristen in ms. Die Tests setzen kürzere.
const F = {
  start: 600_000,
  messwerte: 150_000,
  ruhe: 30_000,
  ende: 15_000,
  takt: 1000,
  ...JSON.parse(process.env.FLUX_STARTER_FRISTEN || "{}"),
};

const BEHALTEN = 1; // Sicherungen, älteste zuerst weg. FLUX räumt beim Start ebenso auf (server/src/betrieb/einspielen.ts)

fs.mkdirSync(P.log, { recursive: true });
const LOGDATEI = path.join(P.log, "flux.log");

function log(text) {
  try {
    if (fs.statSync(LOGDATEI).size > 10_000_000) fs.renameSync(LOGDATEI, `${LOGDATEI}.1`);
  } catch {
    /* noch keine Datei */
  }

  try {
    fs.appendFileSync(LOGDATEI, text);
  } catch {
    /* Platte voll: FLUX soll trotzdem laufen */
  }
}

const melde = (t) => log(`${new Date().toISOString()} [Starter] ${t}\n`);

let flux = null,
  eebus = null,
  ende = false;

const lebt = (k) => !!k && k.exitCode === null && k.signalCode === null;

function starte(version) {
  const server = path.join(P.versionen, version, "server");
  const letzte = [];
  melde(`Starte FLUX ${version}`);
  const k = spawn(NODE, ["--disable-warning=ExperimentalWarning", "--max-old-space-size=2048", "dist/index.js"], {
    cwd: server,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, FLUX_DATEN: P.daten, FLUX_HEIM: P.heim },
  });

  const nimm = (d) => {
    const t = String(d);
    log(t);
    letzte.push(...t.split("\n").filter(Boolean));
    if (letzte.length > 20) letzte.splice(0, letzte.length - 20);
  };

  k.stdout.on("data", nimm);
  k.stderr.on("data", nimm);
  k.on("error", (e) => nimm(`Start nicht möglich: ${e.message}\n`));
  k.letzte = letzte;
  k.version = version;
  k.seit = Date.now();
  return k;
}

async function beende(k) {
  if (!lebt(k)) return;
  k.kill("SIGTERM");
  for (let t = 0; t < F.ende && lebt(k); t += 100) await warte(100);
  if (lebt(k)) {
    k.kill("SIGKILL");
    for (let i = 0; i < 50 && lebt(k); i++) await warte(100);
  }
}

// --- EEBUS-Dienst (freiwillig): läuft nur, wenn ein fertiges Programm da ist ---
async function starteEebus() {
  const bin = path.join(P.eebus, "flux-eebus-sidecar");
  if (lebt(eebus) || !fs.existsSync(bin)) return;
  const dateien = fs.readdirSync(P.eebus);
  const finde = (...m) => {
    for (const r of m) {
      const d = dateien.find((x) => r.test(x));
      if (d) return d;
    }
    return null;
  };

  const cert = finde(/^eebus-cert\.pem$/, /cert.*\.pem$/, /\.crt$/);
  const key = finde(/^eebus-key\.pem$/, /key.*\.pem$/, /\.key$/);
  const paar = cert && key;
  let ski = "";
  for (const d of ["hems.db", "hems_old.db"]) {
    const datei = path.join(P.daten, d);
    if (ski || !fs.existsSync(datei)) continue;
    try {
      const { DatabaseSync } = await import("node:sqlite");
      const db = new DatabaseSync(datei, { readOnly: true });
      ski =
        JSON.parse(db.prepare("SELECT value FROM settings WHERE key='eebusConfig'").get()?.value ?? "{}")
          .steuerboxSki ?? "";
      db.close();
    } catch {
      /* noch keine Einstellung */
    }
  }

  const aus = fs.openSync(path.join(P.log, "eebus.log"), "w");
  eebus = spawn(
    bin,
    [
      "-port",
      "4720",
      "-http",
      "127.0.0.1:4721",
      "-fluxurl",
      `http://127.0.0.1:${PORT}`,
      "-certpath",
      paar ? cert : "eebus-cert.pem",
      "-keypath",
      paar ? key : "eebus-key.pem",
      ...(ski ? ["-remoteski", String(ski)] : []),
    ],
    { cwd: P.eebus, stdio: ["ignore", aus, aus] },
  );

  fs.closeSync(aus);
  eebus.on("error", (e) => melde(`EEBUS-Dienst startet nicht: ${e.message}`));
  melde("EEBUS-Dienst gestartet");
}

// --- Datensicherung ------------------------------------------------------------
// Nur aufrufen, wenn FLUX steht. Auf APFS und Btrfs entsteht die Kopie sofort und
// ohne zusätzlichen Platz, sonst wird normal kopiert.
const DBTEILE = ["hems.db", "hems.db-wal", "hems.db-shm"];

function kopiere(von, nach) {
  fs.mkdirSync(nach, { recursive: true });
  for (const d of DBTEILE) {
    const q = path.join(von, d);
    if (fs.existsSync(q)) fs.copyFileSync(q, path.join(nach, d), fs.constants.COPYFILE_FICLONE);
  }
}

function sichere(version) {
  const ziel = path.join(P.sicherungen, `${version}_${new Date().toISOString().replace(/[:.]/g, "-")}`);
  try {
    kopiere(P.daten, ziel);
  } catch (e) {
    fs.rmSync(ziel, { recursive: true, force: true });
    throw e;
  }

  return path.basename(ziel);
}

function stelleHer(sicherung) {
  const quelle = path.join(P.sicherungen, sicherung);
  const halb = path.join(P.daten, ".zurueck");
  fs.rmSync(halb, { recursive: true, force: true });
  kopiere(quelle, halb); // erst vollständig daneben, dann tauschen
  for (const d of DBTEILE) fs.rmSync(path.join(P.daten, d), { force: true });
  for (const d of fs.readdirSync(halb)) fs.renameSync(path.join(halb, d), path.join(P.daten, d));
  fs.rmSync(halb, { recursive: true, force: true });
}

const letzterFehler = (k) =>
  (k.letzte.findLast((z) => /^\s*(\w*Error|Start nicht möglich)\b/.test(z)) ?? "").trim().slice(0, 300);

// Läuft die neue Version? Liefert null oder den Grund, warum nicht.
async function pruefe(k, frisch) {
  const anfang = Date.now();
  let g = null;
  while (!g) {
    if (ende) return null;
    if (!lebt(k)) return `FLUX hat sich beim Start beendet. ${letzterFehler(k)}`.trim();
    if (Date.now() - anfang > F.start) return "FLUX hat nach dem Start nicht geantwortet.";
    await warte(F.takt);
    g = await gesundheit();
    if (g && g.version !== k.version) g = null; // da antwortet noch jemand anderes
  }

  const da = Date.now();
  while (Date.now() - da < F.ruhe || (frisch > 0 && !(g?.quellen?.frisch > 0))) {
    if (ende) return null;
    if (!lebt(k)) return `FLUX ist kurz nach dem Start abgestürzt. ${letzterFehler(k)}`.trim();
    if (Date.now() - da > F.messwerte) return "Es kamen keine Messwerte mehr an.";
    await warte(F.takt);
    g = await gesundheit();
  }

  return null;
}

function raeumeAuf(stand) {
  for (const v of fs.readdirSync(P.versionen)) {
    if (v !== stand.aktuell && v !== stand.vorher && !v.startsWith(".")) {
      fs.rmSync(path.join(P.versionen, v), { recursive: true, force: true });
    }
  }

  const alle = fs.existsSync(P.sicherungen)
    ? fs
        .readdirSync(P.sicherungen)
        .filter((n) => /^v\d{1,6}_\d{4}-\d\d-\d\dT[\d-]+Z$/.test(n))
        .sort((a, b) => (a.split("_")[1] < b.split("_")[1] ? 1 : -1))
    : [];

  for (const n of alle.slice(BEHALTEN)) fs.rmSync(path.join(P.sicherungen, n), { recursive: true, force: true });
}

// Den Starter selbst erneuern. Wirksam wird das beim nächsten Start des Dienstes.
function erneuereStarter(version) {
  const neu = path.join(P.versionen, version, "starter");
  try {
    for (const d of fs.readdirSync(neu)) {
      const z = path.join(P.starter, d);
      fs.copyFileSync(path.join(neu, d), `${z}.neu`);
      fs.renameSync(`${z}.neu`, z);
    }
  } catch (e) {
    melde(`Starter nicht erneuert: ${e.message}`);
  }
}

// Neue Version starten und beobachten. Der Stand steht dabei schon auf „Probe“:
// Fällt mittendrin der Strom aus, geht es nach dem Neustart hier weiter.
async function probe(stand) {
  flux = starte(stand.aktuell);
  const grund = await pruefe(flux, stand.probe.frisch);
  if (ende) return;
  const { sicherung } = stand.probe;
  const alt = stand.vorher;
  const neu = stand.aktuell;
  const am = new Date().toISOString();
  if (!grund) {
    schreib(P.stand, { aktuell: neu, vorher: alt });
    schreib(P.ergebnis, { ok: true, von: alt, nach: neu, am });
    melde(`Update auf ${neu} abgeschlossen`);
    try {
      raeumeAuf({ aktuell: neu, vorher: alt });
    } catch (e) {
      melde(`Aufräumen: ${e.message}`);
    }

    erneuereStarter(neu);
    return;
  }

  melde(`Update auf ${neu} fehlgeschlagen: ${grund}`);
  await beende(flux);
  if (sicherung) stelleHer(sicherung);
  schreib(P.stand, { aktuell: alt, vorher: null });
  schreib(P.ergebnis, { ok: false, von: alt, nach: neu, am, grund });
  fs.rmSync(path.join(P.versionen, neu), { recursive: true, force: true });
  flux = starte(alt);
}

async function fuehreAus(auftrag) {
  fs.rmSync(P.auftrag, { force: true });
  const stand = lies(P.stand, {});
  const neu = auftrag?.version;
  if (auftrag?.art === "neustart") {
    melde("Neustart angefordert");
    await beende(flux);
    flux = starte(stand.aktuell);
    return;
  }

  if (
    !istVersion(neu) ||
    neu === stand.aktuell ||
    !fs.existsSync(path.join(P.versionen, neu, "server", "dist", "index.js"))
  ) {
    melde("Auftrag ungültig, wird ignoriert");
    return;
  }

  const frisch = (await gesundheit())?.quellen?.frisch ?? 0;
  melde(`Wechsle von ${stand.aktuell} auf ${neu}`);
  await beende(flux);
  let sicherung;
  try {
    sicherung = sichere(stand.aktuell);
  } catch (e) {
    schreib(P.ergebnis, {
      ok: false,
      von: stand.aktuell,
      nach: neu,
      am: new Date().toISOString(),
      grund: `Die Datensicherung ist nicht gelungen: ${e.message}`,
    });

    flux = starte(stand.aktuell);
    return;
  }

  const s = { aktuell: neu, vorher: stand.aktuell, probe: { sicherung, frisch } };
  schreib(P.stand, s);
  await probe(s);
}

async function stoppe() {
  if (ende) return;
  ende = true;
  melde("Starter wird beendet");
  await Promise.all([beende(flux), beende(eebus)]);
  process.exit(0);
}

for (const s of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(s, stoppe);

const anfangsstand = lies(P.stand);

if (!istVersion(anfangsstand?.aktuell)) {
  melde("stand.json fehlt oder ist unlesbar");
  console.error("stand.json fehlt oder ist unlesbar");
  process.exit(1);
}

await starteEebus();

if (anfangsstand.probe) {
  await probe(anfangsstand);
} else {
  flux = starte(anfangsstand.aktuell);
}

let pause = 2000,
  ab = 0,
  eebusAb = 0;

while (!ende) {
  await warte(F.takt);
  if (ende) break;
  if (fs.existsSync(P.auftrag)) {
    const a = lies(P.auftrag);
    if (a) {
      await fuehreAus(a).catch((e) => melde(`Auftrag gescheitert: ${e.stack}`));
    } else {
      fs.rmSync(P.auftrag, { force: true });
    }

    continue;
  }

  if (!lebt(flux)) {
    // Je öfter FLUX kurz hintereinander abstürzt, desto länger die Pause (höchstens 1 Minute).
    if (!ab) {
      pause = Date.now() - flux.seit > 300_000 ? 2000 : Math.min(60_000, pause * 2);
      ab = Date.now() + pause;
      melde(`FLUX hat sich beendet, Neustart in ${Math.round(pause / 1000)} s`);
    } else if (Date.now() >= ab) {
      ab = 0;
      flux = starte(lies(P.stand).aktuell);
    }
  }

  if (eebus && !lebt(eebus)) {
    if (!eebusAb) {
      eebusAb = Date.now() + 30_000;
    } else if (Date.now() >= eebusAb) {
      eebusAb = 0;
      await starteEebus();
    }
  }
}
