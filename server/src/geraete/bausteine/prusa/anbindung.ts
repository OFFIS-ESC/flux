// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// 3D-Drucker von Prusa lesen.
import { pollPrusa, setPrusaState } from "../../prusa.js";
import type { Anbindung } from "../anbindung.js";

const anbindung: Anbindung = {
  async lies({ id, quelle, text, nurTest }) {
    const zustand = await pollPrusa({
      host: text("prusaHost"),
      auth: quelle.prusaAuth ?? "digest",
      apiKey: quelle.prusaApiKey,
      user: quelle.prusaUser,
      pass: quelle.prusaPass,
    });
    if (!nurTest) setPrusaState(id, zustand);
    if (!zustand.ok) throw new Error(zustand.error ?? "Prusa-Abruf fehlgeschlagen");
    const { state, jobFortschritt, tempNozzle, tempBed, axisX, axisY, axisZ, flow, speed, fanHotend, fanPrint } =
      zustand;
    return {
      state,
      jobDatei: zustand.jobAktiv ? zustand.jobDatei : undefined,
      jobFortschritt,
      restzeitMin: zustand.jobRestzeitSek != null ? Math.round(zustand.jobRestzeitSek / 60) : undefined,
      tempNozzle,
      tempBed,
      axisX,
      axisY,
      axisZ,
      flow,
      speed,
      fanHotend,
      fanPrint,
    };
  },
};

export default anbindung;
