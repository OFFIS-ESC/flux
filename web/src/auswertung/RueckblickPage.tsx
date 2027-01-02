// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Rückblick“: Energiebilanz und besondere Werte eines Monats oder Jahres.

import { useAusstattung } from "../rahmen/haus";
import { useEffect, useState } from "react";
import { zahlText } from "../ui/chartUtils";
import { ChartDownloadButton } from "../ui/ChartDownloadButton";
import { RueckblickWaerme } from "./RueckblickWaerme";
import { MonthNav, monatText } from "../ui/MonthNav";
import { Blaettern, Karte, Kennzahl, Kennzahlen, Legende, Seite, Umschalter, Werteliste } from "../ui/Bausteine";
import { BalkenDiagramm } from "../ui/Diagramm";
import { isoLokal } from "../ui/zeitraum";

interface Bereich {
  kwh: number;
  autarkie: number;
  wpKwh?: number;
  heizstabKwh?: number;
}

interface Werte {
  ebene: "jahr" | "monat";
  tageMitDaten: number;
  erzeugung: number;
  verbrauch: number;
  netzbezug: number;
  eingespeist: number;
  pvDirekt: number;
  speicher: number;
  eigenverbrauch: number;
  autarkie: number;
  eigenverbrauchsquote: number;
  sharing42c: number;
  ertragreichsterTag?: { datum: string; kwh: number };
  verbrauchsreichsterTag?: { datum: string; kwh: number };
  besterAutarkieTag?: { datum: string; autarkie: number };
  ertragreichsterMonat?: { monat: string; kwh: number };
  autoGeladen: number;
  autoSonne: number;
  autoSonnenKm?: number;
  co2VermiedenKg: number;
  co2Geschaetzt: boolean;
  co2NetzEmissionenKg?: number;
  co2SchnittIntensitaet?: number;
  co2VermiedenEinspeisungKg?: number;
  co2VermiedenGesamtKg?: number;
  bereiche?: Record<"heizen" | "warmwasser" | "auto" | "haushalt", Bereich>;
  verlauf: Array<{ label: string; erzeugung: number; verbrauch: number; autarkie: number }>;
}

const ERZEUGT = "#e0a020",
  VERBRAUCHT = "#4a78ad",
  AUTARK = "#2f8f5b";

const BEREICHE = [
  { k: "heizen", l: "Heizen", hell: "#eab4a2", dunkel: "#b9532c" },
  { k: "warmwasser", l: "Warmwasser", hell: "#efd39a", dunkel: "#b8821c" },
  { k: "auto", l: "Elektroauto", hell: "#aed8b9", dunkel: "#33804a" },
  { k: "haushalt", l: "Haushalt", hell: "#b3c8e0", dunkel: "#3a6496" },
] as const;

const kwh = (v: number) => (v >= 10000 ? `${zahlText(v / 1000, 1)} MWh` : `${zahlText(v, 0)} kWh`);
const gewicht = (v: number) => (v >= 1000 ? `${zahlText(v / 1000, 1)} t` : `${zahlText(v, 0)} kg`);

export function RueckblickPage() {
  const heute = isoLokal();
  const aktJahr = Number(heute.slice(0, 4));
  const [ebene, setEbene] = useState<"jahr" | "monat">("jahr");
  const [jahr, setJahr] = useState(aktJahr);
  const [monat, setMonat] = useState(heute.slice(0, 7));
  const [jahre, setJahre] = useState<number[]>([]);
  const [geladen, setGeladen] = useState<{ key: string; k: Werte | null } | null>(null);
  const key = ebene === "jahr" ? String(jahr) : monat;
  useEffect(() => {
    let abgebrochen = false;
    const [y, jahrMonat] = ebene === "jahr" ? [jahr, 0] : [Number(monat.slice(0, 4)), Number(monat.slice(5)) - 1];
    fetch(`api/rueckblick?ebene=${ebene}&jahr=${y}&monat=${jahrMonat}`)
      .then((r) => r.json())
      .then((j) => {
        if (abgebrochen) return;
        setGeladen({ key, k: j.ok ? j.kennzahlen : null });
        if (j.jahre) setJahre(j.jahre);
      })
      .catch(() => {
        if (!abgebrochen) setGeladen({ key, k: null });
      });

    return () => {
      abgebrochen = true;
    };
    // oxlint-disable-next-line react/exhaustive-deps -- key steht für Jahr oder Monat
  }, [key, ebene]);

  const aktuelle = geladen?.key === key ? geladen : null;
  const werte = aktuelle?.k;
  const text = ebene === "jahr" ? String(jahr) : monatText(monat);
  const erstes = Math.min(aktJahr, ...jahre);
  const tag = (iso: string) =>
    new Date(`${iso}T12:00:00`).toLocaleDateString("de-DE", { day: "numeric", month: "long" });
  const ber = BEREICHE.map((b) => ({ ...b, w: werte?.bereiche?.[b.k] }))
    .filter((b): b is typeof b & { w: Bereich } => !!b.w && b.w.kwh > 0)
    .sort((a, b) => b.w.kwh - a.w.kwh);
  const summe = ber.reduce((a, b) => a + b.w.kwh, 0);
  const groesster = Math.max(1, ...ber.map((b) => b.w.kwh));
  const co2 = werte?.co2VermiedenGesamtKg ?? werte?.co2VermiedenKg ?? 0;
  const verlauf = werte?.verlauf ?? [];
  const ausstattung = useAusstattung();
  const pv = ausstattung.pv || (werte?.erzeugung ?? 0) > 0;
  const mitSpeicher = ausstattung.speicher || (werte?.speicher ?? 0) > 0;
  const eigen = pv || mitSpeicher;

  return (
    <Seite
      titel="Rückblick"
      aktionen={
        <div className="ui-zeitraum">
          <Umschalter
            label="Zeitraum"
            optionen={[
              { v: "jahr", l: "Jahr" },
              { v: "monat", l: "Monat" },
            ]}
            wert={ebene}
            onChange={setEbene}
          />
          {ebene === "jahr" ? (
            <Blaettern
              text={String(jahr)}
              zurueck={jahr > erstes ? () => setJahr(jahr - 1) : undefined}
              vor={jahr < aktJahr ? () => setJahr(jahr + 1) : undefined}
              zurueckText="Vorheriges Jahr"
              vorText="Nächstes Jahr"
            />
          ) : (
            <MonthNav value={monat} onChange={setMonat} />
          )}
        </div>
      }
      info={
        <p>
          Was in einem Jahr oder Monat zusammengekommen ist. Der laufende Tag zählt mit.
          {eigen && " Autarkie ist der Anteil deines Verbrauchs, den du aus PV und Speicher gedeckt hast."}
        </p>
      }
    >
      {!aktuelle ? (
        <Karte>
          <div className="ui-leer">Rückblick wird geladen …</div>
        </Karte>
      ) : !werte || werte.tageMitDaten === 0 ? (
        <Karte>
          <div className="ui-leer">Für {text} liegen keine Tagesdaten vor.</div>
        </Karte>
      ) : (
        <>
          <Kennzahlen>
            {pv && (
              <Kennzahl
                label="Erzeugt"
                wert={kwh(werte.erzeugung)}
                neben={`an ${werte.tageMitDaten} ${werte.tageMitDaten === 1 ? "Tag" : "Tagen"}`}
              />
            )}
            <Kennzahl
              label="Verbraucht"
              wert={kwh(werte.verbrauch)}
              neben={
                eigen
                  ? `davon ${kwh(werte.netzbezug)} aus dem Netz`
                  : `an ${werte.tageMitDaten} ${werte.tageMitDaten === 1 ? "Tag" : "Tagen"}`
              }
            />
            {eigen && <Kennzahl label="Autarkie" wert={zahlText(werte.autarkie, 0)} einheit="%" />}
            {eigen && (
              <Kennzahl
                label="CO₂ vermieden"
                wert={gewicht(co2)}
                neben={werte.co2Geschaetzt ? "geschätzt" : undefined}
              />
            )}
          </Kennzahlen>
          <Karte
            titel={pv ? "Erzeugung und Verbrauch" : "Stromverbrauch"}
            zusatz={ebene === "jahr" ? "je Monat" : "je Tag"}
            rechts={<ChartDownloadButton dateiname={`rueckblick-${key}`} />}
          >
            <BalkenDiagramm
              nebeneinander
              anzahl={verlauf.length}
              einheit="kWh"
              nachkommastellen={ebene === "jahr" ? 0 : 1}
              xMitte
              beschreibung={`${pv ? "Erzeugung und Verbrauch" : "Stromverbrauch"} ${text}`}
              titel={(i) =>
                ebene === "jahr" ? `${verlauf[i].label} ${jahr}` : `${verlauf[i].label}. ${monatText(monat)}`
              }
              xTicks={verlauf
                .map((x, i) => ({ i, l: ebene === "jahr" ? x.label : `${x.label}.` }))
                .filter((_, i) => i % (ebene === "jahr" ? 2 : 5) === 0)}
              onWahl={
                ebene === "jahr"
                  ? (i) => {
                      const m = `${jahr}-${String(i + 1).padStart(2, "0")}`;
                      if (m <= heute.slice(0, 7)) {
                        setMonat(m);
                        setEbene("monat");
                      }
                    }
                  : undefined
              }
              balken={[
                ...(pv
                  ? [{ id: "e", label: "Erzeugung", farbe: ERZEUGT, werte: verlauf.map((x) => x.erzeugung) }]
                  : []),
                { id: "v", label: "Verbrauch", farbe: VERBRAUCHT, werte: verlauf.map((x) => x.verbrauch) },
              ]}
              linien={
                eigen
                  ? [
                      {
                        id: "a",
                        label: "Autarkie",
                        farbe: AUTARK,
                        rechts: true,
                        einheit: "%",
                        nk: 0,
                        werte: verlauf.map((x) => (x.verbrauch > 0 ? x.autarkie : null)),
                      },
                    ]
                  : []
              }
            />
            <Legende
              eintraege={[
                ...(pv ? [{ id: "e", label: "Erzeugung", farbe: ERZEUGT }] : []),
                { id: "v", label: "Verbrauch", farbe: VERBRAUCHT },
                ...(eigen ? [{ id: "a", label: "Autarkie in %, rechts", farbe: AUTARK, linie: "" }] : []),
              ]}
            />
            {ebene === "jahr" && <p className="ui-neben">Ein Klick auf einen Monat zeigt dessen Tage.</p>}
          </Karte>
          <div className="ui-spalten">
            {summe > 0 && (
              <Karte
                titel="Wohin ging der Strom"
                info={
                  <p>
                    {eigen && "Der kräftige Teil jedes Balkens war eigener Strom. Der helle Teil kam aus dem Netz. "}
                    „Haushalt“ ist alles, was nicht einzeln erfasst wird.
                  </p>
                }
              >
                {ber.map((Bereichskarte) => (
                  <div key={Bereichskarte.k} className="rb-bereich">
                    <div className="rb-bereich-kopf">
                      <span>{Bereichskarte.l}</span>
                      <b>
                        {kwh(Bereichskarte.w.kwh)}, {zahlText((Bereichskarte.w.kwh / summe) * 100, 0)} %
                      </b>
                    </div>
                    <div
                      className="rb-balken"
                      role="img"
                      aria-label={`${zahlText(Bereichskarte.w.autarkie, 0)} Prozent eigener Strom`}
                    >
                      <div
                        style={{ width: `${(Bereichskarte.w.kwh / groesster) * 100}%`, background: Bereichskarte.hell }}
                      >
                        <span
                          style={{
                            width: `${Math.min(100, Bereichskarte.w.autarkie)}%`,
                            background: Bereichskarte.dunkel,
                          }}
                        />
                      </div>
                    </div>
                    <div className="ui-neben">
                      {eigen && `${zahlText(Bereichskarte.w.autarkie, 0)} % eigener Strom`}
                      {Bereichskarte.w.heizstabKwh
                        ? `${eigen ? ", " : ""}Wärmepumpe ${kwh(Bereichskarte.w.wpKwh ?? 0)}, Heizstab ${kwh(Bereichskarte.w.heizstabKwh)}`
                        : ""}
                    </div>
                  </div>
                ))}
              </Karte>
            )}
            <Karte titel="Besondere Werte">
              <Werteliste
                zeilen={[
                  pv &&
                    werte.ertragreichsterTag && [
                      `Sonnigster Tag, ${tag(werte.ertragreichsterTag.datum)}`,
                      `${zahlText(werte.ertragreichsterTag.kwh, 1)} kWh`,
                    ],
                  pv &&
                    ebene === "jahr" &&
                    werte.ertragreichsterMonat && [
                      `Bester Monat, ${werte.ertragreichsterMonat.monat}`,
                      kwh(werte.ertragreichsterMonat.kwh),
                    ],
                  eigen &&
                    werte.besterAutarkieTag && [
                      `Unabhängigster Tag, ${tag(werte.besterAutarkieTag.datum)}`,
                      `${zahlText(werte.besterAutarkieTag.autarkie, 0)} %`,
                    ],
                  werte.verbrauchsreichsterTag && [
                    `Höchster Verbrauch, ${tag(werte.verbrauchsreichsterTag.datum)}`,
                    `${zahlText(werte.verbrauchsreichsterTag.kwh, 1)} kWh`,
                  ],
                  werte.autoGeladen > 0 && ["Elektroauto geladen", kwh(werte.autoGeladen)],
                  !!werte.autoSonnenKm && ["Kilometer mit Sonnenstrom, etwa", `${zahlText(werte.autoSonnenKm, 0)} km`],
                  werte.sharing42c > 0 && ["Mit Energy Sharing geliefert", kwh(werte.sharing42c)],
                ]}
              />
            </Karte>
            {eigen && (
              <Karte titel="Energiebilanz">
                <Werteliste
                  zeilen={[
                    ["Selbst genutzt", kwh(werte.eigenverbrauch)],
                    [<span className="ui-neben">direkt aus PV</span>, kwh(werte.pvDirekt)],
                    mitSpeicher && [<span className="ui-neben">über den Speicher</span>, kwh(werte.speicher)],
                    ["Eingespeist", kwh(werte.eingespeist)],
                    ["Aus dem Netz bezogen", kwh(werte.netzbezug)],
                    ["Anteil der Erzeugung selbst genutzt", `${zahlText(werte.eigenverbrauchsquote, 0)} %`],
                  ]}
                />
              </Karte>
            )}
            <RueckblickWaerme
              von={ebene === "jahr" ? `${jahr}-01-01` : `${monat}-01`}
              bis={
                ebene === "jahr"
                  ? `${jahr}-12-31`
                  : `${monat}-${String(new Date(Number(monat.slice(0, 4)), Number(monat.slice(5)), 0).getDate()).padStart(2, "0")}`
              }
            />
            {(eigen || !werte.co2Geschaetzt) && (
              <Karte
                titel="CO₂"
                info={
                  <p>
                    {werte.co2Geschaetzt
                      ? "Der Wert ist eine Schätzung mit 380 g je selbst genutzter Kilowattstunde. Genauer wird es mit einer Quelle „ENTSO-E REST API“ unter Einstellungen, Quellen."
                      : "Berechnet je Viertelstunde mit der tatsächlichen CO₂-Intensität des deutschen Stromnetzes (ENTSO-E)."}
                  </p>
                }
              >
                <Werteliste
                  zeilen={[
                    eigen && ["Vermieden durch eigenen Strom", gewicht(werte.co2VermiedenKg)],
                    !!werte.co2VermiedenEinspeisungKg && [
                      "Vermieden durch Einspeisung",
                      gewicht(werte.co2VermiedenEinspeisungKg),
                    ],
                    werte.co2NetzEmissionenKg != null && [
                      "Verursacht durch Netzstrom",
                      gewicht(werte.co2NetzEmissionenKg),
                    ],
                    werte.co2SchnittIntensitaet != null && [
                      "Netzstrom im Mittel",
                      `${zahlText(werte.co2SchnittIntensitaet, 0)} g/kWh`,
                    ],
                    ["Verfahren", werte.co2Geschaetzt ? "Schätzung" : "gemessene Netzdaten"],
                  ]}
                />
              </Karte>
            )}
          </div>
        </>
      )}
    </Seite>
  );
}
