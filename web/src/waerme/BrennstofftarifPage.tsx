// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Preise für Brennstoffe: Verträge für Gas und Fernwärme, Lieferungen für alles, was im Keller lagert.

import { ZaehlerKarten } from "../strom/ZaehlerKarten";
import { useCallback, useEffect, useState } from "react";
import { zahlText } from "../ui/chartUtils";
import { datum, giltAm } from "../ui/KostenZeitraum";
import { useTarif, type Block } from "../strom/tarifBearbeiten";
import { Hinweisbox, Karte, Kennzahl, Kennzahlen, Meldung, Seite, Symbol, type Rueckmeldung } from "../ui/Bausteine";
import { DatumFeld, Formular, TextFeld, ZahlFeld } from "../ui/Formular";
import { isoLokal } from "../ui/zeitraum";
import { sende } from "../rahmen/server";

export interface BrennstoffStand {
  arten: Record<string, { label: string; einheit: string; vertrag: boolean }>;
  zaehler: Array<{
    id: string;
    label: string;
    art: string;
    einheit: string;
    messung: string;
    geschaetzt: boolean;
    stand: { stand: number; ts: number } | null;
    ablesungen: Array<{ tag: string; stand: number; laufend: number }>;
    kwhJe: number;
  }>;
  lieferungen: Array<{ id: number; art: string; tag: string; menge: number; betrag: number }>;
  vorrat: Array<{
    art: string;
    label: string;
    einheit: string;
    menge: number;
    geschaetzt: boolean;
    jeTag: number | null;
    reichweiteTage: number | null;
    euroJe: number | null;
    verlauf: Array<{ tag: string; menge: number; geliefert: number }>;
  }>;
}

const eur = (n: number, nk = 2) => `${zahlText(n, nk)} €`;

export function BrennstofftarifPage() {
  const [tarifdaten, setTarifdaten] = useState<BrennstoffStand | null>(null);
  const [fehler, setFehler] = useState(false);
  const lade = useCallback(
    () =>
      fetch("api/brennstoff")
        .then((r) => {
          if (!r.ok) throw new Error();
          return r.json();
        })
        .then((j) => {
          setTarifdaten(j);
          setFehler(false);
        })
        .catch(() => setFehler(true)),
    [],
  );

  useEffect(() => {
    void lade();
  }, [lade]);

  if (!tarifdaten) {
    return (
      <Seite titel="Brennstofftarif & Zähler">
        {fehler ? (
          <Hinweisbox art="fehler">
            Die Daten konnten nicht geladen werden.{" "}
            <button type="button" className="ui-btn" onClick={() => void lade()}>
              Erneut versuchen
            </button>
          </Hinweisbox>
        ) : (
          <Karte>
            <div className="ui-leer">Wird geladen …</div>
          </Karte>
        )}
      </Seite>
    );
  }

  if (!tarifdaten.zaehler.length) {
    return (
      <Seite titel="Brennstofftarif & Zähler">
        <Karte>
          <div className="ui-leer">
            Es ist kein Brennstoffzähler eingerichtet. Lege unter <a href="#/quellen">Quellen</a> eine mit dieser Rolle
            an.
          </div>
        </Karte>
      </Seite>
    );
  }

  const bloecke = (["gas", "fernwaerme"] as const).filter((a) => tarifdaten.zaehler.some((z) => z.art === a));
  return <Inhalt key={bloecke.join()} stand={tarifdaten} lade={() => void lade()} bloecke={bloecke} />;
}

function Inhalt({ stand, lade, bloecke }: { stand: BrennstoffStand; lade: () => void; bloecke: readonly Block[] }) {
  const tarif = useTarif("Brennstofftarif & Zähler", bloecke);
  const [meldung, setMeldung] = useState<Rueckmeldung | null>(null);
  const schliesseMeldung = useCallback(() => setMeldung(null), []);
  if (!tarif.bereit) return tarif.laden;
  const { zeiten, heute, zeitraum, zahl, akt, setze } = tarif;
  const jetzt = (b: Block) => giltAm(zeiten[b], heute)!.werte;
  const gas = bloecke.includes("gas") ? jetzt("gas") : null;
  const fernwaerme = bloecke.includes("fernwaerme") ? jetzt("fernwaerme") : null;
  // dann braucht es keinen Brennwert
  const inKwh = stand.zaehler.filter((z) => z.art === "gas").every((z) => z.einheit === "kWh");
  const hand = stand.zaehler.filter((z) => z.messung === "hand");
  const lager = [...new Set(stand.zaehler.filter((z) => !stand.arten[z.art].vertrag).map((z) => z.art))];
  const anbieter = (b: Block) => (
    <TextFeld
      label="Anbieter"
      wert={akt(b).werte.anbieterName ?? ""}
      platzhalter="Stadtwerke"
      onChange={(anbieterName) => setze(b, { anbieterName })}
    />
  );

  const boni = (b: Block) => (
    <>
      {zahl(b, "sofortbonus", "Sofortbonus", "€")}
      {zahl(b, "neukundenbonus", "Neukundenbonus", "€")}
    </>
  );

  const boniText = (
    <p className="ui-neben ui-abstand">
      Boni verteilt FLUX auf die ersten 365 Tage ab „Gültig ab“. Lege dafür einen Zeitraum an, der mit der Lieferung
      beginnt. Folgt im selben Vertrag ein neuer Zeitraum, trage sie dort nur ein, solange dieses erste Jahr noch läuft.
    </p>
  );

  const schicke = async (pfad: string, body: object, ok: string) => {
    const r = await sende(pfad, body);
    setMeldung(r.ok ? { ok: true, text: ok } : { ok: false, text: r.error ?? "Das hat nicht funktioniert." });
    if (r.ok) lade();
    return !!r.ok;
  };

  return (
    <Seite
      titel="Brennstofftarif & Zähler"
      info={
        <>
          <p>
            Mit diesen Preisen berechnet FLUX die Kosten auf der Seite <a href="#/waermebilanz">Wärmebilanz</a>. Der
            CO₂-Preis ist in Brennstoffpreisen schon enthalten.
          </p>
          <p>
            Verträge gelten je Zeitraum. Trägst du Brennwert oder Preis erst mit der Jahresrechnung nach, stimmen auch
            die zurückliegenden Monate.
          </p>
          <p>Lieferungen verbraucht FLUX zum Durchschnittspreis des Vorrats, weil sich alte und neue Ware mischen.</p>
        </>
      }
    >
      <Kennzahlen>
        {gas && (
          <Kennzahl
            label="Gaspreis jetzt"
            wert={gas.arbeitspreisCt ? zahlText(gas.arbeitspreisCt, 2) : "fehlt"}
            einheit={gas.arbeitspreisCt ? "ct/kWh" : undefined}
            neben={inKwh ? undefined : `1 m³ sind ${zahlText((gas.brennwert ?? 0) * (gas.zustandszahl ?? 0), 2)} kWh`}
          />
        )}
        {fernwaerme && (
          <Kennzahl
            label="Fernwärmepreis jetzt"
            wert={fernwaerme.arbeitspreisCt ? zahlText(fernwaerme.arbeitspreisCt, 2) : "fehlt"}
            einheit={fernwaerme.arbeitspreisCt ? "ct/kWh" : undefined}
          />
        )}
        {stand.vorrat.map((vorrat) => (
          <Kennzahl
            key={vorrat.art}
            label={`Vorrat ${vorrat.label}`}
            wert={zahlText(vorrat.menge, 0)}
            einheit={vorrat.einheit}
            neben={
              [vorrat.geschaetzt && "geschätzt", vorrat.euroJe != null && `${eur(vorrat.euroJe)} je ${vorrat.einheit}`]
                .filter(Boolean)
                .join(", ") || undefined
            }
          />
        ))}
      </Kennzahlen>
      {gas && <ZaehlerKarten arten={["gas"]} />}
      {fernwaerme && <ZaehlerKarten arten={["waerme"]} />}
      {gas && (
        <Karte titel="Gasvertrag">
          {zeitraum("gas")}
          <Formular>
            {anbieter("gas")}
            {zahl("gas", "arbeitspreisCt", "Arbeitspreis", "ct/kWh", { hinweis: "mit allen Steuern" })}
            {zahl("gas", "grundpreisMonat", "Grundpreis", "€ im Monat")}
            {!inKwh && (
              <>
                {zahl("gas", "brennwert", "Brennwert", "kWh/m³", { hinweis: "steht auf der Gasrechnung, oft um 11" })}
                {zahl("gas", "zustandszahl", "Zustandszahl", "", { hinweis: "steht auf der Gasrechnung, oft um 0,95" })}
              </>
            )}
            {boni("gas")}
          </Formular>
          {boniText}
        </Karte>
      )}
      {fernwaerme && (
        <Karte titel="Fernwärmevertrag">
          {zeitraum("fernwaerme")}
          <Formular>
            {anbieter("fernwaerme")}
            {zahl("fernwaerme", "arbeitspreisCt", "Arbeitspreis", "ct/kWh", {
              hinweis: "mit Emissionspreis und Steuern",
            })}
            {zahl("fernwaerme", "grundpreisMonat", "Mess- und Grundpreis", "€ im Monat")}
            {zahl("fernwaerme", "leistungspreisJahr", "Leistungspreis", "€ je kW und Jahr")}
            {zahl("fernwaerme", "anschlussKw", "Anschlussleistung", "kW")}
            {boni("fernwaerme")}
          </Formular>
          {boniText}
        </Karte>
      )}
      {lager.map((art) => (
        <Lieferungen key={art} art={art} stand={stand} schicke={schicke} />
      ))}
      {hand.map((z) => (
        <Ablesungen key={z.id} zaehler={z} zaehlt={stand.arten[z.art].vertrag} schicke={schicke} />
      ))}
      {tarif.leiste}
      <Meldung meldung={meldung} onZu={schliesseMeldung} />
    </Seite>
  );
}

type Schicke = (pfad: string, body: object, ok: string) => Promise<boolean>;

function Lieferungen({ art, stand, schicke }: { art: string; stand: BrennstoffStand; schicke: Schicke }) {
  const artangaben = stand.arten[art];
  const lieferungen = stand.lieferungen.filter((x) => x.art === art).reverse();
  const [tag, setTag] = useState(isoLokal());
  const [menge, setMenge] = useState<number | "">("");
  const [betrag, setBetrag] = useState<number | "">("");
  return (
    <Karte
      titel={`Lieferungen ${artangaben.label}`}
      info={
        <p>
          Trage zu Beginn den vorhandenen Bestand wie eine Lieferung ein, mit dem Preis, den du dafür bezahlt hast. Ohne
          Lieferung kennt FLUX weder Preis noch Vorrat.
        </p>
      }
    >
      <Formular>
        <DatumFeld label="Datum" wert={tag} onChange={setTag} />
        <ZahlFeld label="Menge" einheit={artangaben.einheit} min={0} wert={menge} onChange={setMenge} />
        <ZahlFeld label="Rechnungsbetrag" einheit="€" min={0} wert={betrag} onChange={setBetrag} />
      </Formular>
      <div className="ui-reihe" style={{ marginTop: 10 }}>
        <button
          type="button"
          className="ui-btn haupt"
          disabled={!tag || !menge || betrag === ""}
          onClick={async () => {
            if (await schicke("api/brennstoff/lieferung", { art, tag, menge, betrag }, "Lieferung eingetragen.")) {
              setMenge("");
              setBetrag("");
            }
          }}
        >
          Lieferung eintragen
        </button>
      </div>
      {lieferungen.length > 0 && (
        <div className="ui-tabrahmen" style={{ marginTop: 12 }}>
          <table className="ui-tab">
            <thead>
              <tr>
                <th scope="col">Datum</th>
                <th scope="col">Menge</th>
                <th scope="col">Betrag</th>
                <th scope="col">Preis</th>
                <th scope="col" style={{ position: "relative" }}>
                  <span className="ui-versteckt">Löschen</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {lieferungen.map((lieferung) => (
                <tr key={lieferung.id}>
                  <th scope="row">{datum(lieferung.tag)}</th>
                  <td>
                    {zahlText(lieferung.menge, 0)} {artangaben.einheit}
                  </td>
                  <td>{eur(lieferung.betrag)}</td>
                  <td>
                    {zahlText(lieferung.betrag / lieferung.menge, 3)} € je {artangaben.einheit}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="ui-btn gefahr nur-symbol"
                      aria-label={`Lieferung vom ${datum(lieferung.tag)} löschen`}
                      onClick={() => {
                        if (window.confirm(`Lieferung vom ${datum(lieferung.tag)} löschen?`)) {
                          void schicke(
                            "api/brennstoff/lieferung/loeschen",
                            { id: lieferung.id },
                            "Lieferung gelöscht.",
                          );
                        }
                      }}
                    >
                      <Symbol name="schliessen" groesse={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Karte>
  );
}

function Ablesungen({
  zaehler,
  zaehlt,
  schicke,
}: {
  zaehler: BrennstoffStand["zaehler"][number];
  zaehlt: boolean;
  schicke: Schicke;
}) {
  const [tag, setTag] = useState(isoLokal());
  const [stand, setStand] = useState<number | "">("");
  const ablesungen = [...zaehler.ablesungen].reverse();
  return (
    <Karte
      titel={`Ablesungen ${zaehler.label}`}
      info={
        <p>
          Zwischen zwei Ablesungen verteilt FLUX den Verbrauch nach der Außentemperatur auf die Tage. Diese Werte sind
          geschätzt. Nach der letzten Ablesung erscheint noch kein Verbrauch.
          {!zaehlt && " Kommt am selben Tag eine Lieferung, gilt der Füllstand davor."}
        </p>
      }
    >
      <Formular>
        <DatumFeld label="Datum" wert={tag} onChange={setTag} />
        <ZahlFeld
          label={zaehlt ? "Zählerstand" : "Füllstand"}
          einheit={zaehler.einheit}
          min={0}
          wert={stand}
          onChange={setStand}
        />
      </Formular>
      <div className="ui-reihe" style={{ marginTop: 10 }}>
        <button
          type="button"
          className="ui-btn haupt"
          disabled={!tag || stand === ""}
          onClick={async () => {
            if (await schicke("api/brennstoff/ablesung", { source: zaehler.id, tag, stand }, "Ablesung eingetragen.")) {
              setStand("");
            }
          }}
        >
          Ablesung eintragen
        </button>
      </div>
      <p className="ui-neben" style={{ marginTop: 8 }}>
        Wurde der Zähler getauscht? Trage das zuerst oben beim Zähler ein, dann die Ablesung.
      </p>
      {ablesungen.length === 1 && (
        <p className="ui-neben" style={{ marginTop: 8 }}>
          Mit der nächsten Ablesung kann FLUX den Verbrauch berechnen.
        </p>
      )}
      {ablesungen.length > 0 && (
        <div className="ui-tabrahmen" style={{ marginTop: 12 }}>
          <table className="ui-tab">
            <thead>
              <tr>
                <th scope="col">Datum</th>
                <th scope="col">Stand</th>
                {zaehlt && <th scope="col">Verbrauch seit davor</th>}
                <th scope="col" style={{ position: "relative" }}>
                  <span className="ui-versteckt">Löschen</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {ablesungen.map((ablesung, i) => (
                <tr key={ablesung.tag}>
                  <th scope="row">{datum(ablesung.tag)}</th>
                  <td>
                    {zahlText(ablesung.stand, zaehlt ? 2 : 0)} {zaehler.einheit}
                  </td>
                  {zaehlt && (
                    <td>
                      {ablesungen[i + 1]
                        ? `${zahlText(ablesung.laufend - ablesungen[i + 1].laufend, 1)} ${zaehler.einheit}`
                        : "–"}
                    </td>
                  )}
                  <td>
                    <button
                      type="button"
                      className="ui-btn gefahr nur-symbol"
                      aria-label={`Ablesung vom ${datum(ablesung.tag)} löschen`}
                      onClick={() => {
                        if (window.confirm(`Ablesung vom ${datum(ablesung.tag)} löschen?`)) {
                          void schicke(
                            "api/brennstoff/ablesung/loeschen",
                            { source: zaehler.id, tag: ablesung.tag },
                            "Ablesung gelöscht.",
                          );
                        }
                      }}
                    >
                      <Symbol name="schliessen" groesse={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Karte>
  );
}
