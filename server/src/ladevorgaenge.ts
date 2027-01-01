// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ladevorgänge zu Hause. evcc führt selbst Buch. Bei einer Wallbox aus Home Assistant leitet FLUX
// sie aus den Viertelstundenwerten ab, auch für übernommene vergangene Werte.

import { istSystem } from "./systeme/ausdruck.js";
import * as db from "./db.js";
import { bezugspreisVS, einspeiseWertEur, preisAm } from "./costs.js";
import { readEvccSessions, type EvccSession } from "./evcc.js";
import type { SourceConfig } from "./sources.js";
import type { Settings } from "./types.js";

type Ergebnis = { ok: boolean; error?: string; sessions: EvccSession[] };

// Ladevorgänge zu Hause, von evcc oder aus dem Verlauf einer Wallbox in Home Assistant.
export async function ladevorgaenge(src: SourceConfig): Promise<Ergebnis> {
  return istSystem(src.connection)
    ? { ok: true, sessions: ausVerlauf(src) }
    : readEvccSessions({ host: src.evccHost ?? "", loadpoint: src.evccLoadpoint });
}

const AB_KWH = 0.05,
  PAUSE = 5,
  KLEINSTE = 0.3,
  SLOT = 900_000; // je Viertelstunde, erlaubte Lücke, kleinster Vorgang

const zwischen = new Map<string, { am: number; l: EvccSession[] }>();

function ausVerlauf(src: SourceConfig): EvccSession[] {
  const z = zwischen.get(src.id);
  if (z && Date.now() - z.am < 300_000) return z.l;
  const q = db
    .getConsumerViertelstunden(src.id, "0000", "9999")
    .filter((x) => x.verbrauch >= AB_KWH)
    .map((x) => ({ ...x, ms: Date.parse(x.ts) }));
  const gruppen: Array<typeof q> = [];
  for (const x of q) {
    const g = gruppen.at(-1);
    if (g && x.ms - g.at(-1)!.ms <= PAUSE * SLOT) {
      g.push(x);
    } else {
      gruppen.push([x]);
    }
  }

  const tage = new Map<
    string,
    { s: Settings; spot: number[] | null; haus: Map<string, { verbrauch: number; eigen: number }> }
  >();
  const basis = db.loadSettings();
  const tag = (ms: number) => {
    const d = new Date(ms);
    const p = (n: number) => String(n).padStart(2, "0");
    const k = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    let t = tage.get(k);
    if (!t) {
      const g = db.dayBounds(k);
      t = {
        s: { ...basis, ...db.effectiveSettings(k) },
        spot: db.getSpotpreise(k)?.prices ?? null,
        haus: new Map(
          db
            .getViertelstunden(g.von, g.bis)
            .map((e) => [e.ts, { verbrauch: e.verbrauch, eigen: (e.verbrauchPv ?? 0) + (e.verbrauchSpeicher ?? 0) }]),
        ),
      };

      tage.set(k, t);
    }

    return t;
  };

  const l = gruppen.flatMap((g): EvccSession[] => {
    const kwh = g.reduce((n, x) => n + x.verbrauch, 0);
    if (kwh < KLEINSTE) return [];
    let sonne = 0,
      kosten = 0,
      bekannt = true;

    for (const x of g) {
      const start = new Date(x.ms - SLOT);
      const t = tag(x.ms - SLOT);
      const h = t.haus.get(x.ts);
      if (!h || !(h.verbrauch > 0)) {
        bekannt = false;
        continue;
      }
      // Eigener Strom verteilt sich auf alles, was gerade läuft. Er kostet die entgangene Einspeisevergütung.
      const teil = x.verbrauch * Math.min(1, h.eigen / h.verbrauch);
      sonne += teil;
      kosten += (x.verbrauch - teil) * bezugspreisVS(t.s, start, preisAm(t.spot, start)) + teil * einspeiseWertEur(t.s);
    }

    const sek = g.length * 900;
    const iso = (ms: number) => new Date(ms).toISOString();
    return [
      {
        created: iso(g[0].ms - SLOT),
        finished: iso(g.at(-1)!.ms),
        loadpoint: src.label,
        vehicle: "",
        chargedEnergy: Math.round(kwh * 100) / 100,
        chargeDurationS: sek,
        avgPowerW: Math.round((kwh * 3_600_000) / sek),
        ...(bekannt
          ? { solarPercentage: Math.round((sonne / kwh) * 1000) / 10, price: Math.round(kosten * 100) / 100 }
          : {}),
      },
    ];
  });

  zwischen.set(src.id, { am: Date.now(), l });
  return l;
}
