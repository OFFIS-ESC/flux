// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Mehrere Speicher am selben nachgebildeten Marstek-Zähler: Livewerte der
// Aufteilung sowie Gewichte und Dämpfung (Teil der Senke, erst nach Speichern aktiv).

import { nf } from "./chartUtils";
import { Hinweisbox, Karte, Kennzahl, Kennzahlen, Klappzeile } from "./ui/Bausteine";
import { Formular, ZahlFeld } from "./ui/Formular";
import type { Senke, Verbund } from "./SenkenPage";

const w = (v: number) => `${nf(v, 0)} W`;

export function SenkenVerbund({ v, s, set }: { v: Verbund; s: Senke; set: (p: Partial<Senke>) => void }) {
  const gewicht = (ip: string) => {
    const x = s.ctWeights?.find((g) => g.ip === ip)?.weight;
    return x && x > 0 ? x : 1;
  };

  const z = (
    f:
      | "ctDeadbandW"
      | "ctMaxStepW"
      | "ctBalanceStepW"
      | "ctBalanceToleranceW"
      | "ctInFlightToleranz"
      | "ctInFlightMaxWarten",
    label: string,
    einheit: string | undefined,
    hinweis: string,
    x: { min?: number; max?: number; std?: number } = {},
  ) => (
    <ZahlFeld
      label={label}
      einheit={einheit}
      hinweis={hinweis}
      min={x.min ?? 0}
      max={x.max}
      wert={s[f] || x.std || 0}
      onChange={(n) => {
        if (n !== "") set({ [f]: n });
      }}
    />
  );

  return (
    <Karte
      titel="Speicher im Verbund"
      zusatz="live"
      info={
        <>
          <p>
            Mehrere Speicher fragen denselben nachgebildeten Zähler ab. FLUX verteilt die nötige Leistung auf sie, damit
            sie nicht gegeneinander arbeiten.
          </p>
          <p>
            Das Gesamtziel ist die Summe der gemeldeten Speicherleistungen plus die Abweichung am Netz. Es wird nach
            Gewicht aufgeteilt. Jeder Speicher bekommt dann nur den Unterschied zu dem, was er gerade leistet. Plus
            bedeutet mehr entladen, Minus mehr laden.
          </p>
          <p>
            Nähern sich diese Unterschiede in wenigen Sekunden der Null, läuft die Regelung gut. Wechseln sie ständig
            das Vorzeichen, hilft eine stärkere Dämpfung.
          </p>
        </>
      }
    >
      {v.fadeout && <Hinweisbox>Die Speicher werden gerade auf 0 W gefahren und dort gehalten.</Hinweisbox>}
      <Kennzahlen>
        <Kennzahl label="Abweichung am Netz" wert={w(v.gridReading)} />
        <Kennzahl label="Speicher gesamt" wert={w(v.gesamtIst)} />
        <Kennzahl label="Gesamtziel" wert={w(v.gesamtZiel)} />
      </Kennzahlen>
      <div style={{ marginTop: 8 }}>
        {v.consumers.map((c) => (
          <Klappzeile
            key={c.ip + c.phase}
            punkt={c.aktiv ? "#3d9142" : "#a9b6ae"}
            name={c.ip}
            neben={`Ziel ${w(c.targetShare)}, gesendet ${c.reading > 0 ? "+" : ""}${w(c.reading)}${c.aktiv ? ", entlädt bevorzugt" : ""}`}
            wert={w(c.reportedPower)}
          >
            <p className="ui-neben">
              Phase {c.phase}, letzte Abfrage vor {nf(c.ageMs / 1000, 1)} s. Erkannte Grenzen: Laden{" "}
              {c.capChargeW != null ? w(c.capChargeW) : "noch unbekannt"}, Entladen{" "}
              {c.capDischargeW != null ? w(c.capDischargeW) : "noch unbekannt"}.
            </p>
            <Formular>
              <ZahlFeld
                label="Gewicht"
                min={0.1}
                wert={gewicht(c.ip)}
                hinweis="etwa nach Kapazität: 2 trägt doppelt so viel wie 1"
                onChange={(n) => {
                  if (n !== "") {
                    set({ ctWeights: [...(s.ctWeights ?? []).filter((g) => g.ip !== c.ip), { ip: c.ip, weight: n }] });
                  }
                }}
              />
            </Formular>
          </Klappzeile>
        ))}
      </div>
      <details className="qu-mehr">
        <summary>Regelung dämpfen</summary>
        <Formular>
          {z("ctMaxStepW", "Höchster Schritt", "W", "je Abfrage, üblich 30 bis 100, 0 = aus")}
          {z("ctDeadbandW", "Ruhebereich um null", "W", "kleinere Abweichungen ignorieren, üblich 15 bis 25")}
          {z("ctBalanceStepW", "Schritt beim Angleichen", "W", "zwischen den Speichern, klein wählen, etwa 10")}
          {z("ctBalanceToleranceW", "Erlaubte Schieflage", "W", "darunter kein Angleichen, üblich 50 bis 100")}
          {z(
            "ctInFlightToleranz",
            "Warten auf Reaktion",
            undefined,
            "Anteil von 0 bis 1, üblich 0,3 bis 0,6. Gegen Überschwingen träger Speicher.",
            { max: 1 },
          )}
          {z("ctInFlightMaxWarten", "Höchstens warten", "Abfragen", "danach wird trotzdem neu gesendet", {
            min: 1,
            std: 3,
          })}
        </Formular>
      </details>
    </Karte>
  );
}
