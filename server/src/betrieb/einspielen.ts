// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Bereitet eine neue Version vor, während die bisherige weiterläuft: laden, prüfen,
// entpacken, notfalls bauen. Umgeschaltet wird danach vom Starter (starter/starter.mjs),
// der auch die Daten sichert und bei Problemen zur bisherigen Version zurückkehrt.

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import * as db from "../db.js";
import { schutzAktiv } from "../nutzer/auth.js";
import { entpacke } from "./entpacken.js";
import { sendNtfy } from "../nutzer/notify.js";
import { OhneSignatur, pruefeSignatur, signaturNoetig } from "../signatur.js";

const HEIM = process.env.FLUX_HEIM || "";
export const MAX_PAKET = 400_000_000;

export interface Lauf {
  schritt: "laden" | "pruefen" | "entpacken" | "bauen" | "umschalten";
  version: string | null;
  anteil: number | null;
}

export interface Ergebnis {
  ok: boolean;
  von: string;
  nach: string;
  am: string;
  grund?: string;
}

export interface Einspielen {
  moeglich: boolean;
  hindernis: "container" | "starter" | "passwort" | null;
  lauf: Lauf | null;
  fehler: string | null;
  ergebnis: Ergebnis | null;
}

let lauf: Lauf | null = null,
  fehler: string | null = null;

const nummer = (v: string) => Number(/^v(\d{1,6})$/.exec(v)?.[1] ?? NaN);

const json = (d: string): any => {
  try {
    return JSON.parse(fs.readFileSync(d, "utf8"));
  } catch {
    return null;
  }
};

// Ergebnis des letzten Updates, vom Startskript hinterlegt.
export function letztes(): Ergebnis | null {
  const e = HEIM ? json(path.join(HEIM, "ergebnis.json")) : null;
  return e?.am && e?.nach ? e : null;
}

// Kann sich FLUX hier selbst aktualisieren, und wenn nicht, warum?
export function einspielStand(): Einspielen {
  const hindernis = process.env.FLUX_CONTAINER ? "container" : !HEIM ? "starter" : !schutzAktiv() ? "passwort" : null;
  const ergebnis = letztes();
  return {
    moeglich: !hindernis,
    hindernis,
    lauf,
    fehler,
    ergebnis: ergebnis && db.getSettingRaw("updateErgebnisGesehen") !== ergebnis.am ? ergebnis : null,
  };
}

// Meldung zum letzten Update ausblenden.
export function ergebnisGesehen(): void {
  fehler = null;
  const e = letztes();
  if (e) db.setSettingRaw("updateErgebnisGesehen", e.am);
}

// Vor jedem Update sichert der Starter die Datenbank. Behalten wird nur die neueste Sicherung,
// sie genügt für die Rückkehr zur vorherigen Version. Der laufende Starter erneuert sich erst beim
// nächsten Start des Dienstes, deshalb räumt FLUX hier selbst auf. Fremde Dateien bleiben liegen.
export function raeumeSicherungen(heim = HEIM): string[] {
  const ordner = path.join(heim, "sicherungen");
  if (!heim || !fs.existsSync(ordner)) return [];
  const alt = fs
    .readdirSync(ordner)
    .filter((n) => /^v\d{1,6}_\d{4}-\d\d-\d\dT[\d-]+Z$/.test(n))
    .sort((a, b) => (a.split("_")[1] < b.split("_")[1] ? 1 : -1))
    .slice(1);

  for (const n of alt) fs.rmSync(path.join(ordner, n), { recursive: true, force: true });
  if (alt.length) {
    db.addLog(
      db.LOG_LEVELS.info,
      "update",
      `${alt.length} ältere ${alt.length === 1 ? "Sicherung" : "Sicherungen"} entfernt`,
    );
  }

  return alt;
}

// Nach einem Update melden, wie es ausgegangen ist. Das Ergebnis schreibt der Starter
// erst, wenn die neue Version eine Weile gelaufen ist.
export function meldeErgebnis(): void {
  const ergebnis = letztes();
  if (!ergebnis || db.getSettingRaw("updateErgebnisGemeldet") === ergebnis.am) return;
  db.setSettingRaw("updateErgebnisGemeldet", ergebnis.am);
  const text = ergebnis.ok
    ? `FLUX läuft jetzt mit Version ${ergebnis.nach}.`
    : `Das Update auf ${ergebnis.nach} hat nicht geklappt. FLUX läuft weiter mit ${ergebnis.von}. ${ergebnis.grund ?? ""}`.trim();
  db.addLog(ergebnis.ok ? db.LOG_LEVELS.info : db.LOG_LEVELS.warn, "update", text);
  void sendNtfy(text, {
    title: ergebnis.ok ? "FLUX: Update eingespielt" : "FLUX: Update zurückgenommen",
    tags: [ergebnis.ok ? "white_check_mark" : "warning"],
    triggerId: "system:update",
  }).catch(() => {});
}

const npm = (ordner: string, ...argumente: string[]) =>
  new Promise<void>((ok, nein) => {
    // Ein über den Autostart gestarteter Dienst kennt oft nur einen kurzen Suchpfad.
    const suche = [
      path.dirname(process.env.FLUX_NODE || process.execPath),
      process.env.PATH ?? "",
      "/opt/homebrew/bin",
      "/usr/local/bin",
    ].join(path.delimiter);

    execFile(
      "npm",
      argumente,
      { cwd: ordner, env: { ...process.env, NODE_ENV: "", PATH: suche }, maxBuffer: 50_000_000, timeout: 20 * 60_000 },
      (fehler, _aus, err) =>
        fehler
          ? nein(
              new Error(
                `Das Bauen ist fehlgeschlagen: ${(
                  String(err)
                    .trim()
                    .split("\n")
                    .find((z) => /error/i.test(z)) ?? fehler.message
                ).slice(0, 300)}`,
              ),
            )
          : ok(),
    );
  });

// Schreibt einen Datenstrom in eine Datei und liefert seine SHA-256-Prüfsumme.
async function speichere(quelle: Readable, datei: string, gross: number): Promise<string> {
  const hash = createHash("sha256");
  let geladen = 0;
  await pipeline(
    quelle,
    new Transform({
      transform(b, _k, w) {
        geladen += b.length;
        if (geladen > MAX_PAKET) return w(new Error("Das Paket ist zu groß."));
        hash.update(b);
        if (lauf && gross > 0) lauf.anteil = Math.min(1, geladen / gross);
        w(null, b);
      },
    }),
    fs.createWriteStream(datei),
  );

  return hash.digest("hex");
}

export type Quelle =
  | { art: "netz"; version: string; paket: string; summen: string }
  | { art: "datei"; strom: Readable; gross: number; ohneSignatur?: boolean };

// Liefert, sobald die Datei angekommen ist. Der Rest läuft im Hintergrund weiter,
// den Fortschritt zeigt einspielStand().
export async function spieleEin(quelle: Quelle, aktuell: string): Promise<void> {
  if (lauf) throw new Error("Es wird gerade schon ein Update eingespielt.");
  if (einspielStand().hindernis) throw new Error("Einspielen ist hier nicht möglich.");
  fehler = null;
  lauf = { schritt: "laden", version: quelle.art === "netz" ? quelle.version : null, anteil: null };
  const versionen = path.join(HEIM, "versionen");
  const temp = path.join(versionen, ".neu");
  const zip = path.join(temp, "paket.zip");
  const inhalt = path.join(temp, "inhalt");
  const schluss = (e: unknown) => {
    fehler = e instanceof Error ? e.message : String(e);
    lauf = null;
    fs.rmSync(temp, { recursive: true, force: true });
    db.addLog(db.LOG_LEVELS.warn, "update", `Update nicht eingespielt: ${fehler}`);
  };

  // Wurde das Paket vom FLUX-Projekt unterschrieben? Von Hand gewählte Pakete ohne
  // Signatur gehen nur nach ausdrücklicher Bestätigung, falsch signierte nie.
  let signiert: string | null = null;
  const signatur = async () => {
    if (!signaturNoetig()) return;
    lauf = { ...lauf!, schritt: "pruefen", anteil: null };
    try {
      signiert = await pruefeSignatur(zip);
    } catch (e) {
      if (!(e instanceof OhneSignatur) || quelle.art !== "datei" || !quelle.ohneSignatur) throw e;
      db.addLog(db.LOG_LEVELS.warn, "update", "Paket ohne Signatur wird nach Bestätigung eingespielt");
    }
  };

  const rest = async () => {
    lauf = { schritt: "entpacken", version: lauf!.version, anteil: 0 };
    await entpacke(zip, inhalt, (a) => {
      if (lauf) lauf.anteil = a;
    });
    fs.rmSync(zip, { force: true });
    const oben = fs.readdirSync(inhalt);
    const wurzel = fs.existsSync(path.join(inhalt, "server"))
      ? inhalt
      : oben.length === 1
        ? path.join(inhalt, oben[0])
        : inhalt;

    const paket = json(path.join(wurzel, "server", "package.json"));
    const version = paket?.name === "flux-server" ? `v${parseInt(paket.version, 10)}` : "";
    if (!nummer(version) || !fs.existsSync(path.join(wurzel, "starter", "starter.mjs"))) {
      throw new Error(
        version && nummer(version)
          ? `Das Paket enthält ${version}. Einspielen lassen sich Pakete ab v746.`
          : "Das ist kein FLUX-Paket.",
      );
    }

    if (quelle.art === "netz" && version !== quelle.version) {
      throw new Error(`Im Paket steckt ${version} statt ${quelle.version}.`);
    }
    if (signiert && signiert !== version) {
      throw new Error(`Die Signatur gilt für ${signiert}, im Paket steckt ${version}.`);
    }
    if (!(nummer(version) > nummer(aktuell))) {
      throw new Error(
        version === aktuell
          ? `${version} läuft bereits.`
          : `Das Paket enthält die ältere Version ${version}. Installiert ist ${aktuell}.`,
      );
    }

    lauf = { schritt: "bauen", version, anteil: null };
    const server = path.join(wurzel, "server");
    const web = path.join(wurzel, "web");
    const vorhanden = (...t: string[]) => fs.existsSync(path.join(...t));
    if (!vorhanden(web, "dist", "index.html")) {
      await npm(web, "ci", "--no-audit", "--no-fund");
      await npm(web, "run", "build");
      fs.rmSync(path.join(web, "node_modules"), { recursive: true, force: true });
    }

    if (!vorhanden(server, "dist", "index.js")) {
      await npm(server, "ci", "--no-audit", "--no-fund");
      await npm(server, "run", "build");
      await npm(server, "prune", "--omit=dev", "--no-audit", "--no-fund");
    } else if (!vorhanden(server, "node_modules", "express")) {
      await npm(server, "ci", "--omit=dev", "--no-audit", "--no-fund");
    }

    lauf = { schritt: "umschalten", version, anteil: null };
    const ziel = path.join(versionen, version);
    fs.rmSync(ziel, { recursive: true, force: true });
    fs.renameSync(wurzel, ziel);
    fs.rmSync(temp, { recursive: true, force: true });
    db.addLog(db.LOG_LEVELS.info, "update", `Version ${version} ist vorbereitet, FLUX startet neu`);
    // Den Auftrag erst vollständig schreiben, dann sichtbar machen.
    const auftrag = path.join(HEIM, "auftrag.json");
    fs.writeFileSync(`${auftrag}.neu`, JSON.stringify({ version }));
    fs.renameSync(`${auftrag}.neu`, auftrag);
    setTimeout(() => {
      if (lauf?.schritt === "umschalten") {
        fs.rmSync(auftrag, { force: true });
        schluss(new Error("Der Startdienst hat nicht reagiert. Bitte den Rechner neu starten und erneut versuchen."));
      }
    }, 120_000).unref();
  };

  const lade = async () => {
    const [paketantwort, summenantwort] = await Promise.all([
      fetch(quelle.art === "netz" ? quelle.paket : "", { signal: AbortSignal.timeout(20 * 60_000) }),
      fetch(quelle.art === "netz" ? quelle.summen : "", { signal: AbortSignal.timeout(30_000) }),
    ]);
    if (!paketantwort.ok || !paketantwort.body || !summenantwort.ok)
      throw new Error("Das Paket ließ sich nicht laden.");
    const name = decodeURIComponent(new URL((quelle as any).paket).pathname.split("/").pop()!);
    const soll = (await summenantwort.text())
      .split("\n")
      .map((z) => z.trim().split(/\s+\*?/))
      .find((z) => z[1] === name)?.[0];
    const { Readable: Lesestrom } = await import("node:stream");
    const ist = await speichere(
      Lesestrom.fromWeb(paketantwort.body as any),
      zip,
      Number(paketantwort.headers.get("content-length")) || 0,
    );
    lauf = { ...lauf!, schritt: "pruefen", anteil: null };
    if (!soll || soll.toLowerCase() !== ist) throw new Error("Die Prüfsumme stimmt nicht. Es wurde nichts verändert.");
    await signatur();
  };

  try {
    fs.rmSync(temp, { recursive: true, force: true });
    fs.mkdirSync(temp, { recursive: true });
    if (quelle.art === "datei") {
      await speichere(quelle.strom, zip, quelle.gross);
      await signatur();
    }
  } catch (e) {
    schluss(e);
    if (e instanceof OhneSignatur) fehler = null;
    throw e;
  }

  void (async () => {
    try {
      if (quelle.art === "netz") await lade();
      await rest();
    } catch (e) {
      schluss(e);
    }
  })();
}
