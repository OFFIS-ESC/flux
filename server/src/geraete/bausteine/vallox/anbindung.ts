// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Lüftungsanlage Vallox lesen und steuern.
import { readValloxState, setValloxState, valloxSetPower, valloxSetSpeed } from "../../vallox.js";
import type { Anbindung, Geraet } from "../anbindung.js";

const zugang = ({ quelle, text }: Geraet) => ({
  extern: quelle.geraeteMqttExtern,
  host: quelle.geraeteMqttHost,
  port: quelle.geraeteMqttPort,
  topic: text("geraeteMqttTopic"),
});

const anbindung: Anbindung = {
  lies(geraet) {
    const zustand = readValloxState(zugang(geraet));
    if (!geraet.nurTest) setValloxState(geraet.id, zustand);
    if (!zustand.ok) throw new Error(zustand.error ?? "Vallox: keine MQTT-Daten");
    const { ok: _ok, error: _error, on = false, ...werte } = zustand;
    return { ...werte, on };
  },
  schalte(geraet, befehl, wert) {
    const cfg = zugang(geraet);
    const antwort = befehl === "an" ? valloxSetPower(cfg, wert === true) : valloxSetSpeed(cfg, Number(wert));
    if (!antwort.ok) throw new Error(antwort.error);
  },
};

export default anbindung;
