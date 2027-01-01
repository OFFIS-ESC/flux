// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Empfehlung, wann die Wärmepumpe laufen sollte, mit Prognosen, Gewichtung und der
// automatischen Übernahme in den Fahrplan.

import { useCallback, useEffect, useState } from "react";
import { nf } from "./chartUtils";
import { ChartDownloadButton } from "./ChartDownloadButton";
import { Hinweisbox, Karte, Legende, Punkt, Umschalter, Wahlzeile, Werteliste, Zahlwahl } from "./ui/Bausteine";
import { ZeitDiagramm } from "./ui/Diagramm";
import { WP_FARBEN } from "./ui/farben";
import { kurz } from "./ui/zeitraum";
import { sende, type Melden } from "./wpSteuerung";

interface Fenster {
  startH: number;
  endH: number;
  wwStartH: number;
}

interface Stunde {
  h: number;
  temp: number | null;
  pvW: number | null;
  spotCt: number | null;
  co2: number | null;
}

interface Kennwerte {
  kostenEur: number;
  kostenBezugEur: number;
  co2Kg: number;
  mittelCop: number | null;
}

type Ziel = "temp" | "pv" | "spot" | "co2";

interface TagE {
  datum: string;
  avgTemp: number | null;
  bedarfKwh: number | null;
  laufzeitH: number | null;
  heizNötig: boolean;
  stunden: Stunde[];
  fensterTemp: Fenster | null;
  fensterPv: Fenster | null;
  fensterSpot: Fenster | null;
  fensterCo2: Fenster | null;
  kennzahlen?: Record<Ziel, Kennwerte | null>;
}

interface Params {
  regA: number;
  regB: number;
  wwOffsetKwh: number;
  leistungKw: number;
  ueberlappMin: number;
}

interface OptPlan extends Kennwerte {
  ok: boolean;
  startH: number | null;
  endH: number | null;
  bloecke?: Array<{ startH: number; endH: number }>;
  lpModell?: string;
  solverStatus?: string;
  solverLog?: string;
  error?: string;
}

interface Daten {
  params: Params;
  tage: TagE[];
  tarif: string;
  defaultTarif: string;
  vollstaendig: Record<string, Record<Ziel, boolean>>;
  co2EchtBis?: Record<string, number>;
  hatWetterQuelle?: boolean;
  herleitung?: {
    waermeReg?: { ausHuelle?: boolean } | null;
    wwOffsetKwh: number;
    leistungKw: number;
    tage: Record<
      string,
      {
        avgTemp: number | null;
        heizWaerme: number | null;
        cop: number | null;
        elektrischKwh: number | null;
        laufzeitH: number | null;
      }
    >;
  };
}

interface Gewichte {
  wKosten: number;
  wCo2: number;
  wEff: number;
  norm: "euro" | "minmax";
  maxBloecke: number;
  taktstrafe: number;
}

const TARIFE: Record<string, string> = {
  fix: "Fixtarif",
  fixM3: "Fixtarif mit Modul 3",
  dyn: "Dynamischer Tarif",
  dynM3: "Dynamischer Tarif mit Modul 3",
};

const ZIELE: Array<{
  v: Ziel;
  l: string;
  bild: string;
  farbe: string;
  einheit: string;
  nk: number;
  ab0?: boolean;
  wert: (s: Stunde) => number | null;
  f: (t: TagE) => Fenster | null;
}> = [
  {
    v: "temp",
    l: "Wärmste Stunden",
    bild: "Außentemperatur in °C",
    farbe: "#d9534f",
    einheit: "°C",
    nk: 1,
    wert: (s) => s.temp,
    f: (t) => t.fensterTemp,
  },
  {
    v: "pv",
    l: "Viel Sonne",
    bild: "PV-Prognose in kW",
    farbe: "#d99a00",
    einheit: "kW",
    nk: 2,
    ab0: true,
    wert: (s) => (s.pvW ?? 0) / 1000,
    f: (t) => t.fensterPv,
  },
  {
    v: "spot",
    l: "Günstigster Strom",
    bild: "Strompreis in ct/kWh",
    farbe: "#4a6fa5",
    einheit: "ct/kWh",
    nk: 1,
    wert: (s) => s.spotCt,
    f: (t) => t.fensterSpot,
  },
  {
    v: "co2",
    l: "Wenig CO₂",
    bild: "CO₂ im Netzstrom in g/kWh",
    farbe: "#3a9d5d",
    einheit: "g/kWh",
    nk: 0,
    wert: (s) => s.co2,
    f: (t) => t.fensterCo2,
  },
];

const GEWICHTET = "Gewichtet";

const uhr = (h: number) => {
  const m = Math.min(1440, Math.round(h * 60));
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
};

const tagName = (iso: string) => {
  const d = new Date(`${iso}T12:00:00`);
  const n = new Date();
  n.setHours(12, 0, 0, 0);
  const t = Math.round((d.getTime() - n.getTime()) / 86400000);
  if (t === 0) return "heute";
  if (t === 1) return "morgen";
  return d.toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "numeric" });
};

const gross = (s: string) => s[0].toUpperCase() + s.slice(1);

export function WpEmpfehlung({
  busy,
  uebernehmen,
  melde,
}: {
  busy: boolean;
  melde: Melden;
  uebernehmen: (
    datum: string,
    tagName: string,
    bloecke: Array<{ startH: number; endH: number }>,
    wwDauerH: number,
    ueberlappMin: number,
  ) => void;
}) {
  const [data, setData] = useState<Daten | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [tarif, setTarif] = useState<string | null>(null); // null = Tarif aus den Einstellungen
  const [tagI, setTagI] = useState(0);
  const [params, setParams] = useState<Params | null>(null);
  const [g, setG] = useState<Gewichte>({ wKosten: 1, wCo2: 1, wEff: 1, norm: "euro", maxBloecke: 1, taktstrafe: 0.05 });
  const [opt, setOpt] = useState<Record<string, OptPlan> | null>(null);
  const [rechnet, setRechnet] = useState(false);
  const [lp, setLp] = useState<string | null>(null);
  const [auto, setAuto] = useState<{ modus: string; letzte: string; abStunde: number } | null>(null);

  const laden = useCallback((t: string | null) => {
    fetch(`api/wp/steuerempfehlung${t ? `?tarif=${t}` : ""}`)
      .then((r) => r.json())
      .then((j) => {
        if (j.ok) {
          setData(j);
          setParams(j.params);
          setFehler(null);
        } else {
          setFehler(j.error ?? "unbekannter Fehler");
        }
      })
      .catch(() => setFehler("FLUX ist nicht erreichbar"));
  }, []);

  useEffect(() => {
    laden(null);
  }, [laden]);

  useEffect(() => {
    fetch("api/wp/optgewichte")
      .then((r) => r.json())
      .then((j) => {
        if (j.ok && j.gewichte) {
          setG((p) => ({ ...p, ...j.gewichte, norm: j.gewichte.norm === "minmax" ? "minmax" : "euro" }));
        }
      })
      .catch(() => {});

    fetch("api/wp/autofahrplan")
      .then((r) => r.json())
      .then((j) => {
        if (j.ok) setAuto({ modus: j.modus, letzte: j.letzte || "", abStunde: j.abStunde ?? 18 });
      })
      .catch(() => {});
  }, []);

  if (!data || !params) {
    return (
      <Karte titel="Empfehlung">
        <div className="ui-leer">
          {fehler ? `Die Empfehlung konnte nicht berechnet werden: ${fehler}` : "Prognosen werden geladen …"}
        </div>
      </Karte>
    );
  }

  const tage = data.tage;
  const tag = tage[Math.min(tagI, tage.length - 1)];
  const wwDauer = data.params.wwOffsetKwh / data.params.leistungKw;
  const gewicht = (p: Partial<Gewichte>) => {
    const n = { ...g, ...p };
    setG(n);
    setOpt(null);
    setLp(null);
    sende("api/wp/optgewichte", n).then((r) => {
      if (!r.ok) melde({ ok: false, text: `Gewichtung nicht gespeichert: ${r.error}` });
    });
  };

  const setzeAuto = async (p: { modus?: string; abStunde?: number }) => {
    const r = await sende("api/wp/autofahrplan", p);
    if (r.ok) {
      setAuto((a) => (a ? { ...a, ...p } : a));
    } else {
      melde({ ok: false, text: `Nicht gespeichert: ${r.error}` });
    }
  };

  // Mit lpText wird ein von Hand geändertes Rechenmodell für den gewählten Tag gelöst.
  const optimiere = async (lpText?: string) => {
    setRechnet(true);
    const q: Record<string, string> = {
      wKosten: String(g.wKosten),
      wCo2: String(g.wCo2),
      wEff: String(g.wEff),
      norm: g.norm,
      maxBloecke: String(g.maxBloecke),
      taktstrafe: String(g.taktstrafe),
      ...(tarif ? { tarif } : {}),
    };

    const r =
      lpText != null
        ? await sende("api/wp/fahrplanopt", { ...q, lpOverrides: { [tag.datum]: lpText } })
        : await sende(`api/wp/fahrplanopt?${new URLSearchParams(q)}`, undefined, "GET");
    if (r.ok) {
      setOpt(r.tage);
    } else {
      melde({ ok: false, text: `Nicht berechnet: ${r.error}` });
    }

    setRechnet(false);
  };

  const plan = opt?.[tag.datum];
  const planBloecke =
    plan?.ok && plan.startH != null && plan.endH != null
      ? plan.bloecke?.length
        ? plan.bloecke
        : [{ startH: plan.startH, endH: plan.endH }]
      : null;

  const zeile = (
    key: string,
    l: string,
    farbe: string,
    b: Array<{ startH: number; endH: number }> | null,
    k: Kennwerte | null | undefined,
  ) => (
    <div key={key} className="wp-variante">
      <div className="wp-variante-text">
        <div>
          <Punkt farbe={farbe} /> <b>{l}</b>
        </div>
        <div>
          {b ? (
            b.map((x) => `${uhr(x.startH)} bis ${uhr(x.endH)}`).join(" und ")
          ) : (
            <span className="ui-neben">kein passendes Zeitfenster</span>
          )}
        </div>
        {b && k && (
          <div className="ui-neben">
            {nf(k.co2Kg, 2)} kg CO₂{k.mittelCop != null && `, COP ${nf(k.mittelCop, 1)}`}
          </div>
        )}
      </div>
      {b && k && (
        <div className="wp-variante-wert">
          {nf(k.kostenEur, 2)} €<span className="ui-neben">ohne PV {nf(k.kostenBezugEur, 2)} €</span>
        </div>
      )}
      {b && (
        <button
          type="button"
          className="ui-btn"
          disabled={busy}
          aria-label={`${l} für ${tagName(tag.datum)} übernehmen`}
          onClick={() => uebernehmen(tag.datum, tagName(tag.datum), b, wwDauer, data.params.ueberlappMin)}
        >
          Übernehmen
        </button>
      )}
    </div>
  );

  const ms = (t: TagE, h: number) => new Date(`${t.datum}T00:00:00`).getTime() + h * 3600000;
  const von = ms(tage[0], 0);
  const bis = ms(tage[tage.length - 1], 24);
  const h = data.herleitung?.tage[tag.datum];

  return (
    <>
      <Karte
        titel="Empfehlung"
        zusatz={`für ${tagName(tag.datum)}`}
        rechts={
          tage.length > 1 ? (
            <Umschalter
              label="Tag"
              optionen={tage.map((t, i) => ({ v: i, l: gross(tagName(t.datum)) }))}
              wert={Math.min(tagI, tage.length - 1)}
              onChange={(v) => {
                setTagI(v);
                setLp(null);
              }}
            />
          ) : undefined
        }
        info={
          <>
            <p>
              Jede Zeile legt die nötige Laufzeit anders. Vorgesehen ist ein zusammenhängender Lauf, am Ende folgt das
              Warmwasser.
            </p>
            <p>
              Die Kosten berücksichtigen, dass eigener Solarstrom nur die entgangene Einspeisevergütung kostet. Darunter
              steht, was es mit reinem Netzstrom kosten würde. „Übernehmen“ ersetzt die Schaltpunkte dieses Tages im
              Wochenfahrplan.
            </p>
          </>
        }
      >
        {data.hatWetterQuelle === false && (
          <Hinweisbox>
            Es ist keine Wetterquelle eingerichtet. Die Prognosen sind dadurch ungenau oder fehlen. Abhilfe schafft eine
            Quelle mit der Rolle „Wetter“.
          </Hinweisbox>
        )}
        <p>
          {tag.laufzeitH == null ? (
            "Für diesen Tag fehlt die Temperaturprognose."
          ) : (
            <>
              Nötige Laufzeit <b>{nf(tag.laufzeitH, 1)} Stunden</b> bei {tag.avgTemp != null ? nf(tag.avgTemp, 1) : "–"}{" "}
              °C im Mittel{tag.bedarfKwh != null && <>, Strombedarf {nf(tag.bedarfKwh, 1)} kWh</>}.
              {!tag.heizNötig && " Heizen ist nicht nötig, nur Warmwasser."}
            </>
          )}
        </p>
        {tag.laufzeitH != null && tag.laufzeitH > 0 && (
          <div style={{ marginTop: 8 }}>
            {ZIELE.map((z) => {
              const f = z.f(tag);
              return zeile(z.v, z.l, z.farbe, f ? [f] : null, tag.kennzahlen?.[z.v]);
            })}
            {planBloecke ? (
              zeile("opt", GEWICHTET, "#6c4ab8", planBloecke, plan)
            ) : (
              <div className="wp-variante">
                <div className="wp-variante-text">
                  <div>
                    <Punkt farbe="#6c4ab8" /> <b>{GEWICHTET}</b>
                  </div>
                  <div className={plan ? "ui-fehler" : "ui-neben"}>
                    {plan
                      ? `Kein Plan gefunden: ${plan.error ?? plan.solverStatus ?? "unbekannt"}`
                      : "wägt Kosten, CO₂ und Effizienz gemeinsam ab"}
                  </div>
                </div>
                <button type="button" className="ui-btn haupt" disabled={rechnet} onClick={() => optimiere()}>
                  {rechnet ? "Rechnet …" : "Berechnen"}
                </button>
              </div>
            )}
          </div>
        )}
        <div className="ui-wahlzeile">
          <div className="ui-schritt-text">Strompreis rechnen mit</div>
          <select
            className="ui-auswahl"
            aria-label="Tarif für die Berechnung"
            value={tarif ?? data.tarif}
            onChange={(e) => {
              setTarif(e.target.value);
              setOpt(null);
              setLp(null);
              laden(e.target.value);
            }}
          >
            {Object.entries(TARIFE).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
                {data.defaultTarif === k ? " (eingestellt)" : ""}
              </option>
            ))}
          </select>
        </div>
      </Karte>

      <Karte
        titel="Prognosen"
        zusatz={tage.map((t) => tagName(t.datum)).join(" und ")}
        rechts={<ChartDownloadButton dateiname="fahrplan-prognosen" />}
        info={
          <p>
            Hinterlegt ist jeweils das beste Zeitfenster, der orange Teil ist für Warmwasser vorgesehen. Gestrichelte
            Linien sind vorläufig, weil die endgültigen Werte noch fehlen.
          </p>
        }
      >
        <div className="ui-spalten">
          {ZIELE.map((z) => (
            <div key={z.v} data-titel={z.bild}>
              <div className="ui-zwischen" style={{ margin: "4px 0 2px" }}>
                {z.bild}
              </div>
              <ZeitDiagramm
                von={von}
                bis={bis}
                einheit={z.einheit}
                nk={z.nk}
                ab0={z.ab0}
                links={46}
                faktor={0.62}
                beschreibung={`${z.bild}, bestes Zeitfenster: ${z.l}`}
                linien={tage
                  .map((t, i) => {
                    const p = t.stunden.map((s) => [ms(t, s.h), z.wert(s)] as [number, number | null]);
                    const n = tage[i + 1]?.stunden[0];
                    if (n) p.push([ms(tage[i + 1], n.h), z.wert(n)]);
                    const voll =
                      z.v === "co2"
                        ? (data.co2EchtBis?.[t.datum] ?? -1) >= 0
                        : data.vollstaendig[t.datum]?.[z.v] !== false;
                    return {
                      id: t.datum,
                      label: gross(tagName(t.datum)),
                      farbe: z.farbe,
                      strich: voll ? undefined : "5 4",
                      punkte: p.filter((q): q is [number, number] => q[1] != null),
                    };
                  })
                  .filter((l) => l.punkte.length > 0)}
                baender={tage.flatMap((t) => {
                  const f = z.f(t);
                  return f
                    ? [
                        { id: "a", label: "Zeitfenster", farbe: z.farbe, von: ms(t, f.startH), bis: ms(t, f.wwStartH) },
                        {
                          id: "w",
                          label: "Warmwasser",
                          farbe: WP_FARBEN.warmwasser,
                          von: ms(t, f.wwStartH),
                          bis: ms(t, f.endH),
                          deckkraft: 0.45,
                        },
                      ]
                    : [];
                })}
              />
            </div>
          ))}
        </div>
        <Legende eintraege={[{ id: "w", label: "Warmwasser", farbe: WP_FARBEN.warmwasser }]} />
      </Karte>

      {auto && (
        <Karte
          titel="Automatisch übernehmen"
          info={
            <p>
              FLUX berechnet abends den Plan für den nächsten Tag und trägt ihn in den Wochenfahrplan ein, sobald alle
              Prognosen vorliegen. Der laufende Tag bleibt unverändert. Du erhältst eine Benachrichtigung mit Zeiten,
              Kosten und CO₂. Empfohlen ist 18 Uhr, weil dann die Börsenpreise und eine verlässliche Wetterprognose
              vorliegen.
            </p>
          }
        >
          <div className="ui-reihen">
            <div className="ui-wahlzeile">
              <div className="ui-schritt-text">
                <div>Plan für morgen</div>
                {auto.modus !== "aus" && auto.letzte && (
                  <div className="ui-neben">zuletzt übernommen für {kurz(auto.letzte)}</div>
                )}
              </div>
              <select
                className="ui-auswahl"
                aria-label="Automatisch übernehmen"
                value={auto.modus}
                onChange={(e) => setzeAuto({ modus: e.target.value })}
              >
                <option value="aus">Nicht übernehmen</option>
                {ZIELE.map((z) => (
                  <option key={z.v} value={z.v}>
                    {z.l}
                  </option>
                ))}
                <option value="opt">{GEWICHTET}</option>
              </select>
            </div>
            {auto.modus !== "aus" && (
              <Zahlwahl
                label="Frühestens ab"
                einheit="Uhr"
                min={1}
                max={23}
                wert={auto.abStunde}
                onChange={(v) => setzeAuto({ abStunde: v })}
              />
            )}
          </div>
        </Karte>
      )}

      <details className="ui-karte ui-klapp">
        <summary>Gewichtung einstellen</summary>
        <p className="ui-neben">
          Gilt für die Variante „Gewichtet“, auch bei der automatischen Übernahme. Ein höherer Wert macht das Ziel
          wichtiger, 0 lässt es außer Acht.
        </p>
        <div className="ui-spalten">
          <div className="ui-reihen">
            <Zahlwahl
              label="Kosten"
              einheit=""
              min={0}
              max={20}
              schritt={0.5}
              wert={g.wKosten}
              onChange={(v) => gewicht({ wKosten: v })}
            />
            <Zahlwahl
              label="CO₂"
              einheit=""
              min={0}
              max={20}
              schritt={0.5}
              wert={g.wCo2}
              onChange={(v) => gewicht({ wCo2: v })}
            />
            <Zahlwahl
              label="Effizienz"
              neben="hoher COP"
              einheit=""
              min={0}
              max={20}
              schritt={0.5}
              wert={g.wEff}
              onChange={(v) => gewicht({ wEff: v })}
            />
          </div>
          <div className="ui-reihen">
            <Wahlzeile
              label="Vergleich"
              neben={g.norm === "euro" ? "alles in Euro umgerechnet" : "jedes Ziel je Tag von 0 bis 1"}
              optionen={[
                { v: "euro", l: "In Euro" },
                { v: "minmax", l: "Relativ" },
              ]}
              wert={g.norm}
              onChange={(v) => gewicht({ norm: v as "euro" | "minmax" })}
            />
            <Zahlwahl
              label="Läufe je Tag"
              neben="höchstens"
              einheit=""
              min={1}
              max={3}
              wert={g.maxBloecke}
              onChange={(v) => gewicht({ maxBloecke: v })}
            />
            <Zahlwahl
              label="Aufschlag je Start"
              neben="hält die Zahl der Starts klein"
              einheit=""
              min={0}
              max={5}
              schritt={0.01}
              wert={g.taktstrafe}
              onChange={(v) => gewicht({ taktstrafe: v })}
            />
          </div>
        </div>
        {plan?.lpModell && (
          <details className="ui-klapp" style={{ marginTop: 10 }}>
            <summary>Rechenmodell für {tagName(tag.datum)}</summary>
            <p className="ui-neben">
              Optimierungsmodell im LP-Format. Zeilen mit \ sind Kommentare. Ein geändertes Modell ersetzt den Vorschlag
              dieses Tages, bis neu gerechnet wird.
            </p>
            <textarea
              className="ui-modell"
              aria-label="Rechenmodell"
              spellCheck={false}
              value={lp ?? plan.lpModell}
              onChange={(e) => setLp(e.target.value)}
            />
            {plan.solverLog && plan.solverStatus !== "Optimal" && (
              <pre className="ui-modell" style={{ minHeight: 0, overflow: "auto" }}>
                {plan.solverLog}
              </pre>
            )}
            <div className="ui-reihe">
              <button
                type="button"
                className="ui-btn"
                disabled={rechnet || lp == null}
                onClick={() => optimiere(lp ?? undefined)}
              >
                Geändertes Modell rechnen
              </button>
              <button type="button" className="ui-btn" disabled={lp == null} onClick={() => setLp(null)}>
                Zurücksetzen
              </button>
            </div>
          </details>
        )}
      </details>

      <details className="ui-karte ui-klapp">
        <summary>So entsteht die Laufzeit</summary>
        <p className="ui-neben">
          {data.herleitung?.waermeReg?.ausHuelle ? (
            <>
              Noch fehlen Messwerte der Wärmepumpe. Der Wärmebedarf kommt deshalb aus der{" "}
              <a href="#/heizlast">Heizlast</a> deines Hauses.
            </>
          ) : (
            "Wärmebedarf und COP werden aus den bisherigen Messwerten bei der erwarteten Außentemperatur abgeleitet."
          )}
        </p>
        {h && (
          <Werteliste
            zeilen={[
              [`Außentemperatur ${tagName(tag.datum)}, im Mittel`, h.avgTemp != null ? `${nf(h.avgTemp, 1)} °C` : "–"],
              ["Wärmebedarf der Heizung", h.heizWaerme != null ? `${nf(h.heizWaerme, 1)} kWh` : "–"],
              ["erwarteter COP", h.cop != null ? nf(h.cop, 2) : "–"],
              ["Strom für Heizung und Warmwasser", h.elektrischKwh != null ? `${nf(h.elektrischKwh, 1)} kWh` : "–"],
              [
                `Laufzeit bei ${nf(data.herleitung!.leistungKw, 1)} kW`,
                h.laufzeitH != null ? `${nf(h.laufzeitH, 1)} h` : "–",
              ],
            ]}
          />
        )}
        <div className="ui-zwischen">Annahmen</div>
        <div className="ui-reihen">
          <Zahlwahl
            label="Strom für Warmwasser je Tag"
            einheit="kWh"
            min={0}
            max={20}
            schritt={0.1}
            wert={params.wwOffsetKwh}
            onChange={(v) => setParams({ ...params, wwOffsetKwh: v })}
          />
          <Zahlwahl
            label="Leistungsaufnahme im Betrieb"
            einheit="kW"
            min={0.1}
            max={20}
            schritt={0.1}
            wert={params.leistungKw}
            onChange={(v) => setParams({ ...params, leistungKw: v })}
          />
          <Zahlwahl
            label="Übergang vom Heizen zum Warmwasser"
            einheit="min"
            min={0}
            max={60}
            wert={params.ueberlappMin}
            onChange={(v) => setParams({ ...params, ueberlappMin: v })}
          />
        </div>
        {(["wwOffsetKwh", "leistungKw", "ueberlappMin"] as const).some((k) => params[k] !== data.params[k]) && (
          <div className="wp-speichern">
            <span>Geänderte Annahmen sind noch nicht gespeichert.</span>
            <button
              type="button"
              className="ui-btn haupt"
              onClick={async () => {
                const r = await sende("api/wp/steuerempfehlung/params", params);
                if (r.ok) {
                  setOpt(null);
                  laden(tarif);
                  melde({ ok: true, text: "Annahmen gespeichert, Empfehlung wird neu berechnet." });
                } else {
                  melde({ ok: false, text: `Nicht gespeichert: ${r.error}` });
                }
              }}
            >
              Speichern
            </button>
            <button type="button" className="ui-btn" onClick={() => setParams(data.params)}>
              Verwerfen
            </button>
          </div>
        )}
      </details>
    </>
  );
}
