// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Liveansicht von Gas- und Ölkesseln: Zeichnung und die Karten zu Brennwertnutzung und Verbleib des Brennstoffs.

import { zahlText } from "../ui/chartUtils";
import {
  GASE,
  istGas,
  kesselWerte,
  rechne,
  rechneFuer,
  wirkungsgradHi,
  type Gas,
  type Messwert,
  type Raum,
} from "./gasheizungModell";
import { Schmal, wasserFarbe } from "./GasheizungSchema";
import { HausKarte } from "./HausKarte";
import type { KesselDaten } from "./KesselBild";
import { hausWerte } from "../waermepumpe/WpSchema";
import { type Werte, type WwAnlage } from "../waermepumpe/schemaLage";
import { STOFF, istStoff, stimmig, VOLL, type WpBau } from "../waermepumpe/wpBau";
import { Karte, Kennzahl, Kennzahlen } from "../ui/Bausteine";
import { useMasse } from "../ui/Diagramm";
import { ROHR_FARBEN } from "../ui/farben";

export interface GasDaten {
  label: string;
  art: string;
  bau?: WpBau;
  stromW?: number | null;
  haus?: Partial<Werte>;
  ww?: WwAnlage | null;
  brennwert?: boolean;
  nullIstMin?: boolean;
  nennKw?: number | null;
  minKw?: number | null;
  kw: number | null;
  heuteKosten: number | null;
  machtWw?: boolean | null;
  heizung: boolean;
  warmwasser: boolean;
  werte: Messwert[];
  aussen: number | null;
  raum: number | null;
  speicher: number | null;
  raeume: Raum[];
}

// Fassung fürs Handy: der Kessel von innen, die Räume stehen darunter.
export const GasheizungSchmal = ({
  daten,
  bau,
  raum,
  speicher,
}: {
  daten: KesselDaten;
  bau: WpBau;
  raum: number | null;
  speicher: number | null;
}) => (
  <Schmal
    daten={{
      ...daten,
      w: { ...daten.w, warmwasser: daten.w.warmwasser ?? speicher },
      raeume: [],
      raum,
      mitWw: bau.tank || !!bau.kessel?.kombi,
      mitHeizung: true,
      brennwert: bau.kessel?.brennwert !== false,
      oel: bau.kessel?.art === "oel",
    }}
  />
);

// Kessel, Fernwärmestation oder BHKW mit eigenen Temperaturen: Detailbild und bei Gas die Brennwertnutzung.
export function Gasheizung({ daten, onVorfuehrung }: { daten: GasDaten; onVorfuehrung?: () => void }) {
  const art = daten.bau?.kessel?.art ?? (istStoff(daten.art) ? daten.art : "gas");
  const gas = istGas(art);
  const brennwert = (daten.bau?.kessel?.brennwert ?? daten.brennwert) !== false && gas;
  const kesseldaten = kesselWerte(daten.werte);
  const werte = {
    ...kesseldaten,
    aussen: kesseldaten.aussen ?? daten.aussen,
    warmwasser: kesseldaten.warmwasser ?? daten.speicher,
    machtWw: daten.machtWw ?? kesseldaten.machtWw,
  };

  const rechnung = rechneFuer(art, werte, daten.kw, daten);
  const mittel = daten.raeume.map((x) => x.ist).filter((x): x is number => x != null);
  const raum = mittel.length ? mittel.reduce((a, b) => a + b, 0) / mittel.length : daten.raum;
  const kessel: KesselDaten = {
    label: daten.label,
    kw: daten.kw,
    heuteKosten: daten.heuteKosten,
    stromW: daten.stromW,
    w: werte,
    r: rechnung,
  };
  const bau: WpBau = daten.bau ?? {
    ...stimmig({
      ...VOLL,
      solar: false,
      heizstab: false,
      tank: daten.warmwasser || werte.warmwasser != null,
      uebergabe: "heizkoerper",
    }),
    kessel: { art, brennwert: daten.brennwert !== false, kombi: false, direkt: false },
  };

  return (
    <>
      <Kennzahlen>
        <Kennzahl
          label="Betrieb"
          wert={
            { heizen: "Heizen", warmwasser: "Warmwasser", pumpe: "Pumpe läuft", aus: "Aus", unbekannt: "–" }[
              rechnung.betrieb
            ]
          }
          neben={
            rechnung.betrieb === "pumpe"
              ? art === "fernwaerme"
                ? undefined
                : "Brenner aus"
              : rechnung.an && werte.modulation != null
                ? `Modulation ${zahlText(werte.modulation, 0)} %${daten.nullIstMin && werte.modulation < 0.5 ? ", kleinste Stufe" : ""}`
                : undefined
          }
        />
        <Kennzahl
          label={STOFF[art].kurz}
          wert={daten.kw != null ? zahlText(daten.kw, 1) : "–"}
          einheit="kW"
          neben={
            werte.brenner === false && (daten.kw ?? 0) > 0
              ? "laut Zähler, der Brenner ist aus"
              : daten.heuteKosten != null
                ? `heute ${zahlText(daten.heuteKosten, 2)} €`
                : undefined
          }
        />
        {brennwert && (
          <Kennzahl
            label="Wirkungsgrad"
            wert={rechnung.etaHs != null ? zahlText(rechnung.etaHs * 100, 0) : "–"}
            einheit="%"
            neben={
              rechnung.etaHi != null
                ? `geschätzt, ${zahlText(rechnung.etaHi * 100, 0)} % vom Heizwert`
                : "nur bei laufendem Brenner"
            }
          />
        )}
        <Kennzahl
          label="Spreizung"
          wert={rechnung.spreizung != null && rechnung.betrieb !== "aus" ? zahlText(rechnung.spreizung, 1) : "–"}
          einheit="K"
          neben={rechnung.literMin != null ? `rund ${zahlText(rechnung.literMin, 0)} l/min` : undefined}
        />
      </Kennzahlen>
      <HausKarte
        bau={bau}
        kessel={kessel}
        ww={daten.ww ?? null}
        raeume={daten.raeume}
        werte={hausWerte(kessel, { raum, wwObenC: daten.speicher, ...daten.haus })}
        rechts={
          onVorfuehrung && (
            <button type="button" className="ui-btn" onClick={onVorfuehrung}>
              Zurück zum Zusammenstellen
            </button>
          )
        }
        info={
          <>
            <p>
              Prinzipbild, kein Schnitt durch dein Gerät. Links steht der Wärmeerzeuger, rechts das Haus, so wie es
              unter <a href="#/anlage">Gebäude & Anlagen</a> eingetragen ist. Die Flamme folgt der Leistung.
              {brennwert &&
                " Je tiefer der Rücklauf unter dem Taupunkt des Abgases liegt, desto mehr Wasserdampf kondensiert unten im Wärmetauscher."}
            </p>
            {gas && <p>Wirkungsgrad, Kondensat und Wassermenge sind aus Gas und Temperaturen geschätzt.</p>}
            <p>
              Die Prozentzahl bei den Räumen ist die Öffnung, die das Ventil meldet, nicht die Wassermenge: Ventile
              öffnen nicht linear.
            </p>
          </>
        }
      />
      {brennwert && werte.ruecklauf != null && (
        <div className="ui-spalten">
          <Karte
            titel="Wie gut wird der Brennwert genutzt?"
            info={
              <>
                <p>
                  Unterhalb des Taupunkts ({GASE[art as Gas].taupunkt} °C) gibt der Wasserdampf im Abgas seine Wärme ab.
                  Angenommen sind {zahlText(97, 0)} % vom Heizwert ohne Kondensation und die volle Ausbeute ab 30 °C
                  Rücklauf, dazwischen eine Gerade. Echte Geräte bleiben meist etwas darunter.
                </p>
                <p>Die Wärmebilanz rechnet dagegen mit dem Nutzungsgrad, der bei der Quelle eingetragen ist.</p>
              </>
            }
          >
            <Kennlinie
              gas={art as Gas}
              taupunkt={werte.ruecklauf}
              aktiv={rechnung.an || rechnung.betrieb === "unbekannt"}
            />
          </Karte>
          <Karte titel="Wohin geht das Gas?">
            <Bilanz rechnung={rechnung} kw={daten.kw} />
          </Karte>
        </div>
      )}
    </>
  );
}

function Kennlinie({ gas, taupunkt, aktiv }: { gas: Gas; taupunkt: number; aktiv: boolean }) {
  const { ref, b: breite, h: hoehe, fs } = useMasse(0.8);
  const X_ANFANG = 20;
  const X_ENDE = 70;
  const brennwertfaktor = GASE[gas].hsHi;
  const yAnfang = 84;
  const yEnde = 102;
  const randLinks = 40;
  const randRechts = 10;
  const randOben = 12;
  const randUnten = fs + 24;
  const xVon = (v: number) =>
    randLinks +
    ((Math.min(X_ENDE, Math.max(X_ANFANG, v)) - X_ANFANG) / (X_ENDE - X_ANFANG)) * (breite - randLinks - randRechts);
  const yVon = (v: number) => randOben + ((yEnde - v) / (yEnde - yAnfang)) * (hoehe - randOben - randUnten);
  const eta = (v: number) => (wirkungsgradHi(v, gas) / brennwertfaktor) * 100;
  const tau = GASE[gas].taupunkt;
  const punkte = [X_ANFANG, 30, tau, X_ENDE];
  const links = xVon(taupunkt) < breite - 150;
  return (
    <div ref={ref} style={{ minHeight: hoehe }}>
      {breite > 0 && (
        <svg
          width={breite}
          height={hoehe}
          style={{ display: "block" }}
          role="img"
          aria-label={`Bei ${zahlText(taupunkt, 1)} °C Rücklauf rund ${zahlText(eta(taupunkt), 0)} % vom Brennwert`}
          fontSize={fs}
        >
          <rect
            x={xVon(X_ANFANG)}
            y={randOben}
            width={xVon(tau) - xVon(X_ANFANG)}
            height={hoehe - randOben - randUnten}
            fill="#57b4ff"
            opacity={0.14}
          />
          {[85, 90, 95, 100].map((v) => (
            <g key={v}>
              <line x1={randLinks} x2={breite - randRechts} y1={yVon(v)} y2={yVon(v)} stroke="var(--c-raster)" />
              <text x={randLinks - 6} y={yVon(v) + 4} textAnchor="end" fill="var(--c-neben)">
                {v} %
              </text>
            </g>
          ))}
          {[20, 30, 40, 50, 60, 70].map((skalenwert) => (
            <text
              key={skalenwert}
              x={xVon(skalenwert)}
              y={hoehe - randUnten + fs + 5}
              textAnchor={skalenwert === 70 ? "end" : "middle"}
              fill="var(--c-neben)"
            >
              {skalenwert}
            </text>
          ))}
          <text x={(randLinks + breite - randRechts) / 2} y={hoehe - 3} textAnchor="middle" fill="var(--c-neben)">
            Rücklauf in °C
          </text>
          <text x={xVon(tau) - 6} y={hoehe - randUnten - 7} textAnchor="end" fill="var(--c-regen)">
            Abgas kondensiert
          </text>
          <path
            d={punkte.map((v, i) => `${i ? "L" : "M"}${xVon(v)},${yVon(eta(v))}`).join("")}
            fill="none"
            stroke="var(--c-gut)"
            strokeWidth={2.5}
            strokeLinejoin="round"
          />
          <line
            x1={xVon(taupunkt)}
            x2={xVon(taupunkt)}
            y1={yVon(eta(taupunkt))}
            y2={hoehe - randUnten}
            stroke="var(--c-neben)"
            strokeDasharray="3 4"
          />
          <circle
            cx={xVon(taupunkt)}
            cy={yVon(eta(taupunkt))}
            r={7}
            fill={aktiv ? wasserFarbe(taupunkt) : "var(--c-ruhe)"}
            stroke="var(--c-karte)"
            strokeWidth={2.5}
          />
          <text
            x={links ? xVon(taupunkt) + 8 : breite - randRechts}
            y={yVon(eta(taupunkt)) - 12}
            textAnchor={links ? "start" : "end"}
            fontWeight={700}
            fill="var(--c-text)"
          >{`${zahlText(eta(taupunkt), 0)} % bei ${zahlText(taupunkt, 1)} °C${aktiv ? "" : ", Brenner aus"}`}</text>
        </svg>
      )}
    </div>
  );
}

function Bilanz({ rechnung, kw }: { rechnung: ReturnType<typeof rechne>; kw: number | null }) {
  if (!rechnung.an || kw == null || rechnung.nutzKw == null || rechnung.dampfKw == null || rechnung.abgasKw == null) {
    return (
      <div className="ui-leer">
        {rechnung.an || rechnung.betrieb === "unbekannt" ? "Dafür fehlt die Leistung." : "Der Brenner ist aus."}
      </div>
    );
  }

  const anteile = [
    { l: "ins Heizwasser", v: rechnung.nutzKw, f: ROHR_FARBEN.warm },
    { l: "als Dampf ins Freie", v: rechnung.dampfKw, f: "#7fb4dc" },
    { l: "warmes Abgas, Gehäuse", v: rechnung.abgasKw, f: "#93a3af" },
  ];

  return (
    <>
      <div style={{ display: "flex", height: 34, borderRadius: 8, overflow: "hidden", gap: 2 }}>
        {anteile.map((anteil) => (
          <div
            key={anteil.l}
            style={{
              width: `${(100 * anteil.v) / kw}%`,
              minWidth: anteil.v > 0.005 ? 3 : 0,
              background: anteil.f,
              transition: "width .8s",
            }}
          />
        ))}
      </div>
      <div className="ui-tabrahmen" style={{ marginTop: 10 }}>
        <table className="ui-tab">
          <tbody>
            {anteile.map((x) => (
              <tr key={x.l}>
                <th>
                  <span className="ui-punkt" style={{ background: x.f }} />
                  {x.l}
                </th>
                <td>{`${zahlText(x.v, 2)} kW`}</td>
                <td>{`${zahlText((100 * x.v) / kw, 0)} %`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
