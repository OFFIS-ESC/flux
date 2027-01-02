// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Multikriterielle Fahrplanoptimierung für die Wärmepumpe (Stufe 1).
//
// Problem: Über 24 Stunden-Slots entscheiden, in welchen die WP läuft (binär x_h),
// sodass eine gewichtete Zielfunktion aus Kosten, CO₂ und Effizienz minimal wird –
// unter Einhaltung der Mindest-Gesamtlaufzeit und (Stufe 1) eines zusammenhängenden
// Blocks. Gelöst als Mixed-Integer-Linear-Program mit HiGHS (global optimal).
//
// Die Zielfunktion arbeitet mit SLOT-KOSTEN je Stunde: sind in Slot h aktiv, kostet
// das pro Kriterium einen Beitrag. Die Kriterien werden auf zwei Arten vergleichbar
// gemacht (per Flag normierung):
//   - "euro":   Monetarisierung. Kosten = Bezugspreis·kWh; CO₂ = Intensität·kWh·CO₂-Preis;
//               Effizienz = Mehr-Stromkosten durch schlechteren COP. Alles in €.
//   - "minmax": jedes Kriterium je Tag auf [0,1] skaliert (bester/schlechtester Slot).
// Die einstellbaren Gewichte w_* multiplizieren den jeweiligen Kriterienbeitrag.

import { meldungVon } from "../gemeinsam/fehlermeldung.js";
import highsLoader from "highs";

export type Normierung = "euro" | "minmax";

export interface OptGewichte {
  kosten: number;
  co2: number;
  effizienz: number;
}

export interface OptParams {
  gewichte: OptGewichte;
  normierung: Normierung;
  co2PreisEurProKg: number; // Monetarisierung CO₂ (€/kg), nur bei "euro"
  leistungKw: number; // elektrische Leistung je aktivem Slot (kW)
  maxBloecke: number; // 1 = zusammenhängend; >1 erlaubt Aufteilung (Stufe 2)
  taktstrafe: number; // Zuschlag je zusätzlichem Einschaltvorgang (Stufe 2):
  // in "euro" in €, in "minmax" dimensionslos. Verhindert
  // grundloses Aufteilen; bildet den Materialverschleiß ab.
  minBlockH: number; // Mindestlänge eines zusammenhängenden Blocks (Stunden),
  // damit keine 1-Stunden-Schnipsel entstehen (0 = aus).
  slotDauerH: number; // Dauer eines Slots in Stunden: 1 = Stundenraster,
  // 0.25 = Viertelstundenraster (feinere Laufzeit-Abbildung).
}

export interface SlotInput {
  h: number;
  bezugsEurProKwh: number | null; // Strombezugspreis brutto (€/kWh)
  co2GPerKwh: number | null; // Netz-CO₂-Intensität (g/kWh)
  cop: number | null; // erwarteter COP in diesem Slot (für Effizienz)
  wallboxKw?: number | null; // prognostizierte Wallbox-Ladeleistung (kW), für die
  // auskommentierte Netzbezugsgrenzen-Vorlage
  // PV-Approximation: erwartete Autarkie dieser Stunde (0..1) und die Einspeise-
  // vergütung (€/kWh). Daraus werden effektive Kosten gebildet (s. slotBeitraege).
  autarkie?: number | null; // erwarteter Eigenverbrauchsanteil (0..1)
  einspeiseEurProKwh?: number | null; // entgangene Einspeisevergütung je kWh Eigenverbrauch
}

export interface OptErgebnis {
  ok: boolean;
  aktiveSlots: number[]; // Stunden, in denen die WP läuft
  startH: number | null; // erster aktiver Slot
  endH: number | null; // Ende (letzter aktiver Slot + 1)
  kostenEur: number; // erwartete effektive Kosten des Plans (€, mit PV-Opportunität)
  kostenBezugEur: number; // reine Netzbezugskosten ohne PV-Gutschrift (€, Obergrenze)
  co2Kg: number; // erwartete CO₂-Emissionen (kg)
  mittelCop: number | null; // mittlerer COP über die aktiven Slots
  zielwert: number; // Zielfunktionswert (einheitenlos bzw. €)
  bloecke: Array<{ startH: number; endH: number }>; // zusammenhängende Laufblöcke
  lpModell: string; // das generierte (oder übergebene) MILP im LP-Format
  solverStatus: string; // HiGHS-Status (Optimal, Infeasible, …)
  solverLog: string; // zusätzliche Solver-Ausgabe/Diagnose
  error?: string;
}

type Highs = Awaited<ReturnType<typeof highsLoader>>;
let highsInstanz: Highs | null = null;

async function getHighs(): Promise<Highs> {
  if (!highsInstanz) highsInstanz = await highsLoader();
  return highsInstanz;
}

// Slot-Beitrag je Kriterium (vor Gewichtung). Bei "euro" in €, bei "minmax" in [0,1].
function slotBeitraege(
  slots: SlotInput[],
  parameter: OptParams,
): {
  kosten: number[];
  co2: number[];
  eff: number[];
  gueltig: boolean[];
} {
  const anzahl = slots.length;
  const dtH = parameter.slotDauerH > 0 ? parameter.slotDauerH : 1; // Slot-Dauer in Stunden
  const kwh = parameter.leistungKw * dtH; // Energie je aktivem Slot (kWh)
  // Effektive Energiekosten je Slot unter Berücksichtigung der geschätzten PV-Autarkie:
  //   Anteil (1-A) kommt aus dem Netz  -> kostet den Bezugspreis
  //   Anteil A kommt aus PV/Speicher   -> kostet die ENTGANGENE Einspeisevergütung
  //                                       (Opportunitätskosten: die kWh hätte sonst
  //                                        eingespeist und vergütet werden können)
  // Fehlt die Autarkie-Schätzung, gilt A=0 (gesamte Energie aus dem Netz, wie bisher).
  const kostenRoh = slots.map((s) => {
    if (s.bezugsEurProKwh == null) return null;
    const a = Math.max(0, Math.min(1, s.autarkie ?? 0));
    const einspeise = s.einspeiseEurProKwh ?? 0;
    const effProKwh = (1 - a) * s.bezugsEurProKwh + a * einspeise;
    return effProKwh * kwh;
  });

  const co2Roh = slots.map((s) => (s.co2GPerKwh != null ? (s.co2GPerKwh / 1000) * kwh : null)); // kg
  // Effizienz: schlechterer COP => mehr Strom für dieselbe Wärme. Als Kriterium nehmen
  // wir den relativen Mehrverbrauch gegenüber dem besten COP des Tages. In "euro"
  // monetarisiert über den Bezugspreis des Slots (teurer Strom bei schlechtem COP
  // wiegt doppelt). Fehlt der COP, ist der Effizienz-Beitrag neutral (0).
  const copVals = slots.map((s) => s.cop).filter((c): c is number => c != null && c > 0);
  const copMax = copVals.length ? Math.max(...copVals) : null;
  const effRoh = slots.map((s) => {
    if (s.cop == null || s.cop <= 0 || copMax == null) return null;
    const mehrFaktor = copMax / s.cop - 1; // 0 = bester COP, >0 = schlechter
    if (parameter.normierung === "euro") {
      const preis = s.bezugsEurProKwh ?? 0;
      return mehrFaktor * kwh * preis; // € Mehrkosten durch Ineffizienz
    }
    return mehrFaktor; // roh (wird unten minmax-normiert)
  });

  const gueltig = slots.map((s) => s.bezugsEurProKwh != null || s.co2GPerKwh != null || s.cop != null);

  if (parameter.normierung === "minmax") {
    const norm = (arr: Array<number | null>): number[] => {
      const vals = arr.filter((v): v is number => v != null);
      if (vals.length === 0) return arr.map(() => 0);
      const lo = Math.min(...vals);
      const hi = Math.max(...vals);
      const span = hi - lo;
      return arr.map((v) => (v == null ? 0 : span > 0 ? (v - lo) / span : 0));
    };

    return { kosten: norm(kostenRoh), co2: norm(co2Roh), eff: norm(effRoh), gueltig };
  }

  // "euro": fehlende Werte als 0 (Kriterium greift dort nicht).
  const ohneLuecken = (arr: Array<number | null>): number[] => arr.map((v) => v ?? 0);
  void anzahl;
  return { kosten: ohneLuecken(kostenRoh), co2: ohneLuecken(co2Roh), eff: ohneLuecken(effRoh), gueltig };
}

// Baut das LP im CPLEX-LP-Format (HiGHS-kompatibel) und löst es.
export async function optimiereFahrplan(
  slots: SlotInput[],
  laufzeitH: number,
  parameter: OptParams,
  lpOverride?: string,
): Promise<OptErgebnis> {
  const leer: OptErgebnis = {
    ok: false,
    aktiveSlots: [],
    startH: null,
    endH: null,
    kostenEur: 0,
    kostenBezugEur: 0,
    co2Kg: 0,
    mittelCop: null,
    zielwert: 0,
    bloecke: [],
    lpModell: "",
    solverStatus: "",
    solverLog: "",
  };

  if (laufzeitH <= 0) return { ...leer, ok: true };
  const dtH = parameter.slotDauerH > 0 ? parameter.slotDauerH : 1;
  const nAktiv = Math.round(laufzeitH / dtH); // Anzahl aktiver Slots (à dtH Stunden)
  if (nAktiv <= 0) return { ...leer, ok: true };
  if (nAktiv >= slots.length) {
    // ganzer Tag aktiv -> trivial
    return bewerte(
      slots.map((_, i) => i),
      slots,
      parameter,
    );
  }

  const { kosten, co2, eff } = slotBeitraege(slots, parameter);
  const gewichte = parameter.gewichte;
  // Zielkoeffizient je Slot = gewichtete Summe der (ggf. normierten) Kriterien.
  const coef = slots.map((_, h) => gewichte.kosten * kosten[h] + gewichte.co2 * co2[h] + gewichte.effizienz * eff[h]);

  try {
    const slotzahl = slots.length;
    const highs = await getHighs();
    // Lesbare Variablennamen mit Uhrzeit des Slots: laeuft_HH_MM = WP läuft im Slot,
    // der um HH:MM beginnt (0/1); start_HH_MM = Einschaltvorgang zu diesem Zeitpunkt.
    const dtMin = Math.round(dtH * 60);
    const uhr = (i: number) => {
      const m = i * dtMin;
      return `${String(Math.floor(m / 60)).padStart(2, "0")}_${String(m % 60).padStart(2, "0")}`;
    };
    const varX = (i: number) => `laeuft_${uhr(i)}`;
    const varY = (i: number) => `start_${uhr(i)}`;
    // Einschalt-Indikatoren y_h werden gebraucht, sobald wir Blöcke zählen/bestrafen
    // oder eine Mindest-Blocklänge erzwingen.
    const brauchtY =
      (parameter.maxBloecke >= 1 && parameter.maxBloecke < slotzahl) ||
      parameter.taktstrafe > 0 ||
      parameter.minBlockH > 1;
    // LP im CPLEX-LP-Format mit Inline-Kommentaren (Backslash = Kommentar bis Zeilenende).
    // x_h = 1 bedeutet "WP läuft in Stunde h". y_h = 1 bedeutet "Einschaltvorgang in h".
    let modell = "\\ FLUX Fahrplanoptimierung (MILP) – automatisch generiert\n";
    modell += `\\ Slots: ${slotzahl} (je ${dtMin} min), benoetigte aktive Slots (Laufzeit): ${nAktiv}\n`;
    modell += `\\ Gewichte: Kosten=${gewichte.kosten} CO2=${gewichte.co2} Effizienz=${gewichte.effizienz} | Normierung=${parameter.normierung}\n`;
    modell += "\\ Zielfunktion: minimiere gewichtete Summe der Slot-Kosten (+ Taktstrafe je Start)\n";
    modell += "\\ Jeder Koeffizient = w_kosten*Kosten + w_co2*CO2 + w_eff*Effizienz (je Slot).\n";
    modell += "\\ Der Kommentar hinter jeder Zeile zeigt die Herkunft (gewichtete Einzelbeitraege).\n";
    modell += "Minimize\n obj:\n";
    // Zielfunktion zeilenweise je Slot: Koeffizient + Variable, dahinter als Kommentar
    // die gewichteten Einzelbeiträge (Kosten/CO2/Effizienz), damit nachvollziehbar ist,
    // wie der Koeffizient zustande kommt. (Das LP-Format erlaubt nur EINEN Zahlenwert je
    // Variable, daher bleibt die Zusammensetzung ein Kommentar und bläht das Modell nicht.)
    for (let h = 0; h < slotzahl; h++) {
      const kBeitrag = gewichte.kosten * kosten[h];
      const cBeitrag = gewichte.co2 * co2[h];
      const eBeitrag = gewichte.effizienz * eff[h];
      modell += `  ${coef[h] >= 0 ? "+" : "-"} ${Math.abs(coef[h]).toFixed(6)} ${varX(h)}`;
      modell += `   \\ ${uhr(h).replace("_", ":")}  Kosten ${kBeitrag.toFixed(4)} + CO2 ${cBeitrag.toFixed(4)} + Eff ${eBeitrag.toFixed(4)}\n`;
    }

    if (brauchtY && parameter.taktstrafe > 0) {
      modell += "\n \\ Taktstrafe je Einschaltvorgang:";
      for (let h = 0; h < slotzahl; h++) modell += ` + ${parameter.taktstrafe.toFixed(6)} ${varY(h)}`;
    }
    modell += "\nSubject To\n";
    modell += " \\ Mindest-Gesamtlaufzeit: genau nAktiv Stunden aktiv\n";
    modell += " laufzeit: " + Array.from({ length: slotzahl }, (_, h) => varX(h)).join(" + ") + ` = ${nAktiv}\n`;
    if (brauchtY) {
      modell += " \\ Einschalt-Indikator: start_HHh >= laeuft_HHh - laeuft_(HH-1)h (1 bei Einschalten)\n";
      for (let h = 0; h < slotzahl; h++) {
        const prev = h === 0 ? null : varX(h - 1);
        modell += ` einschalt_${uhr(h)}: ${varY(h)} - ${varX(h)}${prev ? ` + ${prev}` : ""} >= 0\n`;
      }
      if (parameter.maxBloecke >= 1 && parameter.maxBloecke < slotzahl) {
        modell += ` \\ Hoechstens ${parameter.maxBloecke} zusammenhaengende Bloecke (Einschaltvorgaenge)\n`;
        modell +=
          " bloecke: " +
          Array.from({ length: slotzahl }, (_, h) => varY(h)).join(" + ") +
          ` <= ${parameter.maxBloecke}\n`;
      }
      const mindestBlock = Math.max(1, Math.round(parameter.minBlockH / dtH)); // Mindestlaenge in Slots
      if (mindestBlock > 1) {
        modell += ` \\ Mindest-Blocklaenge ${mindestBlock} h: nach Einschalten muessen Folge-Slots aktiv sein\n`;
        for (let h = 0; h < slotzahl; h++) {
          for (let k = 1; k < mindestBlock && h + k < slotzahl; k++) {
            modell += ` mindauer_${uhr(h)}_${k}: ${varX(h + k)} - ${varY(h)} >= 0\n`;
          }
        }
      }
    }

    // --- Optionale Zusatz-Constraints (VORLAGEN, auskommentiert) -----------------
    // Diese Zeilen sind mit "\" auskommentiert und haben KEINE Wirkung. Entferne im
    // Modell-Editor das führende "\ " einer Zeile, um die Bedingung zu aktivieren.
    // Wichtig: aktivierte Zeilen müssen oberhalb von "Binary" stehen (also hier).
    modell += "\\\n\\ ===== Optionale Zusatz-Bedingungen – zum Aktivieren das fuehrende \\\\ entfernen =====\n";
    const slotProStunde = Math.round(1 / dtH); // 1 (Stunden) oder 4 (Viertelstunden)
    const slotVonUhr = (std: number) => std * slotProStunde; // erster Slot-Index einer Stunde
    modell += "\\\n\\ (1) SPERRZEITEN: WP darf in bestimmten Zeiten NICHT laufen (laeuft_.. = 0).\n";
    modell += "\\     Beispiel Nachtruhe 22–6 Uhr – je Slot eine Zeile, Wert auf 0 fixieren:\n";
    for (const std of [22, 23, 0, 1, 2, 3, 4, 5]) {
      for (let k = 0; k < slotProStunde; k++) {
        const i = slotVonUhr(std) + k;
        modell += `\\ sperre_${uhr(i)}: ${varX(i)} = 0\n`;
      }
    }

    modell += "\\\n\\ (2) PFLICHTZEIT: WP MUSS in einem Slot laufen (laeuft_.. = 1). Beispiel 15:00 Uhr:\n";
    modell += `\\ pflicht_15: ${varX(slotVonUhr(15))} = 1\n`;
    modell += "\\\n\\ (3) NETZBEZUGSGRENZE / Wallbox-Konflikt: In Stunden mit hoher Wallbox-\n";
    modell += "\\     Ladeleistung soll die WP nicht zusaetzlich laufen (x_h = 0). Die unten\n";
    modell += "\\     gelisteten Stunden sind die, in denen laut Prognose die Wallbox > 3 kW\n";
    modell += "\\     zieht (aus den Slot-Daten abgeleitet). Zum Aktivieren Zeilen einkommentieren:\n";
    {
      const wbStunden = slots.filter((s) => (s.wallboxKw ?? 0) > 3).map((s) => s.h);
      if (wbStunden.length === 0) {
        modell += "\\     (aktuell keine Stunde mit >3 kW Wallbox-Prognose)\n";
      } else {
        for (const h of wbStunden) {
          modell += `\\ wallbox_${uhr(h)}: ${varX(h)} = 0   \\ Wallbox ~${(slots[h].wallboxKw ?? 0).toFixed(1)} kW\n`;
        }
      }
    }

    modell += "\\\n\\ Eigene Constraints kannst du nach demselben Muster ergaenzen:\n";
    modell += "\\   name: <Linearkombination von x0..x23 / y0..y23> <= | >= | = <Zahl>\n";
    modell += "\\ ===========================================================================\n";

    modell += "\\ Alle Variablen sind binaer (0/1)\nBinary\n";
    for (let h = 0; h < slotzahl; h++) modell += ` ${varX(h)}`;
    if (brauchtY) for (let h = 0; h < slotzahl; h++) modell += ` ${varY(h)}`;
    modell += "\nEnd\n";

    // Ein manuell editiertes Modell (lpOverride) hat Vorrang vor dem generierten.
    const lpVerwendet = lpOverride && lpOverride.trim() ? lpOverride : modell;
    let sol: any;
    try {
      sol = highs.solve(lpVerwendet);
    } catch (se) {
      return {
        ...leer,
        lpModell: lpVerwendet,
        solverStatus: "Fehler",
        solverLog: meldungVon(se),
        error: `Solver-Fehler: ${meldungVon(se)}`,
      };
    }

    const solverLog = typeof sol?.Log === "string" ? sol.Log : "";
    if (sol.Status !== "Optimal") {
      return {
        ...leer,
        lpModell: lpVerwendet,
        solverStatus: sol.Status ?? "unbekannt",
        solverLog,
        error: `Solver-Status: ${sol.Status}`,
      };
    }

    const aktive: number[] = [];
    for (let h = 0; h < slotzahl; h++) {
      const v = sol.Columns[varX(h)]?.Primal ?? 0;
      if (v > 0.5) aktive.push(h);
    }
    return bewerte(aktive, slots, parameter, sol.ObjectiveValue, lpVerwendet, sol.Status, solverLog);
  } catch (e: any) {
    return { ...leer, error: e?.message ?? "Optimierung fehlgeschlagen" };
  }
}

// Kennzahlen eines fertigen Plans berechnen (Kosten €, CO₂ kg, mittlerer COP).
function bewerte(
  aktive: number[],
  slots: SlotInput[],
  parameter: OptParams,
  zielwert = 0,
  lpModell = "",
  solverStatus = "Optimal",
  solverLog = "",
): OptErgebnis {
  const dtH = parameter.slotDauerH > 0 ? parameter.slotDauerH : 1;
  const kwh = parameter.leistungKw * dtH; // Energie je Slot (Viertelstunde o. Stunde)
  let kostenEur = 0;

  let kostenBezugEur = 0;

  let co2Kg = 0;

  let copSum = 0;

  let copN = 0;

  for (const stunde of aktive) {
    const slot = slots[stunde];
    if (slot.bezugsEurProKwh != null) {
      // Effektive Kosten konsistent zur Zielfunktion: Netzanteil × Bezugspreis +
      // PV-Anteil × entgangene Einspeisevergütung.
      const a = Math.max(0, Math.min(1, slot.autarkie ?? 0));
      kostenEur += ((1 - a) * slot.bezugsEurProKwh + a * (slot.einspeiseEurProKwh ?? 0)) * kwh;
      // Reine Bezugskosten ohne PV-Gutschrift (a = 0) → Obergrenze.
      kostenBezugEur += slot.bezugsEurProKwh * kwh;
    }

    if (slot.co2GPerKwh != null) co2Kg += (slot.co2GPerKwh / 1000) * kwh;
    if (slot.cop != null && slot.cop > 0) {
      copSum += slot.cop;
      copN++;
    }
  }

  const sort = aktive.slice().sort((a, b) => a - b);
  // Slot-Indizes in Stunden (dezimal) umrechnen – startH/endH/bloecke sind in Stunden.
  const startH = sort.length ? sort[0] * dtH : null;
  const endH = sort.length ? (sort[sort.length - 1] + 1) * dtH : null;
  const bloecke: Array<{ startH: number; endH: number }> = [];
  let lastSlot = -2;
  for (const i of sort) {
    const last = bloecke[bloecke.length - 1];
    if (last && i === lastSlot + 1) {
      last.endH = (i + 1) * dtH;
    } else {
      bloecke.push({ startH: i * dtH, endH: (i + 1) * dtH });
    }

    lastSlot = i;
  }

  return {
    ok: true,
    aktiveSlots: sort,
    startH,
    endH,
    kostenEur,
    kostenBezugEur,
    co2Kg,
    mittelCop: copN > 0 ? copSum / copN : null,
    zielwert,
    bloecke,
    lpModell,
    solverStatus,
    solverLog,
  };
}
