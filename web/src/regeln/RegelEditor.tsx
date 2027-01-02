// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Bedingungen und Aktionen bearbeiten. Zugeklappt steht dort jeweils ein Satz,
// aufgeklappt die zugehörigen Eingaben aus regelModell.

import { useRef, useState } from "react";
import { useAusstattung } from "../rahmen/haus";
import { Klappzeile, Symbol, Umschalter } from "../ui/Bausteine";
import { DatumFeld, Feld, Formular, Mehrfach, WahlFeld, ZahlFeld } from "../ui/Formular";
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

function Eingabe({
  feldart,
  set,
  daten,
}: {
  feldart: Feldart;
  set: (p: Record<string, unknown>) => void;
  daten: Daten;
}) {
  const text = useRef<HTMLTextAreaElement>(null);
  if (feldart.art === "zahl") {
    return (
      <ZahlFeld
        label={feldart.l}
        hinweis={feldart.h}
        einheit={feldart.e}
        min={feldart.min}
        max={feldart.max}
        wert={feldart.w}
        onChange={(v) => {
          if (v !== "") {
            set(feldart.set(v));
          } else if (feldart.frei) {
            set(feldart.set(undefined));
          }
        }}
      />
    );
  }

  if (feldart.art === "zeit") {
    return (
      <DatumFeld
        art="time"
        label={feldart.l}
        hinweis={feldart.h}
        wert={feldart.w}
        onChange={(v) => {
          if (v) set(feldart.set(v));
        }}
      />
    );
  }

  if (feldart.art === "tage") {
    return (
      <div className="ui-feld breit">
        <span>{feldart.l}</span>
        <Mehrfach
          label={feldart.l}
          optionen={WOCHE}
          istGewaehlt={(v) => feldart.w.includes(v)}
          onToggle={(v) => {
            const n = feldart.w.includes(v) ? feldart.w.filter((x: number) => x !== v) : [...feldart.w, v].sort();
            if (n.length) set(feldart.set(n));
          }}
        />
      </div>
    );
  }

  if (feldart.art === "text") {
    return (
      <Feld label={feldart.l} breit>
        <textarea
          ref={text}
          className="ui-eingabe ui-lang ui-prosa"
          rows={3}
          value={feldart.w ?? ""}
          placeholder="leer: Name der Regel"
          onChange={(e) => set(feldart.set(e.target.value))}
        />
        {daten.platzhalter.length > 0 && (
          <select
            className="ui-auswahl"
            aria-label="Aktuellen Wert einfügen"
            value=""
            onChange={(e) => {
              const k = `{${e.target.value}}`;
              const t = feldart.w ?? "";
              const i = text.current?.selectionStart ?? t.length;
              set(feldart.set(t.slice(0, i) + k + t.slice(i)));
            }}
          >
            <option value="">Aktuellen Wert einfügen …</option>
            {daten.platzhalter.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        )}
      </Feld>
    );
  }

  const optionen = feldart.o ?? [];
  const vorhanden = optionen.some(([v]) => v === feldart.w);
  return (
    <WahlFeld
      label={feldart.l}
      hinweis={feldart.h}
      wert={feldart.w}
      optionen={[
        ...(vorhanden
          ? []
          : [
              [
                feldart.w,
                feldart.w
                  ? optionen.length
                    ? "nicht mehr vorhanden"
                    : "wird geladen …"
                  : optionen.length
                    ? "bitte wählen"
                    : "nichts vorhanden",
              ] as [string, string],
            ]),
        ...optionen,
      ]}
      onChange={(v) => {
        if (v) set(feldart.set(v));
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
  const eintraege = Object.entries(arten).filter(([v]) => v === wert || !ohne?.includes(v));
  const gruppen = [...new Set(eintraege.map(([, x]) => x.gruppe))];
  return (
    <Feld label={label}>
      <select className="ui-eingabe" value={wert} onChange={(e) => onChange(e.target.value)}>
        {gruppen.map((gruppenname) => (
          <optgroup key={gruppenname} label={gruppenname}>
            {eintraege
              .filter(([, x]) => x.gruppe === gruppenname)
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
  gruppe,
  onChange,
  daten,
  status,
  leer,
  tiefe = 0,
  onWeg,
}: {
  gruppe: Gruppe;
  onChange: (g: Gruppe) => void;
  daten: Daten;
  status?: Record<string, boolean>;
  leer: string;
  tiefe?: number;
  onWeg?: () => void;
}) {
  const [neu, setNeu] = useState("");
  const ausstattung = useAusstattung();
  const ohneB = regelOhne(ausstattung, daten);
  const erste = ausstattung.pv ? BEDINGUNGEN.metric.std!(daten, "on") : { metric: "gridPower", op: ">", value: 1000 };
  const bedingungen = gruppe.conditions ?? [];
  const gruppen = gruppe.groups ?? [];
  const setze = (i: number, c: Bedingung) =>
    onChange({ ...gruppe, conditions: bedingungen.map((x, k) => (k === i ? c : x)) });
  return (
    <div className={tiefe ? "rg-gruppe" : undefined}>
      {(bedingungen.length + gruppen.length > 1 || tiefe > 0) && (
        <div className="ui-reihe" style={{ marginBottom: 4 }}>
          <Umschalter
            label="Verknüpfung"
            optionen={[
              { v: "and", l: "alle" },
              { v: "or", l: "eine davon" },
            ]}
            wert={gruppe.logic}
            onChange={(logic) => onChange({ ...gruppe, logic: logic as "and" | "or" })}
          />
          <span className="ui-neben">{gruppe.logic === "and" ? "müssen erfüllt sein" : "genügt"}</span>
        </div>
      )}
      {bedingungen.length + gruppen.length === 0 && <div className="ui-neben">{leer}</div>}
      {bedingungen.map((bedingung, i) => {
        const beschreibung = BEDINGUNGEN[bedingung.kind];
        const erfuellt = status?.[bedingung.id];
        return (
          <Klappzeile
            key={bedingung.id}
            auf={bedingung.id === neu}
            punkt={erfuellt == null ? "transparent" : erfuellt ? ERFUELLT : OFFEN}
            name={bSatz(bedingung, daten)}
            neben={bFehlt(bedingung, daten) ? <Fehlt /> : erfuellt ? "erfüllt" : undefined}
          >
            <Formular eng>
              <Artwahl
                label="Art der Bedingung"
                wert={bedingung.kind}
                arten={BEDINGUNGEN}
                ohne={ohneB}
                onChange={(kind) =>
                  setze(i, {
                    id: bedingung.id,
                    kind,
                    ...(kind === "metric" ? erste : BEDINGUNGEN[kind].std?.(daten, "on")),
                  })
                }
              />
              {beschreibung?.felder(bedingung, daten, "on").map((feldart) => (
                <Eingabe
                  key={feldart.l}
                  feldart={
                    bedingung.kind === "metric" && feldart.w === bedingung.metric && feldart.o
                      ? {
                          ...feldart,
                          o: feldart.o.filter(([v]) => v === bedingung.metric || groessePasst(ausstattung, v)),
                        }
                      : feldart
                  }
                  daten={daten}
                  set={(p) => setze(i, { ...bedingung, ...p })}
                />
              ))}
            </Formular>
            <button
              type="button"
              className="ui-btn gefahr"
              style={{ marginTop: 10 }}
              onClick={() => onChange({ ...gruppe, conditions: bedingungen.filter((_, k) => k !== i) })}
            >
              Bedingung löschen
            </button>
          </Klappzeile>
        );
      })}
      {gruppen.map((untergruppe, i) => (
        <Bedingungen
          key={`${gruppen.length}-${i}`}
          gruppe={untergruppe}
          daten={daten}
          status={status}
          leer="Noch keine Bedingung in dieser Gruppe."
          tiefe={tiefe + 1}
          onChange={(n) => onChange({ ...gruppe, groups: gruppen.map((y, k) => (k === i ? n : y)) })}
          onWeg={() => onChange({ ...gruppe, groups: gruppen.filter((_, k) => k !== i) })}
        />
      ))}
      <div className="ui-reihe" style={{ marginTop: 8 }}>
        <button
          type="button"
          className="ui-btn"
          onClick={() => {
            const id = uid();
            setNeu(id);
            onChange({ ...gruppe, conditions: [...bedingungen, { id, kind: "metric", ...erste }] });
          }}
        >
          Bedingung hinzufügen
        </button>
        {tiefe < 1 && bedingungen.length > 0 && (
          <button
            type="button"
            className="ui-btn"
            onClick={() =>
              onChange({
                ...gruppe,
                groups: [...gruppen, { logic: gruppe.logic === "and" ? "or" : "and", conditions: [] }],
              })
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
  aktionen,
  onChange,
  daten,
  phase,
  status,
  ohne = ["rule"],
  leer,
}: {
  aktionen: Aktion[];
  onChange: (l: Aktion[]) => void;
  daten: Daten;
  phase: Phase;
  status?: Record<string, boolean | null>;
  ohne?: string[];
  leer: string;
}) {
  const [neu, setNeu] = useState(-1);
  const ausstattung = useAusstattung();
  const nicht = [...ohne, ...regelOhne(ausstattung, daten)];
  const setze = (i: number, a: Aktion) => onChange(aktionen.map((x, k) => (k === i ? a : x)));
  const hoch = (i: number) => {
    const n = [...aktionen];
    [n[i - 1], n[i]] = [n[i], n[i - 1]];
    setNeu(i - 1);
    onChange(n);
  };

  return (
    <>
      {aktionen.length === 0 && <div className="ui-neben">{leer}</div>}
      {aktionen.map((aktion, i) => {
        const erledigt = status?.[`${phase}:${i}`];
        return (
          <Klappzeile
            key={`${aktionen.length}-${i}-${aktion.type}`}
            auf={i === neu}
            punkt={erledigt == null ? "transparent" : erledigt ? ERFUELLT : OFFEN}
            name={aSatz(aktion, daten, phase)}
            neben={aFehlt(aktion, daten, phase) ? <Fehlt /> : erledigt ? "ist gerade so" : undefined}
          >
            <Formular eng>
              <Artwahl
                label="Art der Aktion"
                wert={aktion.type}
                arten={AKTIONEN}
                ohne={nicht}
                onChange={(type) => {
                  setNeu(i);
                  setze(i, { type, ...AKTIONEN[type].std?.(daten, phase) });
                }}
              />
              {AKTIONEN[aktion.type]?.felder(aktion, daten, phase).map((f) => (
                <Eingabe key={f.l} feldart={f} daten={daten} set={(p) => setze(i, { ...aktion, ...p })} />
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
                  onChange(aktionen.filter((_, k) => k !== i));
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
          setNeu(aktionen.length);
          onChange([
            ...aktionen,
            daten.schaltbar.length ? { type: "switch", ...AKTIONEN.switch.std!(daten, phase) } : { type: "notify" },
          ]);
        }}
      >
        Aktion hinzufügen
      </button>
    </>
  );
}
