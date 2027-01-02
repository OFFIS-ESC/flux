// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Holt den Stand aller Geräte, Regeln und Schalter für die Kacheln der Gesamtansicht.
import type {
  DruckerStand,
  HomematicWert,
  HueGeraet,
  Klimaanlage,
  Lueftung,
  Luftsensor,
  Tankstelle,
  Wallbox,
  WpLive,
} from "../../../server/src/gemeinsam/geraete/zustand";
import { useEffect, useState, useCallback } from "react";
import { allgemeine, type GeraeteStand } from "../haus/geraeteStand";
import type { FahrzeugKurz } from "../mobilitaet/ladestand";
import type { Urlaub } from "../regeln/UrlaubPage";
import type { Stand as SaugerStand } from "../sauger/daten";
import type { BrennstoffLive } from "../types";
import type { RunningRule, SwitchableSrc } from "./kachelTypen";

// Stand aller Geräte, Regeln und Schalter. Fragt alle 5 s neu, `loadData` sofort.
export function useGeraeteStaende() {
  const [rules, setRules] = useState<Map<string, RunningRule>>(new Map());
  const [switchables, setSwitchables] = useState<SwitchableSrc[]>([]);
  const [switchStates, setSwitchStates] = useState<Map<string, boolean | null>>(new Map());
  const [hueDevs, setHueDevs] = useState<HueGeraet[]>([]);
  const [ccuDevs, setCcuDevs] = useState<HomematicWert[]>([]);
  const [alarmQuellen, setAlarmQuellen] = useState<Array<{ id: string; modus: string }>>([]);
  const [klimaDevs, setKlimaDevs] = useState<Klimaanlage[]>([]);
  const [geraete, setGeraete] = useState<GeraeteStand[]>([]);
  const [valloxDevs, setValloxDevs] = useState<Lueftung[]>([]);
  const [prusaDevs, setPrusaDevs] = useState<DruckerStand[]>([]);
  const [airDevs, setAirDevs] = useState<Luftsensor[]>([]);
  const [evccDevs, setEvccDevs] = useState<Wallbox[]>([]);
  const [fahrzeuge, setFahrzeuge] = useState<FahrzeugKurz[]>([]);
  const [fuelDevs, setFuelDevs] = useState<Tankstelle[]>([]);
  const [sauger, setSauger] = useState<SaugerStand | null>(null);
  const [brennstoff, setBrennstoff] = useState<BrennstoffLive[]>([]);
  const [urlaub, setUrlaub] = useState<Urlaub | null>(null);
  const [wpLive, setWpLive] = useState<WpLive | null>(null);

  // Regel-Status + schaltbare Quellen + deren Zustände laden.
  const loadData = useCallback(() => {
    Promise.all([
      fetch("api/rules")
        .then((r) => r.json())
        .catch(() => []),
      fetch("api/rules/running")
        .then((r) => r.json())
        .catch(() => []),
      fetch("api/switchable")
        .then((r) => r.json())
        .catch(() => []),
      fetch("api/state")
        .then((r) => r.json())
        .catch(() => null),
      fetch("api/hue/devices")
        .then((r) => r.json())
        .catch(() => null),
      fetch("api/ccu/devices")
        .then((r) => r.json())
        .catch(() => null),
      fetch("api/klima/devices")
        .then((r) => r.json())
        .catch(() => null),
      fetch("api/vallox/devices")
        .then((r) => r.json())
        .catch(() => null),
      fetch("api/prusa/devices")
        .then((r) => r.json())
        .catch(() => null),
      fetch("api/air/devices")
        .then((r) => r.json())
        .catch(() => null),
      fetch("api/evcc/devices")
        .then((r) => r.json())
        .catch(() => null),
      fetch("api/fuel/devices")
        .then((r) => r.json())
        .catch(() => null),
      fetch("api/wp/live")
        .then((r) => r.json())
        .catch(() => null),
      fetch("api/urlaub")
        .then((r) => r.json())
        .catch(() => null),
      fetch("api/sauger")
        .then((r) => r.json())
        .catch(() => null),
      fetch("api/vehicle/devices")
        .then((r) => r.json())
        .catch(() => null),
      fetch("api/bausteine")
        .then((r) => r.json())
        .catch(() => null),
    ])
      .then(
        ([
          all,
          running,
          schaltdaten,
          state,
          hue,
          ccu,
          klima,
          vallox,
          prusa,
          air,
          evcc,
          fuel,
          wp,
          url,
          regeldaten,
          auto,
          bausteine,
        ]: any[]) => {
          const runById = new Map((running ?? []).map((r: any) => [r.id, r]));
          const regelnNachId = new Map<string, RunningRule>();
          for (const r of all ?? []) {
            const run: any = runById.get(r.id);
            regelnNachId.set(r.id, {
              id: r.id,
              name: r.name,
              enabled: r.enabled === true,
              startedAt: run ? run.startedAt : null,
            });
          }
          setRules(regelnNachId);
          setSwitchables(schaltdaten ?? []);
          const schaltzustaende = new Map<string, boolean | null>();
          for (const s of state?.sources ?? []) {
            if (s.switchState != null || s.switchable) schaltzustaende.set(s.key ?? s.id, s.switchState ?? null);
          }
          setSwitchStates(schaltzustaende);
          if (hue?.ok) setHueDevs(hue.devices ?? []);
          if (ccu?.ok) {
            setCcuDevs(ccu.devices ?? []);
            if (ccu.alarm) setAlarmQuellen(Object.keys(ccu.alarm).map((id) => ({ id, modus: ccu.alarm[id].modus })));
          }
          if (klima?.ok) setKlimaDevs(klima.devices ?? []);
          if (bausteine?.ok) setGeraete(allgemeine(bausteine.geraete));
          if (vallox?.ok) setValloxDevs(vallox.devices ?? []);
          if (prusa?.ok) setPrusaDevs(prusa.devices ?? []);
          if (air?.ok) setAirDevs(air.devices ?? []);
          if (evcc?.ok) setEvccDevs(evcc.devices ?? []);
          if (fuel?.ok) setFuelDevs(fuel.devices ?? []);
          if (Array.isArray(state?.brennstoff)) setBrennstoff(state.brennstoff);
          if (wp?.ok) setWpLive(wp);
          if (url?.ok) setUrlaub(url);
          if (regeldaten?.ok) setSauger(regeldaten);
          if (auto?.ok) setFahrzeuge(auto.devices ?? []);
        },
      )
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadData();
    const t = setInterval(loadData, 5000);
    return () => clearInterval(t);
  }, [loadData]);

  return {
    rules,
    switchables,
    switchStates,
    hueDevs,
    ccuDevs,
    alarmQuellen,
    klimaDevs,
    geraete,
    valloxDevs,
    prusaDevs,
    airDevs,
    evccDevs,
    fahrzeuge,
    fuelDevs,
    sauger,
    brennstoff,
    urlaub,
    wpLive,
    setHueDevs,
    setUrlaub,
    loadData,
  };
}
