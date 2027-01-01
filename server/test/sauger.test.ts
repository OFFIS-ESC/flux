// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Saugroboter: Protokoll, Karte, Einpassen in den Grundriss, Start über mehrere Geräte, Wochenplan und Aufzeichnung.
import "./hilfen.js";
import assert from "node:assert/strict";
import { createCipheriv, createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { deflateSync, inflateSync } from "node:zlib";
import * as db from "../src/db.js";
import { DEMO_RAEUME, SaugerCloud, packe } from "../src/demoSauger.js";
import { aendereConfig, faellig, ladeConfig, naechster, type Termin } from "../src/sauger/auftraege.js";
import { liesKarte, liesLauf, packeAus, umrisse } from "../src/sauger/karte.js";
import { proben, stelle, suche, vorschlag, zumPlan, zumRoboter } from "../src/sauger/lage.js";
import { artVon, fehlerText, lageVon, rohVon } from "../src/sauger/protokoll.js";
import {
  alleSauger,
  befehl,
  karteVon,
  pollSauger,
  pruefePlan,
  reinige,
  setSaugerQuellen,
  speichereZonen,
  speichereZuordnung,
} from "../src/sauger/sauger.js";

const cloud = new SaugerCloud();
let netz = 0;

globalThis.fetch = (async (u: any, o: any) => {
  netz++;
  return cloud.antworte(String(u), o) ?? new Response("", { status: 404 });
}) as typeof fetch;

const quelle = (id: string, did: string, mehr = {}) =>
  ({
    id,
    label: id === "eg" ? "Unten" : "Oben",
    role: "sauger",
    enabled: true,
    intervalSec: 15,
    url: "",
    saugerMarke: "mova",
    saugerRegion: "eu",
    saugerNutzer: "a@b.de",
    saugerPasswort: "geheim",
    saugerDid: did,
    ...mehr,
  }) as any;

const quellen = [quelle("eg", "demo-eg"), quelle("og", "demo-og")];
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

const plan = (g: string) => DEMO_RAEUME.filter((r) => r.geschoss === g).map((r) => ({ raum: r.id, punkte: r.punkte }));
const befehleAn = (did: string) => cloud.befehle.filter((b) => b.did === did && b.method !== "get_properties");

test("Betriebsart: Roboter mit anhebbaren Wischpads vertauschen Saugen und Saugen mit Wischen", () => {
  for (const hebt of [true, false]) {
    for (const a of ["saugen", "wischen", "beides", "nacheinander"] as const) {
      const roh = rohVon(a, hebt, 5122);
      assert.equal(artVon(roh, hebt), a);
      assert.equal(roh >> 2, 5122 >> 2);
    }
  }

  assert.equal(rohVon("saugen", true) & 3, 2);
  assert.equal(rohVon("saugen", false) & 3, 0);
});

test("Zustand und Fehler in Worten", () => {
  assert.equal(lageVon({ aufgabe: 3, zustand: 9 }), "reinigt");
  assert.equal(lageVon({ aufgabe: 8, zustand: 3 }), "pausiert");
  assert.equal(lageVon({ aufgabe: 0, zustand: 8 }), "station");
  assert.equal(lageVon({ aufgabe: 0, zustand: 13, fehler: 68 }), "bereit");
  assert.equal(lageVon({ aufgabe: 0, zustand: 4, fehler: 12 }), "fehler");
  assert.equal(fehlerText(0), null);
  assert.match(fehlerText(12)!.text, /Hauptbürste/);
  assert.match(fehlerText(999)!.text, /999/);
});

test("Karte: Räume, Flächen, Zonen, auch verschlüsselt", () => {
  const roh = packe(cloud.geraete[0]);
  const k = liesKarte(roh);
  assert.equal(k.abschnitte.length, 6);
  assert.ok(Math.abs(k.abschnitte[0].m2 - 29.1) < 0.5);
  assert.equal(k.zonen.teppiche.length, 1);
  assert.equal(k.zonen.sperr.length, 1);
  assert.equal(k.abschnitte[0].umrisse.length, 1);
  assert.equal(k.abschnitte[0].umrisse[0].length, 4);
  const aes = createCipheriv(
    "aes-256-cbc",
    createHash("sha256").update("schluessel").digest("hex").slice(0, 32),
    "NRwnBj5FsNPgBNbT",
  );

  const klar = deflateSync(packeAus(roh));
  aes.setAutoPadding(false);
  const voll = Buffer.concat([klar, Buffer.alloc((16 - (klar.length % 16)) % 16)]);
  const zu = Buffer.concat([aes.update(voll), aes.final()]).toString("base64");
  assert.deepEqual(liesKarte(`${zu},schluessel`).abschnitte, k.abschnitte);
  assert.throws(() => liesKarte(zu), /Kartenformat/);
  assert.ok(inflateSync(klar).length);
  const ring = umrisse((x, y) => x < 10 && y < 10 && !(x > 3 && x < 7 && y > 3 && y < 7), 12, 12);
  assert.equal(ring.length, 2);
});

test("Karte: Weg und Ort während der Fahrt", () => {
  const l = liesLauf(packe(cloud.geraete[0], { tr: "S0,0L100,0L0,50S500,500L10,10", robot: [300, 400] }));
  assert.deepEqual(l.weg, [
    [
      [0, 0],
      [100, 0],
      [100, 50],
    ],
    [
      [500, 500],
      [510, 510],
    ],
  ]);

  assert.deepEqual(l.roboter!.slice(0, 2), [300, 400]);
  assert.equal(l.gespeichert, null);
});

test("Einpassen: Hin und zurück, Drehen um die Mitte", () => {
  const p = { dreh: 37, x: 2, y: 3, mass: 1.04 };
  const q = zumRoboter(p, zumPlan(p, [1234, -567]));
  assert.deepEqual(q, [1234, -567]);
  const a = zumPlan(p, [800, 900]);
  const b = zumPlan(stelle(p, { dreh: 200 }, [800, 900]), [800, 900]);
  assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9);
});

test("Einpassen: FLUX findet Lage, Geschoss und Räume von selbst", () => {
  for (const [g, dreh, geschoss] of [
    [cloud.geraete[0], 90, "eg"],
    [cloud.geraete[1], 178, "og1"],
  ] as const) {
    const l = proben(liesKarte(packe(g)));
    const s = suche(l, plan(geschoss))!;
    const falsch = suche(l, plan(geschoss === "eg" ? "og1" : "eg"))!;
    assert.ok(s.guete > 0.9, `Güte ${s.guete}`);
    assert.ok(s.guete > falsch.guete + 0.05);
    assert.ok(Math.abs(s.passung.dreh - dreh) < 2, `Drehung ${s.passung.dreh}`);
    const v = vorschlag(s.passung, l, plan(geschoss));
    g.raeume.forEach((r, i) => assert.deepEqual(v[i + 1], [r.id]));
  }
});

test("Zwei Roboter: Ohne bestätigte Zuordnung fährt keiner, danach teilt FLUX den Auftrag auf", async () => {
  await Promise.all(quellen.map((q) => pollSauger(q, true)));
  assert.deepEqual(
    alleSauger().map((s) => [s.lage, s.karte?.passt]),
    [
      ["bereit", false],
      ["bereit", false],
    ],
  );

  const a = { raeume: ["r_kueche", "r_bad"], art: "saugen" as const, saug: 2, wasser: 2, mal: 1 };
  const ohne = await reinige(a);
  assert.equal(ohne.length, 1);
  assert.match(ohne[0].text, /Kein Roboter erreicht „Küche“, „Bad“/);
  assert.equal(befehleAn("demo-eg").length, 0);
  for (const [id, g, geschoss] of [
    ["eg", cloud.geraete[0], "eg"],
    ["og", cloud.geraete[1], "og1"],
  ] as const) {
    assert.ok(
      speichereZuordnung(id, {
        geschoss,
        passung: g.lage,
        raeume: Object.fromEntries(g.raeume.map((r, i) => [i + 1, [r.id]])),
      }),
    );
  }

  const r = await reinige(a, "Küche und Bad");
  assert.deepEqual(
    r.map((x) => x.ok),
    [true, true],
  );
  const eg = befehleAn("demo-eg");
  assert.ok(eg.some((b) => b.method === "set_properties" && b.params[0].piid === 50)); // CleanGenius aus
  const start = eg.find((b) => b.method === "action")!.params;
  assert.deepEqual([start.siid, start.aiid], [4, 1]);
  assert.deepEqual(JSON.parse(start.in[1].value), { selects: [[2, 1, 2, 2, 1]] });
  assert.deepEqual(
    JSON.parse(befehleAn("demo-og").find((b) => b.method === "action")!.params.in[1].value).selects[0][0],
    4,
  );
  await Promise.all(quellen.map((q) => pollSauger(q, true)));
  const s = alleSauger()[0];
  assert.equal(s.lage, "reinigt");
  assert.equal(s.art, "saugen");
  assert.equal(s.auftrag, "Küche und Bad");
  assert.deepEqual(s.raeume, ["r_kueche"]);
});

test("Beschäftigter Roboter: sofort lehnt ab, mit Warten fährt er danach", async () => {
  const a = { raeume: ["r_wc"], art: "wischen" as const, saug: 1, wasser: 3, mal: 1 };
  assert.match((await reinige(a))[0].text, /arbeitet gerade/);
  const w = await reinige(a, "WC", true);
  assert.ok(w[0].ok);
  assert.deepEqual(alleSauger()[0].wartet, ["WC"]);
  const g = cloud.geraete[0];
  g.seit -= 60 * 60_000;
  await pollSauger(quellen[0], true); // fertig, dann startet der nächste
  const l = db.getReinigungen("2000", "9999", "eg");
  assert.equal(l.length, 1);
  assert.equal(l[0].art, "saugen");
  assert.equal(l[0].auftrag, "Küche und Bad");
  assert.equal(g.aufgabe, 3);
  assert.deepEqual(g.selects, [[5, 1, 1, 3, 1]]);
  assert.equal(g.modus & 3, 1);
  await pollSauger(quellen[0], true);
  assert.deepEqual(alleSauger()[0].wartet, []);
  assert.equal(alleSauger()[0].auftrag, "WC");
});

test("Steuern, Karte beim Zusehen und Zonen ändern", async () => {
  assert.ok((await befehl("eg", "pause")).ok);
  assert.equal(alleSauger()[0].lage, "pausiert");
  assert.ok((await befehl("eg", "start")).ok);
  karteVon("eg");
  await pollSauger(quellen[0], true);
  assert.ok(karteVon("eg")!.weg.length);
  assert.equal((await speichereZonen("eg", karteVon("eg")!.zonen)).ok, false);
  await befehl("eg", "stopp");
  assert.equal(alleSauger()[0].lage, "bereit");
  assert.equal((await befehl("eg", "start")).ok, false);
  assert.equal((await befehl("eg", "formatieren")).ok, false);
  const z = karteVon("eg")!.zonen;
  const r = await speichereZonen("eg", {
    ...z,
    linien: [[0, 0, 1000, 0]],
    teppiche: [...z.teppiche, [0, 0, 500, 500]],
  });

  assert.ok(r.ok, r.text);
  assert.deepEqual(cloud.geraete[0].zonen.line, [[0, 0, 1000, 0]]);
  assert.deepEqual(
    cloud.geraete[0].zonen.addcpt.map((t) => t[4]),
    [1, 2],
  );
  assert.equal(cloud.geraete[0].zonen.rect.length, 1);
});

test("Wochenplan: pünktlich, höchstens einmal, mit Ausfall eines Tages", async () => {
  const t: Termin = { id: "t", tag: 1, zeit: "09:30", auftrag: "a", an: true };
  const mo = (h: number, m: number) => new Date(2027, 0, 4, h, m); // ein Montag
  assert.equal(faellig(t, undefined, mo(9, 29)), false);
  assert.equal(faellig(t, undefined, mo(9, 30)), true);
  assert.equal(faellig(t, undefined, mo(9, 50)), false);
  assert.equal(faellig(t, "2027-01-04", mo(9, 31)), false);
  assert.equal(faellig({ ...t, aus: "2027-01-04" }, undefined, mo(9, 31)), false);
  assert.equal(naechster(t, mo(10, 0))!.getDate(), 11);
  assert.equal(naechster({ ...t, aus: "2027-01-04" }, mo(8, 0))!.getDate(), 11);
  assert.equal(naechster({ ...t, an: false }), null);
  aendereConfig({
    auftraege: [{ id: "a", name: "Flur", raeume: ["r_flur_eg"], art: "beides", saug: 1, wasser: 2, mal: 1 }],
    plan: [t, { ...t, id: "x", auftrag: "fehlt" }],
  });
  assert.equal(ladeConfig().plan.length, 1);
  cloud.befehle = [];
  await pruefePlan(mo(9, 31));
  await pruefePlan(mo(9, 32));
  assert.equal(
    befehleAn("demo-eg").filter((b) => b.method === "action" && b.params.siid === 4 && b.params.aiid === 1).length,
    1,
  );
});

test("Verlauf des Herstellers ergänzt Fahrten, ohne sie doppelt zu zählen", async () => {
  const alt = Math.floor(new Date(2026, 11, 20, 10).getTime() / 1000);
  const q = quelle("neu", "demo-og");
  cloud.verlauf = [
    {
      did: "demo-og",
      value: JSON.stringify([
        { piid: 1, value: 2 },
        { piid: 2, value: 41 },
        { piid: 3, value: 38 },
        { piid: 8, value: alt },
        { piid: 13, value: 1 },
      ]),
    },
  ];

  quellen.push(q);
  cloud.geraete[1].aufgabe = 0;
  await pollSauger(q, true);
  const l = db.getReinigungen("2026-12-01", "2026-12-31", "neu");
  assert.equal(l.length, 1);
  assert.deepEqual([l[0].m2, l[0].minuten, l[0].fertig, l[0].art], [38, 41, true, null]);
  quellen.pop();
});

test("Falsches Passwort: klare Meldung, danach ruht der Zugang", async () => {
  cloud.passwort = "anders";
  const q = quelle("falsch", "demo-eg", { saugerPasswort: "nein" });
  await assert.rejects(pollSauger(q, true), /Anmeldung abgelehnt/);
  const n = netz;
  await assert.rejects(pollSauger(q, true), /Anmeldung abgelehnt/);
  assert.equal(netz, n);
  cloud.passwort = null;
  cloud.offline.add("demo-eg");
  await assert.rejects(pollSauger(quellen[0], true), /offline/);
  assert.equal(alleSauger()[0].lage, "offline");
  cloud.offline.clear();
});

test("Die Datei zum Einpassen ist in Server und Oberfläche gleich", () => {
  const d = (p: string) => readFileSync(new URL(`../../${p}/src/sauger/lage.ts`, import.meta.url), "utf8");
  assert.equal(d("server"), d("web"));
});

test("Regel startet einen Auftrag, zum Beispiel nach einem Taster", async () => {
  const { manualTrigger } = await import("../src/rules.js");
  aendereConfig({
    auftraege: [{ id: "bad", name: "Bad", raeume: ["r_bad"], art: "wischen", saug: 1, wasser: 2, mal: 1 }],
  });
  cloud.geraete[1].aufgabe = 0;
  cloud.befehle = [];
  const leer = { logic: "and" as const, conditions: [] };
  db.saveRules([
    {
      id: "taster",
      name: "Taster",
      enabled: true,
      onWhen: leer,
      offWhen: leer,
      onActions: [{ type: "sauger", saugerAktion: "start", saugerAuftrag: "bad" }],
      offActions: [],
      notifyOnActivate: false,
    },
  ] as any);

  await pollSauger(quellen[1], true);
  await manualTrigger("taster", true);
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(befehleAn("demo-og").some((b) => b.method === "action" && b.params.siid === 4 && b.params.aiid === 1));
});
