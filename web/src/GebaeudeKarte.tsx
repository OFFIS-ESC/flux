// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Gebäudewerte der Liveansichten: Verlust, Bedarf, Sonne und gespeicherte Wärme. Sie hängen am Haus und gelten für
// jeden Wärmeerzeuger.

import type { ReactNode } from "react";
import { Karte, Werteliste } from "./ui/Bausteine";
import { f, wt, type Werte } from "./WpSchema";

const nt = (v: number | null | undefined, e: string, d = 1) => (v == null ? "–" : `${f(v, d)} ${e}`);

const zeile = (k: string, v: string, hinweis?: string): [string, ReactNode] => [
  k,
  <>
    {v}
    {hinweis && <span className="ui-neben"> {hinweis}</span>}
  </>,
];

// Liste mit den Werten des Gebäudes gerade jetzt.
export function GebaeudeKarte({ w }: { w: Werte | null }) {
  const tau = w?.zeitkonstanteH ?? null;
  return (
    <Karte
      titel="Gebäude"
      info={
        <p>
          Grundlage sind deine Angaben unter <a href="#/anlage">Gebäude & Anlagen</a> und die gemessene Heizwärme, wie
          auf der Seite <a href="#/heizlast">Heizlast</a>. Wie die Werte entstehen, steht am Ende der Seite.
        </p>
      }
    >
      <Werteliste
        zeilen={[
          zeile(
            "Raumtemperatur",
            nt(w?.raum, "°C"),
            w?.raumAnzahl
              ? `${w.raumAnzahl} ${w.raumAus === "raeume" ? (w.raumAnzahl === 1 ? "Raum" : "Räume") : w.raumAnzahl === 1 ? "Sensor" : "Sensoren"}`
              : undefined,
          ),
          zeile(
            "Wärmeverlust jetzt",
            wt(w?.verlustW),
            w?.verlustW != null && w.innenErsatz != null
              ? `ohne Raumfühler, mit ${f(w.innenErsatz, 0)} °C innen`
              : undefined,
          ),
          w?.bedarfW != null &&
            zeile(
              "davon Heizung",
              wt(w.bedarfW),
              w.heizgrenze != null ? `Heizgrenze ${f(w.heizgrenze)} °C` : undefined,
            ),
          w?.uaWperK != null &&
            zeile(
              "Wärmeverlust je Grad",
              `${f(w.uaWperK, 0)} W/K`,
              w.uaAus === "berechnet"
                ? "berechnet"
                : w.uaBerechnet != null
                  ? `gemessen, berechnet ${f(w.uaBerechnet, 0)}`
                  : "gemessen",
            ),
          zeile(
            "Sonne durch Fenster",
            wt(w?.solarW),
            w?.solarWm2 == null
              ? undefined
              : w.solarFenster
                ? `bei ${f(w.solarWm2, 0)} W/m²`
                : "Fenster nicht eingetragen",
          ),
          zeile("Im Gebäude gespeichert", nt(w?.speicherKwh, "kWh", 0)),
          zeile(
            "Zeitkonstante",
            nt(tau, "h", 0),
            w?.tauQuelle === "gemessen" ? "gemessen" : w?.tauQuelle ? "aus der Bauweise" : undefined,
          ),
        ]}
      />
    </Karte>
  );
}

// Wie die Werte entstehen, zum Aufklappen am Ende der Seite.
export function GebaeudeErklaerung({ w }: { w: Werte | null }) {
  const tau = w?.zeitkonstanteH ?? null;
  return (
    <details className="ui-karte ui-klapp">
      <summary>So werden die Gebäudewerte geschätzt</summary>
      <div className="ui-stapel">
        <p>
          <b>Wärmeverlust.</b> Verlust je Grad mal dem Unterschied zwischen Raum- und Außentemperatur.{" "}
          {w?.uaAus === "berechnet"
            ? "Der Verlust je Grad kommt aus der Gebäudehülle, weil noch gemessene Heizwärme fehlt."
            : "Der Verlust je Grad kommt aus der Heizwärme kalter Tage: So viel mehr Wärme braucht das Haus, wenn es draußen ein Grad kälter wird."}{" "}
          Die Seite <a href="#/heizlast">Heizlast</a> zeigt denselben Wert und vergleicht ihn mit der Rechnung aus
          Wänden, Fenstern und Dach.
        </p>
        <p>
          <b>Heizung.</b> Einen Teil des Verlusts decken Menschen, Geräte und Sonne. Geheizt werden muss erst unterhalb
          der Heizgrenze: Verlust je Grad mal Abstand zur Heizgrenze. Das ist ein Tagesmittel, im Augenblick kann die
          Heizung mehr oder weniger liefern.
        </p>
        <p>
          <b>Zeitkonstante.</b> Sie beschreibt, wie schnell das Haus ohne Heizung auskühlt. Nach einer Zeitkonstante ist
          der Temperaturunterschied zur Außenluft auf 37 % gefallen, nach drei auf rund 5 %.{" "}
          {tau != null &&
            `Bei ${f(tau, 0)} Stunden und 16 Grad Unterschied kühlt das Haus anfangs um etwa ${f(16 / tau, 1)} Grad je Stunde aus. `}
          {w?.tauQuelle === "gemessen" ? (
            <>
              Ermittelt wird sie aus nächtlichen Pausen der Wärmepumpe ohne Sonne
              {w?.abkuehlSegmente != null &&
                `, bisher ${w.abkuehlSegmente} Pausen mit zusammen ${f(w.abkuehlStunden, 0)} Stunden`}
              {w?.abkuehlSpanne != null &&
                `. Die Einzelwerte liegen zwischen ${f(w.abkuehlSpanne[0], 0)} und ${f(w.abkuehlSpanne[1], 0)} Stunden (R² ${f(w.abkuehlR2, 2)})`}
              .
            </>
          ) : (
            <>
              Bisher gibt es zu wenige auswertbare Pausen{w?.abkuehlHinweis ? ` (${w.abkuehlHinweis})` : ""}.{" "}
              {w?.tauQuelle ? (
                "Deshalb rechnet FLUX mit der üblichen Speicherfähigkeit für Bauweise und beheizte Fläche deines Hauses."
              ) : (
                <>
                  Trage Bauweise und Fläche unter <a href="#/anlage">Gebäude & Anlagen</a> ein, dann rechnet FLUX mit
                  üblichen Werten.
                </>
              )}
            </>
          )}
        </p>
        <p>
          <b>Im Gebäude gespeichert.</b> Wärmeverlust je Grad mal Zeitkonstante ergibt, wie viel Wärme Wände, Estrich
          und Einrichtung je Grad aufnehmen. Mal dem Unterschied zwischen innen und außen ist das die gespeicherte
          Wärme.
        </p>
        <p>
          <b>Sonne durch Fenster.</b>{" "}
          {w?.solarFenster ? (
            <>
              Sonneneinstrahlung aus den Wetterdaten, umgerechnet auf die eingetragenen Fenster deines Hauses mit
              Richtung, g-Wert und Verschattung, für den aktuellen Sonnenstand.
              {(w.solarOhneRichtung ?? 0) > 0 &&
                ` ${w.solarOhneRichtung} weitere zählen nicht mit, weil die Himmelsrichtung fehlt.`}
            </>
          ) : (
            <>
              Dafür fehlen die Fenster mit Himmelsrichtung. Trage sie unter <a href="#/anlage">Gebäude & Anlagen</a> bei
              den Räumen ein.
            </>
          )}{" "}
          Die Solarthermie ist darin nicht enthalten.
        </p>
      </div>
    </details>
  );
}
