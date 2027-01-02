// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Neue Version einspielen: Nur ein passendes, unversehrtes und neueres Paket kommt durch.
import "./hilfen.js";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { after, test } from "node:test";
import { crc32 } from "node:zlib";

const HEIM = fs.mkdtempSync(path.join(tmpdir(), "flux-heim-"));
process.env.FLUX_HEIM = HEIM;
let paket = Buffer.alloc(0);
let summe = "";
let version = "v901";

const netz = http.createServer((q, r) => {
  const b = `http://127.0.0.1:${(netz.address() as AddressInfo).port}`;
  const n = `flux-${version}-fertig.zip`;
  if (q.url === "/api") {
    return void r.end(
      JSON.stringify({
        tag_name: version,
        html_url: "https://github.com/x",
        body: "Neu",
        assets: [
          { name: n, browser_download_url: `${b}/${n}` },
          { name: "SHA256SUMS", browser_download_url: `${b}/summen` },
        ],
      }),
    );
  }

  r.end(q.url === "/summen" ? `${summe}  ${n}\n` : paket);
});

await new Promise<void>((ok) => netz.listen(0, "127.0.0.1", ok));
process.env.FLUX_UPDATE_API = `http://127.0.0.1:${(netz.address() as AddressInfo).port}/api`;
const E = await import("../src/betrieb/einspielen.js");
const U = await import("../src/betrieb/updates.js");
const db = await import("../src/db.js");

after(() => {
  netz.closeAllConnections();
  netz.close();
  db.schliesse();
});

function zip(dateien: Record<string, string>): Buffer {
  const teile: Buffer[] = [];
  const verz: Buffer[] = [];
  let pos = 0;
  for (const [name, text] of Object.entries(dateien)) {
    const n = Buffer.from(name);
    const t = Buffer.from(text);
    const k = Buffer.alloc(30);
    const v = Buffer.alloc(46);
    const c = crc32(t);
    k.writeUInt32LE(0x04034b50, 0);
    k.writeUInt32LE(c, 14);
    k.writeUInt32LE(t.length, 18);
    k.writeUInt32LE(t.length, 22);
    k.writeUInt16LE(n.length, 26);
    v.writeUInt32LE(0x02014b50, 0);
    v.writeUInt32LE(c, 16);
    v.writeUInt32LE(t.length, 20);
    v.writeUInt32LE(t.length, 24);
    v.writeUInt16LE(n.length, 28);
    v.writeUInt32LE(pos, 42);
    teile.push(k, n, t);
    verz.push(v, n);
    pos += 30 + n.length + t.length;
  }

  const v = Buffer.concat(verz);
  const s = Buffer.alloc(22);
  const z = Object.keys(dateien).length;
  s.writeUInt32LE(0x06054b50, 0);
  s.writeUInt16LE(z, 8);
  s.writeUInt16LE(z, 10);
  s.writeUInt32LE(v.length, 12);
  s.writeUInt32LE(pos, 16);
  return Buffer.concat([...teile, v, s]);
}

const flux = (nr: number, o: Record<string, string> = {}) =>
  zip({
    "hems/server/package.json": JSON.stringify({ name: "flux-server", version: `${nr}.0.0` }),
    "hems/server/dist/index.js": "",
    "hems/server/node_modules/express/package.json": "{}",
    "hems/web/dist/index.html": "",
    "hems/starter/starter.mjs": "",
    ...o,
  });

const datei = (b: Buffer) =>
  ({ art: "datei", strom: Readable.from([b]), gross: b.length, ohneSignatur: true }) as const;

const fertig = async () => {
  for (let i = 0; i < 100; i++) {
    const s = E.einspielStand();
    if (!s.lauf || s.lauf.schritt === "umschalten") return s;
    await new Promise((ok) => setTimeout(ok, 30));
  }

  throw new Error("dauert zu lange");
};

test("ohne Passwort lässt sich nichts einspielen", async () => {
  assert.equal(E.einspielStand().hindernis, "passwort");
  await assert.rejects(E.spieleEin(datei(flux(900)), "v800"), /nicht möglich/);
  db.setSettingRaw("zugriffPasswort", "x:y");
  assert.equal(E.einspielStand().moeglich, true);
});

test("falsche Pakete werden abgewiesen und hinterlassen nichts", async () => {
  for (const [b, grund] of [
    [flux(700), /ältere Version v700/],
    [flux(800), /läuft bereits/],
    [zip({ "a.txt": "x" }), /kein FLUX-Paket/],
    [zip({ "hems/server/package.json": JSON.stringify({ name: "flux-server", version: "900.0.0" }) }), /ab v746/],
    [Buffer.from("kein zip"), /./],
    [flux(900, { "../boese.txt": "x" }), /./],
  ] as const) {
    await E.spieleEin(datei(b), "v800").catch(() => {});
    const s = await fertig();
    assert.match(s.fehler ?? "", grund);
    assert.equal(s.lauf, null);
    assert.ok(!fs.existsSync(path.join(HEIM, "auftrag.json")));
    assert.ok(!fs.existsSync(path.join(HEIM, "versionen", ".neu")));
  }

  assert.ok(!fs.existsSync(path.join(HEIM, "versionen", "boese.txt")));
});

test("aus dem Netz: Prüfsumme und Versionsnummer müssen stimmen", async () => {
  paket = flux(901);
  summe = "0".repeat(64);
  await U.spieleNeuesteEin("v800");
  assert.match((await fertig()).fehler!, /Prüfsumme/);
  await assert.rejects(U.spieleNeuesteEin("v901"), /neuesten Stand/);
  assert.equal(U.updateStand("v800").verfuegbar, true);
  assert.equal(U.istNeuer("v1000", "v999"), true);
  assert.equal(U.istNeuer(null, "v1"), false);
  U.blendeAus();
  assert.equal(U.updateStand("v800").ausgeblendet, true);
  summe = createHash("sha256").update(paket).digest("hex");
});

test("Ergebnis des Starters wird gemeldet und lässt sich abhaken", () => {
  fs.writeFileSync(
    path.join(HEIM, "ergebnis.json"),
    JSON.stringify({ ok: false, von: "v800", nach: "v900", am: "2026-01-01", grund: "Kein Start." }),
  );
  E.meldeErgebnis();
  E.meldeErgebnis();
  assert.equal(db.getLogs().filter((l) => /v900 hat nicht geklappt/.test(l.msg)).length, 1);
  assert.equal(E.einspielStand().ergebnis!.ok, false);
  E.ergebnisGesehen();
  assert.equal(E.einspielStand().ergebnis, null);
});

test("nachts von selbst: nur in der gewählten Stunde, nur signiert, nie eine gescheiterte Version", async () => {
  const S = (await import("../src/signaturSchluessel.js")).SCHLUESSEL as string[];
  const um = (h: number, m = 20, tag = 1) => new Date(2030, 0, tag, h, m);
  const vorher = [...S];
  let tag = 1;
  assert.equal(await U.pruefeNachts("v800", um(3)), "aus");
  U.setzeNachts(true, 4);
  assert.equal(U.updateStand("v800").nachtsUhr, 4);
  for (const [h, m] of [
    [3, 20],
    [4, 5],
    [5, 20],
  ]) {
    assert.equal(await U.pruefeNachts("v800", um(h, m)), "wartet");
  }

  S.length = 0;
  assert.equal(await U.pruefeNachts("v800", um(4, 20, ++tag)), "ohne Signaturschlüssel");
  S.push(...vorher, "x");
  try {
    version = "v900";
    fs.writeFileSync(
      path.join(HEIM, "ergebnis.json"),
      JSON.stringify({ ok: false, von: "v800", nach: "v900", am: "2026-01-01" }),
    );
    assert.equal(await U.pruefeNachts("v800", um(4, 20, ++tag)), "nichts zu tun");
    E.ergebnisGesehen();
    assert.equal(await U.pruefeNachts("v800", um(4, 20, ++tag)), "nichts zu tun", "auch nach dem Abhaken");
    version = "v903";
    assert.equal(await U.pruefeNachts("v903", um(4, 20, ++tag)), "nichts zu tun");
    const a = await import("../src/auswertung/anomaly.js");
    const alt = a.getAnomalieConfig();
    a.saveAnomalieConfig({
      ...alt,
      detektoren: alt.detektoren.map((d) => (d.id === "urlaub" ? { ...d, enabled: true } : d)),
    });
    assert.equal(await U.pruefeNachts("v800", um(4, 20, ++tag)), "urlaub");
    a.saveAnomalieConfig(alt);
    paket = flux(903);
    summe = createHash("sha256").update(paket).digest("hex");
    assert.equal(await U.pruefeNachts("v800", um(4, 20, ++tag)), "spielt ein");
    assert.match((await fertig()).fehler!, /signiert/);
    assert.equal(await U.pruefeNachts("v800", um(4, 40, tag)), "wartet", "höchstens einmal je Nacht");
  } finally {
    S.splice(0, S.length, ...vorher);
    U.setzeNachts(false);
  }
});

test("ein neueres Paket wird vorbereitet, der Starter bekommt den Auftrag", async () => {
  await E.spieleEin(datei(flux(900)), "v800");
  const s = await fertig();
  assert.equal(s.fehler, null);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(HEIM, "auftrag.json"), "utf8")), { version: "v900" });
  assert.ok(fs.existsSync(path.join(HEIM, "versionen", "v900", "server", "dist", "index.js")));
  await assert.rejects(E.spieleEin(datei(flux(902)), "v800"), /gerade schon/);
});

test("nur die neueste Sicherung bleibt, Fremdes wird nicht angefasst", () => {
  const o = path.join(HEIM, "sicherungen");
  assert.deepEqual(E.raeumeSicherungen(), [], "ohne Ordner nichts zu tun");
  const alt = ["v768_2026-12-26T02-00-00-000Z", "v1000_2026-12-25T02-00-00-000Z", "v9_2026-12-27T01-59-59-999Z"];
  const neu = "v770_2026-12-27T02-00-00-000Z";
  const fremd = ["meine Kopie", "v700", "v771_alt"];
  for (const n of [...alt, neu, ...fremd]) {
    fs.mkdirSync(path.join(o, n), { recursive: true });
    fs.writeFileSync(path.join(o, n, "hems.db"), n);
  }
  assert.deepEqual(E.raeumeSicherungen().sort(), [...alt].sort());
  assert.deepEqual(fs.readdirSync(o).sort(), [neu, ...fremd].sort());
  assert.equal(fs.readFileSync(path.join(o, neu, "hems.db"), "utf8"), neu);
  assert.deepEqual(E.raeumeSicherungen(), []);
});
