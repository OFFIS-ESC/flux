// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Saugroboter mit Valetudo: Karte, Steuern, Zonen, und das Zusammenspiel mit einem Roboter über die Cloud eines
// Herstellers.
import "./hilfen.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import * as db from "../src/db.js";
import { DEMO_RAEUME, SaugerCloud } from "../src/demo/demoSauger.js";
import { ValetudoRobo } from "../src/demo/demoValetudo.js";
import { aendereConfig } from "../src/sauger/auftraege.js";
import { proben, suche, vorschlag } from "../src/gemeinsam/sauger/lage.js";
import {
  alleSauger,
  befehl,
  karteVon,
  passeAn,
  pollSauger,
  reinige,
  rohKarte,
  setSaugerQuellen,
  speichereZonen,
  speichereZuordnung,
} from "../src/sauger/sauger.js";
import { Valetudo, eckenVon, liesValetudoKarte, rechteckAus, valetudoBasis } from "../src/sauger/valetudo.js";

const cloud = new SaugerCloud();
const lage = { dreh: 178, x: 9.4, y: 7.7, mass: 1 };
const v = new ValetudoRobo("192.168.1.60", "og1", lage);
const nurSaugen = new ValetudoRobo("192.168.1.61", "og1", lage, { wischt: false, mal: 1 });

globalThis.fetch = (async (u: any, o: any) =>
  v.antworte(String(u), o) ??
  nurSaugen.antworte(String(u), o) ??
  cloud.antworte(String(u), o) ??
  new Response("<html>", { status: 200 })) as typeof fetch;

const q = (id: string, mehr: object) =>
  ({ id, label: id, role: "sauger", enabled: true, intervalSec: 15, url: "", ...mehr }) as any;

const mova = q("unten", {
  saugerMarke: "mova",
  saugerRegion: "eu",
  saugerNutzer: "a@b.de",
  saugerPasswort: "x",
  saugerDid: "demo-eg",
});

const val = q("oben", { saugerMarke: "valetudo", valetudoHost: "192.168.1.60" });
const alt = q("alt", { saugerMarke: "valetudo", valetudoHost: "http://192.168.1.61/" });
let quellen = [mova, val];
setSaugerQuellen(() => quellen);

db.setSettingRaw(
  "anlage",
  JSON.stringify({
    version: 1,
    bestaetigt: true,
    gebaeude: {},
    verworfen: [],
    teile: DEMO_RAEUME.map((r) => ({
      id: r.id,
      art: "raum",
      name: r.name,
      status: "betrieb",
      werte: { geschoss: r.geschoss },
      ziele: [],
    })),
    plan: {
      nord: 0,
      stockwerke: ["eg", "og1"].map((g) => ({
        geschoss: g,
        raeume: DEMO_RAEUME.filter((r) => r.geschoss === g).map((r) => ({ raum: r.id, punkte: r.punkte })),
      })),
    },
  }),
);

const plan = DEMO_RAEUME.filter((r) => r.geschoss === "og1").map((r) => ({ raum: r.id, punkte: r.punkte }));
const stand = (id: string) => alleSauger().find((s) => s.id === id)!;

test("Adresse, wie man sie eingibt", () => {
  assert.deepEqual(
    ["192.168.1.60", " http://robo.local/ ", "robo:8080", "https://r/x", "", "ftp://x", "a b"].map(valetudoBasis),
    ["http://192.168.1.60", "http://robo.local", "http://robo:8080", "https://r", "", "", ""],
  );
});

test("Zonen: Viereck in Rechteck mit Drehung und zurück", () => {
  for (const r of [
    [0, 0, 1000, 500],
    [-300, 200, 400, 2200, 30],
    [0, 0, 800, 300, 120],
  ]) {
    const z = rechteckAus(eckenVon(r));
    eckenVon(z).forEach((e) =>
      assert.ok(
        eckenVon(r).some((x) => Math.hypot(x[0] - e[0], x[1] - e[1]) < 3),
        `${r} ${z}`,
      ),
    );
  }

  assert.deepEqual(
    rechteckAus([
      [0, 0],
      [0, 500],
      [1000, 500],
      [1000, 0],
    ]),
    [0, 0, 1000, 500],
  );
});

test("Karte: Räume, Zonen und Lage passen ohne Zutun auf den Grundriss", async () => {
  await Promise.all(quellen.map((x) => pollSauger(x, true)));
  const k = rohKarte("oben")!;
  assert.equal(k.abschnitte.length, 5);
  assert.deepEqual(
    k.abschnitte.slice(0, 2).map((a) => a.name),
    ["Living Room", "Raum 2"],
  );
  assert.ok(Math.abs(k.abschnitte[0].m2 - 20.2) < 0.6, `${k.abschnitte[0].m2}`);
  assert.deepEqual([k.zonen.sperr.length, k.zonen.keinWisch.length], [1, 1]);
  const l = proben(k);
  const s = suche(l, plan)!;
  assert.ok(s.guete > 0.9, `${s.guete}`);
  assert.ok(Math.abs(s.passung.dreh - 178) < 2);
  const r = vorschlag(s.passung, l, plan);
  v.raeume.forEach((x, i) => assert.deepEqual(r[i + 1], [x.id]));
  assert.ok(speichereZuordnung("oben", { geschoss: "og1", passung: s.passung, raeume: r }));
  const s0 = stand("oben");
  assert.deepEqual(
    [s0.modell, s0.lage, s0.akku, s0.kann.arten, s0.kann.mal, s0.kann.teppiche, s0.gesamt],
    [
      "Roborock S7",
      "bereit",
      100,
      ["saugen", "wischen", "beides"],
      2,
      false,
      { m2: 8120, minuten: 7017, fahrten: 206 },
    ],
  );

  assert.deepEqual(s0.verschleiss, { buerste: 40, seitenbuerste: 25, filter: 70, sensor: 17 });
  assert.throws(
    () =>
      liesValetudoKarte({
        size: { x: 100, y: 100 },
        pixelSize: 5,
        layers: [{ type: "floor", compressedPixels: [1, 1, 5] }],
      }),
    /noch nicht in Räume/,
  );
});

test("Ein Auftrag, zwei Hersteller: Jeder Roboter bekommt seine Räume in seiner Sprache", async () => {
  const g = cloud.geraete[0];
  speichereZuordnung("unten", {
    geschoss: "eg",
    passung: g.lage,
    raeume: Object.fromEntries(g.raeume.map((r, i) => [i + 1, [r.id]])),
  });

  const r = await reinige(
    { raeume: ["r_kueche", "r_bad", "r_kind1"], art: "nacheinander", saug: 3, wasser: 1, mal: 3 },
    "Alles",
  );
  assert.deepEqual(
    r.map((x) => [x.ok, x.text]),
    [
      [true, "ist gestartet"],
      [true, "ist gestartet"],
    ],
  );

  assert.deepEqual(
    v.befehle.map((b) => [b.pfad.split("/").slice(1).join("/"), b.body]),
    [
      ["OperationModeControlCapability/preset", { name: "vacuum_and_mop" }],
      ["FanSpeedControlCapability/preset", { name: "max" }],
      ["WaterUsageControlCapability/preset", { name: "low" }],
      ["MapSegmentationCapability", { action: "start_segment_action", segment_ids: ["2", "4"], iterations: 2 }],
    ],
  );

  assert.ok(cloud.befehle.some((b) => b.did === "demo-eg" && b.method === "action"));
  v.seit -= 10 * 60_000;
  karteVon("oben");
  await pollSauger(val, true);
  const s = stand("oben");
  assert.deepEqual(
    [s.lage, s.art, s.auftrag, s.raeume, s.m2, s.minuten],
    ["reinigt", "beides", "Alles", ["r_bad", "r_kind1"], 11, 10],
  );
  const k = karteVon("oben")!;
  assert.ok(k.weg[0].length > 2);
  assert.ok(k.roboter);
});

test("Pause, Warteschlange, Ende: Die Fahrt steht in der gemeinsamen Statistik", async () => {
  assert.ok((await befehl("oben", "pause")).ok);
  assert.equal(stand("oben").lage, "pausiert");
  assert.ok((await befehl("oben", "start")).ok);
  assert.equal(stand("oben").lage, "reinigt");
  assert.match(
    (await reinige({ raeume: ["r_bad"], art: "wischen", saug: 1, wasser: 2, mal: 1 }, "Bad", true))[0].text,
    /sobald/,
  );
  v.befehle = [];
  v.seit -= 500 * 60_000;
  await pollSauger(val, true);
  const f = db.getReinigungen("2000", "9999", "oben");
  assert.equal(f.length, 1);
  assert.deepEqual([f[0].art, f[0].auftrag, f[0].raeume, f[0].fertig], ["beides", "Alles", ["r_bad", "r_kind1"], null]);
  assert.ok(f[0].m2 > 50);
  assert.equal(v.befehle.at(-1)!.body.segment_ids[0], "4");
  assert.equal(v.stufen.operation_mode, "mop");
  await pollSauger(val, true);
  assert.equal(stand("oben").auftrag, "Bad");
  v.befehle = [];
  assert.ok((await befehl("oben", "basis")).ok);
  assert.deepEqual(
    v.befehle.map((b) => b.body.action),
    ["stop", "home"],
  );
  assert.equal(stand("oben").lage, "bereit");
  // Lädt er mitten in der Arbeit nach, ist die Fahrt nicht zu Ende.
  Object.assign(v, { status: "docked", flag: "resumable", laedt: true, akku: 30 });
  await pollSauger(val, true);
  assert.deepEqual([stand("oben").lage, stand("oben").text], ["reinigt", "Lädt nach, danach geht es weiter"]);
  Object.assign(v, { flag: "none", akku: 100, laedt: false });
  await pollSauger(val, true);
  assert.equal(stand("oben").lage, "bereit");
});

test("Sperrzonen und Zähler", async () => {
  const z = karteVon("oben")!.zonen;
  const vorher = structuredClone(v.zonen.restrictedZones);
  const r = await speichereZonen("oben", { ...z, linien: [[0, 0, 1000, 0]] });
  assert.ok(r.ok, r.text);
  assert.equal(v.zonen.virtualWalls[0].points.pB.x - v.zonen.virtualWalls[0].points.pA.x, 100);
  const ecken = (x: any) =>
    Object.values(x.points)
      .map((p: any) => `${p.x},${p.y}`)
      .sort();
  v.zonen.restrictedZones.forEach((x, i) => {
    assert.equal(x.type, vorher[i].type);
    ecken(x).forEach((e, n) => {
      const [a, b] = e.split(",").map(Number);
      const [c, d] = ecken(vorher[i])[n].split(",").map(Number);
      assert.ok(Math.abs(a - c) <= 3 && Math.abs(b - d) <= 3, `${e} ${c},${d}`);
    });
  });

  assert.ok((await befehl("oben", "filter")).ok);
  assert.equal(stand("oben").verschleiss.filter, 100);
  assert.match((await befehl("oben", "absaugen")).text, /kann den Staubbehälter/);
});

test("Ein Roboter ohne Wischen: FLUX sagt es, und der andere übernimmt", async () => {
  const k = { arten: ["saugen" as const], mal: 1, zonen: true, teppiche: false, app: "" };
  const a = { raeume: [], art: "beides" as const, saug: 1, wasser: 1, mal: 3 };
  assert.deepEqual([passeAn(a, k).a.art, passeAn(a, k).a.mal], ["saugen", 1]);
  assert.throws(() => passeAn({ ...a, art: "wischen" }, k), /nicht wischen/);
  assert.equal(passeAn({ ...a, art: "nacheinander" }, { ...k, arten: ["saugen", "beides"] }).a.art, "beides");
  quellen = [alt, val];
  await pollSauger(alt, true);
  assert.deepEqual(stand("alt").kann.arten, ["saugen"]);
  speichereZuordnung("alt", {
    geschoss: "og1",
    passung: lage,
    raeume: Object.fromEntries(nurSaugen.raeume.map((r, i) => [i + 1, [r.id]])),
  });

  v.befehle = [];
  const r = await reinige({ raeume: ["r_bad"], art: "wischen", saug: 1, wasser: 2, mal: 1 });
  assert.deepEqual(
    r.map((x) => [x.ok, x.roboter]),
    [[true, "oben"]],
  );
  assert.equal(nurSaugen.befehle.length, 0);
  await befehl("oben", "basis");
  quellen = [alt];
  const nur = await reinige({ raeume: ["r_bad"], art: "beides", saug: 1, wasser: 2, mal: 2 });
  assert.match(nur[0].text, /saugt aber nur/);
  assert.equal(nurSaugen.befehle.at(-1)!.body.iterations, 1);
  quellen = [mova, val];
});

test("Störungen in verständlichen Worten", async () => {
  Object.assign(v, { status: "error", fehler: "Main brush jammed" });
  await pollSauger(val, true);
  assert.match(stand("oben").fehler!, /Main brush jammed/);
  v.status = "docked";
  v.zugang = "u:p";
  await assert.rejects(pollSauger(val, true), /verlangt eine Anmeldung/);
  await pollSauger({ ...val, valetudoNutzer: "u", valetudoPasswort: "p" }, true);
  v.zugang = null;
  v.aus = true;
  await assert.rejects(pollSauger(val, true), (e: Error) => !/ECONN|fetch failed/.test(e.message));
  assert.equal(stand("oben").lage, "offline");
  v.aus = false;
  await assert.rejects(new Valetudo(q("x", { valetudoHost: "192.168.1.99" })).lies(), /kein Valetudo/);
  await assert.rejects(new Valetudo(q("x", {})).lies(), /Adresse des Roboters fehlt/);
  aendereConfig({ karten: {} });
});
