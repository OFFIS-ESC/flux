// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Monatsauswahl mit Schnell-Navigation (Vor-/Folgemonat), analog zu DateNav.
// Wert ist ein "YYYY-MM"-String. Optional lassen sich Ober-/Untergrenze setzen.

import { Blaettern } from "./ui/Bausteine";

const MONTHS = [
  "Januar",
  "Februar",
  "März",
  "April",
  "Mai",
  "Juni",
  "Juli",
  "August",
  "September",
  "Oktober",
  "November",
  "Dezember",
];

function currentYm(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function shiftYm(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number);
  const dt = new Date(y, m - 1 + delta, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
}

// „2027-01“ als „Januar 2027“.
export function monatText(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return !y || !m ? ym : `${MONTHS[m - 1]} ${y}`;
}

// Safari und Firefox am Rechner kennen kein Monatsfeld. Dort dient ein
// Datumsfeld als Auswahl, übernommen wird nur der Monat.
const KANN_MONAT = (() => {
  try {
    const i = document.createElement("input");
    i.setAttribute("type", "month");
    return i.type === "month";
  } catch {
    return false;
  }
})();

export function MonthNav({
  value,
  onChange,
  min,
  max = currentYm(),
  label: prefix = "",
  disabled = false,
}: {
  value: string;
  onChange: (ym: string) => void;
  min?: string;
  max?: string;
  label?: string;
  disabled?: boolean;
}) {
  const prev = shiftYm(value, -1);
  const next = shiftYm(value, 1);
  const beschriftung = `Monat wählen, aktuell ${monatText(value)}`;
  return (
    <span className="datenav">
      {prefix ? `${prefix} ` : null}
      <Blaettern
        text={monatText(value)}
        disabled={disabled}
        zurueckText="Vormonat"
        vorText="Folgemonat"
        zurueck={min == null || prev >= min ? () => onChange(prev) : undefined}
        vor={max == null || next <= max ? () => onChange(next) : undefined}
        eingabe={
          KANN_MONAT
            ? { type: "month", value, min, max, onChange, label: beschriftung }
            : {
                type: "date",
                value: `${value}-01`,
                min: min ? `${min}-01` : undefined,
                onChange: (v) => {
                  const m = v.slice(0, 7);
                  if (!max || m <= max) onChange(m);
                },
                label: beschriftung,
              }
        }
      />
    </span>
  );
}
