// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Saugroboter abfragen und steuern: Zustand, Karte, Start einer Reinigung, Warteschlange, Wochenplan und Aufzeichnung
// der Fahrten.
import * as db from "../db.js";
import { sendNtfy } from "../nutzer/notify.js";
import type { SourceConfig } from "../quellen/sources.js";
import { urlaubMelder } from "../regeln/urlaubMelder.js";
import { aendereConfig, faellig, hausRaeume, iso, ladeConfig, type Auswahl, type Zuordnung } from "./auftraege.js";
import { NichtErreichbar, TEILE, type Antrieb, type Befehl, type Koennen, type Lesung } from "./antrieb.js";
import { Dreame, dreameSchluessel } from "./dreame.js";
import type { Ecke, RoboKarte, Zonen } from "./karte.js";
import { ARTEN, type Art, type Lage } from "./protokoll.js";
import { Valetudo, valetudoSchluessel } from "./valetudo.js";

interface Wartend {
  auswahl: Auswahl;
  name: string | null;
  bis: number;
}

interface Lauf {
  start: string;
  art: Art | null;
  raeume: string[];
  auftrag: string | null;
  m2: number;
  minuten: number;
}

interface Robo {
  a: Antrieb;
  l: Lesung | null;
  am: number;
  fehler: string | null;
  offline: boolean;
  karte: RoboKarte | null;
  karteAm: number;
  karteFehler: string | null;
  roboter: RoboKarte["roboter"];
  weg: Ecke[][];
  wegAm: number;
  gesehen: number;
  lauf: Lauf | null;
  warten: Wartend[];
  gestartet: { raeume: string[]; auftrag: string | null; am: number } | null;
  verlaufAm: number;
}

const robos = new Map<string, Robo>();
const LAUF = "saugerLauf";
const PLAN_LIEF = "saugerPlanLief";
const WARTE_MS = 3 * 3600_000;
const KARTE_MS = 15 * 60_000;
const VERLAUF_MS = 6 * 3600_000;
const ZUSCHAUER_MS = 45_000;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

const zeit = (d: Date) =>
  `${iso(d)}T${[d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":")}`;

const merke = <T>(k: string, leer: T): T => {
  try {
    return JSON.parse(db.getSettingRaw(k) || "null") ?? leer;
  } catch {
    return leer;
  }
};

let quellen: () => SourceConfig[] = () => [];

// Der Abfragetakt reicht die Quellenliste herein, damit dieses Modul nicht von ihm abhängt.
export function setSaugerQuellen(f: () => SourceConfig[]): void {
  quellen = f;
}

const sauger = () => quellen().filter((s) => s.role === "sauger" && s.enabled);

// Welcher Antrieb zu einer Quelle gehört. Geänderte Zugangsdaten ergeben einen neuen.
function robo(quelle: SourceConfig): Robo {
  const valetudo = quelle.saugerMarke === "valetudo";
  const schluessel = valetudo ? valetudoSchluessel(quelle) : dreameSchluessel(quelle);
  let roboter = robos.get(quelle.id);
  if (!roboter || roboter.a.schluessel !== schluessel) {
    roboter = {
      a: valetudo ? new Valetudo(quelle) : new Dreame(quelle),
      l: null,
      am: 0,
      fehler: null,
      offline: false,
      karte: null,
      karteAm: 0,
      karteFehler: null,
      roboter: null,
      weg: [],
      wegAm: 0,
      gesehen: 0,
      lauf: merke<Record<string, Lauf>>(LAUF, {})[quelle.id] ?? null,
      warten: [],
      gestartet: null,
      verlaufAm: 0,
    };

    robos.set(quelle.id, roboter);
  }

  return roboter;
}

// ---- Abfrage -----------------------------------------------------------------
async function liesWerte(s: SourceConfig, r: Robo): Promise<Lesung> {
  const l = await r.a.lies();
  r.l = l;
  r.am = Date.now();
  r.fehler = null;
  r.offline = false;
  verfolge(s, r, l);
  return l;
}

// Beginn und Ende einer Fahrt erkennen, auch wenn sie in der App des Herstellers oder am Gerät gestartet wurde.
function verfolge(quelle: SourceConfig, roboter: Robo, lesung: Lesung): void {
  const faehrt = lesung.faehrt;
  const sichere = () => {
    const l = merke<Record<string, Lauf>>(LAUF, {});
    if (roboter.lauf) {
      l[quelle.id] = roboter.lauf;
    } else {
      delete l[quelle.id];
    }

    db.setSettingRaw(LAUF, JSON.stringify(l));
  };

  if (faehrt && !roboter.lauf) {
    const von = roboter.gestartet && Date.now() - roboter.gestartet.am < 10 * 60_000 ? roboter.gestartet : null;
    roboter.gestartet = null;
    roboter.lauf = {
      start: zeit(new Date(Date.now() - (lesung.minuten ?? 0) * 60_000)),
      art: lesung.art,
      raeume: von?.raeume ?? [],
      auftrag: von?.auftrag ?? null,
      m2: 0,
      minuten: 0,
    };

    sichere();
  }

  if (!roboter.lauf) return;
  roboter.lauf.m2 = Math.max(roboter.lauf.m2, lesung.m2 ?? 0);
  roboter.lauf.minuten = Math.max(roboter.lauf.minuten, lesung.minuten ?? 0);
  if (faehrt) return;
  const { start, art, raeume, auftrag, m2: quadratmeter, minuten } = roboter.lauf;
  roboter.lauf = null;
  sichere();
  roboter.verlaufAm = 0;
  roboter.weg = [];
  roboter.karteAm = 0;
  if (quadratmeter > 0 || minuten > 0)
    db.saveReinigung({ quelle: quelle.id, start, minuten, m2: quadratmeter, art, raeume, auftrag, fertig: null });
}

// Reinigungen aus dem Verlauf des Herstellers ergänzen: was ohne FLUX lief, und ob eine Fahrt zu Ende kam.
async function gleicheVerlaufAb(quelle: SourceConfig, roboter: Robo): Promise<void> {
  if (!roboter.a.verlauf) return;
  const letzte = db.letzteReinigung(quelle.id);
  for (const { start: datum, m2: quadratmeter, minuten, fertig } of await roboter.a.verlauf(
    letzte ? Math.floor(new Date(letzte).getTime() / 1000) - 86400 : 0,
  )) {
    const nah = db
      .getReinigungen(
        zeit(new Date(datum.getTime() - 15 * 60_000)),
        zeit(new Date(datum.getTime() + 15 * 60_000)),
        quelle.id,
      )
      .sort(
        (a, b) =>
          Math.abs(new Date(a.start).getTime() - datum.getTime()) -
          Math.abs(new Date(b.start).getTime() - datum.getTime()),
      )[0];

    db.saveReinigung({
      ...(nah ?? { quelle: quelle.id, art: null, raeume: [], auftrag: null, start: zeit(datum) }),
      m2: quadratmeter,
      minuten,
      fertig: fertig ?? nah?.fertig ?? null,
    });
  }
}

const beschaeftigt = (r: Robo) => r.l?.arbeitet === true;
const belegt = (r: Robo) => beschaeftigt(r) || (r.gestartet != null && Date.now() - r.gestartet.am < 60_000);
class Belegt extends Error {}

// Abfrage im Takt der Quelle. In Ruhe genügt es seltener, wie oft, sagt der Antrieb.
export async function pollSauger(quelle: SourceConfig, sofort = false): Promise<SaugerStand> {
  const roboter = robo(quelle);
  const aktiv =
    beschaeftigt(roboter) ||
    roboter.warten.length > 0 ||
    Date.now() - roboter.gesehen < ZUSCHAUER_MS ||
    (roboter.gestartet != null && Date.now() - roboter.gestartet.am < 120_000);

  if (!sofort && !aktiv && Date.now() - roboter.am < roboter.a.ruheMs && !roboter.fehler) return stand(quelle);
  try {
    await liesWerte(quelle, roboter);
  } catch (e: any) {
    roboter.fehler = e?.message ?? String(e);
    roboter.offline = e instanceof NichtErreichbar;
    throw e;
  }

  if (
    Date.now() - roboter.karteAm >
    (roboter.karte && (zuordnung(quelle.id, roboter) || quelle.saugerMarke !== "valetudo") ? KARTE_MS : 2 * 60_000)
  ) {
    roboter.karteAm = Date.now();
    try {
      const { karte, lauf } = await roboter.a.karte();
      roboter.karte = karte;
      if (lauf) {
        roboter.roboter = lauf.roboter;
        roboter.weg = lauf.weg;
      }
      roboter.karteFehler = null;
    } catch (e: any) {
      roboter.karteFehler = e?.message ?? String(e);
    }
  }

  if (!beschaeftigt(roboter) && Date.now() - roboter.verlaufAm > VERLAUF_MS) {
    roboter.verlaufAm = Date.now();
    await gleicheVerlaufAb(quelle, roboter).catch((e) =>
      db.addLog(
        db.LOG_LEVELS.warn,
        "sauger",
        `„${quelle.label}“: Der Verlauf ließ sich nicht abrufen: ${e?.message ?? e}`,
      ),
    );
  }

  if (beschaeftigt(roboter) && Date.now() - roboter.gesehen < ZUSCHAUER_MS && Date.now() - roboter.wegAm > 12_000) {
    roboter.wegAm = Date.now();
    await roboter.a
      .lauf()
      .then((l) => {
        if (l) {
          roboter.roboter = l.roboter;
          roboter.weg = l.weg;
        }
      })
      .catch(() => {});
  }

  await arbeiteAb(quelle, roboter);
  return stand(quelle);
}

// ---- Zustand für die Oberfläche ------------------------------------------------
export interface SaugerStand {
  id: string;
  label: string;
  modell: string;
  lage: Lage | "offline" | "unbekannt";
  text: string;
  fehler: string | null;
  hinweis: string | null;
  akku: number | null;
  laedt: boolean;
  art: Art | null;
  m2: number | null;
  minuten: number | null;
  auftrag: string | null;
  raeume: string[];
  wartet: string[];
  saug: number | null;
  genial: boolean;
  am: number;
  gesamt: { m2: number | null; minuten: number | null; fahrten: number | null };
  verschleiss: Lesung["verschleiss"];
  kann: Koennen;
  karte: null | { id: number; am: number; passt: boolean; bereit: boolean };
  karteFehler: string | null;
  geschoss: string | null;
  erreicht: string[];
  gruppen: string[][]; // gruppen: Räume, die für den Roboter ein einziger sind
}

const zuordnung = (id: string, r: Robo): Zuordnung | null =>
  r.karte ? (ladeConfig().karten[id]?.[r.karte.id] ?? null) : null;

// Was über einen Roboter bekannt ist, ohne ihn zu fragen.
export function stand(quelle: SourceConfig): SaugerStand {
  const roboter = robo(quelle);
  const lesung = roboter.l;
  const zuordnungen = zuordnung(quelle.id, roboter);
  const lage = !lesung ? (roboter.offline ? "offline" : "unbekannt") : roboter.fehler ? "offline" : lesung.lage;
  const aktiv = beschaeftigt(roboter);
  const los =
    !aktiv && roboter.gestartet && Date.now() - roboter.gestartet.am < 60_000 && !roboter.fehler
      ? roboter.gestartet
      : null;
  const erreicht = zuordnungen ? [...new Set(Object.values(zuordnungen.raeume).flat())] : [];
  return {
    id: quelle.id,
    label: quelle.label,
    modell: roboter.a.modell(),
    lage: los ? "reinigt" : lage,
    text: los
      ? "Startet"
      : lage === "offline"
        ? "Nicht erreichbar"
        : lage === "unbekannt"
          ? roboter.fehler
            ? "Keine Verbindung"
            : "Wird abgefragt"
          : lesung!.text,
    fehler: roboter.fehler ?? (lage === "fehler" ? lesung!.stoerung : null),
    hinweis: lesung?.hinweis ?? null,
    akku: lesung?.akku ?? null,
    laedt: lesung?.laedt ?? false,
    art: lesung?.art ?? null,
    m2: aktiv ? lesung!.m2 : null,
    minuten: aktiv ? lesung!.minuten : null,
    auftrag: roboter.lauf?.auftrag ?? los?.auftrag ?? null,
    raeume: roboter.lauf?.raeume ?? los?.raeume ?? [],
    wartet: roboter.warten.map((x) => x.name ?? ARTEN[x.auswahl.art]),
    saug: lesung?.saug ?? null,
    genial: lesung?.genial ?? false,
    am: roboter.am,
    gesamt: lesung?.gesamt ?? { m2: null, minuten: null, fahrten: null },
    verschleiss: lesung?.verschleiss ?? {},
    kann: roboter.a.koennen(),
    karte: roboter.karte && {
      id: roboter.karte.id,
      am: roboter.karteAm,
      passt: !!zuordnungen,
      bereit: erreicht.length > 0,
    },
    karteFehler: roboter.karte ? null : roboter.karteFehler,
    geschoss: zuordnungen?.geschoss ?? null,
    erreicht,
    gruppen: zuordnungen ? Object.values(zuordnungen.raeume).filter((l) => l.length > 1) : [],
  };
}

// Alle eingerichteten Roboter.
export const alleSauger = (): SaugerStand[] => sauger().map(stand);

// Karte eines Roboters. Der Aufruf gilt als Zuschauen: Solange er sich wiederholt, holt FLUX auch Ort und Weg.
export function karteVon(id: string): (Omit<RoboKarte, "zellen"> & { zuordnung: Zuordnung | null }) | null {
  const s = sauger().find((x) => x.id === id);
  if (!s) return null;
  const r = robo(s);
  r.gesehen = Date.now();
  if (!r.karte) return null;
  const { zellen: _z, ...k } = r.karte;
  return { ...k, roboter: r.roboter, weg: beschaeftigt(r) ? r.weg : [], zuordnung: zuordnung(id, r) };
}

// Rasterzellen der Karte, für die Suche nach der passenden Lage.
export const rohKarte = (id: string): RoboKarte | null => robos.get(id)?.karte ?? null;

// Zuordnung der aktiven Karte speichern, erst damit lassen sich Räume ansteuern.
export function speichereZuordnung(id: string, z: Zuordnung): boolean {
  const k = robos.get(id)?.karte;
  if (!k) return false;
  const c = ladeConfig();
  aendereConfig({ karten: { ...c.karten, [id]: { ...c.karten[id], [k.id]: z } } });
  return true;
}

// ---- Steuern -------------------------------------------------------------------
export interface Antwort {
  ok: boolean;
  text: string;
  roboter?: string;
}

// Nicht jeder Roboter kann alles. Liefert, was er stattdessen tut, oder einen Grund, warum es nicht geht.
export function passeAn(auswahl: Auswahl, koennen: Koennen): { a: Auswahl; zusatz: string } {
  const mal = Math.min(auswahl.mal, koennen.mal);
  const nimm = (art: Art, zusatz = "") => ({ a: { ...auswahl, art, mal }, zusatz });
  if (koennen.arten.includes(auswahl.art)) return nimm(auswahl.art);
  const andere: Art = auswahl.art === "beides" ? "nacheinander" : "beides";
  if (auswahl.art === "wischen") {
    throw new Error(
      koennen.arten.includes("beides") ? "Er kann nicht wischen, ohne zu saugen." : "Er kann nicht wischen.",
    );
  }
  if (auswahl.art !== "saugen" && koennen.arten.includes(andere)) return nimm(andere);
  if (koennen.arten.includes("saugen")) return nimm("saugen", ", saugt aber nur, wischen kann er nicht");
  throw new Error("Diese Art der Reinigung kann er nicht.");
}

async function fahre(
  quelle: SourceConfig,
  roboter: Robo,
  abschnitte: number[],
  gewuenscht: Auswahl,
  name: string | null,
): Promise<string> {
  const lesung = await liesWerte(quelle, roboter);
  if (lesung.arbeitet) throw new Belegt("Er arbeitet gerade.");
  if (lesung.lage === "fehler") throw new Error(lesung.stoerung ?? "Der Roboter meldet einen Fehler.");
  if ((lesung.akku ?? 100) < 15 && !lesung.laedt) throw new Error("Der Akku ist zu leer.");
  const { a: auswahl, zusatz } = passeAn(gewuenscht, roboter.a.koennen());
  roboter.gestartet = { raeume: auswahl.raeume, auftrag: name, am: Date.now() };
  try {
    await roboter.a.fahre(abschnitte, auswahl);
  } catch (e) {
    roboter.gestartet = null;
    throw e;
  }

  db.addLog(
    db.LOG_LEVELS.info,
    "sauger",
    `„${quelle.label}“: ${ARTEN[auswahl.art]} gestartet${name ? ` (${name})` : ""}.`,
  );
  setTimeout(() => void pollSauger(quelle, true).catch(() => {}), 4000).unref();
  return zusatz;
}

const abschnitteFuer = (z: Zuordnung | null, raeume: string[]): number[] =>
  z
    ? Object.entries(z.raeume)
        .filter(([, l]) => l.some((x) => raeume.includes(x)))
        .map(([id]) => Number(id))
    : [];

// Räume reinigen. FLUX verteilt sie auf die Roboter, die sie laut Zuordnung erreichen. `warten`: einem beschäftigten
// Roboter als Nächstes geben.
export async function reinige(auswahl: Auswahl, name: string | null = null, warten = false): Promise<Antwort[]> {
  const offen = new Set(auswahl.raeume);
  const out: Antwort[] = [];
  const jeQuelle: Array<[SourceConfig, string[]]> = [];
  // Erreichen mehrere Roboter einen Raum, bekommt ihn einer, der die gewünschte Art beherrscht.
  const passt = (s: SourceConfig) =>
    auswahl.art === "saugen" ||
    stand(s).kann.arten.some(
      (x) => x === auswahl.art || (x !== "saugen" && auswahl.art !== "wischen" && x !== "wischen"),
    )
      ? 0
      : 1;

  for (const s of [...sauger()].sort((x, y) => passt(x) - passt(y))) {
    const e = new Set(stand(s).erreicht);
    const l = [...offen].filter((x) => e.has(x));
    if (l.length) {
      l.forEach((x) => offen.delete(x));
      jeQuelle.push([s, l]);
    }
  }

  await Promise.all(
    jeQuelle.map(async ([quelle, raeume]) => {
      const roboter = robo(quelle);
      const auftrag = { ...auswahl, raeume };
      const gib = (ok: boolean, text: string) => out.push({ ok, text, roboter: quelle.label });
      const reihe = () => {
        roboter.warten.push({ auswahl: auftrag, name, bis: Date.now() + WARTE_MS });
        gib(true, "fährt, sobald die laufende Reinigung beendet ist");
      };
      if (warten && belegt(roboter)) return reihe();
      try {
        gib(
          true,
          `ist gestartet${await fahre(quelle, roboter, abschnitteFuer(zuordnung(quelle.id, roboter), raeume), auftrag, name)}`,
        );
      } catch (e: any) {
        if (warten && e instanceof Belegt) {
          reihe();
        } else {
          gib(false, e?.message ?? String(e));
        }
      }
    }),
  );

  if (offen.size) {
    const n = new Map(hausRaeume().map((x) => [x.id, x.name]));
    out.push({
      ok: false,
      text: `Kein Roboter erreicht ${[...offen].map((x) => `„${n.get(x) ?? "gelöschter Raum"}“`).join(", ")}. Ordne den Raum unter „Karte“ einem Roboter zu.`,
    });
  }

  return out;
}

async function arbeiteAb(quelle: SourceConfig, roboter: Robo): Promise<void> {
  while (roboter.warten.length && !belegt(roboter)) {
    const wartend = roboter.warten.shift()!;
    if (Date.now() > wartend.bis) {
      melde(
        `„${quelle.label}“: „${wartend.name ?? ARTEN[wartend.auswahl.art]}“ entfällt, der Roboter war zu lange beschäftigt.`,
      );
      continue;
    }
    try {
      await fahre(
        quelle,
        roboter,
        abschnitteFuer(zuordnung(quelle.id, roboter), wartend.auswahl.raeume),
        wartend.auswahl,
        wartend.name,
      );
      return;
    } catch (e: any) {
      melde(`„${quelle.label}“: „${wartend.name ?? ARTEN[wartend.auswahl.art]}“ startet nicht. ${e?.message ?? e}`);
    }
  }
}

const melde = (text: string) => {
  db.addLog(db.LOG_LEVELS.warn, "sauger", text);
  void sendNtfy(text, { title: "FLUX: Saugroboter", tags: ["broom"], triggerId: "sauger:fehler" }).catch(() => {});
};

const ERLAUBT: Befehl[] = ["pause", "start", "stopp", "basis", "orten", "absaugen", "waschen", "quittieren", ...TEILE];

// Einzelnen Befehl geben: pausieren, weiterfahren, abbrechen, zur Station, orten, Station, Verschleiß zurücksetzen.
export async function befehl(id: string, eingabe: unknown): Promise<Antwort> {
  const quelle = sauger().find((x) => x.id === id);
  if (!quelle || !ERLAUBT.includes(eingabe as Befehl)) return { ok: false, text: "Unbekannter Roboter oder Befehl" };
  const roboter = robo(quelle);
  try {
    if (eingabe === "start" && roboter.l?.lage !== "pausiert") return { ok: false, text: "Es ist nichts pausiert." };
    if (eingabe === "stopp") roboter.warten = [];
    await roboter.a.befehl(eingabe as Befehl);
    await pause(1200);
    await pollSauger(quelle, true);
    return { ok: true, text: "" };
  } catch (e: any) {
    return { ok: false, text: e?.message ?? String(e), roboter: quelle.label };
  }
}

// ---- Sperrzonen und Teppiche ---------------------------------------------------
// Zonen zum Roboter schicken. Er speichert sie in seiner Karte, FLUX liest sie danach zurück.
export async function speichereZonen(id: string, neu: Zonen): Promise<Antwort> {
  const quelle = sauger().find((x) => x.id === id);
  const roboter = quelle && robo(quelle);
  const karte = roboter?.karte;
  if (!quelle || !roboter || !karte) return { ok: false, text: "Die Karte des Roboters fehlt noch" };
  if (beschaeftigt(roboter)) return { ok: false, text: "Während einer Reinigung lässt sich die Karte nicht ändern." };
  const rein = (eingabe: unknown, max: number): number[][] =>
    (Array.isArray(eingabe) ? eingabe : [])
      .slice(0, 60)
      .filter(
        (z) =>
          Array.isArray(z) &&
          z.length >= 4 &&
          z.length <= max &&
          z.slice(0, 4).every((n: unknown) => typeof n === "number" && Math.abs(n) < 32000),
      )
      .map((z) => z.map((n: unknown, i: number) => (i < 4 ? Math.round(n as number) : n))) as number[][];

  const zonen: Zonen = {
    linien: rein(neu.linien, 8),
    sperr: rein(neu.sperr, 8),
    keinWisch: rein(neu.keinWisch, 8),
    teppiche: rein(neu.teppiche, 14),
    keinTeppich: rein(neu.keinTeppich, 8),
  };

  // Jeder Teppich braucht eine eigene Nummer.
  const nummern = new Set(zonen.teppiche.map((t) => t[4]).filter((n) => n != null));
  let naechste = 1;
  zonen.teppiche = zonen.teppiche.map((t) => {
    if (t.length > 4) return t;
    while (nummern.has(naechste)) naechste++;
    nummern.add(naechste);
    return [...t, naechste];
  });

  try {
    await roboter.a.zonen(zonen, karte.zonen);
    roboter.karte = { ...karte, zonen: zonen };
    roboter.karteAm = Date.now() - KARTE_MS + 30_000;
    return { ok: true, text: "" };
  } catch (e: any) {
    return { ok: false, text: e?.message ?? String(e) };
  }
}

// ---- Wochenplan ----------------------------------------------------------------
// Fällige Termine starten. Läuft alle 20 Sekunden.
export async function pruefePlan(jetzt = new Date()): Promise<void> {
  const konfig = ladeConfig();
  const lief = merke<Record<string, string>>(PLAN_LIEF, {});
  const dran = konfig.plan.filter((t) => faellig(t, lief[t.id], jetzt));
  if (!dran.length) return;
  for (const t of dran) lief[t.id] = iso(jetzt);
  db.setSettingRaw(
    PLAN_LIEF,
    JSON.stringify(Object.fromEntries(Object.entries(lief).filter(([id]) => konfig.plan.some((t) => t.id === id)))),
  );
  if (!konfig.imUrlaub && urlaubMelder.laeuft()) {
    return void db.addLog(db.LOG_LEVELS.info, "sauger", "Der Wochenplan ruht, solange der Urlaubsmodus läuft.");
  }
  for (const t of dran) {
    const a = konfig.auftraege.find((x) => x.id === t.auftrag)!;
    for (const e of await reinige(a, a.name, true)) {
      if (!e.ok) melde(`„${a.name}“ um ${t.zeit} Uhr${e.roboter ? ` (${e.roboter})` : ""}: ${e.text}`);
    }
  }
}
