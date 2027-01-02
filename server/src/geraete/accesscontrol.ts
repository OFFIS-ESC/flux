// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Zugangskontrolle: Whitelist-Prüfung, Aktions-Auslösung, Feedback.
//
// Hängt sich in den Ereignis-Hook des Reader-Moduls (Schritt 1). Für jedes
// empfangene card/pin-Ereignis wird geprüft, ob eine passende, aktive und aktuell
// gültige Berechtigung existiert. Wenn ja: Aktionen + Regeln auslösen, "ok"-
// Feedback senden. Wenn nein: "denied"-Feedback. Das Protokoll wird um Ergebnis
// und Klartext-Namen ergänzt.

import { meldungVon } from "../gemeinsam/fehlermeldung.js";
import type { AccessEntry } from "../types.js";
import type { SourceConfig } from "../quellen/sources.js";
import * as db from "../db.js";
import { setAccessEreignisHook, sendeFeedback } from "./accessreader.js";
import { pushe, stoerung } from "../betrieb/stoerungen.js";
import { sendNtfy } from "../nutzer/notify.js";

// Callback zum Ausführen einer RuleAction (wird von index.ts gesetzt, damit die
// vorhandene Aktions-Ausführung der Regeln wiederverwendet wird).
// triggerId: Auslöser-ID für das Kanal-Routing der Push-Nachrichten. Für die
// Zugangskontrolle "access:<entryId>", damit sich die Push-Nachrichten je Tag/PIN
// in den Benachrichtigungen einzelnen Kanälen zuordnen lassen.
type AktionRunner = (action: any, triggerId?: string) => Promise<void> | void;
let aktionRunner: AktionRunner | null = null;

// Verbindet die Zugangskontrolle mit der Ausführung von Aktionen (start.ts).
export function setAccessAktionRunner(fn: AktionRunner): void {
  aktionRunner = fn;
}

// Callback zum Auslösen einer Regel per ID (wie /api/rules/:id/trigger).
type RegelTrigger = (ruleId: string) => Promise<void> | void;
let regelTrigger: RegelTrigger | null = null;

// Verbindet die Zugangskontrolle mit dem Auslösen von Regeln (start.ts).
export function setAccessRegelTrigger(fn: RegelTrigger): void {
  regelTrigger = fn;
}

// Prüft, ob eine Berechtigung JETZT zeitlich gültig ist.
function zeitlichGueltig(eintrag: AccessEntry, jetzt: Date): boolean {
  if (eintrag.ablauf) {
    // Ablaufdatum inklusive: bis Ende des Tages gültig.
    const ab = new Date(eintrag.ablauf + "T23:59:59");
    if (!Number.isNaN(ab.getTime()) && jetzt > ab) return false;
  }

  if (eintrag.wochentage && eintrag.wochentage.length > 0) {
    if (!eintrag.wochentage.includes(jetzt.getDay())) return false;
  }

  if (eintrag.vonUhr || eintrag.bisUhr) {
    const min = jetzt.getHours() * 60 + jetzt.getMinutes();
    const parse = (s?: string) => {
      if (!s) return null;
      const [h, m] = s.split(":").map(Number);
      return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
    };

    const von = parse(eintrag.vonUhr);
    const bis = parse(eintrag.bisUhr);
    if (von != null && bis != null) {
      // Fenster, ggf. über Mitternacht (von > bis).
      if (von <= bis) {
        if (min < von || min > bis) return false;
      } else {
        if (min < von && min > bis) return false;
      }
    } else if (von != null) {
      if (min < von) return false;
    } else if (bis != null) {
      if (min > bis) return false;
    }
  }

  return true;
}

// Default-Zeitfenster für die PIN-Eingabe nach dem Tag (Kombi-Modus).
const KOMBI_TIMEOUT_SEK_DEFAULT = 8;

// Offene Kombi-Anforderung je Reader-Quelle: Tag wurde vorgehalten, es wird noch
// auf die PIN gewartet. Gilt nur innerhalb des Zeitfensters des Eintrags.
const pendingKombi = new Map<string, { entryId: string; ts: number }>();

// --- Sperre gegen Durchprobieren von PINs ---
// Nach fünf falschen Eingaben ruht das Tastenfeld fünf Minuten, danach mit jedem weiteren
// Fehlversuch doppelt so lange, höchstens eine Stunde. Karten öffnen weiter, sonst könnte
// jemand die Bewohner aussperren. Zurück auf null geht es erst mit einem gültigen Zutritt.
const MAX_FALSCH = 5,
  SPERRE_MIN = 5,
  SPERRE_MAX_MIN = 60;

const falsch = new Map<string, { n: number; bis: number; letzter: string; ts: number }>();

// Ende der Sperre nach falschen PINs (ms seit 1970) oder null, wenn das Tastenfeld frei ist.
export const pinSperre = (sourceId: string): number | null => {
  const f = falsch.get(sourceId);
  return f && f.bis > Date.now() ? f.bis : null;
};

// Sperre des Tastenfelds vorzeitig aufheben.
export function hebeSperreAuf(sourceId: string): void {
  if (falsch.delete(sourceId)) db.addLog(db.LOG_LEVELS.info, "access", "Sperre des Tastenfelds aufgehoben");
}

function zaehleFalsch(src: SourceConfig, wert: string): void {
  const fehlversuche = falsch.get(src.id) ?? { n: 0, bis: 0, letzter: "", ts: 0 };
  const jetzt = Date.now();
  // Dieselbe Eingabe kurz hintereinander ist kein Durchprobieren, sondern ein doppelt gelesener Anhänger.
  if (fehlversuche.bis > jetzt || (fehlversuche.letzter === wert && jetzt - fehlversuche.ts < 10_000)) return;
  fehlversuche.n++;
  fehlversuche.letzter = wert;
  fehlversuche.ts = jetzt;
  falsch.set(src.id, fehlversuche);
  if (fehlversuche.n < MAX_FALSCH) return;
  const min = Math.min(SPERRE_MAX_MIN, SPERRE_MIN * 2 ** (fehlversuche.n - MAX_FALSCH));
  fehlversuche.bis = jetzt + min * 60_000;
  stoerung(`zugang:sperre:${src.id}`, {
    stufe: "warnung",
    ereignis: true,
    titel: `„${src.label}“: ${fehlversuche.n} falsche Eingaben in Folge`,
    folge: `Das Tastenfeld nimmt ${min} Minuten lang keine PIN an. Karten öffnen weiter.`,
    tun: "Sieh im Protokoll der Zugangskontrolle nach. Dort lässt sich die Sperre auch aufheben.",
    seite: "zugangskontrolle",
  });

  void pushe().catch(() => {}); // sofort aufs Handy, nicht erst beim nächsten Sammeln
}

// --- Push bei abgewiesenen Eingaben ---
// Auslöser für die Kanal-Zuordnung unter „Benachrichtigungen“. Die eingegebene PIN steht nie in der Nachricht.
export const FEHLVERSUCH = "access:fehlversuch";
const zuletztGemeldet = new Map<string, { wert: string; ts: number }>();

function meldeFehlversuch(src: SourceConfig, wert: string, was: string): void {
  const zuletzt = zuletztGemeldet.get(src.id);
  const jetzt = Date.now();
  if (zuletzt?.wert === wert && jetzt - zuletzt.ts < 10_000) return; // doppelt gelesen
  zuletztGemeldet.set(src.id, { wert, ts: jetzt });
  const fehlversuche = falsch.get(src.id);
  const min = fehlversuche && fehlversuche.bis > jetzt ? Math.round((fehlversuche.bis - jetzt) / 60_000) : 0;
  const text = `${was}${fehlversuche && fehlversuche.n > 1 ? ` Das war der ${fehlversuche.n}. Fehlversuch in Folge.` : ""}${min ? ` Das Tastenfeld nimmt jetzt ${min} Minuten lang keine PIN an.` : ""}`;
  void sendNtfy(text, {
    title: "FLUX: Zutritt abgewiesen",
    priority: 4,
    tags: ["no_entry"],
    triggerId: FEHLVERSUCH,
  }).catch(() => {});
}

const giltNicht = (src: SourceConfig, art: string, name: string): string =>
  `${art} „${name}“ an „${src.label}“ abgewiesen, sie gilt gerade nicht.`;

// Zählt und meldet. Während der Sperre bleibt es still, sonst käme bei jedem Tastendruck eine Nachricht.
function falscheEingabe(src: SourceConfig, wert: string, was: string): void {
  verweigere(src, "unbekannt", null);
  if (pinSperre(src.id)) return;
  zaehleFalsch(src, wert);
  meldeFehlversuch(src, wert, was);
}

// Gewährt den Zugang für einen (zeitlich bereits geprüften) Eintrag: Protokoll,
// Feedback, Aktionen + Regeln auslösen.
async function gewaehreZugang(src: SourceConfig, treffer: AccessEntry, art: string, wert: string): Promise<void> {
  falsch.delete(src.id);
  db.updateLetztesAccessResult(src.id, "ok", treffer.name);
  sendeFeedback(src, "ok");
  db.addLog(
    db.LOG_LEVELS.info,
    "access",
    `Zugang gewährt: ${treffer.name} (${art === "card" ? `Karte ${wert}` : "PIN"})`,
  );

  for (const a of treffer.aktionen ?? []) {
    try {
      await aktionRunner?.(a, `access:${treffer.id}`);
    } catch (e) {
      db.addLog(db.LOG_LEVELS.warn, "access", `Aktion fehlgeschlagen: ${meldungVon(e)}`);
    }
  }

  for (const rid of treffer.ausloeseRegeln ?? []) {
    try {
      await regelTrigger?.(rid);
    } catch (e) {
      db.addLog(db.LOG_LEVELS.warn, "access", `Regel-Trigger fehlgeschlagen: ${meldungVon(e)}`);
    }
  }
}

function verweigere(src: SourceConfig, grund: string, name: string | null): void {
  db.updateLetztesAccessResult(src.id, grund, name);
  sendeFeedback(src, "denied");
}

// Ein Ereignis auswerten.
async function werteAus(
  src: SourceConfig,
  art: "card" | "pin",
  wert: string,
  _bits: number | undefined,
): Promise<void> {
  const jetzt = new Date();
  const entries = db.loadAccessEntries() as AccessEntry[];

  if (art === "card") {
    // 1) Reine Karten-Berechtigung → sofort öffnen.
    const karte = entries.find((e) => e.aktiv && e.art === "card" && e.wert !== "" && e.wert === wert);
    if (karte) {
      if (!zeitlichGueltig(karte, jetzt)) {
        verweigere(src, "abgelaufen", karte.name);
        meldeFehlversuch(src, wert, giltNicht(src, "Karte", karte.name));
        return;
      }

      await gewaehreZugang(src, karte, "card", wert);
      return;
    }

    // 2) Kombi-Berechtigung (Tag + PIN): Tag vormerken, auf PIN warten.
    const kombi = entries.find((e) => e.aktiv && e.art === "kombi" && e.wert !== "" && e.wert === wert);
    if (kombi) {
      if (!zeitlichGueltig(kombi, jetzt)) {
        verweigere(src, "abgelaufen", kombi.name);
        meldeFehlversuch(src, wert, giltNicht(src, "Karte", kombi.name));
        return;
      }

      pendingKombi.set(src.id, { entryId: kombi.id, ts: Date.now() });
      db.updateLetztesAccessResult(src.id, "pin-erwartet", kombi.name);
      db.addLog(db.LOG_LEVELS.info, "access", `Tag erkannt, PIN erwartet: ${kombi.name}`);
      sendeFeedback(src, "wait"); // Zwischen-Feedback (Firmware ohne "wait" ignoriert es)
      return;
    }

    // 3) Fallback: Keypad sendet PIN evtl. als CARD-Frame → als PIN behandeln.
    if (pendingKombi.has(src.id) || entries.some((e) => e.aktiv && e.art === "pin" && e.wert === wert)) {
      await werteAus(src, "pin", wert, _bits);
      return;
    }
    falscheEingabe(src, wert, `Unbekannte Karte oder PIN an „${src.label}“.`);
    return;
  }

  // art === "pin"
  if (pinSperre(src.id)) {
    pendingKombi.delete(src.id);
    verweigere(src, "gesperrt", null);
    return;
  }

  // 1) Offene Kombi-Anforderung dieser Quelle zuerst prüfen.
  const pend = pendingKombi.get(src.id);
  let inhaber: string | null = null;
  if (pend) {
    const kombi = entries.find((e) => e.id === pend.entryId && e.aktiv && e.art === "kombi");
    const fensterMs = (kombi?.kombiTimeoutSek ?? KOMBI_TIMEOUT_SEK_DEFAULT) * 1000;
    const frisch = Date.now() - pend.ts <= fensterMs;
    pendingKombi.delete(src.id); // in jedem Fall verbraucht
    if (kombi && frisch && (kombi.pinWert ?? "") !== "" && kombi.pinWert === wert && zeitlichGueltig(kombi, jetzt)) {
      await gewaehreZugang(src, kombi, "kombi", wert);
      return;
    }
    if (kombi && !frisch) {
      verweigere(src, "kombi-zeit", kombi.name);
      meldeFehlversuch(src, wert, `„${kombi.name}“ hat an „${src.label}“ die PIN zu spät eingegeben.`);
      return;
    }

    inhaber = kombi?.name || null;
    // Falsche PIN nach Tag: unten noch auf reine PIN prüfen, sonst verweigern.
  }

  // 2) Reine PIN-Berechtigung.
  // Nur echte PINs. Kartennummern sind oft aufgedruckt und dürfen, am Tastenfeld getippt, nicht öffnen.
  const treffer = entries.find((e) => e.aktiv && e.art === "pin" && e.wert !== "" && e.wert === wert);
  if (!treffer) {
    falscheEingabe(
      src,
      wert,
      pend && inhaber ? `Falsche PIN zur Karte von „${inhaber}“ an „${src.label}“.` : `Falsche PIN an „${src.label}“.`,
    );

    return;
  }

  if (!zeitlichGueltig(treffer, jetzt)) {
    verweigere(src, "abgelaufen", treffer.name);
    meldeFehlversuch(src, wert, giltNicht(src, "PIN", treffer.name));
    return;
  }

  await gewaehreZugang(src, treffer, "pin", wert);
}

// Auswertung aktivieren (Hook registrieren).
export function initAccessControl(): void {
  setAccessEreignisHook((src, art, wert, bits) => {
    void werteAus(src, art, wert, bits);
  });
}
