// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Aufbau aller Kacheln der Übersicht: oben Symbol und Bedienelement, darunter
// Name und Zustand, zuletzt weitere Werte oder Regler. Ist etwas eingeschaltet,
// füllt sich das Symbol mit der Farbe der Kachel.

import { useEffect, type CSSProperties, type ReactNode } from "react";
import { Symbol, type SymbolName } from "../ui/Bausteine";
import { dfarbe, useDesign } from "../ui/design";

// Grundform einer Kachel. `an` füllt das Symbol, `fehlt` zeigt an, dass das Ziel nicht mehr existiert.
export function Kachel({
  symbol,
  zeichen,
  farbe,
  an: aktiv = false,
  name,
  neben,
  rechts,
  children,
  ziel,
  fehlt = false,
  symbolProps,
}: {
  symbol: SymbolName;
  zeichen?: string;
  farbe: string;
  an?: boolean;
  name: string;
  neben?: ReactNode;
  rechts?: ReactNode;
  children?: ReactNode;
  ziel?: { href?: string; extern?: boolean; onClick?: () => void; label: string }; // macht die ganze Kachel antippbar
  fehlt?: boolean;
  symbolProps?: React.HTMLAttributes<HTMLSpanElement>;
}) {
  useDesign();
  const deckel =
    ziel &&
    (ziel.href != null ? (
      <a
        className="kt-deckel"
        href={ziel.href}
        aria-label={ziel.label}
        {...(ziel.extern ? { target: "_blank", rel: "noopener noreferrer" } : {})}
        draggable={false}
      />
    ) : (
      <button type="button" className="kt-deckel" aria-label={ziel.label} onClick={ziel.onClick} />
    ));

  return (
    <div
      className={`kt${aktiv ? " an" : ""}${ziel ? " kt-ziel" : ""}${fehlt ? " fehlt" : ""}`}
      style={{ "--kf": dfarbe(farbe) } as CSSProperties}
    >
      <div className="kt-kopf">
        <span {...symbolProps} className={`kt-symbol${symbolProps?.className ? ` ${symbolProps.className}` : ""}`}>
          {zeichen ? <span aria-hidden="true">{zeichen}</span> : <Symbol name={symbol} />}
        </span>
        {rechts != null && <span className="kt-rechts">{rechts}</span>}
      </div>
      <div className="kt-text">
        <div className="kt-name" title={name}>
          {name}
        </div>
        {neben != null && <div className="kt-neben">{neben}</div>}
      </div>
      {children}
      {deckel}
    </div>
  );
}

// Große Zahl oben rechts, für Kacheln, die nur etwas anzeigen.
export function KachelWert({ wert, einheit }: { wert: ReactNode; einheit?: string }) {
  return (
    <span className="kt-wert">
      {wert}
      {einheit && <small> {einheit}</small>}
    </span>
  );
}

// Kleine Liste aus Bezeichnung und Wert.
export function KachelWerte({ zeilen }: { zeilen: Array<[string, string]> }) {
  return (
    <dl className="kt-werte">
      {zeilen.map(([l, w]) => (
        <div key={l}>
          <dt>{l}</dt>
          <dd>{w}</dd>
        </div>
      ))}
    </dl>
  );
}

// Balken für einen Anteil in Prozent, auf Wunsch mit Marke, etwa für das Ladeziel.
export function KachelBalken({ wert, marke, label }: { wert: number; marke?: number | null; label: string }) {
  const p = Math.max(0, Math.min(100, wert));
  return (
    <div className="kt-balken" role="img" aria-label={label} title={label}>
      <span style={{ width: `${p}%` }} />
      {marke != null && <i style={{ left: `${marke}%` }} />}
    </div>
  );
}

// Runder Knopf in einer Kachel.
export function KachelKnopf({
  symbol,
  label,
  onClick,
  aktiv = false,
}: {
  symbol: SymbolName;
  label: string;
  onClick: () => void;
  aktiv?: boolean;
}) {
  return (
    <button
      type="button"
      className={`kt-knopf${aktiv ? " aktiv" : ""}`}
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <Symbol name={symbol} groesse={18} />
    </button>
  );
}

// Reihe gleich breiter Symbolknöpfe. Mit `aktiv` zeigt sie den gemeldeten Zustand.
export function KachelWahl({
  label,
  knoepfe,
}: {
  label: string;
  knoepfe: Array<{ symbol: SymbolName; label: string; aktiv?: boolean; onClick: () => void }>;
}) {
  return (
    <div className="ui-umschalter breit kt-wahl" role="group" aria-label={label}>
      {knoepfe.map((knopf) => (
        <button
          key={knopf.label}
          type="button"
          aria-pressed={knopf.aktiv}
          aria-label={knopf.label}
          title={knopf.label}
          onClick={knopf.onClick}
        >
          <Symbol name={knopf.symbol} groesse={18} />
        </button>
      ))}
    </div>
  );
}

// Fenster über der Seite, schließt auch mit Escape.
export function Dialog({
  titel,
  onZu,
  fuss,
  children,
}: {
  titel: string;
  onZu: () => void;
  fuss: ReactNode;
  children: ReactNode;
}) {
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (e.key === "Escape") onZu();
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [onZu]);

  return (
    <div className="ui-dialog-grund" onClick={onZu}>
      <div
        className="ui-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={titel}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ui-dialog-kopf">
          <h3>{titel}</h3>
          <button type="button" className="ui-iconbtn" aria-label="Schließen" onClick={onZu}>
            <Symbol name="schliessen" />
          </button>
        </div>
        <div className="ui-dialog-inhalt">{children}</div>
        <div className="ui-dialog-fuss">{fuss}</div>
      </div>
    </div>
  );
}
