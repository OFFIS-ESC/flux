// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Preise für Brennstoffe: Verträge für Gas und Fernwärme, Lieferungen für alles, was im Keller lagert.

import { ZaehlerKarten } from "./ZaehlerKarten";
import { useCallback, useEffect, useState } from "react";
import { nf } from "./chartUtils";
import { datum, giltAm } from "./KostenZeitraum";
import { useTarif, type Block } from "./tarifBearbeiten";
import { Hinweisbox, Karte, Kennzahl, Kennzahlen, Meldung, Seite, Symbol, type Rueckmeldung } from "./ui/Bausteine";
import { DatumFeld, Formular, TextFeld, ZahlFeld } from "./ui/Formular";
import { isoLokal } from "./ui/zeitraum";
import { sende } from "./wpSteuerung";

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

const eur = (n: number, nk = 2) => `${nf(n, nk)} €`;

export function BrennstofftarifPage() {
  const [d, setD] = useState<BrennstoffStand | null>(null);
  const [fehler, setFehler] = useState(false);
  const lade = useCallback(
    () =>
      fetch("api/brennstoff")
        .then((r) => {
          if (!r.ok) throw new Error();
          return r.json();
        })
        .then((j) => {
          setD(j);
          setFehler(false);
        })
        .catch(() => setFehler(true)),
    [],
  );

  useEffect(() => {
    void lade();
  }, [lade]);

  if (!d) {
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

  if (!d.zaehler.length) {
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

  const bloecke = (["gas", "fernwaerme"] as const).filter((a) => d.zaehler.some((z) => z.art === a));
  return <Inhalt key={bloecke.join()} d={d} lade={() => void lade()} bloecke={bloecke} />;
}

function Inhalt({ d, lade, bloecke }: { d: BrennstoffStand; lade: () => void; bloecke: readonly Block[] }) {
  const tarif = useTarif("Brennstofftarif & Zähler", bloecke);
  const [m, setM] = useState<Rueckmeldung | null>(null);
  const zu = useCallback(() => setM(null), []);
  if (!tarif.bereit) return tarif.laden;
  const { zeiten, heute, zeitraum, zahl, akt, setze } = tarif;
  const jetzt = (b: Block) => giltAm(zeiten[b], heute)!.werte;
  const gas = bloecke.includes("gas") ? jetzt("gas") : null;
  const fw = bloecke.includes("fernwaerme") ? jetzt("fernwaerme") : null;
  // dann braucht es keinen Brennwert
  const inKwh = d.zaehler.filter((z) => z.art === "gas").every((z) => z.einheit === "kWh");
  const hand = d.zaehler.filter((z) => z.messung === "hand");
  const lager = [...new Set(d.zaehler.filter((z) => !d.arten[z.art].vertrag).map((z) => z.art))];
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
    setM(r.ok ? { ok: true, text: ok } : { ok: false, text: r.error ?? "Das hat nicht funktioniert." });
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
            wert={gas.arbeitspreisCt ? nf(gas.arbeitspreisCt, 2) : "fehlt"}
            einheit={gas.arbeitspreisCt ? "ct/kWh" : undefined}
            neben={inKwh ? undefined : `1 m³ sind ${nf((gas.brennwert ?? 0) * (gas.zustandszahl ?? 0), 2)} kWh`}
          />
        )}
        {fw && (
          <Kennzahl
            label="Fernwärmepreis jetzt"
            wert={fw.arbeitspreisCt ? nf(fw.arbeitspreisCt, 2) : "fehlt"}
            einheit={fw.arbeitspreisCt ? "ct/kWh" : undefined}
          />
        )}
        {d.vorrat.map((v) => (
          <Kennzahl
            key={v.art}
            label={`Vorrat ${v.label}`}
            wert={nf(v.menge, 0)}
            einheit={v.einheit}
            neben={
              [v.geschaetzt && "geschätzt", v.euroJe != null && `${eur(v.euroJe)} je ${v.einheit}`]
                .filter(Boolean)
                .join(", ") || undefined
            }
          />
        ))}
      </Kennzahlen>
      {gas && <ZaehlerKarten arten={["gas"]} />}
      {fw && <ZaehlerKarten arten={["waerme"]} />}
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
      {fw && (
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
        <Lieferungen key={art} art={art} d={d} schicke={schicke} />
      ))}
      {hand.map((z) => (
        <Ablesungen key={z.id} z={z} zaehlt={d.arten[z.art].vertrag} schicke={schicke} />
      ))}
      {tarif.leiste}
      <Meldung m={m} onZu={zu} />
    </Seite>
  );
}

type Schicke = (pfad: string, body: object, ok: string) => Promise<boolean>;

function Lieferungen({ art, d, schicke }: { art: string; d: BrennstoffStand; schicke: Schicke }) {
  const a = d.arten[art];
  const l = d.lieferungen.filter((x) => x.art === art).reverse();
  const [tag, setTag] = useState(isoLokal());
  const [menge, setMenge] = useState<number | "">("");
  const [betrag, setBetrag] = useState<number | "">("");
  return (
    <Karte
      titel={`Lieferungen ${a.label}`}
      info={
        <p>
          Trage zu Beginn den vorhandenen Bestand wie eine Lieferung ein, mit dem Preis, den du dafür bezahlt hast. Ohne
          Lieferung kennt FLUX weder Preis noch Vorrat.
        </p>
      }
    >
      <Formular>
        <DatumFeld label="Datum" wert={tag} onChange={setTag} />
        <ZahlFeld label="Menge" einheit={a.einheit} min={0} wert={menge} onChange={setMenge} />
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
      {l.length > 0 && (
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
              {l.map((x) => (
                <tr key={x.id}>
                  <th scope="row">{datum(x.tag)}</th>
                  <td>
                    {nf(x.menge, 0)} {a.einheit}
                  </td>
                  <td>{eur(x.betrag)}</td>
                  <td>
                    {nf(x.betrag / x.menge, 3)} € je {a.einheit}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="ui-btn gefahr nur-symbol"
                      aria-label={`Lieferung vom ${datum(x.tag)} löschen`}
                      onClick={() => {
                        if (window.confirm(`Lieferung vom ${datum(x.tag)} löschen?`)) {
                          void schicke("api/brennstoff/lieferung/loeschen", { id: x.id }, "Lieferung gelöscht.");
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
  z,
  zaehlt,
  schicke,
}: {
  z: BrennstoffStand["zaehler"][number];
  zaehlt: boolean;
  schicke: Schicke;
}) {
  const [tag, setTag] = useState(isoLokal());
  const [stand, setStand] = useState<number | "">("");
  const l = [...z.ablesungen].reverse();
  return (
    <Karte
      titel={`Ablesungen ${z.label}`}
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
          einheit={z.einheit}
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
            if (await schicke("api/brennstoff/ablesung", { source: z.id, tag, stand }, "Ablesung eingetragen.")) {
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
      {l.length === 1 && (
        <p className="ui-neben" style={{ marginTop: 8 }}>
          Mit der nächsten Ablesung kann FLUX den Verbrauch berechnen.
        </p>
      )}
      {l.length > 0 && (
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
              {l.map((x, i) => (
                <tr key={x.tag}>
                  <th scope="row">{datum(x.tag)}</th>
                  <td>
                    {nf(x.stand, zaehlt ? 2 : 0)} {z.einheit}
                  </td>
                  {zaehlt && <td>{l[i + 1] ? `${nf(x.laufend - l[i + 1].laufend, 1)} ${z.einheit}` : "–"}</td>}
                  <td>
                    <button
                      type="button"
                      className="ui-btn gefahr nur-symbol"
                      aria-label={`Ablesung vom ${datum(x.tag)} löschen`}
                      onClick={() => {
                        if (window.confirm(`Ablesung vom ${datum(x.tag)} löschen?`)) {
                          void schicke(
                            "api/brennstoff/ablesung/loeschen",
                            { source: z.id, tag: x.tag },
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
