// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import { demoGeraete } from "./demo.js"; // zuerst: legt im Demo-Modus die Datenbank an
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { networkInterfaces } from "node:os";
import { DEMO, PORT } from "./config.js";
import { authOeffentlich, authVerwaltung, schutzAktiv, vomSelbenRechner, zugriffsschutz } from "./auth.js";
import { blendeAus, setzeUpdateSuche, spieleNeuesteEin, starteUpdateSuche, sucheUpdate, updateStand } from "./updates.js";
import { ergebnisGesehen, spieleEin } from "./einspielen.js";
import { is42cRole, pumpeLeistungW, type SourceConfig } from "./sources.js";
import {
  startPoller,
  subscribe,
  getState,
  getDiagnostics,
  newDay,
  setCosts,
  saveEnergySettings,
  setSources,
  getSources,
  getLastRead,
  getRooms,
  setRooms,
  resetDrosselungen,
  resetDrosselungenForSource,
  resetHistory,
  deleteHistoryMonth,
  getSinks,
  setSinks,
  getSinkStatus,
  getSinkOutputPower,
  getDiscoverySinkPower,
  getDiscoverySinkInfo,
  getCtSinkInfo,
  setCtFadeout,
  getCtFadeout,
  setCtNoAcCharge,
  setCtNoAcDischarge,
  getCtNoAcDischarge,
  getCtNoAcCharge,
  sinkFormulaVariables,
  evalSinkFormula,
  getConsumerCurrentSlot,
  getPvCurrentSlot,
  currentDayHistory,
  currentViertelstunde,
  computeCurrentViertelstunde,
  powerOf,
  isStale,
  live as pollerLive,
  day as pollerDay,
  quellenFrisch,
} from "./poller.js";
import { holeCo2Intensitaet, getLetzteCo2Intensitaet, setLetzteCo2Intensitaet, holeCo2Historie, holeCo2Prognose } from "./co2.js";
import { readSource as testSource, extractFields, getHeishaRawValue, heishaRawVorhanden, zahlenAus } from "./fetcher.js";
import { httpGetJson } from "./httpClient.js";
import { testMqttSource } from "./mqttClient.js";
import * as pvanlagen from "./pvanlagen.js";
import { holeWetter } from "./wetter.js";
import { initAccessReader, getAllReaderStatus, pollExterneReader } from "./accessreader.js";
import { initAccessControl, setAccessAktionRunner, setAccessRegelTrigger } from "./accesscontrol.js";
import * as db from "./db.js";
import { startShellyDiscovery } from "./shellyudp.js";
import { startCtEmulation, getCtBalancerSnapshot, startBalancerLog, stopBalancerLog, clearBalancerLog, getBalancerLogInfo, getBalancerLogRows } from "./marstekCt.js";
import { registerCtDevice } from "./marstekCloud.js";
import {
  SECTIONS,
  collectSection,
  countSection,
  buildExport,
  inspectImport,
  applyImport,  type ImportMode,
} from "./importexport.js";
import {
  buildDataExport,
  countDataExport,
  inspectDataImport,
  applyDataImport,
  dataCalendar,
  dayDetail,
  deleteDataRange,
  runSql, sqlSchreibt,
  sqlSchema,
  DATA_TABLE_LABELS,
} from "./dataexport.js";
import { aggregateWpKpi, aggregateWpKpiRaw, backfillWpKpi, backfillAussenTempModus, backfillPumpeEnergie } from "./wpkpi.js";
import { computeWwKpi, warmwasserAktivitaet, aktuelleSpeicherWaerme, getWwWaermeFormel, setWwWaermeFormel, WW_WAERME_FORMEL_DEFAULT } from "./wwkpi.js";
import { getAbkuehlung } from "./abkuehlung.js";
import { validateFormula } from "./formula.js";
import { HEMS_GROESSEN, EXTHEMS_VARIABLE_NAMEN, beschreibungFuerSenke } from "./extHems.js";
import {
  getEebusState, getEebusLog, clearEebusLog, setEebusConfig,
  simulateEvent, serializeEebusConfig, loadEebusConfig, tickEebus,
  applyIncomingLimit, applyIncomingFailsafe, applyIncomingHeartbeat,
  setConnectionState, setEigenerSki, getSidecarHttp, setSidecarHttp,
  setLppUmsetzung, setLimitFlankeHandler,
} from "./eebus.js";
import {
  getLppControlConfig, getLppControlLog, setLppControlConfig,
  serializeLppControlConfig, loadLppControlConfig, setLppLimit, testInverterWrite,
  getLppRegelStatus, regelLpp, erkenneInverterAusQuellen, setIstLeistungProvider,
} from "./lppControl.js";
import {
  getLpcMonitorConfig, getLpcMonitorLog, setLpcMonitorConfig,
  serializeLpcMonitorConfig, loadLpcMonitorConfig, getLpcMonitorStatus,
  tickLpcMonitor, setLpcIstLeistungProvider,
} from "./lpcMonitor.js";
import {
  getAnomalieStatus, getAnomalieHistorie, getAnomalieConfig, saveAnomalieConfig,
  quittiereAnomalie, getBaselineTransparenz, bewerteAnomalie, getAnomalieFeedbackProtokoll,
  getAnomalieVorschlaege, wendeVorschlagAn, DETEKTOR_NAMEN,
} from "./anomaly.js";
import { sendNtfyTest, sendNtfyTestChannel, notifyTransition, sendNtfy } from "./notify.js";
import { getConditionStatus, getActionStatus, getRuleActive, getRuleActiveSince, manualTrigger, setCtFadeoutProvider, setCtFadeStateProvider, setCtNoAcChargeProvider, setCtNoAcChargeStateProvider, setCtNoAcDischargeProvider, setCtNoAcDischargeStateProvider, setWpControlProvider, setWwBoostProvider, PUSH_VARIABLES, runAccessAction } from "./rules.js";
import { switchSource, getSwitchState, resolveSwitchChannel } from "./switch.js";
import { schalteHueLicht, getHueSnapshot, getAllHueSubDevices } from "./hue.js";
import { schalteCcuDatenpunkt, getAllHubSubDevices, schalteHub, setAlarmModus, loeseSirenAus, getHubSnapshot } from "./ccu.js";
import { getAllSsCameras, getSsSnapshot, fetchCameraImage, proxyCameraStream, fetchRecordings, fetchAllRecordings, proxyRecording } from "./securityspy.js";
import { getAllAcStates, getAcState, acSetPower, acSetMode, acSetTemp, acSetFan, acSetVane, acSetWideVane } from "./mitsubishiac.js";
import { getAllPrusaStates } from "./prusa.js";
import { getAllAirStates, getAirState } from "./airsensor.js";
import { getAllEvccStates, evccSetMode, evccSetLimitSoc, readEvccSessions, evccSetMinCurrent, evccSetMaxCurrent, evccSetPhases, evccSetAlwaysCharge } from "./evcc.js";
import { getSmgwState, readSmgwState, setSmgwState, TAF_KATALOG } from "./smgw.js";
import { berechneRueckblick } from "./rueckblick.js";
import { readFuelPrices, readFuelStation, setFuelState, getAllFuelStates, getFuelState, parseStationIds } from "./fuel.js";
import { HEISHA_CATALOG, HEISHA_DEFAULT_NAMES, heishaFieldsFromNames } from "./heishamon.js";
import { HEISHA_COMMANDS, sendHeishaCommands, HEISHA_PROFILE_MAP, HEISHA_CURVE_READ, buildCurveJson } from "./heishaControl.js";
import { startWpScheduler, setSchedulerAktiv, istSchedulerAktiv, catchUp } from "./wpScheduler.js";
import { startWwBoost, stopWwBoost, istBoostAktiv, getBoostState } from "./wwBoost.js";
import { berechneEmpfehlung, getSteuerParams, setSteuerParams } from "./steuerempfehlung.js";
import { optimiereFahrplan } from "./fahrplanOpt.js";
import { loesePlan, ladeplanerConfigLesen, ladeplanerConfigSpeichern } from "./ladeplaner.js";
import { readPleosData, setPleosState, getPleosState, getAllPleosStates } from "./pleos.js";
import { pollAir } from "./airsensor.js";
import { pollPrusa as pollPrusaTest } from "./prusa.js";
import { getAllValloxStates, valloxSetPower, valloxSetSpeed } from "./vallox.js";
import { startMqttBroker, getMqttStatus, getMqttTopics, istBrokerAktiv, getMqttClientAnzahl, getMqttClients } from "./mqttbroker.js";
import { getExternalBrokerStatus } from "./mqttExtClient.js";

import {
  parseMarstekTarget,
  readMarstek,
  getMarstekMode,
  setMarstekMode,
  marstekStructured,
  type MarstekMode,
} from "./marstek.js";
import {
  readMarstekModbus,
  readMarstekModbusControl,
  setMarstekModbusForce,
  setMarstekModbusBackup,
} from "./marstekModbus.js";
import { setZendureMode } from "./zendure.js";
import {
  fetchSpotpreise,
  startSpotScheduler,
  spotSourceUrl,
} from "./spotprices.js";
import { computeSharingDay } from "./sharing.js";
import { computeTagesKosten, computeSharingAnalysis, computeTagBezugVergleich, bezugspreisVS, einspeiseWertEur } from "./costs.js";
import { pickPeriode } from "./periods.js";
import { computeBoersenStatistik, computeJahresvergleich, verfuegbareJahre } from "./boersenstatistik.js";
import {
  listProfiles,
  getProfileData,
  dayProfile,
  exampleProfileCsv,
  profileToCsv,
  parseProfileCsv,
  setCustomProfiles,
  listGenProfiles,
  getGenProfileData,
  genDayProfile,
  genProfileToCsv,
  setGenProfiles,
} from "./emu.js";

// lokales Datum als YYYY-MM-DD
function isoToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
// Zentrale Versionsnummer der Anwendung (Anzeige unter "Live" im Menü und klein
// auf der Übersichtsseite). Bei jeder Auslieferung erhöhen.
const APP_VERSION = "v749";
// Body-Limit großzügig: Der Daten-Import (Messwerte über lange Zeiträume) kann
// viele MB groß werden. Läuft rein lokal, daher unkritisch.
app.disable("x-powered-by");
// Der Starter auf demselben Rechner sieht zusätzlich Version und Zahl der Quellen mit
// aktuellen Messwerten. Daran erkennt er nach einem Update, ob alles läuft.
app.get("/api/health", (req, res) => res.json({ ok: true, ...(vomSelbenRechner(req) ? { version: APP_VERSION, quellen: quellenFrisch() } : {}) }));
app.use(demoGeraete());
app.use(authOeffentlich());
app.use(zugriffsschutz);
app.use(express.json({ limit: "200mb" }));
app.use(authVerwaltung());
// Unlesbare Anfragen verständlich beantworten statt mit einer HTML-Fehlerseite.
app.use((e: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (e?.type === "entity.too.large") return void res.status(413).json({ ok: false, error: "Die Datei ist zu groß (höchstens 200 MB)." });
  if (e?.type === "entity.parse.failed") return void res.status(400).json({ ok: false, error: "Der Inhalt ist kein gültiges JSON." });
  next(e);
});

// --- SSE: Live-State-Stream ---
app.get("/api/stream", (req, res) => {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  res.flushHeaders();

  // sofort aktuellen State senden
  res.write(`data: ${JSON.stringify(getState())}\n\n`);

  const unsubscribe = subscribe((state) => {
    res.write(`data: ${JSON.stringify(state)}\n\n`);
  });

  // Heartbeat gegen Timeouts
  const hb = setInterval(() => res.write(": ping\n\n"), 20000);

  req.on("close", () => {
    clearInterval(hb);
    unsubscribe();
  });
});

// einmaliger State-Abruf (z.B. für initiales Laden ohne SSE)
app.get("/api/state", (_req, res) => res.json(getState()));

// Diagnose: warum läuft die kWh-Aggregation (noch) nicht?
app.get("/api/diag", (_req, res) => res.json(getDiagnostics()));

// vollständige Listen für die Unterseiten
// Tagesbilanz eines Tages (oder aller Tage mit Viertelstundenwerten) aus den
// persistierten Viertelstundenwerten neu aufbauen. Nützlich, wenn ein Tageswechsel
// durch einen Neustart gestört wurde und die aggregierte Tagesbilanz (z. B.
// "Verbrauch aus PV") nicht zu den – korrekten – Viertelstundenwerten passt.
app.post("/api/history/rebuild", (req, res) => {
  const date = typeof req.body?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.body.date) ? req.body.date : null;
  if (date) {
    const ok = db.rebuildHistoryFromViertelstunden(date, true);
    return res.json({ ok, rebuilt: ok ? [date] : [] });
  }
  // Ohne Datum: alle Tage, für die Viertelstundenwerte existieren, neu aufbauen.
  const tage = db.getViertelstundenTage();
  const rebuilt: string[] = [];
  for (const t of tage) { if (db.rebuildHistoryFromViertelstunden(t, true)) rebuilt.push(t); }
  res.json({ ok: true, rebuilt });
});

app.get("/api/history/all", (_req, res) => {
  const s = db.loadSettings();
  const rows = db.getAllHistory().map((h) => {
    // Kosten werden viertelstundengenau on-the-fly berechnet (nicht persistiert).
    // Für Tage ohne Viertelstundenwerte ergeben sich entsprechend 0-Beträge.
    const tk = computeTagesKosten(h.date, s);
    // CO₂-Emissionen des Tages (g) aus der aufgezeichneten CO₂-Bilanz.
    const co2G = db.getCo2Summe(h.date).emissionenG;
    return {
      ...h,
      co2G,
      kosten: tk.saldo,
      bezugskosten: tk.bezugskosten,
      einspeiseverguetung: tk.einspeiseverguetung,
      sharingVerguetung: tk.sharingVerguetung,
      einsparung: tk.einsparung,
      kostenAufschluesselung: {
        arbeitskosten: tk.arbeitskosten,
        einspeiseverguetung: tk.einspeiseverguetung,
        sharingVerguetung: tk.sharingVerguetung,
        grundgebuehrAnteil: tk.grundgebuehrAnteil,
        sofortbonusAnteil: tk.sofortbonusAnteil,
        neukundenbonusAnteil: tk.neukundenbonusAnteil,
        messstelleAnteil: tk.messstelleAnteil,
        modul1Anteil: tk.modul1Anteil,
      },
    };
  });

  // Laufenden (heutigen) Tag mit den bisher aufgelaufenen Werten ergänzen, damit
  // die Monatsstatistik auch den aktuellen, noch nicht abgeschlossenen Tag zeigt.
  // Steht er bereits in der History (z.B. nach zwischenzeitlichem Abschluss),
  // wird der vorhandene Eintrag durch die aktuelleren Live-Werte ersetzt.
  const today = currentDayHistory();
  if (today) {
    const tk = computeTagesKosten(today.date, s);
    const co2G = db.getCo2Summe(today.date).emissionenG;
    const liveRow = {
      ...today,
      co2G,
      kosten: tk.saldo,
      bezugskosten: tk.bezugskosten,
      einspeiseverguetung: tk.einspeiseverguetung,
      sharingVerguetung: tk.sharingVerguetung,
      einsparung: tk.einsparung,
      kostenAufschluesselung: {
        arbeitskosten: tk.arbeitskosten,
        einspeiseverguetung: tk.einspeiseverguetung,
        sharingVerguetung: tk.sharingVerguetung,
        grundgebuehrAnteil: tk.grundgebuehrAnteil,
        sofortbonusAnteil: tk.sofortbonusAnteil,
        neukundenbonusAnteil: tk.neukundenbonusAnteil,
        messstelleAnteil: tk.messstelleAnteil,
        modul1Anteil: tk.modul1Anteil,
      },
    };
    const idx = rows.findIndex((r) => r.date === today.date);
    if (idx >= 0) rows[idx] = liveRow;
    else rows.push(liveRow);
  }

  res.json(rows);
});

// Periodenweite Kostenaufstellung ("Stromabrechnung") für einen wählbaren
// Datumsbereich [von, bis]. Summiert die viertelstundengenauen Tageskosten und
// deren Bestandteile über alle Tage im Bereich. Da computeTagesKosten die
// anteiligen Fixkosten (Grundgebühr, Messstelle, Boni, §14a Modul 1) bereits je
// Tag liefert, ergibt die Summe über die Tage automatisch die korrekte
// Periodensumme (z.B. Grundgebühr × Monate über die Tagesanteile). Der heutige
// (laufende) Tag wird mit den bisher aufgelaufenen Werten berücksichtigt.
//
// Zusätzlich werden die Tage nach ihrer Stromtarif-Periode gruppiert. Erstreckt
// sich der Zeitraum über mehrere Perioden (Tarifwechsel), erscheint jede Periode
// separat mit eigener bezogener Energie, eigenem mittleren Arbeitspreis und
// eigenen Kostenbestandteilen. So bleibt bei einem Anbieter-/Tarifwechsel
// nachvollziehbar, welcher Preis wann galt.
app.get("/api/abrechnung", (req, res) => {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  const von = typeof req.query.von === "string" && re.test(req.query.von) ? req.query.von : null;
  const bis = typeof req.query.bis === "string" && re.test(req.query.bis) ? req.query.bis : null;
  if (!von || !bis || von > bis) {
    res.status(400).json({ error: "von/bis (YYYY-MM-DD) erforderlich, von <= bis" });
    return;
  }
  const s = db.loadSettings();
  const heute = currentDayHistory();
  const stPerioden = db.loadStromtarifPerioden();

  // Menge aller Tage mit Daten im Bereich: History-Tage + ggf. heutiger Tag.
  const tage = new Set<string>();
  for (const h of db.getAllHistory()) if (h.date >= von && h.date <= bis) tage.add(h.date);
  if (heute && heute.date >= von && heute.date <= bis) tage.add(heute.date);

  // Leerer, additiver Aggregator für einen Satz Kostenbestandteile.
  const leer = () => ({
    tage: 0,
    ersterTag: null as string | null,
    letzterTag: null as string | null,
    bezogenKwh: 0,
    eingespeistKwh: 0,
    arbeitskosten: 0,
    modul3Effekt: 0,
    modul3EffektHoch: 0,
    modul3EffektNiedrig: 0,
    modul3KwhHoch: 0,
    modul3KwhNiedrig: 0,
    modul3KwhStandard: 0,
    grundgebuehr: 0,
    messstelle: 0,
    sofortbonus: 0,
    neukundenbonus: 0,
    modul1: 0,
    einspeiseverguetung: 0,
    einspeiseverguetungAlt: 0,
    eingespeistKwhNegativ: 0,
    sharingVerguetung: 0,
    saldo: 0,
    einsparung: 0,
    einsparungPv: 0,
    einsparungSpeicher: 0,
    eigenKwhPv: 0,
    eigenKwhSpeicher: 0,
  });
  type Agg = ReturnType<typeof leer>;
  const addTag = (a: Agg, tk: ReturnType<typeof computeTagesKosten>, d: string) => {
    a.tage++;
    if (a.ersterTag === null || d < a.ersterTag) a.ersterTag = d;
    if (a.letzterTag === null || d > a.letzterTag) a.letzterTag = d;
    a.bezogenKwh += tk.bezogenKwh;
    a.eingespeistKwh += tk.eingespeistKwh;
    a.arbeitskosten += tk.arbeitskosten;
    a.modul3Effekt += tk.modul3Effekt;
    a.modul3EffektHoch += tk.modul3EffektHoch;
    a.modul3EffektNiedrig += tk.modul3EffektNiedrig;
    a.modul3KwhHoch += tk.modul3KwhHoch;
    a.modul3KwhNiedrig += tk.modul3KwhNiedrig;
    a.modul3KwhStandard += tk.modul3KwhStandard;
    a.grundgebuehr += tk.grundgebuehrAnteil;
    a.messstelle += tk.messstelleAnteil;
    a.sofortbonus += tk.sofortbonusAnteil;
    a.neukundenbonus += tk.neukundenbonusAnteil;
    a.modul1 += tk.modul1Anteil;
    a.einspeiseverguetung += tk.einspeiseverguetung;
    a.einspeiseverguetungAlt += tk.einspeiseverguetungAlt;
    a.eingespeistKwhNegativ += tk.eingespeistKwhNegativ;
    a.sharingVerguetung += tk.sharingVerguetung;
    a.saldo += tk.saldo;
    a.einsparung += tk.einsparung;
    a.einsparungPv += tk.einsparungPv;
    a.einsparungSpeicher += tk.einsparungSpeicher;
    a.eigenKwhPv += tk.eigenKwhPv;
    a.eigenKwhSpeicher += tk.eigenKwhSpeicher;
  };

  const gesamt = leer();
  // Gruppierung nach Stromtarif-Periode (Schlüssel = gueltigAb der Periode).
  const proPeriode = new Map<string, Agg>();
  const periodeInfo = new Map<string, { gueltigAb: string; anbieter: string; tarifMode: string; strompreis: number }>();

  const tageSortiert = [...tage].sort();
  for (const d of tageSortiert) {
    const tk = computeTagesKosten(d, s);
    addTag(gesamt, tk, d);
    // Zugehörige Stromtarif-Periode bestimmen.
    const p = pickPeriode(stPerioden, d);
    const key = p ? p.gueltigAb : "?";
    if (!proPeriode.has(key)) {
      proPeriode.set(key, leer());
      periodeInfo.set(key, {
        gueltigAb: p ? p.gueltigAb : "?",
        anbieter: p?.werte.anbieterName ?? "",
        tarifMode: p?.werte.tarifMode ?? "",
        strompreis: p?.werte.strompreis ?? 0,
      });
    }
    addTag(proPeriode.get(key)!, tk, d);
  }

  // Mittlerer Arbeitspreis (ct/kWh, brutto) = Arbeitskosten / bezogene kWh.
  const mittelCt = (a: Agg) => (a.bezogenKwh > 0 ? (a.arbeitskosten / a.bezogenKwh) * 100 : 0);
  // Mittlerer Einspeisepreis (ct/kWh) = Vergütung / eingespeiste kWh.
  const einspeiseMittelCt = (a: Agg) => (a.eingespeistKwh > 0 ? (a.einspeiseverguetung / a.eingespeistKwh) * 100 : 0);

  const perioden = [...proPeriode.keys()].sort().map((key) => {
    const a = proPeriode.get(key)!;
    const info = periodeInfo.get(key)!;
    return {
      ...info,
      ...a,
      arbeitspreisMittelCt: mittelCt(a),
      einspeiseMittelCt: einspeiseMittelCt(a),
    };
  });

  res.json({
    von,
    bis,
    tageMitDaten: gesamt.tage,
    ersterTag: gesamt.ersterTag,
    letzterTag: gesamt.letzterTag,
    // Gesamtsummen (flach, für die Hauptaufstellung):
    arbeitskosten: gesamt.arbeitskosten,
    bezogenKwh: gesamt.bezogenKwh,
    arbeitspreisMittelCt: mittelCt(gesamt),
    modul3Effekt: gesamt.modul3Effekt,
    modul3EffektHoch: gesamt.modul3EffektHoch,
    modul3EffektNiedrig: gesamt.modul3EffektNiedrig,
    modul3KwhHoch: gesamt.modul3KwhHoch,
    modul3KwhNiedrig: gesamt.modul3KwhNiedrig,
    modul3KwhStandard: gesamt.modul3KwhStandard,
    grundgebuehr: gesamt.grundgebuehr,
    messstelle: gesamt.messstelle,
    sofortbonus: gesamt.sofortbonus,
    neukundenbonus: gesamt.neukundenbonus,
    modul1: gesamt.modul1,
    einspeiseverguetung: gesamt.einspeiseverguetung,
    einspeiseverguetungAlt: gesamt.einspeiseverguetungAlt,
    eingespeistKwhNegativ: gesamt.eingespeistKwhNegativ,
    eegRegelung: s.eegRegelung,
    eingespeistKwh: gesamt.eingespeistKwh,
    einspeiseMittelCt: einspeiseMittelCt(gesamt),
    sharingVerguetung: gesamt.sharingVerguetung,
    saldo: gesamt.saldo,
    einsparung: gesamt.einsparung,
    einsparungPv: gesamt.einsparungPv,
    einsparungSpeicher: gesamt.einsparungSpeicher,
    eigenKwhPv: gesamt.eigenKwhPv,
    eigenKwhSpeicher: gesamt.eigenKwhSpeicher,
    // Aufsplittung nach Stromtarif-Periode (nur relevant, wenn > 1 Eintrag):
    perioden,
    mehrperiodig: perioden.length > 1,
  });
});

// Vergleich der reinen Tagesbezugskosten (ohne Einspeisevergütung) zwischen
// Fixtarif und dynamischem Tarif für einen wählbaren Zeitraum. Je Tag werden
// beide Preisvarianten auf denselben tatsächlichen Netzbezug angewandt, sodass
// sichtbar wird, welches Tarifmodell für den eigenen Lastgang günstiger gewesen
// wäre. Der heutige (laufende) Tag wird einbezogen, falls im Bereich.
app.get("/api/tarifvergleich", (req, res) => {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  const von = typeof req.query.von === "string" && re.test(req.query.von) ? req.query.von : null;
  const bis = typeof req.query.bis === "string" && re.test(req.query.bis) ? req.query.bis : null;
  if (!von || !bis || von > bis) {
    res.status(400).json({ error: "von/bis (YYYY-MM-DD) erforderlich, von <= bis" });
    return;
  }
  const s = db.loadSettings();
  const heute = currentDayHistory();
  const tage = new Set<string>();
  for (const h of db.getAllHistory()) if (h.date >= von && h.date <= bis) tage.add(h.date);
  if (heute && heute.date >= von && heute.date <= bis) tage.add(heute.date);

  // E-Auto-/Wallbox-Quellen (evcc) für die Lastverschiebungs-Potenzialanalyse.
  const evccIds = getSources().filter((x) => x.role === "evcc").map((x) => x.id);
  // Diagnose: ?diag=1 zeigt, welche evcc-Quellen erkannt wurden und wie viel
  // Ladeenergie je Quelle im Zeitraum gefunden wird (für LV-Fehlersuche).
  if (req.query?.diag != null) {
    const info = evccIds.map((id) => {
      const src = getSources().find((x) => x.id === id);
      let kwh = 0;
      for (const d of [...tage]) { const b = db.dayBounds(d); for (const c of db.getConsumerViertelstunden(id, b.von, b.bis)) kwh += c.verbrauch; }
      return { id, name: src?.label ?? id, ladeKwh: Math.round(kwh * 100) / 100 };
    });
    return res.json({ ok: true, evccGefunden: evccIds.length, quellen: info });
  }
  const tageSortiert = [...tage].sort();
  const rows = tageSortiert.map((d) => computeTagBezugVergleich(d, s, evccIds));
  const summe = rows.reduce(
    (a, r) => ({
      bezogenKwh: a.bezogenKwh + r.bezogenKwh,
      fix: a.fix + r.fix,
      fixM3: a.fixM3 + r.fixM3,
      fixM3Lv: a.fixM3Lv + r.fixM3Lv,
      dyn: a.dyn + r.dyn,
      dynM3: a.dynM3 + r.dynM3,
    }),
    { bezogenKwh: 0, fix: 0, fixM3: 0, fixM3Lv: 0, dyn: 0, dynM3: 0 },
  );
  res.json({
    von,
    bis,
    tageMitDaten: rows.length,
    rows,
    summe,
  });
});

// Wirtschaftlichkeitsanalyse Energy Sharing vs. klassische Einspeisung: je Tag
// mit Sharing-Aktivität den tatsächlichen Sharing-Erlös, den hypothetischen
// klassischen Einspeise-Erlös für dieselbe Energie und den Mehrerlös. Der
// heutige (laufende) Tag wird mit den bisher aufgelaufenen Werten ergänzt.
app.get("/api/sharing/analysis", (_req, res) => {
  const s = db.loadSettings();
  const dates = db.getSharingDates();
  const today = isoToday();
  if (!dates.includes(today)) dates.push(today);
  const rows = dates.map((d) => computeSharingAnalysis(d, s));
  res.json(rows);
});

// Börsenstrompreis-Statistik (v. a. negative Preise) – selbst berechnet aus den
// gespeicherten Spotpreisen.
app.get("/api/boerse/statistik", (req, res) => {
  const jahrParam = req.query.jahr ? Number(req.query.jahr) : undefined;
  const jahr = Number.isFinite(jahrParam) ? jahrParam : undefined;
  res.json({
    ...computeBoersenStatistik(jahr),
    verfuegbareJahre: verfuegbareJahre(),
    jahresvergleich: computeJahresvergleich(2020),
  });
});

// --- Marstek AC-Batterie: Status + Steuerung ---
// Findet die erste aktive acBattery-Quelle und liefert Host/Port.
function firstMarstek(): { src: any; host: string; port: number } | null {
  for (const src of getSources()) {
    if (src.role !== "acBattery") continue;
    if (src.enabled === false) continue;
    const target = parseMarstekTarget(src.url, src.acUdpPort ?? 30000);
    if (target) return { src, host: target.host, port: target.port };
  }
  return null;
}

// --- AC-Speicher (allgemein): Status + Steuerung für alle Anbindungen ---
// Effektive Anbindung einer Quelle (abwärtskompatibel).
function effConnection(src: any): string {
  if (src.connection) return src.connection;
  if (src.role === "acBattery" && (src.acModel ?? "marstek-venus") === "marstek-venus") return "udp";
  return "rest";
}

// Begrenzt eine Promise hart auf maxMs; danach wird der Fallback geliefert.
// Verhindert, dass eine langsame Geräteabfrage (nicht erreichbarer Schalter, der
// ins volle Timeout läuft) einen Status-Endpunkt und damit den Seitenaufbau
// blockiert. Der Schaltzustand erscheint dann als „unbekannt".
function withTimeout<T>(p: Promise<T>, maxMs: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let done = false;
    const t = setTimeout(() => { if (!done) { done = true; resolve(fallback); } }, maxMs);
    p.then((v) => { if (!done) { done = true; clearTimeout(t); resolve(v); } })
     .catch(() => { if (!done) { done = true; clearTimeout(t); resolve(fallback); } });
  });
}

// Liefert Status aller aktiven AC-Speicher, je nach Anbindung passend ausgelesen.
app.get("/api/acspeicher/status", async (_req, res) => {
  const _t0 = Date.now();
  const allSources = getSources();
  // Leistung (W) der per powerSourceId verknüpften Quelle als Anzeigefeld, damit
  // sie im zusammengefassten Speicher als dessen Leistung erscheint. null, wenn
  // keine Verknüpfung besteht oder kein aktueller Wert vorliegt.
  const linkedPowerFields = (src: any): Array<{ label: string; value: number; unit: string }> | null => {
    if (!src.powerSourceId) return null;
    const last = getLastRead(src.powerSourceId);
    const p = last?.values?.power;
    if (typeof p !== "number") return null;
    return [{ label: "Batterie-Leistung", value: p, unit: "W" }];
  };
  // IDs von Quellen, die nur als Leistungslieferant einer anderen Quelle dienen
  // (powerSourceId-Verknüpfung). Diese gehören zum verknüpfenden Gerät und
  // werden NICHT als eigener Speicher gelistet, sondern dort eingewoben.
  const linkedPowerIds = new Set(
    allSources.map((s) => s.powerSourceId).filter((id): id is string => typeof id === "string" && !!id)
  );
  const list = allSources.filter(
    (s) => s.role === "acBattery" && s.enabled !== false && !linkedPowerIds.has(s.id)
  );
  const speicher = await Promise.all(list.map(async (src) => {
    const conn = effConnection(src);
    // Schaltbare AC-Speicher (z. B. über einen zwischengeschalteten Shelly Pro
    // 2PM): Schaltzustand des zuständigen Kanals ermitteln, damit auf der
    // Speicher-Seite ein Ein/Aus-Schalter mit Zustandsanzeige erscheint –
    // unabhängig davon, ob die Anbindung eine eigene Modus-Steuerung bietet.
    const switchCh = resolveSwitchChannel(src);
    let switchState: boolean | null | undefined;
    let switchSourceId = src.id;
    let switchChannel = switchCh;
    let switchable = src.switchable === true;
    if (src.switchable) {
      switchState = await withTimeout(getSwitchState(src, switchCh), 800, null);
    } else if (src.powerSourceId) {
      // Hauptspeicher selbst nicht schaltbar, aber der verlinkte Speicher (der
      // die Leistung beisteuert, z. B. ein zwischengeschalteter Shelly) ist es:
      // dessen Schalter in die Kachel des Hauptspeichers einweben. Geschaltet
      // wird dann der verlinkte Speicher (switchSourceId), nicht der Haupt-
      // speicher.
      const linked = allSources.find((s) => s.id === src.powerSourceId) as any;
      if (linked?.switchable) {
        switchable = true;
        switchSourceId = linked.id;
        switchChannel = resolveSwitchChannel(linked);
        switchState = await withTimeout(getSwitchState(linked, switchChannel), 800, null);
      }
    }
    const base = {
      sourceId: src.id, label: src.label, connection: conn,
      switchable,
      switchSourceId,
      switchChannel,
      switchState,
    };
    try {
      if (conn === "udp") {
        const target = parseMarstekTarget(src.url, src.acUdpPort ?? 30000);
        if (!target) throw new Error("ungültige Adresse");
        const reading = await readMarstek(target.host, target.port, src.timeoutMs ?? 3000);
        const mode = await getMarstekMode(target.host, target.port, src.timeoutMs ?? 3000);
        const structured = marstekStructured(reading);
        if (mode?.mode && !structured.mode) structured.mode = mode.mode;
        return { ...base, control: "udp", ...structured, online: true };
      }
      if (conn === "modbus") {
        // Wie die REST/MQTT-Speicher: die zuletzt vom Poller geholten Modbus-
        // Werte aus dem Live-State nutzen, statt beim Seitenaufruf LIVE (zwei
        // sequenzielle Modbus-TCP-Roundtrips mit langem Timeout) abzufragen. Das
        // machte die Speicherseite sehr langsam, wenn das Gerät träge/nicht
        // erreichbar war. Der Poller liest diese Quelle ohnehin regelmäßig.
        const last = getLastRead(src.id);
        const linkedFields = linkedPowerFields(src);
        const display = last?.display ?? [];
        return {
          ...base,
          online: last != null,
          control: "modbus",
          fields: linkedFields ? [...linkedFields, ...display] : display,
          values: last?.values ?? {},
          modules: last?.modules ?? [],
          // Steuerungs-Infos (forceMode/chargeToSoc/backup) kommen nicht aus dem
          // normalen Poll. Sie werden bei Bedarf über die Steuer-Endpunkte
          // (force/backup) frisch geladen, nicht bei jedem Seitenaufruf.
          mode: null,
          forceMode: null,
          chargeToSoc: null,
          backup: null,
        };
      }
      // REST/MQTT: die zuletzt gepollten Werte aus dem Live-State nutzen.
      const last = getLastRead(src.id);
      // Zendure-Speicher (acModel "zendure" mit appKey+Serial) sind über MQTT
      // steuerbar; sonst reines Monitoring.
      const isZendure = (src as any).acModel === "zendure" && (src as any).zendureAppKey && (src as any).zendureSerial;
      return {
        ...base, online: last != null, control: isZendure ? "zendure" : "none", generic: true,
        fields: last?.display ?? [],
        values: last?.values ?? {},
      };
    } catch (e: any) {
      return { ...base, online: false, error: e?.message ?? String(e) };
    }
  }));
  // Kürzel AC1/AC2/… in Listenreihenfolge anhängen (identisch zur SoC-Liste auf
  // der Übersicht), damit sich die Speicher dort leicht zuordnen lassen.
  speicher.forEach((sp: any, i) => { sp.kuerzel = `AC${i + 1}`; });
  const _dt = Date.now() - _t0;
  if (_dt > 1000) db.addLog(db.LOG_LEVELS.warn, "acspeicher", `Statusabruf dauerte ${_dt} ms (Geräte träge?)`);
  res.json({ configured: speicher.length > 0, speicher });
});

// DC-Speicher: Status aller dcBattery-Quellen. Die Momentanwerte ergeben sich
// aus den verlinkten Quellen (PV/Ladung + batteryOut/Entladung) plus optionalen
// schaltbaren Quellen, deren Schalter auf der Speicher-Seite erscheinen.
app.get("/api/dcspeicher/status", async (_req, res) => {
  const _t0 = Date.now();
  const list = getSources().filter((s) => s.role === "dcBattery" && s.enabled !== false);
  const allSources = getSources();
  const speicher = await Promise.all(list.map(async (src) => {
    const linkedPv = src.dcLinkedPv ? allSources.find((s) => s.id === src.dcLinkedPv) : undefined;
    const linkedBatt = src.dcLinkedBatteryOut ? allSources.find((s) => s.id === src.dcLinkedBatteryOut) : undefined;
    const linkedCharger = src.dcLinkedCharger ? allSources.find((s) => s.id === src.dcLinkedCharger) : undefined;
    const pvRead = linkedPv ? getLastRead(linkedPv.id) : null;
    const battRead = linkedBatt ? getLastRead(linkedBatt.id) : null;
    const chargerRead = linkedCharger ? getLastRead(linkedCharger.id) : null;

    // Momentanwerte zusammenstellen: alle Display-Felder der verlinkten Quellen,
    // jeweils mit Herkunft beschriftet.
    const fields: Array<{ label: string; value: number | boolean | string; unit: string; from?: string }> = [];
    if (pvRead) for (const d of pvRead.display) fields.push({ ...d, from: linkedPv!.label });
    if (battRead) for (const d of battRead.display) fields.push({ ...d, from: linkedBatt!.label });
    if (chargerRead) for (const d of chargerRead.display) fields.push({ ...d, from: linkedCharger!.label });

    // Abgeleitete Kernwerte: Ladeleistung (aus PV-Quelle), Entladeleistung (aus
    // batteryOut), SoC (falls eine der Quellen ihn liefert).
    const ladeW = pvRead?.values?.power ?? null;
    const entladeW = battRead?.values?.power ?? null;
    const soc = battRead?.values?.soc ?? pvRead?.values?.soc ?? null;

    // Schalter ergeben sich IMPLIZIT aus den verlinkten Quellen (PV, batteryOut,
    // AC-Ladegerät), soweit diese schaltbar sind – keine separate Schalterliste.
    const switchCandidates = [linkedPv, linkedBatt, linkedCharger]
      .filter((s): s is NonNullable<typeof s> => s != null && s.switchable === true);
    // Duplikate (falls z. B. dieselbe Quelle mehrfach) entfernen.
    const seen = new Set<string>();
    const uniqueSwitches = switchCandidates.filter((s) => {
      if (seen.has(s.id)) return false; seen.add(s.id); return true;
    });
    // Je Schalter nur den zuständigen Kanal (switchChannel, Default 0) und
    // dessen aktuellen Zustand ermitteln. state = null, wenn nicht sicher lesbar.
    const switches = await Promise.all(uniqueSwitches.map(async (s) => {
      const ch = resolveSwitchChannel(s);
      const state = await withTimeout(getSwitchState(s, ch), 800, null);
      return { id: s.id, label: s.label, channel: ch, state };
    }));

    // Weboberflächen-Links aller verlinkten Quellen einsammeln (für den Link-
    // Kasten auf der Speicher-Seite).
    const links: Array<{ url: string; label: string }> = [];
    for (const q of [linkedPv, linkedBatt, linkedCharger]) {
      for (const l of (q?.extraLinks ?? [])) {
        if (l?.url && l?.label) links.push({ url: l.url, label: l.label });
      }
    }

    return {
      id: src.id,
      label: src.label,
      linkedPv: linkedPv ? { id: linkedPv.id, label: linkedPv.label } : null,
      linkedBatteryOut: linkedBatt ? { id: linkedBatt.id, label: linkedBatt.label } : null,
      linkedCharger: linkedCharger ? { id: linkedCharger.id, label: linkedCharger.label } : null,
      online: pvRead != null || battRead != null || chargerRead != null,
      ladeW, entladeW, soc,
      fields,
      switches,
      links,
    };
  }));
  // Kürzel DC1/DC2/… in Listenreihenfolge (analog AC), passend zur SoC-Liste.
  speicher.forEach((sp: any, i) => { sp.kuerzel = `DC${i + 1}`; });
  const _dt = Date.now() - _t0;
  if (_dt > 1000) db.addLog(db.LOG_LEVELS.warn, "dcspeicher", `Statusabruf dauerte ${_dt} ms (Geräte träge?)`);
  res.json({ configured: speicher.length > 0, speicher });
});

// Speicher-Wirkungsgrad / -verluste: stellt je Speicher Lade- gegen Entlademenge
// (viertelstunden-basiert, leistungsintegrierte Näherung). Query-Parameter:
//   von=YYYY-MM-DD  Stichtag (Beginn, inklusive) – Pflicht
//   bis=YYYY-MM-DD  Ende (inklusive), Standard heute
//   granularitaet=tag|monat  Standard monat
// Für jeden auswertbaren Speicher werden Lade- und Entlademengen je Periode
// summiert und der Wirkungsgrad (Entladung/Ladung) sowie der Verlust (1-Wg)
// ausgewiesen. Quellenzuordnung:
//   acBattery: Ladung = "<id>" (Bezug), Entladung = "<id>::feedin".
//   dcBattery: Ladung = dcLinkedPv (pv) + dcLinkedCharger (consumer),
//              Entladung = dcLinkedBatteryOut + "::feedin".
// Ein DC-Speicher ohne vollständig messbare Ladung (fehlendes dcLinkedPv) wird
// als nicht auswertbar markiert (evaluable=false).
app.get("/api/speicherverluste", (req, res) => {
  const isoDate = (x: unknown): x is string =>
    typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x);
  const von = isoDate(req.query.von) ? req.query.von : null;
  if (!von) {
    res.status(400).json({ error: "Parameter 'von' (YYYY-MM-DD) erforderlich." });
    return;
  }
  const bis = isoDate(req.query.bis) ? req.query.bis : isoToday();
  const granularitaet = req.query.granularitaet === "tag" ? "tag" : "monat";
  const { von: vonTs } = db.dayBounds(von);
  const { bis: bisTs } = db.dayBounds(bis);

  const allSources = getSources();
  // Rohdaten einmalig laden: Consumer-Tagessummen und PV-Tagessummen.
  const consumerTage = db.getConsumerTagesSummen(vonTs, bisTs); // {consumer, tag, kwh}
  const pvTage = db.getPvTagesSummen(vonTs, bisTs); // {source, tag, kwh}
  // Nachschlage-Indizes: quelle -> (tag -> kwh)
  const consIdx: Record<string, Record<string, number>> = {};
  for (const r of consumerTage) (consIdx[r.consumer] ??= {})[r.tag] = r.kwh;
  const pvIdx: Record<string, Record<string, number>> = {};
  for (const r of pvTage) (pvIdx[r.source] ??= {})[r.tag] = r.kwh;

  // Periodenschlüssel (Tag oder Monat) aus einem Tagesdatum.
  const periode = (tag: string) => (granularitaet === "tag" ? tag : tag.slice(0, 7));

  // Alle vorkommenden Tage über beide Quellen sammeln.
  const alleTage = new Set<string>();
  for (const r of consumerTage) alleTage.add(r.tag);
  for (const r of pvTage) alleTage.add(r.tag);

  type Reihe = { periode: string; ladung: number; entladung: number };
  const baueReihen = (
    ladeQuellen: { kind: "consumer" | "pv"; id: string }[],
    entladeConsumerId: string, // Basis-ID; Entladung liegt unter "<id>::feedin"
  ): Reihe[] => {
    const acc: Record<string, { ladung: number; entladung: number }> = {};
    for (const tag of alleTage) {
      const p = periode(tag);
      const bucket = (acc[p] ??= { ladung: 0, entladung: 0 });
      for (const q of ladeQuellen) {
        const v = q.kind === "pv" ? pvIdx[q.id]?.[tag] : consIdx[q.id]?.[tag];
        if (v) bucket.ladung += v;
      }
      const ent = consIdx[`${entladeConsumerId}::feedin`]?.[tag];
      if (ent) bucket.entladung += ent;
    }
    return Object.entries(acc)
      .map(([periode, v]) => ({ periode, ladung: v.ladung, entladung: v.entladung }))
      .sort((a, b) => a.periode.localeCompare(b.periode));
  };

  const speicher: any[] = [];
  // Reihenfolge wie im oberen Teil der Seite: zuerst alle AC-Speicher, dann alle
  // DC-Speicher. Daher zwei getrennte Durchläufe statt gemischter Quellenordnung.
  const acSources = allSources.filter((s) => s.role === "acBattery" && s.enabled !== false && !s.subordinateOf);
  const dcSources = allSources.filter((s) => s.role === "dcBattery" && s.enabled !== false);
  for (const s of acSources) {
    const reihen = baueReihen([{ kind: "consumer", id: s.id }], s.id);
    const hatDaten = reihen.some((r) => r.ladung > 0 || r.entladung > 0);
    speicher.push({
      id: s.id, label: s.label, typ: "AC", evaluable: true, hatDaten,
      hinweis: null, reihen: reihen.map(withWirkungsgrad),
    });
  }
  for (const s of dcSources) {
    const ladeQuellen: { kind: "consumer" | "pv"; id: string }[] = [];
    if (s.dcLinkedPv) ladeQuellen.push({ kind: "pv", id: s.dcLinkedPv });
    if (s.dcLinkedCharger) ladeQuellen.push({ kind: "consumer", id: s.dcLinkedCharger });
    const entladeId = s.dcLinkedBatteryOut;
    const evaluable = !!entladeId && !!s.dcLinkedPv;
    if (!entladeId) continue; // ohne Entladepfad gar nicht darstellbar
    const reihen = evaluable ? baueReihen(ladeQuellen, entladeId) : [];
    speicher.push({
      id: s.id, label: s.label, typ: "DC", evaluable,
      hatDaten: reihen.some((r) => r.ladung > 0 || r.entladung > 0),
      hinweis: evaluable
        ? null
        : "Nicht auswertbar: die Einspeicherung aus der Solaranlage wird bei diesem Speicher nicht gemessen (kein PV-Ladepfad verknüpft).",
      reihen: reihen.map(withWirkungsgrad),
    });
  }

  res.json({ von, bis, granularitaet, speicher });
});

// Ergänzt eine Reihe um Wirkungsgrad (%) und Verlust (%). Wirkungsgrad =
// Entladung/Ladung. Nur sinnvoll, wenn Ladung > 0; sonst null (z.B. Tage ohne
// Ladung oder wenn erst entladen wurde, was vorher geladen war).
function withWirkungsgrad(r: { periode: string; ladung: number; entladung: number }) {
  const wg = r.ladung > 0 ? (r.entladung / r.ladung) * 100 : null;
  return {
    periode: r.periode,
    ladung: Math.round(r.ladung * 1000) / 1000,
    entladung: Math.round(r.entladung * 1000) / 1000,
    wirkungsgradProzent: wg == null ? null : Math.round(wg * 10) / 10,
    verlustProzent: wg == null ? null : Math.round((100 - wg) * 10) / 10,
  };
}

// Modbus-Ansteuerung: Force-Modus (Laden/Entladen/Automatik) setzen.
app.post("/api/acspeicher/modbus/force", async (req, res) => {
  const sourceId = req.body?.sourceId as string;
  const src = getSources().find((s) => s.id === sourceId && s.role === "acBattery");
  if (!src || effConnection(src) !== "modbus") {
    return res.status(400).json({ ok: false, error: "kein Modbus-AC-Speicher mit dieser ID" });
  }
  const mode = req.body?.mode as "none" | "charge" | "discharge";
  if (!["none", "charge", "discharge"].includes(mode)) {
    return res.status(400).json({ ok: false, error: "ungültiger Modus" });
  }
  const powerW = typeof req.body?.powerW === "number" ? req.body.powerW : undefined;
  const toSoc = typeof req.body?.toSoc === "number" ? req.body.toSoc : undefined;
  const host = (src.url || "").replace(/^\w+:\/\//, "").replace(/[/:].*$/, "").trim();
  try {
    await setMarstekModbusForce(host, src.modbusPort ?? 502, src.modbusUnitId ?? 1, src.timeoutMs ?? 4000, mode, { powerW, toSoc });
    db.addLog(db.LOG_LEVELS.info, "acspeicher", `Modbus Force ${mode}${powerW != null ? ` (${powerW} W)` : ""} an ${src.label}`);
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ ok: false, error: e?.message ?? String(e) });
  }
});

// Modbus-Ansteuerung: Backup-Funktion schalten.
app.post("/api/acspeicher/modbus/backup", async (req, res) => {
  const sourceId = req.body?.sourceId as string;
  const src = getSources().find((s) => s.id === sourceId && s.role === "acBattery");
  if (!src || effConnection(src) !== "modbus") {
    return res.status(400).json({ ok: false, error: "kein Modbus-AC-Speicher mit dieser ID" });
  }
  const on = req.body?.on === true;
  const host = (src.url || "").replace(/^\w+:\/\//, "").replace(/[/:].*$/, "").trim();
  try {
    await setMarstekModbusBackup(host, src.modbusPort ?? 502, src.modbusUnitId ?? 1, src.timeoutMs ?? 4000, on);
    db.addLog(db.LOG_LEVELS.info, "acspeicher", `Modbus Backup ${on ? "an" : "aus"} an ${src.label}`);
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ ok: false, error: e?.message ?? String(e) });
  }
});

// Modbus-Steuerungs-Status (forceMode/chargeToSoc/backup) EINES Speichers frisch
// vom Gerät lesen. Wird von der Speicherseite NACH dem schnellen Initial-Load
// nachgeladen (nicht-blockierend), damit die Seite sofort erscheint und der
// Betriebsmodus kurz darauf nachpoppt. Ein einzelner Speicher pro Aufruf hält
// die Modbus-Last gering.
app.get("/api/acspeicher/modbus/control-status", async (req, res) => {
  const sourceId = String(req.query?.sourceId ?? "");
  const src = getSources().find((s) => s.id === sourceId && s.role === "acBattery");
  if (!src || effConnection(src) !== "modbus") {
    return res.status(400).json({ ok: false, error: "kein Modbus-AC-Speicher mit dieser ID" });
  }
  const host = (src.url || "").replace(/^\w+:\/\//, "").replace(/[/:].*$/, "").trim();
  try {
    const ctrl = await readMarstekModbusControl(host, src.modbusPort ?? 502, src.modbusUnitId ?? 1, src.timeoutMs ?? 4000);
    const fm = ctrl?.forceMode;
    const modeLabel = fm === 1 ? "Laden (erzwungen)" : fm === 2 ? "Entladen (erzwungen)" : fm === 0 ? "Automatik" : null;
    res.json({
      ok: true,
      mode: modeLabel,
      forceMode: fm ?? null,
      chargeToSoc: ctrl?.chargeToSoc ?? null,
      backup: ctrl?.backup ?? null,
    });
  } catch (e: any) {
    res.status(200).json({ ok: false, error: e?.message ?? String(e) });
  }
});

// Zendure-Ansteuerung (MQTT): Laden/Entladen/Ruhe mit Leistung.
app.post("/api/acspeicher/zendure/mode", async (req, res) => {
  const sourceId = req.body?.sourceId as string;
  const src = getSources().find((s) => s.id === sourceId && s.role === "acBattery") as any;
  if (!src || src.acModel !== "zendure") {
    return res.status(400).json({ ok: false, error: "kein Zendure-AC-Speicher mit dieser ID" });
  }
  const mode = req.body?.mode as "charge" | "discharge" | "idle";
  if (!["charge", "discharge", "idle"].includes(mode)) {
    return res.status(400).json({ ok: false, error: "ungültiger Modus" });
  }
  // Leistung: explizit übergeben oder aus den Quell-Defaults.
  let powerW = typeof req.body?.powerW === "number" ? req.body.powerW : undefined;
  if (powerW == null) {
    powerW = mode === "charge" ? (src.zendureMaxChargeW ?? 800) : mode === "discharge" ? (src.zendureMaxDischargeW ?? 800) : 0;
  }
  try {
    await setZendureMode(src, mode, powerW, (m) => db.addLog(db.LOG_LEVELS.info, "zendure", m));
    db.addLog(db.LOG_LEVELS.info, "acspeicher", `Zendure ${mode}${powerW ? ` ${powerW} W` : ""} an ${src.label}`);
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ ok: false, error: e?.message ?? String(e) });
  }
});

app.get("/api/marstek/status", async (_req, res) => {
  const m = firstMarstek();
  if (!m) return res.json({ configured: false });
  try {
    const reading = await readMarstek(m.host, m.port, m.src.timeoutMs ?? 3000);
    const mode = await getMarstekMode(m.host, m.port, m.src.timeoutMs ?? 3000);
    const structured = marstekStructured(reading);
    if (mode?.mode && !structured.mode) structured.mode = mode.mode;
    res.json({ configured: true, sourceId: m.src.id, label: m.src.label, ...structured });
  } catch (e: any) {
    res.json({ configured: true, online: false, error: e?.message ?? String(e) });
  }
});

app.post("/api/marstek/mode", async (req, res) => {
  const m = firstMarstek();
  if (!m) return res.status(400).json({ ok: false, error: "keine AC-Batterie konfiguriert" });
  const mode = req.body?.mode as MarstekMode;
  const power = typeof req.body?.power === "number" ? req.body.power : undefined;
  const durationS = typeof req.body?.durationS === "number" ? req.body.durationS : undefined;
  if (!["Auto", "AI", "Manual", "Passive"].includes(mode)) {
    return res.status(400).json({ ok: false, error: "ungültiger Modus" });
  }
  try {
    const result = await setMarstekMode(m.host, m.port, mode, { power, durationS }, m.src.timeoutMs ?? 4000);
    db.addLog(
      result.ok ? db.LOG_LEVELS.info : db.LOG_LEVELS.warn,
      "marstek",
      `SetMode ${mode}${power != null ? ` (${power} W)` : ""}: ${result.ok ? "ok" : result.error}`
    );
    res.json(result);
  } catch (e: any) {
    res.status(500).json({ ok: false, error: e?.message ?? String(e) });
  }
});

// --- Aktionen (REST-Endpunkte für Reset/Verwaltung) ---
app.post("/api/newDay", (_req, res) => {
  newDay();
  res.json({ ok: true });
});
app.post("/api/setCosts", (req, res) => {
  const costs = Number(req.query.costs);
  if (Number.isFinite(costs)) setCosts(costs);
  res.json({ ok: true });
});
// Gesamte Energiekosten-Einstellungen speichern (Body = Settings-Teilobjekt)
app.post("/api/energySettings", (req, res) => {
  const body = req.body;
  if (body && typeof body === "object") {
    saveEnergySettings(body);
    res.json({ ok: true });
  } else {
    res.status(400).json({ ok: false, error: "Objekt erwartet" });
  }
});
// Quellen-Konfiguration lesen (für Editor) und schreiben
app.get("/api/sources", (_req, res) => res.json(getSources()));

// Prüft, dass jeder Kernwert der Netzbilanz (Leistung, Bezugszähler,
// Einspeisezähler) von höchstens EINER aktiven grid-Quelle geliefert wird.
// Gibt eine Fehlermeldung zurück, wenn eine Metrik mehrfach aktiv belegt ist,
// sonst null. Die Anzahl der Netz-Quellen selbst ist nicht begrenzt.
function validateGridCoreValues(list: any[]): string | null {
  const active = list.filter((s) => s?.role === "grid" && s?.enabled);
  const hasMetric = (s: any, m: string) =>
    Array.isArray(s?.fields) && s.fields.some((f: any) => f?.metric === m);
  // power kann aus einem eigenen power-Feld ODER einer verknüpften
  // Leistungsquelle (powerSourceId) stammen.
  const powerSrcs = active.filter((s) => hasMetric(s, "power") || s?.powerSourceId);
  const inSrcs = active.filter((s) => hasMetric(s, "gridInTotal"));
  const outSrcs = active.filter((s) => hasMetric(s, "gridOutTotal"));
  const nameOf = (s: any) => s.label || s.id;
  if (powerSrcs.length > 1) {
    return `Es darf nur eine aktive Netz-Quelle die Leistung (power) liefern. `
      + `Aktuell: ${powerSrcs.map(nameOf).join(", ")}. Bitte bei den übrigen das `
      + `Leistungs-Feld auf „info" stellen oder die Verknüpfung entfernen.`;
  }
  if (inSrcs.length > 1) {
    return `Es darf nur eine aktive Netz-Quelle den Bezugszähler (gridInTotal) `
      + `liefern. Aktuell: ${inSrcs.map(nameOf).join(", ")}.`;
  }
  if (outSrcs.length > 1) {
    return `Es darf nur eine aktive Netz-Quelle den Einspeisezähler `
      + `(gridOutTotal) liefern. Aktuell: ${outSrcs.map(nameOf).join(", ")}.`;
  }
  return null;
}

app.post("/api/sources", (req, res) => {
  const next = req.body?.sources;
  if (!Array.isArray(next)) {
    return res.status(400).json({ ok: false, error: "sources-Array erwartet" });
  }
  // Netz-Validierung: Es dürfen beliebig viele aktive Netz-Quellen (Rolle
  // "grid") existieren, aber jeder Kernwert der Netzbilanz darf nur von GENAU
  // einer aktiven Quelle kommen – sonst würde er sich aufsummieren. Konkret:
  // höchstens eine aktive grid-Quelle mit Leistung (power – eigenes power-Feld
  // oder über eine verknüpfte Leistungsquelle powerSourceId), höchstens eine mit
  // Bezugszähler (gridInTotal) und höchstens eine mit Einspeisezähler
  // (gridOutTotal). So können sich z. B. ein Zähler mit den Zählerständen und ein
  // schneller Leistungsmesser die Netzrolle teilen.
  const gridErr = validateGridCoreValues(next);
  if (gridErr) return res.status(400).json({ ok: false, error: gridErr });
  // HeishaMon-Wärmepumpen: fields automatisch aus dem Katalog generieren (Kern-
  // Datenpunkte fest + die zusätzlich gewählten). So muss der Nutzer keine
  // JSON-Pfade mehr konfigurieren; der Rest der Pipeline nutzt weiter "fields".
  for (const s of next) {
    if (s?.deviceType === "heatpump" && (s?.wpAnbindung === "heishamon" || s?.wpAnbindung === "heishamon-mqtt")) {
      const namen = [...new Set([...HEISHA_DEFAULT_NAMES, ...(Array.isArray(s.heishaNames) ? s.heishaNames : [])])];
      s.fields = heishaFieldsFromNames(namen);
    }
  }
  setSources(next);
  res.json({ ok: true });
});
// Speicher-Reihenfolge per Drag&Drop ändern: erwartet geordnete ID-Listen für
// AC- und/oder DC-Speicher. Die betreffenden Quellen werden in der
// sourcesConfig in genau diese Reihenfolge gebracht (dauerhaft gespeichert);
// alle übrigen Quellen behalten ihre Position. Daraus ergibt sich automatisch
// die Reihenfolge der Speicher-Seite UND der SoC-Anzeige auf der Übersicht.
app.post("/api/speicher/reorder", (req, res) => {
  const acOrder: unknown = req.body?.acOrder;
  const dcOrder: unknown = req.body?.dcOrder;
  const isIdList = (x: unknown): x is string[] =>
    Array.isArray(x) && x.every((v) => typeof v === "string");
  if (acOrder !== undefined && !isIdList(acOrder)) {
    return res.status(400).json({ ok: false, error: "acOrder muss eine ID-Liste sein" });
  }
  if (dcOrder !== undefined && !isIdList(dcOrder)) {
    return res.status(400).json({ ok: false, error: "dcOrder muss eine ID-Liste sein" });
  }

  const current = getSources();
  // Gewünschte Reihenfolge je Rolle als Rang-Map (id -> Position).
  const rankOf = (order: string[] | undefined): Map<string, number> => {
    const m = new Map<string, number>();
    (order ?? []).forEach((id, i) => m.set(id, i));
    return m;
  };
  const acRank = rankOf(isIdList(acOrder) ? acOrder : undefined);
  const dcRank = rankOf(isIdList(dcOrder) ? dcOrder : undefined);

  // Stabil neu ordnen: Wir sortieren NUR innerhalb der jeweiligen Speicher-Rolle
  // und lassen die absoluten Positionen der übrigen Quellen unangetastet. Dazu
  // sammeln wir die Indizes der acBattery- bzw. dcBattery-Quellen und füllen sie
  // in der neuen Reihenfolge wieder auf.
  const reorderRole = (
    list: SourceConfig[], isRole: (s: SourceConfig) => boolean, rank: Map<string, number>,
  ): SourceConfig[] => {
    if (rank.size === 0) return list;
    const slots: number[] = [];
    const items: SourceConfig[] = [];
    list.forEach((s, i) => { if (isRole(s)) { slots.push(i); items.push(s); } });
    // Nach gewünschtem Rang sortieren; unbekannte IDs hinten anhängen (stabil).
    items.sort((a, b) => {
      const ra = rank.has(a.id) ? rank.get(a.id)! : Number.MAX_SAFE_INTEGER;
      const rb = rank.has(b.id) ? rank.get(b.id)! : Number.MAX_SAFE_INTEGER;
      return ra - rb;
    });
    const out = [...list];
    slots.forEach((slotIdx, k) => { out[slotIdx] = items[k]; });
    return out;
  };

  let next = current;
  next = reorderRole(next, (s) => s.role === "acBattery", acRank);
  next = reorderRole(next, (s) => s.role === "dcBattery", dcRank);
  setSources(next);
  res.json({ ok: true });
});

app.get("/api/rooms", (_req, res) => res.json(getRooms()));
app.post("/api/rooms", (req, res) => {
  const next = req.body?.rooms;
  if (Array.isArray(next)) {
    setRooms(next);
    res.json({ ok: true });
  } else {
    res.status(400).json({ ok: false, error: "rooms-Array erwartet" });
  }
});

// --- Import/Export der Einstellungen ---
app.get("/api/settings/sections", (_req, res) => {
  // Verfügbare Bereiche inkl. Info, wie viele Datensätze vorhanden sind.
  res.json(
    SECTIONS.map((s) => ({ key: s.key, label: s.label, count: countSection(s.key) }))
  );
});

app.post("/api/settings/export", (req, res) => {
  const sel = Array.isArray(req.body?.sections) ? req.body.sections : SECTIONS.map((s) => s.key);
  const known = new Set(SECTIONS.map((s) => s.key));
  const sections = sel.filter((k: any) => known.has(k));
  res.json(buildExport(sections));
});

app.post("/api/settings/import/inspect", (req, res) => {
  try {
    const info = inspectImport(req.body?.data);
    const labels = SECTIONS.filter((s) => info.sections.includes(s.key));
    res.json({ ok: true, version: info.version, sections: labels });
  } catch (e: any) {
    res.status(400).json({ ok: false, error: e?.message ?? "ungültige Datei" });
  }
});

app.post("/api/settings/import", (req, res) => {
  try {
    const obj = req.body?.data;
    inspectImport(obj); // validiert Format
    const known = new Set(SECTIONS.map((s) => s.key));
    const sel = Array.isArray(req.body?.sections)
      ? req.body.sections.filter((k: any) => known.has(k))
      : [];
    const mode: ImportMode = req.body?.mode === "replace" ? "replace" : "merge";

    // Wird die Quellen-Konfiguration importiert, vorab die Eindeutigkeit der
    // Netz-Quelle (Rolle "grid") prüfen – wie beim normalen Speichern.
    if (sel.includes("quellen") && Array.isArray(obj.sections?.quellen)) {
      let candidate = obj.sections.quellen;
      if (mode === "merge") {
        const byId = new Map(getSources().map((x: any) => [x.id, x]));
        for (const x of candidate) byId.set(x.id, x);
        candidate = [...byId.values()];
      }
      const gridErr = validateGridCoreValues(candidate);
      if (gridErr) {
        return res.status(400).json({
          ok: false,
          error: `Import abgebrochen: ${gridErr}`,
        });
      }
    }

    const applied = applyImport(obj, sel, mode, (list) => setSources(list as any));
    // Falls EEBUS-Konfigurationen importiert wurden, die laufenden Module sofort
    // neu laden, damit die Änderungen ohne Neustart wirksam werden.
    if (applied.includes("eebus")) {
      try { loadEebusConfig(db.getSettingRaw("eebusConfig") ?? null); } catch { /* ignore */ }
      try { loadLppControlConfig(db.getSettingRaw("lppControlConfig") ?? null); } catch { /* ignore */ }
      try { loadLpcMonitorConfig(db.getSettingRaw("lpcMonitorConfig") ?? null); } catch { /* ignore */ }
    }
    db.addLog(db.LOG_LEVELS.info, "settings", `Import (${mode}): ${applied.join(", ") || "nichts"}`);
    res.json({ ok: true, applied });
  } catch (e: any) {
    res.status(400).json({ ok: false, error: e?.message ?? "Import fehlgeschlagen" });
  }
});

// --- Daten-Export/Import über Zeitspanne (Messdaten, getrennt von Einstellungen) ---
app.get("/api/data/export", (req, res) => {
  const von = String(req.query?.von ?? "").trim();
  const bis = String(req.query?.bis ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(von) || !/^\d{4}-\d{2}-\d{2}$/.test(bis)) {
    return res.status(400).json({ ok: false, error: "von/bis als YYYY-MM-DD erwartet" });
  }
  if (von > bis) return res.status(400).json({ ok: false, error: "Startdatum liegt nach Enddatum" });
  const data = buildDataExport(von, bis);
  db.addLog(db.LOG_LEVELS.info, "data", `Datenexport ${von}..${bis}: ${Object.values(data.counts).reduce((a, b) => a + b, 0)} Datensätze`);
  res.json({ hemsDataExport: true, ...data });
});

// Vorschau: nur die Datensatzzahlen je Tabelle für den Zeitraum (ohne die Daten
// selbst zu laden) – für die Anzeige "wie viele Daten enthalten sind", analog zum
// Einstellungs-Export.
app.get("/api/data/export/preview", (req, res) => {
  const von = String(req.query?.von ?? "").trim();
  const bis = String(req.query?.bis ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(von) || !/^\d{4}-\d{2}-\d{2}$/.test(bis)) {
    return res.status(400).json({ ok: false, error: "von/bis als YYYY-MM-DD erwartet" });
  }
  if (von > bis) return res.status(400).json({ ok: false, error: "Startdatum liegt nach Enddatum" });
  res.json({ ok: true, ...countDataExport(von, bis), labels: DATA_TABLE_LABELS });
});

app.post("/api/data/import/inspect", (req, res) => {
  try {
    const info = inspectDataImport(req.body?.data);
    res.json({ ok: true, ...info, labels: DATA_TABLE_LABELS });
  } catch (e: any) {
    res.status(400).json({ ok: false, error: e?.message ?? "Ungültige Datei" });
  }
});

app.post("/api/data/import", (req, res) => {
  try {
    const obj = req.body?.data;
    const mode = req.body?.mode === "overwrite" ? "overwrite" : "skip";
    const written = applyDataImport(obj, mode);
    const total = Object.values(written).reduce((a, b) => a + b, 0);
    db.addLog(db.LOG_LEVELS.info, "data", `Datenimport (${mode}): ${total} Datensätze geschrieben`);
    res.json({ ok: true, written, labels: DATA_TABLE_LABELS });
  } catch (e: any) {
    res.status(400).json({ ok: false, error: e?.message ?? "Import fehlgeschlagen" });
  }
});

// Kalender-Übersicht eines Jahres: je Tag mit Daten die Slot-Fülle.
app.get("/api/data/calendar", (req, res) => {
  const year = Number(req.query?.year);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    return res.status(400).json({ ok: false, error: "year (2000..2100) erwartet" });
  }
  res.json({ ok: true, year, days: dataCalendar(year) });
});

// Detail eines einzelnen Tages (für das Overlay).
app.get("/api/data/day", (req, res) => {
  const date = String(req.query?.date ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ ok: false, error: "date als YYYY-MM-DD erwartet" });
  }
  try {
    res.json({ ok: true, ...dayDetail(date), labels: DATA_TABLE_LABELS });
  } catch (e: any) {
    res.status(500).json({ ok: false, error: e?.message ?? String(e) });
  }
});

// Messdaten eines Tagesbereichs löschen.
app.post("/api/data/delete", (req, res) => {
  const von = String(req.body?.von ?? "").trim();
  const bis = String(req.body?.bis ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(von) || !/^\d{4}-\d{2}-\d{2}$/.test(bis)) {
    return res.status(400).json({ ok: false, error: "von/bis als YYYY-MM-DD erwartet" });
  }
  if (von > bis) return res.status(400).json({ ok: false, error: "Startdatum liegt nach Enddatum" });
  const deleted = deleteDataRange(von, bis);
  const total = Object.values(deleted).reduce((a, b) => a + b, 0);
  db.addLog(db.LOG_LEVELS.warn, "data", `Datenlöschung ${von}..${bis}: ${total} Datensätze entfernt`);
  res.json({ ok: true, deleted, labels: DATA_TABLE_LABELS });
});

// Datenbankschema (Tabellen + Spalten) für die SQL-Hilfestellung.
app.get("/api/data/sql/schema", (_req, res) => {
  try {
    res.json({ ok: true, schema: sqlSchema() });
  } catch (e: any) {
    res.status(500).json({ ok: false, error: e?.message ?? String(e) });
  }
});

// Direkte SQL-Ausführung (Abfragen und Eingriffe). Bewusst mächtig.
app.post("/api/data/sql", (req, res) => {
  const sql = String(req.body?.sql ?? "");
  // Eingriffe nur mit ausdrücklicher Bestätigung.
  if (sqlSchreibt(sql) && req.body?.bestaetigt !== true) {
    return res.status(409).json({ ok: false, bestaetigen: true, error: "Diese Anweisung verändert die Datenbank und muss bestätigt werden." });
  }
  try {
    const result = runSql(sql);
    if (result.kind === "changes") {
      db.addLog(db.LOG_LEVELS.warn, "sql", `SQL-Eingriff: ${result.changes} Zeile(n) betroffen | ${sql.slice(0, 200)}`);
    }
    res.json({ ok: true, ...result });
  } catch (e: any) {
    res.status(400).json({ ok: false, error: e?.message ?? String(e) });
  }
});

// --- Benachrichtigungen (ntfy) ---
app.get("/api/notify", (_req, res) => res.json(db.loadNotifySettings()));
app.post("/api/notify", (req, res) => {
  const s = req.body?.settings;
  if (!s || typeof s !== "object") {
    return res.status(400).json({ ok: false, error: "settings erwartet" });
  }
  db.saveNotifySettings(s);
  res.json({ ok: true, settings: db.loadNotifySettings() });
});
app.post("/api/notify/test", async (req, res) => {
  const channelId = typeof req.body?.channelId === "string" ? req.body.channelId : "";
  if (channelId) {
    const ch = db.loadNtfyChannels().find((c) => c.id === channelId);
    if (!ch) return res.status(400).json({ ok: false, error: "Kanal nicht gefunden" });
    if (!ch.topic.trim()) return res.status(400).json({ ok: false, error: "Kein Topic gesetzt" });
    const r = await sendNtfyTestChannel(ch);
    return r.ok ? res.json({ ok: true }) : res.status(400).json({ ok: false, error: r.error });
  }
  const r = await sendNtfyTest();
  if (r.ok) res.json({ ok: true });
  else res.status(400).json({ ok: false, error: r.error });
});

// Diagnose: setzt den Tageswechsel-Merker auf "gestern" zurück, sodass eine
// aktive Tageswechsel-Regel beim nächsten Auswertungszyklus (wenige Sekunden)
// garantiert auslöst. Damit lässt sich der tägliche Push testen, ohne bis
// Mitternacht zu warten.
app.post("/api/rules/trigger-daily-test", (_req, res) => {
  const d = new Date(Date.now() - 86_400_000);
  const gestern = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  db.setLastDailyTrigger(gestern);
  res.json({ ok: true, hinweis: "Merker auf gestern gesetzt; die Tageswechsel-Regel löst beim nächsten Zyklus aus." });
});

// --- Automatisierungsregeln ---
app.get("/api/rules", (_req, res) => {
  const rules = db.loadRules();
  const status = getConditionStatus();
  const actStatus = getActionStatus();
  // Regeln mit Live-Status (aktiv? Bedingungen grün/rot, Aktions-Zielzustände) anreichern.
  const enriched = rules.map((r) => ({
    ...r,
    active: getRuleActive(r.id),
    conditionStatus: status[r.id] ?? {},
    actionStatus: actStatus[r.id] ?? {},
  }));
  res.json(enriched);
});
// Liste der in Push-Nachrichten verwendbaren Platzhalter (für Info-Anzeige).
app.get("/api/push-variables", (_req, res) => {
  res.json({ variables: PUSH_VARIABLES });
});
app.post("/api/rules", (req, res) => {
  const rules = req.body?.rules;
  if (!Array.isArray(rules)) {
    return res.status(400).json({ ok: false, error: "rules-Array erwartet" });
  }
  db.saveRules(rules);
  res.json({ ok: true });
});
// Regelgruppen (Strukturierung der Automatisierungsregeln).
app.get("/api/rule-groups", (_req, res) => {
  res.json(db.loadRuleGroups());
});
app.post("/api/rule-groups", (req, res) => {
  const groups = req.body?.groups;
  if (!Array.isArray(groups)) {
    return res.status(400).json({ ok: false, error: "groups-Array erwartet" });
  }
  db.saveRuleGroups(groups);
  res.json({ ok: true });
});
// --- PV-Anlagendaten + Ertragsprognose ---
app.get("/api/pvanlagen", (_req, res) => {
  res.json(pvanlagen.loadPvAnlagen());
});
app.post("/api/pvanlagen", (req, res) => {
  const anlagen = req.body?.anlagen;
  if (!Array.isArray(anlagen)) {
    return res.status(400).json({ ok: false, error: "anlagen-Array erwartet" });
  }
  pvanlagen.savePvAnlagen(anlagen);
  res.json({ ok: true });
});
// Ertragsprognose (heute/morgen) für alle Anlagen. Ruft forecast.solar ab
// (kann je nach Anzahl Strings einige Sekunden dauern).
app.get("/api/pvanlagen/forecast", async (_req, res) => {
  try {
    const fc = await pvanlagen.getForecast();
    res.json({ ok: true, ...fc });
  } catch (e: any) {
    res.status(502).json({ ok: false, error: e?.message ?? String(e) });
  }
});
// Diagnose: rohe watts-Zeitstempel der ersten Anlage direkt von forecast.solar,
// plus wie der Server sie interpretiert (lokale Stunde). Zeigt, ob der Dienst in
// lokaler Zeit oder UTC liefert und ob die Zeitzone korrekt greift.
app.get("/api/pvanlagen/forecast/raw", async (_req, res) => {
  try {
    const roh = await pvanlagen.getForecastRaw();
    res.json({ ok: true, serverZeit: new Date().toString(), tzOffsetMin: new Date().getTimezoneOffset(), ...roh });
  } catch (e: any) {
    res.status(502).json({ ok: false, error: e?.message ?? String(e) });
  }
});
// Gespeicherte (persistierte) Prognose für einen Tag – ohne neuen Abruf. Dient
// dem Tagesverlauf-Chart und der PV-Anlagenseite, damit die zuletzt abgerufene
// Prognose einen Seitenwechsel/Neustart übersteht.
// Reale PV-Slot-Summen (über alle Anlagen mit Leistung) für einen Tag.
function realPvSlots(date: string): number[] {
  const { von, bis } = db.dayBounds(date);
  const slots = new Array(96).fill(0);
  for (const g of pvAnlagenMitLeistung()) {
    for (const r of db.getPvViertelstunden(g.id, von, bis)) {
      const [h, m] = r.ts.slice(11).split(":").map(Number);
      let idx = Math.round((h * 60 + m) / 15) - 1;
      if (idx < 0) idx = 95;
      if (idx >= 0 && idx < 96) slots[idx] += r.ertrag;
    }
  }
  return slots;
}
// Aktuellen Skalierungsfaktor für heute berechnen (real vs. Prognose).
function aktuelleSkalierung(): { faktor: number; prozent: number; vorhanden: boolean } {
  const today = isoToday();
  const gestern = new Date(Date.parse(today + "T12:00:00") - 86400000).toLocaleDateString("sv-SE");
  const now = new Date();
  const nowSlot = Math.floor((now.getHours() * 60 + now.getMinutes()) / 15);
  const s = pvanlagen.computePrognoseSkalierung(today, gestern, realPvSlots(today), realPvSlots(gestern), nowSlot);
  return { faktor: s.faktor, prozent: s.prozent, vorhanden: s.vorhanden };
}

// ---- Ladeplaner (Mobilität): Schnelllade-Optimierung per HiGHS ----
// Loest den MILP serverseitig (nicht mehr im Browser eingebettet) und haelt
// die Szenario-Einstellungen in der settings-Tabelle vor.
app.get("/api/ladeplaner/config", (_req, res) => {
  res.json({ ok: true, book: ladeplanerConfigLesen() });
});
app.post("/api/ladeplaner/config", (req, res) => {
  const book = req.body?.book;
  if (!book || typeof book !== "object") return res.status(400).json({ ok: false, error: "book fehlt" });
  try { ladeplanerConfigSpeichern(book); res.json({ ok: true }); }
  catch (e: any) { res.status(500).json({ ok: false, error: e?.message ?? String(e) }); }
});
app.post("/api/ladeplaner/solve", async (req, res) => {
  const st = req.body?.st;
  if (!st || typeof st !== "object") return res.status(400).json({ ok: false, error: "st fehlt" });
  try { const r = await loesePlan(st); res.json({ ok: true, r }); }
  catch (e: any) { res.status(500).json({ ok: false, error: e?.message ?? String(e) }); }
});

app.get("/api/version", (_req, res) => res.json({ version: APP_VERSION, demo: DEMO }));
app.get("/api/update", (_req, res) => res.json({ ok: true, ...updateStand(APP_VERSION) }));
app.post("/api/update/suchen", async (_req, res) => res.json({ ok: true, ...(await sucheUpdate(APP_VERSION)) }));
app.post("/api/update/gesehen", (req, res) => { if (req.body?.was === "ergebnis") ergebnisGesehen(); else blendeAus(); res.json({ ok: true, ...updateStand(APP_VERSION) }); });
app.post("/api/update/installieren", async (_req, res) => { try { await spieleNeuesteEin(APP_VERSION); res.json({ ok: true, ...updateStand(APP_VERSION) }); } catch (e: any) { res.status(409).json({ ok: false, error: e?.message ?? String(e) }); } });
app.post("/api/update/paket", async (req, res) => {
  // Eigene Kopfzeile: Fremde Webseiten können sie nicht mitschicken.
  if (req.headers["content-type"] !== "application/zip") return void res.status(415).json({ ok: false, error: "Erwartet wird eine ZIP-Datei." });
  try { await spieleEin({ art: "datei", strom: req, gross: Number(req.headers["content-length"]) || 0 }, APP_VERSION); res.json({ ok: true, ...updateStand(APP_VERSION) }); }
  catch (e: any) { if (!res.headersSent) res.status(409).set("Connection", "close").json({ ok: false, error: e?.message ?? String(e) }); }
});
app.post("/api/update/einstellung", (req, res) => { setzeUpdateSuche(req.body?.an !== false); res.json({ ok: true, ...updateStand(APP_VERSION) }); });

// Menüstruktur (vom Nutzer per Editor anpassbare Reihenfolge/Gruppierung). Es
// wird nur die Struktur (IDs + Gruppen) gespeichert; die Labels kommen weiterhin
// aus dem Frontend, damit Umbenennungen in Updates automatisch greifen. Liefert
// null, wenn der Nutzer nichts angepasst hat (Frontend nutzt dann den Default).
app.get("/api/menu", (_req, res) => {
  const raw = db.getSettingRaw("menuConfig");
  let config: unknown = null;
  if (raw) { try { config = JSON.parse(raw); } catch { config = null; } }
  res.json({ ok: true, config });
});
app.post("/api/menu", (req, res) => {
  const cfg = req.body?.config;
  // Grundvalidierung: Array aus Items mit id (string) und optionalen children.
  if (!Array.isArray(cfg)) {
    return res.status(400).json({ ok: false, error: "config muss ein Array sein" });
  }
  // Rekursive Säuberung: beliebige Tiefe, erhält id (string), optionales
  // Label (nur für benutzererstellte/umbenannte Gruppen) und Sichtbarkeit.
  // `children` kennzeichnet eine Gruppe. Tiefe wird begrenzt (Schutz).
  const cleanNodes = (arr: any[], tiefe: number): any[] => {
    if (tiefe > 12) return [];
    return arr
      .filter((n) => n && typeof n.id === "string")
      .map((n) => ({
        id: String(n.id),
        label: typeof n.label === "string" && n.label.trim() ? String(n.label).slice(0, 80) : undefined,
        hidden: n.hidden === true ? true : undefined,
        children: Array.isArray(n.children) ? cleanNodes(n.children, tiefe + 1) : undefined,
      }));
  };
  const clean = cleanNodes(cfg, 0);
  db.setSettingRaw("menuConfig", JSON.stringify(clean));
  res.json({ ok: true, config: clean });
});
// --- Benachrichtigungs-Kanäle (mehrere ntfy-Topics) + Auslöser-Routing ---
app.get("/api/notify/channels", (_req, res) => {
  res.json({ ok: true, channels: db.loadNtfyChannels() });
});
app.post("/api/notify/channels", (req, res) => {
  const arr = Array.isArray(req.body?.channels) ? req.body.channels : [];
  const clean = arr.filter((c: any) => c && typeof c.id === "string").map((c: any) => ({
    id: String(c.id), name: String(c.name ?? "").slice(0, 60),
    server: String(c.server ?? "").slice(0, 200), topic: String(c.topic ?? "").slice(0, 120),
    priority: Number(c.priority) || 3, enabled: c.enabled !== false,
  }));
  db.saveNtfyChannels(clean);
  res.json({ ok: true });
});
app.get("/api/notify/routing", (_req, res) => {
  res.json({ ok: true, routing: db.loadNotifyRouting() });
});
app.post("/api/notify/routing", (req, res) => {
  const r = (req.body?.routing && typeof req.body.routing === "object") ? req.body.routing : {};
  const clean: Record<string, string[]> = {};
  for (const k of Object.keys(r)) if (Array.isArray(r[k])) clean[k] = r[k].filter((x: any) => typeof x === "string");
  db.saveNotifyRouting(clean);
  res.json({ ok: true });
});
// Katalog aller Benachrichtigungs-Auslöser (zum Zuordnen auf Kanäle).
app.get("/api/notify/triggers", (_req, res) => {
  const gruppen: Array<{ kategorie: string; triggers: Array<{ id: string; label: string }> }> = [];
  // Automatisierungsregeln mit notify-Aktion.
  const regelTriggers = db.loadRules()
    .filter((r) => {
      const alle = [...(r.onActions ?? []), ...((r as any).offActions ?? [])];
      return alle.some((a: any) => a.type === "notify");
    })
    .map((r) => ({ id: `rule:${r.id}`, label: r.name || r.id }));
  if (regelTriggers.length) gruppen.push({ kategorie: "Automatisierungsregeln", triggers: regelTriggers });
  // Anomalie-Detektoren.
  const anomTriggers = Object.entries(DETEKTOR_NAMEN).map(([id, label]) => ({ id: `anomalie:${id}`, label: label as string }));
  gruppen.push({ kategorie: "Anomalien", triggers: anomTriggers });
  // Zustandsübergänge (fest).
  gruppen.push({ kategorie: "Netzsteuerung", triggers: [
    { id: "transition:eebus_lpc", label: "Bezug wird begrenzt (§ 14a)" },
    { id: "transition:eebus_lpp", label: "Einspeisung wird begrenzt (§ 9)" },
  ] });
  // Wärmepumpe.
  gruppen.push({ kategorie: "Wärmepumpe", triggers: [
    { id: "wp:fahrplan_morgen", label: "Automatischer Fahrplan für morgen übernommen" },
  ] });
  gruppen.push({ kategorie: "FLUX", triggers: [{ id: "system:update", label: "Neue Version verfügbar oder eingespielt" }] });
  // Zugangskontrolle: je Tag/PIN mit Push-Aktion ein Auslöser, damit sich die
  // Push-Nachrichten einzelnen Kanälen zuordnen lassen.
  const zugangTriggers = (db.loadAccessEntries() as any[])
    .filter((e) => Array.isArray(e.aktionen) && e.aktionen.some((a: any) => a?.type === "notify"))
    .map((e) => ({ id: `access:${e.id}`, label: e.name || (e.wert ? `${e.art === "pin" ? "PIN" : "Tag"} ${e.wert}` : e.id) }));
  if (zugangTriggers.length) gruppen.push({ kategorie: "Zugangskontrolle", triggers: zugangTriggers });
  res.json({ ok: true, gruppen });
});

// Auf-/Zuklapp-Zustand der Menügruppen (geräteübergreifend serverseitig gemerkt).
app.get("/api/menu/expanded", (_req, res) => {
  const raw = db.getSettingRaw("menuExpanded");
  let ids: string[] = [];
  if (raw) { try { const p = JSON.parse(raw); if (Array.isArray(p)) ids = p.filter((x) => typeof x === "string"); } catch { /* ignore */ } }
  res.json({ ok: true, expanded: ids, gesetzt: raw != null });
});
app.post("/api/menu/expanded", (req, res) => {
  const ids = Array.isArray(req.body?.expanded) ? req.body.expanded.filter((x: any) => typeof x === "string") : [];
  db.setSettingRaw("menuExpanded", JSON.stringify(ids));
  res.json({ ok: true });
});
app.delete("/api/menu", (_req, res) => {
  db.setSettingRaw("menuConfig", "");
  res.json({ ok: true });
});

// --- Reihenfolge sortierbarer Kachel-Bereiche (Drag&Drop) ---
// Gespeichert wird ein Objekt { [bereich]: string[] } mit der gewünschten
// Reihenfolge der Kachel-IDs je Bereich (z.B. "wpkpi", "wwkpi", "acspeicher",
// "sharing", "rules"). Unbekannte/fehlende IDs werden im Frontend robust
// ans Ende gehängt bzw. ausgefiltert, damit neue Kacheln nicht verloren gehen.
app.get("/api/tileorder", (_req, res) => {
  const raw = db.getSettingRaw("tileOrder");
  let order: Record<string, string[]> = {};
  if (raw) { try { const p = JSON.parse(raw); if (p && typeof p === "object") order = p; } catch { order = {}; } }
  res.json({ ok: true, order });
});
app.post("/api/tileorder", (req, res) => {
  const bereich = typeof req.body?.bereich === "string" ? req.body.bereich.trim() : "";
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((x: any) => typeof x === "string") : null;
  if (!bereich || !ids) {
    return res.status(400).json({ ok: false, error: "bereich (string) und ids (string[]) erwartet" });
  }
  const raw = db.getSettingRaw("tileOrder");
  let order: Record<string, string[]> = {};
  if (raw) { try { const p = JSON.parse(raw); if (p && typeof p === "object") order = p; } catch { order = {}; } }
  order[bereich] = ids;
  db.setSettingRaw("tileOrder", JSON.stringify(order));
  res.json({ ok: true, order });
});
app.delete("/api/tileorder", (req, res) => {
  const bereich = typeof req.query?.bereich === "string" ? req.query.bereich.trim() : "";
  const raw = db.getSettingRaw("tileOrder");
  let order: Record<string, string[]> = {};
  if (raw) { try { const p = JSON.parse(raw); if (p && typeof p === "object") order = p; } catch { order = {}; } }
  if (bereich) delete order[bereich]; else order = {};
  db.setSettingRaw("tileOrder", JSON.stringify(order));
  res.json({ ok: true, order });
});

// --- Kachel-Ordner (je Bereich). Getrennt von tileOrder gespeichert, damit die
// bestehende flache Sortierung unberührt und rückwärtskompatibel bleibt.
// Struktur: { bereich: [ { id, name, tiles: string[] }, ... ] }
app.get("/api/tilefolders", (_req, res) => {
  const raw = db.getSettingRaw("tileFolders");
  let folders: Record<string, unknown> = {};
  if (raw) { try { const p = JSON.parse(raw); if (p && typeof p === "object") folders = p; } catch { folders = {}; } }
  res.json({ ok: true, folders });
});
app.post("/api/tilefolders", (req, res) => {
  const bereich = typeof req.body?.bereich === "string" ? req.body.bereich.trim() : "";
  const folders = Array.isArray(req.body?.folders) ? req.body.folders : null;
  if (!bereich || !folders) return res.status(400).json({ ok: false, error: "bereich (string) und folders (array) erwartet" });
  // Validieren: jeder Ordner braucht id, name, tiles[]. Optionales parent (id des
  // übergeordneten Ordners) für verschachtelte Ordner wird mitgespeichert.
  const clean = folders
    .filter((f: any) => f && typeof f.id === "string" && typeof f.name === "string" && Array.isArray(f.tiles))
    .map((f: any) => ({ id: f.id, name: String(f.name).slice(0, 60), tiles: f.tiles.filter((t: any) => typeof t === "string"), parent: typeof f.parent === "string" ? f.parent : null }));
  const raw = db.getSettingRaw("tileFolders");
  let all: Record<string, unknown> = {};
  if (raw) { try { const p = JSON.parse(raw); if (p && typeof p === "object") all = p; } catch { all = {}; } }
  all[bereich] = clean;
  db.setSettingRaw("tileFolders", JSON.stringify(all));
  res.json({ ok: true, folders: all });
});

// --- Generisches Kachel-System der Übersicht ---
// Eine Kachel ist ein eigenständiges Objekt: { id, typ, ... }. typ bestimmt die
// Bedeutung: "rule" (Regel), "shelly" (schaltbare Quelle). Weitere Typen (hue,
// homematic, alarm, szene, info) folgen. Gespeichert unter overviewTiles.
// Migration: existieren noch keine Kacheln, werden aus den Regeln mit
// showOnOverview=true automatisch rule-Kacheln erzeugt (einmalig).
function ladeOverviewTiles(): any[] {
  const raw = db.getSettingRaw("overviewTiles");
  if (raw) { try { const p = JSON.parse(raw); if (Array.isArray(p)) return p; } catch { /* neu aufbauen */ } }
  // Migration aus showOnOverview-Regeln.
  const migr: any[] = [];
  try {
    for (const r of db.loadRules()) {
      if ((r as any).showOnOverview === true) migr.push({ id: `tile_rule_${r.id}`, typ: "rule", ruleId: r.id });
    }
  } catch { /* ignore */ }
  db.setSettingRaw("overviewTiles", JSON.stringify(migr));
  return migr;
}
app.get("/api/overviewtiles", (_req, res) => {
  res.json({ ok: true, tiles: ladeOverviewTiles() });
});
app.post("/api/overviewtiles", (req, res) => {
  const tiles = Array.isArray(req.body?.tiles) ? req.body.tiles : null;
  if (!tiles) return res.status(400).json({ ok: false, error: "tiles (array) erwartet" });
  // Validieren: jede Kachel braucht id + typ.
  const clean = tiles
    .filter((t: any) => t && typeof t.id === "string" && typeof t.typ === "string")
    .map((t: any) => {
      const base: any = { id: t.id, typ: t.typ };
      // sourceId GENERISCH durchreichen: jeder gerätebasierte Kacheltyp (shelly,
      // hue, hmGroup, alarm, klima, vallox, prusa, airSensor und künftige) nutzt
      // sie. So kann kein neuer Typ mehr "vergessen" werden und zu "Unbekannt"
      // führen. Typspezifische Zusatzfelder folgen darunter explizit.
      if (typeof t.sourceId === "string") base.sourceId = t.sourceId;
      if (t.typ === "rule" && typeof t.ruleId === "string") base.ruleId = t.ruleId;
      if (t.typ === "shelly" && t.channel != null) base.channel = Number(t.channel);
      if (t.typ === "hue" && typeof t.serviceId === "string") base.serviceId = t.serviceId;
      if (t.typ === "hmGroup" && typeof t.iseId === "string") base.iseId = t.iseId;
      if (t.typ === "scene") { base.actions = Array.isArray(t.actions) ? t.actions : []; }
      // Link-Kachel: interne Route ODER externe URL, plus Beschriftung/Icon.
      if (t.typ === "link") {
        if (typeof t.linkRoute === "string") base.linkRoute = t.linkRoute;
        if (typeof t.linkUrl === "string") base.linkUrl = t.linkUrl.slice(0, 500);
        if (typeof t.linkLabel === "string") base.linkLabel = t.linkLabel.slice(0, 80);
        if (typeof t.linkIcon === "string") base.linkIcon = t.linkIcon.slice(0, 8);
      }
      // Spritpreis-Kachel: gewählte Spritsorte erhalten.
      if (t.typ === "fuel" && (t.fuelSorte === "e5" || t.fuelSorte === "e10" || t.fuelSorte === "diesel")) base.fuelSorte = t.fuelSorte;
      if (typeof t.name === "string") base.name = t.name.slice(0, 60);
      return base;
    });
  db.setSettingRaw("overviewTiles", JSON.stringify(clean));
  res.json({ ok: true, tiles: clean });
});
app.get("/api/pvanlagen/standort", (_req, res) => {
  res.json({ ok: true, standort: pvanlagen.getPvStandort() });
});
// Löst die Wetter-Konfiguration auf: bevorzugt eine aktive Quelle der Rolle "weather"
// (Station-ID oder Koordinaten), sonst Fallback auf den PV-Standort. Ruft die
// Vorhersage ab und persistiert die Stundenwerte (neue Prognose überschreibt alte).
// Gemessene Außen-Ist-Werte (Luftsensor für Temperatur, Homematic/CCU für Feuchte),
// falls konfiguriert. Für HEUTE der aktuelle Momentanwert; für vergangene Tage liegt
// keine persistierte Sensor-Historie vor, daher null.
function getGemesseneTageswerte(tag: string): { temp: number | null; humidity: number | null } {
  const heute = isoToday();
  if (tag !== heute) return { temp: null, humidity: null };
  let temp: number | null = null, humidity: number | null = null;
  try {
    // Außentemperatur aus einem Luftsensor (airsensor), erster mit Temperaturwert.
    for (const a of getAllAirStates()) { if (typeof a.temperature === "number") { temp = a.temperature; break; } }
  } catch { /* ignore */ }
  try {
    // Außenfeuchte aus der CCU (Homematic): ein humidity-Gerät, dessen Name/Raum auf
    // "außen"/"outdoor" hindeutet.
    for (const dev of getAllHubSubDevices() as any[]) {
      if (dev.kind !== "humidity") continue;
      const name = `${dev.name ?? ""} ${dev.room ?? ""}`.toLowerCase();
      if (!/au(ss|ß)en|outdoor|garten|terrasse/.test(name)) continue;
      const w = typeof dev.wert === "number" ? dev.wert : null;
      if (w != null) { humidity = w; break; }
    }
  } catch { /* ignore */ }
  return { temp, humidity };
}

// Prüft, ob eine Wetter-Quelle (Rolle "weather") mit brauchbarer Konfiguration da ist.
function hatWetterQuelle(): boolean {
  const wq = getSources().find((s) => s.role === "weather" && s.enabled !== false);
  if (!wq) return false;
  return !!(wq.wetterStationId && wq.wetterStationId.trim()) || (Number.isFinite(wq.wetterLat) && Number.isFinite(wq.wetterLon));
}
// Der Wetterdienst liefert Zeiten in UTC, gespeichert wird die Ortszeit.
const lokaleStunde = (ts: unknown) => { const d = new Date(String(ts)), p = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:00`; };
async function holeWetterKonfiguriert(tage = 7, persistieren = true, nurWennQuelle = false, rueckblickTage = 1): Promise<any> {
  const wq = getSources().find((s) => s.role === "weather" && s.enabled !== false);
  let lat: number | undefined, lon: number | undefined, stationId: string | undefined, label: string | undefined;
  if (wq) {
    stationId = wq.wetterStationId && wq.wetterStationId.trim() ? wq.wetterStationId.trim() : undefined;
    lat = Number.isFinite(wq.wetterLat) ? wq.wetterLat : undefined;
    lon = Number.isFinite(wq.wetterLon) ? wq.wetterLon : undefined;
    label = wq.label;
  }
  const hatQuelle = stationId != null || (lat != null && lon != null);
  // nurWennQuelle (für den automatischen Scheduler): ohne echte Wetter-Quelle NICHT
  // auf den PV-Standort ausweichen, sondern gar nicht abrufen.
  if (nurWennQuelle && !hatQuelle) {
    return { ok: false, error: "Keine Wetter-Quelle konfiguriert", keineQuelle: true, stunden: [] };
  }
  if (stationId == null && (lat == null || lon == null)) {
    // Fallback: PV-Standort (nur für manuelle Abfragen/Abwärtskompatibilität).
    const standort = pvanlagen.getPvStandort();
    if (standort && Number.isFinite(standort.lat) && Number.isFinite(standort.lon)) {
      lat = standort.lat; lon = standort.lon; label = label ?? standort.label;
    }
  }
  if (stationId == null && (lat == null || lon == null)) {
    return { ok: false, error: "Keine Wetter-Quelle und kein Standort konfiguriert", stunden: [] };
  }
  const w = await holeWetter(lat ?? 0, lon ?? 0, tage, stationId, rueckblickTage);
  if (w.ok && persistieren && Array.isArray(w.stunden) && w.stunden.length > 0) {
    try {
      db.saveWetterStunden(w.stunden.map((s: any) => ({
        ts: lokaleStunde(s.ts),
        temperature: s.temperature ?? null, cloudCover: s.cloudCover ?? null, solar: s.solar ?? null,
        humidity: s.humidity ?? null, sunshineMin: s.sunshine ?? null,
      })));
    } catch { /* Persistierung optional */ }
  }
  return { ...w, standortLabel: label };
}

// Wettervorhersage (DWD via Bright Sky) für die konfigurierte Wetter-Quelle / den Standort.
app.get("/api/wetter", async (req, res) => {
  const tage = req.query?.tage != null ? Number(req.query.tage) : 7;
  res.json({ ...(await holeWetterKonfiguriert(tage)), hatWetterQuelle: hatWetterQuelle() });
});
// Persistierte Wetter-Stundenwerte eines Tages (für den Historisches-Wetter-Chart).
app.get("/api/wetter/tag", (req, res) => {
  const rx = /^\d{4}-\d{2}-\d{2}$/;
  const tag = typeof req.query.tag === "string" && rx.test(req.query.tag) ? req.query.tag : isoToday();
  const stunden = db.getWetterStunden(`${tag}T00:00`, `${tag}T23:59`);
  const kennzahlen = db.getWetterTagKennzahlen(tag);
  // Gemessene Ist-Werte (Luftsensor außen) falls konfiguriert.
  const mess = getGemesseneTageswerte(tag);
  res.json({ ok: true, tag, stunden, ...kennzahlen, gemessen: mess, hatWetterQuelle: hatWetterQuelle() });
});
app.post("/api/pvanlagen/standort", (req, res) => {
  const b = req.body ?? {};
  if (b.standort === null) { pvanlagen.setPvStandort(null); return res.json({ ok: true, standort: null }); }
  const lat = Number(b.lat), lon = Number(b.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return res.status(400).json({ ok: false, error: "Ungültige Koordinaten" });
  }
  const s = { lat, lon, label: typeof b.label === "string" ? b.label : "" };
  pvanlagen.setPvStandort(s);
  res.json({ ok: true, standort: s });
});
app.get("/api/pvanlagen/prognose", (req, res) => {
  const date = String(req.query.date ?? "").trim() || new Date().toLocaleDateString("sv-SE");
  const p = pvanlagen.loadStoredPrognose(date);
  // Skalierte Rest-kWh nur für heute und nur wenn die Einstellung aktiv ist und
  // ein Faktor vorliegt. Sonst = unskaliert.
  let remainingKwhSkaliert = p.remainingKwh;
  let skalierungProzent = 0;
  const istHeute = date === isoToday();
  const aktiv = pvanlagen.getPrognoseSkalierungAktiv();
  if (istHeute && aktiv) {
    const sk = aktuelleSkalierung();
    if (sk.vorhanden) { remainingKwhSkaliert = p.remainingKwh * sk.faktor; skalierungProzent = sk.prozent; }
  }
  res.json({ ok: true, date, ...p, remainingKwhSkaliert, skalierungAktiv: aktiv, skalierungProzent });
});
// Historie der Tagesprognosen (je Tag der letzte Abruf).
app.get("/api/pvanlagen/prognose/historie", (req, res) => {
  const limit = Math.min(365, Math.max(1, Number(req.query.limit) || 90));
  res.json({ ok: true, tage: pvanlagen.listStoredPrognosen(limit) });
});
// Prognose-Verlauf eines Tages fuer den Slider: Liste der Zeitpunkte, zu denen
// es eine (veraenderte) Prognose gab. Optional ein bestimmter Stand ("stand"),
// dann werden zusaetzlich die Gesamt-Slots dieses Standes geliefert. Ohne
// "stand" liefert es nur die Zeitpunkte (und den letzten Stand als Default).
app.get("/api/pvanlagen/prognose/verlauf", (req, res) => {
  const date = String(req.query.date ?? "").trim() || new Date().toLocaleDateString("sv-SE");
  const zeitpunkte = pvanlagen.listPrognoseZeitpunkte(date);
  const stand = String(req.query.stand ?? "").trim();
  if (stand) {
    const p = pvanlagen.loadStoredPrognoseStand(date, stand);
    return res.json({ ok: true, date, zeitpunkte, gewaehlt: stand, gesamtSlots: p.gesamtSlots, kwhTotal: p.kwhTotal, anlagen: p.anlagen });
  }
  res.json({ ok: true, date, zeitpunkte, slotMax: pvanlagen.maxSlotTagesverlauf(date) });
});
// Skalierungsfaktor "an reale Produktion anpassen" für heute.
app.get("/api/pvanlagen/prognose/skalierung", (_req, res) => {
  const today = isoToday();
  const gestern = new Date(Date.parse(today + "T12:00:00") - 86400000).toLocaleDateString("sv-SE");
  const now = new Date();
  const nowSlot = Math.floor((now.getHours() * 60 + now.getMinutes()) / 15);
  const s = pvanlagen.computePrognoseSkalierung(today, gestern, realPvSlots(today), realPvSlots(gestern), nowSlot);
  res.json({ ok: true, ...s, aktiv: pvanlagen.getPrognoseSkalierungAktiv() });
});
// Einstellung "Prognose an reale Produktion anpassen" lesen/schreiben.
app.get("/api/pvanlagen/prognose/skalierung/einstellung", (_req, res) => {
  res.json({ ok: true, aktiv: pvanlagen.getPrognoseSkalierungAktiv() });
});
app.post("/api/pvanlagen/prognose/skalierung/einstellung", (req, res) => {
  const aktiv = req.body?.aktiv;
  if (typeof aktiv !== "boolean") return res.status(400).json({ ok: false, error: "aktiv (boolean) erwartet" });
  pvanlagen.setPrognoseSkalierungAktiv(aktiv);
  res.json({ ok: true, aktiv });
});
app.get("/api/rules/log", (req, res) => {
  const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
  res.json(db.getRuleLog(limit));
});
// Manuelles Starten/Stoppen einer Regel (unabhängig von Bedingungen/scharf).
app.post("/api/rules/:id/trigger", async (req, res) => {
  const start = req.body?.start !== false; // Default: starten
  const ok = await manualTrigger(req.params.id, start);
  res.status(ok ? 200 : 404).json({ ok });
});

// --- Externer Aktions-Trigger (für Taster/Geräte wie ESP32, Shortcuts, Node-RED) ---
// Löst eine Automatisierungsregel per NAME aus (einfacher als die interne ID). Optional
// per Token geschützt: ist in den Einstellungen ein Trigger-Token gesetzt, muss es als
// ?token=… oder Header "X-FLUX-Token" mitgegeben werden. GET wird ebenfalls akzeptiert,
// damit ein simpler Tastendruck (ein HTTP-GET) genügt.
async function externerTrigger(req: any, res: any): Promise<void> {
  const token = db.getSettingRaw("externerTriggerToken") ?? "";
  if (token) {
    const mitgegeben = (typeof req.query?.token === "string" ? req.query.token : "") || req.headers?.["x-flux-token"] || "";
    if (mitgegeben !== token) { res.status(401).json({ ok: false, error: "Token fehlt oder falsch" }); return; }
  }
  const name = typeof req.query?.name === "string" ? req.query.name : (typeof req.body?.name === "string" ? req.body.name : "");
  const start = (req.query?.start ?? req.body?.start) !== "false" && (req.query?.start ?? req.body?.start) !== false;
  if (!name) { res.status(400).json({ ok: false, error: "Regel-Name fehlt (Parameter name)" }); return; }
  // Regel per Name finden (Groß-/Kleinschreibung egal, erste Übereinstimmung).
  const regel = db.loadRules().find((r: any) => (r.name ?? "").trim().toLowerCase() === name.trim().toLowerCase());
  if (!regel) { res.status(404).json({ ok: false, error: `Keine Regel mit Name "${name}"` }); return; }
  const ok = await manualTrigger(regel.id, start);
  db.addLog(db.LOG_LEVELS.info, "trigger", `Externer Trigger: Regel "${regel.name}" ${start ? "gestartet" : "gestoppt"}`);
  res.status(ok ? 200 : 500).json({ ok, regel: regel.name, start });
}
app.get("/api/trigger", externerTrigger);
app.post("/api/trigger", externerTrigger);
// Trigger-Token lesen/setzen (Absicherung des externen Triggers; leer = offen).
app.get("/api/trigger/token", (_req, res) => {
  res.json({ ok: true, token: db.getSettingRaw("externerTriggerToken") ?? "" });
});
app.post("/api/trigger/token", (req, res) => {
  const t = typeof req.body?.token === "string" ? req.body.token.trim() : "";
  db.setSettingRaw("externerTriggerToken", t);
  res.json({ ok: true, token: t });
});
// Gerade laufende (aktive) Regeln – für die Kacheln auf der Übersichtsseite.
// Enthält nur Regeln, die aktuell eingeschaltet sind, mit Startzeit.
app.get("/api/rules/running", (_req, res) => {
  const rules = db.loadRules();
  const running = rules
    .filter((r) => getRuleActive(r.id))
    .map((r) => ({
      id: r.id,
      name: r.name,
      showOnOverview: r.showOnOverview === true,
      startedAt: getRuleActiveSince(r.id),
    }));
  res.json(running);
});

// --- Zeitversionierte Kostenperioden ---
app.get("/api/perioden/stromtarif", (_req, res) => res.json(db.loadStromtarifPerioden()));
app.get("/api/perioden/modul1", (_req, res) => res.json(db.loadModul1Perioden()));
app.get("/api/perioden/modul3", (_req, res) => res.json(db.loadModul3Perioden()));
app.get("/api/perioden/wasser", (_req, res) => res.json(db.loadWasserPerioden()));
app.post("/api/perioden/stromtarif", (req, res) => {
  if (!Array.isArray(req.body?.perioden)) return res.status(400).json({ ok: false, error: "perioden-Array erwartet" });
  db.saveStromtarifPerioden(req.body.perioden); res.json({ ok: true });
});
app.post("/api/perioden/modul1", (req, res) => {
  if (!Array.isArray(req.body?.perioden)) return res.status(400).json({ ok: false, error: "perioden-Array erwartet" });
  db.saveModul1Perioden(req.body.perioden); res.json({ ok: true });
});
app.post("/api/perioden/modul3", (req, res) => {
  if (!Array.isArray(req.body?.perioden)) return res.status(400).json({ ok: false, error: "perioden-Array erwartet" });
  db.saveModul3Perioden(req.body.perioden); res.json({ ok: true });
});
app.post("/api/perioden/wasser", (req, res) => {
  if (!Array.isArray(req.body?.perioden)) return res.status(400).json({ ok: false, error: "perioden-Array erwartet" });
  db.saveWasserPerioden(req.body.perioden); res.json({ ok: true });
});

// Schaltbare Quellen (für die Aktions-Auswahl in der Regel-UI).
app.get("/api/switchable", (_req, res) => {
  const list = getSources()
    .filter((s) => s.switchable)
    .map((s) => ({ id: s.id, label: s.label, channels: s.switchChannels ?? 1 }));
  res.json(list);
});

// Liste der per Modbus TCP angebundenen AC-Speicher (für Automatisierungsregeln,
// die den Speicher direkt laden/entladen sollen).
app.get("/api/acspeicher/modbus-list", (_req, res) => {
  const list = getSources()
    .filter((s: any) => s.role === "acBattery" && s.connection === "modbus")
    .map((s) => ({ id: s.id, label: s.label }));
  res.json(list);
});
// Manuelles Testschalten eines Ausgangs.
app.post("/api/switch/test", async (req, res) => {
  const { sourceId, channel, on } = req.body ?? {};
  const src = getSources().find((s) => s.id === sourceId);
  if (!src) return res.status(400).json({ ok: false, error: "Quelle nicht gefunden" });
  if (!src.switchable) return res.status(400).json({ ok: false, error: "Quelle ist nicht als schaltbar markiert" });
  // Kanal automatisch aus dem JSON-Pfad ableiten, falls keiner übergeben wurde.
  const ch = channel != null && channel !== "" ? Number(channel) : resolveSwitchChannel(src);
  const ok = await switchSource(src, ch || 0, !!on);
  // Bei Fehlschlag: Schalt-Basis-URL zur Diagnose mitgeben (hilft, eine falsche
  // Abfrage-/Schalt-URL zu erkennen).
  if (!ok) {
    const basis = (src.switchUrl && src.switchUrl.trim()) || src.url || "(keine)";
    return res.json({ ok: false, error: `Schalten fehlgeschlagen. Schalt-Basis aus: ${basis}. Prüfe die Schalt-URL der Quelle.` });
  }
  res.json({ ok: true });
});

// --- Hue: Untergeräte-Liste + Schalten einer Leuchte ---
app.get("/api/hue/devices", (_req, res) => {
  // Alle Hue-Untergeräte über alle Bridge-Quellen (für Auswahl/Anzeige).
  res.json({ ok: true, devices: getAllHueSubDevices() });
});
app.post("/api/hue/switch", async (req, res) => {
  const { sourceId, serviceId, on, brightness, colorX, colorY } = req.body ?? {};
  const src = getSources().find((s) => s.id === sourceId && s.role === "hueBridge");
  if (!src) return res.status(400).json({ ok: false, error: "Hue-Bridge-Quelle nicht gefunden" });
  if (typeof serviceId !== "string") return res.status(400).json({ ok: false, error: "serviceId erwartet" });
  const r = await schalteHueLicht(src.hueBridgeHost ?? "", src.hueAppKey ?? "", serviceId, !!on,
    brightness != null && brightness !== "" ? Number(brightness) : undefined,
    colorX != null && colorX !== "" ? Number(colorX) : undefined,
    colorY != null && colorY !== "" ? Number(colorY) : undefined);
  res.json(r);
});


// --- MQTT-Broker: Status + Topics ---
app.get("/api/mqtt/status", (_req, res) => {
  res.json({ ok: true, ...getMqttStatus() });
});
app.get("/api/mqtt/topics", (_req, res) => {
  res.json({ ok: true, topics: getMqttTopics() });
});

// --- Zugangskontrolle: Protokoll + Reader-Status (Schritt 1) ---
app.get("/api/access/log", (req, res) => {
  const limit = req.query?.limit != null ? Number(req.query.limit) : 200;
  res.json({ ok: true, eintraege: db.getAccessLog(limit) });
});
app.get("/api/access/status", (_req, res) => {
  const reader = getAllReaderStatus().map((r) => {
    const src = getSources().find((s) => s.id === r.sourceId);
    // Broker-Verbindungszustand für die Diagnose: extern -> Status der
    // FLUX-Client-Verbindung zum externen Broker; lokal -> läuft der eingebaute Broker.
    let mqtt: { extern: boolean; verbunden: boolean; offlineSeitMs?: number | null; fehler?: string | null; brokerLaeuft?: boolean; clients?: number; clientListe?: Array<{ id: string; seitMs: number }> };
    if (src?.geraeteMqttExtern && src.geraeteMqttHost) {
      const bs = getExternalBrokerStatus(src.geraeteMqttHost, src.geraeteMqttPort ?? 1883);
      mqtt = { extern: true, verbunden: bs?.verbunden ?? false, offlineSeitMs: bs?.offlineSeitMs ?? null, fehler: bs?.letzterFehler ?? null };
    } else {
      // Lokaler Broker: "verbunden" heißt hier, dass mindestens ein Client (der
      // Reader) am eingebauten Broker hängt. Zusätzlich, ob der Broker überhaupt läuft.
      const clients = getMqttClientAnzahl();
      mqtt = { extern: false, verbunden: istBrokerAktiv() && clients > 0, brokerLaeuft: istBrokerAktiv(), clients, clientListe: getMqttClients() };
    }
    return { ...r, label: src?.label ?? r.sourceId, mqtt };
  });
  res.json({ ok: true, reader });
});
// Zugangs-Berechtigungen (Whitelist) lesen/speichern.
app.get("/api/access/entries", (_req, res) => {
  res.json({ ok: true, entries: db.loadAccessEntries() });
});
// Diagnose: rohe functionalChannels eines HCU-Geräts (Namenssuche) – zum Debuggen
// der Datenstruktur (z.B. wo windowState genau liegt). ?geraet=Namensteil
app.get("/api/ccu/raw", (req, res) => {
  const suche = String(req.query?.geraet ?? "").toLowerCase();
  // Sonderfall: ?alarm=1 zeigt den rohen SECURITY_AND_ALARM-Block des Home-Objekts
  // und alle SECURITY_ZONE-Gruppen – zur Diagnose der Alarm-Scharf-Erkennung.
  if (req.query?.alarm != null) {
    for (const s of getSources()) {
      if (s.role !== "ccuHub") continue;
      const snap = getHubSnapshot(s.id) as any;
      const state = snap?.rawState;
      if (!state) continue;
      const sec = state?.home?.functionalHomes?.SECURITY_AND_ALARM ?? null;
      const groups = state?.groups ?? {};
      const zonen = Object.keys(groups)
        .filter((gid) => String(groups[gid]?.type ?? "").toUpperCase() === "SECURITY_ZONE")
        .map((gid) => ({ id: gid, label: groups[gid]?.label, zoneType: groups[gid]?.zoneType, active: groups[gid]?.active }));
      return res.json({ ok: true, securityAndAlarm: sec, securityZones: zonen, abgeleitet: snap?.alarm ?? null });
    }
    return res.json({ ok: false, error: "Keine HCU-Quelle" });
  }
  // Sonderfall: ?gruppen=1 listet alle Gruppen mit Typ + Label + Mitgliederzahl.
  if (req.query?.gruppen != null) {
    for (const s of getSources()) {
      if (s.role !== "ccuHub") continue;
      const snap = getHubSnapshot(s.id) as any;
      const groups = snap?.rawState?.groups;
      if (!groups) continue;
      const liste = Object.keys(groups).map((gid) => ({
        id: gid, typ: groups[gid]?.type, label: groups[gid]?.label,
        metaGroupId: groups[gid]?.metaGroupId ?? null,
      }));
      return res.json({ ok: true, anzahl: liste.length, gruppen: liste });
    }
    return res.json({ ok: false, error: "Keine HCU-Quelle" });
  }
  // Sonderfall: ?alle=1 listet ALLE Geräte mit Label und modelType (zum Finden des
  // richtigen Gerätenamens, bevor man ?geraet= gezielt abfragt).
  if (req.query?.alle != null) {
    for (const s of getSources()) {
      if (s.role !== "ccuHub") continue;
      const snap = getHubSnapshot(s.id) as any;
      const state = snap?.rawState;
      if (!state?.devices) continue;
      const liste = Object.keys(state.devices).map((devId) => {
        const dev = state.devices[devId];
        const chTypen = Object.values(dev?.functionalChannels ?? {}).map((ch: any) => ch?.functionalChannelType).filter(Boolean);
        return { id: devId, label: dev?.label, modelType: dev?.modelType, type: dev?.type, kanaltypen: [...new Set(chTypen)] };
      });
      return res.json({ ok: true, anzahl: liste.length, geraete: liste });
    }
    return res.json({ ok: false, error: "Keine HCU-Quelle" });
  }
  for (const s of getSources()) {
    if (s.role !== "ccuHub") continue;
    const snap = getHubSnapshot(s.id) as any;
    const state = snap?.rawState;
    if (!state?.devices) continue;
    for (const devId of Object.keys(state.devices)) {
      const dev = state.devices[devId];
      const label = (dev?.label || "").toLowerCase();
      if (suche && label.includes(suche)) {
        return res.json({ ok: true, label: dev.label, functionalChannels: dev.functionalChannels });
      }
    }
  }
  res.json({ ok: false, error: "Gerät nicht gefunden (?geraet=<Namensteil> oder ?alle=1 für die Geräteliste)" });
});
app.post("/api/access/entries", (req, res) => {
  const entries = req.body?.entries;
  if (!Array.isArray(entries)) return res.status(400).json({ ok: false, error: "entries-Array erwartet" });
  // Normalisierung. Einträge mit noch leerem Wert werden BEHALTEN (gültiger
  // Bearbeitungszustand); bei der Auswertung greifen sie ohnehin nicht.
  const clean = entries.filter((e: any) => e && typeof e === "object").map((e: any) => ({
    id: typeof e.id === "string" ? e.id : String(Date.now() + Math.random()),
    art: e.art === "pin" ? "pin" : e.art === "kombi" ? "kombi" : "card",
    wert: typeof e.wert === "string" ? e.wert : "",
    // Nur "kombi": zusätzlich einzugebende PIN und Zeitfenster (Sekunden).
    pinWert: e.art === "kombi" && typeof e.pinWert === "string" ? e.pinWert : undefined,
    kombiTimeoutSek: e.art === "kombi" && Number.isFinite(Number(e.kombiTimeoutSek)) ? Math.min(60, Math.max(2, Math.round(Number(e.kombiTimeoutSek)))) : undefined,
    name: typeof e.name === "string" ? e.name.slice(0, 80) : "",
    aktiv: e.aktiv !== false,
    wochentage: Array.isArray(e.wochentage) ? e.wochentage.filter((n: any) => Number.isInteger(n) && n >= 0 && n <= 6) : undefined,
    vonUhr: typeof e.vonUhr === "string" ? e.vonUhr : undefined,
    bisUhr: typeof e.bisUhr === "string" ? e.bisUhr : undefined,
    ablauf: typeof e.ablauf === "string" ? e.ablauf : undefined,
    aktionen: Array.isArray(e.aktionen) ? e.aktionen : [],
    ausloeseRegeln: Array.isArray(e.ausloeseRegeln) ? e.ausloeseRegeln : undefined,
  }));
  db.saveAccessEntries(clean);
  res.json({ ok: true, entries: clean });
});
// Verfügbare (numerische/bool) Datenpunkt-Labels einer Quelle – für die Auswahl,
// welche persistiert werden sollen.
app.get("/api/source/datapoints", (req, res) => {
  const sourceId = typeof req.query?.sourceId === "string" ? req.query.sourceId : "";
  const st = getState();
  const src = st.sources?.find((s: any) => s.key === sourceId);
  // Aktuell eingehende Datenpunkte (aus dem Live-State).
  const aktuell = (src?.values ?? [])
    .filter((v: any) => typeof v.value === "number" || typeof v.value === "boolean")
    .filter((v: any) => (v.label ?? "").trim() !== "" && !(v.label === "Leistung" && v.unit === "W"))
    .map((v: any) => v.label as string);
  // Bereits jemals persistierte Datenpunkte (aus device_data) – so bleibt die
  // Auswahl vollständig, auch wenn das Gerät gerade weniger/andere Werte liefert
  // (z. B. ausgeschalteter Drucker) oder künftig neue Datenpunkte dazukommen.
  const gespeichert = db.getDeviceDataLabels(sourceId).filter((l) => l !== "_ElektrischW");
  // Obermenge, alphabetisch.
  const labels = [...new Set([...aktuell, ...gespeichert])].sort((a, b) => a.localeCompare(b));
  res.json({ ok: true, labels });
});

// --- Vallox-Lüftungsanlage: Zustände + Steuerung ---
app.get("/api/vallox/devices", (_req, res) => {
  const devices = getAllValloxStates().map((st) => {
    const src = getSources().find((s) => s.id === st.sourceId);
    return { ...st, label: src?.label ?? st.sourceId };
  });
  res.json({ ok: true, devices });
});
app.post("/api/vallox/set", async (req, res) => {
  const { sourceId, feld, wert } = req.body ?? {};
  const src = getSources().find((s) => s.id === sourceId && s.role === "vallox");
  if (!src) return res.status(400).json({ ok: false, error: "Vallox-Quelle nicht gefunden" });
  const cfg = { extern: src.geraeteMqttExtern, host: src.geraeteMqttHost, port: src.geraeteMqttPort, topic: src.geraeteMqttTopic ?? "vallox" };
  let r: { ok: boolean; error?: string };
  if (feld === "power") r = valloxSetPower(cfg, wert === true || wert === "on" || wert === "ON");
  else if (feld === "speed") r = valloxSetSpeed(cfg, Number(wert));
  else r = { ok: false, error: "Unbekanntes Feld" };
  res.json(r);
});

// --- Luftsensor: Zustände (für Kachel) ---
app.get("/api/air/devices", (_req, res) => {
  const devices = getAllAirStates().map((st) => {
    const src = getSources().find((s) => s.id === st.sourceId);
    return { ...st, label: src?.label ?? st.sourceId };
  });
  res.json({ ok: true, devices });
});

// --- Elektroauto (evcc): Live-Status + Steuerung ---
app.get("/api/evcc/devices", (_req, res) => {
  const devices = getAllEvccStates().map((st) => {
    const src = getSources().find((s) => s.id === st.sourceId);
    return { ...st, label: src?.label ?? st.sourceId };
  });
  res.json({ ok: true, devices });
});
app.post("/api/evcc/mode", async (req, res) => {
  const { sourceId, mode } = req.body ?? {};
  const src = getSources().find((s) => s.id === sourceId && s.role === "evcc");
  if (!src) return res.status(400).json({ ok: false, error: "evcc-Quelle nicht gefunden" });
  const r = await evccSetMode({ host: src.evccHost ?? "", loadpoint: src.evccLoadpoint }, String(mode));
  res.json(r);
});
app.post("/api/evcc/limitsoc", async (req, res) => {
  const { sourceId, soc } = req.body ?? {};
  const src = getSources().find((s) => s.id === sourceId && s.role === "evcc");
  if (!src) return res.status(400).json({ ok: false, error: "evcc-Quelle nicht gefunden" });
  const r = await evccSetLimitSoc({ host: src.evccHost ?? "", loadpoint: src.evccLoadpoint }, Number(soc));
  res.json(r);
});
app.post("/api/evcc/mincurrent", async (req, res) => {
  const { sourceId, ampere } = req.body ?? {};
  const src = getSources().find((s) => s.id === sourceId && s.role === "evcc");
  if (!src) return res.status(400).json({ ok: false, error: "evcc-Quelle nicht gefunden" });
  res.json(await evccSetMinCurrent({ host: src.evccHost ?? "", loadpoint: src.evccLoadpoint }, Number(ampere)));
});
app.post("/api/evcc/maxcurrent", async (req, res) => {
  const { sourceId, ampere } = req.body ?? {};
  const src = getSources().find((s) => s.id === sourceId && s.role === "evcc");
  if (!src) return res.status(400).json({ ok: false, error: "evcc-Quelle nicht gefunden" });
  res.json(await evccSetMaxCurrent({ host: src.evccHost ?? "", loadpoint: src.evccLoadpoint }, Number(ampere)));
});
app.post("/api/evcc/phases", async (req, res) => {
  const { sourceId, phasen } = req.body ?? {};
  const src = getSources().find((s) => s.id === sourceId && s.role === "evcc");
  if (!src) return res.status(400).json({ ok: false, error: "evcc-Quelle nicht gefunden" });
  res.json(await evccSetPhases({ host: src.evccHost ?? "", loadpoint: src.evccLoadpoint }, Number(phasen)));
});
// Diagnose: roher Loadpoint aus /api/state (um zu sehen, welche Felder die
// installierte evcc-Version tatsächlich liefert – z. B. alwaysCharge, phasesConfigured).
app.get("/api/evcc/raw", async (_req, res) => {
  const src = getSources().find((s) => s.role === "evcc" && s.enabled !== false);
  if (!src) return res.json({ ok: false, error: "Keine evcc-Quelle" });
  try {
    const base = (src.evccHost ?? "").includes("://") ? src.evccHost : `http://${src.evccHost}`;
    const r = await fetch(`${base!.replace(/\/+$/, "")}/api/state`);
    const j: any = await r.json();
    const lps = j?.loadpoints ?? j?.result?.loadpoints ?? [];
    const lp = lps[(src.evccLoadpoint ?? 1) - 1] ?? {};
    // Nur die für uns relevanten Felder zeigen (kompakt).
    const relevant: Record<string, unknown> = {};
    for (const k of ["mode", "alwaysCharge", "phasesConfigured", "phasesEnabled", "phasesActive", "minCurrent", "maxCurrent", "effectiveMinCurrent", "effectiveMaxCurrent", "chargerPhases1p3p"]) {
      relevant[k] = lp[k];
    }
    res.json({ ok: true, relevant, alleFelder: Object.keys(lp) });
  } catch (e: any) { res.json({ ok: false, error: e?.message ?? "Abruf fehlgeschlagen" }); }
});
app.post("/api/evcc/alwayscharge", async (req, res) => {
  const { sourceId, wert } = req.body ?? {};
  const src = getSources().find((s) => s.id === sourceId && s.role === "evcc");
  if (!src) return res.status(400).json({ ok: false, error: "evcc-Quelle nicht gefunden" });
  res.json(await evccSetAlwaysCharge({ host: src.evccHost ?? "", loadpoint: src.evccLoadpoint }, String(wert)));
});
// Ladehistorie (alle Ladevorgänge) einer evcc-Quelle.
app.get("/api/evcc/sessions", async (req, res) => {
  const sourceId = typeof req.query?.sourceId === "string" ? req.query.sourceId : "";
  const src = getSources().find((s) => (sourceId ? s.id === sourceId : s.role === "evcc") && s.role === "evcc");
  if (!src) return res.json({ ok: false, error: "Keine evcc-Quelle", sessions: [] });
  const r = await readEvccSessions({ host: src.evccHost ?? "", loadpoint: src.evccLoadpoint });
  res.json(r);
});

// --- Smart Meter Gateway (HAN-Schnittstelle, BSI TR-03109-1) ---
// Liefert den zuletzt gepollten Zustand aller SMGW-Quellen (für die SMGW-Seite)
// sowie den TAF-Referenzkatalog.
app.get("/api/smgw", (_req, res) => {
  const sources = getSources().filter((s) => s.role === "smgw");
  const quellen = sources.map((s) => {
    const st = getSmgwState(s.id);
    return {
      sourceId: s.id, label: s.label, enabled: s.enabled !== false,
      host: s.smgwHost ?? "", variant: s.smgwVariant ?? "ppc",
      state: st ?? null,
    };
  });
  res.json({ ok: true, quellen, tafKatalog: TAF_KATALOG });
});

// Verbindungstest/Sofortabruf einer SMGW-Quelle (für die Konfiguration und den
// „Jetzt abrufen"-Knopf). Liest live über die HAN-Schnittstelle und liefert den
// vollständigen Zustand zurück.
app.post("/api/smgw/test", async (req, res) => {
  const sourceId = typeof req.body?.sourceId === "string" ? req.body.sourceId : "";
  const src = getSources().find((s) => s.id === sourceId && s.role === "smgw");
  if (!src) return res.json({ ok: false, error: "Keine SMGW-Quelle gefunden" });
  try {
    const st = await readSmgwState({
      host: src.smgwHost ?? "", port: src.smgwPort, user: src.smgwUser ?? "", password: src.smgwPassword ?? "",
      variant: src.smgwVariant ?? "ppc", path: src.smgwPath, rejectUnauthorized: src.smgwRejectUnauthorized ?? false,
      timeoutMs: src.timeoutMs ?? 12000,
    });
    setSmgwState(src.id, st);
    res.json({ ok: true, state: st });
  } catch (e: any) {
    const msg = e?.message ?? "Abruf fehlgeschlagen";
    // Fehlerzustand hinterlegen, damit die SMGW-Seite den Grund anzeigt.
    setSmgwState(src.id, { ok: false, error: msg, at: Date.now(), variant: src.smgwVariant ?? "ppc", meters: [], tafs: [], profiles: [], logEntries: [] });
    res.json({ ok: false, error: msg });
  }
});

// --- Fahrzeugdaten (Pleos / Hyundai-Kia-Genesis) ---
app.get("/api/vehicle/devices", (_req, res) => {
  const devices = getSources()
    .filter((q) => q.role === "pleosVehicle" && q.enabled !== false)
    .map((q) => {
      const s = getPleosState(q.id);
      // Tage bis Ablauf des API-Keys (für rechtzeitige Erinnerung).
      let tokenTageRest: number | null = null;
      if (q.pleosValidUntil) {
        const d = new Date(q.pleosValidUntil);
        if (!isNaN(d.getTime())) tokenTageRest = Math.round((d.getTime() - Date.now()) / 86400000);
      }
      return {
        sourceId: q.id, label: q.label ?? "Fahrzeug", brand: q.pleosBrand,
        persistPos: q.pleosPersistPos === true, validUntil: q.pleosValidUntil ?? null, tokenTageRest,
        ok: s?.ok ?? false, error: s?.error, ts: s?.ts,
        lat: s?.lat ?? null, lon: s?.lon ?? null, soc: s?.soc ?? null, rangeKm: s?.rangeKm ?? null,
        odometerKm: s?.odometerKm ?? null, charging: s?.charging ?? null, pluggedIn: s?.pluggedIn ?? null, limitSoc: s?.limitSoc ?? null,
      };
    });
  res.json({ ok: true, devices });
});
// Diagnose: rohe Pleos-Teilantworten (um die echten Feldnamen zu sehen, falls
// Werte leer bleiben). Zeigt die zuletzt abgerufenen Rohdaten je Quelle.
app.get("/api/vehicle/raw", (req, res) => {
  const sourceId = typeof req.query?.sourceId === "string" ? req.query.sourceId : "";
  const s = getPleosState(sourceId);
  res.json({ ok: true, raw: (s as any)?.raw ?? null, stand: s?.ts ?? null });
});
app.get("/api/vehicle/track", (req, res) => {
  const sourceId = typeof req.query?.sourceId === "string" ? req.query.sourceId : "";
  const pad = (n: number) => String(n).padStart(2, "0");
  // Enddatum (bis, YYYY-MM-DD) + Spanne in Tagen; Zeitraum [bis-(tage-1) .. bis].
  const bisTag = typeof req.query?.bis === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.bis)
    ? req.query.bis : `${new Date().getFullYear()}-${pad(new Date().getMonth() + 1)}-${pad(new Date().getDate())}`;
  const tage = Math.max(1, Math.min(31, Number(req.query?.tage) || 1));
  const bisD = new Date(`${bisTag}T12:00:00`);
  const vonD = new Date(bisD.getTime() - (tage - 1) * 24 * 3600 * 1000);
  const von = `${vonD.getFullYear()}-${pad(vonD.getMonth() + 1)}-${pad(vonD.getDate())}T00:00:00`;
  const bis = `${bisTag}T23:59:59`;
  res.json({ ok: true, track: db.getVehiclePos(sourceId, von, bis) });
});

// --- HeishaMon-Datenpunkt-Katalog (für die Wärmepumpen-Auswahl) ---
app.get("/api/heishamon/catalog", (_req, res) => {
  res.json({ ok: true, catalog: HEISHA_CATALOG, defaults: HEISHA_DEFAULT_NAMES });
});

// --- HeishaMon-Schreibsteuerung (Etappe 1: Schreib-Grundlage) ---
// Liefert den Befehlskatalog (für UI) + ob die Steuerung für die WP-Quelle aktiv ist.
app.get("/api/heishamon/control", (_req, res) => {
  const wp = getSources().find((s) => s.deviceType === "heatpump" && (s.wpAnbindung === "heishamon" || s.wpAnbindung === "heishamon-mqtt"));
  res.json({
    ok: true,
    commands: HEISHA_COMMANDS,
    controlEnabled: wp?.heishaControlEnabled === true,
    serie: wp?.heishaSerie ?? "J",
    zonen: wp?.heishaZonen ?? 1,
    hatQuelle: !!wp,
    externerUebergang: wp?.heishaExternerUebergang === true,
    // Erreichbarkeit: wann wurden zuletzt Daten gelesen? (für Warnung bei Ausfall)
    erreichbar: wp ? (getLastRead(wp.id) != null) : false,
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
      const v = (name: string) => getHeishaRawValue(wp.id, name);
      return {
        targetHigh: v("Z1_Heat_Curve_Target_High_Temp"),
        targetLow: v("Z1_Heat_Curve_Target_Low_Temp"),
        outsideHigh: v("Z1_Heat_Curve_Outside_High_Temp"),
        outsideLow: v("Z1_Heat_Curve_Outside_Low_Temp"),
        aussenJetzt: v("Outside_Temp"),
        vorlaufZiel: v("Main_Target_Temp"),
        heatingMode: v("Heating_Mode"),       // 0=Kurve, 1=Direkt
        sensorModus: v("Z1_Sensor_Settings"), // 0=Wasser, 1/2=Thermostat, 3=Thermistor
      };
    })(),
  });
});

// --- Live-Momentaufnahme der WP-Werte für die Energiefluss-Visualisierung ---
// Liefert eine kompakte Momentaufnahme aller für die animierte Darstellung
// benötigten HeishaMon-Werte (aus der rohen, im Speicher gehaltenen Antwort).
app.get("/api/waermepumpe/flow", (_req, res) => {
  const wp = getSources().find((s) => s.deviceType === "heatpump" && (s.wpAnbindung === "heishamon" || s.wpAnbindung === "heishamon-mqtt"));
  if (!wp) return res.json({ ok: true, hatQuelle: false });
  const v = (name: string) => getHeishaRawValue(wp.id, name);
  const vorlauf = v("Main_Outlet_Temp"), ruecklauf = v("Main_Inlet_Temp");
  // „Extra"-Block ist präziser, falls vorhanden; sonst Standardwert.
  const heizThermW = v("Heat_Power_Production_Extra") ?? v("Heat_Power_Production");
  const heizElektrW = v("Heat_Power_Consumption_Extra") ?? v("Heat_Power_Consumption");
  const wwThermW = v("DHW_Power_Production_Extra") ?? v("DHW_Power_Production");
  const wwElektrW = v("DHW_Power_Consumption_Extra") ?? v("DHW_Power_Consumption");
  // Elektrische Aufnahme: Die HeishaMon-Werte sind nur grobe Schätzungen der WP
  // (200-W-Raster). Ist der Quelle ein externes Messgerät zugeordnet
  // (powerSourceId, z. B. Shelly), gilt dessen Messwert für die Gesamtaufnahme.
  // Fehlt er oder ist er veraltet, bleibt der HeishaMon-Schätzwert als Rückfall.
  let elektrischW: number | null = null, elektrischQuelle: string | null = null;
  if (wp.powerSourceId && !isStale(wp.powerSourceId)) {
    const p = getLastRead(wp.powerSourceId)?.values.power;
    if (typeof p === "number" && Number.isFinite(p)) {
      elektrischW = Math.max(0, Math.round(p));
      elektrischQuelle = getSources().find((s) => s.id === wp.powerSourceId)?.label ?? wp.powerSourceId;
    }
  }

  // Repräsentative Raumtemperatur = Mittel über alle Innentemperatur-Sensoren
  // (Homematic IP). Außensensoren werden über Name/Raum ausgeschlossen.
  let raumMittel: number | null = null, raumAnzahl = 0;
  try {
    const werte: number[] = [];
    for (const dev of getAllHubSubDevices() as any[]) {
      if (dev.kind !== "temperature") continue;
      const name = `${dev.name ?? ""} ${dev.room ?? ""}`.toLowerCase();
      if (/au(ss|ß)en|outdoor|garten|terrasse|balkon|wetter/.test(name)) continue;
      const w = typeof dev.wert === "number" ? dev.wert : null;
      if (w != null && w > 0 && w < 45) werte.push(w);
    }
    raumAnzahl = werte.length;
    if (werte.length) raumMittel = Math.round((werte.reduce((a, b) => a + b, 0) / werte.length) * 10) / 10;
  } catch { /* Homematic optional */ }

  const aussen = v("Outside_Temp");

  // Heizkreispumpen-Leistung aus dem Volumenstrom und der in der Quellenkonfig
  // hinterlegten Kennlinie (sonst Default-Kennlinie). Dieser Verbrauch ist Teil
  // der gemessenen elektrischen Aufnahme der WP (kein zusätzlicher Verbraucher).
  const durchflussV = v("Pump_Flow");
  const pumpeW = Math.round(pumpeLeistungW(durchflussV ?? 0, (wp as any).wpPumpeKennlinie));

  // Kühlbetrieb aus Operating_Mode_State (1=Cool, 5=Cool+DHW, 7=Auto(Cool), 8=Auto(Cool)+DHW).
  const modusRaw = v("Operating_Mode_State");
  const kuehlen = modusRaw != null && [1, 5, 7, 8].includes(Math.round(modusRaw));

  // --- Abgeleitete Gebäude-Größen ---------------------------------------------
  // Wärmeverluste: Aus der Regression der Tages-Heizwärme über die
  // Außentemperatur (Q[kWh/Tag] ≈ a·T + b). Im zeitlichen Mittel deckt die WP
  // gerade die Transmissions-/Lüftungsverluste → Verlustleistung = Q/24 h.
  // UA = -a/24·1000 [W/K], Heizgrenze = -b/a. Das ist die belastbarste der drei
  // Größen (direkt aus Messdaten). Solarerträge und thermische Speichermenge
  // sind Schätzungen (siehe unten) und entsprechend gekennzeichnet.
  let verlustW: number | null = null, uaWperK: number | null = null, heizgrenze: number | null = null;
  let regA: number | null = null, regB: number | null = null;
  try {
    const wr = schaetzeWaermeRegression();
    if (wr) {
      regA = Math.round(wr.a * 1000) / 1000;                   // kWh/(Tag·K)
      regB = Math.round(wr.b * 100) / 100;                     // kWh/Tag
      if (aussen != null) {
        const qTag = Math.max(0, wr.a * aussen + wr.b);        // kWh/Tag bei aktueller Außentemp
        verlustW = Math.round((qTag / 24) * 1000);             // W
        if (wr.a < 0) { uaWperK = Math.round((-wr.a / 24) * 1000); heizgrenze = Math.round((-wr.b / wr.a) * 10) / 10; }
      }
    }
  } catch { /* Regression optional */ }

  // Thermische Speichermenge (Schätzung): C = UA·τ. Die Zeitkonstante τ wird,
  // wenn möglich, aus realen Abkühlkurven (WP-Pausen ohne Solar) bestimmt, sonst
  // mit 48 h (Massivbau) angenommen. Gespeicherte Wärme über Außenniveau = C·ΔT.
  const ab = getAbkuehlung();
  const TAU_H = ab.tauH ?? 48;
  const tauQuelle = ab.tauH != null ? "gemessen" : "Annahme";
  let speicherKwh: number | null = null, cWhK: number | null = null;
  if (uaWperK != null && raumMittel != null && aussen != null) {
    cWhK = Math.round(uaWperK * TAU_H);                        // Wh/K
    speicherKwh = Math.round((cWhK * Math.max(0, raumMittel - aussen)) / 100) / 10; // kWh über Außenniveau
  }

  // Solare Wärmeerträge (Schätzung): aktuelle Globalstrahlung × effektive solare
  // Apertur (Fensterfläche·g-Wert·Verschattung ≈ 5 m² für dieses Haus).
  const SOLAR_APERTUR_M2 = 5;
  let solarWm2: number | null = null, solarW: number | null = null;
  try {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const tag = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const rows = db.getWetterStunden(`${tag}T00:00`, `${tag}T${pad(now.getHours())}:59`) as any[];
    for (let i = rows.length - 1; i >= 0; i--) { if (rows[i]?.solar != null) { solarWm2 = rows[i].solar; break; } }
    if (solarWm2 != null) solarW = Math.round(solarWm2 * SOLAR_APERTUR_M2);
  } catch { /* Wetter optional */ }

  // WW-Speicher-Details, die HeishaMon NICHT liefert, aber über Shelly erfasst
  // werden – dieselben Quellen wie auf der Warmwasser-Seite:
  //  - obere/untere Speichertemperatur: getLatestWarmwasser() (tankUp/tankDown)
  //  - Heizstab-Leistung: Quelle(n) mit deviceType "heater" (Shelly), powerOf()
  //  - Solarthermie-Pumpenleistung: Quelle "solarthermie" (Shelly PM), powerOf()
  let wwObenC: number | null = null, wwUntenC: number | null = null;
  let heizstabW: number | null = null, heizstabAn = false;
  let solarThermPumpeW: number | null = null, solarThermPumpeAn = false;
  const solarKollektorC: number | null = null; // kein separater Kollektorfühler angebunden
  try {
    const ww = db.getLatestWarmwasser();
    wwObenC = ww?.tankUp ?? null;      // oberer Speicherfühler
    wwUntenC = ww?.tankDown ?? null;   // unterer Speicherfühler
  } catch { /* optional */ }
  // Thermisch gespeicherte Energie im Warmwasserspeicher – dieselbe Berechnung
  // wie auf der Warmwasser-Seite (Formel über die beiden Speicherfühler).
  let wwSpeicherKwh: number | null = null;
  try { wwSpeicherKwh = aktuelleSpeicherWaerme().kwh; } catch { /* optional */ }
  try {
    let hs = 0, hsAny = false, sp = 0, spAny = false;
    for (const s of getSources()) {
      if (s.deviceType === "heater") { hs += powerOf(s.id); hsAny = true; }
      if (/solarthermie|solar.?thermie/i.test(s.id) || /solarthermie/i.test(s.label ?? "")) { sp += powerOf(s.id); spAny = true; }
    }
    if (hsAny) { heizstabW = Math.round(hs); heizstabAn = hs > 20; }       // >20 W: echt an (über Standby)
    if (spAny) { solarThermPumpeW = Math.round(sp); solarThermPumpeAn = sp > 6; } // >6 W: Pumpe läuft
  } catch { /* optional */ }

  res.json({
    ok: true,
    hatQuelle: true,
    erreichbar: getLastRead(wp.id) != null,
    serie: wp.heishaSerie ?? "J",
    werte: {
      aussen,
      vorlauf, ruecklauf,
      vorlaufZiel: v("Main_Target_Temp"),
      spreizung: (vorlauf != null && ruecklauf != null) ? Math.round((vorlauf - ruecklauf) * 10) / 10 : null,
      durchfluss: v("Pump_Flow"),
      kompressorHz: v("Compressor_Freq"),
      kompressorStrom: v("Compressor_Current"),
      luefterRpm: v("Fan1_Motor_Speed"),
      luefter2Rpm: v("Fan2_Motor_Speed"),
      verdampferAus: v("Eva_Outlet_Temp"),
      heissgas: v("Discharge_Temp"),
      hexAustritt: v("Main_Hex_Outlet_Temp"),       // Flüssigkeitsleitung nach WT
      aussenrohr: v("Outside_Pipe_Temp"),
      innenrohr: v("Inside_Pipe_Temp"),
      bypass: v("Bypass_Outlet_Temp"),
      economizer: v("Economizer_Outlet_Temp"),
      defrostTemp: v("Defrost_Temp"),
      ipm: v("Ipm_Temp"),
      hochdruck: v("High_Pressure"),
      niederdruck: v("Low_Pressure"),
      heizThermW, heizElektrW, wwThermW, wwElektrW, elektrischW, elektrischQuelle,
      wwIst: v("DHW_Temp"), wwZiel: v("DHW_Target_Temp"),
      raum: raumMittel, raumAnzahl,
      pumpeDuty: v("Pump_Duty"),
      wasserdruck: v("Water_Pressure"),
      dreiWege: v("ThreeWay_Valve_State"),           // 0=Heizen/Raum, >0=Warmwasser
      kompressorAn: (v("Compressor_Freq") ?? 0) > 0,
      abtauen: (v("Defrosting_State") ?? 0) > 0,
      wpAn: (v("Heatpump_State") ?? 0) > 0,
      modus: v("Operating_Mode_State"),
      kuehlen,
      pumpeW,
      // Abgeleitete Gebäude-Größen (verlustW: aus Regression; speicherKwh & solarW: Schätzung)
      verlustW, uaWperK, heizgrenze, regA, regB,
      speicherKwh, speicherCwhK: cWhK,
      zeitkonstanteH: Math.round(TAU_H * 10) / 10, tauQuelle,
      abkuehlSegmente: ab.segmente, abkuehlStunden: ab.stundenGesamt, abkuehlR2: ab.r2,
      abkuehlSpanne: ab.spanne, abkuehlTage: ab.tageBasis, abkuehlHinweis: ab.hinweis ?? null,
      solarW, solarWm2,
      // WW-Speicher (oben/unten-Fühler, Heizstab, Solarthermie) – Shelly, s.o.
      wwObenC, wwUntenC, wwSpeicherKwh, heizstabW, heizstabAn, solarKollektorC, solarThermPumpeW, solarThermPumpeAn,
    },
  });
});

// Details zur Abkühlkurven-Auswertung (thermische Zeitkonstante τ des Gebäudes).
// ?force=1 erzwingt eine Neuberechnung aus den persistierten Daten.
app.get("/api/waermepumpe/abkuehlung", (req, res) => {
  res.json({ ok: true, ...getAbkuehlung(req.query.force === "1") });
});

// Sendet einen oder mehrere SET-Befehle an HeishaMon (nur wenn freigeschaltet).
// Body: { befehle: [{ set, value }, ...] }. Protokolliert jeden Schreibvorgang.
app.post("/api/heishamon/control", async (req, res) => {
  const wp = getSources().find((s) => s.deviceType === "heatpump" && (s.wpAnbindung === "heishamon" || s.wpAnbindung === "heishamon-mqtt"));
  if (!wp) return res.status(404).json({ ok: false, error: "Keine HeishaMon-Wärmepumpe konfiguriert" });
  const befehle = Array.isArray(req.body?.befehle) ? req.body.befehle : [];
  if (befehle.length === 0) return res.status(400).json({ ok: false, error: "Keine Befehle angegeben" });
  const r = await sendHeishaCommands(wp.url ?? "", wp.heishaControlEnabled === true, befehle);
  // Schreibprotokoll: jeden Befehl mit Ergebnis festhalten.
  for (const erg of r.results) {
    db.addHeishaLog(wp.id, erg.set, erg.value, erg.ok, erg.error ?? null);
  }
  res.json(r);
});
// Schreibprotokoll der letzten Steuerbefehle.
app.get("/api/heishamon/control/log", (req, res) => {
  const limit = Math.max(1, Math.min(500, Number(req.query?.limit) || 100));
  res.json({ ok: true, log: db.getHeishaLog(limit) });
});

// --- Wärmepumpen-Einstellungsprofile (Sichern/Wiederherstellen) ---
// Liste aller gespeicherten Profile.
app.get("/api/heishamon/profiles", (_req, res) => {
  res.json({ ok: true, profiles: db.getWpProfiles() });
});
// Aktuellen Einstellungssatz der WP als Profil sichern. Liest die Ist-Werte aus dem
// letzten HeishaMon-Snapshot über die TOP->SET-Zuordnung.
app.post("/api/heishamon/profiles", (req, res) => {
  const name = typeof req.body?.name === "string" && req.body.name.trim() ? req.body.name.trim().slice(0, 80) : null;
  if (!name) return res.status(400).json({ ok: false, error: "Kein Name angegeben" });
  const wp = getSources().find((s) => s.deviceType === "heatpump" && (s.wpAnbindung === "heishamon" || s.wpAnbindung === "heishamon-mqtt"));
  if (!wp) return res.status(404).json({ ok: false, error: "Keine HeishaMon-Wärmepumpe konfiguriert" });
  const read = getLastRead(wp.id);
  if (!read) return res.status(503).json({ ok: false, error: "Noch keine Wärmepumpen-Daten gelesen" });
  // readName -> Label (aus dem Katalog) -> aktueller Wert aus display.
  const labelByName = new Map(HEISHA_CATALOG.map((c) => [c.name, c.label]));
  const valueByLabel = new Map(read.display.map((d: any) => [d.label, d.value]));
  const settings: Record<string, number> = {};
  for (const m of HEISHA_PROFILE_MAP) {
    const label = labelByName.get(m.readName);
    const v = label != null ? valueByLabel.get(label) : undefined;
    if (typeof v === "number") settings[m.set] = m.transform ? m.transform(v) : v;
  }
  // Heizkurve Zone 1 Heizen als SetCurves-JSON mitsichern, wenn alle vier Werte da sind.
  const cv = (name2: string) => { const l = labelByName.get(name2); return l != null ? valueByLabel.get(l) : undefined; };
  const th = cv(HEISHA_CURVE_READ.z1HeatTargetHigh), tl = cv(HEISHA_CURVE_READ.z1HeatTargetLow);
  const oh = cv(HEISHA_CURVE_READ.z1HeatOutsideHigh), ol = cv(HEISHA_CURVE_READ.z1HeatOutsideLow);
  const curve = [th, tl, oh, ol].every((x) => typeof x === "number")
    ? buildCurveJson("zone1", "heat", th as number, tl as number, oh as number, ol as number) : null;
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
app.post("/api/heishamon/profiles/:id/restore", async (req, res) => {
  const id = Number(req.params.id);
  const prof = db.getWpProfile(id);
  if (!prof) return res.status(404).json({ ok: false, error: "Profil nicht gefunden" });
  const wp = getSources().find((s) => s.deviceType === "heatpump" && (s.wpAnbindung === "heishamon" || s.wpAnbindung === "heishamon-mqtt"));
  if (!wp) return res.status(404).json({ ok: false, error: "Keine HeishaMon-Wärmepumpe konfiguriert" });
  const befehle: Array<{ set: string; value: number | string }> = [];
  let mitFahrplan = false;
  for (const [set, value] of Object.entries(prof.settings)) {
    if (set === "__curve") { befehle.push({ set: "SetCurves", value: value as string }); continue; }
    if (set === "__schedule") {
      // Gespeicherten Wochen-Fahrplan zurückschreiben (reine Planung, kein SET).
      if (Array.isArray(value)) { db.setWpSchedule(value as any); mitFahrplan = true; }
      continue;
    }
    befehle.push({ set, value: value as number });
  }
  const r = await sendHeishaCommands(wp.url ?? "", wp.heishaControlEnabled === true, befehle);
  for (const erg of r.results) db.addHeishaLog(wp.id, erg.set, erg.value, erg.ok, erg.error ?? null);
  res.json({ ...r, mitFahrplan });
});
app.delete("/api/heishamon/profiles/:id", (req, res) => {
  db.deleteWpProfile(Number(req.params.id));
  res.json({ ok: true });
});

// Not-Aus / sicherer Normalzustand: setzt die Wärmepumpe auf einen definierten,
// sicheren Satz von Werten (ein, reiner Heizbetrieb mit Warmwasser, interne Kurve,
// moderate Grenzen) und schaltet den FLUX-Fahrplan ab – falls eine Konfiguration
// unbrauchbar wurde. Erfordert freigeschaltete Steuerung.
app.post("/api/heishamon/safe", async (_req, res) => {
  const wp = getSources().find((s) => s.deviceType === "heatpump" && (s.wpAnbindung === "heishamon" || s.wpAnbindung === "heishamon-mqtt"));
  if (!wp) return res.status(404).json({ ok: false, error: "Keine HeishaMon-Wärmepumpe konfiguriert" });
  // Fahrplan deaktivieren, damit er nicht gegensteuert.
  db.setSettingRaw("wpSchedulerAktiv", "0"); setSchedulerAktiv(false);
  const befehle = [
    { set: "SetHeatpump", value: 1 },        // ein
    { set: "SetOperationMode", value: 4 },   // Heizen + Warmwasser
    { set: "SetQuietMode", value: 0 },       // nicht leise
    { set: "SetPowerfulMode", value: 0 },    // kein Boost
    { set: "SetHolidayMode", value: 0 },     // kein Urlaub
    { set: "SetForceDHW", value: 0 },
    { set: "SetMainSchedule", value: 0 },    // WP-internes Zeitprogramm aus
  ];
  const r = await sendHeishaCommands(wp.url ?? "", wp.heishaControlEnabled === true, befehle);
  for (const erg of r.results) db.addHeishaLog(wp.id, `[Not-Aus] ${erg.set}`, erg.value, erg.ok, erg.error ?? null);
  res.json(r);
});

// --- Warmwasser-Boost (einmaliger Extra-Zyklus, danach zurück) ---
app.get("/api/heishamon/wwboost", (_req, res) => {
  res.json({ ok: true, state: getBoostState(), aktiv: istBoostAktiv() });
});
app.post("/api/heishamon/wwboost", async (req, res) => {
  const temp = Math.max(40, Math.min(65, Number(req.body?.temp) || 44));
  const r = await startWwBoost(temp);
  res.json(r.ok ? { ok: true, temp } : { ok: false, error: r.error });
});
app.post("/api/heishamon/wwboost/stop", async (_req, res) => {
  await stopWwBoost("manuell");
  res.json({ ok: true });
});

// --- Steuerungsempfehlung (optimales Laufzeitfenster aus Temp + PV-Prognose) ---
// In-Memory-Cache der teuren Prognose-Rohdaten (Wetter, PV, CO₂) je Tag. Diese ändern
// sich nur wenige Male am Tag, der Abruf (v.a. die 3 ENTSO-E-Requests der CO₂-Prognose)
// ist aber langsam. Der Cache wird von einem Scheduler regelmäßig gefüllt und zusätzlich
// in den Settings persistiert, sodass die Daten nach einem Neustart sofort vorliegen.
interface PrognoseRoh {
  stand: number;                                  // Zeitstempel (ms)
  tageStr: string[];
  tempByTagH: Record<string, Array<number | null>>;
  pvByTagH: Record<string, Array<number | null>>;
  co2ByTagH: Record<string, Array<number | null>>;
  cloudByTagH?: Record<string, Array<number | null>>;
  solarByTagH?: Record<string, Array<number | null>>;
  co2EchtBis?: Record<string, number>;
}
let prognoseRohCache: PrognoseRoh | null = null;
const PROGNOSE_ROH_TTL_MS = 20 * 60 * 1000; // 20 min

function ladePrognoseRohPersistiert(): void {
  try {
    const raw = db.getSettingRaw("prognoseRohCache");
    if (raw) { const o = JSON.parse(raw); if (o && o.tageStr) prognoseRohCache = o; }
  } catch { /* ignore */ }
}
// Teure Rohdaten (Wetter/PV/CO₂) sammeln und cachen. tarifunabhängig.
async function aktualisierePrognoseRoh(): Promise<PrognoseRoh> {
  const standort = pvanlagen.getPvStandort();
  const pad = (n: number) => String(n).padStart(2, "0");
  const isoTag = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const heute = new Date();
  const morgen = new Date(heute.getTime() + 24 * 3600 * 1000);
  const tageStr = [isoTag(heute), isoTag(morgen)];
  const tempByTagH: Record<string, Array<number | null>> = {};
  const pvByTagH: Record<string, Array<number | null>> = {};
  const co2ByTagH: Record<string, Array<number | null>> = {};
  const cloudByTagH: Record<string, Array<number | null>> = {};
  const solarByTagH: Record<string, Array<number | null>> = {};
  for (const t of tageStr) { tempByTagH[t] = Array(24).fill(null); pvByTagH[t] = Array(24).fill(null); co2ByTagH[t] = Array(24).fill(null); cloudByTagH[t] = Array(24).fill(null); solarByTagH[t] = Array(24).fill(null); }
  // Wetter über die konfigurierte Quelle (Fallback PV-Standort) – liefert auch Bewölkung.
  const w = await holeWetterKonfiguriert(2, false);
  if (w.ok) for (const s of (w.stunden ?? [])) {
    const d = new Date(s.ts); const tag = isoTag(d); const h = d.getHours();
    if (tempByTagH[tag]) {
      if (typeof s.temperature === "number") tempByTagH[tag][h] = s.temperature;
      if (typeof s.cloudCover === "number") cloudByTagH[tag][h] = s.cloudCover;
      if (typeof s.solar === "number") solarByTagH[tag][h] = s.solar;
    }
  }
  // PV-Prognose bevorzugt aus der PERSISTIERTEN pv_prognose-Tabelle (letzter Stand je
  // Tag, 96 Viertelstunden-Slots in kWh). So liegt nach einem Neustart sofort die zuletzt
  // gecachte Prognose vor, ohne auf einen erneuten forecast.solar-Live-Abruf zu warten.
  // Nur falls für einen Tag keine persistierte Prognose existiert, wird live abgerufen.
  let pvAusPersistenz = false;
  for (const t of tageStr) {
    const anlagen = db.loadPvPrognoseTag(t); // letzter Stand je Anlage
    if (anlagen.length === 0) continue;
    // Slots aller Anlagen summieren, dann je Stunde die 4 Viertelstunden (kWh) -> Wh/h.
    for (let h = 0; h < 24; h++) {
      let kwhStunde = 0;
      for (const a of anlagen) {
        for (let q = 0; q < 4; q++) { const s = a.slots?.[h * 4 + q]; if (typeof s === "number") kwhStunde += s; }
      }
      pvByTagH[t][h] = kwhStunde * 1000; // kWh der Stunde -> mittlere W (Wh/h)
    }
    pvAusPersistenz = true;
  }
  // Fallback: nur wenn gar keine persistierte Prognose vorlag, live abrufen.
  if (!pvAusPersistenz) {
    const fcRaw = await pvanlagen.getForecastRaw();
    for (const wp of fcRaw.watts) {
      const d = new Date(wp.ts.replace(" ", "T")); if (isNaN(d.getTime())) continue;
      const tag = isoTag(d); const h = d.getHours();
      if (pvByTagH[tag]) pvByTagH[tag][h] = (pvByTagH[tag][h] ?? 0) + wp.w;
    }
  }
  try {
    const token = getSources().find((s) => s.role === "entsoe" && s.enabled !== false)?.entsoeToken ?? db.getSettingRaw("entsoeToken") ?? "";
    if (token) {
      const pg = await holeCo2Prognose({ token }, new Date(`${tageStr[0]}T00:00:00`), new Date(`${tageStr[tageStr.length - 1]}T23:59:59`));
      if (pg.ok && pg.werte) for (const [key, g] of pg.werte) {
        const tag = key.slice(0, 10); const h = Number(key.slice(11, 13));
        if (co2ByTagH[tag] && Number.isFinite(h)) co2ByTagH[tag][h] = g;
      }
    }
  } catch { /* optional */ }
  // Liefert ein Dienst gerade nichts, bleiben die zuletzt geladenen Werte stehen.
  // Beim CO₂ nur die echten Prognosewerte, nicht die fortgeführten.
  const alt = prognoseRohCache;
  for (const t of tageStr) for (let h = 0; h < 24; h++) {
    if (h <= (alt?.co2EchtBis?.[t] ?? -1)) co2ByTagH[t][h] ??= alt?.co2ByTagH[t]?.[h] ?? null;
    if (!w.ok) { tempByTagH[t][h] = alt?.tempByTagH[t]?.[h] ?? null; cloudByTagH[t][h] = alt?.cloudByTagH?.[t]?.[h] ?? null; solarByTagH[t][h] = alt?.solarByTagH?.[t]?.[h] ?? null; }
  }
  // CO₂-Prognose fortführen: Fehlt für spätere Stunden (v.a. morgen) ein Wert, wird der
  // letzte bekannte Wert waagerecht weitergeführt – so ist durchgehend ein CO₂-Wert zum
  // Rechnen da. co2EchtBis[tag] merkt, bis zu welcher Stunde echte Prognosewerte
  // vorlagen (ab da zeichnet das Frontend die Linie gestrichelt).
  const co2EchtBis: Record<string, number> = {};
  let letzterCo2: number | null = null;
  for (let ti = 0; ti < tageStr.length; ti++) {
    const t = tageStr[ti];
    let echtBis = -1;
    for (let h = 0; h < 24; h++) {
      if (co2ByTagH[t][h] != null) { letzterCo2 = co2ByTagH[t][h]; echtBis = h; }
      else if (letzterCo2 != null) { co2ByTagH[t][h] = letzterCo2; }
    }
    co2EchtBis[t] = echtBis; // -1 = kein echter Wert an diesem Tag
  }
  const roh: PrognoseRoh = { stand: Date.now(), tageStr, tempByTagH, pvByTagH, co2ByTagH, cloudByTagH, solarByTagH, co2EchtBis };
  prognoseRohCache = roh;
  try { db.setSettingRaw("prognoseRohCache", JSON.stringify(roh)); } catch { /* ignore */ }
  return roh;
}
// Liefert die Rohdaten aus dem Cache; aktualisiert nur, wenn zu alt oder leer.
async function holePrognoseRoh(): Promise<PrognoseRoh> {
  if (prognoseRohCache && Date.now() - prognoseRohCache.stand < PROGNOSE_ROH_TTL_MS) return prognoseRohCache;
  // Cache zu alt: im Hintergrund erneuern, aber den alten Stand sofort zurückgeben,
  // damit die Seite nicht wartet. Nur wenn gar kein Cache da ist, synchron warten.
  if (prognoseRohCache) { void aktualisierePrognoseRoh(); return prognoseRohCache; }
  return aktualisierePrognoseRoh();
}

// Sammelt die Stundendaten (Temperatur, PV, Strombezugspreis, CO₂-Prognose) und den
// Laufzeitbedarf je Tag (heute+morgen) – gemeinsame Basis für Steuerempfehlung und
// Fahrplanoptimierung. tarifWahl überschreibt den Tarif für die "Was wäre wenn"-Sicht.
// Nutzt den persistierten Rohdaten-Cache; nur der (billige) Spotpreis/Tarif-Teil wird
// je Aufruf frisch gerechnet, da er vom gewählten Tarif abhängt.
async function sammleSteuerDaten(tarifWahl?: string): Promise<{
  tageStr: string[];
  tempByTagH: Record<string, Array<number | null>>;
  pvByTagH: Record<string, Array<number | null>>;
  spotByTagH: Record<string, Array<number | null>>;  // Bruttopreis in ct/kWh (24 Std.)
  spotByTagQ: Record<string, Array<number | null>>;  // Bruttopreis in ct/kWh (96 Viertelstd.)
  co2ByTagH: Record<string, Array<number | null>>;
  cloudByTagH: Record<string, Array<number | null>>;
  solarByTagH: Record<string, Array<number | null>>;
  laufzeitByTag: Record<string, number>;
  co2EchtBis: Record<string, number>;
}> {
  // Teure Rohdaten (Wetter/PV/CO₂) aus dem persistierten Cache – schnell.
  const roh = await holePrognoseRoh();
  const { tageStr, tempByTagH, pvByTagH, co2ByTagH } = roh;
  const cloudByTagH = roh.cloudByTagH ?? {};
  const solarByTagH = roh.solarByTagH ?? {};
  const co2EchtBis = roh.co2EchtBis ?? {};
  // Tarif-Variante bestimmen (wie im Steuerempfehlung-Endpunkt).
  const aktiv = db.loadSettings();
  const defaultTarif = aktiv.tarifMode === "dyn" ? (aktiv.paragraf14aAktiv ? "dynM3" : "dyn") : (aktiv.paragraf14aAktiv ? "fixM3" : "fix");
  const tw = tarifWahl || defaultTarif;
  const settings = { ...aktiv,
    tarifMode: (tw === "dyn" || tw === "dynM3") ? "dyn" as const : "fix" as const,
    paragraf14aAktiv: (tw === "fixM3" || tw === "dynM3") };
  const spotByTagH: Record<string, Array<number | null>> = {};  // 24 Stundenwerte (ct/kWh)
  const spotByTagQ: Record<string, Array<number | null>> = {};  // 96 Viertelstundenwerte
  for (const t of tageStr) {
    const sp = db.getSpotpreise(t)?.prices ?? null;
    const arrH: Array<number | null> = Array(24).fill(null);
    const arrQ: Array<number | null> = Array(96).fill(null);
    const hatVS = sp != null && sp.length >= 96; // echte Viertelstunden-Börsenpreise?
    // Viertelstunden-Bruttopreise: je Viertelstunde den passenden Börsenpreis nehmen
    // (bei 96er-Reihe direkt, sonst den Stundenwert) und über bezugspreisVS brutto rechnen.
    for (let q = 0; q < 96; q++) {
      const h = Math.floor(q / 4);
      let spotCt: number | null = null;
      if (hatVS) { const v = sp![q]; spotCt = typeof v === "number" ? v : null; }
      else if (sp && sp.length >= 24) { const v = sp[h]; spotCt = typeof v === "number" ? v : null; }
      const minute = (q % 4) * 15;
      const slot = new Date(`${t}T${String(h).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00`);
      arrQ[q] = bezugspreisVS(settings, slot, spotCt) * 100;
    }
    // Stundenmittel aus den Viertelstunden (für die stündliche Steuerempfehlung).
    for (let h = 0; h < 24; h++) {
      const vier = arrQ.slice(h * 4, h * 4 + 4).filter((v): v is number => v != null);
      arrH[h] = vier.length ? vier.reduce((a, b) => a + b, 0) / vier.length : null;
    }
    spotByTagH[t] = arrH;
    spotByTagQ[t] = arrQ;
  }
  // Laufzeitbedarf je Tag. Bevorzugt physikalisch abgeleitet:
  //   benötigte Heizwärme(T) [kWh]  ÷  COP(T)  =  elektrische Heiz-Energie [kWh]
  //   + Warmwasser-Strombedarf (Sockel)         =  gesamte elektrische Energie
  //   ÷ Leistungsgrenze (1 kW)                  =  Laufzeit [h]
  // Das ist realistischer als die direkte kWh-über-T-Regression, weil der mit der
  // Temperatur steigende COP korrekt berücksichtigt wird. Fehlen die Regressionsdaten
  // (zu wenige Tage aufgezeichnet), greift der bisherige kWh-Regressions-Fallback.
  const sp2 = getSteuerParams();
  const waermeReg = schaetzeWaermeRegression();
  const copReg = schaetzeCopRegression();
  const laufzeitByTag: Record<string, number> = {};
  for (const t of tageStr) {
    const vorhanden = tempByTagH[t].filter((x): x is number => typeof x === "number");
    const avg = vorhanden.length ? vorhanden.reduce((a, b) => a + b, 0) / vorhanden.length : null;
    if (avg == null) { laufzeitByTag[t] = 0; continue; }
    let elektrischKwh: number;
    if (waermeReg && copReg) {
      const heizWaerme = Math.max(0, waermeReg.a * avg + waermeReg.b);   // kWh thermisch
      const cop = Math.max(1, copReg.a * avg + copReg.b);                // Arbeitszahl
      elektrischKwh = heizWaerme / cop + sp2.wwOffsetKwh;                // + WW-Strom
    } else {
      // Fallback: alte direkte kWh-über-Temperatur-Regression.
      elektrischKwh = Math.max(sp2.wwOffsetKwh, sp2.regA * avg + sp2.regB);
    }
    laufzeitByTag[t] = sp2.leistungKw > 0 ? elektrischKwh / sp2.leistungKw : 0;
  }
  return { tageStr, tempByTagH, pvByTagH, spotByTagH, spotByTagQ, co2ByTagH, cloudByTagH, solarByTagH, laufzeitByTag, co2EchtBis };
}

// Lineare COP(T)-Regression aus der Heiz-COP-Historie (Scatter-Daten). Liefert
// {a,b} mit COP ≈ a·T + b, oder null wenn zu wenige Datenpunkte.
function schaetzeCopRegression(): { a: number; b: number } | null {
  const pad = (n: number) => String(n).padStart(2, "0");
  const heute = new Date();
  const von = new Date(heute.getTime() - 120 * 24 * 3600 * 1000);
  const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const rows = db.getWpKpiRange(iso(von), iso(heute)) as any[];
  const pts: Array<{ x: number; y: number }> = [];
  for (const r of rows) {
    if (r.aussenTempHeiz != null && r.energieHeizKwh > 0 && r.waermeHeizKwh > 0) {
      pts.push({ x: r.aussenTempHeiz, y: r.waermeHeizKwh / r.energieHeizKwh });
    }
  }
  if (pts.length < 3) return null;
  const n = pts.length;
  let sx = 0, sy = 0, sxy = 0, sxx = 0;
  for (const p of pts) { sx += p.x; sy += p.y; sxy += p.x * p.y; sxx += p.x * p.x; }
  const nenner = n * sxx - sx * sx;
  if (nenner === 0) return null;
  const a = (n * sxy - sx * sy) / nenner;
  const b = (sy - a * sx) / n;
  return { a, b };
}
function copVonTemp(reg: { a: number; b: number }, temp: number | null): number | null {
  if (temp == null) return null;
  return Math.max(1, reg.a * temp + reg.b); // COP nie unter 1
}

// --- Autarkie-Schätzung für morgen (PV-Eigenverbrauch-Approximation) -----------
// Idee: Aus den STUNDENWERTEN der vergangenen 7 Tage – aber NUR Stunden mit echter
// Sonneneinstrahlung (solar > 0) – lernen wir, welche Autarkie (Anteil des Hausver-
// brauchs aus PV+Speicher) bei welcher GLOBALSTRAHLUNG erreicht wurde. Die Strahlung
// (MOSMIX Rad1h, W/m²) ist der physikalisch richtige Prädiktor: Nachtstunden sind
// automatisch ausgeschlossen (solar=0), und die Autarkie korreliert direkt mit der
// verfügbaren Sonnenenergie. Für morgen schlagen wir je Stunde anhand der
// prognostizierten Strahlung die erwartete Autarkie nach.
//
// Lerntabelle: STRAHLUNGS-KLASSEN à 100 W/m² (0–100, 100–200, …, >700). Je Klasse der
// Mittelwert der beobachteten Autarkie. Fehlt eine Klasse, wird auf die nächstkleinere
// belegte Klasse, sonst auf den Gesamtmittelwert zurückgegriffen.
const STRAHL_KLASSEN = 8;  // 0-100, 100-200, ... 700+
function strahlKlasse(w: number): number { return Math.max(0, Math.min(STRAHL_KLASSEN - 1, Math.floor(w / 100))); }
interface AutarkieModell {
  jeStrahl: number[];       // [strahlKlasse] = mittlere Autarkie (%)
  gesamt: number;           // Rückfall: Gesamtmittel
  punkte: number;           // Anzahl Lern-Stunden (mit Einstrahlung)
}
function lerneAutarkieModell(): AutarkieModell {
  const pad = (n: number) => String(n).padStart(2, "0");
  const heute = new Date();
  const von = new Date(heute.getTime() - 7 * 24 * 3600 * 1000);
  const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const roh = db.getAutarkieStrahlung(`${iso(von)}T00:00`, `${iso(heute)}T23:59`);
  const sum = Array(STRAHL_KLASSEN).fill(0), cnt = Array(STRAHL_KLASSEN).fill(0);
  let sumG = 0, cntG = 0;
  for (const p of roh) {
    const k = strahlKlasse(p.solar);
    sum[k] += p.autarkie; cnt[k]++;
    sumG += p.autarkie; cntG++;
  }
  const jeStrahl = sum.map((s, k) => cnt[k] > 0 ? s / cnt[k] : NaN);
  const gesamt = cntG > 0 ? sumG / cntG : 0;
  return { jeStrahl, gesamt, punkte: cntG };
}
// Erwartete Autarkie (0..1) für eine Stunde mit gegebener Globalstrahlung (W/m²).
// Fehlt die Strahlung oder ist sie ~0 (Nacht/kein Ertrag), ist die Autarkie 0.
function autarkieFuerStunde(m: AutarkieModell, solarW: number | null): number {
  if ((solarW ?? 0) <= 5) return 0;            // keine Einstrahlung -> keine PV-Autarkie
  let k = strahlKlasse(solarW as number);
  let a = m.jeStrahl[k];
  // Rückfall: nächstkleinere belegte Klasse, sonst Gesamtmittel.
  while (!Number.isFinite(a) && k > 0) { k--; a = m.jeStrahl[k]; }
  if (!Number.isFinite(a)) a = m.gesamt;
  return Math.max(0, Math.min(1, a / 100));
}

// Berechnet den Fahrplan für einen Tag nach der gewählten Option und übernimmt ihn in
// den Wochen-Fahrplan des betreffenden Wochentags (bestehende Einträge für genau diesen
// Tag werden ersetzt; Mehrtages-Einträge verlieren nur diesen Tag). Liefert die
// geplanten Fenster + Kennzahlen (für die Benachrichtigung).
async function berechneUndUebernehmeFahrplan(datumIso: string, modus: string): Promise<{
  ok: boolean; fenster: Array<{ startH: number; endH: number }>; kostenEur: number; co2Kg: number; mittelCop: number | null; laufzeitH: number; error?: string;
}> {
  const leer = { ok: false, fenster: [], kostenEur: 0, co2Kg: 0, mittelCop: null as number | null, laufzeitH: 0 };
  const basis = await sammleSteuerDaten();
  const sp = getSteuerParams();
  const copReg = schaetzeCopRegression();
  // Fenster je nach Option bestimmen.
  let fenster: Array<{ startH: number; endH: number }> = [];
  let kostenEur = 0, co2Kg = 0, mittelCop: number | null = null;
  const laufzeitH = basis.laufzeitByTag[datumIso] ?? 0;
  if (laufzeitH <= 0) return { ...leer, ok: true };
  if (modus === "opt") {
    // Multikriteriell (Default-Gewichte 1/1/1, monetär, 1 Block).
    const autarkieModell = lerneAutarkieModell();
    const einspeiseEur = einspeiseWertEur(db.loadSettings());
    const slots = Array.from({ length: 96 }, (_, qi) => {
      const h = Math.floor(qi / 4);
      return { h: qi, bezugsEurProKwh: basis.spotByTagQ[datumIso][qi] != null ? (basis.spotByTagQ[datumIso][qi] as number) / 100 : null,
        co2GPerKwh: basis.co2ByTagH[datumIso][h], cop: copReg ? copVonTemp(copReg, basis.tempByTagH[datumIso][h]) : null,
        autarkie: autarkieFuerStunde(autarkieModell, basis.solarByTagH[datumIso]?.[h] ?? null),
        einspeiseEurProKwh: einspeiseEur };
    });
    // Gespeicherte Gewichte der multikriteriellen Optimierung verwenden (Default 1/1/1).
    let og: any = null;
    try { og = JSON.parse(db.getSettingRaw("wpOptGewichte") || "null"); } catch { og = null; }
    const r = await optimiereFahrplan(slots, laufzeitH, {
      gewichte: { kosten: og?.wKosten ?? 1, co2: og?.wCo2 ?? 1, effizienz: og?.wEff ?? 1 },
      normierung: og?.norm === "minmax" ? "minmax" : "euro", co2PreisEurProKg: 0.20,
      leistungKw: sp.leistungKw, maxBloecke: og?.maxBloecke ?? 1, taktstrafe: og?.taktstrafe ?? 0.05,
      minBlockH: 2, slotDauerH: 0.25,
    });
    if (!r.ok) return { ...leer, error: r.error };
    fenster = r.bloecke; kostenEur = r.kostenEur; co2Kg = r.co2Kg; mittelCop = r.mittelCop;
  } else {
    // Einzelkriterium: bestes zusammenhängendes Stundenfenster (wie Steuerempfehlung).
    const temps = basis.tempByTagH[datumIso];
    const kennwert = (h: number): number | null => {
      if (modus === "temp") return temps[h];
      if (modus === "pv") return basis.pvByTagH[datumIso][h] ?? 0;
      if (modus === "spot") { const v = basis.spotByTagH[datumIso][h]; return v != null ? -v : null; }
      if (modus === "co2") { const v = basis.co2ByTagH[datumIso][h]; return v != null ? -v : null; }
      return null;
    };
    // Bestes Fenster der Länge laufzeitH (ganze Stunden, 0,25-Raster für Start).
    let bestStart = -1, bestSum = -Infinity;
    for (let start = 0; start + laufzeitH <= 24.001; start += 0.25) {
      let sum = 0, ok = true;
      for (let t = 0; t < laufzeitH; t++) { const k = kennwert(Math.floor(start + t) % 24); if (k == null) { ok = false; break; } sum += k; }
      if (ok && sum > bestSum) { bestSum = sum; bestStart = start; }
    }
    if (bestStart < 0) return { ...leer, error: "kein Fenster" };
    const startH = Math.round(bestStart * 4) / 4, endH = Math.min(24, Math.round((startH + laufzeitH) * 4) / 4);
    fenster = [{ startH, endH }];
    // Kennzahlen des Fensters.
    for (let h = Math.floor(startH); h < endH; h++) {
      const pr = basis.spotByTagH[datumIso][h]; if (pr != null) kostenEur += (pr / 100) * sp.leistungKw;
      const c = basis.co2ByTagH[datumIso][h]; if (c != null) co2Kg += (c / 1000) * sp.leistungKw;
    }
    mittelCop = copReg ? copVonTemp(copReg, temps[Math.floor(startH)]) : null;
  }
  if (fenster.length === 0) return { ...leer, error: "kein Fenster" };

  // Übernahme in den Wochen-Fahrplan: Schaltpunkte je Block (ein Heiztakt, WW am Ende).
  const wd = (new Date(`${datumIso}T12:00:00`).getDay() + 6) % 7;
  const ueberlappH = sp.ueberlappMin / 60;
  const fmtH = (h: number) => { const hh = Math.floor(h); const mm = Math.round((h - hh) * 60); return `${pad2(hh)}:${pad2(mm)}`; };
  function pad2(n: number) { return String(n).padStart(2, "0"); }
  const cur = db.getWpSchedule();
  const alt: any[] = [];
  for (const e of cur) {
    const tage: number[] = Array.isArray(e.tage) ? e.tage : [];
    if (!tage.includes(wd)) { alt.push(e); continue; }
    if (tage.length === 1) continue;
    alt.push({ ...e, tage: tage.filter((x) => x !== wd) });
  }
  const neu = [...alt];
  // Warmwasser nur am Ende des LETZTEN Blocks.
  const letzter = fenster[fenster.length - 1];
  const wwStartH = Math.max(letzter.startH, letzter.endH - sp.wwOffsetKwh / sp.leistungKw);
  const heizAus = Math.min(letzter.endH, wwStartH + ueberlappH);
  fenster.forEach((b, i) => {
    const istLetzter = i === fenster.length - 1;
    neu.push({ tage: [wd], zeit: fmtH(b.startH), aktionen: [{ set: "SetHeatpump", value: 1 }, { set: "SetOperationMode", value: 0 }], aktiv: true });
    if (istLetzter) {
      neu.push({ tage: [wd], zeit: fmtH(wwStartH), aktionen: [{ set: "SetOperationMode", value: 4 }], aktiv: true });
      neu.push({ tage: [wd], zeit: fmtH(heizAus), aktionen: [{ set: "SetOperationMode", value: 3 }], aktiv: true });
      neu.push({ tage: [wd], zeit: fmtH(b.endH >= 24 ? 23.98 : b.endH), aktionen: [{ set: "SetHeatpump", value: 0 }], aktiv: true });
    } else {
      neu.push({ tage: [wd], zeit: fmtH(b.endH >= 24 ? 23.98 : b.endH), aktionen: [{ set: "SetHeatpump", value: 0 }], aktiv: true });
    }
  });
  db.setWpSchedule(neu);
  return { ok: true, fenster, kostenEur, co2Kg, mittelCop, laufzeitH };
}

// Benachrichtigung über den automatisch übernommenen Fahrplan für morgen.
async function sendAutoFahrplanNotify(datumIso: string, modus: string, erg: {
  fenster: Array<{ startH: number; endH: number }>; kostenEur: number; co2Kg: number; mittelCop: number | null; laufzeitH: number;
}): Promise<void> {
  const name: Record<string, string> = { temp: "Außentemperatur-optimal", pv: "PV-optimal", spot: "Strompreis-optimal", co2: "CO₂-optimal", opt: "Multikriteriell optimiert" };
  const fmtH = (h: number) => { const hh = Math.floor(h); const mm = Math.round((h - hh) * 60); return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`; };
  const fenster = erg.fenster.map((b) => `${fmtH(b.startH)}–${fmtH(b.endH)}`).join(" + ");
  const text = `Neuer WP-Fahrplan für morgen (${datumIso}), ${name[modus] ?? modus}:\n`
    + `Laufzeit ${fenster} (${erg.laufzeitH.toFixed(1)} h)\n`
    + `Erwartete Kosten ${erg.kostenEur.toFixed(2)} € (ohne PV-Ertrag)\n`
    + `CO₂ ${erg.co2Kg.toFixed(2)} kg · erwarteter COP ${erg.mittelCop != null ? erg.mittelCop.toFixed(2) : "–"}`;
  // Als konfigurierbarer Auslöser: geht nur an die Kanäle, die dem Auslöser
  // "wp:fahrplan_morgen" in den Benachrichtigungseinstellungen zugeordnet sind.
  try { await sendNtfy(text, { title: "Wärmepumpe: Fahrplan morgen", tags: ["calendar"], triggerId: "wp:fahrplan_morgen" }); } catch { /* ignore */ }
}
// Lineare Regression der Tages-Heizwärme (kWh) über die ØTages-Außentemperatur, aus
// den Tagesdaten der letzten 120 Tage. Liefert {a,b} mit Heizwärme ≈ a·T + b.
function schaetzeWaermeRegression(): { a: number; b: number } | null {
  const pad = (n: number) => String(n).padStart(2, "0");
  const heute = new Date();
  const von = new Date(heute.getTime() - 120 * 24 * 3600 * 1000);
  const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const rows = db.getWpKpiRange(iso(von), iso(heute)) as any[];
  const pts: Array<{ x: number; y: number }> = [];
  for (const r of rows) {
    if (r.aussenTempTag != null && r.waermeHeizKwh > 0) pts.push({ x: r.aussenTempTag, y: r.waermeHeizKwh });
  }
  if (pts.length < 3) return null;
  const n = pts.length;
  let sx = 0, sy = 0, sxy = 0, sxx = 0;
  for (const p of pts) { sx += p.x; sy += p.y; sxy += p.x * p.y; sxx += p.x * p.x; }
  const nenner = n * sxx - sx * sx;
  if (nenner === 0) return null;
  const a = (n * sxy - sx * sy) / nenner;
  const b = (sy - a * sx) / n;
  return { a, b };
}

// Kennzahlen eines Einzelvarianten-Fensters – IDENTISCHE Methodik wie der
// multikriterielle Plan (bewerte() in fahrplanOpt.ts): 15-Min-Slots, je Slot
// leistungKw×0,25 kWh, effektive Kosten = Netzanteil×Bezugspreis +
// PV-Anteil×entgangene Einspeisevergütung (PV-Anteil = Autarkie-Schätzung je
// Globalstrahlungsklasse), CO₂ über die Netzintensität, COP-Mittel. Zusätzlich
// die reinen Netzbezugskosten (a=0, ohne PV-Gutschrift) als Obergrenze. Damit
// sind alle vier Einzelvarianten und der Opt-Plan direkt vergleichbar.
function kennzahlenFenster(
  datumIso: string, fenster: { startH: number; endH: number } | null, basis: any,
  autarkieModell: any, copReg: any, einspeiseEur: number, leistungKw: number,
): { kostenEur: number; kostenBezugEur: number; co2Kg: number; mittelCop: number | null } | null {
  if (!fenster) return null;
  const kwh = leistungKw * 0.25;
  let kostenEur = 0, kostenBezugEur = 0, co2Kg = 0, copSum = 0, copN = 0, slots = 0;
  const q0 = Math.round(fenster.startH * 4), q1 = Math.round(fenster.endH * 4);
  for (let qi = q0; qi < q1; qi++) {
    const h = Math.floor(qi / 4);
    const bezugQ = basis.spotByTagQ?.[datumIso]?.[qi];
    const bezugH = basis.spotByTagH?.[datumIso]?.[h];
    const bezug = bezugQ != null ? bezugQ / 100 : (bezugH != null ? bezugH / 100 : null);
    const a = Math.max(0, Math.min(1, autarkieFuerStunde(autarkieModell, basis.solarByTagH?.[datumIso]?.[h] ?? null) ?? 0));
    const temp = basis.tempByTagH?.[datumIso]?.[h];
    const cop = (copReg && temp != null) ? copVonTemp(copReg, temp) : null;
    const c = basis.co2ByTagH?.[datumIso]?.[h];
    if (bezug != null) { kostenEur += ((1 - a) * bezug + a * einspeiseEur) * kwh; kostenBezugEur += bezug * kwh; }
    if (c != null) co2Kg += (c / 1000) * kwh;
    if (cop != null && cop > 0) { copSum += cop; copN++; }
    slots++;
  }
  if (slots === 0) return null;
  return { kostenEur, kostenBezugEur, co2Kg, mittelCop: copN > 0 ? copSum / copN : null };
}

app.get("/api/wp/steuerempfehlung", async (req, res) => {
  try {
    const defaultTarif0 = (() => { const a = db.loadSettings(); return a.tarifMode === "dyn" ? (a.paragraf14aAktiv ? "dynM3" : "dyn") : (a.paragraf14aAktiv ? "fixM3" : "fix"); })();
    const tarifWahl = typeof req.query?.tarif === "string" ? req.query.tarif : defaultTarif0;
    const defaultTarif = defaultTarif0;
    // Gesamte Datenbasis (gecacht) holen: Temperatur, PV, Bruttopreis, CO₂, Laufzeit.
    const basis = await sammleSteuerDaten(tarifWahl);
    const { tageStr, tempByTagH, pvByTagH, spotByTagH, co2ByTagH } = basis;
    // Einzelpläne nutzen dieselbe Wärme÷COP-Laufzeit wie die Optimierung (laufzeitByTag).
    const empf = berechneEmpfehlung(tageStr.map((t) => ({ datum: t, temps: tempByTagH[t], pv: pvByTagH[t], spot: spotByTagH[t], co2: co2ByTagH[t] })), basis.laufzeitByTag);
    // Herleitungsdaten für die ausführliche Darstellung (Wärme- und COP-Regression aus
    // den Monitoring-Daten, plus je Tag der "Arbeitspunkt" = ØTemp, Wärmebedarf, COP,
    // elektrische Leistung, Laufzeit).
    const waermeReg = schaetzeWaermeRegression();
    const copRegH = schaetzeCopRegression();
    const spH = getSteuerParams();
    const herleitung = {
      waermeReg, copReg: copRegH, wwOffsetKwh: spH.wwOffsetKwh, leistungKw: spH.leistungKw,
      tage: Object.fromEntries(tageStr.map((t) => {
        const vorhanden = tempByTagH[t].filter((x): x is number => typeof x === "number");
        const avgTemp = vorhanden.length ? vorhanden.reduce((a, b) => a + b, 0) / vorhanden.length : null;
        const heizWaerme = (waermeReg && avgTemp != null) ? Math.max(0, waermeReg.a * avgTemp + waermeReg.b) : null;
        const cop = (copRegH && avgTemp != null) ? Math.max(1, copRegH.a * avgTemp + copRegH.b) : null;
        const elektrischKwh = (heizWaerme != null && cop != null) ? heizWaerme / cop + spH.wwOffsetKwh : null;
        return [t, { avgTemp, heizWaerme, cop, elektrischKwh, laufzeitH: basis.laufzeitByTag[t] ?? null }];
      })),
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
    res.json({ ok: true, ...empf, tage: tageMitKennzahlen, tarif: tarifWahl, defaultTarif, vollstaendig, co2EchtBis: basis.co2EchtBis, hatWetterQuelle: hatWetterQuelle(), herleitung });
  } catch (e: any) {
    res.status(500).json({ ok: false, error: e?.message ?? String(e) });
  }
});
app.get("/api/wp/steuerempfehlung/params", (_req, res) => {
  res.json({ ok: true, params: getSteuerParams() });
});

// --- Gewichte/Parameter der multikriteriellen Optimierung (persistiert) -------
app.get("/api/wp/optgewichte", (_req, res) => {
  const raw = db.getSettingRaw("wpOptGewichte");
  let g: any = null;
  try { g = raw ? JSON.parse(raw) : null; } catch { g = null; }
  res.json({ ok: true, gewichte: g ?? { wKosten: 1, wCo2: 1, wEff: 1, norm: "euro", maxBloecke: 1, taktstrafe: 0.05 } });
});
app.post("/api/wp/optgewichte", (req, res) => {
  const b = req.body ?? {};
  const num = (v: any, d: number) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
  const g = {
    wKosten: num(b.wKosten, 1), wCo2: num(b.wCo2, 1), wEff: num(b.wEff, 1),
    norm: b.norm === "minmax" ? "minmax" : "euro",
    maxBloecke: Math.max(1, Math.round(num(b.maxBloecke, 1))),
    taktstrafe: Math.max(0, num(b.taktstrafe, 0.05)),
  };
  db.setSettingRaw("wpOptGewichte", JSON.stringify(g));
  res.json({ ok: true, gewichte: g });
});

// --- Automatische Fahrplanübernahme ------------------------------------------
// Gespeichert wird genau EINE gewählte Option (oder "aus"). Mögliche Werte:
// "aus" | "temp" | "pv" | "spot" | "co2" | "opt" (multikriteriell optimiert).
app.get("/api/wp/autofahrplan", (_req, res) => {
  const modus = db.getSettingRaw("autoFahrplanModus") || "aus";
  const letzte = db.getSettingRaw("autoFahrplanLetzte") || "";
  const abStunde = Number(db.getSettingRaw("autoFahrplanAbStunde")) || 18;
  res.json({ ok: true, modus, letzte, abStunde });
});
app.post("/api/wp/autofahrplan", (req, res) => {
  const erlaubt = ["aus", "temp", "pv", "spot", "co2", "opt"];
  if (typeof req.body?.modus === "string") {
    const modus = erlaubt.includes(req.body.modus) ? req.body.modus : "aus";
    db.setSettingRaw("autoFahrplanModus", modus);
  }
  if (req.body?.abStunde != null) {
    const h = Math.max(0, Math.min(23, Math.round(Number(req.body.abStunde))));
    if (Number.isFinite(h)) db.setSettingRaw("autoFahrplanAbStunde", String(h));
  }
  res.json({ ok: true, modus: db.getSettingRaw("autoFahrplanModus") || "aus", abStunde: Number(db.getSettingRaw("autoFahrplanAbStunde")) || 18 });
});

// Multikriterielle Fahrplanoptimierung (Stufe 1): gewichtete Kombination aus Kosten,
// CO₂ und Effizienz, gelöst per MILP (HiGHS). Nutzt dieselben Stundendaten wie die
// Steuerempfehlung (Bezugspreis + CO₂-Prognose) plus einen aus der COP-Regression
// geschätzten COP je Stunde. Liefert je Tag den optimierten Plan + Kennzahlen.
const fahrplanOptHandler = async (req: any, res: any) => {
  try {
    // Parameter: bei POST aus Body (für editierte Modelle) sonst Query.
    const q = { ...(req.query as Record<string, string>), ...(req.method === "POST" ? req.body : {}) } as Record<string, string>;
    const num = (v: string | undefined, d: number) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
    const optParams = {
      gewichte: { kosten: num(q.wKosten, 1), co2: num(q.wCo2, 1), effizienz: num(q.wEff, 1) },
      normierung: (q.norm === "minmax" ? "minmax" : "euro") as "euro" | "minmax",
      co2PreisEurProKg: num(q.co2Preis, 0.20), // Default 200 €/t = 0,20 €/kg
      leistungKw: getSteuerParams().leistungKw,
      maxBloecke: Math.max(1, Math.round(num(q.maxBloecke, 1))),
      taktstrafe: Math.max(0, num(q.taktstrafe, 0.05)), // Default: moderater Zuschlag je Start
      minBlockH: Math.max(0, num(q.minBlockH, 2)),       // Default: Blöcke mind. 2 h
      slotDauerH: 0.25,                                  // Viertelstundenraster (96 Slots)
    };
    const basis = await sammleSteuerDaten(q.tarif);
    // COP(T)-Regression aus der Heiz-COP-Historie (Scatter-Daten) der letzten 120 Tage.
    const copReg = schaetzeCopRegression();
    // PV-Approximation: Autarkie-Modell (Bewölkung×Tageszeit, 7 Tage) + Einspeisevergütung.
    const autarkieModell = lerneAutarkieModell();
    const einspeiseEur = einspeiseWertEur(db.loadSettings());
    const tage = basis.tageStr.map((t) => {
      // 96 Viertelstunden-Slots. Temperatur/CO₂ liegen stündlich vor (je 4 Slots gleich),
      // der Strombezugspreis je Viertelstunde (bei dyn. Tarif echt viertelstündlich).
      const slots = Array.from({ length: 96 }, (_, qi) => {
        const h = Math.floor(qi / 4);
        return {
          h: qi,
          bezugsEurProKwh: basis.spotByTagQ[t][qi] != null ? (basis.spotByTagQ[t][qi] as number) / 100 : null, // ct→€
          co2GPerKwh: basis.co2ByTagH[t][h],
          cop: copReg ? copVonTemp(copReg, basis.tempByTagH[t][h]) : null,
          // PV-Approximation: geschätzte Autarkie dieser Stunde + Einspeisevergütung.
          autarkie: autarkieFuerStunde(autarkieModell, basis.solarByTagH[t]?.[h] ?? null),
          einspeiseEurProKwh: einspeiseEur,
        };
      });
      return { datum: t, slots, laufzeitH: basis.laufzeitByTag[t] };
    });
    // Optional editierte LP-Modelle je Tag (bei POST): haben Vorrang vor dem generierten.
    const lpOverrides: Record<string, string> = (req.method === "POST" && req.body?.lpOverrides) || {};
    const ergebnisse: Record<string, any> = {};
    for (const tg of tage) {
      ergebnisse[tg.datum] = await optimiereFahrplan(tg.slots, tg.laufzeitH, optParams, lpOverrides[tg.datum]);
    }
    res.json({ ok: true, params: optParams, tage: ergebnisse, copRegression: copReg,
      autarkieInfo: { punkte: autarkieModell.punkte, gesamt: autarkieModell.gesamt, einspeiseEurProKwh: einspeiseEur } });
  } catch (e: any) {
    res.status(500).json({ ok: false, error: e?.message ?? String(e) });
  }
};
app.get("/api/wp/fahrplanopt", fahrplanOptHandler);
app.post("/api/wp/fahrplanopt", fahrplanOptHandler);
app.post("/api/wp/steuerempfehlung/params", (req, res) => {
  res.json({ ok: true, params: setSteuerParams(req.body ?? {}) });
});

// --- Balancer-Diagnose-Log (ab Knopfdruck, für Regelkreis-Analysen) ---
app.get("/api/balancer/log", (_req, res) => {
  const info = getBalancerLogInfo();
  if (!info) return res.json({ ok: false, error: "Balancer nicht aktiv (keine CT-Senke?)" });
  res.json({ ok: true, ...info });
});
app.post("/api/balancer/log/start", (_req, res) => {
  const ok = startBalancerLog();
  res.json({ ok, ...(getBalancerLogInfo() ?? {}) });
});
app.post("/api/balancer/log/stop", (_req, res) => {
  const ok = stopBalancerLog();
  res.json({ ok, ...(getBalancerLogInfo() ?? {}) });
});
app.post("/api/balancer/log/clear", (_req, res) => {
  const ok = clearBalancerLog();
  res.json({ ok, ...(getBalancerLogInfo() ?? {}) });
});
// CSV-Export der bisher aufgezeichneten Zeilen (zum Herunterladen und Analysieren).
app.get("/api/balancer/log/csv", (_req, res) => {
  const rows = getBalancerLogRows();
  const pad = (n: number) => String(n).padStart(2, "0");
  const fmtTs = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, "0")}`; };
  const head = "ts,ts_ms,ip,phase,modus,aktiverKey,gridReading,gesamtIst,gesamtZiel,reportedPower,zielAnteil,delta,stepLimited,soc,capDischargeW,capChargeW";
  const lines = rows.map((r) => [
    fmtTs(r.ts), r.ts, r.ip, r.phase, r.modus, r.aktiverKey ?? "",
    r.gridReading, r.gesamtIst, r.gesamtZiel, r.reportedPower, r.zielAnteil, r.delta,
    r.stepLimited ? 1 : 0, r.soc ?? "", r.capDischargeW ?? "", r.capChargeW ?? "",
  ].join(","));
  const csv = [head, ...lines].join("\n");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="balancer-log-${Date.now()}.csv"`);
  res.send(csv);
});

// --- Wochen-Fahrplan (FLUX fährt ihn selbst ab) ---
app.get("/api/heishamon/schedule", (_req, res) => {
  res.json({ ok: true, schedule: db.getWpSchedule(), aktiv: istSchedulerAktiv() });
});
// Kompletten Fahrplan speichern (Editor sendet immer die ganze Liste).
app.post("/api/heishamon/schedule", (req, res) => {
  const entries = Array.isArray(req.body?.schedule) ? req.body.schedule : null;
  if (!entries) return res.status(400).json({ ok: false, error: "Kein Fahrplan übergeben" });
  // Leichte Validierung je Eintrag (Zeitformat, Tage).
  for (const e of entries) {
    if (!/^\d{2}:\d{2}$/.test(e.zeit ?? "")) return res.status(400).json({ ok: false, error: `Ungültige Zeit: ${e.zeit}` });
    if (!Array.isArray(e.tage) || e.tage.some((t: number) => t < 0 || t > 6)) return res.status(400).json({ ok: false, error: "Ungültige Wochentage" });
  }
  db.setWpSchedule(entries);
  res.json({ ok: true });
});
// Fahrplan scharf/unscharf schalten (FLUX-seitig). Setzt zusätzlich das WP-interne
// Zeitprogramm auf aus, damit sich nichts überlagert, und macht beim Einschalten einen
// Catch-up auf den aktuell gültigen Schaltpunkt.
app.post("/api/heishamon/schedule/active", async (req, res) => {
  const on = req.body?.on === true;
  db.setSettingRaw("wpSchedulerAktiv", on ? "1" : "0");
  setSchedulerAktiv(on);
  const wp = getSources().find((s) => s.deviceType === "heatpump" && (s.wpAnbindung === "heishamon" || s.wpAnbindung === "heishamon-mqtt"));
  if (on && wp?.heishaControlEnabled === true) {
    // WP-internes Zeitprogramm deaktivieren (FLUX übernimmt).
    await sendHeishaCommands(wp.url ?? "", true, [{ set: "SetMainSchedule", value: 0 }]).catch(() => {});
    await catchUp().catch(() => {});
  }
  res.json({ ok: true, aktiv: on });
});

// --- Spritpreise (MTS-K / Tankerkönig) ---
app.get("/api/fuel/devices", (_req, res) => {
  // Alle konfigurierten fuel-Quellen auflisten (nicht nur die mit bereits
  // abgerufenem State), damit eine frisch angelegte Quelle sofort erscheint –
  // etwa in der Regel-Auswahl und im Kachel-Dialog. Der Preis-State wird, sobald
  // vorhanden, dazugemischt.
  // Je konfigurierter Tankstelle ein Device (zusammengesetzter Key src.id::stationId).
  const devices: any[] = [];
  for (const q of getSources().filter((x) => x.role === "fuel" && x.enabled !== false)) {
    const stationen = parseStationIds(q);
    const mehrere = stationen.length > 1;
    for (const stationId of (stationen.length ? stationen : [""])) {
      const key = stationId ? `${q.id}::${stationId}` : q.id;
      const s = getFuelState(key);
      // Blocktitel: Tankstellenname, sobald bekannt; sonst Quellen-Label (bei mehreren
      // Stationen mit Kürzel der UUID, damit sie unterscheidbar sind, bis der Name da ist).
      const label = s?.stationName
        ? s.stationName
        : (mehrere ? `${q.label ?? "Tankstelle"} (${stationId.slice(0, 6)}…)` : (q.label ?? "Tankstelle"));
      devices.push({
        sourceId: key, label, persist: q.fuelPersist === true,
        ok: s?.ok ?? false, error: s?.error,
        e5: s?.e5 ?? null, e10: s?.e10 ?? null, diesel: s?.diesel ?? null,
        status: s?.status, ts: s?.ts, stationName: s?.stationName,
      });
    }
  }
  res.json({ ok: true, devices });
});
app.get("/api/fuel/history", (req, res) => {
  const sourceId = typeof req.query?.sourceId === "string" ? req.query.sourceId : "";
  const tage = Math.max(1, Math.min(31, Number(req.query?.tage) || 7));
  // Optionales Enddatum (YYYY-MM-DD) für Vor-/Zurück-Navigation; das Fenster endet
  // dann am Ende dieses Tages. Ohne Parameter endet es jetzt.
  const bisParam = typeof req.query?.bis === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.bis) ? req.query.bis : null;
  const bis = bisParam ? new Date(`${bisParam}T23:59:59`) : new Date();
  const von = new Date(bis.getTime() - tage * 24 * 3600 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
  res.json({ ok: true, history: db.getFuelHistory(sourceId, iso(von), iso(bis)) });
});

// --- CO₂ (ENTSO-E): Token-Konfiguration + Bilanz ---
app.get("/api/co2/config", (_req, res) => {
  const token = getSources().find((s) => s.role === "entsoe" && s.enabled !== false)?.entsoeToken ?? "";
  const intens = getLetzteCo2Intensitaet();
  const uebersicht = db.getCo2Uebersicht();
  res.json({ ok: true, tokenGesetzt: token !== "", aktuelleIntensitaet: intens?.gPerKwh ?? null, stand: intens?.ts ?? null, daten: uebersicht });
});
app.post("/api/co2/config", (req, res) => {
  const token = typeof req.body?.token === "string" ? req.body.token.trim() : "";
  db.setSettingRaw("entsoeToken", token);
  res.json({ ok: true });
});
app.get("/api/co2/tag", (req, res) => {
  const tag = typeof req.query?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
    ? req.query.date : new Date().toISOString().slice(0, 10);
  res.json({ ok: true, slots: db.getCo2Tag(tag) });
});
app.get("/api/co2/bilanz", (req, res) => {
  const ebene = req.query?.ebene === "monat" ? "monat" : "jahr";
  const jahr = req.query?.jahr != null ? Number(req.query.jahr) : new Date().getFullYear();
  const monat = req.query?.monat != null ? Number(req.query.monat) : new Date().getMonth();
  const prefix = ebene === "jahr" ? String(jahr) : `${jahr}-${String(monat + 1).padStart(2, "0")}`;
  res.json({ ok: true, ...db.getCo2Summe(prefix) });
});
// Rückwirkendes Befüllen der CO₂-Bilanz aus ENTSO-E-Historie (wie Börsenpreise
// nachladbar). Holt die historische Netzintensität und verrechnet sie mit dem
// bereits gespeicherten Viertelstunden-Netzbezug.
app.post("/api/co2/backfill", async (req, res) => {
  const token = getSources().find((s) => s.role === "entsoe" && s.enabled !== false)?.entsoeToken ?? "";
  if (!token) return res.status(400).json({ ok: false, error: "Kein ENTSO-E-Token konfiguriert" });
  const tage = Math.max(1, Math.min(366, Number(req.body?.tage) || 30));
  const bis = new Date();
  const von = new Date(bis.getTime() - tage * 24 * 3600 * 1000);
  try {
    // ENTSO-E in Monatsscheiben abrufen (robuster als ein Riesen-Request).
    const werte = new Map<string, number>();
    let cursor = new Date(von);
    while (cursor < bis) {
      const scheibeBis = new Date(Math.min(bis.getTime(), cursor.getTime() + 30 * 24 * 3600 * 1000));
      const r = await holeCo2Historie({ token }, cursor, scheibeBis);
      if (r.ok && r.werte) for (const [k, v] of r.werte) werte.set(k, v);
      cursor = scheibeBis;
    }
    if (werte.size === 0) return res.json({ ok: false, error: "Keine Intensitätsdaten von ENTSO-E erhalten" });
    // Historischen Netzbezug je Viertelstunde holen und verrechnen.
    const p = (n: number) => String(n).padStart(2, "0");
    const isoTs = (d: Date) => `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
    const vs = db.getViertelstunden(isoTs(von), isoTs(bis));
    let geschrieben = 0;
    for (const v of vs) {
      const stundenKey = v.ts.slice(0, 13); // YYYY-MM-DDTHH
      const intens = werte.get(stundenKey);
      if (intens == null) continue;
      const ts = v.ts.length === 16 ? `${v.ts}:00` : v.ts;
      const eigen = (v.verbrauchPv ?? 0) + (v.verbrauchSpeicher ?? 0);
      db.saveCo2(ts, intens, v.bezogen ?? 0, v.eingespeist ?? 0, eigen);
      geschrieben++;
    }
    res.json({ ok: true, intensitaetStunden: werte.size, geschriebeneViertelstunden: geschrieben });
  } catch (e: any) {
    res.status(500).json({ ok: false, error: e?.message ?? "Backfill fehlgeschlagen" });
  }
});

// --- Jahres-/Monatsrückblick ("Energie-Wrapped") ---
app.get("/api/rueckblick", async (req, res) => {
  const ebene = req.query?.ebene === "monat" ? "monat" : "jahr";
  const jahr = req.query?.jahr != null ? Number(req.query.jahr) : new Date().getFullYear();
  const monat = req.query?.monat != null ? Number(req.query.monat) : new Date().getMonth();
  // evcc-Sessions holen (falls eine evcc-Quelle existiert).
  let sessions: Array<{ created: string; chargedEnergy: number; solarPercentage?: number }> = [];
  const evccSrc = getSources().find((s) => s.role === "evcc");
  if (evccSrc) {
    const r = await readEvccSessions({ host: evccSrc.evccHost ?? "", loadpoint: evccSrc.evccLoadpoint });
    if (r.ok) sessions = r.sessions;
  }
  // evcc kennt oft Ladedaten aus der Zeit VOR FLUX. Für einen konsistenten
  // Rückblick (Auto darf den gemessenen Gesamtverbrauch nicht übersteigen) nur
  // Ladungen an Tagen zählen, für die FLUX überhaupt Verbrauchsdaten (history) hat.
  {
    const fluxTage = new Set(db.getAllHistory().map((h) => h.date));
    if (fluxTage.size > 0) sessions = sessions.filter((s) => {
      const d = new Date(s.created); if (isNaN(d.getTime())) return false;
      const p = (n: number) => String(n).padStart(2, "0");
      return fluxTage.has(`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`);
    });
  }
  // Verfügbare Jahre aus der Historie.
  const jahre = [...new Set(db.getAllHistory().map((h) => Number(h.date.slice(0, 4))))].filter((y) => Number.isFinite(y)).sort((a, b) => b - a);
  // Laufenden Tag (bis jetzt) aus den Live-Tagessummen zusammensetzen, damit der
  // Rückblick den aktuellen Tag mit einschließt (wie die anderen Seiten).
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  const heuteDatum = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  const pvGesamtHeute = pollerDay.pvDay ?? 0;
  const eingespeistHeute = pollerDay.gridDayEingespeist ?? 0;
  const pvEigenHeute = Math.max(0, pvGesamtHeute - eingespeistHeute); // grob: Erzeugung minus Einspeisung
  const verbrauchHeute = pollerDay.hausverbrauchDayMonoton ?? 0;
  const netzHeute = pollerDay.gridDayBezug ?? 0;
  const eigenHeute = Math.max(0, verbrauchHeute - netzHeute);
  const heuteEintrag = verbrauchHeute > 0 || pvGesamtHeute > 0 ? {
    date: heuteDatum,
    verbrauch: verbrauchHeute,
    netzbezug: netzHeute,
    eingespeist: eingespeistHeute,
    // pvDirekt + speicher = Eigenverbrauch; Aufteilung grob (für die Summen genügt es).
    pvDirekt: eigenHeute, speicher: 0,
    autarkie: verbrauchHeute > 0 ? (eigenHeute / verbrauchHeute) * 100 : 0,
    eingespeist42cPv: pollerDay.pvTo42cEnergy ?? 0, eingespeist42cSpeicher: pollerDay.batteryTo42cEnergy ?? 0,
  } as any : null;
  const kennzahlen = berechneRueckblick(ebene, jahr, monat, sessions, heuteEintrag);

  // --- Verbrauchsaufteilung in Haushalt / Wärmepumpe / Auto (mit Autarkie) ---
  try {
    // Zeitbereich als Tage.
    const von = ebene === "jahr" ? `${jahr}-01-01` : `${jahr}-${String(monat + 1).padStart(2, "0")}-01`;
    const bisD = ebene === "jahr" ? new Date(jahr, 11, 31) : new Date(jahr, monat + 1, 0);
    const bis = `${bisD.getFullYear()}-${String(bisD.getMonth() + 1).padStart(2, "0")}-${String(bisD.getDate()).padStart(2, "0")}`;

    // Wärmepumpe: exakt aus WP-KPI (energieKwh gesamt, pvKwh davon aus PV).
    const wp = aggregateWpKpi(von, bis);
    // Warmwasser-Aufteilung (WP-Anteil vs. Heizstab vs. Solar).
    const ww = computeWwKpi(von, bis);
    const wpKwh = wp.energieKwh ?? 0;
    const wpAutark = wpKwh > 0 ? Math.min(100, (wp.pvKwh ?? 0) / wpKwh * 100) : 0;

    // Auto: exakt aus evcc-Sessions (geladene kWh + gewichteter Sonnenanteil).
    let autoKwh = 0, autoSonne = 0;
    // Sessions sind bereits global auf FLUX-Tage gefiltert (siehe oben).
    for (const s of sessions) {
      const d = new Date(s.created);
      const passt = ebene === "jahr" ? d.getFullYear() === jahr : (d.getFullYear() === jahr && d.getMonth() === monat);
      if (!passt) continue;
      autoKwh += s.chargedEnergy; autoSonne += s.chargedEnergy * ((s.solarPercentage ?? 0) / 100);
    }
    const autoAutark = autoKwh > 0 ? (autoSonne / autoKwh) * 100 : 0;

    // Einzelgrößen der Wärmepumpe (nach Betriebsmodus getrennt) und des Heizstabs.
    const wpHeizKwh = wp.energieHeizKwh ?? 0;      // WP für Heizen
    const wpWwKwh = wp.energieWwKwh ?? 0;          // WP für Warmwasser
    const heizstabWwKwh = ww.energieHeizstabKwh ?? 0; // Heizstab (eigener Zähler)
    const warmwasserKwh = wpWwKwh + heizstabWwKwh; // Warmwasser gesamt

    // PV-Deckung je WP-Betriebsart anteilig an der WP-Gesamt-PV-Deckung.
    const wpPv = wp.pvKwh ?? 0;
    const heizPv = wpKwh > 0 ? wpPv * (wpHeizKwh / wpKwh) : 0;
    const wpWwPv = wpKwh > 0 ? wpPv * (wpWwKwh / wpKwh) : 0;
    // Heizstab ohne eigene PV-Zuordnung: über die Gesamt-Autarkie genaehert.
    const gesamtAutarkie = kennzahlen.verbrauch > 0 ? kennzahlen.eigenverbrauch / kennzahlen.verbrauch : 0;
    const heizstabPv = heizstabWwKwh * gesamtAutarkie;
    const warmwasserPv = wpWwPv + heizstabPv;

    // Haushalt-Rest = Gesamt - Heizen - Warmwasser(inkl. Heizstab) - Auto.
    const haushaltKwh = Math.max(0, kennzahlen.verbrauch - wpHeizKwh - warmwasserKwh - autoKwh);
    const haushaltEigen = Math.max(0, kennzahlen.eigenverbrauch - heizPv - warmwasserPv - autoSonne);
    const aut = (eigen: number, kwh: number) => kwh > 0 ? Math.min(100, eigen / kwh * 100) : 0;

    kennzahlen.bereiche = {
      heizen: { kwh: wpHeizKwh, autarkie: aut(heizPv, wpHeizKwh) },
      warmwasser: {
        kwh: warmwasserKwh, autarkie: aut(warmwasserPv, warmwasserKwh),
        wpKwh: wpWwKwh, heizstabKwh: heizstabWwKwh,
      },
      auto: { kwh: autoKwh, autarkie: autoAutark },
      haushalt: { kwh: haushaltKwh, autarkie: aut(haushaltEigen, haushaltKwh) },
    };
  } catch { /* Bereiche optional */ }

  // Echte CO₂-Bilanz aus co2_log, falls für den Zeitraum aufgezeichnet.
  const prefix = ebene === "jahr" ? String(jahr) : `${jahr}-${String(monat + 1).padStart(2, "0")}`;
  const co2 = db.getCo2Summe(prefix);
  if (co2.punkte > 0) {
    // Beide Vermeidungen jetzt viertelstundengenau aus co2_log (Energie × echte
    // Netzintensität zum jeweiligen Zeitpunkt), nicht mehr über Durchschnitt:
    //   (1) Eigenverbrauch (PV-direkt + Speicher), (2) Einspeisung.
    // Fallback auf Ø-Intensität nur, falls für den Zeitraum noch kein viertel-
    // stündlicher Eigenverbrauch aufgezeichnet wurde (z. B. alter Backfill).
    const vermiedenEigenKg = co2.vermiedenEigenG > 0
      ? co2.vermiedenEigenG / 1000
      : (kennzahlen.eigenverbrauch * co2.schnittIntensitaet) / 1000;
    const vermiedenEinspeisungKg = co2.vermiedenEinspeisungG / 1000;
    kennzahlen.co2VermiedenKg = vermiedenEigenKg;
    kennzahlen.co2Geschaetzt = false;
    (kennzahlen as any).co2VermiedenEinspeisungKg = vermiedenEinspeisungKg;
    (kennzahlen as any).co2VermiedenGesamtKg = vermiedenEigenKg + vermiedenEinspeisungKg;
    (kennzahlen as any).co2NetzEmissionenKg = co2.emissionenG / 1000;
    (kennzahlen as any).co2SchnittIntensitaet = Math.round(co2.schnittIntensitaet);
  }
  res.json({ ok: true, jahre, kennzahlen });
});
// Luftsensor-Tagesverlauf (persistierte device_data) für einen Zeitbereich.
app.get("/api/air/verlauf", (req, res) => {
  const von = typeof req.query?.von === "string" ? req.query.von : "";
  const bis = typeof req.query?.bis === "string" ? req.query.bis : "";
  // Ersten Luftsensor nehmen (falls mehrere existieren: optional per sourceId).
  const wunschId = typeof req.query?.sourceId === "string" ? req.query.sourceId : "";
  const airSrc = getSources().find((s) => s.role === "airSensor" && (!wunschId || s.id === wunschId));
  if (!airSrc) return res.json({ ok: false, error: "Kein Luftsensor konfiguriert", punkte: [] });
  const rows = db.getDeviceData(airSrc.id, von, bis);
  // Nach Zeitpunkt gruppieren: je ts ein Objekt mit den vier Messwerten.
  const proTs = new Map<string, any>();
  for (const r of rows) {
    if (!proTs.has(r.ts)) proTs.set(r.ts, { ts: r.ts });
    proTs.get(r.ts)[r.label] = r.value;
  }
  const punkte = [...proTs.values()].sort((a, b) => a.ts.localeCompare(b.ts));
  res.json({ ok: true, sourceId: airSrc.id, label: airSrc.label, punkte });
});

// --- Prusa 3D-Drucker: Zustände + verlinkter Schalter (für Kachel) ---
app.get("/api/prusa/devices", (_req, res) => {
  const fullState = getState();
  const devices = getAllPrusaStates().map((st) => {
    const src = getSources().find((s) => s.id === st.sourceId);
    // Die Schaltbarkeit ist bereits im State-Objekt des Druckers hinterlegt
    // (switchable + switchVia + switchState), inkl. der Auflösung über eine
    // verlinkte Leistungsquelle (powerSourceId). Diese direkt nutzen.
    const stateSrc = fullState.sources?.find((x: any) => x.key === st.sourceId) as any;
    let switchSourceId: string | undefined;
    let switchState: boolean | null | undefined;
    if (stateSrc?.switchable && stateSrc?.switchVia) {
      switchSourceId = stateSrc.switchVia;
      switchState = stateSrc.switchState ?? null;
    }
    return { ...st, label: src?.label ?? st.sourceId, switchSourceId, switchState };
  });
  res.json({ ok: true, devices });
});

// --- Mitsubishi-Klimaanlagen: Zustände + Steuerung ---
app.get("/api/klima/devices", (_req, res) => {
  const devices = getAllAcStates().map((st) => {
    const src = getSources().find((s) => s.id === st.sourceId);
    return { ...st, label: src?.label ?? st.sourceId };
  });
  res.json({ ok: true, devices });
});
app.post("/api/klima/set", async (req, res) => {
  const { sourceId, feld, wert } = req.body ?? {};
  const src = getSources().find((s) => s.id === sourceId && s.role === "mitsubishiAc");
  if (!src) return res.status(400).json({ ok: false, error: "Klima-Quelle nicht gefunden" });
  const cfg = { extern: src.geraeteMqttExtern, host: src.geraeteMqttHost, port: src.geraeteMqttPort, topic: src.geraeteMqttTopic ?? "mitsubishi2mqtt" };
  let r: { ok: boolean; error?: string };
  if (feld === "power") {
    const cur = getAcState(src.id);
    r = acSetPower(cfg, wert === true || wert === "ON" || wert === "on", cur?.mode);
  } else if (feld === "mode") r = acSetMode(cfg, String(wert));
  else if (feld === "temp") r = acSetTemp(cfg, Number(wert));
  else if (feld === "fan") r = acSetFan(cfg, String(wert));
  else if (feld === "vane") r = acSetVane(cfg, String(wert));
  else if (feld === "wideVane") r = acSetWideVane(cfg, String(wert));
  else r = { ok: false, error: "Unbekanntes Feld" };
  res.json(r);
});

// --- SecuritySpy: Kameraliste + Live-Bild-Proxy ---
app.get("/api/securityspy/cameras", (_req, res) => {
  // Server-Infos je Quelle mitgeben (Name/Version), plus alle Kameras.
  const server: Record<string, unknown> = {};
  for (const s of getSources()) {
    if (s.role !== "securitySpy") continue;
    const snap = getSsSnapshot(s.id);
    if (snap) server[s.id] = { ok: snap.ok, serverName: snap.serverName, version: snap.version, error: snap.error };
  }
  res.json({ ok: true, cameras: getAllSsCameras(), server });
});
// Live-Bild einer Kamera proxen: die Zugangsdaten bleiben serverseitig, der
// Browser bekommt nur das JPEG. Aufruf: /api/securityspy/image?sourceId=..&cam=N
app.get("/api/securityspy/image", async (req, res) => {
  const sourceId = typeof req.query?.sourceId === "string" ? req.query.sourceId : "";
  const cam = Number(req.query?.cam);
  const src = getSources().find((s) => s.id === sourceId && s.role === "securitySpy");
  if (!src || !Number.isFinite(cam)) return res.status(400).end();
  const r = await fetchCameraImage({ host: src.ssHost ?? "", port: src.ssPort, user: src.ssUser, pass: src.ssPass }, cam);
  if (!r.ok || !r.data) return res.status(502).end();
  res.setHeader("Content-Type", r.contentType ?? "image/jpeg");
  res.setHeader("Cache-Control", "no-store");
  res.end(r.data);
});
// Live-MJPEG-Stream einer Kamera proxen. Aufruf: /api/securityspy/stream?sourceId=..&cam=N
app.get("/api/securityspy/stream", (req, res) => {
  const sourceId = typeof req.query?.sourceId === "string" ? req.query.sourceId : "";
  const cam = Number(req.query?.cam);
  const src = getSources().find((s) => s.id === sourceId && s.role === "securitySpy");
  if (!src || !Number.isFinite(cam)) return res.status(400).end();
  proxyCameraStream({ host: src.ssHost ?? "", port: src.ssPort, user: src.ssUser, pass: src.ssPass }, cam, res, req);
});
// Aufnahmenliste einer SecuritySpy-Quelle (optional gefiltert nach Kamera/Alter).
app.get("/api/securityspy/recordings", async (req, res) => {
  const sourceId = typeof req.query?.sourceId === "string" ? req.query.sourceId : "";
  const src = getSources().find((s) => s.id === sourceId && s.role === "securitySpy")
    ?? getSources().find((s) => s.role === "securitySpy");
  if (!src) return res.status(400).json({ ok: false, error: "Keine SecuritySpy-Quelle" });
  const cfg = { host: src.ssHost ?? "", port: src.ssPort, user: src.ssUser, pass: src.ssPass };
  const cam = req.query?.cam != null && req.query.cam !== "" ? Number(req.query.cam) : undefined;
  const tage = req.query?.tage != null ? Number(req.query.tage) : 7;
  let r: { ok: boolean; error?: string; recordings: unknown[] };
  if (cam != null) {
    r = await fetchRecordings(cfg, { cameraNum: cam, tage });
  } else {
    // "alle": jede bekannte Kamera einzeln abfragen und zusammenführen, weil
    // SecuritySpy ohne cameraNum keine zuverlässige Liste liefert.
    const snap = getSsSnapshot(src.id);
    const nummern = (snap?.cameras ?? []).map((c) => c.number);
    r = await fetchAllRecordings(cfg, nummern, { tage });
  }
  res.json({ ok: r.ok, error: r.error, sourceId: src.id, recordings: r.recordings });
});
// Eine Aufnahme abspielen/herunterladen (Proxy mit Range-Support fürs Spulen).
app.get("/api/securityspy/recording", (req, res) => {
  const sourceId = typeof req.query?.sourceId === "string" ? req.query.sourceId : "";
  const href = typeof req.query?.href === "string" ? req.query.href : "";
  const src = getSources().find((s) => s.id === sourceId && s.role === "securitySpy");
  if (!src || !href || !href.includes("getfile")) return res.status(400).end();
  proxyRecording({ host: src.ssHost ?? "", port: src.ssPort, user: src.ssUser, pass: src.ssPass }, href, res, req);
});

// --- Homematic CCU: Untergeräte-Liste + Datenpunkt schalten ---
app.get("/api/ccu/devices", (_req, res) => {
  // Untergeräte + Alarm-Zustand + Automatisierungen je CCU-Quelle.
  const alarmProQuelle: Record<string, unknown> = {};
  const autoProQuelle: Record<string, unknown> = {};
  for (const s of getSources()) {
    if (s.role !== "ccuHub") continue;
    const snap = getHubSnapshot(s.id);
    if (snap?.alarm) alarmProQuelle[s.id] = snap.alarm;
    if (snap?.automatisierungen) autoProQuelle[s.id] = snap.automatisierungen;
  }
  res.json({ ok: true, devices: getAllHubSubDevices(), alarm: alarmProQuelle, automatisierungen: autoProQuelle });
});
app.post("/api/ccu/switch", async (req, res) => {
  const { sourceId, iseId, wert } = req.body ?? {};
  const src = getSources().find((s) => s.id === sourceId && s.role === "ccuHub");
  if (!src) return res.status(400).json({ ok: false, error: "CCU-Quelle nicht gefunden" });
  if (typeof iseId !== "string") return res.status(400).json({ ok: false, error: "iseId erwartet" });
  // wert: boolean (Schalter), Zahl 0..100 (Rollladen/Dimmer-Position), "stop"
  // oder Schloss-Zielstatus LOCKED/UNLOCKED/OPEN (HmIP-DLD, als String durchreichen).
  let w: number | boolean | string;
  if (wert === "stop") w = "stop";
  else if (typeof wert === "boolean") w = wert;
  else if (wert === "true") w = true;
  else if (wert === "false") w = false;
  else if (typeof wert === "string" && ["LOCKED", "UNLOCKED", "OPEN"].includes(wert.toUpperCase())) w = wert.toUpperCase();
  else w = Number(wert);
  const r = await schalteHub({ hubTyp: src.hubTyp, host: src.ccuHost ?? "", port: src.ccuPort, hcuAuthToken: src.hcuAuthToken, hcuSgtin: src.hcuSgtin, hcuDoorLockPin: src.hcuDoorLockPin }, iseId, w);
  res.json(r);
});
// Homematic Alarm-Modus setzen (unscharf/anwesenheit/vollschutz).
app.post("/api/ccu/alarm", async (req, res) => {
  const { sourceId, modus } = req.body ?? {};
  const src = getSources().find((s) => s.id === sourceId && s.role === "ccuHub");
  if (!src) return res.status(400).json({ ok: false, error: "CCU-Quelle nicht gefunden" });
  if (modus !== "unscharf" && modus !== "anwesenheit" && modus !== "vollschutz") {
    return res.status(400).json({ ok: false, error: "modus muss unscharf|anwesenheit|vollschutz sein" });
  }
  const r = await setAlarmModus({ hubTyp: src.hubTyp, host: src.ccuHost ?? "", port: src.ccuPort, hcuAuthToken: src.hcuAuthToken, hcuSgtin: src.hcuSgtin }, modus);
  res.json(r);
});
// Sirene manuell auslösen/beenden (sicherheitskritisch – Frontend fragt nach).
app.post("/api/ccu/sirene", async (req, res) => {
  const { sourceId, ausloesen } = req.body ?? {};
  const src = getSources().find((s) => s.id === sourceId && s.role === "ccuHub");
  if (!src) return res.status(400).json({ ok: false, error: "CCU-Quelle nicht gefunden" });
  const r = await loeseSirenAus({ hubTyp: src.hubTyp, host: src.ccuHost ?? "", port: src.ccuPort, hcuAuthToken: src.hcuAuthToken, hcuSgtin: src.hcuSgtin }, !!ausloesen);
  res.json(r);
});

// --- Wasserverbrauch ---
app.get("/api/wasser/stand", (_req, res) => {
  const r = db.getLetzterWasserStand();
  res.json(r ?? { ts: null, stand: null });
});
app.get("/api/wasser/tag", (req, res) => {
  const date = typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
    ? req.query.date : isoToday();
  const { von, bis } = db.dayBounds(date);
  const values = new Array(96).fill(0);
  for (const r of db.getWasserViertelstunden(von, bis)) {
    const [h, m] = r.ts.slice(11).split(":").map(Number);
    let idx = Math.round((h * 60 + m) / 15) - 1;
    if (idx < 0) idx = 95;
    if (idx >= 0 && idx < 96) values[idx] = r.liter;
  }
  res.json({ date, values, summe: values.reduce((a, b) => a + b, 0) });
});

app.get("/api/wasser/monat", (req, res) => {
  const month = typeof req.query.month === "string" && /^\d{4}-\d{2}$/.test(req.query.month)
    ? req.query.month : isoToday().slice(0, 7);
  const von = `${month}-01T00:00`;
  const bis = `${month}-31T23:59`;
  const tage = db.getWasserTagesverbrauch(von, bis);
  // Zeitversionierte Wasserkosten: die zum Monatsersten gültige Periode.
  const s = db.effectiveSettings(`${month}-01`);
  const preisProM3 = (s.wasserFrischEuroM3 ?? 0) + (s.wasserAbwasserEuroM3 ?? 0);
  const daysInMonth = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
  const grundpreisProTag = (s.wasserGrundpreisMonat ?? 0) / daysInMonth;
  const rows = tage.map((t) => {
    const m3 = t.liter / 1000;
    const verbrauchskosten = m3 * preisProM3;
    return { tag: t.tag, liter: t.liter, kosten: verbrauchskosten + grundpreisProTag, verbrauchskosten, grundpreis: grundpreisProTag };
  });
  res.json({ month, rows, preisFrisch: s.wasserFrischEuroM3, preisAbwasser: s.wasserAbwasserEuroM3, grundpreisMonat: s.wasserGrundpreisMonat });
});

// Spotpreise eines Tages liefern. ?date=YYYY-MM-DD (Default: heute).
// Sind die Daten noch nicht gespeichert, wird einmalig versucht, sie zu holen.
app.get("/api/spotpreise", async (req, res) => {
  const date =
    typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
      ? req.query.date
      : isoToday();
  let rec = db.getSpotpreise(date);
  if (!rec || rec.prices.length === 0) {
    rec = await fetchSpotpreise(date);
  }
  res.json({ ...(rec ?? { date, prices: [], fetched: "" }), sourceUrl: spotSourceUrl(date) });
});
// Liste der Tage, für die Preise vorliegen (z.B. zum Markieren im Kalender)
app.get("/api/spotpreise/dates", (_req, res) =>
  res.json(db.getSpotpreisDates())
);

// Spätestes verfügbares Börsenpreis-Datum (für die Folgetag-Navigation).
app.get("/api/spotpreise/latest", (_req, res) =>
  res.json({ latest: db.getSpotpreisLatest() })
);

// Viertelstunden-Energiewerte eines Tages (?date=YYYY-MM-DD, Default heute).
app.get("/api/viertelstunden", (req, res) => {
  const date =
    typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
      ? req.query.date
      : isoToday();
  // Slots des Tages: erstes Intervall endet 00:15, letztes (23:45–00:00)
  // endet am Folgetag um 00:00.
  const { von, bis } = db.dayBounds(date);
  const rows = db.getViertelstunden(von, bis);
  // Laufende (noch nicht abgeschlossene) Viertelstunde ergänzen, falls der
  // angefragte Tag heute ist – so ist der angefangene Slot im Tagesverlauf
  // sichtbar (analog zu PV-Ertrag und Verbrauchern). Der Wert steht noch nicht
  // in der DB (wird erst beim VS-Wechsel geschrieben).
  if (date === isoToday()) {
    const cur = currentViertelstunde();
    if (cur) {
      // Falls durch Timing bereits ein Eintrag mit diesem Zeitstempel existiert,
      // nicht doppeln.
      if (!rows.some((r) => r.ts === cur.ts)) rows.push(cur);
    }
  }
  res.json(rows);
});

// Diagnose: zeigt, warum der laufende Viertelstunden-Slot ggf. (noch) nicht
// geliefert wird (Zwischenwerte + Grund).
app.get("/api/viertelstunden/debug", (_req, res) => {
  res.json(computeCurrentViertelstunde().debug);
});

// Energy-Sharing-Modus setzen (statisch/dynamisch).
app.post("/api/sharing/config", (req, res) => {
  const { mode } = req.body ?? {};
  if (mode === "statisch" || mode === "dynamisch") {
    saveEnergySettings({ sharingMode: mode });
  }
  res.json({ ok: true });
});

// Abnehmer lesen.
app.get("/api/abnehmer", (_req, res) => res.json(db.loadAbnehmer()));
// Abnehmer speichern (komplette Liste; Quoten werden auf Summe ≤ 100 gedeckelt).
app.post("/api/abnehmer", (req, res) => {
  const list = req.body?.abnehmer;
  if (Array.isArray(list)) {
    db.saveAbnehmer(list);
    res.json({ ok: true, abnehmer: db.loadAbnehmer(true) });
  } else {
    res.status(400).json({ ok: false, error: "abnehmer-Array erwartet" });
  }
});

// --- Senken (emulierter Shelly Pro 3EM) ---
// Senken-Konfiguration lesen (inkl. verfügbarer Netz-Quellen für die Auswahl).
app.get("/api/sinks", (_req, res) => {
  const netzQuellen = getSources()
    .filter((src) => src.role === "grid")
    .map((src) => ({ id: src.id, label: src.label, enabled: src.enabled }));
  // Alle Quellen mit Leistungswert – für frei konfigurierbare Offsets einer Senke.
  const alleQuellen = getSources()
    .filter((src) => src.role !== "helper" && src.role !== "info" && src.role !== "waterTank")
    .map((src) => ({ id: src.id, label: src.label, role: src.role, enabled: src.enabled }));
  res.json({
    sinks: getSinks(),
    status: getSinkStatus(),
    netzQuellen,
    alleQuellen,
    formulaVariables: sinkFormulaVariables(),
    ctBalancer: getCtBalancerSnapshot(),
  });
});

// Formel einer Senke prüfen + Live-Wert berechnen (für die Vorschau im Editor).
app.post("/api/sinks/formula/check", (req, res) => {
  const formula = typeof req.body?.formula === "string" ? req.body.formula : "";
  const baseSourceId = typeof req.body?.baseSourceId === "string" ? req.body.baseSourceId : undefined;
  res.json(evalSinkFormula(formula, baseSourceId));
});
// Senken speichern (komplette Liste).
app.post("/api/sinks", (req, res) => {
  const list = req.body?.sinks;
  if (Array.isArray(list)) {
    setSinks(list);
    res.json({ ok: true, sinks: getSinks() });
  } else {
    res.status(400).json({ ok: false, error: "sinks-Array erwartet" });
  }
});

// --- EEBUS: Empfang von Steuerbefehlen einer Steuerbox (§14a/§9) ---
app.get("/api/eebus/state", (_req, res) => {
  res.json({ ok: true, state: getEebusState() });
});
app.get("/api/eebus/log", (req, res) => {
  const limit = Number(req.query?.limit ?? 200) || 200;
  res.json({ ok: true, log: getEebusLog(limit) });
});
app.post("/api/eebus/log/clear", (_req, res) => {
  clearEebusLog();
  res.json({ ok: true });
});
app.post("/api/eebus/config", (req, res) => {
  const b = req.body ?? {};
  const cfg: any = {};
  if (typeof b.enabled === "boolean") cfg.enabled = b.enabled;
  if (typeof b.steuerboxSki === "string") cfg.steuerboxSki = b.steuerboxSki.trim() || null;
  if (typeof b.eigenerSki === "string") cfg.eigenerSki = b.eigenerSki.trim() || null;
  if (b.lpcFailsafe && typeof b.lpcFailsafe === "object") cfg.lpcFailsafe = { wert: Number(b.lpcFailsafe.wert) || 0, dauerSek: Number(b.lpcFailsafe.dauerSek) || 7200 };
  if (b.lppFailsafe && typeof b.lppFailsafe === "object") cfg.lppFailsafe = { wert: Number(b.lppFailsafe.wert) || 0, dauerSek: Number(b.lppFailsafe.dauerSek) || 7200 };
  const st = setEebusConfig(cfg);
  db.setSettingRaw("eebusConfig", serializeEebusConfig());
  res.json({ ok: true, state: st });
});
// Simulator-Eingang (für Tests ohne echte Steuerbox).
app.post("/api/eebus/simulate", (req, res) => {
  const kind = String(req.body?.kind ?? "").trim();
  const useCase = (req.body?.useCase === "lpp" ? "lpp" : "lpc");
  const wert = Number(req.body?.wert) || 0;
  const dauerSek = req.body?.dauerSek == null ? null : (Number(req.body.dauerSek) || 0);
  if (!kind) return res.status(400).json({ ok: false, error: "kind erwartet" });
  simulateEvent(kind, useCase, wert, dauerSek);
  res.json({ ok: true, state: getEebusState() });
});
// Ingest-Endpunkt: der EEBUS-Sidecar meldet hier empfangene Steuerbefehle.
// Dies ist die interne Empfangsschnittstelle, die der Go-Sidecar bedient.
app.post("/api/eebus/ingest", (req, res) => {
  const b = req.body ?? {};
  const kind = String(b.kind ?? "").trim();
  const useCase = b.useCase === "lpp" ? "lpp" : "lpc";
  const wert = Number(b.wert) || 0;
  const dauerSek = b.dauerSek == null ? null : (Number(b.dauerSek) || 0);
  try {
    switch (kind) {
      case "limit": applyIncomingLimit(useCase, !!b.aktiv, wert, dauerSek); break;
      case "failsafe": applyIncomingFailsafe(useCase, wert, dauerSek ?? 7200); break;
      case "heartbeat": applyIncomingHeartbeat(); break;
      case "connect": setConnectionState(true, typeof b.ski === "string" ? b.ski : undefined); break;
      case "disconnect": setConnectionState(false); break;
      case "own": if (typeof b.ownSki === "string") setEigenerSki(b.ownSki); break;
      default: return res.status(400).json({ ok: false, error: "unbekanntes kind" });
    }
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ ok: false, error: e?.message ?? String(e) });
  }
});
// Status des Sidecars abfragen (eigener SKI, Verbindungszustand) – wird an den
// Sidecar durchgereicht, sofern er läuft.
app.get("/api/eebus/sidecar/status", async (_req, res) => {
  try {
    const r = await fetch(`${getSidecarHttp()}/status`, { signal: AbortSignal.timeout(3000) });
    const d = await r.json();
    res.json({ ok: true, sidecar: d, running: true });
  } catch {
    res.json({ ok: true, running: false });
  }
});
// SKI der Steuerbox an den Sidecar weiterreichen.
app.post("/api/eebus/sidecar/config", async (req, res) => {
  const remoteSki = typeof req.body?.remoteSki === "string" ? req.body.remoteSki.trim() : "";
  if (typeof req.body?.sidecarHttp === "string" && req.body.sidecarHttp.trim()) setSidecarHttp(req.body.sidecarHttp.trim());
  try {
    const r = await fetch(`${getSidecarHttp()}/config`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ remoteSki }),
      signal: AbortSignal.timeout(3000),
    });
    const d = await r.json();
    res.json({ ok: true, sidecar: d });
  } catch (e: any) {
    res.status(502).json({ ok: false, error: `Sidecar nicht erreichbar: ${e?.message ?? e}` });
  }
});

// --- §9-Umsetzung (LPP-Einspeisedrosselung, Live-Regelung mehrerer WR) ---
app.get("/api/lppcontrol/config", (_req, res) => {
  res.json({ ok: true, config: getLppControlConfig(), log: getLppControlLog(100), regel: getLppRegelStatus() });
});
app.post("/api/lppcontrol/config", (req, res) => {
  const b = req.body ?? {};
  const patch: any = {};
  for (const k of ["enabled", "scharf", "persistent"] as const) if (typeof b[k] === "boolean") patch[k] = b[k];
  for (const k of ["reserveW", "regelIntervalSek"] as const) if (b[k] != null && Number.isFinite(Number(b[k]))) patch[k] = Number(b[k]);
  if (Array.isArray(b.inverter)) patch.inverter = b.inverter;
  const cfg = setLppControlConfig(patch);
  db.setSettingRaw("lppControlConfig", serializeLppControlConfig());
  res.json({ ok: true, config: cfg });
});
// Test-Schreibvorgang für einen bestimmten WR (respektiert Dry-Run/Scharf).
app.post("/api/lppcontrol/test", async (req, res) => {
  const invId = typeof req.body?.invId === "string" ? req.body.invId : "";
  const prozent = Number(req.body?.prozent);
  if (!invId || !Number.isFinite(prozent)) return res.status(400).json({ ok: false, error: "invId und prozent erwartet" });
  const r = await testInverterWrite(invId, prozent);
  res.json(r);
});
// Steuerbare Wechselrichter automatisch aus den Quellen erkennen (Vorschlag).
app.get("/api/lppcontrol/erkennen", (_req, res) => {
  const vorschlag = erkenneInverterAusQuellen(getSources());
  res.json({ ok: true, inverter: vorschlag });
});

// --- Anomalie-Erkennung (eigenständiges Subsystem) ---
app.get("/api/anomalie/status", (_req, res) => {
  // Objektlisten für die Konfigurations-UI: überwachbare Verbraucher (für
  // Baseline-Übersteuerung und Urlaubs-Auswahl) und Wasserzähler.
  const verbraucher = getSources()
    .filter((s) => s.role === "consumer" && s.enabled !== false)
    .map((s) => ({ id: s.id, label: s.label }));
  const wasserzaehler = getSources()
    .filter((s) => s.role === "water" && s.enabled !== false)
    .map((s) => ({ id: s.id, label: s.label }));
  res.json({
    ok: true,
    status: getAnomalieStatus(),
    config: getAnomalieConfig(),
    historie: getAnomalieHistorie(100),
    objekte: { verbraucher, wasserzaehler },
    baselineTransparenz: getBaselineTransparenz(verbraucher),
    feedbackProtokoll: getAnomalieFeedbackProtokoll(50),
    vorschlaege: getAnomalieVorschlaege(),
  });
});
// Stufe 4: einen Verbesserungsvorschlag per Ein-Klick übernehmen.
app.post("/api/anomalie/vorschlag", (req, res) => {
  const id = req.body?.id;
  if (typeof id !== "string") return res.status(400).json({ ok: false, error: "id erwartet" });
  const ok = wendeVorschlagAn(id);
  res.json({ ok, config: getAnomalieConfig(), vorschlaege: getAnomalieVorschlaege() });
});
app.post("/api/anomalie/config", (req, res) => {
  const b = req.body ?? {};
  const cur = getAnomalieConfig();
  const next = { ...cur };
  if (typeof b.enabled === "boolean") next.enabled = b.enabled;
  if (b.vorschlagSchwelle != null && Number.isFinite(Number(b.vorschlagSchwelle))) next.vorschlagSchwelle = Math.max(2, Number(b.vorschlagSchwelle));
  if (Array.isArray(b.detektoren)) {
    next.detektoren = cur.detektoren.map((d) => {
      const patch = b.detektoren.find((x: any) => x?.id === d.id);
      if (!patch) return d;
      return {
        ...d,
        enabled: typeof patch.enabled === "boolean" ? patch.enabled : d.enabled,
        params: { ...d.params, ...(patch.params && typeof patch.params === "object" ? patch.params : {}) },
        ignoriert: Array.isArray(patch.ignoriert) ? patch.ignoriert.filter((s: any) => typeof s === "string") : d.ignoriert,
        erzwungen: Array.isArray(patch.erzwungen) ? patch.erzwungen.filter((s: any) => typeof s === "string") : d.erzwungen,
        urlaubStart: patch.urlaubStart !== undefined ? (typeof patch.urlaubStart === "string" ? patch.urlaubStart : null) : d.urlaubStart,
        urlaubEnde: patch.urlaubEnde !== undefined ? (typeof patch.urlaubEnde === "string" ? patch.urlaubEnde : null) : d.urlaubEnde,
        ueberwachteVerbraucher: Array.isArray(patch.ueberwachteVerbraucher) ? patch.ueberwachteVerbraucher.filter((s: any) => typeof s === "string") : d.ueberwachteVerbraucher,
        ueberwacheWasser: typeof patch.ueberwacheWasser === "boolean" ? patch.ueberwacheWasser : d.ueberwacheWasser,
        ueberwachteHue: Array.isArray(patch.ueberwachteHue) ? patch.ueberwachteHue.filter((s: any) => typeof s === "string") : d.ueberwachteHue,
      };
    });
  }
  saveAnomalieConfig(next);
  res.json({ ok: true, config: getAnomalieConfig() });
});
app.post("/api/anomalie/quittieren", (req, res) => {
  const id = req.body?.id;
  if (typeof id !== "string") return res.status(400).json({ ok: false, error: "id erwartet" });
  const ok = quittiereAnomalie(id);
  res.json({ ok, status: getAnomalieStatus() });
});
// Feedback zu einer Anomalie geben (Stufe 3): "richtig" | "unwichtig" | "fehlalarm".
// Quittiert zugleich, wenn die Anomalie noch aktiv ist. Funktioniert auch für
// bereits beendete Anomalien (in der Historie).
app.post("/api/anomalie/feedback", (req, res) => {
  const id = req.body?.id;
  const feedback = req.body?.feedback;
  if (typeof id !== "string") return res.status(400).json({ ok: false, error: "id erwartet" });
  if (feedback !== "richtig" && feedback !== "unwichtig" && feedback !== "fehlalarm") {
    return res.status(400).json({ ok: false, error: "feedback muss richtig|unwichtig|fehlalarm sein" });
  }
  const ok = bewerteAnomalie(id, feedback);
  res.json({ ok, status: getAnomalieStatus(), historie: getAnomalieHistorie(100), feedbackProtokoll: getAnomalieFeedbackProtokoll(50) });
});

// --- §14a-Überwachung (LPC): SteuVE-Bezug gegen Limit prüfen (nur Anzeige) ---
app.get("/api/lpcmonitor/config", (_req, res) => {
  const est = getEebusState();
  res.json({
    ok: true,
    config: getLpcMonitorConfig(),
    status: getLpcMonitorStatus(est.lpc.aktiv, est.lpc.wert),
    log: getLpcMonitorLog(100),
  });
});
app.post("/api/lpcmonitor/config", (req, res) => {
  const b = req.body ?? {};
  const patch: any = {};
  if (typeof b.enabled === "boolean") patch.enabled = b.enabled;
  if (b.warnschwelleProzent != null && Number.isFinite(Number(b.warnschwelleProzent))) patch.warnschwelleProzent = Number(b.warnschwelleProzent);
  if (Array.isArray(b.steuve)) {
    patch.steuve = b.steuve
      .filter((s: any) => s && typeof s.sourceId === "string")
      .map((s: any) => ({ id: String(s.id ?? `steuve_${Math.random().toString(36).slice(2, 8)}`), name: String(s.name ?? ""), sourceId: String(s.sourceId) }));
  }
  const cfg = setLpcMonitorConfig(patch);
  db.setSettingRaw("lpcMonitorConfig", serializeLpcMonitorConfig());
  res.json({ ok: true, config: cfg });
});

// --- extHems: Datenbereitstellung an externe HEMS ---
// Kuratierte Liste der bereitstellbaren Größen (für die Auswahl im Frontend).
app.get("/api/exthems/groessen", (_req, res) => {
  res.json({ ok: true, groessen: HEMS_GROESSEN, variablen: EXTHEMS_VARIABLE_NAMEN });
});
// Prüft eine benutzerdefinierte Formel-Größe gegen die erlaubten Variablen.
app.post("/api/exthems/formel/check", (req, res) => {
  const formel = typeof req.body?.formel === "string" ? req.body.formel : "";
  const r = validateFormula(formel, EXTHEMS_VARIABLE_NAMEN);
  res.json(r);
});
// Generiert die verständliche Schnittstellenbeschreibung für eine Senke (per
// gepostetem Sink-Objekt, damit auch ungespeicherte Entwürfe beschreibbar sind).
app.post("/api/exthems/beschreibung", (req, res) => {
  const sink = req.body?.sink;
  if (!sink || typeof sink !== "object") {
    return res.status(400).json({ ok: false, error: "sink-Objekt erwartet" });
  }
  try {
    res.json({ ok: true, text: beschreibungFuerSenke(sink) });
  } catch (e: any) {
    res.status(500).json({ ok: false, error: e?.message ?? String(e) });
  }
});

// Schaltet den CT-Ausfade-Modus (AC-Speicher sanft auf 0) sofort, ohne die ganze
// Senke neu speichern zu müssen – für den Schalter auf der Senkenseite.
app.post("/api/sinks/ctfade", (req, res) => {
  const on = req.body?.on === true;
  const ok = setCtFadeout(on);
  res.json({ ok, fadeout: on });
});

// Schaltet den CT-Modus "kein AC-Laden" (CT-Wert auf >= 0 begrenzen) sofort.
app.post("/api/sinks/ctnoac", (req, res) => {
  const on = req.body?.on === true;
  const ok = setCtNoAcCharge(on);
  res.json({ ok, noAcCharge: on });
});
// Schaltet den CT-Modus "kein AC-Entladen" (CT-Wert auf <= 0 begrenzen) sofort.
app.post("/api/sinks/ctnoacdischarge", (req, res) => {
  const on = req.body?.on === true;
  const ok = setCtNoAcDischarge(on);
  res.json({ ok, noAcDischarge: on });
});

// Einmalige Registrierung eines CT002/CT003 in der Marstek-Cloud. Die
// Zugangsdaten (mailbox/password) kommen NUR in diesem Request und werden
// weder geloggt noch gespeichert. Bei Erfolg wird die erzeugte/gefundene CT-MAC
// in die betreffende Senke übernommen (sinkId), damit der Emulator sich mit
// derselben Identität meldet, die die Cloud kennt.
app.post("/api/sinks/register-ct", async (req, res) => {
  const mailbox = String(req.body?.mailbox ?? "").trim();
  const password = String(req.body?.password ?? "");
  const deviceType = req.body?.deviceType === "ct003" ? "ct003" : "ct002";
  const sinkId = typeof req.body?.sinkId === "string" ? req.body.sinkId : undefined;
  if (!mailbox || !password) {
    return res.status(400).json({ ok: false, error: "Mailbox und Passwort sind erforderlich." });
  }
  try {
    const result = await registerCtDevice({ mailbox, password, deviceType });
    // Bei Erfolg CT-MAC in die Senke übernehmen (falls sinkId übergeben).
    if (result.ok && result.ctMac && sinkId) {
      const sinks = getSinks().map((s: any) =>
        s.id === sinkId ? { ...s, ctMac: result.ctMac } : s
      );
      setSinks(sinks);
    }
    // Zugangsdaten NICHT loggen – nur das Ergebnis (ohne Klartext-Credentials).
    db.addLog(db.LOG_LEVELS.info, "marstek-cloud",
      `CT-Registrierung ${deviceType}: ${result.ok ? "OK" : "fehlgeschlagen"}${result.alreadyExisted ? " (bereits vorhanden)" : ""}`);
    res.json(result);
  } catch (e: any) {
    db.addLog(db.LOG_LEVELS.warn, "marstek-cloud", `CT-Registrierung fehlgeschlagen: ${e?.message ?? e}`);
    res.status(400).json({ ok: false, error: e?.message ?? "Registrierung fehlgeschlagen" });
  }
});

// Emulierter Shelly Pro 3EM (Gen2 RPC): liefert die momentane Wirkleistung
// einer Senke unter /sink/:id/rpc/EM.GetStatus, feldidentisch zum echten Gerät.
// total_act_power positiv = Bezug (vom Speicher auszuregeln).
function shellyEmStatus(power: number) {
  // Gleichmäßig auf drei Phasen aufgeteilt, wie es ein 3EM bei symmetrischer
  // Last melden würde. Spannung/Frequenz als plausible Festwerte.
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const pPh = power / 3;
  const voltage = 230.0;
  const pf = 1.0;
  const iPh = r3(Math.abs(pPh) / voltage); // Strombetrag je Phase
  const phase = (p: number) => ({
    current: iPh,
    voltage: voltage,
    act_power: r1(p),
    aprt_power: r1(Math.abs(p)),
    pf: pf,
    freq: 50.0,
  });
  const a = phase(pPh), b = phase(pPh), c = phase(pPh);
  return {
    id: 0,
    a_current: a.current,
    a_voltage: a.voltage,
    a_act_power: a.act_power,
    a_aprt_power: a.aprt_power,
    a_pf: a.pf,
    a_freq: a.freq,
    b_current: b.current,
    b_voltage: b.voltage,
    b_act_power: b.act_power,
    b_aprt_power: b.aprt_power,
    b_pf: b.pf,
    b_freq: b.freq,
    c_current: c.current,
    c_voltage: c.voltage,
    c_act_power: c.act_power,
    c_aprt_power: c.aprt_power,
    c_pf: c.pf,
    c_freq: c.freq,
    n_current: null,
    total_current: r3(Math.abs(power) / voltage),
    total_act_power: Math.round(power * 1000) / 1000,
    total_aprt_power: r3(Math.abs(power)),
    user_calibrated_phase: [],
  };
}
// Gen2 RPC-Form: /sink/:id/rpc/EM.GetStatus  (echtes Gerät: ...?id=0)
app.get("/sink/:id/rpc/EM.GetStatus", (req, res) => {
  const power = getSinkOutputPower(req.params.id);
  if (power == null) return res.status(404).json({ error: "unknown sink" });
  res.json(shellyEmStatus(power));
});
// Generische RPC-URL mit ?method=EM.GetStatus (alternative Aufrufform).
app.get("/sink/:id/rpc", (req, res) => {
  const power = getSinkOutputPower(req.params.id);
  if (power == null) return res.status(404).json({ error: "unknown sink" });
  res.json(shellyEmStatus(power));
});

// Energy-Sharing-Analyse eines Tages, basierend auf den Abnehmern.
app.get("/api/sharing", (req, res) => {
  const date =
    typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
      ? req.query.date
      : isoToday();
  const s = db.loadSettings();
  // Auch deaktivierte Abnehmer mit aufgezeichneten Werten, damit vergangene Tage
  // vollständig bleiben. Die Oberfläche kennzeichnet sie als inaktiv.
  const abnehmer = db.loadAbnehmer(true);
  const slots = computeSharingDay(date, abnehmer, s.sharingMode);
  const abnehmerQuellen = new Set(abnehmer.map((a) => a.sourceId));
  // §42c-Quellen mit Rolle (für Anzeige in der Abnehmerliste).
  const quellen = getSources()
    .filter((src) => is42cRole(src.role) && abnehmerQuellen.has(src.id))
    .map((src) => ({
      id: src.id,
      label: src.label,
      enabled: src.enabled,
      role: src.role,
    }));
  res.json({ date, mode: s.sharingMode, abnehmer, quellen, slots });
});

// Verbraucher-Tagesverlauf: 96 Viertelstundenwerte (kWh) eines Geräts für einen Tag.
app.get("/api/consumer/:id/day", (req, res) => {
  const id = req.params.id;
  const date =
    typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
      ? req.query.date
      : isoToday();
  const { von, bis } = db.dayBounds(date);
  const rows = db.getConsumerViertelstunden(id, von, bis);
  const values = new Array(96).fill(0);
  for (const r of rows) {
    const t = r.ts.slice(11); // HH:MM
    const [h, m] = t.split(":").map(Number);
    let idx = Math.round((h * 60 + m) / 15) - 1; // Ende-Zeitstempel -> Slot-Index
    if (idx < 0) idx = 95;
    if (idx >= 0 && idx < 96) values[idx] = r.verbrauch;
  }
  const src = getSources().find((s) => s.id === id);
  const bidirectional = src?.role === "acBattery" || src?.role === "batteryOut";
  // Laufende (angefangene) Viertelstunde ergänzen, falls der angefragte Tag heute
  // ist: Der bisher aufgelaufene Verbrauch dieses Slots steht noch nicht in der
  // DB (wird erst beim VS-Wechsel geschrieben), soll aber schon sichtbar sein.
  if (date === isoToday()) {
    const cur = getConsumerCurrentSlot(id);
    if (cur.slotIndex >= 0 && cur.slotIndex < 96 && cur.kwh > 0) {
      values[cur.slotIndex] = cur.kwh;
    }
  }
  const summe = values.reduce((a, b) => a + b, 0);

  // Bidirektionale Speicher: zusätzlich die Einspeise-Serie (unter "<id>::feedin")
  // laden, damit Bezug und Einspeisung getrennt dargestellt werden können.
  let feedinValues: number[] | undefined;
  let feedinSumme: number | undefined;
  if (bidirectional) {
    const fid = `${id}::feedin`;
    feedinValues = new Array(96).fill(0);
    for (const r of db.getConsumerViertelstunden(fid, von, bis)) {
      const [h, m] = r.ts.slice(11).split(":").map(Number);
      let idx = Math.round((h * 60 + m) / 15) - 1;
      if (idx < 0) idx = 95;
      if (idx >= 0 && idx < 96) feedinValues[idx] = r.verbrauch;
    }
    if (date === isoToday()) {
      const cur = getConsumerCurrentSlot(fid);
      if (cur.slotIndex >= 0 && cur.slotIndex < 96 && cur.kwh > 0) feedinValues[cur.slotIndex] = cur.kwh;
    }
    feedinSumme = feedinValues.reduce((a, b) => a + b, 0);
  }

  res.json({
    id,
    date,
    label: src?.label ?? id,
    icon: src?.icon ?? null,
    room: src?.room ?? null,
    values,
    summe,
    bidirectional,
    feedinValues,
    feedinSumme,
  });
});

// Aggregierter Verbrauch EINES Geräts über Monat oder Jahr.
//  gran=monat: Balken je Kalendertag des Monats von `date` (YYYY-MM-..).
//  gran=jahr:  Balken je Kalendermonat des Jahres von `date` (YYYY-..).
// Liefert die Balken (bucket + kWh) und die Gesamtsumme über den Zeitraum.
app.get("/api/consumer/:id/range", (req, res) => {
  const id = req.params.id;
  const gran = req.query.gran === "jahr" ? "jahr" : "monat";
  const date =
    typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
      ? req.query.date
      : isoToday();
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  let vonDate: string, bisDate: string, by: "tag" | "monat";
  if (gran === "jahr") {
    vonDate = `${year}-01-01`;
    bisDate = `${year}-12-31`;
    by = "monat";
  } else {
    const p = (n: number) => String(n).padStart(2, "0");
    const lastDay = new Date(year, month, 0).getDate();
    vonDate = `${year}-${p(month)}-01`;
    bisDate = `${year}-${p(month)}-${p(lastDay)}`;
    by = "tag";
  }
  const von = db.dayBounds(vonDate).von;
  const bis = db.dayBounds(bisDate).bis;
  const rows = db.getConsumerBuckets(id, von, bis, by);
  const map: Record<string, number> = {};
  for (const r of rows) map[r.bucket] = r.kwh;

  // Bidirektionale Speicher: zusätzlich die Einspeise-/Entlade-Serie (::feedin)
  // aggregieren, damit im Monats-/Jahreschart nicht nur der Ladevorgang, sondern
  // auch die Entladung sichtbar ist.
  const src = getSources().find((s) => s.id === id);
  const bidirectional = src?.role === "acBattery" || src?.role === "batteryOut";
  const feedinMap: Record<string, number> = {};
  if (bidirectional) {
    for (const r of db.getConsumerBuckets(`${id}::feedin`, von, bis, by)) feedinMap[r.bucket] = r.kwh;
  }

  // Vollständige, lückenlose Bucket-Liste erzeugen (Tage bzw. Monate ohne Daten
  // als 0), damit das Balkendiagramm eine feste Achse hat.
  const buckets: Array<{ bucket: string; label: string; kwh: number; feedin?: number }> = [];
  const p = (n: number) => String(n).padStart(2, "0");
  if (gran === "jahr") {
    const names = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
    for (let mo = 1; mo <= 12; mo++) {
      const key = `${year}-${p(mo)}`;
      buckets.push({ bucket: key, label: names[mo - 1], kwh: map[key] ?? 0, ...(bidirectional ? { feedin: feedinMap[key] ?? 0 } : {}) });
    }
  } else {
    const lastDay = new Date(year, month, 0).getDate();
    for (let d = 1; d <= lastDay; d++) {
      const key = `${year}-${p(month)}-${p(d)}`;
      buckets.push({ bucket: key, label: String(d), kwh: map[key] ?? 0, ...(bidirectional ? { feedin: feedinMap[key] ?? 0 } : {}) });
    }
  }
  const summe = buckets.reduce((a, b) => a + b.kwh, 0);
  const feedinSumme = bidirectional ? buckets.reduce((a, b) => a + (b.feedin ?? 0), 0) : undefined;
  res.json({ id, gran, date, label: src?.label ?? id, bidirectional, buckets, summe, feedinSumme });
});


// Liefert je Gerät eine Reihe mit 96 Viertelstundenwerten (kWh) plus Label/Icon.
app.get("/api/room/day", (req, res) => {
  const room = typeof req.query.room === "string" ? req.query.room : "";
  const date =
    typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
      ? req.query.date
      : isoToday();
  const { von, bis } = db.dayBounds(date);
  const OHNE = "Ohne Raum";
  // Alle Consumer-Quellen dieses Raums (untergeordnete Leistungsquellen außen vor).
  const geraete = getSources().filter(
    (s) => (s.role === "consumer" || s.role === "evcc" || s.role === "prusa"
      || s.role === "vallox" || s.role === "mitsubishiAc") && !s.subordinateOf && (s.room?.trim() || OHNE) === (room || OHNE)
  );
  const series = geraete.map((g) => {
    const values = new Array(96).fill(0);
    for (const r of db.getConsumerViertelstunden(g.id, von, bis)) {
      const [h, m] = r.ts.slice(11).split(":").map(Number);
      let idx = Math.round((h * 60 + m) / 15) - 1;
      if (idx < 0) idx = 95;
      if (idx >= 0 && idx < 96) values[idx] = r.verbrauch;
    }
    if (date === isoToday()) {
      const cur = getConsumerCurrentSlot(g.id);
      if (cur.slotIndex >= 0 && cur.slotIndex < 96 && cur.kwh > 0) values[cur.slotIndex] = cur.kwh;
    }
    return { id: g.id, label: g.label, icon: g.icon ?? null, deviceType: g.deviceType ?? null, values, summe: values.reduce((a, b) => a + b, 0) };
  });
  res.json({ room: room || OHNE, date, series });
});

// Alle Verbraucher eines Tages: je Gerät die 96 Viertelstundenwerte (kWh) samt
// Tagessumme und Raumzuordnung. Für vergangene Tage rein historisch; am heutigen
// Tag wird der laufende Slot ergänzt. Dient der Verbraucher-Tabelle mit
// Tagesauswahl und dem gestapelten Tagesdiagramm aller Verbraucher.
app.get("/api/consumers/day", (req, res) => {
  const date =
    typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
      ? req.query.date
      : isoToday();
  const { von, bis } = db.dayBounds(date);
  const OHNE = "Ohne Raum";
  const heute = date === isoToday();
  // Verbraucher UND Speicher (AC-/DC-Speicher, Lader/Entlader) einbeziehen – auch
  // deaktivierte, damit die historische Tabelle dieselbe Geräteliste zeigt wie
  // die Live-Ansicht. Untergeordnete Leistungsquellen werden ausgelassen.
  const geraete = getSources().filter(
    (s) => (s.role === "consumer" || s.role === "batteryIn" || s.role === "batteryOut"
      || s.role === "acBattery" || s.role === "evcc"
      || s.role === "prusa" || s.role === "vallox" || s.role === "mitsubishiAc") && !s.subordinateOf
  );
  const series = geraete.map((g) => {
    const values = new Array(96).fill(0);
    for (const r of db.getConsumerViertelstunden(g.id, von, bis)) {
      const [h, m] = r.ts.slice(11).split(":").map(Number);
      let idx = Math.round((h * 60 + m) / 15) - 1;
      if (idx < 0) idx = 95;
      if (idx >= 0 && idx < 96) values[idx] = r.verbrauch;
    }
    if (heute) {
      const cur = getConsumerCurrentSlot(g.id);
      if (cur.slotIndex >= 0 && cur.slotIndex < 96 && cur.kwh > 0) values[cur.slotIndex] = cur.kwh;
    }
    return {
      id: g.id,
      label: g.label,
      room: g.room?.trim() || OHNE,
      icon: g.icon ?? null,
      deviceType: g.deviceType ?? null,
      role: g.role ?? null,
      values,
      summe: values.reduce((a, b) => a + b, 0),
      disabled: g.enabled === false,
    };
  });
  res.json({ date, heute, series });
});

// Liefert die in der Quellendefinition hinterlegten Links (extraLinks) aller
// Quellen mit einer der angefragten Rollen. Wird genutzt, um die Geräte-Links
// kontextabhängig auf den jeweiligen Seiten anzuzeigen (PV → Stromerzeugung,
// acBattery → AC-Speicher, heatpump/waterTank → Wärmepumpe & Warmwasser).
// Parameter: roles = kommaseparierte Rollenliste. Zusätzlich werden bei
// role=heatpump auch Quellen mit deviceType "heatpump" einbezogen.
app.get("/api/source-links", (req, res) => {
  const rolesParam = typeof req.query.roles === "string" ? req.query.roles : "";
  const roles = new Set(rolesParam.split(",").map((r) => r.trim()).filter(Boolean));
  const wantHeatpump = roles.has("heatpump");
  const out = getSources()
    .filter((s: any) => {
      const roleMatch = roles.has(s.role);
      const hpMatch = wantHeatpump && s.deviceType === "heatpump";
      return (roleMatch || hpMatch) && Array.isArray(s.extraLinks) && s.extraLinks.some((l: any) => l?.url);
    })
    .map((s: any) => ({
      id: s.id,
      label: s.label,
      links: (s.extraLinks ?? []).filter((l: any) => l?.url).map((l: any) => ({ url: l.url, label: l.label || l.url })),
    }));
  res.json({ sources: out });
});


function pvAnlagenMitLeistung(): Array<{ id: string; label: string }> {
  return getSources()
    .filter((s: any) => s.role === "pv" && (!!s.powerSourceId || (s.fields ?? []).some((f: any) => f.metric === "power")))
    .map((s) => ({ id: s.id, label: s.label }));
}

// PV-Ertrag je Anlage als Tagesverlauf (96 Viertelstunden-Slots).
app.get("/api/pv/day", (req, res) => {
  const date =
    typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
      ? req.query.date
      : isoToday();
  const { von, bis } = db.dayBounds(date);
  const heute = date === isoToday();
  const anlagen = pvAnlagenMitLeistung();
  const series = anlagen.map((g) => {
    const values = new Array(96).fill(0);
    for (const r of db.getPvViertelstunden(g.id, von, bis)) {
      const [h, m] = r.ts.slice(11).split(":").map(Number);
      let idx = Math.round((h * 60 + m) / 15) - 1;
      if (idx < 0) idx = 95;
      if (idx >= 0 && idx < 96) values[idx] = r.ertrag;
    }
    if (heute) {
      const cur = getPvCurrentSlot(g.id);
      if (cur.slotIndex >= 0 && cur.slotIndex < 96 && cur.kwh > 0) values[cur.slotIndex] = cur.kwh;
    }
    return { id: g.id, label: g.label, values, summe: values.reduce((a, b) => a + b, 0) };
  });
  res.json({ date, heute, series });
});

// PV-Ertrag je Anlage als Tagesbilanz über einen Monat (YYYY-MM).
app.get("/api/pv/month", (req, res) => {
  const month =
    typeof req.query.month === "string" && /^\d{4}-\d{2}$/.test(req.query.month)
      ? req.query.month
      : isoToday().slice(0, 7);
  const von = `${month}-01T00:00`;
  const [y, mo] = month.split("-").map(Number);
  const lastDay = new Date(y, mo, 0).getDate();
  const bis = `${month}-${String(lastDay).padStart(2, "0")}T23:59`;
  const anlagenInfo = pvAnlagenMitLeistung();
  // tag -> { source -> kWh }
  const perDay = new Map<string, Record<string, number>>();
  for (const r of db.getPvTagesSummen(von, bis)) {
    if (!perDay.has(r.tag)) perDay.set(r.tag, {});
    perDay.get(r.tag)![r.source] = r.kwh;
  }
  const rows = [...perDay.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([tag, perSource]) => ({
      tag,
      perSource,
      summe: Object.values(perSource).reduce((a, b) => a + b, 0),
    }));
  res.json({ month, anlagen: anlagenInfo, rows });
});
// Liefert je Reihe die Punkte {t: "HH:MM:SS", v} plus die Einheit (aus der
// WP-Quellen-Konfiguration, sofern das Feld dort existiert).
// Live-Status der Wärmepumpe für die Übersichts-Kachel (nur Anzeige, kein Schalten):
// Betriebsmodus (heizen/warmwasser/enteisung/kühlen/aus), elektrische Leistungsaufnahme,
// thermische Wärmeabgabe sowie Vor-/Rücklauftemperatur – aus den jüngsten Messwerten.
app.get("/api/wp/live", (_req, res) => {
  const wpSrc = getSources().find((s) => s.deviceType === "heatpump");
  if (!wpSrc) return res.json({ ok: true, vorhanden: false });
  // Nur Werte der letzten 15 Minuten gelten als „aktuell".
  const seit = new Date(Date.now() - 15 * 60 * 1000).toISOString().slice(0, 19);
  const latest = db.getWpLatest(seit);
  const num = (label: string): number | null => { const v = latest.get(label); return v ? v.value : null; };
  const modusCode = num("_ModusCode");
  const abtau = num("Abtauung");
  const kompf = num("Kompressorfrequenz");
  const hpState = num("Wärmepumpe Zustand");
  // Modusbestimmung: Enteisung hat Vorrang, sonst nach _ModusCode.
  let modus: "heizen" | "warmwasser" | "enteisung" | "kuehlen" | "aus";
  if (abtau === 1) modus = "enteisung";
  else if (modusCode === 2) modus = "warmwasser";
  else if (modusCode === 3) modus = "kuehlen";
  else if (modusCode === 1) modus = "heizen";
  else modus = "aus";
  const laeuft = (kompf != null && kompf > 0) || hpState === 1;
  // Läuft die WP faktisch nicht, als „aus" anzeigen (auch wenn ein Modus anliegt).
  if (!laeuft && modus !== "enteisung") modus = "aus";
  const vorlaufC = num("Vorlauftemperatur");
  const ruecklaufC = num("Rücklauftemperatur");
  // Elektrische Leistung: bevorzugt die synchron gespeicherte Reihe, sonst device_power.
  let elektrischW = num("_ElektrischW");
  if (elektrischW == null) elektrischW = db.getWpPowerLatest(seit)?.value ?? null;
  // Wärmeabgabe je nach Modus (Warmwasser- bzw. Heizleistung thermisch).
  const waermeW = modus === "warmwasser"
    ? (num("Warmwasserleistung (thermisch)") ?? num("Heizleistung (thermisch)"))
    : num("Heizleistung (thermisch)");
  const alleTs = [...latest.values()].map((v) => v.ts).sort();
  const neuesteTs = alleTs.length ? alleTs[alleTs.length - 1] : null;
  res.json({
    ok: true, vorhanden: true, aktuell: neuesteTs != null,
    label: wpSrc.label, modus, laeuft,
    elektrischW, waermeW, vorlaufC, ruecklaufC, ts: neuesteTs,
  });
});

app.get("/api/waermepumpe/day", (req, res) => {
  const date =
    typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
      ? req.query.date
      : isoToday();
  const { von, bis } = db.dayBounds(date);
  const rows = db.getWpData(von, bis);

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
    if (letzterMs[label] === undefined || ms - letzterMs[label] >= rasterMs) { letzterMs[label] = ms; return true; }
    return false;
  };

  // Einheiten aus der WP-Quelle (nur numerische Felder relevant).
  const wpSrc = getSources().find((s) => s.deviceType === "heatpump");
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
  for (const p of db.getWpPower(von, bis)) {
    if (nimm("_ElektrischW", p.ts)) (seriesMap["_ElektrischW"] ??= []).push({ t: p.ts.slice(11), v: p.value });
  }
  // ZUSÄTZLICH frei persistierte Datenpunkte (device_data) der WP-Quelle einbinden,
  // damit sie als weitere Reihe im Verlauf zuschaltbar sind.
  if (wpSrc) {
    for (const d of db.getDeviceData(wpSrc.id, von, bis)) {
      (seriesMap[d.label] ??= []).push({ t: d.ts.slice(11), v: d.value });
    }
  }
  const allLabels = new Set<string>([...db.getWpLabels(), ...Object.keys(unitByLabel), ...Object.keys(seriesMap)]);
  // Interne Hilfs-Datenpunkte (Unterstrich-Präfix) nicht als wählbare Chart-Reihe
  // anbieten – außer "_ElektrischW", das als echte Leistungsreihe erwünscht ist.
  // "_ModusCode" etwa ist nur die numerische Kodierung des Betriebsmodus für die
  // KPI-Auswertung und keine eigene Messgröße.
  const series = [...allLabels].sort()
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
app.post("/api/waermepumpe/kpi/backfill", async (_req, res) => {
  const r = await backfillWpKpi();
  res.json({ ok: true, ...r });
});
// Diagnose: was findet die KPI-Berechnung für einen Tag in den Rohdaten?
app.get("/api/waermepumpe/kpi/diag", (req, res) => {
  const rx = /^\d{4}-\d{2}-\d{2}$/;
  const tag = typeof req.query.tag === "string" && rx.test(req.query.tag) ? req.query.tag : isoToday();
  const von = `${tag}T00:00:00`, bis = `${tag}T23:59:59`;
  const rows = db.getWpData(von, bis);
  const power = db.getWpPower(von, bis);
  const labels = [...new Set(rows.map((r: any) => r.label))];
  const zeitpunkte = new Set(rows.map((r: any) => r.ts));
  const kompRows = rows.filter((r: any) => r.label === "Kompressorfrequenz" || r.label === "Compressor_Freq");
  const kompMax = kompRows.length ? Math.max(...kompRows.map((r: any) => r.value)) : null;
  const ersterTs = rows.length ? rows[0].ts : null;
  const letzterTs = rows.length ? rows[rows.length - 1].ts : null;
  res.json({
    ok: true, tag, isoToday: isoToday(),
    wpDataZeilen: rows.length, zeitpunkte: zeitpunkte.size, labels,
    wpPowerZeilen: power.length,
    kompressorReiheVorhanden: kompRows.length > 0, kompMax,
    ersterTs, letzterTs,
  });
});
// Scatter-Daten: je Tag COP vs. Außentemperatur getrennt für Heizen und Warmwasser,
// über den gewählten Zeitraum. Nur Tage mit echten Werten im jeweiligen Modus.
// Autarkie vs. Bewölkung: je Stunde ein Punkt (erreichte Autarkie gegen Bewölkungsgrad).
app.get("/api/waermepumpe/autarkie-strahlung", (req, res) => {
  const rx = /^\d{4}-\d{2}-\d{2}$/;
  const von = typeof req.query.von === "string" && rx.test(req.query.von) ? req.query.von : isoToday();
  const bis = typeof req.query.bis === "string" && rx.test(req.query.bis) ? req.query.bis : isoToday();
  const [a, b] = von <= bis ? [von, bis] : [bis, von];
  const evccIds = getSources().filter((x) => x.role === "evcc").map((x) => x.id);
  const punkte = db.getAutarkieStrahlung(`${a}T00:00`, `${b}T23:59`, evccIds);
  res.json({ ok: true, punkte });
});
app.get("/api/waermepumpe/kpi/scatter", (req, res) => {
  const rx = /^\d{4}-\d{2}-\d{2}$/;
  const von = typeof req.query.von === "string" && rx.test(req.query.von) ? req.query.von : isoToday();
  const bis = typeof req.query.bis === "string" && rx.test(req.query.bis) ? req.query.bis : isoToday();
  const [a, b] = von <= bis ? [von, bis] : [bis, von];
  const rows = db.getWpKpiRange(a, b) as any[];
  const heiz: any[] = [], ww: any[] = [], waermeHeiz: any[] = [];
  for (const r of rows) {
    // Heizen: COP = Wärme/Strom, Punkt nur wenn Außentemp (Heiz) + Strom + Wärme da.
    if (r.aussenTempHeiz != null && r.energieHeizKwh > 0 && r.waermeHeizKwh > 0) {
      heiz.push({ datum: r.tag, temp: r.aussenTempHeiz, cop: r.waermeHeizKwh / r.energieHeizKwh, strom: r.energieHeizKwh, waerme: r.waermeHeizKwh });
    }
    if (r.aussenTempWw != null && r.energieWwKwh > 0 && r.waermeWwKwh > 0) {
      ww.push({ datum: r.tag, temp: r.aussenTempWw, cop: r.waermeWwKwh / r.energieWwKwh, strom: r.energieWwKwh, waerme: r.waermeWwKwh });
    }
    // Wärmemenge Heizen über die ØTAGES-Außentemperatur (ganzer Tag betrachtet) –
    // für die Laufzeit-Ableitung: wie viel Heizwärme braucht ein Tag bei Temperatur T?
    if (r.aussenTempTag != null && r.waermeHeizKwh > 0) {
      waermeHeiz.push({ datum: r.tag, temp: r.aussenTempTag, waerme: r.waermeHeizKwh, strom: r.energieHeizKwh });
    }
  }
  res.json({ ok: true, heiz, ww, waermeHeiz });
});
app.get("/api/waermepumpe/kpi", (req, res) => {
  const rx = /^\d{4}-\d{2}-\d{2}$/;
  const von = typeof req.query.von === "string" && rx.test(req.query.von) ? req.query.von : isoToday();
  const bis = typeof req.query.bis === "string" && rx.test(req.query.bis) ? req.query.bis : isoToday();
  const [a, b] = von <= bis ? [von, bis] : [bis, von];
  const kpi = aggregateWpKpi(a, b);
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
    von: a, bis: b, ...kpi, kuehlH,
    heizAnteil, wwAnteil, pvAnteil, pvSpeicherAnteil,
    energieHeizKwh, energieWwKwh, energieKuehlKwh,
    energieHeizAnteil, energieWwAnteil, energieKuehlAnteil, energieStandbyAnteil,
    energiePumpeAnteil,
    cop, copHeiz, copWw, copKuehl,
  });
});

// Warmwasser-Kennzahlen über einen Zeitraum (Erzeugungsarten WP/Heizstab/Solar).
app.get("/api/warmwasser/kpi", (req, res) => {
  const rx = /^\d{4}-\d{2}-\d{2}$/;
  const von = typeof req.query.von === "string" && rx.test(req.query.von) ? req.query.von : isoToday();
  const bis = typeof req.query.bis === "string" && rx.test(req.query.bis) ? req.query.bis : isoToday();
  const [a, b] = von <= bis ? [von, bis] : [bis, von];
  // Zusätzlich die aktuell im Speicher gebundene thermische Energie (Momentanwert
  // aus den zuletzt gemessenen Temperaturen und der editierbaren Formel).
  res.json({ ...computeWwKpi(a, b), speicherWaerme: aktuelleSpeicherWaerme() });
});

// Formel für die gespeicherte thermische Energie laden/speichern.
app.get("/api/warmwasser/waermeformel", (_req, res) => {
  res.json({ formel: getWwWaermeFormel(), default: WW_WAERME_FORMEL_DEFAULT });
});
app.post("/api/warmwasser/waermeformel", (req, res) => {
  const expr = typeof req.body?.formel === "string" ? req.body.formel.trim() : "";
  if (!expr) { res.status(400).json({ ok: false, error: "leere Formel" }); return; }
  // Syntaxprüfung: nur die Variablen T_u und T_o sind erlaubt.
  const chk = validateFormula(expr, ["T_u", "T_o"]);
  if (!chk.ok) { res.status(400).json({ ok: false, error: chk.error }); return; }
  setWwWaermeFormel(expr);
  res.json({ ok: true, formel: expr, probe: aktuelleSpeicherWaerme() });
});

// Wärmepumpen-KPI je Tag über einen Monat (für die Monats-Diagramme in der
// Kennzahlen-Auswertung). month=YYYY-MM. Liefert für jeden Tag des Monats einen
// Satz mit Energie (heiz/ww/kühl), Wärme (heiz/ww), Kälte, Takten und Abtauungen.
app.get("/api/waermepumpe/kpi/monat", (req, res) => {
  const month = typeof req.query.month === "string" && /^\d{4}-\d{2}$/.test(req.query.month)
    ? req.query.month : isoToday().slice(0, 7);
  const y = Number(month.slice(0, 4)), mo = Number(month.slice(5, 7));
  const lastDay = new Date(y, mo, 0).getDate();
  const von = `${month}-01`;
  const bis = `${month}-${String(lastDay).padStart(2, "0")}`;
  const rows = aggregateWpKpiRaw(von, bis);
  const byTag = new Map(rows.map((r) => [r.tag, r]));
  const p = (n: number) => String(n).padStart(2, "0");
  const tage: any[] = [];
  for (let d = 1; d <= lastDay; d++) {
    const tag = `${month}-${p(d)}`;
    const r: any = byTag.get(tag);
    tage.push({
      tag, label: String(d),
      energieHeizKwh: r?.energieHeizKwh ?? 0,
      energieWwKwh: r?.energieWwKwh ?? 0,
      energieKuehlKwh: r?.energieKuehlKwh ?? 0,
      energieStandbyKwh: r?.energieStandbyKwh ?? 0,
      waermeKwh: r?.waermeKwh ?? 0,
      waermeHeizKwh: r?.waermeHeizKwh ?? 0,
      waermeWwKwh: r?.waermeWwKwh ?? 0,
      kaelteKwh: r?.kaelteKwh ?? 0,
      takte: r?.takte ?? 0,
      abtauungen: r?.abtauungen ?? 0,
      kompressorH: r?.kompressorH ?? 0,
      energieKwh: r?.energieKwh ?? 0,
      pvKwh: r?.pvKwh ?? 0,
      // Anteil des Energiebedarfs, der durch PV gedeckt wurde (0..100).
      pvAnteil: r && r.energieKwh > 0 ? 100 * ((r.pvKwh ?? 0) / r.energieKwh) : 0,
      // Gesamte Eigendeckung durch PV UND Speicher (0..100). pvSpeicherKwh enthält
      // bereits den PV-Anteil (gesamte Eigendeckung), daher NICHT nochmals pvKwh
      // addieren – sonst würde PV doppelt gezählt und Balken überschritten 100 %.
      pvSpeicherAnteil: r && r.energieKwh > 0 ? 100 * ((r.pvSpeicherKwh ?? 0) / r.energieKwh) : 0,
      // COP/Arbeitszahl je Tag (gesamt + je Betriebsart), für den Linienverlauf im
      // Energie-Balkendiagramm. null, wo in der Betriebsart kein Strom floss.
      // null auch wenn keine Wärme floss (reiner Standby-Tag) – dann wird die Linie
      // wie bei Heizen/Warmwasser durchgezogen statt auf 0 zu fallen.
      cop: r && r.energieKwh > 0 && (r.waermeKwh ?? 0) > 0 ? (r.waermeKwh ?? 0) / r.energieKwh : null,
      copHeiz: r && r.energieHeizKwh > 0 ? (r.waermeHeizKwh ?? 0) / r.energieHeizKwh : null,
      copWw: r && r.energieWwKwh > 0 ? (r.waermeWwKwh ?? 0) / r.energieWwKwh : null,
      copKuehl: r && r.energieKuehlKwh > 0 ? (r.kaelteKwh ?? 0) / r.energieKuehlKwh : null,
      aussenTempTag: r?.aussenTempTag ?? null,
      aussenTempBetrieb: r?.aussenTempBetrieb ?? null,
    });
  }
  res.json({ month, tage });
});

// Chart-Voreinstellungen der Wärmepumpen-Seite laden/speichern.
app.get("/api/waermepumpe/prefs", (_req, res) => {
  res.json(db.getWpPrefs());
});
app.post("/api/waermepumpe/prefs", (req, res) => {
  const body = req.body ?? {};
  const visible =
    body.visible && typeof body.visible === "object" ? body.visible : {};
  const axisOf = body.axisOf && typeof body.axisOf === "object" ? body.axisOf : {};
  db.saveWpPrefs({ visible, axisOf });
  res.json({ ok: true });
});

// Warmwasserspeicher-Temperaturverlauf für ein frei wählbares Zeitfenster.
// Parameter: von, bis als lokale ISO-Zeit (YYYY-MM-DDTHH:MM:SS). Fällt ohne
// Angabe auf die letzten 24 Stunden zurück.
app.get("/api/warmwasser/verlauf", (req, res) => {
  const von = typeof req.query.von === "string" ? req.query.von : null;
  const bis = typeof req.query.bis === "string" ? req.query.bis : null;
  let vonTs = von, bisTs = bis;
  if (!vonTs || !bisTs) {
    const now = new Date();
    const past = new Date(now.getTime() - 24 * 3600 * 1000);
    const fmt = (d: Date) => {
      const p = (n: number) => String(n).padStart(2, "0");
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
    };
    vonTs = fmt(past); bisTs = fmt(now);
  }
  const rows = db.getWarmwasser(vonTs, bisTs);
  const up = rows.filter((r) => r.tankUp != null).map((r) => ({ t: r.ts, v: r.tankUp as number }));
  const down = rows.filter((r) => r.tankDown != null).map((r) => ({ t: r.ts, v: r.tankDown as number }));
  // Label der aktiven Warmwasserquelle (für die Anzeige der Feldnamen).
  const wtSrc = getSources().find((s) => s.role === "waterTank" && s.enabled !== false);
  const upLabel = wtSrc?.fields?.[0]?.label ?? "Oben";
  const downLabel = wtSrc?.fields?.[1]?.label ?? "Unten";
  res.json({
    von: vonTs, bis: bisTs,
    configured: !!wtSrc,
    series: [
      { key: "tankUp", label: upLabel, unit: "°C", points: up },
      { key: "tankDown", label: downLabel, unit: "°C", points: down },
    ],
    // Aktivitätsintervalle der Warmwassererzeuger (für farbige Overlays).
    aktivitaet: warmwasserAktivitaet(vonTs, bisTs),
  });
});
// Erzwungener Neu-Download für einen Tag (überschreibt vorhandene Daten).
app.post("/api/spotpreise/reload", async (req, res) => {
  const date =
    typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
      ? req.query.date
      : isoToday();
  const rec = await fetchSpotpreise(date);
  res.json(rec ?? { date, prices: [], fetched: "" });
});
// Einrichtungsassistent: alle Zahlen auflisten, die ein Gerät unter einer Adresse liefert.
app.post("/api/sources/werte", async (req, res) => {
  const url = String(req.body?.url ?? "").trim();
  if (!/^https?:\/\/[^/\s]+/i.test(url)) return void res.status(400).json({ ok: false, error: "Die Adresse ist nicht vollständig." });
  try { res.json({ ok: true, werte: zahlenAus(await httpGetJson(url, { timeoutMs: 6000, noCache: true })) }); }
  catch (e: any) { const m = String(e?.message ?? e); res.json({ ok: false, error: e instanceof SyntaxError ? "Unter dieser Adresse antwortet etwas, aber nicht im Format JSON." : /timeout|EHOST|ENET|ECONN|ENOTFOUND|EAI/i.test(m) ? "Unter dieser Adresse antwortet kein Gerät." : m }); }
});
// Testabfrage einer (noch nicht gespeicherten) Quelle: liefert die per
// JSON-Pfad gelesenen Werte zurück, damit man die Konfiguration prüfen kann.
app.post("/api/sources/test", async (req, res) => {
  try {
    const src = req.body?.source;
    if (!src) {
      res.status(400).json({ ok: false, error: "source erwartet" });
      return;
    }
    if ((src.connection ?? "rest") === "mqtt") {
      // MQTT: kurz verbinden und auf eine Nachricht warten, dann die Felder aus
      // der Payload extrahieren (analog zur laufenden Auswertung).
      if (!src.mqttUrl || !src.mqttTopic) {
        res.status(400).json({ ok: false, error: "mqttUrl und mqttTopic erwartet" });
        return;
      }
      const { raw } = await testMqttSource(src, Math.max(2000, src.timeoutMs ?? 8000));
      let doc: any;
      try {
        const parsed = JSON.parse(raw);
        doc = parsed !== null && typeof parsed === "object" ? parsed : { value: parsed };
      } catch {
        const n = Number(raw);
        doc = { value: Number.isFinite(n) ? n : raw };
      }
      const result = extractFields(src, doc);
      res.json({ ok: true, ...result, raw });
      return;
    }
    // Geräte-spezifische Rollen: passendes Poll aufrufen und Erreichbarkeit melden.
    if (src.role === "airSensor") {
      const st = await pollAir({ host: src.airHost ?? "" });
      if (st.ok) return void res.json({ ok: true, values: { pm25: st.pm25, pm10: st.pm10, temperatur: st.temperature, luftdruck: st.pressure } });
      return void res.json({ ok: false, error: st.error ?? "Sensor nicht erreichbar" });
    }
    if (src.role === "prusa") {
      const st = await pollPrusaTest({ host: src.prusaHost ?? "", auth: src.prusaAuth ?? "digest", apiKey: src.prusaApiKey, user: src.prusaUser, pass: src.prusaPass });
      if (st.ok) return void res.json({ ok: true, values: { status: st.state, druck: st.jobDatei, fortschritt: st.jobFortschritt } });
      return void res.json({ ok: false, error: st.error ?? "Drucker nicht erreichbar" });
    }

    if (!src.url) {
      res.status(400).json({ ok: false, error: "source mit url erwartet" });
      return;
    }
    const result = await testSource(src);
    res.json({ ok: true, ...result });
  } catch (e: any) {
    res.json({ ok: false, error: e?.message ?? String(e) });
  }
});
app.post("/api/resetDrosselungen", (req, res) => {
  const source = req.query.source;
  if (typeof source === "string" && source) {
    resetDrosselungenForSource(source);
  } else {
    resetDrosselungen();
  }
  res.json({ ok: true });
});
app.post("/api/resetTagesstatistiken", (_req, res) => {
  resetHistory();
  res.json({ ok: true });
});
app.post("/api/deleteMonth", (req, res) => {
  const month = req.query.month ?? req.body?.month;
  if (typeof month === "string" && /^\d{4}-\d{2}$/.test(month)) {
    deleteHistoryMonth(month);
    res.json({ ok: true });
  } else {
    res.status(400).json({ ok: false, error: "month=YYYY-MM erwartet" });
  }
});

// --- Lastprofile (Emulations-Simulator) ---
// Liste aller verfügbaren Profile (eingebaut + benutzerdefiniert).
app.get("/api/profiles", (_req, res) => {
  res.json({ profiles: listProfiles() });
});
// Lastgang eines Profils für einen konkreten Tag (zur Visualisierung).
// Query: ?date=YYYY-MM-DD&jv=<Jahresverbrauch kWh> (jv optional, Default 1000)
app.get("/api/profiles/:name/day", (req, res) => {
  const name = req.params.name;
  if (!getProfileData(name)) return res.status(404).json({ error: "unknown profile" });
  const dateStr =
    typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
      ? req.query.date
      : isoToday();
  const jv = Number(req.query.jv) > 0 ? Number(req.query.jv) : 1000;
  const [y, m, d] = dateStr.split("-").map(Number);
  const day = dayProfile(name, jv, new Date(y, m - 1, d));
  res.json({ name, date: dateStr, jahresverbrauch: jv, ...day });
});
// Download eines Profils im vollen CSV-Format.
app.get("/api/profiles/:name/download", (req, res) => {
  const csv = profileToCsv(req.params.name);
  if (csv == null) return res.status(404).json({ error: "unknown profile" });
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="lastprofil_${req.params.name}.csv"`
  );
  res.send(csv);
});
// Download einer leeren Vorlage (einfaches Format).
app.get("/api/profiles-template", (req, res) => {
  const f = String(req.query.format ?? "einfach");
  const format =
    f === "erweitert" || f === "vollstaendig" ? f : "einfach";
  const dateiname =
    format === "erweitert"
      ? "lastprofil_vorlage_erweitert.csv"
      : format === "vollstaendig"
        ? "lastprofil_vorlage_vollstaendig.csv"
        : "lastprofil_vorlage_einfach.csv";
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${dateiname}"`);
  res.send(exampleProfileCsv(format));
});
// Upload eines eigenen Profils. Body: { name, csv }.
app.post("/api/profiles", (req, res) => {
  const name = String(req.body?.name ?? "").trim();
  const csv = String(req.body?.csv ?? "");
  if (!name) return res.status(400).json({ ok: false, error: "Name fehlt." });
  if (!/^[A-Za-z0-9 _.\-]{1,40}$/.test(name))
    return res.status(400).json({
      ok: false,
      error: "Name darf nur Buchstaben, Ziffern, Leerzeichen, _ . - enthalten (max. 40).",
    });
  const builtin = listProfiles().find((p) => p.name === name && p.builtin);
  if (builtin)
    return res.status(400).json({ ok: false, error: "Name ist ein eingebautes Profil." });
  try {
    const prof = parseProfileCsv(csv);
    const custom = db.loadCustomProfiles();
    custom[name] = prof;
    db.saveCustomProfiles(custom);
    setCustomProfiles(custom);
    res.json({ ok: true, profiles: listProfiles() });
  } catch (e: any) {
    res.status(400).json({ ok: false, error: e?.message ?? "Ungültiges Format." });
  }
});
// Löschen eines benutzerdefinierten Profils.
app.delete("/api/profiles/:name", (req, res) => {
  const name = req.params.name;
  const custom = db.loadCustomProfiles();
  if (!(name in custom))
    return res.status(404).json({ ok: false, error: "Kein benutzerdefiniertes Profil." });
  delete custom[name];
  db.saveCustomProfiles(custom);
  setCustomProfiles(custom);
  res.json({ ok: true, profiles: listProfiles() });
});

// === Erzeugungsprofile (auf 1 kWp normiert) – analog zu den Lastprofilen ===
app.get("/api/genprofiles", (_req, res) => {
  res.json({ profiles: listGenProfiles() });
});
// Erzeugungs-Tagesgang für einen Tag, skaliert auf kWp. Query: ?date&kwp
app.get("/api/genprofiles/:name/day", (req, res) => {
  const name = req.params.name;
  if (!getGenProfileData(name)) return res.status(404).json({ error: "unknown profile" });
  const dateStr =
    typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
      ? req.query.date
      : isoToday();
  const kwp = Number(req.query.kwp) > 0 ? Number(req.query.kwp) : 1;
  const [y, m, d] = dateStr.split("-").map(Number);
  const day = genDayProfile(name, kwp, new Date(y, m - 1, d));
  res.json({ name, date: dateStr, kwp, ...day });
});
app.get("/api/genprofiles/:name/download", (req, res) => {
  const csv = genProfileToCsv(req.params.name);
  if (csv == null) return res.status(404).json({ error: "unknown profile" });
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="erzeugungsprofil_${req.params.name}.csv"`
  );
  res.send(csv);
});
// Vorlagen: gleiches Dateiformat wie Lastprofile.
app.get("/api/genprofiles-template", (req, res) => {
  const f = String(req.query.format ?? "einfach");
  const format = f === "erweitert" || f === "vollstaendig" ? f : "einfach";
  const dateiname =
    format === "erweitert"
      ? "erzeugungsprofil_vorlage_erweitert.csv"
      : format === "vollstaendig"
        ? "erzeugungsprofil_vorlage_vollstaendig.csv"
        : "erzeugungsprofil_vorlage_einfach.csv";
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${dateiname}"`);
  res.send(exampleProfileCsv(format));
});
app.post("/api/genprofiles", (req, res) => {
  const name = String(req.body?.name ?? "").trim();
  const csv = String(req.body?.csv ?? "");
  if (!name) return res.status(400).json({ ok: false, error: "Name fehlt." });
  if (!/^[A-Za-z0-9 _.\-]{1,40}$/.test(name))
    return res.status(400).json({
      ok: false,
      error: "Name darf nur Buchstaben, Ziffern, Leerzeichen, _ . - enthalten (max. 40).",
    });
  try {
    const prof = parseProfileCsv(csv);
    const gen = db.loadGenProfiles();
    gen[name] = prof;
    db.saveGenProfiles(gen);
    setGenProfiles(gen);
    res.json({ ok: true, profiles: listGenProfiles() });
  } catch (e: any) {
    res.status(400).json({ ok: false, error: e?.message ?? "Ungültiges Format." });
  }
});
app.delete("/api/genprofiles/:name", (req, res) => {
  const name = req.params.name;
  const gen = db.loadGenProfiles();
  if (!(name in gen))
    return res.status(404).json({ ok: false, error: "Kein Erzeugungsprofil." });
  delete gen[name];
  db.saveGenProfiles(gen);
  setGenProfiles(gen);
  res.json({ ok: true, profiles: listGenProfiles() });
});

// --- Debug / Logs ---
// Logs lesen: ?min=<level>&limit=<n>. Liefert auch Counts + Mindest-Level.
app.get("/api/logs", (req, res) => {
  const min = Number(req.query.min);
  const minLevel = Number.isFinite(min) ? min : 0;
  const limit = Math.min(5000, Number(req.query.limit) || 1000);
  res.json({
    logs: db.getLogs(minLevel, limit),
    counts: db.getLogCounts(),
    minStoreLevel: db.getLogMinLevel(),
  });
});
// Mindest-Speicher-Level setzen (welche Level überhaupt gespeichert werden).
app.post("/api/logs/level", (req, res) => {
  const level = Number(req.body?.level);
  if (level in db.LOG_LEVEL_NAME) {
    db.setLogMinLevel(level);
    res.json({ ok: true, minStoreLevel: db.getLogMinLevel() });
  } else {
    res.status(400).json({ ok: false, error: "Ungültiges Level." });
  }
});
// Alle Logs löschen.
app.delete("/api/logs", (_req, res) => {
  db.clearLogs();
  res.json({ ok: true });
});

// --- Statisches Frontend (gebautes Vite-Bundle) ---
const webDist = path.join(__dirname, "..", "..", "web", "dist");
app.use(express.static(webDist));
app.use("/api", (_req, res) => { res.status(404).json({ ok: false, error: "Diesen Endpunkt gibt es nicht." }); });
app.get("*", (_req, res) => res.sendFile(path.join(webDist, "index.html")));

startPoller();
startSpotScheduler();
pvanlagen.startPrognoseScheduler();

// Falls beim Start Daten aus einer hems_old.db übernommen wurden: kurze Meldung
// (Konsole + Log). Sonst passiert nichts.
{
  const imp = db.getOldDbImportResult();
  if (imp.imported && imp.tables.length > 0) {
    const summe = imp.tables.reduce((a, t) => a + t.rows, 0);
    const detail = imp.tables.filter((t) => t.rows > 0).map((t) => `${t.table}=${t.rows}`).join(", ");
    const msg = `Daten aus hems_old.db übernommen: ${summe} Datensätze (${detail || "nur Einstellungen/keine neuen Zeilen"}).`;
    console.log(msg);
    try { db.addLog(db.LOG_LEVELS.info, "migration", msg); } catch { /* ignore */ }
  } else if (imp.error) {
    const msg = `Übernahme aus hems_old.db fehlgeschlagen: ${imp.error}`;
    console.log(msg);
    try { db.addLog(db.LOG_LEVELS.warn, "migration", msg); } catch { /* ignore */ }
  }
}
// Sauber beenden, wenn der Starter oder das Betriebssystem darum bittet.
for (const s of ["SIGTERM", "SIGINT"] as const) process.on(s, () => { try { db.schliesse(); } catch { /* schon zu */ } process.exit(0); });

// "0.0.0.0" bindet an alle Netzwerk-Interfaces, damit das Backend auch
// von anderen Geräten im LAN erreichbar ist (nicht nur localhost).
app.listen(PORT, "0.0.0.0", () => {
  console.log(`FLUX läuft auf http://localhost:${PORT}`);
  db.addLog(db.LOG_LEVELS.info, "server", `FLUX ${APP_VERSION} gestartet auf Port ${PORT}`);
  if (!schutzAktiv()) console.log("Hinweis: FLUX ist ohne Anmeldung erreichbar. Ein Passwort setzt du unter Einstellungen, Zugriffsschutz.");
  if (!DEMO) starteUpdateSuche(APP_VERSION);
  // Eingebauten MQTT-Broker (Aedes) auf Port 1883 starten. Geräte publizieren
  // dort ihren Zustand; die Topics sind auf der Statusseite einsehbar.
  if (!DEMO) startMqttBroker(1883).then(() => db.addLog(db.LOG_LEVELS.info, "mqtt", "MQTT-Broker gestartet auf Port 1883"))
    .catch((e: any) => db.addLog(db.LOG_LEVELS.warn, "mqtt", `MQTT-Broker-Start fehlgeschlagen: ${e?.message ?? e}`));
  // Zugangskontrolle: MQTT-Reader-Empfang initialisieren (nach dem Broker-Start).
  try { initAccessReader(() => getSources()); } catch (e: any) { db.addLog(db.LOG_LEVELS.warn, "access", `Reader-Init fehlgeschlagen: ${e?.message ?? e}`); }
  // Zugangskontrolle Schritt 2: Whitelist-Auswertung + Aktions-/Regel-Runner.
  try {
    setAccessAktionRunner((action, triggerId) => runAccessAction(action, getSources(), triggerId));
    setAccessRegelTrigger((ruleId) => { void manualTrigger(ruleId, true); });
    initAccessControl();
  } catch (e: any) { db.addLog(db.LOG_LEVELS.warn, "access", `Zugangskontroll-Init fehlgeschlagen: ${e?.message ?? e}`); }
  // Externe Reader-Broker regelmäßig auf neue Ereignisse prüfen (der lokale
  // Broker liefert über den Listener sofort; extern wird gepollt).
  setInterval(() => { try { pollExterneReader(); } catch { /* ignore */ } }, 2000);

  // CO₂-Intensität (ENTSO-E) stündlich abrufen und je Viertelstunde mit dem
  // aktuellen Netzbezug verrechnen. Nur wenn ein Token konfiguriert ist.
  const co2Abruf = async () => {
    const token = getSources().find((s) => s.role === "entsoe" && s.enabled !== false)?.entsoeToken ?? "";
    if (!token) return;
    try {
      const r = await holeCo2Intensitaet({ token });
      if (r.ok && r.gPerKwh != null) setLetzteCo2Intensitaet(r.gPerKwh);
    } catch { /* ignore */ }
  };
  co2Abruf();
  setInterval(co2Abruf, 60 * 60 * 1000); // stündlich

  // Prognose-Rohdaten (Wetter/PV/CO₂) für die Fahrplanseite vorhalten: beim Start aus
  // der Persistenz laden (sofort verfügbar), dann im Hintergrund frisch berechnen und
  // regelmäßig (alle 15 min) aktualisieren. So lädt die Seite ohne Wartezeit.
  // Wetter regelmäßig abrufen und persistieren (neue Prognose überschreibt alte).
  // Bright Sky aktualisiert die DWD-Vorhersage ~4x täglich; stündlich reicht.
  setTimeout(() => { holeWetterKonfiguriert(7, true, true, 14).catch(() => {}); }, 12000);
  setInterval(() => { holeWetterKonfiguriert(7, true, true, 14).catch(() => {}); }, 60 * 60 * 1000);

  ladePrognoseRohPersistiert();
  setTimeout(() => { aktualisierePrognoseRoh().catch(() => {}); }, 8000); // kurz nach Start
  setInterval(() => { aktualisierePrognoseRoh().catch(() => {}); }, 15 * 60 * 1000);

  // Automatische Fahrplanübernahme für den FOLGETAG: Sobald alle nötigen Prognosedaten
  // für morgen vorliegen (abends), wird der Fahrplan nach der gewählten Option berechnet
  // und für den morgigen Wochentag übernommen – der heutige Tag bleibt unangetastet.
  const autoFahrplanTick = async () => {
    const modus = db.getSettingRaw("autoFahrplanModus") || "aus";
    if (modus === "aus") return;
    const pad = (n: number) => String(n).padStart(2, "0");
    const jetzt = new Date();
    // Erst ab einer Abend-Uhrzeit übernehmen (Default 18 Uhr). Über den Tag ändern sich
    // Temperatur- und PV-Prognose für morgen fortlaufend; am Abend sind sie belastbar.
    // Vorher NICHT übernehmen, auch wenn Spot-/CO₂-Daten formal schon vorliegen.
    const abendStunde = Number(db.getSettingRaw("autoFahrplanAbStunde")) || 18;
    if (jetzt.getHours() < abendStunde) return;
    const morgen = new Date(Date.now() + 24 * 3600 * 1000);
    const morgenIso = `${morgen.getFullYear()}-${pad(morgen.getMonth() + 1)}-${pad(morgen.getDate())}`;
    // Schon für diesen Folgetag übernommen? (einmal pro Tag)
    if (db.getSettingRaw("autoFahrplanLetzte") === morgenIso) return;
    try {
      const basis = await sammleSteuerDaten();
      // Nötige Daten für morgen: Temperatur + PV immer; bei dyn. Tarif zusätzlich Spot.
      const aktiv = db.loadSettings();
      const dyn = aktiv.tarifMode === "dyn";
      const tempOk = basis.tempByTagH[morgenIso]?.some((v) => v != null);
      const pvOk = basis.pvByTagH[morgenIso]?.some((v) => v != null);
      const spotOk = !dyn || (db.getSpotpreise(morgenIso)?.prices?.length ?? 0) >= 24;
      // Für CO₂-Option muss eine echte CO₂-Prognose für morgen vorliegen.
      const co2Ok = modus !== "co2" || (basis.co2EchtBis?.[morgenIso] ?? -1) >= 0;
      if (!tempOk || !pvOk || !spotOk || !co2Ok) return; // noch nicht alle Daten da
      const erg = await berechneUndUebernehmeFahrplan(morgenIso, modus);
      if (erg.ok) {
        db.setSettingRaw("autoFahrplanLetzte", morgenIso);
        db.addLog(db.LOG_LEVELS.info, "autofahrplan", `Fahrplan für ${morgenIso} automatisch übernommen (${modus})`);
        void sendAutoFahrplanNotify(morgenIso, modus, erg);
      }
    } catch (e: any) {
      db.addLog(db.LOG_LEVELS.warn, "autofahrplan", `Auto-Fahrplan fehlgeschlagen: ${e?.message ?? e}`);
    }
  };
  setTimeout(() => { autoFahrplanTick().catch(() => {}); }, 20000);
  setInterval(() => { autoFahrplanTick().catch(() => {}); }, 20 * 60 * 1000); // alle 20 min prüfen

  // Spritpreise + Fahrzeugdaten: je Quelle konfigurierbares Intervall (intervalSec,
  // Default 300 s). Persistierung je Quelle nur, wenn aktiviert.
  // Je-Quelle-Intervall-Steuerung: ein 30-s-Basistakt prüft, ob das individuell
  // konfigurierte Intervall einer Quelle (intervalSec, Default 300 s) fällig ist.
  const letzterAbruf = new Map<string, number>();
  const faellig = (src: any, defaultSec: number): boolean => {
    const sec = Math.max(60, src.intervalSec || defaultSec);
    const last = letzterAbruf.get(src.id) ?? 0;
    if (Date.now() - last < sec * 1000) return false;
    letzterAbruf.set(src.id, Date.now());
    return true;
  };
  const fuelTick = async () => {
    for (const src of getSources().filter((s) => s.role === "fuel" && s.enabled !== false)) {
      if (!faellig(src, 300)) continue;
      await fuelAbrufEine(src);
    }
  };
  const fuelAbrufEine = async (src: any) => {
    // Alle konfigurierten Tankstellen dieser Quelle abrufen und je Station unter einem
    // zusammengesetzten Schlüssel (src.id::stationId) ablegen, sodass die Spritpreise-
    // Seite pro Tankstelle einen eigenen Block zeigen kann.
    const stationen = parseStationIds(src);
    for (const stationId of stationen) {
      try {
        const cfg = { apiKey: src.fuelApiKey ?? "", stationId };
        const p = await readFuelPrices(cfg);
        if (p.ok) { const st = await readFuelStation(cfg); if (st.name) p.stationName = st.place && !st.name.includes(st.place) ? `${st.name}, ${st.place}` : st.name; }
        const key = `${src.id}::${stationId}`;
        setFuelState(key, p);
        if (p.ok && src.fuelPersist) {
          const d = new Date(); const pad = (n: number) => String(n).padStart(2, "0");
          const ts = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
          db.saveFuelPrice(key, ts, p.e5 ?? null, p.e10 ?? null, p.diesel ?? null);
        }
      } catch { /* ignore */ }
    }
  };
  // Fahrzeugdaten (Pleos): Positionsverlauf nur bei aktivierter Persistierung und
  // echter Positionsänderung.
  const pleosTick = async () => {
    for (const src of getSources().filter((s) => s.role === "pleosVehicle" && s.enabled !== false)) {
      if (!faellig(src, 300)) continue;
      try {
        const d = await readPleosData({ brand: src.pleosBrand ?? "hyundai", clientId: src.pleosClientId ?? "", clientSecret: src.pleosClientSecret ?? "", vin: src.pleosVin ?? "" });
        setPleosState(src.id, d);
        if (d.ok && src.pleosPersistPos && d.lat != null && d.lon != null) {
          const dt = new Date(); const pad = (n: number) => String(n).padStart(2, "0");
          const ts = `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}:00`;
          const letzte = db.getVehiclePos(src.id, "0000", "9999").slice(-1)[0];
          const gleich = letzte && Math.abs(letzte.lat - d.lat) < 0.00005 && Math.abs(letzte.lon - d.lon) < 0.00005;
          if (!gleich) db.saveVehiclePos(src.id, ts, d.lat, d.lon, d.soc ?? null);
        }
        // Gewählte Fahrzeug-Messwerte (persistLabels) in device_data aufzeichnen.
        if (d.ok) {
          const gewaehlt = new Set(src.persistLabels ?? []);
          if (gewaehlt.size > 0) {
            const werte: Record<string, number | null | undefined> = {
              "Ladestand": d.soc, "Reichweite": d.rangeKm, "Kilometerstand": d.odometerKm,
              "Ladeziel": d.limitSoc, "Ladezeit": d.timeToFullMin, "Innentemperatur": d.innenTemp,
              "12-V-Batterie": d.twelveVSoc,
            };
            const series: Record<string, number> = {};
            for (const [label, v] of Object.entries(werte)) {
              if (gewaehlt.has(label) && typeof v === "number") series[label] = v;
            }
            if (Object.keys(series).length > 0) {
              const dt2 = new Date(); const p2 = (n: number) => String(n).padStart(2, "0");
              const ts2 = `${dt2.getFullYear()}-${p2(dt2.getMonth() + 1)}-${p2(dt2.getDate())}T${p2(dt2.getHours())}:${p2(dt2.getMinutes())}:00`;
              db.saveDeviceDataSmart(src.id, ts2, series);
            }
          }
        }
      } catch { /* ignore */ }
    }
  };
  // Direkt beim Start einmal abrufen, dann im Basistakt nach Fälligkeit.
  // Einmalige Migration der Spritpreis-Historie auf das neue Schlüsselschema
  // (src.id -> src.id::stationId). Nur bei fuel-Quellen mit genau EINER Tankstelle,
  // da sonst nicht eindeutig ist, welcher Station die Alt-Historie gehört.
  for (const src of getSources().filter((s) => s.role === "fuel")) {
    const stationen = parseStationIds(src);
    if (stationen.length === 1) {
      const n = db.migrateFuelHistory(src.id, stationen[0]);
      if (n > 0) db.addLog(db.LOG_LEVELS.info, "fuel", `Spritpreis-Historie migriert: ${n} Einträge für ${src.label ?? src.id}`);
    }
  }
  fuelTick(); pleosTick();
  setInterval(() => { fuelTick(); pleosTick(); }, 30 * 1000);

  // Wochen-Fahrplan-Scheduler der Wärmepumpe starten (minütlicher Takt + Catch-up).
  startWpScheduler();

  // Fälschlich persistierte leere KPI-Tagessätze entfernen (z.B. frühere Zukunftstage).
  try { const weg = db.cleanupLeereWpKpiTage(); if (weg > 0) db.addLog(db.LOG_LEVELS.info, "wpkpi", `${weg} leere KPI-Tagessätze bereinigt`); } catch { /* ignore */ }
  // WP-KPI-Backfill: fehlende Tagessätze einmalig vorberechnen (verzögert, damit der
  // Start nicht blockiert). Danach sind lange Auswertungszeiträume schnell.
  setTimeout(() => {
    backfillWpKpi().then((r) => { if (r.berechnet > 0) db.addLog(db.LOG_LEVELS.info, "wpkpi", `KPI-Backfill: ${r.berechnet} Tage vorberechnet`); })
      // Danach die modusgetrennte Außentemperatur für Alt-Tage nachtragen (für den
      // COP-Scatterplot). Rohdaten liegen vor, daher einmalig neu durchrechnen.
      .then(() => backfillAussenTempModus()).then((r) => { if (r.aktualisiert > 0) db.addLog(db.LOG_LEVELS.info, "wpkpi", `Außentemperatur-Backfill: ${r.aktualisiert} Tage ergänzt`); })
      // Danach den Heizkreispumpenverbrauch (energiePumpeKwh) für Alt-Tage nachtragen.
      .then(() => backfillPumpeEnergie()).then((r) => { if (r.aktualisiert > 0) db.addLog(db.LOG_LEVELS.info, "wpkpi", `Heizkreispumpen-Backfill: ${r.aktualisiert} Tage ergänzt`); })
      .catch(() => {});
  }, 30000);
  // Verrechnung alle 5 min: die gerade abgeschlossene(n) Viertelstunde(n) aus den
  // gespeicherten Viertelstundenwerten (echte Zählerdifferenzen) mit der bekannten
  // Netzintensität verrechnen und in co2_log ablegen. Das ist robust gegen den
  // früheren Fehler, bei dem nur der MOMENTANE Netzbezug zum Tick-Zeitpunkt zählte –
  // dadurch waren die meisten Viertelstunden fälschlich 0. Jetzt wird der tatsäch-
  // liche Bezug/Einspeisung/Eigenverbrauch der Viertelstunde verwendet, unabhängig
  // davon, ob zum Abfragezeitpunkt gerade Netzbezug herrscht.
  const co2Verrechnung = () => {
    try {
      const intens = getLetzteCo2Intensitaet();
      if (!intens) return;
      const p = (n: number) => String(n).padStart(2, "0");
      const now = new Date();
      // Die letzten ~40 min abdecken (mehrere Viertelstunden, falls ein Tick ausfiel).
      const von = new Date(now.getTime() - 45 * 60 * 1000);
      const isoTs = (d: Date) => `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
      const vs = db.getViertelstunden(isoTs(von), isoTs(now));
      // Nur abgeschlossene Viertelstunden (nicht die laufende) schreiben.
      const laufendeVs = new Date(now); laufendeVs.setMinutes(Math.floor(now.getMinutes() / 15) * 15, 0, 0);
      for (const v of vs) {
        const tsVoll = v.ts.length === 16 ? `${v.ts}:00` : v.ts;
        if (new Date(tsVoll) >= laufendeVs) continue; // laufende VS überspringen
        const eigen = (v.verbrauchPv ?? 0) + (v.verbrauchSpeicher ?? 0);
        db.saveCo2(tsVoll, intens.gPerKwh, v.bezogen ?? 0, v.eingespeist ?? 0, eigen);
      }
    } catch { /* ignore */ }
  };
  co2Verrechnung();
  setInterval(co2Verrechnung, 5 * 60 * 1000);
  // EEBUS-Konfiguration laden und periodische Prüfung (ablaufende Limits,
  // Heartbeat-Timeout) starten.
  try { loadEebusConfig(db.getSettingRaw("eebusConfig") ?? null); } catch { /* ignore */ }
  // §9-Umsetzung (Growatt-Ansteuerung) laden und mit dem EEBUS-LPP-Empfang
  // verbinden.
  try { loadLppControlConfig(db.getSettingRaw("lppControlConfig") ?? null); } catch { /* ignore */ }
  setLppUmsetzung((aktiv, wert) => { setLppLimit(aktiv, wert); });
  // Push-Benachrichtigung bei Netzeingriff: wenn eine §9- oder §14a-Drosselung
  // eingeht oder wieder aufgehoben wird. notifyTransition feuert nur bei der
  // Flanke und in beide Richtungen.
  setLimitFlankeHandler((useCase, aktiv, wert, dauerSek) => {
    // Je Paragraph prüfen, ob Benachrichtigungen gewünscht sind.
    const notify = db.loadNotifySettings();
    if (useCase === "lpc" && notify.notifyLpc === false) return;
    if (useCase !== "lpc" && notify.notifyLpp === false) return;
    const para = useCase === "lpc" ? "§14a" : "§9";
    const art = useCase === "lpc" ? "Bezugsbegrenzung" : "Einspeisebegrenzung";
    const key = `eebus_limit_${useCase}`;
    const dauerTxt = dauerSek != null ? ` für ${Math.round(dauerSek / 60)} min` : "";
    notifyTransition(
      key, aktiv,
      () => ({
        text: `Netzbetreiber-Eingriff aktiv: ${art} auf ${wert} W${dauerTxt}.`,
        opts: { title: `${para} Drosselung aktiv`, priority: 4, tags: ["warning"], triggerId: `transition:eebus_${useCase}` },
      }),
      () => ({
        text: `${art} nach ${para} wurde aufgehoben. Normalbetrieb.`,
        opts: { title: `${para} Drosselung aufgehoben`, priority: 3, tags: ["white_check_mark"], triggerId: `transition:eebus_${useCase}` },
      }),
    );
  });
  // Ist-Leistung je WR aus den Quellen (powerOf) für die Regelung bereitstellen.
  setIstLeistungProvider((sourceId) => powerOf(sourceId));
  // §14a-Überwachung: Konfiguration laden, Ist-Leistungs-Provider setzen.
  try { loadLpcMonitorConfig(db.getSettingRaw("lpcMonitorConfig") ?? null); } catch { /* ignore */ }
  setLpcIstLeistungProvider((sourceId) => powerOf(sourceId));
  setInterval(() => {
    try { tickEebus(); } catch { /* ignore */ }
    try { const est = getEebusState(); tickLpcMonitor(est.lpc.aktiv, est.lpc.wert); } catch { /* ignore */ }
  }, 10000);
  // Vordefinierte Urlaubs-/Leckageüberwachungsregeln einmalig anlegen.
  try { db.ensureUrlaubsRules(); } catch (e: any) { db.addLog(db.LOG_LEVELS.warn, "server", `ensureUrlaubsRules: ${e?.message ?? e}`); }
  // Regel-Aktion "ctfade" mit der Poller-Funktion verbinden.
  setCtFadeoutProvider((on) => setCtFadeout(on));
  // Regel-Bedingung "ctFadeState" mit dem Lese-Zustand verbinden.
  setCtFadeStateProvider(() => getCtFadeout());
  // Regel-Aktion "ctnoac" (Modus "kein AC-Laden") verbinden.
  setCtNoAcChargeProvider((on) => setCtNoAcCharge(on));
  setCtNoAcChargeStateProvider(() => getCtNoAcCharge());
  setCtNoAcDischargeProvider((on) => setCtNoAcDischarge(on));
  setCtNoAcDischargeStateProvider(() => getCtNoAcDischarge());
  // WP-Grundsteuerung + Warmwasser-Boost für die Automatisierungsregeln.
  setWpControlProvider(async (set, value) => {
    const wp = getSources().find((s) => s.deviceType === "heatpump" && (s.wpAnbindung === "heishamon" || s.wpAnbindung === "heishamon-mqtt"));
    if (!wp) return false;
    const r = await sendHeishaCommands(wp.url ?? "", wp.heishaControlEnabled === true, [{ set, value }]);
    for (const erg of r.results) db.addHeishaLog(wp.id, `[Regel] ${erg.set}`, erg.value, erg.ok, erg.error ?? null);
    return r.ok;
  });
  setWwBoostProvider(async (temp) => { const r = await startWwBoost(temp); return r.ok; });
  // Erreichbare LAN-Adressen ausgeben
  const nets = networkInterfaces();
  for (const ifaces of Object.values(nets)) {
    for (const net of ifaces ?? []) {
      if (net.family === "IPv4" && !net.internal) {
        console.log(`            oder http://${net.address}:${PORT}`);
      }
    }
  }
  // UDP-Discovery-Responder für den emulierten Shelly Pro 3EM starten, damit
  // Marstek-Speicher die Senke automatisch im LAN finden können.
  if (!DEMO) try {
    startShellyDiscovery(
      () => getDiscoverySinkInfo(),
      (m) => db.addLog(db.LOG_LEVELS.info, "shelly-udp", m)
    );
  } catch (e: any) {
    db.addLog(db.LOG_LEVELS.warn, "shelly-udp", `Start fehlgeschlagen: ${e?.message ?? e}`);
  }
  // UDP-Emulation eines Marstek CT002/CT003 (Port 12345) starten – aktiv nur,
  // wenn eine Senke einen CT-Typ emuliert.
  if (!DEMO) try {
    startCtEmulation(
      () => getCtSinkInfo(),
      (m) => db.addLog(db.LOG_LEVELS.info, "marstek-ct", m)
    );
  } catch (e: any) {
    db.addLog(db.LOG_LEVELS.warn, "marstek-ct", `Start fehlgeschlagen: ${e?.message ?? e}`);
  }
});
