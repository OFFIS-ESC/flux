// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Was Home Assistant in FLUX bedienen darf.
//
// Jede Funktion ist einzeln freizugeben, ab Werk ist keine frei. Türschlösser und
// Alarmanlage stehen nicht zur Wahl, auch nicht über eine Regel, die sie schaltet.
// Alle Befehle laufen über dieselben Wege wie in der Oberfläche, mit deren Grenzen.

import { meldungVon } from "../gemeinsam/fehlermeldung.js";
import { bausteinStand, schalteBaustein } from "../geraete/bausteine/bausteine.js";
import { beschreibungZu, istBaustein } from "../geraete/bausteine/beschreibungen.js";
import { istSystem, SYSTEMNAME, type SystemArt } from "../gemeinsam/systeme/ausdruck.js";
import * as db from "../db.js";
import { evccSetLimitSoc, evccSetMode, getEvccState } from "../geraete/evcc.js";
import { getHeishaRawValue } from "../quellen/fetcher.js";
import { betriebsart, sendHeishaCommands } from "../geraete/heishaControl.js";
import {
  AC_TEMP_MAX,
  AC_TEMP_MIN,
  acSetFan,
  acSetMode,
  acSetPower,
  acSetTemp,
  getAcState,
} from "../geraete/mitsubishiac.js";
import {
  getCtFadeout,
  getCtNoAcCharge,
  getCtNoAcDischarge,
  getSinks,
  setCtFadeout,
  setCtNoAcCharge,
  setCtNoAcDischarge,
} from "../poller.js";
import { istCtSenke } from "../poller/senken.js";
import { switchStateCache } from "../poller/regelwerk.js";
import { sources } from "../poller/zustand.js";
import { getRuleActive, hatEnde, manualTrigger } from "../regeln/rules.js";
import type { SourceConfig } from "../quellen/sources.js";
import { behoben, stoerung } from "../betrieb/stoerungen.js";
import { resolveSwitchChannel, switchSource } from "../quellen/switch.js";
import type { AutomationRule as Rule } from "../types.js";
import { istSchedulerAktiv, schalteFahrplan } from "../waerme/wpScheduler.js";
import { istBoostAktiv, startWwBoost, stopWwBoost } from "../waerme/wwBoost.js";
import { kennung, type Entitaet } from "./geraete.js";
import { steuerWp } from "../waerme/wpGeraet.js";

type Antwort = { ok: boolean; error?: string };

export interface Befehl extends Omit<Entitaet, "id" | "zusatz"> {
  id: string; // Kennung der Freigabe und der Entität
  geraet: string; // Gerät in Home Assistant, an dem die Funktion erscheint
  gruppe: string; // Überschrift in FLUX
  hinweis?: string;
  wert: unknown;
  haltbarS?: number; // so lange gilt nach einem Befehl der gewünschte Wert als Anzeige
  tue: (v: string, teil?: string) => Promise<Antwort> | Antwort;
}

const alsSchalter = (v: string): boolean | null => (v === "True" ? true : v === "False" ? false : null);

const schalter = (tue: (an: boolean) => Promise<Antwort> | Antwort) => (v: string) => {
  const x = alsSchalter(v);
  return x == null ? { ok: false, error: `„${v}“ ist kein gültiger Wert` } : tue(x);
};

const zahl = (min: number, max: number, tue: (n: number) => Promise<Antwort> | Antwort) => (v: string) => {
  const n = v.trim() === "" ? NaN : Number(v);
  return !Number.isFinite(n) || n < min || n > max
    ? { ok: false, error: `„${v}“ liegt nicht zwischen ${min} und ${max}` }
    : tue(n);
};

const auswahl =
  <T>(o: Array<[T, string]>, tue: (w: T) => Promise<Antwort> | Antwort) =>
  (v: string) => {
    const x = o.find((y) => y[1] === v);
    return x ? tue(x[0]) : { ok: false, error: `„${v}“ steht nicht zur Wahl` };
  };

const nenne = <T>(o: Array<[T, string]>, w: T) => o.find((x) => x[0] === w)?.[1] ?? null;
const erfolg = (ok: boolean, error: string): Antwort => (ok ? { ok } : { ok, error });

const BETRIEB: Array<[number, string]> = [
  [0, "Heizen"],
  [1, "Kühlen"],
  [2, "Auto"],
  [3, "Warmwasser"],
  [4, "Heizen + Warmwasser"],
  [5, "Kühlen + Warmwasser"],
  [6, "Auto + Warmwasser"],
];

const LEISE: Array<[number, string]> = [
  [0, "Aus"],
  [1, "Leise"],
  [2, "Leiser"],
  [3, "Minimal"],
];

const LADEN: Array<[string, string]> = [
  ["off", "Aus"],
  ["smart", "Smart"],
  ["now", "Schnell"],
];

const KLIMA: Array<[string, string]> = [
  ["OFF", "off"],
  ["AUTO", "auto"],
  ["HEAT", "heat"],
  ["COOL", "cool"],
  ["DRY", "dry"],
  ["FAN_ONLY", "fan_only"],
];

const LUEFTER: Array<[string, string]> = [
  ["AUTO", "auto"],
  ["QUIET", "leise"],
  ["1", "1"],
  ["2", "2"],
  ["3", "3"],
  ["4", "4"],
];

// Schlösser und Alarmanlage bleiben unerreichbar, auch wenn eine Regel eine andere startet.
export function regelGesperrt(regel: Rule, alle: Rule[], tiefe = 0): boolean {
  const aktionen = [...(regel.onActions ?? []), ...(regel.offActions ?? [])];
  return (
    tiefe > 8 ||
    aktionen.some(
      (x) =>
        x.type === "alarm" ||
        (x.type === "ccu" && x.ccuAktion === "lock") ||
        (x.type === "rule" &&
          alle.some((y) => y.id === x.ruleId && y.id !== regel.id && regelGesperrt(y, alle, tiefe + 1))),
    )
  );
}

// Zieltemperatur des einmaligen Aufheizens, wenn es aus Home Assistant gestartet wird.
const aufheizziel = () => {
  const n = Number(db.getSettingRaw("haAufheizziel"));
  return n >= 40 && n <= 65 ? n : 50;
};

// Alle Funktionen, die sich freigeben lassen. Die Liste folgt den Einstellungen, nicht dem
// Zustand der Geräte, damit bei einem Ausfall nichts in Home Assistant verschwindet.
export function baueBefehle(geraete: Set<string>, ziel: SystemArt = "homeassistant"): Befehl[] {
  const befehle: Befehl[] = [];
  const ein = sources.filter((s) => s.enabled);
  if (getSinks().some((s) => s.enabled && istCtSenke(s))) {
    const neuerSchalter = (
      id: string,
      name: string,
      symbol: string,
      wert: boolean,
      setze: (an: boolean) => boolean,
      hinweis: string,
    ) =>
      befehle.push({
        id,
        geraet: "haus",
        gruppe: "Speicherregelung",
        name,
        art: "switch",
        symbol,
        hinweis,
        wert,
        tue: schalter((a) => erfolg(setze(a), "Keine aktive Senke für die Speicherregelung")),
      });

    neuerSchalter(
      "speicher_laden_sperren",
      "Laden der Speicher sperren",
      "battery-lock",
      getCtNoAcCharge(),
      setCtNoAcCharge,
      "Entladen bleibt möglich.",
    );

    neuerSchalter(
      "speicher_entladen_sperren",
      "Entladen der Speicher sperren",
      "battery-lock",
      getCtNoAcDischarge(),
      setCtNoAcDischarge,
      "Laden bleibt möglich.",
    );

    neuerSchalter(
      "speicher_anhalten",
      "Speicher auf 0 W fahren",
      "battery-off",
      getCtFadeout(),
      setCtFadeout,
      "Schrittweise, und dort halten.",
    );
  }

  for (const quelle of ein) {
    const geraet = kennung(quelle.id);
    const dran = { geraet: geraete.has(geraet) ? geraet : "haus", gruppe: quelle.label || quelle.id };
    const takt = Math.max(30, 2 * (quelle.intervalSec ?? 10) + 10);
    if (quelle.role === "evcc" && quelle.connection !== "homeassistant") {
      const cfg = { host: quelle.evccHost ?? "", loadpoint: quelle.evccLoadpoint };
      const zustand = getEvccState(quelle.id);
      const modus = zustand?.mode === "pv" || zustand?.mode === "minpv" ? "smart" : zustand?.mode;
      befehle.push(
        {
          ...dran,
          id: `${geraet}_lademodus`,
          name: "Lademodus",
          art: "select",
          symbol: "ev-station",
          optionen: LADEN.map((x) => x[1]),
          wert: modus ? nenne(LADEN, modus) : null,
          haltbarS: takt,
          tue: auswahl(LADEN, (w) => evccSetMode(cfg, w)),
        },
        {
          ...dran,
          id: `${geraet}_ladelimit`,
          name: "Ladelimit",
          art: "number",
          symbol: "battery-charging-80",
          einheit: "%",
          min: 20,
          max: 100,
          schritt: 5,
          wert: zustand?.limitSoc ?? null,
          haltbarS: takt,
          tue: zahl(20, 100, (n) => evccSetLimitSoc(cfg, n)),
        },
      );
    } else if (quelle.role === "mitsubishiAc") {
      // In Home Assistant ist eine Klimaanlage ein einziges Gerät mit Betriebsart, Temperatur und Lüfter.
      const cfg = {
        extern: quelle.geraeteMqttExtern,
        host: quelle.geraeteMqttHost,
        port: quelle.geraeteMqttPort,
        topic: quelle.geraeteMqttTopic ?? "mitsubishi2mqtt",
      };

      const zustand = getAcState(quelle.id);
      const roh = (zustand?.mode ?? "").toUpperCase();
      const modus = !zustand?.ok
        ? null
        : zustand.power === false
          ? "off"
          : nenne(KLIMA, roh === "HEAT_COOL" ? "AUTO" : roh === "FAN" ? "FAN_ONLY" : roh);

      befehle.push({
        ...dran,
        id: `${geraet}_klima`,
        name: "Klimaanlage",
        art: "climate",
        hinweis: "Betriebsart, Temperatur und Lüfter.",
        min: AC_TEMP_MIN,
        max: AC_TEMP_MAX,
        schritt: 1,
        optionen: KLIMA.map((x) => x[1]),
        stufen: LUEFTER.map((x) => x[1]),
        haltbarS: takt,
        wert: {
          modus,
          temp: zustand?.temp ?? null,
          ist: zustand?.roomTemp ?? null,
          luefter: zustand?.fan ? nenne(LUEFTER, zustand.fan.toUpperCase()) : null,
        },
        tue: (v, teil) => {
          if (teil === "modus") {
            return auswahl(KLIMA, (w) => (w === "OFF" ? acSetPower(cfg, false) : acSetMode(cfg, w)))(v);
          }
          if (teil === "temp") return zahl(AC_TEMP_MIN, AC_TEMP_MAX, (n) => acSetTemp(cfg, n))(v);
          if (teil === "luefter") return auswahl(LUEFTER, (w) => acSetFan(cfg, w))(v);
          return { ok: false, error: "Unbekannte Funktion" };
        },
      });
    } else if (istBaustein(quelle.role)) {
      const stand = bausteinStand(quelle.id);
      for (const [schluessel, befehl] of Object.entries(beschreibungZu(quelle.role)?.befehle ?? {})) {
        const wert = stand?.ok ? stand.werte[befehl.punkt] : undefined;
        const gemeinsam = {
          ...dran,
          id: `${geraet}_${schluessel}`,
          name: befehl.name,
          symbol: befehl.mdi ?? "tune",
          haltbarS: takt,
        };
        const schalte = async (soll: number | boolean | string) => {
          try {
            await schalteBaustein(quelle, schluessel, soll);
            return { ok: true };
          } catch (e) {
            return { ok: false, error: meldungVon(e) };
          }
        };
        if (befehl.art === "schalter") {
          befehle.push({
            ...gemeinsam,
            art: "switch",
            wert: typeof wert === "boolean" ? wert : null,
            tue: schalter(schalte),
          });
        } else if (befehl.art === "auswahl") {
          const optionen = befehl.optionen ?? [];
          befehle.push({
            ...gemeinsam,
            art: "select",
            optionen: optionen.map(([, text]) => text),
            wert: nenne<unknown>(optionen, wert),
            tue: auswahl(optionen, schalte),
          });
        } else {
          const min = befehl.min ?? 0;
          const max = befehl.max ?? 100;
          befehle.push({
            ...gemeinsam,
            art: "number",
            einheit: befehl.einheit,
            min,
            max,
            schritt: befehl.schritt ?? 1,
            wert: typeof wert === "number" ? wert : null,
            tue: zahl(min, max, schalte),
          });
        }
      }
    }

    if (
      quelle.deviceType === "heatpump" &&
      (quelle.wpAnbindung === "heishamon" || quelle.wpAnbindung === "heishamon-mqtt") &&
      quelle.heishaControlEnabled === true
    ) {
      befehle.push(...waermepumpe(quelle, dran, takt));
    }

    // Schalter, die FLUX selbst aus Home Assistant hat, gibt es dort schon.
    // Was über das Zielsystem selbst geschaltet wird, braucht dort keinen zweiten Schalter.
    const ueber = istSystem(quelle.connection) ? quelle.connection : quelle.haSchalter ? "homeassistant" : null;
    if (quelle.switchable && ueber !== ziel && (!istSystem(quelle.connection) || quelle.haSchalter)) {
      const haupt = ein.find((x) => x.powerSourceId === quelle.id || x.id === quelle.subordinateOf);
      const ziel = geraete.has(geraet) ? geraet : haupt && geraete.has(kennung(haupt.id)) ? kennung(haupt.id) : "haus";
      befehle.push({
        geraet: ziel,
        gruppe: quelle.label || quelle.id,
        id: `${geraet}_schalter`,
        name: ziel === geraet ? "Schalter" : quelle.label || quelle.id,
        art: "switch",
        wert: switchStateCache[quelle.id] ?? null,
        haltbarS: takt,
        tue: schalter(async (a) => {
          const ok = await switchSource(quelle, resolveSwitchChannel(quelle), a);
          if (ok) switchStateCache[quelle.id] = a;
          return erfolg(ok, "Das Gerät hat den Befehl nicht angenommen");
        }),
      });
    }
  }

  const regeln = db.loadRules();
  for (const regel of regeln) {
    if (regelGesperrt(regel, regeln)) continue;
    const id = kennung(regel.id);
    const ort = { geraet: "haus", gruppe: "Regeln" };
    const los = async (start: boolean) => erfolg(await manualTrigger(regel.id, start), "Die Regel gibt es nicht mehr");
    if (hatEnde(regel)) {
      befehle.push({
        ...ort,
        id: `regel_${id}`,
        name: `Regel ${regel.name}`,
        art: "switch",
        symbol: "play-circle",
        hinweis: "Starten und beenden, unabhängig von ihren Bedingungen.",
        wert: getRuleActive(regel.id),
        tue: schalter((a) => (a === getRuleActive(regel.id) ? { ok: true } : los(a))),
      });
    } else {
      befehle.push({
        ...ort,
        id: `ausloesen_${id}`,
        name: `Regel ${regel.name}`,
        art: "button",
        symbol: "play-circle",
        hinweis: "Einmal auslösen, unabhängig von ihren Bedingungen.",
        wert: null,
        tue: () => los(true),
      });
    }
  }

  return befehle;
}

function waermepumpe(quelle: SourceConfig, dran: { geraet: string; gruppe: string }, takt: number): Befehl[] {
  const geraet = kennung(quelle.id);
  const haltbarS = Math.max(90, takt);
  const ist = (n: string) => getHeishaRawValue(quelle.id, n);
  const sende = async (set: string, value: number): Promise<Antwort> => {
    const r = await sendHeishaCommands(quelle.url ?? "", quelle.heishaControlEnabled === true, [{ set, value }]);
    for (const e of r.results) db.addHeishaLog(quelle.id, `[Home Assistant] ${e.set}`, e.value, e.ok, e.error ?? null);
    return { ok: r.ok, error: r.error ?? r.results.find((e) => e.error)?.error };
  };

  const modus = ist("Operating_Mode_State");
  const vorlauf = ist("Z1_Heat_Request_Temp");
  const direkt = vorlauf != null && vorlauf >= 15;
  const [min, max] = direkt ? [20, 60] : [-5, 5];
  const fahrplan = "Der Fahrplan von FLUX überschreibt das beim nächsten Schaltpunkt.";
  const wahr = (n: string) => {
    const v = ist(n);
    return v == null ? null : v > 0;
  };

  const befehle: Befehl[] = [
    {
      ...dran,
      id: `${geraet}_an`,
      name: "Wärmepumpe",
      art: "switch",
      symbol: "heat-pump",
      hinweis: fahrplan,
      wert: wahr("Heatpump_State"),
      haltbarS,
      tue: schalter((a) => sende("SetHeatpump", Number(a))),
    },
    {
      ...dran,
      id: `${geraet}_betriebsart`,
      name: "Betriebsart",
      art: "select",
      symbol: "heat-pump",
      hinweis: fahrplan,
      optionen: BETRIEB.map((x) => x[1]),
      wert: modus == null ? null : nenne(BETRIEB, betriebsart(modus)),
      haltbarS,
      tue: auswahl(BETRIEB, (w) => sende("SetOperationMode", w)),
    },
    {
      ...dran,
      id: `${geraet}_leise`,
      name: "Flüsterbetrieb",
      art: "select",
      symbol: "volume-low",
      hinweis: fahrplan,
      optionen: LEISE.map((x) => x[1]),
      wert: ist("Quiet_Mode_Level") == null ? null : nenne(LEISE, ist("Quiet_Mode_Level")!),
      haltbarS,
      tue: auswahl(LEISE, (w) => sende("SetQuietMode", w)),
    },
    {
      ...dran,
      id: `${geraet}_heizen`,
      name: direkt ? "Vorlauftemperatur Heizen" : "Heizkurve verschieben",
      art: "number",
      symbol: "chart-bell-curve",
      hinweis: direkt
        ? `Feste Vorlauftemperatur für Zone 1. ${fahrplan}`
        : `Verschiebt die Kurve von Zone 1 um bis zu 5 Grad. ${fahrplan}`,
      einheit: direkt ? "°C" : "K",
      min,
      max,
      schritt: 1,
      wert: vorlauf,
      haltbarS,
      tue: zahl(min, max, (n) =>
        vorlauf == null
          ? { ok: false, error: "Die Wärmepumpe liefert gerade keine Werte" }
          : sende("SetZ1HeatRequestTemperature", n),
      ),
    },
    {
      ...dran,
      id: `${geraet}_warmwasserziel`,
      name: "Warmwasser Zieltemperatur",
      art: "number",
      symbol: "thermometer-water",
      hinweis: fahrplan,
      einheit: "°C",
      min: 40,
      max: 65,
      schritt: 1,
      wert: ist("DHW_Target_Temp"),
      haltbarS,
      tue: zahl(40, 65, (n) => sende("SetDHWTemp", n)),
    },
    {
      ...dran,
      id: `${geraet}_aufheizen`,
      name: "Warmwasser einmal aufheizen",
      art: "switch",
      symbol: "water-boiler",
      hinweis: "Endet von selbst, sobald die Temperatur erreicht ist, spätestens nach drei Stunden.",
      wert: istBoostAktiv(),
      tue: schalter(async (a) => {
        if (a === istBoostAktiv()) return { ok: true };
        if (a) return startWwBoost(aufheizziel());
        await stopWwBoost("Home Assistant");
        return { ok: true };
      }),
    },
    {
      ...dran,
      id: `${geraet}_aufheizziel`,
      name: "Aufheizen bis",
      art: "number",
      symbol: "thermometer-chevron-up",
      hinweis: "Zieltemperatur für das einmalige Aufheizen aus Home Assistant, ab Werk 50 °C.",
      einheit: "°C",
      min: 40,
      max: 65,
      schritt: 1,
      wert: aufheizziel(),
      tue: zahl(40, 65, (n) => {
        db.setSettingRaw("haAufheizziel", String(Math.round(n)));
        return { ok: true };
      }),
    },
    {
      ...dran,
      id: `${geraet}_fahrplan`,
      name: "Fahrplan",
      art: "switch",
      symbol: "calendar-clock",
      hinweis: "Beim Einschalten gilt sofort der zuletzt fällige Schaltpunkt.",
      wert: istSchedulerAktiv(),
      tue: schalter(async (a) => {
        await schalteFahrplan(a);
        return { ok: true };
      }),
    },
  ];

  // Aufheizen und Fahrplan gibt es nur für die eine Wärmepumpe, die FLUX selbst steuert.
  return steuerWp(sources)?.id === quelle.id
    ? befehle
    : befehle.filter((b) => ![`${geraet}_aufheizen`, `${geraet}_aufheizziel`, `${geraet}_fahrplan`].includes(b.id));
}

// ---- Ausführen ----------------------------------------------------------------
// Je Funktion läuft immer nur ein Befehl. Kommen inzwischen weitere, zählt der letzte, damit
// ein Schieberegler in Home Assistant die Geräte nicht mit Zwischenwerten eindeckt.
const laeuft = new Set<string>();
const naechster = new Map<string, string>();
const soll = new Map<string, { wert: unknown; bis: number }>();

export const letzter: Partial<
  Record<SystemArt, { zeit: number; name: string; wert: string; ok: boolean; error?: string }>
> = {};

// Befehl aus einer anderen Hauszentrale ausführen. `suche` prüft vor jedem Schritt, ob er noch freigegeben ist.
export async function fuehreAus(
  id: string,
  teil: string | undefined,
  wert: string,
  suche: () => Befehl | undefined,
  danach: () => void,
  von: SystemArt = "homeassistant",
): Promise<void> {
  const schluessel = `${id}/${teil ?? ""}`;
  if (laeuft.has(schluessel)) return void naechster.set(schluessel, wert);
  laeuft.add(schluessel);
  try {
    for (let text0: string | undefined = wert; text0 !== undefined; text0 = naechster.get(schluessel)) {
      naechster.delete(schluessel);
      const befehl = suche();
      if (!befehl) return; // Freigabe inzwischen entzogen
      let antwort: Antwort;
      try {
        antwort = await befehl.tue(text0, teil);
      } catch (e) {
        antwort = { ok: false, error: meldungVon(e) };
      }

      const text =
        befehl.art === "button"
          ? "ausgelöst"
          : text0 === "True"
            ? "an"
            : text0 === "False"
              ? "aus"
              : text0.slice(0, 60);
      const name = [befehl.gruppe !== befehl.name && befehl.gruppe !== "Regeln" ? befehl.gruppe : "", befehl.name]
        .filter(Boolean)
        .join(", ");
      letzter[von] = { zeit: Date.now(), name, wert: text, ok: antwort.ok, error: antwort.error };
      db.addLog(
        antwort.ok ? db.LOG_LEVELS.info : db.LOG_LEVELS.warn,
        von,
        `Befehl aus ${SYSTEMNAME[von]}: ${name} → ${text}${antwort.ok ? "" : `, fehlgeschlagen: ${antwort.error}`}`,
      );

      if (antwort.ok) {
        behoben(`habefehl:${id}`);
        if (befehl.haltbarS) {
          soll.set(schluessel, {
            wert:
              befehl.art === "switch"
                ? text0 === "True"
                : befehl.art === "number" || teil === "temp"
                  ? Number(text0)
                  : text0,
            bis: Date.now() + befehl.haltbarS * 1000,
          });
        }
      } else {
        soll.delete(schluessel);
        stoerung(`habefehl:${id}`, {
          stufe: "warnung",
          ereignis: true,
          titel: `Ein Befehl aus ${SYSTEMNAME[von]} wurde nicht ausgeführt`,
          folge: `${name} wurde nicht auf „${text}“ gestellt.`,
          tun: "Prüfe, ob das Gerät erreichbar ist, und versuche es noch einmal.",
          detail: antwort.error,
          seite: "homeassistant",
        });
      }

      danach();
    }
  } finally {
    laeuft.delete(schluessel);
    naechster.delete(schluessel);
  }
}

// Der angezeigte Wert. Direkt nach einem Befehl gilt der gewünschte, bis das Gerät ihn meldet,
// sonst spränge die Anzeige in Home Assistant noch einmal zurück.
export function anzeige(befehl: Befehl): unknown {
  const gilt = (teil: string, ist: unknown) => {
    const k = `${befehl.id}/${teil}`;
    const s = soll.get(k);
    if (!s) return ist;
    if (Date.now() > s.bis || ist === s.wert) {
      soll.delete(k);
      return ist;
    }
    return s.wert;
  };

  return befehl.art === "climate"
    ? Object.fromEntries(Object.entries(befehl.wert as object).map(([t, w]) => [t, gilt(t, w)]))
    : gilt("", befehl.wert);
}
