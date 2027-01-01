// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Technische Daten der PV-Anlagen: Modulstränge mit Größe, Ausrichtung und Neigung. Daraus entsteht die
// Ertragsprognose.

import { nf } from "./chartUtils";
import type { AnlageStand } from "./anlageStand";
import type { Setze } from "./AnlageTeile";
import { neuesTeil, neueId, setzeStraenge, strangKwp, type Strang, type Teil } from "./anlage/modell";
import { Karte } from "./ui/Bausteine";
import { Formular, ZahlFeld } from "./ui/Formular";
import { sende } from "./wpSteuerung";

const richtung = (az: number) =>
  ["Nord", "Nordost", "Ost", "Südost", "Süd", "Südwest", "West", "Nordwest", "Nord"][
    Math.max(0, Math.min(8, Math.round((az + 180) / 45)))
  ];

// Modulfelder einer PV-Anlage: Module, Ausrichtung und Neigung.
export function PvStraenge({ t, setze }: { t: Teil; setze: Setze }) {
  const l = t.straenge ?? [];
  const neu = (f: (l: Strang[]) => Strang[]) =>
    setze((a) => ({ ...a, teile: a.teile.map((x) => (x.id === t.id ? setzeStraenge(x, f(x.straenge ?? [])) : x)) }));
  const um = (id: string, p: Partial<Strang>) => neu((x) => x.map((s) => (s.id === id ? { ...s, ...p } : s)));
  return (
    <>
      <h4 className="ui-zwischentitel">Modulstränge{l.length > 0 && `, zusammen ${nf(strangKwp(l), 2)} kWp`}</h4>
      {!l.length && (
        <p className="ui-neben">
          Ohne Modulstränge gibt es für diese Anlage keine Ertragsprognose. Ein Strang steht für Module mit gleicher
          Ausrichtung und Neigung.
        </p>
      )}
      {l.map((s) => (
        <div key={s.id} className="an-heizflaeche">
          <div className="ui-wahlzeile">
            <div>
              <b>Strang {s.nr}</b>
              <div className="ui-neben">
                {nf(strangKwp([s]), 2)} kWp, {richtung(s.azimuth)}, {s.tilt}° geneigt
              </div>
            </div>
            <button
              type="button"
              className="ui-btn"
              aria-label={`Strang ${s.nr} entfernen`}
              onClick={() => {
                if (window.confirm(`Strang ${s.nr} entfernen?`)) neu((x) => x.filter((y) => y.id !== s.id));
              }}
            >
              Entfernen
            </button>
          </div>
          <Formular>
            <ZahlFeld
              label="Module"
              min={0}
              wert={s.moduleCount}
              onChange={(v) => {
                if (v !== "") um(s.id, { moduleCount: v });
              }}
            />
            <ZahlFeld
              label="Leistung je Modul"
              einheit="Wp"
              min={0}
              wert={s.moduleWp}
              onChange={(v) => {
                if (v !== "") um(s.id, { moduleWp: v });
              }}
            />
            <ZahlFeld
              label="Ausrichtung"
              einheit="°"
              min={-180}
              max={180}
              wert={s.azimuth}
              hinweis="0 Süd, −90 Ost, 90 West"
              onChange={(v) => {
                if (v !== "") um(s.id, { azimuth: v });
              }}
            />
            <ZahlFeld
              label="Neigung"
              einheit="°"
              min={0}
              max={90}
              wert={s.tilt}
              hinweis="0 flach, 90 senkrecht"
              onChange={(v) => {
                if (v !== "") um(s.id, { tilt: v });
              }}
            />
          </Formular>
        </div>
      ))}
      <button
        type="button"
        className="ui-btn ui-abstand"
        onClick={() =>
          neu((x) => [
            ...x,
            {
              id: neueId("strang"),
              nr: x.reduce((n, s) => Math.max(n, s.nr), 0) + 1,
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
export function PvOhneEintrag({ s, onNeu }: { s: AnlageStand; onNeu?: (id: string) => void }) {
  if (!s.pvOhne.length) return null;
  const weg = async (id: string, name: string) => {
    if (!window.confirm(`„${name}“ aus der Ertragsprognose löschen?`)) return;
    const l = await fetch("api/pvanlagen")
      .then((r) => r.json())
      .catch(() => null);
    if (Array.isArray(l)) await sende("api/pvanlagen", { anlagen: l.filter((x) => x.id !== id) });
    s.lade();
  };

  return (
    <Karte
      titel="PV-Anlagen nur in der Prognose"
      info={<p>Diese Anlagen haben Modulstränge für die Ertragsprognose, stehen aber noch nicht in deiner Anlage.</p>}
    >
      {s.pvOhne.map((p) => (
        <div key={p.id} className="ui-wahlzeile">
          <div>
            <b>{p.name}</b>
            <div className="ui-neben">{nf(p.kwp, 2)} kWp</div>
          </div>
          <div className="ui-reihe">
            <button
              type="button"
              className="ui-btn haupt"
              onClick={() => {
                let id = "";
                s.setze((a) => {
                  const n = setzeStraenge(neuesTeil(a, "pv", p.name, {}, { quellen: p.quellen }), p.straenge);
                  id = n.id;
                  return { ...a, teile: [...a.teile, n] };
                });

                onNeu?.(id);
              }}
            >
              Eintragen
            </button>
            <button type="button" className="ui-btn" onClick={() => void weg(p.id, p.name)}>
              Löschen
            </button>
          </div>
        </div>
      ))}
    </Karte>
  );
}
