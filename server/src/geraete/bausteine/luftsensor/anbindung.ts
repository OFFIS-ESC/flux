// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Luftsensor lesen.
import { pollAir, setAirState } from "../../airsensor.js";
import type { Anbindung } from "../anbindung.js";

const anbindung: Anbindung = {
  async lies(geraet) {
    const zustand = await pollAir({ host: geraet.text("airHost") });
    if (!geraet.nurTest) setAirState(geraet.id, zustand);
    if (!zustand.ok) throw new Error(zustand.error ?? "Luftsensor-Abruf fehlgeschlagen");
    const { pm25, pm10, temperature, pressure, sdsWarmup, systemOk } = zustand;
    return { pm25, pm10, temperature, pressure, sdsWarmup, systemOk };
  },
};

export default anbindung;
