// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Vergangene Werte aus Home Assistant übernehmen.
//
// Home Assistant hebt Stundenwerte dauerhaft auf. FLUX rechnet daraus die Viertelstunden für die
// Zeit VOR der eigenen Aufzeichnung. Eigene Werte bleiben immer unberührt. Eine Stunde wird
// gleichmäßig auf ihre vier Viertelstunden verteilt, innerhalb der Stunde stimmt der Verlauf also nicht.

import * as db from "../db.js";
import { ersterWert, ineinem, loescheTage, loescheWerte, vergissWpTage, type ImportArt } from "../db/importe.js";
import { log } from "../logger.js";
import { BRENNSTOFFE } from "../brennstoff.js";
import { slotEndIso } from "../poller/viertelstunden.js";
import type { SourceConfig } from "../sources.js";
import { zerlege } from "../systeme/ausdruck.js";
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

const teile = (s: SourceConfig, metric: string): Teile =>
  (s.fields ?? [])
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
  const l = quellen.filter((s) => s.enabled !== false);
  const ha = l.filter((s) => s.connection === "homeassistant");
  const p: Plan = { netz: null, pv: [], laden: [], entladen: [], spuren: [] };
  const spur = (s: SourceConfig, art: Spur["art"], t: Teile, x: Partial<Spur> = {}) => {
    if (t.length) p.spuren.push({ art, id: s.id, label: s.label, teile: t, faktor: 1, mittel: false, ...x });
  };

  for (const s of ha) {
    const e = teile(s, "energyTotal");
    const w = teile(s, "power");
    spur(s, "waerme", teile(s, "heatTotal"));
    if (s.role === "pv") {
      spur(s, "pv", e.length ? e : w, e.length ? {} : { mittel: true, faktor: 0.001 });
      if (e.length) p.pv.push(e);
    } else if (s.role === "consumer" || s.role === "evcc") {
      spur(s, "verbrauch", e.length ? e : w, e.length ? {} : { mittel: true, faktor: 0.001 });
    } else if (s.role === "acBattery") {
      const aus = teile(s, "energyReturnTotal");
      const ein = minus(e, aus);
      if (aus.length && ein.length) {
        p.laden.push(ein);
        p.entladen.push(aus);
        spur(s, "verbrauch", ein);
        spur(s, "verbrauch", aus, { id: `${s.id}::feedin` });
      }
    } else if (s.role === "batteryIn" && e.length) {
      p.laden.push(e);
    } else if (s.role === "batteryOut" && e.length) {
      p.entladen.push(teile(s, "energyReturnTotal").length ? teile(s, "energyReturnTotal") : e);
    } else if (s.role === "water") {
      const f = teile({ ...s, fields: (s.fields ?? []).filter((f) => f.zweck === "haupt") }, "info");
      spur(s, "wasser", f, { faktor: 1000, id: "" });
    } else if (s.role === "brennstoff" && (s.bsMessung ?? "zaehler") === "zaehler") {
      spur(s, "brennstoff", teile({ ...s, fields: (s.fields ?? []).filter((f) => f.zweck === "haupt") }, "info"), {
        faktor: BRENNSTOFFE[s.bsArt ?? "gas"]?.einheit === "l" ? 1000 : 1,
      });
    }
  }

  // Die Hausbilanz stimmt nur, wenn Netz, PV und Speicher vollständig aus Home Assistant kommen.
  const netz = l.filter((s) => s.role === "grid" || s.role === "gridEmu");
  const ein = ha.filter((s) => s.role === "grid").flatMap((s) => teile(s, "gridInTotal"));
  const aus = ha.filter((s) => s.role === "grid").flatMap((s) => teile(s, "gridOutTotal"));
  const fremd = l.filter(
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
    p.bilanzFehlt = "Es gibt noch keinen Netzanschluss.";
  } else if (!ein.length) {
    p.bilanzFehlt = "Der Netzanschluss hat keinen Bezugszähler aus Home Assistant.";
  } else if (fremd.length) {
    p.bilanzFehlt = `${fremd.map((s) => s.label).join(", ")} kommt nicht aus Home Assistant.`;
  } else if (kwhLos.length) {
    p.bilanzFehlt = `${kwhLos.map((s) => s.label).join(", ")} hat keinen Zählerstand.`;
  } else {
    p.netz = { ein, aus };
  }

  return p;
}

// Eine Stunde nach denselben Regeln aufteilen wie die laufende Viertelstundenbilanz.
export function bilanz(ein: number, aus: number, pv: number, laden: number, entladen: number) {
  const k = (x: number) => Math.max(0, x);
  const verbrauch = k(pv + entladen - laden - aus + ein);
  const eingespeistBatt = k(Math.min(aus, entladen));
  const eigen = k(verbrauch - k(ein - laden));
  const verbrauchSpeicher = Math.min(eigen, k(entladen - eingespeistBatt));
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
  for (const r of rows) {
    const t = typeof r.start === "number" ? r.start : Date.parse(r.start);
    if (!Number.isFinite(t)) continue;
    if (mittel) {
      if (r.mean != null && r.mean > 0) reihe.set(t, r.mean);
      letzter = t;
      continue;
    }

    if (r.change == null) continue;
    const n = letzter == null ? 1 : Math.max(1, Math.round((t - letzter) / STUNDE));
    const je = r.change / n;
    letzter = t;
    if (je > (GRENZE_H[einheit] ?? Infinity) || n > 24 * 31) {
      verworfen++;
      continue;
    }
    if (je >= 0) for (let i = 0; i < n; i++) reihe.set(t - i * STUNDE, (reihe.get(t - i * STUNDE) ?? 0) + je);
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
  const g = Object.values(lade());
  return {
    ...stand,
    uebernommen: g.length
      ? {
          von: g.map((x) => x.von).sort()[0],
          bis: g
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
  const p = planeImport(db.loadSources());
  if (!p.netz && !p.spuren.length) {
    return { ok: false, error: "Es gibt noch keine Quelle aus Home Assistant mit einem Zähler." };
  }

  stand = {
    laeuft: true,
    anteil: 0,
    monat: null,
    von: null,
    bis: null,
    ergebnis: [],
    hinweise: p.bilanzFehlt ? [`Die Hausbilanz lässt sich nicht nachbilden. ${p.bilanzFehlt}`] : [],
    fehler: null,
    fertigAm: null,
  };

  void uebernimm(p)
    .catch((e: any) => {
      stand.fehler = /timeout/.test(e?.message)
        ? "Home Assistant hat zu lange nicht geantwortet."
        : (e?.message ?? String(e));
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
async function bilanziereCo2(g: Record<string, Grenze>, jetzt: string) {
  if (g["bilanz:"]) {
    const b = g["bilanz:"];
    const heute = jetzt.slice(0, 10);
    let n = 0;
    for (const tag of db.getViertelstundenTage()) {
      if (tag < b.von.slice(0, 10) || tag > b.bis.slice(0, 10) || tag >= heute) continue;
      db.rebuildHistoryFromViertelstunden(tag, true);
      if (++n % 60 === 0) await pause();
    }
  }
}

async function uebernimm(p: Plan): Promise<void> {
  const mittelIds = new Set(p.spuren.filter((s) => s.mittel).flatMap((s) => s.teile.map((t) => t.id)));
  const statistik = [
    ...new Set(
      [...(p.netz ? [p.netz.ein, p.netz.aus, ...p.pv, ...p.laden, ...p.entladen] : []), ...p.spuren.map((s) => s.teile)]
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

  const start = [p.netz ? anfang(p.netz.ein) : null, ...p.spuren.map((s) => anfang(s.teile))].filter(
    (x): x is number => x != null,
  );
  if (!start.length) throw new Error("Home Assistant hat zu diesen Quellen keine vergangenen Werte.");

  const jetzt = slotEndIso(Math.floor(Date.now() / SLOT));
  const g = lade();
  const erste = new Map<string, string>();
  const ziele = [
    ...(p.netz && anfang(p.netz.ein) != null ? [{ art: "bilanz" as ImportArt, id: "", label: "Hausbilanz" }] : []),
    ...p.spuren.filter((s) => anfang(s.teile) != null),
  ].map((z) => ({ ...z, k: `${z.art}:${z.id}`, bis: grenze(g, z.art, z.id, jetzt) }));
  const von0 = monat(Math.min(...start));
  const ende = Math.max(...ziele.map((z) => Date.parse(z.bis)));
  const blocks: number[] = [];
  for (let t = von0; t < ende; t = folge(t)) blocks.push(t);
  // Zuerst merken, was gleich geschrieben wird. Ein abgebrochener Lauf lässt sich so wiederholen oder entfernen.
  const vonIso = slotEndIso(Math.floor(von0 / SLOT));
  ineinem(() => {
    for (const z of ziele) {
      loescheWerte(z.art, z.id, g[z.k]?.von ?? vonIso, g[z.k] ? z.bis : vonIso);
      g[z.k] = { von: vonIso, bis: z.bis };
    }
    sichere(g);
  });

  const letzter = new Map<string, number | null>();
  const reihen = new Map<string, Reihe>();
  let verworfen = 0;
  const pvAb = Math.min(...p.pv.map((t) => anfang(t) ?? Infinity));
  const battAb = Math.min(...p.entladen.map((t) => anfang(t) ?? Infinity));
  let ohnePv = 0;

  for (const [i, t0] of blocks.entries()) {
    const t1 = Math.min(folge(t0), Math.floor(Date.now() / STUNDE) * STUNDE);
    stand.monat = new Date(t0).toLocaleDateString("de-DE", { month: "long", year: "numeric" });
    stand.anteil = i / blocks.length;
    if (t1 <= t0) break;
    const roh = await frage(t0, "hour", t1);
    for (const id of statistik) {
      const x = lies(roh[id] ?? [], letzter.get(id) ?? null, mittelIds.has(id), einheit(id));
      letzter.set(id, x.letzter);
      verworfen += x.verworfen;
      reihen.set(id, x.reihe);
    }

    const summe = (l: Teile, t: number): number | null => {
      let n = 0,
        da = false;
      for (const x of l) {
        const w = reihen.get(x.id)?.get(t);
        if (w != null) {
          n += x.vz * w;
          da = true;
        }
      }

      return da ? Math.max(0, n) : null;
    };

    // Stunden erst sammeln: Im Herbst haben zwei Stunden dieselben Ortszeiten und werden addiert.
    const sammel = new Map<string, Map<string, any>>();
    const lege = (k: string, bis: string, t: number, w: number | Record<string, number>) => {
      let m = sammel.get(k);
      if (!m) sammel.set(k, (m = new Map()));
      for (let q = 0; q < 4; q++) {
        const ts = slotEndIso(Math.floor(t / SLOT) + q);
        if (ts >= bis) continue;
        const alt = m.get(ts);
        if (typeof w === "number") {
          m.set(ts, (alt ?? 0) + w / 4);
        } else {
          m.set(ts, Object.fromEntries(Object.entries(w).map(([n, v]) => [n, (alt?.[n] ?? 0) + v / 4])));
        }
      }
    };

    const stunden = [...new Set([...reihen.values()].flatMap((r) => [...r.keys()]))]
      .filter((t) => t < t1)
      .sort((a, b) => a - b);

    for (const t of stunden) {
      for (const z of ziele) {
        if (z.art === "bilanz") {
          const ein = summe(p.netz!.ein, t);
          if (ein == null) continue;
          const aus = summe(p.netz!.aus, t) ?? 0;
          const s = (l: Teile[]) => l.reduce((n, x) => n + (summe(x, t) ?? 0), 0);
          // Eingespeist, aber der Ertrag ist noch nicht erfasst: Der Verbrauch wäre falsch.
          if (aus > 0.02 && t < Math.min(pvAb, battAb)) {
            ohnePv++;
            continue;
          }
          lege(z.k, z.bis, t, bilanz(ein, aus, s(p.pv), s(p.laden), s(p.entladen)));
        } else {
          const x = p.spuren.find((y) => y.art === z.art && y.id === z.id)!;
          const w = summe(x.teile, t);
          if (w != null) lege(z.k, z.bis, t, w * x.faktor);
        }
      }
    }

    // Der Bereich ist leer. Dazuzählen muss man trotzdem, weil Lücken über den Monatswechsel reichen können.
    for (const z of ziele) {
      ineinem(() => {
        for (const [ts, w] of sammel.get(z.k) ?? []) {
          if (!erste.has(z.k) || ts < erste.get(z.k)!) erste.set(z.k, ts);
          if (z.art === "bilanz") {
            db.saveViertelstunde({ ts, ...w }, true);
          } else if (z.art === "pv") {
            db.savePvViertelstunde(ts, z.id, w, true);
          } else if (z.art === "verbrauch") {
            db.saveConsumerViertelstunde(ts, z.id, w, true);
          } else if (z.art === "wasser") {
            db.addWasserViertelstunde(ts, w);
          } else if (z.art === "waerme") {
            db.addWaermeViertelstunde(ts, z.id, w, 0);
          } else {
            db.addBrennstoff(ts, z.id, w, null);
          }
        }
      });

      await pause();
    }
  }

  for (const z of ziele) {
    if (!erste.has(z.k)) {
      delete g[z.k];
    } else {
      g[z.k].von = erste.get(z.k)!;
    }
  }

  sichere(g);
  await bilanziereCo2(g, jetzt);

  const wpTage = Object.values(g);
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
  const g = lade();
  const b = g["bilanz:"];
  const heute = slotEndIso(Math.floor(Date.now() / SLOT)).slice(0, 10);
  ineinem(() => {
    for (const [k, x] of Object.entries(g)) {
      const i = k.indexOf(":");
      loescheWerte(k.slice(0, i) as ImportArt, k.slice(i + 1), x.von, x.bis);
    }
    if (b) loescheTage(b.von.slice(0, 10), b.bis.slice(0, 10));
    sichere({});
  });

  const alle = Object.values(g);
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

  if (b && b.bis.slice(0, 10) < heute) db.rebuildHistoryFromViertelstunden(b.bis.slice(0, 10), true);
  stand = { ...stand, ergebnis: [], hinweise: [], von: null, bis: null, fehler: null, fertigAm: null };
  return { ok: true };
}
