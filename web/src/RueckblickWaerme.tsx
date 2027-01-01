// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Rückblick mit Brennstoffen: Woher kam die Wärme, und was hat Energie insgesamt gekostet? Die Herkunft der
// Wärme erscheint bei mehreren Erzeugern, die Gesamtkosten nur mit Brennstoffzähler. Sonst stünden dort die
// Stromkosten.

import { useEffect, useState } from "react";
import { nf } from "./chartUtils";
import { Karte, Werteliste } from "./ui/Bausteine";
import { eur, farbe, useBilanz } from "./WaermebilanzPage";
import { dfarbe } from "./ui/design";

const kwh = (v: number) => (v >= 10000 ? `${nf(v / 1000, 1)} MWh` : `${nf(v, 0)} kWh`);
const kg = (v: number) => (v >= 1000 ? `${nf(v / 1000, 1)} t` : `${nf(v, 0)} kg`);

interface Kosten {
  strom: number;
  verguetung: number;
  brennstoff: number;
  grund: number;
  bonus: number;
  wartung: number;
  co2BrennstoffKg: number;
  co2StromKg: number;
  preisFehlt: boolean;
}

export function RueckblickWaerme({ von, bis }: { von: string; bis: string }) {
  const [da, setDa] = useState(false);
  const [k, setK] = useState<{ key: string; k: Kosten } | null>(null);
  const key = `${von}|${bis}`;
  const { d } = useBilanz(von, bis, "monat");
  useEffect(() => {
    fetch("api/brennstoff")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setDa(!!j?.zaehler?.length))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!da) return;
    let ab = false;
    fetch(`api/waerme/energiekosten?von=${von}&bis=${bis}`)
      .then((r) => r.json())
      .then((j) => {
        if (!ab && j.ok) setK({ key, k: j });
      })
      .catch(() => {});

    return () => {
      ab = true;
    };
  }, [da, key]); // eslint-disable-line react-hooks/exhaustive-deps

  const l = (d?.zeilen ?? []).filter((x) => (x.waerme ?? 0) > 0).sort((a, b) => b.waerme! - a.waerme!);
  const summe = l.reduce((n, x) => n + x.waerme!, 0);
  const g = Math.max(1, ...l.map((x) => x.waerme!));
  const w = k?.key === key ? k.k : null;
  return (
    <>
      {(da || l.length > 1) && (
        <Karte
          titel="Woher kam die Wärme"
          info={
            <p>
              Gelieferte Wärme je Erzeuger. Einzelheiten und Preise stehen in der{" "}
              <a href="#/waermebilanz">Wärmebilanz</a>.
            </p>
          }
        >
          {!d ? (
            <div className="ui-leer">Wird berechnet …</div>
          ) : !l.length ? (
            <div className="ui-leer">Für diesen Zeitraum liegen keine Werte vor.</div>
          ) : (
            l.map((x) => (
              <div key={x.id} className="rb-bereich">
                <div className="rb-bereich-kopf">
                  <span>{x.label}</span>
                  <b>
                    {kwh(x.waerme!)}, {nf((x.waerme! / summe) * 100, 0)} %
                  </b>
                </div>
                <div
                  className="rb-balken"
                  role="img"
                  aria-label={`${nf((x.waerme! / summe) * 100, 0)} Prozent der Wärme`}
                >
                  <div style={{ width: `${(x.waerme! / g) * 100}%`, background: dfarbe(farbe(x)) }} />
                </div>
                <div className="ui-neben">
                  {[x.preisCt != null && `${nf(x.preisCt, 1)} ct je kWh Wärme`, x.geschaetzt && "geschätzt"]
                    .filter(Boolean)
                    .join(", ")}
                </div>
              </div>
            ))
          )}
        </Karte>
      )}
      {da && (
        <Karte
          titel="Energiekosten gesamt"
          info={
            <p>
              Strom mit Grundpreis, abzüglich der Einspeisevergütung, dazu Brennstoffe. Der Strom der Wärmepumpe steckt
              in den Stromkosten.
            </p>
          }
        >
          {!w ? (
            <div className="ui-leer">Wird berechnet …</div>
          ) : (
            <>
              <Werteliste
                zeilen={[
                  ["Strom aus dem Netz", eur(w.strom)],
                  w.verguetung > 0 && ["Einspeisevergütung", `− ${eur(w.verguetung)}`],
                  ["Brennstoffe", eur(w.brennstoff)],
                  w.grund > 0 && ["Grundpreis Gas und Fernwärme", eur(w.grund)],
                  w.bonus > 0 && ["Bonus, anteilig", `− ${eur(w.bonus)}`],
                  w.wartung > 0 && ["Wartung, anteilig", eur(w.wartung)],
                  [
                    <b>Zusammen</b>,
                    <b>{eur(w.strom - w.verguetung + w.brennstoff + w.grund + w.wartung - w.bonus)}</b>,
                  ],
                ]}
              />
              {w.preisFehlt && (
                <p className="ui-neben">Für einen Brennstoff fehlt der Preis, die Summe ist deshalb zu niedrig.</p>
              )}
            </>
          )}
        </Karte>
      )}
      {w && (
        <Karte titel="CO₂ verursacht">
          <Werteliste
            zeilen={[
              ["Strom aus dem Netz", kg(w.co2StromKg)],
              ["Brennstoffe", kg(w.co2BrennstoffKg)],
              [<b>Zusammen</b>, <b>{kg(w.co2StromKg + w.co2BrennstoffKg)}</b>],
            ]}
          />
        </Karte>
      )}
    </>
  );
}
