// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Liveansicht von Gas- und Ölkesseln: Zeichnung und die Karten zu Brennwertnutzung und Verbleib des Brennstoffs.

import { nf } from "./chartUtils";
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
import { hausWerte, type Werte, type WwAnlage } from "./WpSchema";
import { STOFF, istStoff, stimmig, VOLL, type WpBau } from "./wpBau";
import { Karte, Kennzahl, Kennzahlen } from "./ui/Bausteine";
import { useMasse } from "./ui/Diagramm";
import { ROHR_FARBEN } from "./ui/farben";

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
  d,
  bau,
  raum,
  speicher,
}: {
  d: KesselDaten;
  bau: WpBau;
  raum: number | null;
  speicher: number | null;
}) => (
  <Schmal
    d={{
      ...d,
      w: { ...d.w, warmwasser: d.w.warmwasser ?? speicher },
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
export function Gasheizung({ d, onVorfuehrung }: { d: GasDaten; onVorfuehrung?: () => void }) {
  const art = d.bau?.kessel?.art ?? (istStoff(d.art) ? d.art : "gas");
  const gas = istGas(art);
  const brennwert = (d.bau?.kessel?.brennwert ?? d.brennwert) !== false && gas;
  const e = kesselWerte(d.werte);
  const w = {
    ...e,
    aussen: e.aussen ?? d.aussen,
    warmwasser: e.warmwasser ?? d.speicher,
    machtWw: d.machtWw ?? e.machtWw,
  };

  const r = rechneFuer(art, w, d.kw, d);
  const mittel = d.raeume.map((x) => x.ist).filter((x): x is number => x != null);
  const raum = mittel.length ? mittel.reduce((a, b) => a + b, 0) / mittel.length : d.raum;
  const kessel: KesselDaten = { label: d.label, kw: d.kw, heuteKosten: d.heuteKosten, stromW: d.stromW, w, r };
  const bau: WpBau = d.bau ?? {
    ...stimmig({
      ...VOLL,
      solar: false,
      heizstab: false,
      tank: d.warmwasser || w.warmwasser != null,
      uebergabe: "heizkoerper",
    }),
    kessel: { art, brennwert: d.brennwert !== false, kombi: false, direkt: false },
  };

  return (
    <>
      <Kennzahlen>
        <Kennzahl
          label="Betrieb"
          wert={
            { heizen: "Heizen", warmwasser: "Warmwasser", pumpe: "Pumpe läuft", aus: "Aus", unbekannt: "–" }[r.betrieb]
          }
          neben={
            r.betrieb === "pumpe"
              ? art === "fernwaerme"
                ? undefined
                : "Brenner aus"
              : r.an && w.modulation != null
                ? `Modulation ${nf(w.modulation, 0)} %${d.nullIstMin && w.modulation < 0.5 ? ", kleinste Stufe" : ""}`
                : undefined
          }
        />
        <Kennzahl
          label={STOFF[art].kurz}
          wert={d.kw != null ? nf(d.kw, 1) : "–"}
          einheit="kW"
          neben={
            w.brenner === false && (d.kw ?? 0) > 0
              ? "laut Zähler, der Brenner ist aus"
              : d.heuteKosten != null
                ? `heute ${nf(d.heuteKosten, 2)} €`
                : undefined
          }
        />
        {brennwert && (
          <Kennzahl
            label="Wirkungsgrad"
            wert={r.etaHs != null ? nf(r.etaHs * 100, 0) : "–"}
            einheit="%"
            neben={r.etaHi != null ? `geschätzt, ${nf(r.etaHi * 100, 0)} % vom Heizwert` : "nur bei laufendem Brenner"}
          />
        )}
        <Kennzahl
          label="Spreizung"
          wert={r.spreizung != null && r.betrieb !== "aus" ? nf(r.spreizung, 1) : "–"}
          einheit="K"
          neben={r.literMin != null ? `rund ${nf(r.literMin, 0)} l/min` : undefined}
        />
      </Kennzahlen>
      <HausKarte
        bau={bau}
        kessel={kessel}
        ww={d.ww ?? null}
        raeume={d.raeume}
        w={hausWerte(kessel, { raum, wwObenC: d.speicher, ...d.haus })}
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
      {brennwert && w.ruecklauf != null && (
        <div className="ui-spalten">
          <Karte
            titel="Wie gut wird der Brennwert genutzt?"
            info={
              <>
                <p>
                  Unterhalb des Taupunkts ({GASE[art as Gas].taupunkt} °C) gibt der Wasserdampf im Abgas seine Wärme ab.
                  Angenommen sind {nf(97, 0)} % vom Heizwert ohne Kondensation und die volle Ausbeute ab 30 °C Rücklauf,
                  dazwischen eine Gerade. Echte Geräte bleiben meist etwas darunter.
                </p>
                <p>Die Wärmebilanz rechnet dagegen mit dem Nutzungsgrad, der bei der Quelle eingetragen ist.</p>
              </>
            }
          >
            <Kennlinie gas={art as Gas} t={w.ruecklauf} an={r.an || r.betrieb === "unbekannt"} />
          </Karte>
          <Karte titel="Wohin geht das Gas?">
            <Bilanz r={r} kw={d.kw} />
          </Karte>
        </div>
      )}
    </>
  );
}

function Kennlinie({ gas, t, an }: { gas: Gas; t: number; an: boolean }) {
  const { ref, b, h, fs } = useMasse(0.8);
  const X0 = 20;
  const X1 = 70;
  const hs = GASE[gas].hsHi;
  const y0 = 84;
  const y1 = 102;
  const l = 40;
  const r = 10;
  const o = 12;
  const u = fs + 24;
  const x = (v: number) => l + ((Math.min(X1, Math.max(X0, v)) - X0) / (X1 - X0)) * (b - l - r);
  const y = (v: number) => o + ((y1 - v) / (y1 - y0)) * (h - o - u);
  const eta = (v: number) => (wirkungsgradHi(v, gas) / hs) * 100;
  const tau = GASE[gas].taupunkt;
  const punkte = [X0, 30, tau, X1];
  const links = x(t) < b - 150;
  return (
    <div ref={ref} style={{ minHeight: h }}>
      {b > 0 && (
        <svg
          width={b}
          height={h}
          style={{ display: "block" }}
          role="img"
          aria-label={`Bei ${nf(t, 1)} °C Rücklauf rund ${nf(eta(t), 0)} % vom Brennwert`}
          fontSize={fs}
        >
          <rect x={x(X0)} y={o} width={x(tau) - x(X0)} height={h - o - u} fill="#57b4ff" opacity={0.14} />
          {[85, 90, 95, 100].map((v) => (
            <g key={v}>
              <line x1={l} x2={b - r} y1={y(v)} y2={y(v)} stroke="var(--c-raster)" />
              <text x={l - 6} y={y(v) + 4} textAnchor="end" fill="var(--c-neben)">
                {v} %
              </text>
            </g>
          ))}
          {[20, 30, 40, 50, 60, 70].map((v) => (
            <text key={v} x={x(v)} y={h - u + fs + 5} textAnchor={v === 70 ? "end" : "middle"} fill="var(--c-neben)">
              {v}
            </text>
          ))}
          <text x={(l + b - r) / 2} y={h - 3} textAnchor="middle" fill="var(--c-neben)">
            Rücklauf in °C
          </text>
          <text x={x(tau) - 6} y={h - u - 7} textAnchor="end" fill="var(--c-regen)">
            Abgas kondensiert
          </text>
          <path
            d={punkte.map((v, i) => `${i ? "L" : "M"}${x(v)},${y(eta(v))}`).join("")}
            fill="none"
            stroke="var(--c-gut)"
            strokeWidth={2.5}
            strokeLinejoin="round"
          />
          <line x1={x(t)} x2={x(t)} y1={y(eta(t))} y2={h - u} stroke="var(--c-neben)" strokeDasharray="3 4" />
          <circle
            cx={x(t)}
            cy={y(eta(t))}
            r={7}
            fill={an ? wasserFarbe(t) : "var(--c-ruhe)"}
            stroke="var(--c-karte)"
            strokeWidth={2.5}
          />
          <text
            x={links ? x(t) + 8 : b - r}
            y={y(eta(t)) - 12}
            textAnchor={links ? "start" : "end"}
            fontWeight={700}
            fill="var(--c-text)"
          >{`${nf(eta(t), 0)} % bei ${nf(t, 1)} °C${an ? "" : ", Brenner aus"}`}</text>
        </svg>
      )}
    </div>
  );
}

function Bilanz({ r, kw }: { r: ReturnType<typeof rechne>; kw: number | null }) {
  if (!r.an || kw == null || r.nutzKw == null || r.dampfKw == null || r.abgasKw == null) {
    return (
      <div className="ui-leer">
        {r.an || r.betrieb === "unbekannt" ? "Dafür fehlt die Leistung." : "Der Brenner ist aus."}
      </div>
    );
  }

  const t = [
    { l: "ins Heizwasser", v: r.nutzKw, f: ROHR_FARBEN.warm },
    { l: "als Dampf ins Freie", v: r.dampfKw, f: "#7fb4dc" },
    { l: "warmes Abgas, Gehäuse", v: r.abgasKw, f: "#93a3af" },
  ];

  return (
    <>
      <div style={{ display: "flex", height: 34, borderRadius: 8, overflow: "hidden", gap: 2 }}>
        {t.map((x) => (
          <div
            key={x.l}
            style={{
              width: `${(100 * x.v) / kw}%`,
              minWidth: x.v > 0.005 ? 3 : 0,
              background: x.f,
              transition: "width .8s",
            }}
          />
        ))}
      </div>
      <div className="ui-tabrahmen" style={{ marginTop: 10 }}>
        <table className="ui-tab">
          <tbody>
            {t.map((x) => (
              <tr key={x.l}>
                <th>
                  <span className="ui-punkt" style={{ background: x.f }} />
                  {x.l}
                </th>
                <td>{`${nf(x.v, 2)} kW`}</td>
                <td>{`${nf((100 * x.v) / kw, 0)} %`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
