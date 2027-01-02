// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Vorlauf im eingeschwungenen Heizbetrieb, aus aufgezeichneten Werten.
import "./hilfen.js";
import assert from "node:assert/strict";
import { after, test } from "node:test";

const db = await import("../src/db.js");
const { messeVorlauf } = await import("../src/waerme/vorlaufMessung.js");

after(() => {
  db.schliesse();
  setTimeout(() => process.exit(process.exitCode ?? 0), 300);
});

const p = (n: number) => String(n).padStart(2, "0");
const jetzt = new Date(2026, 0, 20, 12).getTime();

const iso = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:00`;
};

const wp = (id: string, mitSoll = true) =>
  ({
    id,
    label: "WP",
    role: "consumer",
    deviceType: "heatpump",
    url: "",
    fields: mitSoll ? [{ metric: "info", jsonPath: "x", label: "Ziel", zweck: "vorlaufSoll" }] : [],
  }) as any;

const schreibe = (id: string, ab: number, minuten: number, w: (m: number) => Record<string, number>) => {
  for (let m = 0; m < minuten; m += 5) db.saveDeviceData(id, iso(ab + m * 60_000), w(m));
};

const heizt = {
  Vorlauftemperatur: 28,
  Rücklauftemperatur: 24,
  Kompressorfrequenz: 30,
  _ModusCode: 1,
  Abtauung: 0,
  Außentemperatur: 5,
  Volumenstrom: 18,
  Ziel: 27,
};

const aus = { ...heizt, Vorlauftemperatur: 22, Kompressorfrequenz: 0 };

test("Vorlauf: Anlauf, Warmwasser, Abtauung und Stillstand zählen nicht", () => {
  const tag = jetzt - 86400_000;
  schreibe("a", tag, 60, () => aus);
  schreibe("a", tag + 3600_000, 300, (m) => ({
    ...heizt,
    Vorlauftemperatur: m < 30 ? 20 : 28,
    Rücklauftemperatur: m < 30 ? 18 : 24,
    ...(m === 100
      ? { Abtauung: 1, Vorlauftemperatur: 15 }
      : m === 105
        ? { Vorlauftemperatur: 18, Rücklauftemperatur: 17 }
        : {}),
  }));

  schreibe("a", tag + 6 * 3600_000, 120, () => ({
    ...heizt,
    Vorlauftemperatur: 52,
    Rücklauftemperatur: 46,
    _ModusCode: 2,
  }));

  const m = messeVorlauf(wp("a"), jetzt)!;
  assert.deepEqual(
    [m.vorlauf, m.spreizung, m.abweichung, m.durchfluss, m.tage, m.punkte],
    [28, 4, 1, 18, 1, [{ aussen: 5, vorlauf: 28 }]],
  );
  assert.equal(messeVorlauf(wp("a", false), jetzt)!.abweichung, null);
});

test("Vorlauf: zu wenig oder zu alte Werte ergeben nichts", () => {
  schreibe("b", jetzt - 86400_000, 120, () => heizt);
  assert.equal(messeVorlauf(wp("b"), jetzt), null);
  schreibe("c", jetzt - 30 * 86400_000, 600, () => heizt);
  assert.equal(messeVorlauf(wp("c"), jetzt), null);
});
