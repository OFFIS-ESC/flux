// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import "./hilfen.js";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import { authOeffentlich, authVerwaltung, darf, setzeStartpasswort, zugriffsschutz } from "../src/nutzer/auth.js";
import { seitenleiste } from "../src/homeassistant/app.js";
import * as db from "../src/db.js";

const app = express();
app.use(authOeffentlich(), zugriffsschutz, express.json(), authVerwaltung());

app.all("/api/state", (_q, r) => {
  r.json({ ok: true });
});

app.all("/api/sources", (_q, r) => {
  r.json({ ok: true });
});

app.all("/api/trigger", (_q, r) => {
  r.json({ ok: true });
});

app.post("/api/eebus/ingest", (_q, r) => {
  r.json({ ok: true });
});

app.get("/api/stream", (_q, r) => {
  r.writeHead(200, { "Content-Type": "text/event-stream" });
  r.write(": da\n\n");
});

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
});

const ruf = (pfad: string, o: { m?: string; body?: unknown; kopf?: Record<string, string> } = {}) =>
  fetch(basis + pfad, {
    method: o.m ?? (o.body ? "POST" : "GET"),
    headers: { ...(o.body ? { "Content-Type": "application/json" } : {}), ...o.kopf },
    body: o.body ? JSON.stringify(o.body) : undefined,
  });

const cookieAus = (r: Response) => ({ Cookie: (r.headers.get("set-cookie") ?? "").split(";")[0] });

test("ohne Passwort bleibt FLUX offen", async () => {
  assert.equal((await ruf("/api/state")).status, 200);
});

test("Anmeldung, Schlüssel und Abmeldung", async () => {
  assert.equal((await ruf("/api/auth/passwort", { body: { neu: "kurz" } })).status, 400);
  const gesetzt = await ruf("/api/auth/passwort", { body: { neu: "richtig-langes-Wort" } });
  const a = cookieAus(gesetzt);
  assert.equal(gesetzt.status, 200);
  assert.match(gesetzt.headers.get("set-cookie")!, /HttpOnly; SameSite=Lax/);

  // Ohne Anmeldung ist alles zu, auch in anderer Schreibweise.
  for (const p of ["/api/state", "/API/state", "/Api/Sources", "/api/state/", "/api/auth/uebersicht", "/api//state"]) {
    assert.notEqual((await ruf(p)).status, 200, p);
  }
  assert.equal((await ruf("/api/auth/passwort", { body: { neu: "fremdes-passwort" } })).status, 401);
  assert.equal((await ruf("/api/state", { kopf: { Cookie: "flux_sitzung=erfunden" } })).status, 401);
  assert.equal((await ruf("/api/state", { kopf: a })).status, 200);

  // Zweites Gerät
  assert.equal((await ruf("/api/auth/anmelden", { body: { passwort: "falsch" } })).status, 401);
  const b = cookieAus(await ruf("/api/auth/anmelden", { body: { passwort: "richtig-langes-Wort" } }));
  const u = await (await ruf("/api/auth/uebersicht", { kopf: b })).json();
  assert.equal(u.sitzungen.length, 2);
  assert.ok(!JSON.stringify(u).includes("hash"));

  // Schlüssel
  const neu = async (recht: string) =>
    (await (await ruf("/api/auth/schluessel", { body: { name: recht, recht }, kopf: a })).json()).schluessel as string;
  const s = { lesen: await neu("lesen"), regeln: await neu("regeln"), alles: await neu("alles") };
  const mit = (k: string, pfad: string, m = "GET") =>
    ruf(pfad, { m, kopf: { Authorization: `Bearer ${k}` } }).then((r) => r.status);
  assert.deepEqual(
    [
      await mit(s.lesen, "/api/state"),
      await mit(s.lesen, "/api/state", "POST"),
      await mit(s.lesen, "/api/sources"),
      await mit(s.lesen, "/api/trigger"),
    ],
    [200, 403, 403, 403],
  );

  assert.deepEqual([await mit(s.regeln, "/api/trigger"), await mit(s.regeln, "/api/state")], [200, 403]);
  assert.deepEqual(
    [
      await mit(s.alles, "/api/sources"),
      await mit(s.alles, "/api/auth/uebersicht"),
      await mit("flux_erfunden", "/api/state"),
    ],
    [200, 403, 401],
  );

  assert.equal((await ruf(`/api/trigger?schluessel=${s.regeln}`)).status, 200);

  // EEBUS-Dienst vom selben Rechner, aber nicht durch einen Proxy
  assert.equal((await ruf("/api/eebus/ingest", { body: {} })).status, 200);
  assert.equal((await ruf("/api/eebus/ingest", { body: {}, kopf: { "X-Forwarded-For": "1.2.3.4" } })).status, 401);

  // Abgemeldete Geräte verlieren auch den laufenden Datenstrom.
  const strom = await ruf("/api/stream", { kopf: b });
  const leser = strom.body!.getReader();
  await leser.read();
  const id = u.sitzungen.find((x: any) => x.dieses).id;
  assert.equal((await ruf(`/api/auth/sitzung/${id}`, { m: "DELETE", kopf: a })).status, 200);
  await assert.rejects(leser.read());
  assert.equal((await ruf("/api/state", { kopf: b })).status, 401);
  assert.equal((await ruf("/api/state", { kopf: a })).status, 200);

  // Ausschalten verlangt das Passwort. Nach fünf Fehlversuchen greift die Bremse.
  assert.equal((await ruf("/api/auth/aus", { body: { alt: "falsch" }, kopf: a })).status, 400);
  assert.equal((await ruf("/api/auth/aus", { body: { alt: "richtig-langes-Wort" }, kopf: a })).status, 200);
  assert.equal((await ruf("/api/state")).status, 200);
  await ruf("/api/auth/passwort", { body: { neu: "noch-ein-passwort" } });
  for (let i = 0; i < 5; i++) await ruf("/api/auth/anmelden", { body: { passwort: "falsch" } });
  assert.equal((await ruf("/api/auth/anmelden", { body: { passwort: "noch-ein-passwort" } })).status, 429);
});

test("Leseschlüssel erreicht keine vertraulichen Bereiche", () => {
  for (const p of [
    "sources",
    "settings/export",
    "notify/channels",
    "access/entries",
    "trigger/token",
    "data/export",
    "logs",
    "securityspy/image",
    "vehicle/track",
    "pvanlagen/standort",
    "diag",
  ]) {
    assert.equal(darf("lesen", "GET", `/api/${p}`), false, p);
  }
});

test("über die Seitenleiste von Home Assistant lässt sich das erste Passwort ohne das alte festlegen", async () => {
  for (const k of ["zugriffPasswort", "zugriffNutzer", "zugriffStart"]) db.setSettingRaw(k, "");
  await setzeStartpasswort();
  assert.equal((await ruf("/api/state")).status, 401);
  const s = seitenleiste(app, () => true);
  await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
  const b = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  const post = (p: string, x: object) =>
    fetch(b + p, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(x) }).then(
      (r) => r.status,
    );
  assert.equal((await fetch(`${b}/api/state`)).status, 200);
  assert.equal(((await (await fetch(`${b}/api/auth/uebersicht`)).json()) as any).start, true);
  assert.equal(await post("/api/auth/aus", { alt: "flux" }), 400);
  assert.equal(await post("/api/auth/nutzer", { name: "x", stufe: "ansehen", passwort: "lang-genug" }), 400);
  assert.equal(await post("/api/auth/passwort", { neu: "aus-der-leiste" }), 200);
  assert.equal(((await (await fetch(`${b}/api/auth/uebersicht`)).json()) as any).start, false);
  assert.notEqual(await post("/api/auth/passwort", { neu: "noch-einmal-neu" }), 200, "ab jetzt mit dem bisherigen");
  s.closeAllConnections();
  s.close();
});
