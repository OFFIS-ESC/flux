// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Werte von FLUX an ioBroker und openHAB senden und freigegebene Befehle von dort annehmen.
//
// Geräte und Werte sind dieselben wie bei Home Assistant (homeassistant/geraete.ts), ebenso die
// Funktionen, die der Nutzer einzeln freigibt (homeassistant/bedienung.ts).
//   ioBroker  Datenpunkte unter 0_userdata.0.flux.<Gerät>.<Wert>. Ein Befehl ist ein Wert, den dort
//             jemand ohne Bestätigung (ack) schreibt.
//   openHAB   Items FLUX_<Gerät>_<Wert>, je Gerät eine Gruppe. Befehle kommen über den Ereignisstrom.

import { meldungVon } from "../gemeinsam/fehlermeldung.js";
import { DEMO } from "../config.js";
import * as db from "../db.js";
import { erklaere, type Erklaerung } from "../betrieb/fehlertexte.js";
import { anzeige, baueBefehle, fuehreAus, letzter, type Befehl } from "../homeassistant/bedienung.js";
import { baueGeraete, type Geraet } from "../homeassistant/geraete.js";
import { behoben, mitTechnik, stoerung } from "../betrieb/stoerungen.js";
import { SYSTEMNAME } from "../gemeinsam/systeme/ausdruck.js";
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
export function flach(geraet: Geraet, frei: Befehl[]): Flach[] {
  const werteliste: Flach[] = geraet.werte.map((eintrag): Flach => {
    const inhalt = eintrag.art === "update" ? String((eintrag.wert as any)?.installed_version ?? "") : eintrag.wert;
    const typ =
      typeof inhalt === "boolean" || eintrag.art === "binary_sensor"
        ? "boolean"
        : typeof inhalt === "number" || eintrag.einheit || eintrag.zustand
          ? "number"
          : "string";

    return {
      id: eintrag.id,
      name: eintrag.name,
      typ,
      einheit: eintrag.einheit,
      klasse: eintrag.klasse,
      zaehler: eintrag.zustand === "total_increasing",
      wert: inhalt == null ? null : typ === "string" ? String(inhalt) : (inhalt as number | boolean),
    };
  });

  for (const befehl of frei.filter((x) => x.geraet === geraet.id)) {
    const anzeigewert = anzeige(befehl) as any;
    if (befehl.art === "climate") {
      for (const [teil, name, einheit, typ] of TEILE) {
        werteliste.push({
          id: `${befehl.id}_${teil}`,
          name: `${befehl.name} ${name}`,
          typ,
          einheit: einheit || undefined,
          klasse: einheit ? "temperature" : undefined,
          ...(teil === "ist" ? {} : { befehl: { id: befehl.id, teil } }),
          optionen: teil === "modus" ? befehl.optionen : teil === "luefter" ? befehl.stufen : undefined,
          ...(teil === "temp" ? { min: befehl.min, max: befehl.max } : {}),
          wert: anzeigewert?.[teil] ?? null,
        });
      }

      continue;
    }

    werteliste.push({
      id: befehl.id,
      name: befehl.name,
      typ:
        befehl.art === "switch" || befehl.art === "button" ? "boolean" : befehl.art === "number" ? "number" : "string",
      einheit: befehl.einheit,
      befehl: { id: befehl.id, knopf: befehl.art === "button" },
      optionen: befehl.optionen,
      min: befehl.min,
      max: befehl.max,
      wert: befehl.art === "button" ? false : (anzeigewert ?? null),
    });
  }

  return werteliste;
}

// Was ioBroker oder openHAB schreibt, in die Form, die bedienung.ts erwartet.
export const befehlswert = (v: unknown, knopf = false): string | null => {
  const s = String(v);
  if (knopf) return v === true || /^(true|on|1)$/i.test(s) ? "1" : null;
  if (v === true || /^(true|on)$/i.test(s)) return "True";
  if (v === false || /^(false|off)$/i.test(s)) return "False";
  return s.replace(/^(-?\d+(?:\.\d+)?) (°C|W|%)$/, "$1");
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
    if (this.art === "iobroker") return [IOB_BASIS, g, w].filter(Boolean).join(".");
    if (g) return `${OH_VORSATZ}${[g, w].filter(Boolean).join("_")}`;
    return "FLUX";
  }

  starte(): void {
    this.stoppe();
    const zugangsdaten = zugang(this.art);
    const nummer = this.nr;
    if (!zugangsdaten.senden || !zugangsdaten.adresse || DEMO) return void behoben(`systemaus_${this.art}`);
    // Alle zwei Sekunden nach Befehlen sehen, alle zehn senden. Der Ereignisstrom von openHAB braucht das Nachsehen
    // nicht.
    const takt = async () => {
      if (nummer !== this.nr || this.laeuft || Date.now() < this.pausiertBis) return;
      this.laeuft = true;
      try {
        await this.runde(zugangsdaten);
        if (nummer === this.nr) {
          this.verbunden = true;
          this.fehler = null;
          behoben(`systemaus_${this.art}`);
        }
      } catch (e) {
        if (nummer === this.nr) this.scheitert(meldungVon(e));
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
  private scheitert(meldung: string): void {
    this.fehler = meldung;
    this.verbunden = false;
    this.gesendet.clear();
    this.strom?.abort();
    this.strom = null;
    this.pausiertBis = Date.now() + (/HTTP 40[13]/.test(meldung) ? 300_000 : 20_000);
    const erklaerung = this.erklaere(meldung);
    const systemname = SYSTEMNAME[this.art];
    stoerung(
      `systemaus_${this.art}`,
      {
        stufe: "warnung",
        titel: `${systemname} bekommt keine Werte von FLUX`,
        folge: "Was dort von FLUX stammt, ist veraltet.",
        tun: erklaerung.tun ?? `Prüfe, ob ${systemname} läuft.`,
        detail: mitTechnik(erklaerung),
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
  private async runde(zugang: Zugang): Promise<void> {
    const dran = this.takte++ % 5 === 0;
    if (!dran && !zugang.bedienung.length) return;
    const alle = baueGeraete(this.art);
    const frei = this.frei(zugang, alle);
    if (this.art === "iobroker") {
      await this.befehleHolen(zugang, alle, frei);
    } else {
      this.hoere(zugang, frei.length > 0);
    }

    if (!dran) return;
    const geraete = alle.filter((g) => !zugang.ohne.includes(g.id));
    const jetzt = new Set<string>();
    const werte: Array<[string, Flach, boolean]> = [];
    await this.anlegen(zugang, this.pfad(""), this.wurzel());
    for (const geraet of geraete) {
      const pfad = this.pfad(geraet.id);
      jetzt.add(pfad);
      await this.anlegen(
        zugang,
        pfad,
        this.art === "iobroker"
          ? { type: "device", common: { name: geraet.name }, native: {} }
          : {
              type: "Group",
              name: pfad,
              label: geraet.id === "haus" ? "FLUX Haus" : geraet.name,
              category: "energy",
              tags: ["Equipment"],
              groupNames: ["FLUX"],
            },
      );

      for (const f of flach(geraet, frei)) {
        const w = this.pfad(geraet.id, f.id);
        jetzt.add(w);
        await this.anlegen(zugang, w, this.beschreibe(w, pfad, geraet, f));
        werte.push([w, f, geraet.da]);
      }
    }

    await this.senden(zugang, werte);
    // Abgewähltes und Entzogenes auch dort entfernen.
    const weg = this.bekannt().filter((x) => !jetzt.has(x));
    for (const x of weg.reverse()) await this.entferne(zugang, x);
    if (weg.length || jetzt.size !== this.bekannt().length) {
      db.setSettingRaw(`systemBekannt_${this.art}`, JSON.stringify([...jetzt]));
    }
    this.zuletzt = Date.now();
  }
  private beschreibe(pfad: string, gruppe: string, geraet: Geraet, flaeche: Flach): object {
    if (this.art === "iobroker") {
      return {
        type: "state",
        common: {
          name: `${geraet.name} ${flaeche.name}`,
          type: flaeche.typ,
          role: flaeche.befehl
            ? flaeche.befehl.knopf
              ? "button"
              : flaeche.typ === "boolean"
                ? "switch"
                : flaeche.typ === "number"
                  ? flaeche.klasse === "temperature" || flaeche.einheit === "°C"
                    ? "level.temperature"
                    : "level"
                  : "text"
            : flaeche.typ === "boolean"
              ? "indicator"
              : flaeche.typ === "string"
                ? "text"
                : (ROLLE[flaeche.klasse ?? ""] ?? "value"),
          read: !flaeche.befehl?.knopf,
          write: !!flaeche.befehl,
          ...(flaeche.einheit ? { unit: flaeche.einheit } : {}),
          ...(flaeche.min != null ? { min: flaeche.min, max: flaeche.max } : {}),
          ...(flaeche.optionen ? { states: Object.fromEntries(flaeche.optionen.map((o) => [o, o])) } : {}),
        },
        native: {},
      };
    }

    return {
      type:
        flaeche.typ === "boolean"
          ? "Switch"
          : flaeche.typ === "string"
            ? "String"
            : (DIMENSION[flaeche.klasse ?? (flaeche.einheit === "°C" ? "temperature" : "")] ?? "Number"),
      name: pfad,
      label: `${geraet.name} ${flaeche.name}`,
      category:
        flaeche.klasse === "temperature" ? "temperature" : flaeche.klasse === "battery" ? "batterylevel" : "energy",
      tags: flaeche.befehl
        ? ["Control"]
        : ["Measurement", ...(SINN[flaeche.klasse ?? ""] ? [SINN[flaeche.klasse ?? ""]] : [])],
      groupNames: [gruppe],
    };
  }
  private async anlegen(zugang: Zugang, pfad: string, objekt: object): Promise<void> {
    const neu = JSON.stringify(objekt);
    if (this.angelegt.get(pfad) === neu) return;
    await frage(
      this.art,
      zugang,
      this.art === "iobroker" ? `/v1/object/${encodeURIComponent(pfad)}` : `/rest/items/${pfad}`,
      { method: "PUT", json: objekt },
    );

    this.angelegt.set(pfad, neu);
  }
  private async senden(zugang: Zugang, werte: Array<[string, Flach, boolean]>): Promise<void> {
    const neu = werte.flatMap(([pfad, flaeche, vorhanden]): Array<[string, unknown]> => {
      const nutzlast =
        this.art === "iobroker"
          ? { val: flaeche.wert, ack: true, ...(vorhanden ? {} : { q: 0x42 }) }
          : !vorhanden || flaeche.wert == null
            ? "UNDEF"
            : typeof flaeche.wert === "boolean"
              ? flaeche.wert
                ? "ON"
                : "OFF"
              : `${flaeche.wert}${flaeche.typ === "number" && flaeche.einheit && DIMENSION[flaeche.klasse ?? (flaeche.einheit === "°C" ? "temperature" : "")] ? ` ${flaeche.einheit}` : ""}`;

      return this.gesendet.get(pfad) === JSON.stringify(nutzlast) ? [] : [[pfad, nutzlast]];
    });

    if (this.art === "iobroker" && this.bulk) {
      for (let i = 0; i < neu.length; i += 200) {
        try {
          await frage(this.art, zugang, "/v1/states", {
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

    for (const [pfad, wert] of neu) {
      const text = JSON.stringify(wert);
      if (this.gesendet.get(pfad) === text) continue;
      await frage(
        this.art,
        zugang,
        this.art === "iobroker" ? `/v1/state/${encodeURIComponent(pfad)}` : `/rest/items/${pfad}/state`,
        this.art === "iobroker" ? { method: "PATCH", json: wert } : { method: "PUT", text: String(wert) },
      );

      this.gesendet.set(pfad, text);
    }
  }
  private async entferne(zugang: Zugang, pfad: string): Promise<void> {
    this.angelegt.delete(pfad);
    this.gesendet.delete(pfad);
    await frage(
      this.art,
      zugang,
      this.art === "iobroker" ? `/v1/object/${encodeURIComponent(pfad)}` : `/rest/items/${pfad}`,
      { method: "DELETE" },
    ).catch((e) => {
      if (!/HTTP 404/.test(e?.message)) throw e;
    });
  }

  // ---- Befehle von dort ----
  private async befehleHolen(zugang: Zugang, alle: Geraet[], frei: Befehl[]): Promise<void> {
    const ziele = alle
      .flatMap((g) =>
        flach({ ...g, werte: [] }, frei)
          .filter((f) => f.befehl)
          .map((f) => ({ p: this.pfad(g.id, f.id), f })),
      )
      .filter((x) => this.angelegt.has(x.p));

    if (!ziele.length) return;
    for (const punkt of await liesPunkte(
      zugang,
      ziele.map((x) => x.p),
    )) {
      const ts = Number(punkt?.ts) || 0;
      const vorher = this.gesehen.get(punkt?.id);
      this.gesehen.set(punkt?.id, ts);
      // Was beim Verbinden schon dort lag, ist alt und wird nicht nachgeholt.
      if (vorher === undefined || punkt?.ack !== false || ts === vorher || punkt.val == null) continue;
      const x = ziele.find((y) => y.p === punkt.id);
      if (x) this.fuehre(punkt.id, x.f, punkt.val);
    }
  }
  private fuehre(pfad: string, flaeche: Flach, eingabe: unknown): void {
    const wert = befehlswert(eingabe, flaeche.befehl!.knopf);
    if (wert == null || wert.length > 100) return;
    const suche = () => this.frei(zugang(this.art), baueGeraete(this.art)).find((b) => b.id === flaeche.befehl!.id);
    if (!suche()) return db.addLog(db.LOG_LEVELS.warn, this.art, `Befehl abgelehnt, nicht freigegeben: ${pfad}`);
    void fuehreAus(
      flaeche.befehl!.id,
      flaeche.befehl!.teil,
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
  private hoere(zugang: Zugang, aktiv: boolean): void {
    if (!aktiv) {
      this.strom?.abort();
      this.strom = null;
      return;
    }

    if (this.strom) return;
    const ende = new AbortController();
    this.strom = ende;
    void (async () => {
      try {
        const url = `${basis("openhab", zugang.adresse)}/rest/events?topics=openhab/items/*/command`;
        const antwort = await fetch(url, {
          headers: {
            Accept: "text/event-stream",
            ...(zugang.token ? { Authorization: `Bearer ${zugang.token}` } : {}),
          },
          signal: ende.signal,
        });
        if (!antwort.ok || !antwort.body) throw new Error(`HTTP ${antwort.status}`);
        let rest = "";
        const lesen = new TextDecoder();
        for await (const teil of antwort.body) {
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
    let pfad = "",
      wert: unknown;
    try {
      const e = JSON.parse(roh);
      pfad = /^openhab\/items\/(FLUX_\w+)\/command$/.exec(e.topic ?? "")?.[1] ?? "";
      wert = JSON.parse(e.payload ?? "{}").value;
    } catch {
      return;
    }

    if (!pfad) return;
    const zugangsdaten = zugang(this.art);
    const alle = baueGeraete(this.art);
    const frei = this.frei(zugangsdaten, alle);
    for (const g of alle) {
      for (const f of flach({ ...g, werte: [] }, frei)) {
        if (f.befehl && this.pfad(g.id, f.id) === pfad) return this.fuehre(pfad, f, wert);
      }
    }
  }

  // Alles dort löschen, etwa vor einem Umzug.
  async raeume(): Promise<{ ok: boolean; error?: string }> {
    const zugangsdaten = zugang(this.art);
    this.stoppe();
    try {
      for (const x of [...this.bekannt(), this.pfad("")].sort((a, b) => b.length - a.length))
        await this.entferne(zugangsdaten, x);
      db.setSettingRaw(`systemBekannt_${this.art}`, "[]");
      return { ok: true };
    } catch (e) {
      const u = this.erklaere(meldungVon(e));
      this.starte();
      return { ok: false, error: `${u.text} ${u.tun ?? ""}`.trim() };
    }
  }
  // Zustand für die Einstellungsseite.
  stand() {
    const zugangsdaten = zugang(this.art);
    const geraete = baueGeraete(this.art);
    return {
      an: zugangsdaten.senden,
      verbunden: this.verbunden,
      zuletzt: this.zuletzt,
      fehler: zugangsdaten.senden && !this.verbunden && this.fehler ? this.erklaere(this.fehler) : null,
      letzter: letzter[this.art] ?? null,
      geraete: geraete.map((x) => ({
        id: x.id,
        name: x.name,
        art: x.modell,
        raum: x.raum ?? null,
        da: x.da,
        an: !zugangsdaten.ohne.includes(x.id),
        zaehler: x.werte.filter((w) => w.zustand === "total_increasing").map((w) => w.name),
        werte: x.werte.length,
      })),
      bedienung: baueBefehle(new Set(geraete.map((x) => x.id)), this.art).map((b) => ({
        id: b.id,
        gruppe: b.gruppe,
        name: b.name,
        hinweis: b.hinweis?.replace(/Home Assistant/g, SYSTEMNAME[this.art]) ?? null,
        frei: zugangsdaten.bedienung.includes(b.id),
        gesendet: !zugangsdaten.ohne.includes(b.geraet),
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
