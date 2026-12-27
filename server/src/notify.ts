// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Push-Benachrichtigungen via ntfy (https://ntfy.sh).
//
// ntfy funktioniert ohne Account: eine Nachricht wird per HTTP-POST an
// <server>/<topic> gesendet, Abonnenten dieses Topics (App/Browser) erhalten
// sie als Push. Titel, Priorität und Tags werden über HTTP-Header übergeben.

import * as db from "./db.js";
import { behoben, erklaere, stoerung } from "./stoerungen.js";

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
  // Auslöser-ID für das Kanal-Routing (z. B. "rule:<id>", "anomalie:<detektor>",
  // "transition:securityspy"). Bestimmt, an welche Kanäle gesendet wird.
  triggerId?: string;
  // Jemand hat genau diese Nachricht eingerichtet. Fehlt der Kanal, steht das im Protokoll.
  gewollt?: boolean;
}

// Sendet eine Nachricht an das konfigurierte ntfy-Topic. Liefert true bei
// Erfolg, false wenn deaktiviert/entprellt/fehlgeschlagen.
// Versand an EINEN konkreten Kanal (Server+Topic+Priorität).
async function sendToChannel(ch: db.NtfyChannel, message: string, opts: NtfyOptions): Promise<{ ok: boolean; grund?: string }> {
  if (!ch.enabled) return { ok: false, grund: "Der Kanal ist ausgeschaltet." };
  if (!ch.topic.trim()) return { ok: false, grund: "Beim Kanal fehlt das Topic." };
  const base = (ch.server || "").trim().replace(/\/+$/, "") || "https://ntfy.sh";
  const url = `${base}/${encodeURIComponent(ch.topic.trim())}`;
  const headers: Record<string, string> = { "Content-Type": "text/plain; charset=utf-8" };
  if (opts.title) headers["Title"] = encodeHeaderUtf8(opts.title);
  const prio = opts.priority ?? ch.priority;
  if (prio) headers["Priority"] = String(prio);
  if (opts.tags?.length) headers["Tags"] = opts.tags.join(",");
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(url, { method: "POST", headers, body: Buffer.from(message, "utf-8"), signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return { ok: false, grund: nichtZugestellt(ch, new Error(`HTTP ${res.status}`)) };
    behoben(`push:${ch.id}`); return { ok: true };
  } catch (e: any) {
    return { ok: false, grund: nichtZugestellt(ch, e) };
  }
}

function nichtZugestellt(ch: db.NtfyChannel, e: unknown): string {
  const u = erklaere(e);
  stoerung(`push:${ch.id}`, { stufe: "warnung", ereignis: true, titel: `Push-Nachricht über „${ch.name}“ nicht zugestellt`, folge: "Die Nachricht ist verloren, FLUX sendet sie nicht noch einmal.", tun: "Prüfe die Internetverbindung und schicke unter Benachrichtigungen eine Testnachricht.", detail: u.text, seite: "benachrichtigungen" });
  return u.text;
}

// Ein Fehler beim Protokollieren darf keine Nachricht aufhalten.
function protokolliere(message: string, opts: NtfyOptions, kanal: string, grund?: string): void {
  try { db.addPushLog({ titel: opts.title ?? "", text: message, kanal, gesendet: !grund, grund }); }
  catch (e: any) { db.addLog(db.LOG_LEVELS.warn, "push", `Protokoll der Push-Nachrichten: ${e?.message ?? e}`); }
}

// Sendet eine Nachricht. Mit opts.triggerId geht sie an alle diesem Auslöser
// zugeordneten Kanäle (Routing). Ohne triggerId (Legacy) an den ersten Kanal.
export async function sendNtfy(message: string, opts: NtfyOptions = {}): Promise<boolean> {
  // Entprellung je Ereignis (global, kanalübergreifend).
  const cfg = db.loadNotifySettings();
  if (opts.dedupeKey) {
    const now = Date.now();
    const last = lastSent[opts.dedupeKey] ?? 0;
    if (now - last < (cfg.minIntervalMin || 5) * 60_000) return false;
  }

  const channels = db.loadNtfyChannels();
  if (channels.length === 0) { if (opts.gewollt) protokolliere(message, opts, "", "Es ist noch kein Kanal angelegt."); return false; }

  // Zielkanäle bestimmen.
  let ziele: db.NtfyChannel[];
  if (opts.triggerId) {
    const routing = db.loadNotifyRouting();
    const ids = new Set(routing[opts.triggerId] ?? []);
    ziele = channels.filter((c) => ids.has(c.id));
    // Auslöser keinem Kanal zugeordnet -> nichts senden
    if (ziele.length === 0) { if (opts.gewollt) protokolliere(message, opts, "", "Dieser Meldung ist kein Kanal zugeordnet."); return false; }
  } else {
    ziele = channels.slice(0, 1); // Legacy/Test: erster Kanal
  }

  const an: string[] = [];
  for (const ch of ziele) {
    const r = await sendToChannel(ch, message, opts);
    if (r.ok) an.push(ch.name || "ohne Namen"); else protokolliere(message, opts, ch.name || "ohne Namen", r.grund ?? "unbekannter Fehler");
  }
  const erfolg = an.length > 0;
  if (erfolg) protokolliere(message, opts, an.join(", "));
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
  const text = "FLUX-Testnachricht – dieser Kanal funktioniert.", opts: NtfyOptions = { title: `Test: ${ch.name}`, priority: 3, tags: ["bell"] };
  const { ok, grund } = await sendToChannel({ ...ch, enabled: true }, text, opts);
  protokolliere(text, opts, ch.name || "ohne Namen", ok ? undefined : grund ?? "unbekannter Fehler");
  return ok ? { ok: true } : { ok: false, error: "Versand fehlgeschlagen (Server/Topic prüfen)" };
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
      headers: { "Content-Type": "text/plain", Title: "HEMS Test", Tags: "white_check_mark" },
      body: "Testbenachrichtigung von deinem HEMS – die Einrichtung funktioniert.",
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? String(e) };
  }
}

// --- Ereignis-Auslöser (aus dem Poller aufgerufen) ---

// Flankengesteuert: sendet nur beim Wechsel des Zustands (online<->offline etc.),
// nicht bei jedem Tick.
export function notifyEdge(
  key: string,
  active: boolean,
  onMessage: () => { text: string; opts: NtfyOptions }
): void {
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
  onInactive: () => { text: string; opts: NtfyOptions } | null
): void {
  const prev = lastState[key];
  if (prev === active) return;
  lastState[key] = active;
  if (prev === undefined) return;
  const build = active ? onActive : onInactive;
  const payload = build();
  if (payload) void sendNtfy(payload.text, payload.opts);
}
