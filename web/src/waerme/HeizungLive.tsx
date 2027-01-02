// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Liveansicht für Häuser ohne Wärmepumpe mit HeishaMon, auf Wunsch auch neben ihr: links alle Wärmeerzeuger, rechts
// Heizung und Warmwasser. Eine Zeichnung für alle Breiten, deshalb schmal und mit großer Schrift. Kennt FLUX die
// Temperaturen einer Gasheizung, oder eines anderen Kessels, zeigt GasheizungKarten.tsx ihn mit dem ganzen Haus.

import { useEffect, useState, type ReactNode } from "react";
import { grad, kurz, zahlText } from "../ui/chartUtils";
import { Gasheizung } from "./GasheizungKarten";
import { HausKarte } from "./HausKarte";
import { GebaeudeErklaerung, GebaeudeKarte } from "./GebaeudeKarte";
import { leereWerte } from "../waermepumpe/WpSchema";
import { type Werte } from "../waermepumpe/schemaLage";
import { AnsichtLink } from "../betrieb/einrichtungStart";
import { type WpBau } from "../waermepumpe/wpBau";
import { alleWerte, bildKessel, type Messwert, type Raum } from "./gasheizungModell";
import { Hinweisbox, Karte, Seite, Werteliste } from "../ui/Bausteine";
import { dfarbe, useDesign } from "../ui/design";
import { ROHR_FARBEN, WAERME_FARBEN } from "../ui/farben";

interface Erz {
  machtWw?: boolean | null;
  id: string;
  label: string;
  art: string;
  wert: string;
  neben: string;
  an: boolean;
  heizung: boolean;
  warmwasser: boolean;
}

interface Live {
  haus?: WpBau | null;
  kessel: Array<{
    extra?: boolean;
    bau?: WpBau;
    machtWw?: boolean | null;
    id: string;
    label: string;
    art: string;
    brennwert?: boolean;
    nullIstMin?: boolean;
    nennKw?: number | null;
    minKw?: number | null;
    kw: number | null;
    heuteKosten: number | null;
    heizung: boolean;
    warmwasser: boolean;
    brennerwert?: Messwert | null;
    werte?: Messwert[];
  }>;
  geraete: Array<{
    id: string;
    label: string;
    art: string;
    w: number;
    an: boolean;
    heizung: boolean;
    warmwasser: boolean;
    waermeW?: number | null;
    machtWw?: boolean | null;
    werte?: Messwert[];
  }>;
  aussen: number | null;
  raum: number | null;
  gebaeude?: Partial<Werte>;
  speicher: {
    oben: number | null;
    unten: number | null;
    kwh: number | null;
    liter?: number | null;
    vollKwh?: number;
  } | null;
  weitereSpeicher?: Array<{ id: string; label: string; oben: number | null; unten: number | null; kwh: number | null }>;
  raeume?: Raum[];
}

// Was das Haus zeigt und nicht vom Kessel kommt: Gebäudewerte, Speicher, Heizstab und Pumpe der Solarthermie.
const hausDaten = (live: Live) => {
  const von = (a: string) => live.geraete.filter((g) => g.art === a);
  const stab = von("heizstab");
  const sol = von("solar");
  const summeWatt = (l: typeof stab) => (l.length ? l.reduce((n, g) => n + g.w, 0) : null);
  const { raum: _r, ...geb } = live.gebaeude ?? {};
  return {
    ...geb,
    wwUntenC: live.speicher?.unten ?? null,
    wwSpeicherKwh: live.speicher?.kwh ?? null,
    heizstabW: summeWatt(stab),
    heizstabAn: stab.some((g) => g.an),
    solarThermPumpeW: summeWatt(sol),
    solarThermPumpeAn: sol.some((g) => g.an),
  };
};

const watt = (w: number) => (w >= 1000 ? `${zahlText(w / 1000, 1)} kW` : `${zahlText(w, 0)} W`);

export function HeizungLive({ aktionen }: { aktionen?: ReactNode }) {
  const [live, setLive] = useState<Live | null>(null);
  const [fehler, setFehler] = useState(false);
  useEffect(() => {
    let abgebrochen = false;
    const lade = () =>
      fetch("api/waerme/live")
        .then((r) => {
          if (!r.ok) throw new Error();
          return r.json();
        })
        .then((j) => {
          if (!abgebrochen) {
            setLive(j);
            setFehler(false);
          }
        })
        .catch(() => {
          if (!abgebrochen) setFehler(true);
        });

    void lade();
    const wecker = setInterval(lade, 5000);
    return () => {
      abgebrochen = true;
      clearInterval(wecker);
    };
  }, []);

  const erzeugerliste: Erz[] = live
    ? [
        ...live.kessel.map((kessel) => ({
          ...kessel,
          an: (kessel.kw ?? 0) > 0,
          wert: kessel.kw == null ? "–" : kessel.kw > 0 ? `${zahlText(kessel.kw, 1)} kW` : "aus",
          neben:
            kessel.heuteKosten != null
              ? `heute ${zahlText(kessel.heuteKosten, 2)} €`
              : kessel.kw == null
                ? "ohne laufende Messung"
                : "",
        })),
        ...live.geraete.map((g) => ({
          ...g,
          wert: g.an ? (g.waermeW ? watt(g.waermeW) : g.art === "heizstab" ? watt(g.w) : "läuft") : "aus",
          neben: g.an && g.art !== "heizstab" ? `${g.art === "solar" ? "Pumpe" : "Strom"} ${watt(g.w)}` : "",
        })),
      ]
    : [];

  const gas = bildKessel(live?.kessel ?? []);
  const haus = gas ? null : (live?.haus ?? null);
  const geb: Werte = { ...leereWerte(), ...live?.gebaeude };
  return (
    <Seite
      titel="Heizung live"
      aktionen={aktionen}
      info={
        <>
          <p>
            Links stehen alle Wärmeerzeuger, rechts Heizung und Warmwasser. Farbige Leitungen zeigen, was gerade läuft.
            Was ein Kessel versorgt, stellst du bei seiner Quelle ein.
          </p>
          <p>
            Bei Gas, Öl und Fernwärme steht die Leistung des Brennstoffs, bei der Wärmepumpe die abgegebene Wärme, falls
            sie gemeldet wird, bei der Solarthermie der Strom der Pumpe.
          </p>
          <AnsichtLink />
        </>
      }
    >
      {fehler && <Hinweisbox art="fehler">Die Werte konnten nicht geladen werden.</Hinweisbox>}
      {!live ? (
        !fehler && (
          <Karte>
            <div className="ui-leer">Wird geladen …</div>
          </Karte>
        )
      ) : !erzeugerliste.length && !haus ? (
        <Karte>
          <div className="ui-leer">
            Es ist kein Wärmeerzeuger eingerichtet. Lege unter <a href="#/quellen">Quellen</a> eine Wärmepumpe oder
            einen Brennstoffzähler an.
          </div>
          <AnsichtLink />
        </Karte>
      ) : (
        <>
          {gas && (
            <Gasheizung
              daten={{
                ...gas,
                werte: alleWerte(gas),
                aussen: live.aussen,
                raum: live.raum,
                speicher: live.speicher?.oben ?? null,
                haus: hausDaten(live),
                ww: {
                  speicher: !!live.speicher,
                  liter: live.speicher?.liter ?? null,
                  vollKwh: live.speicher?.vollKwh ?? 12,
                  wpMacht: true,
                  erzeuger: [],
                  kessel: [
                    ...live.kessel.filter((k) => k.id !== gas.id),
                    ...live.geraete
                      .filter((g) => g.art === "wp" && g.heizung)
                      .map((g) => ({
                        label: g.label,
                        art: "wp",
                        wp: true,
                        kw: g.waermeW != null ? g.waermeW / 1000 : g.an ? null : 0,
                        heizung: g.heizung,
                        warmwasser: g.warmwasser,
                      })),
                  ],
                },
                raeume: live.raeume ?? [],
              }}
            />
          )}
          {haus && (
            <HausKarte
              bau={haus}
              raeume={live.raeume ?? []}
              ww={{
                speicher: !!live.speicher,
                liter: live.speicher?.liter ?? null,
                vollKwh: live.speicher?.vollKwh ?? 12,
                wpMacht: false,
                erzeuger: [],
                kessel: [],
              }}
              werte={{
                ...leereWerte(),
                ...hausDaten(live),
                aussen: live.aussen,
                raum: live.raum,
                wwObenC: live.speicher?.oben ?? null,
              }}
              info={
                <p>
                  Hier gibt es keine Heizung mit Heizwasser. Gezeichnet wird, was unter{" "}
                  <a href="#/anlage">Gebäude & Anlagen</a> steht.
                </p>
              }
            />
          )}
          {erzeugerliste.length > 0 && (!(gas || haus) || erzeugerliste.length > 1) && (
            <Karte titel={gas || haus ? "Alle Wärmeerzeuger" : "Anlage"}>
              <Schema erzeugerliste={erzeugerliste} live={live} />
            </Karte>
          )}
          <Karte titel="Temperaturen">
            <Werteliste
              zeilen={[
                live.aussen != null && ["Außen", grad(live.aussen)],
                live.raum != null && ["Räume im Mittel", grad(live.raum)],
                live.speicher?.oben != null && [
                  live.speicher.unten != null ? "Speicher oben" : "Speicher",
                  grad(live.speicher.oben),
                ],
                live.speicher?.unten != null && ["Speicher unten", grad(live.speicher.unten)],
                live.speicher?.kwh != null && ["Im Speicher", `${zahlText(live.speicher.kwh, 1)} kWh`],
                ...(live.weitereSpeicher ?? [])
                  .filter((s) => s.oben != null || s.unten != null)
                  .map((s): [string, string] => [
                    s.label,
                    [s.oben, s.unten]
                      .filter((x): x is number => x != null)
                      .map(grad)
                      .join(" / "),
                  ]),
              ]}
            />
            <p className="ui-neben hi-text">
              Verbrauch, Kosten und Vergleich stehen in der <a href="#/waermebilanz">Wärmebilanz</a>.
            </p>
          </Karte>
          <GebaeudeKarte werte={geb} />
          {[...live.kessel, ...live.geraete]
            .filter((k) => k.werte?.length)
            .map((kessel) => (
              <Karte key={kessel.id} titel={kessel.label} zusatz="Werte des Geräts">
                <Werteliste
                  zeilen={kessel.werte!.map((w) => [
                    w.label,
                    typeof w.value === "boolean"
                      ? w.value
                        ? "an"
                        : "aus"
                      : typeof w.value === "number"
                        ? `${zahlText(w.value, w.unit === "%" ? 0 : 1)} ${w.unit}`.trim()
                        : `${w.value} ${w.unit}`.trim(),
                  ])}
                />
              </Karte>
            ))}
          <GebaeudeErklaerung werte={geb} />
        </>
      )}
    </Seite>
  );
}

// Meldet der Kessel, ob er gerade Warmwasser macht, läuft nur der passende Weg.
const heiztGerade = (x: Erz) => x.an && x.heizung && x.machtWw !== true;
const wwGerade = (x: Erz) => x.an && x.warmwasser && x.machtWw !== false;
const { aus: AUS, warm: WARM } = ROHR_FARBEN;
const zeilenhoehe = 82;
const zeilenabstand = 94;

function Schema({ erzeugerliste, live }: { erzeugerliste: Erz[]; live: Live }) {
  useDesign();
  const hoch = Math.max(2, erzeugerliste.length) * zeilenabstand - (zeilenabstand - zeilenhoehe) + 4;
  const speicherhoehe = Math.min(150, (hoch - 16) / 2);
  const yWasser = hoch - 2 - speicherhoehe;
  const heizt = erzeugerliste.some((x) => x.heizung);
  const wwDa = erzeugerliste.some((x) => x.warmwasser) || !!live.speicher;
  const xHeizung = 194;
  const xWasser = 178;
  const text = (x: number, y: number, s: string, g: number, fett = false, neben = false) => (
    <text x={x} y={y} fontSize={g} fontWeight={fett ? 700 : 400} fill={neben ? "var(--c-neben)" : "var(--c-text)"}>
      {s}
    </text>
  );

  const kasten = (x: number, y: number, b: number, h: number, rand: string) => (
    <rect x={x} y={y} width={b} height={h} rx={11} fill="var(--c-karte)" stroke={rand} strokeWidth={1.8} />
  );
  // Leitungen: erst die ruhenden, dann die laufenden, damit diese oben liegen. Ein Rand trennt Kreuzungen.
  const rohre = erzeugerliste
    .flatMap((erzeuger, i) => {
      const y = 2 + i * zeilenabstand;
      return [
        ...(erzeuger.heizung
          ? [
              {
                k: `${erzeuger.id}h`,
                an: heiztGerade(erzeuger),
                d: `M156,${y + 26} H${xHeizung} V${2 + speicherhoehe / 2} H216`,
              },
            ]
          : []),
        ...(erzeuger.warmwasser
          ? [
              {
                k: `${erzeuger.id}w`,
                an: wwGerade(erzeuger),
                d: `M156,${y + 56} H${xWasser} V${yWasser + speicherhoehe / 2} H216`,
              },
            ]
          : []),
      ];
    })
    .sort((a, b) => Number(a.an) - Number(b.an));

  const hAn = erzeugerliste.some(heiztGerade);
  const wAn = erzeugerliste.some(wwGerade);
  const nurW = erzeugerliste.some((x) => wwGerade(x) && !heiztGerade(x));
  // heizt ein Kessel beides, ist nicht bekannt, was gerade
  const stand = (an: boolean, sicher: boolean) => (!an ? "aus" : sicher ? "läuft" : "in Betrieb");
  return (
    <svg
      viewBox={`0 0 380 ${hoch}`}
      style={{ display: "block", width: "100%", maxWidth: 620, margin: "0 auto" }}
      role="img"
      aria-label={`Wärmeerzeuger: ${erzeugerliste.map((x) => `${x.label} ${x.wert}`).join(", ")}`}
      fontFamily="'Inter Variable', Helvetica, Arial, sans-serif"
    >
      <style>
        {
          "@keyframes hl-fluss{to{stroke-dashoffset:-36}}@media (prefers-reduced-motion:reduce){.hl-fluss{animation:none!important}}"
        }
      </style>
      {rohre.map((rohr) => (
        <g key={rohr.k} fill="none" strokeLinejoin="round">
          <path d={rohr.d} stroke="var(--c-karte)" strokeWidth={10} />
          <path d={rohr.d} stroke={rohr.an ? WARM : AUS} strokeWidth={6} />
          {rohr.an && (
            <path
              className="hl-fluss"
              d={rohr.d}
              stroke="#ffd9b0"
              strokeWidth={2.5}
              strokeDasharray="8 10"
              style={{ animation: "hl-fluss 1.6s linear infinite" }}
            />
          )}
        </g>
      ))}
      {erzeugerliste.map((erzeuger, i) => {
        const y = 2 + i * zeilenabstand;
        const farbe = dfarbe(WAERME_FARBEN[erzeuger.art] ?? WAERME_FARBEN.sonstig);
        return (
          <g key={erzeuger.id}>
            {kasten(2, y, 154, zeilenhoehe, erzeuger.an ? WARM : "var(--c-bedienrand)")}
            <rect x={2} y={y + 12} width={5} height={zeilenhoehe - 24} rx={2.5} fill={farbe} />
            {text(16, y + 23, kurz(erzeuger.label, 18), 13, false, true)}
            {text(16, y + 47, erzeuger.wert, 19, true)}
            {text(16, y + 68, kurz(erzeuger.neben, 22), 12, false, true)}
          </g>
        );
      })}
      {heizt && (
        <>
          {kasten(216, 2, 162, speicherhoehe, hAn ? WARM : "var(--c-bedienrand)")}
          {text(230, 25, "Heizung", 13, false, true)}
          {text(
            230,
            49,
            stand(
              hAn,
              erzeugerliste.some((x) => heiztGerade(x) && !wwGerade(x)),
            ),
            17,
            true,
          )}
          {speicherhoehe > 70 &&
            text(
              230,
              70,
              live.raum != null ? `Räume ${grad(live.raum)}` : live.aussen != null ? `außen ${grad(live.aussen)}` : "",
              13,
              false,
              true,
            )}
        </>
      )}
      {wwDa && (
        <>
          {kasten(216, yWasser, 162, speicherhoehe, wAn ? WARM : "var(--c-bedienrand)")}
          {text(230, yWasser + 23, "Warmwasser", 13, false, true)}
          {text(230, yWasser + 47, live.speicher?.oben != null ? grad(live.speicher.oben) : stand(wAn, nurW), 17, true)}
          {speicherhoehe > 70 &&
            text(
              230,
              yWasser + 68,
              live.speicher?.unten != null ? `unten ${grad(live.speicher.unten)}` : "",
              13,
              false,
              true,
            )}
        </>
      )}
    </svg>
  );
}
