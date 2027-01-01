// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Mehrere Messreihen, je Einheit ein Diagramm, mit gemeinsamer Zeitmarke. Das
// Hinweisfeld nennt immer die Werte aller Diagramme.

import { useState } from "react";
import { nf } from "./chartUtils";
import { Legende, useAusblenden } from "./ui/Bausteine";
import { ZeitDiagramm } from "./ui/Diagramm";

export interface MessReihe {
  id: string;
  label: string;
  farbe: string;
  punkte: Array<[number, number]>;
}

export interface MessFeld {
  titel: string;
  einheit: string;
  nk: number;
  ab0?: boolean;
  reihen: MessReihe[];
}

export function MessDiagramme({
  felder,
  von,
  bis,
  luecke,
  beschreibung,
}: {
  felder: MessFeld[];
  von: number;
  bis: number;
  luecke: number;
  beschreibung: string;
}) {
  const [zeiger, setZeiger] = useState<number | null>(null);
  const [aus, toggle] = useAusblenden();
  const alle = felder
    .map((f) => ({
      ...f,
      reihen: f.reihen
        .map((r) => ({ ...r, punkte: r.punkte.filter((p) => p[0] >= von && p[0] <= bis) }))
        .filter((r) => r.punkte.length > 0),
    }))
    .filter((f) => f.reihen.length > 0);

  const da = alle
    .map((f) => ({ ...f, reihen: f.reihen.filter((r) => !aus.has(r.id)) }))
    .filter((f) => f.reihen.length > 0);

  const andere = (i: number) => (t: number) =>
    da
      .filter((_, k) => k !== i)
      .flatMap((f) =>
        f.reihen.flatMap((r) => {
          let b = r.punkte[0];
          for (const p of r.punkte) {
            if (Math.abs(p[0] - t) < Math.abs(b[0] - t)) {
              b = p;
            } else if (p[0] > t) {
              break;
            }
          }

          return Math.abs(b[0] - t) > luecke
            ? []
            : [{ label: r.label, wert: `${nf(b[1], f.nk)} ${f.einheit}`, farbe: r.farbe }];
        }),
      );

  return (
    <>
      {da.length === 0 && <div className="ui-leer">Alle Reihen sind ausgeblendet.</div>}
      {da.map((f, i) => (
        <div key={f.titel} data-titel={f.titel}>
          <div className="ui-zwischen" style={{ margin: "8px 0 2px" }}>
            {f.titel}
          </div>
          <ZeitDiagramm
            linien={f.reihen}
            von={von}
            bis={bis}
            einheit={f.einheit}
            nk={f.nk}
            ab0={f.ab0}
            links={46}
            luecke={luecke}
            faktor={da.length > 2 ? 0.6 : 0.8}
            zeiger={zeiger}
            onZeiger={setZeiger}
            extra={andere(i)}
            beschreibung={`${f.titel}, ${beschreibung}`}
          />
        </div>
      ))}
      <Legende
        aus={aus}
        onToggle={toggle}
        eintraege={alle.flatMap((f) => f.reihen.map((r) => ({ id: r.id, label: r.label, farbe: r.farbe })))}
      />
    </>
  );
}
