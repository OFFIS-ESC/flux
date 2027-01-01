// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Welche Räume werden beheizt oder gekühlt? Zur Wahl steht, was FLUX schon kennt: die eigene Raumliste und die Räume
// der Zentralen mit ihren Thermostaten und Fühlern.

import { useCallback, useEffect, useState } from "react";
import { RaumFuehler } from "./AnlageMesswerte";
import { Aussenflaechen, HuelleUebersicht } from "./AnlageHuelle";
import { Angaben, TeilFormular, type Setze } from "./AnlageTeile";
import { grad, nf } from "./chartUtils";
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
} from "./anlage/modell";
import type { AnlageStand } from "./anlageStand";
import { Haken } from "./ui/Formular";
import { Karte, Klappzeile } from "./ui/Bausteine";
import { Abschnitt } from "./AnlageTeile";
import { normLeistung } from "./anlage/heizkoerper";
import { sende } from "./wpSteuerung";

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
export function useRaumVorschlaege(a: Anlage | null): {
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

  const da = new Set(
    (a ? a.teile : []).filter((t) => t.art === "raum").flatMap((t) => [t.name.toLowerCase(), ...(t.fuehler ?? [])]),
  );
  const ex = new Set(
    (a ? extern : []).filter((r) => gehoertExtern(a!, r) || externVerworfen(a!, r)).map((r) => r.name.toLowerCase()),
  );
  return {
    alle,
    extern,
    offen: alle.filter(
      (r) => !ex.has(r.name.toLowerCase()) && !da.has(r.name.toLowerCase()) && !r.geraete.some((g) => da.has(g)),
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
function Heizflaechen({ t, setze }: { t: Teil; setze: Setze }) {
  const l = t.heizflaechen ?? [];
  const neu = (f: (l: Heizflaeche[]) => Heizflaeche[]) =>
    setze((a) => aendere(a, t.id, { heizflaechen: f(a.teile.find((x) => x.id === t.id)?.heizflaechen ?? []) }));

  return (
    <Abschnitt
      titel="Heizflächen"
      zusatz={l.length ? l.map((h) => HEIZFLAECHEN[h.art].l).join(", ") : "womit wird geheizt?"}
    >
      {l.map((h, i) => {
        const n = l.filter((x) => x.art === h.art);
        return (
          <div key={h.id} className="an-heizflaeche">
            <div className="ui-wahlzeile">
              <b>
                {HEIZFLAECHEN[h.art].l}
                {n.length > 1 ? ` ${n.indexOf(h) + 1}` : ""}
              </b>
              <button
                type="button"
                className="ui-btn"
                aria-label={`${HEIZFLAECHEN[h.art].l} ${i + 1} entfernen`}
                onClick={() => {
                  if (
                    !Object.keys(h.werte).length ||
                    window.confirm(`${HEIZFLAECHEN[h.art].l} mit allen Angaben entfernen?`)
                  ) {
                    neu((x) => x.filter((y) => y.id !== h.id));
                  }
                }}
              >
                Entfernen
              </button>
            </div>
            <Angaben
              liste={heizFelder(h)}
              werte={h.werte}
              onChange={(werte) => neu((x) => x.map((y) => (y.id === h.id ? { ...y, werte } : y)))}
            />
            {h.art === "heizkoerper" && (
              <NachMass
                h={h}
                setze={(leistung) =>
                  neu((x) => x.map((y) => (y.id === h.id ? { ...y, werte: { ...y.werte, leistung } } : y)))
                }
              />
            )}
          </div>
        );
      })}
      <div className="ui-reihe ui-abstand">
        <select
          className="ui-auswahl"
          aria-label={`Heizfläche in ${t.name} hinzufügen`}
          value=""
          onChange={(e) => {
            const art = e.target.value as HeizflaechenArt;
            if (art) neu((x) => [...x, { id: neueId("hf"), art, werte: {} }]);
          }}
        >
          <option value="">{l.length ? "Weitere hinzufügen …" : "Auswählen …"}</option>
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
function NachMass({ h, setze }: { h: Heizflaeche; setze: (watt: number) => void }) {
  const n = normLeistung(h.werte);
  const da = typeof h.werte.leistung === "number" ? h.werte.leistung : null;
  if (!n) {
    return h.werte.bauart == null && da == null ? (
      <p className="ui-neben">
        Kein Datenblatt? Wähle die Bauart und trage die Maße ein, dann schlägt FLUX die Leistung vor.
      </p>
    ) : null;
  }

  if (n.watt == null) {
    return da == null ? (
      <p className="ui-neben">
        Für einen Vorschlag aus den Maßen {n.fehlt.includes(" und ") || n.fehlt.startsWith("Maße") ? "fehlen" : "fehlt"}{" "}
        noch: {n.fehlt}.
      </p>
    ) : null;
  }

  if (da != null && Math.abs(da / n.watt - 1) < 0.02) {
    return (
      <p className="ui-neben">Leistung nach Maß geschätzt. Steht sie im Datenblatt, trage besser diesen Wert ein.</p>
    );
  }

  return (
    <div className="ui-wahlzeile">
      <div>
        Nach Maß etwa <b>{nf(n.watt, 0)} W</b>
        <div className="ui-neben">Richtwert bei 75/65/20 °C{da != null ? `, eingetragen sind ${nf(da, 0)} W` : ""}</div>
      </div>
      <button type="button" className="ui-btn" onClick={() => setze(n.watt)}>
        Übernehmen
      </button>
    </div>
  );
}

// Räume nach Geschoss, jeder mit Maßen, Heizflächen, Messwerten und dem, was ihn versorgt.
export function RaumListe({
  s,
  a,
  offenId,
  onWeg,
}: {
  s: AnlageStand;
  a: Anlage;
  offenId?: string | null;
  onWeg?: () => void;
}) {
  const da = a.teile.filter((t) => t.art === "raum");
  const g = nachGeschoss(da);
  const m2 = da.reduce((n, t) => n + (typeof t.werte.flaeche === "number" ? t.werte.flaeche : 0), 0);
  if (!da.length) return null;
  return (
    <>
      <Karte titel="Räume" zusatz={`${da.length}${m2 ? `, zusammen ${nf(m2, 0)} m²` : ""}`}>
        {/* Eine flache Liste, damit ein Raum beim Wechsel des Geschosses aufgeklappt bleibt. */}
        {g.flatMap((x) => [
          ...(g.length > 1 || x.geschoss !== "Ohne Geschoss"
            ? [
                <h4 key={`g:${x.geschoss}`} className="ui-zwischentitel">
                  {x.geschoss}
                </h4>,
              ]
            : []),
          ...x.raeume.map((t) => {
            const v = aktiv(a).filter((y) => y.ziele.some((z) => z.zu === t.id));
            return (
              <div key={t.id} id={`teil-${t.id}`}>
                <Klappzeile
                  key={offenId === t.id ? "auf" : "zu"}
                  auf={offenId === t.id}
                  ruht={t.status === "stillgelegt"}
                  name={t.name}
                  neben={[
                    raumText(t),
                    v.length ? `an ${v.map((y) => y.name).join(", ")}` : "noch an keinem Heizkreis",
                    !t.fuehler?.length && "ohne Messwerte",
                  ]
                    .filter(Boolean)
                    .join(", ")}
                >
                  <TeilFormular
                    a={a}
                    t={t}
                    setze={s.setze}
                    quellen={s.quellen}
                    onWeg={onWeg}
                    mitte={
                      <>
                        {t.werte.unbeheizt !== true && (
                          <>
                            <Aussenflaechen a={a} t={t} setze={s.setze} />
                            <Heizflaechen t={t} setze={s.setze} />
                          </>
                        )}
                        <RaumFuehler t={t} s={s} />
                      </>
                    }
                  />
                </Klappzeile>
              </div>
            );
          }),
        ])}
      </Karte>
      <HuelleUebersicht a={a} />
    </>
  );
}

// Räume aus Home Assistant, Homematic und anderen Systemen. Dort heißen sie oft anders, deshalb ordnet der Nutzer jeden
// zu.
function ExterneRaeume({ s, a, extern }: { s: AnlageStand; a: Anlage; extern: ExternerRaum[] }) {
  const [wahl, setWahl] = useState<Record<string, string>>({});
  if (!extern.length) return null;
  const raeume = aktiv(a).filter((t) => t.art === "raum");
  const gleich = (r: ExternerRaum) => raeume.find((t) => t.name.toLowerCase() === r.name.toLowerCase());
  const offen = extern.filter((r) => !gehoertExtern(a, r) && !externVerworfen(a, r));
  const fertig = extern.filter((r) => gehoertExtern(a, r));
  const weg = extern.filter((r) => externVerworfen(a, r) && !gehoertExtern(a, r));
  const vor = (r: ExternerRaum) => wahl[externKey(r)] ?? gleich(r)?.id ?? (raeume.length ? "" : "neu");
  const bereit = offen.filter((r) => vor(r));
  const systeme = [...new Set(offen.map((r) => r.systemName))];
  const nimm = () => {
    s.setze((x) => bereit.reduce((n, r) => ordneRaumZu(n, r, vor(r)), x));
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
      {systeme.map((n) => (
        <div key={n}>
          <h4 className="ui-zwischentitel">{n}</h4>
          {offen
            .filter((r) => r.systemName === n)
            .map((r) => (
              <div key={externKey(r)} className="ui-wahlzeile">
                <div>
                  <b>{r.name}</b>
                  <div className="ui-neben">
                    {[werte(r), !wahl[externKey(r)] && gleich(r) && "gleicher Name in FLUX"]
                      .filter(Boolean)
                      .join(", ") || "ohne Messwerte"}
                  </div>
                </div>
                <select
                  className="ui-auswahl"
                  aria-label={`Welcher Raum ist ${r.name}?`}
                  value={vor(r)}
                  onChange={(e) => setWahl({ ...wahl, [externKey(r)]: e.target.value })}
                >
                  <option value="">bitte wählen</option>
                  {!gleich(r) && <option value="neu">als neuen Raum anlegen</option>}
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
                {r.name} <span className="ui-neben">({r.systemName})</span> ist <b>{gehoertExtern(a, r)!.name}</b>
              </div>
              <button type="button" className="ui-btn" onClick={() => s.setze((x) => loeseRaum(x, r))}>
                Lösen
              </button>
            </div>
          ))}
        </Abschnitt>
      )}
      {weg.length > 0 && (
        <Abschnitt titel="Nicht übernommen" zusatz={String(weg.length)}>
          {weg.map((r) => (
            <div key={externKey(r)} className="ui-wahlzeile">
              <div>
                {r.name} <span className="ui-neben">({r.systemName})</span>
              </div>
              <button
                type="button"
                className="ui-btn"
                onClick={() =>
                  s.setze((x) => ({ ...x, verworfen: x.verworfen.filter((y) => y !== `raum:${externKey(r)}`) }))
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
export function RaeumeSchritt({ s, a }: { s: AnlageStand; a: Anlage }) {
  const { offen: roh, alle, extern } = useRaumVorschlaege(a);
  const namenEx = new Set(extern.map((r) => r.name.toLowerCase()));
  const offen = roh.filter((r) => !namenEx.has(r.name.toLowerCase()));
  const [name, setName] = useState("");
  const da = aktiv(a).filter((t) => t.art === "raum");
  const mitWert = offen.filter((r) => r.geraete.length > 0);
  const dazu = (l: RaumVorschlag[]) => {
    s.setze((x) => l.reduce((n, r) => raumDazu(n, r.name, r.geraete), x));
    void merke(l.map((r) => r.name));
  };

  const eigener = () => {
    const n = name.trim().slice(0, 60);
    if (!n) return;
    if (!da.some((t) => t.name.toLowerCase() === n.toLowerCase())) {
      dazu([
        alle.find((r) => r.name.toLowerCase() === n.toLowerCase()) ?? {
          name: n,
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
      <RaumListe s={s} a={a} />
      <ExterneRaeume s={s} a={a} extern={extern} />
      <Karte
        titel={da.length ? "Weitere Räume" : "Welche Räume gibt es?"}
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
            <Haken an={false} label={r.name} onChange={() => dazu([r])} />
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
