// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Notfall: Passwort vergessen. Aufruf auf dem Rechner, auf dem FLUX läuft:
//   npm run passwort-zuruecksetzen
// Danach ist FLUX ohne Anmeldung erreichbar, bis ein neues Passwort gesetzt wird.

import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { DB_PFAD } from "./config.js";

if (!existsSync(DB_PFAD)) { console.error(`Keine Datenbank gefunden: ${DB_PFAD}`); process.exit(1); }
const db = new DatabaseSync(DB_PFAD);
db.exec("PRAGMA busy_timeout = 5000");
db.prepare("DELETE FROM settings WHERE key IN ('zugriffPasswort', 'zugriffSitzungen', 'zugriffSitzungenNutzer')").run();
db.close();
console.log("Passwort entfernt, alle Geräte abgemeldet. Bitte in FLUX unter „Zugriffsschutz“ ein neues setzen. Es gilt dann für den ersten Verwalter, die anderen Nutzer bleiben erhalten.");
