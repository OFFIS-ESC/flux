// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Werte von FLUX an ioBroker und openHAB senden und freigegebene Befehle von dort annehmen.
//
// Geräte und Werte sind dieselben wie bei Home Assistant (homeassistant/geraete.ts), ebenso die
// Funktionen, die der Nutzer einzeln freigibt (homeassistant/bedienung.ts).
//   ioBroker  Datenpunkte unter 0_userdata.0.flux.<Gerät>.<Wert>. Ein Befehl ist ein Wert, den dort
//             jemand ohne Bestätigung (ack) schreibt.
//   openHAB   Items FLUX_<Gerät>_<Wert>, je Gerät eine Gruppe. Befehle kommen über den Ereignisstrom.

import { DEMO } from "../config.js";
import * as db from "../db.js";
import { erklaere, type Erklaerung } from "../fehlertexte.js";
import { anzeige, baueBefehle, fuehreAus, letzter, type Befehl } from "../homeassistant/bedienung.js";
import { baueGeraete, type Geraet } from "../homeassistant/geraete.js";
import { behoben, mitTechnik, stoerung } from "../stoerungen.js";
import { SYSTEMNAME } from "./ausdruck.js";
import type { Abfrage } from "./abfrage.js";
import { IOB_BASIS, iobroker, liesPunkte } from "./iobroker.js";
import { OH_VORSATZ, openhab } from "./openhab.js";
import { basis, frage, RESTSYSTEME, zugang, type RestSystem, type Zugang } from "./zugang.js";

export const ABFRAGE: Record<RestSystem, Abfrage> = { iobroker, openhab };

// Ein einzelner Wert, wie ihn beide Systeme ablegen können. Klimageräte zerfallen in Modus, Temperatur und Lüfter.
export interface Flach {
  id: string;
  name: string;
  typ: "boolean" | "number" | "string";
  einheit?: string;
  klasse?: string;
  zaehler?: boolean;
  befehl?: { id: string; teil?: string; knopf?: boolean };
  optionen?: string[];
  min?: number;
  max?: number;
  wert: boolean | number | string | null;
}

const TEILE: Array<[string, string, string, Flach["typ"]]> = [
  ["modus", "Modus", "", "string"],
  ["temp", "Solltemperatur", "°C", "number"],
  ["luefter", "Lüfter", "", "string"],
  ["ist", "Temperatur", "°C", "number"],
];

// Werte und freigegebene Funktionen eines Geräts.
export function flach(g: Geraet, frei: Befehl[]): Flach[] {
  const l: Flach[] = g.werte.map((w): Flach => {
    const v = w.art === "update" ? String((w.wert as any)?.installed_version ?? "") : w.wert;
    const typ =
      typeof v === "boolean" || w.art === "binary_sensor"
        ? "boolean"
        : typeof v === "number" || w.einheit || w.zustand
          ? "number"
          : "string";

    return {
      id: w.id,
      name: w.name,
      typ,
      einheit: w.einheit,
      klasse: w.klasse,
      zaehler: w.zustand === "total_increasing",
      wert: v == null ? null : typ === "string" ? String(v) : (v as number | boolean),
    };
  });

  for (const b of frei.filter((x) => x.geraet === g.id)) {
    const v = anzeige(b) as any;
    if (b.art === "climate") {
      for (const [teil, name, einheit, typ] of TEILE) {
        l.push({
          id: `${b.id}_${teil}`,
          name: `${b.name} ${name}`,
          typ,
          einheit: einheit || undefined,
          klasse: einheit ? "temperature" : undefined,
          ...(teil === "ist" ? {} : { befehl: { id: b.id, teil } }),
          optionen: teil === "modus" ? b.optionen : teil === "luefter" ? b.stufen : undefined,
          ...(teil === "temp" ? { min: b.min, max: b.max } : {}),
          wert: v?.[teil] ?? null,
        });
      }

      continue;
    }

    l.push({
      id: b.id,
      name: b.name,
      typ: b.art === "switch" || b.art === "button" ? "boolean" : b.art === "number" ? "number" : "string",
      einheit: b.einheit,
      befehl: { id: b.id, knopf: b.art === "button" },
      optionen: b.optionen,
      min: b.min,
      max: b.max,
      wert: b.art === "button" ? false : (v ?? null),
    });
  }

  return l;
}

// Was ioBroker oder openHAB schreibt, in die Form, die bedienung.ts erwartet.
export const befehlswert = (v: unknown, knopf = false): string | null => {
  const s = String(v);
  if (knopf) return v === true || /^(true|on|1)$/i.test(s) ? "1" : null;
  return v === true || /^(true|on)$/i.test(s)
    ? "True"
    : v === false || /^(false|off)$/i.test(s)
      ? "False"
      : s.replace(/^(-?\d+(?:\.\d+)?) (°C|W|%)$/, "$1");
};

const ROLLE: Record<string, string> = {
  power: "value.power",
  energy: "value.energy",
  temperature: "value.temperature",
  battery: "value.battery",
  water: "value",
  voltage: "value.voltage",
  current: "value.current",
};

const DIMENSION: Record<string, string> = {
  power: "Number:Power",
  energy: "Number:Energy",
  temperature: "Number:Temperature",
  voltage: "Number:ElectricPotential",
  current: "Number:ElectricCurrent",
  battery: "Number:Dimensionless",
};

const SINN: Record<string, string> = {
  power: "Power",
  energy: "Energy",
  temperature: "Temperature",
  voltage: "Voltage",
  current: "Current",
};

class Ausgang {
  fehler: string | null = null;
  verbunden = false;
  zuletzt: number | null = null;
  private timer: NodeJS.Timeout | null = null;
  private nr = 0;
  private laeuft = false;
  private angelegt = new Map<string, string>();
  private gesendet = new Map<string, string>();
  private pausiertBis = 0;
  private bulk = true;
  private gesehen = new Map<string, number>();
  private strom: AbortController | null = null;
  private takte = 0;
  constructor(readonly art: RestSystem) {}
  private bekannt(): string[] {
    try {
      return JSON.parse(db.getSettingRaw(`systemBekannt_${this.art}`) || "[]");
    } catch {
      return [];
    }
  }
  private pfad(g: string, w?: string): string {
    return this.art === "iobroker"
      ? [IOB_BASIS, g, w].filter(Boolean).join(".")
      : g
        ? `${OH_VORSATZ}${[g, w].filter(Boolean).join("_")}`
        : "FLUX";
  }

  starte(): void {
    this.stoppe();
    const z = zugang(this.art);
    const nr = this.nr;
    if (!z.senden || !z.adresse || DEMO) return void behoben(`systemaus_${this.art}`);
    // Alle zwei Sekunden nach Befehlen sehen, alle zehn senden. Der Ereignisstrom von openHAB braucht das Nachsehen
    // nicht.
    const takt = async () => {
      if (nr !== this.nr || this.laeuft || Date.now() < this.pausiertBis) return;
      this.laeuft = true;
      try {
        await this.runde(z);
        if (nr === this.nr) {
          this.verbunden = true;
          this.fehler = null;
          behoben(`systemaus_${this.art}`);
        }
      } catch (e: any) {
        if (nr === this.nr) this.scheitert(e?.message ?? String(e));
      } finally {
        this.laeuft = false;
      }
    };

    this.timer = setInterval(() => void takt(), 2000);
    void takt();
  }
  // Darf FLUX dort etwas anlegen? Legt dazu gleich den leeren Ordner an. Wirft sonst, erklärt von `erklaere`.
  async pruefe(z: Zugang): Promise<void> {
    await frage(this.art, z, this.art === "iobroker" ? `/v1/object/${IOB_BASIS}` : "/rest/items/FLUX", {
      method: "PUT",
      json: this.wurzel(),
    });
  }
  private wurzel(): object {
    return this.art === "iobroker"
      ? { type: "folder", common: { name: "FLUX" }, native: {} }
      : { type: "Group", name: "FLUX", label: "FLUX", category: "energy", tags: [], groupNames: [] };
  }
  stoppe(): void {
    this.nr++;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.strom?.abort();
    this.strom = null;
    this.verbunden = false;
    this.fehler = null;
    this.angelegt.clear();
    this.gesendet.clear();
    this.gesehen.clear();
    this.pausiertBis = 0;
    this.takte = 0;
  }
  private scheitert(m: string): void {
    this.fehler = m;
    this.verbunden = false;
    this.gesendet.clear();
    this.strom?.abort();
    this.strom = null;
    this.pausiertBis = Date.now() + (/HTTP 40[13]/.test(m) ? 300_000 : 20_000);
    const u = this.erklaere(m);
    const n = SYSTEMNAME[this.art];
    stoerung(
      `systemaus_${this.art}`,
      {
        stufe: "warnung",
        titel: `${n} bekommt keine Werte von FLUX`,
        folge: "Was dort von FLUX stammt, ist veraltet.",
        tun: u.tun ?? `Prüfe, ob ${n} läuft.`,
        detail: mitTechnik(u),
        seite: "senken",
      },
      { nachMin: 5 },
    );
  }
  // openHAB lässt Items nur von einem Administrator anlegen. Das sagt seine Fehlermeldung nicht.
  erklaere(m: string): Erklaerung {
    return this.art === "openhab" && /HTTP 40[13]/.test(m)
      ? {
          text: "openHAB lässt FLUX keine Items anlegen.",
          tun: "Dafür braucht es ein API-Token eines Administrators. Erzeuge es in openHAB in deinem Profil unter „API-Token“ und trage es hier ein.",
          technisch: m,
        }
      : erklaere(m);
  }

  private frei(z: Zugang, geraete: Geraet[]): Befehl[] {
    return z.bedienung.length
      ? baueBefehle(new Set(geraete.map((g) => g.id)), this.art).filter(
          (b) => z.bedienung.includes(b.id) && !z.ohne.includes(b.geraet),
        )
      : [];
  }
  private async runde(z: Zugang): Promise<void> {
    const dran = this.takte++ % 5 === 0;
    if (!dran && !z.bedienung.length) return;
    const alle = baueGeraete(this.art);
    const frei = this.frei(z, alle);
    if (this.art === "iobroker") {
      await this.befehleHolen(z, alle, frei);
    } else {
      this.hoere(z, frei.length > 0);
    }

    if (!dran) return;
    const geraete = alle.filter((g) => !z.ohne.includes(g.id));
    const jetzt = new Set<string>();
    const werte: Array<[string, Flach, boolean]> = [];
    await this.anlegen(z, this.pfad(""), this.wurzel());
    for (const g of geraete) {
      const p = this.pfad(g.id);
      jetzt.add(p);
      await this.anlegen(
        z,
        p,
        this.art === "iobroker"
          ? { type: "device", common: { name: g.name }, native: {} }
          : {
              type: "Group",
              name: p,
              label: g.id === "haus" ? "FLUX Haus" : g.name,
              category: "energy",
              tags: ["Equipment"],
              groupNames: ["FLUX"],
            },
      );

      for (const f of flach(g, frei)) {
        const w = this.pfad(g.id, f.id);
        jetzt.add(w);
        await this.anlegen(z, w, this.beschreibe(w, p, g, f));
        werte.push([w, f, g.da]);
      }
    }

    await this.senden(z, werte);
    // Abgewähltes und Entzogenes auch dort entfernen.
    const weg = this.bekannt().filter((x) => !jetzt.has(x));
    for (const x of weg.reverse()) await this.entferne(z, x);
    if (weg.length || jetzt.size !== this.bekannt().length) {
      db.setSettingRaw(`systemBekannt_${this.art}`, JSON.stringify([...jetzt]));
    }
    this.zuletzt = Date.now();
  }
  private beschreibe(pfad: string, gruppe: string, g: Geraet, f: Flach): object {
    if (this.art === "iobroker") {
      return {
        type: "state",
        common: {
          name: `${g.name} ${f.name}`,
          type: f.typ,
          role: f.befehl
            ? f.befehl.knopf
              ? "button"
              : f.typ === "boolean"
                ? "switch"
                : f.typ === "number"
                  ? f.klasse === "temperature" || f.einheit === "°C"
                    ? "level.temperature"
                    : "level"
                  : "text"
            : f.typ === "boolean"
              ? "indicator"
              : f.typ === "string"
                ? "text"
                : (ROLLE[f.klasse ?? ""] ?? "value"),
          read: !f.befehl?.knopf,
          write: !!f.befehl,
          ...(f.einheit ? { unit: f.einheit } : {}),
          ...(f.min != null ? { min: f.min, max: f.max } : {}),
          ...(f.optionen ? { states: Object.fromEntries(f.optionen.map((o) => [o, o])) } : {}),
        },
        native: {},
      };
    }

    return {
      type:
        f.typ === "boolean"
          ? "Switch"
          : f.typ === "string"
            ? "String"
            : (DIMENSION[f.klasse ?? (f.einheit === "°C" ? "temperature" : "")] ?? "Number"),
      name: pfad,
      label: `${g.name} ${f.name}`,
      category: f.klasse === "temperature" ? "temperature" : f.klasse === "battery" ? "batterylevel" : "energy",
      tags: f.befehl ? ["Control"] : ["Measurement", ...(SINN[f.klasse ?? ""] ? [SINN[f.klasse ?? ""]] : [])],
      groupNames: [gruppe],
    };
  }
  private async anlegen(z: Zugang, pfad: string, o: object): Promise<void> {
    const neu = JSON.stringify(o);
    if (this.angelegt.get(pfad) === neu) return;
    await frage(
      this.art,
      z,
      this.art === "iobroker" ? `/v1/object/${encodeURIComponent(pfad)}` : `/rest/items/${pfad}`,
      { method: "PUT", json: o },
    );

    this.angelegt.set(pfad, neu);
  }
  private async senden(z: Zugang, werte: Array<[string, Flach, boolean]>): Promise<void> {
    const neu = werte.flatMap(([p, f, da]): Array<[string, unknown]> => {
      const v =
        this.art === "iobroker"
          ? { val: f.wert, ack: true, ...(da ? {} : { q: 0x42 }) }
          : !da || f.wert == null
            ? "UNDEF"
            : typeof f.wert === "boolean"
              ? f.wert
                ? "ON"
                : "OFF"
              : `${f.wert}${f.typ === "number" && f.einheit && DIMENSION[f.klasse ?? (f.einheit === "°C" ? "temperature" : "")] ? ` ${f.einheit}` : ""}`;

      return this.gesendet.get(p) === JSON.stringify(v) ? [] : [[p, v]];
    });

    if (this.art === "iobroker" && this.bulk) {
      for (let i = 0; i < neu.length; i += 200) {
        try {
          await frage(this.art, z, "/v1/states", {
            method: "PATCH",
            json: neu.slice(i, i + 200).map(([id, v]) => ({ id, ...(v as object) })),
          });
          for (const [p, v] of neu.slice(i, i + 200)) this.gesendet.set(p, JSON.stringify(v));
        } catch (e: any) {
          if (!/HTTP (404|405|422|500)/.test(e?.message)) throw e;
          this.bulk = false;
          break;
        } // ältere Fassungen des Adapters kennen nur einzelne Werte
      }
    }

    for (const [p, v] of neu) {
      const s = JSON.stringify(v);
      if (this.gesendet.get(p) === s) continue;
      await frage(
        this.art,
        z,
        this.art === "iobroker" ? `/v1/state/${encodeURIComponent(p)}` : `/rest/items/${p}/state`,
        this.art === "iobroker" ? { method: "PATCH", json: v } : { method: "PUT", text: String(v) },
      );

      this.gesendet.set(p, s);
    }
  }
  private async entferne(z: Zugang, pfad: string): Promise<void> {
    this.angelegt.delete(pfad);
    this.gesendet.delete(pfad);
    await frage(
      this.art,
      z,
      this.art === "iobroker" ? `/v1/object/${encodeURIComponent(pfad)}` : `/rest/items/${pfad}`,
      { method: "DELETE" },
    ).catch((e) => {
      if (!/HTTP 404/.test(e?.message)) throw e;
    });
  }

  // ---- Befehle von dort ----
  private async befehleHolen(z: Zugang, alle: Geraet[], frei: Befehl[]): Promise<void> {
    const ziele = alle
      .flatMap((g) =>
        flach({ ...g, werte: [] }, frei)
          .filter((f) => f.befehl)
          .map((f) => ({ p: this.pfad(g.id, f.id), f })),
      )
      .filter((x) => this.angelegt.has(x.p));

    if (!ziele.length) return;
    for (const s of await liesPunkte(
      z,
      ziele.map((x) => x.p),
    )) {
      const ts = Number(s?.ts) || 0;
      const vorher = this.gesehen.get(s?.id);
      this.gesehen.set(s?.id, ts);
      // Was beim Verbinden schon dort lag, ist alt und wird nicht nachgeholt.
      if (vorher === undefined || s?.ack !== false || ts === vorher || s.val == null) continue;
      const x = ziele.find((y) => y.p === s.id);
      if (x) this.fuehre(s.id, x.f, s.val);
    }
  }
  private fuehre(pfad: string, f: Flach, v: unknown): void {
    const wert = befehlswert(v, f.befehl!.knopf);
    if (wert == null || wert.length > 100) return;
    const suche = () => this.frei(zugang(this.art), baueGeraete(this.art)).find((b) => b.id === f.befehl!.id);
    if (!suche()) return db.addLog(db.LOG_LEVELS.warn, this.art, `Befehl abgelehnt, nicht freigegeben: ${pfad}`);
    void fuehreAus(
      f.befehl!.id,
      f.befehl!.teil,
      wert,
      suche,
      () => {
        this.gesendet.delete(pfad);
        this.takte = 0;
      },
      this.art,
    ); // den gültigen Wert gleich zurückmelden
  }
  // Ereignisstrom von openHAB, nur solange etwas freigegeben ist.
  private hoere(z: Zugang, an: boolean): void {
    if (!an) {
      this.strom?.abort();
      this.strom = null;
      return;
    }

    if (this.strom) return;
    const ende = new AbortController();
    this.strom = ende;
    void (async () => {
      try {
        const url = `${basis("openhab", z.adresse)}/rest/events?topics=openhab/items/*/command`;
        const r = await fetch(url, {
          headers: { Accept: "text/event-stream", ...(z.token ? { Authorization: `Bearer ${z.token}` } : {}) },
          signal: ende.signal,
        });
        if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
        let rest = "";
        const lesen = new TextDecoder();
        for await (const teil of r.body as any) {
          rest += lesen.decode(teil, { stream: true });
          const z2 = rest.split("\n");
          rest = z2.pop()!.slice(-100_000);
          for (const l of z2) if (l.startsWith("data:")) this.ereignis(l.slice(5));
        }
      } catch {
        /* wird unten neu aufgebaut */
      } finally {
        if (this.strom === ende) {
          setTimeout(() => {
            if (this.strom === ende) this.strom = null;
          }, 5000).unref();
        }
      }
    })();
  }
  private ereignis(roh: string): void {
    let p = "",
      v: unknown;
    try {
      const e = JSON.parse(roh);
      p = /^openhab\/items\/(FLUX_\w+)\/command$/.exec(e.topic ?? "")?.[1] ?? "";
      v = JSON.parse(e.payload ?? "{}").value;
    } catch {
      return;
    }

    if (!p) return;
    const z = zugang(this.art);
    const alle = baueGeraete(this.art);
    const frei = this.frei(z, alle);
    for (const g of alle) {
      for (const f of flach({ ...g, werte: [] }, frei)) {
        if (f.befehl && this.pfad(g.id, f.id) === p) return this.fuehre(p, f, v);
      }
    }
  }

  // Alles dort löschen, etwa vor einem Umzug.
  async raeume(): Promise<{ ok: boolean; error?: string }> {
    const z = zugang(this.art);
    this.stoppe();
    try {
      for (const x of [...this.bekannt(), this.pfad("")].sort((a, b) => b.length - a.length)) await this.entferne(z, x);
      db.setSettingRaw(`systemBekannt_${this.art}`, "[]");
      return { ok: true };
    } catch (e: any) {
      const u = this.erklaere(e?.message ?? String(e));
      this.starte();
      return { ok: false, error: `${u.text} ${u.tun ?? ""}`.trim() };
    }
  }
  // Zustand für die Einstellungsseite.
  stand() {
    const z = zugang(this.art);
    const g = baueGeraete(this.art);
    return {
      an: z.senden,
      verbunden: this.verbunden,
      zuletzt: this.zuletzt,
      fehler: z.senden && !this.verbunden && this.fehler ? this.erklaere(this.fehler) : null,
      letzter: letzter[this.art] ?? null,
      geraete: g.map((x) => ({
        id: x.id,
        name: x.name,
        art: x.modell,
        raum: x.raum ?? null,
        da: x.da,
        an: !z.ohne.includes(x.id),
        zaehler: x.werte.filter((w) => w.zustand === "total_increasing").map((w) => w.name),
        werte: x.werte.length,
      })),
      bedienung: baueBefehle(new Set(g.map((x) => x.id)), this.art).map((b) => ({
        id: b.id,
        gruppe: b.gruppe,
        name: b.name,
        hinweis: b.hinweis?.replace(/Home Assistant/g, SYSTEMNAME[this.art]) ?? null,
        frei: z.bedienung.includes(b.id),
        gesendet: !z.ohne.includes(b.geraet),
      })),
    };
  }
}

export const AUSGANG: Record<RestSystem, Ausgang> = {
  iobroker: new Ausgang("iobroker"),
  openhab: new Ausgang("openhab"),
};

// Verbindungen zu ioBroker und openHAB aufbauen, auch nach geänderten Einstellungen.
export function starteSysteme(nur: RestSystem[] = RESTSYSTEME): Promise<unknown> {
  setTimeout(() => {
    for (const a of nur) AUSGANG[a].starte();
  }, 3000).unref(); // erst, wenn die Quellen gelesen sind
  return Promise.all(nur.map((a) => ABFRAGE[a].starte()));
}
