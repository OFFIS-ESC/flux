// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Nachrichten je Nutzer: Wer wählt was, wer darf was, und was wird aus den bisherigen Empfängern?
import "./hilfen.js";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, test } from "node:test";
import express from "express";

const db = await import("../src/db.js");
const { authOeffentlich, authVerwaltung, nutzer, zugriffsschutz } = await import("../src/nutzer/auth.js");
const { router } = await import("../src/routen/regeln.js");
const N = await import("../src/nutzer/nachrichten.js");
const { sendNtfy } = await import("../src/nutzer/notify.js");
const app = express();
app.use(authOeffentlich(), zugriffsschutz, express.json(), authVerwaltung(), router);
const srv = app.listen(0, "127.0.0.1");
await new Promise((ok) => srv.once("listening", ok));
const basis = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
const echt = globalThis.fetch;
let post: string[] = [];

globalThis.fetch = (async (u: any, o: any) => {
  if (String(u).startsWith(basis)) return echt(u, o);
  post.push(String(u));
  return new Response("{}");
}) as typeof fetch;

after(() => {
  globalThis.fetch = echt;
  srv.closeAllConnections();
  srv.close();
});

const ruf = async (p: string, c: string, body?: unknown, m = body ? "POST" : "GET") => {
  const r = await fetch(basis + p, {
    method: m,
    headers: { Cookie: c, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });

  return { s: r.status, j: (await r.json()) as any, c: r.headers.get("set-cookie") ?? "" };
};

const rein = async (name: string, passwort: string, mehr = {}) =>
  ruf("/api/auth/anmelden", "", { name, passwort, ...mehr });

const sende = async (t: string) => {
  post = [];
  await sendNtfy("x", { triggerId: t });
  return post.sort();
};

const NTFY = "https://ntfy.sh",
  P = "langes-Passwort-";

let chef = "",
  anna = "",
  gast = "";

const id = (n: string) => nutzer().find((x) => x.name === n)!.id;

test("Ohne Anmeldung gibt es kein Profil, bisherige Empfänger gelten weiter", async () => {
  db.saveRules([
    { id: "r", name: "Waschmaschine", onActions: [{ type: "notify" }] },
    { id: "tuer", name: "Tür auf", onActions: [{ type: "notify" }, { type: "ccu", ccuAktion: "lock" }] },
  ] as any);
  db.saveNtfyChannels([
    { id: "k1", name: "Anna", server: "https://ntfy.sh", topic: "annas-handy", priority: 4, enabled: true },
    { id: "k2", name: "Tablet", server: "https://eigen.test", topic: "flur", priority: 3, enabled: true },
  ]);
  db.saveNotifyRouting({
    "rule:r": ["k1", "k2"],
    "rule:tuer": ["k1"],
    "transition:eebus_lpc": ["k1"],
    "transition:eebus_lpp": ["k1"],
  });

  assert.equal((await ruf("/api/profil/nachrichten", "")).j.ohneAnmeldung, true);
  assert.equal((await ruf("/api/profil/nachrichten", "", { kanaele: [] })).s, 400);
  assert.deepEqual(await sende("rule:r"), ["https://eigen.test/flur", `${NTFY}/annas-handy`]);
});

test("Vorläufiges Passwort: erst ein eigenes festlegen, dann geht es weiter", async () => {
  chef = (await ruf("/api/auth/passwort", "", { neu: P + "c" })).c.split(";")[0];
  for (const [name, stufe, extras] of [
    ["Anna", "bedienen", []],
    ["Gast", "ansehen", []],
  ] as const) {
    assert.equal(
      (await ruf("/api/auth/nutzer", chef, { name, stufe, extras, passwort: P + "v", wechsel: name === "Anna" })).s,
      200,
    );
  }

  anna = (await rein("Anna", P + "v")).c.split(";")[0];
  gast = (await rein("Gast", P + "v")).c.split(";")[0];
  const st = (await ruf("/api/auth/status", anna)).j;
  assert.deepEqual([st.passwortAendern, st.vonVerwalter], [true, true]);
  assert.equal((await ruf("/api/profil/nachrichten", anna)).s, 403);
  assert.equal((await ruf("/api/auth/status", gast)).j.passwortAendern, false);
  assert.equal((await ruf("/api/auth/passwort", anna, { neu: P + "v" })).s, 400, "dasselbe noch einmal");
  const n = await ruf("/api/auth/passwort", anna, { neu: P + "a" });
  assert.equal(n.s, 200);
  anna = n.c.split(";")[0];
  assert.equal((await ruf("/api/auth/status", anna)).j.passwortAendern, false);
  assert.equal((await ruf("/api/auth/passwort", anna, { neu: P + "b" })).s, 400, "danach zählt wieder das bisherige");
  assert.equal((await rein("Anna", P + "v")).s, 401);
});

test("Nicht angemeldet bleiben: Cookie endet mit dem Browser, die Sitzung nach zwölf Stunden", async () => {
  const r = await rein("Gast", P + "v", { bleiben: false });
  assert.doesNotMatch(r.c, /Max-Age/);
  assert.match((await rein("Gast", P + "v")).c, /Max-Age/);
  const c = r.c.split(";")[0];
  assert.equal((await ruf("/api/profil/nachrichten", c)).s, 200);
  const l = JSON.parse(db.getSettingRaw("zugriffSitzungenNutzer")!);
  const s = l.find((x: any) => x.kurz);
  s.zuletzt = new Date(Date.now() - 13 * 3600_000).toISOString();
  db.setSettingRaw("zugriffSitzungenNutzer", JSON.stringify(l));
  assert.equal((await ruf("/api/profil/nachrichten", c)).s, 401);
});

test("Jeder wählt selbst, aber nur, was er sehen darf", async () => {
  const p = (await ruf("/api/profil/nachrichten", gast)).j;
  const alle = p.kanaele.flatMap((k: any) => k.meldungen.map((m: any) => m.id));
  assert.ok(alle.includes("rule:r") && !alle.includes("rule:tuer"));
  assert.ok(!("server" in p.empfang));
  assert.match(p.vorschlag, /^flux-[0-9a-f]{18}$/);
  assert.equal(
    (
      await ruf("/api/profil/nachrichten", gast, {
        empfang: { topic: "gast", server: "http://192.168.1.1", priority: 2 },
        kanaele: ["regeln", "zugang", "quatsch"],
        ausnahmen: { "system:update": true, "rule:tuer": true },
      })
    ).s,
    200,
  );

  const g = N.person(id("Gast"));
  assert.deepEqual(
    [g.empfang.server, g.kanaele, g.ausnahmen],
    ["", ["regeln"], { "system:update": true }],
    "den Server ändert nur ein Verwalter",
  );

  assert.deepEqual(await sende("rule:tuer"), [`${NTFY}/annas-handy`]);
  assert.ok((await sende("rule:r")).includes(`${NTFY}/gast`));
  assert.deepEqual(await sende("system:update"), [`${NTFY}/gast`]);
  // Eine neue Regel gehört zum gewählten Kanal und kommt ohne Zutun an. Ohne Recht auf das Schloss bleibt auch eine
  // alte Auswahl stumm.
  db.saveRules([...db.loadRules(), { id: "neu", name: "Neu", onActions: [{ type: "notify" }] }] as any);
  assert.deepEqual(await sende("rule:neu"), [`${NTFY}/gast`]);
  N.speicherePerson(id("Gast"), { ausnahmen: { "rule:tuer": true } });
  assert.ok(!(await sende("rule:tuer")).includes(`${NTFY}/gast`));
  for (const [pfad, b] of [
    ["/api/profil/nachrichten", { fuer: id("Anna"), kanaele: [] }],
    ["/api/notify/kanaele", {}],
    ["/api/notify/zuordnen", {}],
    ["/api/notify/channels", { channels: [] }],
  ] as const) {
    assert.equal((await ruf(pfad, gast, b)).s, 403, pfad);
  }

  assert.equal((await ruf(`/api/profil/nachrichten?fuer=${id("Anna")}`, gast)).s, 403);
});

test("Ein Verwalter ordnet einen bisherigen Empfänger zu, von selbst geschieht das nicht", async () => {
  assert.equal(N.person(id("Anna")).empfang.topic, "", "gleicher Name genügt nicht");
  const auf = (mehr = {}) => ruf("/api/notify/zuordnen", chef, { kanal: "k1", nutzer: id("Anna"), ...mehr });
  const r = await auf();
  assert.equal(r.s, 409);
  assert.deepEqual(r.j.fehlen, ["Tür auf"]);
  assert.equal(db.loadNtfyChannels().length, 2);
  assert.equal((await auf({ trotzdem: true })).s, 200);
  const p = N.person(id("Anna"));
  assert.deepEqual(
    [p.empfang.topic, p.empfang.priority, p.kanaele, p.ausnahmen],
    ["annas-handy", 4, ["netz"], { "rule:r": true }],
  );
  assert.deepEqual(
    db.loadNtfyChannels().map((c) => c.id),
    ["k2"],
  );
  assert.deepEqual(db.loadNotifyRouting(), { "rule:r": ["k2"] });
  assert.deepEqual(await sende("transition:eebus_lpp"), [`${NTFY}/annas-handy`]);
  assert.equal((await ruf("/api/notify/zuordnen", chef, { kanal: "k2", nutzer: id("Anna") })).s, 409, "zweite Adresse");
});

test("Kanäle umbenennen, eigene anlegen und für Verwalter vorbehalten", async () => {
  assert.equal(
    (
      await ruf("/api/notify/kanaele", chef, {
        eigene: [
          { id: "eigen_1", name: "Haushalt" },
          { id: "../x", name: "y" },
        ],
        namen: { netz: "Steuerbox" },
        nurVerwalter: ["netz"],
        wohin: { "rule:r": "eigen_1", "system:update": "gibtsnicht" },
      })
    ).s,
    200,
  );

  const j = (await ruf("/api/notify/kanaele", chef)).j;
  const k = (i: string) => j.kanaele.find((x: any) => x.id === i);
  assert.equal(k("netz").name, "Steuerbox");
  assert.deepEqual(
    k("eigen_1").meldungen.map((m: any) => [m.id, m.wer]),
    [["rule:r", ["Anna"]]],
  );
  assert.ok(
    k("flux").meldungen.some((m: any) => m.id === "system:update"),
    "unbekanntes Ziel bleibt ohne Wirkung",
  );
  assert.deepEqual(await sende("transition:eebus_lpp"), [], "Anna ist keine Verwalterin");
  assert.ok(!(await ruf("/api/profil/nachrichten", anna)).j.kanaele.some((x: any) => x.id === "netz"));
});

test("Gleiche Adresse nur einmal, Sicherung nach Namen, Löschen vergisst die Adresse", async () => {
  db.saveNtfyChannels([{ id: "k3", name: "Doppelt", server: "https://ntfy.sh/", topic: "annas-handy", enabled: true }]);
  db.saveNotifyRouting({ "rule:r": ["k3"] });
  assert.deepEqual(await sende("rule:r"), [`${NTFY}/annas-handy`]);
  const s = JSON.parse(JSON.stringify(N.exportiere()));
  assert.deepEqual(Object.keys(s.personen).sort(), ["Anna", "Gast"]);
  N.speicherePerson(id("Anna"), { empfang: { an: true, server: "", topic: "", priority: 3 } });
  N.importiere({ personen: { " anna ": s.personen.Anna, Fremd: s.personen.Anna } });
  assert.equal(N.person(id("Anna")).empfang.topic, "annas-handy");
  const a = id("Anna");
  assert.equal((await ruf(`/api/auth/nutzer/${a}`, chef, undefined, "DELETE")).s, 200);
  assert.ok(!db.getSettingRaw("nachrichtenPersonen")!.includes("annas-handy"));
});

test("Zugangskontrolle: Ohne Namen erscheint nie die PIN", () => {
  db.saveAccessEntries([{ id: "e", art: "pin", wert: "4711", aktionen: [{ type: "notify" }] }] as any);
  const t = JSON.stringify(N.kanaele());
  assert.match(t, /PIN ohne Namen/);
  assert.doesNotMatch(t, /4711/);
});
