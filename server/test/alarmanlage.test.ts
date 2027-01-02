// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Alarmanlage der Homematic IP HCU: alte und neue Zonen, und was passiert, wenn noch ein Fenster offen ist.
// Dazu die Aufschlüsselung der Messreihen nach ihrer Herkunft.
import "./hilfen.js";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import https from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const db = await import("../src/db.js");
const C = await import("../src/geraete/ccu.js");
const E = await import("../src/betrieb/dataexport.js");
after(() => db.schliesse());

test("Scharf schalten: neue Zentralen bekommen PRESENCE und ABSENCE, offene Fenster verhindern es mit Namen", async (t) => {
  const o = mkdtempSync(path.join(tmpdir(), "flux-tls-"));
  const key = path.join(o, "k");
  const cert = path.join(o, "c");
  try {
    execFileSync(
      "openssl",
      ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "2", "-subj", "/CN=hcu"],
      { stdio: "ignore" },
    );
  } catch {
    return t.skip("openssl fehlt");
  }

  let neu = true,
    offen = false;
  const rufe: Array<[string, any]> = [];
  const s = https.createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (q, r) => {
    let b = "";
    q.on("data", (c) => {
      b += c;
    });

    q.on("end", () => {
      if (q.url!.endsWith("getCurrentState")) {
        return void r.end(
          JSON.stringify({
            devices: { D1: { label: "Fenster Küche" } },
            home: {
              functionalHomes: {
                SECURITY_AND_ALARM: neu
                  ? {
                      securityZoneActivationMode: "ACTIVATION_REQUEST_BASED",
                      securityZones: { PRESENCE: "a", ABSENCE: "b" },
                    }
                  : { securityZones: { INTERNAL: "a", EXTERNAL: "b" } },
              },
            },
          }),
        );
      }

      rufe.push([q.url!.split("/").at(-1)!, JSON.parse(b)]);
      if (neu && q.url!.endsWith("/setZonesActivation")) {
        r.statusCode = 400;
        return void r.end('{"errorCode":"UNKNOWN_GROUP"}');
      }
      r.end(offen ? JSON.stringify({ channelActivationProblems: { "D1:1": ["WINDOW_OPEN"] } }) : "{}");
    });
  });

  await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
  const c = {
    hubTyp: "hcu" as const,
    host: "127.0.0.1",
    port: (s.address() as AddressInfo).port,
    hcuAuthToken: "x",
    hcuSgtin: "y",
  };

  assert.deepEqual(await C.setAlarmModus(c, "vollschutz"), { ok: true });
  assert.deepEqual(rufe.at(-1), [
    "setExtendedZonesActivation",
    { zonesActivation: { PRESENCE: false, ABSENCE: true }, ignoreLowBat: true },
  ]);
  await C.setAlarmModus(c, "anwesenheit");
  assert.deepEqual(rufe.at(-1)![1].zonesActivation, { PRESENCE: true, ABSENCE: false });
  await C.setAlarmModus(c, "unscharf");
  assert.deepEqual(rufe.at(-1)![1].zonesActivation, { PRESENCE: false, ABSENCE: false });
  offen = true;
  const r = await C.setAlarmModus(c, "vollschutz");
  assert.equal(r.ok, false);
  assert.match(r.error!, /Fenster Küche/);
  assert.equal((await C.setAlarmModus(c, "unscharf")).ok, true, "unscharf geht immer");
  neu = false;
  offen = false;
  await C.setAlarmModus(c, "anwesenheit");
  assert.deepEqual(rufe.at(-1), ["setZonesActivation", { zonesActivation: { EXTERNAL: true, INTERNAL: false } }]);
  s.closeAllConnections();
  s.close();
});

test("Messreihen nach Quelle und Messwert, die größten zuerst", () => {
  for (let i = 10; i < 13; i++) db.saveDeviceData("wp", `2026-05-01T${i}:00:00`, { Vorlauf: i, Ruecklauf: i });
  db.saveDeviceData("luft", "2026-05-01T10:00:00", { CO2: 500 });
  db.saveDeviceData("luft", "2026-06-01T10:00:00", { CO2: 500 });
  const l = E.reihenUmfang("2026-05-01", "2026-05-31");
  assert.deepEqual(
    l.map((x) => [x.quelle, x.n, x.reihen.length]),
    [
      ["wp", 6, 2],
      ["luft", 1, 1],
    ],
  );

  for (const t of E.DATA_TABLES) assert.ok(E.DATA_TABLE_LABELS[t.table], `Name für ${t.table} fehlt`);
});
