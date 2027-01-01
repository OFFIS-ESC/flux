// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Zugriffsschutz: Nutzer mit eigenem Passwort, Sitzungen je Gerät (Cookie) und
// Zugangsschlüssel für Programme. Neue Installationen beginnen mit einem Startpasswort, das
// sofort zu ändern ist. Ältere ohne Passwort bleiben offen, bis jemand eines festlegt. Was ein Nutzer darf, steht in
// rechte.ts. Gespeichert werden nur Prüfwerte, nie das Passwort, die Sitzungskennungen oder die Schlüssel selbst.

import { urlaubsZeit } from "./urlaubMelder.js";
import { createHash, randomBytes } from "node:crypto";
import express, { type NextFunction, type Request, type Response, type Router } from "express";
import { ALS_APP, DEMO } from "./config.js";
import * as db from "./db.js";
import { ausSeitenleiste } from "./homeassistant/app.js";
import { aendereAblage, ablage, hatEigene, vergissPerson } from "./kacheln.js";
import { passwortHash, passwortStimmt, STARTPASSWORT } from "./passwort.js";
import {
  darfNutzer,
  EXTRAS,
  istBedienung,
  rechteVon,
  setzeRechte,
  VOLL,
  type Extra,
  type Rechte,
  type Stufe,
} from "./rechte.js";

export type Recht = "lesen" | "regeln" | "bedienen" | "alles";

interface Sitzung {
  id: string;
  hash: string;
  kurz?: boolean;
  nutzer?: string;
  geraet: string;
  erstellt: string;
  zuletzt: string;
}

interface Schluessel {
  id: string;
  hash: string;
  name: string;
  recht: Recht;
  erstellt: string;
  zuletzt: string | null;
}

const K = {
  passwort: "zugriffPasswort",
  sitzungen: "zugriffSitzungen",
  weitere: "zugriffSitzungenNutzer",
  nutzer: "zugriffNutzer",
  start: "zugriffStart",
  schluessel: "zugriffSchluessel",
};

const COOKIE = "flux_sitzung";
const TAG = 86400_000;
export const SITZUNG_TAGE = 180; // so lange ohne Nutzung gültig
export const KURZ_STUNDEN = 12; // ohne „angemeldet bleiben“
export const MIN_LAENGE = 8;

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

const lies = <T>(k: string): T[] => {
  try {
    const a = JSON.parse(db.getSettingRaw(k) ?? "[]");
    return Array.isArray(a) ? a : [];
  } catch {
    return [];
  }
};

const schreib = (k: string, v: unknown) => db.setSettingRaw(k, JSON.stringify(v));
const neueId = () => randomBytes(6).toString("hex");

export { passwortHash, passwortStimmt };
// Ist ein Passwort gesetzt? Ohne Passwort ist FLUX offen.
export const schutzAktiv = () => !!db.getSettingRaw(K.passwort);
const istStart = (hash: string | undefined | null) => !!hash && hash === db.getSettingRaw(K.start);
// Gilt noch das Passwort der frischen Installation?
export const startpasswortGilt = () => istStart(db.getSettingRaw(K.passwort));

// Beim ersten Start einer neuen Installation. Wer schon Quellen angelegt oder den Schutz bewusst
// ausgeschaltet hat, wird nicht nachträglich ausgesperrt.
export async function setzeStartpasswort(): Promise<void> {
  if (DEMO || schutzAktiv() || db.getSettingRaw(K.start) || db.loadSources().length) return;
  // In Home Assistant legt man das Passwort über die Seitenleiste fest. Der direkte Weg bleibt bis dahin zu.
  const hash = await passwortHash(ALS_APP ? randomBytes(24).toString("hex") : STARTPASSWORT);
  db.setSettingRaw(K.start, hash);
  db.setSettingRaw(K.passwort, hash);
}

// --- Nutzer --------------------------------------------------------------------
// Bis v757 gab es nur ein gemeinsames Passwort. Wer es kannte, ist seitdem der erste Verwalter.
// Dessen Passwort und Sitzungen bleiben an ihrem alten Platz, alle weiteren Sitzungen liegen
// getrennt. Kehrt FLUX nach einem Update zur alten Version zurück, ist es dadurch weiter
// geschützt, und niemand hat dort mehr Rechte als vorher.
export interface Nutzer {
  id: string;
  name: string;
  hash: string;
  stufe: Stufe;
  extras: Extra[];
  erstellt: string;
  zuletzt?: string | null;
  wechsel?: boolean;
} // wechsel: muss beim nächsten Anmelden ein eigenes Passwort festlegen

// Alle Nutzer. Solange niemand angelegt ist, gibt es nur den ersten Verwalter.
export function nutzer(): Nutzer[] {
  const l = lies<Nutzer>(K.nutzer);
  const p = db.getSettingRaw(K.passwort);
  const i = l.findIndex((n) => n.stufe === "verwalten");
  if (i < 0) {
    return p
      ? [{ id: "verwalter", name: "Verwalter", hash: p, stufe: "verwalten", extras: [], erstellt: "" }, ...l]
      : l;
  }

  // hier gilt das Passwort am alten Platz, siehe passwortReset.ts
  return p ? l.map((n, j) => (j === i ? { ...n, hash: p } : n)) : l;
}

const abgelaufen = (s: Sitzung) =>
  Date.now() - Date.parse(s.zuletzt) > (s.kurz ? KURZ_STUNDEN * 3600_000 : SITZUNG_TAGE * TAG);

const mussWechseln = (n: Nutzer) => istStart(n.hash) || n.wechsel === true;
const erster = () => nutzer().find((n) => n.stufe === "verwalten");
const rechteAus = (n: Nutzer): Rechte => ({ stufe: n.stufe, extras: n.extras, name: n.name, nutzer: n.id });

function sitzungen(): Sitzung[] {
  const e = erster()?.id;
  return [...lies<Sitzung>(K.sitzungen).map((s) => ({ ...s, nutzer: e })), ...lies<Sitzung>(K.weitere)];
}

function schreibSitzungen(l: Sitzung[]): void {
  const e = erster()?.id;
  schreib(
    K.sitzungen,
    l.filter((s) => s.nutzer === e).map(({ nutzer: _n, ...s }) => s),
  );
  schreib(
    K.weitere,
    l.filter((s) => s.nutzer !== e),
  );
}

function schreibNutzer(l: Nutzer[]): void {
  const alle = sitzungen();
  const v = l.find((n) => n.stufe === "verwalten");
  if (!v) throw new Error("Es muss mindestens einen Verwalter geben.");
  schreib(K.nutzer, l);
  db.setSettingRaw(K.passwort, v.hash);
  schreibSitzungen(alle.filter((s) => l.some((n) => n.id === s.nutzer)));
}

// --- Was darf ein Schlüssel? ------------------------------------------------
// "lesen" ist eine Positivliste: Bereiche mit Zugangsdaten, Kameras, Standort
// oder Zutrittscodes gehören bewusst nicht dazu.
const LESBAR = new Set([
  "state",
  "stream",
  "version",
  "history",
  "viertelstunden",
  "spotpreise",
  "boerse",
  "abrechnung",
  "tarifvergleich",
  "sharing",
  "speicherverluste",
  "acspeicher",
  "dcspeicher",
  "pv",
  "consumer",
  "consumers",
  "room",
  "warmwasser",
  "waermepumpe",
  "wp",
  "wasser",
  "wetter",
  "co2",
  "fuel",
  "air",
  "rueckblick",
  "waerme",
  "brennstoff",
  "perioden",
]);

// Darf ein Schlüssel mit diesem Recht die Anfrage stellen? Für angemeldete Nutzer gilt rechte.ts.
export function darf(recht: Recht, methode: string, pfad: string): boolean {
  if (/^\/api\/auth(\/|$)/i.test(pfad)) return false; // Verwaltung nur mit Anmeldung
  // Neue Programmversionen einspielen darf nur, wer mit dem Passwort angemeldet ist.
  if (/^\/api\/update\/(installieren|paket|einstellung)\/?$/i.test(pfad)) return false;
  if (/^\/api\/mqtt\/schutz(\/|$)/i.test(pfad)) return false; // Zugänge der Geräte
  if (recht === "alles") return true;
  if (recht === "bedienen") return darfNutzer({ stufe: "bedienen", extras: [], name: "", nutzer: null }, methode, pfad);
  if (recht === "regeln") return /^\/api\/trigger\/?$/i.test(pfad) && (methode === "GET" || methode === "POST");
  return (methode === "GET" || methode === "HEAD") && LESBAR.has((pfad.split("/")[2] ?? "").toLowerCase());
}

// --- Bremse gegen Durchprobieren ---------------------------------------------
const versuche = new Map<string, { n: number; bis: number }>();

function gesperrtSek(ip: string): number {
  const v = versuche.get(ip);
  return v && v.bis > Date.now() ? Math.ceil((v.bis - Date.now()) / 1000) : 0;
}

function fehlversuch(ip: string): void {
  if (versuche.size > 5000) versuche.clear();
  const n = (versuche.get(ip)?.n ?? 0) + 1;
  versuche.set(ip, { n, bis: n >= 5 ? Date.now() + Math.min(900, 15 * 2 ** (n - 5)) * 1000 : 0 });
}

// --- Sitzungen ---------------------------------------------------------------
const offen = new Map<string, Set<Response>>(); // laufende Antworten je Sitzung, z. B. der Live-Datenstrom

function cookie(req: Request): string | null {
  for (const t of (req.headers.cookie ?? "").split(";")) {
    const i = t.indexOf("=");
    if (i > 0 && t.slice(0, i).trim() === COOKIE) return t.slice(i + 1).trim();
  }
  return null;
}

// Kennungen im User-Agent. Die Reihenfolge zählt: iPhone und iPad nennen auch „Mac“, Edge und Chrome auch „Safari“.
const GERAETE: [RegExp, string][] = [
  [/iPhone/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/Macintosh/, "Mac"],
  [/Windows/, "Windows"],
  [/Linux/, "Linux"],
];

const BROWSER: [RegExp, string][] = [
  [/Edg\//, "Edge"],
  [/Firefox|FxiOS/, "Firefox"],
  [/Chrome|CriOS/, "Chrome"],
  [/Safari/, "Safari"],
];

function geraetName(ua: string): string {
  const erster = (l: [RegExp, string][]) => l.find(([muster]) => muster.test(ua))?.[1];
  const geraet = erster(GERAETE) ?? "Unbekanntes Gerät";
  const browser = erster(BROWSER);
  return browser ? `${geraet}, ${browser}` : geraet;
}

function sitzungVon(req: Request): Sitzung | null {
  const c = cookie(req);
  if (!c) return null;
  const l = sitzungen();
  const h = sha(c);
  const s = l.find((x) => x.hash === h);
  if (!s || abgelaufen(s)) return null;
  if (Date.now() - Date.parse(s.zuletzt) > 3600_000) {
    s.zuletzt = new Date().toISOString();
    schreibSitzungen(l);
  }
  return s;
}

const https = (req: Request) => req.secure || req.headers["x-forwarded-proto"] === "https";

function setzeCookie(req: Request, res: Response, wert: string, sek: number | null): void {
  if (ausSeitenleiste(req)) return; // dort nicht nötig, und der Cookie gälte für ganz Home Assistant
  res.setHeader(
    "Set-Cookie",
    `${COOKIE}=${wert}; Path=/;${sek == null ? "" : ` Max-Age=${sek};`} HttpOnly; SameSite=Lax${https(req) ? "; Secure" : ""}`,
  );
}

function neueSitzung(req: Request, res: Response, wer: string, kurz = false): void {
  const wert = randomBytes(32).toString("base64url");
  const jetzt = new Date().toISOString();
  const l = sitzungen().filter((s) => !abgelaufen(s));
  l.push({
    id: neueId(),
    hash: sha(wert),
    nutzer: wer,
    geraet: geraetName(req.headers["user-agent"] ?? ""),
    erstellt: jetzt,
    zuletzt: jetzt,
    ...(kurz ? { kurz } : {}),
  });

  schreibSitzungen(l.slice(-100));
  setzeCookie(req, res, wert, kurz ? null : 400 * 86400); // ohne Dauer endet der Cookie mit dem Browser
}

// Laufende Antworten beenden, außer der auf die Anfrage, die das gerade auslöst.
const trenne = (ids: string[], ausser?: Response) => {
  for (const id of ids) {
    for (const r of offen.get(id) ?? []) if (r !== ausser) r.destroy();
    offen.delete(id);
  }
};

function beende(ids: string[], ausser?: Response): void {
  schreibSitzungen(sitzungen().filter((s) => !ids.includes(s.id)));
  trenne(ids, ausser);
}

const sitzungenVon = (id: string) =>
  sitzungen()
    .filter((s) => s.nutzer === id)
    .map((s) => s.id);

// --- Schlüssel ---------------------------------------------------------------
function schluesselVon(req: Request): Schluessel | null {
  const kopf = req.headers.authorization;
  const x = req.headers["x-flux-key"];
  const w = kopf?.startsWith("Bearer ")
    ? kopf.slice(7).trim()
    : typeof x === "string"
      ? x
      : typeof req.query.schluessel === "string"
        ? req.query.schluessel
        : "";

  if (!w.startsWith("flux_")) return null;
  const l = lies<Schluessel>(K.schluessel);
  const h = sha(w);
  const s = l.find((k) => k.hash === h);
  if (!s) return null;
  if (!s.zuletzt || Date.now() - Date.parse(s.zuletzt) > 3600_000) {
    s.zuletzt = new Date().toISOString();
    schreib(K.schluessel, l);
  }
  return s;
}

// Der EEBUS-Dienst läuft auf demselben Rechner und meldet sich ohne Anmeldung.
// Über einen vorgeschalteten Proxy käme jede Anfrage von dort, deshalb der Kopf.
export const vomSelbenRechner = (req: Request) =>
  /^(::1|(::ffff:)?127\.)/.test(req.socket.remoteAddress ?? "") &&
  !req.headers["x-forwarded-for"] &&
  !req.headers.forwarded;

const KEIN_RECHT = "Dafür fehlt dir die Berechtigung.";

// Prüft jede Anfrage an die API. Muss VOR dem Einlesen großer Anfragen stehen.
export function zugriffsschutz(req: Request, res: Response, next: NextFunction): void {
  // Express vergleicht Pfade ohne Groß-/Kleinschreibung, deshalb hier genauso.
  if (!/^\/api(\/|$)/i.test(req.path) || !schutzAktiv()) return next();
  if (/^\/api\/health\/?$/i.test(req.path)) return next();
  if (/^\/api\/eebus\/ingest\/?$/i.test(req.path) && vomSelbenRechner(req)) return next();
  // Der Auslöser prüft sein eigenes Token, sofern eines gesetzt ist.
  if (
    /^\/api\/trigger\/?$/i.test(req.path) &&
    db.getSettingRaw("externerTriggerToken") &&
    (req.query.token || req.headers["x-flux-token"])
  ) {
    return next();
  }

  // Home Assistant hat die Anmeldung schon geprüft und lässt nur Administratoren durch.
  if (ausSeitenleiste(req)) {
    const n = String(req.headers["x-remote-user-display-name"] ?? "").slice(0, 60);
    setzeRechte(req, { ...VOLL, name: n ? `${n} (Home Assistant)` : "Home Assistant" });
    return next();
  }

  const s = sitzungVon(req);
  const wer = s && nutzer().find((n) => n.id === s.nutzer);
  if (s && wer) {
    setzeRechte(req, rechteAus(wer));
    if (mussWechseln(wer) && !/^\/api\/auth\/(passwort|abmelden)\/?$/i.test(req.path)) {
      res.status(403).json({ ok: false, passwortAendern: true, error: "Lege zuerst ein eigenes Passwort fest." });
      return;
    }
    if (!darfNutzer(rechteAus(wer), req.method, req.path)) {
      res.status(403).json({ ok: false, error: KEIN_RECHT });
      return;
    }
    const m = offen.get(s.id) ?? new Set<Response>();
    offen.set(s.id, m);
    m.add(res);
    res.on("close", () => {
      m.delete(res);
      if (!m.size && offen.get(s.id) === m) offen.delete(s.id);
    });
    return next();
  }

  const k = schluesselVon(req);
  if (k) {
    setzeRechte(
      req,
      k.recht === "alles"
        ? { ...VOLL, name: k.name }
        : {
            stufe: k.recht === "bedienen" ? "bedienen" : "ansehen",
            extras: k.recht === "regeln" ? ["zugang"] : [],
            name: k.name,
            nutzer: null,
          },
    );

    if (darf(k.recht, req.method, req.path)) return next();
    res.status(403).json({ ok: false, error: "Dieser Schlüssel darf das nicht." });
    return;
  }

  res.status(401).json({ ok: false, anmeldung: true, error: "Bitte anmelden." });
}

const gleich = (a: string, b: string) => a.trim().toLocaleLowerCase("de") === b.trim().toLocaleLowerCase("de");

// Anmeldung und Status sind ohne Sitzung erreichbar, alles andere hier nicht.
export function authOeffentlich(): Router {
  const r = express.Router();
  r.get("/api/auth/status", (req, res) => {
    const aktiv = schutzAktiv();
    const leiste = ausSeitenleiste(req);
    const s = aktiv && !leiste ? sitzungVon(req) : null;
    const n = s && nutzer().find((x) => x.id === s.nutzer);
    const frei = !aktiv || leiste;
    res.json({
      ok: true,
      aktiv,
      angemeldet: frei || !!n,
      seitenleiste: leiste,
      mitName: aktiv && nutzer().length > 1,
      start: startpasswortGilt() ? (ALS_APP ? "seitenleiste" : "flux") : null,
      passwortAendern: !!n && mussWechseln(n),
      vonVerwalter: !!n && !istStart(n.hash) && n.wechsel === true,
      ich: frei
        ? { name: "", stufe: "verwalten", extras: EXTRAS }
        : n
          ? { name: n.name, stufe: n.stufe, extras: n.stufe === "verwalten" ? EXTRAS : n.extras }
          : null,
    });
  });

  r.post("/api/auth/anmelden", express.json({ limit: "4kb" }), async (req, res) => {
    const ip = req.socket.remoteAddress ?? "";
    const warte = gesperrtSek(ip);
    if (!schutzAktiv()) {
      res.json({ ok: true });
      return;
    }
    if (warte) {
      res.status(429).json({ ok: false, error: `Zu viele Versuche. Bitte ${warte} Sekunden warten.` });
      return;
    }

    if (ALS_APP && startpasswortGilt() && nutzer().length === 1) {
      res.status(403).json({
        ok: false,
        error:
          "Öffne FLUX zuerst in der Seitenleiste von Home Assistant und lege dort unter „Nutzer & Zugriff“ ein Passwort fest.",
      });

      return;
    }

    const p = typeof req.body?.passwort === "string" ? req.body.passwort.slice(0, 500) : "";
    const name = typeof req.body?.name === "string" ? req.body.name.trim().slice(0, 60) : "";
    const alle = nutzer();
    const n = name ? alle.find((x) => gleich(x.name, name)) : alle.length === 1 ? alle[0] : undefined;
    if (!name && alle.length > 1) {
      res.status(400).json({ ok: false, mitName: true, error: "Bitte gib auch deinen Namen ein." });
      return;
    }
    fehlversuch(ip); // vor der langsamen Prüfung zählen, damit gleichzeitige Versuche nicht durchrutschen
    // Auch bei unbekanntem Namen prüfen, damit die Dauer nicht verrät, ob es ihn gibt.
    const stimmt = await passwortStimmt(p, (n ?? alle[0]).hash);
    if (!n || !stimmt) {
      db.addLog(db.LOG_LEVELS.warn, "zugriff", `Fehlgeschlagene Anmeldung von ${ip}`);
      res.status(401).json({
        ok: false,
        error: alle.length > 1 ? "Name oder Passwort stimmt nicht." : "Das Passwort stimmt nicht.",
      });

      return;
    }

    versuche.delete(ip);
    neueSitzung(req, res, n.id, req.body?.bleiben === false);
    db.addLog(db.LOG_LEVELS.info, "zugriff", `Neue Anmeldung: ${n.name} von ${ip}`);
    res.json({ ok: true });
  });

  return r;
}

// Routen unter /api/auth: Nutzer, Sitzungen und Schlüssel verwalten.
export function authVerwaltung(): Router {
  const r = express.Router();
  // Der angemeldete Nutzer. In der Seitenleiste von Home Assistant ist es der erste Verwalter.
  const ich = (req: Request): Nutzer | undefined => {
    const id = rechteVon(req).nutzer;
    return id ? nutzer().find((n) => n.id === id) : erster();
  };

  const altStimmt = async (req: Request, res: Response, h: string | undefined): Promise<boolean> => {
    if (!h) return true;
    const ip = req.socket.remoteAddress ?? "";
    const warte = gesperrtSek(ip);
    if (warte) {
      res.status(429).json({ ok: false, error: `Zu viele Versuche. Bitte ${warte} Sekunden warten.` });
      return false;
    }
    fehlversuch(ip);
    if (!(await passwortStimmt(String(req.body?.alt ?? "").slice(0, 500), h))) {
      res.status(400).json({ ok: false, error: "Das bisherige Passwort stimmt nicht." });
      return false;
    }
    versuche.delete(ip);
    return true;
  };

  const zuKurz = (p: unknown): boolean => typeof p !== "string" || p.length < MIN_LAENGE || p.length > 200;
  const KURZ = `Das Passwort braucht mindestens ${MIN_LAENGE} Zeichen.`;
  const nurVerwalter = (req: Request, res: Response, next: NextFunction) => {
    if (rechteVon(req).stufe === "verwalten") {
      next();
    } else {
      res.status(403).json({ ok: false, error: KEIN_RECHT });
    }
  };

  r.get("/api/auth/uebersicht", (req, res) => {
    const dieses = sitzungVon(req)?.id;
    const n = ich(req);
    const voll = rechteVon(req).stufe === "verwalten";
    const namen = new Map(nutzer().map((x) => [x.id, x.name]));
    res.json({
      ok: true,
      aktiv: schutzAktiv(),
      start: startpasswortGilt(),
      ich: n ? { id: n.id, name: n.name, stufe: n.stufe } : null,
      sitzungen: sitzungen()
        .filter((s) => voll || s.nutzer === n?.id)
        .map(({ hash: _h, nutzer: x, ...s }) => ({ ...s, wer: namen.get(x ?? "") ?? "", dieses: s.id === dieses })),
      ...(voll
        ? {
            nutzer: schutzAktiv()
              ? nutzer().map(({ hash: _h, ...x }) => {
                  const s = sitzungen().filter((y) => y.nutzer === x.id);
                  return {
                    ...x,
                    geraete: s.length,
                    zuletzt:
                      s
                        .map((y) => y.zuletzt)
                        .sort()
                        .pop() ?? null,
                    kacheln: hatEigene(x.id),
                  };
                })
              : [],
            schluessel: lies<Schluessel>(K.schluessel).map(({ hash: _h, ...s }) => s),
          }
        : { nutzer: [], schluessel: [] }),
    });
  });

  // Eigenes Passwort. Ist der Schutz noch aus, schaltet das erste Passwort ihn ein.
  r.post("/api/auth/passwort", async (req, res) => {
    const neu = req.body?.neu;
    const war = schutzAktiv();
    const n = ich(req);
    if (zuKurz(neu)) {
      res.status(400).json({ ok: false, error: KURZ });
      return;
    }
    if (n?.wechsel && (await passwortStimmt(neu, n.hash))) {
      res.status(400).json({ ok: false, error: "Wähle ein anderes Passwort als das, das du bekommen hast." });
      return;
    }
    // ein vorläufiges Passwort wurde gerade erst eingegeben
    if (war && !(n && mussWechseln(n)) && !(await altStimmt(req, res, n?.hash))) return;
    const hash = await passwortHash(neu);
    const l = nutzer();
    const id = n?.id ?? "verwalter";
    if (war || l.some((x) => x.id === id)) {
      schreibNutzer(l.map((x) => (x.id === id ? { ...x, hash, wechsel: undefined } : x)));
    } else {
      schreibNutzer([
        {
          id,
          name:
            String(req.body?.name ?? "")
              .trim()
              .slice(0, 60) || "Verwalter",
          hash,
          stufe: "verwalten",
          extras: [],
          erstellt: new Date().toISOString(),
        },
        ...l,
      ]);
    }

    beende(war ? sitzungenVon(id) : sitzungen().map((s) => s.id), res);
    neueSitzung(req, res, id);
    db.addLog(db.LOG_LEVELS.info, "zugriff", war ? `Passwort geändert: ${n?.name}` : "Zugriffsschutz eingeschaltet");
    res.json({ ok: true });
  });

  r.post("/api/auth/aus", nurVerwalter, async (req, res) => {
    if (startpasswortGilt()) {
      res.status(400).json({ ok: false, error: "Lege zuerst ein eigenes Passwort fest." });
      return;
    }
    if (schutzAktiv() && !(await altStimmt(req, res, ich(req)?.hash))) return;
    // bewusste Entscheidung, beim nächsten Start nicht wieder einschalten
    if (!db.getSettingRaw(K.start)) db.setSettingRaw(K.start, "aus");
    const alle = sitzungen().map((s) => s.id);
    db.setSettingRaw(K.passwort, "");
    schreib(K.sitzungen, []);
    schreib(K.weitere, []);
    trenne(alle, res);
    setzeCookie(req, res, "", 0);
    db.addLog(db.LOG_LEVELS.warn, "zugriff", "Zugriffsschutz ausgeschaltet");
    res.json({ ok: true });
  });

  r.post("/api/auth/abmelden", (req, res) => {
    const s = sitzungVon(req);
    setzeCookie(req, res, "", 0);
    res.json({ ok: true });
    if (s) setImmediate(() => beende([s.id]));
  });

  r.delete("/api/auth/sitzung/:id", (req, res) => {
    const s = sitzungen().find((x) => x.id === req.params.id);
    if (s && rechteVon(req).stufe !== "verwalten" && s.nutzer !== ich(req)?.id) {
      res.status(403).json({ ok: false, error: KEIN_RECHT });
      return;
    }
    beende([req.params.id], res);
    res.json({ ok: true });
  });

  // Nutzer verwalten
  const angaben = (b: any) => ({
    stufe: (["ansehen", "bedienen", "verwalten"].includes(b?.stufe) ? b.stufe : undefined) as Stufe | undefined,
    extras: Array.isArray(b?.extras) ? EXTRAS.filter((e) => b.extras.includes(e)) : undefined,
    name: typeof b?.name === "string" ? b.name.trim().slice(0, 60) : undefined,
  });

  r.post("/api/auth/nutzer", nurVerwalter, async (req, res) => {
    const a = angaben(req.body);
    const l = nutzer();
    const nein = (t: string) => void res.status(400).json({ ok: false, error: t });
    if (!schutzAktiv() || startpasswortGilt()) return nein("Lege zuerst ein eigenes Passwort fest.");
    if (!a.name) return nein("Gib einen Namen ein.");
    if (!a.stufe) return nein("Wähle eine Stufe.");
    if (l.some((n) => gleich(n.name, a.name!))) return nein("Diesen Namen gibt es schon.");
    if (zuKurz(req.body?.passwort)) return nein(KURZ);
    const id = neueId();
    const wie = String(req.body?.kachelnWie ?? "");
    schreibNutzer([
      ...l,
      {
        id,
        name: a.name,
        hash: await passwortHash(req.body.passwort),
        stufe: a.stufe,
        extras: a.extras ?? [],
        erstellt: new Date().toISOString(),
        ...(req.body?.wechsel === true ? { wechsel: true } : {}),
      },
    ]);

    if (l.some((n) => n.id === wie)) aendereAblage(id, structuredClone(ablage(wie))); // sonst gilt die Vorlage
    db.addLog(db.LOG_LEVELS.info, "zugriff", `Nutzer angelegt: ${a.name} (${a.stufe}), von ${rechteVon(req).name}`);
    res.json({ ok: true });
  });

  r.post("/api/auth/nutzer/:id", nurVerwalter, async (req, res) => {
    const a = angaben(req.body);
    const nein = (t: string) => void res.status(400).json({ ok: false, error: t });
    const p = req.body?.passwort;
    if (a.name === "") return nein("Gib einen Namen ein.");
    if (p !== undefined && p !== "" && zuKurz(p)) return nein(KURZ);
    const hash = p ? await passwortHash(p) : undefined;
    const l = nutzer();
    const n = l.find((x) => x.id === req.params.id);
    if (!n) {
      res.status(404).json({ ok: false, error: "Diesen Nutzer gibt es nicht mehr." });
      return;
    }
    if (a.name && l.some((x) => x !== n && gleich(x.name, a.name!))) return nein("Diesen Namen gibt es schon.");
    const neu = l.map((x) =>
      x === n
        ? {
            ...x,
            name: a.name ?? x.name,
            stufe: a.stufe ?? x.stufe,
            extras: a.extras ?? x.extras,
            hash: hash ?? x.hash,
            wechsel: hash ? (req.body?.wechsel === true && x.id !== ich(req)?.id) || undefined : x.wechsel,
          }
        : x,
    );

    if (!neu.some((x) => x.stufe === "verwalten")) return nein("Es muss mindestens einen Verwalter geben.");
    const s = sitzungenVon(n.id);
    schreibNutzer(neu);
    if (hash) {
      beende(s.filter((x) => x !== sitzungVon(req)?.id));
    } else {
      trenne(s.filter((x) => x !== sitzungVon(req)?.id)); // neue Rechte gelten auch für laufende Verbindungen
    }

    db.addLog(db.LOG_LEVELS.info, "zugriff", `Nutzer geändert: ${a.name ?? n.name}, von ${rechteVon(req).name}`);
    res.json({ ok: true });
  });

  r.delete("/api/auth/nutzer/:id", nurVerwalter, (req, res) => {
    const l = nutzer();
    const n = l.find((x) => x.id === req.params.id);
    if (!n) {
      res.status(404).json({ ok: false, error: "Diesen Nutzer gibt es nicht mehr." });
      return;
    }
    if (n.id === ich(req)?.id) {
      res.status(400).json({ ok: false, error: "Dich selbst kannst du nicht löschen." });
      return;
    }
    const rest = l.filter((x) => x !== n);
    if (!rest.some((x) => x.stufe === "verwalten")) {
      res.status(400).json({ ok: false, error: "Es muss mindestens einen Verwalter geben." });
      return;
    }
    trenne(sitzungenVon(n.id));
    schreibNutzer(rest);
    vergissPerson(n.id);
    db.addLog(db.LOG_LEVELS.info, "zugriff", `Nutzer gelöscht: ${n.name}, von ${rechteVon(req).name}`);
    res.json({ ok: true });
  });

  // Wer hat was bedient? Aus dem Protokoll, die neuesten zuerst.
  r.get("/api/auth/verlauf", nurVerwalter, (_req, res) =>
    res.json({
      ok: true,
      eintraege: db
        .getLogs(0, 5000)
        .filter((l) => l.source === "bedienung")
        .slice(0, 100)
        .map((l) => ({ ts: l.ts, text: l.msg })),
    }),
  );

  r.post("/api/auth/schluessel", nurVerwalter, (req, res) => {
    const name = String(req.body?.name ?? "")
      .trim()
      .slice(0, 60);
    const recht = req.body?.recht as Recht;
    if (!name || !["lesen", "regeln", "bedienen", "alles"].includes(recht)) {
      res.status(400).json({ ok: false, error: "Name oder Berechtigung fehlt." });
      return;
    }
    const wert = `flux_${randomBytes(24).toString("base64url")}`;
    schreib(K.schluessel, [
      ...lies<Schluessel>(K.schluessel),
      { id: neueId(), hash: sha(wert), name, recht, erstellt: new Date().toISOString(), zuletzt: null },
    ]);
    res.json({ ok: true, schluessel: wert });
  });

  r.delete("/api/auth/schluessel/:id", nurVerwalter, (req, res) => {
    schreib(
      K.schluessel,
      lies<Schluessel>(K.schluessel).filter((k) => k.id !== req.params.id),
    );
    res.json({ ok: true });
  });

  return r;
}

// Schaltvorgänge mit Namen festhalten, sofern sich überhaupt jemand anmeldet.
type Name = (id: unknown) => string;

const TEXT: Array<[RegExp, (b: any, t: string, name: Name) => string]> = [
  [/switch\/test$/, (b, _p, name) => `${name(b.sourceId)} ${b.on ? "ein" : "aus"}`],
  [/hue\/switch$/, (b) => `Licht ${b.on ? "ein" : "aus"}${b.brightness != null ? `, ${b.brightness} %` : ""}`],
  [/ccu\/switch$/, (b) => `Homematic ${b.iseId} → ${b.wert}`],
  [/ccu\/alarm$/, (b) => `Alarmanlage ${b.modus}`],
  [/ccu\/sirene$/, (b) => `Sirene ${b.ausloesen ? "ausgelöst" : "beendet"}`],
  [
    /urlaub\/schalten$/,
    (b) => (b.an ? `Urlaubsmodus ein${b.ende ? ` bis ${urlaubsZeit(String(b.ende))}` : ""}` : "Urlaubsmodus aus"),
  ],
  [/sauger\/befehl$/, (b, _p, name) => `${name(b.id)}: ${b.befehl}`],
  [/sauger\/reinigen$/, () => "Reinigung gestartet"],
  [/sauger\/aktualisieren$/, () => "Saugroboter abgefragt"],
  [/klima\/set$/, (b) => `Klimaanlage ${b.feld} ${b.wert}`],
  [/vallox\/set$/, (b) => `Lüftung ${b.feld} ${b.wert}`],
  [
    /evcc\/(\w+)$/,
    (b, p) => `Wallbox ${p.split("/").pop()} ${b.mode ?? b.soc ?? b.ampere ?? b.phasen ?? b.wert ?? ""}`,
  ],
  [
    /heishamon\/control$/,
    (b) =>
      `Wärmepumpe ${(Array.isArray(b.befehle) ? b.befehle : []).map((x: any) => `${x.set}=${x.value}`).join(", ")}`,
  ],
  [/heishamon\/wwboost$/, (b) => `Warmwasser aufheizen bis ${b.temp} °C`],
  [/heishamon\/schedule\/active$/, (b) => `Fahrplan ${b.on ? "ein" : "aus"}`],
  [
    /sinks\/(\w+)$/,
    (b, p) =>
      `Speicherregelung ${{ ctfade: "auf 0 W", ctnoac: "Laden sperren", ctnoacdischarge: "Entladen sperren" }[p.split("/").pop()!] ?? ""} ${b.on ? "ein" : "aus"}`,
  ],
  [
    /rules\/([^/]+)\/trigger$/,
    (b, p) =>
      `Regel „${db.loadRules().find((r) => r.id === decodeURIComponent(p.split("/")[3]))?.name ?? "?"}“ ${b.start === false ? "beendet" : "gestartet"}`,
  ],
];

// Jede Bedienung mit dem Namen des Nutzers ins Protokoll schreiben.
export const haltBedienungFest =
  (quelle: Name) =>
  (req: Request, res: Response, next: NextFunction): void => {
    if (req.method === "POST" && schutzAktiv() && istBedienung(req.path)) {
      const b = req.body ?? {};
      const p = req.path;
      const name = rechteVon(req).name || "Unbekannt";
      res.on("finish", () => {
        if (res.statusCode < 400) {
          try {
            const t = TEXT.find(([m]) => m.test(p));
            db.addLog(
              db.LOG_LEVELS.info,
              "bedienung",
              `${name}: ${t ? t[1](b, p, quelle) : p.replace(/^\/api\//, "")}`.slice(0, 300),
            );
          } catch {
            /* Protokollieren darf nie stören */
          }
        }
      });
    }

    next();
  };
