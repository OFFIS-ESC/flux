// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import markeUrl from "../flux-marke.png";
import { DESIGNS, dfarbe, setzeDesign, useDesign } from "./design";
import { GROESSEN, setzeGroesse, useGroesse } from "./groesse";

// Gemeinsame Bausteine der Oberfläche. Neue und umgestellte Seiten setzen sich
// ausschließlich hieraus zusammen; Farben und Maße stehen in ui.css.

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
  schild: "M12 3l7 3v5c0 5-3 8-7 10c-4-2-7-5-7-10V6zM9 12l2 2 4-4",
  menue: "M4 7h16M4 12h16M4 17h16",
  tropfen: "M12 3.5c3.5 4 5.5 7 5.5 10a5.5 5.5 0 0 1-11 0c0-3 2-6 5.5-10z",
  hoch: "M12 19V6M6 11l6-6 6 6",
  schliessen: "M6 6l12 12M18 6L6 18",
  runter: "M12 5v13M6 13l6 6 6-6",
  stopp: "M7 7h10v10H7z",
  winkel: "M7 10l5 5 5-5",
} as const;
export type SymbolName = keyof typeof PFADE;
export function Symbol({ name, groesse = 20 }: { name: SymbolName; groesse?: number }) {
  return (
    <svg className="ui-symbol" aria-hidden="true" width={groesse} height={groesse} viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d={PFADE[name]} />
    </svg>
  );
}

// ---- Seite: Kopf mit Titel, Erklärung auf Abruf, Bedienelemente ------------
export function Seite({ titel, info, aktionen, children }: {
  titel: string; info?: ReactNode; aktionen?: ReactNode; children: ReactNode;
}) {
  const [offen, setOffen] = useState(false);
  const id = useId();
  return (
    <div className="ui-seite">
      <header className="ui-kopf">
        <a className="ui-kopf-marke" href="#/" aria-label="Zur Gesamtansicht"><img src={markeUrl} alt="" /></a>
        <h2 className="ui-titel">{titel}</h2>
        {info && (
          <button type="button" className="ui-iconbtn" aria-label="Erklärung zu dieser Seite" aria-expanded={offen} aria-controls={id} onClick={() => setOffen(!offen)}>
            <Symbol name="info" />
          </button>
        )}
      </header>
      {aktionen && <div className="ui-aktionen">{aktionen}</div>}
      {info && offen && <div className="ui-info" id={id}>{info}</div>}
      {children}
    </div>
  );
}

// ---- Karte -----------------------------------------------------------------
export function Karte({ titel, zusatz, info, rechts, children, className = "" }: {
  titel?: string; zusatz?: ReactNode; info?: ReactNode; rechts?: ReactNode; children: ReactNode; className?: string;
}) {
  const [offen, setOffen] = useState(false);
  return (
    <section className={`ui-karte ${className}`}>
      {(titel || rechts) && (
        <div className="ui-karte-kopf">
          <div className="ui-karte-titelzeile">
            {titel && <h3 className="ui-karte-titel">{titel}</h3>}
            {info && (
              <button type="button" className="ui-iconbtn ui-iconbtn-klein" aria-label={`Erklärung zu ${titel ?? "diesem Bereich"}`} aria-expanded={offen} onClick={() => setOffen(!offen)}>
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
export function Kennzahl({ label, wert, einheit, neben }: { label: string; wert: string; einheit?: string; neben?: ReactNode }) {
  return (
    <div className="ui-kennzahl">
      <div className="ui-kennzahl-label">{label}</div>
      <div className="ui-kennzahl-wert">{wert}{einheit && <span className="ui-kennzahl-einheit"> {einheit}</span>}</div>
      {neben && <div className="ui-kennzahl-neben">{neben}</div>}
    </div>
  );
}

// ---- Umschalter (genau eine Möglichkeit aktiv) -----------------------------
export function Umschalter<T extends string | number>({ optionen, wert, onChange, label, breit = false, disabled = false }: {
  optionen: Array<{ v: T; l: string }>; wert: T | undefined; onChange: (v: T) => void; label: string; breit?: boolean; disabled?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Bei vielen Möglichkeiten scrollt die Leiste am Handy: aktive in Sicht holen,
  // ohne dabei die Seite selbst zu verschieben.
  useEffect(() => {
    const el = ref.current, akt = el?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (el && akt && el.scrollWidth > el.clientWidth) el.scrollLeft = akt.offsetLeft - (el.clientWidth - akt.offsetWidth) / 2;
  }, [wert]);
  return (
    <div ref={ref} className={`ui-umschalter${breit ? " breit" : ""}`} role="group" aria-label={label}>
      {optionen.map((o) => (
        <button key={String(o.v)} type="button" aria-pressed={o.v === wert} disabled={disabled} onClick={() => onChange(o.v)}>{o.l}</button>
      ))}
    </div>
  );
}

// ---- Blättern: [‹] Beschriftung [›], Antippen der Mitte öffnet die Auswahl --
export function Blaettern({ text, vor, zurueck, vorText = "Weiter", zurueckText = "Zurück", eingabe, breit = false, disabled = false }: {
  text: string; vor?: () => void; zurueck?: () => void; vorText?: string; zurueckText?: string;
  eingabe?: { type: "date" | "month"; value: string; min?: string; max?: string; onChange: (v: string) => void; label: string };
  breit?: boolean; disabled?: boolean;
}) {
  return (
    <span className={`ui-blaettern${breit ? " breit" : ""}`}>
      <button type="button" className="ui-btn ui-btn-quad" onClick={zurueck} disabled={disabled || !zurueck} aria-label={zurueckText} title={zurueckText}><Symbol name="links" /></button>
      <span className={`ui-blaettern-mitte${eingabe ? " waehlbar" : ""}${disabled ? " aus" : ""}`}>
        <span aria-hidden={eingabe ? true : undefined}>{text}</span>
        {eingabe && (
          <input
            type={eingabe.type} value={eingabe.value} min={eingabe.min} max={eingabe.max} disabled={disabled}
            aria-label={eingabe.label}
            onChange={(e) => e.target.value && eingabe.onChange(e.target.value)}
            onClick={(e) => { try { (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.(); } catch { /* Browser öffnet selbst */ } }}
          />
        )}
      </span>
      <button type="button" className="ui-btn ui-btn-quad" onClick={vor} disabled={disabled || !vor} aria-label={vorText} title={vorText}><Symbol name="rechts" /></button>
    </span>
  );
}

// ---- Wert in Schritten verstellen ------------------------------------------
// Gesendet wird erst, wenn kurz nicht mehr getippt wurde – sonst ginge bei
// jedem einzelnen Schritt ein Befehl an das Gerät.
export function Schrittwahl({ label, neben, wert, einheit, min, max, schritt = 1, onSenden }: {
  label: string; neben?: (v: number) => string; wert: number; einheit: string; min: number; max: number; schritt?: number;
  onSenden: (v: number) => void;
}) {
  const [lokal, setLokal] = useState<number | null>(null);
  const offen = useRef<{ t: ReturnType<typeof setTimeout>; v: number } | null>(null);
  const senden = useRef(onSenden);
  senden.current = onSenden;
  // Bestätigt das Gerät den Wert (oder meldet es später einen anderen), gilt
  // wieder der gemeldete Wert statt der eigenen Eingabe.
  useEffect(() => { if (!offen.current) setLokal(null); }, [wert]);
  // Seite verlassen, bevor gesendet wurde: Eingabe nicht verlieren.
  useEffect(() => () => {
    if (offen.current) { clearTimeout(offen.current.t); senden.current(offen.current.v); offen.current = null; }
  }, []);
  const v = lokal ?? wert;
  const setze = (n: number) => {
    const neu = Math.max(min, Math.min(max, n));
    if (neu === v) return;
    setLokal(neu);
    if (offen.current) clearTimeout(offen.current.t);
    const t = setTimeout(() => {
      offen.current = null;
      senden.current(neu);
      // Bleibt eine Bestätigung aus, nach einer Weile den echten Stand zeigen.
      setTimeout(() => { if (!offen.current) setLokal(null); }, 12000);
    }, 800);
    offen.current = { t, v: neu };
  };
  return (
    <div className="ui-schritt">
      <div className="ui-schritt-text"><div>{label}</div>{neben && <div className="ui-neben">{neben(v)}</div>}</div>
      <button type="button" className="ui-btn ui-btn-quad" aria-label={`${label} verringern`} disabled={v <= min} onClick={() => setze(v - schritt)}><Symbol name="minus" /></button>
      <output className="ui-schritt-wert" aria-live="polite">{v} {einheit}</output>
      <button type="button" className="ui-btn ui-btn-quad" aria-label={`${label} erhöhen`} disabled={v >= max} onClick={() => setze(v + schritt)}><Symbol name="plus" /></button>
    </div>
  );
}

// ---- Zahl einstellen, ohne sie sofort zu senden (Eingabe für einen Befehl) --
export function Zahlwahl({ label, neben, wert, einheit, min, max, schritt = 1, onChange, disabled = false, children, danach }: {
  label: string; neben?: ReactNode; wert: number; einheit: string; min: number; max: number; schritt?: number; onChange: (v: number) => void;
  disabled?: boolean; children?: ReactNode; danach?: ReactNode; // Knopf vor bzw. hinter dem Zahlenfeld
}) {
  const [text, setText] = useState<string | null>(null);
  // Auf die Schrittweite runden, damit aus 0,1 + 0,2 keine lange Kommazahl wird.
  const grenze = (n: number) => +Math.max(min, Math.min(max, Math.round(n / schritt) * schritt)).toFixed(4);
  const fertig = () => { const n = Number((text ?? "").replace(",", ".")); if (text != null && text.trim() !== "" && Number.isFinite(n)) onChange(grenze(n)); setText(null); };
  return (
    <div className="ui-schritt">
      <div className="ui-schritt-text"><div>{label}</div>{neben && <div className="ui-neben">{neben}</div>}</div>
      {children}
      <button type="button" className="ui-btn ui-btn-quad" aria-label={`${label} verringern`} disabled={disabled || wert <= min} onClick={() => onChange(grenze(wert - schritt))}><Symbol name="minus" /></button>
      <span className="ui-zahl"><input type="number" inputMode={schritt < 1 ? "decimal" : "numeric"} aria-label={einheit ? `${label} in ${einheit}` : label} min={min} max={max} step={schritt} value={text ?? wert} disabled={disabled}
        onChange={(e) => setText(e.target.value)} onBlur={fertig} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />{einheit && <span>{einheit}</span>}</span>
      <button type="button" className="ui-btn ui-btn-quad" aria-label={`${label} erhöhen`} disabled={disabled || wert >= max} onClick={() => onChange(grenze(wert + schritt))}><Symbol name="plus" /></button>
      {danach}
    </div>
  );
}

// ---- Einstellung mit wenigen Möglichkeiten: Bezeichnung und Umschalter ------
export function Wahlzeile<T extends string | number>({ label, neben, ...u }: {
  label: string; neben?: ReactNode; optionen: Array<{ v: T; l: string }>; wert: T | undefined; onChange: (v: T) => void; disabled?: boolean;
}) {
  return (
    <div className="ui-wahlzeile">
      <div className="ui-schritt-text"><div>{label}</div>{neben && <div className="ui-neben">{neben}</div>}</div>
      {u.optionen.length <= 5 ? <Umschalter label={label} {...u} /> : (
        <select className="ui-auswahl" aria-label={label} disabled={u.disabled} value={u.wert == null ? "" : String(u.wert)} onChange={(e) => { const o = u.optionen.find((x) => String(x.v) === e.target.value); if (o) u.onChange(o.v); }}>
          {u.wert == null && <option value="">unbekannt</option>}{u.optionen.map((o) => <option key={String(o.v)} value={String(o.v)}>{o.l}</option>)}
        </select>
      )}
    </div>
  );
}

// ---- Hinweis im Seitenfluss und kurze Rückmeldung am unteren Rand ----------
export function Hinweisbox({ art = "hinweis", children }: { art?: "hinweis" | "fehler"; children: ReactNode }) {
  return <div className={`ui-hinweis ${art}`} role={art === "fehler" ? "alert" : undefined}>{children}</div>;
}
export interface Rueckmeldung { ok: boolean; text: string }
export function Meldung({ m, onZu }: { m: Rueckmeldung | null; onZu: () => void }) {
  const zu = useRef(onZu); zu.current = onZu;
  // Erfolge verschwinden von selbst, Fehler bleiben bis zum Schließen stehen.
  useEffect(() => { if (!m?.ok) return; const t = setTimeout(() => zu.current(), 7000); return () => clearTimeout(t); }, [m]);
  return (
    <div className="ui-meldung-platz" role="status" aria-live="polite">
      {m && <div className={`ui-meldung${m.ok ? "" : " fehler"}`}><span>{m.text}</span><button type="button" className="ui-iconbtn ui-iconbtn-klein" aria-label="Schließen" onClick={onZu}><Symbol name="schliessen" groesse={16} /></button></div>}
    </div>
  );
}

// ---- Schalter Ein/Aus (zeigt den gemeldeten Zustand) -----------------------
export function Schalter({ an, label, onChange, disabled = false }: { an: boolean | null; label: string; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={an === true} aria-label={label} title={an == null ? "Zustand unbekannt" : an ? "Ein" : "Aus"} disabled={disabled}
      className={`ui-schalter${an ? " an" : an == null ? " unklar" : ""}`} onClick={() => onChange(an !== true)}><span /></button>
  );
}

// ---- Schieberegler: gesendet wird erst beim Loslassen ----------------------
export function Regler({ label, wert, min = 0, max = 100, einheit = "%", onSenden }: { label: string; wert: number; min?: number; max?: number; einheit?: string; onSenden: (v: number) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [lokal, setLokal] = useState<number | null>(null);
  const senden = useRef(onSenden); senden.current = onSenden;
  useEffect(() => setLokal(null), [wert]);
  // Das native Ereignis „change" kommt einmal am Ende der Eingabe, bei Finger, Maus und Tastatur.
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const f = () => senden.current(Number(el.value));
    el.addEventListener("change", f);
    return () => el.removeEventListener("change", f);
  }, []);
  const v = lokal ?? wert;
  return <label className="ui-regler"><span>{label}</span><input ref={ref} type="range" min={min} max={max} value={v} onChange={(e) => setLokal(Number(e.target.value))} /><output>{v} {einheit}</output></label>;
}

// ---- Zeile zum Aufklappen, rechts optional ein Bedienelement ---------------
export function Klappzeile({ punkt, icon, name, neben, wert, rechts, ruht, auf = false, children }: {
  auf?: boolean | "hin"; // beim ersten Anzeigen aufgeklappt; "hin" rollt zusätzlich dorthin (neue Einträge)
  punkt?: string; icon?: ReactNode; name: ReactNode; neben?: ReactNode; wert?: ReactNode; rechts?: ReactNode; ruht?: boolean; children?: ReactNode;
}) {
  const [offen, setOffen] = useState(!!auf);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (auf === "hin") ref.current?.scrollIntoView({ block: "center" }); }, []);
  const inhalt = <>
    {punkt && <span className="ui-ampel" style={{ background: punkt }} />}{icon != null && <span className="ui-zeile-icon" aria-hidden="true">{icon}</span>}
    <span className="ui-zeile-name">{name}{neben && <span className="ui-neben ui-zeile-neben">{neben}</span>}</span>{wert != null && <span className="ui-zeile-wert">{wert}</span>}
  </>;
  return (
    <div className="ui-klappzeile" ref={ref}>
      <div className="ui-klappzeile-kopf">
        {children ? <button type="button" className={`ui-zeile${ruht ? " ruht" : ""}`} aria-expanded={offen} onClick={() => setOffen(!offen)}>{inhalt}<span className={`ui-winkel${offen ? " auf" : ""}`}><Symbol name="winkel" groesse={16} /></span></button>
          : <div className={`ui-zeile${ruht ? " ruht" : ""}`}>{inhalt}</div>}
        {rechts}
      </div>
      {offen && children && <div className="ui-detail">{children}</div>}
    </div>
  );
}

// ---- Legende (antippbar) ---------------------------------------------------
export interface LegendenEintrag { id: string; label: string; farbe: string; linie?: string; wert?: string }
export function Legende({ eintraege, aus, onToggle }: { eintraege: LegendenEintrag[]; aus?: Set<string>; onToggle?: (id: string) => void }) {
  return (
    <div className="ui-legende">
      {eintraege.map((e) => {
        const weg = aus?.has(e.id) ?? false;
        const punkt = <span className={`ui-punkt${e.linie != null ? " linie" : ""}`} style={e.linie != null ? { borderTopColor: dfarbe(e.farbe), borderTopStyle: e.linie ? "dashed" : "solid" } : { background: dfarbe(e.farbe) }} data-farbe={e.farbe} />;
        const inhalt = <>{punkt}<span className="ui-legende-text">{e.label}</span>{e.wert && <span className="ui-legende-wert">{e.wert}</span>}</>;
        return onToggle
          ? <button key={e.id} type="button" className={`ui-legende-item${weg ? " aus" : ""}`} aria-pressed={!weg} title={weg ? "Einblenden" : "Ausblenden"} onClick={() => onToggle(e.id)}>{inhalt}</button>
          : <span key={e.id} className="ui-legende-item">{inhalt}</span>;
      })}
    </div>
  );
}
export function useAusblenden(start: string[] = []): [Set<string>, (id: string) => void] {
  const [aus, setAus] = useState<Set<string>>(() => new Set(start));
  return [aus, (id) => setAus((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; })];
}

export function Punkt({ farbe }: { farbe: string }) { useDesign(); return <span className="ui-punkt" style={{ background: dfarbe(farbe) }} />; }

// ---- Liste „Bezeichnung – Wert" --------------------------------------------
export function Werteliste({ zeilen, zweispaltig = false }: { zweispaltig?: boolean; zeilen: Array<[ReactNode, ReactNode] | null | false | undefined> }) {
  return (
    <dl className={`ui-werte${zweispaltig ? " zwei" : ""}`}>
      {zeilen.filter((z): z is [ReactNode, ReactNode] => !!z).map(([a, b], i) => <div key={i}><dt>{a}</dt><dd>{b}</dd></div>)}
    </dl>
  );
}

// ---- Rechnungsposten mit optionaler Aufschlüsselung ------------------------
export function Posten({ label, neben, wert, farbe, stark, unter = [], children }: {
  label: string; neben?: string; wert: string; farbe?: "gut" | "schlecht"; stark?: boolean;
  unter?: Array<{ label: string; wert: string; farbe?: "gut" | "schlecht" }>; children?: ReactNode;
}) {
  return (
    <div className={`ui-posten${stark ? " stark" : ""}`}>
      <div><span>{label}</span><span className={farbe ? `ui-${farbe}` : undefined}>{wert}</span></div>
      {neben && <div className="ui-neben">{neben}</div>}
      {unter.map((u, i) => <div key={i} className="ui-unterposten"><span>{u.label}</span><span className={u.farbe ? `ui-${u.farbe}` : undefined}>{u.wert}</span></div>)}
      {children}
    </div>
  );
}

// ---- Verweise auf Geräte-Weboberflächen ------------------------------------
interface Weblink { url: string; label: string; geraet: string }
export function Weblinks({ roles, titel = "Weboberflächen", weitere = [] }: { roles: string; titel?: string; weitere?: Weblink[] }) {
  const [q, setQ] = useState<Array<{ id: string; label: string; links: Array<{ url: string; label: string }> }>>([]);
  useEffect(() => {
    fetch(`/api/source-links?roles=${encodeURIComponent(roles)}`).then((r) => (r.ok ? r.json() : null)).then((d) => setQ(d?.sources ?? [])).catch(() => setQ([]));
  }, [roles]);
  const gesehen = new Set<string>();
  const links = [...q.flatMap((s) => s.links.map((l) => ({ ...l, geraet: s.label }))), ...weitere].filter((l) => !gesehen.has(l.url) && !!gesehen.add(l.url));
  if (links.length === 0) return null;
  return (
    <details className="ui-karte ui-klapp">
      <summary>{titel}</summary>
      <div className="ui-weblinks">
        {links.map((l, i) => <a key={i} href={l.url} target="_blank" rel="noreferrer">{l.label.includes(l.geraet) ? l.label : `${l.geraet}: ${l.label}`}</a>)}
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
