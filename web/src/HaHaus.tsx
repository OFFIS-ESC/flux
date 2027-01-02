// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Licht, Rollläden, Kontakte und Raumklima aus Home Assistant auswählen. Daraus wird eine einzige Quelle.

import { useCallback, useEffect, useState } from "react";
import { SYSTEMNAME, type SystemArt } from "../../server/src/gemeinsam/systeme/ausdruck";
import { Block } from "./systeme/gemeinsam";
import { Hinweisbox, type Rueckmeldung } from "./ui/Bausteine";
import { sende } from "./rahmen/server";

type Ort = "innen" | "aussen";

interface Geraet {
  id: string;
  name: string;
  geraet: string | null;
  raum: string | null;
  art: string;
  wert: string;
  gewaehlt: boolean;
  ort?: Ort | null;
  ortVorschlag?: Ort;
}

interface Stand {
  verbunden: boolean;
  eingerichtet: boolean;
  geraete: Geraet[];
}

const ARTEN: Array<[string, string, string?]> = [
  ["licht", "Licht"],
  ["rollladen", "Rollläden"],
  [
    "schalter",
    "Schalter",
    "Wähle nur, was FLUX wirklich schalten darf. Manche Schalter dort sind Einstellungen und keine Geräte.",
  ],
  ["kontakt", "Türen und Fenster"],
  ["bewegung", "Bewegung"],
  ["heizung", "Thermostate", "FLUX zeigt Temperatur und Sollwert, verstellt sie aber nicht."],
  [
    "temperatur",
    "Temperatur",
    "Vorgeschlagen ist, was dort einem Raum zugeordnet ist. Prüfe, ob FLUX Räume und Außenfühler richtig einordnet.",
  ],
  ["feuchte", "Luftfeuchte"],
];

const WERT: Record<string, string> = {
  on: "an",
  off: "aus",
  open: "offen",
  closed: "geschlossen",
  opening: "öffnet",
  closing: "schließt",
  heat: "heizt",
  auto: "Automatik",
  unavailable: "nicht verfügbar",
  unknown: "unbekannt",
};

const JA_NEIN: Record<string, [string, string]> = {
  kontakt: ["offen", "geschlossen"],
  bewegung: ["Bewegung", "ruhig"],
};

const zeige = (g: Geraet) =>
  JA_NEIN[g.art] && /^(on|off)$/.test(g.wert)
    ? JA_NEIN[g.art][g.wert === "on" ? 0 : 1]
    : (WERT[g.wert] ?? g.wert.replace(".", ","));

export function HaHaus({
  system,
  melde,
  fertig,
}: {
  system: SystemArt;
  melde: (m: Rueckmeldung) => void;
  fertig?: () => void;
}) {
  const PFAD = `api/systeme/${system}/haus`;
  const name = SYSTEMNAME[system];
  const [stand, setStand] = useState<Stand | null>(null);
  const [wahl, setWahl] = useState<Set<string>>(new Set());
  const [suche, setSuche] = useState("");
  const [busy, setBusy] = useState(false);
  const [orte, setOrte] = useState<Record<string, Ort | "">>({});
  // Neue Fühler bekommen einen Vorschlag nach Name und Raum. Er steht sichtbar daneben und gilt erst mit dem Speichern.
  const nimm = useCallback((daten: any) => {
    if (!Array.isArray(daten?.geraete)) return;
    setStand(daten);
    setOrte(
      Object.fromEntries(
        daten.geraete
          .filter((g: Geraet) => g.ortVorschlag)
          .map((g: Geraet) => [g.id, g.ort ?? (g.gewaehlt && daten.eingerichtet ? "" : g.ortVorschlag)]),
      ),
    );

    setWahl(new Set(daten.geraete.filter((g: Geraet) => g.gewaehlt).map((g: Geraet) => g.id)));
  }, []);

  useEffect(() => {
    fetch(PFAD)
      .then((r) => r.json())
      .then(nimm)
      .catch(() => {
        /* die Seite zeigt den Ausfall schon an */
      });
  }, [nimm, PFAD]);

  if (!stand?.verbunden) return null;
  const setze = (ids: string[], aktiv: boolean) =>
    setWahl((bisherige) => {
      const neu = new Set(bisherige);
      for (const i of ids) {
        if (aktiv) {
          neu.add(i);
        } else {
          neu.delete(i);
        }
      }

      return neu;
    });

  const suchtext = suche.trim().toLowerCase();
  const passt = (g: Geraet) =>
    !suchtext || `${g.name} ${g.geraet ?? ""} ${g.raum ?? ""} ${g.id}`.toLowerCase().includes(suchtext);
  const vorher = new Set(stand.geraete.filter((g) => g.gewaehlt).map((g) => g.id));
  const anders =
    !stand.eingerichtet ||
    wahl.size !== vorher.size ||
    [...wahl].some((i) => !vorher.has(i)) ||
    stand.geraete.some((g) => wahl.has(g.id) && g.ortVorschlag && (orte[g.id] ?? "") !== (g.ort ?? ""));

  const speichern = async () => {
    setBusy(true);
    const ergebnis = await sende(PFAD, {
      geraete: [...wahl],
      orte: Object.fromEntries(Object.entries(orte).filter(([i]) => wahl.has(i))),
    });
    setBusy(false);
    if (ergebnis.ok) {
      nimm(ergebnis);
      fertig?.();
    }
    melde(
      ergebnis.ok
        ? { ok: true, text: "Gespeichert. Die Geräte erscheinen auf der Statusseite, in Regeln und bei den Kacheln." }
        : { ok: false, text: ergebnis.error ?? "Das hat nicht geklappt." },
    );
  };

  return (
    <Block
      titel="Licht, Rollläden und Räume"
      rechts={stand.eingerichtet ? `${vorher.size} in FLUX` : "nicht eingerichtet"}
      info={
        <>
          <p>
            Hierüber kommen Geräte von Homematic, Hue, Zigbee, Matter und anderen nach FLUX, die {name} schon kennt. Sie
            erscheinen auf der Statusseite, als Kacheln, in Regeln und im Urlaubsmodus.
          </p>
          <p>
            Gelesen und geschaltet wird nur, was du auswählst. Schlösser, Alarmanlagen, Garagen und Tore stehen nicht
            zur Wahl.
          </p>
        </>
      }
    >
      {!stand.geraete.length ? (
        <p className="ui-neben">{name} kennt keine passenden Geräte.</p>
      ) : (
        <>
          {!stand.eingerichtet && (
            <p className="ui-neben">
              FLUX hat eine Auswahl vorbereitet. Was FLUX schon direkt anbindet, ist nicht vorgewählt.
            </p>
          )}
          <input
            type="search"
            className="ui-eingabe"
            style={{ width: "100%" }}
            aria-label="Gerät suchen"
            placeholder={`${stand.geraete.length} Geräte durchsuchen`}
            value={suche}
            onChange={(e) => setSuche(e.target.value)}
          />
          {ARTEN.map(([art, titel, tipp]) => {
            const alle = stand.geraete.filter((g) => g.art === art);
            const geraete = alle
              .filter(passt)
              .sort((a, b) => (a.raum ?? "~").localeCompare(b.raum ?? "~", "de") || a.name.localeCompare(b.name, "de"));
            const anzahl = alle.filter((g) => wahl.has(g.id)).length;
            if (!geraete.length) return null;
            const ganz = geraete.every((g) => wahl.has(g.id));
            return (
              <details key={art} className="qu-mehr" open={!!suchtext || undefined}>
                <summary>
                  {titel} ({anzahl} von {alle.length})
                </summary>
                {tipp && <p className="ui-neben">{tipp}</p>}
                <button
                  type="button"
                  className="ui-btn"
                  disabled={busy}
                  onClick={() =>
                    setze(
                      geraete.map((g) => g.id),
                      !ganz,
                    )
                  }
                >
                  {ganz ? "Keine" : "Alle"}
                </button>
                {geraete.map((geraet) => (
                  <div key={geraet.id} className="ui-wahlzeile ha-zeile">
                    <div>
                      <b>{geraet.name}</b>
                      <div className="ui-neben">{[geraet.raum, zeige(geraet)].filter(Boolean).join(", ")}</div>
                    </div>
                    <div className="ui-reihe" style={{ flexWrap: "nowrap" }}>
                      {geraet.ortVorschlag && wahl.has(geraet.id) && (
                        <select
                          className="ui-auswahl"
                          aria-label={`Wo misst ${geraet.name}?`}
                          value={orte[geraet.id] ?? ""}
                          disabled={busy}
                          onChange={(e) => setOrte({ ...orte, [geraet.id]: e.target.value as Ort | "" })}
                        >
                          <option value="">keine Angabe</option>
                          <option value="innen">Raum</option>
                          <option value="aussen">außen</option>
                        </select>
                      )}
                      <input
                        type="checkbox"
                        className="ha-haken"
                        aria-label={`${geraet.name} übernehmen`}
                        checked={wahl.has(geraet.id)}
                        disabled={busy}
                        onChange={(e) => setze([geraet.id], e.target.checked)}
                      />
                    </div>
                  </div>
                ))}
              </details>
            );
          })}
          {stand.eingerichtet && wahl.size === 0 && (
            <Hinweisbox>
              Ohne Auswahl verschwinden diese Geräte aus FLUX. Regeln und Kacheln damit funktionieren dann nicht mehr.
            </Hinweisbox>
          )}
          <button
            type="button"
            className="ui-btn haupt ui-abstand"
            disabled={busy || !anders || (!stand.eingerichtet && !wahl.size)}
            onClick={speichern}
          >
            {busy
              ? "Einen Moment …"
              : stand.eingerichtet
                ? "Auswahl speichern"
                : wahl.size === 1
                  ? "Ein Gerät übernehmen"
                  : `${wahl.size} Geräte übernehmen`}
          </button>
        </>
      )}
    </Block>
  );
}
