// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Heizlast je Raum: Ergebnisse zur Gebäudehülle. Eingegeben wird unter „Gebäude & Anlagen“, gerechnet auf dem Server.

import { useEffect, useState, type ReactNode } from "react";
import { KLIMAKARTE } from "./AnlageHaus";
import { grad, nf } from "./chartUtils";
import { darf } from "./rechte";
import { Hinweisbox, Karte, Kennzahl, Kennzahlen, Klappzeile, Seite, Werteliste } from "./ui/Bausteine";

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
    : `${q.name}, ${q.art === "geschaetzt" ? "geschätzter Verbrauch" : "Verbrauch"}${q.grad ? ` mal ${nf(q.grad * 100, 0)} % Nutzungsgrad` : ""}`;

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

function Balken({ l, einheit = "W/K", nk = 1 }: { l: Array<[string, number]>; einheit?: string; nk?: number }) {
  const max = Math.max(...l.map(([, w]) => w), 1);
  const summe = l.reduce((n, [, w]) => n + w, 0) || 1;
  return (
    <div className="hl-balken">
      {l.map(([n, w]) => (
        <div key={n}>
          <div className="hl-zeile">
            <span>{n}</span>
            <span>
              {nf(w, nk)} {einheit}, {nf((100 * w) / summe, 0)} %
            </span>
          </div>
          <div className="hl-bahn">
            <span style={{ width: `${(100 * w) / max}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

const g0 = (v: number | null) => (v == null ? "–" : `${nf(v, 0)} °C`);
const w10 = (v: number) => `${nf(Math.round(v / 10) * 10, 0)} W`;

// Die Antwort auf „Reichen die Heizflächen?“ in ein, zwei Sätzen.
function antwort(f: Flaechen): string {
  const g = f.geliefert;
  const eng = f.raeume[0];
  const k = f.punkte[0];
  if (g == null) {
    return f.vorlauf == null
      ? `Nein. ${eng.name} wird allein über die eingetragene Heizfläche nicht warm.`
      : `Ja, wenn das Heizwasser am kältesten Tag mit ${g0(f.vorlauf)} aus der Heizung kommt.${f.raeume.length > 1 ? ` Am meisten braucht ${eng.name}.` : ""}`;
  }

  const knapp = f.raeume.filter((r) => r.vorlauf == null || r.vorlauf > g + 0.5);
  const kommt = `Am kältesten Tag kommt das Heizwasser mit rund ${g0(g)} aus der Heizung.`;
  if (!knapp.length && k.gemessen != null && k.gemessen > g + 2) {
    return `Rechnerisch ja, nach den Messungen nicht sicher. ${kommt} Das Haus brauchte an kalten Tagen aber mehr Wärme als berechnet.`;
  }
  if (!knapp.length) {
    return `Ja. ${kommt} Das reicht für jeden Raum${f.raeume.length > 1 ? `, am meisten braucht ${eng.name} mit ${g0(eng.vorlauf)}` : ""}.`;
  }
  const wer = knapp.length > 3 ? `${knapp.length} von ${f.raeume.length} Räumen` : knapp.map((r) => r.name).join(", ");
  if (k.gemessen != null && k.gemessen <= g + 0.5) {
    return `Ja, nach den Messungen. ${kommt} Rein rechnerisch ist das zu wenig für ${wer}. Menschen, Geräte und Sonne heizen aber mit, und die Wärme verteilt sich im Haus.`;
  }
  if (k.haus != null && k.haus <= g + 0.5) {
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
function Rechnung({ r, f, aussen }: { r: RaumFlaeche; f: Flaechen; aussen: number }) {
  const w = r.weg;
  const W = (x: number) => `${nf(x, 0)} W`;
  const K = (x: number) => `${nf(x, 1)} K`;
  const wk = w.boden.reduce((n, b) => n + b.m2 * b.k, 0);
  const S = f.spreizung;
  const nurBoden = !w.norm;
  const nurKoerper = !w.boden.length;
  const z = (titel: string, wie: ReactNode, wert: string): [ReactNode, ReactNode] => [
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
          ...w.boden.flatMap((b, i): Array<[ReactNode, ReactNode]> => [
            z(
              w.boden.length > 1 ? `Fußbodenheizung ${i + 1}` : "Fußbodenheizung",
              `${b.belag ?? "Belag nicht angegeben, gerechnet wie Holz"}, Rohre alle ${nf(b.abstand, b.abstand % 1 ? 1 : 0)} cm${b.abstandAngenommen ? " (angenommen)" : ""}`,
              `${nf(b.m2, 1)} m²`,
            ),
            z(
              "Wärmeabgabe je m² und Grad",
              `aus Verlegeabstand und Wärmewiderstand des Belags, hier ${nf(b.wert, 2)} m²K/W`,
              `${nf(b.k, 2)} W`,
            ),
          ]),
          w.norm > 0 && z("Heizkörper", "Normwärmeleistung bei 75/65/20 °C", W(w.norm)),
        ]}
      />
      <p className="hl-teil">Rechenweg</p>
      <Werteliste
        zeilen={[
          z(
            "Wärmebedarf am kältesten Tag",
            `bei ${grad(w.soll)} innen und ${grad(aussen)} außen${w.ohneBoden ? ", ohne den Verlust durch den beheizten Boden" : ""}${nachbar(w.innen)}`,
            W(r.watt),
          ),
          nurBoden &&
            z(
              "Heizfläche gibt je Grad ab",
              `${w.boden.map((b) => `${nf(b.m2, 1)} m² × ${nf(b.k, 2)} W`).join(" + ")}. Gemeint ist jedes Grad, das das Wasser wärmer ist als der Raum`,
              W(wk),
            ),
          w.mittel != null &&
            r.watt > 0 &&
            z(
              "Wasser im Mittel wärmer als der Raum",
              nurBoden
                ? `${W(r.watt)} ÷ ${W(wk)}`
                : nurKoerper
                  ? `für ${nf((100 * r.watt) / w.norm, 0)} % der Normwärmeleistung, die volle gilt bei 50 K`
                  : "so viel, dass Boden und Heizkörper zusammen den Bedarf decken",
              K(w.mittel),
            ),
          r.vorlauf != null &&
            w.mittel != null &&
            z("Nötiger Vorlauf", `${grad(w.soll)} + ${K(w.mittel)} + gut die halbe Spreizung`, grad(r.vorlauf)),
          r.vorlauf != null &&
            z(
              "Rücklauf dabei",
              `Vorlauf − ${K(S)} Spreizung, ${f.spreizungGemessen ? "gemessen" : "angenommen"}`,
              grad(r.vorlauf - S),
            ),
          r.literH != null &&
            z(
              "Wassermenge dabei",
              [
                `(${W(r.watt)}`,
                w.unten! >= 1 && ` + ${W(w.unten!)} nach unten${w.untenPauschal ? ", pauschal 20 %" : ""}`,
                `) ÷ (1,163 × ${K(S)}) = ${nf(r.literH, 0)} l/h`,
                r.jeSchleife != null && r.schleifen > 1 && `, verteilt auf ${r.schleifen} Schleifen`,
              ]
                .filter(Boolean)
                .join(""),
              r.jeSchleife != null
                ? `${nf(r.jeSchleife, 1)} l/min${r.schleifen > 1 ? " je Schleife" : ""}`
                : `${nf(r.literH / 60, 1)} l/min`,
            ),
          r.oberflaeche != null && z("Oberfläche des Bodens dabei", "im Mittel", g0(r.oberflaeche)),
        ]}
      />
      {r.moeglich != null && w.mittelIst != null && (
        <>
          <p className="hl-teil">Bei deinem Vorlauf von {grad(f.geliefert!)}</p>
          <Werteliste
            zeilen={[
              z("Wasser im Mittel wärmer als der Raum", `bei ${K(S)} Spreizung`, K(w.mittelIst)),
              z(
                "Heizfläche gibt ab",
                nurBoden ? `${K(w.mittelIst)} × ${W(wk)}` : "nach denselben Kennwerten",
                w10(r.moeglich),
              ),
              z(
                "Anteil am Wärmebedarf",
                r.moeglich < r.watt
                  ? "den Rest müssten Menschen, Geräte, Sonne und Nachbarräume decken"
                  : "die Heizfläche allein reicht",
                r.watt > 0 ? `${nf((100 * r.moeglich) / r.watt, 0)} %` : "–",
              ),
            ]}
          />
        </>
      )}
    </>
  );
}

function Heizflaechen({ f, aussen, alle, v }: { f: Flaechen; aussen: number; alle: boolean; v?: Vorlauf | null }) {
  if (!f.raeume.length) {
    return (
      <Karte titel="Reichen die Heizflächen?">
        <div className="ui-leer">
          Trage bei den Räumen die Heizflächen ein, zum Beispiel belegte Fläche und Verlegeabstand der Fußbodenheizung.
        </div>
      </Karte>
    );
  }

  const mitHaus = f.punkte.some((p) => p.haus != null);
  const mitMessung = f.punkte.some((p) => p.gemessen != null);
  const echt = f.punkte.some((p) => p.heizung != null);
  const ist = (p: Flaechen["punkte"][number]) => (echt ? p.heizung : p.kurve);
  const mitKurve = f.punkte.some((p) => ist(p) != null);
  const kalt = f.punkte[0];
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
              {f.spreizungGemessen
                ? `Gerechnet wird mit ${nf(f.spreizung, 1)} K, so viel misst FLUX bei deiner Heizung.`
                : `Gerechnet wird mit angenommenen ${nf(f.spreizung, 0)} K, bis FLUX genug Heizbetrieb einer Wärmepumpe aufgezeichnet hat.`}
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
        <p className="hl-antwort">{antwort(f)}</p>
        {f.raeume.map((r) => (
          <Klappzeile
            key={r.id}
            name={r.name}
            neben={[
              `braucht ${w10(r.watt)}`,
              r.moeglich != null && `bekommt bei ${g0(f.geliefert)} bis zu ${w10(r.moeglich)}`,
              r.zuWarm && "Boden würde zu warm",
            ]
              .filter(Boolean)
              .join(", ")}
            wert={r.vorlauf == null ? "reicht nicht" : `ab ${g0(r.vorlauf)}`}
          >
            <Rechnung r={r} f={f} aussen={aussen} />
            {r.zuWarm && (
              <p className="ui-neben ui-abstand">
                Der Boden müsste wärmer werden als {r.oberflaeche! > 33 ? "zulässig" : "in Wohnräumen üblich (29 °C)"}.
                Die Fläche allein reicht am kältesten Tag nicht.
              </p>
            )}
            {r.hinweise.length > 0 && <p className="ui-neben ui-abstand">{r.hinweise.join(". ")}.</p>}
          </Klappzeile>
        ))}
        {f.ohne.length > 0 && <p className="ui-neben ui-abstand">Ohne auswertbare Heizfläche: {f.ohne.join(", ")}.</p>}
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
              Alle Spalten gelten für {nf(f.spreizung, 1)} K Spreizung,{" "}
              {f.spreizungGemessen ? "gemessen bei deiner Heizung" : "angenommen"}.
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
              {f.punkte.map((p) => (
                <tr key={p.aussen}>
                  <th scope="row">{grad(p.aussen)}</th>
                  <td>{g0(p.berechnet)}</td>
                  {mitHaus && <td>{g0(p.haus)}</td>}
                  {mitMessung && <td>{g0(p.gemessen)}</td>}
                  {mitKurve && <td>{g0(ist(p))}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!alle && (
          <p className="ui-neben ui-abstand">Es fehlen noch Räume oder Heizflächen. Der Bedarf kann höher liegen.</p>
        )}
        {echt && v && (
          <p className="ui-neben ui-abstand">
            Gemessen beim Heizen an {v.tage} {v.tage === 1 ? "Tag" : "Tagen"}: Vorlauf im Mittel {grad(v.vorlauf)} bei{" "}
            {nf(v.spreizung, 1)} K Spreizung
            {v.abweichung != null &&
              (Math.abs(v.abweichung) < 0.3
                ? ", nah am Sollwert"
                : `, ${nf(Math.abs(v.abweichung), 1)} K ${v.abweichung > 0 ? "über" : "unter"} dem Sollwert`)}
            .
          </p>
        )}
        {alle && hat != null && kalt.berechnet != null && (
          <p className="ui-neben ui-abstand">
            {hat > kalt.berechnet + 2
              ? `Am kältesten Tag liegt ${was} ${nf(hat - kalt.berechnet, 0)} K über dem berechneten Bedarf. Senke die Heizkurve nur in kleinen Schritten und beobachte die Räume.`
              : hat < (kalt.gemessen ?? kalt.haus ?? kalt.berechnet) - 1
                ? `Am kältesten Tag liegt ${was} unter dem Bedarf. Bleiben alle Räume warm, helfen Sonne, Geräte oder andere Heizungen mit, oder das Haus braucht weniger als berechnet.`
                : `Am kältesten Tag passt ${was} zum Bedarf.`}
          </p>
        )}
        <p className="ui-neben ui-abstand">
          Berechnete Wassermenge aller Räume am kältesten Tag: {nf(f.literH / 60, 0)} l/min.
          {v?.durchfluss != null && ` Gemessen fließen beim Heizen im Mittel ${nf(v.durchfluss, 0)} l/min.`} Die
          Rechnung ist kein hydraulischer Abgleich nach Verfahren B.
        </p>
      </Karte>
    </div>
  );
}

const tagKurz = (t: string) => `${Number(t.slice(8, 10))}.${Number(t.slice(5, 7))}.`;

function Gemessen({ m }: { m: KalteTage }) {
  if (!m.tage.length || !m.raeume.length) {
    return (
      <Karte titel="An den kältesten Tagen gemessen">
        <p className="ui-neben">
          {!m.tage.length ? (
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

  const kuehl = m.raeume.filter((r) => r.mittel < r.soll - 0.7);
  const warm = m.raeume.filter((r) => r.mittel > r.soll + 1.5);
  const namen = (l: typeof kuehl) => l.map((r) => r.name).join(", ");
  const diff = (x: number) => `${x > 0 ? "+" : ""}${nf(x, 1)} K`;
  const gleich = m.spanne != null && m.spanne <= 1.5;
  return (
    <Karte
      titel="An den kältesten Tagen gemessen"
      zusatz={`im Mittel ${grad(m.aussen!)} außen`}
      info={
        <>
          <p>
            Mittlere Raumtemperatur an den {m.tage.length} kältesten Tagen der letzten 180 Tage:{" "}
            {m.tage.map(tagKurz).join(", ")}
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
            {m.raeume.map((r) => (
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
      {m.spanne != null && (
        <p className="ui-neben ui-abstand">
          {gleich
            ? `Zwischen dem wärmsten und dem kühlsten Raum liegen nur ${nf(m.spanne, 1)} K. Die Wärme verteilt sich im Haus, für den Vorlauf zählt deshalb die Spalte „ganzes Haus“. Einen Abgleich der Heizkreise braucht es dafür nicht.`
            : `Zwischen dem wärmsten und dem kühlsten Raum liegen ${nf(m.spanne, 1)} K.`}
        </p>
      )}
      {m.ohne.length > 0 && <p className="ui-neben ui-abstand">Ohne aufgezeichnete Temperatur: {m.ohne.join(", ")}.</p>}
    </Karte>
  );
}

// Warum liefert die Heizung weniger, als das Haus verliert? Weil Menschen, Geräte und Sonne mitheizen.
function Mitheizer({ b, grenze, offen }: { b: Bilanz; grenze: number | null; offen: number }) {
  const l: Array<[string, number]> = [["Heizung", b.heizung]];
  if (b.strom != null) l.push(["Strom im Haushalt", b.strom]);
  if (b.personen != null) l.push(["Menschen", b.personen]);
  if (b.sonne != null) l.push(["Sonne durch die Fenster", b.sonne]);
  const rest = b.sonne != null ? "Rest" : "Sonne und Rest";
  if (b.rest > 0) l.push([rest, b.rest]);
  return (
    <Karte
      titel="Was das Haus warm hält"
      zusatz={`im Mittel ${grad(b.aussen)} außen`}
      info={
        <>
          <p>
            Mittlere Leistung an den {b.tage} kältesten Tagen. Der Verlust ist berechnet: Verlustwert mal
            Temperaturunterschied zwischen innen ({grad(b.raum)}) und außen.
          </p>
          <p>
            Der Strom ist der gemessene Verbrauch ohne elektrische Heizgeräte und Auto. Er wird im Haus fast vollständig
            zu Wärme. Für jeden Menschen zählen 60 Watt im Tagesmittel.
          </p>
          {b.sonne != null && (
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
        Berechneter Verlust: <b>{nf(b.verlust / 1000, 1)} kW</b>. Gedeckt wurde er so:
      </p>
      <Balken l={l} einheit="W" nk={0} />
      {b.rest < 0 && (
        <p className="ui-neben ui-abstand">
          Zusammen sind das {nf(-b.rest, 0)} W mehr als der berechnete Verlust. Das Haus verliert also mehr als
          angenommen, oder ein Teil der Wärme wurde gespeichert.
        </p>
      )}
      {offen > 0 && (
        <p className="ui-neben ui-abstand">
          Bei {offen} {offen === 1 ? "Fenster" : "Fenstern"} fehlt die Himmelsrichtung, die Sonne zählt dort nicht mit.
        </p>
      )}
      {grenze != null && grenze < b.raum && (
        <p className="ui-neben ui-abstand">
          Deshalb braucht das Haus erst unter etwa {nf(grenze, 0)} °C außen eine Heizung, nicht schon unter{" "}
          {nf(b.raum, 0)} °C.
        </p>
      )}
    </Karte>
  );
}

export function HeizlastPage() {
  const [d, setD] = useState<Daten | null>(null);
  const [fehler, setFehler] = useState(false);
  const lade = () => {
    setFehler(false);
    fetch("api/anlage/heizlast")
      .then((r) => {
        if (!r.ok) throw 0;
        return r.json();
      })
      .then(setD)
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

  const h = d?.heizlast;
  const bearbeiten = darf("verwalten") ? (
    <a className="ui-btn" href="#/anlage">
      Angaben bearbeiten
    </a>
  ) : undefined;

  const sortiert = (x: Record<string, number>): Array<[string, number]> =>
    Object.entries(x)
      .map(([k, w]): [string, number] => [d!.anteile[k], w])
      .sort((a, b) => b[1] - a[1]);

  if (!d || !h) {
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
            <div className="ui-leer">{!d ? "Wird berechnet …" : "Es sind noch keine Räume eingetragen."}</div>
          </Karte>
        )}
      </Seite>
    );
  }

  const fertig = h.raeume.filter((r) => r.watt != null).sort((a, b) => b.wJeM2! - a.wJeM2!);
  const offen = h.raeume.filter((r) => r.watt == null);
  const abw = d.gemessen && h.vollstaendig ? h.wk / d.gemessen - 1 : null;
  return (
    <Seite titel="Heizlast" info={info} aktionen={bearbeiten}>
      <Kennzahlen>
        <Kennzahl
          label={h.vollstaendig ? "Heizlast des Hauses" : "Heizlast, Zwischenstand"}
          wert={fertig.length ? nf(h.watt / 1000, 1) : "–"}
          einheit="kW"
          neben={h.vollstaendig ? undefined : `${fertig.length} von ${h.raeume.length} Räumen`}
        />
        <Kennzahl label="je Quadratmeter" wert={h.m2 ? nf(h.watt / h.m2, 0) : "–"} einheit="W/m²" />
        <Kennzahl label="Verlust berechnet" wert={fertig.length ? nf(h.wk, 0) : "–"} einheit="W/K" />
        <Kennzahl
          label="Verlust gemessen"
          wert={d.gemessen != null ? nf(d.gemessen, 0) : "–"}
          einheit="W/K"
          neben={
            d.gemessen != null
              ? d.waerme?.abgelesen
                ? "aus Heizwärme zwischen den Ablesungen"
                : `aus der Heizwärme kalter Tage${d.waerme?.quellen.some((q) => q.art === "geschaetzt") ? ", teils geschätzt" : ""}`
              : d.waerme?.quellen.length
                ? d.waerme.abgelesen
                  ? "noch zu wenige Ablesungen"
                  : "noch zu wenige Heiztage"
                : "Heizung ohne Messwerte"
          }
        />
      </Kennzahlen>
      {d.aussen.quelle === "annahme" && (
        <Hinweisbox>
          Die Normaußentemperatur fehlt, gerechnet wird mit angenommenen {grad(d.aussen.wert)}. Schlage sie einmal auf
          der{" "}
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
          Berechnet und gemessen liegen {nf(Math.abs(abw) * 100, 0)} % auseinander.{" "}
          {abw > 0
            ? "Vielleicht dämmt das Haus besser als angenommen, oder einzelne Räume sind kühler."
            : "Vielleicht fehlt eine Außenfläche, oder das Haus ist undichter als angenommen."}{" "}
          FLUX korrigiert nichts von selbst, prüfe zuerst U-Werte und Flächen.
        </Hinweisbox>
      )}
      {h.vollstaendig && h.ht != null && !!d.htAusweis && Math.abs(h.ht / d.htAusweis - 1) > 0.25 && (
        <Hinweisbox>
          Die Hülle dämmt nach deinen Angaben {h.ht > d.htAusweis ? "schlechter" : "besser"} als im Energieausweis:{" "}
          {nf(h.ht, 2)} statt {nf(d.htAusweis, 2)} W/(m²K). Prüfe die U-Werte der Aufbauten und ob eine Außenfläche
          fehlt.
        </Hinweisbox>
      )}
      {fertig.length > 0 && (
        <Karte
          titel="Räume"
          zusatz={`bei ${grad(d.aussen.wert)} außen`}
          info={
            <p>
              Sortiert nach Heizlast je Quadratmeter. Räume weit oben brauchen die höchste Vorlauftemperatur, wenn ihre
              Heizfläche nicht entsprechend größer ist.
            </p>
          }
        >
          {fertig.map((r) => (
            <Klappzeile
              key={r.id}
              name={r.name}
              neben={[
                `${nf(r.m2!, 0)} m²`,
                `${nf(r.soll, r.soll % 1 ? 1 : 0)} °C${r.sollAus === "thermostat" ? " vom Thermostat" : ""}`,
                `${nf(r.wJeM2!, 0)} W/m²`,
                r.annahmen.length > 0 && "teils geschätzt",
              ]
                .filter(Boolean)
                .join(", ")}
              wert={`${nf(Math.round(r.watt! / 10) * 10, 0)} W`}
            >
              <Balken l={sortiert(r.anteile)} />
              {r.austausch?.some((x) => Math.abs(x.watt) >= 5) && (
                <>
                  <p className="hl-teil">Wärme zwischen den Räumen</p>
                  <Werteliste
                    zeilen={[...r.austausch]
                      .filter((x) => Math.abs(x.watt) >= 5)
                      .sort((x, y) => Math.abs(y.watt) - Math.abs(x.watt))
                      .map((x): [ReactNode, ReactNode] => [
                        `${x.watt > 0 ? "an" : "von"} ${x.name}`,
                        w10(Math.abs(x.watt)),
                      ])}
                  />
                </>
              )}
              {r.annahmen.length > 0 && <p className="ui-neben ui-abstand">Angenommen: {r.annahmen.join(", ")}.</p>}
            </Klappzeile>
          ))}
        </Karte>
      )}
      {fertig.length > 0 && d.flaechen && (
        <Heizflaechen
          f={d.flaechen}
          aussen={d.aussen.wert}
          alle={h.vollstaendig && !d.flaechen.ohne.length}
          v={d.vorlauf}
        />
      )}
      {bilanz && <Mitheizer offen={ohneRichtung} b={bilanz} grenze={d.heizgrenze ?? null} />}
      {messung && <Gemessen m={messung} />}
      {fertig.length > 0 && (
        <div className="ui-spalten">
          <Karte titel="Wohin geht die Wärme?">
            <Balken l={sortiert(h.anteile)} />
          </Karte>
          <Karte titel="Womit gerechnet wird">
            <Werteliste
              zeilen={[
                ["Normaußentemperatur", `${grad(d.aussen.wert)}${d.aussen.quelle === "annahme" ? ", angenommen" : ""}`],
                d.flaechen &&
                  d.flaechen.raeume.length > 0 && [
                    "Spreizung",
                    `${nf(d.flaechen.spreizung, 1)} K, ${d.flaechen.spreizungGemessen ? "gemessen" : "angenommen"}`,
                  ],
                d.waerme &&
                  d.waerme.quellen.length > 0 && [
                    "Heizwärme aus",
                    <>
                      {d.waerme.quellen.map((q, i) => (
                        <div key={i}>{herkunft(q)}</div>
                      ))}
                    </>,
                  ],
                d.waerme &&
                  d.waerme.quellen.length > 0 &&
                  d.waerme.ohne.length > 0 && ["heizt mit, ohne Messwerte", d.waerme.ohne.join(", ")],
                d.waerme?.mitWarmwasser && d.gemessen != null && ["Warmwasser", "nicht getrennt messbar"],
                d.sollThermostat && [
                  "Raumtemperatur vom Thermostat",
                  `${h.raeume.filter((r) => r.sollAus === "thermostat").length} von ${h.raeume.length} Räumen`,
                ],
                ["Wirksamer Luftwechsel", `${nf(h.luftwechsel, 2)} je Stunde`],
                ["Luftdichtheit n50", `${nf(h.n50.wert, 1)} je Stunde${h.n50.angenommen ? ", angenommen" : ""}`],
                [
                  "Wärme zwischen beheizten Räumen",
                  h.grundriss
                    ? h.grundriss < h.raeume.length
                      ? `aus dem Grundriss, ${h.grundriss} von ${h.raeume.length} Räumen`
                      : "aus dem Grundriss"
                    : "ohne Grundriss nicht berücksichtigt",
                ],
                !!h.grundriss && ["U-Werte dafür", "angenommen, übliche Innenwand und Geschossdecke"],
                h.ht != null && [
                  "Dämmung der Hülle (H′T)",
                  `${nf(h.ht, 2)} W/(m²K)${d.htAusweis ? `, laut Energieausweis ${nf(d.htAusweis, 2)}` : ""}`,
                ],
                ["Zuschlag für Wärmebrücken", `${nf(h.bruecken, 2)} W/(m²K)`],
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
