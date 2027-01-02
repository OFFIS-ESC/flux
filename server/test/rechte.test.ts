// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Nutzer und Stufen: Niemand kommt an mehr, als ihm zusteht, und niemand kann sich selbst befördern.
import "./hilfen.js";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";

const { authOeffentlich, authVerwaltung, darf, haltBedienungFest, nutzer, zugriffsschutz } =
  await import("../src/nutzer/auth.js");

const { darfNutzer, feinpruefung, filtereState, rechteVon } = await import("../src/nutzer/rechte.js");
const db = await import("../src/db.js");

const app = express();

app.use(
  authOeffentlich(),
  zugriffsschutz,
  express.json(),
  authVerwaltung(),
  feinpruefung({ istSchloss: (id) => id === "schloss", regelGesperrt: (id) => id === "tuer" }),
  haltBedienungFest((id) => `Gerät ${id}`),
);

app.get("/api/stream", (_q, r) => {
  r.writeHead(200, { "Content-Type": "text/event-stream" });
  r.write(": da\n\n");
});

app.all("/api/*pfad", (q, r) => {
  r.json({ ok: true, wer: rechteVon(q).name });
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
  db.schliesse();
});

type K = Record<string, string>;

const ruf = async (pfad: string, kopf: K = {}, body?: unknown, m = body ? "POST" : "GET") => {
  const r = await fetch(basis + pfad, {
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

const rein = async (name: string | undefined, passwort: string) => ruf("/api/auth/anmelden", {}, { name, passwort });
const P = "langes-passwort";
const r = (stufe: any, ...extras: any[]) => ({ stufe, extras, name: "", nutzer: "x" });
let chef: K, kind: K, gast: K;
const id = (n: string) => nutzer().find((x) => x.name === n)!.id;

// Alle Adressen aus dem Quelltext
const pfade = readdirSync(new URL("../src/routen/", import.meta.url)).flatMap((f) =>
  [
    ...readFileSync(new URL(`../src/routen/${f}`, import.meta.url), "utf8").matchAll(
      /router\.(get|post|put|delete)\(\s*"(\/api\/[^"]+)"/g,
    ),
  ].map((m) => [m[1].toUpperCase(), m[2].replace(/:\w+/g, "x")] as const),
);

test("Vertrauliches und Einstellungen sind für alle außer Verwaltern zu", () => {
  assert.ok(pfade.length > 200);
  const voll = r("bedienen", "kameras", "zugang", "standort");
  for (const [m, p] of pfade) {
    assert.ok(darfNutzer(r("verwalten"), m, p));
    if (m === "DELETE" || m === "PUT") assert.ok(!darfNutzer(voll, m, p), `${m} ${p}`);
  }
  const gesperrt = `
    sources sinks settings/sections data/export data/sql/schema logs diag notify/channels notify/routing trigger
    trigger/token access/entries homeassistant homeassistant/entitaeten mqtt/topics mqtt/schutz eebus/state
    lppcontrol/config pvanlagen pvanlagen/standort vehicle/raw ccu/raw evcc/raw smgw abnehmer profiles update
    push-variables auth/verlauf gibtsnicht
  `;
  for (const p of gesperrt.trim().split(/\s+/)) {
    for (const m of ["GET", "POST", "HEAD"]) assert.ok(!darfNutzer(voll, m, `/api/${p}`), `${m} ${p}`);
  }

  for (const p of [
    "settings/import",
    "rules",
    "update/paket",
    "homeassistant",
    "sources",
    "heishamon/schedule",
    "heishamon/profiles/1/restore",
    "sharing/config",
    "energySettings",
    "perioden/stromtarif",
    "auth/nutzer",
    "auth/nutzer/x",
    "auth/schluessel",
    "auth/aus",
    "logs/level",
    "kacheln/uebernehmen",
    "menu",
  ]) {
    assert.ok(!darfNutzer(voll, "POST", `/api/${p}`), p);
  }
});

test("Ein Schlüssel gehört keiner Person und ändert deshalb keine Kacheln", () => {
  for (const p of ["overviewtiles", "tilefolders", "tileorder", "kacheln/zuruecksetzen"]) {
    for (const k of ["lesen", "regeln", "bedienen"] as const) assert.ok(!darf(k, "POST", `/api/${p}`), `${k} ${p}`);
  }
});

test("Ansehen schaltet nichts, Bedienen nur Freigegebenes, Extras gelten einzeln", () => {
  const schalten = pfade.filter(([m, p]) => m === "POST" && darfNutzer(r("bedienen"), m, p)).map(([, p]) => p);
  const nur = pfade.filter(([m, p]) => m === "POST" && darfNutzer(r("ansehen", "zugang"), m, p)).map(([, p]) => p);
  assert.deepEqual(nur.sort(), [
    "/api/kacheln/zuruecksetzen",
    "/api/ladeplaner/solve",
    "/api/logs/oberflaeche",
    "/api/menu/expanded",
    "/api/overviewtiles",
    "/api/profil/nachrichten",
    "/api/profil/nachrichten/test",
    "/api/tilefolders",
    "/api/tileorder",
    "/api/wp/fahrplanopt",
  ]);

  assert.equal(schalten.length, 41, schalten.join("\n"));
  assert.ok(
    !darfNutzer(r("bedienen"), "POST", "/api/ccu/alarm") &&
      darfNutzer(r("bedienen", "zugang"), "POST", "/api/ccu/alarm"),
  );
  for (const [p, e] of [
    ["securityspy/image", "kameras"],
    ["vehicle/track", "standort"],
    ["ladeplaner/orte", "standort"],
    ["access/log", "zugang"],
  ]) {
    assert.ok(!darfNutzer(r("ansehen"), "GET", `/api/${p}`));
    assert.ok(darfNutzer(r("ansehen", e), "GET", `/api/${p}`));
  }

  for (const p of [
    "/api/state/../sources",
    "/api/state/x",
    "/api/switch/test/x",
    "/API/SOURCES",
    "/api//state",
    "/api/state%2f..%2fsources",
  ]) {
    assert.ok(!darfNutzer(r("bedienen"), "GET", p), p);
  }
});

test("Der Bestand aus v757 geht ohne neue Anmeldung weiter, und zurück auch", async () => {
  const { passwortHash } = await import("../src/nutzer/auth.js");
  const { createHash } = await import("node:crypto");
  db.setSettingRaw("zugriffPasswort", await passwortHash(P));
  const jetzt = new Date().toISOString();
  db.setSettingRaw(
    "zugriffSitzungen",
    JSON.stringify([
      {
        id: "alt",
        hash: createHash("sha256").update("altes-cookie").digest("hex"),
        geraet: "Mac",
        erstellt: jetzt,
        zuletzt: jetzt,
      },
    ]),
  );

  chef = { Cookie: "flux_sitzung=altes-cookie" };
  assert.equal((await ruf("/api/sources", chef)).s, 200);
  const st = (await ruf("/api/auth/status", chef)).j;
  assert.deepEqual([st.mitName, st.ich.stufe], [false, "verwalten"]);
  assert.equal((await rein(undefined, P)).s, 200);
  assert.equal(
    (await ruf("/api/auth/nutzer", chef, { name: "Kind", stufe: "bedienen", extras: [], passwort: P + "k" })).s,
    200,
  );

  assert.equal(
    (
      await ruf("/api/auth/nutzer", chef, {
        name: "Gast",
        stufe: "ansehen",
        extras: ["kameras", "quatsch"],
        passwort: P + "g",
      })
    ).s,
    200,
  );

  assert.deepEqual(
    nutzer().map((n) => [n.name, n.stufe, n.extras]),
    [
      ["Verwalter", "verwalten", []],
      ["Kind", "bedienen", []],
      ["Gast", "ansehen", ["kameras"]],
    ],
  );

  kind = (await rein(" kind ", P + "k")).c;
  gast = (await rein("Gast", P + "g")).c;
  assert.equal((await rein("Kind", P)).s, 401);
  assert.equal((await rein("Niemand", P)).s, 401);
  assert.equal((await rein(undefined, P)).j.mitName, true);
  // Eine ältere Version kennt nur diese beiden Einträge. Dort stehen allein die Sitzungen des Verwalters.
  assert.equal(JSON.parse(db.getSettingRaw("zugriffSitzungen")!).length, 2);
  assert.equal(JSON.parse(db.getSettingRaw("zugriffSitzungenNutzer")!).length, 2);
});

test("Rechte gelten an der Schnittstelle, auch nach dem Inhalt der Anfrage", async () => {
  assert.deepEqual(
    [
      (await ruf("/api/state", gast)).s,
      (await ruf("/api/switch/test", gast, { on: true })).s,
      (await ruf("/api/sources", gast)).s,
      (await ruf("/api/securityspy/image", gast)).s,
    ],
    [200, 403, 403, 200],
  );

  assert.deepEqual(
    [
      (await ruf("/api/switch/test", kind, { sourceId: "x", on: true })).s,
      (await ruf("/api/sources", kind, { sources: [] })).s,
      (await ruf("/api/securityspy/image", kind)).s,
    ],
    [200, 403, 403],
  );

  for (const b of [
    { iseId: "schloss", wert: true },
    { iseId: "d:1:lockState", wert: 1 },
    { iseId: "x", wert: "UNLOCKED" },
    { iseId: "x", wert: "open" },
  ]) {
    assert.equal((await ruf("/api/ccu/switch", kind, b)).s, 403, JSON.stringify(b));
  }

  assert.equal((await ruf("/api/CCU/switch/", kind, { iseId: "schloss", wert: true })).s, 403);
  assert.equal((await ruf("/api/ccu/switch", kind, { iseId: "licht", wert: true })).s, 200);
  assert.equal((await ruf("/api/rules/tuer/trigger", kind, { start: true })).s, 403);
  assert.equal((await ruf("/api/rules/t%75er/trigger", kind, { start: true })).s, 403);
  assert.equal((await ruf("/api/rules/licht/trigger", kind, { start: true })).s, 200);
  const wp = (...s: string[]) =>
    ruf("/api/heishamon/control", kind, { befehle: s.map((set) => ({ set, value: 1 })) }).then((x) => x.s);
  assert.deepEqual(
    [
      await wp("SetQuietMode"),
      await wp("SetQuietMode", "SetCurves"),
      await wp("SetReset"),
      (await ruf("/api/heishamon/control", kind, {})).s,
    ],
    [200, 403, 403, 403],
  );
});

test("Niemand befördert sich selbst oder sieht fremde Angaben", async () => {
  for (const k of [kind, gast]) {
    for (const [m, p] of [
      ["POST", "nutzer"],
      ["POST", `nutzer/${id("Kind")}`],
      ["DELETE", `nutzer/${id("Gast")}`],
      ["POST", "aus"],
      ["POST", "schluessel"],
      ["GET", "verlauf"],
    ]) {
      assert.equal(
        (
          await ruf(
            `/api/auth/${p}`,
            k,
            m === "GET" || m === "DELETE" ? undefined : { stufe: "verwalten", name: "x", recht: "alles", alt: P + "k" },
            m,
          )
        ).s,
        403,
        p,
      );
    }
  }

  const u = (await ruf("/api/auth/uebersicht", kind)).j;
  assert.deepEqual([u.nutzer, u.schluessel, u.sitzungen.length, u.ich.name], [[], [], 1, "Kind"]);
  const fremd = (await ruf("/api/auth/uebersicht", chef)).j;
  assert.ok(!JSON.stringify(fremd).includes("hash"));
  assert.equal(fremd.sitzungen.length, 4);
  assert.equal(
    (
      await ruf(
        `/api/auth/sitzung/${fremd.sitzungen.find((s: any) => s.wer === "Verwalter").id}`,
        kind,
        undefined,
        "DELETE",
      )
    ).s,
    403,
  );

  assert.equal(
    (await ruf("/api/auth/passwort", kind, { alt: P, neu: "x".repeat(9) })).s,
    400,
    "fremdes Passwort hilft nicht",
  );

  const n = await ruf("/api/auth/passwort", kind, { alt: P + "k", neu: P + "neu" });
  assert.equal(n.s, 200);
  assert.equal((await ruf("/api/state", kind)).s, 401);
  kind = n.c;
  assert.equal((await ruf("/api/state", kind)).s, 200);
  assert.equal((await ruf("/api/state", chef)).s, 200);
});

test("Geänderte Rechte gelten sofort, auch für laufende Verbindungen", async () => {
  const strom = (await fetch(`${basis}/api/stream`, { headers: kind })).body!.getReader();
  await strom.read();
  assert.equal((await ruf(`/api/auth/nutzer/${id("Kind")}`, chef, { stufe: "ansehen" })).s, 200);
  await assert.rejects(strom.read());
  assert.deepEqual(
    [(await ruf("/api/state", kind)).s, (await ruf("/api/switch/test", kind, { on: true })).s],
    [200, 403],
  );
  assert.equal((await ruf(`/api/auth/nutzer/${id("Gast")}`, chef, undefined, "DELETE")).s, 200);
  assert.equal((await ruf("/api/state", gast)).s, 401);
});

test("Es bleibt immer ein Verwalter, auch wenn der erste geht", async () => {
  const v = id("Verwalter");
  assert.equal((await ruf(`/api/auth/nutzer/${v}`, chef, { stufe: "ansehen" })).s, 400);
  assert.equal((await ruf(`/api/auth/nutzer/${v}`, chef, undefined, "DELETE")).s, 400);
  await ruf("/api/auth/nutzer", chef, { name: "Zweite", stufe: "verwalten", extras: [], passwort: P + "2" });
  const zweite = (await rein("Zweite", P + "2")).c;
  assert.equal((await ruf(`/api/auth/nutzer/${v}`, zweite, undefined, "DELETE")).s, 200);
  assert.equal((await ruf("/api/state", chef)).s, 401);
  assert.equal((await ruf("/api/sources", zweite)).s, 200);
  assert.equal(JSON.parse(db.getSettingRaw("zugriffSitzungen")!).length, 1);
  assert.equal(db.getSettingRaw("zugriffPasswort"), nutzer().find((x) => x.name === "Zweite")!.hash);
  assert.equal((await ruf("/api/auth/nutzer", zweite, { name: "zweite", stufe: "ansehen", passwort: P })).s, 400);
  chef = zweite;
});

test("Verlauf nennt, wer geschaltet hat", async () => {
  await ruf("/api/switch/test", chef, { sourceId: "pumpe", on: true });
  const l = (await ruf("/api/auth/verlauf", chef)).j.eintraege.map((x: any) => x.text);
  assert.equal(l[0], "Zweite: Gerät pumpe ein");
  assert.ok(l.includes("Kind: Homematic licht → true"));
  assert.ok(!l.some((x: string) => x.includes("schloss")));
});

test("Vergessenes Passwort: Danach gilt ein neues, die anderen Nutzer bleiben", async () => {
  for (const k of ["zugriffPasswort", "zugriffSitzungen", "zugriffSitzungenNutzer"]) db.setSettingRaw(k, "");
  assert.equal((await ruf("/api/sources")).s, 200);
  const x = await ruf("/api/auth/passwort", {}, { neu: P + "frisch" });
  assert.equal(x.s, 200);
  assert.deepEqual(
    nutzer().map((n) => n.name),
    ["Kind", "Zweite"],
  );
  assert.equal((await ruf("/api/sources", x.c)).s, 200);
  assert.equal((await rein("Zweite", P + "frisch")).s, 200);
  assert.equal((await rein("Zweite", P + "2")).s, 401);
});

test("Schlüssel „bedienen“ schaltet, stellt aber nichts ein", () => {
  assert.ok(darf("bedienen", "POST", "/api/switch/test") && darf("bedienen", "GET", "/api/state"));
  for (const [m, p] of [
    ["POST", "/api/sources"],
    ["GET", "/api/sources"],
    ["POST", "/api/ccu/alarm"],
    ["GET", "/api/securityspy/image"],
    ["GET", "/api/auth/uebersicht"],
    ["POST", "/api/auth/passwort"],
  ]) {
    assert.ok(!darf("bedienen", m, p), p);
  }
});

test("Der Gesamtzustand verrät weder Adressen noch Gesperrtes", () => {
  const s = {
    stoerungen: [{ titel: "a", detail: "http://user:pw@h" }],
    live: { consumers: [{ url: "http://user:pw@h/x?token=1#y" }] },
    sources: [
      { role: "ccuHub", url: "http://geheim", lastError: "http://geheim", values: [1] },
      { role: "pv", url: "http://geheim", lastError: null, values: [2] },
    ],
  } as any;

  const t = JSON.stringify(filtereState(s, r("bedienen")));
  assert.ok(!/geheim|pw|token/.test(t));
  assert.deepEqual(
    filtereState(s, r("bedienen")).sources.map((q: any) => q.values),
    [[], [2]],
  );
  assert.deepEqual(filtereState(s, r("ansehen", "zugang")).sources[0].values, [1]);
  assert.equal(filtereState(s, r("verwalten")), s);
});
