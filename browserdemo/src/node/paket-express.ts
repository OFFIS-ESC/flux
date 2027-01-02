// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Der Teil von Express, den FLUX benutzt: Routen mit Platzhaltern, Zwischenschritte und Fehlerbehandlung.
import { Ereignisse } from "./ereignisse";

type Weiter = (fehler?: unknown) => void;
type Schritt = (...werte: any[]) => unknown;
type Pfad = string | RegExp;

// Anfrage, wie die Routen sie sehen.
export class Anfrage extends Ereignisse {
  baseUrl = "";
  params: Record<string, string> = {};
  body: unknown;
  query: Record<string, string | string[]> = {};
  socket = { remoteAddress: "127.0.0.1", setTimeout: () => {}, on: () => {} };
  ip = "127.0.0.1";
  protocol = "http";
  secure = false;
  originalUrl: string;
  path: string;

  constructor(
    readonly method: string,
    public url: string,
    readonly headers: Record<string, string>,
    readonly roh: Uint8Array,
  ) {
    super();
    this.originalUrl = url;
    const adresse = new URL(url, "http://127.0.0.1");
    this.path = adresse.pathname;
    for (const name of new Set(adresse.searchParams.keys())) {
      const werte = adresse.searchParams.getAll(name);
      this.query[name] = werte.length > 1 ? werte : werte[0];
    }
  }

  get(name: string): string | undefined {
    return this.headers[name.toLowerCase()];
  }

  header(name: string): string | undefined {
    return this.get(name);
  }
}

// Wohin eine Antwort geht: erst die Kopfzeilen, dann beliebig viele Teile, dann das Ende.
export interface Empfaenger {
  kopf(status: number, kopfzeilen: Record<string, string>): void;
  teil(daten: Uint8Array): void;
  ende(): void;
}

const alsBytes = (daten: unknown): Uint8Array =>
  typeof daten === "string" ? new TextEncoder().encode(daten) : (daten as Uint8Array);

// Antwort, wie die Routen sie schreiben.
export class Antwort extends Ereignisse {
  statusCode = 200;
  headersSent = false;
  writableEnded = false;
  locals = {};
  #kopfzeilen: Record<string, string> = {};

  constructor(readonly empfaenger: Empfaenger) {
    super();
  }

  status(code: number): this {
    this.statusCode = code;
    return this;
  }

  setHeader(name: string, wert: unknown): this {
    this.#kopfzeilen[name.toLowerCase()] = String(wert);
    return this;
  }

  set(name: string | Record<string, unknown>, wert?: unknown): this {
    if (typeof name === "string") return this.setHeader(name, wert);
    for (const [n, w] of Object.entries(name)) this.setHeader(n, w);
    return this;
  }

  getHeader(name: string): string | undefined {
    return this.#kopfzeilen[name.toLowerCase()];
  }

  type(wert: string): this {
    return this.setHeader("content-type", wert);
  }

  writeHead(code: number, kopfzeilen: Record<string, unknown> = {}): this {
    return this.status(code).set(kopfzeilen);
  }

  flushHeaders(): void {
    if (this.headersSent) return;
    this.headersSent = true;
    this.empfaenger.kopf(this.statusCode, this.#kopfzeilen);
  }

  write(daten: unknown): boolean {
    if (this.writableEnded) return false;
    this.flushHeaders();
    this.empfaenger.teil(alsBytes(daten));
    return true;
  }

  end(daten?: unknown): this {
    if (this.writableEnded) return this;
    if (daten != null) this.write(daten);
    this.flushHeaders();
    this.writableEnded = true;
    this.empfaenger.ende();
    this.emit("finish");
    this.emit("close");
    return this;
  }

  destroy(): void {
    this.end();
  }

  json(wert: unknown): this {
    if (!this.getHeader("content-type")) this.type("application/json; charset=utf-8");
    return this.end(JSON.stringify(wert) ?? "");
  }

  send(wert: unknown): this {
    if (wert != null && typeof wert === "object" && !(wert instanceof Uint8Array)) return this.json(wert);
    if (typeof wert === "string" && !this.getHeader("content-type")) this.type("text/html; charset=utf-8");
    return this.end(wert);
  }

  redirect(ziel: string): this {
    return this.status(302).setHeader("location", ziel).end();
  }
}

interface Eintrag {
  methode: string | null; // null: gilt für alle
  muster: RegExp | null;
  namen: string[];
  schritt: Schritt | Wegweiser;
}

// Macht aus „/api/regeln/:id“ ein Suchmuster. Ohne `ganz` genügt der Anfang des Pfads.
function suchmuster(pfad: Pfad, ganz: boolean): Pick<Eintrag, "muster" | "namen"> {
  if (pfad instanceof RegExp) return { muster: pfad, namen: [] };
  const namen: string[] = [];
  const text = pfad
    .replace(/[.+*?^${}()|[\]\\]/g, "\\$&")
    .replace(/\/$/, "")
    .replace(/:(\w+)/g, (_, name) => {
      namen.push(name);
      return "([^/]+)";
    });
  return { muster: new RegExp(`^${text}${ganz ? "/?$" : "(?=/|$)"}`, "i"), namen };
}

// Gruppe von Routen, die der Reihe nach geprüft werden.
export class Wegweiser {
  #eintraege: Eintrag[] = [];

  #merke(methode: string | null, pfad: Pfad | Pfad[] | null, schritte: (Schritt | Wegweiser)[]): this {
    const pfade = Array.isArray(pfad) ? pfad : [pfad];
    for (const schritt of schritte.flat() as (Schritt | Wegweiser)[]) {
      for (const p of pfade) {
        const muster = p == null ? { muster: null, namen: [] } : suchmuster(p, methode != null);
        this.#eintraege.push({ methode, ...muster, schritt });
      }
    }
    return this;
  }

  use(...werte: any[]): this {
    const mitPfad = typeof werte[0] === "string" || werte[0] instanceof RegExp || Array.isArray(werte[0]);
    return mitPfad ? this.#merke(null, werte[0], werte.slice(1)) : this.#merke(null, null, werte);
  }

  get(pfad: Pfad | Pfad[], ...schritte: Schritt[]): this {
    return this.#merke("GET", pfad, schritte);
  }

  post(pfad: Pfad | Pfad[], ...schritte: Schritt[]): this {
    return this.#merke("POST", pfad, schritte);
  }

  put(pfad: Pfad | Pfad[], ...schritte: Schritt[]): this {
    return this.#merke("PUT", pfad, schritte);
  }

  patch(pfad: Pfad | Pfad[], ...schritte: Schritt[]): this {
    return this.#merke("PATCH", pfad, schritte);
  }

  delete(pfad: Pfad | Pfad[], ...schritte: Schritt[]): this {
    return this.#merke("DELETE", pfad, schritte);
  }

  // Führt die passenden Schritte nacheinander aus, nach einem Fehler nur noch die mit vier Angaben.
  bearbeite(req: Anfrage, res: Antwort, fertig: Weiter, fehler?: unknown): void {
    let nummer = 0;
    const weiter: Weiter = (neuerFehler) => {
      if (neuerFehler !== undefined) fehler = neuerFehler;
      for (;;) {
        const eintrag = this.#eintraege[nummer++];
        if (!eintrag) return fertig(fehler);
        if (
          eintrag.methode &&
          eintrag.methode !== req.method &&
          !(eintrag.methode === "GET" && req.method === "HEAD")
        ) {
          continue;
        }
        const treffer = eintrag.muster?.exec(req.path);
        if (eintrag.muster && !treffer) continue;

        const { schritt } = eintrag;
        if (schritt instanceof Wegweiser) return schritt.bearbeite(req, res, weiter, fehler);
        const fuerFehler = schritt.length === 4;
        if (fuerFehler !== (fehler !== undefined)) continue;
        req.params = {};
        eintrag.namen.forEach((name, i) => (req.params[name] = decodeURIComponent(treffer![i + 1])));
        const ruf = fuerFehler ? () => schritt(fehler, req, res, weiter) : () => schritt(req, res, weiter);
        try {
          const ergebnis = ruf();
          if (ergebnis instanceof Promise) ergebnis.catch(weiter);
        } catch (e) {
          weiter(e);
        }
        return;
      }
    };
    weiter();
  }
}

// Die Anwendung ist ein Router mit ein paar Einstellungen.
class Anwendung extends Wegweiser {
  disable(): this {
    return this;
  }

  set(): this {
    return this;
  }
}

// Inhalt einer Anfrage als JSON lesen.
const json = () => (req: Anfrage, _res: Antwort, weiter: Weiter) => {
  if (req.body === undefined && req.roh.length && /json/.test(req.headers["content-type"] ?? "")) {
    try {
      req.body = JSON.parse(new TextDecoder().decode(req.roh));
    } catch {
      return weiter(Object.assign(new Error("Kein gültiges JSON"), { type: "entity.parse.failed" }));
    }
  }
  weiter();
};

const express = () => new Anwendung();
express.Router = Router;
express.json = json;
express.static = () => (_req: Anfrage, _res: Antwort, weiter: Weiter) => weiter();

// Neue Gruppe von Routen.
export function Router(): Wegweiser {
  return new Wegweiser();
}

export default express;
