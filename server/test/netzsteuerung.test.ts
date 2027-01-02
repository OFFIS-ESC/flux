// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Steuerbefehle des Netzbetreibers: Einspeisung begrenzen (§ 9 EEG) und Bezug
// überwachen (§ 14a EnWG). Die Regelung läuft hier gegen nachgebildete Wechselrichter.
import "./hilfen.js";
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";

const L = await import("../src/strom/lppControl.js");
const E = await import("../src/strom/eebus.js");
const M = await import("../src/strom/lpcMonitor.js");
const db = await import("../src/db.js");
const N = await import("../src/anlage/netz.js");
const START = new Date(2026, 5, 1, 12).getTime();

interface WR {
  nenn: number;
  sonne: number;
  ist: number;
  prozent: number;
  messbar: boolean;
}

let wr: Record<string, WR> = {};
let gesendet: Array<[string, number]> = [];
let kaputt = false;

globalThis.fetch = (async (_u: string, o: any) => {
  if (kaputt) throw new Error("nicht erreichbar");
  const d = JSON.parse(new URLSearchParams(o.body).get("data")!);
  wr[d.serial].prozent = d.limit_value;
  gesendet.push([d.serial, d.limit_value]);
  return new Response("{}");
}) as any;

L.setIstLeistungProvider((id) => (wr[id].messbar ? wr[id].ist : 0));
E.setLppUmsetzung((aktiv, w) => L.setLppLimit(aktiv, w));

// sek Sekunden Betrieb, geregelt wird alle zehn. Wechselrichter folgen träge.
async function betrieb(sek: number, haus: number, netzOk = true): Promise<number[]> {
  const ein: number[] = [];
  for (let t = 0; t < sek; t++) {
    for (const x of Object.values(wr)) x.ist += 0.3 * (Math.min(x.sonne, (x.nenn * x.prozent) / 100) - x.ist);
    const e = Object.values(wr).reduce((s, x) => s + x.ist, 0) - haus;
    ein.push(e);
    if (t % 10 === 0) await L.regelLpp(netzOk ? -e : null);
    mock.timers.tick(1000);
  }

  return ein;
}

const hoechste = (l: number[], letzte = 60) => Math.max(...l.slice(-letzte));

function aufbau(anlagen: Array<Partial<WR> & { nenn: number; sonne: number }>, nennBekannt = true, scharf = true) {
  wr = Object.fromEntries(anlagen.map((a, i) => [`w${i}`, { ist: a.sonne, prozent: 100, messbar: true, ...a }]));
  L.setLppControlConfig({ enabled: false });
  L.setLppLimit(false, 0);
  L.setLppControlConfig({
    enabled: true,
    scharf,
    reserveW: 100,
    inverter: anlagen.map((a, i) => ({
      id: `${START}-${nr}-${i}`,
      name: `w${i}`,
      typ: "opendtu",
      nennleistungW: nennBekannt ? a.nenn : 0,
      sourceId: `w${i}`,
      opendtuKanal: "http",
      opendtuHttpUrl: "http://dtu",
      opendtuSerial: `w${i}`,
    })) as any,
  });

  nr++;
  gesendet = [];
}

let nr = 0;

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: START });
  kaputt = false;
});

test("§ 9: Die Einspeisung bleibt unter der Grenze und nutzt sie weitgehend aus", async () => {
  aufbau([{ nenn: 10000, sonne: 7000 }]);
  L.setLppLimit(true, 3000);
  const e = await betrieb(300, 500);
  assert.ok(hoechste(e) <= 3000, `${hoechste(e)}`);
  assert.ok(Math.min(...e.slice(-60)) > 2300, `${Math.min(...e.slice(-60))}`);
});

test("§ 9: funktioniert auch ohne eingetragene Nennleistung", async () => {
  aufbau([{ nenn: 10000, sonne: 7000 }], false);
  L.setLppLimit(true, 3000);
  const e = await betrieb(300, 500);
  assert.ok(hoechste(e, 200) <= 3000, `${hoechste(e, 200)}`);
});

test("§ 9: Reicht ein Wechselrichter nicht, folgt der nächste", async () => {
  aufbau([
    { nenn: 3000, sonne: 2500 },
    { nenn: 8000, sonne: 6000 },
  ]);
  L.setLppLimit(true, 2000);
  const e = await betrieb(300, 0);
  assert.ok(hoechste(e) <= 2000, `${hoechste(e)}`);
  assert.ok(wr.w0.prozent < 100 && wr.w1.prozent < 60);
});

test("§ 9: Grenze null und ein Wechselrichter ohne Messwert", async () => {
  aufbau([
    { nenn: 3000, sonne: 2500 },
    { nenn: 5000, sonne: 4000, messbar: false },
  ]);
  L.setLppLimit(true, 0);
  const e = await betrieb(300, 0);
  assert.ok(hoechste(e) <= 60, `${hoechste(e)}`);
});

test("§ 9: Steigt der Verbrauch im Haus, darf wieder mehr erzeugt werden", async () => {
  aufbau([{ nenn: 10000, sonne: 9000 }]);
  L.setLppLimit(true, 2000);
  await betrieb(200, 300);
  const vorher = wr.w0.ist;
  const e = await betrieb(400, 3300);
  assert.ok(wr.w0.ist > vorher + 2300, `${wr.w0.ist}`);
  assert.ok(hoechste(e, 300) <= 2050, `${hoechste(e, 300)}`);
});

test("§ 9: Ohne frische Netzmessung gilt die Grenze für die Erzeugung", async () => {
  aufbau([
    { nenn: 3000, sonne: 3000 },
    { nenn: 8000, sonne: 7000 },
  ]);
  L.setLppLimit(true, 2500);
  await betrieb(100, 0, false);
  assert.ok(wr.w0.ist + wr.w1.ist <= 2500, `${wr.w0.ist + wr.w1.ist}`);
});

test("§ 9: Nach der Aufhebung laufen alle wieder voll", async () => {
  aufbau([{ nenn: 10000, sonne: 7000 }]);
  L.setLppLimit(true, 1000);
  await betrieb(60, 0);
  L.setLppLimit(false, 0);
  await betrieb(60, 0);
  assert.equal(wr.w0.prozent, 100);
  assert.ok(wr.w0.ist > 6900);
});

test("§ 9: Im Probelauf wird nichts gesendet, beim Scharfschalten sofort", async () => {
  aufbau([{ nenn: 10000, sonne: 7000 }], true, false);
  L.setLppLimit(true, 3000);
  await betrieb(60, 0);
  assert.deepEqual(gesendet, []);
  L.setLppControlConfig({ scharf: true });
  await betrieb(11, 0);
  assert.ok(gesendet.length > 0);
  assert.ok(wr.w0.prozent < 100);
});

test("§ 9: Wird die Umsetzung ausgeschaltet, bleibt nichts gedrosselt", async () => {
  aufbau([{ nenn: 10000, sonne: 7000 }]);
  L.setLppLimit(true, 1000);
  await betrieb(60, 0);
  assert.ok(wr.w0.prozent < 20);
  L.setLppControlConfig({ enabled: false });
  await new Promise((ok) => setImmediate(ok));
  assert.equal(wr.w0.prozent, 100);
});

test("§ 9: Ein gescheiterter Befehl wird wiederholt", async () => {
  aufbau([{ nenn: 10000, sonne: 7000 }]);
  L.setLppLimit(true, 3000);
  kaputt = true;
  await betrieb(30, 0);
  assert.equal(wr.w0.prozent, 100);
  kaputt = false;
  assert.ok(hoechste(await betrieb(120, 0)) <= 3000);
});

test("Befristetes Limit läuft ab, auch wenn die Anbindung aus ist", () => {
  for (const enabled of [true, false]) {
    E.setEebusConfig({ enabled });
    E.applyIncomingLimit("lpp", true, 2000, 600);
    mock.timers.tick(599_000);
    E.tickEebus();
    assert.ok(E.getEebusState().lpp.aktiv);
    mock.timers.tick(2000);
    E.tickEebus();
    assert.ok(!E.getEebusState().lpp.aktiv);
    assert.ok(!L.getLppRegelStatus().limitAktiv);
  }
});

test("Ausschalten der Anbindung hebt Limits auf", () => {
  E.setEebusConfig({ enabled: true });
  E.applyIncomingLimit("lpc", true, 4200, null);
  E.applyIncomingLimit("lpp", true, 0, null);
  assert.ok(L.getLppRegelStatus().limitAktiv);
  E.setEebusConfig({ enabled: false });
  const s = E.getEebusState();
  assert.ok(!s.lpc.aktiv && !s.lpp.aktiv && !L.getLppRegelStatus().limitAktiv);
});

test("Ein Limit übersteht den Neustart, ein abgelaufenes nicht", () => {
  E.setEebusConfig({ enabled: true, lppFailsafe: { wert: 0, dauerSek: 7200 } });
  const neustart = (minuten: number) => {
    const g = db.getSettingRaw("eebusLimits")!;
    E.applyIncomingLimit("lpp", false, 0, null);
    db.setSettingRaw("eebusLimits", g);
    mock.timers.tick(minuten * 60_000);
    E.stelleLimitsWiederHer();
    return E.getEebusState().lpp;
  };

  E.applyIncomingLimit("lpp", true, 1800, 3600);
  const l = neustart(10);
  assert.ok(l.aktiv);
  assert.equal(l.wert, 1800);
  assert.equal(l.dauerSek, 3000);
  assert.equal(L.getLppRegelStatus().limitW, 1800);
  assert.ok(!neustart(51).aktiv);
  E.applyIncomingLimit("lpp", true, 1500, null);
  assert.equal(neustart(30).dauerSek, 5400); // unbefristet: höchstens Failsafe-Dauer
  E.applyIncomingLimit("lpp", false, 0, null);
  assert.ok(!neustart(1).aktiv);
});

test("Ausbleibender Heartbeat fällt auch bei getrennter Verbindung auf", () => {
  E.setEebusConfig({ enabled: true });
  E.setConnectionState(true);
  E.applyIncomingHeartbeat();
  E.tickEebus();
  assert.ok(!E.getEebusState().failsafeAktiv);
  E.setConnectionState(false);
  mock.timers.tick(301_000);
  E.tickEebus();
  assert.ok(E.getEebusState().failsafeAktiv);
  E.applyIncomingHeartbeat();
  assert.ok(!E.getEebusState().failsafeAktiv);
});

test("§ 14a: Mindestleistung nach Zahl der Geräte", () => {
  assert.deepEqual(
    [0, 1, 2, 3, 9, 12].map((n) => M.berechneteMindestleistungW(n).w),
    [0, 4200, 7560, 10500, 19320, 24990],
  );
});

test("§ 14a: Überwachung meldet Warnung und Überschreitung, auch bei null Watt", () => {
  let p = 0;
  M.setLpcIstLeistungProvider(() => p);
  M.setLpcMonitorConfig({
    enabled: true,
    warnschwelleProzent: 90,
    steuve: [{ id: "a", name: "Wallbox", sourceId: "x" }] as any,
  });

  const st = (w: number, limit: number, aktiv = true) => {
    p = w;
    return M.getLpcMonitorStatus(aktiv, limit).status;
  };
  assert.deepEqual(
    [st(3000, 4200), st(3800, 4200), st(4300, 4200), st(9000, 4200, false), st(100, 0), st(0, 0)],
    ["ok", "warnung", "ueberschreitung", "kein-limit", "ueberschreitung", "ok"],
  );
  assert.equal(M.getLpcMonitorStatus(true, 4200).abweichungBerechnetW, 0);
});

const anlage = (mehr: object = {}, box: object = {}, wr: object[] = []) =>
  db.setSettingRaw(
    "anlage",
    JSON.stringify({
      version: 1,
      bestaetigt: true,
      gebaeude: {},
      teile: [
        {
          id: "wp",
          art: "waermepumpe",
          name: "Wärmepumpe",
          status: "betrieb",
          werte: {},
          ziele: [],
          quellen: ["q_wp"],
        },
        { id: "wb", art: "wallbox", name: "Wallbox", status: "betrieb", werte: {}, ziele: [], quellen: ["q_wb"] },
        { id: "kl", art: "klima", name: "Klimaanlage", status: "geplant", werte: {}, ziele: [] },
        {
          id: "pv",
          art: "pv",
          name: "Dach Süd",
          status: "betrieb",
          werte: { kwp: 10, ...mehr },
          ziele: wr.length ? [{ zu: "w" }] : [],
          quellen: ["a"],
        },
        ...wr,
        {
          id: "sb",
          art: "steuerbox",
          name: "Steuerbox",
          status: "betrieb",
          werte: { begrenzt: "beides", ...box },
          ziele: ["wp", "wb", "kl", "pv"].map((zu) => ({ zu })),
        },
      ],
    }),
  );

test("Gebäude & Anlagen: Bei der Steuerbox angekreuzte Geräte ersetzen die eigene Liste", () => {
  M.setLpcMonitorConfig({
    enabled: true,
    warnschwelleProzent: 90,
    steuve: [{ id: "alt", name: "Alt", sourceId: "x" }] as any,
  });

  M.setLpcIstLeistungProvider(() => 111);
  M.setLpcTeilLeistungProvider((id) => (id === "wp" ? 3000 : id === "wb" ? 2000 : null));
  db.setSettingRaw("anlage", "");
  let s = M.getLpcMonitorStatus(true, 4200);
  assert.deepEqual([s.ausAnlage, s.summeW, s.berechnetesLimitW], [false, 111, 4200]);
  anlage();
  s = M.getLpcMonitorStatus(true, 4200);
  assert.deepEqual(
    s.einzel.map((x) => x.name),
    ["Wärmepumpe", "Wallbox"],
  );
  assert.deepEqual(
    [s.ausAnlage, s.summeW, s.berechnetesLimitW, s.mindestAusAnlage, s.status],
    [true, 5000, 7560, false, "ueberschreitung"],
  );
  anlage({}, { mindest: 8 });
  s = M.getLpcMonitorStatus(true, 8000);
  assert.deepEqual([s.berechnetesLimitW, s.mindestAusAnlage, s.abweichungBerechnetW], [8000, true, 0]);
  anlage({}, { begrenzt: "einspeisung", mindest: 8 });
  s = M.getLpcMonitorStatus(true, 4200);
  assert.deepEqual([s.ausAnlage, s.berechnetesLimitW], [false, 4200]);
  assert.equal(N.netzvorgabe().einspeisung.length, 1);
});

test("Gebäude & Anlagen: Name und Nennleistung des Wechselrichters gehen vor, die Modulleistung zählt nicht", () => {
  const inv = { id: "i", name: "Growatt", typ: "growatt", nennleistungW: 5000, sourceId: "a" } as any;
  const w = { id: "w", art: "wechselrichter", name: "WR", status: "betrieb", werte: { leistung: 6 }, ziele: [] };
  db.setSettingRaw("anlage", "");
  assert.deepEqual(L.mitAnlage(inv), inv);
  anlage();
  assert.deepEqual([L.mitAnlage(inv).name, L.mitAnlage(inv).nennleistungW], ["Dach Süd", 5000]);
  anlage({ wrleistung: 8 });
  assert.equal(L.mitAnlage(inv).nennleistungW, 8000);
  anlage({}, {}, [w]);
  assert.equal(L.mitAnlage(inv).nennleistungW, 6000);
  anlage({}, {}, [w, { id: "pv2", art: "pv", name: "Zwei", status: "betrieb", werte: {}, ziele: [{ zu: "w" }] }]);
  assert.equal(L.mitAnlage(inv).nennleistungW, 5000, "zwei Anlagen an einem Wechselrichter");
  assert.equal(L.mitAnlage({ ...inv, sourceId: undefined }).name, "Growatt");
  db.setSettingRaw("anlage", "");
});
