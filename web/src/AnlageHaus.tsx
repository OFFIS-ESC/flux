// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Das Gebäude selbst: Standort, Bauart und Größe. Steht in der Abfrage, auf der Übersicht und in Kurzform in den Ersten
// Schritten.

import { useEffect, useState } from "react";
import { AufbautenKarte, AusweisKarte } from "./AnlageHuelle";
import { Angaben } from "./AnlageTeile";
import type { AnlageStand } from "./anlageStand";
import { AUSWEIS, DACH, GEBAEUDE, wertText, type Anlage } from "./anlage/modell";
import { grad } from "./chartUtils";
import { StandortBlock } from "./StandortBlock";
import { Hinweisbox, Karte, Klappzeile, type Rueckmeldung } from "./ui/Bausteine";
import { Formular, ZahlFeld } from "./ui/Formular";

const INFO = (
  <p>
    Alles hier ist freiwillig. FLUX schätzt damit, wie viel Wärme das Haus und jeder Raum braucht, zu sehen auf der
    Seite Heizlast.
  </p>
);

// Sind Außenflächen erfasst, ergeben sich die Fensterflächen aus den Räumen.
const liste = (a: Anlage) =>
  GEBAEUDE.filter(
    (f) =>
      f.k !== "normaussen" &&
      !AUSWEIS.includes(f.k) &&
      !DACH.includes(f.k) &&
      !(f.k.startsWith("fenster_") && a.teile.some((t) => t.flaechen?.length)),
  );

const Felder = ({ s, a }: { s: AnlageStand; a: Anlage }) => (
  <Angaben liste={liste(a)} werte={a.gebaeude} onChange={(gebaeude) => s.setze((x) => ({ ...x, gebaeude }))} />
);

// Normaußentemperatur: Die Tabelle der Norm darf FLUX nicht mitliefern, deshalb der Weg zur Klimakarte.
export const KLIMAKARTE = "https://www.waermepumpe.de/werkzeuge/klimakarte/";

function NormKarte({ s, a }: { s: AnlageStand; a: Anlage }) {
  const wert = typeof a.gebaeude.normaussen === "number" ? a.gebaeude.normaussen : null;
  const setze = (v: number | "") =>
    s.setze((x) => {
      const { normaussen: _n, ...g } = x.gebaeude;
      return { ...x, gebaeude: v === "" ? g : { ...g, normaussen: v } };
    });

  return (
    <Karte
      titel="Normaußentemperatur"
      zusatz={wert != null ? grad(wert) : "fehlt noch"}
      info={
        <>
          <p>
            Für diese Temperatur wird eine Heizung ausgelegt. Sie steht in der DIN/TS 12831-1 für jede Postleitzahl und
            weicht von den Temperaturen der letzten Winter ab.
          </p>
          <p>
            Der Bundesverband Wärmepumpe zeigt sie auf seiner Klimakarte. FLUX darf die Werte von dort nicht automatisch
            übernehmen, deshalb trägst du deinen einmal ein. Er ändert sich danach nicht mehr.
          </p>
        </>
      }
    >
      {wert == null && (
        <Hinweisbox>
          Schlage deine Normaußentemperatur einmal nach und trage sie hier ein. Bis dahin rechnet die Heizlast mit
          angenommenen −12 °C.
        </Hinweisbox>
      )}
      <Formular>
        <ZahlFeld label="Normaußentemperatur" einheit="°C" min={-40} max={5} wert={wert ?? ""} onChange={setze} />
      </Formular>
      <p className="ui-neben ui-abstand">
        Nachschlagen:{" "}
        <a href={KLIMAKARTE} target="_blank" rel="noopener noreferrer">
          Klimakarte des Bundesverbands Wärmepumpe
        </a>
        , dort die Postleitzahl eingeben.
      </p>
    </Karte>
  );
}

// Für die Ersten Schritte genügt, was Wetter, Prognose und Vorlagen brauchen.
const KURZ = ["typ", "baujahr", "flaeche"];

// Kurzfassung für die Ersten Schritte.
export const HausKurz = ({ s, a, melde }: { s: AnlageStand; a: Anlage; melde: (m: Rueckmeldung) => void }) => (
  <>
    <StandortBlock melde={melde} />
    <Karte
      titel="Dein Haus"
      info={<p>Alles hier ist freiwillig. Räume, Dämmung und Grundriss kommen später unter „Gebäude & Anlagen“.</p>}
    >
      <Angaben
        liste={GEBAEUDE.filter((f) => KURZ.includes(f.k))}
        werte={a.gebaeude}
        onChange={(gebaeude) => s.setze((x) => ({ ...x, gebaeude }))}
      />
    </Karte>
  </>
);

// Alle Angaben zum Haus für „Gebäude & Anlagen“.
export const HausSchritt = ({ s, a, melde }: { s: AnlageStand; a: Anlage; melde: (m: Rueckmeldung) => void }) => (
  <>
    <StandortBlock melde={melde} />
    <Karte titel="Dein Haus" info={INFO}>
      <Felder s={s} a={a} />
    </Karte>
    <AusweisKarte s={s} a={a} />
    <NormKarte s={s} a={a} />
    <AufbautenKarte s={s} a={a} />
  </>
);

// Eingetragene Angaben zum Haus auf einen Blick.
export function HausUebersicht({ s, a, melde }: { s: AnlageStand; a: Anlage; melde: (m: Rueckmeldung) => void }) {
  const alle = liste(a);
  const da = alle.filter((f) => a.gebaeude[f.k] != null && a.gebaeude[f.k] !== "?");
  const kurz = da
    .slice(0, 4)
    .map((f) => (f.typ === "wahl" ? wertText(f, a.gebaeude[f.k]) : `${f.l} ${wertText(f, a.gebaeude[f.k])}`))
    .join(", ");

  return (
    <>
      <Karte titel="Gebäude" zusatz={`${da.length} von ${alle.length} Angaben`} info={INFO}>
        <Klappzeile name="Dein Haus" neben={kurz || "noch keine Angaben"}>
          <Felder s={s} a={a} />
        </Klappzeile>
      </Karte>
      <AusweisKarte s={s} a={a} />
      <StandortBlock melde={melde} />
      <NormKarte s={s} a={a} />
      <AufbautenKarte s={s} a={a} />
    </>
  );
}

// Für Seiten, die den Standort brauchen, ihn aber nicht selbst erfassen.
export function StandortFehlt({ wofuer }: { wofuer: string }) {
  const [fehlt, setFehlt] = useState(false);
  useEffect(() => {
    fetch("api/pvanlagen/standort")
      .then((r) => r.json())
      .then((j) => setFehlt(j.ok !== false && !j.standort))
      .catch(() => {});
  }, []);

  return fehlt ? (
    <Hinweisbox>
      Für {wofuer} fehlt der Standort. Trage ihn unter <a href="#/anlage">Gebäude & Anlagen</a> ein.
    </Hinweisbox>
  ) : null;
}
