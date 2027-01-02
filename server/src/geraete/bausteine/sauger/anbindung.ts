// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Saugroboter lesen, gleich welcher Anbindung. Gefahren wird über Aufträge, siehe server/src/sauger.
import { pollSauger } from "../../../sauger/sauger.js";
import type { Anbindung } from "../anbindung.js";

const anbindung: Anbindung = {
  async lies({ quelle, nurTest }) {
    const stand = await pollSauger(quelle, nurTest);
    return {
      zustand: stand.text,
      akku: stand.akku ?? undefined,
      flaeche: stand.m2 ?? undefined,
      dauer: stand.minuten ?? undefined,
      flaecheGesamt: stand.gesamt.m2 ?? undefined,
      reinigungen: stand.gesamt.fahrten ?? undefined,
      karte: nurTest ? (stand.karte ? "vorhanden" : (stand.karteFehler ?? "fehlt")) : undefined,
    };
  },
};

export default anbindung;
