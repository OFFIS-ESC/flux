// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Auswahl von Werten und Geräten aus Home Assistant, ioBroker oder openHAB für den Quellen-Editor.

import { useEffect, useId, useState } from "react";
import type { Quelle } from "../quellen/quellenModell";
import {
  kennungen,
  SYSTEMNAME,
  WERTBEISPIEL,
  WERTNAME,
  type SystemArt,
} from "../../../server/src/gemeinsam/systeme/ausdruck";
import { Hinweisbox } from "../ui/Bausteine";
import { Feld } from "../ui/Formular";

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
  const gemerkt = cache.get(art);
  if (gemerkt && Date.now() - gemerkt.am <= 20_000) return gemerkt.p;
  const abruf: Promise<Daten> = fetch(`api/systeme/${art}/entitaeten`).then((r) => {
    if (!r.ok) throw 0;
    return r.json();
  });
  cache.set(art, { am: Date.now(), p: abruf });
  abruf.catch(() => cache.delete(art));
  return abruf;
};

// Gemerkte Listen verwerfen.
export const haNeuLaden = () => cache.clear();

// Werte und Vorschläge aus einem System laden. Alle Aufrufer teilen sich das Ergebnis.
export function useHa(art: SystemArt = "homeassistant") {
  const [daten, setDaten] = useState<Daten | null>(null);
  const [fehler, setFehler] = useState(false);
  useEffect(() => {
    let abgebrochen = false;
    setDaten(null);
    setFehler(false);
    hole(art)
      .then((x) => {
        if (!abgebrochen) setDaten(x);
      })
      .catch(() => {
        if (!abgebrochen) setFehler(true);
      });

    return () => {
      abgebrochen = true;
    };
  }, [art]);

  return { d: daten, fehler };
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
  const { d: daten } = useHa(system);
  const id = useId();
  const entitaeten = (daten?.entitaeten ?? []).filter((e) => !schalter || e.schaltbar);
  const entitaet = entitaeten.find((e) => e.id === wert.trim());
  const unbekannt =
    daten?.verbunden &&
    !!wert.trim() &&
    !entitaet &&
    kennungen(wert, system).length === 1 &&
    !/#|^-/.test(system === "homeassistant" ? wert : "");

  return (
    <Feld
      label={label}
      breit={breit}
      hinweis={
        entitaet
          ? `${entitaet.name}, zurzeit ${zeige(entitaet)}`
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
            entitaeten.find((x) => x.id === w),
          );
        }}
      />
      <datalist id={id}>
        {(passt && entitaeten.some(passt) ? entitaeten.filter(passt) : entitaeten).map((e) => (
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
  const { d: daten, fehler } = useHa(system);
  const [suche, setSuche] = useState("");
  const [sichtbar, setSichtbar] = useState(10);
  const suchtext = suche.trim().toLowerCase();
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
  const geraete = (daten?.geraete ?? []).filter(
    (g) =>
      !suchtext ||
      `${g.name} ${g.raum ?? ""} ${g.rolleText} ${(g.quelle.fields ?? []).map((f) => f.jsonPath).join(" ")}`
        .toLowerCase()
        .includes(suchtext),
  );

  return (
    <>
      <p className="ui-neben">
        FLUX schlägt vor, was ein Gerät ist und was seine Werte bedeuten. Nach dem Hinzufügen öffnet sich die Quelle,
        dort kannst du alles ändern. Gespeichert wird erst mit „Speichern“.
      </p>
      {fehler && <Hinweisbox art="fehler">Die Geräte konnten nicht geladen werden.</Hinweisbox>}
      {daten && (
        <>
          <input
            type="search"
            className="ui-eingabe ui-abstand"
            style={{ width: "100%" }}
            aria-label={`Gerät in ${SYSTEMNAME[system]} suchen`}
            placeholder={`${daten.geraete.length} Geräte durchsuchen`}
            value={suche}
            onChange={(e) => {
              setSuche(e.target.value);
              setSichtbar(10);
            }}
          />
          {geraete.slice(0, sichtbar).map((vorschlag) => (
            <div key={vorschlag.schluessel} className="ui-wahlzeile ha-zeile">
              <div>
                <b>{vorschlag.name}</b>
                <div className="ui-neben">
                  {[vorschlag.rolleText, vorschlag.raum].filter(Boolean).join(", ")}: {vorschlag.werte.join(", ")}
                </div>
                {vorschlag.hinweis && <div className="ui-neben">{vorschlag.hinweis}</div>}
              </div>
              {schon(vorschlag) ? (
                <span className="ui-neben" style={{ whiteSpace: "nowrap" }}>
                  schon in FLUX
                </span>
              ) : (
                <button type="button" className="ui-btn" onClick={() => onWahl(vorschlag.quelle)}>
                  Hinzufügen
                </button>
              )}
            </div>
          ))}
          {geraete.length === 0 && <div className="ui-leer">Kein passendes Gerät.</div>}
          {geraete.length > sichtbar && (
            <button type="button" className="ui-btn ui-abstand" onClick={() => setSichtbar(sichtbar + 30)}>
              Weitere anzeigen
            </button>
          )}
        </>
      )}
      {!daten && !fehler && <div className="ui-leer">Geräte werden geladen …</div>}
    </>
  );
}
