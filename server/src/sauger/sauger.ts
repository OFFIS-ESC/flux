// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Saugroboter abfragen und steuern: Zustand, Karte, Start einer Reinigung, Warteschlange, Wochenplan und Aufzeichnung
// der Fahrten.
import * as db from "../db.js";
import { sendNtfy } from "../notify.js";
import type { SourceConfig } from "../sources.js";
import { urlaubMelder } from "../urlaubMelder.js";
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
function robo(s: SourceConfig): Robo {
  const v = s.saugerMarke === "valetudo";
  const schluessel = v ? valetudoSchluessel(s) : dreameSchluessel(s);
  let r = robos.get(s.id);
  if (!r || r.a.schluessel !== schluessel) {
    r = {
      a: v ? new Valetudo(s) : new Dreame(s),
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
      lauf: merke<Record<string, Lauf>>(LAUF, {})[s.id] ?? null,
      warten: [],
      gestartet: null,
      verlaufAm: 0,
    };

    robos.set(s.id, r);
  }

  return r;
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
function verfolge(s: SourceConfig, r: Robo, l: Lesung): void {
  const faehrt = l.faehrt;
  const sichere = () => {
    const l = merke<Record<string, Lauf>>(LAUF, {});
    if (r.lauf) {
      l[s.id] = r.lauf;
    } else {
      delete l[s.id];
    }

    db.setSettingRaw(LAUF, JSON.stringify(l));
  };

  if (faehrt && !r.lauf) {
    const von = r.gestartet && Date.now() - r.gestartet.am < 10 * 60_000 ? r.gestartet : null;
    r.gestartet = null;
    r.lauf = {
      start: zeit(new Date(Date.now() - (l.minuten ?? 0) * 60_000)),
      art: l.art,
      raeume: von?.raeume ?? [],
      auftrag: von?.auftrag ?? null,
      m2: 0,
      minuten: 0,
    };

    sichere();
  }

  if (!r.lauf) return;
  r.lauf.m2 = Math.max(r.lauf.m2, l.m2 ?? 0);
  r.lauf.minuten = Math.max(r.lauf.minuten, l.minuten ?? 0);
  if (faehrt) return;
  const { start, art, raeume, auftrag, m2, minuten } = r.lauf;
  r.lauf = null;
  sichere();
  r.verlaufAm = 0;
  r.weg = [];
  r.karteAm = 0;
  if (m2 > 0 || minuten > 0) db.saveReinigung({ quelle: s.id, start, minuten, m2, art, raeume, auftrag, fertig: null });
}

// Reinigungen aus dem Verlauf des Herstellers ergänzen: was ohne FLUX lief, und ob eine Fahrt zu Ende kam.
async function gleicheVerlaufAb(s: SourceConfig, r: Robo): Promise<void> {
  if (!r.a.verlauf) return;
  const letzte = db.letzteReinigung(s.id);
  for (const { start: d, m2, minuten, fertig } of await r.a.verlauf(
    letzte ? Math.floor(new Date(letzte).getTime() / 1000) - 86400 : 0,
  )) {
    const nah = db
      .getReinigungen(zeit(new Date(d.getTime() - 15 * 60_000)), zeit(new Date(d.getTime() + 15 * 60_000)), s.id)
      .sort(
        (a, b) =>
          Math.abs(new Date(a.start).getTime() - d.getTime()) - Math.abs(new Date(b.start).getTime() - d.getTime()),
      )[0];

    db.saveReinigung({
      ...(nah ?? { quelle: s.id, art: null, raeume: [], auftrag: null, start: zeit(d) }),
      m2,
      minuten,
      fertig: fertig ?? nah?.fertig ?? null,
    });
  }
}

const beschaeftigt = (r: Robo) => r.l?.arbeitet === true;
const belegt = (r: Robo) => beschaeftigt(r) || (r.gestartet != null && Date.now() - r.gestartet.am < 60_000);
class Belegt extends Error {}

// Abfrage im Takt der Quelle. In Ruhe genügt es seltener, wie oft, sagt der Antrieb.
export async function pollSauger(s: SourceConfig, sofort = false): Promise<SaugerStand> {
  const r = robo(s);
  const aktiv =
    beschaeftigt(r) ||
    r.warten.length > 0 ||
    Date.now() - r.gesehen < ZUSCHAUER_MS ||
    (r.gestartet != null && Date.now() - r.gestartet.am < 120_000);

  if (!sofort && !aktiv && Date.now() - r.am < r.a.ruheMs && !r.fehler) return stand(s);
  try {
    await liesWerte(s, r);
  } catch (e: any) {
    r.fehler = e?.message ?? String(e);
    r.offline = e instanceof NichtErreichbar;
    throw e;
  }

  if (
    Date.now() - r.karteAm >
    (r.karte && (zuordnung(s.id, r) || s.saugerMarke !== "valetudo") ? KARTE_MS : 2 * 60_000)
  ) {
    r.karteAm = Date.now();
    try {
      const { karte, lauf } = await r.a.karte();
      r.karte = karte;
      if (lauf) {
        r.roboter = lauf.roboter;
        r.weg = lauf.weg;
      }
      r.karteFehler = null;
    } catch (e: any) {
      r.karteFehler = e?.message ?? String(e);
    }
  }

  if (!beschaeftigt(r) && Date.now() - r.verlaufAm > VERLAUF_MS) {
    r.verlaufAm = Date.now();
    await gleicheVerlaufAb(s, r).catch((e) =>
      db.addLog(db.LOG_LEVELS.warn, "sauger", `„${s.label}“: Der Verlauf ließ sich nicht abrufen: ${e?.message ?? e}`),
    );
  }

  if (beschaeftigt(r) && Date.now() - r.gesehen < ZUSCHAUER_MS && Date.now() - r.wegAm > 12_000) {
    r.wegAm = Date.now();
    await r.a
      .lauf()
      .then((l) => {
        if (l) {
          r.roboter = l.roboter;
          r.weg = l.weg;
        }
      })
      .catch(() => {});
  }

  await arbeiteAb(s, r);
  return stand(s);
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
export function stand(s: SourceConfig): SaugerStand {
  const r = robo(s);
  const l = r.l;
  const z = zuordnung(s.id, r);
  const lage = !l ? (r.offline ? "offline" : "unbekannt") : r.fehler ? "offline" : l.lage;
  const aktiv = beschaeftigt(r);
  const los = !aktiv && r.gestartet && Date.now() - r.gestartet.am < 60_000 && !r.fehler ? r.gestartet : null;
  const erreicht = z ? [...new Set(Object.values(z.raeume).flat())] : [];
  return {
    id: s.id,
    label: s.label,
    modell: r.a.modell(),
    lage: los ? "reinigt" : lage,
    text: los
      ? "Startet"
      : lage === "offline"
        ? "Nicht erreichbar"
        : lage === "unbekannt"
          ? r.fehler
            ? "Keine Verbindung"
            : "Wird abgefragt"
          : l!.text,
    fehler: r.fehler ?? (lage === "fehler" ? l!.stoerung : null),
    hinweis: l?.hinweis ?? null,
    akku: l?.akku ?? null,
    laedt: l?.laedt ?? false,
    art: l?.art ?? null,
    m2: aktiv ? l!.m2 : null,
    minuten: aktiv ? l!.minuten : null,
    auftrag: r.lauf?.auftrag ?? los?.auftrag ?? null,
    raeume: r.lauf?.raeume ?? los?.raeume ?? [],
    wartet: r.warten.map((x) => x.name ?? ARTEN[x.auswahl.art]),
    saug: l?.saug ?? null,
    genial: l?.genial ?? false,
    am: r.am,
    gesamt: l?.gesamt ?? { m2: null, minuten: null, fahrten: null },
    verschleiss: l?.verschleiss ?? {},
    kann: r.a.koennen(),
    karte: r.karte && { id: r.karte.id, am: r.karteAm, passt: !!z, bereit: erreicht.length > 0 },
    karteFehler: r.karte ? null : r.karteFehler,
    geschoss: z?.geschoss ?? null,
    erreicht,
    gruppen: z ? Object.values(z.raeume).filter((l) => l.length > 1) : [],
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
export function passeAn(a: Auswahl, k: Koennen): { a: Auswahl; zusatz: string } {
  const mal = Math.min(a.mal, k.mal);
  const nimm = (art: Art, zusatz = "") => ({ a: { ...a, art, mal }, zusatz });
  if (k.arten.includes(a.art)) return nimm(a.art);
  const andere: Art = a.art === "beides" ? "nacheinander" : "beides";
  if (a.art === "wischen") {
    throw new Error(k.arten.includes("beides") ? "Er kann nicht wischen, ohne zu saugen." : "Er kann nicht wischen.");
  }
  if (a.art !== "saugen" && k.arten.includes(andere)) return nimm(andere);
  if (k.arten.includes("saugen")) return nimm("saugen", ", saugt aber nur, wischen kann er nicht");
  throw new Error("Diese Art der Reinigung kann er nicht.");
}

async function fahre(s: SourceConfig, r: Robo, abschnitte: number[], w: Auswahl, name: string | null): Promise<string> {
  const l = await liesWerte(s, r);
  if (l.arbeitet) throw new Belegt("Er arbeitet gerade.");
  if (l.lage === "fehler") throw new Error(l.stoerung ?? "Der Roboter meldet einen Fehler.");
  if ((l.akku ?? 100) < 15 && !l.laedt) throw new Error("Der Akku ist zu leer.");
  const { a, zusatz } = passeAn(w, r.a.koennen());
  r.gestartet = { raeume: a.raeume, auftrag: name, am: Date.now() };
  try {
    await r.a.fahre(abschnitte, a);
  } catch (e) {
    r.gestartet = null;
    throw e;
  }

  db.addLog(db.LOG_LEVELS.info, "sauger", `„${s.label}“: ${ARTEN[a.art]} gestartet${name ? ` (${name})` : ""}.`);
  setTimeout(() => void pollSauger(s, true).catch(() => {}), 4000).unref();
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
export async function reinige(a: Auswahl, name: string | null = null, warten = false): Promise<Antwort[]> {
  const offen = new Set(a.raeume);
  const out: Antwort[] = [];
  const je: Array<[SourceConfig, string[]]> = [];
  // Erreichen mehrere Roboter einen Raum, bekommt ihn einer, der die gewünschte Art beherrscht.
  const passt = (s: SourceConfig) =>
    a.art === "saugen" ||
    stand(s).kann.arten.some((x) => x === a.art || (x !== "saugen" && a.art !== "wischen" && x !== "wischen"))
      ? 0
      : 1;

  for (const s of [...sauger()].sort((x, y) => passt(x) - passt(y))) {
    const e = new Set(stand(s).erreicht);
    const l = [...offen].filter((x) => e.has(x));
    if (l.length) {
      l.forEach((x) => offen.delete(x));
      je.push([s, l]);
    }
  }

  await Promise.all(
    je.map(async ([s, raeume]) => {
      const r = robo(s);
      const w = { ...a, raeume };
      const gib = (ok: boolean, text: string) => out.push({ ok, text, roboter: s.label });
      const reihe = () => {
        r.warten.push({ auswahl: w, name, bis: Date.now() + WARTE_MS });
        gib(true, "fährt, sobald die laufende Reinigung beendet ist");
      };
      if (warten && belegt(r)) return reihe();
      try {
        gib(true, `ist gestartet${await fahre(s, r, abschnitteFuer(zuordnung(s.id, r), raeume), w, name)}`);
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

async function arbeiteAb(s: SourceConfig, r: Robo): Promise<void> {
  while (r.warten.length && !belegt(r)) {
    const w = r.warten.shift()!;
    if (Date.now() > w.bis) {
      melde(`„${s.label}“: „${w.name ?? ARTEN[w.auswahl.art]}“ entfällt, der Roboter war zu lange beschäftigt.`);
      continue;
    }
    try {
      await fahre(s, r, abschnitteFuer(zuordnung(s.id, r), w.auswahl.raeume), w.auswahl, w.name);
      return;
    } catch (e: any) {
      melde(`„${s.label}“: „${w.name ?? ARTEN[w.auswahl.art]}“ startet nicht. ${e?.message ?? e}`);
    }
  }
}

const melde = (text: string) => {
  db.addLog(db.LOG_LEVELS.warn, "sauger", text);
  void sendNtfy(text, { title: "FLUX: Saugroboter", tags: ["broom"], triggerId: "sauger:fehler" }).catch(() => {});
};

const ERLAUBT: Befehl[] = ["pause", "start", "stopp", "basis", "orten", "absaugen", "waschen", "quittieren", ...TEILE];

// Einzelnen Befehl geben: pausieren, weiterfahren, abbrechen, zur Station, orten, Station, Verschleiß zurücksetzen.
export async function befehl(id: string, b: unknown): Promise<Antwort> {
  const s = sauger().find((x) => x.id === id);
  if (!s || !ERLAUBT.includes(b as Befehl)) return { ok: false, text: "Unbekannter Roboter oder Befehl" };
  const r = robo(s);
  try {
    if (b === "start" && r.l?.lage !== "pausiert") return { ok: false, text: "Es ist nichts pausiert." };
    if (b === "stopp") r.warten = [];
    await r.a.befehl(b as Befehl);
    await pause(1200);
    await pollSauger(s, true);
    return { ok: true, text: "" };
  } catch (e: any) {
    return { ok: false, text: e?.message ?? String(e), roboter: s.label };
  }
}

// ---- Sperrzonen und Teppiche ---------------------------------------------------
// Zonen zum Roboter schicken. Er speichert sie in seiner Karte, FLUX liest sie danach zurück.
export async function speichereZonen(id: string, neu: Zonen): Promise<Antwort> {
  const s = sauger().find((x) => x.id === id);
  const r = s && robo(s);
  const k = r?.karte;
  if (!s || !r || !k) return { ok: false, text: "Die Karte des Roboters fehlt noch" };
  if (beschaeftigt(r)) return { ok: false, text: "Während einer Reinigung lässt sich die Karte nicht ändern." };
  const rein = (l: unknown, max: number): number[][] =>
    (Array.isArray(l) ? l : [])
      .slice(0, 60)
      .filter(
        (z) =>
          Array.isArray(z) &&
          z.length >= 4 &&
          z.length <= max &&
          z.slice(0, 4).every((n: unknown) => typeof n === "number" && Math.abs(n) < 32000),
      )
      .map((z) => z.map((n: unknown, i: number) => (i < 4 ? Math.round(n as number) : n))) as number[][];

  const z: Zonen = {
    linien: rein(neu.linien, 8),
    sperr: rein(neu.sperr, 8),
    keinWisch: rein(neu.keinWisch, 8),
    teppiche: rein(neu.teppiche, 14),
    keinTeppich: rein(neu.keinTeppich, 8),
  };

  // Jeder Teppich braucht eine eigene Nummer.
  const nr = new Set(z.teppiche.map((t) => t[4]).filter((n) => n != null));
  let n = 1;
  z.teppiche = z.teppiche.map((t) => {
    if (t.length > 4) return t;
    while (nr.has(n)) n++;
    nr.add(n);
    return [...t, n];
  });

  try {
    await r.a.zonen(z, k.zonen);
    r.karte = { ...k, zonen: z };
    r.karteAm = Date.now() - KARTE_MS + 30_000;
    return { ok: true, text: "" };
  } catch (e: any) {
    return { ok: false, text: e?.message ?? String(e) };
  }
}

// ---- Wochenplan ----------------------------------------------------------------
// Fällige Termine starten. Läuft alle 20 Sekunden.
export async function pruefePlan(jetzt = new Date()): Promise<void> {
  const c = ladeConfig();
  const lief = merke<Record<string, string>>(PLAN_LIEF, {});
  const dran = c.plan.filter((t) => faellig(t, lief[t.id], jetzt));
  if (!dran.length) return;
  for (const t of dran) lief[t.id] = iso(jetzt);
  db.setSettingRaw(
    PLAN_LIEF,
    JSON.stringify(Object.fromEntries(Object.entries(lief).filter(([id]) => c.plan.some((t) => t.id === id)))),
  );
  if (!c.imUrlaub && urlaubMelder.laeuft()) {
    return void db.addLog(db.LOG_LEVELS.info, "sauger", "Der Wochenplan ruht, solange der Urlaubsmodus läuft.");
  }
  for (const t of dran) {
    const a = c.auftraege.find((x) => x.id === t.auftrag)!;
    for (const e of await reinige(a, a.name, true)) {
      if (!e.ok) melde(`„${a.name}“ um ${t.zeit} Uhr${e.roboter ? ` (${e.roboter})` : ""}: ${e.text}`);
    }
  }
}
