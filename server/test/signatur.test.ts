// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import "./hilfen.js";
import assert from "node:assert/strict";
import { generateKeyPairSync, type KeyObject } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { OhneSignatur, pruefeSignatur } from "../src/signatur.js";
import { SCHLUESSEL } from "../src/signaturSchluessel.js";
import { entpacke } from "../src/betrieb/entpacken.js";
// @ts-ignore reines JavaScript, läuft auch ohne installierte Pakete
import { unterschreibe } from "../../signieren.mjs";

const paar = () => {
  const k = generateKeyPairSync("ed25519");
  return {
    geheim: k.privateKey as KeyObject,
    offen: k.publicKey.export({ format: "der", type: "spki" }).toString("base64"),
  };
};

const echt = paar();
const fremd = paar();
const ordner = fs.mkdtempSync(path.join(tmpdir(), "flux-sig-"));

// Kleinste gültige ZIP-Datei mit einer ungepackten leeren Datei, dazu ein Kommentar wie von "git archive".
function zip(kommentar = ""): Buffer {
  const n = Buffer.from("hems/a");
  const k = Buffer.alloc(30);
  const v = Buffer.alloc(46);
  const s = Buffer.alloc(22);
  const c = Buffer.from(kommentar);
  k.writeUInt32LE(0x04034b50, 0);
  k.writeUInt16LE(n.length, 26);
  v.writeUInt32LE(0x02014b50, 0);
  v.writeUInt16LE(n.length, 28);
  s.writeUInt32LE(0x06054b50, 0);
  s.writeUInt16LE(1, 8);
  s.writeUInt16LE(1, 10);
  s.writeUInt32LE(46 + n.length, 12);
  s.writeUInt32LE(30 + n.length, 16);
  s.writeUInt16LE(c.length, 20);
  return Buffer.concat([k, n, v, n, s, c]);
}

const pruefe = (b: Buffer, schluessel = [echt.offen]) => {
  const d = path.join(ordner, "p.zip");
  fs.writeFileSync(d, b);
  return pruefeSignatur(d, schluessel);
};

test("Unterschriebene Pakete werden erkannt und bleiben entpackbar", async () => {
  for (const k of ["", "0123456789abcdef".repeat(2) + "01234567"]) {
    const p = unterschreibe(zip(k), "v751", echt.geheim);
    assert.equal(await pruefe(p), "v751");
    await entpacke(path.join(ordner, "p.zip"), fs.mkdtempSync(path.join(ordner, "aus-")));
  }

  // erneut unterschreiben ersetzt
  assert.equal(await pruefe(unterschreibe(unterschreibe(zip(), "v751", fremd.geheim), "v752", echt.geheim)), "v752");
  // Schlüsselwechsel
  assert.equal(await pruefe(unterschreibe(zip(), "v751", echt.geheim), [fremd.offen, echt.offen]), "v751");
});

test("Jede Veränderung macht die Unterschrift ungültig", async () => {
  const p = unterschreibe(zip(), "v751", echt.geheim);
  await assert.rejects(pruefe(p, [fremd.offen]), /ungültig/);
  for (let i = 0; i < p.length; i++) {
    const x = Buffer.from(p);
    x[i] ^= 1;
    await assert.rejects(pruefe(x), `Byte ${i} von ${p.length}`);
  }

  await assert.rejects(pruefe(Buffer.concat([p, Buffer.from("x")])));
  await assert.rejects(pruefe(Buffer.from(p.toString("latin1").replace("v751", "v999"), "latin1")), /ungültig/);
});

test("Fehlende Unterschrift ist ein eigener Fall", async () => {
  for (const b of [zip(), zip("irgendein Kommentar"), Buffer.from("kurz")]) {
    await assert.rejects(pruefe(b), OhneSignatur);
  }
});

test("Hinterlegte Schlüssel sind gültig, und das Werkzeug legt sie richtig an", () => {
  for (const k of SCHLUESSEL) assert.match(k, /^MCowBQYDK2VwAyEA[A-Za-z0-9+/]{43}=$/);
  const d = fs.mkdtempSync(path.join(ordner, "werk-"));
  const src = path.join(d, "server", "src");
  const hier = path.join(import.meta.dirname, "..", "..");
  fs.mkdirSync(src, { recursive: true });
  fs.copyFileSync(path.join(hier, "signieren.mjs"), path.join(d, "signieren.mjs"));
  fs.copyFileSync(path.join(hier, "server/src/version.ts"), path.join(src, "version.ts"));
  fs.writeFileSync(path.join(src, "signaturSchluessel.ts"), "export const SCHLUESSEL: string[] = [\n];\n");
  fs.writeFileSync(path.join(d, "p.zip"), zip());
  const rufe = (env: object, ...a: string[]) =>
    execFileSync(process.execPath, ["signieren.mjs", ...a], {
      cwd: d,
      env: { PATH: "", HOME: d, ...env },
      encoding: "utf8",
      stdio: "pipe",
    });

  assert.match(rufe({}, "p.zip"), /unsigniert/);
  const aus = rufe({}, "neu");
  const geheim = fs.readFileSync(path.join(d, "FLUX-Signaturschluessel.txt"), "utf8");
  assert.ok(!aus.includes(geheim));
  assert.equal(fs.statSync(path.join(d, "FLUX-Signaturschluessel.txt")).mode & 0o777, 0o600);
  assert.throws(() => rufe({}, "neu"), /schon einen Schlüssel/);
  assert.throws(() => rufe({}, "p.zip"), /Secret FLUX_SIGNATUR fehlt/);
  assert.throws(
    () => rufe({ FLUX_SIGNATUR: fremd.geheim.export({ format: "der", type: "pkcs8" }).toString("base64") }, "p.zip"),
    /passt zu keinem/,
  );
  assert.match(rufe({ FLUX_SIGNATUR: geheim }, "p.zip"), /Unterschrieben/);
  return pruefeSignatur(path.join(d, "p.zip"), [
    /"(MCow[^"]+)"/.exec(fs.readFileSync(path.join(src, "signaturSchluessel.ts"), "utf8"))![1],
  ]).then((v) => assert.match(v, /^v\d+$/));
});
