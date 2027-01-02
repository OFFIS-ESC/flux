// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Auswahl, über was jemand benachrichtigt wird: ganze Kanäle mit einem Schalter, einzelne Meldungen zum Aufklappen.

import { Klappzeile, Schalter } from "../ui/Bausteine";
import { Haken } from "../ui/Formular";

export interface WahlKanal {
  id: string;
  name: string;
  an: boolean;
  meldungen: Array<{ id: string; label: string; an: boolean }>;
}

const wieViele = (k: WahlKanal): string => {
  const n = k.meldungen.filter((m) => m.an).length;
  const g = k.meldungen.length;
  if (!n) return "keine Nachrichten";
  if (n === g) return g === 1 ? k.meldungen[0].label : `alle ${g} Meldungen`;
  return `${n} von ${g} Meldungen`;
};

// Zeigt je Kanal einen Schalter. `neue` nennt, dass spätere Meldungen eines gewählten Kanals von selbst dazukommen.
export function MeldungsWahl({ kanaele, onChange }: { kanaele: WahlKanal[]; onChange: (k: WahlKanal[]) => void }) {
  const bearbeite = (id: string, f: (k: WahlKanal) => WahlKanal) =>
    onChange(kanaele.map((k) => (k.id === id ? f(k) : k)));
  return (
    <>
      {kanaele.map((wahlKanal) => {
        const aktiv = wahlKanal.an || wahlKanal.meldungen.some((m) => m.an);
        return (
          <Klappzeile
            key={wahlKanal.id}
            name={wahlKanal.name}
            neben={wieViele(wahlKanal)}
            rechts={
              <Schalter
                aktiv={aktiv}
                label={`Kanal ${wahlKanal.name}`}
                onChange={(v) =>
                  bearbeite(wahlKanal.id, (x) => ({
                    ...x,
                    an: v,
                    meldungen: x.meldungen.map((m) => ({ ...m, an: v })),
                  }))
                }
              />
            }
          >
            {wahlKanal.meldungen.map((meldungsart) => (
              <div key={meldungsart.id}>
                <Haken
                  aktiv={meldungsart.an}
                  label={meldungsart.label}
                  onChange={(v) =>
                    bearbeite(wahlKanal.id, (x) => ({
                      ...x,
                      meldungen: x.meldungen.map((y) => (y.id === meldungsart.id ? { ...y, an: v } : y)),
                    }))
                  }
                />
              </div>
            ))}
          </Klappzeile>
        );
      })}
    </>
  );
}
