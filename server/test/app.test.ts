// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// App in Home Assistant: Durch die Seitenleiste kommt nur Home Assistant ohne Passwort herein,
// und die Oberfläche bleibt unter ihrem Unterpfad.
import "./hilfen.js";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";

const A = await import("../src/homeassistant/app.js");
const { authOeffentlich, authVerwaltung, zugriffsschutz } = await import("../src/nutzer/auth.js");
const db = await import("../src/db.js");
const app = express();
app.use(authOeffentlich());
app.use(zugriffsschutz);
app.use(express.json());
app.use(authVerwaltung());

app.get("/api/geheim", (_q, r) => {
  r.json({ ok: true });
});

const direkt = http.createServer(app);
const leiste = A.seitenleiste(app, () => true);
const fremd = A.seitenleiste(app);
const url = (s: http.Server) => `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
before(() => Promise.all([direkt, leiste, fremd].map((s) => new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok)))));

after(() => {
  for (const s of [direkt, leiste, fremd]) {
    s.closeAllConnections();
    s.close();
  }
  db.schliesse();
});

test("Passwort gilt am direkten Zugang, nicht in der Seitenleiste, und Kopfzeilen helfen niemandem", async () => {
  const s = await fetch(`${url(leiste)}/api/auth/passwort`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: '{"neu":"sehrgeheim1"}',
  });

  assert.equal(s.status, 200);
  assert.equal(s.headers.get("set-cookie"), null, "kein Cookie für ganz Home Assistant");
  assert.equal((await fetch(`${url(direkt)}/api/geheim`)).status, 401);
  assert.equal((await fetch(`${url(leiste)}/api/geheim`)).status, 200);
  assert.equal((await fetch(`${url(fremd)}/api/geheim`)).status, 403);
  assert.equal(
    (
      await fetch(`${url(direkt)}/api/geheim`, {
        headers: {
          "x-ingress-path": "/api/hassio_ingress/x",
          "x-remote-user-id": "a",
          "x-forwarded-for": "172.30.32.2",
        },
      })
    ).status,
    401,
  );
});

test("Nur der Supervisor darf an den Port der Seitenleiste", () => {
  for (const [ip, ja] of [
    ["172.30.32.2", true],
    ["::ffff:172.30.32.2", true],
    ["172.30.32.20", false],
    ["127.0.0.1", false],
    [undefined, false],
  ] as const) {
    assert.equal(A.vomSupervisor(ip), ja, ip);
  }
});

test("Außerhalb von Home Assistant gibt es weder Token noch Broker", async () => {
  assert.equal(A.appToken(), "");
  assert.equal(await A.mqttDienst(), null);
});

test("Die Oberfläche verwendet nur relative Adressen", () => {
  const src = new URL("../../web/src/", import.meta.url);
  const schlecht = readdirSync(src, { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f) && !/hilfe\/(HilfeApiPage|api(Lesen|Aendern))\./.test(f))
    .flatMap((f) =>
      readFileSync(new URL(f.replace(/\\/g, "/"), src), "utf8")
        .split("\n")
        .filter((z) => /["'`]\/(api|foerderung)\//.test(z) && !z.includes("OpenDTU"))
        .map((z) => `${f}: ${z.trim().slice(0, 100)}`),
    );

  assert.deepEqual(schlecht, [], 'Bitte ohne führenden Schrägstrich schreiben: fetch("api/…")');
});

test("Karten nennen OpenStreetMap ihre Herkunft, auch in der Seitenleiste von Home Assistant", () => {
  const src = new URL("../../web/src/", import.meta.url);
  const l = readdirSync(src, { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f))
    .filter((f) =>
      /tileLayer\(|(tile|nominatim)\.openstreetmap/.test(readFileSync(new URL(f.replace(/\\/g, "/"), src), "utf8")),
    );

  assert.deepEqual(l, [path.join("mobilitaet", "osm.ts")], "Karten bitte über mobilitaet/osm.ts einbinden");
});
