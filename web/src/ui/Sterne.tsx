// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Bewertung mit Sternen: anzeigen und vergeben.
import { useId, type ReactNode } from "react";
import { zahlText } from "./chartUtils";

const STUFEN = [1, 2, 3, 4, 5];
const PFAD = "M12 1.8l3.1 6.5 7.1 1-5.2 5 1.3 7.1L12 18l-6.3 3.4L7 14.3l-5.2-5 7.1-1z";

// Ein Stern, von links bis zum angegebenen Anteil gefüllt.
function Stern({ anteil }: { anteil: number }) {
  const id = useId();
  return (
    <svg viewBox="0 0 24 24" className="ui-stern" aria-hidden="true">
      <clipPath id={id}>
        <rect width={24 * anteil} height="24" />
      </clipPath>
      <path d={PFAD} className="leer" />
      <path d={PFAD} className="voll" clipPath={`url(#${id})`} />
    </svg>
  );
}

// Zahl der Sterne als Text, halbe und Zehntel nur, wenn es sie gibt.
export const sterneText = (wert: number): string => zahlText(wert, Number.isInteger(wert) ? 0 : 1);

// Bewertung als Sternreihe, auch Mittelwerte wie 4,3.
export function Sterne({ wert }: { wert: number }) {
  return (
    <span className="ui-sterne" role="img" aria-label={`${sterneText(wert)} von 5 Sternen`}>
      {STUFEN.map((stufe) => (
        <Stern key={stufe} anteil={Math.max(0, Math.min(1, wert - stufe + 1))} />
      ))}
    </span>
  );
}

// Sterne vergeben. Derselbe Stern noch einmal nimmt die Bewertung zurück.
export function SterneFeld({
  label,
  hinweis,
  wert,
  onChange,
}: {
  label: string;
  hinweis?: ReactNode;
  wert: number | undefined;
  onChange: (wert: number | undefined) => void;
}) {
  return (
    <div className="ui-feld">
      <span>{label}</span>
      <span className="ui-sterne waehlbar" role="group" aria-label={label}>
        {STUFEN.map((stufe) => (
          <button
            key={stufe}
            type="button"
            aria-label={`${stufe} ${stufe === 1 ? "Stern" : "Sterne"}`}
            aria-pressed={wert === stufe}
            onClick={() => onChange(wert === stufe ? undefined : stufe)}
          >
            <Stern anteil={wert != null && stufe <= wert ? 1 : 0} />
          </button>
        ))}
      </span>
      {hinweis && <small>{hinweis}</small>}
    </div>
  );
}
