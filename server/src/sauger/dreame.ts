// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Saugroboter von Dreame und Mova über die Cloud des Herstellers. Nummern und Bedeutung der Werte stehen in
// protokoll.ts.
import type { SourceConfig } from "../sources.js";
import {
  NichtErreichbar,
  TEILE,
  type Antrieb,
  type Befehl,
  type Fahrt,
  type Koennen,
  type Lauf,
  type Lesung,
} from "./antrieb.js";
import type { Auswahl } from "./auftraege.js";
import { Cloud, type CloudGeraet, type Konto } from "./cloud.js";
import { liesKarte, liesLauf, liesListe, type RoboKarte, type Zonen } from "./karte.js";
import {
  BEFEHLE,
  FEUCHTE,
  KARTE,
  WERTE,
  artVon,
  fehlerText,
  hebtAn,
  lageVon,
  rohVon,
  zustandText,
  type Wertname,
} from "./protokoll.js";

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const gleich = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const konto = (s: SourceConfig): Konto => ({
  marke: s.saugerMarke === "dreame" ? "dreame" : "mova",
  region: /^[a-z]{2}$/.test(s.saugerRegion ?? "") ? s.saugerRegion! : "eu",
  nutzer: (s.saugerNutzer ?? "").trim(),
  passwort: s.saugerPasswort ?? "",
});

// Roboter desselben Kontos teilen sich eine Anmeldung. Geänderte Zugangsdaten ergeben eine neue.
const clouds = new Map<string, Cloud>();

function cloudZu(k: Konto): Cloud {
  const s = JSON.stringify(k);
  let c = clouds.get(s);
  if (!c) clouds.set(s, (c = new Cloud(k)));
  return c;
}

// Saugroboter eines Kontos auflisten, für die Auswahl beim Anlegen der Quelle.
export const listeGeraete = (s: SourceConfig): Promise<CloudGeraet[]> => cloudZu(konto(s)).geraete();
// Kennzeichen der Zugangsdaten und des gewählten Roboters.
export const dreameSchluessel = (s: SourceConfig): string => JSON.stringify([konto(s), s.saugerDid]);

export class Dreame implements Antrieb {
  readonly schluessel: string;
  readonly ruheMs = 55_000; // in Ruhe einmal je Minute, das schont die Cloud
  private cloud: Cloud;
  private did: string | undefined;
  private g: CloudGeraet | null = null;
  private gAm = 0;
  private werte: Partial<Record<Wertname, number>> = {};
  private genial = false;
  constructor(s: SourceConfig) {
    this.schluessel = dreameSchluessel(s);
    this.cloud = cloudZu(konto(s));
    this.did = s.saugerDid;
  }
  modell(): string {
    return this.g?.modell ?? "";
  }
  koennen(): Koennen {
    return {
      arten: ["saugen", "wischen", "beides", "nacheinander"],
      mal: 3,
      zonen: true,
      teppiche: true,
      app: "in der App des Herstellers",
    };
  }
  private hebt(): boolean {
    return hebtAn(this.modell(), this.werte);
  }
  private async geraet(): Promise<CloudGeraet> {
    if (this.g && Date.now() - this.gAm < 6 * 3600_000) return this.g;
    if (!this.did) {
      throw new Error("Es ist noch kein Roboter ausgewählt. Wähle ihn unter Quellen mit „Roboter suchen“.");
    }
    const g = (await this.cloud.geraete()).find((x) => x.did === this.did);
    if (!g) throw new Error("Der ausgewählte Roboter ist in diesem Konto nicht mehr vorhanden.");
    this.g = g;
    this.gAm = Date.now();
    return g;
  }
  async lies(): Promise<Lesung> {
    const g = await this.geraet();
    const namen = Object.keys(WERTE) as Wertname[];
    const l = await this.cloud.lies(
      g,
      namen.map((n) => WERTE[n]),
    );
    const w: Partial<Record<Wertname, number>> = {};
    for (const n of namen) {
      const [a, b] = WERTE[n];
      const e = l.find((x) => x.siid === a && x.piid === b);
      if (e == null) continue;
      if (n === "automatik") {
        this.genial = /"k":"SmartHost","v":[1-9]/.test(String(e.value).replace(/\s/g, ""));
        continue;
      }
      const z = Number(e.value);
      if (Number.isFinite(z)) w[n] = z;
    }

    if (w.zustand == null && w.akku == null) throw new NichtErreichbar("Der Roboter liefert keine Werte");
    this.werte = w;
    const a = w.aufgabe ?? 0;
    const f = fehlerText(w.fehler);
    const lage = lageVon(w);
    const n = (x: number | undefined) => x ?? null;
    return {
      lage,
      text: lage === "pausiert" ? "Pausiert" : zustandText(w.zustand),
      arbeitet: a > 0,
      faehrt: a > 0 && a !== 5 && a !== 27,
      stoerung: f && !f.hinweis ? f.text : null,
      hinweis: f?.hinweis ? f.text : null,
      akku: n(w.akku),
      laedt: w.laden === 1,
      art: artVon(w.modus, this.hebt()),
      m2: n(w.flaeche),
      minuten: n(w.minuten),
      saug: n(w.saugstufe),
      genial: this.genial,
      gesamt: { m2: n(w.gesamtM2), minuten: n(w.gesamtMin), fahrten: n(w.gesamtZahl) },
      verschleiss: Object.fromEntries(TEILE.filter((k) => w[k] != null && w[k]! >= 0).map((k) => [k, w[k]])),
    };
  }
  // Abgeschlossene Fahrten aus der Cloud.
  async verlauf(ab: number): Promise<Fahrt[]> {
    return (await this.cloud.verlauf(await this.geraet(), ab, 100)).flatMap((e) => {
      let f: any[];
      try {
        f = JSON.parse(e.history ?? e.value);
      } catch {
        return [];
      }

      if (!Array.isArray(f)) return [];
      const w = (p: number) => {
        const x = f.find((y) => y?.piid === p);
        return x ? (x.value ?? x.val) : undefined;
      };
      const t = Number(w(8));
      const m2 = Number(w(3)) || 0;
      const minuten = Number(w(2)) || 0;
      const ende = w(13);
      if (!(t > 1e9) || (!m2 && !minuten)) return [];
      return [{ start: new Date(t * 1000), m2, minuten, fertig: ende == null ? null : Number(ende) === 1 }];
    });
  }
  // Gespeicherte Karte holen: erst aus dem Kartenverzeichnis, sonst aus der laufenden Karte.
  async karte(): Promise<{ karte: RoboKarte; lauf?: Lauf }> {
    const g = await this.geraet();
    const l = await this.cloud.lies(g, [KARTE.liste, KARTE.objekt]);
    const wert = (k: readonly [number, number]) =>
      String(l.find((x) => x.siid === k[0] && x.piid === k[1])?.value ?? "");
    const name = (t: string) => {
      try {
        const j = JSON.parse(t);
        return String(Array.isArray(j) ? j[0] : (j.object_name ?? j.obj_name ?? ""));
      } catch {
        return t;
      }
    };

    const verz = name(wert(KARTE.liste));
    let fehler: unknown = null;
    if (verz) {
      try {
        const v = liesListe((await this.cloud.datei(g, verz.split(",")[0])).toString("utf8"));
        for (const k of v.karten) {
          const text = k.text ?? (await this.cloud.datei(g, k.objekt!.split(",")[0])).toString("utf8");
          const karte = liesKarte(text, k.name, k.objekt?.split(",")[1]);
          if (karte.id === v.aktiv || v.karten.length === 1) return { karte };
        }
      } catch (e) {
        fehler = e;
      }
    }

    const obj = name(wert(KARTE.objekt));
    if (!obj) throw fehler ?? new Error("Der Roboter hat noch keine gespeicherte Karte");
    const [datei, key] = obj.split(",");
    const lauf = liesLauf((await this.cloud.datei(g, datei)).toString("utf8"), key);
    if (!lauf.gespeichert) throw fehler ?? new Error("Der Roboter hat noch keine gespeicherte Karte");
    return { karte: liesKarte(lauf.gespeichert), lauf: { roboter: lauf.roboter, weg: lauf.weg } };
  }
  async lauf(): Promise<Lauf | null> {
    const g = await this.geraet();
    const aus = await this.cloud
      .tue(g, BEFEHLE.karteHolen, [{ piid: 2, value: JSON.stringify({ req_type: 1, frame_type: "I", force_type: 1 }) }])
      .catch(() => []);
    const w = (p: number) => String(aus.find((x) => x.piid === p)?.value ?? "");
    let text = w(1);
    let key: string | undefined;
    if (!text) {
      let o = w(3);
      if (!o) {
        const e = await this.cloud.lies(g, [KARTE.objekt]);
        o = String(e[0]?.value ?? "");
      }
      try {
        const j = JSON.parse(o);
        if (Array.isArray(j)) o = String(j[0]);
      } catch {
        /* schon der Name */
      }

      if (!o) return null;
      const [d, k] = o.split(",");
      key = k;
      text = (await this.cloud.datei(g, d)).toString("utf8");
    }

    const l = liesLauf(text, key);
    return { roboter: l.roboter, weg: l.weg };
  }
  async fahre(abschnitte: number[], a: Auswahl): Promise<void> {
    const g = await this.geraet();
    const w = this.werte;
    // Trocknet oder wäscht die Station noch Wischpads, startet reines Saugen sonst nicht.
    if (a.art === "saugen" && (w.zustand === 8 || w.zustand === 9)) {
      await this.cloud.tue(g, BEFEHLE.stopp);
      await pause(800);
    }
    // Zwei Automatiken des Herstellers würden die gewählte Art überstimmen: CleanGenius und die Einstellungen je Raum.
    if (this.genial) {
      await this.cloud.setze(g, [{ siid: 4, piid: 50, value: JSON.stringify({ k: "SmartHost", v: 0 }) }]);
    }
    const extra = await this.cloud
      .lies(g, [
        [4, 26],
        [28, 1],
      ])
      .catch(() => []);

    if (extra.some((x) => x.siid === 4 && Number(x.value) === 1)) {
      await this.cloud.setze(g, [{ siid: 4, piid: 26, value: 0 }]);
    }
    const modus = rohVon(a.art, this.hebt(), w.modus);
    if (modus !== w.modus) await this.cloud.setze(g, [{ siid: WERTE.modus[0], piid: WERTE.modus[1], value: modus }]);
    if (a.art !== "saugen" && extra.some((x) => x.siid === 28)) {
      await this.cloud.setze(g, [{ siid: 28, piid: 1, value: FEUCHTE[a.wasser - 1] }]);
    }
    await this.cloud.tue(g, BEFEHLE.auftrag, [
      { piid: 1, value: 18 },
      { piid: 10, value: JSON.stringify({ selects: abschnitte.map((n) => [n, a.mal, a.saug, a.wasser, 1]) }) },
    ]);
  }
  async befehl(b: Befehl): Promise<void> {
    await this.cloud.tue(await this.geraet(), BEFEHLE[b]);
  }
  async zonen(z: Zonen, alt: Zonen): Promise<void> {
    const g = await this.geraet();
    const sende = (d: unknown) => this.cloud.tue(g, BEFEHLE.karteAendern, [{ piid: 4, value: JSON.stringify(d) }]);
    if (!gleich([z.linien, z.sperr, z.keinWisch], [alt.linien, alt.sperr, alt.keinWisch])) {
      await sende({ vw: { line: z.linien, rect: z.sperr, mop: z.keinWisch } });
    }
    if (!gleich([z.teppiche, z.keinTeppich], [alt.teppiche, alt.keinTeppich])) {
      await sende({ cpt: { addcpt: z.teppiche.map((t) => t.slice(0, 6)), nocpt: z.keinTeppich } });
    }
  }
}
