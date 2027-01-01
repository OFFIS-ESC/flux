// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.
// Eingabefelder mit Beschriftung darüber, für alle Formulare. Sie ordnen sich in
// <Formular> selbst in Spalten an und brechen am Handy um.

import { useState, type ReactNode } from "react";
import { dfarbe } from "./design";

// Ordnet Felder in Spalten, am Handy untereinander.
export function Formular({ children, eng = false }: { children: ReactNode; eng?: boolean }) {
  return <div className={`ui-formular${eng ? " eng" : ""}`}>{children}</div>;
}

// Beschriftung, Eingabe und Hinweis. Für eigene Eingaben, sonst die fertigen Felder darunter.
export function Feld({
  label,
  breit,
  hinweis,
  children,
}: {
  label: string;
  breit?: boolean;
  hinweis?: ReactNode;
  children: ReactNode;
}) {
  return (
    <label className={`ui-feld${breit ? " breit" : ""}`}>
      <span>{label}</span>
      {children}
      {hinweis && <small>{hinweis}</small>}
    </label>
  );
}

interface Basis {
  label: string;
  breit?: boolean;
  hinweis?: ReactNode;
  disabled?: boolean;
}

// Einzeiliger Text, `verdeckt` für Passwörter.
export function TextFeld({
  wert,
  onChange,
  platzhalter,
  verdeckt,
  ...feldangaben
}: Basis & { wert: string; onChange: (v: string) => void; platzhalter?: string; verdeckt?: boolean }) {
  return (
    <Feld {...feldangaben}>
      <input
        type="text"
        className={`ui-eingabe${verdeckt ? " ui-verdeckt" : ""}`}
        autoComplete="off"
        value={wert}
        placeholder={platzhalter}
        disabled={feldangaben.disabled}
        onChange={(e) => onChange(e.target.value)}
      />
    </Feld>
  );
}

// Leeres Feld = "". Komma und Punkt sind erlaubt; ungültige Eingaben ändern nichts.
export function ZahlFeld({
  wert,
  onChange,
  einheit,
  min,
  max,
  platzhalter,
  ...feldangaben
}: Basis & {
  wert: number | "" | null | undefined;
  onChange: (v: number | "") => void;
  einheit?: string;
  min?: number;
  max?: number;
  platzhalter?: string;
}) {
  const [text, setText] = useState<string | null>(null);
  const ok = (n: number) => Number.isFinite(n) && (min == null || n >= min) && (max == null || n <= max);
  const zahl = (t: string) => Number(t.replace(",", "."));
  const falsch = text != null && text.trim() !== "" && !ok(zahl(text));
  return (
    <Feld {...feldangaben}>
      <span className="ui-feld-zahl">
        <input
          type="text"
          inputMode={min != null && min >= 0 ? "decimal" : "text"}
          className="ui-eingabe"
          autoComplete="off"
          aria-invalid={falsch || undefined}
          disabled={feldangaben.disabled}
          placeholder={platzhalter}
          value={text ?? (wert === "" || wert == null ? "" : String(wert).replace(".", ","))}
          onBlur={() => setText(null)}
          onChange={(e) => {
            const t = e.target.value;
            setText(t);
            if (t.trim() === "") {
              onChange("");
            } else if (ok(zahl(t))) {
              onChange(zahl(t));
            }
          }}
        />
        {einheit && <i>{einheit}</i>}
      </span>
    </Feld>
  );
}

// Datum oder Uhrzeit.
export function DatumFeld({
  wert,
  onChange,
  art = "date",
  ...feldangaben
}: Basis & { wert: string | undefined; onChange: (v: string) => void; art?: "date" | "time" }) {
  return (
    <Feld {...feldangaben}>
      <input
        type={art}
        className="ui-eingabe"
        value={wert ?? ""}
        disabled={feldangaben.disabled}
        onChange={(e) => onChange(e.target.value)}
      />
    </Feld>
  );
}

// Auswahl aus einer Liste von Wert und Beschriftung.
export function WahlFeld<T extends string | number>({
  wert,
  onChange,
  optionen,
  ...feldangaben
}: Basis & { wert: T; onChange: (v: T) => void; optionen: Array<[T, string]> }) {
  return (
    <Feld {...feldangaben}>
      <select
        className="ui-eingabe"
        value={String(wert)}
        disabled={feldangaben.disabled}
        onChange={(e) => {
          const o = optionen.find(([v]) => String(v) === e.target.value);
          if (o) onChange(o[0]);
        }}
      >
        {optionen.map(([v, l]) => (
          <option key={String(v)} value={String(v)}>
            {l}
          </option>
        ))}
      </select>
    </Feld>
  );
}

// Kästchen zum Ankreuzen.
export function Haken({
  aktiv,
  onChange,
  label,
  disabled,
}: {
  aktiv: boolean;
  onChange: (v: boolean) => void;
  label: ReactNode;
  disabled?: boolean;
}) {
  return (
    <label className="ui-haken">
      <input type="checkbox" checked={aktiv} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

// Mehrfachauswahl als Knopfreihe (Wochentage, Anbieter …).
export function Mehrfach<T extends string | number>({
  label,
  optionen,
  istGewaehlt,
  onToggle,
}: {
  label: string;
  optionen: Array<{ v: T; l: string; farbe?: string }>;
  istGewaehlt: (v: T) => boolean;
  onToggle: (v: T) => void;
}) {
  return (
    <div className="ui-mehrfach" role="group" aria-label={label}>
      {optionen.map((o) => (
        <button key={String(o.v)} type="button" aria-pressed={istGewaehlt(o.v)} onClick={() => onToggle(o.v)}>
          {o.farbe && <span className="ui-punkt" style={{ background: dfarbe(o.farbe) }} />}
          {o.l}
        </button>
      ))}
    </div>
  );
}

// Passwort, Token oder Schlüssel: verdeckt, auf Wunsch lesbar.
export function GeheimFeld({
  wert,
  onChange,
  platzhalter,
  ...feldangaben
}: Basis & { wert: string; onChange: (v: string) => void; platzhalter?: string }) {
  const [zeigen, setZeigen] = useState(false);
  return (
    <div className={`ui-feld${feldangaben.breit ? " breit" : ""}`}>
      <span>{feldangaben.label}</span>
      <span className="ui-geheim">
        <input
          type="text"
          className={`ui-eingabe${zeigen ? "" : " ui-verdeckt"}`}
          aria-label={feldangaben.label}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          value={wert}
          placeholder={platzhalter}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          className="ui-btn"
          aria-pressed={zeigen}
          aria-label={`${feldangaben.label} ${zeigen ? "verbergen" : "zeigen"}`}
          onClick={() => setZeigen(!zeigen)}
        >
          {zeigen ? "Verbergen" : "Zeigen"}
        </button>
      </span>
      {feldangaben.hinweis && <small>{feldangaben.hinweis}</small>}
    </div>
  );
}

// Mehrzeiliger Text.
export function LangFeld({
  wert,
  onChange,
  platzhalter,
  zeilen = 3,
  ...feldangaben
}: Basis & { wert: string; onChange: (v: string) => void; platzhalter?: string; zeilen?: number }) {
  return (
    <Feld {...feldangaben} breit={feldangaben.breit ?? true}>
      <textarea
        className="ui-eingabe ui-lang"
        rows={zeilen}
        spellCheck={false}
        autoCapitalize="off"
        value={wert}
        placeholder={platzhalter}
        onChange={(e) => onChange(e.target.value)}
      />
    </Feld>
  );
}

// Datei auswählen. Dieselbe Datei lässt sich nach einer Änderung erneut wählen.
export function DateiWahl({
  label,
  art,
  onDatei,
  disabled,
}: {
  label: string;
  art: string;
  onDatei: (f: File) => void;
  disabled?: boolean;
}) {
  return (
    <label className={`ui-btn ui-datei${disabled ? " aus" : ""}`}>
      {label}
      <input
        type="file"
        accept={art}
        disabled={disabled}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onDatei(f);
        }}
      />
    </label>
  );
}

// Inhalt als Datei im Browser speichern.
export function speichereDatei(inhalt: Blob, name: string) {
  const url = URL.createObjectURL(inhalt);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
