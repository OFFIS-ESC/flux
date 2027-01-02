// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.
// Gemeinsame Bausteine der Oberfläche. Neue und umgestellte Seiten setzen sich
// ausschließlich hieraus zusammen; Farben und Maße stehen in ui.css.

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import markeUrl from "../flux-marke.png";
import { DESIGNS, dfarbe, setzeDesign, useDesign } from "./design";
import { GROESSEN, setzeGroesse, useGroesse } from "./groesse";

// ---- Symbole (Strichzeichnungen, erben die Textfarbe) ----------------------
const PFADE = {
  links: "M15 5l-7 7 7 7",
  rechts: "M9 5l7 7-7 7",
  plus: "M5 12h14M12 5v14",
  minus: "M5 12h14",
  laden: "M12 4v11M7 11l5 5 5-5M5 20h14",
  info: "M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M12 11v5M12 7.6v.2",
  haus: "M4 11l8-7 8 7v9H4z",
  blitz: "M13 3L5 14h6l-1 7 8-11h-6z",
  waerme: "M10 13.5V5a2 2 0 1 1 4 0v8.5a4 4 0 1 1-4 0z",
  auto: "M4 16v-4l2-5h12l2 5v4zM4 12h16M7 16v2M17 16v2",
  koffer: "M4 8h16v11H4zM9 8V5h6v3M8 8v11M16 8v11",
  schild: "M12 3l7 3v5c0 5-3 8-7 10c-4-2-7-5-7-10V6zM9 12l2 2 4-4",
  menue: "M4 7h16M4 12h16M4 17h16",
  tropfen: "M12 3.5c3.5 4 5.5 7 5.5 10a5.5 5.5 0 0 1-11 0c0-3 2-6 5.5-10z",
  hoch: "M12 19V6M6 11l6-6 6 6",
  nachlinks: "M19 12H6M11 6l-6 6 6 6",
  nachrechts: "M5 12h13M13 6l6 6-6 6",
  schliessen: "M6 6l12 12M18 6L6 18",
  runter: "M12 5v13M6 13l6 6 6-6",
  stopp: "M7 7h10v10H7z",
  winkel: "M7 10l5 5 5-5",
  // Kacheln der Übersicht
  spielen: "M8 5.5v13l10.5-6.5z",
  pause: "M9 6v12M15 6v12",
  regel:
    "M4 7h9M17 7h3M4 17h3M11 17h9M15 4.8a2.2 2.2 0 1 0 0 4.4a2.2 2.2 0 0 0 0-4.4M9 14.8a2.2 2.2 0 1 0 0 4.4a2.2 2.2 0 0 0 0-4.4",
  stecker: "M9 3v5M15 3v5M6.5 8h11v3.5a5.5 5.5 0 0 1-11 0zM12 17v4",
  lampe: "M9 17.5c0-2.2-3-3.4-3-7.5a6 6 0 0 1 12 0c0 4.1-3 5.3-3 7.5zM10 21h4",
  ordner:
    "M3.5 7a1.5 1.5 0 0 1 1.5-1.5h4.2l2 2.2H19a1.5 1.5 0 0 1 1.5 1.5V17a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 17z",
  schloss: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3M12 14.5v2",
  schlossauf: "M6 11h12v9H6zM8.5 11V7.5a3.5 3.5 0 0 1 6.8-1.2M12 14.5v2",
  tuer: "M6 20.5V4.5l9-1.5v18zM15 5h3v15.5M4 20.5h16M12 12v.6",
  rollladen: "M4 4h16M5.5 4v16.5M18.5 4v16.5M5.5 7.5h13M5.5 11h13M5.5 14.5h13M12 14.5v3",
  flocke: "M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M9.8 4.6L12 6.6l2.2-2M9.8 19.4l2.2-2 2.2 2",
  luefter:
    "M12 10.4a1.6 1.6 0 1 0 0 3.2a1.6 1.6 0 0 0 0-3.2M12 10.4c-3.6-2.4-2.4-6.9 1-6.9c3 0 2.6 4-1 6.9M13.4 12.8c3.9-1.9 7.2 1.4 5.5 4.3c-1.5 2.6-4.8.3-5.5-4.3M10.6 12.8c-.3 4.3-4.8 5.5-6.5 2.6c-1.5-2.6 2.2-4.3 6.5-2.6",
  sauger:
    "M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 0 0 0-17M5 8.500c4.500 2.200 9.500 2.200 14 0M12 12.800a1.900 1.900 0 1 0 0 3.800a1.900 1.900 0 0 0 0-3.800",
  orten:
    "M12 11.900v.2M9 9a4.300 4.300 0 0 0 0 6M15 9a4.300 4.300 0 0 1 0 6M6 6a8.500 8.500 0 0 0 0 12M18 6a8.500 8.500 0 0 1 0 12",
  drucker: "M4 20h16M5.5 20V4h13v16M5.5 8h13M12 8v3.5M10.4 11.5h3.2L12 14zM9 20v-3h6v3",
  zapfsaeule:
    "M5 20.5V5a1.5 1.5 0 0 1 1.5-1.5h6A1.5 1.5 0 0 1 14 5v15.5M3.5 20.5h12M7.5 7h4v3.5h-4zM14 12h1.8a1.5 1.5 0 0 1 1.5 1.5v3a1.6 1.6 0 0 0 3.2 0V9l-3-3",
  szene: "M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9zM18.5 16v4M16.5 18h4",
  luft: "M4 9h10.5a2.5 2.5 0 1 0-2.4-3.2M4 13h14a2.5 2.5 0 1 1-2.4 3.2M4 17h7",
  flamme:
    "M12 3c.6 3.4 5.5 5.4 5.5 10.3a5.5 5.5 0 0 1-11 0c0-2.1 1-3.6 2.2-4.8c.4 1.5 1 2.2 1.9 2.6C10.200 8.200 10.400 5.400 12 3z",
  verweis: "M10 5H5v14h14v-5M14 4h6v6M20 4l-9 9",
  seite: "M6 3.500h8l4 4v13H6zM14 3.500v4h4M9 12h6M9 16h6",
  stift: "M5 19l1-4.200L16.300 4.500l3.200 3.200L9.200 18z",
  einstellen:
    "M12 9a3 3 0 1 0 0 6a3 3 0 0 0 0-6M12 3.500v2.700M12 17.800v2.700M3.500 12h2.700M17.800 12h2.700M6 6l1.900 1.900M16.100 16.100L18 18M18 6l-1.900 1.900M7.900 16.100L6 18",
  haken: "M5 12.500l4.500 4.500L19 7.500",
  fragezeichen: "M9 9a3 3 0 1 1 4.500 2.600c-1 .6-1.500 1.200-1.500 2.400M12 17.600v.2",
} as const;

export type SymbolName = keyof typeof PFADE;

// Strichzeichnung in der Farbe des Textes. Neue Symbole kommen in PFADE.
export function Symbol({ name, groesse = 20 }: { name: SymbolName; groesse?: number }) {
  return (
    <svg
      className="ui-symbol"
      aria-hidden="true"
      width={groesse}
      height={groesse}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={PFADE[name]} />
    </svg>
  );
}

// ---- Seite: Kopf mit Titel, Erklärung auf Abruf, Bedienelemente ------------
export function Seite({
  titel,
  info,
  aktionen,
  children,
}: {
  titel: string;
  info?: ReactNode;
  aktionen?: ReactNode;
  children: ReactNode;
}) {
  const [offen, setOffen] = useState(false);
  const id = useId();
  return (
    <div className="ui-seite">
      <header className="ui-kopf">
        <a className="ui-kopf-marke" href="#/" aria-label="Zur Gesamtansicht">
          <img src={markeUrl} alt="" />
        </a>
        <h2 className="ui-titel">{titel}</h2>
        {info && (
          <button
            type="button"
            className="ui-iconbtn"
            aria-label="Erklärung zu dieser Seite"
            aria-expanded={offen}
            aria-controls={id}
            onClick={() => setOffen(!offen)}
          >
            <Symbol name="info" />
          </button>
        )}
      </header>
      {aktionen && <div className="ui-aktionen">{aktionen}</div>}
      {info && offen && (
        <div className="ui-info" id={id}>
          {info}
        </div>
      )}
      {children}
    </div>
  );
}

// ---- Karte -----------------------------------------------------------------
export function Karte({
  titel,
  zusatz,
  info,
  rechts,
  children,
  className = "",
}: {
  titel?: string;
  zusatz?: ReactNode;
  info?: ReactNode;
  rechts?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const [offen, setOffen] = useState(false);
  return (
    <section className={`ui-karte ${className}`}>
      {(titel || rechts) && (
        <div className="ui-karte-kopf">
          <div className="ui-karte-titelzeile">
            {titel && <h3 className="ui-karte-titel">{titel}</h3>}
            {info && (
              <button
                type="button"
                className="ui-iconbtn ui-iconbtn-klein"
                aria-label={`Erklärung zu ${titel ?? "diesem Bereich"}`}
                aria-expanded={offen}
                onClick={() => setOffen(!offen)}
              >
                <Symbol name="info" groesse={18} />
              </button>
            )}
            {zusatz && <span className="ui-neben">{zusatz}</span>}
          </div>
          {rechts && <div className="ui-karte-rechts">{rechts}</div>}
        </div>
      )}
      {info && offen && <div className="ui-info">{info}</div>}
      {children}
    </section>
  );
}

// ---- Kennzahlen ------------------------------------------------------------
export function Kennzahlen({ children }: { children: ReactNode }) {
  return <div className="ui-kennzahlen">{children}</div>;
}

// Große Zahl mit Bezeichnung.
export function Kennzahl({
  label,
  wert,
  einheit,
  neben,
}: {
  label: string;
  wert: string;
  einheit?: string;
  neben?: ReactNode;
}) {
  return (
    <div className="ui-kennzahl">
      <div className="ui-kennzahl-label">{label}</div>
      <div className="ui-kennzahl-wert">
        {wert}
        {einheit && <span className="ui-kennzahl-einheit"> {einheit}</span>}
      </div>
      {neben && <div className="ui-kennzahl-neben">{neben}</div>}
    </div>
  );
}

// ---- Umschalter (genau eine Möglichkeit aktiv) -----------------------------
export function Umschalter<T extends string | number>({
  optionen,
  wert,
  onChange,
  label,
  breit = false,
  disabled = false,
}: {
  optionen: Array<{ v: T; l: string }>;
  wert: T | undefined;
  onChange: (v: T) => void;
  label: string;
  breit?: boolean;
  disabled?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Bei vielen Möglichkeiten scrollt die Leiste am Handy: aktive in Sicht holen,
  // ohne dabei die Seite selbst zu verschieben.
  useEffect(() => {
    const el = ref.current;
    const akt = el?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (el && akt && el.scrollWidth > el.clientWidth) {
      el.scrollLeft = akt.offsetLeft - (el.clientWidth - akt.offsetWidth) / 2;
    }
  }, [wert]);

  return (
    <div ref={ref} className={`ui-umschalter${breit ? " breit" : ""}`} role="group" aria-label={label}>
      {optionen.map((option) => (
        <button
          key={String(option.v)}
          type="button"
          aria-pressed={option.v === wert}
          disabled={disabled}
          onClick={() => onChange(option.v)}
        >
          {option.l}
        </button>
      ))}
    </div>
  );
}

// ---- Blättern: [‹] Beschriftung [›], Antippen der Mitte öffnet die Auswahl --
export function Blaettern({
  text,
  vor,
  zurueck,
  vorText = "Weiter",
  zurueckText = "Zurück",
  eingabe,
  breit = false,
  disabled = false,
}: {
  text: string;
  vor?: () => void;
  zurueck?: () => void;
  vorText?: string;
  zurueckText?: string;
  eingabe?: {
    type: "date" | "month";
    value: string;
    min?: string;
    max?: string;
    onChange: (v: string) => void;
    label: string;
  };
  breit?: boolean;
  disabled?: boolean;
}) {
  return (
    <span className={`ui-blaettern${breit ? " breit" : ""}`}>
      <button
        type="button"
        className="ui-btn ui-btn-quad"
        onClick={zurueck}
        disabled={disabled || !zurueck}
        aria-label={zurueckText}
        title={zurueckText}
      >
        <Symbol name="links" />
      </button>
      <span className={`ui-blaettern-mitte${eingabe ? " waehlbar" : ""}${disabled ? " aus" : ""}`}>
        <span aria-hidden={eingabe ? true : undefined}>{text}</span>
        {eingabe && (
          <input
            type={eingabe.type}
            value={eingabe.value}
            min={eingabe.min}
            max={eingabe.max}
            disabled={disabled}
            aria-label={eingabe.label}
            onChange={(e) => e.target.value && eingabe.onChange(e.target.value)}
            onClick={(e) => {
              try {
                (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.();
              } catch {
                /* Browser öffnet selbst */
              }
            }}
          />
        )}
      </span>
      <button
        type="button"
        className="ui-btn ui-btn-quad"
        onClick={vor}
        disabled={disabled || !vor}
        aria-label={vorText}
        title={vorText}
      >
        <Symbol name="rechts" />
      </button>
    </span>
  );
}

// ---- Wert in Schritten verstellen ------------------------------------------
// Gesendet wird erst, wenn kurz nicht mehr getippt wurde – sonst ginge bei
// jedem einzelnen Schritt ein Befehl an das Gerät.
export function Schrittwahl({
  label,
  neben,
  wert,
  einheit,
  min,
  max,
  schritt = 1,
  onSenden,
}: {
  label: string;
  neben?: (v: number) => string;
  wert: number;
  einheit: string;
  min: number;
  max: number;
  schritt?: number;
  onSenden: (v: number) => void;
}) {
  const [lokal, setLokal] = useState<number | null>(null);
  const offen = useRef<{ t: ReturnType<typeof setTimeout>; v: number } | null>(null);
  const senden = useRef(onSenden);
  senden.current = onSenden;
  // Bestätigt das Gerät den Wert (oder meldet es später einen anderen), gilt
  // wieder der gemeldete Wert statt der eigenen Eingabe.
  useEffect(() => {
    if (!offen.current) setLokal(null);
  }, [wert]);

  // Seite verlassen, bevor gesendet wurde: Eingabe nicht verlieren.
  useEffect(
    () => () => {
      if (offen.current) {
        clearTimeout(offen.current.t);
        senden.current(offen.current.v);
        offen.current = null;
      }
    },
    [],
  );

  const aktuell = lokal ?? wert;
  const setze = (neuerWert: number) => {
    const neu = Math.max(min, Math.min(max, neuerWert));
    if (neu === aktuell) return;
    setLokal(neu);
    if (offen.current) clearTimeout(offen.current.t);
    const wecker = setTimeout(() => {
      offen.current = null;
      senden.current(neu);
      // Bleibt eine Bestätigung aus, nach einer Weile den echten Stand zeigen.
      setTimeout(() => {
        if (!offen.current) setLokal(null);
      }, 12000);
    }, 800);

    offen.current = { t: wecker, v: neu };
  };

  return (
    <div className="ui-schritt">
      <div className="ui-schritt-text">
        <div>{label}</div>
        {neben && <div className="ui-neben">{neben(aktuell)}</div>}
      </div>
      <button
        type="button"
        className="ui-btn ui-btn-quad"
        aria-label={`${label} verringern`}
        disabled={aktuell <= min}
        onClick={() => setze(aktuell - schritt)}
      >
        <Symbol name="minus" />
      </button>
      <output className="ui-schritt-wert" aria-live="polite">
        {aktuell} {einheit}
      </output>
      <button
        type="button"
        className="ui-btn ui-btn-quad"
        aria-label={`${label} erhöhen`}
        disabled={aktuell >= max}
        onClick={() => setze(aktuell + schritt)}
      >
        <Symbol name="plus" />
      </button>
    </div>
  );
}

// ---- Zahl einstellen, ohne sie sofort zu senden (Eingabe für einen Befehl) --
export function Zahlwahl({
  label,
  neben,
  wert,
  einheit,
  min,
  max,
  schritt = 1,
  onChange,
  disabled = false,
  children,
  danach,
}: {
  label: string;
  neben?: ReactNode;
  wert: number;
  einheit: string;
  min: number;
  max: number;
  schritt?: number;
  onChange: (v: number) => void;
  disabled?: boolean;
  children?: ReactNode;
  danach?: ReactNode; // Knopf vor bzw. hinter dem Zahlenfeld
}) {
  const [text, setText] = useState<string | null>(null);
  // Auf die Schrittweite runden, damit aus 0,1 + 0,2 keine lange Kommazahl wird.
  const grenze = (n: number) => +Math.max(min, Math.min(max, Math.round(n / schritt) * schritt)).toFixed(4);
  const fertig = () => {
    const n = Number((text ?? "").replace(",", "."));
    if (text != null && text.trim() !== "" && Number.isFinite(n)) onChange(grenze(n));
    setText(null);
  };

  return (
    <div className="ui-schritt">
      <div className="ui-schritt-text">
        <div>{label}</div>
        {neben && <div className="ui-neben">{neben}</div>}
      </div>
      {children}
      <button
        type="button"
        className="ui-btn ui-btn-quad"
        aria-label={`${label} verringern`}
        disabled={disabled || wert <= min}
        onClick={() => onChange(grenze(wert - schritt))}
      >
        <Symbol name="minus" />
      </button>
      <span className="ui-zahl">
        <input
          type="number"
          inputMode={schritt < 1 ? "decimal" : "numeric"}
          aria-label={einheit ? `${label} in ${einheit}` : label}
          min={min}
          max={max}
          step={schritt}
          value={text ?? wert}
          disabled={disabled}
          onChange={(e) => setText(e.target.value)}
          onBlur={fertig}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
        />
        {einheit && <span>{einheit}</span>}
      </span>
      <button
        type="button"
        className="ui-btn ui-btn-quad"
        aria-label={`${label} erhöhen`}
        disabled={disabled || wert >= max}
        onClick={() => onChange(grenze(wert + schritt))}
      >
        <Symbol name="plus" />
      </button>
      {danach}
    </div>
  );
}

// ---- Einstellung mit wenigen Möglichkeiten: Bezeichnung und Umschalter ------
export function Wahlzeile<T extends string | number>({
  label,
  neben,
  ...ueberschreibung
}: {
  label: string;
  neben?: ReactNode;
  optionen: Array<{ v: T; l: string }>;
  wert: T | undefined;
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="ui-wahlzeile">
      <div className="ui-schritt-text">
        <div>{label}</div>
        {neben && <div className="ui-neben">{neben}</div>}
      </div>
      {ueberschreibung.optionen.length <= 5 ? (
        <Umschalter label={label} {...ueberschreibung} />
      ) : (
        <select
          className="ui-auswahl"
          aria-label={label}
          disabled={ueberschreibung.disabled}
          value={ueberschreibung.wert == null ? "" : String(ueberschreibung.wert)}
          onChange={(e) => {
            const o = ueberschreibung.optionen.find((x) => String(x.v) === e.target.value);
            if (o) ueberschreibung.onChange(o.v);
          }}
        >
          {ueberschreibung.wert == null && <option value="">unbekannt</option>}
          {ueberschreibung.optionen.map((o) => (
            <option key={String(o.v)} value={String(o.v)}>
              {o.l}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

// ---- Hinweis im Seitenfluss und kurze Rückmeldung am unteren Rand ----------
export function Hinweisbox({ art = "hinweis", children }: { art?: "hinweis" | "fehler"; children: ReactNode }) {
  return (
    <div className={`ui-hinweis ${art}`} role={art === "fehler" ? "alert" : undefined}>
      {children}
    </div>
  );
}

export interface Rueckmeldung {
  ok: boolean;
  text: string;
}

// Rückmeldung am unteren Rand. Erfolge verschwinden von selbst, Fehler bleiben.
export function Meldung({ meldung, onZu }: { meldung: Rueckmeldung | null; onZu: () => void }) {
  const schliessen = useRef(onZu);
  schliessen.current = onZu;
  // Erfolge verschwinden von selbst, Fehler bleiben bis zum Schließen stehen.
  useEffect(() => {
    if (!meldung?.ok) return;
    const t = setTimeout(() => schliessen.current(), 7000);
    return () => clearTimeout(t);
  }, [meldung]);

  return (
    <div className="ui-meldung-platz" role="status" aria-live="polite">
      {meldung && (
        <div className={`ui-meldung${meldung.ok ? "" : " fehler"}`}>
          <span>{meldung.text}</span>
          <button type="button" className="ui-iconbtn ui-iconbtn-klein" aria-label="Schließen" onClick={onZu}>
            <Symbol name="schliessen" groesse={16} />
          </button>
        </div>
      )}
    </div>
  );
}

// ---- Schalter Ein/Aus (zeigt den gemeldeten Zustand) -----------------------
export function Schalter({
  aktiv,
  label,
  onChange,
  disabled = false,
}: {
  aktiv: boolean | null;
  label: string;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={aktiv === true}
      aria-label={label}
      title={aktiv == null ? "Zustand unbekannt" : aktiv ? "Ein" : "Aus"}
      disabled={disabled}
      className={`ui-schalter${aktiv ? " an" : aktiv == null ? " unklar" : ""}`}
      onClick={() => onChange(aktiv !== true)}
    >
      <span />
    </button>
  );
}

// ---- Schieberegler: gesendet wird erst beim Loslassen ----------------------
export function Regler({
  label,
  wert,
  min = 0,
  max = 100,
  einheit = "%",
  onSenden,
}: {
  label: string;
  wert: number;
  min?: number;
  max?: number;
  einheit?: string;
  onSenden: (v: number) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [lokal, setLokal] = useState<number | null>(null);
  const senden = useRef(onSenden);
  senden.current = onSenden;
  useEffect(() => setLokal(null), [wert]);
  // Das native Ereignis „change" kommt einmal am Ende der Eingabe, bei Finger, Maus und Tastatur.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const f = () => senden.current(Number(el.value));
    el.addEventListener("change", f);
    return () => el.removeEventListener("change", f);
  }, []);

  const aktuell = lokal ?? wert;
  return (
    <label className="ui-regler">
      <span>{label}</span>
      <input
        ref={ref}
        type="range"
        min={min}
        max={max}
        value={aktuell}
        onChange={(e) => setLokal(Number(e.target.value))}
      />
      <output>
        {aktuell} {einheit}
      </output>
    </label>
  );
}

// ---- Zeile zum Aufklappen, rechts optional ein Bedienelement ---------------
export function Klappzeile({
  punkt,
  icon,
  name,
  neben,
  wert,
  rechts,
  ruht,
  auf = false,
  children,
}: {
  auf?: boolean | "hin"; // beim ersten Anzeigen aufgeklappt; "hin" rollt zusätzlich dorthin (neue Einträge)
  punkt?: string;
  icon?: ReactNode;
  name: ReactNode;
  neben?: ReactNode;
  wert?: ReactNode;
  rechts?: ReactNode;
  ruht?: boolean;
  children?: ReactNode;
}) {
  const [offen, setOffen] = useState(!!auf);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (auf === "hin") ref.current?.scrollIntoView({ block: "center" });
    // oxlint-disable-next-line react/exhaustive-deps -- nur beim ersten Anzeigen
  }, []);

  const inhalt = (
    <>
      {punkt && <span className="ui-ampel" style={{ background: punkt }} />}
      {icon != null && (
        <span className="ui-zeile-icon" aria-hidden="true">
          {icon}
        </span>
      )}
      <span className="ui-zeile-name">
        {name}
        {neben && <span className="ui-neben ui-zeile-neben">{neben}</span>}
      </span>
      {wert != null && <span className="ui-zeile-wert">{wert}</span>}
    </>
  );

  return (
    <div className="ui-klappzeile" ref={ref}>
      <div className="ui-klappzeile-kopf">
        {children ? (
          <button
            type="button"
            className={`ui-zeile${ruht ? " ruht" : ""}`}
            aria-expanded={offen}
            onClick={() => setOffen(!offen)}
          >
            {inhalt}
            <span className={`ui-winkel${offen ? " auf" : ""}`}>
              <Symbol name="winkel" groesse={16} />
            </span>
          </button>
        ) : (
          <div className={`ui-zeile${ruht ? " ruht" : ""}`}>{inhalt}</div>
        )}
        {rechts}
      </div>
      {offen && children && <div className="ui-detail">{children}</div>}
    </div>
  );
}

// ---- Legende (antippbar) ---------------------------------------------------
export interface LegendenEintrag {
  id: string;
  label: string;
  farbe: string;
  linie?: string;
  wert?: string;
}

// Legende eines Diagramms. Mit `onToggle` lassen sich Reihen ausblenden.
export function Legende({
  eintraege,
  aus,
  onToggle,
}: {
  eintraege: LegendenEintrag[];
  aus?: Set<string>;
  onToggle?: (id: string) => void;
}) {
  return (
    <div className="ui-legende">
      {eintraege.map((legendenEintrag) => {
        const weg = aus?.has(legendenEintrag.id) ?? false;
        const punkt = (
          <span
            className={`ui-punkt${legendenEintrag.linie != null ? " linie" : ""}`}
            style={
              legendenEintrag.linie != null
                ? {
                    borderTopColor: dfarbe(legendenEintrag.farbe),
                    borderTopStyle: legendenEintrag.linie ? "dashed" : "solid",
                  }
                : { background: dfarbe(legendenEintrag.farbe) }
            }
            data-farbe={legendenEintrag.farbe}
          />
        );

        const inhalt = (
          <>
            {punkt}
            <span className="ui-legende-text">{legendenEintrag.label}</span>
            {legendenEintrag.wert && <span className="ui-legende-wert">{legendenEintrag.wert}</span>}
          </>
        );

        return onToggle ? (
          <button
            key={legendenEintrag.id}
            type="button"
            className={`ui-legende-item${weg ? " aus" : ""}`}
            aria-pressed={!weg}
            title={weg ? "Einblenden" : "Ausblenden"}
            onClick={() => onToggle(legendenEintrag.id)}
          >
            {inhalt}
          </button>
        ) : (
          <span key={legendenEintrag.id} className="ui-legende-item">
            {inhalt}
          </span>
        );
      })}
    </div>
  );
}

// Welche Reihen sind ausgeblendet? Gehört zur Legende.
export function useAusblenden(start: string[] = []): [Set<string>, (id: string) => void] {
  const [aus, setAus] = useState<Set<string>>(() => new Set(start));
  return [
    aus,
    (id) =>
      setAus((p) => {
        const n = new Set(p);
        if (n.has(id)) {
          n.delete(id);
        } else {
          n.add(id);
        }

        return n;
      }),
  ];
}

// Farbpunkt vor einem Namen.
export function Punkt({ farbe }: { farbe: string }) {
  useDesign();
  return <span className="ui-punkt" style={{ background: dfarbe(farbe) }} />;
}

// ---- Liste „Bezeichnung – Wert" --------------------------------------------
export function Werteliste({
  zeilen,
  zweispaltig = false,
}: {
  zweispaltig?: boolean;
  zeilen: Array<[ReactNode, ReactNode] | null | false | undefined>;
}) {
  return (
    <dl className={`ui-werte${zweispaltig ? " zwei" : ""}`}>
      {zeilen
        .filter((z): z is [ReactNode, ReactNode] => !!z)
        .map(([a, b], i) => (
          <div key={i}>
            <dt>{a}</dt>
            <dd>{b}</dd>
          </div>
        ))}
    </dl>
  );
}

// ---- Rechnungsposten mit optionaler Aufschlüsselung ------------------------
export function Posten({
  label,
  neben,
  wert,
  farbe,
  stark,
  unter = [],
  children,
}: {
  label: string;
  neben?: string;
  wert: string;
  farbe?: "gut" | "schlecht";
  stark?: boolean;
  unter?: Array<{ label: string; wert: string; farbe?: "gut" | "schlecht" }>;
  children?: ReactNode;
}) {
  return (
    <div className={`ui-posten${stark ? " stark" : ""}`}>
      <div>
        <span>{label}</span>
        <span className={farbe ? `ui-${farbe}` : undefined}>{wert}</span>
      </div>
      {neben && <div className="ui-neben">{neben}</div>}
      {unter.map((u, i) => (
        <div key={i} className="ui-unterposten">
          <span>{u.label}</span>
          <span className={u.farbe ? `ui-${u.farbe}` : undefined}>{u.wert}</span>
        </div>
      ))}
      {children}
    </div>
  );
}

// ---- Verweise auf Geräte-Weboberflächen ------------------------------------
interface Weblink {
  url: string;
  label: string;
  geraet: string;
}

// Verweise auf die Weboberflächen der Geräte mit diesen Rollen.
export function Weblinks({
  roles,
  titel = "Weboberflächen",
  weitere = [],
}: {
  roles: string;
  titel?: string;
  weitere?: Weblink[];
}) {
  const [vorlagen, setVorlagen] = useState<
    Array<{ id: string; label: string; links: Array<{ url: string; label: string }> }>
  >([]);
  useEffect(() => {
    fetch(`api/source-links?roles=${encodeURIComponent(roles)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setVorlagen(d?.sources ?? []))
      .catch(() => setVorlagen([]));
  }, [roles]);

  const gesehen = new Set<string>();
  const links = [...vorlagen.flatMap((s) => s.links.map((l) => ({ ...l, geraet: s.label }))), ...weitere].filter(
    (l) => !gesehen.has(l.url) && !!gesehen.add(l.url),
  );
  if (links.length === 0) return null;
  return (
    <details className="ui-karte ui-klapp">
      <summary>{titel}</summary>
      <div className="ui-weblinks">
        {links.map((l, i) => (
          <a key={i} href={l.url} target="_blank" rel="noreferrer">
            {l.label.includes(l.geraet) ? l.label : `${l.geraet}: ${l.label}`}
          </a>
        ))}
      </div>
    </details>
  );
}

// ---- Helle oder dunkle Ansicht ---------------------------------------------
export function DesignWahl() {
  const { design } = useDesign();
  return <Umschalter label="Helle oder dunkle Ansicht" optionen={DESIGNS} wert={design} onChange={setzeDesign} breit />;
}

// ---- Auswahl der Anzeigegröße ----------------------------------------------
export function GroessenWahl() {
  const g = useGroesse();
  return <Umschalter label="Größe der Bedienelemente" optionen={GROESSEN} wert={g} onChange={setzeGroesse} breit />;
}
