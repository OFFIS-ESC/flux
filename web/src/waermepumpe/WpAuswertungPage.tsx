// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Kennzahlen-Auswertung der Wärmepumpe über einen wählbaren Zeitraum. Die
// Tageswerte berechnet der Server beim Tagesabschluss; der laufende Tag wird
// live ergänzt.

import { useEffect, useState } from "react";
import { zahlText } from "../ui/chartUtils";
import { ChartDownloadButton } from "../ui/ChartDownloadButton";
import { MonthNav, monatText } from "../ui/MonthNav";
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
} from "../ui/Bausteine";
import { BalkenDiagramm, type BalkenReihe, type LinienReihe } from "../ui/Diagramm";
import { isoLokal, useZeitraum } from "../ui/zeitraum";
import { WP_FARBEN } from "../ui/farben";
import { useGeraetewahl } from "../ui/geraetewahl";
import { CopScatter } from "../waerme/CopScatter";
import { WaermeScatter } from "../waerme/WaermeScatter";
import { AutarkieStrahlung } from "../waerme/AutarkieStrahlung";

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

const FARBEN = WP_FARBEN;

function diagramm(
  groesse: Groesse,
  tage: MonatTag[],
): { zusatz: string; einheit: string; nk: number; max?: number; balken: BalkenReihe[]; linien: LinienReihe[] } {
  const reihe = (id: string, label: string, farbe: string, f: (x: MonatTag) => number): BalkenReihe => ({
    id,
    label,
    farbe,
    werte: tage.map(f),
  });

  const linie = (
    id: string,
    label: string,
    farbe: string,
    f: (x: MonatTag) => number | null,
    o: Partial<LinienReihe> = {},
  ): LinienReihe => ({ id, label, farbe, werte: tage.map(f), ...o });

  // Übernommene Tage und einfache Zähler kennen keine Betriebsart. Rundungsreste zählen nicht.
  const ohneArt = (f: (x: MonatTag) => number) => {
    const w = (x: MonatTag) => (f(x) > 0.05 ? f(x) : 0);
    return tage.some((x) => w(x) > 0) ? [reihe("ohne", "ohne Betriebsart", "#6f8fae", w)] : [];
  };

  switch (groesse) {
    case "strom":
      return {
        zusatz: "Strom je Tag in kWh",
        einheit: "kWh",
        nk: 1,
        linien: [],
        balken: [
          reihe("heiz", "Heizen", FARBEN.heizen, (x) => x.energieHeizKwh),
          reihe("ww", "Warmwasser", FARBEN.warmwasser, (x) => x.energieWwKwh),
          reihe("kuehl", "Kühlen", FARBEN.kuehlen, (x) => x.energieKuehlKwh),
          reihe("standby", "Standby", FARBEN.standby, (x) => x.energieStandbyKwh),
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
          reihe("heiz", "Heizen", FARBEN.heizen, (x) => x.waermeHeizKwh),
          reihe("ww", "Warmwasser", FARBEN.warmwasser, (x) => x.waermeWwKwh),
          reihe("kuehl", "Kälte", FARBEN.kuehlen, (x) => x.kaelteKwh),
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
          linie("cop", "COP gesamt", "#16262f", (x) => x.cop),
          linie("heiz", "COP Heizen", FARBEN.heizen, (x) => x.copHeiz),
          linie("ww", "COP Warmwasser", FARBEN.warmwasserText, (x) => x.copWw),
          linie("kuehl", "COP Kühlen", FARBEN.kuehlen, (x) => x.copKuehl),
          linie("ttag", "Außentemperatur Tag", "#1f77b4", (x) => x.aussenTempTag, {
            rechts: true,
            strich: "2 4",
            nk: 1,
            einheit: "°C",
          }),
          linie("tbetr", "Außentemperatur im Betrieb", "#7a56a8", (x) => x.aussenTempBetrieb, {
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
        balken: [reihe("lz", "Laufzeit", "#4f6d7a", (x) => x.kompressorH)],
      };
    // Je Abtauung schaltet der Kompressor zweimal zusätzlich.
    case "starts":
      return {
        zusatz: "Kompressorstarts je Tag",
        einheit: "",
        nk: 0,
        linien: [],
        balken: [
          reihe("kalt", "Kaltstarts", "#4f6d7a", (x) => Math.max(0, x.takte - 2 * x.abtauungen)),
          reihe("abt", "durch Abtauung", "#a9bcc4", (x) => Math.min(x.takte, 2 * x.abtauungen)),
        ],
      };
    case "abtauungen":
      return {
        zusatz: "Abtauungen je Tag",
        einheit: "",
        nk: 0,
        linien: [],
        balken: [reihe("abt", "Abtauungen", "#4f6d7a", (x) => x.abtauungen)],
      };
    case "sonne":
      return {
        zusatz: "Anteil am Strombedarf in Prozent",
        einheit: "%",
        nk: 0,
        max: 100,
        linien: [],
        balken: [
          reihe("pv", "direkt aus PV", FARBEN.pv, (x) => x.pvAnteil),
          reihe("sp", "zusätzlich aus dem Speicher", FARBEN.speicher, (x) =>
            Math.max(0, (x.pvSpeicherAnteil ?? 0) - (x.pvAnteil ?? 0)),
          ),
        ],
      };
  }
}

export function WpAuswertungPage() {
  const zeitraum = useZeitraum(["saison", "monat", "woche", "tag", "frei"], "saison");
  const geraetewahl = useGeraetewahl("waermepumpe", { alle: true });
  const [kpi, setKpi] = useState<Kpi | null>(null);
  const [laden, setLaden] = useState(true);
  const [groesse, setGroesse] = useState<Groesse>("strom");
  const [chartMonat, setChartMonat] = useState(isoLokal().slice(0, 7));
  const [monat, setMonat] = useState<{ m: string; tage: MonatTag[] } | null>(null);
  const [aus, toggle] = useAusblenden();

  useEffect(() => {
    let abgebrochen = false;
    setLaden(true);
    fetch(`api/waermepumpe/kpi?von=${zeitraum.von}&bis=${zeitraum.bis}${geraetewahl.frage}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!abgebrochen) setKpi(d);
      })
      .catch(() => {
        if (!abgebrochen) setKpi(null);
      })
      .finally(() => {
        if (!abgebrochen) setLaden(false);
      });

    return () => {
      abgebrochen = true;
    };
  }, [zeitraum.von, zeitraum.bis, geraetewahl.frage]);

  // Das Monatsdiagramm folgt der Auswahl oben, bleibt aber eigenständig blätterbar.
  useEffect(() => {
    if (zeitraum.modus === "monat") {
      setChartMonat(zeitraum.monat);
    } else if (zeitraum.modus !== "saison") {
      setChartMonat(zeitraum.von.slice(0, 7));
    }
  }, [zeitraum.modus, zeitraum.monat, zeitraum.von]);

  useEffect(() => {
    let abgebrochen = false;
    fetch(`api/waermepumpe/kpi/monat?month=${chartMonat}${geraetewahl.frage}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!abgebrochen) setMonat({ m: chartMonat, tage: d?.tage ?? [] });
      })
      .catch(() => {
        if (!abgebrochen) setMonat({ m: chartMonat, tage: [] });
      });

    return () => {
      abgebrochen = true;
    };
  }, [chartMonat, geraetewahl.frage]);

  const tage = monat?.m === chartMonat ? monat.tage : null;
  const diagrammdaten = tage ? diagramm(groesse, tage) : null;
  // Reihen ohne jeden Wert im Monat (z. B. Kühlen im Winter) gar nicht anbieten.
  const balken = diagrammdaten?.balken.filter((r) => r.werte.some((v) => v > 0)) ?? [];
  const linien = diagrammdaten?.linien.filter((r) => r.werte.some((v) => v != null)) ?? [];
  const key = (id: string) => `${groesse}:${id}`;
  const legende: LegendenEintrag[] = [
    ...balken.map((r) => ({ id: key(r.id), label: r.label, farbe: r.farbe })),
    ...linien.map((r) => ({ id: key(r.id), label: r.label, farbe: r.farbe, linie: r.strich ?? "" })),
  ];
  const cop = (v: number | null) => (v == null || v === 0 ? "–" : zahlText(v, 2));
  const grad = (v: number | null) => (v == null ? "–" : `${zahlText(v, 1)} °C`);
  const durchAbtauung = kpi ? Math.min(kpi.takte, 2 * kpi.abtauungen) : 0;

  return (
    <Seite
      titel="Wärmepumpe Auswertung"
      aktionen={
        <>
          {geraetewahl.wahl}
          {zeitraum.wahl}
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
          {geraetewahl.geraete.length > 1 && (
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
              wert={zahlText(kpi.waermeKwh, 0)}
              einheit="kWh"
              neben={kpi.kaelteKwh > 0 ? `dazu ${zahlText(kpi.kaelteKwh, 0)} kWh Kälte` : undefined}
            />
            <Kennzahl label="Strombedarf" wert={zahlText(kpi.energieKwh, 0)} einheit="kWh" />
            <Kennzahl
              label="Aus PV und Speicher"
              wert={zahlText(kpi.pvSpeicherAnteil, 0)}
              einheit="%"
              neben={`${zahlText(kpi.pvSpeicherKwh, 0)} kWh, direkt aus PV ${zahlText(kpi.pvAnteil, 0)} %`}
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
                        <Punkt farbe={FARBEN.heizen} />
                        Heizen
                      </th>
                      <td>{zahlText(kpi.energieHeizKwh, 1)}</td>
                      <td>{zahlText(kpi.energieHeizAnteil, 0)} %</td>
                      <td>{zahlText(kpi.waermeHeizKwh, 1)}</td>
                      <td>{cop(kpi.copHeiz)}</td>
                    </tr>
                    <tr>
                      <th scope="row">
                        <Punkt farbe={FARBEN.warmwasser} />
                        Warmwasser
                      </th>
                      <td>{zahlText(kpi.energieWwKwh, 1)}</td>
                      <td>{zahlText(kpi.energieWwAnteil, 0)} %</td>
                      <td>{zahlText(kpi.waermeWwKwh, 1)}</td>
                      <td>{cop(kpi.copWw)}</td>
                    </tr>
                    <tr>
                      <th scope="row">
                        <Punkt farbe={FARBEN.kuehlen} />
                        Kühlen
                      </th>
                      <td>{zahlText(kpi.energieKuehlKwh, 1)}</td>
                      <td>{zahlText(kpi.energieKuehlAnteil, 0)} %</td>
                      <td>
                        {zahlText(kpi.kaelteKwh, 1)}
                        {kpi.kaelteKwh > 0 ? "*" : ""}
                      </td>
                      <td>{cop(kpi.copKuehl)}</td>
                    </tr>
                    <tr>
                      <th scope="row">
                        <Punkt farbe={FARBEN.standby} />
                        Standby
                      </th>
                      <td>{zahlText(kpi.energieStandbyKwh, 1)}</td>
                      <td>{zahlText(kpi.energieStandbyAnteil, 0)} %</td>
                      <td>–</td>
                      <td>–</td>
                    </tr>
                  </tbody>
                  <tfoot>
                    <tr>
                      <th scope="row">Gesamt</th>
                      <td>{zahlText(kpi.energieKwh, 1)}</td>
                      <td>100 %</td>
                      <td>{zahlText(kpi.waermeKwh, 1)}</td>
                      <td>{cop(kpi.cop)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <p className="ui-neben" style={{ marginTop: 8 }}>
                {kpi.kaelteKwh > 0 && "* abgegebene Kälte. "}Im Strom enthalten: Heizkreispumpe{" "}
                {zahlText(kpi.energiePumpeKwh ?? 0, 1)} kWh ({zahlText(kpi.energiePumpeAnteil ?? 0, 1)} %)
              </p>
            </Karte>
            <Karte titel="Kompressor und Wetter">
              <Werteliste
                zeilen={[
                  ["Laufzeit", `${zahlText(kpi.kompressorH, 1)} h`],
                  ["davon Heizen", `${zahlText(kpi.heizH, 1)} h (${zahlText(kpi.heizAnteil, 0)} %)`],
                  ["davon Warmwasser", `${zahlText(kpi.wwH, 1)} h (${zahlText(kpi.wwAnteil, 0)} %)`],
                  kpi.kuehlH > 0 && ["davon Kühlen", `${zahlText(kpi.kuehlH, 1)} h`],
                  [
                    "Starts",
                    `${zahlText(kpi.takte, 0)}, davon ${zahlText(Math.max(0, kpi.takte - durchAbtauung), 0)} Kaltstarts`,
                  ],
                  ["Abtauungen (je zwei Starts)", zahlText(kpi.abtauungen, 0)],
                  kpi.kompHzMittel != null && [
                    "Kompressorfrequenz min / max / Mittel",
                    `${zahlText(kpi.kompHzMin!, 0)} / ${zahlText(kpi.kompHzMax!, 0)} / ${zahlText(kpi.kompHzMittel, 0)} ${kpi.kompHzEinheit}`,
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
        zusatz={diagrammdaten?.zusatz}
        rechts={
          <>
            <MonthNav value={chartMonat} onChange={setChartMonat} />
            <ChartDownloadButton dateiname="wp-kennzahlen" />
          </>
        }
      >
        <Umschalter label="Dargestellte Größe" optionen={GROESSEN} wert={groesse} onChange={setGroesse} />
        {!diagrammdaten || !tage ? (
          <div className="ui-leer">Daten werden geladen …</div>
        ) : legende.length === 0 ? (
          <div className="ui-leer">Für {monatText(chartMonat)} liegen hierzu keine Werte vor.</div>
        ) : (
          <div style={{ marginTop: 10 }}>
            <BalkenDiagramm
              beschreibung={`Wärmepumpe im ${monatText(chartMonat)}: ${diagrammdaten.zusatz}`}
              anzahl={tage.length}
              xMitte
              xTicks={[1, 8, 15, 22, 29].filter((t) => t <= tage.length).map((t) => ({ i: t - 1, l: `${t}.` }))}
              titel={(i) => `${i + 1}. ${monatText(chartMonat)}`}
              einheit={diagrammdaten.einheit}
              nachkommastellen={diagrammdaten.nk}
              max={diagrammdaten.max}
              summe
              balken={balken.filter((r) => !aus.has(key(r.id)))}
              linien={linien.filter((r) => !aus.has(key(r.id)))}
            />
            {legende.length > 1 && <Legende eintraege={legende} aus={aus} onToggle={toggle} />}
          </div>
        )}
      </Karte>

      <div className="ui-spalten">
        <CopScatter frage={geraetewahl.frage} />
        <WaermeScatter frage={geraetewahl.frage} />
      </div>
      <AutarkieStrahlung />
      <Weblinks roles="heatpump" titel="Weboberfläche der Wärmepumpe" />
    </Seite>
  );
}
