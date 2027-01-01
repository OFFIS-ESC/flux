// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Rückblick“: Energiebilanz und besondere Werte eines Monats oder Jahres.

import { useAusstattung } from "./haus";
import { useEffect, useState } from "react";
import { nf } from "./chartUtils";
import { ChartDownloadButton } from "./ChartDownloadButton";
import { RueckblickWaerme } from "./RueckblickWaerme";
import { MonthNav, monatText } from "./MonthNav";
import { Blaettern, Karte, Kennzahl, Kennzahlen, Legende, Seite, Umschalter, Werteliste } from "./ui/Bausteine";
import { BalkenDiagramm } from "./ui/Diagramm";
import { isoLokal } from "./ui/zeitraum";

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

const kwh = (v: number) => (v >= 10000 ? `${nf(v / 1000, 1)} MWh` : `${nf(v, 0)} kWh`);
const kg = (v: number) => (v >= 1000 ? `${nf(v / 1000, 1)} t` : `${nf(v, 0)} kg`);

export function RueckblickPage() {
  const heute = isoLokal();
  const aktJahr = Number(heute.slice(0, 4));
  const [ebene, setEbene] = useState<"jahr" | "monat">("jahr");
  const [jahr, setJahr] = useState(aktJahr);
  const [ym, setYm] = useState(heute.slice(0, 7));
  const [jahre, setJahre] = useState<number[]>([]);
  const [d, setD] = useState<{ key: string; k: Werte | null } | null>(null);
  const key = ebene === "jahr" ? String(jahr) : ym;
  useEffect(() => {
    let ab = false;
    const [y, m] = ebene === "jahr" ? [jahr, 0] : [Number(ym.slice(0, 4)), Number(ym.slice(5)) - 1];
    fetch(`api/rueckblick?ebene=${ebene}&jahr=${y}&monat=${m}`)
      .then((r) => r.json())
      .then((j) => {
        if (ab) return;
        setD({ key, k: j.ok ? j.kennzahlen : null });
        if (j.jahre) setJahre(j.jahre);
      })
      .catch(() => {
        if (!ab) setD({ key, k: null });
      });

    return () => {
      ab = true;
    };
  }, [key, ebene]);

  const da = d?.key === key ? d : null;
  const k = da?.k;
  const text = ebene === "jahr" ? String(jahr) : monatText(ym);
  const erstes = Math.min(aktJahr, ...jahre);
  const tag = (iso: string) =>
    new Date(`${iso}T12:00:00`).toLocaleDateString("de-DE", { day: "numeric", month: "long" });
  const ber = BEREICHE.map((b) => ({ ...b, w: k?.bereiche?.[b.k] }))
    .filter((b): b is typeof b & { w: Bereich } => !!b.w && b.w.kwh > 0)
    .sort((a, b) => b.w.kwh - a.w.kwh);
  const summe = ber.reduce((a, b) => a + b.w.kwh, 0);
  const groesster = Math.max(1, ...ber.map((b) => b.w.kwh));
  const co2 = k?.co2VermiedenGesamtKg ?? k?.co2VermiedenKg ?? 0;
  const v = k?.verlauf ?? [];
  const a = useAusstattung();
  const pv = a.pv || (k?.erzeugung ?? 0) > 0;
  const sp = a.speicher || (k?.speicher ?? 0) > 0;
  const eigen = pv || sp;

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
            <MonthNav value={ym} onChange={setYm} />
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
      {!da ? (
        <Karte>
          <div className="ui-leer">Rückblick wird geladen …</div>
        </Karte>
      ) : !k || k.tageMitDaten === 0 ? (
        <Karte>
          <div className="ui-leer">Für {text} liegen keine Tagesdaten vor.</div>
        </Karte>
      ) : (
        <>
          <Kennzahlen>
            {pv && (
              <Kennzahl
                label="Erzeugt"
                wert={kwh(k.erzeugung)}
                neben={`an ${k.tageMitDaten} ${k.tageMitDaten === 1 ? "Tag" : "Tagen"}`}
              />
            )}
            <Kennzahl
              label="Verbraucht"
              wert={kwh(k.verbrauch)}
              neben={
                eigen
                  ? `davon ${kwh(k.netzbezug)} aus dem Netz`
                  : `an ${k.tageMitDaten} ${k.tageMitDaten === 1 ? "Tag" : "Tagen"}`
              }
            />
            {eigen && <Kennzahl label="Autarkie" wert={nf(k.autarkie, 0)} einheit="%" />}
            {eigen && (
              <Kennzahl label="CO₂ vermieden" wert={kg(co2)} neben={k.co2Geschaetzt ? "geschätzt" : undefined} />
            )}
          </Kennzahlen>
          <Karte
            titel={pv ? "Erzeugung und Verbrauch" : "Stromverbrauch"}
            zusatz={ebene === "jahr" ? "je Monat" : "je Tag"}
            rechts={<ChartDownloadButton dateiname={`rueckblick-${key}`} />}
          >
            <BalkenDiagramm
              nebeneinander
              anzahl={v.length}
              einheit="kWh"
              nk={ebene === "jahr" ? 0 : 1}
              xMitte
              beschreibung={`${pv ? "Erzeugung und Verbrauch" : "Stromverbrauch"} ${text}`}
              titel={(i) => (ebene === "jahr" ? `${v[i].label} ${jahr}` : `${v[i].label}. ${monatText(ym)}`)}
              xTicks={v
                .map((x, i) => ({ i, l: ebene === "jahr" ? x.label : `${x.label}.` }))
                .filter((_, i) => i % (ebene === "jahr" ? 2 : 5) === 0)}
              onWahl={
                ebene === "jahr"
                  ? (i) => {
                      const m = `${jahr}-${String(i + 1).padStart(2, "0")}`;
                      if (m <= heute.slice(0, 7)) {
                        setYm(m);
                        setEbene("monat");
                      }
                    }
                  : undefined
              }
              balken={[
                ...(pv ? [{ id: "e", label: "Erzeugung", farbe: ERZEUGT, werte: v.map((x) => x.erzeugung) }] : []),
                { id: "v", label: "Verbrauch", farbe: VERBRAUCHT, werte: v.map((x) => x.verbrauch) },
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
                        werte: v.map((x) => (x.verbrauch > 0 ? x.autarkie : null)),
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
                {ber.map((b) => (
                  <div key={b.k} className="rb-bereich">
                    <div className="rb-bereich-kopf">
                      <span>{b.l}</span>
                      <b>
                        {kwh(b.w.kwh)}, {nf((b.w.kwh / summe) * 100, 0)} %
                      </b>
                    </div>
                    <div className="rb-balken" role="img" aria-label={`${nf(b.w.autarkie, 0)} Prozent eigener Strom`}>
                      <div style={{ width: `${(b.w.kwh / groesster) * 100}%`, background: b.hell }}>
                        <span style={{ width: `${Math.min(100, b.w.autarkie)}%`, background: b.dunkel }} />
                      </div>
                    </div>
                    <div className="ui-neben">
                      {eigen && `${nf(b.w.autarkie, 0)} % eigener Strom`}
                      {b.w.heizstabKwh
                        ? `${eigen ? ", " : ""}Wärmepumpe ${kwh(b.w.wpKwh ?? 0)}, Heizstab ${kwh(b.w.heizstabKwh)}`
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
                    k.ertragreichsterTag && [
                      `Sonnigster Tag, ${tag(k.ertragreichsterTag.datum)}`,
                      `${nf(k.ertragreichsterTag.kwh, 1)} kWh`,
                    ],
                  pv &&
                    ebene === "jahr" &&
                    k.ertragreichsterMonat && [
                      `Bester Monat, ${k.ertragreichsterMonat.monat}`,
                      kwh(k.ertragreichsterMonat.kwh),
                    ],
                  eigen &&
                    k.besterAutarkieTag && [
                      `Unabhängigster Tag, ${tag(k.besterAutarkieTag.datum)}`,
                      `${nf(k.besterAutarkieTag.autarkie, 0)} %`,
                    ],
                  k.verbrauchsreichsterTag && [
                    `Höchster Verbrauch, ${tag(k.verbrauchsreichsterTag.datum)}`,
                    `${nf(k.verbrauchsreichsterTag.kwh, 1)} kWh`,
                  ],
                  k.autoGeladen > 0 && ["Elektroauto geladen", kwh(k.autoGeladen)],
                  !!k.autoSonnenKm && ["Kilometer mit Sonnenstrom, etwa", `${nf(k.autoSonnenKm, 0)} km`],
                  k.sharing42c > 0 && ["Mit Energy Sharing geliefert", kwh(k.sharing42c)],
                ]}
              />
            </Karte>
            {eigen && (
              <Karte titel="Energiebilanz">
                <Werteliste
                  zeilen={[
                    ["Selbst genutzt", kwh(k.eigenverbrauch)],
                    [<span className="ui-neben">direkt aus PV</span>, kwh(k.pvDirekt)],
                    sp && [<span className="ui-neben">über den Speicher</span>, kwh(k.speicher)],
                    ["Eingespeist", kwh(k.eingespeist)],
                    ["Aus dem Netz bezogen", kwh(k.netzbezug)],
                    ["Anteil der Erzeugung selbst genutzt", `${nf(k.eigenverbrauchsquote, 0)} %`],
                  ]}
                />
              </Karte>
            )}
            <RueckblickWaerme
              von={ebene === "jahr" ? `${jahr}-01-01` : `${ym}-01`}
              bis={
                ebene === "jahr"
                  ? `${jahr}-12-31`
                  : `${ym}-${String(new Date(Number(ym.slice(0, 4)), Number(ym.slice(5)), 0).getDate()).padStart(2, "0")}`
              }
            />
            {(eigen || !k.co2Geschaetzt) && (
              <Karte
                titel="CO₂"
                info={
                  <p>
                    {k.co2Geschaetzt
                      ? "Der Wert ist eine Schätzung mit 380 g je selbst genutzter Kilowattstunde. Genauer wird es mit einer Quelle „ENTSO-E REST API“ unter Einstellungen, Quellen."
                      : "Berechnet je Viertelstunde mit der tatsächlichen CO₂-Intensität des deutschen Stromnetzes (ENTSO-E)."}
                  </p>
                }
              >
                <Werteliste
                  zeilen={[
                    eigen && ["Vermieden durch eigenen Strom", kg(k.co2VermiedenKg)],
                    !!k.co2VermiedenEinspeisungKg && ["Vermieden durch Einspeisung", kg(k.co2VermiedenEinspeisungKg)],
                    k.co2NetzEmissionenKg != null && ["Verursacht durch Netzstrom", kg(k.co2NetzEmissionenKg)],
                    k.co2SchnittIntensitaet != null && [
                      "Netzstrom im Mittel",
                      `${nf(k.co2SchnittIntensitaet, 0)} g/kWh`,
                    ],
                    ["Verfahren", k.co2Geschaetzt ? "Schätzung" : "gemessene Netzdaten"],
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
