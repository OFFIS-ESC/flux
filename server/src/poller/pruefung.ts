// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Alle 30 Sekunden nachsehen, ob Quellen liefern und die Umgebung von FLUX in Ordnung
// ist. Auffälligkeiten gehen in die Störungsliste und verschwinden dort von selbst.

import { meldungVon } from "../gemeinsam/fehlermeldung.js";
import { beschreibungZu } from "../geraete/bausteine/beschreibungen.js";
import fs from "node:fs";
import { BROKER_PORT, DATEN, DEMO } from "../config.js";
import * as db from "../db.js";
import { getEebusState } from "../strom/eebus.js";
import { istPvZeit } from "../auswertung/anomaly.js";
import { getCtFehler } from "../geraete/marstekCt.js";
import { getMqttStatus } from "../netzwerk/mqttbroker.js";
import { heishaNutztInternenBroker } from "../netzwerk/mqttClient.js";
import type { Erklaerung } from "../betrieb/fehlertexte.js";
import { istSystem } from "../gemeinsam/systeme/ausdruck.js";
import { systemBereit, systemVon } from "../systeme/zugriff.js";
import * as pvanlagen from "../strom/pvanlagen.js";
import type { SourceConfig } from "../quellen/sources.js";
import { behoben, erklaere, getStoerungen, nurNoch, stoerung, mitTechnik } from "../betrieb/stoerungen.js";
import { FLUX_START_MS, isFreshForControl, powerOf, sourceStatus } from "./messwerte.js";
import { getCtSinkInfo, getSinkStatus } from "./senken.js";
import { leserAusfall } from "../geraete/accessreader.js";
import { sinks, sourceById, sourceEnabled, sources } from "./zustand.js";

// Rollen mit eigenem Abruf (start.ts) oder die sich von selbst melden (RFID-Leser). Sie haben keine Adresse zum
// Abfragen.
export const EIGENER_ABRUF = new Set<string>(["weather", "fuel", "pleosVehicle", "entsoe", "accessReader"]);

const FOLGE: Record<string, string> = {
  grid: "Verbrauch, Kosten und die Regelung der Speicher stimmen nicht mehr.",
  gridEmu: "Verbrauch, Kosten und die Regelung der Speicher stimmen nicht mehr.",
  pv: "Erzeugung und Eigenverbrauch fehlen in der Anzeige.",
  acBattery: "Ladestand und Leistung fehlen, der Speicher lässt sich nicht steuern.",
  batteryIn: "Die Ladung des Speichers fehlt in der Anzeige.",
  batteryOut: "Die Entladung des Speichers fehlt in der Anzeige.",
  consumer: "Der Verbrauch dieses Geräts fehlt in der Anzeige.",
  evcc: "Das Laden lässt sich nicht steuern, und die Werte sind veraltet.",
  ccuHub: "Die Geräte dahinter lassen sich nicht schalten, und die Werte sind veraltet.",
  securitySpy: "Kameras und Bewegungsmeldungen fehlen.",
};

const min = (ms: number) => {
  if (ms < 5400_000) return `${Math.round(ms / 60_000)} min`;
  if (ms < 172800_000) return `${Math.round(ms / 3600_000)} h`;
  return `${Math.round(ms / 86400_000)} Tagen`;
};

// Quellen, die liefern sollten, es aber nicht tun.
export function stummeQuellen(jetzt = Date.now()): Array<{ s: SourceConfig; seit: number }> {
  const tag = istPvZeit({
    standort: pvanlagen.getPvStandort(),
    jetztMs: jetzt,
    pvStraenge: sources
      .filter((s) => s.role === "pv" && sourceEnabled(s))
      .map((s) => ({ id: s.id, label: s.label, watt: Math.max(0, powerOf(s.id)), gruppe: s.id })),
  });

  return sources.flatMap((s) => {
    const st = sourceStatus[s.id];
    if (!sourceEnabled(s) || EIGENER_ABRUF.has(s.role) || st?.ausgeschaltet) return [];
    if (s.role === "pv" && !tag) return []; // Wechselrichter schlafen nachts
    const seit = st?.lastSuccess ?? FLUX_START_MS;
    return jetzt - seit > Math.max(5 * (s.intervalSec || 5), 300) * 1000 ? [{ s, seit }] : [];
  });
}

// RFID-Leser melden sich selbst. Ein kurzer Neustart ist keine Störung.
function pruefeLeser(): void {
  const weg = sources.flatMap((s) => {
    const a = s.role === "accessReader" && sourceEnabled(s) ? leserAusfall(s, FLUX_START_MS) : null;
    return a && Date.now() - a.seit > 3 * 60_000 ? [{ s, a }] : [];
  });
  nurNoch("leser:", new Set(weg.map(({ s }) => `leser:${s.id}`)));
  for (const { s: quelle, a: aussetzer } of weg) {
    stoerung(
      `leser:${quelle.id}`,
      {
        stufe: "warnung",
        titel: `„${quelle.label}“ ist nicht erreichbar`,
        folge: "Tags und PINs werden nicht erkannt.",
        tun: "Prüfe Strom und WLAN des Lesers, und ob Broker, Zugangsdaten und Topic stimmen.",
        detail: aussetzer.text,
        seite: "zugangskontrolle",
      },
      { seit: aussetzer.seit },
    );
  }
}

function pruefeQuellen(): void {
  // Fehlt die Verbindung zu einer anderen Hauszentrale, meldet sich diese selbst, nicht jede Quelle einzeln.
  const alle = stummeQuellen().filter(({ s }) => {
    const x = systemVon(s);
    return !x || systemBereit(x);
  });
  const ids = new Set(alle.map(({ s }) => `quelle:${s.id}`));
  // Fällt vieles gleichzeitig aus, liegt es selten an den einzelnen Geräten.
  const laut = alle.filter(({ s }) => !getStoerungen().some((x) => x.stumm && x.id === `quelle:${s.id}`));
  if (laut.length >= 5) {
    nurNoch("quelle:", new Set([...ids].filter((id) => !laut.some(({ s }) => `quelle:${s.id}` === id))), true);
    stoerung(
      "quellen",
      {
        stufe: "fehler",
        titel: `${laut.length} Quellen liefern keine Werte`,
        folge: "Anzeige, Auswertung und Regeln arbeiten mit alten oder fehlenden Werten.",
        tun: "Prüfe Router, WLAN und die Verbindung des Rechners, auf dem FLUX läuft.",
        detail: laut.map(({ s }) => s.label).join(", "),
        seite: "status",
      },
      { seit: Math.min(...laut.map((x) => x.seit)) },
    );

    return;
  }

  behoben("quellen");
  nurNoch("quelle:", ids);
  for (const { s: quelle, seit } of alle) {
    const fehler = sourceStatus[quelle.id]?.lastError;
    const erklaerung: Erklaerung = fehler
      ? erklaere(fehler, quelle)
      : { text: "Das Gerät hat bisher keine Werte gesendet." };
    const nie = sourceStatus[quelle.id]?.lastSuccess == null;
    stoerung(
      `quelle:${quelle.id}`,
      {
        stufe: quelle.role === "grid" ? "fehler" : "warnung",
        titel: `„${quelle.label}“ liefert keine Werte`,
        folge:
          (istSystem(quelle.hubTyp) ? "Raumtemperaturen und Ventile sind veraltet." : FOLGE[quelle.role]) ??
          (quelle.deviceType === "heatpump"
            ? "Messwerte und Steuerung der Wärmepumpe fallen aus."
            : "Die Werte sind veraltet."),
        tun: erklaerung.tun ?? "Prüfe die Quelle unter Einstellungen, Quellen.",
        detail: `${nie ? "Seit dem Start von FLUX kein Wert" : `Letzter Wert vor ${min(Date.now() - seit)}`}. ${mitTechnik(erklaerung)}`,
        seite: "status",
      },
      quelle.role === "pv" ? { nachMin: 60 } : { seit },
    ); // morgens Zeit zum Aufwachen lassen
  }
}

// Störung melden: Messwerte lassen sich nicht speichern.
export const datenbankFehler = (m: string) =>
  stoerung("datenbank", {
    stufe: "fehler",
    titel: "FLUX kann keine Daten speichern",
    folge: "Messwerte und geänderte Einstellungen gehen verloren.",
    tun: "Prüfe freien Speicherplatz und Schreibrechte auf dem Rechner und starte FLUX danach neu.",
    detail: m,
    seite: "datenverwaltung",
  });

// Regelmäßig nach Störungen sehen: Quellen ohne Werte, Kartenleser, Datenbank.
export function pruefeZustand(): void {
  pruefeQuellen();
  pruefeLeser();

  // Datenbank: nach einem Fehler so lange probeweise schreiben, bis es wieder geht.
  const logFehler = db.nimmLogFehler();
  if (logFehler) {
    datenbankFehler(logFehler);
  } else if (getStoerungen().some((s) => s.id === "datenbank")) {
    try {
      db.setSettingRaw("schreibprobe", String(Date.now()));
      behoben("datenbank");
    } catch (e) {
      datenbankFehler(meldungVon(e));
    }
  }

  // Speicherplatz
  const speicherplatz = fs.statfsSync(DATEN);
  const freiMb = Math.floor((speicherplatz.bavail * speicherplatz.bsize) / 1e6);
  if (freiMb > 1000) {
    behoben("platte");
  } else {
    stoerung("platte", {
      stufe: freiMb < 200 ? "fehler" : "warnung",
      titel: "Der Speicherplatz wird knapp",
      folge: "Ist er voll, kann FLUX keine Messwerte mehr speichern.",
      tun: "Gib auf dem Rechner Platz frei.",
      detail: `Noch ${freiMb} MB frei`,
      seite: "datenverwaltung",
    });
  }

  // Regelung der Speicher über den nachgebildeten Stromzähler
  for (const senke of sinks) {
    const id = `regelung:${senke.id}`;
    const istZaehlersenke =
      senke.enabled &&
      senke.sinkRole !== "extHems" &&
      (senke.emulatedMeter === "ct002" || senke.emulatedMeter === "ct003");
    if (!istZaehlersenke || !senke.baseSourceId || isFreshForControl(senke.baseSourceId)) {
      behoben(id);
    } else {
      stoerung(
        id,
        {
          stufe: "fehler",
          titel: "Die Speicherregelung ist angehalten",
          folge: "FLUX fährt die Speicher auf 0 W, damit sie nicht nach einem veralteten Messwert laden oder entladen.",
          tun: "Prüfe den Netzzähler. Sobald er wieder misst, läuft die Regelung von selbst weiter.",
          detail: `Keine frische Messung von „${sourceById(senke.baseSourceId)?.label ?? senke.baseSourceId}“`,
          seite: "senken",
        },
        { nachMin: 1 },
      );
    }
  }

  nurNoch("regelung:", new Set(sinks.map((s) => `regelung:${s.id}`)));
  if (getCtFehler() && getCtSinkInfo()) {
    stoerung("ctport", {
      stufe: "fehler",
      titel: "Der nachgebildete Stromzähler ist nicht erreichbar",
      folge: "Die Speicher bekommen keine Vorgaben von FLUX.",
      tun: "Läuft auf dem Rechner ein zweites FLUX oder ein anderes Programm auf UDP-Port 12345? Beende es und starte FLUX neu.",
      detail: getCtFehler()!,
      seite: "senken",
    });
  } else {
    behoben("ctport");
  }

  // Werte, die FLUX per MQTT an andere sendet
  for (const senke of getSinkStatus()) {
    const id = `senden:${senke.id}`;
    if (!senke.enabled || !senke.daten || senke.daten.verbunden) {
      behoben(id);
    } else {
      stoerung(
        id,
        {
          stufe: "warnung",
          titel: `„${senke.name}“ kann keine Werte senden`,
          folge: "Empfänger wie ein Display oder ein anderer Energiemanager sehen alte Werte.",
          tun: "Prüfe Adresse und Zugangsdaten des MQTT-Brokers unter Senken.",
          detail: "MQTT-Broker nicht verbunden",
          seite: "senken",
        },
        { nachMin: 5 },
      );
    }
  }

  nurNoch("senden:", new Set(getSinkStatus().map((s) => `senden:${s.id}`)));

  if (!DEMO) {
    const broker = getMqttStatus();
    // In Home Assistant ist der Broker ab Werk aus. Das ist nur dann ein Fehler, wenn ein Gerät ihn braucht.
    const braucht = BROKER_PORT
      ? []
      : sources.filter(
          (s) =>
            s.enabled !== false &&
            (heishaNutztInternenBroker(s) ||
              ((beschreibungZu(s.role)?.mqtt || s.role === "accessReader") &&
                !(s.geraeteMqttExtern && s.geraeteMqttHost))),
        );

    if (broker.laeuft || (!BROKER_PORT && !braucht.length)) {
      behoben("mqtt");
    } else if (!BROKER_PORT) {
      stoerung(
        "mqtt",
        {
          stufe: "warnung",
          titel: "Für manche Geräte fehlt ein MQTT-Broker",
          folge: `Keine Werte von: ${braucht.map((s) => s.label).join(", ")}.`,
          tun: "Wähle bei diesen Quellen den Mosquitto broker von Home Assistant oder schalte den Broker von FLUX in der Konfiguration der App ein.",
          seite: "quellen",
        },
        { nachMin: 2 },
      );
    } else {
      stoerung(
        "mqtt",
        {
          stufe: "warnung",
          titel: "Der eingebaute MQTT-Broker läuft nicht",
          folge: "Geräte, die ihre Werte per MQTT an FLUX senden, fallen aus.",
          tun: `Meist belegt ein anderes Programm den Port ${broker.port}. Nutzt du nur einen eigenen Broker, kannst du diese Meldung stummschalten.`,
          detail: broker.fehler ?? undefined,
          seite: "status",
        },
        { nachMin: 2 },
      );
    }
  }

  // Steuerbox. Abgeregelt wird bei einem Ausfall ausdrücklich nicht.
  const zustand = getEebusState();
  if (zustand.enabled && zustand.failsafeAktiv) {
    stoerung(
      "steuerbox",
      {
        stufe: "warnung",
        titel: "Die Steuerbox des Netzbetreibers meldet sich nicht",
        folge: "Neue Vorgaben kommen nicht an. FLUX regelt deshalb nichts ab.",
        tun: "Prüfe Netzwerk und Strom der Steuerbox und den EEBUS-Dienst.",
        detail: zustand.letzterHeartbeat
          ? `Letztes Lebenszeichen ${new Date(zustand.letzterHeartbeat).toLocaleString("de-DE")}`
          : undefined,
        seite: "eebus",
      },
      { nachMin: 5 },
    );
  } else {
    behoben("steuerbox");
  }
}
