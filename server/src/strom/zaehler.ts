// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Zähler verwalten und Zählerwechsel überstehen.
//
// Gemeint ist der Zähler selbst: Stromzähler am Hausanschluss, Gaszähler, Wasserzähler. Er gehört zu einer Messstelle,
// nicht zu einer Quelle. Welche Quellen ihn ablesen (ein Lesekopf ja, ein eigenes Messgerät wie ein Shelly nicht), sagt
// der Nutzer. Nur für diese rechnet fortlaufend() einen Wechsel heraus und gibt einen Stand weiter, der nie springt.
import * as db from "../db.js";
import type { SourceConfig } from "../quellen/sources.js";
import { behoben, stoerung } from "../betrieb/stoerungen.js";

// Ein Zähler kann mehrere Zählwerke haben. „stand“ ist das einzige Zählwerk von Wasser-, Gas- und Erzeugungszählern.
export type Werk = "bezug" | "einspeisung" | "stand";
export const WERKE: Werk[] = ["bezug", "einspeisung", "stand"];
type Staende = Partial<Record<Werk, number>>;

export interface Zaehlgeraet {
  id: string;
  stelle: string;
  nummer: string;
  betreiber: string;
  einbau: string | null;
  ausbau: string | null;
  anfang: Staende;
  ende: Staende;
  notiz: string;
}

export type ZaehlerArt = "strom" | "wasser" | "gas" | "waerme" | "sonstiges";

// haupt: der Zähler am Hausanschluss. quellen: Quellen, die diesen Zähler ablesen, vom Nutzer bestätigt.
export interface Stelle {
  id: string;
  name: string;
  art: ZaehlerArt;
  einheit: string;
  werke: Werk[];
  quellen: string[];
  haupt: boolean;
}

export interface Wechsel {
  id: string;
  tag: string;
  ende: number;
  anfang: number;
}

const SCHLUESSEL = "messstellen";
const KENNUNG = /^[\w-]{1,80}$/;
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const ARTEN: ZaehlerArt[] = ["strom", "wasser", "gas", "waerme", "sonstiges"];

interface Bestand {
  version: 2;
  stellen: Stelle[];
  liste: Zaehlgeraet[];
  erledigt: string[];
} // erledigt: Zähler|Zählwerk|Quelle, deren Wechsel schon verrechnet ist

const NAME: Record<Exclude<ZaehlerArt, "sonstiges">, string> = {
  strom: "Stromzähler",
  wasser: "Wasserzähler",
  gas: "Gaszähler",
  waerme: "Fernwärmezähler",
};

const hausId = (a: ZaehlerArt) => `haus_${a}`;
let cache: { key: string; b: Bestand } | null = null;

// Gespeicherte Messstellen. Bis v822 hingen Zähler an Quellen: Diese Einträge ordnet `ausAlt` um, das Alte bleibt
// unverändert liegen.
function bestand(): Bestand {
  const neu = db.getSettingRaw(SCHLUESSEL) || "";
  const alt = neu ? [] : ["zaehlerListe", "zaehlerStellen", "zaehlerErledigt"].map((k) => db.getSettingRaw(k) || "[]");
  const key = neu || alt.join();
  if (cache?.key === key) return cache.b;
  let gelesen: Bestand;
  try {
    gelesen = neu
      ? JSON.parse(neu)
      : ausAlt({ liste: JSON.parse(alt[0]), stellen: JSON.parse(alt[1]), erledigt: JSON.parse(alt[2]) });
  } catch {
    gelesen = { version: 2, stellen: [], liste: [], erledigt: [] };
  }

  cache = { key, b: gelesen };
  return gelesen;
}

const schreib = (p: Partial<Bestand>) => db.setSettingRaw(SCHLUESSEL, JSON.stringify({ ...bestand(), ...p }));

const heute = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

const txt = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");

// ---- Messstellen und Zähler -----------------------------------------------------
const hat = (s: SourceConfig, m: string) => (s.fields ?? []).some((f) => f.metric === m);

// Welche Art von Zähler kann diese Quelle ablesen? null, wenn keinen.
export function zaehlerArt(s: SourceConfig): ZaehlerArt | null {
  if (s.role === "grid" || s.role === "grid42c") return "strom";
  if (s.role === "water") return "wasser";
  if (s.role === "brennstoff" && !["fuellstand", "leistung", "laufzeit"].includes(s.bsMessung ?? "")) {
    return (s.bsArt ?? "gas") === "gas" ? "gas" : s.bsArt === "fernwaerme" ? "waerme" : null;
  }
  return null;
}

function hauptStelle(art: Exclude<ZaehlerArt, "sonstiges">, quellen: SourceConfig[], bestand: Bestand): Stelle {
  const passende = quellen.filter((s) => s.role !== "grid42c" && zaehlerArt(s) === art);
  const id = hausId(art);
  const netz =
    art === "strom" &&
    (passende.some((s) => hat(s, "gridOutTotal") || !hat(s, "gridInTotal")) ||
      quellen.some((s) => s.role === "pv") ||
      bestand.liste.some((g) => g.stelle === id && (g.anfang.einspeisung != null || g.ende.einspeisung != null)));

  return {
    id,
    name: NAME[art],
    art,
    einheit: art === "wasser" || (art === "gas" && !passende.some((s) => s.bsEinheit === "kwh")) ? "m³" : "kWh",
    werke: art === "strom" ? (netz ? ["bezug", "einspeisung"] : ["bezug"]) : ["stand"],
    quellen: bestand.stellen.find((s) => s.id === id)?.quellen ?? [],
    haupt: true,
  };
}

// Alle Messstellen: je Art der Zähler am Hausanschluss, sobald es eine passende Quelle oder einen Eintrag gibt, dann
// die weiteren.
export function stellen(quellen: SourceConfig[]): Stelle[] {
  const aktuell = bestand();
  const vorhanden = new Set(quellen.map((s) => s.id));
  const nur = (s: Stelle): Stelle => ({ ...s, quellen: s.quellen.filter((x) => vorhanden.has(x)) });
  return [
    ...(["strom", "gas", "waerme", "wasser"] as const)
      .filter(
        (a) =>
          quellen.some((s) => s.role !== "grid42c" && zaehlerArt(s) === a) ||
          aktuell.liste.some((g) => g.stelle === hausId(a)),
      )
      .map((a) => hauptStelle(a, quellen, aktuell)),
    ...aktuell.stellen.filter((s) => !s.haupt),
  ].map(nur);
}

// Quellen, die diesen Zähler ablesen könnten. `vorschlag`: Der Zähler wird wohl abgelesen und nicht von einem eigenen
// Gerät nachgemessen.
export const kandidaten = (
  stelle: Stelle,
  quellen: SourceConfig[],
): Array<{ id: string; label: string; vorschlag: boolean }> =>
  quellen
    .filter((q) => zaehlerArt(q) === stelle.art && (q.role !== "grid42c" || !stelle.haupt))
    .map((q) => ({
      id: q.id,
      label: q.label || q.id,
      vorschlag:
        stelle.haupt &&
        (q.role !== "grid" ||
          (hat(q, "gridInTotal") &&
            !(q.fields ?? []).some((f) => /^(em|emdata|em1|em1data|switch|pm1|emeters?)\b/.test(f.jsonPath ?? "")))),
    }));

// Alle eingetragenen Zähler einer Messstelle, der älteste zuerst. Ohne Angabe die aller Messstellen.
export const geraete = (stelle?: string): Zaehlgeraet[] =>
  bestand()
    .liste.filter((g) => !stelle || g.stelle === stelle)
    .sort(
      (a, b) =>
        (a.ausbau ?? "9999").localeCompare(b.ausbau ?? "9999") || (a.einbau ?? "").localeCompare(b.einbau ?? ""),
    );

// Weitere Messstelle anlegen, etwa für einen Gartenwasserzähler.
export function neueStelle(name: unknown, art: unknown): Stelle {
  const bezeichnung = txt(name, 60);
  const zaehlerArt = ARTEN.find((x) => x === art);
  if (!bezeichnung || !zaehlerArt) throw new Error("Gib einen Namen und die Art des Zählers an.");
  const stelle: Stelle = {
    id: `mess_${Date.now().toString(36)}`,
    name: bezeichnung,
    art: zaehlerArt,
    einheit: zaehlerArt === "wasser" || zaehlerArt === "gas" ? "m³" : zaehlerArt === "sonstiges" ? "" : "kWh",
    werke: zaehlerArt === "strom" ? ["bezug"] : ["stand"],
    quellen: [],
    haupt: false,
  };

  schreib({ stellen: [...bestand().stellen, stelle] });
  return stelle;
}

// Weitere Messstelle samt ihren Zählern löschen. Den Zähler am Hausanschluss gibt es immer.
export function loescheStelle(id: string): boolean {
  const b = bestand();
  const da = b.stellen.find((s) => s.id === id);
  if (!da || da.haupt) return false;
  schreib({ stellen: b.stellen.filter((s) => s !== da), liste: b.liste.filter((g) => g.stelle !== id) });
  return true;
}

// Festlegen, welche Quellen den Zähler ablesen. Jede Quelle liest höchstens einen. Wechsel, die ihr Stand schon
// enthält, gelten als verrechnet.
export function setzeQuellen(stelle: Stelle, ids: unknown): void {
  if (!Array.isArray(ids)) return;
  const quellenIds = [...new Set(ids.filter((x): x is string => typeof x === "string" && KENNUNG.test(x)))];
  const aktuell = bestand();
  const vorher = aktuell.stellen.find((x) => x.id === stelle.id)?.quellen ?? [];
  const rest = aktuell.stellen
    .filter((x) => x.id !== stelle.id)
    .map((x) => ({ ...x, quellen: x.quellen.filter((y) => !quellenIds.includes(y)) }));
  schreib({ stellen: [...rest, { ...stelle, quellen: quellenIds }] });
  for (const id of quellenIds) {
    if (!vorher.includes(id)) {
      for (const w of stelle.werke) {
        const z = zustand(id, w);
        if (z) schonVerrechnet(id, w, z.roh);
      }
    }
  }
}

const schonVerrechnet = (quelle: string, w: Werk, roh: number) => {
  for (const x of wechselVon(quelle, w)) if (gehoertZumNeuen(roh, x.ende, x.anfang)) erledige(x.id, w, quelle);
};

// Einträge bis v822: `stelle` war die Quelle. Die mit den meisten Einträgen je Art wird zum Zähler am Hausanschluss,
// andere bleiben eigene Zähler.
function ausAlt(daten: { liste?: unknown; stellen?: unknown; erledigt?: unknown }): Bestand {
  const geraete: Zaehlgeraet[] = Array.isArray(daten.liste) ? daten.liste : [];
  const hand: Stelle[] = (Array.isArray(daten.stellen) ? daten.stellen : []).map((s: any) => ({
    id: s.id,
    name: s.name,
    art: s.art,
    einheit: s.einheit ?? "",
    werke: Array.isArray(s.werke) ? s.werke : ["stand"],
    quellen: [],
    haupt: false,
  }));

  const quellen = db.loadSources() as SourceConfig[];
  const stellen = [...hand];
  const neu = new Map<string, string>();
  const zahl = (id: string) => geraete.filter((g) => g.stelle === id).length;
  const ids = [...new Set(geraete.map((g) => g.stelle))]
    .filter((id) => !hand.some((s) => s.id === id))
    .sort((a, b) => zahl(b) - zahl(a));

  for (const id of ids) {
    const quelle = quellen.find((s) => s.id === id);
    const art = quelle ? zaehlerArt(quelle) : null;
    const werke = WERKE.filter((w) =>
      geraete.some((g) => g.stelle === id && (g.anfang?.[w] != null || g.ende?.[w] != null)),
    );
    if (
      quelle &&
      art &&
      art !== "sonstiges" &&
      quelle.role !== "grid42c" &&
      !stellen.some((s) => s.id === hausId(art))
    ) {
      neu.set(id, hausId(art));
      stellen.push({ id: hausId(art), name: NAME[art], art, einheit: "", werke, quellen: [id], haupt: true });
    } else {
      stellen.push({
        id,
        name: quelle?.label || "Früherer Zähler",
        art: art ?? "sonstiges",
        einheit: art === "wasser" || art === "gas" ? "m³" : art ? "kWh" : "",
        werke: werke.length ? werke : art === "strom" ? ["bezug"] : ["stand"],
        quellen: quelle ? [id] : [],
        haupt: false,
      });
    }
  }

  return {
    version: 2,
    stellen,
    liste: geraete.map((g) => ({ ...g, stelle: neu.get(g.stelle) ?? g.stelle })),
    erledigt: (Array.isArray(daten.erledigt) ? daten.erledigt : []).flatMap((x: unknown) => {
      const [id, w] = String(x).split("|");
      const g = geraete.find((y) => y.id === id);
      return g ? [`${id}|${w}|${g.stelle}`] : [];
    }),
  };
}

function pruefe(eingabe: any, stelle: Stelle): Zaehlgeraet {
  const tag = (wert: unknown, was: string): string | null => {
    if (wert == null || wert === "") return null;
    const text = String(wert);
    if (
      !TAG.test(text) ||
      Number.isNaN(Date.parse(`${text}T12:00:00Z`)) ||
      new Date(`${text}T12:00:00Z`).toISOString().slice(0, 10) !== text
    ) {
      throw new Error(`Das ${was} ist ungültig.`);
    }

    return text;
  };

  const staende = (werte: any): Staende =>
    Object.fromEntries(
      stelle.werke.flatMap((w) => {
        const r = werte?.[w];
        if (r == null || r === "") return [];
        const n = Number(r);
        if (typeof r === "object" || !Number.isFinite(n) || n < 0) {
          throw new Error("Ein Zählerstand ist keine gültige Zahl.");
        }
        return [[w, n]];
      }),
    );

  const geraet: Zaehlgeraet = {
    id: KENNUNG.test(String(eingabe?.id ?? ""))
      ? String(eingabe.id)
      : `z_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
    stelle: stelle.id,
    nummer: txt(eingabe?.nummer, 60),
    betreiber: txt(eingabe?.betreiber, 80),
    einbau: tag(eingabe?.einbau, "Einbaudatum"),
    ausbau: tag(eingabe?.ausbau, "Ausbaudatum"),
    anfang: staende(eingabe?.anfang),
    ende: staende(eingabe?.ende),
    notiz: txt(eingabe?.notiz, 300),
  };

  if (geraet.einbau && geraet.ausbau && geraet.einbau > geraet.ausbau)
    throw new Error("Der Ausbau liegt vor dem Einbau.");
  for (const w of stelle.werke) {
    if (geraet.anfang[w] != null && geraet.ende[w] != null && geraet.ende[w]! < geraet.anfang[w]!) {
      throw new Error("Der Endstand ist kleiner als der Anfangsstand.");
    }
  }

  return geraet;
}

// Zähler anlegen oder ändern. Wirft mit verständlicher Meldung bei unbrauchbaren Angaben.
export function speichereGeraet(eingabe: any, stelle: Stelle): Zaehlgeraet {
  const geraet = pruefe(eingabe, stelle);
  const geraete = bestand().liste;
  if (!geraet.ausbau && geraete.some((y) => y.stelle === stelle.id && y.id !== geraet.id && !y.ausbau)) {
    throw new Error(
      "Hier ist schon ein Zähler eingebaut. Trage zuerst dessen Ausbau ein oder nutze „Zähler gewechselt“.",
    );
  }

  schreib({ liste: [...geraete.filter((y) => y.id !== geraet.id), geraet] });
  setzeQuellen(stelle, eingabe?.quellen);
  return geraet;
}

// Zähler aus der Liste löschen.
export function loescheGeraet(id: string): boolean {
  const l = bestand().liste;
  const n = l.filter((g) => g.id !== id);
  if (n.length === l.length) return false;
  schreib({ liste: n });
  return true;
}

// Zählerwechsel an einem Stichtag: Der alte Zähler bekommt Ausbau und Endstand, der neue beginnt am selben Tag. War der
// alte noch nicht eingetragen, wird er angelegt. Hat FLUX den neuen Zähler schon gelesen, ist der Sprung bereits
// verarbeitet.
export function wechsle(stelle: Stelle, eingabe: any): { alt: Zaehlgeraet; neu: Zaehlgeraet } {
  const tag = String(eingabe?.tag ?? "");
  const geraete = bestand().liste;
  const geraet = geraete.find((g) => g.stelle === stelle.id && !g.ausbau);
  if (!TAG.test(tag)) throw new Error("Gib den Tag des Wechsels an.");
  if (tag > heute()) {
    throw new Error("Der Wechsel liegt in der Zukunft. Trage ihn ein, sobald der neue Zähler eingebaut ist.");
  }
  const alt = pruefe({ ...(geraet ?? {}), ausbau: tag, ende: eingabe?.ende }, stelle);
  const neu = pruefe(
    {
      nummer: eingabe?.nummer,
      betreiber: eingabe?.betreiber ?? geraet?.betreiber,
      einbau: tag,
      anfang: eingabe?.anfang,
      notiz: eingabe?.notiz,
    },
    stelle,
  );
  const fehlt = stelle.werke.filter((w) => alt.ende[w] == null || neu.anfang[w] == null);
  if (fehlt.length === stelle.werke.length) {
    throw new Error("Gib den Endstand des alten und den Anfangsstand des neuen Zählers an.");
  }
  if (geraete.some((g) => g.stelle === stelle.id && g.id !== alt.id && g.ausbau && g.ausbau > tag)) {
    throw new Error("Zu dieser Messstelle ist schon ein späterer Wechsel eingetragen.");
  }
  schreib({ liste: [...geraete.filter((g) => g.id !== alt.id), alt, neu] });
  setzeQuellen(stelle, eingabe?.quellen);
  for (const id of bestand().stellen.find((y) => y.id === stelle.id)?.quellen ?? []) {
    for (const w of stelle.werke) {
      const z = zustand(id, w);
      if (z) schonVerrechnet(id, w, z.roh);
    }
    behoben(`zaehlersprung:${id}`);
  }

  return { alt, neu };
}

// Alle Wechsel des Zählers, den diese Quelle abliest, ältester zuerst. Es zählen nur solche, zu denen beide Stände
// bekannt sind.
export function wechselVon(quelle: string, werk: Werk): Wechsel[] {
  const stelle = bestand().stellen.find((x) => x.quellen.includes(quelle));
  if (!stelle) return [];
  const geraeteListe = geraete(stelle.id);
  return geraeteListe.slice(1).flatMap((neu, i) => {
    const e = geraeteListe[i].ende[werk];
    const a = neu.anfang[werk];
    const tag = geraeteListe[i].ausbau;
    return tag && e != null && a != null ? [{ id: neu.id, tag, ende: e, anfang: a }] : [];
  });
}

// ---- Fortlaufender Stand ----------------------------------------------------------
interface Lauf {
  roh: number;
  ts: number;
  versatz: number;
  gesichert: number;
  verdacht?: { roh: number; seit: number };
  tief?: { alt: number; seit: number };
}

const laeufe = new Map<string, Lauf>();
const HALTEN = 120_000;
const KWH_JE_H = 100; // 100 kW Dauerleistung schafft kein Hausanschluss
const key = (id: string, w: Werk, x: string) => `zaehler.${x}.${id}.${w}`;

function zustand(id: string, werk: Werk): Lauf | null {
  const schluessel = `${id}|${werk}`;
  const lauf = laeufe.get(schluessel);
  if (lauf) return lauf;
  const roh = db.getReset(key(id, werk, "roh"), -1);
  if (roh < 0) return null;
  const neuerLauf: Lauf = {
    roh,
    ts: db.getReset(key(id, werk, "ts"), 0),
    versatz: db.getReset(key(id, werk, "versatz"), 0),
    gesichert: 0,
  };

  laeufe.set(schluessel, neuerLauf);
  return neuerLauf;
}

const gehoertZumNeuen = (roh: number, ende: number, anfang: number): boolean =>
  Math.abs(roh - anfang) < Math.abs(roh - ende);

const erledige = (id: string, w: Werk, quelle: string) => {
  const l = bestand().erledigt;
  const k = `${id}|${w}|${quelle}`;
  if (!l.includes(k)) schreib({ erledigt: [...l, k].slice(-400) });
};

// Gespeicherten Zustand vergessen, damit er neu aus der Datenbank gelesen wird. Nur für Tests und nach dem Einspielen
// einer Sicherung.
export const vergissLaeufe = (): void => laeufe.clear();

const SEITE: Record<ZaehlerArt, string> = {
  strom: "energiekosten",
  sonstiges: "energiekosten",
  wasser: "wassertarif",
  gas: "brennstofftarif",
  waerme: "brennstofftarif",
};

const TITEL: Record<string, string> = {
  energiekosten: "Stromtarif & Zähler",
  wassertarif: "Wassertarif & Zähler",
  brennstofftarif: "Brennstofftarif & Zähler",
};

const seiteVon = (id: string): string => {
  const q = (db.loadSources() as SourceConfig[]).find((s) => s.id === id);
  return SEITE[(q && zaehlerArt(q)) ?? "strom"];
};

const springt = (src: Pick<SourceConfig, "id" | "label">, von: number, auf: number) =>
  stoerung(`zaehlersprung:${src.id}`, {
    stufe: "warnung",
    ereignis: true,
    titel: `Der Zählerstand von „${src.label}“ ist gesprungen`,
    folge: "FLUX zählt ohne Lücke weiter. Was der Zähler während des Sprungs gezählt hat, kann fehlen.",
    tun: `Hat der Netzbetreiber oder Versorger den Zähler gewechselt? Dann trage das unter „${TITEL[seiteVon(src.id)]}“ ein. Hat nur dein Messgerät neu begonnen, ist nichts zu tun.`,
    detail: `von ${von.toFixed(1)} auf ${auf.toFixed(1)}`,
    seite: seiteVon(src.id),
  });

// Abgelesenen Stand in einen Stand umrechnen, der über Zählerwechsel hinweg weiterzählt. `wache`: Ein Sprung ohne
// eingetragenen Wechsel wird zwei Minuten lang zurückgehalten und dann ohne Verbrauch übernommen, dazu erscheint ein
// Hinweis. Ohne `wache` bleibt ein solcher Sprung sichtbar, dann prüft der Aufrufer selbst.
export function fortlaufend(
  src: Pick<SourceConfig, "id" | "label">,
  werk: Werk,
  roh: number,
  wache: boolean,
  jetzt = Date.now(),
): number {
  if (!Number.isFinite(roh) || roh < 0) return roh;
  const schluessel = `${src.id}|${werk}`;
  let lauf = zustand(src.id, werk);
  const sichere = (sofort: boolean) => {
    if (!sofort && jetzt - lauf!.gesichert < 60_000) return;
    lauf!.gesichert = jetzt;
    db.setReset(key(src.id, werk, "roh"), lauf!.roh);
    db.setReset(key(src.id, werk, "ts"), lauf!.ts);
    db.setReset(key(src.id, werk, "versatz"), lauf!.versatz);
  };

  if (!lauf) {
    if (roh === 0) return roh;
    lauf = { roh, ts: jetzt, versatz: 0, gesichert: 0 };
    laeufe.set(schluessel, lauf);
    sichere(true);
    schonVerrechnet(src.id, werk, roh);
    return roh;
  }

  const weiter = (sofort = false) => {
    lauf!.roh = roh;
    lauf!.ts = jetzt;
    delete lauf!.verdacht;
    sichere(sofort);
    return roh + lauf!.versatz;
  };

  const halt = () => lauf!.roh + lauf!.versatz;
  if (roh === lauf.roh) return weiter();
  const plausibel =
    roh >= lauf.roh - 0.01 && roh - lauf.roh <= 5 + (Math.max(0, jetzt - lauf.ts) / 3_600_000) * KWH_JE_H;
  const offen =
    plausibel && roh - lauf.roh < 1
      ? undefined
      : wechselVon(src.id, werk).find(
          (x) =>
            x.tag <= heute() &&
            !bestand().erledigt.includes(`${x.id}|${werk}|${src.id}`) &&
            gehoertZumNeuen(roh, x.ende, x.anfang),
        );

  if (offen) {
    // Der neue Zähler meldet sich zum ersten Mal: Rest des alten und Beginn des neuen zählen mit.
    erledige(offen.id, werk, src.id);
    lauf.versatz = Math.max(lauf.versatz + offen.ende - offen.anfang, halt() - roh);
    behoben(`zaehlersprung:${src.id}`);
    db.addLog(db.LOG_LEVELS.info, "zaehler", `„${src.label}“: neuer Zähler erkannt, gezählt wird ohne Lücke weiter.`);
    return weiter(true);
  }

  if (!wache) {
    // Kameras lesen sich auch mal falsch ab. Erst wenn der Stand lange unten bleibt, war es wohl ein Wechsel.
    if (lauf.tief && roh >= lauf.tief.alt - 0.01) {
      delete lauf.tief;
    } else if (!lauf.tief && roh > 0 && roh < lauf.roh - 1) {
      lauf.tief = { alt: lauf.roh, seit: jetzt };
    }

    if (lauf.tief && jetzt - lauf.tief.seit > 1_800_000) {
      springt(src, lauf.tief.alt, roh);
      delete lauf.tief;
    }
    return weiter();
  }

  if (plausibel) return weiter();
  if (roh < lauf.roh && lauf.roh - roh < 1) return halt(); // Rundung
  if (roh === 0) return halt(); // fast immer ein Aussetzer, kein neuer Zähler
  const verdacht = lauf.verdacht;
  if (!verdacht || Math.abs(roh - verdacht.roh) > 5 + ((jetzt - verdacht.seit) / 3_600_000) * KWH_JE_H) {
    lauf.verdacht = { roh, seit: jetzt };
    return halt();
  }
  if (jetzt - verdacht.seit < HALTEN) return halt();
  springt(src, lauf.roh, roh);
  lauf.versatz = halt() - roh;
  return weiter(true);
}

// Zuletzt abgelesener Stand, wie er auf dem Zähler steht. null, solange nichts gelesen wurde.
export const letzterStand = (id: string, w: Werk): { stand: number; ts: number } | null => {
  const z = zustand(id, w);
  return z ? { stand: z.roh, ts: z.ts } : null;
};

// Ablesungen von Hand über Wechsel hinweg in eine fortlaufende Reihe bringen. Am Tag des Wechsels kommt ein Punkt dazu,
// damit sich der Verbrauch davor und danach richtig verteilt.
export function ueberWechsel(
  quelle: string,
  ablesungen: Array<{ tag: string; stand: number }>,
): Array<{ tag: string; stand: number }> {
  const wechsel = wechselVon(quelle, "stand");
  if (!wechsel.length) return ablesungen;
  const neu = (x: { tag: string; stand: number }, y: Wechsel) =>
    x.tag > y.tag || (x.tag === y.tag && gehoertZumNeuen(x.stand, y.ende, y.anfang));
  const out = ablesungen.map((x) => ({
    tag: x.tag,
    stand: x.stand + wechsel.reduce((n, y) => n + (neu(x, y) ? y.ende - y.anfang : 0), 0),
  }));
  wechsel.forEach((y, i) => {
    if (!out.some((x) => x.tag === y.tag) && out.some((x) => x.tag < y.tag) && out.some((x) => x.tag > y.tag)) {
      out.push({ tag: y.tag, stand: y.ende + wechsel.slice(0, i).reduce((n, v) => n + v.ende - v.anfang, 0) });
    }
  });

  return out.sort((a, b) => a.tag.localeCompare(b.tag));
}

// ---- Sicherung ---------------------------------------------------------------------
// Alles Eingetragene für die Datei unter „Import / Export“.
export const sichern = (): Bestand => bestand();

// Gesicherte Zähler einlesen, auch aus Dateien bis v822. Unbrauchbare Einträge fallen weg.
export function einlesen(daten: any): void {
  if (!daten || !Array.isArray(daten.liste)) return;
  const liste = daten.liste.slice(0, 500).flatMap((g: any): Zaehlgeraet[] => {
    if (!KENNUNG.test(String(g?.stelle))) return [];
    try {
      return [
        pruefe(g, { id: g.stelle, name: "", art: "sonstiges", einheit: "", werke: WERKE, quellen: [], haupt: false }),
      ];
    } catch {
      return [];
    }
  });

  const stellen = (Array.isArray(daten.stellen) ? daten.stellen : [])
    .filter((s: any) => KENNUNG.test(String(s?.id)) && txt(s?.name, 60))
    .slice(0, 100)
    .map((roh: any): Stelle => ({
      id: roh.id,
      name: txt(roh.name, 60),
      art: ARTEN.includes(roh.art) ? roh.art : "sonstiges",
      einheit: txt(roh.einheit, 10),
      werke: ((w) => (w.length ? w : ["stand" as Werk]))(
        WERKE.filter((w) => Array.isArray(roh.werke) && roh.werke.includes(w)),
      ),
      quellen: (Array.isArray(roh.quellen) ? roh.quellen : []).filter((x: unknown) => KENNUNG.test(String(x))),
      haupt: roh.haupt === true,
    }));

  const erledigt = (Array.isArray(daten.erledigt) ? daten.erledigt : [])
    .filter((x: unknown) => typeof x === "string")
    .slice(-400);
  db.setSettingRaw(
    SCHLUESSEL,
    JSON.stringify(
      daten.version === 2 ? { version: 2, stellen, liste, erledigt } : ausAlt({ liste, stellen, erledigt }),
    ),
  );
  vergissLaeufe();
}
