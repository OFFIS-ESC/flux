// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Wochen-Fahrplan-Scheduler für die Wärmepumpe. FLUX fährt den Fahrplan selbst ab:
// Ein minütlicher Takt prüft, ob der Schaltzeitpunkt eines Eintrags für den heutigen
// Wochentag gerade erreicht wurde, und sendet dann dessen SET-Aktionen an HeishaMon.
// Beim Start/Reload wird zusätzlich der "für jetzt gültige" Eintrag einmal angewandt
// (Catch-up), damit nach einem Neustart der korrekte Zustand steht.
//
// Begründung (siehe Konzept): HeishaMon kann das WP-INTERNE Zeitprogramm nicht
// beschreiben (kein Schedule-Entry-Topic). Deshalb hält FLUX den Plan und schaltet
// aktiv. Das WP-interne Programm bleibt dabei auf "aus" (SetMainSchedule=0).

import { behoben, stoerung, ueberwacht } from "../betrieb/stoerungen.js";
import * as db from "../db.js";
import { getSources } from "../poller.js";
import { sendHeishaCommands } from "../geraete/heishaControl.js";
import { tickWwBoost } from "./wwBoost.js";
import { steuerWp } from "./wpGeraet.js";

let schedulerAktiv = false; // vom Nutzer gesetzter Gesamt-Schalter
let zuletzt: number | null = null; // Minute (seit 1970) des letzten Ticks
let tickLaeuft = false;

// Wochenplan der Wärmepumpe ein- oder ausschalten.
export function setSchedulerAktiv(on: boolean): void {
  schedulerAktiv = on;
}

// Läuft der Wochenplan?
export function istSchedulerAktiv(): boolean {
  return schedulerAktiv;
}

// Wochentag 0..6 (0=Montag) aus einem Date.
function wochentag(d: Date): number {
  return (d.getDay() + 6) % 7;
}

function hhmm(d: Date): string {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

// Minuten seit Wochenbeginn (Mo 00:00) für einen Schaltpunkt – für "welcher Eintrag
// gilt jetzt" (Catch-up) und die Sortierung.
function wochenMinute(tag: number, zeit: string): number {
  const [h, m] = zeit.split(":").map(Number);
  return tag * 1440 + h * 60 + m;
}

// Die HeishaMon-WP-Quelle finden.
function wpQuelle() {
  return steuerWp(getSources());
}

// Was die Wärmepumpe nicht erreicht hat, je Einstellung der letzte Wunsch. Der Takt versucht es
// jede Minute wieder, bis es klappt oder ein späterer Schaltpunkt etwas anderes will.
const offen = new Map<string, number | string>();
let offenSeit = 0;
const OFFEN_MAX_MS = 12 * 3600_000;

async function holeNach(): Promise<void> {
  if (!offen.size) return;
  const wp = wpQuelle();
  if (!wp || wp.heishaControlEnabled !== true || Date.now() - offenSeit > OFFEN_MAX_MS) {
    offen.clear();
    return;
  }
  const was = [...offen].map(([set, value]) => ({ set, value }));
  const antwort = await sendHeishaCommands(wp.url ?? "", true, was);
  if (!antwort.ok) return;
  for (const { set, value } of was) if (offen.get(set) === value) offen.delete(set);
  for (const e of antwort.results)
    db.addHeishaLog(wp.id, `[Fahrplan nachgeholt] ${e.set}`, e.value, e.ok, e.error ?? null);
  behoben("wp:fahrplan");
}

// Aktionen eines Eintrags senden (nur wenn Steuerung freigeschaltet).
async function sendeEintrag(eintrag: db.WpScheduleEntry, grund: string): Promise<void> {
  if (eintrag.aktionen.length === 0) return;
  const wp = wpQuelle();
  const scheitert = (grund: string) =>
    stoerung("wp:fahrplan", {
      stufe: "fehler",
      ereignis: true,
      titel: "Der Fahrplan der Wärmepumpe wurde nicht übernommen",
      folge: `Der Schaltpunkt um ${eintrag.zeit} Uhr ist ausgefallen. Die Wärmepumpe läuft mit den alten Einstellungen weiter.${offen.size ? " FLUX versucht es jede Minute wieder." : ""}`,
      tun: "Prüfe HeishaMon und stelle die Werte unter Wärme, Steuerung bei Bedarf von Hand ein.",
      detail: grund,
      seite: "wp-steuerung",
    });

  if (!wp) return scheitert("Es ist keine steuerbare Wärmepumpe eingerichtet");
  const antwort = await sendHeishaCommands(wp.url ?? "", wp.heishaControlEnabled === true, eintrag.aktionen);
  // Nur Übertragungsfehler lohnen einen neuen Versuch, unzulässige Werte und fehlende Freigabe nicht.
  const unterwegs = antwort.ok ? [] : antwort.results.filter((x) => !x.ok && x.error === antwort.error);
  for (const a of eintrag.aktionen) offen.delete(a.set);
  if (unterwegs.length) {
    if (!offen.size) offenSeit = Date.now();
    for (const x of unterwegs) offen.set(x.set, x.value);
  }
  for (const erg of antwort.results) {
    db.addHeishaLog(wp.id, `[Fahrplan ${grund}] ${erg.set}`, erg.value, erg.ok, erg.error ?? null);
  }

  if (antwort.ok) {
    behoben("wp:fahrplan");
  } else {
    scheitert(
      antwort.error ??
        antwort.results
          .filter((x) => !x.ok)
          .map((x) => `${x.set}: ${x.error}`)
          .join(", "),
    );
  }
}

// Der minütliche Tick: schaltet alles, was seit dem letzten Tick fällig wurde. Nur auf die
// aktuelle Minute zu sehen reicht nicht, denn der Takt verrutscht und überspringt dann eine.
export async function tick(): Promise<void> {
  const jetzt = Math.floor(Date.now() / 60_000);
  const seit = zuletzt;
  if (tickLaeuft) return; // der nächste holt nach
  zuletzt = jetzt;
  if (!schedulerAktiv) offen.clear();
  if (!schedulerAktiv || seit === jetzt || (seit != null && seit > jetzt)) return;
  tickLaeuft = true;
  try {
    // Nach längerer Pause (Rechner im Ruhezustand) zählt nur noch, was jetzt gelten soll.
    if (seit != null && jetzt - seit > 60) return await catchUp();
    await holeNach();
    for (let m = seit == null ? jetzt : seit + 1; m <= jetzt; m++) {
      const d = new Date(m * 60_000);
      const tag = wochentag(d);
      const zeit = hhmm(d);
      for (const e of db.getWpSchedule()) {
        if (e.aktiv && e.tage.includes(tag) && e.zeit === zeit) await sendeEintrag(e, "Zeitpunkt");
      }
    }
  } finally {
    tickLaeuft = false;
  }
}

// Catch-up: beim Start/Aktivieren den zuletzt fälligen Schaltpunkt VOR "jetzt" (über
// die Woche rückwärts) einmal anwenden, damit der aktuell gültige Zustand steht.
export async function catchUp(): Promise<void> {
  if (!schedulerAktiv) return;
  const eintraege = db.getWpSchedule().filter((e) => e.aktiv && e.aktionen.length > 0 && e.tage.length > 0);
  if (eintraege.length === 0) return;
  const jetzt = new Date();
  const jetztMin = wochenMinute(wochentag(jetzt), hhmm(jetzt));
  // Alle (Tag,Zeit)-Schaltpunkte über die Woche aufspannen und den letzten <= jetzt
  // finden (mit Umlauf über das Wochenende hinweg).
  let best: { eintrag: db.WpScheduleEntry; min: number } | null = null;
  for (const e of eintraege) {
    for (const t of e.tage) {
      const m = wochenMinute(t, e.zeit);
      // Abstand rückwärts von jetzt (0..10080 min), der kleinste gewinnt.
      const abstand = (jetztMin - m + 10080) % 10080;
      if (best == null || abstand < best.min) best = { eintrag: e, min: abstand };
    }
  }

  if (best) await sendeEintrag(best.eintrag, "Catch-up");
}

// Fahrplan ein- oder ausschalten. Beim Einschalten das Zeitprogramm der Wärmepumpe selbst
// abschalten, damit sich nichts überlagert, und den aktuell gültigen Schaltpunkt anwenden.
export async function schalteFahrplan(on: boolean): Promise<void> {
  db.setSettingRaw("wpSchedulerAktiv", on ? "1" : "0");
  setSchedulerAktiv(on);
  const wp = wpQuelle();
  if (!on || wp?.heishaControlEnabled !== true) return;
  await sendHeishaCommands(wp.url ?? "", true, [{ set: "SetMainSchedule", value: 0 }]).catch(() => {});
  await catchUp().catch(() => {});
}

let timer: ReturnType<typeof setInterval> | null = null;

// Wochenplan starten: jede Minute prüfen, ob ein Befehl fällig ist.
export function startWpScheduler(): void {
  // Aktiv-Status aus den Settings laden.
  schedulerAktiv = db.getSettingRaw("wpSchedulerAktiv") === "1";
  if (timer) clearInterval(timer);
  // Catch-up einmal verzögert (nach dem ersten HeishaMon-Poll).
  const folge = "Schaltpunkte der Wärmepumpe können ausfallen.";
  setTimeout(
    ueberwacht("wp:nachholen", "Der Fahrplan der Wärmepumpe ließ sich nach dem Start nicht anwenden", folge, catchUp),
    20000,
  );
  // Minütlicher Takt: Fahrplan-Schaltpunkte UND Warmwasser-Boost-Überwachung.
  const fahrplan = ueberwacht("wp:takt", "Der Fahrplan der Wärmepumpe läuft nicht", folge, tick);
  const boost = ueberwacht(
    "wp:boost",
    "Der Warmwasser-Boost wird nicht überwacht",
    "Er endet womöglich nicht von selbst.",
    tickWwBoost,
  );

  timer = setInterval(() => {
    void fahrplan();
    void boost();
  }, 60 * 1000);
}
