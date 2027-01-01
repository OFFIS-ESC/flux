// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Licht, Rollläden, Kontakte und Raumklima aus Home Assistant auswählen. Daraus wird eine einzige Quelle.

import { useCallback, useEffect, useState } from "react";
import { SYSTEMNAME, type SystemArt } from "./systeme/ausdruck";
import { Block } from "./systeme/gemeinsam";
import { Hinweisbox, type Rueckmeldung } from "./ui/Bausteine";
import { sende } from "./wpSteuerung";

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

const JA: Record<string, [string, string]> = { kontakt: ["offen", "geschlossen"], bewegung: ["Bewegung", "ruhig"] };

const zeige = (g: Geraet) =>
  JA[g.art] && /^(on|off)$/.test(g.wert)
    ? JA[g.art][g.wert === "on" ? 0 : 1]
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
  const P = `api/systeme/${system}/haus`;
  const name = SYSTEMNAME[system];
  const [d, setD] = useState<Stand | null>(null);
  const [wahl, setWahl] = useState<Set<string>>(new Set());
  const [suche, setSuche] = useState("");
  const [busy, setBusy] = useState(false);
  const [orte, setOrte] = useState<Record<string, Ort | "">>({});
  // Neue Fühler bekommen einen Vorschlag nach Name und Raum. Er steht sichtbar daneben und gilt erst mit dem Speichern.
  const nimm = useCallback((j: any) => {
    if (!Array.isArray(j?.geraete)) return;
    setD(j);
    setOrte(
      Object.fromEntries(
        j.geraete
          .filter((g: Geraet) => g.ortVorschlag)
          .map((g: Geraet) => [g.id, g.ort ?? (g.gewaehlt && j.eingerichtet ? "" : g.ortVorschlag)]),
      ),
    );

    setWahl(new Set(j.geraete.filter((g: Geraet) => g.gewaehlt).map((g: Geraet) => g.id)));
  }, []);

  useEffect(() => {
    fetch(P)
      .then((r) => r.json())
      .then(nimm)
      .catch(() => {
        /* die Seite zeigt den Ausfall schon an */
      });
  }, [nimm, P]);

  if (!d?.verbunden) return null;
  const setze = (ids: string[], an: boolean) =>
    setWahl((w) => {
      const x = new Set(w);
      for (const i of ids) {
        if (an) {
          x.add(i);
        } else {
          x.delete(i);
        }
      }

      return x;
    });

  const q = suche.trim().toLowerCase();
  const passt = (g: Geraet) => !q || `${g.name} ${g.geraet ?? ""} ${g.raum ?? ""} ${g.id}`.toLowerCase().includes(q);
  const vorher = new Set(d.geraete.filter((g) => g.gewaehlt).map((g) => g.id));
  const anders =
    !d.eingerichtet ||
    wahl.size !== vorher.size ||
    [...wahl].some((i) => !vorher.has(i)) ||
    d.geraete.some((g) => wahl.has(g.id) && g.ortVorschlag && (orte[g.id] ?? "") !== (g.ort ?? ""));

  const speichern = async () => {
    setBusy(true);
    const r = await sende(P, {
      geraete: [...wahl],
      orte: Object.fromEntries(Object.entries(orte).filter(([i]) => wahl.has(i))),
    });
    setBusy(false);
    if (r.ok) {
      nimm(r);
      fertig?.();
    }
    melde(
      r.ok
        ? { ok: true, text: "Gespeichert. Die Geräte erscheinen auf der Statusseite, in Regeln und bei den Kacheln." }
        : { ok: false, text: r.error ?? "Das hat nicht geklappt." },
    );
  };

  return (
    <Block
      titel="Licht, Rollläden und Räume"
      rechts={d.eingerichtet ? `${vorher.size} in FLUX` : "nicht eingerichtet"}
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
      {!d.geraete.length ? (
        <p className="ui-neben">{name} kennt keine passenden Geräte.</p>
      ) : (
        <>
          {!d.eingerichtet && (
            <p className="ui-neben">
              FLUX hat eine Auswahl vorbereitet. Was FLUX schon direkt anbindet, ist nicht vorgewählt.
            </p>
          )}
          <input
            type="search"
            className="ui-eingabe"
            style={{ width: "100%" }}
            aria-label="Gerät suchen"
            placeholder={`${d.geraete.length} Geräte durchsuchen`}
            value={suche}
            onChange={(e) => setSuche(e.target.value)}
          />
          {ARTEN.map(([art, titel, tipp]) => {
            const alle = d.geraete.filter((g) => g.art === art);
            const l = alle
              .filter(passt)
              .sort((a, b) => (a.raum ?? "~").localeCompare(b.raum ?? "~", "de") || a.name.localeCompare(b.name, "de"));
            const n = alle.filter((g) => wahl.has(g.id)).length;
            if (!l.length) return null;
            const ganz = l.every((g) => wahl.has(g.id));
            return (
              <details key={art} className="qu-mehr" open={!!q || undefined}>
                <summary>
                  {titel} ({n} von {alle.length})
                </summary>
                {tipp && <p className="ui-neben">{tipp}</p>}
                <button
                  type="button"
                  className="ui-btn"
                  disabled={busy}
                  onClick={() =>
                    setze(
                      l.map((g) => g.id),
                      !ganz,
                    )
                  }
                >
                  {ganz ? "Keine" : "Alle"}
                </button>
                {l.map((g) => (
                  <div key={g.id} className="ui-wahlzeile ha-zeile">
                    <div>
                      <b>{g.name}</b>
                      <div className="ui-neben">{[g.raum, zeige(g)].filter(Boolean).join(", ")}</div>
                    </div>
                    <div className="ui-reihe" style={{ flexWrap: "nowrap" }}>
                      {g.ortVorschlag && wahl.has(g.id) && (
                        <select
                          className="ui-auswahl"
                          aria-label={`Wo misst ${g.name}?`}
                          value={orte[g.id] ?? ""}
                          disabled={busy}
                          onChange={(e) => setOrte({ ...orte, [g.id]: e.target.value as Ort | "" })}
                        >
                          <option value="">keine Angabe</option>
                          <option value="innen">Raum</option>
                          <option value="aussen">außen</option>
                        </select>
                      )}
                      <input
                        type="checkbox"
                        className="ha-haken"
                        aria-label={`${g.name} übernehmen`}
                        checked={wahl.has(g.id)}
                        disabled={busy}
                        onChange={(e) => setze([g.id], e.target.checked)}
                      />
                    </div>
                  </div>
                ))}
              </details>
            );
          })}
          {d.eingerichtet && wahl.size === 0 && (
            <Hinweisbox>
              Ohne Auswahl verschwinden diese Geräte aus FLUX. Regeln und Kacheln damit funktionieren dann nicht mehr.
            </Hinweisbox>
          )}
          <button
            type="button"
            className="ui-btn haupt ui-abstand"
            disabled={busy || !anders || (!d.eingerichtet && !wahl.size)}
            onClick={speichern}
          >
            {busy
              ? "Einen Moment …"
              : d.eingerichtet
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
