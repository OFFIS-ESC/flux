// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Notfall: Passwort vergessen. Aufruf auf dem Rechner, auf dem FLUX läuft:
//   npm run passwort-zuruecksetzen
// Danach gilt für den ersten Verwalter wieder das Startpasswort, bis er ein eigenes festlegt.

import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { DB_PFAD } from "./config.js";
import { passwortHash, STARTPASSWORT } from "./nutzer/passwort.js";

if (!existsSync(DB_PFAD)) {
  console.error(`Keine Datenbank gefunden: ${DB_PFAD}`);
  process.exit(1);
}

const db = new DatabaseSync(DB_PFAD);
db.exec("PRAGMA busy_timeout = 5000");
db.prepare("DELETE FROM settings WHERE key IN ('zugriffSitzungen', 'zugriffSitzungenNutzer')").run();
const hash = await passwortHash(STARTPASSWORT);

for (const k of ["zugriffStart", "zugriffPasswort"]) {
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").run(k, hash);
}

db.close();

console.log(
  `Alle Geräte sind abgemeldet. Melde dich jetzt mit dem Startpasswort „${STARTPASSWORT}“ an und lege gleich ein eigenes fest. Es gilt für den ersten Verwalter, die anderen Nutzer und ihre Passwörter bleiben erhalten.`,
);
