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

import highsLoader from "highs";
import { solvePlan } from "./ladeplanerCore.js";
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
  const V = model.variables || {}, C = model.constraints || {};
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
    let op = "<=", rhs = 0;
    if (o.equal != null) { op = "="; rhs = o.equal; }
    else if (o.min != null) { op = ">="; rhs = o.min; }
    else { op = "<="; rhs = o.max != null ? o.max : 0; }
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
      try { sol = highs.solve(lp); }
      catch { return { feasible: false }; }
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

export function ladeplanerConfigLesen(): any | null {
  const raw = getSettingRaw(CFG_KEY);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

export function ladeplanerConfigSpeichern(book: any): void {
  setSettingRaw(CFG_KEY, JSON.stringify(book));
}
