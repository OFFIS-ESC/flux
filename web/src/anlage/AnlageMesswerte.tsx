// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Quellen und aktuelle Werte für die Seite „Anlage“.

import { istSystem, SYSTEMNAME, type SystemArt } from "../../../server/src/gemeinsam/systeme/ausdruck";
import { Abschnitt } from "./AnlageTeile";
import { messwertText } from "../ui/chartUtils";
import { useCallback, useEffect, useState } from "react";
import { aendere, type Anlage, type Teil } from "../../../server/src/gemeinsam/anlage/modell";
import {
  belegung,
  fehlendeWerte,
  freieFelder,
  freieVerbindungen,
  hauptQuelle,
  kannErgaenzen,
  leistungsQuellen,
  loeseZusatz,
  ordneZu,
  quelleFuer,
  ruht,
  verknuepfe,
  zaehle,
  type Belegung,
  type Stelle,
  type Wahl,
} from "./messstellen";
import type { AnlageStand } from "./anlageStand";
import { EntitaetFeld, useHa, type Entitaet } from "../systeme/HaEntitaet";
import { netzKonflikt, type Quelle } from "../quellen/quellenModell";
import type { SourceStatus } from "../types";
import { Hinweisbox, Karte } from "../ui/Bausteine";
import { sende } from "../rahmen/server";

export interface Messdaten {
  quellen: Quelle[] | null;
  ha: SystemArt[];
  wert: (b: Belegung) => string;
  aendere: (
    f: (l: Quelle[]) => { quellen: Quelle[]; neu?: string } | { fehler: string },
  ) => Promise<{ ok: boolean; neu?: string; error?: string }>;
}

const text = (v: number | boolean | string, e = "") => messwertText(v, e, e === "W" ? 0 : 1);

// Quellen und ihre aktuellen Werte laden und aktuell halten.
export function useMessdaten(): Messdaten {
  const [quellen, setQuellen] = useState<Quelle[] | null>(null);
  const [stand, setStand] = useState<SourceStatus[]>([]);
  const [ha, setHa] = useState<SystemArt[]>([]);
  const lade = useCallback(async () => {
    try {
      const r = await fetch("api/sources");
      const l = await r.json();
      if (r.ok && Array.isArray(l)) setQuellen(l);
    } catch {
      /* die Seite bleibt ohne Messwerte nutzbar */
    }
  }, []);

  useEffect(() => {
    void lade();
    fetch("api/systeme")
      .then((r) => r.json())
      .then((j) => setHa((j.systeme ?? []).filter((x: any) => x.lesen.an).map((x: any) => x.art)))
      .catch(() => {});
    const werte = () =>
      fetch("api/state")
        .then((r) => r.json())
        .then((j) => {
          if (Array.isArray(j.sources)) setStand(j.sources);
        })
        .catch(() => {});

    void werte();
    const wecker = setInterval(werte, 10_000);
    return () => clearInterval(wecker);
  }, [lade]);

  const wert = (b: Belegung) => {
    const q = b.quelle;
    const s = q && (stand.find((x) => x.key === q.id) ?? stand.find((x) => x.key === q.subordinateOf));
    if (!s || !b.feld) return "";
    if (s.lastSuccess == null || (s.lastError && Date.now() - s.lastSuccess > s.intervalSec * 4000)) {
      return "keine Antwort";
    }
    const v = s.values.find((x) => x.label === (s.key === q!.id ? b.feld!.label : `${q!.label}: ${b.feld!.label}`));
    return !v || (b.stelle.typ === "string" && /^\d+$/.test(String(v.value))) ? "" : text(v.value, v.unit);
  };

  // Immer auf dem gespeicherten Stand arbeiten, nie auf einer alten Kopie dieser Seite.
  const aendere: Messdaten["aendere"] = async (umbau) => {
    try {
      const antwort = await fetch("api/sources");
      const aktuelle = await antwort.json();
      if (!antwort.ok || !Array.isArray(aktuelle)) throw 0;
      const neu = umbau(aktuelle);
      if ("fehler" in neu) return { ok: false, error: neu.fehler };
      const konflikt = netzKonflikt(neu.quellen);
      if (konflikt) return { ok: false, error: konflikt };
      const ergebnis = await sende("api/sources", { sources: neu.quellen });
      if (!ergebnis.ok) return { ok: false, error: ergebnis.error };
      await lade();
      return { ok: true, neu: neu.neu };
    } catch {
      return { ok: false, error: "FLUX ist nicht erreichbar." };
    }
  };

  return { quellen, ha, wert, aendere };
}

// Übergabe an die Seite „Quellen“: eine bestehende öffnen oder eine neue für ein Gerät beginnen.
export const UEBERGABE = "fluxVerbindung";

const gehe = (x: { id: string } | { neu: Quelle; teil: string }) => {
  window.sessionStorage.setItem(UEBERGABE, JSON.stringify(x));
  window.location.hash = "#/quellen";
};

function Zuordnen({
  anlage,
  teil,
  belegung,
  daten,
  stand,
  onZu,
}: {
  anlage: Anlage;
  teil: Teil;
  belegung: Belegung;
  daten: Messdaten;
  stand: AnlageStand;
  onZu: () => void;
}) {
  const [ent, setEnt] = useState("");
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState("");
  const alle = daten.quellen!;
  const stelle = belegung.stelle;
  const haupt = hauptQuelle(teil, alle);
  const [gewaehlt, setSystem] = useState<SystemArt | null>(null);
  const fest = haupt && istSystem(haupt.connection) ? haupt.connection : null;
  const system = fest ?? gewaehlt ?? daten.ha[0] ?? "homeassistant";
  const sensor = useHa(system).d?.entitaeten.find((e) => e.id === ent.trim());
  const felder = freieFelder(teil, stelle, alle);
  const strom = stelle.metric === "power" && haupt ? leistungsQuellen(anlage, teil, alle) : [];
  const mitHa =
    (fest ? daten.ha.includes(fest) : daten.ha.length > 0) &&
    (!haupt
      ? !!quelleFuer(teil)
      : !!fest || stelle.metric === "power" || stelle.metric === "energyTotal" || kannErgaenzen(haupt, stelle));

  const ergaenzt =
    !!haupt &&
    belegung.quelle?.id === haupt.id &&
    !fest &&
    !!belegung.feld &&
    !!haupt.haZusatz?.includes(belegung.feld);
  const nimm = async (w: Wahl) => {
    setBusy(true);
    setFehler("");
    const r = await daten.aendere((l) => ordneZu(l, teil, stelle, w));
    setBusy(false);
    if (!r.ok) return setFehler(r.error ?? "Das hat nicht geklappt.");
    if (r.neu && !haupt) stand.setze((x) => verknuepfe(x, teil.id, r.neu!));
    onZu();
  };

  const passt = (entitaet: Entitaet) => {
    if (stelle.typ === "bool") return /^(on|off)$/.test(entitaet.wert);
    if (stelle.typ === "string") return !entitaet.einheit;
    return (
      (!stelle.einheit && !stelle.auch) ||
      [
        stelle.einheit,
        ...(stelle.auch ?? []),
        ...(stelle.einheit === "W" ? ["kW"] : stelle.einheit === "kWh" ? ["Wh", "MWh"] : []),
      ].includes(entitaet.einheit)
    );
  };

  return (
    <div className="an-zuordnen">
      {fehler && <Hinweisbox art="fehler">{fehler}</Hinweisbox>}
      {(felder.length > 0 || strom.length > 0) && (
        <select
          className="ui-auswahl"
          aria-label={`${stelle.l} kommt von`}
          value=""
          disabled={busy}
          onChange={(e) => {
            const [k, q, i] = JSON.parse(e.target.value);
            void nimm(k === "feld" ? { art: "feld", quelle: q, feld: i } : { art: "leistung", quelle: q });
          }}
        >
          <option value="">Vorhandenen Wert wählen …</option>
          {felder.map((f) => (
            <option key={`${f.quelle.id}${f.i}`} value={JSON.stringify(["feld", f.quelle.id, f.i])}>
              {f.feld.label || f.feld.jsonPath} ({f.quelle.label})
            </option>
          ))}
          {strom.map((q) => (
            <option key={q.id} value={JSON.stringify(["leistung", q.id])}>
              Stromzähler „{q.label}“
            </option>
          ))}
        </select>
      )}
      {mitHa && (
        <>
          {!fest && daten.ha.length > 1 && (
            <select
              className="ui-auswahl"
              aria-label="Aus welchem System?"
              value={system}
              onChange={(e) => {
                setSystem(e.target.value as SystemArt);
                setEnt("");
              }}
            >
              {daten.ha.map((x) => (
                <option key={x} value={x}>
                  {SYSTEMNAME[x]}
                </option>
              ))}
            </select>
          )}
          <EntitaetFeld
            system={system}
            label={`Wert aus ${SYSTEMNAME[system]}`}
            breit
            wert={ent}
            passt={passt}
            hinweis="Tippe einen Namen ein und wähle aus der Liste."
            onChange={(id) => setEnt(id)}
          />
          <button
            type="button"
            className="ui-btn haupt"
            disabled={busy || !sensor}
            onClick={() => nimm({ art: "ha", system, id: sensor!.id, e: sensor })}
          >
            Übernehmen
          </button>
        </>
      )}
      {ergaenzt && (
        <button
          type="button"
          className="ui-btn"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const r = await daten.aendere((l) => loeseZusatz(l, haupt.id, stelle));
            setBusy(false);
            if (r.ok) {
              onZu();
            } else {
              setFehler(r.error ?? "Das hat nicht geklappt.");
            }
          }}
        >
          Nicht mehr aus {SYSTEMNAME[belegung.feld!.system ?? "homeassistant"]}
        </button>
      )}
      {haupt && (
        <button type="button" className="ui-btn" onClick={() => gehe({ id: haupt.id })}>
          In der Quelle „{haupt.label}“ einstellen
        </button>
      )}
      <button type="button" className="ui-btn" onClick={onZu}>
        Schließen
      </button>
    </div>
  );
}

// Räume bekommen ihre Werte nicht aus einer eigenen Quelle, sondern von Thermostaten und Fühlern der Zentralen.
interface Fuehler {
  id: string;
  name: string;
  raum: string;
  ist: number | null;
  regelt: boolean;
}

// Thermostate und Fühler einem Raum zuordnen.
export function RaumFuehler({ teil, stand }: { teil: Teil; stand: AnlageStand }) {
  const [verfuegbare, setVerfuegbare] = useState<Fuehler[] | null>(null);
  useEffect(() => {
    fetch("api/anlage/fuehler")
      .then((r) => r.json())
      .then((j) => setVerfuegbare(j.geraete ?? []))
      .catch(() => setVerfuegbare([]));
  }, []);

  const fuehlerliste = teil.fuehler ?? [];
  const setze = (fuehler: string[]) => stand.setze((x) => aendere(x, teil.id, { fuehler }));
  const name = (f: Fuehler) =>
    `${f.name}${f.raum && f.raum !== f.name ? `, ${f.raum}` : ""}${f.ist != null ? ` (${text(f.ist, "°C")})` : ""}`;

  return (
    <Abschnitt titel="Thermostate und Fühler" zusatz={fuehlerliste.length ? String(fuehlerliste.length) : "keine"}>
      {fuehlerliste.map((id) => {
        const fuehler = verfuegbare?.find((x) => x.id === id);
        return (
          <div key={id} className="ui-wahlzeile">
            <span>{fuehler ? name(fuehler) : verfuegbare ? "Gerät nicht gefunden" : "…"}</span>
            <button type="button" className="ui-btn" onClick={() => setze(fuehlerliste.filter((x) => x !== id))}>
              Entfernen
            </button>
          </div>
        );
      })}
      {verfuegbare && !verfuegbare.length ? (
        <p className="ui-neben">
          Es gibt noch keine Geräte, die eine Raumtemperatur melden. Lege zum Beispiel eine Zentrale unter{" "}
          <a href="#/quellen">Quellen</a> an.
        </p>
      ) : (
        <select
          className="ui-auswahl ui-abstand"
          aria-label={`Gerät für ${teil.name}`}
          value=""
          onChange={(e) => e.target.value && setze([...fuehlerliste, e.target.value])}
        >
          <option value="">Gerät zuordnen …</option>
          {(verfuegbare ?? [])
            .filter((f) => !fuehlerliste.includes(f.id))
            .map((f) => (
              <option key={f.id} value={f.id}>
                {name(f)}
              </option>
            ))}
        </select>
      )}
    </Abschnitt>
  );
}

// Welche Messwerte hat dieser Baustein, und woher kommen sie?
export function Messwerte(angaben: { anlage: Anlage; teil: Teil; daten: Messdaten; stand: AnlageStand }) {
  const { teil, stand } = angaben;
  return teil.art === "raum" ? <RaumFuehler teil={teil} stand={stand} /> : <Geraetewerte {...angaben} />;
}

function Geraetewerte({
  anlage,
  teil,
  daten,
  stand,
}: {
  anlage: Anlage;
  teil: Teil;
  daten: Messdaten;
  stand: AnlageStand;
}) {
  const [auf, setAuf] = useState<string | null>(null);
  if (!daten.quellen) return null;
  const belegungen = belegung(teil, daten.quellen);
  const haupt = hauptQuelle(teil, daten.quellen);
  const frei = freieVerbindungen(anlage, teil, daten.quellen);
  const vorlage = quelleFuer(teil);
  if (!belegungen.length) return null;
  return (
    <div className="an-messwerte">
      <h4 className="ui-zwischentitel">Messwerte</h4>
      {!haupt && (
        <>
          <p className="ui-neben">
            {teil.status === "geplant"
              ? "Geplante Geräte brauchen noch keine Messwerte."
              : "Dieses Gerät hat noch keine Quelle."}
          </p>
          <div className="ui-reihe">
            {frei.length > 0 && (
              <select
                className="ui-auswahl"
                aria-label="Vorhandene Quelle wählen"
                value=""
                onChange={(e) => {
                  const id = e.target.value;
                  if (id) stand.setze((x) => verknuepfe(x, teil.id, id));
                }}
              >
                <option value="">Vorhandene Quelle wählen …</option>
                {frei.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.label}
                  </option>
                ))}
              </select>
            )}
            {vorlage && (
              <button type="button" className="ui-btn haupt" onClick={() => gehe({ neu: vorlage, teil: teil.id })}>
                Neue Quelle anlegen
              </button>
            )}
            {!vorlage && !frei.length && <span className="ui-neben">Dieses Gerät kann FLUX noch nicht auslesen.</span>}
          </div>
        </>
      )}
      {(haupt || (daten.ha.length > 0 && vorlage)) &&
        belegungen.map((belegung) => (
          <div key={belegung.stelle.k} className="an-stelle">
            <div className="an-stelle-kopf">
              <div>
                <b>{belegung.stelle.l}</b>
                <div className="ui-neben">
                  {belegung.art === "offen" ? (
                    (belegung.stelle.wichtig && belegung.stelle.ohne) ||
                    (belegung.stelle.fuer ? `für ${belegung.stelle.fuer}` : "").replace(/^für nur/, "nur")
                  ) : (
                    <>
                      {belegung.text ? `${belegung.text}, ` : ""}
                      <button type="button" className="an-link" onClick={() => gehe({ id: belegung.quelle!.id })}>
                        {belegung.quelle!.label}
                      </button>
                    </>
                  )}
                </div>
              </div>
              <div className="ui-reihe">
                <span
                  className={
                    belegung.art === "offen" ? (belegung.stelle.wichtig ? "ui-schlecht" : "ui-neben") : "an-wert"
                  }
                >
                  {belegung.art === "offen"
                    ? belegung.stelle.wichtig
                      ? "fehlt"
                      : "offen"
                    : daten.wert(belegung) || (belegung.art === "geschaetzt" ? "geschätzt" : "vorhanden")}
                </span>
                <button
                  type="button"
                  className="ui-btn"
                  aria-expanded={auf === belegung.stelle.k}
                  aria-label={`${belegung.stelle.l} ${belegung.art === "offen" ? "zuordnen" : "ändern"}`}
                  onClick={() => setAuf(auf === belegung.stelle.k ? null : belegung.stelle.k)}
                >
                  {belegung.art === "offen" ? "Zuordnen" : "Ändern"}
                </button>
              </div>
            </div>
            {auf === belegung.stelle.k && (
              <Zuordnen
                anlage={anlage}
                teil={teil}
                belegung={belegung}
                daten={daten}
                stand={stand}
                onZu={() => setAuf(null)}
              />
            )}
          </div>
        ))}
    </div>
  );
}

// Kurztext dazu, etwa „3 von 5 Werten“.
export const messText = (t: Teil, d: Messdaten): string =>
  d.quellen && t.status === "betrieb"
    ? ruht(t, d.quellen)
      ? "Quelle nicht aktiv"
      : hauptQuelle(t, d.quellen)
        ? zaehle(belegung(t, d.quellen))
        : belegung(t, d.quellen).length
          ? "ohne Messwerte"
          : ""
    : "";

// Messwerte, die im ganzen Haus noch fehlen.
export function FehlendeWerte({
  anlage,
  daten,
  onWahl,
  wenn,
}: {
  anlage: Anlage;
  daten: Messdaten;
  onWahl: (id: string) => void;
  wenn?: (teil?: string) => boolean;
}) {
  if (!daten.quellen?.length) return null;
  const luecken = fehlendeWerte(anlage, daten.quellen).filter((x) => !wenn || wenn(x.teil.id));
  const jeTeil = new Map<string, { t: Teil; s: Stelle[] }>();
  for (const x of luecken) jeTeil.set(x.teil.id, { t: x.teil, s: [...(jeTeil.get(x.teil.id)?.s ?? []), x.stelle] });
  if (!luecken.length) return null;
  return (
    <Karte
      titel="Fehlende Messwerte"
      zusatz={String(luecken.length)}
      info={<p>Ohne diese Werte bleiben Auswertungen lückenhaft. Geräte, die du nicht messen kannst, stören nicht.</p>}
    >
      {[...jeTeil.values()].map(({ t, s }) => (
        <div key={t.id} className="an-befund">
          <div>
            <b>{t.name}:</b> {s.map((x) => x.l).join(", ")}
          </div>
          <button type="button" className="ui-btn" onClick={() => onWahl(t.id)}>
            Zuordnen
          </button>
        </div>
      ))}
    </Karte>
  );
}
