// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.
//
// Ladeplaner-Backend: loest den Ladeplaner-MILP mit dem bereits in FLUX
// eingesetzten HiGHS-Solver und haelt die Benutzereinstellungen (Szenarien)
// in der settings-Tabelle vor. Der eigentliche Optimierungskern steckt
// framework-unabhaengig in ladeplanerCore.ts; hier wird lediglich die
// Bruecke vom javascript-lp-solver-Modellformat zum CPLEX-LP-Format
// (das HiGHS liest) gebaut, damit der Solver NICHT mehr – wie urspruenglich
// im Web-Artefakt – in die Seite eingebettet werden muss.

import { randomUUID } from "node:crypto";
import highsLoader from "highs";
import { applyFixed, solvePlan } from "./ladeplanerCore.js";
import { getSettingRaw, setSettingRaw } from "./db.js";

// HiGHS wird nur einmal geladen und danach wiederverwendet (wie in fahrplanOpt.ts).
let highsInstanz: any = null;

async function getHighs(): Promise<any> {
  if (!highsInstanz) highsInstanz = await highsLoader();
  return highsInstanz;
}

// Zahlformat ohne lokale Tausender-/Dezimaltrennung; grosse/kleine Werte als
// Dezimalzahl. Unendlich wird auf die in LP-Dateien uebliche Grenze abgebildet.
function fmt(c: number): string {
  if (!isFinite(c)) return c > 0 ? "1e30" : "-1e30";
  return String(c);
}

// Wandelt ein Modell im javascript-lp-solver-Format
//   { optimize:'obj', opType:'min', constraints:{name:{max|min|equal}}, variables:{v:{obj,constr:coef}}, ints:{v:1} }
// in einen CPLEX-LP-String um, den HiGHS (highs.solve) einliest.
function modellZuLp(model: any): string {
  const V = model.variables || {};
  const C = model.constraints || {};
  const sense = model.opType === "max" ? "Maximize" : "Minimize";

  // Zielfunktion: Koeffizient = variables[v].obj
  const objTerms: string[] = [];
  for (const name in V) {
    const c = V[name].obj;
    if (c != null && Math.abs(c) > 1e-12) objTerms.push(`${c >= 0 ? "+" : "-"} ${fmt(Math.abs(c))} ${name}`);
  }

  // Nebenbedingungen: Terme je Constraint aus allen Variablen einsammeln.
  const rows: Record<string, string[]> = {};
  for (const name in C) rows[name] = [];
  for (const vname in V) {
    const v = V[vname];
    for (const cname in v) {
      if (cname === "obj") continue;
      if (!(cname in rows)) continue; // nur deklarierte Constraints
      const coef = v[cname];
      if (coef == null || Math.abs(coef) < 1e-12) continue;
      rows[cname].push(`${coef >= 0 ? "+" : "-"} ${fmt(Math.abs(coef))} ${vname}`);
    }
  }

  let lp = `${sense}\n obj: ${objTerms.join(" ") || "0 __leer__"}\nSubject To\n`;
  for (const cname in C) {
    const terms = rows[cname];
    if (!terms || !terms.length) continue; // leere Bedingung ist trivial erfuellt
    const o = C[cname];
    let op = "<=",
      rhs = 0;

    if (o.equal != null) {
      op = "=";
      rhs = o.equal;
    } else if (o.min != null) {
      op = ">=";
      rhs = o.min;
    } else {
      op = "<=";
      rhs = o.max != null ? o.max : 0;
    }

    lp += ` ${cname}: ${terms.join(" ")} ${op} ${fmt(rhs)}\n`;
  }

  const ints = Object.keys(model.ints || {});
  if (ints.length) lp += "General\n " + ints.join(" ") + "\n";
  lp += "End\n";
  return lp;
}

// Synchroner Solve-Adapter, wie ihn der Kern erwartet. Nutzt die bereits
// geladene HiGHS-Instanz; gibt { feasible, result, [variable]:wert } zurueck.
function macheSolver(highs: any) {
  return {
    Solve(model: any) {
      const lp = modellZuLp(model);
      let sol: any;
      try {
        sol = highs.solve(lp);
      } catch {
        return { feasible: false };
      }

      if (!sol || sol.Status !== "Optimal") return { feasible: false };
      const out: any = { feasible: true, result: sol.ObjectiveValue };
      const cols = sol.Columns || {};
      for (const name in cols) out[name] = cols[name].Primal;
      return out;
    },
  };
}

// Loest den Ladeplaner fuer eine Eingabe (st = eine Szenario-Konfiguration).
export async function loesePlan(st: any): Promise<any> {
  const highs = await getHighs();
  const LP = macheSolver(highs);
  return solvePlan(st, LP);
}

// ---- Persistenz der Benutzereinstellungen (Szenarien-"book") ----
const CFG_KEY = "ladeplanerConfig";

// Gespeicherte Szenarien des Ladeplaners.
export function ladeplanerConfigLesen(): any | null {
  const raw = getSettingRaw(CFG_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

// Szenarien des Ladeplaners speichern.
export function ladeplanerConfigSpeichern(book: any): void {
  setSettingRaw(CFG_KEY, JSON.stringify(book));
}

// ---- Ladevorgänge unterwegs: aus dem Ladeplaner und von Hand eingetragen ----
export interface LadungUnterwegs {
  id?: string;
  datum: string;
  anbieter: string;
  kwh: number;
  kosten: number | null;
  guthaben?: number;
}

const EIGENE = "ladungUnterwegs",
  TAG = /^\d{4}-\d{2}-\d{2}$/;

// Was im Ladeplaner als geladen eingetragen ist. Die Kosten rechnet derselbe Kern wie dort: Preis laut
// Tarif oder Eintrag, abzüglich Rabatt, Guthaben und Cashback. Szenarien sind oft Kopien voneinander,
// deshalb zählt derselbe Vorgang nur einmal, zwei gleiche Stopps an einem Tag aber zweimal.
export function ladungenAusPlaner(book: any): LadungUnterwegs[] {
  const liste: any[] = Array.isArray(book?.list)
    ? [...book.list].sort((a, b) => Number(b?.id === book.cur) - Number(a?.id === book.cur))
    : [];
  const alle: LadungUnterwegs[] = [];
  const anzahl = new Map<string, number>();
  for (const z of liste) {
    if (!Array.isArray(z?.st?.demands)) continue;
    const st = { ...z.st, providers: z.st.providers ?? [], credits: z.st.credits ?? [], actions: z.st.actions ?? [] };
    const hier = new Map<string, number>();
    const da = new Set(st.providers.map((p: any) => p.id));
    const eintraege: LadungUnterwegs[] = [];
    let fx: Record<string, any[]> = {};
    try {
      fx = applyFixed(st).fx;
    } catch {
      /* unvollständiges Szenario: Einträge ohne Kosten */
    }

    for (const d of st.demands) {
      if (!TAG.test(d?.date ?? "")) continue;
      for (const l of fx[d.id] ?? []) {
        eintraege.push({
          datum: d.date,
          anbieter: l.p.name || "unbekannt",
          kwh: l.x,
          kosten: Number.isFinite(l.pay) ? l.pay : null,
          guthaben: [...l.crs, ...l.rew].reduce((s: number, c: any) => s + (+c.u || 0), 0),
        });
      }

      // Anbieter inzwischen gelöscht oder Szenario nicht berechenbar
      for (const s of d.done ?? []) {
        if (+s.kwh > 0 && (!da.has(s.provider) || !fx[d.id])) {
          eintraege.push({
            datum: d.date,
            anbieter: st.providers.find((p: any) => p.id === s.provider)?.name || "unbekannt",
            kwh: +s.kwh,
            kosten: s.price === "" || s.price == null || !Number.isFinite(+s.price) ? null : +s.price * +s.kwh,
          });
        }
      }
    }

    for (const e of eintraege) {
      const k = `${e.datum}|${e.anbieter}|${e.kwh.toFixed(2)}`;
      const n = (hier.get(k) ?? 0) + 1;
      hier.set(k, n);
      if (n > (anzahl.get(k) ?? 0)) {
        anzahl.set(k, n);
        alle.push(e);
      }
    }
  }

  return alle.sort((a, b) => a.datum.localeCompare(b.datum));
}

// Von Hand eingetragene Ladungen unterwegs.
export function eigeneLadungen(): LadungUnterwegs[] {
  try {
    const l = JSON.parse(getSettingRaw(EIGENE) || "[]");
    return Array.isArray(l) ? l : [];
  } catch {
    return [];
  }
}

// Ladung unterwegs anlegen oder ändern. Wirft bei unbrauchbaren Angaben.
export function speichereLadung(x: any): LadungUnterwegs {
  const kwh = Number(x?.kwh);
  const ohne = x?.kosten == null || x.kosten === "";
  const kosten = ohne ? null : Number(x.kosten);
  const datum = String(x?.datum ?? "");
  if (
    !TAG.test(datum) ||
    Number.isNaN(Date.parse(`${datum}T12:00:00Z`)) ||
    new Date(`${datum}T12:00:00Z`).toISOString().slice(0, 10) !== datum
  ) {
    throw new Error("Das Datum ist ungültig.");
  }

  if (typeof x?.kwh === "object" || !(kwh > 0 && kwh <= 1000)) throw new Error("Trage die geladene Menge in kWh ein.");
  if (kosten != null && !(kosten >= 0 && kosten <= 10000)) throw new Error("Die Kosten sind ungültig.");
  const liste = eigeneLadungen();
  const alt = typeof x?.id === "string" ? liste.find((l) => l.id === x.id) : undefined;
  if (typeof x?.id === "string" && !alt) throw new Error("Diesen Ladevorgang gibt es nicht mehr.");
  const neu: LadungUnterwegs = {
    id: alt?.id ?? randomUUID(),
    datum,
    anbieter:
      String(x?.anbieter ?? "")
        .trim()
        .slice(0, 80) || "Unterwegs",
    kwh,
    kosten,
  };

  setSettingRaw(EIGENE, JSON.stringify([...liste.filter((l) => l !== alt), neu]));
  return neu;
}

// Ladung unterwegs löschen.
export function loescheLadung(id: string): void {
  setSettingRaw(EIGENE, JSON.stringify(eigeneLadungen().filter((l) => l.id !== id)));
}
