// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Mehrere Speicher am selben nachgebildeten Marstek-Zähler: Livewerte der
// Aufteilung sowie Gewichte und Dämpfung (Teil der Senke, erst nach Speichern aktiv).

import { zahlText } from "../ui/chartUtils";
import { Hinweisbox, Karte, Kennzahl, Kennzahlen, Klappzeile } from "../ui/Bausteine";
import { Formular, ZahlFeld } from "../ui/Formular";
import type { Senke, Verbund } from "./SenkenPage";

const watt = (v: number) => `${zahlText(v, 0)} W`;

export function SenkenVerbund({
  verbund,
  senke,
  set,
}: {
  verbund: Verbund;
  senke: Senke;
  set: (p: Partial<Senke>) => void;
}) {
  const gewicht = (ip: string) => {
    const x = senke.ctWeights?.find((g) => g.ip === ip)?.weight;
    return x && x > 0 ? x : 1;
  };

  const zahlfeld = (
    feldname:
      | "ctDeadbandW"
      | "ctMaxStepW"
      | "ctBalanceStepW"
      | "ctBalanceToleranceW"
      | "ctInFlightToleranz"
      | "ctInFlightMaxWarten",
    label: string,
    einheit: string | undefined,
    hinweis: string,
    grenzen: { min?: number; max?: number; std?: number } = {},
  ) => (
    <ZahlFeld
      label={label}
      einheit={einheit}
      hinweis={hinweis}
      min={grenzen.min ?? 0}
      max={grenzen.max}
      wert={senke[feldname] || grenzen.std || 0}
      onChange={(n) => {
        if (n !== "") set({ [feldname]: n });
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
      {verbund.fadeout && <Hinweisbox>Die Speicher werden gerade auf 0 W gefahren und dort gehalten.</Hinweisbox>}
      <Kennzahlen>
        <Kennzahl label="Abweichung am Netz" wert={watt(verbund.gridReading)} />
        <Kennzahl label="Speicher gesamt" wert={watt(verbund.gesamtIst)} />
        <Kennzahl label="Gesamtziel" wert={watt(verbund.gesamtZiel)} />
      </Kennzahlen>
      <div style={{ marginTop: 8 }}>
        {verbund.consumers.map((verbraucher) => (
          <Klappzeile
            key={verbraucher.ip + verbraucher.phase}
            punkt={verbraucher.aktiv ? "#3d9142" : "#a9b6ae"}
            name={verbraucher.ip}
            neben={`Ziel ${watt(verbraucher.targetShare)}, gesendet ${verbraucher.reading > 0 ? "+" : ""}${watt(verbraucher.reading)}${verbraucher.aktiv ? ", entlädt bevorzugt" : ""}`}
            wert={watt(verbraucher.reportedPower)}
          >
            <p className="ui-neben">
              Phase {verbraucher.phase}, letzte Abfrage vor {zahlText(verbraucher.ageMs / 1000, 1)} s. Erkannte Grenzen:
              Laden {verbraucher.capChargeW != null ? watt(verbraucher.capChargeW) : "noch unbekannt"}, Entladen{" "}
              {verbraucher.capDischargeW != null ? watt(verbraucher.capDischargeW) : "noch unbekannt"}.
            </p>
            <Formular>
              <ZahlFeld
                label="Gewicht"
                min={0.1}
                wert={gewicht(verbraucher.ip)}
                hinweis="etwa nach Kapazität: 2 trägt doppelt so viel wie 1"
                onChange={(n) => {
                  if (n !== "") {
                    set({
                      ctWeights: [
                        ...(senke.ctWeights ?? []).filter((g) => g.ip !== verbraucher.ip),
                        { ip: verbraucher.ip, weight: n },
                      ],
                    });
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
          {zahlfeld("ctMaxStepW", "Höchster Schritt", "W", "je Abfrage, üblich 30 bis 100, 0 = aus")}
          {zahlfeld("ctDeadbandW", "Ruhebereich um null", "W", "kleinere Abweichungen ignorieren, üblich 15 bis 25")}
          {zahlfeld("ctBalanceStepW", "Schritt beim Angleichen", "W", "zwischen den Speichern, klein wählen, etwa 10")}
          {zahlfeld("ctBalanceToleranceW", "Erlaubte Schieflage", "W", "darunter kein Angleichen, üblich 50 bis 100")}
          {zahlfeld(
            "ctInFlightToleranz",
            "Warten auf Reaktion",
            undefined,
            "Anteil von 0 bis 1, üblich 0,3 bis 0,6. Gegen Überschwingen träger Speicher.",
            { max: 1 },
          )}
          {zahlfeld("ctInFlightMaxWarten", "Höchstens warten", "Abfragen", "danach wird trotzdem neu gesendet", {
            min: 1,
            std: 3,
          })}
        </Formular>
      </details>
    </Karte>
  );
}
