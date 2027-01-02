// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstellen und Berechnung für den Fahrplan der Wärmepumpe.

import { meldungVon } from "../gemeinsam/fehlermeldung.js";
import { Router } from "express";
import { einspeiseWertEur } from "../strom/costs.js";
import * as db from "../db.js";
import { optimiereFahrplan } from "../waerme/fahrplanOpt.js";
import { sendNtfy } from "../nutzer/notify.js";
import { berechneEmpfehlung, getSteuerParams, setSteuerParams } from "../waerme/steuerempfehlung.js";
import { hatWetterQuelle } from "./photovoltaik.js";
import { gemessenerVerlust } from "../waerme/hauswerte.js";
import {
  autarkieFuerStunde,
  copFuerPlan,
  copVonTemp,
  lerneAutarkieModell,
  sammleSteuerDaten,
  schaetzeCopRegression,
  waermeFuerPlan,
} from "./prognosedaten.js";

export const router = Router();

// Berechnet den Fahrplan für einen Tag nach der gewählten Option und übernimmt ihn in
// den Wochen-Fahrplan des betreffenden Wochentags (bestehende Einträge für genau diesen
// Tag werden ersetzt; Mehrtages-Einträge verlieren nur diesen Tag). Liefert die
// geplanten Fenster + Kennzahlen (für die Benachrichtigung).
export async function berechneUndUebernehmeFahrplan(
  datumIso: string,
  modus: string,
): Promise<{
  ok: boolean;
  fenster: Array<{ startH: number; endH: number }>;
  kostenEur: number;
  co2Kg: number;
  mittelCop: number | null;
  laufzeitH: number;
  error?: string;
}> {
  const leer = { ok: false, fenster: [], kostenEur: 0, co2Kg: 0, mittelCop: null as number | null, laufzeitH: 0 };
  const basis = await sammleSteuerDaten();
  const parameter = getSteuerParams();
  const copReg = schaetzeCopRegression();
  // Fenster je nach Option bestimmen.
  let fenster: Array<{ startH: number; endH: number }> = [];
  let kostenEur = 0,
    co2Kg = 0,
    mittelCop: number | null = null;
  const laufzeitH = basis.laufzeitByTag[datumIso] ?? 0;
  if (laufzeitH <= 0) return { ...leer, ok: true };
  if (modus === "opt") {
    // Multikriteriell (Default-Gewichte 1/1/1, monetär, 1 Block).
    const autarkieModell = lerneAutarkieModell();
    const einspeiseEur = einspeiseWertEur(db.loadSettings());
    const slots = Array.from({ length: 96 }, (_, viertel) => {
      const stunde = Math.floor(viertel / 4);
      return {
        h: viertel,
        bezugsEurProKwh:
          basis.spotByTagQ[datumIso][viertel] != null ? (basis.spotByTagQ[datumIso][viertel] as number) / 100 : null,
        co2GPerKwh: basis.co2ByTagH[datumIso][stunde],
        cop: copReg ? copVonTemp(copReg, basis.tempByTagH[datumIso][stunde]) : null,
        autarkie: autarkieFuerStunde(autarkieModell, basis.solarByTagH[datumIso]?.[stunde] ?? null),
        einspeiseEurProKwh: einspeiseEur,
      };
    });

    // Gespeicherte Gewichte der multikriteriellen Optimierung verwenden (Default 1/1/1).
    let obergrenze: any = null;
    try {
      obergrenze = JSON.parse(db.getSettingRaw("wpOptGewichte") || "null");
    } catch {
      obergrenze = null;
    }

    const ergebnis = await optimiereFahrplan(slots, laufzeitH, {
      gewichte: { kosten: obergrenze?.wKosten ?? 1, co2: obergrenze?.wCo2 ?? 1, effizienz: obergrenze?.wEff ?? 1 },
      normierung: obergrenze?.norm === "minmax" ? "minmax" : "euro",
      co2PreisEurProKg: 0.2,
      leistungKw: parameter.leistungKw,
      maxBloecke: obergrenze?.maxBloecke ?? 1,
      taktstrafe: obergrenze?.taktstrafe ?? 0.05,
      minBlockH: 2,
      slotDauerH: 0.25,
    });

    if (!ergebnis.ok) return { ...leer, error: ergebnis.error };
    fenster = ergebnis.bloecke;
    kostenEur = ergebnis.kostenEur;
    co2Kg = ergebnis.co2Kg;
    mittelCop = ergebnis.mittelCop;
  } else {
    // Einzelkriterium: bestes zusammenhängendes Stundenfenster (wie Steuerempfehlung).
    const temps = basis.tempByTagH[datumIso];
    const kennwert = (stunde: number): number | null => {
      if (modus === "temp") return temps[stunde];
      if (modus === "pv") return basis.pvByTagH[datumIso][stunde] ?? 0;
      if (modus === "spot") {
        const v = basis.spotByTagH[datumIso][stunde];
        return v != null ? -v : null;
      }
      if (modus === "co2") {
        const v = basis.co2ByTagH[datumIso][stunde];
        return v != null ? -v : null;
      }
      return null;
    };

    // Bestes Fenster der Länge laufzeitH (ganze Stunden, 0,25-Raster für Start).
    let bestStart = -1;
    let bestSum = -Infinity;
    for (let start = 0; start + laufzeitH <= 24.001; start += 0.25) {
      let sum = 0,
        ok = true;
      for (let t = 0; t < laufzeitH; t++) {
        const k = kennwert(Math.floor(start + t) % 24);
        if (k == null) {
          ok = false;
          break;
        }
        sum += k;
      }

      if (ok && sum > bestSum) {
        bestSum = sum;
        bestStart = start;
      }
    }

    if (bestStart < 0) return { ...leer, error: "kein Fenster" };
    const startH = Math.round(bestStart * 4) / 4;
    const endH = Math.min(24, Math.round((startH + laufzeitH) * 4) / 4);
    fenster = [{ startH, endH }];
    // Kennzahlen des Fensters.
    for (let h = Math.floor(startH); h < endH; h++) {
      const pr = basis.spotByTagH[datumIso][h];
      if (pr != null) kostenEur += (pr / 100) * parameter.leistungKw;
      const c = basis.co2ByTagH[datumIso][h];
      if (c != null) co2Kg += (c / 1000) * parameter.leistungKw;
    }

    mittelCop = copReg ? copVonTemp(copReg, temps[Math.floor(startH)]) : null;
  }

  if (fenster.length === 0) return { ...leer, error: "kein Fenster" };

  // Übernahme in den Wochen-Fahrplan: Schaltpunkte je Block (ein Heiztakt, WW am Ende).
  const wochentag = (new Date(`${datumIso}T12:00:00`).getDay() + 6) % 7;
  const ueberlappH = parameter.ueberlappMin / 60;
  const fmtH = (h: number) => {
    const hh = Math.floor(h);
    const mm = Math.round((h - hh) * 60);
    return `${pad2(hh)}:${pad2(mm)}`;
  };

  function pad2(n: number) {
    return String(n).padStart(2, "0");
  }
  const cur = db.getWpSchedule();
  const alt: any[] = [];
  for (const e of cur) {
    const tage: number[] = Array.isArray(e.tage) ? e.tage : [];
    if (!tage.includes(wochentag)) {
      alt.push(e);
      continue;
    }
    if (tage.length === 1) continue;
    alt.push({ ...e, tage: tage.filter((x) => x !== wochentag) });
  }

  const neu = [...alt];
  // Warmwasser nur am Ende des LETZTEN Blocks.
  const letzter = fenster[fenster.length - 1];
  const wwStartH = Math.max(letzter.startH, letzter.endH - parameter.wwOffsetKwh / parameter.leistungKw);
  const heizAus = Math.min(letzter.endH, wwStartH + ueberlappH);
  fenster.forEach((block, i) => {
    const istLetzter = i === fenster.length - 1;
    neu.push({
      tage: [wochentag],
      zeit: fmtH(block.startH),
      aktionen: [
        { set: "SetHeatpump", value: 1 },
        { set: "SetOperationMode", value: 0 },
      ],
      aktiv: true,
    });

    if (istLetzter) {
      neu.push({
        tage: [wochentag],
        zeit: fmtH(wwStartH),
        aktionen: [{ set: "SetOperationMode", value: 4 }],
        aktiv: true,
      });
      neu.push({
        tage: [wochentag],
        zeit: fmtH(heizAus),
        aktionen: [{ set: "SetOperationMode", value: 3 }],
        aktiv: true,
      });
      neu.push({
        tage: [wochentag],
        zeit: fmtH(block.endH >= 24 ? 23.98 : block.endH),
        aktionen: [{ set: "SetHeatpump", value: 0 }],
        aktiv: true,
      });
    } else {
      neu.push({
        tage: [wochentag],
        zeit: fmtH(block.endH >= 24 ? 23.98 : block.endH),
        aktionen: [{ set: "SetHeatpump", value: 0 }],
        aktiv: true,
      });
    }
  });

  db.setWpSchedule(neu);
  return { ok: true, fenster, kostenEur, co2Kg, mittelCop, laufzeitH };
}

// Benachrichtigung über den automatisch übernommenen Fahrplan für morgen.
export async function sendAutoFahrplanNotify(
  datumIso: string,
  modus: string,
  erg: {
    fenster: Array<{ startH: number; endH: number }>;
    kostenEur: number;
    co2Kg: number;
    mittelCop: number | null;
    laufzeitH: number;
  },
): Promise<void> {
  const name: Record<string, string> = {
    temp: "Außentemperatur-optimal",
    pv: "PV-optimal",
    spot: "Strompreis-optimal",
    co2: "CO₂-optimal",
    opt: "Multikriteriell optimiert",
  };

  const fmtH = (h: number) => {
    const hh = Math.floor(h);
    const mm = Math.round((h - hh) * 60);
    return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
  };

  const fenster = erg.fenster.map((b) => `${fmtH(b.startH)}–${fmtH(b.endH)}`).join(" + ");
  const text =
    `Neuer WP-Fahrplan für morgen (${datumIso}), ${name[modus] ?? modus}:\n` +
    `Laufzeit ${fenster} (${erg.laufzeitH.toFixed(1)} h)\n` +
    `Erwartete Kosten ${erg.kostenEur.toFixed(2)} € (ohne PV-Ertrag)\n` +
    `CO₂ ${erg.co2Kg.toFixed(2)} kg · erwarteter COP ${erg.mittelCop != null ? erg.mittelCop.toFixed(2) : "–"}`;

  // Als konfigurierbarer Auslöser: geht nur an die Kanäle, die dem Auslöser
  // "wp:fahrplan_morgen" in den Benachrichtigungseinstellungen zugeordnet sind.
  try {
    await sendNtfy(text, { title: "Wärmepumpe: Fahrplan morgen", tags: ["calendar"], triggerId: "wp:fahrplan_morgen" });
  } catch {
    /* ignore */
  }
}

// Kennzahlen eines Einzelvarianten-Fensters – IDENTISCHE Methodik wie der
// multikriterielle Plan (bewerte() in fahrplanOpt.ts): 15-Min-Slots, je Slot
// leistungKw×0,25 kWh, effektive Kosten = Netzanteil×Bezugspreis +
// PV-Anteil×entgangene Einspeisevergütung (PV-Anteil = Autarkie-Schätzung je
// Globalstrahlungsklasse), CO₂ über die Netzintensität, COP-Mittel. Zusätzlich
// die reinen Netzbezugskosten (a=0, ohne PV-Gutschrift) als Obergrenze. Damit
// sind alle vier Einzelvarianten und der Opt-Plan direkt vergleichbar.
function kennzahlenFenster(
  datumIso: string,
  fenster: { startH: number; endH: number } | null,
  basis: any,
  autarkieModell: any,
  copReg: any,
  einspeiseEur: number,
  leistungKw: number,
): { kostenEur: number; kostenBezugEur: number; co2Kg: number; mittelCop: number | null } | null {
  if (!fenster) return null;
  const kwh = leistungKw * 0.25;
  let kostenEur = 0;
  let kostenBezugEur = 0;
  let co2Kg = 0;
  let copSum = 0;
  let copN = 0;
  let slots = 0;
  const anfang = Math.round(fenster.startH * 4);
  const ende = Math.round(fenster.endH * 4);
  for (let viertel = anfang; viertel < ende; viertel++) {
    const stunde = Math.floor(viertel / 4);
    const bezugQ = basis.spotByTagQ?.[datumIso]?.[viertel];
    const bezugH = basis.spotByTagH?.[datumIso]?.[stunde];
    const bezug = bezugQ != null ? bezugQ / 100 : bezugH != null ? bezugH / 100 : null;
    const autarkie = Math.max(
      0,
      Math.min(1, autarkieFuerStunde(autarkieModell, basis.solarByTagH?.[datumIso]?.[stunde] ?? null) ?? 0),
    );
    const temp = basis.tempByTagH?.[datumIso]?.[stunde];
    const cop = copReg && temp != null ? copVonTemp(copReg, temp) : null;
    const co2 = basis.co2ByTagH?.[datumIso]?.[stunde];
    if (bezug != null) {
      kostenEur += ((1 - autarkie) * bezug + autarkie * einspeiseEur) * kwh;
      kostenBezugEur += bezug * kwh;
    }
    if (co2 != null) co2Kg += (co2 / 1000) * kwh;
    if (cop != null && cop > 0) {
      copSum += cop;
      copN++;
    }
    slots++;
  }

  if (slots === 0) return null;
  return { kostenEur, kostenBezugEur, co2Kg, mittelCop: copN > 0 ? copSum / copN : null };
}

router.get("/api/wp/steuerempfehlung", async (req, res) => {
  try {
    const defaultTarif0 = (() => {
      const a = db.loadSettings();
      return a.tarifMode === "dyn" ? (a.paragraf14aAktiv ? "dynM3" : "dyn") : a.paragraf14aAktiv ? "fixM3" : "fix";
    })();
    const tarifWahl = typeof req.query?.tarif === "string" ? req.query.tarif : defaultTarif0;
    const defaultTarif = defaultTarif0;
    // Gesamte Datenbasis (gecacht) holen: Temperatur, PV, Bruttopreis, CO₂, Laufzeit.
    const basis = await sammleSteuerDaten(tarifWahl);
    const { tageStr, tempByTagH, pvByTagH, spotByTagH, co2ByTagH } = basis;
    // Einzelpläne nutzen dieselbe Wärme÷COP-Laufzeit wie die Optimierung (laufzeitByTag).
    const empf = berechneEmpfehlung(
      tageStr.map((t) => ({ datum: t, temps: tempByTagH[t], pv: pvByTagH[t], spot: spotByTagH[t], co2: co2ByTagH[t] })),
      basis.laufzeitByTag,
      gemessenerVerlust()?.grenze ?? undefined,
    );

    // Herleitungsdaten für die ausführliche Darstellung (Wärme- und COP-Regression aus
    // den Monitoring-Daten, plus je Tag der "Arbeitspunkt" = ØTemp, Wärmebedarf, COP,
    // elektrische Leistung, Laufzeit).
    const waermeReg = waermeFuerPlan();
    const copRegH = schaetzeCopRegression();
    const spH = getSteuerParams();
    const herleitung = {
      waermeReg,
      copReg: copRegH,
      wwOffsetKwh: spH.wwOffsetKwh,
      leistungKw: spH.leistungKw,
      tage: Object.fromEntries(
        tageStr.map((t) => {
          const vorhanden = tempByTagH[t].filter((x): x is number => typeof x === "number");
          const avgTemp = vorhanden.length ? vorhanden.reduce((a, b) => a + b, 0) / vorhanden.length : null;
          const heizWaerme = waermeReg && avgTemp != null ? Math.max(0, waermeReg.a * avgTemp + waermeReg.b) : null;
          const cop = avgTemp != null && (copRegH || waermeReg?.ausHuelle) ? copFuerPlan(copRegH, avgTemp) : null;
          const elektrischKwh = heizWaerme != null && cop != null ? heizWaerme / cop + spH.wwOffsetKwh : null;
          return [t, { avgTemp, heizWaerme, cop, elektrischKwh, laufzeitH: basis.laufzeitByTag[t] ?? null }];
        }),
      ),
    };

    // Vollständigkeit der Prognosen je Tag (für gestrichelte Linien bei fehlenden Daten):
    // Temperatur/PV vorhanden = mindestens ein Nicht-Null-Wert; Spot = Börsenpreise da.
    const vollstaendig: Record<string, { temp: boolean; pv: boolean; spot: boolean; co2: boolean }> = {};
    // Bei Fixtarif gilt für morgen derselbe (konstante) Preis wie heute – es braucht
    // keine Börsenpreise, die Preislinie ist also vollständig (nicht gestrichelt).
    const istDynTarif = tarifWahl === "dyn" || tarifWahl === "dynM3";
    for (const t of tageStr) {
      vollstaendig[t] = {
        temp: tempByTagH[t].some((v) => v != null),
        pv: pvByTagH[t].some((v) => v != null),
        spot: !istDynTarif || (db.getSpotpreise(t)?.prices?.length ?? 0) >= 24,
        // CO₂ ist durch die Fortführung immer "vorhanden"; ab welcher Stunde die Linie
        // gestrichelt (fortgeführt) ist, sagt co2EchtBis.
        co2: co2ByTagH[t].some((v) => v != null),
      };
    }

    // PV-/COP-bewusste Kosten-/CO₂-Kennzahlen je Einzelvariante (gleiche Methodik
    // wie der multikriterielle Plan) für direkte Vergleichbarkeit.
    const autarkieModell = lerneAutarkieModell();
    const einspeiseEur = einspeiseWertEur(db.loadSettings());
    const lkw = spH.leistungKw;
    const tageMitKennzahlen = (empf.tage as any[]).map((t) => ({
      ...t,
      kennzahlen: {
        temp: kennzahlenFenster(t.datum, t.fensterTemp, basis, autarkieModell, copRegH, einspeiseEur, lkw),
        pv: kennzahlenFenster(t.datum, t.fensterPv, basis, autarkieModell, copRegH, einspeiseEur, lkw),
        spot: kennzahlenFenster(t.datum, t.fensterSpot, basis, autarkieModell, copRegH, einspeiseEur, lkw),
        co2: kennzahlenFenster(t.datum, t.fensterCo2, basis, autarkieModell, copRegH, einspeiseEur, lkw),
      },
    }));

    res.json({
      ok: true,
      ...empf,
      tage: tageMitKennzahlen,
      tarif: tarifWahl,
      defaultTarif,
      vollstaendig,
      co2EchtBis: basis.co2EchtBis,
      hatWetterQuelle: hatWetterQuelle(),
      herleitung,
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: meldungVon(e) });
  }
});

router.get("/api/wp/steuerempfehlung/params", (_req, res) => {
  res.json({ ok: true, params: getSteuerParams() });
});

// --- Gewichte/Parameter der multikriteriellen Optimierung (persistiert) -------
router.get("/api/wp/optgewichte", (_req, res) => {
  const raw = db.getSettingRaw("wpOptGewichte");
  let gewichte: unknown = null;
  try {
    gewichte = raw ? JSON.parse(raw) : null;
  } catch {
    gewichte = null;
  }

  res.json({
    ok: true,
    gewichte: gewichte ?? { wKosten: 1, wCo2: 1, wEff: 1, norm: "euro", maxBloecke: 1, taktstrafe: 0.05 },
  });
});

router.post("/api/wp/optgewichte", (req, res) => {
  const koerper = req.body ?? {};
  const num = (v: unknown, d: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : d;
  };
  const gewichte = {
    wKosten: num(koerper.wKosten, 1),
    wCo2: num(koerper.wCo2, 1),
    wEff: num(koerper.wEff, 1),
    norm: koerper.norm === "minmax" ? "minmax" : "euro",
    maxBloecke: Math.max(1, Math.round(num(koerper.maxBloecke, 1))),
    taktstrafe: Math.max(0, num(koerper.taktstrafe, 0.05)),
  };

  db.setSettingRaw("wpOptGewichte", JSON.stringify(gewichte));
  res.json({ ok: true, gewichte: gewichte });
});

// --- Automatische Fahrplanübernahme ------------------------------------------
// Gespeichert wird genau EINE gewählte Option (oder "aus"). Mögliche Werte:
// "aus" | "temp" | "pv" | "spot" | "co2" | "opt" (multikriteriell optimiert).
router.get("/api/wp/autofahrplan", (_req, res) => {
  const modus = db.getSettingRaw("autoFahrplanModus") || "aus";
  const letzte = db.getSettingRaw("autoFahrplanLetzte") || "";
  const abStunde = Number(db.getSettingRaw("autoFahrplanAbStunde")) || 18;
  res.json({ ok: true, modus, letzte, abStunde });
});

router.post("/api/wp/autofahrplan", (req, res) => {
  const erlaubt = ["aus", "temp", "pv", "spot", "co2", "opt"];
  if (typeof req.body?.modus === "string") {
    const modus = erlaubt.includes(req.body.modus) ? req.body.modus : "aus";
    db.setSettingRaw("autoFahrplanModus", modus);
  }
  if (req.body?.abStunde != null) {
    const h = Math.max(0, Math.min(23, Math.round(Number(req.body.abStunde))));
    if (Number.isFinite(h)) db.setSettingRaw("autoFahrplanAbStunde", String(h));
  }
  res.json({
    ok: true,
    modus: db.getSettingRaw("autoFahrplanModus") || "aus",
    abStunde: Number(db.getSettingRaw("autoFahrplanAbStunde")) || 18,
  });
});

// Multikriterielle Fahrplanoptimierung (Stufe 1): gewichtete Kombination aus Kosten,
// CO₂ und Effizienz, gelöst per MILP (HiGHS). Nutzt dieselben Stundendaten wie die
// Steuerempfehlung (Bezugspreis + CO₂-Prognose) plus einen aus der COP-Regression
// geschätzten COP je Stunde. Liefert je Tag den optimierten Plan + Kennzahlen.
const fahrplanOptHandler = async (req: any, res: any) => {
  try {
    // Parameter: bei POST aus Body (für editierte Modelle) sonst Query.
    const angaben = { ...(req.query as Record<string, string>), ...(req.method === "POST" ? req.body : {}) } as Record<
      string,
      string
    >;
    const num = (v: string | undefined, d: number) => {
      const n = Number(v);
      return Number.isFinite(n) ? n : d;
    };

    const optParams = {
      gewichte: { kosten: num(angaben.wKosten, 1), co2: num(angaben.wCo2, 1), effizienz: num(angaben.wEff, 1) },
      normierung: (angaben.norm === "minmax" ? "minmax" : "euro") as "euro" | "minmax",
      co2PreisEurProKg: num(angaben.co2Preis, 0.2), // Default 200 €/t = 0,20 €/kg
      leistungKw: getSteuerParams().leistungKw,
      maxBloecke: Math.max(1, Math.round(num(angaben.maxBloecke, 1))),
      taktstrafe: Math.max(0, num(angaben.taktstrafe, 0.05)), // Default: moderater Zuschlag je Start
      minBlockH: Math.max(0, num(angaben.minBlockH, 2)), // Default: Blöcke mind. 2 h
      slotDauerH: 0.25, // Viertelstundenraster (96 Slots)
    };

    const basis = await sammleSteuerDaten(angaben.tarif);
    // COP(T)-Regression aus der Heiz-COP-Historie (Scatter-Daten) der letzten 120 Tage.
    const copReg = schaetzeCopRegression();
    // PV-Approximation: Autarkie-Modell (Bewölkung×Tageszeit, 7 Tage) + Einspeisevergütung.
    const autarkieModell = lerneAutarkieModell();
    const einspeiseEur = einspeiseWertEur(db.loadSettings());
    const tage = basis.tageStr.map((tag) => {
      // 96 Viertelstunden-Slots. Temperatur/CO₂ liegen stündlich vor (je 4 Slots gleich),
      // der Strombezugspreis je Viertelstunde (bei dyn. Tarif echt viertelstündlich).
      const slots = Array.from({ length: 96 }, (_, viertel) => {
        const stunde = Math.floor(viertel / 4);
        return {
          h: viertel,
          bezugsEurProKwh:
            basis.spotByTagQ[tag][viertel] != null ? (basis.spotByTagQ[tag][viertel] as number) / 100 : null, // ct→€
          co2GPerKwh: basis.co2ByTagH[tag][stunde],
          cop: copReg ? copVonTemp(copReg, basis.tempByTagH[tag][stunde]) : null,
          // PV-Approximation: geschätzte Autarkie dieser Stunde + Einspeisevergütung.
          autarkie: autarkieFuerStunde(autarkieModell, basis.solarByTagH[tag]?.[stunde] ?? null),
          einspeiseEurProKwh: einspeiseEur,
        };
      });

      return { datum: tag, slots, laufzeitH: basis.laufzeitByTag[tag] };
    });

    // Optional editierte LP-Modelle je Tag (bei POST): haben Vorrang vor dem generierten.
    const lpOverrides: Record<string, string> = (req.method === "POST" && req.body?.lpOverrides) || {};
    const ergebnisse: Record<string, unknown> = {};
    for (const tg of tage) {
      ergebnisse[tg.datum] = await optimiereFahrplan(tg.slots, tg.laufzeitH, optParams, lpOverrides[tg.datum]);
    }
    res.json({
      ok: true,
      params: optParams,
      tage: ergebnisse,
      copRegression: copReg,
      autarkieInfo: { punkte: autarkieModell.punkte, gesamt: autarkieModell.gesamt, einspeiseEurProKwh: einspeiseEur },
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: meldungVon(e) });
  }
};

router.get("/api/wp/fahrplanopt", fahrplanOptHandler);
router.post("/api/wp/fahrplanopt", fahrplanOptHandler);

router.post("/api/wp/steuerempfehlung/params", (req, res) => {
  res.json({ ok: true, params: setSteuerParams(req.body ?? {}) });
});
