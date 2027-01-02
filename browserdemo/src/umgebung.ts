// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Richtet ein, was FLUX von Node.js überall erwartet: process, Buffer, setImmediate und Uhren mit unref().
// Muss als Erstes geladen werden.
import { Buffer } from "buffer";
import { gesperrt } from "./node/ereignisse";
import { eigenerPfad, frageFluxGanz } from "./node/http";

// „base64url“ kennt der Ersatz für Buffer nicht.
const alsText = Buffer.prototype.toString;
Buffer.prototype.toString = function (form?: string, ...stelle: number[]) {
  if (form !== "base64url") return alsText.call(this, form as "hex", ...stelle);
  return alsText.call(this, "base64").replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
};

// Uhren sind im Browser Zahlen. FLUX ruft an ihnen unref() auf, damit Node.js ihretwegen nicht weiterläuft.
class Uhr {
  constructor(readonly nummer: number) {}
  unref(): this {
    return this;
  }
  ref(): this {
    return this;
  }
  valueOf(): number {
    return this.nummer;
  }
}

const { setTimeout: einmal, setInterval: immer, clearTimeout: halt, clearInterval: haltImmer } = globalThis;
const nummer = (uhr: unknown) => (uhr instanceof Uhr ? uhr.nummer : (uhr as number | undefined));

Object.assign(globalThis, {
  Buffer,
  global: globalThis,
  setImmediate: (f: () => void) => new Uhr(einmal(f, 0) as unknown as number),
  setTimeout: (f: () => void, ms?: number, ...werte: []) => new Uhr(einmal(f, ms, ...werte) as unknown as number),
  setInterval: (f: () => void, ms?: number, ...werte: []) => new Uhr(immer(f, ms, ...werte) as unknown as number),
  clearTimeout: (uhr: unknown) => halt(nummer(uhr)),
  clearInterval: (uhr: unknown) => haltImmer(nummer(uhr)),
  process: {
    env: { FLUX_DEMO: "1" },
    argv: [],
    pid: 1,
    platform: "browser",
    version: "v24.0.0",
    versions: {},
    on: () => {},
    exit: () => {},
    nextTick: (f: (...werte: unknown[]) => void, ...werte: unknown[]) => queueMicrotask(() => f(...werte)),
    uptime: () => performance.now() / 1000,
    memoryUsage: () => ({ rss: 0, heapUsed: 0 }),
  },
});

// Abfragen an das Beispielhaus beantwortet FLUX selbst. Geladen werden nur die eigenen Dateien der Demo, alles andere
// bleibt ohne Verbindung.
const holen = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (ziel, angaben) => {
  const adresse = ziel instanceof Request ? ziel.url : String(ziel);
  if (new URL(adresse, location.href).origin === location.origin) return holen(ziel, angaben);
  const pfad = eigenerPfad(adresse);
  if (pfad == null) throw new TypeError("fetch failed", { cause: gesperrt() });
  const kopfzeilen = Object.fromEntries(new Headers(angaben?.headers));
  const inhalt = new Uint8Array(await new Response(angaben?.body).arrayBuffer());
  return frageFluxGanz(angaben?.method ?? "GET", pfad, kopfzeilen, inhalt);
};
