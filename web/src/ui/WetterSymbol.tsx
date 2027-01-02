// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Wettersymbole als einfache Zeichnungen, damit sie auf jedem Gerät gleich aussehen.
export type Wetterlage = "sonne" | "mond" | "teils" | "wolke" | "regen" | "schnee" | "gewitter" | "nebel" | "wind";

export const LAGENAME: Record<Wetterlage, string> = {
  sonne: "sonnig",
  mond: "klar",
  teils: "teils bewölkt",
  wolke: "bewölkt",
  regen: "Regen",
  schnee: "Schnee",
  gewitter: "Gewitter",
  nebel: "Nebel",
  wind: "windig",
};

// Wetterlage aus dem Symbol des Wetterdienstes, sonst aus der Bewölkung in Prozent.
export function wetterlage(icon?: string, wolken?: number, nacht = false): Wetterlage | null {
  if (icon) {
    if (icon.includes("thunder")) return "gewitter";
    if (/snow|sleet|hail/.test(icon)) return "schnee";
    if (icon.includes("rain")) return "regen";
    if (icon.includes("fog")) return "nebel";
    if (icon.includes("wind")) return "wind";
    if (icon.includes("partly")) return "teils";
    if (icon.includes("cloudy")) return "wolke";
    if (icon.includes("clear")) return icon.includes("night") || nacht ? "mond" : "sonne";
  }

  if (wolken == null) return null;
  if (wolken > 80) return "wolke";
  if (wolken > 40) return "teils";
  return nacht ? "mond" : "sonne";
}

const WOLKE = "M7.5 18.5h9.8a3.9 3.9 0 0 0 .5-7.77A5.6 5.6 0 0 0 7 9.6a4.5 4.5 0 0 0 .5 8.9z";

const strahlen = (x: number, y: number, r: number) =>
  [0, 45, 90, 135, 180, 225, 270, 315]
    .map((a) => {
      const c = Math.cos((a * Math.PI) / 180);
      const s = Math.sin((a * Math.PI) / 180);
      return `M${(x + c * (r + 1.8)).toFixed(1)} ${(y + s * (r + 1.8)).toFixed(1)}L${(x + c * (r + 4)).toFixed(1)} ${(y + s * (r + 4)).toFixed(1)}`;
    })
    .join("");

// Zeichnung zur Wetterlage.
export function WetterSymbol({ lage, groesse = 28 }: { lage: Wetterlage | null; groesse?: number }) {
  if (!lage) return <span style={{ width: groesse, height: groesse, display: "block" }} />;
  const grau = "#8c9ba3";
  const hoch =
    lage === "regen" || lage === "schnee" || lage === "gewitter" || lage === "nebel"
      ? "translate(0 -4)"
      : lage === "teils"
        ? "translate(1.5 2)"
        : undefined;

  return (
    <svg
      className="wt-symbol"
      width={groesse}
      height={groesse}
      viewBox="0 0 24 24"
      role="img"
      aria-label={LAGENAME[lage]}
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    >
      {lage === "sonne" && (
        <>
          <circle cx="12" cy="12" r="5" fill="#f2b01e" />
          <path d={strahlen(12, 12, 5)} stroke="#f2b01e" strokeWidth="2" />
        </>
      )}
      {lage === "mond" && <path d="M19 14.5A8 8 0 1 1 10 4.6a6.3 6.3 0 0 0 9 9.9z" fill="#7d8fb8" />}
      {lage === "teils" && (
        <>
          <circle cx="8" cy="8" r="3.6" fill="#f2b01e" />
          <path d={strahlen(8, 8, 3.2)} stroke="#f2b01e" strokeWidth="1.6" />
        </>
      )}
      {!["sonne", "mond", "wind"].includes(lage) && (
        <path
          d={WOLKE}
          fill={lage === "gewitter" ? "#6b7a83" : "#b9c5cb"}
          stroke="#fff"
          strokeWidth="0.8"
          transform={hoch}
        />
      )}
      {lage === "regen" && <path d="M8 17l-1.2 4M12.3 17l-1.2 4M16.6 17l-1.2 4" stroke="#3b7dd8" strokeWidth="2" />}
      {lage === "schnee" &&
        [
          [8, 18.5],
          [12, 21],
          [16, 18.5],
        ].map(([x, y]) => <circle key={x} cx={x} cy={y} r="1.5" fill="#6aa7dc" />)}
      {lage === "gewitter" && <path d="M12.8 14.5l-3 4h3.4l-1.8 4.2" stroke="#e0a000" strokeWidth="2" />}
      {lage === "nebel" && <path d="M5 18h14M7 21.5h10" stroke={grau} strokeWidth="2" />}
      {lage === "wind" && (
        <path d="M3 9h11a2.6 2.6 0 1 0-2.6-2.6M3 13h15.5a2.6 2.6 0 1 1-2.6 2.6M3 17h7" stroke={grau} strokeWidth="2" />
      )}
    </svg>
  );
}
