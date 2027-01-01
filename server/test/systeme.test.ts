// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// ioBroker und openHAB: nach denselben Grundsätzen wie Home Assistant lesen, schalten und beliefern.
import "./hilfen.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { ioBroker, openHab } from "./systemeNachbau.js";

const A = await import("../src/systeme/ausdruck.js");
const Z = await import("../src/systeme/zugriff.js");
const X = await import("../src/systeme/ausgang.js");
const Zu = await import("../src/systeme/zugang.js");
const F = await import("../src/fehlertexte.js");
const { schlageVor } = await import("../src/homeassistant/eingang.js");
const { kandidaten, leseHaus, schalteHaus, schalteLicht } = await import("../src/homeassistant/hausgeraete.js");
const P = await import("../src/poller.js");
const { switchSource } = await import("../src/switch.js");
const db = await import("../src/db.js");
const { baueBefehle } = await import("../src/homeassistant/bedienung.js");
const { readSource } = await import("../src/fetcher.js");

const warte = async (f: () => unknown, was = "") => {
  for (let i = 0; i < 300 && !f(); i++) await new Promise((r) => setTimeout(r, 30));
  assert.ok(f(), was);
};

let iob: Awaited<ReturnType<typeof ioBroker>>;
let oh: Awaited<ReturnType<typeof openHab>>;

before(async () => {
  iob = await ioBroker({ passwort: "geheim" });
  oh = await openHab({ token: "oh.flux.x" });
  assert.ok(Zu.speichere("iobroker", { adresse: iob.adresse, benutzer: "flux", passwort: "geheim", lesen: true }).ok);
  assert.ok(Zu.speichere("openhab", { adresse: oh.adresse, token: "oh.flux.x", lesen: true }).ok);
  await X.ABFRAGE.iobroker.starte();
  await X.ABFRAGE.openhab.starte();
  assert.ok(Z.systemBereit("iobroker"), String(X.ABFRAGE.iobroker.fehler));
  assert.ok(Z.systemBereit("openhab"), String(X.ABFRAGE.openhab.fehler));
});

after(async () => {
  P.setSources([]);
  for (const a of Zu.RESTSYSTEME) {
    X.ABFRAGE[a].stoppe();
    X.AUSGANG[a].stoppe();
  }
  for (const s of [iob.server, oh.server]) {
    s.closeAllConnections();
    s.close();
  }
  await new Promise((r) => setTimeout(r, 1200));
  db.schliesse();
});

const M = "shelly.0.SHEM-3#485519#1.Total.InstantPower";

const q = (connection: string, jsonPath: string, x = {}) =>
  ({
    id: "q",
    label: "q",
    role: "consumer",
    url: "",
    connection,
    enabled: true,
    intervalSec: 60,
    timeoutMs: 500,
    fields: [{ metric: "power", jsonPath, label: "Leistung", unit: "W" }],
    ...x,
  }) as any;

const lies = (c: string, p: string) => Object.values(Z.leseSystem(q(c, p)).doc)[0];

test("Schreibweise ist in Server und Oberfläche gleich", () =>
  assert.equal(
    readFileSync("src/systeme/ausdruck.ts", "utf8"),
    readFileSync("../web/src/systeme/ausdruck.ts", "utf8"),
  ));

test("Adressen mit üblichem Port", () => {
  for (const [a, e, b] of [
    ["iobroker", "192.168.1.5", "http://192.168.1.5:8093"],
    ["openhab", "haus", "http://haus:8080"],
    ["openhab", "https://oh.example.org/rest/", "https://oh.example.org"],
    ["openhab", "http://oh:80", "http://oh"],
    ["iobroker", "mqtt://x", ""],
    ["iobroker", "a b", ""],
  ] as const) {
    assert.equal(Zu.basis(a, e), b);
  }
});

test("Ausdrücke: Kennungen mit Minus und Raute, Rechnungen nur in Klammern", () => {
  assert.deepEqual(A.zerlege(M, "iobroker"), [{ vz: 1, id: M }]);
  assert.deepEqual(
    A.zerlege(`[${M}] - [a.0.b]`, "iobroker").map((t) => [t.vz, t.id]),
    [
      [1, M],
      [-1, "a.0.b"],
    ],
  );

  assert.deepEqual(
    A.zerlege("-PV_Leistung + B", "openhab").map((t) => [t.vz, t.id]),
    [
      [-1, "PV_Leistung"],
      [1, "B"],
    ],
  );

  for (const [s, a] of [
    ["", "iobroker"],
    ["a.0.x - b.0.y", "iobroker"],
    ["[a.0.b", "iobroker"],
    ["A * 2", "openhab"],
  ] as const) {
    assert.throws(() => A.zerlege(s, a), undefined, s);
  }
});

test("Werte lesen, in FLUX-Einheiten und nie still 0", async () => {
  assert.equal(lies("iobroker", M), 1250);
  assert.equal(lies("openhab", "PV_Leistung"), 3200);
  assert.equal(lies("openhab", "Alt_Leistung - PV_Leistung"), 88 - 3200);
  assert.equal(lies("iobroker", `-[${M}]`), -1250);
  for (const [s, p] of [
    ["iobroker", "shelly.0.weg.x"],
    ["openhab", "Leer"],
    ["openhab", "GibtEsNicht"],
  ]) {
    assert.throws(() => lies(s, p), undefined, p);
  }

  iob.setze(M, 2000);
  await warte(() => lies("iobroker", M) === 2000, "neuer Wert kommt an");
  iob.setze(M, 2000, true, 0x42);
  await warte(() => {
    try {
      lies("iobroker", M);
      return false;
    } catch {
      return true;
    }
  }, "nicht verbunden heißt kein Wert");

  iob.setze(M, 1250);
  await warte(() => {
    try {
      return lies("iobroker", M) === 1250;
    } catch {
      return false;
    }
  });
});

test("Geräte vorschlagen, Schlösser nie", async () => {
  const i = schlageVor(await Z.entitaeten("iobroker"), "iobroker");
  const netz = i.find((v) => v.rolle === "grid")!;
  assert.equal(netz.name, "Stromzähler");
  assert.equal(netz.raum, "Wohnzimmer");
  assert.deepEqual(
    netz.quelle.fields!.map((f) => [f.metric, f.jsonPath.split(".").pop()]),
    [
      ["power", "InstantPower"],
      ["gridInTotal", "Bezug"],
      ["gridOutTotal", "Einspeisung"],
    ],
  );

  assert.equal(netz.quelle.connection, "iobroker");
  assert.equal(i.find((v) => v.name === "Umwälzpumpe")!.quelle.haSchalter, "sonoff.0.Pumpe.POWER");
  const o = schlageVor(await Z.entitaeten("openhab"), "openhab");
  assert.equal(o.find((v) => v.rolle === "pv")!.name, "PV-Anlage Süd");
  for (const s of ["iobroker", "openhab"] as const) {
    assert.ok(!(await Z.entitaeten(s)).some((e) => /TUER|Tuer/.test(e.id)), s);
  }
});

test("Hausgeräte: Rollladen, Licht, Fenster und Thermostat in der Richtung von FLUX", async () => {
  const k = kandidaten(await Z.entitaeten("iobroker"), { homematic: false, hue: false }, "iobroker");
  assert.deepEqual(Object.fromEntries(k.map((x) => [x.id.split(".")[2], x.art])), {
    ABC: "heizung",
    JAL: "rollladen",
    Lampe: "licht",
    FENSTER: "kontakt",
    Pumpe: "schalter",
  });

  const haGeraete = k.map((x) => x.id);
  const h = leseHaus({ hubTyp: "iobroker", haGeraete } as any, await Z.entitaeten("iobroker"));
  const w = (d: string) => h.hub.subDevices.find((x) => x.datapoint === d)?.wert;
  assert.equal(w("shutterLevel"), 0);
  assert.equal(w("windowState"), true);
  assert.equal(w("setPointTemperature"), 22);
  assert.equal(h.licht.subDevices[0].brightness, 40);
  assert.equal(w("actualTemperature"), 21.4);
  const id = h.hub.subDevices.find((x) => x.datapoint === "shutterLevel")!.id;
  for (const [wert, val] of [
    [100, 0],
    [30, 70],
  ] as const) {
    assert.ok((await schalteHaus(haGeraete, id, wert, "iobroker")).ok);
    assert.deepEqual(iob.schreiben.at(-1), { id: "hm-rpc.0.JAL.1.LEVEL", val, ack: false });
  }

  assert.ok((await schalteHaus(haGeraete, id, "stop", "iobroker")).ok);
  assert.equal(iob.schreiben.at(-1)!.id, "hm-rpc.0.JAL.1.STOP");
  assert.ok((await schalteLicht(haGeraete, "hue.0.Lampe.bri", true, 60, undefined, undefined, "iobroker")).ok);
  assert.equal(iob.schreiben.at(-1)!.val, 60);
  const o = await Z.entitaeten("openhab");
  const g = ["Rollladen", "Heizung_Soll", "Lampe", "Fenster"];
  const l = leseHaus({ hubTyp: "openhab", haGeraete: g } as any, o).hub.subDevices;
  assert.equal(l.find((x) => x.datapoint === "shutterLevel")!.wert, 30);
  assert.equal(l.find((x) => x.datapoint === "setPointTemperature")!.room, "Wohnzimmer");
  assert.ok((await schalteHaus(g, l.find((x) => x.datapoint === "shutterLevel")!.id, 80, "openhab")).ok);
  assert.deepEqual(oh.befehle.at(-1), ["Rollladen", "80"]);
});

test("Schalten: nur Ausgewähltes, nie ein Schloss", async () => {
  assert.equal(await switchSource(q("iobroker", M, { haSchalter: "sonoff.0.Pumpe.POWER" }), 0, true), true);
  assert.deepEqual(iob.schreiben.at(-1), { id: "sonoff.0.Pumpe.POWER", val: true, ack: false });
  assert.equal(await switchSource(q("openhab", "Pumpe", { haSchalter: "Pumpe" }), 0, true), true);
  assert.deepEqual(oh.befehle.at(-1), ["Pumpe", "ON"]);
  const n = iob.schreiben.length;
  const m = oh.befehle.length;
  for (const [s, i] of [
    ["iobroker", "hm-rpc.0.TUER.1.STATE"],
    ["iobroker", "hm-rpc.0.TUER.1.LOCK"],
    ["iobroker", M],
    ["openhab", "Tuer_Auf"],
    ["openhab", "Nichts"],
  ]) {
    assert.equal(await switchSource(q(s, M, { haSchalter: i }), 0, true), false, i);
  }

  assert.equal(iob.schreiben.length, n);
  assert.equal(oh.befehle.length, m);
});

test("Senken: Werte hin, freigegebene Befehle zurück, Abgewähltes verschwindet", async () => {
  P.setSources([
    q("iobroker", M, { id: "von_iob", label: "Aus ioBroker" }),
    q("openhab", "PV_Leistung", { id: "von_oh", label: "PV", role: "pv" }),
  ]);
  for (const s of P.getSources()) await readSource(s);
  const b = baueBefehle(new Set(["haus", "von_iob", "von_oh"]));
  for (const a of Zu.RESTSYSTEME) Zu.speichere(a, { senden: true, bedienung: b.map((x) => x.id) });
  X.AUSGANG.iobroker.starte();
  X.AUSGANG.openhab.starte();
  await warte(
    () => X.AUSGANG.iobroker.verbunden && X.AUSGANG.openhab.verbunden,
    `${X.AUSGANG.iobroker.fehler} ${X.AUSGANG.openhab.fehler}`,
  );
  assert.ok(iob.objekte["0_userdata.0.flux.von_oh"]);
  assert.ok(!iob.objekte["0_userdata.0.flux.von_iob"], "was von dort kommt, geht nicht zurück");
  assert.ok(oh.items.some((i) => i.name === "FLUX_von_iob"));
  assert.ok(!oh.items.some((i) => i.name === "FLUX_von_oh"));
  assert.equal(iob.objekte["0_userdata.0.flux.von_oh.leistung"].common.role, "value.power");
  assert.equal(oh.items.find((i) => i.name === "FLUX_von_iob_leistung").type, "Number:Power");
  assert.match(oh.items.find((i) => i.name === "FLUX_haus_strompreis").state, /^[\d.]+$|UNDEF/);
  assert.ok(!(await Z.entitaeten("iobroker")).some((e) => e.id.includes(".flux.")), "Eigenes nicht wieder einlesen");
  Zu.speichere("iobroker", { ohne: ["von_oh"] });
  X.AUSGANG.iobroker.starte();
  await warte(
    () => !iob.objekte["0_userdata.0.flux.von_oh"] && !iob.objekte["0_userdata.0.flux.von_oh.leistung"],
    "entfernt",
  );
  const r = await X.AUSGANG.openhab.raeume();
  assert.ok(r.ok);
  assert.ok(!oh.items.some((i) => i.name.startsWith("FLUX")));
});

test("Befehle von dort schalten über FLUX, nur wenn freigegeben, und Altes wird nicht nachgeholt", async () => {
  P.setSources([
    q("openhab", "PV_Leistung", { id: "garten", label: "Garten", switchable: true, haSchalter: "Pumpe" }),
    q("iobroker", M, { id: "keller", label: "Keller", switchable: true, haSchalter: "sonoff.0.Pumpe.POWER" }),
  ]);
  for (const s of P.getSources()) await readSource(s);
  const menge = new Set(["haus", "garten", "keller"]);
  const von = (g: string) => baueBefehle(menge, g === "garten" ? "iobroker" : "openhab").find((x) => x.geraet === g)!;
  assert.ok(von("garten") && von("keller"));
  assert.ok(
    !baueBefehle(menge, "openhab").some((x) => x.geraet === "garten"),
    "was openHAB selbst schaltet, bietet FLUX dort nicht an",
  );
  const pfad = `0_userdata.0.flux.garten.${von("garten").id}`;
  const item = `FLUX_keller_${von("keller").id}`;
  iob.objekte[pfad] = {};
  iob.setze(pfad, true, false);
  const vorher = oh.befehle.length;
  Zu.speichere("iobroker", { ohne: [], bedienung: [von("garten").id] });
  Zu.speichere("openhab", { senden: true, bedienung: [von("keller").id] });
  X.AUSGANG.iobroker.starte();
  X.AUSGANG.openhab.starte();
  await warte(
    () => iob.werte[pfad]?.ack === true && oh.stroeme.size > 0 && oh.items.some((i) => i.name === item),
    "angelegt",
  );
  assert.equal(oh.befehle.length, vorher, "ein alter Befehl wird nicht ausgeführt");
  await new Promise((r) => setTimeout(r, 2300));
  iob.setze(pfad, true, false);
  await warte(() => oh.befehle.length > vorher, "Befehl aus ioBroker");
  assert.deepEqual(oh.befehle.at(-1), ["Pumpe", "ON"]);
  await warte(() => iob.werte[pfad].ack === true, "bestätigt");
  const n = iob.schreiben.length;
  oh.melde(item, "ON");
  await warte(
    () => iob.schreiben.slice(n).some((x) => x.id === "sonoff.0.Pumpe.POWER" && x.val === true),
    "Befehl aus openHAB",
  );
  Zu.speichere("openhab", { bedienung: [] });
  const k = iob.schreiben.length;
  oh.melde(item, "OFF");
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(!iob.schreiben.slice(k).some((x) => x.id === "sonoff.0.Pumpe.POWER"), "entzogen heißt gesperrt");
});

test("Ohne Administrator-Token erklärt FLUX, was openHAB fehlt", async () => {
  Zu.speichere("openhab", { token: "", senden: true });
  X.AUSGANG.openhab.starte();
  await warte(() => X.AUSGANG.openhab.fehler);
  assert.match(X.AUSGANG.openhab.stand().fehler!.tun!, /Administrator/);
  X.AUSGANG.openhab.stoppe();
});

test("Falsches Passwort: verständlich und ohne dauerndes Nachfragen", async () => {
  await assert.rejects(X.ABFRAGE.iobroker.pruefe({ ...Zu.zugang("iobroker"), passwort: "falsch" }), /HTTP 401/);
  assert.match(F.erklaere("HTTP 401: Invalid password or user name: system.user.flux").text, /Anmeldung/);
});

test("Ältere REST-API ohne Sammelschreiben", async () => {
  P.setSources([q("openhab", "PV_Leistung", { id: "von_oh", label: "PV", role: "pv" })]);
  await readSource(P.getSources()[0]);
  const alt = await ioBroker({ bulk: false });
  Zu.speichere("iobroker", { adresse: alt.adresse, benutzer: "", passwort: "", ohne: [] });
  X.AUSGANG.iobroker.starte();
  await warte(() => X.AUSGANG.iobroker.verbunden);
  try {
    assert.equal(typeof alt.werte["0_userdata.0.flux.von_oh.leistung"]?.val, "number");
    assert.equal(alt.werte["0_userdata.0.flux.von_oh.leistung"].ack, true);
  } finally {
    X.AUSGANG.iobroker.stoppe();
    alt.server.closeAllConnections();
    alt.server.close();
  }
});

test("Fehler: Satz, Rat und Originalmeldung getrennt", () => {
  for (const [m, text, tun] of [
    ["connect EHOSTUNREACH 192.168.1.9:80", /192\.168\.1\.9/, /IP-Adresse/],
    ["HTTP 404", /kennt diesen Pfad/, /Update/],
    ["Unexpected token '<', \"<!DOCTYPE\" is not valid JSON", /JSON/, /rpc/],
    ["sensor.x gibt es in Home Assistant nicht", /nicht mehr/, /umbenannt/],
    ["self-signed certificate", /Zertifikat/, /http:/],
    ["getaddrinfo ENOTFOUND shelly.local", /„shelly.local“/, /IP/],
    ["keine Verbindung zu openHAB", /openHAB/, /Quellen/],
    ["timeout", /keine Antwort/, /Strom/],
  ] as const) {
    const u = F.erklaere(m);
    assert.match(u.text, text, m);
    assert.match(u.tun!, tun, m);
    assert.equal(u.technisch, m);
    assert.ok(!u.text.includes("$") && !u.tun!.includes("$"), m);
  }

  assert.match(
    F.erklaere("timeout", { url: "http://192.168.1.50/status" }).text,
    /^Unter 192\.168\.1\.50 kommt keine Antwort/,
  );
  assert.equal(F.erklaere("Eigener Satz").text, "Eigener Satz.");
});
