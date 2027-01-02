// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ersatz für „node:http“: Anfragen an das Beispielhaus gehen direkt an FLUX, alle anderen schlagen fehl.
import { Buffer } from "buffer";
import { Anfrage, Antwort, type Empfaenger, type Wegweiser } from "./paket-express";
import { Ereignisse, gesperrt } from "./ereignisse";

let flux: Wegweiser | null = null;
let bereit: () => void;

// Erfüllt, sobald FLUX Anfragen beantwortet.
export const fluxLaeuft = new Promise<void>((fertig) => (bereit = fertig));

// Übergibt FLUX eine Anfrage. Ergebnis: Funktion, die sie abbricht.
export function frageFlux(
  methode: string,
  url: string,
  kopfzeilen: Record<string, string>,
  inhalt: Uint8Array,
  empfaenger: Empfaenger,
): () => void {
  const req = new Anfrage(methode, url, kopfzeilen, inhalt);
  const res = new Antwort(empfaenger);
  flux!.bearbeite(req, res, () => res.status(404).end());
  return () => {
    req.emit("close");
    res.emit("close");
  };
}

// Dieselbe Anfrage, Ergebnis als Response.
export function frageFluxGanz(
  methode: string,
  url: string,
  kopfzeilen: Record<string, string> = {},
  inhalt = new Uint8Array(),
): Promise<Response> {
  return new Promise((fertig) => {
    const teile: BlobPart[] = [];
    let kopf: ResponseInit = {};
    frageFlux(methode, url, kopfzeilen, inhalt, {
      kopf: (status, headers) => (kopf = { status, headers }),
      teil: (daten) => teile.push(daten as Uint8Array<ArrayBuffer>),
      ende: () => fertig(new Response(teile.length ? new Blob(teile) : null, kopf)),
    });
  });
}

// Führt diese Adresse zu FLUX selbst? Dann ist das Ergebnis der Pfad dahinter.
export function eigenerPfad(adresse: string): string | null {
  const ziel = new URL(adresse);
  const eigene = ["127.0.0.1", "localhost"].includes(ziel.hostname) && ziel.port === "3100";
  return eigene ? ziel.pathname + ziel.search : null;
}

interface Angaben {
  hostname?: string;
  host?: string;
  port?: string | number;
  path?: string;
  method?: string;
  headers?: Record<string, string>;
}

class Anruf extends Ereignisse {
  #teile: Uint8Array[] = [];
  #zu = false;

  constructor(
    private adresse: string,
    private angaben: Angaben,
  ) {
    super();
  }

  setTimeout(): this {
    return this;
  }

  write(daten: string | Uint8Array): boolean {
    this.#teile.push(Buffer.from(daten as string));
    return true;
  }

  destroy(): this {
    this.#zu = true;
    return this;
  }

  end(daten?: string | Uint8Array): this {
    if (daten) this.write(daten);
    void this.#sende();
    return this;
  }

  async #sende(): Promise<void> {
    await Promise.resolve(); // erst danach hört jemand auf „error“
    const pfad = eigenerPfad(this.adresse);
    if (pfad == null) {
      this.emit("error", gesperrt());
      this.emit("close");
      return;
    }
    const inhalt = Buffer.concat(this.#teile);
    const antwort = await frageFluxGanz(this.angaben.method ?? "GET", pfad, this.angaben.headers, inhalt);
    if (this.#zu) return;
    const daten = Buffer.from(await antwort.arrayBuffer());
    const eingang = Object.assign(new Ereignisse(), {
      statusCode: antwort.status,
      headers: Object.fromEntries(antwort.headers),
      setEncoding: () => {},
      resume: () => {},
      destroy: () => {},
    });
    this.emit("response", eingang);
    eingang.emit("data", daten);
    eingang.emit("end");
    this.emit("close");
  }
}

// Wie in Node.js sind Adresse, Angaben und Empfänger in mehreren Kombinationen erlaubt.
function request(...werte: unknown[]): Anruf {
  const empfaenger = werte.find((w) => typeof w === "function") as ((antwort: unknown) => void) | undefined;
  const adresse = werte.find((w) => typeof w === "string" || w instanceof URL);
  const angaben = (werte.find((w) => w && typeof w === "object" && !(w instanceof URL)) ?? {}) as Angaben;
  const wirt = angaben.hostname ?? angaben.host ?? "localhost";
  const port = angaben.port ? `:${angaben.port}` : "";
  const anruf = new Anruf(adresse ? String(adresse) : `http://${wirt}${port}${angaben.path ?? "/"}`, angaben);
  if (empfaenger) anruf.once("response", empfaenger);
  return anruf;
}

const get = (...werte: unknown[]) => request(...werte).end();
class Agent {}

// FLUX „lauscht“, sobald es sich hier anmeldet.
function createServer(app: unknown) {
  return Object.assign(new Ereignisse(), {
    listen(_port: number, _adresse: string, fertig?: () => void) {
      flux = app as Wegweiser;
      fertig?.();
      bereit();
      return this;
    },
    close: () => {},
  });
}

export { createServer, request, get, Agent };
export default { createServer, request, get, Agent };
