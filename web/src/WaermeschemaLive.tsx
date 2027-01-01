// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.
// Ersatz für das Detailbild, wenn eine Anlage aus der Reihe fällt: das Wärmeschema mit aktuellen Werten und der Grund
// dafür.

import { useEffect, useMemo, useState } from "react";
import type { Live } from "./anlage/fluss";
import type { Anlage } from "./anlage/modell";
import { waermeBild } from "./anlage/schema";
import { Zeichnung } from "./AnlagenSchema";
import { Hinweisbox } from "./ui/Bausteine";

export function WaermeschemaLive({ gruende }: { gruende: string[] }) {
  const [d, setD] = useState<(Live & { anlage: Anlage | null }) | null>(null);
  const [fehler, setFehler] = useState(false);
  useEffect(() => {
    let ab = false;
    const lade = () =>
      fetch("api/anlage/live")
        .then((r) => {
          if (!r.ok) throw 0;
          return r.json();
        })
        .then((j) => {
          if (!ab) {
            setD(j);
            setFehler(false);
          }
        })
        .catch(() => {
          if (!ab) setFehler(true);
        });

    void lade();
    const t = setInterval(lade, 5000);
    return () => {
      ab = true;
      clearInterval(t);
    };
  }, []);

  const plan = d?.anlage && JSON.stringify(d.anlage);
  const b = useMemo(() => (plan ? waermeBild(JSON.parse(plan)) : null), [plan]);
  return (
    <>
      <Hinweisbox>
        Für diese Zusammenstellung gibt es in FLUX noch kein eigenes Detailbild ({gruende.join(", ")}). Deshalb siehst
        du hier das Wärmeschema.
      </Hinweisbox>
      {fehler && <Hinweisbox art="fehler">Die Werte konnten nicht geladen werden.</Hinweisbox>}
      {b && d?.anlage ? (
        <Zeichnung
          b={b}
          titel="Wärmeschema"
          live={fehler ? { teile: {}, aussen: null, raum: null } : d}
          a={d.anlage}
          art="waerme"
        />
      ) : (
        !fehler && <div className="ui-leer">Wird geladen …</div>
      )}
    </>
  );
}
