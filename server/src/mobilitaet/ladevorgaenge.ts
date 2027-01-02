// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ladevorgänge zu Hause. evcc führt selbst Buch. Bei einer Wallbox aus Home Assistant leitet FLUX
// sie aus den Viertelstundenwerten ab, auch für übernommene vergangene Werte.

import { istSystem } from "../gemeinsam/systeme/ausdruck.js";
import * as db from "../db.js";
import { bezugspreisVS, einspeiseWertEur, preisAm } from "../strom/costs.js";
import { readEvccSessions, type EvccSession } from "../geraete/evcc.js";
import type { SourceConfig } from "../quellen/sources.js";
import type { Settings } from "../types.js";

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
  const gemerkt = zwischen.get(src.id);
  if (gemerkt && Date.now() - gemerkt.am < 300_000) return gemerkt.l;
  const viertelstunden = db
    .getConsumerViertelstunden(src.id, "0000", "9999")
    .filter((x) => x.verbrauch >= AB_KWH)
    .map((x) => ({ ...x, ms: Date.parse(x.ts) }));
  const gruppen: Array<typeof viertelstunden> = [];
  for (const x of viertelstunden) {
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
    const datum = new Date(ms);
    const zweistellig = (n: number) => String(n).padStart(2, "0");
    const schluessel = `${datum.getFullYear()}-${zweistellig(datum.getMonth() + 1)}-${zweistellig(datum.getDate())}`;
    let tageswerte = tage.get(schluessel);
    if (!tageswerte) {
      const grenzen = db.dayBounds(schluessel);
      tageswerte = {
        s: { ...basis, ...db.effectiveSettings(schluessel) },
        spot: db.getSpotpreise(schluessel)?.prices ?? null,
        haus: new Map(
          db
            .getViertelstunden(grenzen.von, grenzen.bis)
            .map((e) => [e.ts, { verbrauch: e.verbrauch, eigen: (e.verbrauchPv ?? 0) + (e.verbrauchSpeicher ?? 0) }]),
        ),
      };

      tage.set(schluessel, tageswerte);
    }

    return tageswerte;
  };

  const ladevorgaenge = gruppen.flatMap((gruppe): EvccSession[] => {
    const kwh = gruppe.reduce((n, x) => n + x.verbrauch, 0);
    if (kwh < KLEINSTE) return [];
    let sonne = 0,
      kosten = 0,
      bekannt = true;

    for (const viertelstunde of gruppe) {
      const start = new Date(viertelstunde.ms - SLOT);
      const tageswerte = tag(viertelstunde.ms - SLOT);
      const haus = tageswerte.haus.get(viertelstunde.ts);
      if (!haus || !(haus.verbrauch > 0)) {
        bekannt = false;
        continue;
      }
      // Eigener Strom verteilt sich auf alles, was gerade läuft. Er kostet die entgangene Einspeisevergütung.
      const teil = viertelstunde.verbrauch * Math.min(1, haus.eigen / haus.verbrauch);
      sonne += teil;
      kosten +=
        (viertelstunde.verbrauch - teil) * bezugspreisVS(tageswerte.s, start, preisAm(tageswerte.spot, start)) +
        teil * einspeiseWertEur(tageswerte.s);
    }

    const sek = gruppe.length * 900;
    const iso = (ms: number) => new Date(ms).toISOString();
    return [
      {
        created: iso(gruppe[0].ms - SLOT),
        finished: iso(gruppe.at(-1)!.ms),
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

  zwischen.set(src.id, { am: Date.now(), l: ladevorgaenge });
  return ladevorgaenge;
}
