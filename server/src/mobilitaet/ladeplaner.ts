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
import { pruefeLadeort, type Besuch, type Ladeort } from "../gemeinsam/ladeplaner/ladeort.js";
import type { Ladestopp, Planergebnis } from "../gemeinsam/ladeplaner/plan.js";
import type { Szenarien, Szenario } from "../gemeinsam/ladeplaner/szenario.js";
import { applyFixed, solvePlan, type Loesung, type Loeser, type Optimierungsmodell } from "./ladeplanerCore.js";
import { getSettingRaw, setSettingRaw } from "../db.js";

// HiGHS wird nur einmal geladen und danach wiederverwendet (wie in fahrplanOpt.ts).
type Highs = Awaited<ReturnType<typeof highsLoader>>;
let highsInstanz: Highs | null = null;

async function getHighs(): Promise<Highs> {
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
function modellZuLp(model: Optimierungsmodell): string {
  const variablen = model.variables || {};
  const bedingungen = model.constraints || {};
  const sense = model.opType === "max" ? "Maximize" : "Minimize";

  // Zielfunktion: Koeffizient = variables[v].obj
  const objTerms: string[] = [];
  for (const name in variablen) {
    const c = variablen[name].obj;
    if (c != null && Math.abs(c) > 1e-12) objTerms.push(`${c >= 0 ? "+" : "-"} ${fmt(Math.abs(c))} ${name}`);
  }

  // Nebenbedingungen: Terme je Constraint aus allen Variablen einsammeln.
  const rows: Record<string, string[]> = {};
  for (const name in bedingungen) rows[name] = [];
  for (const vname in variablen) {
    const v = variablen[vname];
    for (const cname in v) {
      if (cname === "obj") continue;
      if (!(cname in rows)) continue; // nur deklarierte Constraints
      const coef = v[cname];
      if (coef == null || Math.abs(coef) < 1e-12) continue;
      rows[cname].push(`${coef >= 0 ? "+" : "-"} ${fmt(Math.abs(coef))} ${vname}`);
    }
  }

  let text = `${sense}\n obj: ${objTerms.join(" ") || "0 __leer__"}\nSubject To\n`;
  for (const cname in bedingungen) {
    const terms = rows[cname];
    if (!terms || !terms.length) continue; // leere Bedingung ist trivial erfuellt
    const bedingung = bedingungen[cname];
    let vergleich = "<=",
      rhs = 0;

    if (bedingung.equal != null) {
      vergleich = "=";
      rhs = bedingung.equal;
    } else if (bedingung.min != null) {
      vergleich = ">=";
      rhs = bedingung.min;
    } else {
      vergleich = "<=";
      rhs = bedingung.max != null ? bedingung.max : 0;
    }

    text += ` ${cname}: ${terms.join(" ")} ${vergleich} ${fmt(rhs)}\n`;
  }

  const ints = Object.keys(model.ints || {});
  if (ints.length) text += "General\n " + ints.join(" ") + "\n";
  text += "End\n";
  return text;
}

// Synchroner Solve-Adapter, wie ihn der Kern erwartet. Nutzt die bereits
// geladene HiGHS-Instanz; gibt { feasible, result, [variable]:wert } zurueck.
function macheSolver(highs: Highs): Loeser {
  return {
    Solve(model) {
      const modelltext = modellZuLp(model);
      let sol: ReturnType<Highs["solve"]>;
      try {
        sol = highs.solve(modelltext);
      } catch {
        return { feasible: false };
      }

      if (!sol || sol.Status !== "Optimal") return { feasible: false };
      const out: Loesung = { feasible: true, result: sol.ObjectiveValue };
      const cols = sol.Columns || {};
      for (const name in cols) out[name] = cols[name].Primal;
      return out;
    },
  };
}

// Loest den Ladeplaner fuer eine Eingabe (st = eine Szenario-Konfiguration).
export async function loesePlan(st: Szenario): Promise<Planergebnis> {
  const highs = await getHighs();
  const LP = macheSolver(highs);
  return solvePlan(st, LP);
}

// ---- Persistenz der Benutzereinstellungen (Szenarien-"book") ----
const CFG_KEY = "ladeplanerConfig";

// Gespeicherte Szenarien des Ladeplaners.
export function ladeplanerConfigLesen(): Szenarien | null {
  const raw = getSettingRaw(CFG_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

// Szenarien des Ladeplaners speichern.
export function ladeplanerConfigSpeichern(book: Szenarien): void {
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
  ort?: Ladeort;
}

const EIGENE = "ladungUnterwegs",
  TAG = /^\d{4}-\d{2}-\d{2}$/;

// Was im Ladeplaner als geladen eingetragen ist. Die Kosten rechnet derselbe Kern wie dort: Preis laut
// Tarif oder Eintrag, abzüglich Rabatt, Guthaben und Cashback. Szenarien sind oft Kopien voneinander,
// deshalb zählt derselbe Vorgang nur einmal, zwei gleiche Stopps an einem Tag aber zweimal.
export function ladungenAusPlaner(book: any): LadungUnterwegs[] {
  const liste: Array<{ id?: string; st?: Partial<Szenario> } | undefined> = Array.isArray(book?.list)
    ? [...book.list].sort((a, b) => Number(b?.id === book.cur) - Number(a?.id === book.cur))
    : [];
  const alle: LadungUnterwegs[] = [];
  const anzahl = new Map<string, number>();
  for (const szenario of liste) {
    if (!Array.isArray(szenario?.st?.demands)) continue;
    const stand = {
      ...(szenario.st as Szenario),
      providers: szenario.st.providers ?? [],
      credits: szenario.st.credits ?? [],
      actions: szenario.st.actions ?? [],
    };
    const hier = new Map<string, number>();
    const vorhanden = new Set(stand.providers.map((p) => p.id));
    const eintraege: LadungUnterwegs[] = [];
    let erledigt: Record<string, Ladestopp[]> = {};
    try {
      erledigt = applyFixed(stand).fx;
    } catch {
      /* unvollständiges Szenario: Einträge ohne Kosten */
    }

    for (const fahrt of stand.demands) {
      if (!TAG.test(fahrt?.date ?? "")) continue;
      for (const l of erledigt[fahrt.id] ?? []) {
        eintraege.push({
          datum: fahrt.date,
          anbieter: l.p.name || "unbekannt",
          kwh: l.x,
          kosten: Number.isFinite(l.pay) ? l.pay : null,
          guthaben: [...l.crs, ...l.rew].reduce((s, c) => s + (+c.u || 0), 0),
        });
      }

      // Anbieter inzwischen gelöscht oder Szenario nicht berechenbar
      for (const s of fahrt.done ?? []) {
        if (+s.kwh > 0 && (!vorhanden.has(s.provider) || !erledigt[fahrt.id])) {
          eintraege.push({
            datum: fahrt.date,
            anbieter: stand.providers.find((p) => p.id === s.provider)?.name || "unbekannt",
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
export function speichereLadung(eingabe: any): LadungUnterwegs {
  const kwh = Number(eingabe?.kwh);
  const ohne = eingabe?.kosten == null || eingabe.kosten === "";
  const kosten = ohne ? null : Number(eingabe.kosten);
  const datum = String(eingabe?.datum ?? "");
  if (
    !TAG.test(datum) ||
    Number.isNaN(Date.parse(`${datum}T12:00:00Z`)) ||
    new Date(`${datum}T12:00:00Z`).toISOString().slice(0, 10) !== datum
  ) {
    throw new Error("Das Datum ist ungültig.");
  }

  if (typeof eingabe?.kwh === "object" || !(kwh > 0 && kwh <= 1000))
    throw new Error("Trage die geladene Menge in kWh ein.");
  if (kosten != null && !(kosten >= 0 && kosten <= 10000)) throw new Error("Die Kosten sind ungültig.");
  const liste = eigeneLadungen();
  const alt = typeof eingabe?.id === "string" ? liste.find((l) => l.id === eingabe.id) : undefined;
  if (typeof eingabe?.id === "string" && !alt) throw new Error("Diesen Ladevorgang gibt es nicht mehr.");
  const ort = pruefeLadeort(eingabe?.ort);
  const neu: LadungUnterwegs = {
    id: alt?.id ?? randomUUID(),
    datum,
    anbieter:
      String(eingabe?.anbieter ?? "")
        .trim()
        .slice(0, 80) || "Unterwegs",
    kwh,
    kosten,
    ...(ort && { ort }),
  };

  setSettingRaw(EIGENE, JSON.stringify([...liste.filter((l) => l !== alt), neu]));
  return neu;
}

// Ladung unterwegs löschen.
export function loescheLadung(id: string): void {
  setSettingRaw(EIGENE, JSON.stringify(eigeneLadungen().filter((l) => l.id !== id)));
}

// Ladevorgänge mit Ortsangabe, aus allen Szenarien des Ladeplaners und von Hand eingetragen. Kopien eines Szenarios
// enthalten dieselben Ladevorgänge, es zählt der aus dem gewählten Szenario.
export function besuchteLadeorte(book: Szenarien | null, eigene: LadungUnterwegs[]): Besuch[] {
  const besuche: Besuch[] = eigene.flatMap(({ id, datum, anbieter, kwh, ort }) =>
    ort ? [{ id, datum, anbieter, kwh, ort }] : [],
  );
  const schon = new Set<string>();
  const szenarien = [...(book?.list ?? [])].sort((a, b) => Number(b?.id === book?.cur) - Number(a?.id === book?.cur));
  for (const { st: szenario } of szenarien.filter((eintrag) => Array.isArray(eintrag?.st?.demands))) {
    for (const fahrt of szenario.demands) {
      (Array.isArray(fahrt?.done) ? fahrt.done : []).forEach((ladung, nummer) => {
        const ort = pruefeLadeort(ladung?.ort);
        const anbieter = szenario.providers?.find((p) => p.id === ladung?.provider)?.name || "unbekannt";
        const kennung = [fahrt.id, nummer, fahrt.date, anbieter, ladung?.kwh].join("|");
        if (!ort || !TAG.test(fahrt.date ?? "") || schon.has(kennung)) return;
        schon.add(kennung);
        besuche.push({ datum: fahrt.date, anbieter, kwh: +ladung.kwh || 0, ort });
      });
    }
  }
  return besuche;
}

// Dieselben Daten ohne Orte, für Nutzer ohne Recht auf den Standort.
export const ohneLadeorte = <T>(daten: T): T =>
  JSON.parse(JSON.stringify(daten, (feld, wert) => (feld === "ort" ? undefined : wert)));
