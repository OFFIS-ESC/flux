// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Saugroboter mit Valetudo, der freien Software, die die Cloud des Herstellers ersetzt (valetudo.cloud). FLUX spricht
// im Heimnetz direkt mit dem Roboter, gleich welcher Marke er ist. Was er kann, nennt er selbst („Capabilities“),
// danach richtet sich FLUX.
//
// Valetudo zählt auf der Karte in Zentimetern, x nach rechts und y nach unten. FLUX rechnet in Millimetern mit y nach
// oben. Der Nullpunkt liegt hier in der Mitte der Karte.
import { erklaere } from "../betrieb/fehlertexte.js";
import type { SourceConfig } from "../quellen/sources.js";
import {
  NichtErreichbar,
  type Antrieb,
  type Befehl,
  type Koennen,
  type Lauf,
  type Lesung,
  type Teil,
} from "./antrieb.js";
import type { Auswahl } from "./auftraege.js";
import { umrisse, type Ecke, type RoboKarte, type Zonen } from "./karte.js";
import type { Art, Lage } from "./protokoll.js";

const MODUS: Record<Art, string> = {
  saugen: "vacuum",
  wischen: "mop",
  beides: "vacuum_and_mop",
  nacheinander: "vacuum_then_mop",
};

// Welche Voreinstellung des Roboters einer Stufe in FLUX am nächsten kommt, die beste zuerst.
const SAUG = [
  ["low", "min", "medium"],
  ["medium", "low", "high"],
  ["high", "turbo", "max", "medium"],
  ["max", "turbo", "high"],
];

const WASSER = [
  ["low", "min", "medium"],
  ["medium", "low", "high"],
  ["high", "max", "medium"],
];

const VERBRAUCH: Array<[Teil, string, string[]]> = [
  ["buerste", "brush", ["main", "all", "none"]],
  ["seitenbuerste", "brush", ["side_right", "side_left", "secondary"]],
  ["filter", "filter", ["main", "all", "none"]],
  ["mopp", "mop", ["main", "all", "none", "secondary"]],
  ["sensor", "cleaning", ["sensor", "all"]],
];

const RUHE: Record<string, [Lage, string]> = {
  docked: ["bereit", "Geladen"],
  idle: ["bereit", "Bereit"],
  returning: ["rueckweg", "Fährt zur Station"],
  cleaning: ["reinigt", "Reinigt"],
  paused: ["pausiert", "Pausiert"],
  manual_control: ["reinigt", "Wird von Hand gesteuert"],
  moving: ["reinigt", "Fährt"],
};

const STATION: Record<string, string> = {
  emptying: "Saugt den Staubbehälter ab",
  cleaning: "Wäscht die Wischpads",
  drying: "Trocknet die Wischpads",
};

const LAENGER = 600_000;

// Adresse, wie ein Mensch sie eingibt. Leer, wenn sie ungültig ist.
export function valetudoBasis(a: string | undefined): string {
  const t = (a ?? "").trim();
  if (!t) return "";
  try {
    const u = new URL(/^\w+:\/\//.test(t) ? t : `http://${t}`);
    return /^https?:$/.test(u.protocol) && u.hostname ? `${u.protocol}//${u.host}` : "";
  } catch {
    return "";
  }
}

// Kennzeichen der Zugangsdaten.
export const valetudoSchluessel = (s: SourceConfig): string =>
  JSON.stringify(["valetudo", valetudoBasis(s.valetudoHost), s.valetudoNutzer ?? "", s.valetudoPasswort ?? ""]);

interface Kann {
  alle: Set<string>;
  modell: string;
  saug: string[];
  wasser: string[];
  modus: string[];
  mal: number;
  verbrauch: Array<{ teil: Teil; type: string; sub: string; unit: string; max: number | null }>;
}

const mitte = (size: any): [number, number] => [(Number(size?.x) || 0) / 2, (Number(size?.y) || 0) / 2];

const nachMm = (m: [number, number], x: number, y: number): Ecke => [
  Math.round((x - m[0]) * 10),
  Math.round((m[1] - y) * 10),
];

const nachCm = (m: [number, number], [x, y]: readonly number[]): { x: number; y: number } => ({
  x: Math.round(x / 10 + m[0]),
  y: Math.round(m[1] - y / 10),
});

const paare = (l: unknown): Array<[number, number]> => {
  const o: Array<[number, number]> = [];
  if (Array.isArray(l)) for (let i = 0; i + 1 < l.length; i += 2) o.push([Number(l[i]), Number(l[i + 1])]);
  return o;
};

// Viereck aus vier Ecken als Rechteck mit Drehung, so wie FLUX Zonen führt.
export function rechteckAus(ecken: Ecke[]): number[] {
  const mitte = [(ecken[0][0] + ecken[2][0]) / 2, (ecken[0][1] + ecken[2][1]) / 2];
  const breite = Math.hypot(ecken[1][0] - ecken[0][0], ecken[1][1] - ecken[0][1]);
  const hoehe = Math.hypot(ecken[2][0] - ecken[1][0], ecken[2][1] - ecken[1][1]);
  let winkel = (Math.atan2(ecken[1][1] - ecken[0][1], ecken[1][0] - ecken[0][0]) * 180) / Math.PI;
  winkel = ((winkel % 180) + 180) % 180;
  const quer = Math.abs(winkel - 90) < 0.5;
  const gerade = quer || winkel < 0.5 || winkel > 179.5;
  const [x, y] = quer ? [hoehe, breite] : [breite, hoehe];
  const rechteck = [mitte[0] - x / 2, mitte[1] - y / 2, mitte[0] + x / 2, mitte[1] + y / 2].map(Math.round);
  return gerade ? rechteck : [...rechteck, Math.round(winkel * 10) / 10];
}

// Und zurück: die vier Ecken, um die Mitte gedreht.
export function eckenVon([x0, y0, x1, y1, grad = 0]: number[]): Ecke[] {
  const mitte = [(x0 + x1) / 2, (y0 + y1) / 2];
  const winkel = (grad * Math.PI) / 180;
  const kosinus = Math.cos(winkel);
  const sinus = Math.sin(winkel);
  return (
    [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ] as Ecke[]
  ).map(([x, y]) => [
    mitte[0] + (x - mitte[0]) * kosinus - (y - mitte[1]) * sinus,
    mitte[1] + (x - mitte[0]) * sinus + (y - mitte[1]) * kosinus,
  ]);
}

// Karte von Valetudo in die Form von FLUX bringen. `merk`: zuletzt bekannte Nummer der Karte, falls sie gerade fehlt.
export function liesValetudoKarte(daten: any, merk?: number): RoboKarte & { mitte: [number, number] } {
  const rasterweite = Number(daten?.pixelSize) || 5;
  const kartenmitte = mitte(daten?.size);
  const schichten = (Array.isArray(daten?.layers) ? daten.layers : []).filter((l: any) => l?.type === "segment");
  const teile: Array<{ id: number; name: string; p: number[] }> = [];
  for (const l of schichten) {
    const id = Number(l.metaData?.segmentId);
    const p = Array.isArray(l.compressedPixels) ? l.compressedPixels : [];
    if (Number.isInteger(id) && id > 0 && id < 256 && p.length) {
      teile.push({ id, name: String(l.metaData?.name ?? "").trim(), p });
    }
  }

  if (!teile.length) {
    throw new Error(
      "Die Karte ist noch nicht in Räume aufgeteilt. Lass den Roboter einmal das ganze Geschoss erkunden und teile die Karte danach in Valetudo in Räume auf",
    );
  }

  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const t of teile) {
    for (let i = 0; i + 2 < t.p.length; i += 3) {
      x0 = Math.min(x0, t.p[i]);
      x1 = Math.max(x1, t.p[i] + t.p[i + 2] - 1);
      y0 = Math.min(y0, t.p[i + 1]);
      y1 = Math.max(y1, t.p[i + 1]);
    }
  }

  const breite = x1 - x0 + 1;
  const hoehe = y1 - y0 + 1;
  if (!(breite > 0 && hoehe > 0 && breite * hoehe < 16e6)) throw new Error("Die Karte ist unvollständig");
  const zellen = new Uint8Array(breite * hoehe);
  const raster = rasterweite * 10;
  const [links, unten] = nachMm(kartenmitte, x0 * rasterweite, (y1 + 1) * rasterweite);
  const zahl = new Map<number, number>();
  for (const t of teile) {
    for (let i = 0; i + 2 < t.p.length; i += 3) {
      zellen.fill(
        t.id,
        (y1 - t.p[i + 1]) * breite + t.p[i] - x0,
        (y1 - t.p[i + 1]) * breite + t.p[i] - x0 + t.p[i + 2],
      );
      zahl.set(t.id, (zahl.get(t.id) ?? 0) + t.p[i + 2]);
    }
  }

  const dinge = (typ: string) =>
    (Array.isArray(daten.entities) ? daten.entities : [])
      .filter((e: any) => e?.type === typ)
      .map((e: any) => ({ e, p: paare(e.points).map(([x, y]) => nachMm(kartenmitte, x, y)) }));
  const flaechen = (typ: string) =>
    dinge(typ)
      .filter((d: any) => d.p.length === 4)
      .map((d: any) => rechteckAus(d.p));
  const ort = (typ: string): [number, number, number] | null => {
    const d = dinge(typ)[0];
    return d?.p[0] ? [d.p[0][0], d.p[0][1], (450 - (Number(d.e.metaData?.angle) || 0)) % 360] : null;
  };
  const kartennummer = daten.metaData?.vendorMapId;
  const ids = new Map(teile.map((t) => [t.id, t]));
  return {
    id: Number.isInteger(kartennummer) ? kartennummer : (merk ?? 1),
    name: "",
    raster,
    links,
    unten,
    b: breite,
    h: hoehe,
    zellen,
    mitte: kartenmitte,
    abschnitte: [...ids.values()]
      .sort((a, c) => a.id - c.id)
      .map((t) => ({
        id: t.id,
        name: t.name || `Raum ${t.id}`,
        m2: Math.round((zahl.get(t.id)! * raster ** 2) / 1e5) / 10,
        umrisse: umrisse((x, y) => zellen[y * breite + x] === t.id, breite, hoehe).map((r) =>
          r.map(([x, y]): Ecke => [links + x * raster, unten + y * raster]),
        ),
      })),
    zonen: {
      linien: dinge("virtual_wall")
        .filter((d: any) => d.p.length === 2)
        .map((d: any) => d.p.flat()),
      sperr: flaechen("no_go_area"),
      keinWisch: flaechen("no_mop_area"),
      teppiche: [],
      keinTeppich: [],
    },
    erkannt: dinge("carpet")
      .map((d: any) => d.p)
      .filter((p: Ecke[]) => p.length > 2),
    station: ort("charger_location"),
    roboter: ort("robot_position"),
    weg: dinge("path")
      .map((d: any) => d.p)
      .filter((p: Ecke[]) => p.length > 1),
  };
}

export class Valetudo implements Antrieb {
  readonly schluessel: string;
  readonly ruheMs = 10_000;
  private url: string;
  private kopf: Record<string, string>;
  private kann: Kann | null = null;
  private kannAm = 0;
  private seltenAm = 0;
  private gesamt: Lesung["gesamt"] = { m2: null, minuten: null, fahrten: null };
  private verschleiss: Lesung["verschleiss"] = {};
  private mitte: [number, number] = [0, 0];
  private nummer: number | undefined;
  private arbeitete = false;
  constructor(quelle: SourceConfig) {
    this.schluessel = valetudoSchluessel(quelle);
    this.url = valetudoBasis(quelle.valetudoHost);
    this.kopf = {
      Accept: "application/json",
      ...(quelle.valetudoNutzer
        ? {
            Authorization: `Basic ${Buffer.from(`${quelle.valetudoNutzer}:${quelle.valetudoPasswort ?? ""}`).toString("base64")}`,
          }
        : {}),
    };
  }
  private async frage(pfad: string, put?: unknown): Promise<any> {
    if (!this.url) throw new Error("Die Adresse des Roboters fehlt oder ist ungültig. Beispiel: 192.168.1.60");
    let antwort: Response;
    try {
      antwort = await fetch(`${this.url}/api/v2/robot${pfad}`, {
        method: put === undefined ? "GET" : "PUT",
        headers: { ...this.kopf, ...(put === undefined ? {} : { "Content-Type": "application/json" }) },
        body: put === undefined ? undefined : JSON.stringify(put),
        signal: AbortSignal.timeout(put === undefined ? 8000 : 15_000),
      });
    } catch (e: any) {
      const c = e?.cause;
      const u = erklaere(e?.name === "TimeoutError" ? "timeout" : c?.message || e?.message, { url: this.url });
      throw new NichtErreichbar(u.text);
    }

    const text = await antwort.text();
    let daten: unknown = null;
    try {
      daten = text ? JSON.parse(text) : null;
    } catch {
      /* „OK“ */
    }

    if (antwort.status === 401) {
      throw new Error("Valetudo verlangt eine Anmeldung. Trage Benutzer und Passwort aus Valetudo ein.");
    }
    if (!antwort.ok)
      throw new Error(
        `Der Roboter meldet: ${typeof daten === "string" ? daten.slice(0, 160) : `Fehler ${antwort.status}`}`,
      );
    if (put === undefined && daten == null) throw new Error("Unter dieser Adresse antwortet kein Valetudo.");
    return daten;
  }
  // Was der Roboter kann. Das ändert sich nur mit einem Update von Valetudo.
  private async faehigkeiten(): Promise<Kann> {
    if (this.kann && Date.now() - this.kannAm < 6 * 3600_000) return this.kann;
    const [roboter, faehigkeiten] = await Promise.all([this.frage(""), this.frage("/capabilities")]);
    if (!Array.isArray(faehigkeiten)) throw new Error("Unter dieser Adresse antwortet kein Valetudo.");
    const alle = new Set<string>(faehigkeiten);
    const wenn = async (n: string, p: string): Promise<any> =>
      alle.has(n) ? this.frage(`/capabilities/${n}/${p}`).catch(() => null) : null;
    const liste = (x: unknown) => (Array.isArray(x) ? x.map(String) : []);
    const [saug, wasser, modus, seg, verb] = await Promise.all([
      wenn("FanSpeedControlCapability", "presets"),
      wenn("WaterUsageControlCapability", "presets"),
      wenn("OperationModeControlCapability", "presets"),
      wenn("MapSegmentationCapability", "properties"),
      wenn("ConsumableMonitoringCapability", "properties"),
    ]);

    const material: any[] = Array.isArray(verb?.availableConsumables) ? verb.availableConsumables : [];
    this.kann = {
      alle,
      modell: [roboter?.manufacturer, roboter?.modelName].filter(Boolean).join(" "),
      saug: liste(saug),
      wasser: liste(wasser),
      modus: liste(modus),
      mal: Math.max(1, Math.min(3, Number(seg?.iterationCount?.max) || 1)),
      verbrauch: VERBRAUCH.flatMap(([teil, type, subs]) => {
        const x = subs.map((s) => material.find((d) => d.type === type && (d.subType ?? "none") === s)).find(Boolean);
        return x
          ? [{ teil, type, sub: x.subType ?? "none", unit: String(x.unit), max: Number(x.maxValue) || null }]
          : [];
      }),
    };

    this.kannAm = Date.now();
    return this.kann;
  }
  modell(): string {
    return this.kann?.modell ?? "";
  }
  koennen(): Koennen {
    const koennen = this.kann;
    const arten = koennen?.modus.length
      ? (Object.keys(MODUS) as Art[]).filter((a) => koennen.modus.includes(MODUS[a]))
      : koennen?.wasser.length
        ? (["saugen", "beides"] as Art[])
        : (["saugen"] as Art[]);

    return {
      arten,
      mal: koennen?.mal ?? 1,
      zonen: !koennen || koennen.alle.has("CombinedVirtualRestrictionsCapability"),
      teppiche: false,
      app: "in Valetudo",
    };
  }
  async lies(): Promise<Lesung> {
    const koennen = await this.faehigkeiten();
    const merkmale = await this.frage("/state/attributes");
    if (!Array.isArray(merkmale)) throw new Error("Unter dieser Adresse antwortet kein Valetudo.");
    const von = (c: string, f: (x: any) => boolean = () => true) => merkmale.find((x: any) => x?.__class === c && f(x));
    const status = von("StatusStateAttribute");
    const batterie = von("BatteryStateAttribute");
    const dock = String(von("DockStatusStateAttribute")?.value ?? "");
    const wahl = (t: string) => String(von("PresetSelectionStateAttribute", (x) => x.type === t)?.value ?? "");
    if (!status && !batterie) {
      throw new NichtErreichbar(
        "Valetudo hat noch keine Verbindung zur Steuerung des Roboters. Das dauert nach dem Einschalten etwas.",
      );
    }

    const wert = String(status?.value ?? "idle");
    const offen = status?.flag === "resumable";
    const laedt = batterie?.flag === "charging";
    const akku = Number.isFinite(Number(batterie?.level)) ? Number(batterie.level) : null;
    // Mitten in der Arbeit lädt der Roboter nach oder wäscht seine Wischpads. Der Auftrag läuft danach von allein
    // weiter.
    const zwischendurch =
      offen && (wert === "returning" || (wert === "docked" && (dock === "cleaning" || (laedt && (akku ?? 100) < 85))));
    const arbeitet = ["cleaning", "paused", "moving", "manual_control"].includes(wert) || zwischendurch;
    let [lage, text]: [Lage, string] = wert === "error" ? ["fehler", "Fehler"] : (RUHE[wert] ?? ["bereit", "Bereit"]);
    if (STATION[dock] && (wert === "docked" || wert === "idle")) {
      [lage, text] = ["station", STATION[dock]];
    } else if (wert === "docked" && batterie?.flag !== "charged" && (akku ?? 100) < 100) {
      text = "Lädt";
    }

    if (zwischendurch) {
      [lage, text] = [
        "reinigt",
        wert === "returning"
          ? "Fährt zwischendurch zur Station"
          : dock === "cleaning"
            ? "Wäscht die Wischpads"
            : "Lädt nach, danach geht es weiter",
      ];
    }

    let quadratmeter: number | null = null,
      minuten: number | null = null;

    if (koennen.alle.has("CurrentStatisticsCapability") && (arbeitet || this.arbeitete)) {
      const statistik = await this.frage("/capabilities/CurrentStatisticsCapability").catch(() => null);
      const wert = (t: string) => {
        const v = Array.isArray(statistik) ? Number(statistik.find((y: any) => y.type === t)?.value) : NaN;
        return Number.isFinite(v) ? v : null;
      };
      const flaeche = wert("area");
      const dauer = wert("time");
      quadratmeter = flaeche == null ? null : Math.round(flaeche / 1000) / 10;
      minuten = dauer == null ? null : Math.round(dauer / 60);
    }

    this.arbeitete = arbeitet;
    if (Date.now() - this.seltenAm > LAENGER) {
      this.seltenAm = Date.now();
      await this.seltenes(koennen).catch(() => {
        /* fehlt dann nur in der Statistik */
      });
    }

    const modus = wahl("operation_mode");
    const mopp = merkmale.some(
      (x: any) => x?.__class === "AttachmentStateAttribute" && x.type === "mop" && x.attached === true,
    );
    const fan = wahl("fan_speed");
    const meldung = wert === "error" ? String(status?.error?.message ?? "").trim() : "";
    return {
      lage,
      text,
      arbeitet,
      faehrt: arbeitet,
      stoerung:
        wert === "error" ? (meldung ? `Der Roboter meldet: ${meldung}` : "Der Roboter meldet einen Fehler.") : null,
      hinweis: null,
      akku,
      laedt,
      art:
        (Object.keys(MODUS) as Art[]).find((a) => MODUS[a] === modus) ??
        (koennen.modus.length ? null : mopp && koennen.wasser.length ? "beides" : "saugen"),
      m2: quadratmeter,
      minuten,
      saug: fan
        ? Math.max(0, ["low", "medium", "high", "max"].indexOf(fan === "min" ? "low" : fan === "turbo" ? "max" : fan))
        : null,
      genial: false,
      gesamt: this.gesamt,
      verschleiss: this.verschleiss,
    };
  }
  private async seltenes(koennen: Kann): Promise<void> {
    if (koennen.alle.has("TotalStatisticsCapability")) {
      const statistik = await this.frage("/capabilities/TotalStatisticsCapability");
      const wert = (t: string) => {
        const v = Array.isArray(statistik) ? statistik.find((y: any) => y.type === t)?.value : undefined;
        return v == null ? null : Number(v);
      };
      const flaeche = wert("area");
      const dauer = wert("time");
      this.gesamt = {
        m2: flaeche == null ? null : Math.round(flaeche / 10_000),
        minuten: dauer == null ? null : Math.round(dauer / 60),
        fahrten: wert("count"),
      };
    }

    if (koennen.verbrauch.length) {
      const material = await this.frage("/capabilities/ConsumableMonitoringCapability");
      this.verschleiss = Object.fromEntries(
        koennen.verbrauch.flatMap((v) => {
          const r = (Array.isArray(material) ? material : []).find(
            (y: any) => y.type === v.type && (y.subType ?? "none") === v.sub,
          )?.remaining;
          const n = Number(r?.value);
          const p = (r?.unit ?? v.unit) === "percent" ? n : v.max ? (n / v.max) * 100 : NaN;
          return Number.isFinite(p) ? [[v.teil, Math.round(Math.max(0, Math.min(100, p)))]] : [];
        }),
      );
    }
  }
  async karte(): Promise<{ karte: RoboKarte; lauf?: Lauf }> {
    const { mitte: m, ...karte } = liesValetudoKarte(await this.frage("/state/map"), this.nummer);
    this.mitte = m;
    this.nummer = karte.id;
    return { karte, lauf: { roboter: karte.roboter, weg: karte.weg } };
  }
  async lauf(): Promise<Lauf | null> {
    return (await this.karte()).lauf!;
  }
  private async waehle(c: string, da: string[], wunsch: string[]): Promise<void> {
    const n = wunsch.find((x) => da.includes(x));
    if (n) await this.frage(`/capabilities/${c}/preset`, { name: n });
  }
  async fahre(abschnitte: number[], auswahl: Auswahl): Promise<void> {
    const koennen = await this.faehigkeiten();
    if (!koennen.alle.has("MapSegmentationCapability")) {
      throw new Error("Dieser Roboter kann keine einzelnen Räume reinigen.");
    }
    await this.waehle("OperationModeControlCapability", koennen.modus, [MODUS[auswahl.art]]);
    if (auswahl.art !== "wischen") await this.waehle("FanSpeedControlCapability", koennen.saug, SAUG[auswahl.saug]);
    if (auswahl.art !== "saugen")
      await this.waehle("WaterUsageControlCapability", koennen.wasser, WASSER[auswahl.wasser - 1]);
    await this.frage("/capabilities/MapSegmentationCapability", {
      action: "start_segment_action",
      segment_ids: abschnitte.map(String),
      iterations: Math.min(auswahl.mal, koennen.mal),
    });
  }
  async befehl(befehl: Befehl): Promise<void> {
    const koennen = await this.faehigkeiten();
    const tue = (c: string, action: string, was: string) => {
      if (!koennen.alle.has(c)) throw new Error(`Dieser Roboter kann ${was} nicht.`);
      return this.frage(`/capabilities/${c}`, { action });
    };

    switch (befehl) {
      case "start":
        return void (await tue("BasicControlCapability", "start", "das"));
      case "pause":
        return void (await tue("BasicControlCapability", "pause", "das"));
      case "stopp":
        return void (await tue("BasicControlCapability", "stop", "das"));
      // Erst anhalten, sonst setzen manche Roboter den Auftrag nach dem Laden fort.
      case "basis":
        if (this.arbeitete) {
          await tue("BasicControlCapability", "stop", "das");
          await new Promise((r) => setTimeout(r, 1000));
        }
        return void (await tue("BasicControlCapability", "home", "das"));
      case "orten":
        return void (await tue("LocateCapability", "locate", "sich"));
      case "absaugen":
        return void (await tue("AutoEmptyDockManualTriggerCapability", "trigger", "den Staubbehälter absaugen"));
      case "waschen":
        return void (await tue("MopDockCleanManualTriggerCapability", "start", "die Wischpads waschen"));
      case "quittieren":
        throw new Error("Das geht nur am Roboter oder in Valetudo.");
      default: {
        const v = koennen.verbrauch.find((x) => x.teil === befehl);
        if (!v) throw new Error("Diesen Zähler führt der Roboter nicht.");
        await this.frage(
          `/capabilities/ConsumableMonitoringCapability/${v.type}${v.sub === "none" ? "" : `/${v.sub}`}`,
          { action: "reset" },
        );
        this.seltenAm = 0;
      }
    }
  }
  async zonen(zonen: Zonen): Promise<void> {
    if (!(await this.faehigkeiten()).alle.has("CombinedVirtualRestrictionsCapability")) {
      throw new Error("Dieser Roboter kennt keine Sperrzonen.");
    }
    const inZentimeter = (q: readonly number[]) => nachCm(this.mitte, q);
    const flaeche = (type: string) => (r: number[]) => {
      const [pA, pB, pC, pD] = eckenVon(r).map(inZentimeter);
      return { type, points: { pA, pB, pC, pD } };
    };
    await this.frage("/capabilities/CombinedVirtualRestrictionsCapability", {
      virtualWalls: zonen.linien.map((l) => ({
        points: { pA: inZentimeter(l.slice(0, 2)), pB: inZentimeter(l.slice(2, 4)) },
      })),
      restrictedZones: [...zonen.sperr.map(flaeche("regular")), ...zonen.keinWisch.map(flaeche("mop"))],
    });
  }
}
