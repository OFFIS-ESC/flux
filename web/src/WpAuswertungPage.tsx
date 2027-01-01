// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Kennzahlen-Auswertung der Wärmepumpe über einen wählbaren Zeitraum. Die
// Tageswerte berechnet der Server beim Tagesabschluss; der laufende Tag wird
// live ergänzt.

import { useEffect, useState } from "react";
import { nf } from "./chartUtils";
import { ChartDownloadButton } from "./ChartDownloadButton";
import { MonthNav, monatText } from "./MonthNav";
import {
  Karte,
  Kennzahl,
  Kennzahlen,
  Legende,
  Punkt,
  Seite,
  Umschalter,
  Weblinks,
  Werteliste,
  useAusblenden,
  type LegendenEintrag,
} from "./ui/Bausteine";
import { BalkenDiagramm, type BalkenReihe, type LinienReihe } from "./ui/Diagramm";
import { isoLokal, useZeitraum } from "./ui/zeitraum";
import { WP_FARBEN } from "./ui/farben";
import { useGeraetewahl } from "./ui/geraetewahl";
import { CopScatter } from "./CopScatter";
import { WaermeScatter } from "./WaermeScatter";
import { AutarkieStrahlung } from "./AutarkieStrahlung";

interface Kpi {
  von: string;
  bis: string;
  tage: number;
  kompressorH: number;
  heizH: number;
  wwH: number;
  kuehlH: number;
  energieKwh: number;
  energieStandbyKwh: number;
  energieHeizKwh: number;
  energieWwKwh: number;
  energieKuehlKwh: number;
  energieHeizAnteil: number;
  energieWwAnteil: number;
  energieKuehlAnteil: number;
  energieStandbyAnteil: number;
  waermeKwh: number;
  waermeHeizKwh: number;
  waermeWwKwh: number;
  kaelteKwh: number;
  energiePumpeKwh: number;
  energiePumpeAnteil: number;
  takte: number;
  abtauungen: number;
  pvKwh: number;
  pvSpeicherKwh: number;
  heizAnteil: number;
  wwAnteil: number;
  pvAnteil: number;
  pvSpeicherAnteil: number;
  cop: number | null;
  copHeiz: number | null;
  copWw: number | null;
  copKuehl: number | null;
  aussenTempTag: number | null;
  aussenTempBetrieb: number | null;
  kompHzMin: number | null;
  kompHzMax: number | null;
  kompHzMittel: number | null;
  kompHzEinheit: string;
}

interface MonatTag {
  tag: string;
  label: string;
  energieKwh: number;
  waermeKwh: number;
  energieHeizKwh: number;
  energieWwKwh: number;
  energieKuehlKwh: number;
  energieStandbyKwh: number;
  waermeHeizKwh: number;
  waermeWwKwh: number;
  kaelteKwh: number;
  takte: number;
  abtauungen: number;
  kompressorH: number;
  pvAnteil: number;
  pvSpeicherAnteil: number;
  cop: number | null;
  copHeiz: number | null;
  copWw: number | null;
  copKuehl: number | null;
  aussenTempTag: number | null;
  aussenTempBetrieb: number | null;
}

type Groesse = "strom" | "waerme" | "cop" | "laufzeit" | "starts" | "abtauungen" | "sonne";

const GROESSEN: Array<{ v: Groesse; l: string }> = [
  { v: "strom", l: "Strom" },
  { v: "waerme", l: "Wärme" },
  { v: "cop", l: "COP" },
  { v: "laufzeit", l: "Laufzeit" },
  { v: "starts", l: "Starts" },
  { v: "abtauungen", l: "Abtauungen" },
  { v: "sonne", l: "PV-Anteil" },
];

const F = WP_FARBEN;

function diagramm(
  k: Groesse,
  t: MonatTag[],
): { zusatz: string; einheit: string; nk: number; max?: number; balken: BalkenReihe[]; linien: LinienReihe[] } {
  const r = (id: string, label: string, farbe: string, f: (x: MonatTag) => number): BalkenReihe => ({
    id,
    label,
    farbe,
    werte: t.map(f),
  });

  const l = (
    id: string,
    label: string,
    farbe: string,
    f: (x: MonatTag) => number | null,
    o: Partial<LinienReihe> = {},
  ): LinienReihe => ({ id, label, farbe, werte: t.map(f), ...o });

  // Übernommene Tage und einfache Zähler kennen keine Betriebsart. Rundungsreste zählen nicht.
  const ohneArt = (f: (x: MonatTag) => number) => {
    const w = (x: MonatTag) => (f(x) > 0.05 ? f(x) : 0);
    return t.some((x) => w(x) > 0) ? [r("ohne", "ohne Betriebsart", "#6f8fae", w)] : [];
  };

  switch (k) {
    case "strom":
      return {
        zusatz: "Strom je Tag in kWh",
        einheit: "kWh",
        nk: 1,
        linien: [],
        balken: [
          r("heiz", "Heizen", F.heizen, (x) => x.energieHeizKwh),
          r("ww", "Warmwasser", F.warmwasser, (x) => x.energieWwKwh),
          r("kuehl", "Kühlen", F.kuehlen, (x) => x.energieKuehlKwh),
          r("standby", "Standby", F.standby, (x) => x.energieStandbyKwh),
          ...ohneArt((x) => x.energieKwh - x.energieHeizKwh - x.energieWwKwh - x.energieKuehlKwh - x.energieStandbyKwh),
        ],
      };
    case "waerme":
      return {
        zusatz: "abgegebene Wärme je Tag in kWh",
        einheit: "kWh",
        nk: 1,
        linien: [],
        balken: [
          r("heiz", "Heizen", F.heizen, (x) => x.waermeHeizKwh),
          r("ww", "Warmwasser", F.warmwasser, (x) => x.waermeWwKwh),
          r("kuehl", "Kälte", F.kuehlen, (x) => x.kaelteKwh),
          ...ohneArt((x) => x.waermeKwh - x.waermeHeizKwh - x.waermeWwKwh - x.kaelteKwh),
        ],
      };
    case "cop":
      return {
        zusatz: "COP je Tag, rechts Außentemperatur in °C",
        einheit: "",
        nk: 2,
        balken: [],
        linien: [
          l("cop", "COP gesamt", "#16262f", (x) => x.cop),
          l("heiz", "COP Heizen", F.heizen, (x) => x.copHeiz),
          l("ww", "COP Warmwasser", F.warmwasserText, (x) => x.copWw),
          l("kuehl", "COP Kühlen", F.kuehlen, (x) => x.copKuehl),
          l("ttag", "Außentemperatur Tag", "#1f77b4", (x) => x.aussenTempTag, {
            rechts: true,
            strich: "2 4",
            nk: 1,
            einheit: "°C",
          }),
          l("tbetr", "Außentemperatur im Betrieb", "#7a56a8", (x) => x.aussenTempBetrieb, {
            rechts: true,
            strich: "2 4",
            nk: 1,
            einheit: "°C",
          }),
        ],
      };
    case "laufzeit":
      return {
        zusatz: "Kompressor in Stunden je Tag",
        einheit: "h",
        nk: 1,
        linien: [],
        balken: [r("lz", "Laufzeit", "#4f6d7a", (x) => x.kompressorH)],
      };
    // Je Abtauung schaltet der Kompressor zweimal zusätzlich.
    case "starts":
      return {
        zusatz: "Kompressorstarts je Tag",
        einheit: "",
        nk: 0,
        linien: [],
        balken: [
          r("kalt", "Kaltstarts", "#4f6d7a", (x) => Math.max(0, x.takte - 2 * x.abtauungen)),
          r("abt", "durch Abtauung", "#a9bcc4", (x) => Math.min(x.takte, 2 * x.abtauungen)),
        ],
      };
    case "abtauungen":
      return {
        zusatz: "Abtauungen je Tag",
        einheit: "",
        nk: 0,
        linien: [],
        balken: [r("abt", "Abtauungen", "#4f6d7a", (x) => x.abtauungen)],
      };
    case "sonne":
      return {
        zusatz: "Anteil am Strombedarf in Prozent",
        einheit: "%",
        nk: 0,
        max: 100,
        linien: [],
        balken: [
          r("pv", "direkt aus PV", F.pv, (x) => x.pvAnteil),
          r("sp", "zusätzlich aus dem Speicher", F.speicher, (x) =>
            Math.max(0, (x.pvSpeicherAnteil ?? 0) - (x.pvAnteil ?? 0)),
          ),
        ],
      };
  }
}

export function WpAuswertungPage() {
  const z = useZeitraum(["saison", "monat", "woche", "tag", "frei"], "saison");
  const g = useGeraetewahl("waermepumpe", { alle: true });
  const [kpi, setKpi] = useState<Kpi | null>(null);
  const [laden, setLaden] = useState(true);
  const [groesse, setGroesse] = useState<Groesse>("strom");
  const [chartMonat, setChartMonat] = useState(isoLokal().slice(0, 7));
  const [monat, setMonat] = useState<{ m: string; tage: MonatTag[] } | null>(null);
  const [aus, toggle] = useAusblenden();

  useEffect(() => {
    let ab = false;
    setLaden(true);
    fetch(`api/waermepumpe/kpi?von=${z.von}&bis=${z.bis}${g.frage}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!ab) setKpi(d);
      })
      .catch(() => {
        if (!ab) setKpi(null);
      })
      .finally(() => {
        if (!ab) setLaden(false);
      });

    return () => {
      ab = true;
    };
  }, [z.von, z.bis, g.frage]);

  // Das Monatsdiagramm folgt der Auswahl oben, bleibt aber eigenständig blätterbar.
  useEffect(() => {
    if (z.modus === "monat") {
      setChartMonat(z.monat);
    } else if (z.modus !== "saison") {
      setChartMonat(z.von.slice(0, 7));
    }
  }, [z.modus, z.monat, z.von]);

  useEffect(() => {
    let ab = false;
    fetch(`api/waermepumpe/kpi/monat?month=${chartMonat}${g.frage}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!ab) setMonat({ m: chartMonat, tage: d?.tage ?? [] });
      })
      .catch(() => {
        if (!ab) setMonat({ m: chartMonat, tage: [] });
      });

    return () => {
      ab = true;
    };
  }, [chartMonat, g.frage]);

  const tage = monat?.m === chartMonat ? monat.tage : null;
  const d = tage ? diagramm(groesse, tage) : null;
  // Reihen ohne jeden Wert im Monat (z. B. Kühlen im Winter) gar nicht anbieten.
  const balken = d?.balken.filter((r) => r.werte.some((v) => v > 0)) ?? [];
  const linien = d?.linien.filter((r) => r.werte.some((v) => v != null)) ?? [];
  const key = (id: string) => `${groesse}:${id}`;
  const legende: LegendenEintrag[] = [
    ...balken.map((r) => ({ id: key(r.id), label: r.label, farbe: r.farbe })),
    ...linien.map((r) => ({ id: key(r.id), label: r.label, farbe: r.farbe, linie: r.strich ?? "" })),
  ];
  const cop = (v: number | null) => (v == null || v === 0 ? "–" : nf(v, 2));
  const grad = (v: number | null) => (v == null ? "–" : `${nf(v, 1)} °C`);
  const durchAbtauung = kpi ? Math.min(kpi.takte, 2 * kpi.abtauungen) : 0;

  return (
    <Seite
      titel="Wärmepumpe Auswertung"
      aktionen={
        <>
          {g.wahl}
          {z.wahl}
        </>
      }
      info={
        <>
          <p>
            Kennzahlen der Wärmepumpe für den gewählten Zeitraum. Die Tageswerte werden beim Tagesabschluss berechnet
            und hier zusammengefasst, der laufende Tag kommt live hinzu.
          </p>
          <p>
            COP (oder Arbeitszahl) ist die abgegebene Wärme geteilt durch den aufgenommenen Strom. Standby ist die Zeit
            mit weniger als 20 W Leistungsaufnahme. Der Verbrauch der Heizkreispumpe wird aus dem Volumenstrom
            berechnet.
          </p>
          {g.geraete.length > 1 && (
            <p>
              Mehrere Wärmepumpen werden unter „Alle“ zusammengezählt. Laufzeiten und Starts sind dann die Summe aller
              Geräte.
            </p>
          )}
        </>
      }
    >
      {!kpi ? (
        <Karte>
          <div className="ui-leer">
            {laden ? "Kennzahlen werden berechnet …" : "Für diesen Zeitraum liegen keine Kennzahlen vor."}
          </div>
        </Karte>
      ) : (
        <div className="ui-stapel" style={{ opacity: laden ? 0.55 : 1 }}>
          <Kennzahlen>
            <Kennzahl
              label="COP gesamt"
              wert={cop(kpi.cop)}
              neben={`${kpi.tage} ${kpi.tage === 1 ? "Tag" : "Tage"} mit Daten`}
            />
            <Kennzahl
              label="Abgegebene Wärme"
              wert={nf(kpi.waermeKwh, 0)}
              einheit="kWh"
              neben={kpi.kaelteKwh > 0 ? `dazu ${nf(kpi.kaelteKwh, 0)} kWh Kälte` : undefined}
            />
            <Kennzahl label="Strombedarf" wert={nf(kpi.energieKwh, 0)} einheit="kWh" />
            <Kennzahl
              label="Aus PV und Speicher"
              wert={nf(kpi.pvSpeicherAnteil, 0)}
              einheit="%"
              neben={`${nf(kpi.pvSpeicherKwh, 0)} kWh, direkt aus PV ${nf(kpi.pvAnteil, 0)} %`}
            />
          </Kennzahlen>
          <div className="ui-spalten">
            <Karte titel="Aufteilung" zusatz="in kWh">
              <div className="ui-tabrahmen">
                <table className="ui-tab">
                  <thead>
                    <tr>
                      <th scope="col">Betriebsart</th>
                      <th scope="col">Strom</th>
                      <th scope="col">Anteil</th>
                      <th scope="col">Wärme</th>
                      <th scope="col">COP</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th scope="row">
                        <Punkt farbe={F.heizen} />
                        Heizen
                      </th>
                      <td>{nf(kpi.energieHeizKwh, 1)}</td>
                      <td>{nf(kpi.energieHeizAnteil, 0)} %</td>
                      <td>{nf(kpi.waermeHeizKwh, 1)}</td>
                      <td>{cop(kpi.copHeiz)}</td>
                    </tr>
                    <tr>
                      <th scope="row">
                        <Punkt farbe={F.warmwasser} />
                        Warmwasser
                      </th>
                      <td>{nf(kpi.energieWwKwh, 1)}</td>
                      <td>{nf(kpi.energieWwAnteil, 0)} %</td>
                      <td>{nf(kpi.waermeWwKwh, 1)}</td>
                      <td>{cop(kpi.copWw)}</td>
                    </tr>
                    <tr>
                      <th scope="row">
                        <Punkt farbe={F.kuehlen} />
                        Kühlen
                      </th>
                      <td>{nf(kpi.energieKuehlKwh, 1)}</td>
                      <td>{nf(kpi.energieKuehlAnteil, 0)} %</td>
                      <td>
                        {nf(kpi.kaelteKwh, 1)}
                        {kpi.kaelteKwh > 0 ? "*" : ""}
                      </td>
                      <td>{cop(kpi.copKuehl)}</td>
                    </tr>
                    <tr>
                      <th scope="row">
                        <Punkt farbe={F.standby} />
                        Standby
                      </th>
                      <td>{nf(kpi.energieStandbyKwh, 1)}</td>
                      <td>{nf(kpi.energieStandbyAnteil, 0)} %</td>
                      <td>–</td>
                      <td>–</td>
                    </tr>
                  </tbody>
                  <tfoot>
                    <tr>
                      <th scope="row">Gesamt</th>
                      <td>{nf(kpi.energieKwh, 1)}</td>
                      <td>100 %</td>
                      <td>{nf(kpi.waermeKwh, 1)}</td>
                      <td>{cop(kpi.cop)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <p className="ui-neben" style={{ marginTop: 8 }}>
                {kpi.kaelteKwh > 0 && "* abgegebene Kälte. "}Im Strom enthalten: Heizkreispumpe{" "}
                {nf(kpi.energiePumpeKwh ?? 0, 1)} kWh ({nf(kpi.energiePumpeAnteil ?? 0, 1)} %)
              </p>
            </Karte>
            <Karte titel="Kompressor und Wetter">
              <Werteliste
                zeilen={[
                  ["Laufzeit", `${nf(kpi.kompressorH, 1)} h`],
                  ["davon Heizen", `${nf(kpi.heizH, 1)} h (${nf(kpi.heizAnteil, 0)} %)`],
                  ["davon Warmwasser", `${nf(kpi.wwH, 1)} h (${nf(kpi.wwAnteil, 0)} %)`],
                  kpi.kuehlH > 0 && ["davon Kühlen", `${nf(kpi.kuehlH, 1)} h`],
                  ["Starts", `${nf(kpi.takte, 0)}, davon ${nf(Math.max(0, kpi.takte - durchAbtauung), 0)} Kaltstarts`],
                  ["Abtauungen (je zwei Starts)", nf(kpi.abtauungen, 0)],
                  kpi.kompHzMittel != null && [
                    "Kompressorfrequenz min / max / Mittel",
                    `${nf(kpi.kompHzMin!, 0)} / ${nf(kpi.kompHzMax!, 0)} / ${nf(kpi.kompHzMittel, 0)} ${kpi.kompHzEinheit}`,
                  ],
                  [
                    "Außentemperatur im Mittel / im Betrieb",
                    `${grad(kpi.aussenTempTag)} / ${grad(kpi.aussenTempBetrieb)}`,
                  ],
                ]}
              />
            </Karte>
          </div>
        </div>
      )}

      <Karte
        titel="Monatsverlauf"
        zusatz={d?.zusatz}
        rechts={
          <>
            <MonthNav value={chartMonat} onChange={setChartMonat} />
            <ChartDownloadButton dateiname="wp-kennzahlen" />
          </>
        }
      >
        <Umschalter label="Dargestellte Größe" optionen={GROESSEN} wert={groesse} onChange={setGroesse} />
        {!d || !tage ? (
          <div className="ui-leer">Daten werden geladen …</div>
        ) : legende.length === 0 ? (
          <div className="ui-leer">Für {monatText(chartMonat)} liegen hierzu keine Werte vor.</div>
        ) : (
          <div style={{ marginTop: 10 }}>
            <BalkenDiagramm
              beschreibung={`Wärmepumpe im ${monatText(chartMonat)}: ${d.zusatz}`}
              anzahl={tage.length}
              xMitte
              xTicks={[1, 8, 15, 22, 29].filter((t) => t <= tage.length).map((t) => ({ i: t - 1, l: `${t}.` }))}
              titel={(i) => `${i + 1}. ${monatText(chartMonat)}`}
              einheit={d.einheit}
              nk={d.nk}
              max={d.max}
              summe
              balken={balken.filter((r) => !aus.has(key(r.id)))}
              linien={linien.filter((r) => !aus.has(key(r.id)))}
            />
            {legende.length > 1 && <Legende eintraege={legende} aus={aus} onToggle={toggle} />}
          </div>
        )}
      </Karte>

      <div className="ui-spalten">
        <CopScatter frage={g.frage} />
        <WaermeScatter frage={g.frage} />
      </div>
      <AutarkieStrahlung />
      <Weblinks roles="heatpump" titel="Weboberfläche der Wärmepumpe" />
    </Seite>
  );
}
