// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Baupläne als Hintergrund für den Grundriss, je Geschoss ein Bild. Sie bleiben in der eigenen Datenbank.
import { db } from "./verbindung.js";

export interface Bauplan {
  typ: string;
  daten: Uint8Array;
}

// Hintergrundbild eines Geschosses.
export const loadBauplan = (geschoss: string): Bauplan | null =>
  (db.prepare("SELECT typ, daten FROM bauplan WHERE geschoss = ?").get(geschoss) as Bauplan | undefined) ?? null;

// Hintergrundbild speichern, ein vorhandenes wird ersetzt.
export const saveBauplan = (geschoss: string, typ: string, daten: Uint8Array): void => {
  db.prepare("INSERT OR REPLACE INTO bauplan (geschoss, typ, daten) VALUES (?, ?, ?)").run(geschoss, typ, daten);
};

// Hintergrundbild löschen.
export const deleteBauplan = (geschoss: string): void => {
  db.prepare("DELETE FROM bauplan WHERE geschoss = ?").run(geschoss);
};
