// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Quellen und aktuelle Werte für die Seite „Anlage“.

import { istSystem, SYSTEMNAME, type SystemArt } from "./systeme/ausdruck";
import { Abschnitt } from "./AnlageTeile";
import { useCallback, useEffect, useState } from "react";
import { aendere, type Anlage, type Teil } from "./anlage/modell";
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
} from "./anlage/messstellen";
import type { AnlageStand } from "./anlageStand";
import { EntitaetFeld, useHa, type Entitaet } from "./HaEntitaet";
import { netzKonflikt, type Quelle } from "./quellenModell";
import type { SourceStatus } from "./types";
import { Hinweisbox, Karte } from "./ui/Bausteine";
import { sende } from "./wpSteuerung";

export interface Messdaten {
  quellen: Quelle[] | null;
  ha: SystemArt[];
  wert: (b: Belegung) => string;
  aendere: (
    f: (l: Quelle[]) => { quellen: Quelle[]; neu?: string } | { fehler: string },
  ) => Promise<{ ok: boolean; neu?: string; error?: string }>;
}

const text = (v: number | boolean | string, e = "") =>
  `${typeof v === "boolean" ? (v ? "ja" : "nein") : typeof v === "string" ? v || "–" : !Number.isFinite(v) ? "–" : v.toLocaleString("de-DE", { maximumFractionDigits: e === "W" ? 0 : 1 })}${e ? ` ${e}` : ""}`;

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

    werte();
    const t = setInterval(werte, 10_000);
    return () => clearInterval(t);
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
  const aendere: Messdaten["aendere"] = async (f) => {
    try {
      const r = await fetch("api/sources");
      const l = await r.json();
      if (!r.ok || !Array.isArray(l)) throw 0;
      const n = f(l);
      if ("fehler" in n) return { ok: false, error: n.fehler };
      const k = netzKonflikt(n.quellen);
      if (k) return { ok: false, error: k };
      const e = await sende("api/sources", { sources: n.quellen });
      if (!e.ok) return { ok: false, error: e.error };
      await lade();
      return { ok: true, neu: n.neu };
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
  a,
  t,
  b,
  d,
  s,
  onZu,
}: {
  a: Anlage;
  t: Teil;
  b: Belegung;
  d: Messdaten;
  s: AnlageStand;
  onZu: () => void;
}) {
  const [ent, setEnt] = useState("");
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState("");
  const alle = d.quellen!;
  const st = b.stelle;
  const haupt = hauptQuelle(t, alle);
  const [gewaehlt, setSystem] = useState<SystemArt | null>(null);
  const fest = haupt && istSystem(haupt.connection) ? haupt.connection : null;
  const system = fest ?? gewaehlt ?? d.ha[0] ?? "homeassistant";
  const sensor = useHa(system).d?.entitaeten.find((e) => e.id === ent.trim());
  const felder = freieFelder(t, st, alle);
  const strom = st.metric === "power" && haupt ? leistungsQuellen(a, t, alle) : [];
  const mitHa =
    (fest ? d.ha.includes(fest) : d.ha.length > 0) &&
    (!haupt
      ? !!quelleFuer(t)
      : !!fest || st.metric === "power" || st.metric === "energyTotal" || kannErgaenzen(haupt, st));

  const ergaenzt = !!haupt && b.quelle?.id === haupt.id && !fest && !!b.feld && !!haupt.haZusatz?.includes(b.feld);
  const nimm = async (w: Wahl) => {
    setBusy(true);
    setFehler("");
    const r = await d.aendere((l) => ordneZu(l, t, st, w));
    setBusy(false);
    if (!r.ok) return setFehler(r.error ?? "Das hat nicht geklappt.");
    if (r.neu && !haupt) s.setze((x) => verknuepfe(x, t.id, r.neu!));
    onZu();
  };

  const passt = (e: Entitaet) => {
    if (st.typ === "bool") return /^(on|off)$/.test(e.wert);
    if (st.typ === "string") return !e.einheit;
    return (
      (!st.einheit && !st.auch) ||
      [
        st.einheit,
        ...(st.auch ?? []),
        ...(st.einheit === "W" ? ["kW"] : st.einheit === "kWh" ? ["Wh", "MWh"] : []),
      ].includes(e.einheit)
    );
  };

  return (
    <div className="an-zuordnen">
      {fehler && <Hinweisbox art="fehler">{fehler}</Hinweisbox>}
      {(felder.length > 0 || strom.length > 0) && (
        <select
          className="ui-auswahl"
          aria-label={`${st.l} kommt von`}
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
          {!fest && d.ha.length > 1 && (
            <select
              className="ui-auswahl"
              aria-label="Aus welchem System?"
              value={system}
              onChange={(e) => {
                setSystem(e.target.value as SystemArt);
                setEnt("");
              }}
            >
              {d.ha.map((x) => (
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
            const r = await d.aendere((l) => loeseZusatz(l, haupt.id, st));
            setBusy(false);
            if (r.ok) {
              onZu();
            } else {
              setFehler(r.error ?? "Das hat nicht geklappt.");
            }
          }}
        >
          Nicht mehr aus {SYSTEMNAME[b.feld!.system ?? "homeassistant"]}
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
export function RaumFuehler({ t, s }: { t: Teil; s: AnlageStand }) {
  const [l, setL] = useState<Fuehler[] | null>(null);
  useEffect(() => {
    fetch("api/anlage/fuehler")
      .then((r) => r.json())
      .then((j) => setL(j.geraete ?? []))
      .catch(() => setL([]));
  }, []);

  const da = t.fuehler ?? [];
  const setze = (fuehler: string[]) => s.setze((x) => aendere(x, t.id, { fuehler }));
  const name = (f: Fuehler) =>
    `${f.name}${f.raum && f.raum !== f.name ? `, ${f.raum}` : ""}${f.ist != null ? ` (${text(f.ist, "°C")})` : ""}`;

  return (
    <Abschnitt titel="Thermostate und Fühler" zusatz={da.length ? String(da.length) : "keine"}>
      {da.map((id) => {
        const f = l?.find((x) => x.id === id);
        return (
          <div key={id} className="ui-wahlzeile">
            <span>{f ? name(f) : l ? "Gerät nicht gefunden" : "…"}</span>
            <button type="button" className="ui-btn" onClick={() => setze(da.filter((x) => x !== id))}>
              Entfernen
            </button>
          </div>
        );
      })}
      {l && !l.length ? (
        <p className="ui-neben">
          Es gibt noch keine Geräte, die eine Raumtemperatur melden. Lege zum Beispiel eine Zentrale unter{" "}
          <a href="#/quellen">Quellen</a> an.
        </p>
      ) : (
        <select
          className="ui-auswahl ui-abstand"
          aria-label={`Gerät für ${t.name}`}
          value=""
          onChange={(e) => e.target.value && setze([...da, e.target.value])}
        >
          <option value="">Gerät zuordnen …</option>
          {(l ?? [])
            .filter((f) => !da.includes(f.id))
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
export function Messwerte(p: { a: Anlage; t: Teil; d: Messdaten; s: AnlageStand }) {
  return p.t.art === "raum" ? <RaumFuehler t={p.t} s={p.s} /> : <Geraetewerte {...p} />;
}

function Geraetewerte({ a, t, d, s }: { a: Anlage; t: Teil; d: Messdaten; s: AnlageStand }) {
  const [auf, setAuf] = useState<string | null>(null);
  if (!d.quellen) return null;
  const l = belegung(t, d.quellen);
  const haupt = hauptQuelle(t, d.quellen);
  const frei = freieVerbindungen(a, t, d.quellen);
  const vorlage = quelleFuer(t);
  if (!l.length) return null;
  return (
    <div className="an-messwerte">
      <h4 className="ui-zwischentitel">Messwerte</h4>
      {!haupt && (
        <>
          <p className="ui-neben">
            {t.status === "geplant"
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
                  if (id) s.setze((x) => verknuepfe(x, t.id, id));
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
              <button type="button" className="ui-btn haupt" onClick={() => gehe({ neu: vorlage, teil: t.id })}>
                Neue Quelle anlegen
              </button>
            )}
            {!vorlage && !frei.length && <span className="ui-neben">Dieses Gerät kann FLUX noch nicht auslesen.</span>}
          </div>
        </>
      )}
      {(haupt || (d.ha.length > 0 && vorlage)) &&
        l.map((b) => (
          <div key={b.stelle.k} className="an-stelle">
            <div className="an-stelle-kopf">
              <div>
                <b>{b.stelle.l}</b>
                <div className="ui-neben">
                  {b.art === "offen" ? (
                    (b.stelle.wichtig && b.stelle.ohne) ||
                    (b.stelle.fuer ? `für ${b.stelle.fuer}` : "").replace(/^für nur/, "nur")
                  ) : (
                    <>
                      {b.text ? `${b.text}, ` : ""}
                      <button type="button" className="an-link" onClick={() => gehe({ id: b.quelle!.id })}>
                        {b.quelle!.label}
                      </button>
                    </>
                  )}
                </div>
              </div>
              <div className="ui-reihe">
                <span className={b.art === "offen" ? (b.stelle.wichtig ? "ui-schlecht" : "ui-neben") : "an-wert"}>
                  {b.art === "offen"
                    ? b.stelle.wichtig
                      ? "fehlt"
                      : "offen"
                    : d.wert(b) || (b.art === "geschaetzt" ? "geschätzt" : "vorhanden")}
                </span>
                <button
                  type="button"
                  className="ui-btn"
                  aria-expanded={auf === b.stelle.k}
                  aria-label={`${b.stelle.l} ${b.art === "offen" ? "zuordnen" : "ändern"}`}
                  onClick={() => setAuf(auf === b.stelle.k ? null : b.stelle.k)}
                >
                  {b.art === "offen" ? "Zuordnen" : "Ändern"}
                </button>
              </div>
            </div>
            {auf === b.stelle.k && <Zuordnen a={a} t={t} b={b} d={d} s={s} onZu={() => setAuf(null)} />}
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
  a,
  d,
  onWahl,
  wenn,
}: {
  a: Anlage;
  d: Messdaten;
  onWahl: (id: string) => void;
  wenn?: (teil?: string) => boolean;
}) {
  if (!d.quellen?.length) return null;
  const l = fehlendeWerte(a, d.quellen).filter((x) => !wenn || wenn(x.teil.id));
  const je = new Map<string, { t: Teil; s: Stelle[] }>();
  for (const x of l) je.set(x.teil.id, { t: x.teil, s: [...(je.get(x.teil.id)?.s ?? []), x.stelle] });
  if (!l.length) return null;
  return (
    <Karte
      titel="Fehlende Messwerte"
      zusatz={String(l.length)}
      info={<p>Ohne diese Werte bleiben Auswertungen lückenhaft. Geräte, die du nicht messen kannst, stören nicht.</p>}
    >
      {[...je.values()].map(({ t, s }) => (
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
