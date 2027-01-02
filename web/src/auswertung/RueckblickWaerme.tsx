// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Rückblick mit Brennstoffen: Woher kam die Wärme, und was hat Energie insgesamt gekostet? Die Herkunft der
// Wärme erscheint bei mehreren Erzeugern, die Gesamtkosten nur mit Brennstoffzähler. Sonst stünden dort die
// Stromkosten.

import { useEffect, useState } from "react";
import { zahlText } from "../ui/chartUtils";
import { Karte, Werteliste } from "../ui/Bausteine";
import { eur, farbe, useBilanz } from "../waerme/WaermebilanzPage";
import { dfarbe } from "../ui/design";

const kwh = (v: number) => (v >= 10000 ? `${zahlText(v / 1000, 1)} MWh` : `${zahlText(v, 0)} kWh`);
const gewicht = (v: number) => (v >= 1000 ? `${zahlText(v / 1000, 1)} t` : `${zahlText(v, 0)} kg`);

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
  const [sichtbar, setSichtbar] = useState(false);
  const [geladen, setGeladen] = useState<{ key: string; k: Kosten } | null>(null);
  const key = `${von}|${bis}`;
  const { d: bilanz } = useBilanz(von, bis, "monat");
  useEffect(() => {
    fetch("api/brennstoff")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setSichtbar(!!j?.zaehler?.length))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!sichtbar) return;
    let abgebrochen = false;
    fetch(`api/waerme/energiekosten?von=${von}&bis=${bis}`)
      .then((r) => r.json())
      .then((j) => {
        if (!abgebrochen && j.ok) setGeladen({ key, k: j });
      })
      .catch(() => {});

    return () => {
      abgebrochen = true;
    };
  }, [sichtbar, key]); // eslint-disable-line react-hooks/exhaustive-deps

  const zeilen = (bilanz?.zeilen ?? []).filter((x) => (x.waerme ?? 0) > 0).sort((a, b) => b.waerme! - a.waerme!);
  const summe = zeilen.reduce((n, x) => n + x.waerme!, 0);
  const groesster = Math.max(1, ...zeilen.map((x) => x.waerme!));
  const kosten = geladen?.key === key ? geladen.k : null;
  return (
    <>
      {(sichtbar || zeilen.length > 1) && (
        <Karte
          titel="Woher kam die Wärme"
          info={
            <p>
              Gelieferte Wärme je Erzeuger. Einzelheiten und Preise stehen in der{" "}
              <a href="#/waermebilanz">Wärmebilanz</a>.
            </p>
          }
        >
          {!bilanz ? (
            <div className="ui-leer">Wird berechnet …</div>
          ) : !zeilen.length ? (
            <div className="ui-leer">Für diesen Zeitraum liegen keine Werte vor.</div>
          ) : (
            zeilen.map((zeile) => (
              <div key={zeile.id} className="rb-bereich">
                <div className="rb-bereich-kopf">
                  <span>{zeile.label}</span>
                  <b>
                    {kwh(zeile.waerme!)}, {zahlText((zeile.waerme! / summe) * 100, 0)} %
                  </b>
                </div>
                <div
                  className="rb-balken"
                  role="img"
                  aria-label={`${zahlText((zeile.waerme! / summe) * 100, 0)} Prozent der Wärme`}
                >
                  <div style={{ width: `${(zeile.waerme! / groesster) * 100}%`, background: dfarbe(farbe(zeile)) }} />
                </div>
                <div className="ui-neben">
                  {[
                    zeile.preisCt != null && `${zahlText(zeile.preisCt, 1)} ct je kWh Wärme`,
                    zeile.geschaetzt && "geschätzt",
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </div>
              </div>
            ))
          )}
        </Karte>
      )}
      {sichtbar && (
        <Karte
          titel="Energiekosten gesamt"
          info={
            <p>
              Strom mit Grundpreis, abzüglich der Einspeisevergütung, dazu Brennstoffe. Der Strom der Wärmepumpe steckt
              in den Stromkosten.
            </p>
          }
        >
          {!kosten ? (
            <div className="ui-leer">Wird berechnet …</div>
          ) : (
            <>
              <Werteliste
                zeilen={[
                  ["Strom aus dem Netz", eur(kosten.strom)],
                  kosten.verguetung > 0 && ["Einspeisevergütung", `− ${eur(kosten.verguetung)}`],
                  ["Brennstoffe", eur(kosten.brennstoff)],
                  kosten.grund > 0 && ["Grundpreis Gas und Fernwärme", eur(kosten.grund)],
                  kosten.bonus > 0 && ["Bonus, anteilig", `− ${eur(kosten.bonus)}`],
                  kosten.wartung > 0 && ["Wartung, anteilig", eur(kosten.wartung)],
                  [
                    <b>Zusammen</b>,
                    <b>
                      {eur(
                        kosten.strom -
                          kosten.verguetung +
                          kosten.brennstoff +
                          kosten.grund +
                          kosten.wartung -
                          kosten.bonus,
                      )}
                    </b>,
                  ],
                ]}
              />
              {kosten.preisFehlt && (
                <p className="ui-neben">Für einen Brennstoff fehlt der Preis, die Summe ist deshalb zu niedrig.</p>
              )}
            </>
          )}
        </Karte>
      )}
      {kosten && (
        <Karte titel="CO₂ verursacht">
          <Werteliste
            zeilen={[
              ["Strom aus dem Netz", gewicht(kosten.co2StromKg)],
              ["Brennstoffe", gewicht(kosten.co2BrennstoffKg)],
              [<b>Zusammen</b>, <b>{gewicht(kosten.co2StromKg + kosten.co2BrennstoffKg)}</b>],
            ]}
          />
        </Karte>
      )}
    </>
  );
}
