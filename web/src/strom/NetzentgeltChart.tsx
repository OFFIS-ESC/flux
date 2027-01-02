// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Netzentgelt über den Tag. Unterscheiden sich die Quartale, lässt sich wählen.

import { useState } from "react";
import { tarifAt } from "./tarif";
import type { LoadWindow } from "../types";
import { Umschalter } from "../ui/Bausteine";
import { BalkenDiagramm } from "../ui/Diagramm";

const VIERTELSTUNDEN = 96;
const uhr = (i: number) => `${String(Math.floor(i / 4)).padStart(2, "0")}:${String((i % 4) * 15).padStart(2, "0")}`;

export function NetzentgeltChart({
  standard,
  hoch,
  niedrig,
  fenster,
}: {
  standard: number;
  hoch: number;
  niedrig: number;
  fenster: LoadWindow[];
}) {
  const [gewaehlt, setGewaehlt] = useState(Math.floor(new Date().getMonth() / 3) + 1);
  const arten = (quartal: number) =>
    Array.from({ length: VIERTELSTUNDEN }, (_, i) => tarifAt(i * 15, quartal, fenster));
  const alle = [1, 2, 3, 4].map(arten);
  const gleich = alle.every((a) => a.join() === alle[0].join());
  const art = alle[gewaehlt - 1];
  const reihe = (id: string, label: string, farbe: string, wert: number) => ({
    id,
    label,
    farbe,
    werte: art.map((a) => (a === id ? wert : 0)),
  });

  return (
    <>
      {!gleich && (
        <div style={{ marginBottom: 8 }}>
          <Umschalter
            label="Quartal"
            optionen={[1, 2, 3, 4].map((v) => ({ v, l: `Quartal ${v}` }))}
            wert={gewaehlt}
            onChange={setGewaehlt}
          />
        </div>
      )}
      <BalkenDiagramm
        faktor={0.65}
        anzahl={VIERTELSTUNDEN}
        einheit="ct/kWh"
        beschreibung="Netzentgelt über den Tag"
        titel={(i) => `${uhr(i)} bis ${uhr(i + 1)} Uhr`}
        xTicks={[0, 4, 8, 12, 16, 20].map((h) => ({ i: h * 4, l: `${h}:00` }))}
        balken={[
          reihe("standard", "Standard", "#8fa39a", standard),
          reihe("hoch", "Hochlast", "#c0503f", hoch),
          reihe("niedrig", "Niedriglast", "#3d9142", niedrig),
        ]}
      />
    </>
  );
}
