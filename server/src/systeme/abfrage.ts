// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Hält die Werte von ioBroker oder openHAB aktuell: einmal alles lesen, danach alle paar Sekunden
// nachfragen. Was die beiden unterscheidet, steht in iobroker.ts und openhab.ts.

import { DEMO } from "../config.js";
import { erklaere } from "../fehlertexte.js";
import { behoben, mitTechnik, stoerung } from "../stoerungen.js";
import { SYSTEMNAME } from "./ausdruck.js";
import {
  domaene,
  fehlt,
  HEIKEL,
  meldeAn,
  normiert,
  SCHALTBAR,
  wortlaut,
  type HaEntitaet,
  type Zustand,
} from "./zugriff.js";
import { zugang, type RestSystem, type Zugang } from "./zugang.js";

// Was sich an einem Wert selten ändert: Name, Art, Einheit, Gerät und Raum.
export interface Stamm {
  id: string;
  name: string;
  domaene: string;
  klasse: string | null;
  einheit: string;
  geraet: string | null;
  geraetId: string | null;
  raum: string | null;
  zaehler: boolean;
  nebensache: boolean;
  plattform?: string;
  roh: any;
}

const TAKT = 5000,
  STAMM_MS = 3600_000;

export const HEUTE = /today|heute|daily|tag\b|day|week|woche|month|monat|year|jahr|yesterday|gestern|last/i;

// Messgröße nach Einheit und Namen, in den Worten von Home Assistant. Nur Grundlage für Vorschläge, die der Nutzer
// bestätigt.
export function klasseVon(einheit: string, text: string): string | null {
  const e = normiert(0, einheit).einheit;
  if (e === "W") return "power";
  if (e === "kWh") return "energy";
  if (e === "°C") return "temperature";
  if (e === "V") return "voltage";
  if (e === "A") return "current";
  if (e === "bar") return "pressure";
  if (e === "m³") return /gas/i.test(text) ? "gas" : /wasser|water/i.test(text) ? "water" : null;
  if (e === "%") {
    return /humid|feucht/i.test(text)
      ? "humidity"
      : /\bsoc\b|ladestand|state.?of.?charge|batter|akku/i.test(text)
        ? "battery"
        : null;
  }

  return null;
}

export abstract class Abfrage {
  stamm = new Map<string, Stamm>();
  zustaende = new Map<string, Zustand>();
  version = "";
  fehler: string | null = null;
  bereit = false;
  private nr = 0;
  private timer: NodeJS.Timeout | null = null;
  private stammAm = 0;
  private fehlschlaege = 0;
  private pause = TAKT;
  protected z: Zugang;
  constructor(readonly art: RestSystem) {
    this.z = zugang(art);
    meldeAn(art, {
      an: () => zugang(art).lesen,
      bereit: () => this.bereit,
      zustand: (id) => this.nimm(id),
      eigen: (id) => this.eigen(id),
      entitaeten: () => this.entitaeten(),
      befehl: (id, d, s, w) => this.schalte(id, d, s, w),
    });
  }
  protected abstract hole(): Promise<void>; // alles lesen: Stammdaten und Werte
  protected abstract frische(): Promise<void>; // nur Werte nachlesen
  protected abstract sendeBefehl(s: Stamm, service: string, w: Record<string, any>): Promise<void>;
  abstract eigen(id: string): boolean;
  protected nimm(id: string): Zustand | undefined {
    return this.zustaende.get(id);
  }

  // Neuer Wert. `am` ist die eigene Uhr beim ersten Bemerken einer Meldung, damit eine falsch gehende Uhr drüben nichts
  // ausmacht.
  protected setze(id: string, state: string, attributes: Record<string, any>, ts?: number): void {
    const alt = this.zustaende.get(id);
    const neu = !!alt && (ts != null ? Date.parse(alt.last_updated) !== ts : alt.state !== state);
    const s = this.stamm.get(id);
    this.zustaende.set(id, {
      entity_id: id,
      state,
      domaene: s?.domaene,
      attributes: {
        friendly_name: s?.name ?? id,
        device_class: s?.klasse ?? undefined,
        unit_of_measurement: s?.einheit || undefined,
        state_class: s?.zaehler ? "total_increasing" : undefined,
        ...attributes,
      },
      last_updated: new Date(ts ?? (neu || !alt ? Date.now() : Date.parse(alt.last_updated))).toISOString(),
      am: neu ? Date.now() : alt?.am,
    });
  }
  // Ein Schloss oder Tor darf FLUX nicht schalten, auch wenn es dort als einfacher Schalter geführt wird.
  protected sicher(s: Stamm): Stamm {
    return (SCHALTBAR.has(s.domaene) || s.domaene === "cover") && HEIKEL.test(`${wortlaut(s)} ${s.geraet ?? ""}`)
      ? { ...s, domaene: "lock" }
      : s;
  }

  async starte(): Promise<void> {
    this.stoppe();
    this.z = zugang(this.art);
    this.pause = TAKT;
    this.fehlschlaege = 0;
    this.fehler = null;
    const nr = this.nr;
    if (!this.z.lesen || !this.z.adresse || DEMO) return void behoben(`system_${this.art}`);
    await this.runde(nr);
  }
  stoppe(): void {
    this.nr++;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.bereit = false;
    this.stamm.clear();
    this.zustaende.clear();
    this.stammAm = 0;
  }
  private async runde(nr: number): Promise<void> {
    try {
      if (!this.bereit || Date.now() - this.stammAm > STAMM_MS) {
        await this.hole();
        if (nr !== this.nr) return;
        this.stammAm = Date.now();
      } else {
        await this.frische();
      }

      if (nr !== this.nr) return;
      this.bereit = true;
      this.fehler = null;
      this.fehlschlaege = 0;
      this.pause = TAKT;
      behoben(`system_${this.art}`);
    } catch (e: any) {
      if (nr !== this.nr) return;
      this.fehler = e?.message ?? String(e);
      this.fehlschlaege++;
      // Ein einzelner Aussetzer ist noch kein Ausfall. Danach lieber kein Wert als ein alter.
      if (this.fehlschlaege >= 3 || !this.bereit) {
        this.bereit = false;
        this.pause = /HTTP 40[13]/.test(this.fehler!) ? 600_000 : Math.min(60_000, this.pause * 1.7);
        this.melde();
      }
    }

    this.timer = setTimeout(() => void this.runde(nr), this.pause);
  }
  private melde(): void {
    const u = erklaere(this.fehler);
    const n = SYSTEMNAME[this.art];
    stoerung(
      `system_${this.art}`,
      {
        stufe: "warnung",
        titel: `FLUX erreicht ${n} nicht`,
        folge: "Quellen von dort liefern keine Werte, und ihre Schalter lassen sich nicht bedienen.",
        tun: u.tun ?? `Prüfe, ob ${n} läuft.`,
        detail: mitTechnik(u),
        seite: "quellen",
      },
      { nachMin: 3 },
    );
  }
  // Verbindung mit diesen Angaben versuchen, ohne sie zu speichern. Wirft, wenn es nicht klappt.
  abstract pruefe(z: Zugang): Promise<void>;

  async entitaeten(): Promise<HaEntitaet[]> {
    if (Date.now() - this.stammAm > 60_000) {
      const nr = this.nr;
      await this.hole()
        .then(() => {
          if (nr === this.nr) this.stammAm = Date.now();
        })
        .catch(() => {
          /* dann gilt der letzte Stand */
        });
    }

    return [...this.stamm.values()]
      .filter((s) => s.domaene !== "lock" && !this.eigen(s.id))
      .map((s) => {
        const z = this.zustaende.get(s.id);
        const n = z ? Number(z.state) : NaN;
        const w = z && z.state !== "" && Number.isFinite(n) ? normiert(n, s.einheit) : null;
        return {
          id: s.id,
          name: s.name,
          geraet: s.geraet,
          geraetId: s.geraetId,
          raum: s.raum,
          wert: w ? String(Number(w.wert.toFixed(3))) : (z?.state ?? "unknown"),
          einheit: w?.einheit ?? normiert(0, s.einheit).einheit,
          klasse: s.klasse,
          zaehler: s.zaehler,
          schaltbar: SCHALTBAR.has(s.domaene),
          nebensache: s.nebensache,
          plattform: s.plattform,
          domaene: s.domaene,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, "de"));
  }
  private async schalte(id: string, _domain: string, service: string, w: Record<string, any>): Promise<void> {
    const s = this.stamm.get(id);
    if (!s || fehlt(this.zustaende.get(id)) || !["switch", "light", "cover"].includes(domaene(s))) {
      throw new Error(`${id} lässt sich nicht schalten`);
    }
    await this.sendeBefehl(s, service, w);
    setTimeout(() => {
      if (this.bereit) {
        void this.frische().catch(() => {
          /* die nächste Runde liest wieder */
        });
      }
    }, 800).unref();
  }
  // Zustand für die Einstellungsseite.
  stand() {
    const u = this.z.lesen && !this.bereit && this.fehler ? erklaere(this.fehler) : null;
    return {
      an: zugang(this.art).lesen,
      verbunden: this.bereit,
      version: this.version || null,
      entitaeten: this.stamm.size,
      fehler: u,
    };
  }
}
