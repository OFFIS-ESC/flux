// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Eigene Kacheln je Nutzer: Jeder sieht und ändert seine, die Vorlage und fremde Kacheln schützt FLUX.
import "./hilfen.js";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";

const { authOeffentlich, authVerwaltung, nutzer, passwortHash, zugriffsschutz } = await import("../src/nutzer/auth.js");
const { router } = await import("../src/routen/oberflaeche.js");
const K = await import("../src/nutzer/kacheln.js");
const db = await import("../src/db.js");

const app = express();
app.use(authOeffentlich(), zugriffsschutz, express.json(), authVerwaltung(), router);

let basis = "",
  server: ReturnType<typeof app.listen>;

before(
  () =>
    new Promise<void>((ok) => {
      server = app.listen(0, "127.0.0.1", () => {
        basis = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        ok();
      });
    }),
);

after(() => {
  server.closeAllConnections();
  server.close();
  db.schliesse();
});

type C = Record<string, string>;
const P = "langes-passwort";

const ruf = async (pfad: string, kopf: C = {}, body?: unknown, m = body ? "POST" : "GET") => {
  const r = await fetch(`${basis}/api/${pfad}`, {
    method: m,
    headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...kopf },
    body: body ? JSON.stringify(body) : undefined,
  });

  return {
    s: r.status,
    j: (await r.json().catch(() => ({}))) as any,
    c: { Cookie: (r.headers.get("set-cookie") ?? "").split(";")[0] },
  };
};

const rein = async (name: string | undefined, passwort: string) =>
  (await ruf("auth/anmelden", {}, { name, passwort })).c;

const sieht = async (k: C, f = "") => (await ruf(`overviewtiles${f}`, k)).j.tiles.map((t: any) => t.id) as string[];
const id = (n: string) => nutzer().find((x) => x.name === n)!.id;
const kachel = (...ids: string[]) => ({ tiles: ids.map((x) => ({ id: x, typ: "urlaub" })) });
let chef: C, anna: C, opa: C;

test("Ein Nutzer allein: Seine Kacheln bleiben, wo sie schon immer lagen", async () => {
  db.setSettingRaw("overviewTiles", JSON.stringify(kachel("alt").tiles));
  assert.deepEqual(await sieht({}), ["alt"]); // ohne Zugriffsschutz
  db.setSettingRaw("zugriffPasswort", await passwortHash(P));
  chef = await rein(undefined, P);
  await ruf("overviewtiles", chef, kachel("alt", "neu"));
  const j = (await ruf("overviewtiles", chef)).j;
  assert.deepEqual([j.persoenlich, j.eigene, j.personen], [false, false, []]);
  assert.equal(JSON.parse(db.getSettingRaw("overviewTiles")!).length, 2);
});

test("Neue Nutzer beginnen mit der Vorlage und haben nach der ersten Änderung eigene", async () => {
  await ruf("auth/nutzer", chef, { name: "Anna", stufe: "bedienen", extras: [], passwort: P });
  await ruf("auth/nutzer", chef, { name: "Opa", stufe: "ansehen", extras: [], passwort: P });
  anna = await rein("Anna", P);
  opa = await rein("Opa", P);
  await ruf("tilefolders", chef, {
    fuer: "vorlage",
    bereich: "rules",
    folders: [{ id: "f1", name: "Licht", tiles: ["neu"] }],
  });

  assert.deepEqual(await sieht(opa), ["alt", "neu"]);
  assert.equal((await ruf("overviewtiles", opa, kachel("neu", "opa"))).s, 200); // auch wer nur ansehen darf
  assert.deepEqual(
    [await sieht(opa), await sieht(anna), await sieht(chef)],
    [
      ["neu", "opa"],
      ["alt", "neu"],
      ["alt", "neu"],
    ],
  );

  assert.equal((await ruf("tilefolders", opa)).j.folders.rules[0].name, "Licht");
  await ruf("tilefolders", opa, { bereich: "rules", folders: [] });
  await ruf("tileorder", opa, { bereich: "rules", ids: ["opa", "neu"] });
  assert.equal((await ruf("tilefolders", anna)).j.folders.rules.length, 1);
  assert.deepEqual((await ruf("tileorder", anna)).j.order, {});
  assert.deepEqual((await ruf("tileorder", opa)).j.order.rules, ["opa", "neu"]);
  await ruf("overviewtiles", chef, kachel("chef"));
  assert.deepEqual(
    [await sieht(chef), await sieht(anna), await sieht(chef, "?fuer=vorlage")],
    [["chef"], ["alt", "neu"], ["alt", "neu"]],
  );
});

test("Fremde Kacheln und die Vorlage ändern nur Verwalter", async () => {
  for (const fuer of ["vorlage", id("Anna"), "gibtsnicht"]) {
    assert.equal((await ruf(`overviewtiles?fuer=${fuer}`, opa)).s, 403);
    assert.equal((await ruf("overviewtiles", opa, { ...kachel("x"), fuer })).s, 403);
    assert.equal((await ruf("kacheln/zuruecksetzen", opa, { fuer })).s, 403);
  }

  assert.equal((await ruf("kacheln/uebernehmen", opa, { von: id("Anna") })).s, 403);
  assert.equal((await ruf("overviewtiles?fuer=gibtsnicht", chef)).s, 404);
  assert.deepEqual((await ruf("overviewtiles", opa)).j.personen, []);
  assert.equal((await ruf("menu", opa, { config: [] })).s, 403);
  const p = (await ruf("overviewtiles", chef)).j.personen;
  assert.deepEqual(
    p.map((x: any) => [x.name, x.eigene]),
    [
      ["Vorlage für alle", true],
      ["Anna", false],
      ["Opa", true],
    ],
  );

  assert.equal((await ruf("overviewtiles", chef, { ...kachel("fuer-anna"), fuer: id("Anna") })).s, 200);
  assert.deepEqual([await sieht(anna), await sieht(chef)], [["fuer-anna"], ["chef"]]);
});

test("Übernehmen, zurücksetzen und löschen", async () => {
  assert.equal((await ruf("kacheln/uebernehmen", chef, { fuer: "vorlage", von: "ich" })).s, 200);
  assert.deepEqual(await sieht(chef, "?fuer=vorlage"), ["chef"]);
  await ruf("overviewtiles", chef, kachel("chef", "danach"));
  assert.deepEqual(await sieht(chef, "?fuer=vorlage"), ["chef"]);
  assert.equal((await ruf("kacheln/zuruecksetzen", opa, {})).s, 200);
  assert.deepEqual(await sieht(opa), ["chef"]);
  assert.equal((await ruf("kacheln/zuruecksetzen", chef, { fuer: "vorlage" })).s, 400);
  assert.equal((await ruf("kacheln/uebernehmen", chef, { fuer: id("Opa"), von: id("Opa") })).s, 400);
  await ruf("auth/nutzer", chef, { name: "Kind", stufe: "bedienen", passwort: P, kachelnWie: id("Anna") });
  assert.deepEqual(await sieht(await rein("Kind", P)), ["fuer-anna"]);
  const u = (await ruf("auth/uebersicht", chef)).j.nutzer.find((n: any) => n.name === "Anna");
  assert.deepEqual([u.kacheln, u.geraete, typeof u.zuletzt], [true, 1, "string"]);
  const wer = id("Kind");
  await ruf(`auth/nutzer/${wer}`, chef, undefined, "DELETE");
  assert.ok(!db.getSettingRaw("kachelnPersonen")!.includes(wer));
});

test("Offene Menügruppen gelten je Person", async () => {
  await ruf("menu/expanded", opa, { expanded: ["strom"] });
  await ruf("menu/expanded", anna, { expanded: [] });
  assert.deepEqual(
    [
      (await ruf("menu/expanded", opa)).j.expanded,
      (await ruf("menu/expanded", anna)).j.expanded,
      (await ruf("menu/expanded", chef)).j.gesetzt,
    ],
    [["strom"], [], false],
  );
});

test("Links mit Programmcode nimmt FLUX nicht an", async () => {
  const l = [
    "javascript:alert(1)",
    " java\nscript:alert(1)",
    "data:text/html,x",
    "https://example.org/?q=javascript:",
    "homeassistant://x",
  ].map((linkUrl, i) => ({ id: `l${i}`, typ: "link", linkUrl, fremd: 1 }));

  const t = (await ruf("overviewtiles", opa, { tiles: l })).j.tiles;
  assert.deepEqual(
    t.map((x: any) => x.linkUrl ?? null),
    [null, null, null, "https://example.org/?q=javascript:", "homeassistant://x"],
  );
  assert.ok(!("fremd" in t[0]));
});

test("Sicherung: Eigene Kacheln reisen nach Namen mit, Umbauten treffen alle", () => {
  const d = K.exportiere();
  assert.deepEqual(Object.keys(d).sort(), ["Anna", "Opa", "Verwalter"]);
  K.vergissPerson(id("Anna"));
  K.importiere({ ...d, Fremder: d.Anna });
  assert.deepEqual(
    K.ablage(id("Anna")).tiles.map((t) => t.id),
    ["fuer-anna"],
  );
  K.importiere(null);
  K.importiere({ Anna: 5 });
  K.aendereUeberall((t) => t.filter((x) => x.id !== "fuer-anna"));
  assert.deepEqual(K.ablage(id("Anna")).tiles, []);
});
