// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.
// Ersatz für das Detailbild, wenn eine Anlage aus der Reihe fällt: das Wärmeschema mit aktuellen Werten und der Grund
// dafür.

import { useEffect, useMemo, useState } from "react";
import type { Live } from "../anlage/fluss";
import type { Anlage } from "../../../server/src/gemeinsam/anlage/modell";
import { waermeBild } from "../anlage/schema";
import { Zeichnung } from "../anlage/AnlagenSchema";
import { Hinweisbox } from "../ui/Bausteine";

export function WaermeschemaLive({ gruende }: { gruende: string[] }) {
  const [daten, setDaten] = useState<(Live & { anlage: Anlage | null }) | null>(null);
  const [fehler, setFehler] = useState(false);
  useEffect(() => {
    let abgebrochen = false;
    const lade = () =>
      fetch("api/anlage/live")
        .then((r) => {
          if (!r.ok) throw 0;
          return r.json();
        })
        .then((j) => {
          if (!abgebrochen) {
            setDaten(j);
            setFehler(false);
          }
        })
        .catch(() => {
          if (!abgebrochen) setFehler(true);
        });

    void lade();
    const wecker = setInterval(lade, 5000);
    return () => {
      abgebrochen = true;
      clearInterval(wecker);
    };
  }, []);

  const plan = daten?.anlage && JSON.stringify(daten.anlage);
  const bild = useMemo(() => (plan ? waermeBild(JSON.parse(plan)) : null), [plan]);
  return (
    <>
      <Hinweisbox>
        Für diese Zusammenstellung gibt es in FLUX noch kein eigenes Detailbild ({gruende.join(", ")}). Deshalb siehst
        du hier das Wärmeschema.
      </Hinweisbox>
      {fehler && <Hinweisbox art="fehler">Die Werte konnten nicht geladen werden.</Hinweisbox>}
      {bild && daten?.anlage ? (
        <Zeichnung
          bild={bild}
          titel="Wärmeschema"
          live={fehler ? { teile: {}, aussen: null, raum: null } : daten}
          anlage={daten.anlage}
          art="waerme"
        />
      ) : (
        !fehler && <div className="ui-leer">Wird geladen …</div>
      )}
    </>
  );
}
