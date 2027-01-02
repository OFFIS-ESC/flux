// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ersatz für „node:crypto“: Prüfsummen und Zufall. Verschlüsselung brauchen nur echte Geräte.
import { Buffer } from "buffer";
import { md5 } from "@noble/hashes/legacy.js";
import { scrypt as rechneScrypt } from "@noble/hashes/scrypt.js";
import { sha256, sha512 } from "@noble/hashes/sha2.js";
import { gesperrt } from "./ereignisse";

const VERFAHREN = { md5, sha256, sha512 };

export function createHash(verfahren: keyof typeof VERFAHREN) {
  const summe = VERFAHREN[verfahren].create();
  const hash = {
    update(daten: string | Uint8Array) {
      summe.update(typeof daten === "string" ? new TextEncoder().encode(daten) : daten);
      return hash;
    },
    digest(form?: string) {
      const ergebnis = Buffer.from(summe.digest());
      return form ? text(ergebnis, form) : ergebnis;
    },
  };
  return hash;
}

const text = (daten: Buffer, form: string) => daten.toString(form as "hex");

export function randomBytes(anzahl: number): Buffer {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(anzahl)));
}

export const randomInt = (von: number, bis?: number): number =>
  bis == null ? Math.floor(Math.random() * von) : von + Math.floor(Math.random() * (bis - von));

export const randomUUID = (): string => crypto.randomUUID();

export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((wert, i) => wert === b[i]);
}

export function scrypt(
  passwort: string,
  salz: Uint8Array,
  laenge: number,
  { N, r, p }: { N: number; r: number; p: number },
  fertig: (fehler: Error | null, schluessel: Buffer) => void,
): void {
  const schluessel = Buffer.from(rechneScrypt(passwort, salz, { N, r, p, dkLen: laenge }));
  setTimeout(() => fertig(null, schluessel));
}

const fehlt = (): never => {
  throw gesperrt();
};

export const createDecipheriv = fehlt;
export const createPublicKey = fehlt;
export const verify = fehlt;
export default { createHash, randomBytes, randomUUID, createDecipheriv };
