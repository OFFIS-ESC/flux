// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Gesamtansicht: welche Kacheln links und welche rechts von den Stromflüssen stehen, und dass die Seite gespeichert
// wird.
import "./hilfen.js";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, test } from "node:test";
import express from "express";

const db = await import("../src/db.js");
const { router } = await import("../src/routen/oberflaeche.js");
const S = await import("../../web/src/start/startseiten.js");
const app = express();
app.use(express.json());
app.use(router);
const srv = app.listen(0, "127.0.0.1");
await new Promise((ok) => srv.once("listening", ok));
const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/api/`;

after(() => {
  srv.close();
  db.schliesse();
});

test("Ohne Zuordnung halb links, halb rechts, danach kommt Neues nach rechts", () => {
  const v = (l: any[]) => [...S.seitenVon(l).values()].map((x) => x[0]).join("");
  assert.equal(v(["a", "b", "c", "d", "e"].map((id) => ({ id }))), "lllrr");
  assert.equal(v([]), "");
  assert.equal(v([{ id: "a", seite: "rechts" }, { id: "b", seite: "links" }, { id: "c" }]), "rlr");
});

test("Die Seite von Kacheln und Ordnern bleibt gespeichert, Unsinn nicht", async () => {
  const sende = async (p: string, b: object) =>
    (
      await fetch(url + p, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) })
    ).json() as any;
  const hole = async (p: string) => (await fetch(url + p)).json() as any;
  await sende("overviewtiles", {
    tiles: [
      { id: "a", typ: "wp", seite: "links" },
      { id: "b", typ: "wp", seite: "oben" },
      { id: "c", typ: "wp" },
    ],
  });

  assert.deepEqual(
    (await hole("overviewtiles")).tiles.map((t: any) => t.seite),
    ["links", undefined, undefined],
  );
  await sende("tilefolders", {
    bereich: "rules",
    folders: [{ id: "f", name: "Licht", tiles: ["a"], seite: "rechts" }],
  });
  assert.deepEqual((await hole("tilefolders")).folders.rules, [
    { id: "f", name: "Licht", tiles: ["a"], parent: null, seite: "rechts" },
  ]);
});
