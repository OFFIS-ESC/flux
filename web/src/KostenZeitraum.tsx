// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Auswahl und Ordnung von Zeiträumen, in denen ein Preis oder Tarif gilt.

import { useState } from "react";
import { Blaettern } from "./ui/Bausteine";
import { DatumFeld, Formular } from "./ui/Formular";
import { isoLokal, plusTage } from "./ui/zeitraum";

// Preise ändern sich zu einem Stichtag. Jeder Bereich (Tarif, Netzentgelte,
// Wasser) hat deshalb eine eigene Folge von Zeiträumen, die nahtlos aneinander
// anschließen: Ein Zeitraum gilt, bis der nächste beginnt.
export interface Zeitraum {
  id: string;
  gueltigAb: string;
  werte: Record<string, any>;
}

// Zeiträume, ältester zuerst.
export const sortiert = (l: Zeitraum[]) => [...l].sort((a, b) => (a.gueltigAb < b.gueltigAb ? -1 : 1));

// Letzter Tag eines Zeitraums: der Tag, bevor der nächste beginnt.
export const endeVon = (l: Zeitraum[], z: Zeitraum) => {
  const s = sortiert(l);
  const n = s[s.findIndex((x) => x.id === z.id) + 1];
  return n?.gueltigAb ? plusTage(n.gueltigAb, -1) : null;
};

// Zeitraum, der an diesem Tag gilt. Davor gilt der erste.
export const giltAm = (l: Zeitraum[], tag: string): Zeitraum | undefined => {
  const s = sortiert(l);
  return s.filter((z) => z.gueltigAb <= tag).pop() ?? s[0];
};

// Datum in deutscher Schreibweise.
export const datum = (iso: string) => {
  const [j, m, t] = iso.split("-").map(Number);
  return `${t}.${m}.${j}`;
};

const monatsanfang = (iso: string) => {
  const [j, m] = iso.split("-").map(Number);
  return isoLokal(new Date(j, m, 1));
};

// Zeitraum auswählen, anlegen und löschen.
export function ZeitraumWahl({
  liste,
  wahl,
  onWahl,
  onChange,
}: {
  liste: Zeitraum[];
  wahl: string;
  onWahl: (id: string) => void;
  onChange: (l: Zeitraum[]) => void;
}) {
  const s = sortiert(liste);
  const i = Math.max(
    0,
    s.findIndex((z) => z.id === wahl),
  );
  const z = s[i];
  const heute = isoLokal();
  const [offen, setOffen] = useState(false);
  if (!z) return null;
  const ende = endeVon(liste, z);
  const aktiv = giltAm(liste, heute)?.id === z.id;
  const neu = () => {
    let ab = monatsanfang(z.gueltigAb > heute ? z.gueltigAb : heute);
    while (s.some((x) => x.gueltigAb === ab)) ab = monatsanfang(ab);
    const id = `n${Date.now()}`;
    onChange([...liste, { id, gueltigAb: ab, werte: structuredClone(giltAm(liste, ab)!.werte) }]);
    onWahl(id);
    setOffen(true);
  };

  const weg = () => {
    if (window.confirm(`Zeitraum ab ${datum(z.gueltigAb)} löschen? Der Zeitraum davor gilt dann weiter.`)) {
      onChange(liste.filter((x) => x.id !== z.id));
      onWahl((s[i - 1] ?? s[i + 1]).id);
    }
  };

  return (
    <div className="kz-wahl">
      <div className="ui-reihe">
        {s.length > 1 ? (
          <Blaettern
            text={z.gueltigAb ? `${datum(z.gueltigAb)} bis ${ende ? datum(ende) : "auf Weiteres"}` : "Datum fehlt"}
            zurueckText="Früherer Zeitraum"
            vorText="Späterer Zeitraum"
            zurueck={i > 0 ? () => onWahl(s[i - 1].id) : undefined}
            vor={i < s.length - 1 ? () => onWahl(s[i + 1].id) : undefined}
          />
        ) : (
          <strong>seit {datum(z.gueltigAb)}</strong>
        )}
        <span className="ui-neben">{aktiv ? "gilt heute" : z.gueltigAb > heute ? "gilt künftig" : "abgelaufen"}</span>
        <button type="button" className="ui-btn" aria-expanded={offen} onClick={() => setOffen(!offen)}>
          {offen ? "Fertig" : "Zeitraum ändern"}
        </button>
      </div>
      {offen && (
        <div className="ui-reihe" style={{ alignItems: "end", marginTop: 8 }}>
          <Formular eng>
            <DatumFeld
              label="Gültig ab"
              wert={z.gueltigAb}
              onChange={(gueltigAb) => onChange(liste.map((x) => (x.id === z.id ? { ...x, gueltigAb } : x)))}
            />
          </Formular>
          <button type="button" className="ui-btn" onClick={neu}>
            Neuer Zeitraum
          </button>
          {s.length > 1 && (
            <button type="button" className="ui-btn gefahr" onClick={weg}>
              Löschen
            </button>
          )}
        </div>
      )}
    </div>
  );
}
