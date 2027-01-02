// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Klimaanlage von Mitsubishi lesen und steuern.
import {
  acSetFan,
  acSetMode,
  acSetPower,
  acSetTemp,
  getAcState,
  readAcState,
  setAcState,
  type AcMqttCfg,
} from "../../mitsubishiac.js";
import type { Anbindung, Geraet } from "../anbindung.js";

const zugang = ({ quelle, text }: Geraet): AcMqttCfg => ({
  extern: quelle.geraeteMqttExtern,
  host: quelle.geraeteMqttHost,
  port: quelle.geraeteMqttPort,
  topic: text("geraeteMqttTopic"),
});

const anbindung: Anbindung = {
  lies(geraet) {
    const zustand = readAcState(zugang(geraet));
    if (!geraet.nurTest) setAcState(geraet.id, zustand);
    if (!zustand.ok) throw new Error(zustand.error ?? "Klima: keine MQTT-Daten");
    const { ok: _ok, error: _error, power = false, ...werte } = zustand;
    return { ...werte, power };
  },
  schalte(geraet, befehl, wert) {
    const cfg = zugang(geraet);
    const befehle: Record<string, () => { ok: boolean; error?: string }> = {
      an: () => acSetPower(cfg, wert === true, getAcState(geraet.id)?.mode),
      betriebsart: () => acSetMode(cfg, String(wert)),
      temperatur: () => acSetTemp(cfg, Number(wert)),
      luefter: () => acSetFan(cfg, String(wert)),
    };
    const antwort = befehle[befehl]();
    if (!antwort.ok) throw new Error(antwort.error);
  },
};

export default anbindung;
