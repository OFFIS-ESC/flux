// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Urlaubsmodus: von Hand oder nach Plan, mit oder ohne Ende, auf Wunsch zur Uhrzeit. Solange er läuft, meldet
// die Anomalie-Erkennung, wenn sich zu Hause etwas tut (Detektor „urlaub“ in anomaly.ts, dort
// liegen auch die Einstellungen). Regeln fragen ihn über die Bedingung „Urlaubsmodus“ ab. Wer früher eine Regel
// ausgewählt hat, die mitläuft, behält sie.
import { getAnomalieConfig, getAnomalieStatus, saveAnomalieConfig } from "../auswertung/anomaly.js";
import * as db from "../db.js";
import { aendereUeberall } from "../nutzer/kacheln.js";
import { sendNtfy } from "../nutzer/notify.js";
import { manualTrigger } from "./rules.js";
import { urlaubMelder, urlaubsPhase, urlaubsZeit, zeitraumPasst } from "./urlaubMelder.js";
import type { AnomalieDetektorConfig, AutomationRule, RuleCondition } from "../types.js";

export type Zustand = "aus" | "geplant" | "laeuft";
const LIEF = "urlaubLief"; // JSON { regel }, solange der Urlaub läuft

// Datum in Ortszeit als JJJJ-MM-TT.
export const tagVon = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const istTag = (t: unknown): t is string =>
  typeof t === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(t) &&
  !Number.isNaN(Date.parse(`${t}T12:00:00`)) &&
  tagVon(new Date(`${t}T12:00:00`)) === t;

const istZeit = (t: unknown): t is string =>
  typeof t === "string" &&
  istTag(t.slice(0, 10)) &&
  (t.length === 10 || /^T([01]\d|2[0-3]):[0-5]\d$/.test(t.slice(10)));

const einstellung = (): AnomalieDetektorConfig => getAnomalieConfig().detektoren.find((d) => d.id === "urlaub")!;

function aendere(p: Partial<AnomalieDetektorConfig>): void {
  const c = getAnomalieConfig();
  saveAnomalieConfig({ ...c, detektoren: c.detektoren.map((d) => (d.id === "urlaub" ? { ...d, ...p } : d)) });
}

// Urlaub geplant, läuft oder aus?
export function zustand(u = einstellung(), jetztMs = Date.now()): Zustand {
  const p = u.enabled ? urlaubsPhase(u.urlaubStart, u.urlaubEnde, jetztMs) : "vorbei";
  return p === "vorbei" ? "aus" : p;
}

urlaubMelder.laeuft = () => zustand() === "laeuft";

// Früher ließ sich „Es ist Urlaub“ nur über eine eigene Regel ohne Aktionen abfragen. Diese Merker-Regel ist neben dem
// Schalter doppelt. Gefunden wird sie, wenn sie mitläuft oder „Urlaubsmodus“ heißt, selbst nichts tut und nirgends
// gestartet wird.
type Gruppe = AutomationRule["onWhen"];

const fragtAb = (g: Gruppe | undefined, id: string): boolean =>
  !!g &&
  ((g.conditions ?? []).some((c) => c.kind === "ruleRunning" && c.ruleId === id) ||
    (g.groups ?? []).some((x) => fragtAb(x, id)));

const ersetze = (g: Gruppe, id: string): Gruppe => ({
  ...g,
  conditions: (g.conditions ?? []).map((c): RuleCondition => {
    if (c.kind !== "ruleRunning" || c.ruleId !== id) return c;
    const { ruleId: _r, ruleRunningExpected: e, ...rest } = c;
    return { ...rest, kind: "urlaub", urlaubExpected: e !== false };
  }),
  ...(g.groups ? { groups: g.groups.map((x) => ersetze(x, id)) } : {}),
});

// Regel, die als Merker für den Urlaub dient, und wer sie abfragt.
export function merkerRegel(): { id: string; name: string; nutzer: string[] } | null {
  const regeln = db.loadRules();
  const mit = einstellung().urlaubRegel;
  const regel = regeln.find((x) => x.id === mit) ?? regeln.find((x) => x.name.trim().toLowerCase() === "urlaubsmodus");
  if (
    !regel ||
    regel.onActions?.length ||
    regel.offActions?.length ||
    regel.notifyOnActivate ||
    regel.onWhen?.conditions?.length ||
    regel.onWhen?.groups?.length
  ) {
    return null;
  }

  const gestartet =
    regeln.some((x) => [...(x.onActions ?? []), ...(x.offActions ?? [])].some((a) => a.ruleId === regel.id)) ||
    db.loadAccessEntries().some((e: any) => e.ausloeseRegeln?.includes(regel.id));
  return gestartet
    ? null
    : {
        id: regel.id,
        name: regel.name,
        nutzer: regeln
          .filter((x) => x.id !== regel.id && (fragtAb(x.onWhen, regel.id) || fragtAb(x.offWhen, regel.id)))
          .map((x) => x.name),
      };
}

// Ersetzt die Abfragen der Merker-Regel durch die Bedingung „Urlaubsmodus“ und löscht die Regel. Nur auf Wunsch des
// Nutzers.
export async function loeseMerkerAb(): Promise<string | null> {
  const merker = merkerRegel();
  if (!merker) return "Es gibt keine Regel, die sich ablösen lässt.";
  await manualTrigger(merker.id, false);
  if (einstellung().urlaubRegel === merker.id) aendere({ urlaubRegel: null });
  db.saveRules(
    db
      .loadRules()
      .filter((r) => r.id !== merker.id)
      .map((r) => ({ ...r, onWhen: ersetze(r.onWhen, merker.id), offWhen: ersetze(r.offWhen, merker.id) })),
  );

  // Ihre Kachel auf der Übersicht wird zur Kachel des Urlaubsmodus.
  aendereUeberall((k) => {
    let da = k.some((x) => x.typ === "urlaub");
    return k.flatMap((x) => {
      if (x.typ !== "rule" || x.ruleId !== merker.id) return [x];
      if (da) return [];
      da = true;
      const { ruleId: _r, ...rest } = x;
      return [{ ...rest, typ: "urlaub" }];
    });
  });

  await pruefeUrlaub(true);
  db.addLog(
    db.LOG_LEVELS.info,
    "urlaub",
    `Die Regel „${merker.name}“ ist durch die Bedingung „Urlaubsmodus“ ersetzt${merker.nutzer.length ? ` in ${merker.nutzer.map((n) => `„${n}“`).join(", ")}` : ""}.`,
  );

  return null;
}

// Zustand für Seite und Kachel.
export function urlaubStand() {
  const detektor = einstellung();
  const aktuell = zustand(detektor);
  return {
    zustand: aktuell,
    start: aktuell === "aus" ? null : (detektor.urlaubStart ?? null),
    ende: aktuell === "aus" ? null : (detektor.urlaubEnde ?? null),
    regel: detektor.urlaubRegel ?? null,
    merker: merkerRegel(),
    schwelleWatt: detektor.params.schwelleWatt ?? 15,
    bestaetigungMin: detektor.params.bestaetigungMin ?? 10,
    verbraucher: detektor.ueberwachteVerbraucher ?? [],
    hue: detektor.ueberwachteHue ?? [],
    wasser: detektor.ueberwacheWasser === true,
    meldungen:
      aktuell === "laeuft"
        ? getAnomalieStatus()
            .aktiv.filter((a) => a.detektorId === "urlaub")
            .map((a) => ({ id: a.id, name: a.objektName, detail: a.detail, seit: a.seit }))
        : [],
  };
}

// Ein- oder ausschalten. Liefert eine Fehlermeldung oder null.
export async function schalteUrlaub(eingabe: {
  an?: unknown;
  start?: unknown;
  ende?: unknown;
}): Promise<string | null> {
  if (typeof eingabe.an !== "boolean") return "Es fehlt, ob der Urlaubsmodus ein- oder ausgeschaltet werden soll.";
  const start = eingabe.start || null;
  const ende = eingabe.ende || null;
  if (eingabe.an) {
    if ((start && !istZeit(start)) || (ende && !istZeit(ende))) return "Das Datum ist ungültig.";
    if (ende && urlaubsPhase(null, ende as string, Date.now()) === "vorbei") {
      return "Das Ende liegt in der Vergangenheit.";
    }
    if (start && ende && !zeitraumPasst(start as string, ende as string)) return "Das Ende liegt vor dem Beginn.";
  }

  aendere(
    eingabe.an
      ? { enabled: true, urlaubStart: start as string | null, urlaubEnde: ende as string | null }
      : { enabled: false, urlaubStart: null, urlaubEnde: null },
  );

  await pruefeUrlaub(true);
  return null;
}

// Zeitraum und Einstellungen speichern und sofort anwenden.
export async function speichereUrlaub(eingabe: any): Promise<void> {
  const liste = (x: unknown, alt: string[] | undefined) =>
    Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : alt;
  const detektor = einstellung();
  const zahl = (x: unknown, min: number, alt: number | undefined) =>
    typeof x === "number" && Number.isFinite(x) ? Math.max(min, x) : alt;

  aendere({
    params: {
      ...detektor.params,
      schwelleWatt: zahl(eingabe?.schwelleWatt, 1, detektor.params.schwelleWatt)!,
      bestaetigungMin: zahl(eingabe?.bestaetigungMin, 0, detektor.params.bestaetigungMin)!,
    },
    ueberwachteVerbraucher: liste(eingabe?.verbraucher, detektor.ueberwachteVerbraucher),
    ueberwachteHue: liste(eingabe?.hue, detektor.ueberwachteHue),
    ueberwacheWasser: typeof eingabe?.wasser === "boolean" ? eingabe.wasser : detektor.ueberwacheWasser,
    urlaubRegel:
      eingabe?.regel === null || typeof eingabe?.regel === "string" ? eingabe.regel || null : detektor.urlaubRegel,
  });

  await pruefeUrlaub(true);
}

// Beginn und Ende bemerken: Regel starten und stoppen, Abgelaufenes ausschalten. Läuft alle
// 30 Sekunden und gleich nach jeder Änderung, immer nacheinander.
let kette: Promise<void> = Promise.resolve();

// Beginn und Ende des Urlaubs umsetzen. Läuft nie zweimal gleichzeitig.
export function pruefeUrlaub(vonHand = false): Promise<void> {
  const p = kette.then(() => pruefe(vonHand));
  kette = p.catch(() => {});
  return p;
}

async function pruefe(vonHand: boolean): Promise<void> {
  const detektor = einstellung();
  const laeuft = zustand(detektor) === "laeuft";
  const ende = detektor.urlaubEnde;
  let lief: { regel: string | null } | null = null;
  try {
    lief = JSON.parse(db.getSettingRaw(LIEF) || "null");
  } catch {
    /* wie nicht gelaufen */
  }

  if (detektor.enabled && ende && urlaubsPhase(null, ende, Date.now()) === "vorbei") {
    aendere({ enabled: false, urlaubStart: null, urlaubEnde: null });
  }
  const regel = laeuft ? (detektor.urlaubRegel ?? null) : null;
  const alt = lief?.regel ?? null;
  if (laeuft === !!lief && regel === alt) return;
  // Erst merken, dann schalten: Scheitert eine Regel, meldet sie das selbst und wird nicht jede halbe Minute neu
  // gestartet.
  db.setSettingRaw(LIEF, laeuft ? JSON.stringify({ regel }) : "");
  if (alt && alt !== regel) await manualTrigger(alt, false);
  if (regel && regel !== alt && !(await manualTrigger(regel, true))) {
    db.addLog(db.LOG_LEVELS.warn, "urlaub", "Die Regel, die im Urlaub mitlaufen soll, gibt es nicht mehr.");
  }
  if (laeuft === !!lief) return;
  const text = laeuft
    ? `Der Urlaubsmodus läuft${ende ? ` bis ${ende.length > 10 ? "" : "einschließlich "}${urlaubsZeit(ende)}` : ""}.`
    : "Der Urlaubsmodus ist beendet, das Haus wird nicht mehr überwacht.";
  db.addLog(db.LOG_LEVELS.info, "urlaub", text);
  if (!vonHand) {
    void sendNtfy(text, {
      title: laeuft ? "FLUX: Schönen Urlaub" : "FLUX: Urlaubsmodus beendet",
      tags: ["palm_tree"],
      triggerId: "anomalie:urlaub",
    }).catch(() => {});
  }
}
