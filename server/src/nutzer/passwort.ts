// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Prüfwerte für Passwörter. Bewusst ohne Datenbank, damit auch passwortReset.ts sie nutzen kann.
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";

// Gilt nach der Installation und nach dem Zurücksetzen. Damit kommt man nur bis zu der Seite,
// auf der ein eigenes Passwort festgelegt wird. „zugriffStart“ hält den Prüfwert fest. Steht
// derselbe noch unter „zugriffPasswort“, wurde es noch nicht geändert.
export const STARTPASSWORT = "flux";

function scrypt(passwort: string, salz: Buffer): Promise<Buffer> {
  return new Promise((ok, fehler) =>
    scryptCb(passwort.normalize("NFKC"), salz, 32, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? fehler(e) : ok(k))),
  );
}

// Passwort zum Speichern umwandeln (scrypt mit zufälligem Salz).
export async function passwortHash(passwort: string): Promise<string> {
  const s = randomBytes(16);
  return `${s.toString("hex")}:${(await scrypt(passwort, s)).toString("hex")}`;
}

// Passwort prüfen, ohne über die Antwortzeit etwas zu verraten.
export async function passwortStimmt(passwort: string, gespeichert: string): Promise<boolean> {
  const [s, h] = gespeichert.split(":");
  if (!s || !h) return false;
  const soll = Buffer.from(h, "hex");
  const ist = await scrypt(passwort, Buffer.from(s, "hex"));
  return soll.length === ist.length && timingSafeEqual(soll, ist);
}
