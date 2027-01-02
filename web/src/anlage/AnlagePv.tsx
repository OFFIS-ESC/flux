// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Technische Daten der PV-Anlagen: Modulstränge mit Größe, Ausrichtung und Neigung. Daraus entsteht die
// Ertragsprognose.

import { zahlText } from "../ui/chartUtils";
import type { AnlageStand } from "./anlageStand";
import type { Setze } from "./AnlageTeile";
import {
  neuesTeil,
  neueId,
  setzeStraenge,
  strangKwp,
  type Strang,
  type Teil,
} from "../../../server/src/gemeinsam/anlage/modell";
import { Karte } from "../ui/Bausteine";
import { Formular, ZahlFeld } from "../ui/Formular";
import { sende } from "../rahmen/server";

const richtung = (az: number) =>
  ["Nord", "Nordost", "Ost", "Südost", "Süd", "Südwest", "West", "Nordwest", "Nord"][
    Math.max(0, Math.min(8, Math.round((az + 180) / 45)))
  ];

// Modulfelder einer PV-Anlage: Module, Ausrichtung und Neigung.
export function PvStraenge({ teil, setze }: { teil: Teil; setze: Setze }) {
  const straenge = teil.straenge ?? [];
  const neu = (f: (l: Strang[]) => Strang[]) =>
    setze((a) => ({ ...a, teile: a.teile.map((x) => (x.id === teil.id ? setzeStraenge(x, f(x.straenge ?? [])) : x)) }));
  const passeAn = (id: string, p: Partial<Strang>) => neu((x) => x.map((s) => (s.id === id ? { ...s, ...p } : s)));
  return (
    <>
      <h4 className="ui-zwischentitel">
        Modulstränge{straenge.length > 0 && `, zusammen ${zahlText(strangKwp(straenge), 2)} kWp`}
      </h4>
      {!straenge.length && (
        <p className="ui-neben">
          Ohne Modulstränge gibt es für diese Anlage keine Ertragsprognose. Ein Strang steht für Module mit gleicher
          Ausrichtung und Neigung.
        </p>
      )}
      {straenge.map((strang) => (
        <div key={strang.id} className="an-heizflaeche">
          <div className="ui-wahlzeile">
            <div>
              <b>Strang {strang.nr}</b>
              <div className="ui-neben">
                {zahlText(strangKwp([strang]), 2)} kWp, {richtung(strang.azimuth)}, {strang.tilt}° geneigt
              </div>
            </div>
            <button
              type="button"
              className="ui-btn"
              aria-label={`Strang ${strang.nr} entfernen`}
              onClick={() => {
                if (window.confirm(`Strang ${strang.nr} entfernen?`)) neu((x) => x.filter((y) => y.id !== strang.id));
              }}
            >
              Entfernen
            </button>
          </div>
          <Formular>
            <ZahlFeld
              label="Module"
              min={0}
              wert={strang.moduleCount}
              onChange={(v) => {
                if (v !== "") passeAn(strang.id, { moduleCount: v });
              }}
            />
            <ZahlFeld
              label="Leistung je Modul"
              einheit="Wp"
              min={0}
              wert={strang.moduleWp}
              onChange={(v) => {
                if (v !== "") passeAn(strang.id, { moduleWp: v });
              }}
            />
            <ZahlFeld
              label="Ausrichtung"
              einheit="°"
              min={-180}
              max={180}
              wert={strang.azimuth}
              hinweis="0 Süd, −90 Ost, 90 West"
              onChange={(v) => {
                if (v !== "") passeAn(strang.id, { azimuth: v });
              }}
            />
            <ZahlFeld
              label="Neigung"
              einheit="°"
              min={0}
              max={90}
              wert={strang.tilt}
              hinweis="0 flach, 90 senkrecht"
              onChange={(v) => {
                if (v !== "") passeAn(strang.id, { tilt: v });
              }}
            />
          </Formular>
        </div>
      ))}
      <button
        type="button"
        className="ui-btn ui-abstand"
        onClick={() =>
          neu((bisherige) => [
            ...bisherige,
            {
              id: neueId("strang"),
              nr: bisherige.reduce((n, s) => Math.max(n, s.nr), 0) + 1,
              moduleCount: 10,
              moduleWp: 400,
              azimuth: 0,
              tilt: 30,
            },
          ])
        }
      >
        Strang hinzufügen
      </button>
    </>
  );
}

// Anlagen aus der früheren Seite „PV-Anlagendaten“, die im Modell noch fehlen.
export function PvOhneEintrag({ stand, onNeu }: { stand: AnlageStand; onNeu?: (id: string) => void }) {
  if (!stand.pvOhne.length) return null;
  const weg = async (id: string, name: string) => {
    if (!window.confirm(`„${name}“ aus der Ertragsprognose löschen?`)) return;
    const l = await fetch("api/pvanlagen")
      .then((r) => r.json())
      .catch(() => null);
    if (Array.isArray(l)) await sende("api/pvanlagen", { anlagen: l.filter((x) => x.id !== id) });
    stand.lade();
  };

  return (
    <Karte
      titel="PV-Anlagen nur in der Prognose"
      info={<p>Diese Anlagen haben Modulstränge für die Ertragsprognose, stehen aber noch nicht in deiner Anlage.</p>}
    >
      {stand.pvOhne.map((pvOhne) => (
        <div key={pvOhne.id} className="ui-wahlzeile">
          <div>
            <b>{pvOhne.name}</b>
            <div className="ui-neben">{zahlText(pvOhne.kwp, 2)} kWp</div>
          </div>
          <div className="ui-reihe">
            <button
              type="button"
              className="ui-btn haupt"
              onClick={() => {
                let id = "";
                stand.setze((a) => {
                  const n = setzeStraenge(
                    neuesTeil(a, "pv", pvOhne.name, {}, { quellen: pvOhne.quellen }),
                    pvOhne.straenge,
                  );
                  id = n.id;
                  return { ...a, teile: [...a.teile, n] };
                });

                onNeu?.(id);
              }}
            >
              Eintragen
            </button>
            <button type="button" className="ui-btn" onClick={() => void weg(pvOhne.id, pvOhne.name)}>
              Löschen
            </button>
          </div>
        </div>
      ))}
    </Karte>
  );
}
