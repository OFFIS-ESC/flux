// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Zentrale Liste der Störungen. Alles, was nicht klappt und nicht von selbst auffällt,
// wird hier gemeldet: in Alltagssprache, mit der Folge und dem nächsten Schritt.
//
// Zwei Arten:
//   Zustand   hält an, bis behoben(id) aufgerufen wird (eine Quelle antwortet nicht).
//   Ereignis  ist einmal passiert (eine Regel konnte nicht schalten). Es bleibt stehen,
//             bis es beim nächsten Mal klappt oder der Nutzer es abhakt.
//
// Neue Hintergrundaufgaben bitte mit ueberwacht() einpacken, statt Fehler zu verschlucken.

import * as db from "./db.js";
import { sendNtfy } from "./notify.js";

export interface Angabe {
  stufe: "fehler" | "warnung";
  titel: string; // was klappt nicht
  folge: string; // was bedeutet das
  tun?: string; // was hilft
  detail?: string; // technische Meldung
  seite?: string; // passende Seite der Oberfläche
  ereignis?: boolean;
}
export interface Stoerung extends Angabe { id: string; seit: number; zuletzt: number; anzahl: number; stumm: boolean }
// Erst melden nach so vielen Fehlschlägen in Folge und so vielen Minuten.
interface Geduld { ab?: number; nachMin?: number; seit?: number }

const HALTBAR = 7 * 86400_000; // Ereignisse verschwinden nach einer Woche
const offen = new Map<string, Stoerung>(), wartend = new Map<string, { n: number; seit: number }>(), gepusht = new Map<string, number>();
const lies = <T>(k: string, leer: T): T => { try { return JSON.parse(db.getSettingRaw(k) ?? "") ?? leer; } catch { return leer; } };
const stumm = new Set<string>(lies<string[]>("stoerungenStumm", []));
for (const s of lies<Stoerung[]>("stoerungenEreignisse", [])) if (s?.id) { offen.set(s.id, s); gepusht.set(s.id, Date.now()); }
const merke = () => { try { db.setSettingRaw("stoerungenEreignisse", JSON.stringify([...offen.values()].filter((s) => s.ereignis))); } catch { /* Die Anzeige läuft weiter, die volle Platte wird selbst gemeldet */ } };

// Störung melden. Dieselbe `id` noch einmal zu melden erneuert sie nur. `ab` und `nachMin` verhindern Meldungen bei kurzen Aussetzern.
export function stoerung(id: string, a: Angabe, { ab = 1, nachMin = 0, seit }: Geduld = {}): void {
  const jetzt = Date.now(), da = offen.get(id);
  if (da) {
    const neu = a.detail !== da.detail; Object.assign(da, a, { zuletzt: jetzt, anzahl: da.anzahl + 1 });
    if (a.ereignis) { merke(); if (neu) protokolliere(da); }
    return;
  }
  const w = wartend.get(id) ?? { n: 0, seit: seit ?? jetzt }; w.n++; wartend.set(id, w);
  if (w.n < ab || jetzt - w.seit < nachMin * 60_000) return;
  wartend.delete(id);
  const s: Stoerung = { ...a, id, seit: w.seit, zuletzt: jetzt, anzahl: w.n, stumm: stumm.has(id) };
  offen.set(id, s); protokolliere(s); if (a.ereignis) merke();
}
const protokolliere = (s: Stoerung) => db.addLog(s.stufe === "fehler" ? db.LOG_LEVELS.error : db.LOG_LEVELS.warn, "stoerung", `${s.titel}${s.detail ? `: ${s.detail}` : ""}`);

// Störung beenden. Gab es keine, geschieht nichts.
export function behoben(id: string): void {
  wartend.delete(id);
  const s = offen.get(id); if (!s) return;
  offen.delete(id); if (s.ereignis) merke();
  db.addLog(db.LOG_LEVELS.info, "stoerung", `Behoben: ${s.titel}`);
}
// Alle Störungen einer Art aufheben, die nicht mehr gelten (etwa zu gelöschten Quellen).
// „still“ ohne Protokolleintrag, wenn eine Sammelmeldung sie ersetzt.
export function nurNoch(vorsatz: string, ids: Set<string>, still = false): void {
  for (const id of [...offen.keys(), ...wartend.keys()]) if (id.startsWith(vorsatz) && !ids.has(id)) { if (still) offen.delete(id); behoben(id); }
}
// Offene Störungen für Gesamtansicht und Statusseite.
export function getStoerungen(): Stoerung[] {
  for (const s of [...offen.values()]) if (s.ereignis && Date.now() - s.zuletzt > HALTBAR) { offen.delete(s.id); merke(); }
  return [...offen.values()].map((s) => ({ ...s, stumm: stumm.has(s.id) })).sort((a, b) => Number(a.stumm) - Number(b.stumm) || Number(b.stufe === "fehler") - Number(a.stufe === "fehler") || b.zuletzt - a.zuletzt);
}
// Vom Nutzer abgehakt. Zustände lassen sich nur stummschalten, denn sie bestehen ja weiter.
export function hakeAb(id: string): boolean { const s = offen.get(id); if (!s?.ereignis) return false; offen.delete(id); merke(); return true; }
// Zu dieser Störung keine Nachricht mehr senden. Angezeigt wird sie weiter.
export function schalteStumm(id: string, an: boolean): void { if (an) stumm.add(id); else stumm.delete(id); db.setSettingRaw("stoerungenStumm", JSON.stringify([...stumm])); }

// Technische Meldung in einen verständlichen Satz mit einem Rat übersetzen.
export function erklaere(e: unknown): { text: string; tun?: string } {
  const m = e instanceof Error ? e.message : String(e ?? ""), hat = (r: RegExp) => r.test(m) || r.test(String((e as any)?.cause?.code ?? ""));
  if (hat(/ENOTFOUND|EAI_AGAIN/)) return { text: `Der Name ist im Netzwerk nicht bekannt (${m})`, tun: "Prüfe die Adresse und ob der Router läuft." };
  if (hat(/EHOSTUNREACH|EHOSTDOWN|ENETUNREACH|ENETDOWN/)) return { text: `Das Gerät ist im Netzwerk nicht zu finden (${m})`, tun: "Prüfe Strom, WLAN und ob sich die IP-Adresse geändert hat." };
  if (hat(/ECONNREFUSED/)) return { text: `Das Gerät lehnt die Verbindung ab (${m})`, tun: "Prüfe Adresse und Port und ob der Dienst dort läuft." };
  if (hat(/timeout|timed out|ETIMEDOUT|aborted|Zeitüberschreitung/i)) return { text: `Keine Antwort in der erwarteten Zeit (${m})`, tun: "Prüfe Strom und WLAN-Empfang des Geräts." };
  if (hat(/HTTP (401|403)|unauthorized|forbidden/i)) return { text: `Der Zugang wird abgelehnt (${m})`, tun: "Prüfe Passwort, Schlüssel oder Token." };
  if (hat(/HTTP 404/)) return { text: `Die Adresse gibt es dort nicht (${m})`, tun: "Prüfe den Pfad in der Adresse. Nach einem Update des Geräts kann er sich geändert haben." };
  if (hat(/HTTP 429/)) return { text: `Der Dienst begrenzt die Zahl der Abfragen (${m})`, tun: "FLUX versucht es später erneut." };
  if (hat(/HTTP 5\d\d/)) return { text: `Die Gegenstelle meldet einen eigenen Fehler (${m})`, tun: "Meist hilft Warten oder ein Neustart des Geräts." };
  return { text: m || "unbekannter Fehler" };
}

// Hintergrundaufgabe, deren Scheitern gemeldet wird. fn darf auch asynchron sein.
export function ueberwacht(id: string, titel: string, folge: string, fn: () => unknown, geduld: Geduld = {}): () => Promise<void> {
  return async () => {
    try { await fn(); behoben(id); }
    catch (e) { const u = erklaere(e); stoerung(id, { stufe: "warnung", titel, folge, tun: u.tun, detail: u.text }, geduld); }
  };
}

// Push aufs Handy, gesammelt einmal je Minute. Zustände erst nach zwei Minuten und
// höchstens alle sechs Stunden. Stumme Geräte meldet schon die Anomalie-Erkennung.
export async function pushe(): Promise<void> {
  const jetzt = Date.now(), neu = getStoerungen().filter((s) => !s.stumm && !/^(quelle|push)/.test(s.id) && (s.ereignis || jetzt - s.seit >= 120_000) && jetzt - (gepusht.get(s.id) ?? 0) > 6 * 3600_000);
  if (!neu.length) return;
  for (const s of neu) gepusht.set(s.id, jetzt);
  await sendNtfy(neu.map((s) => `${s.titel}. ${s.folge}`).join("\n"), { title: neu.length === 1 ? "FLUX: Störung" : `FLUX: ${neu.length} Störungen`, tags: ["warning"], priority: neu.some((s) => s.stufe === "fehler") ? 4 : 3, triggerId: "system:stoerung" });
}
