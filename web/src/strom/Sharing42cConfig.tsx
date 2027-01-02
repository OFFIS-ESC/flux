// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Einstellungen zum Energy Sharing nach § 42c EnWG.

import { useCallback, useEffect, useState } from "react";
import type { Abnehmer } from "../types";
import { zahlText } from "../ui/chartUtils";
import { Karte, Umschalter } from "../ui/Bausteine";

interface Quelle {
  id: string;
  enabled: boolean;
  role: "grid42c" | "grid42cEmu";
}

type Schluessel = "dynamisch" | "statisch";

// Zahlenfeld, das erst beim Verlassen (oder mit Enter) und nur bei einer echten
// Änderung speichert. Komma und Punkt sind beide erlaubt.
function Feld({
  wert,
  label,
  einheit,
  max,
  onSpeichern,
}: {
  wert: number;
  label: string;
  einheit: string;
  max: number;
  onSpeichern: (v: number) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const fertig = () => {
    const n = Number((text ?? "").replace(",", "."));
    if (text != null && text.trim() !== "" && Number.isFinite(n)) {
      const v = Math.max(0, Math.min(max, n));
      if (v !== wert) onSpeichern(v);
    }
    setText(null);
  };

  return (
    <span className="ui-zahl">
      <input
        type="text"
        inputMode="decimal"
        aria-label={label}
        value={text ?? String(wert).replace(".", ",")}
        onChange={(e) => setText(e.target.value)}
        onBlur={fertig}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
      />
      <span>{einheit}</span>
    </span>
  );
}

// Einstellungen: Vergütung je Abnehmer und Verteilungsschlüssel. Je Quelle mit
// §42c-Rolle gibt es genau einen Abnehmer.
export function Sharing42cConfig() {
  const [abnehmer, setAbnehmer] = useState<Abnehmer[]>([]);
  const [quellen, setQuellen] = useState<Quelle[]>([]);
  const [mode, setMode] = useState<Schluessel>("dynamisch");
  const [meldung, setMeldung] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => {
    fetch("api/sharing")
      .then((r) => r.json())
      .then((d) => {
        setAbnehmer(d.abnehmer ?? []);
        setQuellen(d.quellen ?? []);
        setMode(d.mode ?? "dynamisch");
      })
      .catch(() => {});
  }, []);

  useEffect(load, [load]);
  const sende = async (pfad: string, body: unknown) => {
    setMeldung(null);
    try {
      const antwort = await fetch(pfad, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const ergebnis = await antwort.json().catch(() => null);
      setMeldung(
        antwort.ok && ergebnis?.ok !== false
          ? { ok: true, text: "Gespeichert." }
          : { ok: false, text: ergebnis?.error ?? "Speichern hat nicht funktioniert." },
      );
    } catch {
      setMeldung({ ok: false, text: "Speichern hat nicht funktioniert." });
    }

    load();
  };

  const aendere = (id: string, p: Partial<Abnehmer>) => {
    const l = abnehmer.map((a) => (a.id === id ? { ...a, ...p } : a));
    setAbnehmer(l);
    void sende("api/abnehmer", { abnehmer: l });
  };

  const quelle = (a: Abnehmer) => quellen.find((q) => q.id === a.sourceId);
  const quoten = abnehmer.filter((a) => quelle(a)?.enabled).reduce((s, a) => s + (a.quote || 0), 0);
  const statisch = mode === "statisch";

  return (
    <Karte
      titel="Abnehmer und Verteilung"
      info={
        <>
          <p>
            Jede Quelle mit der Rolle „Abnehmer nach § 42c“ ergibt einen Abnehmer, entweder mit echtem Zähler oder mit
            nachgebildetem Lastprofil. Die Vergütung ist der Preis, den er dir je Kilowattstunde zahlt.
          </p>
          <p>
            Inaktive Abnehmer bleiben gelistet, solange Werte von ihnen aufgezeichnet sind. Ihre Vergütung wird für
            vergangene Tage noch gebraucht.
          </p>
        </>
      }
    >
      <div className="ui-zwischen" style={{ marginTop: 0 }}>
        Überschuss verteilen
      </div>
      <Umschalter
        breit
        label="Verteilungsschlüssel"
        optionen={[
          { v: "dynamisch", l: "Nach Verbrauch" },
          { v: "statisch", l: "Feste Anteile" },
        ]}
        wert={mode}
        onChange={(m) => {
          setMode(m as Schluessel);
          void sende("api/sharing/config", { mode: m });
        }}
      />
      <p className="ui-neben" style={{ margin: "6px 0 12px" }}>
        {statisch
          ? "Jeder Abnehmer erhält in jeder Viertelstunde seinen festen Anteil."
          : "Aufgeteilt wird in jeder Viertelstunde nach dem tatsächlichen Verbrauch der Abnehmer."}
      </p>
      {abnehmer.length === 0 ? (
        <div className="ui-leer">
          Noch kein Abnehmer vorhanden. Lege unter Einstellungen, Quellen eine neue mit der Rolle „Abnehmer nach § 42c“
          an.
        </div>
      ) : (
        <div className="ui-tabrahmen">
          <table className="ui-tab">
            <thead>
              <tr>
                <th scope="col">Abnehmer</th>
                <th scope="col">Vergütung</th>
                {statisch && <th scope="col">Anteil</th>}
              </tr>
            </thead>
            <tbody>
              {abnehmer.map((abnehmer) => {
                const abnehmerquelle = quelle(abnehmer);
                return (
                  <tr key={abnehmer.id}>
                    <th scope="row">
                      {abnehmer.name}
                      <div className="ui-neben">
                        {abnehmerquelle?.role === "grid42cEmu"
                          ? "Lastprofil"
                          : abnehmerquelle
                            ? "echter Zähler"
                            : "ohne Quelle"}
                        {abnehmerquelle?.enabled ? "" : ", inaktiv"}
                      </div>
                    </th>
                    <td>
                      <Feld
                        label={`Vergütung ${abnehmer.name}`}
                        wert={Math.round(abnehmer.verguetung * 10000) / 100}
                        einheit="ct/kWh"
                        max={200}
                        onSpeichern={(v) => aendere(abnehmer.id, { verguetung: v / 100 })}
                      />
                    </td>
                    {statisch && (
                      <td>
                        <Feld
                          label={`Anteil ${abnehmer.name}`}
                          wert={abnehmer.quote}
                          einheit="%"
                          max={100}
                          onSpeichern={(v) => aendere(abnehmer.id, { quote: v })}
                        />
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
            {statisch && (
              <tfoot>
                <tr>
                  <th scope="row">Summe der aktiven</th>
                  <td></td>
                  <td className={quoten > 100 ? "ui-schlecht" : ""}>{zahlText(quoten, 0)} %</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      {statisch && quoten > 100 && (
        <p className="ui-fehler">Zusammen sind es mehr als 100 %. Beim Speichern wird auf 100 % begrenzt.</p>
      )}
      {meldung && (
        <p role="status" className={meldung.ok ? "ui-gut" : "ui-fehler"} style={{ marginTop: 8 }}>
          {meldung.text}
        </p>
      )}
    </Karte>
  );
}
