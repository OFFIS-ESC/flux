// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Push-Benachrichtigungen via ntfy (https://ntfy.sh).
//
// ntfy funktioniert ohne Account: eine Nachricht wird per HTTP-POST an
// <server>/<topic> gesendet, Abonnenten dieses Topics (App/Browser) erhalten
// sie als Push. Titel, Priorität und Tags werden über HTTP-Header übergeben.

import { meldungVon } from "../gemeinsam/fehlermeldung.js";
import * as db from "../db.js";
import { behoben, erklaere, stoerung } from "../betrieb/stoerungen.js";

// Merker für den letzten Versand je Ereignis-Schlüssel (Anti-Spam) und der
// zuletzt gemeldete Zustand je Schlüssel (Flankenerkennung).
const lastSent: Record<string, number> = {};
const lastState: Record<string, boolean> = {};

export interface NtfyOptions {
  title?: string;
  priority?: 1 | 2 | 3 | 4 | 5; // 3 = default
  tags?: string[]; // Emojis/Tags, z. B. ["warning"]
  // Schlüssel zur Entprellung: gleiche Meldung wird frühestens nach
  // minIntervalMin erneut gesendet. Ohne key keine Entprellung.
  dedupeKey?: string;
  // Art der Meldung, zum Beispiel "rule:<id>" oder "anomalie:<detektor>". Danach richtet sich, wer sie bekommt.
  triggerId?: string;
  // Jemand hat genau diese Nachricht eingerichtet. Bekommt sie niemand, steht das im Protokoll.
  gewollt?: boolean;
}

// Sendet eine Nachricht an das konfigurierte ntfy-Topic. Liefert true bei
// Erfolg, false wenn deaktiviert/entprellt/fehlgeschlagen.
// Versand an EINEN konkreten Kanal (Server+Topic+Priorität).
async function sendToChannel(
  kanal: db.NtfyChannel,
  message: string,
  opts: NtfyOptions,
): Promise<{ ok: boolean; grund?: string }> {
  if (!kanal.enabled) return { ok: false, grund: "Der Empfänger ist ausgeschaltet." };
  if (!kanal.topic.trim()) return { ok: false, grund: "Es ist noch kein Topic eingetragen." };
  const base = (kanal.server || "").trim().replace(/\/+$/, "") || "https://ntfy.sh";
  const url = `${base}/${encodeURIComponent(kanal.topic.trim())}`;
  const headers: Record<string, string> = { "Content-Type": "text/plain; charset=utf-8" };
  if (opts.title) headers["Title"] = encodeHeaderUtf8(opts.title);
  const prio = opts.priority ?? kanal.priority;
  if (prio) headers["Priority"] = String(prio);
  if (opts.tags?.length) headers["Tags"] = opts.tags.join(",");
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(url, {
      method: "POST",
      headers,
      body: Buffer.from(message, "utf-8"),
      signal: controller.signal,
    });

    clearTimeout(timer);
    if (!res.ok) return { ok: false, grund: nichtZugestellt(kanal, new Error(`HTTP ${res.status}`)) };
    behoben(`push:${kanal.id}`);
    return { ok: true };
  } catch (e) {
    return { ok: false, grund: nichtZugestellt(kanal, e) };
  }
}

function nichtZugestellt(kanal: db.NtfyChannel, fehler: unknown): string {
  const erklaerung = erklaere(fehler);
  stoerung(`push:${kanal.id}`, {
    stufe: "warnung",
    ereignis: true,
    titel: `Push-Nachricht über „${kanal.name}“ nicht zugestellt`,
    folge: "Die Nachricht ist verloren, FLUX sendet sie nicht noch einmal.",
    tun: "Prüfe die Internetverbindung und schicke unter Benachrichtigungen eine Testnachricht.",
    detail: erklaerung.text,
    seite: "benachrichtigungen",
  });

  return erklaerung.text;
}

// Ein Fehler beim Protokollieren darf keine Nachricht aufhalten.
function protokolliere(message: string, opts: NtfyOptions, kanal: string, grund?: string): void {
  try {
    db.addPushLog({ titel: opts.title ?? "", text: message, kanal, gesendet: !grund, grund });
  } catch (e) {
    db.addLog(db.LOG_LEVELS.warn, "push", `Protokoll der Push-Nachrichten: ${meldungVon(e)}`);
  }
}

// Sendet eine Nachricht an alle, die diese Art Meldung (opts.triggerId) gewählt haben.
export async function sendNtfy(message: string, opts: NtfyOptions = {}): Promise<boolean> {
  // Entprellung je Ereignis (global, kanalübergreifend).
  const cfg = db.loadNotifySettings();
  if (opts.dedupeKey) {
    const now = Date.now();
    const last = lastSent[opts.dedupeKey] ?? 0;
    if (now - last < (cfg.minIntervalMin || 5) * 60_000) return false;
  }

  // Wer diese Meldung gewählt hat, steht in nachrichten.ts. Ohne Auslöser geht sie an den ersten Empfänger.
  // Erst hier geladen: notify.ts wird schon beim Start gebraucht, bevor Regeln und Quellen bereitstehen.
  const { empfaenger } = await import("./nachrichten.js");
  const ziele = opts.triggerId ? empfaenger(opts.triggerId) : db.loadNtfyChannels().slice(0, 1);
  if (!ziele.length) {
    if (opts.gewollt) protokolliere(message, opts, "", "Diese Meldung hat niemand abonniert.");
    return false;
  }

  const erreichte: string[] = [];
  for (const ch of ziele) {
    const r = await sendToChannel(ch, message, opts);
    if (r.ok) {
      erreichte.push(ch.name || "ohne Namen");
    } else {
      protokolliere(message, opts, ch.name || "ohne Namen", r.grund ?? "unbekannter Fehler");
    }
  }

  const erfolg = erreichte.length > 0;
  if (erfolg) protokolliere(message, opts, erreichte.join(", "));
  if (erfolg && opts.dedupeKey) lastSent[opts.dedupeKey] = Date.now();
  return erfolg;
}

// ntfy-Header dürfen keine Zeilenumbrüche enthalten; Umlaute werden von ntfy
// akzeptiert, Steuerzeichen entfernen wir.
function sanitizeHeader(s: string): string {
  return s.replace(/[\r\n]+/g, " ").trim();
}

// HTTP-Header sind auf Latin-1 beschränkt; Umlaute/Sonderzeichen kommen sonst falsch an.
// ntfy akzeptiert RFC-2047-kodierte Header ("=?UTF-8?B?<base64>?="). Enthält der Text
// Nicht-ASCII-Zeichen, kodieren wir ihn so; reiner ASCII-Text bleibt unverändert.
function encodeHeaderUtf8(s: string): string {
  const clean = sanitizeHeader(s);
  // eslint-disable-next-line no-control-regex
  if (/^[\x00-\x7F]*$/.test(clean)) return clean; // nur ASCII -> unverändert
  return `=?UTF-8?B?${Buffer.from(clean, "utf-8").toString("base64")}?=`;
}

// Testnachricht an einen konkreten Kanal (ignoriert enabled, für den Test-Button).
export async function sendNtfyTestChannel(ch: db.NtfyChannel): Promise<{ ok: boolean; error?: string }> {
  const text = "Testnachricht von FLUX. Der Empfang funktioniert.";
  const opts: NtfyOptions = { title: "FLUX: Test", priority: 3, tags: ["bell"] };
  const { ok, grund } = await sendToChannel({ ...ch, enabled: true }, text, opts);
  protokolliere(text, opts, ch.name || "ohne Namen", ok ? undefined : (grund ?? "unbekannter Fehler"));
  return ok ? { ok: true } : { ok: false, error: grund ?? "Der Versand ist fehlgeschlagen." };
}

// Testnachricht (ignoriert enabled-Flag, damit man beim Einrichten testen kann).
export async function sendNtfyTest(): Promise<{ ok: boolean; error?: string }> {
  const cfg = db.loadNotifySettings();
  if (!cfg.topic.trim()) return { ok: false, error: "Kein Topic konfiguriert." };
  const base = cfg.server.trim().replace(/\/+$/, "") || "https://ntfy.sh";
  const url = `${base}/${encodeURIComponent(cfg.topic.trim())}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain", Title: "FLUX Test", Tags: "white_check_mark" },
      body: "Testnachricht von FLUX. Der Empfang funktioniert.",
      signal: controller.signal,
    });

    clearTimeout(timer);
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: meldungVon(e) };
  }
}

// --- Ereignis-Auslöser (aus dem Poller aufgerufen) ---

// Flankengesteuert: sendet nur beim Wechsel des Zustands (online<->offline etc.),
// nicht bei jedem Tick.
export function notifyEdge(key: string, active: boolean, onMessage: () => { text: string; opts: NtfyOptions }): void {
  const prev = lastState[key];
  if (prev === active) return; // keine Flanke
  lastState[key] = active;
  if (prev === undefined) return; // ersten beobachteten Zustand nicht melden
  if (active) {
    const { text, opts } = onMessage();
    void sendNtfy(text, opts);
  }
}

// Wie notifyEdge, aber sendet in BEIDE Richtungen (z. B. offline UND recovered).
export function notifyTransition(
  key: string,
  active: boolean,
  onActive: () => { text: string; opts: NtfyOptions } | null,
  onInactive: () => { text: string; opts: NtfyOptions } | null,
): void {
  const prev = lastState[key];
  if (prev === active) return;
  lastState[key] = active;
  if (prev === undefined) return;
  const build = active ? onActive : onInactive;
  const payload = build();
  if (payload) void sendNtfy(payload.text, payload.opts);
}
