// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Auswahl von Wärmepumpe oder Speicher. Sie erscheint nur, wenn es mehr als ein Gerät gibt. Die Wahl gilt auf allen
// Seiten, bis FLUX neu geladen wird.

import { useEffect, useState, type ReactNode } from "react";
import { Umschalter } from "./Bausteine";

interface Geraet {
  id: string;
  label: string;
  haupt: boolean;
  heishamon?: boolean;
  bild?: boolean;
  steuerbar?: boolean;
  warmwasser?: boolean;
}

const gemerkt: Record<string, string> = {};
const listen: Record<string, Geraet[]> = {};

const ART = {
  waermepumpe: { pfad: "api/waermepumpe/geraete", feld: "geraete", label: "Wärmepumpe" },
  speicher: { pfad: "api/warmwasser/speicher", feld: "speicher", label: "Speicher" },
};

// Gerät für alle Seiten auswählen.
export const merkeGeraet = (art: keyof typeof ART, id: string): void => {
  gemerkt[art] = id;
};

// `alle`: Zusammen auswerten ist möglich und die Vorgabe. `frage` ist der fertige Teil der Adresse, leer ohne Auswahl.
export function useGeraetewahl(
  art: keyof typeof ART,
  { alle = false, nur }: { alle?: boolean; nur?: (g: Geraet) => boolean } = {},
): { id: string | null; frage: string; geraete: Geraet[]; wahl: ReactNode } {
  const [alleGeraete, setAlleGeraete] = useState<Geraet[]>(listen[art] ?? []);
  const [id, setId] = useState(gemerkt[art] ?? "");
  useEffect(() => {
    let abgebrochen = false;
    fetch(ART[art].pfad)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!abgebrochen && j?.ok) {
          listen[art] = j[ART[art].feld];
          setAlleGeraete(listen[art]);
        }
      })
      .catch(() => {});

    return () => {
      abgebrochen = true;
    };
  }, [art]);

  const geraete = nur ? alleGeraete.filter(nur) : alleGeraete;
  const gueltig = geraete.some((g) => g.id === id) ? id : alle ? "" : (geraete[0]?.id ?? "");
  if (geraete.length < 2) return { id: null, frage: "", geraete: geraete, wahl: null };
  return {
    id: gueltig || null,
    geraete: geraete,
    frage: gueltig ? `&${art === "speicher" ? "speicher" : "geraet"}=${encodeURIComponent(gueltig)}` : "",
    wahl: (
      <Umschalter
        label={ART[art].label}
        optionen={[...(alle ? [{ v: "", l: "Alle" }] : []), ...geraete.map((g) => ({ v: g.id, l: g.label }))]}
        wert={gueltig}
        onChange={(v) => {
          gemerkt[art] = v;
          setId(v);
        }}
      />
    ),
  };
}

// Steuern kann FLUX nur eine Wärmepumpe. Gibt es mehrere, steht hier, welche gemeint ist.
export function SteuerHinweis() {
  const { geraete } = useGeraetewahl("waermepumpe");
  const g = geraete.find((x) => x.steuerbar);
  return geraete.length > 1 && g ? (
    <p className="ui-neben">Gilt für „{g.label}“. FLUX steuert eine Wärmepumpe, die übrigen werden nur ausgewertet.</p>
  ) : null;
}
