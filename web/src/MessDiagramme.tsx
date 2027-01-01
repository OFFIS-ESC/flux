// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Mehrere Messreihen, je Einheit ein Diagramm, mit gemeinsamer Zeitmarke. Das
// Hinweisfeld nennt immer die Werte aller Diagramme.

import { useState } from "react";
import { zahlText } from "./chartUtils";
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

  const sichtbare = alle
    .map((f) => ({ ...f, reihen: f.reihen.filter((r) => !aus.has(r.id)) }))
    .filter((f) => f.reihen.length > 0);

  const andere = (i: number) => (zeit: number) =>
    sichtbare
      .filter((_, k) => k !== i)
      .flatMap((anderes) =>
        anderes.reihen.flatMap((andereReihe) => {
          let naechsterPunkt = andereReihe.punkte[0];
          for (const p of andereReihe.punkte) {
            if (Math.abs(p[0] - zeit) < Math.abs(naechsterPunkt[0] - zeit)) {
              naechsterPunkt = p;
            } else if (p[0] > zeit) {
              break;
            }
          }

          return Math.abs(naechsterPunkt[0] - zeit) > luecke
            ? []
            : [
                {
                  label: andereReihe.label,
                  wert: `${zahlText(naechsterPunkt[1], anderes.nk)} ${anderes.einheit}`,
                  farbe: andereReihe.farbe,
                },
              ];
        }),
      );

  return (
    <>
      {sichtbare.length === 0 && <div className="ui-leer">Alle Reihen sind ausgeblendet.</div>}
      {sichtbare.map((diagramm, i) => (
        <div key={diagramm.titel} data-titel={diagramm.titel}>
          <div className="ui-zwischen" style={{ margin: "8px 0 2px" }}>
            {diagramm.titel}
          </div>
          <ZeitDiagramm
            linien={diagramm.reihen}
            von={von}
            bis={bis}
            einheit={diagramm.einheit}
            nachkommastellen={diagramm.nk}
            ab0={diagramm.ab0}
            links={46}
            luecke={luecke}
            faktor={sichtbare.length > 2 ? 0.6 : 0.8}
            zeiger={zeiger}
            onZeiger={setZeiger}
            extra={andere(i)}
            beschreibung={`${diagramm.titel}, ${beschreibung}`}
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
