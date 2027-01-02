// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Empfehlung, wann die Wärmepumpe laufen sollte, mit Prognosen, Gewichtung und der
// automatischen Übernahme in den Fahrplan.

import { useCallback, useEffect, useState } from "react";
import { zahlText } from "../ui/chartUtils";
import { ChartDownloadButton } from "../ui/ChartDownloadButton";
import { Hinweisbox, Karte, Legende, Punkt, Umschalter, Wahlzeile, Werteliste, Zahlwahl } from "../ui/Bausteine";
import { ZeitDiagramm } from "../ui/Diagramm";
import { WP_FARBEN } from "../ui/farben";
import { kurz } from "../ui/zeitraum";
import { sende } from "../rahmen/server";
import { type Melden } from "./wpSteuerung";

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

// Karte „Prognosen“: je Ziel ein Verlauf mit dem besten Zeitfenster.
function Prognosen({
  tage,
  von,
  bis,
  ms,
  data,
}: {
  tage: TagE[];
  von: number;
  bis: number;
  ms: (t: TagE, h: number) => number;
  data: Daten;
}) {
  return (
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
        {ZIELE.map((zieloption) => (
          <div key={zieloption.v} data-titel={zieloption.bild}>
            <div className="ui-zwischen" style={{ margin: "4px 0 2px" }}>
              {zieloption.bild}
            </div>
            <ZeitDiagramm
              von={von}
              bis={bis}
              einheit={zieloption.einheit}
              nachkommastellen={zieloption.nk}
              ab0={zieloption.ab0}
              links={46}
              faktor={0.62}
              beschreibung={`${zieloption.bild}, bestes Zeitfenster: ${zieloption.l}`}
              linien={tage
                .map((tageswerte, i) => {
                  const punkte = tageswerte.stunden.map(
                    (s) => [ms(tageswerte, s.h), zieloption.wert(s)] as [number, number | null],
                  );
                  const stunde = tage[i + 1]?.stunden[0];
                  if (stunde) punkte.push([ms(tage[i + 1], stunde.h), zieloption.wert(stunde)]);
                  const voll =
                    zieloption.v === "co2"
                      ? (data.co2EchtBis?.[tageswerte.datum] ?? -1) >= 0
                      : data.vollstaendig[tageswerte.datum]?.[zieloption.v] !== false;
                  return {
                    id: tageswerte.datum,
                    label: gross(tagName(tageswerte.datum)),
                    farbe: zieloption.farbe,
                    strich: voll ? undefined : "5 4",
                    punkte: punkte.filter((q): q is [number, number] => q[1] != null),
                  };
                })
                .filter((l) => l.punkte.length > 0)}
              baender={tage.flatMap((tageswerte) => {
                const fenster = zieloption.f(tageswerte);
                return fenster
                  ? [
                      {
                        id: "a",
                        label: "Zeitfenster",
                        farbe: zieloption.farbe,
                        von: ms(tageswerte, fenster.startH),
                        bis: ms(tageswerte, fenster.wwStartH),
                      },
                      {
                        id: "w",
                        label: "Warmwasser",
                        farbe: WP_FARBEN.warmwasser,
                        von: ms(tageswerte, fenster.wwStartH),
                        bis: ms(tageswerte, fenster.endH),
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
  );
}

// Karte „Automatisch übernehmen“: welcher Plan abends für morgen eingetragen wird.
function AutomatischUebernehmen({
  auto,
  setzeAuto,
}: {
  auto: { modus: string; letzte: string; abStunde: number };
  setzeAuto: (p: { modus?: string; abStunde?: number }) => Promise<void>;
}) {
  return (
    <Karte
      titel="Automatisch übernehmen"
      info={
        <p>
          FLUX berechnet abends den Plan für den nächsten Tag und trägt ihn in den Wochenfahrplan ein, sobald alle
          Prognosen vorliegen. Der laufende Tag bleibt unverändert. Du erhältst eine Benachrichtigung mit Zeiten, Kosten
          und CO₂. Empfohlen ist 18 Uhr, weil dann die Börsenpreise und eine verlässliche Wetterprognose vorliegen.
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
  );
}

// Das Optimierungsmodell zum Nachlesen und Ändern.
function Rechenmodell({
  tag,
  modelltext,
  plan,
  setModelltext,
  rechnet,
  optimiere,
}: {
  tag: TagE;
  modelltext: string | null;
  plan: OptPlan;
  setModelltext: React.Dispatch<React.SetStateAction<string | null>>;
  rechnet: boolean;
  optimiere: (lpText?: string) => Promise<void>;
}) {
  return (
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
        value={modelltext ?? plan.lpModell}
        onChange={(e) => setModelltext(e.target.value)}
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
          disabled={rechnet || modelltext == null}
          onClick={() => optimiere(modelltext ?? undefined)}
        >
          Geändertes Modell rechnen
        </button>
        <button type="button" className="ui-btn" disabled={modelltext == null} onClick={() => setModelltext(null)}>
          Zurücksetzen
        </button>
      </div>
    </details>
  );
}

// Wie die Laufzeit entsteht, und die Annahmen dazu.
function Laufzeitherleitung({
  data,
  herleitung,
  tag,
  params,
  setParams,
  setOpt,
  laden,
  tarif,
  melde,
}: {
  data: Daten;
  herleitung:
    | {
        avgTemp: number | null;
        heizWaerme: number | null;
        cop: number | null;
        elektrischKwh: number | null;
        laufzeitH: number | null;
      }
    | undefined;
  tag: TagE;
  params: Params;
  setParams: React.Dispatch<React.SetStateAction<Params | null>>;
  setOpt: React.Dispatch<React.SetStateAction<Record<string, OptPlan> | null>>;
  laden: (text: string | null) => void;
  tarif: string | null;
  melde: Melden;
}) {
  return (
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
      {herleitung && (
        <Werteliste
          zeilen={[
            [
              `Außentemperatur ${tagName(tag.datum)}, im Mittel`,
              herleitung.avgTemp != null ? `${zahlText(herleitung.avgTemp, 1)} °C` : "–",
            ],
            [
              "Wärmebedarf der Heizung",
              herleitung.heizWaerme != null ? `${zahlText(herleitung.heizWaerme, 1)} kWh` : "–",
            ],
            ["erwarteter COP", herleitung.cop != null ? zahlText(herleitung.cop, 2) : "–"],
            [
              "Strom für Heizung und Warmwasser",
              herleitung.elektrischKwh != null ? `${zahlText(herleitung.elektrischKwh, 1)} kWh` : "–",
            ],
            [
              `Laufzeit bei ${zahlText(data.herleitung!.leistungKw, 1)} kW`,
              herleitung.laufzeitH != null ? `${zahlText(herleitung.laufzeitH, 1)} h` : "–",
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
  );
}

// Wie stark Kosten, CO₂ und Effizienz zählen.
function Gewichtung({
  gewichte,
  gewicht,
  plan,
  tag,
  modelltext,
  setModelltext,
  rechnet,
  optimiere,
}: {
  gewichte: Gewichte;
  gewicht: (p: Partial<Gewichte>) => void;
  plan: OptPlan | undefined;
  tag: TagE;
  modelltext: string | null;
  setModelltext: React.Dispatch<React.SetStateAction<string | null>>;
  rechnet: boolean;
  optimiere: (lpText?: string) => Promise<void>;
}) {
  return (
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
            wert={gewichte.wKosten}
            onChange={(v) => gewicht({ wKosten: v })}
          />
          <Zahlwahl
            label="CO₂"
            einheit=""
            min={0}
            max={20}
            schritt={0.5}
            wert={gewichte.wCo2}
            onChange={(v) => gewicht({ wCo2: v })}
          />
          <Zahlwahl
            label="Effizienz"
            neben="hoher COP"
            einheit=""
            min={0}
            max={20}
            schritt={0.5}
            wert={gewichte.wEff}
            onChange={(v) => gewicht({ wEff: v })}
          />
        </div>
        <div className="ui-reihen">
          <Wahlzeile
            label="Vergleich"
            neben={gewichte.norm === "euro" ? "alles in Euro umgerechnet" : "jedes Ziel je Tag von 0 bis 1"}
            optionen={[
              { v: "euro", l: "In Euro" },
              { v: "minmax", l: "Relativ" },
            ]}
            wert={gewichte.norm}
            onChange={(v) => gewicht({ norm: v as "euro" | "minmax" })}
          />
          <Zahlwahl
            label="Läufe je Tag"
            neben="höchstens"
            einheit=""
            min={1}
            max={3}
            wert={gewichte.maxBloecke}
            onChange={(v) => gewicht({ maxBloecke: v })}
          />
          <Zahlwahl
            label="Aufschlag je Start"
            neben="hält die Zahl der Starts klein"
            einheit=""
            min={0}
            max={5}
            schritt={0.01}
            wert={gewichte.taktstrafe}
            onChange={(v) => gewicht({ taktstrafe: v })}
          />
        </div>
      </div>
      {plan?.lpModell && (
        <Rechenmodell
          tag={tag}
          modelltext={modelltext}
          plan={plan}
          setModelltext={setModelltext}
          rechnet={rechnet}
          optimiere={optimiere}
        />
      )}
    </details>
  );
}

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
  const [gewichte, setGewichte] = useState<Gewichte>({
    wKosten: 1,
    wCo2: 1,
    wEff: 1,
    norm: "euro",
    maxBloecke: 1,
    taktstrafe: 0.05,
  });
  const [opt, setOpt] = useState<Record<string, OptPlan> | null>(null);
  const [rechnet, setRechnet] = useState(false);
  const [modelltext, setModelltext] = useState<string | null>(null);
  const [auto, setAuto] = useState<{ modus: string; letzte: string; abStunde: number } | null>(null);

  const laden = useCallback((text: string | null) => {
    fetch(`api/wp/steuerempfehlung${text ? `?tarif=${text}` : ""}`)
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
          setGewichte((p) => ({ ...p, ...j.gewichte, norm: j.gewichte.norm === "minmax" ? "minmax" : "euro" }));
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
    const n = { ...gewichte, ...p };
    setGewichte(n);
    setOpt(null);
    setModelltext(null);
    void sende("api/wp/optgewichte", n).then((r) => {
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
    const angaben: Record<string, string> = {
      wKosten: String(gewichte.wKosten),
      wCo2: String(gewichte.wCo2),
      wEff: String(gewichte.wEff),
      norm: gewichte.norm,
      maxBloecke: String(gewichte.maxBloecke),
      taktstrafe: String(gewichte.taktstrafe),
      ...(tarif ? { tarif } : {}),
    };

    const ergebnis =
      lpText != null
        ? await sende("api/wp/fahrplanopt", { ...angaben, lpOverrides: { [tag.datum]: lpText } })
        : await sende(`api/wp/fahrplanopt?${new URLSearchParams(angaben)}`, undefined, "GET");
    if (ergebnis.ok) {
      setOpt(ergebnis.tage);
    } else {
      melde({ ok: false, text: `Nicht berechnet: ${ergebnis.error}` });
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
    beschriftung: string,
    farbe: string,
    block: Array<{ startH: number; endH: number }> | null,
    kennwerte: Kennwerte | null | undefined,
  ) => (
    <div key={key} className="wp-variante">
      <div className="wp-variante-text">
        <div>
          <Punkt farbe={farbe} /> <b>{beschriftung}</b>
        </div>
        <div>
          {block ? (
            block.map((x) => `${uhr(x.startH)} bis ${uhr(x.endH)}`).join(" und ")
          ) : (
            <span className="ui-neben">kein passendes Zeitfenster</span>
          )}
        </div>
        {block && kennwerte && (
          <div className="ui-neben">
            {zahlText(kennwerte.co2Kg, 2)} kg CO₂
            {kennwerte.mittelCop != null && `, COP ${zahlText(kennwerte.mittelCop, 1)}`}
          </div>
        )}
      </div>
      {block && kennwerte && (
        <div className="wp-variante-wert">
          {zahlText(kennwerte.kostenEur, 2)} €
          <span className="ui-neben">ohne PV {zahlText(kennwerte.kostenBezugEur, 2)} €</span>
        </div>
      )}
      {block && (
        <button
          type="button"
          className="ui-btn"
          disabled={busy}
          aria-label={`${beschriftung} für ${tagName(tag.datum)} übernehmen`}
          onClick={() => uebernehmen(tag.datum, tagName(tag.datum), block, wwDauer, data.params.ueberlappMin)}
        >
          Übernehmen
        </button>
      )}
    </div>
  );

  const ms = (t: TagE, h: number) => new Date(`${t.datum}T00:00:00`).getTime() + h * 3600000;
  const von = ms(tage[0], 0);
  const bis = ms(tage[tage.length - 1], 24);
  const herleitung = data.herleitung?.tage[tag.datum];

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
                setModelltext(null);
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
              Nötige Laufzeit <b>{zahlText(tag.laufzeitH, 1)} Stunden</b> bei{" "}
              {tag.avgTemp != null ? zahlText(tag.avgTemp, 1) : "–"} °C im Mittel
              {tag.bedarfKwh != null && <>, Strombedarf {zahlText(tag.bedarfKwh, 1)} kWh</>}.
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
              setModelltext(null);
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

      <Prognosen tage={tage} von={von} bis={bis} ms={ms} data={data} />

      {auto && <AutomatischUebernehmen auto={auto} setzeAuto={setzeAuto} />}

      <Gewichtung
        gewichte={gewichte}
        gewicht={gewicht}
        plan={plan}
        tag={tag}
        modelltext={modelltext}
        setModelltext={setModelltext}
        rechnet={rechnet}
        optimiere={optimiere}
      />

      <Laufzeitherleitung
        data={data}
        herleitung={herleitung}
        tag={tag}
        params={params}
        setParams={setParams}
        setOpt={setOpt}
        laden={laden}
        tarif={tarif}
        melde={melde}
      />
    </>
  );
}
