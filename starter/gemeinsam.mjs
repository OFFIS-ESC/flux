// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Gemeinsames von Starter, Einrichtung und Kommandozeile. Bewusst ohne fremde
// Pakete: Der Starter muss auch laufen, wenn eine Version von FLUX kaputt ist.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

export const NAME = "de.offis.flux";
export const PORT = Number(process.env.FLUX_PORT) || 3000;
export const warte = (ms) => new Promise((r) => setTimeout(r, ms));

export const lies = (datei, sonst = null) => {
  try {
    return JSON.parse(fs.readFileSync(datei, "utf8"));
  } catch {
    return sonst;
  }
};

// Erst daneben schreiben, dann umbenennen: Bei Stromausfall bleibt der alte Inhalt heil.
export function schreib(datei, wert) {
  const neu = `${datei}.neu`;
  const f = fs.openSync(neu, "w");
  fs.writeSync(f, JSON.stringify(wert, null, 2));
  fs.fsyncSync(f);
  fs.closeSync(f);
  fs.renameSync(neu, datei);
}

export const pfade = (heim) => ({
  heim,
  stand: path.join(heim, "stand.json"),
  auftrag: path.join(heim, "auftrag.json"),
  ergebnis: path.join(heim, "ergebnis.json"),
  versionen: path.join(heim, "versionen"),
  daten: path.join(heim, "daten"),
  sicherungen: path.join(heim, "sicherungen"),
  starter: path.join(heim, "starter"),
  log: path.join(heim, "log"),
  eebus: path.join(heim, "eebus"),
});

export const istVersion = (v) => typeof v === "string" && /^v\d{1,6}$/.test(v);

export const versionVon = (ordner) => {
  const n = /^(\d+)\./.exec(lies(path.join(ordner, "server", "package.json"), {}).version ?? "");
  return n ? `v${n[1]}` : null;
};

// Antwort von /api/health, oder null. Kein fetch: kurze Frist, keine Umleitung.
export function gesundheit(port = PORT, frist = 3000) {
  return new Promise((ok) => {
    const r = http.get({ host: "127.0.0.1", port, path: "/api/health", timeout: frist }, (a) => {
      let t = "";
      a.setEncoding("utf8");
      a.on("data", (d) => {
        if (t.length < 10000) t += d;
      });
      a.on("end", () => {
        try {
          ok(a.statusCode === 200 ? JSON.parse(t) : null);
        } catch {
          ok(null);
        }
      });
    });

    r.on("timeout", () => r.destroy());
    r.on("error", () => ok(null));
  });
}
