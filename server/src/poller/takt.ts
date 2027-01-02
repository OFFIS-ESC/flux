// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Quellen im Takt abfragen und alles Weitere anstoßen.

import { istBaustein } from "../geraete/bausteine/beschreibungen.js";
import { istSystem } from "../gemeinsam/systeme/ausdruck.js";
import * as anomalyModule from "../auswertung/anomaly.js";
import { getAllHubSubDevices } from "../geraete/ccu.js";
import { MIN_INTERVAL_SEC } from "../config.js";
import * as db from "../db.js";
import { setCustomProfiles } from "../strom/emu.js";
import { readSource, type SourceReadResult } from "../quellen/fetcher.js";
import { getAllHueSubDevices } from "../geraete/hue.js";
import { log } from "../betrieb/logger.js";
import { getLppControlConfig, regelLpp } from "../strom/lppControl.js";
import { ergaenze } from "../homeassistant/ergaenzung.js";
import { fortlaufend } from "../strom/zaehler.js";
import { reconcileMqtt } from "../netzwerk/mqttClient.js";
import { sendNtfy } from "../nutzer/notify.js";
import * as pvanlagen from "../strom/pvanlagen.js";
import { setPersistDisabled } from "../regeln/rules.js";
import type { SourceConfig } from "../quellen/sources.js";
import { pushe, ueberwacht } from "../betrieb/stoerungen.js";
import { getSwitchState, resolveSwitchChannel } from "../quellen/switch.js";
import type { FullState } from "../types.js";
import {
  ensureStatus,
  FLUX_START_MS,
  isFreshForControl,
  lastRead,
  markUnreachable,
  powerOf,
  recordError,
  recordSuccess,
  sourceStatus,
} from "./messwerte.js";
import { checkDrosselung, switchStateCache } from "./regelwerk.js";
import { loadStartDaySums, recomputeDay } from "./tageswerte.js";
import { tagVon } from "../regeln/urlaub.js";
import { EIGENER_ABRUF, datenbankFehler, pruefeZustand } from "./pruefung.js";
import { getState } from "./uebersicht.js";
import {
  brennerZustand,
  brennstoffZaehler,
  hauptwert,
  machtWarmwasser,
  verarbeiteBrenner,
  verarbeiteBrennstoff,
} from "../waerme/brennstoff.js";
import { ortVorschlag, reihenName, zahlMit } from "../quellen/zuordnung.js";
import { verarbeiteWaerme } from "../waerme/warmwasser.js";
import { viertelstundenEnde } from "./viertelstunden.js";
import { letzteEntnahme } from "./wasser.js";
import { live, now, nowSecondsIso, sourceById, sourceEnabled, sources } from "./zustand.js";

// Messreihen der Wärmepumpe speichern, daraus entstehen Tagesverlauf und Kennzahlen.
function speichereWaermepumpe(result: SourceReadResult, src: SourceConfig) {
  const series: Record<string, number> = {};
  // Betriebsmodus-Rohwert und 3-Wege-Ventil separat erfassen, um daraus den
  // internen _ModusCode abzuleiten (Reihenfolge der display-Einträge ist
  // beliebig, daher erst sammeln, dann auswerten).
  let modusRoh: number | string | undefined;
  let wwBetrieb: boolean | undefined; // meldet die Wärmepumpe Warmwasser als eigenen Zustand
  let dreiWegeDhw: boolean | undefined; // true = Ventil auf Warmwasser
  for (const anzeige of result.display) {
    // Leistung und Zählerstände stehen schon in eigenen Reihen.
    if (
      istSystem(src.connection) &&
      (src.fields ?? []).some(
        (f) => f.label === anzeige.label && ["power", "energyTotal", "heatTotal"].includes(f.metric),
      )
    ) {
      continue;
    }

    const reihe = reihenName(anzeige);
    if (typeof anzeige.value === "number") {
      series[reihe] = anzeige.value;
    } else if (typeof anzeige.value === "boolean") {
      series[reihe] = anzeige.value ? 1 : 0;
    }

    if (anzeige.zweck === "betriebsmodus") modusRoh = anzeige.value as any;
    if (anzeige.zweck === "dreiwege") {
      dreiWegeDhw =
        typeof anzeige.value === "number"
          ? anzeige.value >= 0.5
          : typeof anzeige.value === "boolean"
            ? anzeige.value
            : /dhw|wasser|tank|1/i.test(String(anzeige.value));
    }

    if (anzeige.zweck === "wwBetrieb") wwBetrieb = anzeige.value === true || anzeige.value === 1;
  }

  if (modusRoh !== undefined) {
    // _ModusCode: 1=Heizen, 2=Warmwasser(DHW), 3=Kühlen, 0=Aus/sonstiges.
    let code = 0;
    if (typeof modusRoh === "number" || /^\d+$/.test(String(modusRoh).trim())) {
      // Numerischer HeishaMon-Wert Operating_Mode_State (TOP4):
      // 0=Heat, 1=Cool, 2=Auto(Heat), 3=DHW, 4=Heat+DHW, 5=Cool+DHW,
      // 6=Auto+DHW, 7=Auto(Cool), 8=Auto(Cool)+DHW.
      const zahl = Number(modusRoh);
      const kombiDhw = zahl === 4 || zahl === 6 || zahl === 8; // Heiz/Kühl + DHW gemischt
      if (zahl === 3) {
        code = 2; // reines Warmwasser
      } else if (kombiDhw) {
        code = dreiWegeDhw ? 2 : zahl === 8 ? 3 : 1; // Ventil entscheidet; Default Heizen (bzw. Kühlen bei 8)
      } else if (zahl === 1 || zahl === 7) {
        code = 3; // Kühlen
      } else {
        code = 1; // 0,2 = Heizen
      }
    } else {
      // Textueller Betriebsmodus (REST-Quellen).
      const text = String(modusRoh).toLowerCase();
      if (/dhw|warmwasser|wasser/.test(text)) {
        code = 2;
      } else if (/cool|kühl|kuehl/.test(text)) {
        code = 3;
      } else if (/heat|heiz/.test(text)) {
        code = 1;
      }
    }

    series["_ModusCode"] = code;
  }

  if (wwBetrieb === true) {
    series["_ModusCode"] = 2;
  } else if (wwBetrieb === false && modusRoh === undefined) {
    series["_ModusCode"] = 1;
  }

  // Ohne Sensor am Kompressor zeigt die Leistungsaufnahme, ob er läuft. Pumpe und Elektronik bleiben unter 200 W.
  if (istSystem(src.connection) && series["Kompressorfrequenz"] == null) {
    const p = powerOf(src.id);
    if (Number.isFinite(p)) series["_Laeuft"] = p > 200 ? 1 : 0;
  }
  if (Object.keys(series).length > 0) {
    // Elektrische Leistungsaufnahme der WP (vom verlinkten Mess-Shelly bzw.
    // eigenem power-Wert) synchron mitspeichern. So kann die KPI-Auswertung
    // den Energiebedarf direkt aus dieser feinen Zeitreihe je Betriebsmodus
    // integrieren – ohne Umweg über die groben 15-Minuten-Bilanzen und ohne
    // die verzerrende anteilige Aufteilung nach Laufzeit.
    const pEl = powerOf(src.id);
    if (typeof pEl === "number" && !Number.isNaN(pEl)) series["_ElektrischW"] = pEl;
  }

  // Dazu die in persistLabels frei ausgewählten Datenpunkte. Alles geht in einem Aufruf an die Datenbank, denn die
  // Änderungserkennung vergleicht mit dem letzten Aufruf. Zwei Aufrufe je Abfrage galten immer als Änderung.
  const gewaehltWp = new Set(src.persistLabels ?? []);
  if (gewaehltWp.size > 0) {
    for (const d of result.display) {
      if (!gewaehltWp.has(d.label)) continue;
      if (typeof d.value === "number") {
        series[d.label] = d.value;
      } else if (typeof d.value === "boolean") {
        series[d.label] = d.value ? 1 : 0;
      }
    }
  }

  if (Object.keys(series).length > 0) db.saveDeviceDataSmart(src.id, nowSecondsIso(), series);
}

// Gewählte Messwerte von Geräten wie Luftsensor, Lüftung oder Klimaanlage speichern.
function speichereGeraet(src: SourceConfig, result: SourceReadResult) {
  const gewaehlt = new Set(src.persistLabels ?? []);
  const series: Record<string, number> = {};
  for (const d of result.display) {
    if (!gewaehlt.has(d.label)) continue;
    if (typeof d.value === "number") {
      series[d.label] = d.value;
    } else if (typeof d.value === "boolean") {
      series[d.label] = d.value ? 1 : 0;
    }
  }

  // Hochaufgelöste Energiemessung: elektrische Leistung entkoppelt mitspeichern.
  if (src.persistPower) {
    const pEl = powerOf(src.id);
    if (typeof pEl === "number" && !Number.isNaN(pEl)) series["_ElektrischW"] = pEl;
  }
  if (Object.keys(series).length > 0) db.saveDeviceDataSmart(src.id, nowSecondsIso(), series);
}

// --- Eine Quelle abfragen ---
async function pollSource(id: string): Promise<void> {
  const src = sourceById(id);
  if (!src || !sourceEnabled(src)) return;
  try {
    const result = await readSource(src);
    if (istSystem(src.connection)) ergaenze(src, sources, result.values);
    // Nach einem Zählerwechsel läuft der Stand für alle Auswertungen ohne Sprung weiter.
    if (src.role === "grid" || src.role === "grid42c") {
      if (result.values.gridInTotal != null) {
        result.values.gridInTotal = fortlaufend(src, "bezug", result.values.gridInTotal, true);
      }
      if (result.values.gridOutTotal != null) {
        result.values.gridOutTotal = fortlaufend(src, "einspeisung", result.values.gridOutTotal, true);
      }
    }

    lastRead[id] = { values: result.values, display: result.display, modules: result.modules };
    recordSuccess(id);
    // Schaltbare Quellen: aktuellen Schaltzustand ermitteln und cachen. Die Poll-
    // URL wurde gerade abgefragt (Cache-Hit), getSwitchState nutzt sie wieder.
    if (src.switchable) {
      try {
        switchStateCache[id] = await getSwitchState(src, resolveSwitchChannel(src));
      } catch {
        /* Zustand bleibt unverändert */
      }
    }

    // Wärmepumpe: alle numerischen Datenreihen im Poll-Intervall persistieren,
    // damit sie später als Tagesverlauf visualisiert werden können. Bool wird
    // als 0/1 gespeichert, reine Text-Felder (z.B. Betriebsmodus) übersprungen.
    if (src.deviceType === "heatpump") {
      speichereWaermepumpe(result, src);
    }

    // Generische Geräte-Persistierung (Luftsensor, 3D-Drucker, Lüftung): die in
    // persistLabels ausgewählten Datenpunkte speichern (mit Änderungserkennung +
    // Heartbeat, wie bei der Wärmepumpe). Optional zusätzlich die hochaufgelöste
    // elektrische Leistung der verlinkten Leistungsquelle (persistPower).
    if (
      istBaustein(src.role) ||
      src.role === "sauger" ||
      src.role === "mitsubishiAc" ||
      src.role === "hueBridge" ||
      src.role === "evcc"
    ) {
      speichereGeraet(src, result);
    }

    // HCU/CCU: gezielte Persistierung einzelner Sensor-Datenpunkte (Temperaturen,
    // Kontakte, Rollladen-Positionen …). Die Auswahl (persistLabels) enthält die
    // Datenpunkt-IDs aus getAllHubSubDevices; als Label wird die ID gespeichert,
    // die Anzeige erfolgt über die Geräteliste. Boolesche Werte als 0/1.
    if (src.role === "ccuHub" && src.ortOffen) {
      const unterGeraete = getAllHubSubDevices().filter(
        (d) => d.sourceId === src.id && (d.kind === "temperature" || d.kind === "humidity"),
      );

      if (unterGeraete.length) {
        src.sensorOrt = Object.fromEntries(unterGeraete.map((d) => [d.id, ortVorschlag(d)]));
        delete src.ortOffen;
        db.saveSources(sources);
        db.addLog(
          db.LOG_LEVELS.info,
          "poller",
          `„${src.label}“: ${unterGeraete.length} Fühler einmalig als innen oder außen eingetragen, zu prüfen bei der Quelle`,
        );
      }
    }

    if (src.role === "ccuHub") {
      const gewaehlt = new Set(src.persistLabels ?? []);
      if (gewaehlt.size > 0) {
        const series: Record<string, number> = {};
        for (const d of getAllHubSubDevices()) {
          if (d.sourceId !== src.id) continue;
          if (!gewaehlt.has(d.id)) continue;
          if (typeof d.wert === "number") {
            series[d.id] = d.wert;
          } else if (typeof d.wert === "boolean") {
            series[d.id] = d.wert ? 1 : 0;
          }
        }

        if (Object.keys(series).length > 0) db.saveDeviceDataSmart(src.id, nowSecondsIso(), series);
      }
    }

    // Warmwasserspeicher-Quelle: die zwei °C-Werte (oben/unten) im Poll-Intervall
    // persistieren, damit sie als Temperaturverlauf visualisiert werden können.
    if (result.values.heatTotal != null) {
      verarbeiteWaerme(id, Number(result.values.heatTotal), viertelstundenEnde(new Date()));
    }

    if (src.role === "brennstoff") {
      const zaehler = brennstoffZaehler([src])[0];
      const wert = hauptwert(src, result.display);
      // Meldet der Zähler oder der Kessel einen Zustand „Warmwasser“, gehört der Verbrauch dorthin.
      const ww = machtWarmwasser(result.display, lastRead[src.bsErzeuger ?? ""]?.display);
      if (zaehler?.messung === "leistung") {
        if (wert) verarbeiteBrenner(zaehler, wert.value, wert.unit, ww, Date.now(), brennerZustand(result.display));
      } else if (zaehler && wert) {
        verarbeiteBrennstoff(
          zaehler,
          zaehler.messung === "zaehler" ? fortlaufend(src, "stand", Number(wert.value), false) : Number(wert.value),
          ww,
        );
      }
    }

    if (src.role === "waterTank") {
      const oben = zahlMit(result.display, "oben");
      const down = zahlMit(result.display, "unten");
      if ((oben != null && !Number.isNaN(oben)) || (down != null && !Number.isNaN(down))) {
        db.saveWarmwasser(
          nowSecondsIso(),
          oben != null && !Number.isNaN(oben) ? oben : null,
          down != null && !Number.isNaN(down) ? down : null,
          src.id,
        );
      }
    }

    checkDrosselung();
    recomputeDay();
  } catch (fehler: any) {
    const msg = fehler?.message ?? String(fehler);
    if (fehler?.code === "ERR_SQLITE_ERROR") datenbankFehler(msg); // Gerät hat geantwortet, nur das Speichern scheitert
    // Sonderfall: Die Quelle bezieht ihre Leistung von einem verlinkten
    // schaltbaren Messer (powerSourceId), und dieser ist gerade AUS. Dann ist das
    // Gerät bewusst stromlos und ein fehlgeschlagener Abruf ist NORMAL – nicht als
    // Fehler werten (kein roter Punkt, keine Fehlermeldung, kein Log-Rauschen).
    const srcCfg = sources.find((s) => s.id === id);
    const linkId = (srcCfg as any)?.powerSourceId as string | undefined;
    if (linkId) {
      const linked = sources.find((s) => s.id === linkId);
      if (linked?.switchable && switchStateCache[linkId] === false) {
        // Als "aus" führen: kein Fehler, kein roter Punkt. Flag setzen, damit das
        // Frontend einen neutralen "aus"-Zustand statt Fehler zeigt.
        const st = ensureStatus(id);
        st.lastError = null;
        st.ausgeschaltet = true;
        broadcast();
        return;
      }
    }

    // Erwartbares "Gerät nicht erreichbar"-Rauschen (Timeouts, HTTP 503, TCP-/
    // Netzwerkfehler eines offline gegangenen Geräts) nur als debug UND nur
    // EINMAL pro Offline-Phase loggen. So flutet ein nachts abgeschalteter
    // Wechselrichter das Log nicht bei jedem Poll-Zyklus. Alle anderen Fehler
    // (z. B. Parse-/Konfigurationsfehler) bleiben als warn und werden – da
    // potenziell wechselnd – weiterhin protokolliert.
    const istRauschen =
      /timeout/i.test(msg) ||
      /HTTP 503/i.test(msg) ||
      /\b(EHOSTDOWN|EHOSTUNREACH|ENETUNREACH|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETDOWN|EPIPE|ENOTFOUND|EAI_AGAIN|socket hang up)\b/i.test(
        msg,
      );

    // Speziell "Host/Netz nicht erreichbar" (für die Nicht-erreichbar-Regel):
    // dauerhafte Erreichbarkeitsfehler, nicht bloß ein einzelner Timeout.
    const istUnreachable = /\b(EHOSTDOWN|EHOSTUNREACH|ENETUNREACH|ENETDOWN|ENOTFOUND|EAI_AGAIN)\b/i.test(msg);
    if (istUnreachable) markUnreachable(id);
    if (istRauschen) {
      const status = ensureStatus(id);
      if (!status.offlineLogged) {
        db.addLog(
          db.LOG_LEVELS.debug,
          "poll",
          `${id}: nicht erreichbar (${msg}) – weitere Meldungen bis zur Wiedererreichbarkeit unterdrückt.`,
        );

        status.offlineLogged = true;
      }
    } else {
      // Dieselbe Meldung nur einmal, sonst verdrängt eine falsch eingestellte Quelle alles andere.
      if (ensureStatus(id).lastError !== msg) log.warn("poll", `${id}: ${msg}`);
    }

    recordError(id, msg);
  }

  broadcast();
}

// --- SSE ---
type Listener = (state: FullState) => void;
const listeners = new Set<Listener>();

// Bei jeder Änderung den ganzen Zustand bekommen. Liefert die Funktion zum Abmelden.
export function subscribe(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// Aktuellen Zustand an alle offenen Oberflächen senden.
export function broadcast(): void {
  const state = getState();
  for (const fn of listeners) fn(state);
}

// --- Timer pro Quelle ---
export const timers = new Map<string, ReturnType<typeof setInterval>>();

function clearTimers(): void {
  for (const t of timers.values()) clearInterval(t);
  timers.clear();
}

// Abfrage aller Quellen neu aufsetzen, etwa nach geänderten Einstellungen.
export function startTimers(): void {
  clearTimers();
  // MQTT-Verbindungen für alle aktiven MQTT-Quellen herstellen/aufräumen.
  reconcileMqtt(sources, (msg) => log.warn("mqtt", msg));
  for (const src of sources) {
    if (!sourceEnabled(src)) continue;
    // Rollen mit eigenem Abruf-Mechanismus (in index.ts) haben KEINE URL und
    // dürfen nicht über pollSource/readSource laufen (sonst "Invalid URL" im
    // Sekundentakt): Spritpreise, Fahrzeugdaten (Pleos), ENTSO-E-CO₂, Wetter.
    if (EIGENER_ABRUF.has(src.role)) continue;
    // Auch MQTT-Quellen bekommen einen Timer: pollSource liest bei ihnen die
    // zuletzt empfangene Payload aus dem Cache und übernimmt sie in die Bilanz.
    const sec = Math.max(MIN_INTERVAL_SEC, src.intervalSec);
    pollSource(src.id);
    timers.set(
      src.id,
      setInterval(() => pollSource(src.id), sec * 1000),
    );
  }
}

// Beim Start einmal aufrufen: Tageswerte laden, Regeln verbinden, Abfrage beginnen.
export function startPoller(): void {
  setCustomProfiles(db.loadCustomProfiles());
  // Regel-Engine: automatisch abgelaufene Regeln zurückschreiben.
  setPersistDisabled((ruleId) => {
    const rules = db.loadRules();
    const r = rules.find((x) => x.id === ruleId);
    if (r) {
      r.enabled = false;
      db.saveRules(rules);
    }
  });

  // Vor dem ersten Poll: heute bereits persistierte Tagessummen laden, damit die
  // Energiezähler nach einem Neustart die volle Tagesenergie zeigen statt bei 0
  // zu beginnen (siehe dayDiff / loadStartDaySums).
  loadStartDaySums();
  startTimers();

  // §9-Regelung (LPP): periodisch die Wechselrichter gegen die aktuelle
  // Netzeinspeisung nachführen. Eigenes Intervall gemäß Konfiguration.
  let lppZuletzt = 0;
  const lppTick = () => {
    const cfg = getLppControlConfig();
    if (!cfg.enabled || Date.now() - lppZuletzt < Math.max(5, cfg.regelIntervalSek || 10) * 1000 - 500) return;
    lppZuletzt = Date.now();
    // Ohne frische Netzmessung nicht auf einem alten Wert weiterregeln.
    const netz = sources.find(
      (s) =>
        (s.role === "grid" || s.role === "gridEmu") &&
        sourceEnabled(s) &&
        (!!s.powerSourceId || (s.fields ?? []).some((f) => f.metric === "power")),
    );

    const frisch = !!netz && isFreshForControl(netz.powerSourceId ?? netz.id);
    regelLpp(frisch ? live.gridPower : null).catch((e: any) => log.warn("lppcontrol", `Regelung: ${e?.message ?? e}`));
  };

  setInterval(lppTick, 5000);

  // Anomalie-Erkennung: eigener langsamer Tick (60 s), getrennt vom schnellen
  // Poll. Baut den Kontext aus dem aktuellen Zustand und lässt die Detektoren
  // laufen. Bewusst in try/catch, damit ein Fehler hier den Poller nicht stört.
  anomalyModule.loadAnomalieConfig();
  // Benachrichtigung bei neu bestätigter Anomalie – je Detektor schaltbar.
  anomalyModule.setAnomalieNotifyHook((detektorId, detektorName, objektName, detail) => {
    const notify = db.loadNotifySettings();
    if (!notify.enabled) return;
    // Je-Detektor-Schalter: fehlt der Eintrag, gilt "an" (Default).
    if (notify.notifyAnomalie && notify.notifyAnomalie[detektorId] === false) return;
    const ziel = objektName ? `${detektorName}: ${objektName}` : detektorName;
    void sendNtfy(`Anomalie erkannt – ${ziel}. ${detail}`.trim(), {
      title: "Anomalie erkannt",
      priority: 4,
      tags: ["warning"],
      triggerId: `anomalie:${detektorId}`,
    });
  });

  // Zuletzt vom Anomalie-Tick gesehener Tages-Anker – zur Erkennung des Tageswechsels
  // für die Verbrauchs-Baseline (die nur einmal je abgeschlossenem Tag auswertet).
  let anomalieLetzterTag: string | null = db.getDayReset();
  const anomalieTick = ueberwacht(
    "anomalien",
    "Die Anomalie-Erkennung läuft nicht",
    "Ungewöhnliche Verbräuche und Ausfälle fallen nicht auf.",
    () => {
      {
        const now = Date.now();
        // Wetter, Spritpreise und Ähnliches haben einen eigenen Abruf (start.ts).
        const quellen = sources
          .filter((s) => !EIGENER_ABRUF.has(s.role))
          .map((s) => ({
            id: s.id,
            label: s.label,
            role: s.role,
            intervalSec: s.intervalSec,
            enabled: sourceEnabled(s),
            lastSuccess: sourceStatus[s.id]?.lastSuccess ?? null,
            ausgeschaltet: sourceStatus[s.id]?.ausgeschaltet ?? false,
          }));

        // Wechselrichter-Gruppe je PV-Strang: Stränge mit gleicher Host/IP gehören
        // zum selben Wechselrichter und werden nur untereinander verglichen. Aus der
        // Abfrage-URL wird der Host extrahiert; bei MQTT das Topic-Präfix; sonst die
        // Quellen-ID (dann bildet der Strang eine eigene Gruppe).
        const wrGruppe = (quelle: SourceConfig): string => {
          try {
            if (quelle.url) {
              const u = new URL(quelle.url.includes("://") ? quelle.url : `http://${quelle.url}`);
              return u.hostname || quelle.id;
            }
          } catch {
            /* URL nicht parsbar */
          }

          if (quelle.mqttTopic) return quelle.mqttTopic.split("/")[0] || quelle.id;
          return quelle.id;
        };

        const pvStraenge = sources
          .filter((s) => s.role === "pv" && sourceEnabled(s))
          .map((s) => ({ id: s.id, label: s.label, watt: Math.max(0, powerOf(s.id)), gruppe: wrGruppe(s) }));
        let socMax = 0;
        let reserveW = 0;
        for (const bs of live.batterySocs ?? []) {
          if (bs.soc != null && bs.soc > socMax) socMax = bs.soc;
          if (bs.soc != null && bs.soc > 10 && bs.power != null && bs.power < 0) {
            reserveW += -bs.power;
          }
        }

        // Tageswechsel für die Verbrauchs-Baseline erkennen: hat sich der zentrale
        // Tages-Anker seit dem letzten Anomalie-Tick geändert, ist der VORHERIGE Tag
        // abgeschlossen und kann bewertet werden.
        const aktuellerTag = db.getDayReset();
        let abgeschlossenerTag: string | null = null;
        if (aktuellerTag && anomalieLetzterTag && aktuellerTag !== anomalieLetzterTag) {
          abgeschlossenerTag = anomalieLetzterTag; // der gerade beendete Tag
        }
        anomalieLetzterTag = aktuellerTag;
        // Verbraucherliste (für die Baseline).
        const verbraucher = sources
          .filter((s) => s.role === "consumer" && sourceEnabled(s))
          .map((s) => ({ id: s.id, label: s.label }));
        // Momentanleistung je Verbraucher + Wasser-Durchfluss (für Urlaubs-Detektor).
        const verbraucherLeistung: Record<string, number> = {};
        for (const s of sources) {
          if (s.role === "consumer" && sourceEnabled(s)) verbraucherLeistung[s.id] = Math.max(0, powerOf(s.id));
        }

        // Hue-Untergeräte (Leuchten/Bewegungsmelder) für den Urlaubs-Detektor.
        const hueGeraete = getAllHueSubDevices()
          .filter((h) => h.kind === "light" || h.kind === "motion")
          .map((h) => ({ serviceId: h.serviceId, name: h.name, kind: h.kind as string, on: h.on, motion: h.motion }))
          .concat(
            getAllHubSubDevices()
              .filter((d) => d.kind === "motion")
              .map((d) => ({
                serviceId: d.id,
                name: d.name,
                kind: "motion",
                on: undefined,
                motion: typeof d.wert === "boolean" ? d.wert : null,
              })),
          );

        anomalyModule.tickAnomalie({
          quellen,
          pvStraenge,
          standort: pvanlagen.getPvStandort(),
          startMs: FLUX_START_MS,
          gridPowerW: live.gridPower,
          batterieSocMax: socMax,
          batterieEntladeReserveW: reserveW,
          jetztMs: now,
          verbraucher,
          abgeschlossenerTag,
          verbraucherLeistung,
          wasser: letzteEntnahme(),
          hueGeraete,
        });
      }
    },
  );

  setInterval(anomalieTick, 60000);

  // Prüfen, ob alles läuft, und Störungen aufs Handy schicken.
  const pruefe = ueberwacht(
    "pruefung",
    "FLUX kann seinen eigenen Zustand nicht prüfen",
    "Störungen werden womöglich nicht angezeigt.",
    pruefeZustand,
  );

  setInterval(pruefe, 30000);
  setInterval(() => {
    void pushe();
  }, 60000);

  // Fehlende History-Tage aus Viertelstundenwerten nachtragen. Behebt Fälle, in
  // denen der Tagesabschluss übersprungen wurde (z. B. Start mitten am Tag), die
  // Viertelstundenwerte aber vollständig vorliegen. Nur abgeschlossene Tage in
  // der Vergangenheit – der heutige, laufende Tag wird ausgelassen.
  try {
    const heute = now().date;
    let nachgetragen = 0;
    for (const tag of db.getDaysWithVierteldataButNoHistory()) {
      if (tag >= heute) continue; // laufenden/künftigen Tag nicht abschließen
      if (db.rebuildHistoryFromViertelstunden(tag)) nachgetragen++;
    }
    if (nachgetragen > 0) {
      db.addLog(
        db.LOG_LEVELS.info,
        "history",
        `${nachgetragen} fehlende Tagesbilanz(en) aus Viertelstundenwerten nachgetragen.`,
      );
    }
  } catch (e) {
    db.addLog(db.LOG_LEVELS.warn, "history", `History-Nachtrag fehlgeschlagen: ${String(e)}`);
  }
}
