// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Vergangene Werte aus Home Assistant übernehmen.
//
// Home Assistant hebt Stundenwerte dauerhaft auf. FLUX rechnet daraus die Viertelstunden für die
// Zeit VOR der eigenen Aufzeichnung. Eigene Werte bleiben immer unberührt. Eine Stunde wird
// gleichmäßig auf ihre vier Viertelstunden verteilt, innerhalb der Stunde stimmt der Verlauf also nicht.

import { meldungVon } from "../gemeinsam/fehlermeldung.js";
import * as db from "../db.js";
import { ersterWert, ineinem, loescheTage, loescheWerte, vergissWpTage, type ImportArt } from "../db/importe.js";
import { log } from "../betrieb/logger.js";
import { BRENNSTOFFE } from "../waerme/brennstoff.js";
import { slotEndIso } from "../poller/viertelstunden.js";
import type { SourceConfig } from "../quellen/sources.js";
import { zerlege } from "../gemeinsam/systeme/ausdruck.js";
import { frageHa } from "./eingang.js";

const STUNDE = 3_600_000;
const SLOT = 900_000;
const GRENZE_H = { kWh: 100, "m³": 20 } as Record<string, number>; // je Stunde, darüber ist es ein Zählerfehler
type Teile = Array<{ id: string; vz: number }>;

interface Spur {
  art: Exclude<ImportArt, "bilanz">;
  id: string;
  label: string;
  teile: Teile;
  faktor: number;
  mittel: boolean;
}

export interface Plan {
  netz: { ein: Teile; aus: Teile } | null;
  pv: Teile[];
  laden: Teile[];
  entladen: Teile[];
  spuren: Spur[];
  bilanzFehlt?: string;
}

const teile = (quelle: SourceConfig, metric: string): Teile =>
  (quelle.fields ?? [])
    .filter((f) => f.metric === metric)
    .slice(0, 1)
    .flatMap((f) => {
      try {
        const t = zerlege(f.jsonPath);
        return t.some((x) => x.attribut) ? [] : t.map((x) => ({ id: x.id, vz: x.vz }));
      } catch {
        return [];
      }
    });

const minus = (a: Teile, b: Teile): Teile => {
  const m = new Map(a.map((x) => [x.id, x.vz]));
  for (const x of b) m.set(x.id, (m.get(x.id) ?? 0) - x.vz);
  return [...m].filter(([, vz]) => vz !== 0).map(([id, vz]) => ({ id, vz }));
};

// Was lässt sich aus welchen Statistiken bilden?
export function planeImport(quellen: SourceConfig[]): Plan {
  const aktive = quellen.filter((s) => s.enabled !== false);
  const ha = aktive.filter((s) => s.connection === "homeassistant");
  const plan: Plan = { netz: null, pv: [], laden: [], entladen: [], spuren: [] };
  const spur = (s: SourceConfig, art: Spur["art"], t: Teile, x: Partial<Spur> = {}) => {
    if (t.length) plan.spuren.push({ art, id: s.id, label: s.label, teile: t, faktor: 1, mittel: false, ...x });
  };

  for (const quelle of ha) {
    const energieTeile = teile(quelle, "energyTotal");
    const leistungsTeile = teile(quelle, "power");
    spur(quelle, "waerme", teile(quelle, "heatTotal"));
    if (quelle.role === "pv") {
      spur(
        quelle,
        "pv",
        energieTeile.length ? energieTeile : leistungsTeile,
        energieTeile.length ? {} : { mittel: true, faktor: 0.001 },
      );
      if (energieTeile.length) plan.pv.push(energieTeile);
    } else if (quelle.role === "consumer" || quelle.role === "evcc") {
      spur(
        quelle,
        "verbrauch",
        energieTeile.length ? energieTeile : leistungsTeile,
        energieTeile.length ? {} : { mittel: true, faktor: 0.001 },
      );
    } else if (quelle.role === "acBattery") {
      const aus = teile(quelle, "energyReturnTotal");
      const ein = minus(energieTeile, aus);
      if (aus.length && ein.length) {
        plan.laden.push(ein);
        plan.entladen.push(aus);
        spur(quelle, "verbrauch", ein);
        spur(quelle, "verbrauch", aus, { id: `${quelle.id}::feedin` });
      }
    } else if (quelle.role === "batteryIn" && energieTeile.length) {
      plan.laden.push(energieTeile);
    } else if (quelle.role === "batteryOut" && energieTeile.length) {
      plan.entladen.push(teile(quelle, "energyReturnTotal").length ? teile(quelle, "energyReturnTotal") : energieTeile);
    } else if (quelle.role === "water") {
      const f = teile({ ...quelle, fields: (quelle.fields ?? []).filter((f) => f.zweck === "haupt") }, "info");
      spur(quelle, "wasser", f, { faktor: 1000, id: "" });
    } else if (quelle.role === "brennstoff" && (quelle.bsMessung ?? "zaehler") === "zaehler") {
      spur(
        quelle,
        "brennstoff",
        teile({ ...quelle, fields: (quelle.fields ?? []).filter((f) => f.zweck === "haupt") }, "info"),
        {
          faktor: BRENNSTOFFE[quelle.bsArt ?? "gas"]?.einheit === "l" ? 1000 : 1,
        },
      );
    }
  }

  // Die Hausbilanz stimmt nur, wenn Netz, PV und Speicher vollständig aus Home Assistant kommen.
  const netz = aktive.filter((s) => s.role === "grid" || s.role === "gridEmu");
  const ein = ha.filter((s) => s.role === "grid").flatMap((s) => teile(s, "gridInTotal"));
  const aus = ha.filter((s) => s.role === "grid").flatMap((s) => teile(s, "gridOutTotal"));
  const fremd = aktive.filter(
    (s) =>
      ["grid", "gridEmu", "pv", "acBattery", "batteryIn", "batteryOut"].includes(s.role) &&
      s.connection !== "homeassistant",
  );

  const kwhLos = ha.filter(
    (s) =>
      (s.role === "pv" && !teile(s, "energyTotal").length) ||
      (s.role === "acBattery" && !teile(s, "energyReturnTotal").length),
  );

  if (!netz.length) {
    plan.bilanzFehlt = "Es gibt noch keinen Netzanschluss.";
  } else if (!ein.length) {
    plan.bilanzFehlt = "Der Netzanschluss hat keinen Bezugszähler aus Home Assistant.";
  } else if (fremd.length) {
    plan.bilanzFehlt = `${fremd.map((s) => s.label).join(", ")} kommt nicht aus Home Assistant.`;
  } else if (kwhLos.length) {
    plan.bilanzFehlt = `${kwhLos.map((s) => s.label).join(", ")} hat keinen Zählerstand.`;
  } else {
    plan.netz = { ein, aus };
  }

  return plan;
}

// Eine Stunde nach denselben Regeln aufteilen wie die laufende Viertelstundenbilanz.
export function bilanz(ein: number, aus: number, pv: number, laden: number, entladen: number) {
  const nichtNegativ = (x: number) => Math.max(0, x);
  const verbrauch = nichtNegativ(pv + entladen - laden - aus + ein);
  const eingespeistBatt = nichtNegativ(Math.min(aus, entladen));
  const eigen = nichtNegativ(verbrauch - nichtNegativ(ein - laden));
  const verbrauchSpeicher = Math.min(eigen, nichtNegativ(entladen - eingespeistBatt));
  return {
    bezogen: ein,
    eingespeist: aus,
    verbrauch,
    eingespeistPv: aus - eingespeistBatt,
    eingespeistBatt,
    verbrauchPv: eigen - verbrauchSpeicher,
    verbrauchSpeicher,
    eingespeist42cPv: 0,
    eingespeist42cBatt: 0,
  };
}

// Zuwachs je Stunde. Fehlen Stunden, weil Home Assistant stillstand, steckt ihr Zuwachs im
// nächsten Wert und wird auf die Lücke verteilt. Zählerfehler fallen heraus.
export type Reihe = Map<number, number>;

// Statistik von Home Assistant in Werte je Stunde wandeln: Zuwachs bei Zählern, Mittelwert sonst.
export function lies(
  rows: Array<{ start: number | string; change?: number | null; mean?: number | null }>,
  vorher: number | null,
  mittel: boolean,
  einheit: string,
): { reihe: Reihe; letzter: number | null; verworfen: number } {
  const reihe: Reihe = new Map();
  let letzter = vorher;
  let verworfen = 0;
  for (const zeile of rows) {
    const beginn = typeof zeile.start === "number" ? zeile.start : Date.parse(zeile.start);
    if (!Number.isFinite(beginn)) continue;
    if (mittel) {
      if (zeile.mean != null && zeile.mean > 0) reihe.set(beginn, zeile.mean);
      letzter = beginn;
      continue;
    }

    if (zeile.change == null) continue;
    const stunden = letzter == null ? 1 : Math.max(1, Math.round((beginn - letzter) / STUNDE));
    const jeStunde = zeile.change / stunden;
    letzter = beginn;
    if (jeStunde > (GRENZE_H[einheit] ?? Infinity) || stunden > 24 * 31) {
      verworfen++;
      continue;
    }
    if (jeStunde >= 0)
      for (let i = 0; i < stunden; i++)
        reihe.set(beginn - i * STUNDE, (reihe.get(beginn - i * STUNDE) ?? 0) + jeStunde);
  }

  return { reihe, letzter, verworfen };
}

export interface HistStand {
  laeuft: boolean;
  anteil: number;
  monat: string | null;
  von: string | null;
  bis: string | null;
  ergebnis: Array<{ label: string; von: string }>;
  hinweise: string[];
  fehler: string | null;
  fertigAm: number | null;
}

let stand: HistStand = {
  laeuft: false,
  anteil: 0,
  monat: null,
  von: null,
  bis: null,
  ergebnis: [],
  hinweise: [],
  fehler: null,
  fertigAm: null,
};

interface Grenze {
  von: string;
  bis: string;
}

const lade = (): Record<string, Grenze> => {
  try {
    return JSON.parse(db.getSettingRaw("haHistorie") ?? "{}") ?? {};
  } catch {
    return {};
  }
};

const sichere = (g: Record<string, Grenze>) => db.setSettingRaw("haHistorie", JSON.stringify(g));

// Fortschritt der Übernahme und bereits übernommener Zeitraum.
export function historieStand(): HistStand & { uebernommen: Grenze | null } {
  const grenzen = Object.values(lade());
  return {
    ...stand,
    uebernommen: grenzen.length
      ? {
          von: grenzen.map((x) => x.von).sort()[0],
          bis: grenzen
            .map((x) => x.bis)
            .sort()
            .at(-1)!,
        }
      : null,
  };
}

// Bis wohin darf geschrieben werden? Nach einem früheren Import bis zu dessen Ende, sonst bis zum
// ersten eigenen Wert. Stehen vor dem früheren Import fremde Werte, gilt nur noch deren Anfang.
function grenze(g: Record<string, Grenze>, art: ImportArt, id: string, jetzt: string): string {
  const e = ersterWert(art, id);
  const alt = g[`${art}:${id}`];
  return alt && (!e || e >= alt.von) ? alt.bis : (e ?? jetzt);
}

const monat = (t: number) => {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
};

const folge = (t: number) => {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
};

const pause = () => new Promise((r) => setTimeout(r, 5));

// Vergangene Werte im Hintergrund übernehmen. Eigene Messungen werden nie überschrieben.
export function starteHistorie(): { ok: boolean; error?: string } {
  if (stand.laeuft) return { ok: false, error: "Die Übernahme läuft schon." };
  const plan = planeImport(db.loadSources());
  if (!plan.netz && !plan.spuren.length) {
    return { ok: false, error: "Es gibt noch keine Quelle aus Home Assistant mit einem Zähler." };
  }

  stand = {
    laeuft: true,
    anteil: 0,
    monat: null,
    von: null,
    bis: null,
    ergebnis: [],
    hinweise: plan.bilanzFehlt ? [`Die Hausbilanz lässt sich nicht nachbilden. ${plan.bilanzFehlt}`] : [],
    fehler: null,
    fertigAm: null,
  };

  void uebernimm(plan)
    .catch((e: any) => {
      stand.fehler = /timeout/.test(e?.message) ? "Home Assistant hat zu lange nicht geantwortet." : meldungVon(e);
      log.warn("homeassistant", `Übernahme der Vergangenheit abgebrochen: ${stand.fehler}`);
    })
    .finally(() => {
      stand.laeuft = false;
      stand.monat = null;
      stand.fertigAm = Date.now();
    });

  return { ok: true };
}

// Für die übernommenen Tage auch die CO₂-Bilanz nachrechnen.
async function bilanziereCo2(grenzen: Record<string, Grenze>, jetzt: string) {
  if (grenzen["bilanz:"]) {
    const b = grenzen["bilanz:"];
    const heute = jetzt.slice(0, 10);
    let n = 0;
    for (const tag of db.getViertelstundenTage()) {
      if (tag < b.von.slice(0, 10) || tag > b.bis.slice(0, 10) || tag >= heute) continue;
      db.rebuildHistoryFromViertelstunden(tag, true);
      if (++n % 60 === 0) await pause();
    }
  }
}

async function uebernimm(plan: Plan): Promise<void> {
  const mittelIds = new Set(plan.spuren.filter((s) => s.mittel).flatMap((s) => s.teile.map((t) => t.id)));
  const statistik = [
    ...new Set(
      [
        ...(plan.netz ? [plan.netz.ein, plan.netz.aus, ...plan.pv, ...plan.laden, ...plan.entladen] : []),
        ...plan.spuren.map((s) => s.teile),
      ]
        .flat()
        .map((t) => t.id),
    ),
  ];

  const frage = (von: number, period: string, bis?: number) =>
    frageHa(
      {
        type: "recorder/statistics_during_period",
        statistic_ids: statistik,
        start_time: new Date(von).toISOString(),
        ...(bis ? { end_time: new Date(bis).toISOString() } : {}),
        period,
        types: ["change", "mean"],
        units: { energy: "kWh", power: "W", volume: "m³" },
      },
      90_000,
    ) as Promise<Record<string, any[]>>;

  const meta = new Map<string, any>(
    ((await frageHa({ type: "recorder/list_statistic_ids" }, 60_000)) as any[]).map((x) => [x.statistic_id, x]),
  );

  // Nach der Umrechnung liegt Energie in kWh und Volumen in m³ vor.
  const einheit = (id: string) => {
    const m = meta.get(id);
    const u = m?.statistics_unit_of_measurement ?? "";
    if (m?.unit_class === "volume" || /m³|ft³|^L$|gal|CCF|MCF/.test(u)) return "m³";
    if (mittelIds.has(id)) return "W";
    if (/Wh$|J$|cal$/.test(u) || m?.unit_class === "energy") return "kWh";
    return u;
  };

  const ohne = statistik.filter((id) => !meta.has(id));
  if (ohne.length) stand.hinweise.push(`Ohne Langzeitstatistik in Home Assistant: ${ohne.join(", ")}`);
  const monate = await frage(Date.UTC(2010, 0, 1), "month");
  const anfang = (t: Teile): number | null => {
    const a = t.map((x) => {
      const r = monate[x.id]?.[0]?.start;
      return r == null ? null : typeof r === "number" ? r : Date.parse(r);
    });
    return !a.length || a.some((x) => x == null) ? null : Math.min(...(a as number[]));
  };

  const start = [plan.netz ? anfang(plan.netz.ein) : null, ...plan.spuren.map((s) => anfang(s.teile))].filter(
    (x): x is number => x != null,
  );
  if (!start.length) throw new Error("Home Assistant hat zu diesen Quellen keine vergangenen Werte.");

  const jetzt = slotEndIso(Math.floor(Date.now() / SLOT));
  const grenzen = lade();
  const erste = new Map<string, string>();
  const ziele = [
    ...(plan.netz && anfang(plan.netz.ein) != null
      ? [{ art: "bilanz" as ImportArt, id: "", label: "Hausbilanz" }]
      : []),
    ...plan.spuren.filter((s) => anfang(s.teile) != null),
  ].map((z) => ({ ...z, k: `${z.art}:${z.id}`, bis: grenze(grenzen, z.art, z.id, jetzt) }));
  const von0 = monat(Math.min(...start));
  const ende = Math.max(...ziele.map((z) => Date.parse(z.bis)));
  const blocks: number[] = [];
  for (let t = von0; t < ende; t = folge(t)) blocks.push(t);
  // Zuerst merken, was gleich geschrieben wird. Ein abgebrochener Lauf lässt sich so wiederholen oder entfernen.
  const vonIso = slotEndIso(Math.floor(von0 / SLOT));
  ineinem(() => {
    for (const z of ziele) {
      loescheWerte(z.art, z.id, grenzen[z.k]?.von ?? vonIso, grenzen[z.k] ? z.bis : vonIso);
      grenzen[z.k] = { von: vonIso, bis: z.bis };
    }
    sichere(grenzen);
  });

  const letzter = new Map<string, number | null>();
  const reihen = new Map<string, Reihe>();
  let verworfen = 0;
  const pvAb = Math.min(...plan.pv.map((t) => anfang(t) ?? Infinity));
  const battAb = Math.min(...plan.entladen.map((t) => anfang(t) ?? Infinity));
  let ohnePv = 0;

  for (const [i, blockanfang] of blocks.entries()) {
    const blockende = Math.min(folge(blockanfang), Math.floor(Date.now() / STUNDE) * STUNDE);
    stand.monat = new Date(blockanfang).toLocaleDateString("de-DE", { month: "long", year: "numeric" });
    stand.anteil = i / blocks.length;
    if (blockende <= blockanfang) break;
    const roh = await frage(blockanfang, "hour", blockende);
    for (const id of statistik) {
      const x = lies(roh[id] ?? [], letzter.get(id) ?? null, mittelIds.has(id), einheit(id));
      letzter.set(id, x.letzter);
      verworfen += x.verworfen;
      reihen.set(id, x.reihe);
    }

    const summe = (teile: Teile, zeit: number): number | null => {
      let gesamt = 0,
        vorhanden = false;
      for (const x of teile) {
        const w = reihen.get(x.id)?.get(zeit);
        if (w != null) {
          gesamt += x.vz * w;
          vorhanden = true;
        }
      }

      return vorhanden ? Math.max(0, gesamt) : null;
    };

    // Stunden erst sammeln: Im Herbst haben zwei Stunden dieselben Ortszeiten und werden addiert.
    const sammel = new Map<string, Map<string, any>>();
    const lege = (schluessel: string, bis: string, zeit: number, wert: number | Record<string, number>) => {
      let werte = sammel.get(schluessel);
      if (!werte) sammel.set(schluessel, (werte = new Map()));
      for (let q = 0; q < 4; q++) {
        const ts = slotEndIso(Math.floor(zeit / SLOT) + q);
        if (ts >= bis) continue;
        const alt = werte.get(ts);
        if (typeof wert === "number") {
          werte.set(ts, (alt ?? 0) + wert / 4);
        } else {
          werte.set(ts, Object.fromEntries(Object.entries(wert).map(([n, v]) => [n, (alt?.[n] ?? 0) + v / 4])));
        }
      }
    };

    const stunden = [...new Set([...reihen.values()].flatMap((r) => [...r.keys()]))]
      .filter((t) => t < blockende)
      .sort((a, b) => a - b);

    for (const stunde of stunden) {
      for (const ziel of ziele) {
        if (ziel.art === "bilanz") {
          const ein = summe(plan.netz!.ein, stunde);
          if (ein == null) continue;
          const aus = summe(plan.netz!.aus, stunde) ?? 0;
          const summeVon = (l: Teile[]) => l.reduce((n, x) => n + (summe(x, stunde) ?? 0), 0);
          // Eingespeist, aber der Ertrag ist noch nicht erfasst: Der Verbrauch wäre falsch.
          if (aus > 0.02 && stunde < Math.min(pvAb, battAb)) {
            ohnePv++;
            continue;
          }
          lege(
            ziel.k,
            ziel.bis,
            stunde,
            bilanz(ein, aus, summeVon(plan.pv), summeVon(plan.laden), summeVon(plan.entladen)),
          );
        } else {
          const x = plan.spuren.find((y) => y.art === ziel.art && y.id === ziel.id)!;
          const w = summe(x.teile, stunde);
          if (w != null) lege(ziel.k, ziel.bis, stunde, w * x.faktor);
        }
      }
    }

    // Der Bereich ist leer. Dazuzählen muss man trotzdem, weil Lücken über den Monatswechsel reichen können.
    for (const ziel of ziele) {
      ineinem(() => {
        for (const [ts, wert] of sammel.get(ziel.k) ?? []) {
          if (!erste.has(ziel.k) || ts < erste.get(ziel.k)!) erste.set(ziel.k, ts);
          if (ziel.art === "bilanz") {
            db.saveViertelstunde({ ts, ...wert }, true);
          } else if (ziel.art === "pv") {
            db.savePvViertelstunde(ts, ziel.id, wert, true);
          } else if (ziel.art === "verbrauch") {
            db.saveConsumerViertelstunde(ts, ziel.id, wert, true);
          } else if (ziel.art === "wasser") {
            db.addWasserViertelstunde(ts, wert);
          } else if (ziel.art === "waerme") {
            db.addWaermeViertelstunde(ts, ziel.id, wert, 0);
          } else {
            db.addBrennstoff(ts, ziel.id, wert, null);
          }
        }
      });

      await pause();
    }
  }

  for (const z of ziele) {
    if (!erste.has(z.k)) {
      delete grenzen[z.k];
    } else {
      grenzen[z.k].von = erste.get(z.k)!;
    }
  }

  sichere(grenzen);
  await bilanziereCo2(grenzen, jetzt);

  const wpTage = Object.values(grenzen);
  if (wpTage.length) {
    vergissWpTage(
      wpTage
        .map((x) => x.von)
        .sort()[0]
        .slice(0, 10),
      wpTage
        .map((x) => x.bis)
        .sort()
        .at(-1)!
        .slice(0, 10),
    );
  }

  if (verworfen) stand.hinweise.push(`${verworfen} unmögliche Sprünge in den Zählerständen wurden ausgelassen.`);
  if (ohnePv) {
    stand.hinweise.push(
      `${ohnePv} Stunden fehlen in der Hausbilanz: Es wurde eingespeist, bevor Home Assistant die PV-Anlage erfasst hat.`,
    );
  }

  stand.ergebnis = ziele
    .filter((z) => erste.has(z.k) && !z.id.endsWith("::feedin"))
    .map((z) => ({ label: z.art === "waerme" ? `${z.label} (Wärme)` : z.label, von: erste.get(z.k)!.slice(0, 10) }));
  if (!stand.ergebnis.length) throw new Error("Vor der eigenen Aufzeichnung gibt es in Home Assistant keine Werte.");
  stand.von = [...erste.values()].sort()[0];
  stand.bis = ziele
    .map((z) => z.bis)
    .sort()
    .at(-1)!;
  stand.anteil = 1;
  log.info("homeassistant", `Vergangene Werte aus Home Assistant übernommen, ab ${stand.von.slice(0, 10)}`);
}

// Nur das Übernommene wieder entfernen.
export function entferneHistorie(): { ok: boolean; error?: string } {
  if (stand.laeuft) return { ok: false, error: "Die Übernahme läuft noch." };
  const grenzen = lade();
  const grenze = grenzen["bilanz:"];
  const heute = slotEndIso(Math.floor(Date.now() / SLOT)).slice(0, 10);
  ineinem(() => {
    for (const [k, x] of Object.entries(grenzen)) {
      const i = k.indexOf(":");
      loescheWerte(k.slice(0, i) as ImportArt, k.slice(i + 1), x.von, x.bis);
    }
    if (grenze) loescheTage(grenze.von.slice(0, 10), grenze.bis.slice(0, 10));
    sichere({});
  });

  const alle = Object.values(grenzen);
  if (alle.length) {
    vergissWpTage(
      alle
        .map((x) => x.von)
        .sort()[0]
        .slice(0, 10),
      alle
        .map((x) => x.bis)
        .sort()
        .at(-1)!
        .slice(0, 10),
    );
  }

  if (grenze && grenze.bis.slice(0, 10) < heute) db.rebuildHistoryFromViertelstunden(grenze.bis.slice(0, 10), true);
  stand = { ...stand, ergebnis: [], hinweise: [], von: null, bis: null, fehler: null, fertigAm: null };
  return { ok: true };
}
