// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Warmwasserspeicher und Warmwassererzeuger: Was gibt es in diesem Haus, und wie wird daraus Wärme berechnet?
// Alle Seiten (Warmwasser, Rückblick, Liveansicht) fragen hier nach.
import * as db from "./db.js";
import { evalFormula } from "./formula.js";
import type { SourceConfig, WwArt } from "./sources.js";
import { alleFelder } from "./zuordnung.js";
import { bestaetigt, geladeneSpeicher, teilZu, versorgt } from "./anlage/stand.js";
import type { Art, Teil } from "./anlage/modell.js";

// ---- Erzeuger ------------------------------------------------------------------
// Vorgabe der Leistung, ab der ein Gerät als laufend zählt. Sie liegt über der Bereitschaft und unter dem Betrieb.
export const ARTEN: Record<WwArt, { label: string; abW: number }> = {
  wp: { label: "Wärmepumpe", abW: 100 },
  heizstab: { label: "Heizstab", abW: 20 },
  solar: { label: "Solarthermie", abW: 6 },
  gas: { label: "Gasheizung", abW: 25 },
  oel: { label: "Ölheizung", abW: 50 },
  fernwaerme: { label: "Fernwärme", abW: 10 },
  sonstig: { label: "Anderer Erzeuger", abW: 50 },
  dle: { label: "Durchlauferhitzer", abW: 100 },
  direkt: { label: "Elektrische Direktheizung", abW: 30 },
};

// Aus einer Kilowattstunde Strom wird bei ihnen eine Kilowattstunde Wärme.
export const REIN_ELEKTRISCH: WwArt[] = ["heizstab", "dle", "direkt"];
const heishamon = (s: SourceConfig) => s.wpAnbindung === "heishamon" || s.wpAnbindung === "heishamon-mqtt";

// Wie erzeugt diese Quelle Wärme? null, wenn sie keine erzeugt.
export function wwArt(s: SourceConfig): WwArt | null {
  if (s.wwArt) return s.wwArt === "nein" || !ARTEN[s.wwArt] ? null : s.wwArt;
  if (s.deviceType === "heatpump") return "wp";
  if (s.deviceType === "heater") return "heizstab";
  return null; // Solarthermie und Kessel wählt der Nutzer bei der Quelle
}

export interface WwGeraet {
  id: string;
  art: WwArt;
  abW: number;
  auchHeizung: boolean;
  warmwasser: boolean;
  ausModell: boolean;
  ueberModus: boolean;
  mitWaerme: boolean;
  aktiv: boolean;
}

// `ueberModus`: Die Wärmepumpe meldet selbst, wann sie Warmwasser macht. Sonst entscheidet die Leistung.
// Was ein Gerät versorgt, sagt zuerst das bestätigte Anlagenmodell, sonst die Einstellung an der Verbindung. Auch die
// Art kommt aus dem Modell, wenn die Verbindung sie offen lässt.
const ART_AUS: Partial<Record<Art, WwArt>> = {
  waermepumpe: "wp",
  wwwp: "wp",
  heizstab: "heizstab",
  solarthermie: "solar",
  fernwaerme: "fernwaerme",
  ofen: "sonstig",
  bhkw: "sonstig",
  anderes: "sonstig",
  durchlauferhitzer: "dle",
  direktheizung: "direkt",
};

const artAus = (t: Teil): WwArt | null => {
  if (t.art === "kessel") {
    return ["gas", "fluessiggas"].includes(String(t.werte.brennstoff))
      ? "gas"
      : t.werte.brennstoff === "oel"
        ? "oel"
        : "sonstig";
  }

  if (t.art === "durchlauferhitzer" && t.werte.energie === "gas") return null;
  return ART_AUS[t.art] ?? null;
};

// Alle Quellen, die Wärme erzeugen, mit dem, was sie versorgen.
export function waermeerzeuger(quellen: SourceConfig[] = db.loadSources()): WwGeraet[] {
  const a = bestaetigt();
  return quellen.flatMap((s) => {
    const t = a ? teilZu(a, s.id) : undefined;
    const art = wwArt(s) ?? (t && s.role === "consumer" && !s.subordinateOf ? artAus(t) : null);
    if (!art) return [];
    const v = t ? versorgt(a!, t) : null;
    const abW = Number(s.wwAbW) > 0 ? Number(s.wwAbW) : ARTEN[art].abW;
    return [
      {
        id: s.id,
        art,
        abW,
        auchHeizung: v ? v.heizung : s.wwAuchHeizung === true || art === "direkt",
        warmwasser: v ? v.warmwasser : art !== "direkt" && s.wwArt !== "nein",
        ausModell: !!v,
        ueberModus: s.deviceType === "heatpump" && (heishamon(s) || !s.wwArt),
        mitWaerme: alleFelder(s).some((x) => x.metric === "heatTotal"),
        aktiv: s.enabled !== false,
      },
    ];
  });
}

// Nur die Erzeuger von Warmwasser.
export const erzeuger = (quellen: SourceConfig[] = db.loadSources()): WwGeraet[] =>
  waermeerzeuger(quellen).filter((g) => g.warmwasser);

// ---- Speicher ------------------------------------------------------------------
// Bis v765 galt für alle diese Formel (Vaillant VIH S 300, 289 Liter, lineare Schichtung). Anlagen, die damals schon
// einen Speicher hatten, behalten sie, bis jemand das Volumen einträgt.
const FORMEL_ALT = "0.2295 * T_u + 0.1068 * T_o - 6.724";
const ALTBESTAND = "wwAltbestand";
const istTank = (s: SourceConfig) => s.role === "waterTank";

if (db.getSettingRaw(ALTBESTAND) == null) {
  db.setSettingRaw(ALTBESTAND, db.loadSources().some((s) => istTank(s) && !s.speicherLiter) ? "1" : "0");
}

const WH_JE_LITER_K = 1.163,
  VOLL_C = 60;

export interface Speicher {
  id: string | null;
  label: string;
  warmwasser: boolean;
  da: boolean;
  liter: number | null;
  bezugC: number;
  formel: string | null;
  herkunft: "volumen" | "alt" | "fehlt";
  vollKwh: number;
}

// Welcher Speicher ist gemeint, wenn niemand einen nennt? Der erste mit Warmwasser. Ein Puffer mit Heizungswasser ist
// es nur, wenn es sonst keinen gibt.
function hauptspeicher(quellen: SourceConfig[]): SourceConfig | undefined {
  const h = db.tankSourceId();
  const da = quellen
    .filter(istTank)
    .sort(
      (x, y) => Number(y.enabled !== false) - Number(x.enabled !== false) || Number(y.id === h) - Number(x.id === h),
    );

  return da.length > 1 ? (da.find((s) => s.enabled !== false && rechneSpeicher(s).warmwasser) ?? da[0]) : da[0];
}

// Alle Speicher mit Fühlern, der Hauptspeicher zuerst.
export const speicherListe = (quellen: SourceConfig[] = db.loadSources()): Speicher[] => {
  const h = hauptspeicher(quellen)?.id;
  return quellen
    .filter((s) => istTank(s) && s.enabled !== false)
    .sort((x, y) => Number(y.id === h) - Number(x.id === h))
    .map(rechneSpeicher);
};

// Ein Speicher nach Kennung, sonst der Hauptspeicher.
export function speicher(quellen: SourceConfig[] = db.loadSources(), id?: string | null): Speicher {
  return rechneSpeicher(
    (id ? quellen.find((s) => istTank(s) && s.id === id && s.enabled !== false) : undefined) ?? hauptspeicher(quellen),
  );
}

// In welchen Speicher heizt ein Gerät? Nur das Modell weiß das, sonst ist es der Hauptspeicher.
export function speicherVon(id: string, quellen: SourceConfig[] = db.loadSources()): Speicher {
  const a = bestaetigt();
  const t = a && teilZu(a, id);
  const z = t
    ? geladeneSpeicher(a, t).find((q) => quellen.some((s) => s.id === q && istTank(s) && s.enabled !== false))
    : undefined;
  return speicher(quellen, z);
}

function rechneSpeicher(t: SourceConfig | undefined): Speicher {
  const a = t ? bestaetigt() : null;
  const modell = a && t ? teilZu(a, t.id) : undefined;
  const ausModell = modell?.art === "speicher" && typeof modell.werte.liter === "number" ? modell.werte.liter : null;
  const liter = Number(t?.speicherLiter) > 0 ? Number(t!.speicherLiter) : ausModell && ausModell > 0 ? ausModell : null;
  const bezugC = t?.speicherBezugC != null && Number.isFinite(Number(t.speicherBezugC)) ? Number(t.speicherBezugC) : 20;
  const basis = {
    id: t?.id ?? null,
    label: t?.label ?? "",
    warmwasser: modell?.werte.inhalt !== "heizung" && modell?.werte.inhalt !== "eis",
    da: !!t && t.enabled !== false,
    liter,
    bezugC,
    vollKwh: liter ? Math.max(1, (liter * WH_JE_LITER_K * Math.max(5, VOLL_C - bezugC)) / 1000) : 12,
  };

  if (liter) {
    // Mittlere Temperatur bei gleichmäßigem Verlauf zwischen den Fühlern. Ohne Höhenangaben zählen beide gleich.
    const o = Number(t!.fuehlerObenPct);
    const u = Number(t!.fuehlerUntenPct);
    const mitHoehe = t!.fuehlerObenPct != null && t!.fuehlerUntenPct != null && o > u;
    const go = mitHoehe ? Math.min(1, Math.max(0, (50 - u) / (o - u))) : 0.5;
    const k = (liter * WH_JE_LITER_K) / 1000;
    return {
      ...basis,
      formel: `${(k * (1 - go)).toFixed(6)} * T_u + ${(k * go).toFixed(6)} * T_o - ${(k * bezugC).toFixed(6)}`,
      herkunft: "volumen",
    };
  }

  return db.getSettingRaw(ALTBESTAND) === "1"
    ? { ...basis, formel: FORMEL_ALT, herkunft: "alt" }
    : { ...basis, formel: null, herkunft: "fehlt" };
}

// Gibt es nur einen Fühler, gilt seine Temperatur für den ganzen Speicher.
export function speicherKwh(oben: number | null, unten: number | null, s = speicher()): number | null {
  const T_o = oben ?? unten;
  const T_u = unten ?? oben;
  if (!s.formel || T_o == null || T_u == null) return null;
  const r = evalFormula(s.formel, { T_u, T_o });
  return r.ok && r.value != null && Number.isFinite(r.value)
    ? s.herkunft === "volumen"
      ? Math.max(0, r.value)
      : r.value
    : null;
}

// ---- Wärmemengenzähler ---------------------------------------------------------
// Aus dem Zählerstand (kWh) wird die Wärme je Viertelstunde. Der letzte Stand liegt in der Datenbank, damit bei einem
// Neustart nichts verloren geht. Sprünge, die kein Hausanschluss leisten kann, zählen nicht.
const letzter = new Map<string, { stand: number; ts: number }>();
const MAX_KW = 100;

// Neuen Stand eines Wärmemengenzählers (kWh) auf die Viertelstunde `slot` buchen.
export function verarbeiteWaerme(id: string, stand: number, slot: string, jetzt = Date.now()): void {
  if (!Number.isFinite(stand) || stand <= 0) return;
  let vor = letzter.get(id);
  if (!vor) {
    const r = db.getLetzterWaermeStand(id);
    if (r) vor = { stand: r.stand, ts: new Date(r.ts).getTime() - 900_000 };
  }
  const kwh = vor ? stand - vor.stand : 0;
  if (vor && kwh === 0) return;
  letzter.set(id, { stand, ts: jetzt });
  db.addWaermeViertelstunde(
    slot,
    id,
    vor && kwh > 0 && kwh <= MAX_KW * Math.max(0.25, (jetzt - vor.ts) / 3600_000) ? kwh : 0,
    stand,
  );
}
