// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Urlaubsmodus: von Hand oder nach Plan, mit oder ohne letzten Tag. Solange er läuft, meldet
// die Anomalie-Erkennung, wenn sich zu Hause etwas tut (Detektor „urlaub“ in anomaly.ts, dort
// liegen auch die Einstellungen). Auf Wunsch läuft eine Regel mit, etwa um die Heizung abzusenken.
import { getAnomalieConfig, getAnomalieStatus, saveAnomalieConfig } from "./anomaly.js";
import * as db from "./db.js";
import { sendNtfy } from "./notify.js";
import { manualTrigger } from "./rules.js";
import type { AnomalieDetektorConfig } from "./types.js";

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
export function urlaubStand() {
  const u = einstellung(), z = zustand(u);
  return {
    zustand: z, start: z === "aus" ? null : u.urlaubStart ?? null, ende: z === "aus" ? null : u.urlaubEnde ?? null, regel: u.urlaubRegel ?? null,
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
