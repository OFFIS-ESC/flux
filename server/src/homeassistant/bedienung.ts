// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Was Home Assistant in FLUX bedienen darf.
//
// Jede Funktion ist einzeln freizugeben, ab Werk ist keine frei. Türschlösser und
// Alarmanlage stehen nicht zur Wahl, auch nicht über eine Regel, die sie schaltet.
// Alle Befehle laufen über dieselben Wege wie in der Oberfläche, mit deren Grenzen.

import { istSystem, SYSTEMNAME, type SystemArt } from "../systeme/ausdruck.js";
import * as db from "../db.js";
import { evccSetLimitSoc, evccSetMode, getEvccState } from "../evcc.js";
import { getHeishaRawValue } from "../fetcher.js";
import { betriebsart, sendHeishaCommands } from "../heishaControl.js";
import { AC_TEMP_MAX, AC_TEMP_MIN, acSetFan, acSetMode, acSetPower, acSetTemp, getAcState } from "../mitsubishiac.js";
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
import { getRuleActive, hatEnde, manualTrigger } from "../rules.js";
import type { SourceConfig } from "../sources.js";
import { behoben, stoerung } from "../stoerungen.js";
import { resolveSwitchChannel, switchSource } from "../switch.js";
import type { AutomationRule as Rule } from "../types.js";
import { getValloxState, VALLOX_SPEED_MAX, VALLOX_SPEED_MIN, valloxSetPower, valloxSetSpeed } from "../vallox.js";
import { istSchedulerAktiv, schalteFahrplan } from "../wpScheduler.js";
import { istBoostAktiv, startWwBoost, stopWwBoost } from "../wwBoost.js";
import { kennung, type Entitaet } from "./geraete.js";
import { steuerWp } from "../wpGeraet.js";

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

const an = (v: string): boolean | null => (v === "True" ? true : v === "False" ? false : null);

const schalter = (tue: (an: boolean) => Promise<Antwort> | Antwort) => (v: string) => {
  const x = an(v);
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
export function regelGesperrt(r: Rule, alle: Rule[], tiefe = 0): boolean {
  const a = [...(r.onActions ?? []), ...(r.offActions ?? [])];
  return (
    tiefe > 8 ||
    a.some(
      (x) =>
        x.type === "alarm" ||
        (x.type === "ccu" && x.ccuAktion === "lock") ||
        (x.type === "rule" &&
          alle.some((y) => y.id === x.ruleId && y.id !== r.id && regelGesperrt(y, alle, tiefe + 1))),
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
  const l: Befehl[] = [];
  const ein = sources.filter((s) => s.enabled);
  if (getSinks().some((s) => s.enabled && istCtSenke(s))) {
    const x = (
      id: string,
      name: string,
      symbol: string,
      wert: boolean,
      setze: (an: boolean) => boolean,
      hinweis: string,
    ) =>
      l.push({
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

    x(
      "speicher_laden_sperren",
      "Laden der Speicher sperren",
      "battery-lock",
      getCtNoAcCharge(),
      setCtNoAcCharge,
      "Entladen bleibt möglich.",
    );

    x(
      "speicher_entladen_sperren",
      "Entladen der Speicher sperren",
      "battery-lock",
      getCtNoAcDischarge(),
      setCtNoAcDischarge,
      "Laden bleibt möglich.",
    );

    x(
      "speicher_anhalten",
      "Speicher auf 0 W fahren",
      "battery-off",
      getCtFadeout(),
      setCtFadeout,
      "Schrittweise, und dort halten.",
    );
  }

  for (const s of ein) {
    const g = kennung(s.id);
    const dran = { geraet: geraete.has(g) ? g : "haus", gruppe: s.label || s.id };
    const takt = Math.max(30, 2 * (s.intervalSec ?? 10) + 10);
    if (s.role === "evcc" && s.connection !== "homeassistant") {
      const cfg = { host: s.evccHost ?? "", loadpoint: s.evccLoadpoint };
      const st = getEvccState(s.id);
      const m = st?.mode === "pv" || st?.mode === "minpv" ? "smart" : st?.mode;
      l.push(
        {
          ...dran,
          id: `${g}_lademodus`,
          name: "Lademodus",
          art: "select",
          symbol: "ev-station",
          optionen: LADEN.map((x) => x[1]),
          wert: m ? nenne(LADEN, m) : null,
          haltbarS: takt,
          tue: auswahl(LADEN, (w) => evccSetMode(cfg, w)),
        },
        {
          ...dran,
          id: `${g}_ladelimit`,
          name: "Ladelimit",
          art: "number",
          symbol: "battery-charging-80",
          einheit: "%",
          min: 20,
          max: 100,
          schritt: 5,
          wert: st?.limitSoc ?? null,
          haltbarS: takt,
          tue: zahl(20, 100, (n) => evccSetLimitSoc(cfg, n)),
        },
      );
    } else if (s.role === "vallox") {
      const cfg = {
        extern: s.geraeteMqttExtern,
        host: s.geraeteMqttHost,
        port: s.geraeteMqttPort,
        topic: s.geraeteMqttTopic ?? "vallox",
      };

      const st = getValloxState(s.id);
      l.push(
        {
          ...dran,
          id: `${g}_an`,
          name: "Lüftung",
          art: "switch",
          symbol: "fan",
          wert: st?.on ?? null,
          haltbarS: takt,
          tue: schalter((a) => valloxSetPower(cfg, a)),
        },
        {
          ...dran,
          id: `${g}_stufe`,
          name: "Lüfterstufe",
          art: "number",
          symbol: "fan",
          min: VALLOX_SPEED_MIN,
          max: VALLOX_SPEED_MAX,
          schritt: 1,
          wert: st?.speed ?? null,
          haltbarS: takt,
          tue: zahl(VALLOX_SPEED_MIN, VALLOX_SPEED_MAX, (n) => valloxSetSpeed(cfg, n)),
        },
      );
    } else if (s.role === "mitsubishiAc") {
      const cfg = {
        extern: s.geraeteMqttExtern,
        host: s.geraeteMqttHost,
        port: s.geraeteMqttPort,
        topic: s.geraeteMqttTopic ?? "mitsubishi2mqtt",
      };

      const st = getAcState(s.id);
      const roh = (st?.mode ?? "").toUpperCase();
      const modus = !st?.ok
        ? null
        : st.power === false
          ? "off"
          : nenne(KLIMA, roh === "HEAT_COOL" ? "AUTO" : roh === "FAN" ? "FAN_ONLY" : roh);

      l.push({
        ...dran,
        id: `${g}_klima`,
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
          temp: st?.temp ?? null,
          ist: st?.roomTemp ?? null,
          luefter: st?.fan ? nenne(LUEFTER, st.fan.toUpperCase()) : null,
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
    }

    if (
      s.deviceType === "heatpump" &&
      (s.wpAnbindung === "heishamon" || s.wpAnbindung === "heishamon-mqtt") &&
      s.heishaControlEnabled === true
    ) {
      l.push(...waermepumpe(s, dran, takt));
    }

    // Schalter, die FLUX selbst aus Home Assistant hat, gibt es dort schon.
    // Was über das Zielsystem selbst geschaltet wird, braucht dort keinen zweiten Schalter.
    const ueber = istSystem(s.connection) ? s.connection : s.haSchalter ? "homeassistant" : null;
    if (s.switchable && ueber !== ziel && (!istSystem(s.connection) || s.haSchalter)) {
      const haupt = ein.find((x) => x.powerSourceId === s.id || x.id === s.subordinateOf);
      const ziel = geraete.has(g) ? g : haupt && geraete.has(kennung(haupt.id)) ? kennung(haupt.id) : "haus";
      l.push({
        geraet: ziel,
        gruppe: s.label || s.id,
        id: `${g}_schalter`,
        name: ziel === g ? "Schalter" : s.label || s.id,
        art: "switch",
        wert: switchStateCache[s.id] ?? null,
        haltbarS: takt,
        tue: schalter(async (a) => {
          const ok = await switchSource(s, resolveSwitchChannel(s), a);
          if (ok) switchStateCache[s.id] = a;
          return erfolg(ok, "Das Gerät hat den Befehl nicht angenommen");
        }),
      });
    }
  }

  const regeln = db.loadRules();
  for (const r of regeln) {
    if (regelGesperrt(r, regeln)) continue;
    const id = kennung(r.id);
    const g = { geraet: "haus", gruppe: "Regeln" };
    const los = async (start: boolean) => erfolg(await manualTrigger(r.id, start), "Die Regel gibt es nicht mehr");
    if (hatEnde(r)) {
      l.push({
        ...g,
        id: `regel_${id}`,
        name: `Regel ${r.name}`,
        art: "switch",
        symbol: "play-circle",
        hinweis: "Starten und beenden, unabhängig von ihren Bedingungen.",
        wert: getRuleActive(r.id),
        tue: schalter((a) => (a === getRuleActive(r.id) ? { ok: true } : los(a))),
      });
    } else {
      l.push({
        ...g,
        id: `ausloesen_${id}`,
        name: `Regel ${r.name}`,
        art: "button",
        symbol: "play-circle",
        hinweis: "Einmal auslösen, unabhängig von ihren Bedingungen.",
        wert: null,
        tue: () => los(true),
      });
    }
  }

  return l;
}

function waermepumpe(s: SourceConfig, dran: { geraet: string; gruppe: string }, takt: number): Befehl[] {
  const g = kennung(s.id);
  const haltbarS = Math.max(90, takt);
  const ist = (n: string) => getHeishaRawValue(s.id, n);
  const sende = async (set: string, value: number): Promise<Antwort> => {
    const r = await sendHeishaCommands(s.url ?? "", s.heishaControlEnabled === true, [{ set, value }]);
    for (const e of r.results) db.addHeishaLog(s.id, `[Home Assistant] ${e.set}`, e.value, e.ok, e.error ?? null);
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

  const l: Befehl[] = [
    {
      ...dran,
      id: `${g}_an`,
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
      id: `${g}_betriebsart`,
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
      id: `${g}_leise`,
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
      id: `${g}_heizen`,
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
      id: `${g}_warmwasserziel`,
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
      id: `${g}_aufheizen`,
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
      id: `${g}_aufheizziel`,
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
      id: `${g}_fahrplan`,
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
  return steuerWp(sources)?.id === s.id
    ? l
    : l.filter((b) => ![`${g}_aufheizen`, `${g}_aufheizziel`, `${g}_fahrplan`].includes(b.id));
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
  const k = `${id}/${teil ?? ""}`;
  if (laeuft.has(k)) return void naechster.set(k, wert);
  laeuft.add(k);
  try {
    for (let w: string | undefined = wert; w !== undefined; w = naechster.get(k)) {
      naechster.delete(k);
      const b = suche();
      if (!b) return; // Freigabe inzwischen entzogen
      let r: Antwort;
      try {
        r = await b.tue(w, teil);
      } catch (e: any) {
        r = { ok: false, error: e?.message ?? String(e) };
      }

      const text = b.art === "button" ? "ausgelöst" : w === "True" ? "an" : w === "False" ? "aus" : w.slice(0, 60);
      const name = [b.gruppe !== b.name && b.gruppe !== "Regeln" ? b.gruppe : "", b.name].filter(Boolean).join(", ");
      letzter[von] = { zeit: Date.now(), name, wert: text, ok: r.ok, error: r.error };
      db.addLog(
        r.ok ? db.LOG_LEVELS.info : db.LOG_LEVELS.warn,
        von,
        `Befehl aus ${SYSTEMNAME[von]}: ${name} → ${text}${r.ok ? "" : `, fehlgeschlagen: ${r.error}`}`,
      );

      if (r.ok) {
        behoben(`habefehl:${id}`);
        if (b.haltbarS) {
          soll.set(k, {
            wert: b.art === "switch" ? w === "True" : b.art === "number" || teil === "temp" ? Number(w) : w,
            bis: Date.now() + b.haltbarS * 1000,
          });
        }
      } else {
        soll.delete(k);
        stoerung(`habefehl:${id}`, {
          stufe: "warnung",
          ereignis: true,
          titel: `Ein Befehl aus ${SYSTEMNAME[von]} wurde nicht ausgeführt`,
          folge: `${name} wurde nicht auf „${text}“ gestellt.`,
          tun: "Prüfe, ob das Gerät erreichbar ist, und versuche es noch einmal.",
          detail: r.error,
          seite: "homeassistant",
        });
      }

      danach();
    }
  } finally {
    laeuft.delete(k);
    naechster.delete(k);
  }
}

// Der angezeigte Wert. Direkt nach einem Befehl gilt der gewünschte, bis das Gerät ihn meldet,
// sonst spränge die Anzeige in Home Assistant noch einmal zurück.
export function anzeige(b: Befehl): unknown {
  const gilt = (teil: string, ist: unknown) => {
    const k = `${b.id}/${teil}`;
    const s = soll.get(k);
    if (!s) return ist;
    if (Date.now() > s.bis || ist === s.wert) {
      soll.delete(k);
      return ist;
    }
    return s.wert;
  };

  return b.art === "climate"
    ? Object.fromEntries(Object.entries(b.wert as object).map(([t, w]) => [t, gilt(t, w)]))
    : gilt("", b.wert);
}
