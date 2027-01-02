// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Leiste beim Anpassen der Kacheln: wessen Kacheln gerade zu sehen sind, zurück zur Vorlage und Übernehmen von anderen.

import { useState } from "react";
import { Karte } from "../ui/Bausteine";
import { WahlFeld } from "../ui/Formular";
import { befehl } from "../rahmen/server";

export interface KachelStand {
  eigene: boolean;
  persoenlich: boolean;
  personen: Array<{ id: string; name: string; eigene: boolean }>;
}

export function KachelPersonen({
  kachelStand,
  fuer,
  onFuer,
  onNeu,
}: {
  kachelStand: KachelStand;
  fuer: string;
  onFuer: (f: string) => void;
  onNeu: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const mehrere = kachelStand.personen.length > 0;
  if (!mehrere && !kachelStand.persoenlich) return null;
  const wer = kachelStand.personen.find((p) => p.id === fuer)?.name ?? "";
  const vorlage = fuer === "vorlage" || (!fuer && !kachelStand.persoenlich);
  const selbst = kachelStand.persoenlich ? "Meine Kacheln" : "Vorlage für alle";
  const text = vorlage
    ? "Die Vorlage sehen alle, die noch keine eigenen Kacheln haben."
    : fuer
      ? kachelStand.eigene
        ? `${wer} hat eigene Kacheln.`
        : `${wer} sieht die Vorlage. Mit der ersten Änderung hier entstehen daraus eigene Kacheln für ${wer}.`
      : kachelStand.eigene
        ? "Das sind deine eigenen Kacheln. Was du änderst, sehen andere nicht."
        : "Du siehst die Vorlage für alle. Mit der ersten Änderung entstehen daraus deine eigenen Kacheln.";

  const tue = async (pfad: string, body: object, frage: string, was: string) => {
    if (!window.confirm(frage)) return;
    setBusy(true);
    await befehl(`api/kacheln/${pfad}`, { ...body, ...(fuer ? { fuer } : {}) }, was);
    setBusy(false);
    onNeu();
  };

  const quellen: Array<[string, string]> = [
    ...(fuer && kachelStand.persoenlich ? [["ich", "Meine Kacheln"] as [string, string]] : []),
    ...kachelStand.personen
      .filter((p) => p.id !== fuer && p.id !== "vorlage" && p.eigene)
      .map((p): [string, string] => [p.id, p.name]),
  ];

  return (
    <div className="content kt-personen">
      <Karte>
        {mehrere && (
          <div className="ui-formular">
            <WahlFeld
              label="Kacheln bearbeiten"
              wert={fuer}
              optionen={[
                ["", selbst],
                ...kachelStand.personen.map((p): [string, string] => [
                  p.id,
                  p.id === "vorlage" ? p.name : `${p.name}${p.eigene ? "" : " (sieht die Vorlage)"}`,
                ]),
              ]}
              onChange={onFuer}
            />
            {quellen.length > 0 && (
              <WahlFeld
                label="Kacheln übernehmen von"
                wert=""
                disabled={busy}
                optionen={[["", "bitte wählen"], ...quellen]}
                onChange={(von) => {
                  if (von) {
                    void tue(
                      "uebernehmen",
                      { von },
                      `Die hier gezeigten Kacheln werden durch eine Kopie ersetzt: ${quellen.find(([id]) => id === von)![1]}. Fortfahren?`,
                      "Kacheln nicht übernommen",
                    );
                  }
                }}
              />
            )}
          </div>
        )}
        <div className="ui-reihe">
          <span className="ui-neben">{text}</span>
          {kachelStand.eigene && !vorlage && (
            <button
              type="button"
              className="ui-btn"
              disabled={busy}
              onClick={() =>
                void tue(
                  "zuruecksetzen",
                  {},
                  `${fuer ? `Eigene Kacheln von ${wer}` : "Deine eigenen Kacheln"} verwerfen und wieder die Vorlage zeigen?`,
                  "Kacheln nicht zurückgesetzt",
                )
              }
            >
              Zurück zur Vorlage
            </button>
          )}
        </div>
      </Karte>
    </div>
  );
}
