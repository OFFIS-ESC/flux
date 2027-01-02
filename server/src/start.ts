// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Alles, was nach dem Start des Servers regelmäßig läuft: Abrufe, Nachberechnungen und das Verbinden der Regeln.

import { meldungVon } from "./gemeinsam/fehlermeldung.js";
import { anlageLive } from "./anlage/live.js";
import { bestaetigt } from "./anlage/stand.js";
import { merkeSollwerte } from "./waerme/thermostatSoll.js";
import { networkInterfaces } from "node:os";
import { initAccessControl, setAccessAktionRunner, setAccessRegelTrigger } from "./geraete/accesscontrol.js";
import { initAccessReader, pollExterneReader } from "./geraete/accessreader.js";
import { schutzAktiv, startpasswortGilt } from "./nutzer/auth.js";
import { getLetzteCo2Intensitaet, holeCo2Intensitaet, setLetzteCo2Intensitaet } from "./strom/co2.js";
import { ALS_APP, DEMO, PORT, BROKER_PORT, BROKER_UMGEZOGEN, MOSQUITTO_PORTS } from "./config.js";
import * as db from "./db.js";
import {
  getEebusState,
  loadEebusConfig,
  setLimitFlankeHandler,
  setLppUmsetzung,
  stelleLimitsWiederHer,
  tickEebus,
} from "./strom/eebus.js";
import { parseStationIds, readFuelPrices, readFuelStation, setFuelState } from "./geraete/fuel.js";
import { sendHeishaCommands } from "./geraete/heishaControl.js";
import {
  loadLpcMonitorConfig,
  setLpcIstLeistungProvider,
  setLpcTeilLeistungProvider,
  tickLpcMonitor,
} from "./strom/lpcMonitor.js";
import { loadLppControlConfig, setIstLeistungProvider, setLppLimit } from "./strom/lppControl.js";
import { starteHomeAssistant } from "./homeassistant/homeassistant.js";
import { starteEingang } from "./homeassistant/eingang.js";
import { startCtEmulation } from "./geraete/marstekCt.js";
import { starteAusloeser } from "./regeln/ausloeser.js";
import { beobachteDienst, haDienst } from "./homeassistant/app.js";
import { reconcileMqtt } from "./netzwerk/mqttClient.js";
import { sperreBroker, startMqttBroker } from "./netzwerk/mqttbroker.js";
import { notifyTransition } from "./nutzer/notify.js";
import { autoZustand } from "./homeassistant/geraetearten.js";
import { istSystem } from "./gemeinsam/systeme/ausdruck.js";
import { starteSysteme } from "./systeme/ausgang.js";
import { systemStandort } from "./systeme/zugriff.js";
import { readSource } from "./quellen/fetcher.js";
import { readPleosData, setPleosState } from "./geraete/pleos.js";
import {
  getCtFadeout,
  getCtNoAcCharge,
  getCtNoAcDischarge,
  getCtSinkInfo,
  getDiscoverySinkInfo,
  getSources,
  powerOf,
  setCtFadeout,
  setCtNoAcCharge,
  setCtNoAcDischarge,
} from "./poller.js";
import { berechneUndUebernehmeFahrplan, sendAutoFahrplanNotify } from "./routen/fahrplan.js";
import { holeWetterKonfiguriert } from "./routen/photovoltaik.js";
import { aktualisierePrognoseRoh, ladePrognoseRohPersistiert, sammleSteuerDaten } from "./routen/prognosedaten.js";
import {
  manualTrigger,
  runAccessAction,
  setCtFadeoutProvider,
  setCtFadeStateProvider,
  setCtNoAcChargeProvider,
  setCtNoAcChargeStateProvider,
  setCtNoAcDischargeProvider,
  setCtNoAcDischargeStateProvider,
  setWpControlProvider,
  setWwBoostProvider,
} from "./regeln/rules.js";
import { startShellyDiscovery } from "./geraete/shellyudp.js";
import { starteUpdateSuche } from "./betrieb/updates.js";
import { behoben, erklaere, stoerung, ueberwacht, mitTechnik } from "./betrieb/stoerungen.js";
import { pruefePlan, setSaugerQuellen } from "./sauger/sauger.js";
import { pruefeUrlaub } from "./regeln/urlaub.js";
import { APP_VERSION } from "./version.js";
import { backfillAussenTempModus, backfillKompressorHz, backfillPumpeEnergie, backfillWpKpi } from "./waerme/wpkpi.js";
import { startWpScheduler } from "./waerme/wpScheduler.js";
import { startWwBoost } from "./waerme/wwBoost.js";
import { steuerWp } from "./waerme/wpGeraet.js";

// Eingebauten MQTT-Broker starten. Gehört der Port in Home Assistant schon dem Mosquitto broker, bleibt er aus.
function starteBroker() {
  if (BROKER_UMGEZOGEN) {
    stoerung("mqtt_port", {
      stufe: "warnung",
      titel: `Der MQTT-Broker von FLUX hat jetzt den Port ${BROKER_PORT}`,
      folge: "Geräte, die noch an Port 1884 senden, erreichen FLUX nicht mehr. Der Port gehört dem Mosquitto broker.",
      tun: `Trage in der Konfiguration der App ${BROKER_PORT} ein, starte FLUX neu und stelle die Geräte um.`,
      seite: "status",
    });
  } else {
    behoben("mqtt_port");
  }

  void beobachteDienst(() => reconcileMqtt(getSources()))
    .then(() => {
      if (BROKER_PORT && haDienst() && MOSQUITTO_PORTS.includes(BROKER_PORT)) {
        return sperreBroker(
          BROKER_PORT,
          `Port ${BROKER_PORT} gehört dem Mosquitto broker von Home Assistant. Trage in der Konfiguration der App 1885 ein.`,
        );
      }

      if (BROKER_PORT) {
        return startMqttBroker(BROKER_PORT).then(() =>
          db.addLog(db.LOG_LEVELS.info, "mqtt", `MQTT-Broker gestartet auf Port ${BROKER_PORT}`),
        );
      }
    })
    .catch((e: unknown) => db.addLog(db.LOG_LEVELS.warn, "mqtt", `MQTT-Broker-Start fehlgeschlagen: ${meldungVon(e)}`));
}

// Leser für Karten und PINs anbinden. Kommt nach dem Broker, denn darüber melden sie sich.
function starteZugangskontrolle() {
  try {
    initAccessReader(() => getSources());
  } catch (e) {
    db.addLog(db.LOG_LEVELS.warn, "access", `Reader-Init fehlgeschlagen: ${meldungVon(e)}`);
  }

  // Zugangskontrolle Schritt 2: Whitelist-Auswertung + Aktions-/Regel-Runner.
  try {
    setAccessAktionRunner((action, triggerId) => runAccessAction(action, getSources(), triggerId));
    setAccessRegelTrigger((ruleId) => {
      void manualTrigger(ruleId, true);
    });
    initAccessControl();
  } catch (e) {
    db.addLog(db.LOG_LEVELS.warn, "access", `Zugangskontroll-Init fehlgeschlagen: ${meldungVon(e)}`);
  }

  // Externe Reader-Broker regelmäßig auf neue Ereignisse prüfen (der lokale
  // Broker liefert über den Listener sofort; extern wird gepollt).
  setInterval(
    ueberwacht(
      "zugang:abruf",
      "Die Zugangskontrolle liest nicht",
      "Tags und PINs werden womöglich nicht erkannt.",
      pollExterneReader,
    ),
    2000,
  );
}

// CO₂-Intensität des Stromnetzes jede Stunde holen, sofern ein Token eingetragen ist.
function starteCo2Abruf() {
  const co2Abruf = ueberwacht(
    "co2",
    "Die CO₂-Werte des Stromnetzes fehlen",
    "Die CO₂-Bilanz rechnet mit dem letzten bekannten Wert weiter.",
    async () => {
      const token = getSources().find((s) => s.role === "entsoe" && s.enabled !== false)?.entsoeToken ?? "";
      if (!token) return;
      const r = await holeCo2Intensitaet({ token });
      if (!r.ok) throw new Error(r.error ?? "ENTSO-E lieferte keine Werte");
      if (r.gPerKwh != null) setLetzteCo2Intensitaet(r.gPerKwh);
    },
    { ab: 3 },
  );

  void co2Abruf();
  setInterval(co2Abruf, 60 * 60 * 1000);
}

// Wetter, Raumsolltemperaturen und die Daten für den Fahrplan der Wärmepumpe regelmäßig auffrischen.
function startePrognosen() {
  const wetter = ueberwacht(
    "wetter",
    "Die Wettervorhersage kommt nicht an",
    "Wetterseite und Fahrplan der Wärmepumpe nutzen den letzten Stand.",
    async () => {
      const w = await holeWetterKonfiguriert(7, true, 14);
      if (!w.ok && !w.keineQuelle) throw new Error(w.error);
    },
    { ab: 2 },
  );

  setTimeout(wetter, 12000);
  setInterval(wetter, 60 * 60 * 1000);

  setInterval(
    () => {
      try {
        merkeSollwerte();
      } catch {
        /* beim nächsten Mal */
      }
    },
    10 * 60 * 1000,
  ); // Solltemperaturen der Räume für die Heizlast

  ladePrognoseRohPersistiert();
  const prognose = ueberwacht(
    "fahrplan:daten",
    "Die Daten für den Fahrplan werden nicht aktualisiert",
    "Der Fahrplan der Wärmepumpe rechnet mit dem letzten Stand.",
    aktualisierePrognoseRoh,
    { ab: 2 },
  );

  setTimeout(prognose, 8000);
  setInterval(prognose, 15 * 60 * 1000);
}

// Jeden Abend den Fahrplan der Wärmepumpe für morgen übernehmen, wenn es eingeschaltet ist.
function starteAutoFahrplan() {
  const fehltFahrplan = (detail: string) =>
    stoerung("fahrplan:auto", {
      stufe: "warnung",
      ereignis: true,
      titel: "Der Fahrplan der Wärmepumpe für morgen wurde nicht erstellt",
      folge: "Morgen gilt der bisherige Fahrplan dieses Wochentags.",
      tun: "Öffne den Fahrplan und übernimm bei Bedarf selbst eine Empfehlung.",
      detail,
      seite: "wp-fahrplan",
    });

  const autoFahrplanTick = async () => {
    const modus = db.getSettingRaw("autoFahrplanModus") || "aus";
    if (modus === "aus") return behoben("fahrplan:auto");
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
      if (!tempOk || !pvOk || !spotOk || !co2Ok) {
        // noch nicht alle Daten da
        if (jetzt.getHours() >= Math.max(21, abendStunde + 1)) {
          fehltFahrplan(
            `Es fehlt noch: ${[!tempOk && "Temperaturvorhersage", !pvOk && "PV-Prognose", !spotOk && "Börsenpreise", !co2Ok && "CO₂-Prognose"].filter(Boolean).join(", ")}`,
          );
        }

        return;
      }

      const erg = await berechneUndUebernehmeFahrplan(morgenIso, modus);
      if (erg.ok) {
        behoben("fahrplan:auto");
        db.setSettingRaw("autoFahrplanLetzte", morgenIso);
        db.addLog(db.LOG_LEVELS.info, "autofahrplan", `Fahrplan für ${morgenIso} automatisch übernommen (${modus})`);
        void sendAutoFahrplanNotify(morgenIso, modus, erg);
      } else {
        fehltFahrplan(erg.error ?? "Die Berechnung lieferte kein Ergebnis");
      }
    } catch (e) {
      fehltFahrplan(meldungVon(e));
    }
  };

  setTimeout(autoFahrplanTick, 20000);
  setInterval(autoFahrplanTick, 20 * 60 * 1000);
}

// Spritpreise und Fahrzeugdaten abrufen. Jede Quelle hat ihren eigenen Abstand.
function starteSpritUndFahrzeug() {
  const letzterAbruf = new Map<string, number>();
  const faellig = (src: any, defaultSec: number): boolean => {
    const sec = Math.max(60, src.intervalSec || defaultSec);
    const last = letzterAbruf.get(src.id) ?? 0;
    if (Date.now() - last < sec * 1000) return false;
    letzterAbruf.set(src.id, Date.now());
    return true;
  };

  const dienst = (id: string, ok: boolean, titel: string, folge: string, fehler: string | undefined, seite: string) => {
    if (ok) return behoben(id);
    const erklaerung = erklaere(fehler);
    stoerung(
      id,
      {
        stufe: "warnung",
        titel,
        folge,
        tun: erklaerung.tun ?? "Prüfe die Zugangsdaten unter Einstellungen, Quellen.",
        detail: mitTechnik(erklaerung),
        seite,
      },
      { ab: 3 },
    );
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
        const preise = await readFuelPrices(cfg);
        if (preise.ok) {
          const st = await readFuelStation(cfg);
          if (st.name)
            preise.stationName = st.place && !st.name.includes(st.place) ? `${st.name}, ${st.place}` : st.name;
        }
        const key = `${src.id}::${stationId}`;
        setFuelState(key, preise);
        dienst(
          `sprit:${key}`,
          preise.ok,
          `Spritpreise für „${preise.stationName ?? src.label}“ kommen nicht an`,
          "Die Preise bleiben auf dem letzten Stand.",
          preise.error,
          "spritpreise",
        );

        if (preise.ok && src.fuelPersist) {
          const d = new Date();
          const pad = (n: number) => String(n).padStart(2, "0");
          const ts = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
          db.saveFuelPrice(key, ts, preise.e5 ?? null, preise.e10 ?? null, preise.diesel ?? null);
        }
      } catch (e: any) {
        dienst(
          `sprit:${src.id}::${stationId}`,
          false,
          `Spritpreise für „${src.label}“ kommen nicht an`,
          "Die Preise bleiben auf dem letzten Stand.",
          e?.message,
          "spritpreise",
        );
      }
    }
  };

  // Fahrzeugdaten (Pleos): Positionsverlauf nur bei aktivierter Persistierung und
  // echter Positionsänderung.
  const pleosTick = async () => {
    for (const src of getSources().filter((s) => s.role === "pleosVehicle" && s.enabled !== false)) {
      if (!faellig(src, 300)) continue;
      try {
        const daten = istSystem(src.connection)
          ? await readSource(src).then((r) => autoZustand(r, systemStandort(src)))
          : await readPleosData({
              brand: src.pleosBrand ?? "hyundai",
              clientId: src.pleosClientId ?? "",
              clientSecret: src.pleosClientSecret ?? "",
              vin: src.pleosVin ?? "",
            });

        setPleosState(src.id, daten);
        dienst(
          `fahrzeug:${src.id}`,
          daten.ok,
          `Fahrzeugdaten von „${src.label}“ kommen nicht an`,
          "Ladestand und Reichweite sind veraltet, Regeln dazu lösen nicht aus.",
          daten.error,
          "elektroauto",
        );

        if (daten.ok && src.pleosPersistPos && daten.lat != null && daten.lon != null) {
          const dt = new Date();
          const pad = (n: number) => String(n).padStart(2, "0");
          const ts = `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}:00`;
          const letzte = db.getVehiclePos(src.id, "0000", "9999").slice(-1)[0];
          const gleich =
            letzte && Math.abs(letzte.lat - daten.lat) < 0.00005 && Math.abs(letzte.lon - daten.lon) < 0.00005;
          if (!gleich) db.saveVehiclePos(src.id, ts, daten.lat, daten.lon, daten.soc ?? null);
        }

        // Gewählte Fahrzeug-Messwerte (persistLabels) in device_data aufzeichnen.
        if (daten.ok) {
          const gewaehlt = new Set(src.persistLabels ?? []);
          if (gewaehlt.size > 0) {
            const werte: Record<string, number | null | undefined> = {
              Ladestand: daten.soc,
              Reichweite: daten.rangeKm,
              Kilometerstand: daten.odometerKm,
              Ladeziel: daten.limitSoc,
              Ladezeit: daten.timeToFullMin,
              Innentemperatur: daten.innenTemp,
              "12-V-Batterie": daten.twelveVSoc,
            };

            const series: Record<string, number> = {};
            for (const [label, v] of Object.entries(werte)) {
              if (gewaehlt.has(label) && typeof v === "number") series[label] = v;
            }
            if (Object.keys(series).length > 0) {
              const dt2 = new Date();
              const p2 = (n: number) => String(n).padStart(2, "0");
              const ts2 = `${dt2.getFullYear()}-${p2(dt2.getMonth() + 1)}-${p2(dt2.getDate())}T${p2(dt2.getHours())}:${p2(dt2.getMinutes())}:00`;
              db.saveDeviceDataSmart(src.id, ts2, series);
            }
          }
        }
      } catch (e: any) {
        dienst(
          `fahrzeug:${src.id}`,
          false,
          `Fahrzeugdaten von „${src.label}“ kommen nicht an`,
          "Ladestand und Reichweite sind veraltet, Regeln dazu lösen nicht aus.",
          e?.message,
          "elektroauto",
        );
      }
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
      if (n > 0) {
        db.addLog(db.LOG_LEVELS.info, "fuel", `Spritpreis-Historie migriert: ${n} Einträge für ${src.label ?? src.id}`);
      }
    }
  }

  void fuelTick();
  void pleosTick();
  setInterval(() => {
    void fuelTick();
    void pleosTick();
  }, 30 * 1000);
}

// Kennzahlen der Wärmepumpe für frühere Tage nachrechnen und leere Tage entfernen.
function bereinigeWpKennzahlen() {
  try {
    const weg = db.cleanupLeereWpKpiTage();
    if (weg > 0) db.addLog(db.LOG_LEVELS.info, "wpkpi", `${weg} leere KPI-Tagessätze bereinigt`);
  } catch (e) {
    db.addLog(db.LOG_LEVELS.warn, "wpkpi", `Bereinigung: ${meldungVon(e)}`);
  }

  // WP-KPI-Backfill: fehlende Tagessätze einmalig vorberechnen (verzögert, damit der
  // Start nicht blockiert). Danach sind lange Auswertungszeiträume schnell.
  setTimeout(() => {
    backfillWpKpi()
      .then((r) => {
        if (r.berechnet > 0) db.addLog(db.LOG_LEVELS.info, "wpkpi", `KPI-Backfill: ${r.berechnet} Tage vorberechnet`);
      })
      // Danach die modusgetrennte Außentemperatur für Alt-Tage nachtragen (für den
      // COP-Scatterplot). Rohdaten liegen vor, daher einmalig neu durchrechnen.
      .then(() => backfillAussenTempModus())
      .then((r) => {
        if (r.aktualisiert > 0) {
          db.addLog(db.LOG_LEVELS.info, "wpkpi", `Außentemperatur-Backfill: ${r.aktualisiert} Tage ergänzt`);
        }
      })
      // Danach den Heizkreispumpenverbrauch (energiePumpeKwh) für Alt-Tage nachtragen.
      .then(() => backfillPumpeEnergie())
      .then((r) => {
        if (r.aktualisiert > 0) {
          db.addLog(db.LOG_LEVELS.info, "wpkpi", `Heizkreispumpen-Backfill: ${r.aktualisiert} Tage ergänzt`);
        }
      })
      .then(() => backfillKompressorHz())
      .then((r) => {
        if (r.aktualisiert > 0) {
          db.addLog(db.LOG_LEVELS.info, "wpkpi", `Kompressorfrequenz für ${r.aktualisiert} Tage nachgetragen`);
        }
      })
      .catch((e: unknown) =>
        db.addLog(db.LOG_LEVELS.error, "wpkpi", `Nachberechnung der Kennzahlen abgebrochen: ${meldungVon(e)}`),
      );
  }, 30000);
}

// Alle fünf Minuten den Netzbezug mit der CO₂-Intensität verrechnen.
function starteCo2Bilanz() {
  const co2Verrechnung = ueberwacht(
    "co2:bilanz",
    "Die CO₂-Bilanz wird nicht fortgeschrieben",
    "In der CO₂-Auswertung entstehen Lücken.",
    () => {
      {
        const intens = getLetzteCo2Intensitaet();
        if (!intens) return;
        const zweistellig = (n: number) => String(n).padStart(2, "0");
        const now = new Date();
        // Die letzten ~40 min abdecken (mehrere Viertelstunden, falls ein Tick ausfiel).
        const von = new Date(now.getTime() - 45 * 60 * 1000);
        const isoTs = (d: Date) =>
          `${d.getFullYear()}-${zweistellig(d.getMonth() + 1)}-${zweistellig(d.getDate())}T${zweistellig(d.getHours())}:${zweistellig(d.getMinutes())}`;
        const vs = db.getViertelstunden(isoTs(von), isoTs(now));
        // Nur abgeschlossene Viertelstunden (nicht die laufende) schreiben.
        const laufendeVs = new Date(now);
        laufendeVs.setMinutes(Math.floor(now.getMinutes() / 15) * 15, 0, 0);
        for (const v of vs) {
          const tsVoll = v.ts.length === 16 ? `${v.ts}:00` : v.ts;
          if (new Date(tsVoll) >= laufendeVs) continue; // laufende VS überspringen
          const eigen = (v.verbrauchPv ?? 0) + (v.verbrauchSpeicher ?? 0);
          db.saveCo2(tsVoll, intens.gPerKwh, v.bezogen ?? 0, v.eingespeist ?? 0, eigen);
        }
      }
    },
  );

  void co2Verrechnung();
  setInterval(co2Verrechnung, 5 * 60 * 1000);
}

// Vorgaben des Netzbetreibers nach § 14a und § 9: Einstellungen laden, überwachen und melden.
function starteNetzsteuerung() {
  const kaputt = (k: string, e: unknown) =>
    stoerung(`einstellung:${k}`, {
      stufe: "fehler",
      titel: "Einstellungen zur Netzsteuerung sind unlesbar",
      folge: "FLUX verwendet die Grundeinstellung und setzt Vorgaben des Netzbetreibers womöglich nicht um.",
      tun: "Öffne die Netzsteuerung, prüfe die Angaben und speichere sie neu.",
      detail: `${k}: ${meldungVon(e)}`,
      seite: "eebus",
    });

  // EEBUS-Konfiguration laden und periodische Prüfung (ablaufende Limits,
  // Heartbeat-Timeout) starten.
  try {
    loadEebusConfig(db.getSettingRaw("eebusConfig") ?? null);
  } catch (e) {
    kaputt("eebusConfig", e);
  }

  // §9-Umsetzung (Growatt-Ansteuerung) laden und mit dem EEBUS-LPP-Empfang
  // verbinden.
  try {
    loadLppControlConfig(db.getSettingRaw("lppControlConfig") ?? null);
  } catch (e) {
    kaputt("lppControlConfig", e);
  }

  setLppUmsetzung((aktiv, wert) => {
    setLppLimit(aktiv, wert);
  });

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
      key,
      aktiv,
      () => ({
        text: `Netzbetreiber-Eingriff aktiv: ${art} auf ${wert} W${dauerTxt}.`,
        opts: {
          title: `${para} Drosselung aktiv`,
          priority: 4,
          tags: ["warning"],
          triggerId: `transition:eebus_${useCase}`,
        },
      }),
      () => ({
        text: `${art} nach ${para} wurde aufgehoben. Normalbetrieb.`,
        opts: {
          title: `${para} Drosselung aufgehoben`,
          priority: 3,
          tags: ["white_check_mark"],
          triggerId: `transition:eebus_${useCase}`,
        },
      }),
    );
  });

  // Ist-Leistung je WR aus den Quellen (powerOf) für die Regelung bereitstellen.
  setIstLeistungProvider((sourceId) => powerOf(sourceId));
  stelleLimitsWiederHer();
  // §14a-Überwachung: Konfiguration laden, Ist-Leistungs-Provider setzen.
  try {
    loadLpcMonitorConfig(db.getSettingRaw("lpcMonitorConfig") ?? null);
  } catch (e) {
    kaputt("lpcMonitorConfig", e);
  }

  setLpcIstLeistungProvider((sourceId) => powerOf(sourceId));
  setLpcTeilLeistungProvider((id) => {
    const a = bestaetigt();
    return a ? (anlageLive(a).teile[id]?.w ?? null) : null;
  });
  const netz = ueberwacht(
    "netz:takt",
    "Vorgaben des Netzbetreibers werden nicht überwacht",
    "Abgelaufene Begrenzungen werden womöglich nicht aufgehoben.",
    tickEebus,
  );

  const lpc = ueberwacht(
    "netz:lpc",
    "Die Begrenzung des Bezugs wird nicht überwacht",
    "Überschreitungen nach § 14a fallen nicht auf.",
    () => {
      const est = getEebusState();
      tickLpcMonitor(est.lpc.aktiv, est.lpc.wert);
    },
  );

  setInterval(() => {
    void netz();
    void lpc();
  }, 10000);
}

// Urlaubsmodus und Wochenplan der Saugroboter regelmäßig prüfen.
function starteUrlaubUndSauger() {
  const urlaub = ueberwacht(
    "urlaub",
    "Der Urlaubsmodus lässt sich nicht prüfen",
    "Er beginnt oder endet womöglich nicht zur geplanten Zeit.",
    () => pruefeUrlaub(),
  );

  setTimeout(urlaub, 10_000);
  setInterval(urlaub, 30_000);
  // Saugroboter: Wochenplan. Die Abfrage selbst läuft im Takt der Quellen.
  setSaugerQuellen(getSources);
  const sauger = ueberwacht(
    "sauger:plan",
    "Der Wochenplan der Saugroboter lässt sich nicht prüfen",
    "Geplante Reinigungen starten womöglich nicht.",
    () => pruefePlan(),
  );

  setTimeout(sauger, 15_000);
  setInterval(sauger, 20_000);
}

// Regeln schalten Speicher, Wärmepumpe und Warmwasser über diese Anschlüsse.
function verbindeRegeln() {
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
    const wp = steuerWp(getSources());
    if (!wp) return false;
    const r = await sendHeishaCommands(wp.url ?? "", wp.heishaControlEnabled === true, [{ set, value }]);
    for (const erg of r.results) db.addHeishaLog(wp.id, `[Regel] ${erg.set}`, erg.value, erg.ok, erg.error ?? null);
    return r.ok;
  });

  setWwBoostProvider(async (temp) => {
    const r = await startWwBoost(temp);
    return r.ok;
  });
}

// Adressen im Heimnetz ausgeben, unter denen FLUX erreichbar ist.
function zeigeAdressen() {
  const nets = networkInterfaces();
  for (const ifaces of Object.values(nets)) {
    for (const net of ifaces ?? []) {
      if (net.family === "IPv4" && !net.internal) {
        console.log(`            oder http://${net.address}:${PORT}`);
      }
    }
  }
}

// Nachgebildete Stromzähler für Speicher anbieten (Shelly über UDP und Marstek CT).
function starteZaehlernachbau() {
  if (!DEMO) {
    try {
      startShellyDiscovery(
        () => getDiscoverySinkInfo(),
        (m) => db.addLog(db.LOG_LEVELS.info, "shelly-udp", m),
      );
    } catch (e) {
      db.addLog(db.LOG_LEVELS.warn, "shelly-udp", `Start fehlgeschlagen: ${meldungVon(e)}`);
    }
  }

  // UDP-Emulation eines Marstek CT002/CT003 (Port 12345) starten – aktiv nur,
  // wenn eine Senke einen CT-Typ emuliert.
  if (!DEMO) {
    try {
      startCtEmulation(
        () => getCtSinkInfo(),
        (m) => db.addLog(db.LOG_LEVELS.info, "marstek-ct", m),
      );
    } catch (e) {
      db.addLog(db.LOG_LEVELS.warn, "marstek-ct", `Start fehlgeschlagen: ${meldungVon(e)}`);
    }
  }
}

// Alles, was nach dem Start dauerhaft läuft. Eine Übersicht steht in docs/ARCHITEKTUR.md.
export function starteDienste(): void {
  console.log(`FLUX läuft auf http://localhost:${PORT}`);
  db.addLog(db.LOG_LEVELS.info, "server", `FLUX ${APP_VERSION} gestartet auf Port ${PORT}`);
  if (startpasswortGilt() && !ALS_APP) {
    console.log("Startpasswort: flux. FLUX fragt nach der ersten Anmeldung nach einem eigenen.");
  }
  if (!schutzAktiv()) {
    console.log(
      "Hinweis: FLUX ist ohne Anmeldung erreichbar. Ein Passwort setzt du unter Einstellungen, Nutzer & Zugriff.",
    );
  }

  if (!DEMO) starteUpdateSuche(APP_VERSION);
  void starteEingang();
  void starteSysteme();
  setTimeout(() => {
    void starteHomeAssistant();
  }, 15000); // erst, wenn die Quellen gelesen sind
  // Eingebauten MQTT-Broker (Aedes) starten. Geräte publizieren
  // dort ihren Zustand; die Topics sind auf der Statusseite einsehbar.
  starteAusloeser();
  starteBroker();

  // Zugangskontrolle: MQTT-Reader-Empfang initialisieren (nach dem Broker-Start).
  starteZugangskontrolle();

  // CO₂-Intensität (ENTSO-E) stündlich abrufen und je Viertelstunde mit dem
  // aktuellen Netzbezug verrechnen. Nur wenn ein Token konfiguriert ist.
  starteCo2Abruf(); // stündlich

  // Prognose-Rohdaten (Wetter/PV/CO₂) für die Fahrplanseite vorhalten: beim Start aus
  // der Persistenz laden (sofort verfügbar), dann im Hintergrund frisch berechnen und
  // regelmäßig (alle 15 min) aktualisieren. So lädt die Seite ohne Wartezeit.
  // Wetter regelmäßig abrufen und persistieren (neue Prognose überschreibt alte).
  // Bright Sky aktualisiert die DWD-Vorhersage ~4x täglich; stündlich reicht.
  startePrognosen(); // kurz nach Start, dann alle 15 min

  // Automatische Fahrplanübernahme für den FOLGETAG: Sobald alle nötigen Prognosedaten
  // für morgen vorliegen (abends), wird der Fahrplan nach der gewählten Option berechnet
  // und für den morgigen Wochentag übernommen – der heutige Tag bleibt unangetastet.
  starteAutoFahrplan(); // alle 20 min prüfen

  // Spritpreise + Fahrzeugdaten: je Quelle konfigurierbares Intervall (intervalSec,
  // Default 300 s). Persistierung je Quelle nur, wenn aktiviert.
  // Je-Quelle-Intervall-Steuerung: ein 30-s-Basistakt prüft, ob das individuell
  // konfigurierte Intervall einer Quelle (intervalSec, Default 300 s) fällig ist.
  starteSpritUndFahrzeug();

  // Wochen-Fahrplan-Scheduler der Wärmepumpe starten (minütlicher Takt + Catch-up).
  startWpScheduler();

  // Fälschlich persistierte leere KPI-Tagessätze entfernen (z.B. frühere Zukunftstage).
  bereinigeWpKennzahlen();

  // Verrechnung alle 5 min: die gerade abgeschlossene(n) Viertelstunde(n) aus den
  // gespeicherten Viertelstundenwerten (echte Zählerdifferenzen) mit der bekannten
  // Netzintensität verrechnen und in co2_log ablegen. Das ist robust gegen den
  // früheren Fehler, bei dem nur der MOMENTANE Netzbezug zum Tick-Zeitpunkt zählte –
  // dadurch waren die meisten Viertelstunden fälschlich 0. Jetzt wird der tatsäch-
  // liche Bezug/Einspeisung/Eigenverbrauch der Viertelstunde verwendet, unabhängig
  // davon, ob zum Abfragezeitpunkt gerade Netzbezug herrscht.
  starteCo2Bilanz();
  starteNetzsteuerung();
  // Urlaubsmodus: geplanten Beginn und letzten Tag bemerken.
  starteUrlaubUndSauger();
  // Regel-Aktion "ctfade" mit der Poller-Funktion verbinden.
  verbindeRegeln();
  // Erreichbare LAN-Adressen ausgeben
  zeigeAdressen();

  // UDP-Discovery-Responder für den emulierten Shelly Pro 3EM starten, damit
  // Marstek-Speicher die Senke automatisch im LAN finden können.
  starteZaehlernachbau();
}
