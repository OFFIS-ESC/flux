// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Urlaubsmodus: von Hand oder nach Plan, mit oder ohne letzten Tag. Solange er läuft, meldet
// die Anomalie-Erkennung, wenn sich zu Hause etwas tut (Detektor „urlaub“ in anomaly.ts, dort
// liegen auch die Einstellungen). Regeln fragen ihn über die Bedingung „Urlaubsmodus“ ab. Wer früher eine Regel
// ausgewählt hat, die mitläuft, behält sie.
import { getAnomalieConfig, getAnomalieStatus, saveAnomalieConfig } from "./anomaly.js";
import * as db from "./db.js";
import { sendNtfy } from "./notify.js";
import { manualTrigger } from "./rules.js";
import { urlaubMelder } from "./urlaubMelder.js";
import type { AnomalieDetektorConfig, AutomationRule, RuleCondition } from "./types.js";

export type Zustand = "aus" | "geplant" | "laeuft";
const LIEF = "urlaubLief"; // JSON { regel }, solange der Urlaub läuft
export const tagVon = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const deutsch = (t: string) => t.split("-").reverse().map(Number).join(".");
const istTag = (t: unknown): t is string => typeof t === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t) && !Number.isNaN(Date.parse(`${t}T12:00:00`)) && tagVon(new Date(`${t}T12:00:00`)) === t;

const einstellung = (): AnomalieDetektorConfig => getAnomalieConfig().detektoren.find((d) => d.id === "urlaub")!;
function aendere(p: Partial<AnomalieDetektorConfig>): void { const c = getAnomalieConfig(); saveAnomalieConfig({ ...c, detektoren: c.detektoren.map((d) => (d.id === "urlaub" ? { ...d, ...p } : d)) }); }

export function zustand(u = einstellung(), heute = tagVon(new Date())): Zustand {
  if (!u.enabled || (u.urlaubEnde && u.urlaubEnde < heute)) return "aus";
  return u.urlaubStart && u.urlaubStart > heute ? "geplant" : "laeuft";
}
urlaubMelder.laeuft = () => zustand() === "laeuft";

// Früher ließ sich „Es ist Urlaub“ nur über eine eigene Regel ohne Aktionen abfragen. Diese Merker-Regel ist neben dem
// Schalter doppelt. Gefunden wird sie, wenn sie mitläuft oder „Urlaubsmodus“ heißt, selbst nichts tut und nirgends gestartet wird.
type Gruppe = AutomationRule["onWhen"];
const fragtAb = (g: Gruppe | undefined, id: string): boolean => !!g && ((g.conditions ?? []).some((c) => c.kind === "ruleRunning" && c.ruleId === id) || (g.groups ?? []).some((x) => fragtAb(x, id)));
const ersetze = (g: Gruppe, id: string): Gruppe => ({ ...g, conditions: (g.conditions ?? []).map((c): RuleCondition => { if (c.kind !== "ruleRunning" || c.ruleId !== id) return c; const { ruleId: _r, ruleRunningExpected: e, ...rest } = c; return { ...rest, kind: "urlaub", urlaubExpected: e !== false }; }), ...(g.groups ? { groups: g.groups.map((x) => ersetze(x, id)) } : {}) });
export function merkerRegel(): { id: string; name: string; nutzer: string[] } | null {
  const l = db.loadRules(), mit = einstellung().urlaubRegel, r = l.find((x) => x.id === mit) ?? l.find((x) => x.name.trim().toLowerCase() === "urlaubsmodus");
  if (!r || r.onActions?.length || r.offActions?.length || r.notifyOnActivate || r.onWhen?.conditions?.length || r.onWhen?.groups?.length) return null;
  const gestartet = l.some((x) => [...(x.onActions ?? []), ...(x.offActions ?? [])].some((a) => a.ruleId === r.id)) || db.loadAccessEntries().some((e: any) => e.ausloeseRegeln?.includes(r.id));
  return gestartet ? null : { id: r.id, name: r.name, nutzer: l.filter((x) => x.id !== r.id && (fragtAb(x.onWhen, r.id) || fragtAb(x.offWhen, r.id))).map((x) => x.name) };
}
// Ersetzt die Abfragen der Merker-Regel durch die Bedingung „Urlaubsmodus“ und löscht die Regel. Nur auf Wunsch des Nutzers.
export async function loeseMerkerAb(): Promise<string | null> {
  const m = merkerRegel(); if (!m) return "Es gibt keine Regel, die sich ablösen lässt.";
  await manualTrigger(m.id, false);
  if (einstellung().urlaubRegel === m.id) aendere({ urlaubRegel: null });
  db.saveRules(db.loadRules().filter((r) => r.id !== m.id).map((r) => ({ ...r, onWhen: ersetze(r.onWhen, m.id), offWhen: ersetze(r.offWhen, m.id) })));
  // Ihre Kachel auf der Übersicht wird zur Kachel des Urlaubsmodus.
  let k: any = null; try { k = JSON.parse(db.getSettingRaw("overviewTiles") || "null"); } catch { /* ohne Kacheln */ }
  if (Array.isArray(k)) { let da = k.some((x) => x.typ === "urlaub"); db.setSettingRaw("overviewTiles", JSON.stringify(k.flatMap((x) => { if (x.typ !== "rule" || x.ruleId !== m.id) return [x]; if (da) return []; da = true; const { ruleId: _r, ...rest } = x; return [{ ...rest, typ: "urlaub" }]; }))); }
  await pruefeUrlaub(true);
  db.addLog(db.LOG_LEVELS.info, "urlaub", `Die Regel „${m.name}“ ist durch die Bedingung „Urlaubsmodus“ ersetzt${m.nutzer.length ? ` in ${m.nutzer.map((n) => `„${n}“`).join(", ")}` : ""}.`); return null;
}
export function urlaubStand() {
  const u = einstellung(), z = zustand(u);
  return {
    zustand: z, start: z === "aus" ? null : u.urlaubStart ?? null, ende: z === "aus" ? null : u.urlaubEnde ?? null, regel: u.urlaubRegel ?? null, merker: merkerRegel(),
    schwelleWatt: u.params.schwelleWatt ?? 15, bestaetigungMin: u.params.bestaetigungMin ?? 10,
    verbraucher: u.ueberwachteVerbraucher ?? [], hue: u.ueberwachteHue ?? [], wasser: u.ueberwacheWasser === true,
    meldungen: z === "laeuft" ? getAnomalieStatus().aktiv.filter((a) => a.detektorId === "urlaub").map((a) => ({ id: a.id, name: a.objektName, detail: a.detail, seit: a.seit })) : [],
  };
}

// Ein- oder ausschalten. Liefert eine Fehlermeldung oder null.
export async function schalteUrlaub(b: { an?: unknown; start?: unknown; ende?: unknown }): Promise<string | null> {
  if (typeof b.an !== "boolean") return "Es fehlt, ob der Urlaubsmodus ein- oder ausgeschaltet werden soll.";
  const start = b.start || null, ende = b.ende || null, heute = tagVon(new Date());
  if (b.an) {
    if ((start && !istTag(start)) || (ende && !istTag(ende))) return "Das Datum ist ungültig.";
    if (ende && (ende as string) < heute) return "Der letzte Tag liegt in der Vergangenheit.";
    if (start && ende && ende < start) return "Der letzte Tag liegt vor dem ersten.";
  }
  aendere(b.an ? { enabled: true, urlaubStart: start as string | null, urlaubEnde: ende as string | null } : { enabled: false, urlaubStart: null, urlaubEnde: null });
  await pruefeUrlaub(true); return null;
}

export async function speichereUrlaub(b: any): Promise<void> {
  const liste = (x: unknown, alt: string[] | undefined) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : alt), u = einstellung(), zahl = (x: unknown, min: number, alt: number | undefined) => (typeof x === "number" && Number.isFinite(x) ? Math.max(min, x) : alt);
  aendere({
    params: { ...u.params, schwelleWatt: zahl(b?.schwelleWatt, 1, u.params.schwelleWatt)!, bestaetigungMin: zahl(b?.bestaetigungMin, 0, u.params.bestaetigungMin)! },
    ueberwachteVerbraucher: liste(b?.verbraucher, u.ueberwachteVerbraucher), ueberwachteHue: liste(b?.hue, u.ueberwachteHue),
    ueberwacheWasser: typeof b?.wasser === "boolean" ? b.wasser : u.ueberwacheWasser, urlaubRegel: b?.regel === null || typeof b?.regel === "string" ? b.regel || null : u.urlaubRegel,
  });
  await pruefeUrlaub(true);
}

// Beginn und Ende bemerken: Regel starten und stoppen, Abgelaufenes ausschalten. Läuft alle
// 30 Sekunden und gleich nach jeder Änderung, immer nacheinander.
let kette: Promise<void> = Promise.resolve();
export function pruefeUrlaub(vonHand = false): Promise<void> { const p = kette.then(() => pruefe(vonHand)); kette = p.catch(() => {}); return p; }
async function pruefe(vonHand: boolean): Promise<void> {
  const u = einstellung(), laeuft = zustand(u) === "laeuft", ende = u.urlaubEnde; let lief: { regel: string | null } | null = null;
  try { lief = JSON.parse(db.getSettingRaw(LIEF) || "null"); } catch { /* wie nicht gelaufen */ }
  if (u.enabled && ende && ende < tagVon(new Date())) aendere({ enabled: false, urlaubStart: null, urlaubEnde: null });
  const regel = laeuft ? u.urlaubRegel ?? null : null, alt = lief?.regel ?? null;
  if (laeuft === !!lief && regel === alt) return;
  // Erst merken, dann schalten: Scheitert eine Regel, meldet sie das selbst und wird nicht jede halbe Minute neu gestartet.
  db.setSettingRaw(LIEF, laeuft ? JSON.stringify({ regel }) : "");
  if (alt && alt !== regel) await manualTrigger(alt, false);
  if (regel && regel !== alt && !(await manualTrigger(regel, true))) db.addLog(db.LOG_LEVELS.warn, "urlaub", "Die Regel, die im Urlaub mitlaufen soll, gibt es nicht mehr.");
  if (laeuft === !!lief) return;
  const text = laeuft ? `Der Urlaubsmodus läuft${ende ? ` bis einschließlich ${deutsch(ende)}` : ""}.` : "Der Urlaubsmodus ist beendet, das Haus wird nicht mehr überwacht.";
  db.addLog(db.LOG_LEVELS.info, "urlaub", text);
  if (!vonHand) void sendNtfy(text, { title: laeuft ? "FLUX: Schönen Urlaub" : "FLUX: Urlaubsmodus beendet", tags: ["palm_tree"], triggerId: "anomalie:urlaub" }).catch(() => {});
}
