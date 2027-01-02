// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstellen für Wärmepumpe und Warmwasser.

import { istSystem } from "../gemeinsam/systeme/ausdruck.js";
import { ladevorgaenge } from "../mobilitaet/ladevorgaenge.js";
import { Router } from "express";
import { getAbkuehlung } from "../waerme/abkuehlung.js";
import { getAllHubSubDevices } from "../geraete/ccu.js";
import * as db from "../db.js";
import { getHeishaRawValue, heishaRawVorhanden } from "../quellen/fetcher.js";
import {
  buildCurveJson,
  HEISHA_COMMANDS,
  HEISHA_CURVE_READ,
  HEISHA_PROFILE_MAP,
  sendHeishaCommands,
} from "../geraete/heishaControl.js";
import { HEISHA_CATALOG, HEISHA_DEFAULT_NAMES } from "../geraete/heishamon.js";
import { getLastRead, getSources, isStale, powerOf } from "../poller.js";
import { WP_BEDIENEN } from "../nutzer/rechte.js";
import { lastRead } from "../poller/messwerte.js";
import {
  brennstoffLive,
  brennstoffZaehler,
  hauptwert,
  machtWarmwasser,
  wwFeld,
  wwZaehler,
} from "../waerme/brennstoff.js";
import { waermebilanz } from "../waerme/waermebilanz.js";
import { hausRaeume } from "../waerme/raeume.js";
import { HEISHA_ZWECK, feldMit, mitZweck, zahlMit, type Anzeige } from "../quellen/zuordnung.js";
import { pumpeLeistungW, type Zweck } from "../quellen/sources.js";
import { aggregateWpKpi, backfillWpKpi, wpAuswahl, wpKpiJeTag } from "../waerme/wpkpi.js";
import { istSchedulerAktiv, schalteFahrplan, setSchedulerAktiv } from "../waerme/wpScheduler.js";
import { getBoostState, istBoostAktiv, startWwBoost, stopWwBoost } from "../waerme/wwBoost.js";
import { ARTEN, erzeuger, speicher, speicherListe, speicherVon, waermeerzeuger } from "../waerme/warmwasser.js";
import { istHeishamon, mitBild, steuerWp, wpListe, wpOder } from "../waerme/wpGeraet.js";
import { anlageLive, wwBetrieb } from "../anlage/live.js";
import { bestaetigt } from "../anlage/stand.js";
import {
  alsExtra,
  extras,
  kesselBau,
  ohneZentrale,
  unpassend,
  wpBau,
  type Extra,
  type WpBau,
} from "../anlage/wpBau.js";
import { getAcState } from "../geraete/mitsubishiac.js";
import { aktuelleSpeicherWaerme, computeWwKpi, warmwasserAktivitaet } from "../waerme/wwkpi.js";
import { isoToday } from "./gemeinsam.js";
import { gebaeudeJetzt } from "../waerme/hauswerte.js";

export const router = Router();
// `geraet` in der Adresse meint eine Wärmepumpe, ohne Angabe zählen alle zusammen. `speicher` entsprechend den
// Hauptspeicher.
const wahl = (g: unknown) => wpAuswahl(typeof g === "string" ? g : null);
const text = (x: unknown) => (typeof x === "string" && x ? x : null);

// --- HeishaMon-Datenpunkt-Katalog (für die Wärmepumpen-Auswahl) ---
router.get("/api/heishamon/catalog", (_req, res) => {
  res.json({ ok: true, catalog: HEISHA_CATALOG, defaults: HEISHA_DEFAULT_NAMES });
});

// --- HeishaMon-Schreibsteuerung (Etappe 1: Schreib-Grundlage) ---
// Liefert den Befehlskatalog (für UI) + ob die Steuerung für die WP-Quelle aktiv ist.
router.get("/api/heishamon/control", (_req, res) => {
  const wp = steuerWp(getSources());
  res.json({
    ok: true,
    commands: HEISHA_COMMANDS.map((c) => (WP_BEDIENEN.has(c.set) ? c : { ...c, nurVerwalter: true })),
    controlEnabled: wp?.heishaControlEnabled === true,
    serie: wp?.heishaSerie ?? "J",
    zonen: wp?.heishaZonen ?? 1,
    hatQuelle: !!wp,
    externerUebergang: wp?.heishaExternerUebergang === true,
    // Erreichbarkeit: wann wurden zuletzt Daten gelesen? (für Warnung bei Ausfall)
    erreichbar: wp ? getLastRead(wp.id) != null : false,
    // Aktuelle Ist-Werte je steuerbarem Parameter (SET-Befehl -> gelesener Wert),
    // damit das Panel neben den Bedienelementen den aktuell gültigen Zustand anzeigt.
    // Gelesen aus der rohen HeishaMon-Antwort im Speicher (NICHT persistiert, nicht
    // Teil der Default-Auswahl) – die volle JSON enthält ohnehin alle Datenpunkte.
    istWerte: (() => {
      if (!wp) return {};
      const out: Record<string, number> = {};
      for (const m of HEISHA_PROFILE_MAP) {
        const v = getHeishaRawValue(wp.id, m.readName);
        if (v != null) out[m.set] = v;
      }
      return out;
    })(),
    // Aktuelle Heizkurven-Ist-Werte (Zone 1 Heizen) + Kontext für den Editor.
    kurve: (() => {
      if (!wp || !heishaRawVorhanden(wp.id)) return null;
      const rohwert = (name: string) => getHeishaRawValue(wp.id, name);
      return {
        targetHigh: rohwert("Z1_Heat_Curve_Target_High_Temp"),
        targetLow: rohwert("Z1_Heat_Curve_Target_Low_Temp"),
        outsideHigh: rohwert("Z1_Heat_Curve_Outside_High_Temp"),
        outsideLow: rohwert("Z1_Heat_Curve_Outside_Low_Temp"),
        aussenJetzt: rohwert("Outside_Temp"),
        vorlaufZiel: rohwert("Main_Target_Temp"),
        heatingMode: rohwert("Heating_Mode"), // 0=Kurve, 1=Direkt
        sensorModus: rohwert("Z1_Sensor_Settings"), // 0=Wasser, 1/2=Thermostat, 3=Thermistor
      };
    })(),
  });
});

// --- Live-Momentaufnahme der WP-Werte für die Energiefluss-Visualisierung ---
// Liefert eine kompakte Momentaufnahme aller für die animierte Darstellung
// benötigten Werte, bei HeishaMon aus der rohen, im Speicher gehaltenen Antwort. Bei jeder anderen
// Wärmepumpe zählt, was der Nutzer den Messwerten als Bedeutung zugeordnet hat.
const HEISHA_NAME: Partial<Record<Zweck, string>> = Object.fromEntries(
  Object.entries(HEISHA_ZWECK).map(([n, z]) => [z, n]),
);

const NAME_ZWECK = new Map(Object.entries(HEISHA_NAME).map(([z, n]) => [n, z as Zweck]));

// Zahlenwert mit dieser Bedeutung, in der Einheit, mit der die Liveansicht rechnet.
export function wertAusZuordnung(l: Anzeige[] | undefined, z: Zweck): number | null {
  const x = zahlMit(l, z);
  const e = mitZweck(l, z)?.unit ?? "";
  if (x == null) return typeof mitZweck(l, z)?.value === "boolean" ? Number(mitZweck(l, z)!.value) : null;
  return e === "kW" ? x * 1000 : e === "m³/h" ? x / 0.06 : /^l\/h$/i.test(e) ? x / 60 : x;
}

router.get("/api/waermepumpe/flow", (req, res) => {
  const quelle = wpOder(getSources(), req.query.geraet);
  const wp =
    quelle && mitBild(quelle)
      ? quelle
      : (steuerWp(getSources()) ?? getSources().find((s) => mitBild(s) && s.enabled !== false));
  if (!wp) return res.json({ ok: true, hatQuelle: false });
  const heisha = istHeishamon(wp);
  const anzeige = getLastRead(wp.id)?.display;
  const rohwert = (name: string) => {
    if (heisha) return getHeishaRawValue(wp.id, name);
    if (NAME_ZWECK.has(name)) return wertAusZuordnung(anzeige, NAME_ZWECK.get(name)!);
    return null;
  };

  const vorlauf = rohwert("Main_Outlet_Temp");
  const ruecklauf = rohwert("Main_Inlet_Temp");
  // „Extra"-Block ist präziser, falls vorhanden; sonst Standardwert.
  const macht = heisha
    ? null
    : wwBetrieb(anzeige ?? [], wertAusZuordnung(anzeige, "heizleistung"), wertAusZuordnung(anzeige, "wwLeistung"));
  const heizRoh = rohwert("Heat_Power_Production_Extra") ?? rohwert("Heat_Power_Production");
  const wwRoh = rohwert("DHW_Power_Production_Extra") ?? rohwert("DHW_Power_Production");
  // Meldet das Gerät nur eine Wärmeleistung, gilt sie für den Weg, den es gerade bedient.
  const heizThermW = macht === true && wwRoh == null ? 0 : heizRoh;
  const heizElektrW = rohwert("Heat_Power_Consumption_Extra") ?? rohwert("Heat_Power_Consumption");
  const wwThermW = macht === true && wwRoh == null ? heizRoh : wwRoh;
  const wwElektrW = rohwert("DHW_Power_Consumption_Extra") ?? rohwert("DHW_Power_Consumption");
  // Elektrische Aufnahme: Die HeishaMon-Werte sind nur grobe Schätzungen der WP
  // (200-W-Raster). Ist der Quelle ein externes Messgerät zugeordnet
  // (powerSourceId, z. B. Shelly), gilt dessen Messwert für die Gesamtaufnahme.
  // Fehlt er oder ist er veraltet, bleibt der HeishaMon-Schätzwert als Rückfall.
  let elektrischW: number | null = null;

  let elektrischQuelle: string | null = null;
  if (wp.powerSourceId && !isStale(wp.powerSourceId)) {
    const p = getLastRead(wp.powerSourceId)?.values.power;
    if (typeof p === "number" && Number.isFinite(p)) {
      elektrischW = Math.max(0, Math.round(p));
      elektrischQuelle = getSources().find((s) => s.id === wp.powerSourceId)?.label ?? wp.powerSourceId;
    }
  }

  if (!heisha && elektrischW == null) {
    const p = getLastRead(wp.id)?.values.power;
    if (typeof p === "number" && Number.isFinite(p)) {
      elektrischW = Math.max(0, Math.round(p));
      elektrischQuelle = wp.label;
    }
  }

  const aussen = rohwert("Outside_Temp");

  // Heizkreispumpen-Leistung aus dem Volumenstrom und der in der Quellenkonfig
  // hinterlegten Kennlinie (sonst Default-Kennlinie). Dieser Verbrauch ist Teil
  // der gemessenen elektrischen Aufnahme der WP (kein zusätzlicher Verbraucher).
  const durchflussV = rohwert("Pump_Flow");
  const pumpeW = heisha ? Math.round(pumpeLeistungW(durchflussV ?? 0, (wp as any).wpPumpeKennlinie)) : null;

  // Kühlbetrieb aus Operating_Mode_State (1=Cool, 5=Cool+DHW, 7=Auto(Cool), 8=Auto(Cool)+DHW).
  const modusRaw = rohwert("Operating_Mode_State");
  const frequenz = rohwert("Compressor_Freq");
  const kuehlen = heisha
    ? modusRaw != null && [1, 5, 7, 8].includes(Math.round(modusRaw))
    : /cool|k(ü|ue)hl/i.test(String(mitZweck(anzeige, "betriebsmodus")?.value ?? ""));

  // WW-Speicher-Details, die HeishaMon NICHT liefert, aber über Shelly erfasst
  // werden – dieselben Quellen wie auf der Warmwasser-Seite:
  //  - obere/untere Speichertemperatur: getLatestWarmwasser() (tankUp/tankDown)
  //  - Heizstab-Leistung: Quelle(n) mit deviceType "heater" (Shelly), powerOf()
  //  - Solarthermie-Pumpenleistung: Quelle "solarthermie" (Shelly PM), powerOf()
  let wwObenC: number | null = null,
    wwUntenC: number | null = null;
  // Laufende Erzeuger außer der Wärmepumpe selbst, je Art zusammengefasst
  const geraete = erzeuger(getSources()).filter((g) => g.aktiv);
  const tank = speicherVon(wp.id, getSources());
  const andere = [...new Set(geraete.filter((g) => g.id !== wp.id).map((g) => g.art))].map((art) => {
    const l = geraete.filter((g) => g.art === art && g.id !== wp.id);
    return {
      art,
      label: ARTEN[art].label,
      w: Math.round(l.reduce((s, g) => s + powerOf(g.id), 0)),
      an: l.some((g) => powerOf(g.id) > g.abW),
    };
  });

  const von = (art: string) => andere.find((x) => x.art === art);
  let heizstabW: number | null = null,
    heizstabAn = false;
  let solarThermPumpeW: number | null = null,
    solarThermPumpeAn = false;
  const solarKollektorC: number | null = null; // kein separater Kollektorfühler angebunden
  try {
    const ww = db.getLatestWarmwasser(tank.id);
    wwObenC = ww?.tankUp ?? null; // oberer Speicherfühler
    wwUntenC = ww?.tankDown ?? null; // unterer Speicherfühler
  } catch {
    /* optional */
  }

  // Thermisch gespeicherte Energie im Warmwasserspeicher – dieselbe Berechnung
  // wie auf der Warmwasser-Seite (Formel über die beiden Speicherfühler).
  let wwSpeicherKwh: number | null = null;
  try {
    wwSpeicherKwh = aktuelleSpeicherWaerme(tank.id).kwh;
  } catch {
    /* optional */
  }

  if (von("heizstab")) {
    heizstabW = von("heizstab")!.w;
    heizstabAn = von("heizstab")!.an;
  }
  if (von("solar")) {
    solarThermPumpeW = von("solar")!.w;
    solarThermPumpeAn = von("solar")!.an;
  }

  res.json({
    ok: true,
    hatQuelle: true,
    erreichbar: getLastRead(wp.id) != null,
    heishamon: heisha,
    serie: wp.heishaSerie ?? "J",
    bau: {
      ...wpBau(bestaetigt(), wp.id, {
        solar: !!von("solar"),
        heizstab: !!von("heizstab"),
        tank: tank.da || !!von("heizstab") || !!von("solar") || rohwert("DHW_Temp") != null,
        kesselWw: kesselListe().some((x) => x.warmwasser),
      }),
      ...hausZusatz(),
    },
    raeume: hausRaeume().map(({ geraete: _g, ...r }) => r),
    warmwasser: {
      kessel: kesselListe(),
      speicher: tank.da,
      liter: tank.liter,
      vollKwh: tank.vollKwh,
      wpMacht: geraete.some((g) => g.id === wp.id),
      erzeuger: andere,
    },
    werte: {
      aussen,
      vorlauf,
      ruecklauf,
      vorlaufZiel: rohwert("Main_Target_Temp"),
      spreizung: vorlauf != null && ruecklauf != null ? Math.round((vorlauf - ruecklauf) * 10) / 10 : null,
      durchfluss: rohwert("Pump_Flow"),
      kompressorHz: frequenz,
      kompressorEinheit: heisha ? "Hz" : mitZweck(anzeige, "kompressor")?.unit || "Hz",
      soleEin: heisha ? null : wertAusZuordnung(anzeige, "soleEin"),
      soleAus: heisha ? null : wertAusZuordnung(anzeige, "soleAus"),
      kompressorStrom: rohwert("Compressor_Current"),
      luefterRpm: rohwert("Fan1_Motor_Speed"),
      luefter2Rpm: rohwert("Fan2_Motor_Speed"),
      verdampferAus: rohwert("Eva_Outlet_Temp"),
      heissgas: rohwert("Discharge_Temp"),
      hexAustritt: rohwert("Main_Hex_Outlet_Temp"), // Flüssigkeitsleitung nach WT
      aussenrohr: rohwert("Outside_Pipe_Temp"),
      innenrohr: rohwert("Inside_Pipe_Temp"),
      bypass: rohwert("Bypass_Outlet_Temp"),
      economizer: rohwert("Economizer_Outlet_Temp"),
      defrostTemp: rohwert("Defrost_Temp"),
      ipm: rohwert("Ipm_Temp"),
      hochdruck: rohwert("High_Pressure"),
      niederdruck: rohwert("Low_Pressure"),
      heizThermW,
      heizElektrW,
      wwThermW,
      wwElektrW,
      elektrischW,
      elektrischQuelle,
      wwIst: rohwert("DHW_Temp"),
      wwZiel: rohwert("DHW_Target_Temp"),
      pumpeDuty: rohwert("Pump_Duty"),
      wasserdruck: rohwert("Water_Pressure"),
      // 0=Heizen/Raum, >0=Warmwasser
      dreiWege: heisha ? rohwert("ThreeWay_Valve_State") : macht == null ? null : Number(macht),
      kompressorAn: frequenz != null ? frequenz > 0 : !heisha && (elektrischW ?? 0) > 200,
      abtauen: (rohwert("Defrosting_State") ?? 0) > 0,
      wpAn: heisha ? (rohwert("Heatpump_State") ?? 0) > 0 : frequenz != null ? frequenz > 0 : (elektrischW ?? 0) > 200,
      modus: rohwert("Operating_Mode_State"),
      kuehlen,
      pumpeW,
      ...gebaeudeJetzt(aussen), // dieselben Werte wie auf der Seite Heizlast
      // WW-Speicher (oben/unten-Fühler, Heizstab, Solarthermie) – Shelly, s.o.
      wwObenC,
      wwUntenC,
      wwSpeicherKwh,
      heizstabW,
      heizstabAn,
      solarKollektorC,
      solarThermPumpeW,
      solarThermPumpeAn,
    },
  });
});

// Details zur Abkühlkurven-Auswertung (thermische Zeitkonstante τ des Gebäudes).
// ?force=1 erzwingt eine Neuberechnung aus den persistierten Daten.
router.get("/api/waermepumpe/abkuehlung", (req, res) => {
  res.json({ ok: true, ...getAbkuehlung(req.query.force === "1") });
});

// Sendet einen oder mehrere SET-Befehle an HeishaMon (nur wenn freigeschaltet).
// Body: { befehle: [{ set, value }, ...] }. Protokolliert jeden Schreibvorgang.
router.post("/api/heishamon/control", async (req, res) => {
  const wp = steuerWp(getSources());
  if (!wp) return res.status(404).json({ ok: false, error: "Keine HeishaMon-Wärmepumpe konfiguriert" });
  const befehle = Array.isArray(req.body?.befehle) ? req.body.befehle : [];
  if (befehle.length === 0) return res.status(400).json({ ok: false, error: "Keine Befehle angegeben" });
  const antwort = await sendHeishaCommands(wp.url ?? "", wp.heishaControlEnabled === true, befehle);
  // Schreibprotokoll: jeden Befehl mit Ergebnis festhalten.
  for (const erg of antwort.results) {
    db.addHeishaLog(wp.id, erg.set, erg.value, erg.ok, erg.error ?? null);
  }
  res.json(antwort);
});

// Schreibprotokoll der letzten Steuerbefehle.
router.get("/api/heishamon/control/log", (req, res) => {
  const limit = Math.max(1, Math.min(500, Number(req.query?.limit) || 100));
  res.json({ ok: true, log: db.getHeishaLog(limit) });
});

// --- Wärmepumpen-Einstellungsprofile (Sichern/Wiederherstellen) ---
// Liste aller gespeicherten Profile.
router.get("/api/heishamon/profiles", (_req, res) => {
  res.json({ ok: true, profiles: db.getWpProfiles() });
});

// Aktuellen Einstellungssatz der WP als Profil sichern. Liest die Ist-Werte aus dem
// letzten HeishaMon-Snapshot über die TOP->SET-Zuordnung.
router.post("/api/heishamon/profiles", (req, res) => {
  const name = typeof req.body?.name === "string" && req.body.name.trim() ? req.body.name.trim().slice(0, 80) : null;
  if (!name) return res.status(400).json({ ok: false, error: "Kein Name angegeben" });
  const wp = steuerWp(getSources());
  if (!wp) return res.status(404).json({ ok: false, error: "Keine HeishaMon-Wärmepumpe konfiguriert" });
  // Aus der Rohantwort, denn die Anzeigewerte enthalten nur ausgewählte Datenpunkte.
  if (!heishaRawVorhanden(wp.id)) {
    return res.status(503).json({ ok: false, error: "Noch keine Wärmepumpen-Daten gelesen" });
  }
  const settings: Record<string, number> = {};
  for (const m of HEISHA_PROFILE_MAP) {
    const v = getHeishaRawValue(wp.id, m.readName);
    if (v != null) settings[m.set] = m.transform ? m.transform(v) : v;
  }
  // Heizkurve Zone 1 Heizen als SetCurves-JSON mitsichern, wenn alle vier Werte da sind.
  const [vorlaufHoch, vorlaufTief, aussenHoch, aussenTief] = [
    HEISHA_CURVE_READ.z1HeatTargetHigh,
    HEISHA_CURVE_READ.z1HeatTargetLow,
    HEISHA_CURVE_READ.z1HeatOutsideHigh,
    HEISHA_CURVE_READ.z1HeatOutsideLow,
  ].map((n) => getHeishaRawValue(wp.id, n));

  const curve = [vorlaufHoch, vorlaufTief, aussenHoch, aussenTief].every((x) => typeof x === "number")
    ? buildCurveJson(
        "zone1",
        "heat",
        vorlaufHoch as number,
        vorlaufTief as number,
        aussenHoch as number,
        aussenTief as number,
      )
    : null;
  // Zusätzlich den aktuellen Wochen-Fahrplan mitsichern, damit ein Profil den
  // kompletten Betriebszustand (Parameter + Kurve + Zeitplan) festhält.
  const schedule = db.getWpSchedule();
  const inhalt: Record<string, unknown> = { ...settings };
  if (curve) inhalt.__curve = curve;
  if (schedule.length > 0) inhalt.__schedule = schedule;
  const id = db.saveWpProfile(name, inhalt);
  res.json({ ok: true, id, anzahl: Object.keys(settings).length, mitKurve: !!curve, mitFahrplan: schedule.length > 0 });
});

// Ein Profil wiederherstellen: alle gespeicherten Werte als SET-Befehle senden.
router.post("/api/heishamon/profiles/:id/restore", async (req, res) => {
  const id = Number(req.params.id);
  const prof = db.getWpProfile(id);
  if (!prof) return res.status(404).json({ ok: false, error: "Profil nicht gefunden" });
  const wp = steuerWp(getSources());
  if (!wp) return res.status(404).json({ ok: false, error: "Keine HeishaMon-Wärmepumpe konfiguriert" });
  const befehle: Array<{ set: string; value: number | string }> = [];
  let mitFahrplan = false;
  for (const [set, value] of Object.entries(prof.settings)) {
    if (set === "__curve") {
      befehle.push({ set: "SetCurves", value: value as string });
      continue;
    }
    if (set === "__schedule") {
      // Gespeicherten Wochen-Fahrplan zurückschreiben (reine Planung, kein SET).
      if (Array.isArray(value)) {
        db.setWpSchedule(value as any);
        mitFahrplan = true;
      }
      continue;
    }

    befehle.push({ set, value: value as number });
  }

  const antwort = await sendHeishaCommands(wp.url ?? "", wp.heishaControlEnabled === true, befehle);
  for (const erg of antwort.results) db.addHeishaLog(wp.id, erg.set, erg.value, erg.ok, erg.error ?? null);
  res.json({ ...antwort, mitFahrplan });
});

router.delete("/api/heishamon/profiles/:id", (req, res) => {
  db.deleteWpProfile(Number(req.params.id));
  res.json({ ok: true });
});

// Not-Aus / sicherer Normalzustand: setzt die Wärmepumpe auf einen definierten,
// sicheren Satz von Werten (ein, reiner Heizbetrieb mit Warmwasser, interne Kurve,
// moderate Grenzen) und schaltet den FLUX-Fahrplan ab – falls eine Konfiguration
// unbrauchbar wurde. Erfordert freigeschaltete Steuerung.
router.post("/api/heishamon/safe", async (_req, res) => {
  const wp = steuerWp(getSources());
  if (!wp) return res.status(404).json({ ok: false, error: "Keine HeishaMon-Wärmepumpe konfiguriert" });
  // Fahrplan deaktivieren, damit er nicht gegensteuert.
  db.setSettingRaw("wpSchedulerAktiv", "0");
  setSchedulerAktiv(false);
  const befehle = [
    { set: "SetHeatpump", value: 1 }, // ein
    { set: "SetOperationMode", value: 4 }, // Heizen + Warmwasser
    { set: "SetQuietMode", value: 0 }, // nicht leise
    { set: "SetPowerfulMode", value: 0 }, // kein Boost
    { set: "SetHolidayMode", value: 0 }, // kein Urlaub
    { set: "SetForceDHW", value: 0 },
    { set: "SetMainSchedule", value: 0 }, // WP-internes Zeitprogramm aus
  ];

  const antwort = await sendHeishaCommands(wp.url ?? "", wp.heishaControlEnabled === true, befehle);
  for (const erg of antwort.results)
    db.addHeishaLog(wp.id, `[Not-Aus] ${erg.set}`, erg.value, erg.ok, erg.error ?? null);
  res.json(antwort);
});

// --- Warmwasser-Boost (einmaliger Extra-Zyklus, danach zurück) ---
router.get("/api/heishamon/wwboost", (_req, res) => {
  res.json({ ok: true, state: getBoostState(), aktiv: istBoostAktiv() });
});

router.post("/api/heishamon/wwboost", async (req, res) => {
  const temp = Math.max(40, Math.min(65, Number(req.body?.temp) || 44));
  const r = await startWwBoost(temp);
  res.json(r.ok ? { ok: true, temp } : { ok: false, error: r.error });
});

router.post("/api/heishamon/wwboost/stop", async (_req, res) => {
  await stopWwBoost("manuell");
  res.json({ ok: true });
});

// --- Wochen-Fahrplan (FLUX fährt ihn selbst ab) ---
router.get("/api/heishamon/schedule", (_req, res) => {
  res.json({ ok: true, schedule: db.getWpSchedule(), aktiv: istSchedulerAktiv() });
});

// Kompletten Fahrplan speichern (Editor sendet immer die ganze Liste).
router.post("/api/heishamon/schedule", (req, res) => {
  const entries = Array.isArray(req.body?.schedule) ? req.body.schedule : null;
  if (!entries) return res.status(400).json({ ok: false, error: "Kein Fahrplan übergeben" });
  // Leichte Validierung je Eintrag (Zeitformat, Tage).
  for (const e of entries) {
    if (!/^\d{2}:\d{2}$/.test(e.zeit ?? "")) {
      return res.status(400).json({ ok: false, error: `Ungültige Zeit: ${e.zeit}` });
    }
    if (!Array.isArray(e.tage) || e.tage.some((t: number) => t < 0 || t > 6)) {
      return res.status(400).json({ ok: false, error: "Ungültige Wochentage" });
    }
  }

  db.setWpSchedule(entries);
  res.json({ ok: true });
});

// Fahrplan scharf/unscharf schalten.
router.post("/api/heishamon/schedule/active", async (req, res) => {
  const on = req.body?.on === true;
  await schalteFahrplan(on);
  res.json({ ok: true, aktiv: on });
});

// Liefert je Reihe die Punkte {t: "HH:MM:SS", v} plus die Einheit (aus der
// WP-Quellen-Konfiguration, sofern das Feld dort existiert).
// Live-Status der Wärmepumpe für die Übersichts-Kachel (nur Anzeige, kein Schalten):
// Betriebsmodus (heizen/warmwasser/enteisung/kühlen/aus), elektrische Leistungsaufnahme,
// thermische Wärmeabgabe sowie Vor-/Rücklauftemperatur – aus den jüngsten Messwerten.
// Alle Wärmepumpen und Speicher, für die Auswahl auf den Seiten. Das Hauptgerät steht vorn.
router.get("/api/waermepumpe/geraete", (_req, res) => {
  res.json({ ok: true, geraete: wpListe(getSources()) });
});

router.get("/api/warmwasser/speicher", (_req, res) => {
  res.json({
    ok: true,
    speicher: speicherListe(getSources()).map((s, i) => ({
      id: s.id,
      label: s.label,
      haupt: i === 0,
      warmwasser: s.warmwasser,
    })),
  });
});

router.get("/api/wp/live", (req, res) => {
  const wpSrc = wpOder(getSources(), req.query.geraet);
  if (!wpSrc) return res.json({ ok: true, vorhanden: false });
  const andere = req.query.geraet ? [] : wpListe(getSources()).filter((w) => w.id !== wpSrc.id && w.aktiv);
  res.json({ ok: true, ...wpStand(wpSrc), ...(andere.length ? { weitere: andere.map((w) => wpStand(w)) } : {}) });
});

function wpStand(wpSrc: { id: string; label: string }) {
  // Nur Werte der letzten 15 Minuten gelten als „aktuell".
  const seit = new Date(Date.now() - 15 * 60 * 1000).toISOString().slice(0, 19);
  const latest = db.getWpLatest(seit, wpSrc.id);
  const num = (label: string): number | null => {
    const v = latest.get(label);
    return v ? v.value : null;
  };
  const modusCode = num("_ModusCode");
  const abtau = num("Abtauung");
  const kompf = num("Kompressorfrequenz") ?? num("_Laeuft");
  const hpState = num("Wärmepumpe Zustand");
  // Modusbestimmung: Enteisung hat Vorrang, sonst nach _ModusCode.
  let modus: "heizen" | "warmwasser" | "enteisung" | "kuehlen" | "aus";
  if (abtau === 1) {
    modus = "enteisung";
  } else if (modusCode === 2) {
    modus = "warmwasser";
  } else if (modusCode === 3) {
    modus = "kuehlen";
  } else if (modusCode === 1) {
    modus = "heizen";
  } else {
    modus = "aus";
  }

  const laeuft = (kompf != null && kompf > 0) || hpState === 1;
  // Läuft die WP faktisch nicht, als „aus" anzeigen (auch wenn ein Modus anliegt).
  if (!laeuft && modus !== "enteisung") modus = "aus";
  const vorlaufC = num("Vorlauftemperatur");
  const ruecklaufC = num("Rücklauftemperatur");
  // Elektrische Leistung: bevorzugt die synchron gespeicherte Reihe, sonst device_power.
  let elektrischW = num("_ElektrischW");
  if (elektrischW == null) elektrischW = db.getWpPowerLatest(seit, wpSrc.id)?.value ?? null;
  // Wärmeabgabe je nach Modus (Warmwasser- bzw. Heizleistung thermisch).
  const waermeW =
    modus === "warmwasser"
      ? (num("Warmwasserleistung (thermisch)") ?? num("Heizleistung (thermisch)"))
      : num("Heizleistung (thermisch)");
  const alleTs = [...latest.values()].map((v) => v.ts).sort();
  const neuesteTs = alleTs.length ? alleTs[alleTs.length - 1] : null;
  return {
    vorhanden: true,
    aktuell: neuesteTs != null,
    id: wpSrc.id,
    label: wpSrc.label,
    modus,
    laeuft,
    elektrischW,
    waermeW,
    vorlaufC,
    ruecklaufC,
    ts: neuesteTs,
  };
}

router.get("/api/waermepumpe/day", (req, res) => {
  const date =
    typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : isoToday();
  const { von, bis } = db.dayBounds(date);
  const wpSrc = wpOder(getSources(), req.query.geraet);
  const wpId = wpSrc?.id ?? db.wpSourceId();
  const rows = db.getWpData(von, bis, wpId);

  // Downsampling: Für den Tageschart genügt ein grobes Raster. Statt aller
  // Rohpunkte (bei 10-s-Sampling ~130.000/Tag) wird je Reihe höchstens ein Punkt
  // pro Rasterfenster behalten (Default 60 s). Das macht Übertragung und Zeichnen
  // deutlich schneller, ohne sichtbaren Informationsverlust im Tagesverlauf.
  const rasterSek = Math.max(0, Math.min(900, Number(req.query.raster) || 60));
  const rasterMs = rasterSek * 1000;
  const letzterMs: Record<string, number> = {};
  const nimm = (label: string, ts: string): boolean => {
    if (rasterMs <= 0) return true;
    const ms = Date.parse(ts);
    if (letzterMs[label] === undefined || ms - letzterMs[label] >= rasterMs) {
      letzterMs[label] = ms;
      return true;
    }
    return false;
  };

  // Einheiten aus der WP-Quelle (nur numerische Felder relevant).
  const unitByLabel: Record<string, string> = {};
  for (const f of wpSrc?.fields ?? []) unitByLabel[f.label] = f.unit ?? "";

  // Reihen aufbauen. Verfügbare Labels = Vereinigung aus heutigen Daten und
  // allen jemals gespeicherten (damit die Auswahl-Liste stabil bleibt).
  const seriesMap: Record<string, Array<{ t: string; v: number }>> = {};
  for (const r of rows) {
    if (nimm(r.label, r.ts)) (seriesMap[r.label] ??= []).push({ t: r.ts.slice(11), v: r.value });
  }
  // Elektrische Leistung liegt in der separaten Reihe wp_power – als eigene
  // Datenreihe "_ElektrischW" wieder in die Anzeige einfügen.
  for (const p of db.getWpPower(von, bis, wpId)) {
    if (nimm("_ElektrischW", p.ts)) (seriesMap["_ElektrischW"] ??= []).push({ t: p.ts.slice(11), v: p.value });
  }
  // ZUSÄTZLICH frei persistierte Datenpunkte (device_data) der WP-Quelle einbinden,
  // damit sie als weitere Reihe im Verlauf zuschaltbar sind.
  if (wpSrc) {
    for (const d of db.getDeviceData(wpSrc.id, von, bis)) {
      (seriesMap[d.label] ??= []).push({ t: d.ts.slice(11), v: d.value });
    }
  }

  const allLabels = new Set<string>([...db.getWpLabels(wpId), ...Object.keys(unitByLabel), ...Object.keys(seriesMap)]);
  // Interne Hilfs-Datenpunkte (Unterstrich-Präfix) nicht als wählbare Chart-Reihe
  // anbieten – außer "_ElektrischW", das als echte Leistungsreihe erwünscht ist.
  // "_ModusCode" etwa ist nur die numerische Kodierung des Betriebsmodus für die
  // KPI-Auswertung und keine eigene Messgröße.
  const series = [...allLabels]
    .sort()
    .filter((label) => !label.startsWith("_") || label === "_ElektrischW")
    .map((label) => ({
      // Interne Leistungsreihe für die Anzeige klar benennen.
      label: label === "_ElektrischW" ? "Leistungsaufnahme" : label,
      unit: label === "_ElektrischW" ? "W" : (unitByLabel[label] ?? ""),
      points: seriesMap[label] ?? [],
    }));

  res.json({ date, label: wpSrc?.label ?? "Wärmepumpe", series });
});

// Wärmepumpen-Kennzahlen (KPI) über einen frei wählbaren Zeitraum. Aggregiert
// die persistierten Tagessätze (schnell); der laufende Tag wird live ergänzt.
// Parameter: von=YYYY-MM-DD, bis=YYYY-MM-DD (inklusive).
// Manuell den KPI-Backfill anstoßen (fehlende Tagessätze vorberechnen).
router.post("/api/waermepumpe/kpi/backfill", async (_req, res) => {
  const r = await backfillWpKpi();
  res.json({ ok: true, ...r });
});

// Diagnose: was findet die KPI-Berechnung für einen Tag in den Rohdaten?
router.get("/api/waermepumpe/kpi/diag", (req, res) => {
  const DATUM = /^\d{4}-\d{2}-\d{2}$/;
  const tag = typeof req.query.tag === "string" && DATUM.test(req.query.tag) ? req.query.tag : isoToday();
  const von = `${tag}T00:00:00`;
  const bis = `${tag}T23:59:59`;
  const wpId = wpOder(getSources(), req.query.geraet)?.id ?? db.wpSourceId();
  const rows = db.getWpData(von, bis, wpId);
  const power = db.getWpPower(von, bis, wpId);
  const labels = [...new Set(rows.map((r: any) => r.label))];
  const zeitpunkte = new Set(rows.map((r: any) => r.ts));
  const kompRows = rows.filter(
    (r: any) => r.label === "Kompressorfrequenz" || r.label === "Compressor_Freq" || r.label === "_Laeuft",
  );
  const kompMax = kompRows.length ? Math.max(...kompRows.map((r: any) => r.value)) : null;
  const ersterTs = rows.length ? rows[0].ts : null;
  const letzterTs = rows.length ? rows[rows.length - 1].ts : null;
  res.json({
    ok: true,
    tag,
    isoToday: isoToday(),
    wpDataZeilen: rows.length,
    zeitpunkte: zeitpunkte.size,
    labels,
    wpPowerZeilen: power.length,
    kompressorReiheVorhanden: kompRows.length > 0,
    kompMax,
    ersterTs,
    letzterTs,
  });
});

// Scatter-Daten: je Tag COP vs. Außentemperatur getrennt für Heizen und Warmwasser,
// über den gewählten Zeitraum. Nur Tage mit echten Werten im jeweiligen Modus.
// Autarkie vs. Bewölkung: je Stunde ein Punkt (erreichte Autarkie gegen Bewölkungsgrad).
router.get("/api/waermepumpe/autarkie-strahlung", async (req, res) => {
  const DATUM = /^\d{4}-\d{2}-\d{2}$/;
  const von = typeof req.query.von === "string" && DATUM.test(req.query.von) ? req.query.von : isoToday();
  const bis = typeof req.query.bis === "string" && DATUM.test(req.query.bis) ? req.query.bis : isoToday();
  const [anfang, ende] = von <= bis ? [von, bis] : [bis, von];
  const evccIds = getSources()
    .filter((x) => x.role === "evcc")
    .map((x) => x.id);
  const punkte = db.getAutarkieStrahlung(`${anfang}T00:00`, `${ende}T23:59`, evccIds);
  // Zum Vergleich, was evcc selbst für den Zeitraum gezählt hat. Fehlt evcc, geht es ohne.
  const evcc = getSources().find((x) => x.role === "evcc" && x.enabled !== false);
  const ergebnis =
    !evcc || istSystem(evcc.connection)
      ? null
      : await Promise.race([ladevorgaenge(evcc), new Promise<null>((ok) => setTimeout(() => ok(null), 1500).unref())]);
  const tag = (t: string) => {
    const d = new Date(t);
    return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("sv-SE");
  };
  const evccKwh = ergebnis?.ok
    ? ergebnis.sessions
        .filter((x) => tag(x.created) >= anfang && tag(x.created) <= ende)
        .reduce((n, x) => n + x.chargedEnergy, 0)
    : null;
  res.json({
    ok: true,
    punkte,
    laden: evccIds.length ? { ...db.getLadestunden(`${anfang}T00:00`, `${ende}T23:59`, evccIds), evccKwh } : null,
  });
});

router.get("/api/waermepumpe/kpi/scatter", (req, res) => {
  const DATUM = /^\d{4}-\d{2}-\d{2}$/;
  const von = typeof req.query.von === "string" && DATUM.test(req.query.von) ? req.query.von : isoToday();
  const bis = typeof req.query.bis === "string" && DATUM.test(req.query.bis) ? req.query.bis : isoToday();
  const [anfang, ende] = von <= bis ? [von, bis] : [bis, von];
  const rows = wpKpiJeTag(anfang, ende, wahl(req.query.geraet), (x, y, id) => db.getWpKpiRange(x, y, id)) as any[];
  const heiz: any[] = [];
  const ww: any[] = [];
  const waermeHeiz: any[] = [];
  for (const zeile of rows) {
    // Heizen: COP = Wärme/Strom, Punkt nur wenn Außentemp (Heiz) + Strom + Wärme da.
    if (zeile.aussenTempHeiz != null && zeile.energieHeizKwh > 0 && zeile.waermeHeizKwh > 0) {
      heiz.push({
        datum: zeile.tag,
        temp: zeile.aussenTempHeiz,
        cop: zeile.waermeHeizKwh / zeile.energieHeizKwh,
        strom: zeile.energieHeizKwh,
        waerme: zeile.waermeHeizKwh,
      });
    }

    if (zeile.aussenTempWw != null && zeile.energieWwKwh > 0 && zeile.waermeWwKwh > 0) {
      ww.push({
        datum: zeile.tag,
        temp: zeile.aussenTempWw,
        cop: zeile.waermeWwKwh / zeile.energieWwKwh,
        strom: zeile.energieWwKwh,
        waerme: zeile.waermeWwKwh,
      });
    }

    // Wärmemenge Heizen über die ØTAGES-Außentemperatur (ganzer Tag betrachtet) –
    // für die Laufzeit-Ableitung: wie viel Heizwärme braucht ein Tag bei Temperatur T?
    if (zeile.aussenTempTag != null && zeile.waermeHeizKwh > 0) {
      waermeHeiz.push({
        datum: zeile.tag,
        temp: zeile.aussenTempTag,
        waerme: zeile.waermeHeizKwh,
        strom: zeile.energieHeizKwh,
      });
    }
  }

  res.json({ ok: true, heiz, ww, waermeHeiz });
});

router.get("/api/waermepumpe/kpi", (req, res) => {
  const DATUM = /^\d{4}-\d{2}-\d{2}$/;
  const von = typeof req.query.von === "string" && DATUM.test(req.query.von) ? req.query.von : isoToday();
  const bis = typeof req.query.bis === "string" && DATUM.test(req.query.bis) ? req.query.bis : isoToday();
  const [anfang, ende] = von <= bis ? [von, bis] : [bis, von];
  const kpi = aggregateWpKpi(anfang, ende, wahl(req.query.geraet));
  const heizAnteil = kpi.kompressorH > 0 ? 100 * (kpi.heizH / kpi.kompressorH) : 0;
  const wwAnteil = kpi.kompressorH > 0 ? 100 * (kpi.wwH / kpi.kompressorH) : 0;
  const pvAnteil = kpi.energieKwh > 0 ? 100 * (kpi.pvKwh / kpi.energieKwh) : 0;
  const pvSpeicherAnteil = kpi.energieKwh > 0 ? 100 * (kpi.pvSpeicherKwh / kpi.energieKwh) : 0;

  // Kühl-Laufzeit als Restgröße (Gesamt minus Heizen und Warmwasser).
  const kuehlH = Math.max(0, kpi.kompressorH - kpi.heizH - kpi.wwH);

  // Energiebedarf je Betriebsart: direkt bei der Integration nach dem
  // gleichzeitig aktiven Betriebsmodus getrennt erfasst (nicht anteilig
  // geschätzt) – aus der feinen Leistungsreihe des verlinkten Mess-Shelly.
  const energieHeizKwh = kpi.energieHeizKwh;
  const energieWwKwh = kpi.energieWwKwh;
  const energieKuehlKwh = kpi.energieKuehlKwh;
  const energieHeizAnteil = kpi.energieKwh > 0 ? 100 * (energieHeizKwh / kpi.energieKwh) : 0;
  const energieWwAnteil = kpi.energieKwh > 0 ? 100 * (energieWwKwh / kpi.energieKwh) : 0;
  const energieKuehlAnteil = kpi.energieKwh > 0 ? 100 * (energieKuehlKwh / kpi.energieKwh) : 0;
  const energieStandbyAnteil = kpi.energieKwh > 0 ? 100 * (kpi.energieStandbyKwh / kpi.energieKwh) : 0;

  // COP (Arbeitszahl): abgegebene Wärmemenge / eingesetzte elektrische Energie.
  const cop = kpi.energieKwh > 0 && kpi.waermeKwh > 0 ? kpi.waermeKwh / kpi.energieKwh : null;
  // COP/Arbeitszahl je Betriebsart (abgegebene Wärme bzw. Kälte / aufgenommener
  // Strom der jeweiligen Betriebsart). null, wenn in der Betriebsart kein Strom floss.
  const copHeiz = kpi.energieHeizKwh > 0 ? kpi.waermeHeizKwh / kpi.energieHeizKwh : null;
  const copWw = kpi.energieWwKwh > 0 ? kpi.waermeWwKwh / kpi.energieWwKwh : null;
  const copKuehl = kpi.energieKuehlKwh > 0 ? kpi.kaelteKwh / kpi.energieKuehlKwh : null;

  // Anteil des Heizkreispumpenverbrauchs am gesamten Strombedarf.
  const energiePumpeAnteil = kpi.energieKwh > 0 ? 100 * ((kpi.energiePumpeKwh ?? 0) / kpi.energieKwh) : 0;
  res.json({
    von: anfang,
    bis: ende,
    ...kpi,
    kuehlH,
    heizAnteil,
    wwAnteil,
    pvAnteil,
    pvSpeicherAnteil,
    energieHeizKwh,
    energieWwKwh,
    energieKuehlKwh,
    energieHeizAnteil,
    energieWwAnteil,
    energieKuehlAnteil,
    energieStandbyAnteil,
    energiePumpeAnteil,
    cop,
    copHeiz,
    copWw,
    copKuehl,
    kompHzEinheit:
      getSources()
        .filter((q) => q.deviceType === "heatpump" && (!req.query.geraet || q.id === req.query.geraet))
        .map((q) => feldMit(q, "kompressor")?.unit)
        .find(Boolean) || "Hz",
  });
});

// Warmwasser-Kennzahlen über einen Zeitraum (Erzeugungsarten WP/Heizstab/Solar).
// Alle Brennstoffzähler mit ihrem Kessel, für die Liveansichten.
function kesselListe() {
  const brennstoffe = brennstoffLive(powerOf);
  const erz = waermeerzeuger(getSources());
  return brennstoffZaehler(getSources()).flatMap((zaehler) => {
    const live = brennstoffe.find((q) => q.id === zaehler.id);
    if (!live) return [];
    const geraet = erz.find((q) => q.id === zaehler.src.bsErzeuger);
    return [
      {
        id: zaehler.id,
        ...(alsExtra(bestaetigt(), zaehler.id) ? { extra: true } : {}),
        erzeuger: zaehler.src.bsErzeuger || null,
        label: getSources().find((s) => s.id === zaehler.src.bsErzeuger)?.label ?? zaehler.label,
        art: zaehler.art,
        nullIstMin: zaehler.src.bsNullIstMin === true,
        brennwert: zaehler.src.bsBrennwert !== false,
        nennKw: Number(zaehler.src.bsLeistungKw) > 0 ? Number(zaehler.src.bsLeistungKw) : null,
        minKw: Number(zaehler.src.bsMinKw) > 0 ? Number(zaehler.src.bsMinKw) : null,
        kw: live.kw,
        heuteKosten: live.heuteKosten,
        heizung: !geraet || geraet.auchHeizung,
        warmwasser: !!geraet?.warmwasser || Number(zaehler.src.bsWwAnteil) > 0 || !!wwFeld(zaehler.src),
        machtWw: machtWarmwasser(lastRead[zaehler.id]?.display ?? [], lastRead[zaehler.src.bsErzeuger ?? ""]?.display),
        brennerwert:
          zaehler.messung === "leistung" && lastRead[zaehler.id]
            ? hauptwert(zaehler.src, lastRead[zaehler.id].display)
            : null,
        werte: (lastRead[zaehler.id]?.display ?? []).filter(
          (d) => d.label !== hauptwert(zaehler.src, lastRead[zaehler.id].display)?.label,
        ),
      },
    ];
  });
}

// Klimaanlagen, Öfen, Direktheizungen und Durchlauferhitzer mit ihrem Stand. Ob eine Klimaanlage heizt oder kühlt, muss
// sie selbst melden.
function hausZusatz(): Pick<WpBau, "extras" | "unpassend" | "wwwp"> & { extras: Extra[] } {
  const anlage = bestaetigt();
  if (!anlage) return { extras: [] };
  const { teile } = anlageLive(anlage);
  const ww = anlage.teile.find((t) => t.art === "wwwp" && t.status === "betrieb");
  return {
    unpassend: unpassend(anlage),
    wwwp: ww ? { an: teile[ww.id]?.an ?? null, w: teile[ww.id]?.w ?? null } : null,
    extras: extras(anlage, (teil) => {
      const live = teile[teil.id];
      if (!live) return undefined;
      const zustand = (teil.quellen ?? []).map((id) => getAcState(id)).find((x) => x?.ok);
      const was = `${zustand?.action ?? ""} ${zustand?.mode ?? ""}`.toUpperCase();
      const messung = getSources()
        .filter((q) => teil.quellen?.includes(q.id))
        .map((q) => q.powerSourceId || q.id)
        .sort()
        .join();

      return {
        an: live.an,
        w: live.w,
        ...(messung ? { messung } : {}),
        modus: /HEAT/.test(was) ? "heizen" : /COOL|DRY/.test(was) ? "kuehlen" : null,
      };
    }),
  };
}

// Liveansicht für Häuser ohne Wärmepumpe mit HeishaMon: alle Erzeuger, Speicher und Temperaturen.
// Was die Wärmepumpe selbst meldet: abgegebene Leistung, Betriebsart und Temperaturen.
function wpWerte(id: string): {
  waermeW: number | null;
  machtWw: boolean | null;
  aussen: number | null;
  werte: Anzeige[];
} {
  const anzeigen = isStale(id) ? [] : (getLastRead(id)?.display ?? []);
  const ww = mitZweck(anzeigen, "wwBetrieb")?.value;
  const modus = String(mitZweck(anzeigen, "betriebsmodus")?.value ?? "");
  // Hier wird der gemeldete Wert gedeutet, nicht der Name des Feldes.
  const machtWw =
    typeof ww === "boolean"
      ? ww
      : /dhw|wasser|hot.?water/i.test(modus)
        ? true
        : /heat|heiz|cool|k(ü|ue)hl/i.test(modus)
          ? false
          : null;

  const waermeleistungen = [zahlMit(anzeigen, "heizleistung"), zahlMit(anzeigen, "wwLeistung")].filter(
    (x): x is number => x != null,
  );
  return {
    waermeW: waermeleistungen.length ? Math.round(Math.max(...waermeleistungen)) : null,
    machtWw,
    aussen: zahlMit(anzeigen, "aussen"),
    werte: anzeigen.filter((x) => ["°C", "l/min", "Hz"].includes(x.unit) && x.zweck !== "aussen").slice(0, 8),
  };
}

router.get("/api/waerme/live", (_req, res) => {
  const quellen = getSources();
  const kessel = kesselListe();
  const belegt = new Set(kessel.map((k) => k.erzeuger));
  const warmwasserspeicher = speicher(quellen);
  const ww = db.getLatestWarmwasser(warmwasserspeicher.id);
  const jetzt = new Date();
  const zweistellig = (n: number) => String(n).padStart(2, "0");
  const tag = `${jetzt.getFullYear()}-${zweistellig(jetzt.getMonth() + 1)}-${zweistellig(jetzt.getDate())}`;
  const geraete = waermeerzeuger(quellen)
    .filter((g) => g.aktiv && !belegt.has(g.id))
    .map((geraet) => {
      const watt = Math.round(powerOf(geraet.id));
      return {
        id: geraet.id,
        label: quellen.find((s) => s.id === geraet.id)?.label ?? ARTEN[geraet.art].label,
        art: geraet.art,
        w: watt,
        an: watt > geraet.abW,
        heizung: geraet.auchHeizung || (geraet.art === "wp" && !geraet.ausModell),
        warmwasser: geraet.warmwasser,
        ...(geraet.art === "wp" ? wpWerte(geraet.id) : {}),
      };
    });

  const wetter = (db.getWetterStunden(`${tag}T00:00`, `${tag}T${zweistellig(jetzt.getHours())}:59`) as any[])
    .filter((r) => r?.temperature != null)
    .pop();
  let kwh: number | null = null;
  try {
    kwh = aktuelleSpeicherWaerme(warmwasserspeicher.id).kwh;
  } catch {
    /* ohne Speicher */
  }

  const weitere = speicherListe(quellen)
    .filter((s) => s.id !== warmwasserspeicher.id)
    .map((s) => {
      const w = aktuelleSpeicherWaerme(s.id);
      return { id: s.id, label: s.label, warmwasser: s.warmwasser, oben: w.tankUp, unten: w.tankDown, kwh: w.kwh };
    });

  const mit = (art: string) => geraete.some((g) => g.art === art);
  const bauVon = (kennung: (typeof kessel)[number]) =>
    kesselBau(
      bestaetigt(),
      kennung.id,
      { art: kennung.art, brennwert: kennung.brennwert },
      {
        solar: mit("solar"),
        heizstab: mit("heizstab"),
        tank: warmwasserspeicher.da || kennung.warmwasser,
        kesselWw: mit("wp"),
      },
    );

  const hauszusatz = hausZusatz();
  const haus = ohneZentrale(bestaetigt(), {
    solar: mit("solar"),
    heizstab: mit("heizstab"),
    tank: warmwasserspeicher.da,
    kesselWw: false,
  });

  const aussen =
    geraete.map((g) => ("aussen" in g ? g.aussen : null)).find((x) => x != null) ?? wetter?.temperature ?? null;
  // Im Bild steht der Außenfühler des Kessels, wenn er einen hat. Der Verlust rechnet mit demselben Wert.
  const gebaeude = gebaeudeJetzt(kessel.map((k) => zahlMit(k.werte, "aussen")).find((x) => x != null) ?? aussen, jetzt);
  res.json({
    ok: true,
    kessel: kessel.map((k) => ({ ...k, bau: { ...bauVon(k), ...hauszusatz } })),
    haus: haus ? { ...haus, ...hauszusatz } : null,
    geraete,
    aussen,
    raum: gebaeude.raum,
    gebaeude,
    speicher: warmwasserspeicher.da
      ? {
          label: warmwasserspeicher.label,
          oben: ww?.tankUp ?? null,
          unten: ww?.tankDown ?? null,
          kwh,
          liter: warmwasserspeicher.liter,
          vollKwh: warmwasserspeicher.vollKwh,
        }
      : null,
    weitereSpeicher: weitere,
    raeume: hausRaeume().map(({ geraete: _g, ...r }) => r),
  });
});

router.get("/api/warmwasser/kpi", (req, res) => {
  const DATUM = /^\d{4}-\d{2}-\d{2}$/;
  const von = typeof req.query.von === "string" && DATUM.test(req.query.von) ? req.query.von : isoToday();
  const bis = typeof req.query.bis === "string" && DATUM.test(req.query.bis) ? req.query.bis : isoToday();
  const [anfang, ende] = von <= bis ? [von, bis] : [bis, von];
  // Zusätzlich die aktuell im Speicher gebundene thermische Energie (Momentanwert
  // aus den zuletzt gemessenen Temperaturen und der editierbaren Formel).
  const kpi = computeWwKpi(anfang, ende);
  const speicherId = text(req.query.speicher);
  // Kosten erst, wenn es einen Brennstoff zum Vergleichen gibt.
  const zaehler = brennstoffZaehler();
  if (zaehler.length) {
    const geraete = erzeuger();
    const wwz = wwZaehler();
    const bilanzzeilen = waermebilanz(anfang, ende);
    const artVon = (z: { id: string; art: string; brennstoff: boolean }) =>
      z.brennstoff
        ? (geraete.find((e) => e.id === zaehler.find((x) => x.id === z.id)?.src.bsErzeuger)?.art ??
          wwz.find((x) => x.id === z.id)?.wwArt)
        : z.art;

    res.json({
      ...kpi,
      erzeuger: kpi.erzeuger.map((wwZeile) => {
        const zeilen = bilanzzeilen.filter((x) => artVon(x) === wwZeile.art && x.preisCt != null);
        const ww = zeilen.reduce((n, x) => n + (x.ww ?? 0), 0);
        const waerme = zeilen.reduce((n, x) => n + (x.waerme ?? 0), 0);
        const kosten = zeilen.reduce((n, x) => n + (x.waerme ?? 0) * x.preisCt!, 0);
        return {
          ...wwZeile,
          preisCt: waerme > 0 ? kosten / waerme : null,
          kosten: zeilen.some((x) => x.ww != null)
            ? zeilen.reduce((n, x) => n + ((x.ww ?? 0) * x.preisCt!) / 100, 0)
            : null,
          waermeWwKwh: ww,
        };
      }),
      speicherWaerme: aktuelleSpeicherWaerme(speicherId),
    });

    return;
  }

  res.json({ ...kpi, speicherWaerme: aktuelleSpeicherWaerme(speicherId) });
});

// Formel für die gespeicherte Wärme, berechnet aus dem Inhalt des Speichers und der Höhe der Fühler.
router.get("/api/warmwasser/waermeformel", (req, res) => {
  const s = speicher(undefined, text(req.query.speicher));
  res.json({ formel: s.formel, speicher: s });
});

// Wärmepumpen-KPI je Tag über einen Monat (für die Monats-Diagramme in der
// Kennzahlen-Auswertung). month=YYYY-MM. Liefert für jeden Tag des Monats einen
// Satz mit Energie (heiz/ww/kühl), Wärme (heiz/ww), Kälte, Takten und Abtauungen.
router.get("/api/waermepumpe/kpi/monat", (req, res) => {
  const month =
    typeof req.query.month === "string" && /^\d{4}-\d{2}$/.test(req.query.month)
      ? req.query.month
      : isoToday().slice(0, 7);
  const y = Number(month.slice(0, 4));
  const monat = Number(month.slice(5, 7));
  const lastDay = new Date(y, monat, 0).getDate();
  const von = `${month}-01`;
  const bis = `${month}-${String(lastDay).padStart(2, "0")}`;
  const rows = wpKpiJeTag(von, bis, wahl(req.query.geraet));
  const byTag = new Map(rows.map((r) => [r.tag, r]));
  const zweistellig = (n: number) => String(n).padStart(2, "0");
  const tage: any[] = [];
  for (let monatstag = 1; monatstag <= lastDay; monatstag++) {
    const tag = `${month}-${zweistellig(monatstag)}`;
    const zeile: any = byTag.get(tag);
    tage.push({
      tag,
      label: String(monatstag),
      energieHeizKwh: zeile?.energieHeizKwh ?? 0,
      energieWwKwh: zeile?.energieWwKwh ?? 0,
      energieKuehlKwh: zeile?.energieKuehlKwh ?? 0,
      energieStandbyKwh: zeile?.energieStandbyKwh ?? 0,
      waermeKwh: zeile?.waermeKwh ?? 0,
      waermeHeizKwh: zeile?.waermeHeizKwh ?? 0,
      waermeWwKwh: zeile?.waermeWwKwh ?? 0,
      kaelteKwh: zeile?.kaelteKwh ?? 0,
      takte: zeile?.takte ?? 0,
      abtauungen: zeile?.abtauungen ?? 0,
      kompressorH: zeile?.kompressorH ?? 0,
      energieKwh: zeile?.energieKwh ?? 0,
      pvKwh: zeile?.pvKwh ?? 0,
      // Anteil des Energiebedarfs, der durch PV gedeckt wurde (0..100).
      pvAnteil: zeile && zeile.energieKwh > 0 ? 100 * ((zeile.pvKwh ?? 0) / zeile.energieKwh) : 0,
      // Gesamte Eigendeckung durch PV UND Speicher (0..100). pvSpeicherKwh enthält
      // bereits den PV-Anteil (gesamte Eigendeckung), daher NICHT nochmals pvKwh
      // addieren – sonst würde PV doppelt gezählt und Balken überschritten 100 %.
      pvSpeicherAnteil: zeile && zeile.energieKwh > 0 ? 100 * ((zeile.pvSpeicherKwh ?? 0) / zeile.energieKwh) : 0,
      // COP/Arbeitszahl je Tag (gesamt + je Betriebsart), für den Linienverlauf im
      // Energie-Balkendiagramm. null, wo in der Betriebsart kein Strom floss.
      // null auch wenn keine Wärme floss (reiner Standby-Tag) – dann wird die Linie
      // wie bei Heizen/Warmwasser durchgezogen statt auf 0 zu fallen.
      cop:
        zeile && zeile.energieKwh > 0 && (zeile.waermeKwh ?? 0) > 0 ? (zeile.waermeKwh ?? 0) / zeile.energieKwh : null,
      copHeiz: zeile && zeile.energieHeizKwh > 0 ? (zeile.waermeHeizKwh ?? 0) / zeile.energieHeizKwh : null,
      copWw: zeile && zeile.energieWwKwh > 0 ? (zeile.waermeWwKwh ?? 0) / zeile.energieWwKwh : null,
      copKuehl: zeile && zeile.energieKuehlKwh > 0 ? (zeile.kaelteKwh ?? 0) / zeile.energieKuehlKwh : null,
      aussenTempTag: zeile?.aussenTempTag ?? null,
      aussenTempBetrieb: zeile?.aussenTempBetrieb ?? null,
    });
  }

  res.json({ month, tage });
});

// Chart-Voreinstellungen der Wärmepumpen-Seite laden/speichern.
router.get("/api/waermepumpe/prefs", (_req, res) => {
  res.json(db.getWpPrefs());
});

router.post("/api/waermepumpe/prefs", (req, res) => {
  const body = req.body ?? {};
  const visible = body.visible && typeof body.visible === "object" ? body.visible : {};
  const axisOf = body.axisOf && typeof body.axisOf === "object" ? body.axisOf : {};
  db.saveWpPrefs({ visible, axisOf });
  res.json({ ok: true });
});

// Warmwasserspeicher-Temperaturverlauf für ein frei wählbares Zeitfenster.
// Parameter: von, bis als lokale ISO-Zeit (YYYY-MM-DDTHH:MM:SS). Fällt ohne
// Angabe auf die letzten 24 Stunden zurück.
router.get("/api/warmwasser/verlauf", (req, res) => {
  const von = typeof req.query.von === "string" ? req.query.von : null;
  const bis = typeof req.query.bis === "string" ? req.query.bis : null;
  let vonTs = von;
  let bisTs = bis;
  if (!vonTs || !bisTs) {
    const now = new Date();
    const past = new Date(now.getTime() - 24 * 3600 * 1000);
    const fmt = (d: Date) => {
      const p = (n: number) => String(n).padStart(2, "0");
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
    };
    vonTs = fmt(past);
    bisTs = fmt(now);
  }

  const mehrere = speicherListe(getSources()).length > 1;
  const tank = speicher(getSources(), text(req.query.speicher));
  const rows = db.getWarmwasser(vonTs, bisTs, tank.id);
  const oben = rows.filter((r) => r.tankUp != null).map((r) => ({ t: r.ts, v: r.tankUp as number }));
  const down = rows.filter((r) => r.tankDown != null).map((r) => ({ t: r.ts, v: r.tankDown as number }));
  // Label der aktiven Warmwasserquelle (für die Anzeige der Feldnamen).
  const wtSrc = getSources().find((s) => s.id === tank.id && s.enabled !== false);
  const upLabel = (wtSrc && feldMit(wtSrc, "oben")?.label) ?? "Oben";
  const downLabel = (wtSrc && feldMit(wtSrc, "unten")?.label) ?? "Unten";
  res.json({
    von: vonTs,
    bis: bisTs,
    configured: !!wtSrc,
    series: [
      { key: "tankUp", label: upLabel, unit: "°C", points: oben },
      ...(down.length || (wtSrc && feldMit(wtSrc, "unten"))
        ? [{ key: "tankDown", label: downLabel, unit: "°C", points: down }]
        : []),
    ],
    erzeuger: [...new Set([...erzeuger().map((g) => g.art), ...wwZaehler().map((z) => z.wwArt)])].map((art) => ({
      id: art,
      label: ARTEN[art].label,
    })),
    // Aktivitätsintervalle der Warmwassererzeuger (für farbige Overlays).
    aktivitaet: warmwasserAktivitaet(vonTs, bisTs, mehrere ? tank.id : null),
  });
});
