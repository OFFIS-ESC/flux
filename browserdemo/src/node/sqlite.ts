// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ersatz für „node:sqlite“: dieselbe Datenbank als WebAssembly, sie liegt nur im Arbeitsspeicher.
import ladeSqlite, { type Database, type PreparedStatement } from "@sqlite.org/sqlite-wasm";

const sqlite = await ladeSqlite();

// Jeder Pfad ist eine Datenbank, auch wenn sie zweimal geöffnet wird.
const offen = new Map<string, Ablage>();
const HOECHSTENS = 400; // so viele vorbereitete Befehle bleiben bereit

// Eine Datenbank mit ihren vorbereiteten Befehlen. Lange nicht benutzte werden freigegeben und bei Bedarf neu angelegt.
class Ablage {
  readonly db: Database = new sqlite.oo1.DB(":memory:");
  #befehle = new Map<string, PreparedStatement>();

  befehl(sql: string): PreparedStatement {
    const vorhanden = this.#befehle.get(sql);
    if (vorhanden) {
      this.#befehle.delete(sql);
      this.#befehle.set(sql, vorhanden);
      return vorhanden;
    }
    if (this.#befehle.size >= HOECHSTENS) {
      const [aeltester, alt] = this.#befehle.entries().next().value!;
      this.#befehle.delete(aeltester);
      alt.finalize();
    }
    const neu = this.db.prepare(sql);
    this.#befehle.set(sql, neu);
    return neu;
  }
}

type Zeile = Record<string, unknown>;

// Werte direkt an die Datenbank übergeben. Der bequeme Weg der Bibliothek bräuchte beim Anlegen des Beispielhauses mit
// seinen Hunderttausenden Zeilen ein Mehrfaches der Zeit.
const roh = sqlite.wasm.exports as Record<string, (...werte: number[]) => number>;
const ZEILE = 100; // SQLITE_ROW
const FERTIG = 101; // SQLITE_DONE
const KOPIEREN = -1; // SQLITE_TRANSIENT: Die Datenbank legt sich eine Kopie an
const schreiber = new TextEncoder();
let platz = sqlite.wasm.alloc(4096);
let groesse = 4096;

// Legt Daten im Speicher der Datenbank ab. Ergebnis: ihre Länge, sie stehen ab `platz`.
function lege(daten: string | Uint8Array): number {
  const hoechstens = daten.length * 3; // so viele Bytes braucht ein Zeichen höchstens
  if (hoechstens > groesse) {
    sqlite.wasm.dealloc(platz);
    platz = sqlite.wasm.alloc(hoechstens);
    groesse = hoechstens;
  }
  const ziel = sqlite.wasm.heap8u().subarray(Number(platz), Number(platz) + groesse);
  if (typeof daten === "string") return schreiber.encodeInto(daten, ziel).written;
  ziel.set(daten);
  return daten.length;
}

// Zahlen gelten wie in Node.js immer als Kommazahl.
function bindeWert(zeiger: number, stelle: number, wert: unknown): number {
  if (typeof wert === "number") return roh.sqlite3_bind_double(zeiger, stelle, wert);
  if (wert === null) return roh.sqlite3_bind_null(zeiger, stelle);
  if (typeof wert === "string" || wert instanceof Uint8Array) {
    const laenge = lege(wert); // zuerst, denn dabei kann sich `platz` ändern
    const art = typeof wert === "string" ? "sqlite3_bind_text" : "sqlite3_bind_blob";
    return roh[art](zeiger, stelle, Number(platz), laenge, KOPIEREN);
  }
  throw new TypeError(`Wert ${stelle} hat eine Art, die SQLite nicht speichern kann.`);
}

// Node.js nimmt benannte Werte auch ohne das Zeichen davor.
function binde(befehl: PreparedStatement, zeiger: number, werte: unknown[]): number {
  const [erster] = werte;
  const benannt = erster && typeof erster === "object" && !ArrayBuffer.isView(erster);
  const paare: [number | undefined, unknown][] = benannt
    ? Object.entries(erster).map(([name, wert]) => [
        ["", "@", ":", "$"].map((zeichen) => befehl.getParamIndex(zeichen + name)).find(Boolean),
        wert,
      ])
    : werte.map((wert, i) => [i + 1, wert]);
  for (const [stelle, wert] of paare) {
    const code = stelle ? bindeWert(zeiger, stelle, wert) : 0;
    if (code) return code;
  }
  return 0;
}

const leser = new TextDecoder();

const spaltennamen = (zeiger: number): string[] =>
  Array.from({ length: roh.sqlite3_column_count(zeiger) }, (_, i) => sqlite.capi.sqlite3_column_name(zeiger, i));

function liesZeile(zeiger: number, namen: string[]): Zeile {
  const zeile: Zeile = {};
  namen.forEach((name, i) => (zeile[name] = liesWert(zeiger, i)));
  return zeile;
}

// Arten von Werten: 1 und 2 Zahl, 3 Text, 4 Daten, 5 leer.
function liesWert(zeiger: number, i: number): unknown {
  const art = roh.sqlite3_column_type(zeiger, i);
  if (art === 1 || art === 2) return roh.sqlite3_column_double(zeiger, i);
  if (art === 5) return null;
  const anfang = art === 3 ? roh.sqlite3_column_text(zeiger, i) : roh.sqlite3_column_blob(zeiger, i);
  const daten = sqlite.wasm.heap8u().subarray(anfang, anfang + roh.sqlite3_column_bytes(zeiger, i));
  return art === 3 ? leser.decode(daten) : daten.slice();
}

class Befehl {
  constructor(
    private ablage: Ablage,
    readonly sourceSQL: string,
  ) {}

  // Führt den Befehl aus und ruft `zeile` für jede Zeile des Ergebnisses, bis es false zurückgibt.
  #laufe(werte: unknown[], zeile: (inhalt: Zeile) => boolean | void): void {
    const befehl = this.ablage.befehl(this.sourceSQL);
    const zeiger = Number(befehl.pointer);
    let namen: string[] | null = null; // erst nach dem ersten Schritt, denn Tabellen können Spalten dazubekommen
    try {
      let code = binde(befehl, zeiger, werte);
      while (!code && (code = roh.sqlite3_step(zeiger)) === ZEILE) {
        code = 0;
        namen ??= spaltennamen(zeiger);
        if (zeile(liesZeile(zeiger, namen)) === false) break;
      }
      if (code && code !== FERTIG) throw new Error(sqlite.capi.sqlite3_errmsg(this.ablage.db));
    } finally {
      roh.sqlite3_reset(zeiger);
      roh.sqlite3_clear_bindings(zeiger);
    }
  }

  run(...werte: unknown[]): { changes: number; lastInsertRowid: number } {
    this.#laufe(werte, () => {});
    const zeiger = Number(this.ablage.db.pointer);
    return {
      changes: roh.sqlite3_changes(zeiger),
      lastInsertRowid: Number(roh.sqlite3_last_insert_rowid(zeiger)),
    };
  }

  all(...werte: unknown[]): Zeile[] {
    const zeilen: Zeile[] = [];
    this.#laufe(werte, (zeile) => void zeilen.push(zeile));
    return zeilen;
  }

  get(...werte: unknown[]): Zeile | undefined {
    let ergebnis: Zeile | undefined;
    this.#laufe(werte, (zeile) => {
      ergebnis = zeile;
      return false;
    });
    return ergebnis;
  }

  iterate(...werte: unknown[]): IterableIterator<Zeile> {
    return this.all(...werte)[Symbol.iterator]();
  }

  columns(): { name: string }[] {
    const befehl = this.ablage.befehl(this.sourceSQL);
    return befehl.columnCount ? befehl.getColumnNames().map((name) => ({ name })) : [];
  }
}

export class DatabaseSync {
  #ablage: Ablage;

  constructor(pfad: string) {
    this.#ablage = offen.get(pfad) ?? new Ablage();
    offen.set(pfad, this.#ablage);
  }

  prepare(sql: string): Befehl {
    try {
      this.#ablage.befehl(sql); // meldet Schreibfehler sofort
    } catch (fehler) {
      throw new Error(String((fehler as Error).message).replace(/^SQLITE_\w+: sqlite3 result code \d+: /, ""), {
        cause: fehler,
      });
    }
    return new Befehl(this.#ablage, sql);
  }

  exec(sql: string): void {
    this.#ablage.db.exec(sql);
  }

  close(): void {}
}
