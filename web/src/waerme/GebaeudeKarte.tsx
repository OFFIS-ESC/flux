// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Gebäudewerte der Liveansichten: Verlust, Bedarf, Sonne und gespeicherte Wärme. Sie hängen am Haus und gelten für
// jeden Wärmeerzeuger.

import type { ReactNode } from "react";
import { Karte, Werteliste } from "../ui/Bausteine";
import { mitNachkomma, watttext } from "../waermepumpe/SchemaGeraet";
import { type Werte } from "../waermepumpe/schemaLage";

const mitEinheit = (v: number | null | undefined, e: string, d = 1) => (v == null ? "–" : `${mitNachkomma(v, d)} ${e}`);

const zeile = (k: string, v: string, hinweis?: string): [string, ReactNode] => [
  k,
  <>
    {v}
    {hinweis && <span className="ui-neben"> {hinweis}</span>}
  </>,
];

// Liste mit den Werten des Gebäudes gerade jetzt.
export function GebaeudeKarte({ werte }: { werte: Werte | null }) {
  const tau = werte?.zeitkonstanteH ?? null;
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
            mitEinheit(werte?.raum, "°C"),
            werte?.raumAnzahl
              ? `${werte.raumAnzahl} ${werte.raumAus === "raeume" ? (werte.raumAnzahl === 1 ? "Raum" : "Räume") : werte.raumAnzahl === 1 ? "Sensor" : "Sensoren"}`
              : undefined,
          ),
          zeile(
            "Wärmeverlust jetzt",
            watttext(werte?.verlustW),
            werte?.verlustW != null && werte.innenErsatz != null
              ? `ohne Raumfühler, mit ${mitNachkomma(werte.innenErsatz, 0)} °C innen`
              : undefined,
          ),
          werte?.bedarfW != null &&
            zeile(
              "davon Heizung",
              watttext(werte.bedarfW),
              werte.heizgrenze != null ? `Heizgrenze ${mitNachkomma(werte.heizgrenze)} °C` : undefined,
            ),
          werte?.uaWperK != null &&
            zeile(
              "Wärmeverlust je Grad",
              `${mitNachkomma(werte.uaWperK, 0)} W/K`,
              werte.uaAus === "berechnet"
                ? "berechnet"
                : werte.uaBerechnet != null
                  ? `gemessen, berechnet ${mitNachkomma(werte.uaBerechnet, 0)}`
                  : "gemessen",
            ),
          zeile(
            "Sonne durch Fenster",
            watttext(werte?.solarW),
            werte?.solarWm2 == null
              ? undefined
              : werte.solarFenster
                ? `bei ${mitNachkomma(werte.solarWm2, 0)} W/m²`
                : "Fenster nicht eingetragen",
          ),
          zeile("Im Gebäude gespeichert", mitEinheit(werte?.speicherKwh, "kWh", 0)),
          zeile(
            "Zeitkonstante",
            mitEinheit(tau, "h", 0),
            werte?.tauQuelle === "gemessen" ? "gemessen" : werte?.tauQuelle ? "aus der Bauweise" : undefined,
          ),
        ]}
      />
    </Karte>
  );
}

// Wie die Werte entstehen, zum Aufklappen am Ende der Seite.
export function GebaeudeErklaerung({ werte }: { werte: Werte | null }) {
  const tau = werte?.zeitkonstanteH ?? null;
  return (
    <details className="ui-karte ui-klapp">
      <summary>So werden die Gebäudewerte geschätzt</summary>
      <div className="ui-stapel">
        <p>
          <b>Wärmeverlust.</b> Verlust je Grad mal dem Unterschied zwischen Raum- und Außentemperatur.{" "}
          {werte?.uaAus === "berechnet"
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
            `Bei ${mitNachkomma(tau, 0)} Stunden und 16 Grad Unterschied kühlt das Haus anfangs um etwa ${mitNachkomma(16 / tau, 1)} Grad je Stunde aus. `}
          {werte?.tauQuelle === "gemessen" ? (
            <>
              Ermittelt wird sie aus nächtlichen Pausen der Wärmepumpe ohne Sonne
              {werte?.abkuehlSegmente != null &&
                `, bisher ${werte.abkuehlSegmente} Pausen mit zusammen ${mitNachkomma(werte.abkuehlStunden, 0)} Stunden`}
              {werte?.abkuehlSpanne != null &&
                `. Die Einzelwerte liegen zwischen ${mitNachkomma(werte.abkuehlSpanne[0], 0)} und ${mitNachkomma(werte.abkuehlSpanne[1], 0)} Stunden (R² ${mitNachkomma(werte.abkuehlR2, 2)})`}
              .
            </>
          ) : (
            <>
              Bisher gibt es zu wenige auswertbare Pausen{werte?.abkuehlHinweis ? ` (${werte.abkuehlHinweis})` : ""}.{" "}
              {werte?.tauQuelle ? (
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
          {werte?.solarFenster ? (
            <>
              Sonneneinstrahlung aus den Wetterdaten, umgerechnet auf die eingetragenen Fenster deines Hauses mit
              Richtung, g-Wert und Verschattung, für den aktuellen Sonnenstand.
              {(werte.solarOhneRichtung ?? 0) > 0 &&
                ` ${werte.solarOhneRichtung} weitere zählen nicht mit, weil die Himmelsrichtung fehlt.`}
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
