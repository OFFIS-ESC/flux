// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Auswahl, über was jemand benachrichtigt wird: ganze Kanäle mit einem Schalter, einzelne Meldungen zum Aufklappen.

import { Klappzeile, Schalter } from "./ui/Bausteine";
import { Haken } from "./ui/Formular";

export interface WahlKanal {
  id: string;
  name: string;
  an: boolean;
  meldungen: Array<{ id: string; label: string; an: boolean }>;
}

const wieViele = (k: WahlKanal): string => {
  const n = k.meldungen.filter((m) => m.an).length;
  const g = k.meldungen.length;
  return !n
    ? "keine Nachrichten"
    : n === g
      ? g === 1
        ? k.meldungen[0].label
        : `alle ${g} Meldungen`
      : `${n} von ${g} Meldungen`;
};

// Zeigt je Kanal einen Schalter. `neue` nennt, dass spätere Meldungen eines gewählten Kanals von selbst dazukommen.
export function MeldungsWahl({ kanaele, onChange }: { kanaele: WahlKanal[]; onChange: (k: WahlKanal[]) => void }) {
  const ed = (id: string, f: (k: WahlKanal) => WahlKanal) => onChange(kanaele.map((k) => (k.id === id ? f(k) : k)));
  return (
    <>
      {kanaele.map((k) => {
        const an = k.an || k.meldungen.some((m) => m.an);
        return (
          <Klappzeile
            key={k.id}
            name={k.name}
            neben={wieViele(k)}
            rechts={
              <Schalter
                an={an}
                label={`Kanal ${k.name}`}
                onChange={(v) =>
                  ed(k.id, (x) => ({ ...x, an: v, meldungen: x.meldungen.map((m) => ({ ...m, an: v })) }))
                }
              />
            }
          >
            {k.meldungen.map((m) => (
              <div key={m.id}>
                <Haken
                  an={m.an}
                  label={m.label}
                  onChange={(v) =>
                    ed(k.id, (x) => ({
                      ...x,
                      meldungen: x.meldungen.map((y) => (y.id === m.id ? { ...y, an: v } : y)),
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
