// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Heizlast je Raum: Ergebnisse zur Gebäudehülle. Eingegeben wird unter „Gebäude & Anlagen“, gerechnet auf dem Server.

import { useEffect, useState, type ReactNode } from "react";
import { KLIMAKARTE } from "../anlage/AnlageHaus";
import { grad, zahlText } from "../ui/chartUtils";
import { darf } from "../rahmen/rechte";
import { Hinweisbox, Karte, Kennzahl, Kennzahlen, Klappzeile, Seite, Werteliste } from "../ui/Bausteine";

interface RaumLast {
  id: string;
  name: string;
  m2: number | null;
  soll: number;
  sollAus?: "raum" | "thermostat" | "haus" | "norm";
  wk: number | null;
  watt: number | null;
  wJeM2: number | null;
  anteile: Record<string, number>;
  fehlt: string[];
  annahmen: string[];
  innen?: number;
  austausch?: Array<{ name: string; watt: number }>;
}

interface Rechenweg {
  soll: number;
  boden: Array<{
    m2: number;
    k: number;
    belag: string | null;
    wert: number;
    abstand: number;
    abstandAngenommen: boolean;
  }>;
  norm: number;
  mittel: number | null;
  mittelIst: number | null;
  unten: number | null;
  untenPauschal: boolean;
  ohneBoden: boolean;
  innen?: number;
}

interface RaumFlaeche {
  id: string;
  name: string;
  watt: number;
  vorlauf: number | null;
  oberflaeche: number | null;
  zuWarm: boolean;
  literH: number | null;
  schleifen: number;
  jeSchleife: number | null;
  moeglich: number | null;
  weg: Rechenweg;
  hinweise: string[];
}

interface Flaechen {
  raeume: RaumFlaeche[];
  vorlauf: number | null;
  bestimmt: string | null;
  ohne: string[];
  literH: number;
  spreizung: number;
  spreizungGemessen: boolean;
  geliefert: number | null;
  punkte: Array<{
    aussen: number;
    berechnet: number | null;
    haus: number | null;
    gemessen: number | null;
    kurve: number | null;
    heizung: number | null;
  }>;
}

interface Vorlauf {
  vorlauf: number;
  spreizung: number;
  abweichung: number | null;
  durchfluss?: number | null;
  tage: number;
}

interface Bilanz {
  tage: number;
  aussen: number;
  raum: number;
  verlust: number;
  heizung: number;
  strom: number | null;
  personen: number | null;
  sonne?: number | null;
  rest: number;
}

interface KalteTage {
  tage: string[];
  aussen: number | null;
  raeume: Array<{ id: string; name: string; soll: number; mittel: number; kaeltester: number; tage: number }>;
  ohne: string[];
  spanne: number | null;
  mittel: number | null;
}

interface Waerme {
  quellen: Array<{ name: string; art: "gemessen" | "nutzungsgrad" | "geschaetzt"; grad?: number }>;
  ohne: string[];
  mitWarmwasser: boolean;
  abgelesen: boolean;
  tage: number;
}

const herkunft = (q: Waerme["quellen"][number]) =>
  q.art === "gemessen"
    ? `${q.name}, Wärme gemessen`
    : `${q.name}, ${q.art === "geschaetzt" ? "geschätzter Verbrauch" : "Verbrauch"}${q.grad ? ` mal ${zahlText(q.grad * 100, 0)} % Nutzungsgrad` : ""}`;

interface Daten {
  htAusweis?: number | null;
  waerme?: Waerme;
  sollThermostat?: boolean;
  flaechen?: Flaechen;
  vorlauf?: Vorlauf | null;
  heizgrenze?: number | null;
  aussen: { wert: number; quelle: "hand" | "annahme" };
  gemessen: number | null;
  anteile: Record<string, string>;
  heizlast: {
    raeume: RaumLast[];
    wk: number;
    watt: number;
    m2: number;
    anteile: Record<string, number>;
    vollstaendig: boolean;
    offen: number;
    luftwechsel: number;
    n50: { wert: number; angenommen: boolean };
    bruecken: number;
    grundriss?: number;
    ht?: number | null;
  } | null;
}

function Balken({
  anteile,
  einheit = "W/K",
  nachkommastellen = 1,
}: {
  anteile: Array<[string, number]>;
  einheit?: string;
  nachkommastellen?: number;
}) {
  const max = Math.max(...anteile.map(([, w]) => w), 1);
  const summe = anteile.reduce((n, [, w]) => n + w, 0) || 1;
  return (
    <div className="hl-balken">
      {anteile.map(([anteilname, anteilwert]) => (
        <div key={anteilname}>
          <div className="hl-zeile">
            <span>{anteilname}</span>
            <span>
              {zahlText(anteilwert, nachkommastellen)} {einheit}, {zahlText((100 * anteilwert) / summe, 0)} %
            </span>
          </div>
          <div className="hl-bahn">
            <span style={{ width: `${(100 * anteilwert) / max}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

const ganzeGrad = (v: number | null) => (v == null ? "–" : `${zahlText(v, 0)} °C`);
const w10 = (v: number) => `${zahlText(Math.round(v / 10) * 10, 0)} W`;

// Die Antwort auf „Reichen die Heizflächen?“ in ein, zwei Sätzen.
function antwort(flaechen: Flaechen): string {
  const geliefert = flaechen.geliefert;
  const eng = flaechen.raeume[0];
  const kaeltester = flaechen.punkte[0];
  if (geliefert == null) {
    return flaechen.vorlauf == null
      ? `Nein. ${eng.name} wird allein über die eingetragene Heizfläche nicht warm.`
      : `Ja, wenn das Heizwasser am kältesten Tag mit ${ganzeGrad(flaechen.vorlauf)} aus der Heizung kommt.${flaechen.raeume.length > 1 ? ` Am meisten braucht ${eng.name}.` : ""}`;
  }

  const knapp = flaechen.raeume.filter((r) => r.vorlauf == null || r.vorlauf > geliefert + 0.5);
  const kommt = `Am kältesten Tag kommt das Heizwasser mit rund ${ganzeGrad(geliefert)} aus der Heizung.`;
  if (!knapp.length && kaeltester.gemessen != null && kaeltester.gemessen > geliefert + 2) {
    return `Rechnerisch ja, nach den Messungen nicht sicher. ${kommt} Das Haus brauchte an kalten Tagen aber mehr Wärme als berechnet.`;
  }
  if (!knapp.length) {
    return `Ja. ${kommt} Das reicht für jeden Raum${flaechen.raeume.length > 1 ? `, am meisten braucht ${eng.name} mit ${ganzeGrad(eng.vorlauf)}` : ""}.`;
  }
  const wer =
    knapp.length > 3 ? `${knapp.length} von ${flaechen.raeume.length} Räumen` : knapp.map((r) => r.name).join(", ");
  if (kaeltester.gemessen != null && kaeltester.gemessen <= geliefert + 0.5) {
    return `Ja, nach den Messungen. ${kommt} Rein rechnerisch ist das zu wenig für ${wer}. Menschen, Geräte und Sonne heizen aber mit, und die Wärme verteilt sich im Haus.`;
  }
  if (kaeltester.haus != null && kaeltester.haus <= geliefert + 0.5) {
    return `Zusammen ja, einzeln nicht überall. ${kommt} Das ist zu wenig für ${wer}, wenn sich die Wärme nicht im Haus verteilt.`;
  }
  return `Rechnerisch nicht überall. ${kommt} Zu wenig ist das für ${wer}.`;
}

const nachbar = (w = 0) => {
  if (Math.abs(w) < 5) return "";
  if (w > 0) return `, davon ${w10(w)} an kühlere Nachbarräume`;
  return `, ${w10(-w)} aus wärmeren Nachbarräumen sind abgezogen`;
};

// Der Rechenweg eines Raums mit seinen Zahlen: erst die eingetragenen Daten, dann Schritt für Schritt bis zur
// Wassermenge.
function Rechnung({ raumFlaeche, flaechen, aussen }: { raumFlaeche: RaumFlaeche; flaechen: Flaechen; aussen: number }) {
  const rechenweg = raumFlaeche.weg;
  const watt = (x: number) => `${zahlText(x, 0)} W`;
  const kelvin = (x: number) => `${zahlText(x, 1)} K`;
  const wattJeKelvin = rechenweg.boden.reduce((n, b) => n + b.m2 * b.k, 0);
  const spreizung = flaechen.spreizung;
  const nurBoden = !rechenweg.norm;
  const nurKoerper = !rechenweg.boden.length;
  const rechenzeile = (titel: string, wie: ReactNode, wert: string): [ReactNode, ReactNode] => [
    <>
      {titel}
      <span className="hl-wie">{wie}</span>
    </>,
    wert,
  ];

  return (
    <>
      <p className="hl-teil">Eingetragene Heizfläche</p>
      <Werteliste
        zeilen={[
          ...rechenweg.boden.flatMap((bodenflaeche, i): Array<[ReactNode, ReactNode]> => [
            rechenzeile(
              rechenweg.boden.length > 1 ? `Fußbodenheizung ${i + 1}` : "Fußbodenheizung",
              `${bodenflaeche.belag ?? "Belag nicht angegeben, gerechnet wie Holz"}, Rohre alle ${zahlText(bodenflaeche.abstand, bodenflaeche.abstand % 1 ? 1 : 0)} cm${bodenflaeche.abstandAngenommen ? " (angenommen)" : ""}`,
              `${zahlText(bodenflaeche.m2, 1)} m²`,
            ),
            rechenzeile(
              "Wärmeabgabe je m² und Grad",
              `aus Verlegeabstand und Wärmewiderstand des Belags, hier ${zahlText(bodenflaeche.wert, 2)} m²K/W`,
              `${zahlText(bodenflaeche.k, 2)} W`,
            ),
          ]),
          rechenweg.norm > 0 && rechenzeile("Heizkörper", "Normwärmeleistung bei 75/65/20 °C", watt(rechenweg.norm)),
        ]}
      />
      <p className="hl-teil">Rechenweg</p>
      <Werteliste
        zeilen={[
          rechenzeile(
            "Wärmebedarf am kältesten Tag",
            `bei ${grad(rechenweg.soll)} innen und ${grad(aussen)} außen${rechenweg.ohneBoden ? ", ohne den Verlust durch den beheizten Boden" : ""}${nachbar(rechenweg.innen)}`,
            watt(raumFlaeche.watt),
          ),
          nurBoden &&
            rechenzeile(
              "Heizfläche gibt je Grad ab",
              `${rechenweg.boden.map((b) => `${zahlText(b.m2, 1)} m² × ${zahlText(b.k, 2)} W`).join(" + ")}. Gemeint ist jedes Grad, das das Wasser wärmer ist als der Raum`,
              watt(wattJeKelvin),
            ),
          rechenweg.mittel != null &&
            raumFlaeche.watt > 0 &&
            rechenzeile(
              "Wasser im Mittel wärmer als der Raum",
              nurBoden
                ? `${watt(raumFlaeche.watt)} ÷ ${watt(wattJeKelvin)}`
                : nurKoerper
                  ? `für ${zahlText((100 * raumFlaeche.watt) / rechenweg.norm, 0)} % der Normwärmeleistung, die volle gilt bei 50 K`
                  : "so viel, dass Boden und Heizkörper zusammen den Bedarf decken",
              kelvin(rechenweg.mittel),
            ),
          raumFlaeche.vorlauf != null &&
            rechenweg.mittel != null &&
            rechenzeile(
              "Nötiger Vorlauf",
              `${grad(rechenweg.soll)} + ${kelvin(rechenweg.mittel)} + gut die halbe Spreizung`,
              grad(raumFlaeche.vorlauf),
            ),
          raumFlaeche.vorlauf != null &&
            rechenzeile(
              "Rücklauf dabei",
              `Vorlauf − ${kelvin(spreizung)} Spreizung, ${flaechen.spreizungGemessen ? "gemessen" : "angenommen"}`,
              grad(raumFlaeche.vorlauf - spreizung),
            ),
          raumFlaeche.literH != null &&
            rechenzeile(
              "Wassermenge dabei",
              [
                `(${watt(raumFlaeche.watt)}`,
                rechenweg.unten! >= 1 &&
                  ` + ${watt(rechenweg.unten!)} nach unten${rechenweg.untenPauschal ? ", pauschal 20 %" : ""}`,
                `) ÷ (1,163 × ${kelvin(spreizung)}) = ${zahlText(raumFlaeche.literH, 0)} l/h`,
                raumFlaeche.jeSchleife != null &&
                  raumFlaeche.schleifen > 1 &&
                  `, verteilt auf ${raumFlaeche.schleifen} Schleifen`,
              ]
                .filter(Boolean)
                .join(""),
              raumFlaeche.jeSchleife != null
                ? `${zahlText(raumFlaeche.jeSchleife, 1)} l/min${raumFlaeche.schleifen > 1 ? " je Schleife" : ""}`
                : `${zahlText(raumFlaeche.literH / 60, 1)} l/min`,
            ),
          raumFlaeche.oberflaeche != null &&
            rechenzeile("Oberfläche des Bodens dabei", "im Mittel", ganzeGrad(raumFlaeche.oberflaeche)),
        ]}
      />
      {raumFlaeche.moeglich != null && rechenweg.mittelIst != null && (
        <>
          <p className="hl-teil">Bei deinem Vorlauf von {grad(flaechen.geliefert!)}</p>
          <Werteliste
            zeilen={[
              rechenzeile(
                "Wasser im Mittel wärmer als der Raum",
                `bei ${kelvin(spreizung)} Spreizung`,
                kelvin(rechenweg.mittelIst),
              ),
              rechenzeile(
                "Heizfläche gibt ab",
                nurBoden ? `${kelvin(rechenweg.mittelIst)} × ${watt(wattJeKelvin)}` : "nach denselben Kennwerten",
                w10(raumFlaeche.moeglich),
              ),
              rechenzeile(
                "Anteil am Wärmebedarf",
                raumFlaeche.moeglich < raumFlaeche.watt
                  ? "den Rest müssten Menschen, Geräte, Sonne und Nachbarräume decken"
                  : "die Heizfläche allein reicht",
                raumFlaeche.watt > 0 ? `${zahlText((100 * raumFlaeche.moeglich) / raumFlaeche.watt, 0)} %` : "–",
              ),
            ]}
          />
        </>
      )}
    </>
  );
}

function Heizflaechen({
  flaechen,
  aussen,
  alle,
  vorlauf,
}: {
  flaechen: Flaechen;
  aussen: number;
  alle: boolean;
  vorlauf?: Vorlauf | null;
}) {
  if (!flaechen.raeume.length) {
    return (
      <Karte titel="Reichen die Heizflächen?">
        <div className="ui-leer">
          Trage bei den Räumen die Heizflächen ein, zum Beispiel belegte Fläche und Verlegeabstand der Fußbodenheizung.
        </div>
      </Karte>
    );
  }

  const mitHaus = flaechen.punkte.some((p) => p.haus != null);
  const mitMessung = flaechen.punkte.some((p) => p.gemessen != null);
  const echt = flaechen.punkte.some((p) => p.heizung != null);
  const ist = (p: Flaechen["punkte"][number]) => (echt ? p.heizung : p.kurve);
  const mitKurve = flaechen.punkte.some((p) => ist(p) != null);
  const kalt = flaechen.punkte[0];
  const hat = ist(kalt);
  const was = echt ? "deine Heizung" : "deine Heizkurve";
  return (
    <div className="ui-spalten">
      <Karte
        titel="Reichen die Heizflächen?"
        zusatz={`bei ${grad(aussen)} außen`}
        info={
          <>
            <p>
              Je wärmer das Heizwasser und je größer die Heizfläche, desto mehr Wärme kommt in den Raum. Rechts steht,
              wie warm das Wasser aus der Heizung kommen muss (Vorlauf), damit der Raum am kältesten Tag warm bleibt.
            </p>
            <p>
              Auf dem Weg durch den Boden kühlt das Wasser ab. Dieser Unterschied zwischen Vorlauf und Rücklauf heißt
              Spreizung.{" "}
              {flaechen.spreizungGemessen
                ? `Gerechnet wird mit ${zahlText(flaechen.spreizung, 1)} K, so viel misst FLUX bei deiner Heizung.`
                : `Gerechnet wird mit angenommenen ${zahlText(flaechen.spreizung, 0)} K, bis FLUX genug Heizbetrieb einer Wärmepumpe aufgezeichnet hat.`}
            </p>
            <p>So wird jeder Raum für sich gerechnet. Klappe einen Raum auf, um die Zahlen zu sehen:</p>
            <ol>
              <li>
                <b>Wärmebedarf:</b> was der Raum am kältesten Tag verliert.
              </li>
              <li>
                <b>Spreizung:</b> für alle Räume dieselbe, sie wird vorgegeben.
              </li>
              <li>
                <b>Vorlauf:</b> so warm, dass die Heizfläche genau den Bedarf abgibt. Eine kleinere Fläche braucht
                wärmeres Wasser.
              </li>
              <li>
                <b>Wassermenge:</b> so viel, dass das Wasser dabei um die Spreizung abkühlt. Sie hängt vom Bedarf ab,
                nicht von der Heizfläche. Was der Boden nach unten abgibt, ist eingerechnet.
              </li>
            </ol>
            <p>
              Der Bodenbelag wirkt wie eine Dämmschicht: Fliesen geben am meisten Wärme ab, Teppich am wenigsten.
              Angenommen sind Zementestrich mit 45 mm über dem Rohr und Rohre mit 14 bis 17 mm. Belag, Fläche und
              Verlegeabstand trägst du unter <a href="#/anlage">Gebäude & Anlagen</a> beim Raum ein.
            </p>
            <p>
              In Wirklichkeit bekommen alle Räume denselben Vorlauf. Räume, die weniger bräuchten, haben dann Reserve.
            </p>
          </>
        }
      >
        <p className="hl-antwort">{antwort(flaechen)}</p>
        {flaechen.raeume.map((raumFlaeche) => (
          <Klappzeile
            key={raumFlaeche.id}
            name={raumFlaeche.name}
            neben={[
              `braucht ${w10(raumFlaeche.watt)}`,
              raumFlaeche.moeglich != null &&
                `bekommt bei ${ganzeGrad(flaechen.geliefert)} bis zu ${w10(raumFlaeche.moeglich)}`,
              raumFlaeche.zuWarm && "Boden würde zu warm",
            ]
              .filter(Boolean)
              .join(", ")}
            wert={raumFlaeche.vorlauf == null ? "reicht nicht" : `ab ${ganzeGrad(raumFlaeche.vorlauf)}`}
          >
            <Rechnung raumFlaeche={raumFlaeche} flaechen={flaechen} aussen={aussen} />
            {raumFlaeche.zuWarm && (
              <p className="ui-neben ui-abstand">
                Der Boden müsste wärmer werden als{" "}
                {raumFlaeche.oberflaeche! > 33 ? "zulässig" : "in Wohnräumen üblich (29 °C)"}. Die Fläche allein reicht
                am kältesten Tag nicht.
              </p>
            )}
            {raumFlaeche.hinweise.length > 0 && (
              <p className="ui-neben ui-abstand">{raumFlaeche.hinweise.join(". ")}.</p>
            )}
          </Klappzeile>
        ))}
        {flaechen.ohne.length > 0 && (
          <p className="ui-neben ui-abstand">Ohne auswertbare Heizfläche: {flaechen.ohne.join(", ")}.</p>
        )}
      </Karte>
      <Karte
        titel="Vorlauftemperatur"
        info={
          <>
            <p>
              <b>Jeder Raum</b> für sich: Vorlauf, den der anspruchsvollste Raum braucht, wenn ihm die anderen nicht
              helfen.
            </p>
            <p>
              <b>Ganzes Haus</b>: Vorlauf, bei dem alle Heizflächen zusammen die Heizlast decken. Das passt besser, wenn
              sich die Wärme verteilt, etwa durch eine Lüftungsanlage und offene Türen.
            </p>
            <p>
              <b>Nach Messung</b>: wie „ganzes Haus“, aber mit der Heizwärme, die an kalten Tagen wirklich nötig war.
              Menschen, Geräte und Sonne sind darin schon berücksichtigt.
            </p>
            {echt && (
              <p>
                <b>Deine Heizung</b>: Vorlauf, den die Wärmepumpe nach Heizkurve und Messung wirklich liefert.
              </p>
            )}
            <p>
              Alle Spalten gelten für {zahlText(flaechen.spreizung, 1)} K Spreizung,{" "}
              {flaechen.spreizungGemessen ? "gemessen bei deiner Heizung" : "angenommen"}.
            </p>
          </>
        }
      >
        <div className="ui-tabrahmen">
          <table className="ui-tab hl-vorlauf">
            <thead>
              <tr>
                <th scope="col">außen</th>
                <th scope="col">jeder Raum</th>
                {mitHaus && <th scope="col">ganzes Haus</th>}
                {mitMessung && <th scope="col">nach Messung</th>}
                {mitKurve && <th scope="col">{was}</th>}
              </tr>
            </thead>
            <tbody>
              {flaechen.punkte.map((p) => (
                <tr key={p.aussen}>
                  <th scope="row">{grad(p.aussen)}</th>
                  <td>{ganzeGrad(p.berechnet)}</td>
                  {mitHaus && <td>{ganzeGrad(p.haus)}</td>}
                  {mitMessung && <td>{ganzeGrad(p.gemessen)}</td>}
                  {mitKurve && <td>{ganzeGrad(ist(p))}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!alle && (
          <p className="ui-neben ui-abstand">Es fehlen noch Räume oder Heizflächen. Der Bedarf kann höher liegen.</p>
        )}
        {echt && vorlauf && (
          <p className="ui-neben ui-abstand">
            Gemessen beim Heizen an {vorlauf.tage} {vorlauf.tage === 1 ? "Tag" : "Tagen"}: Vorlauf im Mittel{" "}
            {grad(vorlauf.vorlauf)} bei {zahlText(vorlauf.spreizung, 1)} K Spreizung
            {vorlauf.abweichung != null &&
              (Math.abs(vorlauf.abweichung) < 0.3
                ? ", nah am Sollwert"
                : `, ${zahlText(Math.abs(vorlauf.abweichung), 1)} K ${vorlauf.abweichung > 0 ? "über" : "unter"} dem Sollwert`)}
            .
          </p>
        )}
        {alle && hat != null && kalt.berechnet != null && (
          <p className="ui-neben ui-abstand">
            {hat > kalt.berechnet + 2
              ? `Am kältesten Tag liegt ${was} ${zahlText(hat - kalt.berechnet, 0)} K über dem berechneten Bedarf. Senke die Heizkurve nur in kleinen Schritten und beobachte die Räume.`
              : hat < (kalt.gemessen ?? kalt.haus ?? kalt.berechnet) - 1
                ? `Am kältesten Tag liegt ${was} unter dem Bedarf. Bleiben alle Räume warm, helfen Sonne, Geräte oder andere Heizungen mit, oder das Haus braucht weniger als berechnet.`
                : `Am kältesten Tag passt ${was} zum Bedarf.`}
          </p>
        )}
        <p className="ui-neben ui-abstand">
          Berechnete Wassermenge aller Räume am kältesten Tag: {zahlText(flaechen.literH / 60, 0)} l/min.
          {vorlauf?.durchfluss != null &&
            ` Gemessen fließen beim Heizen im Mittel ${zahlText(vorlauf.durchfluss, 0)} l/min.`}{" "}
          Die Rechnung ist kein hydraulischer Abgleich nach Verfahren B.
        </p>
      </Karte>
    </div>
  );
}

const tagKurz = (t: string) => `${Number(t.slice(8, 10))}.${Number(t.slice(5, 7))}.`;

function Gemessen({ kalteTage }: { kalteTage: KalteTage }) {
  if (!kalteTage.tage.length || !kalteTage.raeume.length) {
    return (
      <Karte titel="An den kältesten Tagen gemessen">
        <p className="ui-neben">
          {!kalteTage.tage.length ? (
            "Es sind noch keine Heiztage mit Außentemperatur aufgezeichnet."
          ) : (
            <>
              Für keinen Raum sind an diesen Tagen Temperaturen aufgezeichnet. Ordne den Räumen Thermostate oder Fühler
              zu und wähle deren Temperatur bei der <a href="#/quellen">Quelle</a> zum Aufzeichnen aus.
            </>
          )}
        </p>
      </Karte>
    );
  }

  const kuehl = kalteTage.raeume.filter((r) => r.mittel < r.soll - 0.7);
  const warm = kalteTage.raeume.filter((r) => r.mittel > r.soll + 1.5);
  const namen = (l: typeof kuehl) => l.map((r) => r.name).join(", ");
  const diff = (x: number) => `${x > 0 ? "+" : ""}${zahlText(x, 1)} K`;
  const gleich = kalteTage.spanne != null && kalteTage.spanne <= 1.5;
  return (
    <Karte
      titel="An den kältesten Tagen gemessen"
      zusatz={`im Mittel ${grad(kalteTage.aussen!)} außen`}
      info={
        <>
          <p>
            Mittlere Raumtemperatur an den {kalteTage.tage.length} kältesten Tagen der letzten 180 Tage:{" "}
            {kalteTage.tage.map(tagKurz).join(", ")}
          </p>
          <p>
            „Kältester Tag“ ist das niedrigste Tagesmittel des Raums in dieser Zeit. Verglichen wird mit der
            Raumtemperatur, für die FLUX die Heizlast rechnet, nicht mit dem Thermostat.
          </p>
        </>
      }
    >
      <div className="ui-tabrahmen">
        <table className="ui-tab">
          <thead>
            <tr>
              <th scope="col">Raum</th>
              <th scope="col">im Mittel</th>
              <th scope="col">kältester Tag</th>
              <th scope="col">zum Ziel</th>
            </tr>
          </thead>
          <tbody>
            {kalteTage.raeume.map((r) => (
              <tr key={r.id}>
                <th scope="row">{r.name}</th>
                <td>{grad(r.mittel)}</td>
                <td>{grad(r.kaeltester)}</td>
                <td>{diff(r.mittel - r.soll)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="ui-neben ui-abstand">
        {kuehl.length
          ? `Zu kühl: ${namen(kuehl)}. ${gleich ? "Hier hilft nur ein wärmerer Vorlauf." : "Hier hilft mehr Durchfluss, und wenn alle Räume zu kühl sind, ein wärmerer Vorlauf."}`
          : "Kein Raum war zu kühl."}
        {warm.length > 0 &&
          ` Deutlich wärmer als das Ziel: ${namen(warm)}.${gleich ? " Der Vorlauf kann niedriger sein." : " Hier kann der Durchfluss kleiner sein."}`}
      </p>
      {kalteTage.spanne != null && (
        <p className="ui-neben ui-abstand">
          {gleich
            ? `Zwischen dem wärmsten und dem kühlsten Raum liegen nur ${zahlText(kalteTage.spanne, 1)} K. Die Wärme verteilt sich im Haus, für den Vorlauf zählt deshalb die Spalte „ganzes Haus“. Einen Abgleich der Heizkreise braucht es dafür nicht.`
            : `Zwischen dem wärmsten und dem kühlsten Raum liegen ${zahlText(kalteTage.spanne, 1)} K.`}
        </p>
      )}
      {kalteTage.ohne.length > 0 && (
        <p className="ui-neben ui-abstand">Ohne aufgezeichnete Temperatur: {kalteTage.ohne.join(", ")}.</p>
      )}
    </Karte>
  );
}

// Warum liefert die Heizung weniger, als das Haus verliert? Weil Menschen, Geräte und Sonne mitheizen.
function Mitheizer({ bilanz, grenze, offen }: { bilanz: Bilanz; grenze: number | null; offen: number }) {
  const anteile: Array<[string, number]> = [["Heizung", bilanz.heizung]];
  if (bilanz.strom != null) anteile.push(["Strom im Haushalt", bilanz.strom]);
  if (bilanz.personen != null) anteile.push(["Menschen", bilanz.personen]);
  if (bilanz.sonne != null) anteile.push(["Sonne durch die Fenster", bilanz.sonne]);
  const rest = bilanz.sonne != null ? "Rest" : "Sonne und Rest";
  if (bilanz.rest > 0) anteile.push([rest, bilanz.rest]);
  return (
    <Karte
      titel="Was das Haus warm hält"
      zusatz={`im Mittel ${grad(bilanz.aussen)} außen`}
      info={
        <>
          <p>
            Mittlere Leistung an den {bilanz.tage} kältesten Tagen. Der Verlust ist berechnet: Verlustwert mal
            Temperaturunterschied zwischen innen ({grad(bilanz.raum)}) und außen.
          </p>
          <p>
            Der Strom ist der gemessene Verbrauch ohne elektrische Heizgeräte und Auto. Er wird im Haus fast vollständig
            zu Wärme. Für jeden Menschen zählen 60 Watt im Tagesmittel.
          </p>
          {bilanz.sonne != null && (
            <p>
              Die Sonne rechnet FLUX aus der Einstrahlung der Wetterdaten, dem Sonnenstand und den Fenstern mit
              Richtung, g-Wert und Verschattung.
            </p>
          )}
          <p>
            „{rest}“ ist, was dann noch fehlt. Darin stecken auch Ungenauigkeiten der Rechnung und andere Heizgeräte.
          </p>
        </>
      }
    >
      <p>
        Berechneter Verlust: <b>{zahlText(bilanz.verlust / 1000, 1)} kW</b>. Gedeckt wurde er so:
      </p>
      <Balken anteile={anteile} einheit="W" nachkommastellen={0} />
      {bilanz.rest < 0 && (
        <p className="ui-neben ui-abstand">
          Zusammen sind das {zahlText(-bilanz.rest, 0)} W mehr als der berechnete Verlust. Das Haus verliert also mehr
          als angenommen, oder ein Teil der Wärme wurde gespeichert.
        </p>
      )}
      {offen > 0 && (
        <p className="ui-neben ui-abstand">
          Bei {offen} {offen === 1 ? "Fenster" : "Fenstern"} fehlt die Himmelsrichtung, die Sonne zählt dort nicht mit.
        </p>
      )}
      {grenze != null && grenze < bilanz.raum && (
        <p className="ui-neben ui-abstand">
          Deshalb braucht das Haus erst unter etwa {zahlText(grenze, 0)} °C außen eine Heizung, nicht schon unter{" "}
          {zahlText(bilanz.raum, 0)} °C.
        </p>
      )}
    </Karte>
  );
}

export function HeizlastPage() {
  const [daten, setDaten] = useState<Daten | null>(null);
  const [fehler, setFehler] = useState(false);
  const lade = () => {
    setFehler(false);
    fetch("api/anlage/heizlast")
      .then((r) => {
        if (!r.ok) throw 0;
        return r.json();
      })
      .then(setDaten)
      .catch(() => setFehler(true));
  };

  const [messung, setMessung] = useState<KalteTage | null>(null);
  const [bilanz, setBilanz] = useState<Bilanz | null>(null);
  const [ohneRichtung, setOhneRichtung] = useState(0);
  useEffect(() => {
    lade();
    fetch("api/anlage/kalte-tage")
      .then((r) => r.json())
      .then((j) => {
        setMessung(j.messung ?? null);
        setBilanz(j.bilanz ?? null);
        setOhneRichtung(j.fensterOhneRichtung ?? 0);
      })
      .catch(() => {});
  }, []);

  const info = (
    <>
      <p>
        Die Heizlast ist die Wärme, die ein Raum am kältesten Tag braucht, damit er warm bleibt. FLUX schätzt sie aus
        Wänden, Fenstern, Dach, Boden und Lüftung.
      </p>
      <p>
        Das ist kein Nachweis nach DIN EN 12831 und kein Energieausweis. Sonne, Personen und Geräte zählen nicht mit.
      </p>
      <p>
        Ist der Grundriss gezeichnet, rechnet FLUX auch die Wärme zwischen unterschiedlich warmen Räumen. Ein warmes Bad
        heizt seine kühleren Nachbarn mit und braucht deshalb selbst mehr. Für das ganze Haus gleicht sich das aus. Ohne
        Grundriss bleibt dieser Anteil weg.
      </p>
      <p>
        Ob das Rohrnetz die Wärme auch liefern kann, ist nicht Teil der Heizlast. Leitungsquerschnitte und Druckverluste
        kennt FLUX nicht.
      </p>
    </>
  );

  const heizlast = daten?.heizlast;
  const bearbeiten = darf("verwalten") ? (
    <a className="ui-btn" href="#/anlage">
      Angaben bearbeiten
    </a>
  ) : undefined;

  const sortiert = (x: Record<string, number>): Array<[string, number]> =>
    Object.entries(x)
      .map(([k, w]): [string, number] => [daten!.anteile[k], w])
      .sort((a, b) => b[1] - a[1]);

  if (!daten || !heizlast) {
    return (
      <Seite titel="Heizlast" info={info} aktionen={bearbeiten}>
        {fehler ? (
          <Hinweisbox art="fehler">
            Die Heizlast konnte nicht geladen werden.{" "}
            <button type="button" className="ui-btn" onClick={lade}>
              Erneut versuchen
            </button>
          </Hinweisbox>
        ) : (
          <Karte>
            <div className="ui-leer">{!daten ? "Wird berechnet …" : "Es sind noch keine Räume eingetragen."}</div>
          </Karte>
        )}
      </Seite>
    );
  }

  const fertig = heizlast.raeume.filter((r) => r.watt != null).sort((a, b) => b.wJeM2! - a.wJeM2!);
  const offen = heizlast.raeume.filter((r) => r.watt == null);
  const abw = daten.gemessen && heizlast.vollstaendig ? heizlast.wk / daten.gemessen - 1 : null;
  return (
    <Seite titel="Heizlast" info={info} aktionen={bearbeiten}>
      <Kennzahlen>
        <Kennzahl
          label={heizlast.vollstaendig ? "Heizlast des Hauses" : "Heizlast, Zwischenstand"}
          wert={fertig.length ? zahlText(heizlast.watt / 1000, 1) : "–"}
          einheit="kW"
          neben={heizlast.vollstaendig ? undefined : `${fertig.length} von ${heizlast.raeume.length} Räumen`}
        />
        <Kennzahl
          label="je Quadratmeter"
          wert={heizlast.m2 ? zahlText(heizlast.watt / heizlast.m2, 0) : "–"}
          einheit="W/m²"
        />
        <Kennzahl label="Verlust berechnet" wert={fertig.length ? zahlText(heizlast.wk, 0) : "–"} einheit="W/K" />
        <Kennzahl
          label="Verlust gemessen"
          wert={daten.gemessen != null ? zahlText(daten.gemessen, 0) : "–"}
          einheit="W/K"
          neben={
            daten.gemessen != null
              ? daten.waerme?.abgelesen
                ? "aus Heizwärme zwischen den Ablesungen"
                : `aus der Heizwärme kalter Tage${daten.waerme?.quellen.some((q) => q.art === "geschaetzt") ? ", teils geschätzt" : ""}`
              : daten.waerme?.quellen.length
                ? daten.waerme.abgelesen
                  ? "noch zu wenige Ablesungen"
                  : "noch zu wenige Heiztage"
                : "Heizung ohne Messwerte"
          }
        />
      </Kennzahlen>
      {daten.aussen.quelle === "annahme" && (
        <Hinweisbox>
          Die Normaußentemperatur fehlt, gerechnet wird mit angenommenen {grad(daten.aussen.wert)}. Schlage sie einmal
          auf der{" "}
          <a href={KLIMAKARTE} target="_blank" rel="noopener noreferrer">
            Klimakarte des Bundesverbands Wärmepumpe
          </a>{" "}
          nach und trage sie unter <a href="#/anlage">Gebäude & Anlagen</a> beim Haus ein.
        </Hinweisbox>
      )}
      {offen.length > 0 && (
        <Karte titel="Noch unvollständig" zusatz={String(offen.length)}>
          {offen.map((r) => (
            <div key={r.id} className="ui-posten">
              <div>
                {r.name}
                <div className="ui-neben">Es fehlt: {r.fehlt.join(", ")}</div>
              </div>
            </div>
          ))}
        </Karte>
      )}
      {abw != null && Math.abs(abw) > 0.25 && (
        <Hinweisbox>
          Berechnet und gemessen liegen {zahlText(Math.abs(abw) * 100, 0)} % auseinander.{" "}
          {abw > 0
            ? "Vielleicht dämmt das Haus besser als angenommen, oder einzelne Räume sind kühler."
            : "Vielleicht fehlt eine Außenfläche, oder das Haus ist undichter als angenommen."}{" "}
          FLUX korrigiert nichts von selbst, prüfe zuerst U-Werte und Flächen.
        </Hinweisbox>
      )}
      {heizlast.vollstaendig &&
        heizlast.ht != null &&
        !!daten.htAusweis &&
        Math.abs(heizlast.ht / daten.htAusweis - 1) > 0.25 && (
          <Hinweisbox>
            Die Hülle dämmt nach deinen Angaben {heizlast.ht > daten.htAusweis ? "schlechter" : "besser"} als im
            Energieausweis: {zahlText(heizlast.ht, 2)} statt {zahlText(daten.htAusweis, 2)} W/(m²K). Prüfe die U-Werte
            der Aufbauten und ob eine Außenfläche fehlt.
          </Hinweisbox>
        )}
      {fertig.length > 0 && (
        <Karte
          titel="Räume"
          zusatz={`bei ${grad(daten.aussen.wert)} außen`}
          info={
            <p>
              Sortiert nach Heizlast je Quadratmeter. Räume weit oben brauchen die höchste Vorlauftemperatur, wenn ihre
              Heizfläche nicht entsprechend größer ist.
            </p>
          }
        >
          {fertig.map((raum) => (
            <Klappzeile
              key={raum.id}
              name={raum.name}
              neben={[
                `${zahlText(raum.m2!, 0)} m²`,
                `${zahlText(raum.soll, raum.soll % 1 ? 1 : 0)} °C${raum.sollAus === "thermostat" ? " vom Thermostat" : ""}`,
                `${zahlText(raum.wJeM2!, 0)} W/m²`,
                raum.annahmen.length > 0 && "teils geschätzt",
              ]
                .filter(Boolean)
                .join(", ")}
              wert={`${zahlText(Math.round(raum.watt! / 10) * 10, 0)} W`}
            >
              <Balken anteile={sortiert(raum.anteile)} />
              {raum.austausch?.some((x) => Math.abs(x.watt) >= 5) && (
                <>
                  <p className="hl-teil">Wärme zwischen den Räumen</p>
                  <Werteliste
                    zeilen={[...raum.austausch]
                      .filter((x) => Math.abs(x.watt) >= 5)
                      .sort((x, y) => Math.abs(y.watt) - Math.abs(x.watt))
                      .map((x): [ReactNode, ReactNode] => [
                        `${x.watt > 0 ? "an" : "von"} ${x.name}`,
                        w10(Math.abs(x.watt)),
                      ])}
                  />
                </>
              )}
              {raum.annahmen.length > 0 && (
                <p className="ui-neben ui-abstand">Angenommen: {raum.annahmen.join(", ")}.</p>
              )}
            </Klappzeile>
          ))}
        </Karte>
      )}
      {fertig.length > 0 && daten.flaechen && (
        <Heizflaechen
          flaechen={daten.flaechen}
          aussen={daten.aussen.wert}
          alle={heizlast.vollstaendig && !daten.flaechen.ohne.length}
          vorlauf={daten.vorlauf}
        />
      )}
      {bilanz && <Mitheizer offen={ohneRichtung} bilanz={bilanz} grenze={daten.heizgrenze ?? null} />}
      {messung && <Gemessen kalteTage={messung} />}
      {fertig.length > 0 && (
        <div className="ui-spalten">
          <Karte titel="Wohin geht die Wärme?">
            <Balken anteile={sortiert(heizlast.anteile)} />
          </Karte>
          <Karte titel="Womit gerechnet wird">
            <Werteliste
              zeilen={[
                [
                  "Normaußentemperatur",
                  `${grad(daten.aussen.wert)}${daten.aussen.quelle === "annahme" ? ", angenommen" : ""}`,
                ],
                daten.flaechen &&
                  daten.flaechen.raeume.length > 0 && [
                    "Spreizung",
                    `${zahlText(daten.flaechen.spreizung, 1)} K, ${daten.flaechen.spreizungGemessen ? "gemessen" : "angenommen"}`,
                  ],
                daten.waerme &&
                  daten.waerme.quellen.length > 0 && [
                    "Heizwärme aus",
                    <>
                      {daten.waerme.quellen.map((q, i) => (
                        <div key={i}>{herkunft(q)}</div>
                      ))}
                    </>,
                  ],
                daten.waerme &&
                  daten.waerme.quellen.length > 0 &&
                  daten.waerme.ohne.length > 0 && ["heizt mit, ohne Messwerte", daten.waerme.ohne.join(", ")],
                daten.waerme?.mitWarmwasser && daten.gemessen != null && ["Warmwasser", "nicht getrennt messbar"],
                daten.sollThermostat && [
                  "Raumtemperatur vom Thermostat",
                  `${heizlast.raeume.filter((r) => r.sollAus === "thermostat").length} von ${heizlast.raeume.length} Räumen`,
                ],
                ["Wirksamer Luftwechsel", `${zahlText(heizlast.luftwechsel, 2)} je Stunde`],
                [
                  "Luftdichtheit n50",
                  `${zahlText(heizlast.n50.wert, 1)} je Stunde${heizlast.n50.angenommen ? ", angenommen" : ""}`,
                ],
                [
                  "Wärme zwischen beheizten Räumen",
                  heizlast.grundriss
                    ? heizlast.grundriss < heizlast.raeume.length
                      ? `aus dem Grundriss, ${heizlast.grundriss} von ${heizlast.raeume.length} Räumen`
                      : "aus dem Grundriss"
                    : "ohne Grundriss nicht berücksichtigt",
                ],
                !!heizlast.grundriss && ["U-Werte dafür", "angenommen, übliche Innenwand und Geschossdecke"],
                heizlast.ht != null && [
                  "Dämmung der Hülle (H′T)",
                  `${zahlText(heizlast.ht, 2)} W/(m²K)${daten.htAusweis ? `, laut Energieausweis ${zahlText(daten.htAusweis, 2)}` : ""}`,
                ],
                ["Zuschlag für Wärmebrücken", `${zahlText(heizlast.bruecken, 2)} W/(m²K)`],
              ]}
            />
            <p className="ui-neben ui-abstand">
              Die Normaußentemperatur steht unter <a href="#/anlage">Gebäude & Anlagen</a> beim Haus.
            </p>
          </Karte>
        </div>
      )}
    </Seite>
  );
}
