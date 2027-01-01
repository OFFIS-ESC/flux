// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.
// Datumsauswahl mit Schnell-Navigation (Vortag / Folgetag) für Tagescharts.
// Der "Folgetag"-Pfeil ist deaktiviert, sobald der nächste Tag über die
// erlaubte Obergrenze (Default: heute) hinausginge. Optional lässt sich eine
// Untergrenze (min) setzen; dann ist auch der "Vortag"-Pfeil begrenzt.

import { Blaettern } from "./ui/Bausteine";
import { isoLokal, plusTage } from "./ui/zeitraum";

export function DateNav({
  value,
  onChange,
  min,
  max = isoLokal(),
  label = "",
  disabled = false,
}: {
  value: string;
  onChange: (iso: string) => void;
  min?: string;
  max?: string;
  label?: string;
  disabled?: boolean;
}) {
  const prev = plusTage(value, -1);
  const next = plusTage(value, 1);
  const text = new Date(`${value}T12:00:00`).toLocaleDateString("de-DE", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  return (
    <span className="datenav">
      {label ? <span className="datenav-label">{label} </span> : null}
      <Blaettern
        text={text}
        disabled={disabled}
        zurueckText="Vortag"
        vorText="Folgetag"
        zurueck={min == null || prev >= min ? () => onChange(prev) : undefined}
        vor={max == null || next <= max ? () => onChange(next) : undefined}
        eingabe={{ type: "date", value, min, max, onChange, label: `Datum wählen, aktuell ${text}` }}
      />
    </span>
  );
}
