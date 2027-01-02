// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Saugroboter von Dreame und Mova über die Cloud des Herstellers. Nummern und Bedeutung der Werte stehen in
// protokoll.ts.
import type { SourceConfig } from "../quellen/sources.js";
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
    const geraet = (await this.cloud.geraete()).find((x) => x.did === this.did);
    if (!geraet) throw new Error("Der ausgewählte Roboter ist in diesem Konto nicht mehr vorhanden.");
    this.g = geraet;
    this.gAm = Date.now();
    return geraet;
  }
  async lies(): Promise<Lesung> {
    const geraet = await this.geraet();
    const namen = Object.keys(WERTE) as Wertname[];
    const ergebnisse = await this.cloud.lies(
      geraet,
      namen.map((n) => WERTE[n]),
    );
    const werte: Partial<Record<Wertname, number>> = {};
    for (const name of namen) {
      const [dienst, merkmal] = WERTE[name];
      const ergebnis = ergebnisse.find((x) => x.siid === dienst && x.piid === merkmal);
      if (ergebnis == null) continue;
      if (name === "automatik") {
        this.genial = /"k":"SmartHost","v":[1-9]/.test(String(ergebnis.value).replace(/\s/g, ""));
        continue;
      }
      const zahl = Number(ergebnis.value);
      if (Number.isFinite(zahl)) werte[name] = zahl;
    }

    if (werte.zustand == null && werte.akku == null) throw new NichtErreichbar("Der Roboter liefert keine Werte");
    this.werte = werte;
    const aufgabe = werte.aufgabe ?? 0;
    const fehler = fehlerText(werte.fehler);
    const lage = lageVon(werte);
    const oderNull = (x: number | undefined) => x ?? null;
    return {
      lage,
      text: lage === "pausiert" ? "Pausiert" : zustandText(werte.zustand),
      arbeitet: aufgabe > 0,
      faehrt: aufgabe > 0 && aufgabe !== 5 && aufgabe !== 27,
      stoerung: fehler && !fehler.hinweis ? fehler.text : null,
      hinweis: fehler?.hinweis ? fehler.text : null,
      akku: oderNull(werte.akku),
      laedt: werte.laden === 1,
      art: artVon(werte.modus, this.hebt()),
      m2: oderNull(werte.flaeche),
      minuten: oderNull(werte.minuten),
      saug: oderNull(werte.saugstufe),
      genial: this.genial,
      gesamt: { m2: oderNull(werte.gesamtM2), minuten: oderNull(werte.gesamtMin), fahrten: oderNull(werte.gesamtZahl) },
      verschleiss: Object.fromEntries(
        TEILE.filter((k) => werte[k] != null && werte[k]! >= 0).map((k) => [k, werte[k]]),
      ),
    };
  }
  // Abgeschlossene Fahrten aus der Cloud.
  async verlauf(seit: number): Promise<Fahrt[]> {
    return (await this.cloud.verlauf(await this.geraet(), seit, 100)).flatMap((eintrag) => {
      let felder: any[];
      try {
        felder = JSON.parse(eintrag.history ?? eintrag.value);
      } catch {
        return [];
      }

      if (!Array.isArray(felder)) return [];
      const wert = (p: number) => {
        const x = felder.find((y) => y?.piid === p);
        return x ? (x.value ?? x.val) : undefined;
      };
      const beginn = Number(wert(8));
      const quadratmeter = Number(wert(3)) || 0;
      const minuten = Number(wert(2)) || 0;
      const ende = wert(13);
      if (!(beginn > 1e9) || (!quadratmeter && !minuten)) return [];
      return [
        { start: new Date(beginn * 1000), m2: quadratmeter, minuten, fertig: ende == null ? null : Number(ende) === 1 },
      ];
    });
  }
  // Gespeicherte Karte holen: erst aus dem Kartenverzeichnis, sonst aus der laufenden Karte.
  async karte(): Promise<{ karte: RoboKarte; lauf?: Lauf }> {
    const geraet = await this.geraet();
    const ergebnisse = await this.cloud.lies(geraet, [KARTE.liste, KARTE.objekt]);
    const wert = (k: readonly [number, number]) =>
      String(ergebnisse.find((x) => x.siid === k[0] && x.piid === k[1])?.value ?? "");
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
        const v = liesListe((await this.cloud.datei(geraet, verz.split(",")[0])).toString("utf8"));
        for (const k of v.karten) {
          const text = k.text ?? (await this.cloud.datei(geraet, k.objekt!.split(",")[0])).toString("utf8");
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
    const lauf = liesLauf((await this.cloud.datei(geraet, datei)).toString("utf8"), key);
    if (!lauf.gespeichert) throw fehler ?? new Error("Der Roboter hat noch keine gespeicherte Karte");
    return { karte: liesKarte(lauf.gespeichert), lauf: { roboter: lauf.roboter, weg: lauf.weg } };
  }
  async lauf(): Promise<Lauf | null> {
    const geraet = await this.geraet();
    const aus = await this.cloud
      .tue(geraet, BEFEHLE.karteHolen, [
        { piid: 2, value: JSON.stringify({ req_type: 1, frame_type: "I", force_type: 1 }) },
      ])
      .catch(() => []);
    const wert = (p: number) => String(aus.find((x) => x.piid === p)?.value ?? "");
    let text = wert(1);
    let key: string | undefined;
    if (!text) {
      let objektname = wert(3);
      if (!objektname) {
        const e = await this.cloud.lies(geraet, [KARTE.objekt]);
        objektname = String(e[0]?.value ?? "");
      }
      try {
        const j = JSON.parse(objektname);
        if (Array.isArray(j)) objektname = String(j[0]);
      } catch {
        /* schon der Name */
      }

      if (!objektname) return null;
      const [datei, schluessel] = objektname.split(",");
      key = schluessel;
      text = (await this.cloud.datei(geraet, datei)).toString("utf8");
    }

    const lauf = liesLauf(text, key);
    return { roboter: lauf.roboter, weg: lauf.weg };
  }
  async fahre(abschnitte: number[], auswahl: Auswahl): Promise<void> {
    const geraet = await this.geraet();
    const werte = this.werte;
    // Trocknet oder wäscht die Station noch Wischpads, startet reines Saugen sonst nicht.
    if (auswahl.art === "saugen" && (werte.zustand === 8 || werte.zustand === 9)) {
      await this.cloud.tue(geraet, BEFEHLE.stopp);
      await pause(800);
    }
    // Zwei Automatiken des Herstellers würden die gewählte Art überstimmen: CleanGenius und die Einstellungen je Raum.
    if (this.genial) {
      await this.cloud.setze(geraet, [{ siid: 4, piid: 50, value: JSON.stringify({ k: "SmartHost", v: 0 }) }]);
    }
    const extra = await this.cloud
      .lies(geraet, [
        [4, 26],
        [28, 1],
      ])
      .catch(() => []);

    if (extra.some((x) => x.siid === 4 && Number(x.value) === 1)) {
      await this.cloud.setze(geraet, [{ siid: 4, piid: 26, value: 0 }]);
    }
    const modus = rohVon(auswahl.art, this.hebt(), werte.modus);
    if (modus !== werte.modus)
      await this.cloud.setze(geraet, [{ siid: WERTE.modus[0], piid: WERTE.modus[1], value: modus }]);
    if (auswahl.art !== "saugen" && extra.some((x) => x.siid === 28)) {
      await this.cloud.setze(geraet, [{ siid: 28, piid: 1, value: FEUCHTE[auswahl.wasser - 1] }]);
    }
    await this.cloud.tue(geraet, BEFEHLE.auftrag, [
      { piid: 1, value: 18 },
      {
        piid: 10,
        value: JSON.stringify({ selects: abschnitte.map((n) => [n, auswahl.mal, auswahl.saug, auswahl.wasser, 1]) }),
      },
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
