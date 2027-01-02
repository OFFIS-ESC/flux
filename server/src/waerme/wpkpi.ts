// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Wärmepumpen-Kennzahlen (KPI).
//
// Strategie: Pro Kalendertag werden die KPIs EINMAL aus den feingranularen
// wp_data-Rohdaten (plus 15-min-Bilanzdaten für Energie/PV) berechnet und in
// wp_kpi_tag persistiert. Die Auswertung beliebiger Zeiträume aggregiert dann
// nur noch die Tagessätze – das ist schnell und skaliert über einen ganzen
// Winter. Zählungen, die über den Tageswechsel laufen (Kompressortakte,
// Abtauungen), werden robust behandelt, indem der Zustand am Tagesende
// gespeichert und beim Folgetag berücksichtigt wird.

import * as db from "../db.js";
import { pumpeLeistungW } from "../quellen/sources.js";
import { alleFelder } from "../quellen/zuordnung.js";

// Alle Kennzahlen gelten für genau eine Wärmepumpe. Ohne Angabe ist es das Hauptgerät. Zusammengefasst wird erst in
// aggregateWpKpi, dort ohne Angabe über alle.
const findWpSource = (id: string | null) => db.loadSources().find((s) => s.id === id);

// Reihen-Labels (wie in sources.ts definiert).
// Mögliche Anzeige-Labels je Messgröße. Je nach Anbindung tragen die Datenpunkte
// unterschiedliche Labels: HeishaMon-Katalog ("Heizleistung (thermisch)") vs. eine
// manuell konfigurierte REST-Quelle ("Heizleistung"). Deshalb wird je Zeitpunkt der
// erste vorhandene Kandidat verwendet.
const L_HEIZ_CANDS = ["Heizleistung (thermisch)", "Heizleistung", "Heat_Power_Production"];
// Dedizierte thermische Warmwasser-/Kühl-Leistung, falls das Modell sie liefert.
// Dann wird die abgegebene Wärme fürs Warmwasser direkt daraus berechnet statt aus
// der modusgetrennten Heizleistung – das ist präziser.
const L_DHW_CANDS = ["Warmwasserleistung (thermisch)", "DHW_Power_Production"];
const L_COOL_CANDS = ["Kühlleistung (thermisch)", "Cool_Power_Production"];
const L_AUSSEN_CANDS = ["Außentemperatur", "Outside_Temp"];
const L_KOMP_CANDS = ["Kompressorfrequenz", "Compressor_Freq", "_Laeuft"];
const L_HZ_CANDS = ["Kompressorfrequenz", "Compressor_Freq"]; // ohne _Laeuft, das nur an und aus kennt
const L_ABTAU_CANDS = ["Abtauung", "Defrosting_State"];
const L_FLOW_CANDS = ["Volumenstrom", "Pump_Flow", "Durchfluss"]; // l/min
const L_MODUS = "_ModusCode"; // 1=Heiz, 2=WW, 3=Kühl (intern abgeleitet)
const L_ELEKT = "_ElektrischW"; // W (elektrische Leistungsaufnahme, Shelly)

// Ersten vorhandenen Kandidaten aus einem Sample-Objekt lesen.
function pick(o: Record<string, number>, cands: string[]): number | undefined {
  for (const c of cands) if (o[c] != null) return o[c];
  return undefined;
}

// Rückfall-Schwelle für Standby, wenn keine feine Leistungs-/Kompressorreihe
// vorliegt (Altdaten): schließt die nächtliche Begleitheizung als Grundlast ein.
const STANDBY_FALLBACK_W = 100;

export interface WpKpi {
  kompressorH: number;
  heizH: number;
  wwH: number;
  energieKwh: number;
  energieStandbyKwh: number;
  // Durchschnittliche Außentemperatur (°C): Tagesmittel und Mittel während
  // Kompressorbetrieb. null, wenn keine Außentemperatur-Daten vorliegen.
  aussenTempTag: number | null;
  aussenTempBetrieb: number | null;
  aussenTempHeiz: number | null; // Ø Außentemp während Heizbetrieb
  aussenTempWw: number | null; // Ø Außentemp während Warmwasserbetrieb
  // Kompressorfrequenz, solange er läuft. Je Tag heißt 0 „nicht gemeldet“, über einen Zeitraum steht dafür null.
  kompHzMin: number | null;
  kompHzMax: number | null;
  kompHzMittel: number | null;
  // Elektrischer Energiebedarf je Betriebsart – direkt bei der Integration nach
  // dem gleichzeitig aktiven Betriebsmodus getrennt (nicht anteilig geschätzt).
  energieHeizKwh: number;
  energieWwKwh: number;
  energieKuehlKwh: number;
  waermeKwh: number;
  // Abgegebene thermische Energie je Betriebsart (Heizen/Warmwasser = Wärme,
  // Kühlen = Kälte), aus der Heizleistung nach gleichzeitigem Modus getrennt.
  waermeHeizKwh: number;
  waermeWwKwh: number;
  kaelteKwh: number;
  // Im elektrischen Energiebedarf enthaltener Heizkreispumpenverbrauch (kWh),
  // aus dem persistierten Volumenstrom über die konfigurierte Pumpenkennlinie
  // (lineare Interpolation) integriert.
  energiePumpeKwh: number;
  takte: number;
  abtauungen: number;
  pvKwh: number;
  pvSpeicherKwh: number;
}

export interface WpKpiTagRow extends WpKpi {
  tag: string;
  endKompLief: number;
  endAbtau: number;
}

// Frequenz im laufenden Betrieb, mit denselben Zeitspannen wie die Laufzeit: An- und Auslauf zählen nicht.
export function frequenz(proben: Array<{ t: number; hz: number }>): {
  kompHzMin: number;
  kompHzMax: number;
  kompHzMittel: number;
} {
  let min = Infinity;
  let max = 0;
  let summe = 0;
  let sek = 0;
  for (let i = 0; i + 1 < proben.length; i++) {
    const a = proben[i];
    const b = proben[i + 1];
    const dt = Math.min(300, Math.max(0, (b.t - a.t) / 1000));
    if (!(a.hz > 0 && b.hz > 0 && dt > 0)) continue;
    min = Math.min(min, a.hz, b.hz);
    max = Math.max(max, a.hz, b.hz);
    summe += ((a.hz + b.hz) / 2) * dt;
    sek += dt;
  }

  return sek > 0
    ? { kompHzMin: min, kompHzMax: max, kompHzMittel: summe / sek }
    : { kompHzMin: 0, kompHzMax: 0, kompHzMittel: 0 };
}

// Berechnet die KPIs für EINEN Kalendertag aus den Rohdaten.
// prevEndKompLief/prevEndAbtau: Zustand am Ende des Vortags (für Zählung über
// Mitternacht – ein Takt/eine Abtauung, die um 23:59 begann, wird nicht am
// Folgetag erneut gezählt).
export function computeWpKpiForDay(
  tag: string,
  prevEndKompLief = 0,
  prevEndAbtau = 0,
  id: string | null = db.wpSourceId(),
): WpKpiTagRow {
  const von = `${tag}T00:00:00`;
  const bis = `${tag}T23:59:59`;
  const rows = db.getWpData(von, bis, id); // {ts,label,value} chronologisch
  // Elektrische Leistung liegt in einer eigenen, dichten Reihe (entkoppelt, weil
  // der Messwert fast bei jedem Poll leicht schwankt). Wird separat integriert
  // und dabei dem zuletzt bekannten Betriebszustand (Modus/Kompressor) zugeordnet.
  const powerRows = db.getWpPower(von, bis, id); // {ts,value} chronologisch

  // Rohdaten je Zeitpunkt gruppieren (ts -> {label: value}).
  const byTs = new Map<string, Record<string, number>>();
  for (const r of rows) {
    let o = byTs.get(r.ts);
    if (!o) {
      o = {};
      byTs.set(r.ts, o);
    }
    o[r.label] = r.value;
  }

  const times = Array.from(byTs.keys()).sort();
  // Einmalig bestimmen, ob die dedizierten thermischen Leistungen für Warmwasser
  // bzw. Kühlen in den Daten überhaupt vorkommen. Falls ja, werden sie im jeweiligen
  // Modus KONSEQUENT verwendet – auch wenn ein einzelnes Sample 0 ist. Das ist
  // wichtig, weil manche Modelle (z. B. Panasonic J-Serie) im Warmwasser-/Kühlmodus
  // bei der allgemeinen Heizleistung 0 liefern; nur der dedizierte Wert ist korrekt.
  const hatDhwReihe = times.some((t) => pick(byTs.get(t)!, L_DHW_CANDS) != null);
  const hatCoolReihe = times.some((t) => pick(byTs.get(t)!, L_COOL_CANDS) != null);
  // Heizkreispumpen-Kennlinie der WP-Quelle (Default, falls nichts hinterlegt).
  const pumpeKennlinie = findWpSource(id)?.wpPumpeKennlinie;
  let pumpeWh = 0; // integrierter Heizkreispumpenverbrauch (Wh)

  let kompressorSec = 0,
    heizSec = 0,
    wwSec = 0,
    waermeWh = 0;
  let waermeHeizWh = 0,
    waermeWwWh = 0,
    kaelteWh = 0;
  let takte = 0,
    abtauungen = 0;
  let kompLief = prevEndKompLief === 1;
  let abtauAktiv = prevEndAbtau === 1;
  // Elektrische Energie (Wh), direkt aus der feinen Leistungsreihe _ElektrischW
  // integriert und nach dem gleichzeitig aktiven Betriebsmodus getrennt.
  let elGesamtWh = 0;

  let elHeizWh = 0;

  let elWwWh = 0;

  let elKuehlWh = 0;

  let elStandbyWh = 0;

  let hatElektrisch = false;
  // Durchschnittliche Außentemperatur: über alle Samples des Tages sowie nur
  // während Kompressorbetrieb (Heizen/Warmwasser/Kühlen). Mittelung über die
  // Sample-Anzahl (gleichmäßiges Raster vorausgesetzt).
  let aussenSum = 0;

  let aussenN = 0;

  let aussenBetriebSum = 0;

  let aussenBetriebN = 0;
  let aussenHeizSum = 0;

  let aussenHeizN = 0;

  let aussenWwSum = 0;

  let aussenWwN = 0;

  const frequenzen = frequenz(times.map((t) => ({ t: Date.parse(t), hz: pick(byTs.get(t)!, L_HZ_CANDS) ?? 0 })));

  for (let i = 0; i < times.length; i++) {
    const zeit = times[i];
    const cur = byTs.get(zeit)!;
    const komp = pick(cur, L_KOMP_CANDS) ?? 0; // Hz
    const heiz = pick(cur, L_HEIZ_CANDS) ?? 0; // W
    const abtau = (pick(cur, L_ABTAU_CANDS) ?? 0) >= 0.5;
    const modus = cur[L_MODUS]; // 1/2/3 oder undefined
    const laeuftJetzt = komp > 0;

    // Außentemperatur mitteln (gesamt + während Kompressorbetrieb).
    const aussen = pick(cur, L_AUSSEN_CANDS);
    if (aussen != null) {
      aussenSum += aussen;
      aussenN++;
      if (laeuftJetzt) {
        aussenBetriebSum += aussen;
        aussenBetriebN++;
      }
    }

    // Takt-/Abtau-Zählung immer an der Flanke (aus→an), unabhängig vom Sample-Raster.
    if (laeuftJetzt && !kompLief) takte++;
    if (abtau && !abtauAktiv) abtauungen++;

    // Integration über das Intervall [t, t_next]. Ein Intervall zählt als
    // Kompressor-Laufzeit, wenn BEIDE Endpunkte laufen (Kernlaufzeit). Das
    // unterschätzt jede Flanke um ein halbes Intervall, Start- und Endflanke
    // heben sich über einen Lauf hinweg aber gegenseitig auf – anders als eine
    // einseitige Endpunkt-Betrachtung, die systematisch über- oder unterschätzt.
    // Für die Wärmemenge wird das Trapez (Mittel der Heizleistung) integriert.
    if (i + 1 < times.length) {
      const dtSec = Math.min(300, Math.max(0, (Date.parse(times[i + 1]) - Date.parse(zeit)) / 1000));
      const next = byTs.get(times[i + 1])!;
      const kompNext = (pick(next, L_KOMP_CANDS) ?? 0) > 0;
      const heizNext = pick(next, L_HEIZ_CANDS) ?? 0;
      if (laeuftJetzt && kompNext) {
        kompressorSec += dtSec;
        // Betriebsart nach dem aktuellen Sample (Beginn des Intervalls):
        //   Modus 2 = Warmwasser, Modus 3 = Kühlen (fällt in die Restgröße und
        //   wird NICHT zu Heizen gezählt), sonst (Modus 1 oder ohne Moduscode in
        //   Altdaten) = Heizen.
        if (modus === 2) {
          wwSec += dtSec;
          if (aussen != null) {
            aussenWwSum += aussen;
            aussenWwN++;
          }
        } else if (modus === 3) {
          /* Kühlen: Restgröße, weder heiz noch ww */
        } else {
          heizSec += dtSec;
          if (aussen != null) {
            aussenHeizSum += aussen;
            aussenHeizN++;
          }
        }
      }

      // Wärme-/Kältemenge: Trapez-Integration der thermischen Leistung (W) -> Wh.
      // Bevorzugt wird – falls das Modell sie liefert – die dedizierte DHW- bzw.
      // Kühl-Leistung verwendet; sonst die (modusgetrennte) Heizleistung. So wird
      // "Abgegebene Wärme (Warmwasser)" aus der echten Warmwasserleistung berechnet,
      // wo verfügbar, und fällt sonst auf die bisherige Modus-Trennung zurück.
      const pMittel = (heiz + heizNext) / 2;
      const pDhw = ((pick(cur, L_DHW_CANDS) ?? 0) + (pick(next, L_DHW_CANDS) ?? 0)) / 2;
      const pCool = ((pick(cur, L_COOL_CANDS) ?? 0) + (pick(next, L_COOL_CANDS) ?? 0)) / 2;
      const stunden = dtSec / 3600;
      // Heizkreispumpenverbrauch: Trapez-Integration der aus dem Volumenstrom
      // interpolierten Pumpenleistung (unabhängig vom Betriebsmodus – die Pumpe
      // läuft, solange Durchfluss anliegt). Teil des gesamten Strombedarfs.
      const flow = pick(cur, L_FLOW_CANDS);
      const flowNext = pick(next, L_FLOW_CANDS);
      if (flow != null || flowNext != null) {
        const pPumpe = (pumpeLeistungW(flow ?? 0, pumpeKennlinie) + pumpeLeistungW(flowNext ?? 0, pumpeKennlinie)) / 2;
        if (pPumpe > 0) pumpeWh += pPumpe * stunden;
      }

      if (modus === 3) {
        // Kühlen: wenn eine Kühlleistungs-Reihe existiert, diese KONSEQUENT nutzen
        // (die allgemeine Heizleistung ist im Kühlmodus bei manchen Modellen 0),
        // sonst Fallback auf die Heizleistung.
        const leistung = hatCoolReihe ? pCool : pMittel;
        if (leistung > 0) {
          const wh = leistung * stunden;
          kaelteWh += wh;
          waermeWh += wh;
        }
      } else if (modus === 2) {
        // Warmwasser: analog – dedizierte DHW-Leistung konsequent nutzen, wenn die
        // Reihe existiert (Heizleistung ist im Warmwassermodus bei manchen Modellen
        // 0), sonst Fallback auf die Heizleistung.
        const leistung = hatDhwReihe ? pDhw : pMittel;
        if (leistung > 0) {
          const wh = leistung * stunden;
          waermeWwWh += wh;
          waermeWh += wh;
        }
      } else {
        // Heizen (oder ohne Moduscode): Heizleistung.
        if (pMittel > 0) {
          const wh = pMittel * stunden;
          waermeHeizWh += wh;
          waermeWh += wh;
        }
      }
    }

    kompLief = laeuftJetzt;
    abtauAktiv = abtau;
  }

  // --- Elektrische Energie aus der separaten Leistungsreihe (wp_power) ---
  // Trapez-Integration der Leistungsaufnahme (W) -> Wh, jedem Intervall nach dem
  // zuletzt bekannten Betriebszustand zugeordnet (Modus + Kompressor an/aus). Der
  // Zustand stammt aus der wp_data-Reihe; ein Moduswechsel ist spätestens im
  // nächsten 5-s-Sample bekannt, sodass die Zuordnung höchstens um ein Intervall
  // verzögert ist (energetisch vernachlässigbar). Standby = Kompressor aus UND
  // Leistung unter der Standby-Schwelle.
  if (powerRows.length > 0) hatElektrisch = true;
  // Zustandsabfrage: zu einem Zeitstempel den zuletzt gültigen Modus/Kompressor
  // liefern (letzter Zustands-Sample <= ts). times/byTs sind chronologisch.
  let zIdx = 0;
  const zustandBei = (tsMs: number): { modus: number | undefined; laeuft: boolean } => {
    while (zIdx + 1 < times.length && Date.parse(times[zIdx + 1]) <= tsMs) zIdx++;
    // zIdx zeigt auf den letzten Zustand <= tsMs (oder den ersten, falls tsMs davor).
    const o = byTs.get(times[zIdx]);
    if (!o) return { modus: undefined, laeuft: false };
    return { modus: o[L_MODUS], laeuft: (pick(o, L_KOMP_CANDS) ?? 0) > 0 };
  };

  for (let i = 0; i + 1 < powerRows.length; i++) {
    const tMs = Date.parse(powerRows[i].ts);
    const tNextMs = Date.parse(powerRows[i + 1].ts);
    const dtSec = Math.min(300, Math.max(0, (tNextMs - tMs) / 1000));
    if (dtSec <= 0) continue;
    const pMittel = (powerRows[i].value + powerRows[i + 1].value) / 2;
    const wattstunden = pMittel * (dtSec / 3600);
    elGesamtWh += wattstunden;
    const { modus, laeuft } = zustandBei(tMs);
    // Standby = Kompressor AUS. Der gesamte Verbrauch bei stillstehendem Kompressor
    // ist Grundlast (Elektronik ~11 W + ggf. nächtliche Begleitheizung bis ~60 W).
    // Eine feste Watt-Schwelle (früher < 20 W) würde die Begleitheizung fälschlich
    // nicht als Standby zählen – deshalb entscheidet allein der Kompressor-Status.
    if (!laeuft) {
      elStandbyWh += wattstunden;
    } else if (modus === 2) {
      elWwWh += wattstunden;
    } else if (modus === 3) {
      elKuehlWh += wattstunden;
    } else {
      elHeizWh += wattstunden;
    }
  }

  // Energiebedarf + PV-Abdeckung.
  // Bevorzugt wird die aus der feinen _ElektrischW-Reihe integrierte Energie
  // (modusgenau). Fehlt sie (Altdaten ohne diese Reihe), wird als Rückfall die
  // grobe 15-Minuten-Bilanz herangezogen (dann ohne Modustrennung).
  const wp = findWpSource(id);
  let energieKwh = 0;

  let energieStandbyKwh = 0;

  let pvKwh = 0;

  let pvSpeicherKwh = 0;
  let energieHeizKwh = 0,
    energieWwKwh = 0,
    energieKuehlKwh = 0;

  if (hatElektrisch) {
    energieKwh = elGesamtWh / 1000;
    energieStandbyKwh = elStandbyWh / 1000;
    energieHeizKwh = elHeizWh / 1000;
    energieWwKwh = elWwWh / 1000;
    energieKuehlKwh = elKuehlWh / 1000;
  } else if (wp) {
    const vs = db.getConsumerViertelstunden(wp.id, von, bis);
    for (const q of vs) energieKwh += q.verbrauch;
    // Rückfall ohne feine Leistungs-/Kompressorreihe: hier gibt es keinen
    // Kompressor-Status je 15-min-Slot, daher bleibt eine Watt-Näherung. Die
    // Schwelle schließt die nächtliche Begleitheizung mit ein (Grundlast bis ~100 W
    // bei Kompressor-Stillstand), damit Standby nicht unterschätzt wird.
    for (const q of vs) {
      const avgW = q.verbrauch * 4000;
      if (avgW > 0 && avgW < STANDBY_FALLBACK_W) energieStandbyKwh += q.verbrauch;
    }
  }

  if (wp) {
    // PV-Abdeckung: PV vorrangig allen ANDEREN Verbrauchern zurechnen; nur der
    // Überschuss deckt die WP. Speicher bleibt außen vor. Aus 15-min-Slots.
    const ab = pvAbdeckungKwh(wp.id, von, bis);
    pvKwh = ab.pv;
    pvSpeicherKwh = ab.pvSpeicher;
  }

  // Ohne laufend gemessene Wärmeleistung zählt der Wärmezähler, dann allerdings ohne Betriebsart.
  if (waermeWh === 0 && !!wp && alleFelder(wp).some((f) => f.metric === "heatTotal")) {
    const g = db.dayBounds(tag);
    waermeWh = db.getWaermeViertelstunden(wp!.id, g.von, g.bis).reduce((n, x) => n + x.kwh, 0) * 1000;
  }

  return {
    tag,
    kompressorH: kompressorSec / 3600,
    heizH: heizSec / 3600,
    wwH: wwSec / 3600,
    energieKwh,
    energieStandbyKwh,
    aussenTempTag: aussenN > 0 ? aussenSum / aussenN : null,
    aussenTempBetrieb: aussenBetriebN > 0 ? aussenBetriebSum / aussenBetriebN : null,
    aussenTempHeiz: aussenHeizN > 0 ? aussenHeizSum / aussenHeizN : null,
    aussenTempWw: aussenWwN > 0 ? aussenWwSum / aussenWwN : null,
    energieHeizKwh,
    energieWwKwh,
    energieKuehlKwh,
    waermeKwh: waermeWh / 1000,
    waermeHeizKwh: waermeHeizWh / 1000,
    waermeWwKwh: waermeWwWh / 1000,
    kaelteKwh: kaelteWh / 1000,
    energiePumpeKwh: pumpeWh / 1000,
    takte,
    abtauungen,
    pvKwh,
    pvSpeicherKwh,
    ...frequenzen,
    endKompLief: kompLief ? 1 : 0,
    endAbtau: abtauAktiv ? 1 : 0,
  };
}

// PV- und PV+Speicher-Abdeckung der WP über 15-min-Slots. PV (bzw. Speicher) geht
// vorrangig an alle ANDEREN Verbraucher; nur der jeweilige Rest deckt die WP.
// Liefert zwei Werte: nur PV, und PV plus Speicher-Entladung.
function pvAbdeckungKwh(wpId: string, von: string, bis: string): { pv: number; pvSpeicher: number } {
  // Konservative, viertelstundenscharfe Zuordnung:
  //   Je Viertelstunde wird der gesamte NETZBEZUG der VS vorrangig der WP
  //   zugerechnet (maximal bis zur Höhe ihres Verbrauchs). Was die WP darüber
  //   hinaus verbraucht hat, kam aus Eigenerzeugung:
  //     - PV+Speicher-Deckung = WP-Verbrauch − der WP zugeordneter Netzbezug.
  //     - reine PV-Deckung     = der Teil davon, der durch PV-Überschuss (nach den
  //       anderen Verbrauchern) gedeckt ist; der Rest stammt aus dem Speicher.
  //   Das ist konservativ: der WP wird so viel Netzbezug wie möglich zugeordnet,
  //   die ausgewiesene Eigendeckung also eher unter- als überschätzt.
  const vsRows = db.getViertelstunden(von, bis);
  const bezugBySlot = new Map<string, number>();
  const pvBySlotVs = new Map<string, number>();
  for (const r of vsRows) {
    bezugBySlot.set(r.ts, r.bezogen ?? 0);
    pvBySlotVs.set(r.ts, r.verbrauchPv ?? 0); // im Haus direkt genutzte PV je Slot
  }
  // PV-Erzeugung je Slot (für die Aufteilung PV vs. Speicher innerhalb der Deckung).
  const pvRows = db.getPvViertelstundenAlle(von, bis);
  const pvErzBySlot = new Map<string, number>();
  for (const r of pvRows) pvErzBySlot.set(r.ts, (pvErzBySlot.get(r.ts) ?? 0) + r.kwh);
  // Gesamt- und WP-Verbrauch je Slot.
  const allCons = db.getConsumerViertelstundenAlle(von, bis);
  const gesamtBySlot = new Map<string, number>();
  const wpBySlot = new Map<string, number>();
  for (const r of allCons) {
    gesamtBySlot.set(r.ts, (gesamtBySlot.get(r.ts) ?? 0) + r.verbrauch);
    if (r.consumer === wpId) wpBySlot.set(r.ts, (wpBySlot.get(r.ts) ?? 0) + r.verbrauch);
  }
  let pvWp = 0,
    pvSpeicherWp = 0;

  for (const [ts, wpV] of wpBySlot) {
    if (wpV <= 0) continue;
    const bezug = bezugBySlot.get(ts) ?? 0;
    // Der WP zugeordneter Netzbezug: konservativ der gesamte Slot-Netzbezug,
    // höchstens aber der WP-Verbrauch.
    const wpNetz = Math.min(wpV, bezug);
    // Eigendeckung der WP in diesem Slot (PV + Speicher).
    const eigen = Math.max(0, wpV - wpNetz);
    pvSpeicherWp += eigen;
    // Davon der PV-Anteil: PV-Überschuss nach den anderen Verbrauchern deckt die WP
    // direkt. andere = Gesamtverbrauch − WP; der nicht von PV gedeckte Teil der
    // anderen zehrt den PV-Überschuss auf.
    const pvErz = pvErzBySlot.get(ts) ?? 0;
    const andere = Math.max(0, (gesamtBySlot.get(ts) ?? 0) - wpV);
    const pvRestFuerWp = Math.max(0, pvErz - andere);
    pvWp += Math.min(eigen, pvRestFuerWp);
  }

  return { pv: pvWp, pvSpeicher: pvSpeicherWp };
}

// Heutiges Datum in LOKALER Zeit (YYYY-MM-DD). Die Rohdaten-Zeitstempel sind lokal;
// ein UTC-Datum (toISOString) wuerde kurz nach Mitternacht noch den Vortag liefern.
function lokalHeute(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// Persistiert die KPIs eines Tages (Tagesabschluss). Holt den Endzustand des
// Vortags für robuste Zählung über Mitternacht.
export function persistWpKpiForDay(tag: string, id: string | null = db.wpSourceId()): WpKpiTagRow {
  const kpi = frisch(tag, id);
  db.saveWpKpiTag(kpi, id);
  return kpi;
}

const frisch = (tag: string, id: string | null): WpKpiTagRow => {
  const prev = db.getWpKpiTag(vortag(tag), id);
  return computeWpKpiForDay(tag, prev?.endKompLief ?? 0, prev?.endAbtau ?? 0, id);
};

// Einmaliger Backfill der modusgetrennten Außentemperatur (aussenTempHeiz/aussenTempWw)
// für bereits persistierte Tage, bei denen diese Felder noch fehlen. Die Rohdaten
// liegen in wp_data, daher lässt sich der Tag neu durchrechnen; aktualisiert werden
// NUR die beiden Temperatur-Felder, damit andere (ggf. per Rebuild korrigierte) Werte
// unberührt bleiben.
let aussenBackfillLief = false;

// Außentemperatur je Betriebsart bei alten Tagen nachtragen.
export async function backfillAussenTempModus(): Promise<{ aktualisiert: number }> {
  if (aussenBackfillLief) return { aktualisiert: 0 };
  aussenBackfillLief = true;
  let aktualisiert = 0;
  try {
    const heute = lokalHeute();
    const rows = db.getWpKpiRange("2000-01-01", heute) as any[];
    for (const r of rows) {
      if (r.aussenTempHeiz != null || r.aussenTempWw != null) continue; // schon vorhanden
      const prev = db.getWpKpiTag(vortag(r.tag));
      const neu = computeWpKpiForDay(r.tag, prev?.endKompLief ?? 0, prev?.endAbtau ?? 0);
      if (neu.aussenTempHeiz != null || neu.aussenTempWw != null) {
        db.updateWpKpiAussenTemp(r.tag, neu.aussenTempHeiz, neu.aussenTempWw);
        aktualisiert++;
        if (aktualisiert % 5 === 0) await new Promise((res) => setTimeout(res, 40));
      }
    }
  } finally {
    aussenBackfillLief = false;
  }

  return { aktualisiert };
}

// Einmaliger Backfill des Heizkreispumpenverbrauchs (energiePumpeKwh) für bereits
// persistierte Tage, bei denen das Feld noch fehlt (NULL). Rechnet den Tag aus den
// Rohdaten (Volumenstrom) neu durch und aktualisiert NUR diese eine Spalte, damit
// andere (ggf. korrigierte) Werte unberührt bleiben. Tage ohne Volumenstromdaten
// werden auf 0 gesetzt, sodass sie nicht erneut verarbeitet werden.
// Trägt die Kompressorfrequenz für alte Tage nach, neueste zuerst. Geändert werden nur diese drei Werte.
let hzLief = false;

// Kompressorfrequenz bei alten Tagen nachtragen.
export async function backfillKompressorHz(): Promise<{ aktualisiert: number }> {
  if (hzLief) return { aktualisiert: 0 };
  hzLief = true;
  let aktualisiert = 0;
  try {
    for (const { id, tag } of db.wpTageOhneHz()) {
      const summen = new Map<string, number>();
      for (const r of db.getWpData(`${tag}T00:00:00`, `${tag}T23:59:59`, id)) {
        if (L_HZ_CANDS.includes(r.label)) summen.set(r.ts, r.value);
      }
      db.updateWpKpiHz(
        tag,
        id,
        frequenz([...summen].sort(([a], [b]) => a.localeCompare(b)).map(([t, hz]) => ({ t: Date.parse(t), hz }))),
      );

      aktualisiert++;
      if (aktualisiert % 5 === 0) await new Promise((res) => setTimeout(res, 40));
    }
  } finally {
    hzLief = false;
  }

  return { aktualisiert };
}

let pumpeBackfillLief = false;

// Energie der Umwälzpumpe bei alten Tagen nachtragen.
export async function backfillPumpeEnergie(): Promise<{ aktualisiert: number }> {
  if (pumpeBackfillLief) return { aktualisiert: 0 };
  pumpeBackfillLief = true;
  let aktualisiert = 0;
  try {
    const heute = lokalHeute();
    const rows = db.getWpKpiRange("2000-01-01", heute) as any[];
    for (const r of rows) {
      if (r.energiePumpeKwh != null) continue; // schon berechnet
      const prev = db.getWpKpiTag(vortag(r.tag));
      const neu = computeWpKpiForDay(r.tag, prev?.endKompLief ?? 0, prev?.endAbtau ?? 0);
      db.updateWpKpiPumpe(r.tag, neu.energiePumpeKwh);
      aktualisiert++;
      if (aktualisiert % 5 === 0) await new Promise((res) => setTimeout(res, 40));
    }
  } finally {
    pumpeBackfillLief = false;
  }

  return { aktualisiert };
}

// Backfill: alle abgeschlossenen Tage mit Rohdaten, die noch keinen persistierten
// KPI-Satz haben, einmalig vorberechnen und speichern. Danach ist die Auswertung
// langer Zeiträume schnell (fertige Tagessätze statt Live-Berechnung je Tag). Der
// heutige Tag wird ausgelassen (noch offen). Läuft gestaffelt, um den Start nicht zu
// blockieren.
let backfillLaeuft = false;

// Kennzahlen für Tage berechnen, zu denen noch keine gespeichert sind.
export async function backfillWpKpi(): Promise<{ berechnet: number }> {
  if (backfillLaeuft) return { berechnet: 0 };
  backfillLaeuft = true;
  let berechnet = 0;
  try {
    const heute = lokalHeute();
    const fehlende = db.getWpKpiFehlendeTage().filter((t) => t < heute);
    for (const tag of fehlende) {
      persistWpKpiForDay(tag);
      berechnet++;
      // kurze Pause alle paar Tage, damit der Server reaktionsfähig bleibt.
      if (berechnet % 5 === 0) await new Promise((r) => setTimeout(r, 50));
    }
  } finally {
    backfillLaeuft = false;
  }

  return { berechnet };
}

// Cache für den heutigen (live berechneten) Tag: die KPI-Berechnung eines Tages mit
// feinem Sampling kostet mehrere hundert ms; ein kurzer Cache verhindert, dass bei
// jedem Seitenaufruf neu gerechnet wird.
const heuteCache = new Map<string, { tag: string; stand: number; kpi: WpKpiTagRow }>();
const HEUTE_CACHE_MS = 2 * 60 * 1000; // 2 Minuten

// Kennzahlen des laufenden Tages, mit kurzem Zwischenspeicher.
export function computeHeuteKpiCached(tag: string, id: string | null = db.wpSourceId()): WpKpiTagRow {
  const now = Date.now();
  const c = heuteCache.get(id ?? "");
  if (c && c.tag === tag && now - c.stand < HEUTE_CACHE_MS) return c.kpi;
  const kpi = frisch(tag, id);
  heuteCache.set(id ?? "", { tag, stand: now, kpi });
  return kpi;
}

function vortag(tag: string): string {
  const d = new Date(`${tag}T12:00:00`);
  d.setDate(d.getDate() - 1);
  return d.toISOString().slice(0, 10);
}

// Aggregiert die KPIs über einen Zeitraum [vonTag, bisTag] (inklusive) aus den Tagessätzen.
// `ids`: welche Wärmepumpen, ohne Angabe alle. Mengen werden addiert, Temperaturen über die Tage gemittelt.
const SUMMEN = [
  "kompressorH",
  "heizH",
  "wwH",
  "energieKwh",
  "energieStandbyKwh",
  "energieHeizKwh",
  "energieWwKwh",
  "energieKuehlKwh",
  "waermeKwh",
  "waermeHeizKwh",
  "waermeWwKwh",
  "kaelteKwh",
  "energiePumpeKwh",
  "takte",
  "abtauungen",
  "pvKwh",
  "pvSpeicherKwh",
] as const;

const hatDaten = (k: WpKpi) => k.kompressorH > 0 || k.energieKwh > 0 || k.waermeKwh > 0;

export const wpAuswahl = (id?: string | null): Array<string | null> => {
  const alle = db.wpIds();
  const h = db.wpSourceId();
  return id && alle.includes(id) ? [id] : alle.includes(h!) ? alle : [h, ...alle];
}; // auch was ein entferntes Hauptgerät aufgezeichnet hat

// Kennzahlen eines Zeitraums aus den Tageswerten, auch über mehrere Wärmepumpen.
export function aggregateWpKpi(
  vonTag: string,
  bisTag: string,
  ids: Array<string | null> = wpAuswahl(),
): WpKpi & { tage: number } {
  const rows = ids.flatMap((id) => aggregateWpKpiRaw(vonTag, bisTag, id));
  const acc = {
    aussenTempTag: null,
    aussenTempBetrieb: null,
    aussenTempHeiz: null,
    aussenTempWw: null,
  } as unknown as WpKpi;

  for (const k of SUMMEN) acc[k] = rows.reduce((n, r) => n + (r[k] ?? 0), 0);
  const mittel = (k: "aussenTempTag" | "aussenTempBetrieb") => {
    const l = rows.map((r) => r[k]).filter((x): x is number => x != null);
    return l.length ? l.reduce((a, b) => a + b, 0) / l.length : null;
  };
  acc.aussenTempTag = mittel("aussenTempTag");
  acc.aussenTempBetrieb = mittel("aussenTempBetrieb");
  // Mittel nach Laufzeit gewichtet. Tage ohne gemeldete Frequenz zählen nicht mit.
  const mitFrequenz = rows.filter((r) => (r.kompHzMittel ?? 0) > 0);
  const stunden = mitFrequenz.reduce((n, r) => n + r.kompressorH, 0);
  acc.kompHzMin = mitFrequenz.length ? Math.min(...mitFrequenz.map((r) => r.kompHzMin!)) : null;
  acc.kompHzMax = mitFrequenz.length ? Math.max(...mitFrequenz.map((r) => r.kompHzMax!)) : null;
  acc.kompHzMittel =
    stunden > 0 ? mitFrequenz.reduce((n, r) => n + r.kompHzMittel! * r.kompressorH, 0) / stunden : null;
  // ein gespeicherter Satz aus Nullen ist kein Tag mit Daten
  return { ...acc, tage: new Set(rows.filter(hatDaten).map((r) => r.tag)).size };
}

// Mehrere Wärmepumpen zu einem Satz je Tag zusammengefasst, für Verläufe.
export function wpKpiJeTag(
  vonTag: string,
  bisTag: string,
  ids: Array<string | null> = wpAuswahl(),
  hole: (von: string, bis: string, id: string | null) => WpKpiTagRow[] = aggregateWpKpiRaw,
): WpKpiTagRow[] {
  if (ids.length === 1) return hole(vonTag, bisTag, ids[0]);
  const jeTag = new Map<string, WpKpiTagRow>();
  const anzahlen = new Map<string, number>();
  for (const id of ids) {
    for (const eintrag of hole(vonTag, bisTag, id)) {
      const bisher = jeTag.get(eintrag.tag);
      if (!bisher) {
        jeTag.set(eintrag.tag, { ...eintrag });
        continue;
      }
      for (const k of SUMMEN) bisher[k] = (bisher[k] ?? 0) + (eintrag[k] ?? 0);
      // Alle Geräte stehen am selben Haus, ein Mittel der Außentemperaturen genügt.
      for (const k of ["aussenTempTag", "aussenTempBetrieb", "aussenTempHeiz", "aussenTempWw"] as const) {
        if (eintrag[k] != null) {
          const s = `${eintrag.tag}|${k}`;
          const c = anzahlen.get(s) ?? (bisher[k] == null ? 0 : 1);
          bisher[k] = ((bisher[k] ?? 0) * c + eintrag[k]!) / (c + 1);
          anzahlen.set(s, c + 1);
        }
      }
    }
  }

  return [...jeTag.values()].sort((a, b) => a.tag.localeCompare(b.tag));
}

function eachDay(vonTag: string, bisTag: string): string[] {
  const out: string[] = [];
  const d = new Date(`${vonTag}T12:00:00`);
  const end = new Date(`${bisTag}T12:00:00`);
  while (d <= end) {
    out.push(d.toISOString().slice(0, 10));
    d.setDate(d.getDate() + 1);
  }
  return out;
}

// Liefert die einzelnen Tages-KPI-Sätze im Zeitraum (persistierte plus live
// berechnete für noch nicht abgeschlossene Tage). Für Auswertungen, die die
// Tagesauflösung brauchen (z.B. Warmwasser-Erzeugungstage).
// Fehlende Tage werden berechnet. Gespeichert werden sie nur, wenn sie abgeschlossen sind und Daten haben, sonst füllte
// sich die Datenbank mit leeren Sätzen. Der heutige Tag kommt aus dem Zwischenspeicher.
export function aggregateWpKpiRaw(vonTag: string, bisTag: string, id: string | null = db.wpSourceId()): WpKpiTagRow[] {
  const rows = db.getWpKpiRange(vonTag, bisTag, id) as WpKpiTagRow[];
  const have = new Set(rows.map((r) => r.tag));
  const out: WpKpiTagRow[] = [...rows];
  const heute = lokalHeute();
  for (const t of eachDay(vonTag, bisTag)) {
    if (have.has(t) || t > heute) continue;
    const live = t === heute ? computeHeuteKpiCached(t, id) : frisch(t, id);
    if (!hatDaten(live)) continue;
    if (t !== heute) db.saveWpKpiTag(live, id);
    out.push(live);
  }

  return out;
}
