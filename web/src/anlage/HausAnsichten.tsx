// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Grundriss und 3D-Modell an einer Stelle, oben umschaltbar. Im Schritt „Grundriss“ lässt sich der Plan bearbeiten, in
// der Übersicht des Gebäudes wird er nur gezeigt.

import { Suspense, lazy, useState } from "react";
import { GrundrissKarte } from "./AnlageGrundriss";
import type { AnlageStand } from "./anlageStand";
import type { Anlage } from "../../../server/src/gemeinsam/anlage/modell";
import { geschosse, geschossName, type Raum } from "../sauger/daten";
import { GeschossPlan } from "../sauger/GeschossPlan";
import { Karte, Umschalter } from "../ui/Bausteine";

// erst laden, wenn jemand 3D wählt
const Haus3DKarte = lazy(() => import("./AnlageHaus3D").then((x) => ({ default: x.Haus3DKarte })));
type Ansicht = "plan" | "3d";
type Ziel = (schritt: "haus" | "raeume" | "grundriss") => void;

const Reiter = ({ wert, onChange }: { wert: Ansicht; onChange: (v: Ansicht) => void }) => (
  <div className="ha-reiter">
    <Umschalter
      label="Darstellung"
      wert={wert}
      onChange={onChange}
      optionen={[
        { v: "plan", l: "Grundriss" },
        { v: "3d", l: "3D-Ansicht" },
      ]}
    />
  </div>
);

// Schritt „Grundriss“. Der Editor bleibt beim Wechsel erhalten, sonst ginge „Rückgängig“ verloren.
export function HausAnsichten({
  stand,
  anlage,
  melde,
  geh,
}: {
  stand: AnlageStand;
  anlage: Anlage;
  melde: (m: { ok: boolean; text: string }) => void;
  geh: Ziel;
}) {
  const [ansicht, setAnsicht] = useState<Ansicht>("plan");
  const reiter = <Reiter wert={ansicht} onChange={setAnsicht} />;
  return (
    <>
      <div className="ha-editor" hidden={ansicht !== "plan"}>
        <GrundrissKarte stand={stand} anlage={anlage} melde={melde} reiter={reiter} />
      </div>
      {ansicht === "3d" && (
        <Suspense
          fallback={
            <Karte titel="Grundriss">
              {reiter}
              <div className="ui-leer">Wird geladen …</div>
            </Karte>
          }
        >
          <Haus3DKarte
            stand={stand}
            anlage={anlage}
            reiter={reiter}
            geh={(z) => (z === "grundriss" ? setAnsicht("plan") : geh(z))}
          />
        </Suspense>
      )}
    </>
  );
}

// Übersicht des Gebäudes: Plan zum Ansehen, bearbeitet wird im Schritt „Grundriss“.
export function HausVorschau({ stand, anlage, geh }: { stand: AnlageStand; anlage: Anlage; geh: Ziel }) {
  const [ansicht, setAnsicht] = useState<Ansicht>("plan");
  const [wunsch, setWunsch] = useState<string | null>(null);
  const reiter = <Reiter wert={ansicht} onChange={setAnsicht} />;
  const umriss = new Map(
    (anlage.plan?.stockwerke ?? []).flatMap((x) => x.raeume.map((r) => [`${x.geschoss}|${r.raum}`, r.punkte] as const)),
  );
  const raeume = anlage.teile
    .filter((t) => t.art === "raum" && t.status === "betrieb")
    .flatMap((t): Raum[] => {
      const g = String(t.werte.geschoss ?? "");
      const punkte = umriss.get(`${g}|${t.id}`);
      return punkte ? [{ id: t.id, name: t.name, geschoss: g, punkte, kalt: t.werte.unbeheizt === true }] : [];
    });

  const geschossliste = geschosse(raeume);
  const hier =
    wunsch && geschossliste.includes(wunsch) ? wunsch : geschossliste.includes("eg") ? "eg" : geschossliste[0];
  if (ansicht === "3d") {
    return (
      <Suspense
        fallback={
          <Karte titel="Grundriss">
            {reiter}
            <div className="ui-leer">Wird geladen …</div>
          </Karte>
        }
      >
        <Haus3DKarte stand={stand} anlage={anlage} reiter={reiter} geh={geh} />
      </Suspense>
    );
  }

  return (
    <Karte
      titel="Grundriss"
      rechts={
        <button type="button" className="ui-btn" onClick={() => geh("grundriss")}>
          {geschossliste.length ? "Bearbeiten" : "Grundriss zeichnen"}
        </button>
      }
    >
      {reiter}
      {geschossliste.length > 1 && (
        <Umschalter
          label="Geschoss"
          wert={hier}
          onChange={setWunsch}
          optionen={geschossliste.map((x) => ({ v: x, l: geschossName(x) }))}
        />
      )}
      {hier ? (
        <GeschossPlan raeume={raeume.filter((r) => r.geschoss === hier)} label={`Grundriss ${geschossName(hier)}`} />
      ) : (
        <div className="ui-leer">
          Lade den Bauplan und zeichne die Räume nach. FLUX ermittelt daraus Außenwände, Böden und Dach und baut das
          3D-Modell.
        </div>
      )}
    </Karte>
  );
}
