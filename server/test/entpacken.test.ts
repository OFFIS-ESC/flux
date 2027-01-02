// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import "./hilfen.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { crc32, deflateRawSync } from "node:zlib";
import { entpacke } from "../src/betrieb/entpacken.js";
import { darf } from "../src/nutzer/auth.js";

function zip(
  eintraege: Array<{ name: string; inhalt: string; rechte?: number; gross?: number; crc?: number }>,
): Buffer {
  const teile: Buffer[] = [];
  const verz: Buffer[] = [];
  let pos = 0;
  for (const e of eintraege) {
    const roh = Buffer.from(e.inhalt);
    const g = deflateRawSync(roh);
    const n = Buffer.from(e.name);
    const k = Buffer.alloc(30);
    const v = Buffer.alloc(46);
    const c = e.crc ?? crc32(roh);
    const gr = e.gross ?? roh.length;
    k.writeUInt32LE(0x04034b50, 0);
    k.writeUInt16LE(8, 8);
    k.writeUInt32LE(c, 14);
    k.writeUInt32LE(g.length, 18);
    k.writeUInt32LE(gr, 22);
    k.writeUInt16LE(n.length, 26);
    v.writeUInt32LE(0x02014b50, 0);
    v.writeUInt16LE(8, 10);
    v.writeUInt32LE(c, 16);
    v.writeUInt32LE(g.length, 20);
    v.writeUInt32LE(gr, 24);
    v.writeUInt16LE(n.length, 28);
    v.writeUInt32LE(((e.rechte ?? 0o100644) << 16) >>> 0, 38);
    v.writeUInt32LE(pos, 42);
    teile.push(k, n, g);
    verz.push(v, n);
    pos += 30 + n.length + g.length;
  }

  const vz = Buffer.concat(verz);
  const s = Buffer.alloc(22);
  s.writeUInt32LE(0x06054b50, 0);
  s.writeUInt16LE(eintraege.length, 8);
  s.writeUInt16LE(eintraege.length, 10);
  s.writeUInt32LE(vz.length, 12);
  s.writeUInt32LE(pos, 16);
  return Buffer.concat([...teile, vz, s]);
}

async function versuche(b: Buffer): Promise<string> {
  const d = fs.mkdtempSync(path.join(tmpdir(), "flux-zip-"));
  fs.writeFileSync(path.join(d, "p.zip"), b);
  await entpacke(path.join(d, "p.zip"), path.join(d, "ziel"));
  return path.join(d, "ziel");
}

test("Ein Paket wird vollständig entpackt", async () => {
  const d = await versuche(
    zip([
      { name: "hems/a.txt", inhalt: "Grüße" },
      { name: "hems/x/start.sh", inhalt: "los", rechte: 0o100755 },
      { name: "hems/leer", inhalt: "" },
    ]),
  );

  assert.equal(fs.readFileSync(path.join(d, "hems/a.txt"), "utf8"), "Grüße");
  assert.equal(fs.statSync(path.join(d, "hems/x/start.sh")).mode & 0o777, 0o755);
  assert.equal(fs.statSync(path.join(d, "hems/leer")).size, 0);
});

test("Gefährliche und beschädigte Pakete werden abgelehnt", async () => {
  for (const name of ["../boese", "hems/../../boese", "/etc/boese", "a\\..\\boese"]) {
    await assert.rejects(versuche(zip([{ name, inhalt: "x" }])), /unzulässiger Pfad/);
  }
  await assert.rejects(versuche(zip([{ name: "v", inhalt: "/etc/passwd", rechte: 0o120777 }])), /Verweis/);
  await assert.rejects(versuche(zip([{ name: "a", inhalt: "xxxx", crc: 1 }])), /Prüfsumme/);
  await assert.rejects(versuche(zip([{ name: "a", inhalt: "x".repeat(5000), gross: 10 }])), /Größe/);
  await assert.rejects(versuche(Buffer.from("kein Paket, nur ein längerer Text")), /keine ZIP-Datei/);
  await assert.rejects(versuche(zip([{ name: "hems/a", inhalt: "x" }]).subarray(5)), /beschädigt/);
});

test("Zugangsschlüssel dürfen keine Programme einspielen", () => {
  for (const p of ["/api/update/paket", "/API/Update/Installieren/"]) assert.equal(darf("alles", "POST", p), false);
  assert.equal(darf("alles", "GET", "/api/update"), true);
});
