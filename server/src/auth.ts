// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Zugriffsschutz: ein gemeinsames Passwort, Sitzungen je Gerät (Cookie) und
// Zugangsschlüssel für Programme. Ohne gesetztes Passwort bleibt FLUX offen, so
// wie in früheren Versionen. Gespeichert werden nur Prüfwerte, nie das Passwort,
// die Sitzungskennungen oder die Schlüssel selbst.

import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import express, { type NextFunction, type Request, type Response, type Router } from "express";
import * as db from "./db.js";
import { ausSeitenleiste } from "./homeassistant/app.js";

export type Recht = "lesen" | "regeln" | "alles";
interface Sitzung { id: string; hash: string; geraet: string; erstellt: string; zuletzt: string }
interface Schluessel { id: string; hash: string; name: string; recht: Recht; erstellt: string; zuletzt: string | null }

const K = { passwort: "zugriffPasswort", sitzungen: "zugriffSitzungen", schluessel: "zugriffSchluessel" };
const COOKIE = "flux_sitzung";
const TAG = 86400_000;
export const SITZUNG_TAGE = 180; // so lange ohne Nutzung gültig
export const MIN_LAENGE = 8;

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const lies = <T>(k: string): T[] => { try { const a = JSON.parse(db.getSettingRaw(k) ?? "[]"); return Array.isArray(a) ? a : []; } catch { return []; } };
const schreib = (k: string, v: unknown) => db.setSettingRaw(k, JSON.stringify(v));
const neueId = () => randomBytes(6).toString("hex");

function scrypt(passwort: string, salz: Buffer): Promise<Buffer> {
  return new Promise((ok, fehler) => scryptCb(passwort.normalize("NFKC"), salz, 32, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? fehler(e) : ok(k))));
}
export async function passwortHash(passwort: string): Promise<string> { const s = randomBytes(16); return `${s.toString("hex")}:${(await scrypt(passwort, s)).toString("hex")}`; }
export async function passwortStimmt(passwort: string, gespeichert: string): Promise<boolean> {
  const [s, h] = gespeichert.split(":"); if (!s || !h) return false;
  const soll = Buffer.from(h, "hex"), ist = await scrypt(passwort, Buffer.from(s, "hex"));
  return soll.length === ist.length && timingSafeEqual(soll, ist);
}
export const schutzAktiv = () => !!db.getSettingRaw(K.passwort);

// --- Was darf ein Schlüssel? ------------------------------------------------
// "lesen" ist eine Positivliste: Bereiche mit Zugangsdaten, Kameras, Standort
// oder Zutrittscodes gehören bewusst nicht dazu.
const LESBAR = new Set(["state", "stream", "version", "history", "viertelstunden", "spotpreise", "boerse", "abrechnung", "tarifvergleich", "sharing", "speicherverluste", "acspeicher", "dcspeicher", "pv", "consumer", "consumers", "room", "warmwasser", "waermepumpe", "wp", "wasser", "wetter", "co2", "fuel", "air", "rueckblick", "perioden"]);
export function darf(recht: Recht, methode: string, pfad: string): boolean {
  if (/^\/api\/auth(\/|$)/i.test(pfad)) return false; // Verwaltung nur mit Anmeldung
  // Neue Programmversionen einspielen darf nur, wer mit dem Passwort angemeldet ist.
  if (/^\/api\/update\/(installieren|paket)\/?$/i.test(pfad)) return false;
  if (/^\/api\/mqtt\/schutz(\/|$)/i.test(pfad)) return false; // Zugänge der Geräte
  if (recht === "alles") return true;
  if (recht === "regeln") return /^\/api\/trigger\/?$/i.test(pfad) && (methode === "GET" || methode === "POST");
  return (methode === "GET" || methode === "HEAD") && LESBAR.has((pfad.split("/")[2] ?? "").toLowerCase());
}

// --- Bremse gegen Durchprobieren ---------------------------------------------
const versuche = new Map<string, { n: number; bis: number }>();
function gesperrtSek(ip: string): number { const v = versuche.get(ip); return v && v.bis > Date.now() ? Math.ceil((v.bis - Date.now()) / 1000) : 0; }
function fehlversuch(ip: string): void {
  if (versuche.size > 5000) versuche.clear();
  const n = (versuche.get(ip)?.n ?? 0) + 1;
  versuche.set(ip, { n, bis: n >= 5 ? Date.now() + Math.min(900, 15 * 2 ** (n - 5)) * 1000 : 0 });
}

// --- Sitzungen ---------------------------------------------------------------
const offen = new Map<string, Set<Response>>(); // laufende Antworten je Sitzung, z. B. der Live-Datenstrom
function cookie(req: Request): string | null {
  for (const t of (req.headers.cookie ?? "").split(";")) { const i = t.indexOf("="); if (i > 0 && t.slice(0, i).trim() === COOKIE) return t.slice(i + 1).trim(); }
  return null;
}
function geraetName(ua: string): string {
  const g = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Macintosh/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Unbekanntes Gerät";
  const b = /Edg\//.test(ua) ? "Edge" : /Firefox|FxiOS/.test(ua) ? "Firefox" : /Chrome|CriOS/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "";
  return b ? `${g}, ${b}` : g;
}
function sitzungVon(req: Request): Sitzung | null {
  const c = cookie(req); if (!c) return null;
  const l = lies<Sitzung>(K.sitzungen), h = sha(c), s = l.find((x) => x.hash === h);
  if (!s || Date.now() - Date.parse(s.zuletzt) > SITZUNG_TAGE * TAG) return null;
  if (Date.now() - Date.parse(s.zuletzt) > 3600_000) { s.zuletzt = new Date().toISOString(); schreib(K.sitzungen, l); }
  return s;
}
const https = (req: Request) => req.secure || req.headers["x-forwarded-proto"] === "https";
function setzeCookie(req: Request, res: Response, wert: string, sek: number): void {
  if (ausSeitenleiste(req)) return; // dort nicht nötig, und der Cookie gälte für ganz Home Assistant
  res.setHeader("Set-Cookie", `${COOKIE}=${wert}; Path=/; Max-Age=${sek}; HttpOnly; SameSite=Lax${https(req) ? "; Secure" : ""}`);
}
function neueSitzung(req: Request, res: Response): void {
  const wert = randomBytes(32).toString("base64url"), jetzt = new Date().toISOString();
  const l = lies<Sitzung>(K.sitzungen).filter((s) => Date.now() - Date.parse(s.zuletzt) < SITZUNG_TAGE * TAG);
  l.push({ id: neueId(), hash: sha(wert), geraet: geraetName(req.headers["user-agent"] ?? ""), erstellt: jetzt, zuletzt: jetzt });
  schreib(K.sitzungen, l.slice(-100)); setzeCookie(req, res, wert, 400 * 86400);
}
function beende(ids: string[]): void {
  schreib(K.sitzungen, lies<Sitzung>(K.sitzungen).filter((s) => !ids.includes(s.id)));
  for (const id of ids) { for (const r of offen.get(id) ?? []) r.destroy(); offen.delete(id); }
}

// --- Schlüssel ---------------------------------------------------------------
function schluesselVon(req: Request): Schluessel | null {
  const kopf = req.headers.authorization, x = req.headers["x-flux-key"];
  const w = kopf?.startsWith("Bearer ") ? kopf.slice(7).trim() : typeof x === "string" ? x : typeof req.query.schluessel === "string" ? req.query.schluessel : "";
  if (!w.startsWith("flux_")) return null;
  const l = lies<Schluessel>(K.schluessel), h = sha(w), s = l.find((k) => k.hash === h);
  if (!s) return null;
  if (!s.zuletzt || Date.now() - Date.parse(s.zuletzt) > 3600_000) { s.zuletzt = new Date().toISOString(); schreib(K.schluessel, l); }
  return s;
}

// Der EEBUS-Dienst läuft auf demselben Rechner und meldet sich ohne Anmeldung.
// Über einen vorgeschalteten Proxy käme jede Anfrage von dort, deshalb der Kopf.
export const vomSelbenRechner = (req: Request) => /^(::1|(::ffff:)?127\.)/.test(req.socket.remoteAddress ?? "") && !req.headers["x-forwarded-for"] && !req.headers.forwarded;

// Prüft jede Anfrage an die API. Muss VOR dem Einlesen großer Anfragen stehen.
export function zugriffsschutz(req: Request, res: Response, next: NextFunction): void {
  // Express vergleicht Pfade ohne Groß-/Kleinschreibung, deshalb hier genauso.
  if (!/^\/api(\/|$)/i.test(req.path) || !schutzAktiv()) return next();
  if (/^\/api\/health\/?$/i.test(req.path)) return next();
  if (/^\/api\/eebus\/ingest\/?$/i.test(req.path) && vomSelbenRechner(req)) return next();
  // Der Auslöser prüft sein eigenes Token, sofern eines gesetzt ist.
  if (/^\/api\/trigger\/?$/i.test(req.path) && db.getSettingRaw("externerTriggerToken") && (req.query.token || req.headers["x-flux-token"])) return next();
  if (ausSeitenleiste(req)) return next(); // Home Assistant hat die Anmeldung schon geprüft
  const s = sitzungVon(req);
  if (s) {
    const m = offen.get(s.id) ?? new Set<Response>(); offen.set(s.id, m); m.add(res);
    res.on("close", () => { m.delete(res); if (!m.size && offen.get(s.id) === m) offen.delete(s.id); });
    return next();
  }
  const k = schluesselVon(req);
  if (k) { if (darf(k.recht, req.method, req.path)) return next(); res.status(403).json({ ok: false, error: "Dieser Schlüssel darf das nicht." }); return; }
  res.status(401).json({ ok: false, anmeldung: true, error: "Bitte anmelden." });
}

// Anmeldung und Status sind ohne Sitzung erreichbar, alles andere hier nicht.
export function authOeffentlich(): Router {
  const r = express.Router();
  r.get("/api/auth/status", (req, res) => { res.json({ ok: true, aktiv: schutzAktiv(), angemeldet: !schutzAktiv() || ausSeitenleiste(req) || !!sitzungVon(req), seitenleiste: ausSeitenleiste(req) }); });
  r.post("/api/auth/anmelden", express.json({ limit: "4kb" }), async (req, res) => {
    const ip = req.socket.remoteAddress ?? "", warte = gesperrtSek(ip), h = db.getSettingRaw(K.passwort);
    if (!h) { res.json({ ok: true }); return; }
    if (warte) { res.status(429).json({ ok: false, error: `Zu viele Versuche. Bitte ${warte} Sekunden warten.` }); return; }
    const p = typeof req.body?.passwort === "string" ? req.body.passwort.slice(0, 500) : "";
    fehlversuch(ip); // vor der langsamen Prüfung zählen, damit gleichzeitige Versuche nicht durchrutschen
    if (!(await passwortStimmt(p, h))) { db.addLog(db.LOG_LEVELS.warn, "zugriff", `Fehlgeschlagene Anmeldung von ${ip}`); res.status(401).json({ ok: false, error: "Das Passwort stimmt nicht." }); return; }
    versuche.delete(ip); neueSitzung(req, res); db.addLog(db.LOG_LEVELS.info, "zugriff", `Neue Anmeldung von ${ip}`); res.json({ ok: true });
  });
  return r;
}

export function authVerwaltung(): Router {
  const r = express.Router();
  const altStimmt = async (req: Request, res: Response): Promise<boolean> => {
    const h = db.getSettingRaw(K.passwort); if (!h) return true;
    const ip = req.socket.remoteAddress ?? "", warte = gesperrtSek(ip);
    if (warte) { res.status(429).json({ ok: false, error: `Zu viele Versuche. Bitte ${warte} Sekunden warten.` }); return false; }
    fehlversuch(ip);
    if (!(await passwortStimmt(String(req.body?.alt ?? "").slice(0, 500), h))) { res.status(400).json({ ok: false, error: "Das bisherige Passwort stimmt nicht." }); return false; }
    versuche.delete(ip); return true;
  };
  r.get("/api/auth/uebersicht", (req, res) => {
    const ich = sitzungVon(req)?.id;
    res.json({ ok: true, aktiv: schutzAktiv(), sitzungen: lies<Sitzung>(K.sitzungen).map(({ hash: _h, ...s }) => ({ ...s, dieses: s.id === ich })), schluessel: lies<Schluessel>(K.schluessel).map(({ hash: _h, ...s }) => s) });
  });
  r.post("/api/auth/passwort", async (req, res) => {
    const neu = typeof req.body?.neu === "string" ? req.body.neu : "";
    if (neu.length < MIN_LAENGE || neu.length > 200) { res.status(400).json({ ok: false, error: `Das Passwort braucht mindestens ${MIN_LAENGE} Zeichen.` }); return; }
    if (!(await altStimmt(req, res))) return;
    db.setSettingRaw(K.passwort, await passwortHash(neu));
    beende(lies<Sitzung>(K.sitzungen).map((s) => s.id)); neueSitzung(req, res);
    db.addLog(db.LOG_LEVELS.info, "zugriff", "Passwort gesetzt, alle anderen Geräte abgemeldet"); res.json({ ok: true });
  });
  r.post("/api/auth/aus", async (req, res) => {
    if (!(await altStimmt(req, res))) return;
    db.setSettingRaw(K.passwort, ""); schreib(K.sitzungen, []); setzeCookie(req, res, "", 0);
    db.addLog(db.LOG_LEVELS.warn, "zugriff", "Zugriffsschutz ausgeschaltet"); res.json({ ok: true });
  });
  r.post("/api/auth/abmelden", (req, res) => { const s = sitzungVon(req); setzeCookie(req, res, "", 0); res.json({ ok: true }); if (s) setImmediate(() => beende([s.id])); });
  r.delete("/api/auth/sitzung/:id", (req, res) => { beende([req.params.id]); res.json({ ok: true }); });
  r.post("/api/auth/schluessel", (req, res) => {
    const name = String(req.body?.name ?? "").trim().slice(0, 60), recht = req.body?.recht as Recht;
    if (!name || !["lesen", "regeln", "alles"].includes(recht)) { res.status(400).json({ ok: false, error: "Name oder Berechtigung fehlt." }); return; }
    const wert = `flux_${randomBytes(24).toString("base64url")}`;
    schreib(K.schluessel, [...lies<Schluessel>(K.schluessel), { id: neueId(), hash: sha(wert), name, recht, erstellt: new Date().toISOString(), zuletzt: null }]);
    res.json({ ok: true, schluessel: wert });
  });
  r.delete("/api/auth/schluessel/:id", (req, res) => { schreib(K.schluessel, lies<Schluessel>(K.schluessel).filter((k) => k.id !== req.params.id)); res.json({ ok: true }); });
  return r;
}
