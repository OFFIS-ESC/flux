// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Auswahl von Werten und Geräten aus Home Assistant, ioBroker oder openHAB für den Quellen-Editor.

import { useEffect, useId, useState } from "react";
import type { Quelle } from "./quellenModell";
import { kennungen, SYSTEMNAME, WERTBEISPIEL, WERTNAME, type SystemArt } from "./systeme/ausdruck";
import { Hinweisbox } from "./ui/Bausteine";
import { Feld } from "./ui/Formular";

export interface Entitaet {
  id: string;
  name: string;
  geraet: string | null;
  raum: string | null;
  wert: string;
  einheit: string;
  schaltbar: boolean;
  domaene: string;
}

interface Vorschlag {
  schluessel: string;
  name: string;
  raum: string | null;
  rolle: string;
  rolleText: string;
  hinweis?: string;
  werte: string[];
  quelle: Partial<Quelle>;
}

interface Daten {
  verbunden: boolean;
  entitaeten: Entitaet[];
  geraete: Vorschlag[];
}

const cache = new Map<SystemArt, { am: number; p: Promise<Daten> }>();

const hole = (art: SystemArt) => {
  const c = cache.get(art);
  if (c && Date.now() - c.am <= 20_000) return c.p;
  const p: Promise<Daten> = fetch(`api/systeme/${art}/entitaeten`).then((r) => {
    if (!r.ok) throw 0;
    return r.json();
  });
  cache.set(art, { am: Date.now(), p });
  p.catch(() => cache.delete(art));
  return p;
};

// Gemerkte Listen verwerfen.
export const haNeuLaden = () => cache.clear();

// Werte und Vorschläge aus einem System laden. Alle Aufrufer teilen sich das Ergebnis.
export function useHa(art: SystemArt = "homeassistant") {
  const [d, setD] = useState<Daten | null>(null);
  const [fehler, setFehler] = useState(false);
  useEffect(() => {
    let ab = false;
    setD(null);
    setFehler(false);
    hole(art)
      .then((x) => {
        if (!ab) setD(x);
      })
      .catch(() => {
        if (!ab) setFehler(true);
      });

    return () => {
      ab = true;
    };
  }, [art]);

  return { d, fehler };
}

const WERT: Record<string, string> = { on: "an", off: "aus", unavailable: "nicht verfügbar", unknown: "unbekannt" };
const zeige = (e: Entitaet) => `${WERT[e.wert] ?? e.wert} ${e.einheit}`.trim();

// `passt` stellt die Vorschläge zusammen. Eintippen lässt sich trotzdem jeder Wert.
export function EntitaetFeld({
  system = "homeassistant",
  label,
  wert,
  onChange,
  breit,
  hinweis,
  schalter,
  passt,
}: {
  system?: SystemArt;
  label: string;
  wert: string;
  breit?: boolean;
  hinweis?: string;
  schalter?: boolean;
  passt?: (e: Entitaet) => boolean;
  onChange: (v: string, e?: Entitaet) => void;
}) {
  const { d } = useHa(system);
  const id = useId();
  const l = (d?.entitaeten ?? []).filter((e) => !schalter || e.schaltbar);
  const da = l.find((e) => e.id === wert.trim());
  const unbekannt =
    d?.verbunden &&
    !!wert.trim() &&
    !da &&
    kennungen(wert, system).length === 1 &&
    !/#|^-/.test(system === "homeassistant" ? wert : "");

  return (
    <Feld
      label={label}
      breit={breit}
      hinweis={
        da
          ? `${da.name}, zurzeit ${zeige(da)}`
          : unbekannt
            ? `${WERTNAME[system]} gibt es in ${SYSTEMNAME[system]} nicht.`
            : hinweis
      }
    >
      <input
        className="ui-eingabe"
        list={id}
        value={wert}
        placeholder={
          schalter
            ? { homeassistant: "switch.pumpe", iobroker: "sonoff.0.Pumpe.POWER", openhab: "Gartenpumpe" }[system]
            : system === "homeassistant"
              ? "sensor.…"
              : WERTBEISPIEL[system]
        }
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        aria-invalid={unbekannt || undefined}
        onChange={(e) => {
          const w = e.target.value;
          onChange(
            w,
            l.find((x) => x.id === w),
          );
        }}
      />
      <datalist id={id}>
        {(passt && l.some(passt) ? l.filter(passt) : l).map((e) => (
          <option key={e.id} value={e.id}>
            {e.name} ({zeige(e)})
          </option>
        ))}
      </datalist>
    </Feld>
  );
}

// Gerät aus einem anderen System als Quelle übernehmen.
export function HaAuswahl({
  system,
  vorhanden,
  onWahl,
}: {
  system: SystemArt;
  vorhanden: Quelle[];
  onWahl: (q: Partial<Quelle>) => void;
}) {
  const { d, fehler } = useHa(system);
  const [suche, setSuche] = useState("");
  const [n, setN] = useState(10);
  const q = suche.trim().toLowerCase();
  const ids = (s: Partial<Quelle>) => [
    ...(
      (s.connection === system
        ? s.fields
        : (s.haZusatz ?? []).filter((f) => (f.system ?? "homeassistant") === system)) ?? []
    ).flatMap((f) => kennungen(f.jsonPath, system)),
    ...(s.connection === system && s.haSchalter ? [s.haSchalter] : []),
  ];

  const genutzt = new Set(vorhanden.flatMap(ids));
  const schon = (g: Vorschlag) => ids(g.quelle).some((x) => genutzt.has(x));
  const l = (d?.geraete ?? []).filter(
    (g) =>
      !q ||
      `${g.name} ${g.raum ?? ""} ${g.rolleText} ${(g.quelle.fields ?? []).map((f) => f.jsonPath).join(" ")}`
        .toLowerCase()
        .includes(q),
  );

  return (
    <>
      <p className="ui-neben">
        FLUX schlägt vor, was ein Gerät ist und was seine Werte bedeuten. Nach dem Hinzufügen öffnet sich die Quelle,
        dort kannst du alles ändern. Gespeichert wird erst mit „Speichern“.
      </p>
      {fehler && <Hinweisbox art="fehler">Die Geräte konnten nicht geladen werden.</Hinweisbox>}
      {d && (
        <>
          <input
            type="search"
            className="ui-eingabe ui-abstand"
            style={{ width: "100%" }}
            aria-label={`Gerät in ${SYSTEMNAME[system]} suchen`}
            placeholder={`${d.geraete.length} Geräte durchsuchen`}
            value={suche}
            onChange={(e) => {
              setSuche(e.target.value);
              setN(10);
            }}
          />
          {l.slice(0, n).map((g) => (
            <div key={g.schluessel} className="ui-wahlzeile ha-zeile">
              <div>
                <b>{g.name}</b>
                <div className="ui-neben">
                  {[g.rolleText, g.raum].filter(Boolean).join(", ")}: {g.werte.join(", ")}
                </div>
                {g.hinweis && <div className="ui-neben">{g.hinweis}</div>}
              </div>
              {schon(g) ? (
                <span className="ui-neben" style={{ whiteSpace: "nowrap" }}>
                  schon in FLUX
                </span>
              ) : (
                <button type="button" className="ui-btn" onClick={() => onWahl(g.quelle)}>
                  Hinzufügen
                </button>
              )}
            </div>
          ))}
          {l.length === 0 && <div className="ui-leer">Kein passendes Gerät.</div>}
          {l.length > n && (
            <button type="button" className="ui-btn ui-abstand" onClick={() => setN(n + 30)}>
              Weitere anzeigen
            </button>
          )}
        </>
      )}
      {!d && !fehler && <div className="ui-leer">Geräte werden geladen …</div>}
    </>
  );
}
