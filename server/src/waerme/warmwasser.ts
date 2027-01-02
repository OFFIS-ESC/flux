// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Warmwasserspeicher und Warmwassererzeuger: Was gibt es in diesem Haus, und wie wird daraus Wärme berechnet?
// Alle Seiten (Warmwasser, Rückblick, Liveansicht) fragen hier nach.
import * as db from "../db.js";
import { evalFormula } from "../regeln/formula.js";
import type { SourceConfig, WwArt } from "../quellen/sources.js";
import { alleFelder } from "../quellen/zuordnung.js";
import { bestaetigt, geladeneSpeicher, teilZu, versorgt } from "../anlage/stand.js";
import type { Art, Teil } from "../gemeinsam/anlage/modell.js";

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

const artAus = (teil: Teil): WwArt | null => {
  if (teil.art === "kessel") {
    return ["gas", "fluessiggas"].includes(String(teil.werte.brennstoff))
      ? "gas"
      : teil.werte.brennstoff === "oel"
        ? "oel"
        : "sonstig";
  }

  if (teil.art === "durchlauferhitzer" && teil.werte.energie === "gas") return null;
  return ART_AUS[teil.art] ?? null;
};

// Alle Quellen, die Wärme erzeugen, mit dem, was sie versorgen.
export function waermeerzeuger(quellen: SourceConfig[] = db.loadSources()): WwGeraet[] {
  const anlage = bestaetigt();
  return quellen.flatMap((quelle) => {
    const teil = anlage ? teilZu(anlage, quelle.id) : undefined;
    const art = wwArt(quelle) ?? (teil && quelle.role === "consumer" && !quelle.subordinateOf ? artAus(teil) : null);
    if (!art) return [];
    const versorgung = teil ? versorgt(anlage!, teil) : null;
    const abW = Number(quelle.wwAbW) > 0 ? Number(quelle.wwAbW) : ARTEN[art].abW;
    return [
      {
        id: quelle.id,
        art,
        abW,
        auchHeizung: versorgung ? versorgung.heizung : quelle.wwAuchHeizung === true || art === "direkt",
        warmwasser: versorgung ? versorgung.warmwasser : art !== "direkt" && quelle.wwArt !== "nein",
        ausModell: !!versorgung,
        ueberModus: quelle.deviceType === "heatpump" && (heishamon(quelle) || !quelle.wwArt),
        mitWaerme: alleFelder(quelle).some((x) => x.metric === "heatTotal"),
        aktiv: quelle.enabled !== false,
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

function rechneSpeicher(quelle: SourceConfig | undefined): Speicher {
  const anlage = quelle ? bestaetigt() : null;
  const modell = anlage && quelle ? teilZu(anlage, quelle.id) : undefined;
  const ausModell = modell?.art === "speicher" && typeof modell.werte.liter === "number" ? modell.werte.liter : null;
  const liter =
    Number(quelle?.speicherLiter) > 0 ? Number(quelle!.speicherLiter) : ausModell && ausModell > 0 ? ausModell : null;
  const bezugC =
    quelle?.speicherBezugC != null && Number.isFinite(Number(quelle.speicherBezugC))
      ? Number(quelle.speicherBezugC)
      : 20;
  const basis = {
    id: quelle?.id ?? null,
    label: quelle?.label ?? "",
    warmwasser: modell?.werte.inhalt !== "heizung" && modell?.werte.inhalt !== "eis",
    da: !!quelle && quelle.enabled !== false,
    liter,
    bezugC,
    vollKwh: liter ? Math.max(1, (liter * WH_JE_LITER_K * Math.max(5, VOLL_C - bezugC)) / 1000) : 12,
  };

  if (liter) {
    // Mittlere Temperatur bei gleichmäßigem Verlauf zwischen den Fühlern. Ohne Höhenangaben zählen beide gleich.
    const oben = Number(quelle!.fuehlerObenPct);
    const unten = Number(quelle!.fuehlerUntenPct);
    const mitHoehe = quelle!.fuehlerObenPct != null && quelle!.fuehlerUntenPct != null && oben > unten;
    const anteilOben = mitHoehe ? Math.min(1, Math.max(0, (50 - unten) / (oben - unten))) : 0.5;
    const kwhJeGrad = (liter * WH_JE_LITER_K) / 1000;
    return {
      ...basis,
      formel: `${(kwhJeGrad * (1 - anteilOben)).toFixed(6)} * T_u + ${(kwhJeGrad * anteilOben).toFixed(6)} * T_o - ${(kwhJeGrad * bezugC).toFixed(6)}`,
      herkunft: "volumen",
    };
  }

  return db.getSettingRaw(ALTBESTAND) === "1"
    ? { ...basis, formel: FORMEL_ALT, herkunft: "alt" }
    : { ...basis, formel: null, herkunft: "fehlt" };
}

// Gibt es nur einen Fühler, gilt seine Temperatur für den ganzen Speicher.
export function speicherKwh(oben: number | null, unten: number | null, quelle = speicher()): number | null {
  const T_o = oben ?? unten;
  const T_u = unten ?? oben;
  if (!quelle.formel || T_o == null || T_u == null) return null;
  const ergebnis = evalFormula(quelle.formel, { T_u, T_o });
  return ergebnis.ok && ergebnis.value != null && Number.isFinite(ergebnis.value)
    ? quelle.herkunft === "volumen"
      ? Math.max(0, ergebnis.value)
      : ergebnis.value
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
