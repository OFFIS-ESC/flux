// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Bedingungen und Aktionen bearbeiten. Zugeklappt steht dort jeweils ein Satz,
// aufgeklappt die zugehörigen Eingaben aus regelModell.

import { useRef, useState } from "react";
import { useAusstattung } from "./haus";
import { Klappzeile, Symbol, Umschalter } from "./ui/Bausteine";
import { DatumFeld, Feld, Formular, Mehrfach, WahlFeld, ZahlFeld } from "./ui/Formular";
import {
  AKTIONEN,
  BEDINGUNGEN,
  aFehlt,
  aSatz,
  bFehlt,
  bSatz,
  groessePasst,
  regelOhne,
  uid,
  type Aktion,
  type Bedingung,
  type Daten,
  type Feldart,
  type Gruppe,
  type Phase,
} from "./regelModell";

const ERFUELLT = "#3d9142",
  OFFEN = "#a9b6ae";

const WOCHE = [1, 2, 3, 4, 5, 6, 0].map((v) => ({ v, l: ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"][v] }));

function Eingabe({ f, set, d }: { f: Feldart; set: (p: Record<string, any>) => void; d: Daten }) {
  const text = useRef<HTMLTextAreaElement>(null);
  if (f.art === "zahl") {
    return (
      <ZahlFeld
        label={f.l}
        hinweis={f.h}
        einheit={f.e}
        min={f.min}
        max={f.max}
        wert={f.w}
        onChange={(v) => {
          if (v !== "") {
            set(f.set(v));
          } else if (f.frei) {
            set(f.set(undefined));
          }
        }}
      />
    );
  }

  if (f.art === "zeit") {
    return (
      <DatumFeld
        art="time"
        label={f.l}
        hinweis={f.h}
        wert={f.w}
        onChange={(v) => {
          if (v) set(f.set(v));
        }}
      />
    );
  }

  if (f.art === "tage") {
    return (
      <div className="ui-feld breit">
        <span>{f.l}</span>
        <Mehrfach
          label={f.l}
          optionen={WOCHE}
          an={(v) => f.w.includes(v)}
          onToggle={(v) => {
            const n = f.w.includes(v) ? f.w.filter((x: number) => x !== v) : [...f.w, v].sort();
            if (n.length) set(f.set(n));
          }}
        />
      </div>
    );
  }

  if (f.art === "text") {
    return (
      <Feld label={f.l} breit>
        <textarea
          ref={text}
          className="ui-eingabe ui-lang ui-prosa"
          rows={3}
          value={f.w ?? ""}
          placeholder="leer: Name der Regel"
          onChange={(e) => set(f.set(e.target.value))}
        />
        {d.platzhalter.length > 0 && (
          <select
            className="ui-auswahl"
            aria-label="Aktuellen Wert einfügen"
            value=""
            onChange={(e) => {
              const k = `{${e.target.value}}`;
              const t = f.w ?? "";
              const i = text.current?.selectionStart ?? t.length;
              set(f.set(t.slice(0, i) + k + t.slice(i)));
            }}
          >
            <option value="">Aktuellen Wert einfügen …</option>
            {d.platzhalter.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        )}
      </Feld>
    );
  }

  const o = f.o ?? [];
  const da = o.some(([v]) => v === f.w);
  return (
    <WahlFeld
      label={f.l}
      hinweis={f.h}
      wert={f.w}
      optionen={[
        ...(da
          ? []
          : [
              [
                f.w,
                f.w
                  ? o.length
                    ? "nicht mehr vorhanden"
                    : "wird geladen …"
                  : o.length
                    ? "bitte wählen"
                    : "nichts vorhanden",
              ] as [string, string],
            ]),
        ...o,
      ]}
      onChange={(v) => {
        if (v) set(f.set(v));
      }}
    />
  );
}

function Artwahl({
  label,
  wert,
  arten,
  ohne,
  onChange,
}: {
  label: string;
  wert: string;
  arten: Record<string, { l: string; gruppe: string }>;
  ohne?: string[];
  onChange: (v: string) => void;
}) {
  const l = Object.entries(arten).filter(([v]) => v === wert || !ohne?.includes(v));
  const g = [...new Set(l.map(([, x]) => x.gruppe))];
  return (
    <Feld label={label}>
      <select className="ui-eingabe" value={wert} onChange={(e) => onChange(e.target.value)}>
        {g.map((n) => (
          <optgroup key={n} label={n}>
            {l
              .filter(([, x]) => x.gruppe === n)
              .map(([v, x]) => (
                <option key={v} value={v}>
                  {x.l}
                </option>
              ))}
          </optgroup>
        ))}
        {!arten[wert] && <option value={wert}>{wert}</option>}
      </select>
    </Feld>
  );
}

const Fehlt = () => <span className="rg-fehlt">Angabe fehlt</span>;

// Bedingungen einer Regel, auch verschachtelt in Gruppen.
export function Bedingungen({
  g,
  onChange,
  d,
  status,
  leer,
  tiefe = 0,
  onWeg,
}: {
  g: Gruppe;
  onChange: (g: Gruppe) => void;
  d: Daten;
  status?: Record<string, boolean>;
  leer: string;
  tiefe?: number;
  onWeg?: () => void;
}) {
  const [neu, setNeu] = useState("");
  const a = useAusstattung();
  const ohneB = regelOhne(a, d);
  const erste = a.pv ? BEDINGUNGEN.metric.std!(d, "on") : { metric: "gridPower", op: ">", value: 1000 };
  const l = g.conditions ?? [];
  const u = g.groups ?? [];
  const setze = (i: number, c: Bedingung) => onChange({ ...g, conditions: l.map((x, k) => (k === i ? c : x)) });
  return (
    <div className={tiefe ? "rg-gruppe" : undefined}>
      {(l.length + u.length > 1 || tiefe > 0) && (
        <div className="ui-reihe" style={{ marginBottom: 4 }}>
          <Umschalter
            label="Verknüpfung"
            optionen={[
              { v: "and", l: "alle" },
              { v: "or", l: "eine davon" },
            ]}
            wert={g.logic}
            onChange={(logic) => onChange({ ...g, logic: logic as "and" | "or" })}
          />
          <span className="ui-neben">{g.logic === "and" ? "müssen erfüllt sein" : "genügt"}</span>
        </div>
      )}
      {l.length + u.length === 0 && <div className="ui-neben">{leer}</div>}
      {l.map((c, i) => {
        const b = BEDINGUNGEN[c.kind];
        const s = status?.[c.id];
        return (
          <Klappzeile
            key={c.id}
            auf={c.id === neu}
            punkt={s == null ? "transparent" : s ? ERFUELLT : OFFEN}
            name={bSatz(c, d)}
            neben={bFehlt(c, d) ? <Fehlt /> : s ? "erfüllt" : undefined}
          >
            <Formular eng>
              <Artwahl
                label="Art der Bedingung"
                wert={c.kind}
                arten={BEDINGUNGEN}
                ohne={ohneB}
                onChange={(kind) =>
                  setze(i, { id: c.id, kind, ...(kind === "metric" ? erste : BEDINGUNGEN[kind].std?.(d, "on")) })
                }
              />
              {b?.felder(c, d, "on").map((f) => (
                <Eingabe
                  key={f.l}
                  f={
                    c.kind === "metric" && f.w === c.metric && f.o
                      ? { ...f, o: f.o.filter(([v]) => v === c.metric || groessePasst(a, v)) }
                      : f
                  }
                  d={d}
                  set={(p) => setze(i, { ...c, ...p })}
                />
              ))}
            </Formular>
            <button
              type="button"
              className="ui-btn gefahr"
              style={{ marginTop: 10 }}
              onClick={() => onChange({ ...g, conditions: l.filter((_, k) => k !== i) })}
            >
              Bedingung löschen
            </button>
          </Klappzeile>
        );
      })}
      {u.map((x, i) => (
        <Bedingungen
          key={`${u.length}-${i}`}
          g={x}
          d={d}
          status={status}
          leer="Noch keine Bedingung in dieser Gruppe."
          tiefe={tiefe + 1}
          onChange={(n) => onChange({ ...g, groups: u.map((y, k) => (k === i ? n : y)) })}
          onWeg={() => onChange({ ...g, groups: u.filter((_, k) => k !== i) })}
        />
      ))}
      <div className="ui-reihe" style={{ marginTop: 8 }}>
        <button
          type="button"
          className="ui-btn"
          onClick={() => {
            const id = uid();
            setNeu(id);
            onChange({ ...g, conditions: [...l, { id, kind: "metric", ...erste }] });
          }}
        >
          Bedingung hinzufügen
        </button>
        {tiefe < 1 && l.length > 0 && (
          <button
            type="button"
            className="ui-btn"
            onClick={() =>
              onChange({ ...g, groups: [...u, { logic: g.logic === "and" ? "or" : "and", conditions: [] }] })
            }
          >
            Gruppe hinzufügen
          </button>
        )}
        {onWeg && (
          <button type="button" className="ui-btn gefahr" onClick={onWeg}>
            Gruppe löschen
          </button>
        )}
      </div>
    </div>
  );
}

// Aktionen einer Regel beim Beginn oder Ende.
export function Aktionen({
  l,
  onChange,
  d,
  phase,
  status,
  ohne = ["rule"],
  leer,
}: {
  l: Aktion[];
  onChange: (l: Aktion[]) => void;
  d: Daten;
  phase: Phase;
  status?: Record<string, boolean | null>;
  ohne?: string[];
  leer: string;
}) {
  const [neu, setNeu] = useState(-1);
  const a1 = useAusstattung();
  const nicht = [...ohne, ...regelOhne(a1, d)];
  const setze = (i: number, a: Aktion) => onChange(l.map((x, k) => (k === i ? a : x)));
  const hoch = (i: number) => {
    const n = [...l];
    [n[i - 1], n[i]] = [n[i], n[i - 1]];
    setNeu(i - 1);
    onChange(n);
  };

  return (
    <>
      {l.length === 0 && <div className="ui-neben">{leer}</div>}
      {l.map((a, i) => {
        const s = status?.[`${phase}:${i}`];
        return (
          <Klappzeile
            key={`${l.length}-${i}-${a.type}`}
            auf={i === neu}
            punkt={s == null ? "transparent" : s ? ERFUELLT : OFFEN}
            name={aSatz(a, d, phase)}
            neben={aFehlt(a, d, phase) ? <Fehlt /> : s ? "ist gerade so" : undefined}
          >
            <Formular eng>
              <Artwahl
                label="Art der Aktion"
                wert={a.type}
                arten={AKTIONEN}
                ohne={nicht}
                onChange={(type) => {
                  setNeu(i);
                  setze(i, { type, ...AKTIONEN[type].std?.(d, phase) });
                }}
              />
              {AKTIONEN[a.type]?.felder(a, d, phase).map((f) => (
                <Eingabe key={f.l} f={f} d={d} set={(p) => setze(i, { ...a, ...p })} />
              ))}
            </Formular>
            <div className="ui-reihe" style={{ marginTop: 10 }}>
              {i > 0 && (
                <button type="button" className="ui-btn" onClick={() => hoch(i)}>
                  <Symbol name="hoch" groesse={16} /> Früher ausführen
                </button>
              )}
              <button
                type="button"
                className="ui-btn gefahr"
                onClick={() => {
                  setNeu(-1);
                  onChange(l.filter((_, k) => k !== i));
                }}
              >
                Aktion löschen
              </button>
            </div>
          </Klappzeile>
        );
      })}
      <button
        type="button"
        className="ui-btn"
        style={{ marginTop: 8 }}
        onClick={() => {
          setNeu(l.length);
          onChange([
            ...l,
            d.schaltbar.length ? { type: "switch", ...AKTIONEN.switch.std!(d, phase) } : { type: "notify" },
          ]);
        }}
      >
        Aktion hinzufügen
      </button>
    </>
  );
}
