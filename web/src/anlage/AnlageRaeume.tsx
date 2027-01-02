// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Welche Räume werden beheizt oder gekühlt? Zur Wahl steht, was FLUX schon kennt: die eigene Raumliste und die Räume
// der Zentralen mit ihren Thermostaten und Fühlern.

import { useCallback, useEffect, useState } from "react";
import { RaumFuehler } from "./AnlageMesswerte";
import { Aussenflaechen, HuelleUebersicht } from "./AnlageHuelle";
import { Angaben, TeilFormular, type Setze } from "./AnlageTeile";
import { grad, zahlText } from "../ui/chartUtils";
import {
  HEIZFLAECHEN,
  aendere,
  aktiv,
  externKey,
  externVerworfen,
  gehoertExtern,
  loeseRaum,
  ordneRaumZu,
  type ExternerRaum,
  heizFelder,
  nachGeschoss,
  neueId,
  raumDazu,
  raumText,
  type Anlage,
  type Heizflaeche,
  type HeizflaechenArt,
  type Teil,
} from "../../../server/src/gemeinsam/anlage/modell";
import type { AnlageStand } from "./anlageStand";
import { Haken } from "../ui/Formular";
import { Karte, Klappzeile } from "../ui/Bausteine";
import { Abschnitt } from "./AnlageTeile";
import { normLeistung } from "./heizkoerper";
import { sende } from "../rahmen/server";

export interface RaumVorschlag {
  name: string;
  geraete: string[];
  ist: number | null;
  soll: number | null;
  ventil: number | null;
}

const werte = (r: RaumVorschlag) =>
  [r.ist != null && grad(r.ist), r.soll != null && `Soll ${grad(r.soll)}`, r.ventil != null && `Ventil ${r.ventil} %`]
    .filter(Boolean)
    .join(", ");

// Räume zur Auswahl. `offen` sind die, zu denen noch nichts entschieden ist.
export function useRaumVorschlaege(anlage: Anlage | null): {
  offen: RaumVorschlag[];
  alle: RaumVorschlag[];
  extern: ExternerRaum[];
} {
  const [alle, setAlle] = useState<RaumVorschlag[]>([]);
  const [extern, setExtern] = useState<ExternerRaum[]>([]);
  const lade = useCallback(() => {
    fetch("api/anlage/fuehler")
      .then((r) => r.json())
      .then((j) => {
        setAlle(j.raeume ?? []);
        setExtern(j.extern ?? []);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    lade();
    const t = setInterval(lade, 30000);
    return () => clearInterval(t);
  }, [lade]);

  const vorhanden = new Set(
    (anlage ? anlage.teile : [])
      .filter((t) => t.art === "raum")
      .flatMap((t) => [t.name.toLowerCase(), ...(t.fuehler ?? [])]),
  );
  const externe = new Set(
    (anlage ? extern : [])
      .filter((r) => gehoertExtern(anlage!, r) || externVerworfen(anlage!, r))
      .map((r) => r.name.toLowerCase()),
  );
  return {
    alle,
    extern,
    offen: alle.filter(
      (r) =>
        !externe.has(r.name.toLowerCase()) &&
        !vorhanden.has(r.name.toLowerCase()) &&
        !r.geraete.some((g) => vorhanden.has(g)),
    ),
  };
}

// Neue Räume kommen auch in die Raumliste, aus der alle Geräte ihren Raum wählen.
export async function merke(namen: string[]): Promise<void> {
  try {
    const l: string[] = await (await fetch("api/rooms")).json();
    const k = new Set(l.map((x) => x.trim().toLowerCase()));
    const neu = namen.filter((n) => !k.has(n.toLowerCase()));
    if (Array.isArray(l) && neu.length) await sende("api/rooms", { rooms: [...l, ...neu] });
  } catch {
    /* Die Anlage ist trotzdem gespeichert */
  }
}

// Umbenannt: In der Raumliste ersetzt der neue Name den alten, außer ein Gerät steht noch unter dem alten.
export async function benenneInListe(alt: string, neu: string): Promise<void> {
  try {
    const [l, q] = (await Promise.all(["api/rooms", "api/sources"].map((u) => fetch(u).then((r) => r.json())))) as [
      string[],
      Array<{ room?: string }>,
    ];
    if (!Array.isArray(l) || !Array.isArray(q)) return;
    const gleich = (x: string | undefined, y: string) => x?.trim().toLowerCase() === y.toLowerCase();
    const rest = q.some((s) => gleich(s.room, alt)) ? l : l.filter((x) => !gleich(x, alt));
    await sende("api/rooms", { rooms: rest.some((x) => gleich(x, neu)) ? rest : [...rest, neu] });
  } catch {
    /* Die Anlage ist trotzdem gespeichert */
  }
}

// Womit wird der Raum geheizt? Mehreres nebeneinander ist möglich.
function Heizflaechen({ teil, setze }: { teil: Teil; setze: Setze }) {
  const heizflaechen = teil.heizflaechen ?? [];
  const neu = (f: (l: Heizflaeche[]) => Heizflaeche[]) =>
    setze((a) => aendere(a, teil.id, { heizflaechen: f(a.teile.find((x) => x.id === teil.id)?.heizflaechen ?? []) }));

  return (
    <Abschnitt
      titel="Heizflächen"
      zusatz={heizflaechen.length ? heizflaechen.map((h) => HEIZFLAECHEN[h.art].l).join(", ") : "womit wird geheizt?"}
    >
      {heizflaechen.map((heizflaeche, i) => {
        const gleichartige = heizflaechen.filter((x) => x.art === heizflaeche.art);
        return (
          <div key={heizflaeche.id} className="an-heizflaeche">
            <div className="ui-wahlzeile">
              <b>
                {HEIZFLAECHEN[heizflaeche.art].l}
                {gleichartige.length > 1 ? ` ${gleichartige.indexOf(heizflaeche) + 1}` : ""}
              </b>
              <button
                type="button"
                className="ui-btn"
                aria-label={`${HEIZFLAECHEN[heizflaeche.art].l} ${i + 1} entfernen`}
                onClick={() => {
                  if (
                    !Object.keys(heizflaeche.werte).length ||
                    window.confirm(`${HEIZFLAECHEN[heizflaeche.art].l} mit allen Angaben entfernen?`)
                  ) {
                    neu((x) => x.filter((y) => y.id !== heizflaeche.id));
                  }
                }}
              >
                Entfernen
              </button>
            </div>
            <Angaben
              liste={heizFelder(heizflaeche)}
              werte={heizflaeche.werte}
              onChange={(werte) => neu((x) => x.map((y) => (y.id === heizflaeche.id ? { ...y, werte } : y)))}
            />
            {heizflaeche.art === "heizkoerper" && (
              <NachMass
                heizflaeche={heizflaeche}
                setze={(leistung) =>
                  neu((x) => x.map((y) => (y.id === heizflaeche.id ? { ...y, werte: { ...y.werte, leistung } } : y)))
                }
              />
            )}
          </div>
        );
      })}
      <div className="ui-reihe ui-abstand">
        <select
          className="ui-auswahl"
          aria-label={`Heizfläche in ${teil.name} hinzufügen`}
          value=""
          onChange={(e) => {
            const art = e.target.value as HeizflaechenArt;
            if (art) neu((x) => [...x, { id: neueId("hf"), art, werte: {} }]);
          }}
        >
          <option value="">{heizflaechen.length ? "Weitere hinzufügen …" : "Auswählen …"}</option>
          {Object.entries(HEIZFLAECHEN).map(([k, x]) => (
            <option key={k} value={k}>
              {x.l}
            </option>
          ))}
        </select>
      </div>
    </Abschnitt>
  );
}

// Kein Datenblatt? Dann schätzt FLUX die Leistung aus den Maßen.
function NachMass({ heizflaeche, setze }: { heizflaeche: Heizflaeche; setze: (watt: number) => void }) {
  const norm = normLeistung(heizflaeche.werte);
  const angegeben = typeof heizflaeche.werte.leistung === "number" ? heizflaeche.werte.leistung : null;
  if (!norm) {
    return heizflaeche.werte.bauart == null && angegeben == null ? (
      <p className="ui-neben">
        Kein Datenblatt? Wähle die Bauart und trage die Maße ein, dann schlägt FLUX die Leistung vor.
      </p>
    ) : null;
  }

  if (norm.watt == null) {
    return angegeben == null ? (
      <p className="ui-neben">
        Für einen Vorschlag aus den Maßen{" "}
        {norm.fehlt.includes(" und ") || norm.fehlt.startsWith("Maße") ? "fehlen" : "fehlt"} noch: {norm.fehlt}.
      </p>
    ) : null;
  }

  if (angegeben != null && Math.abs(angegeben / norm.watt - 1) < 0.02) {
    return (
      <p className="ui-neben">Leistung nach Maß geschätzt. Steht sie im Datenblatt, trage besser diesen Wert ein.</p>
    );
  }

  return (
    <div className="ui-wahlzeile">
      <div>
        Nach Maß etwa <b>{zahlText(norm.watt, 0)} W</b>
        <div className="ui-neben">
          Richtwert bei 75/65/20 °C{angegeben != null ? `, eingetragen sind ${zahlText(angegeben, 0)} W` : ""}
        </div>
      </div>
      <button type="button" className="ui-btn" onClick={() => setze(norm.watt)}>
        Übernehmen
      </button>
    </div>
  );
}

// Räume nach Geschoss, jeder mit Maßen, Heizflächen, Messwerten und dem, was ihn versorgt.
export function RaumListe({
  stand,
  anlage,
  offenId,
  onWeg,
}: {
  stand: AnlageStand;
  anlage: Anlage;
  offenId?: string | null;
  onWeg?: () => void;
}) {
  const raeume = anlage.teile.filter((t) => t.art === "raum");
  const geschosse = nachGeschoss(raeume);
  const quadratmeter = raeume.reduce((n, t) => n + (typeof t.werte.flaeche === "number" ? t.werte.flaeche : 0), 0);
  if (!raeume.length) return null;
  return (
    <>
      <Karte
        titel="Räume"
        zusatz={`${raeume.length}${quadratmeter ? `, zusammen ${zahlText(quadratmeter, 0)} m²` : ""}`}
      >
        {/* Eine flache Liste, damit ein Raum beim Wechsel des Geschosses aufgeklappt bleibt. */}
        {geschosse.flatMap((eintrag) => [
          ...(geschosse.length > 1 || eintrag.geschoss !== "Ohne Geschoss"
            ? [
                <h4 key={`g:${eintrag.geschoss}`} className="ui-zwischentitel">
                  {eintrag.geschoss}
                </h4>,
              ]
            : []),
          ...eintrag.raeume.map((teil) => {
            const versorger = aktiv(anlage).filter((y) => y.ziele.some((z) => z.zu === teil.id));
            return (
              <div key={teil.id} id={`teil-${teil.id}`}>
                <Klappzeile
                  key={offenId === teil.id ? "auf" : "zu"}
                  auf={offenId === teil.id}
                  ruht={teil.status === "stillgelegt"}
                  name={teil.name}
                  neben={[
                    raumText(teil),
                    versorger.length ? `an ${versorger.map((y) => y.name).join(", ")}` : "noch an keinem Heizkreis",
                    !teil.fuehler?.length && "ohne Messwerte",
                  ]
                    .filter(Boolean)
                    .join(", ")}
                >
                  <TeilFormular
                    anlage={anlage}
                    teil={teil}
                    setze={stand.setze}
                    quellen={stand.quellen}
                    onWeg={onWeg}
                    mitte={
                      <>
                        {teil.werte.unbeheizt !== true && (
                          <>
                            <Aussenflaechen anlage={anlage} teil={teil} setze={stand.setze} />
                            <Heizflaechen teil={teil} setze={stand.setze} />
                          </>
                        )}
                        <RaumFuehler teil={teil} stand={stand} />
                      </>
                    }
                  />
                </Klappzeile>
              </div>
            );
          }),
        ])}
      </Karte>
      <HuelleUebersicht anlage={anlage} />
    </>
  );
}

// Räume aus Home Assistant, Homematic und anderen Systemen. Dort heißen sie oft anders, deshalb ordnet der Nutzer jeden
// zu.
function ExterneRaeume({ stand, anlage, extern }: { stand: AnlageStand; anlage: Anlage; extern: ExternerRaum[] }) {
  const [wahl, setWahl] = useState<Record<string, string>>({});
  if (!extern.length) return null;
  const raeume = aktiv(anlage).filter((t) => t.art === "raum");
  const gleich = (r: ExternerRaum) => raeume.find((t) => t.name.toLowerCase() === r.name.toLowerCase());
  const offen = extern.filter((r) => !gehoertExtern(anlage, r) && !externVerworfen(anlage, r));
  const fertig = extern.filter((r) => gehoertExtern(anlage, r));
  const weg = extern.filter((r) => externVerworfen(anlage, r) && !gehoertExtern(anlage, r));
  const vor = (r: ExternerRaum) => wahl[externKey(r)] ?? gleich(r)?.id ?? (raeume.length ? "" : "neu");
  const bereit = offen.filter((r) => vor(r));
  const systeme = [...new Set(offen.map((r) => r.systemName))];
  const nimm = () => {
    stand.setze((x) => bereit.reduce((n, r) => ordneRaumZu(n, r, vor(r)), x));
    void merke(bereit.filter((r) => vor(r) === "neu").map((r) => r.name));
    setWahl({});
  };

  return (
    <Karte
      titel="Räume aus deinen Systemen"
      zusatz={offen.length ? `${offen.length} offen` : "alle zugeordnet"}
      info={
        <>
          <p>
            Home Assistant, Homematic und andere Systeme haben eigene Raumlisten, oft mit anderen Namen. Hier legst du
            fest, welcher Raum welcher ist: „WZ“ in Homematic und „Living room“ in Home Assistant können beide zum
            Wohnzimmer gehören.
          </p>
          <p>
            Thermostate und Fühler kommen gleich mit. Fügst du später Geräte aus Home Assistant hinzu, bekommen sie den
            Raumnamen aus FLUX. FLUX schlägt nur vor, gespeichert wird erst mit „Übernehmen“.
          </p>
        </>
      }
    >
      {systeme.map((systemname) => (
        <div key={systemname}>
          <h4 className="ui-zwischentitel">{systemname}</h4>
          {offen
            .filter((r) => r.systemName === systemname)
            .map((raum) => (
              <div key={externKey(raum)} className="ui-wahlzeile">
                <div>
                  <b>{raum.name}</b>
                  <div className="ui-neben">
                    {[werte(raum), !wahl[externKey(raum)] && gleich(raum) && "gleicher Name in FLUX"]
                      .filter(Boolean)
                      .join(", ") || "ohne Messwerte"}
                  </div>
                </div>
                <select
                  className="ui-auswahl"
                  aria-label={`Welcher Raum ist ${raum.name}?`}
                  value={vor(raum)}
                  onChange={(e) => setWahl({ ...wahl, [externKey(raum)]: e.target.value })}
                >
                  <option value="">bitte wählen</option>
                  {!gleich(raum) && <option value="neu">als neuen Raum anlegen</option>}
                  {raeume.length > 0 && (
                    <optgroup label="Ist dieser Raum">
                      {raeume.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <option value="weg">nicht übernehmen</option>
                </select>
              </div>
            ))}
        </div>
      ))}
      {offen.length > 0 && (
        <div className="ui-reihe ui-abstand">
          <button type="button" className="ui-btn haupt" disabled={!bereit.length} onClick={nimm}>
            {bereit.length ? `${bereit.length} ${bereit.length === 1 ? "Raum" : "Räume"} übernehmen` : "Übernehmen"}
          </button>
          {offen.some((r) => !vor(r)) && (
            <button
              type="button"
              className="ui-btn"
              onClick={() =>
                setWahl({
                  ...wahl,
                  ...Object.fromEntries(offen.filter((r) => !vor(r)).map((r) => [externKey(r), "neu"])),
                })
              }
            >
              Alle übrigen als neue Räume
            </button>
          )}
        </div>
      )}
      {fertig.length > 0 && (
        <Abschnitt titel="Schon zugeordnet" zusatz={String(fertig.length)}>
          {fertig.map((r) => (
            <div key={externKey(r)} className="ui-wahlzeile">
              <div>
                {r.name} <span className="ui-neben">({r.systemName})</span> ist <b>{gehoertExtern(anlage, r)!.name}</b>
              </div>
              <button type="button" className="ui-btn" onClick={() => stand.setze((x) => loeseRaum(x, r))}>
                Lösen
              </button>
            </div>
          ))}
        </Abschnitt>
      )}
      {weg.length > 0 && (
        <Abschnitt titel="Nicht übernommen" zusatz={String(weg.length)}>
          {weg.map((raum) => (
            <div key={externKey(raum)} className="ui-wahlzeile">
              <div>
                {raum.name} <span className="ui-neben">({raum.systemName})</span>
              </div>
              <button
                type="button"
                className="ui-btn"
                onClick={() =>
                  stand.setze((x) => ({ ...x, verworfen: x.verworfen.filter((y) => y !== `raum:${externKey(raum)}`) }))
                }
              >
                Doch zuordnen
              </button>
            </div>
          ))}
        </Abschnitt>
      )}
    </Karte>
  );
}

// Räume anlegen und Räume anderer Systeme zuordnen.
export function RaeumeSchritt({ stand, anlage }: { stand: AnlageStand; anlage: Anlage }) {
  const { offen: roh, alle, extern } = useRaumVorschlaege(anlage);
  const namenEx = new Set(extern.map((r) => r.name.toLowerCase()));
  const offen = roh.filter((r) => !namenEx.has(r.name.toLowerCase()));
  const [name, setName] = useState("");
  const teile = aktiv(anlage).filter((t) => t.art === "raum");
  const mitWert = offen.filter((r) => r.geraete.length > 0);
  const dazu = (l: RaumVorschlag[]) => {
    stand.setze((x) => l.reduce((n, r) => raumDazu(n, r.name, r.geraete), x));
    void merke(l.map((r) => r.name));
  };

  const eigener = () => {
    const bezeichnung = name.trim().slice(0, 60);
    if (!bezeichnung) return;
    if (!teile.some((t) => t.name.toLowerCase() === bezeichnung.toLowerCase())) {
      dazu([
        alle.find((r) => r.name.toLowerCase() === bezeichnung.toLowerCase()) ?? {
          name: bezeichnung,
          geraete: [],
          ist: null,
          soll: null,
          ventil: null,
        },
      ]);
    }

    setName("");
  };

  return (
    <>
      <RaumListe stand={stand} anlage={anlage} />
      <ExterneRaeume stand={stand} anlage={anlage} extern={extern} />
      <Karte
        titel={teile.length ? "Weitere Räume" : "Welche Räume gibt es?"}
        info={
          <>
            <p>Zur Wahl steht deine Raumliste, oder du trägst einen eigenen Namen ein.</p>
            <p>Klappe einen Raum auf, um Geschoss, Größe und Heizflächen einzutragen. Alles davon ist freiwillig.</p>
          </>
        }
        rechts={
          mitWert.length > 1 && (
            <button type="button" className="ui-btn haupt" onClick={() => dazu(mitWert)}>
              Alle {mitWert.length} mit Messwerten
            </button>
          )
        }
      >
        {[...mitWert, ...offen.filter((r) => !r.geraete.length)].map((r) => (
          <div key={r.name} className="an-ziel">
            <Haken aktiv={false} label={r.name} onChange={() => dazu([r])} />
            <span className="ui-neben">{r.geraete.length ? werte(r) || "gerade kein Wert" : ""}</span>
          </div>
        ))}
        <div className="ui-reihe ui-abstand">
          <input
            className="ui-eingabe"
            style={{ flex: "1 1 180px", maxWidth: 280 }}
            aria-label="Anderer Raum"
            placeholder="Anderer Raum"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") eigener();
            }}
          />
          <button type="button" className="ui-btn" disabled={!name.trim()} onClick={eigener}>
            Hinzufügen
          </button>
        </div>
      </Karte>
    </>
  );
}
