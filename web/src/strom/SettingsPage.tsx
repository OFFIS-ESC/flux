// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Stromtarif, Einspeisung und Netzentgelte nach § 14a.

import { ZaehlerKarten } from "./ZaehlerKarten";
import { useAusstattung } from "../rahmen/haus";
import { zahlText } from "../ui/chartUtils";
import { datum, endeVon, giltAm } from "../ui/KostenZeitraum";
import { NetzentgeltChart } from "./NetzentgeltChart";
import { rund, useTarif, type Block, type Zeiten } from "./tarifBearbeiten";
import type { FullState, LoadWindow } from "../types";
import { Hinweisbox, Karte, Kennzahl, Kennzahlen, Klappzeile, Schalter, Seite, Umschalter } from "../ui/Bausteine";
import { DatumFeld, Formular, Mehrfach, TextFeld, WahlFeld, ZahlFeld } from "../ui/Formular";

const BLOECKE: readonly Block[] = ["stromtarif", "modul1", "modul3"];

interface Einspeisung {
  einspeiseverguetung: number;
  eegRegelung: "vor2502" | "ab2502";
}

const BESTANDTEILE: Array<[string, string]> = [
  ["stromsteuer", "Stromsteuer"],
  ["konzessionsabgabe", "Konzessionsabgabe"],
  ["aufschlagNetznutzung", "Aufschlag besondere Netznutzung"],
  ["offshoreUmlage", "Offshore-Netzumlage"],
  ["kwkgUmlage", "KWKG-Umlage"],
];

const zuZeit = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

const zuMin = (s: string) => {
  const [h, m] = s.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};

// Zeitraum, in dem Modul 3 ohne das nötige Modul 1 eingeschaltet wäre.
const ohneModul1 = (zeiten: Zeiten) =>
  zeiten.modul3.find(
    (m) =>
      m.werte.paragraf14aAktiv &&
      zeiten.modul1.some((e) => {
        const e1 = endeVon(zeiten.modul1, e);
        const e3 = endeVon(zeiten.modul3, m);
        return (
          !e.werte.paragraf14aModul1Aktiv && (e3 == null || e.gueltigAb <= e3) && (e1 == null || e1 >= m.gueltigAb)
        );
      }),
  );

const pruefeModule = (z: Zeiten) => {
  const m = ohneModul1(z);
  return m ? `Modul 3 ist ab ${datum(m.gueltigAb)} eingeschaltet, setzt aber durchgehend Modul 1 voraus.` : null;
};

export function SettingsPage({ state }: { state: FullState }) {
  const ausstattung = useAusstattung();
  const tarif = useTarif<Einspeisung>("Stromtarif & Zähler", BLOECKE, pruefeModule);
  if (!tarif.bereit) return tarif.laden;
  const { zeiten, heute, akt, setze, zeitraum, zahl } = tarif;
  const einstellungen = state.settings;
  const eeg = tarif.zusatz ?? {
    einspeiseverguetung: einstellungen.einspeiseverguetung,
    eegRegelung: einstellungen.eegRegelung,
  };
  const setzeEeg = (p: Partial<Einspeisung>) => tarif.setzeZusatz({ ...eeg, ...p });

  const stromtarif = akt("stromtarif");
  const tarifwerte = stromtarif.werte;
  const dyn = tarifwerte.tarifMode === "dyn";
  const modul1Werte = akt("modul1").werte;
  const netzentgelt = akt("modul3");
  const netzwerte = netzentgelt.werte;
  // Netzentgelt und Umsatzsteuer stehen in einem anderen Bereich mit eigenen Zeiträumen.
  const tEnde = endeVon(zeiten.stromtarif, stromtarif);
  const tTag = stromtarif.gueltigAb > heute ? stromtarif.gueltigAb : tEnde && tEnde < heute ? tEnde : heute;
  const netz = giltAm(zeiten.modul3, tTag)!.werte.netzentgeltStandard ?? 0;
  const ust = giltAm(zeiten.stromtarif, heute)!.werte.umsatzsteuer ?? 19;
  const summe =
    ((tarifwerte.beschaffung ?? 0) + BESTANDTEILE.reduce((s, [f]) => s + (tarifwerte[f] ?? 0), 0) + netz) *
    (1 + (tarifwerte.umsatzsteuer ?? 0) / 100);
  const jetztTarif = giltAm(zeiten.stromtarif, heute)!.werte;
  const fenster: LoadWindow[] = netzwerte.lastWindows ?? [];
  const fehlt1 = ohneModul1(zeiten);
  const setzeF = (i: number, p: Partial<LoadWindow>) =>
    setze("modul3", { lastWindows: fenster.map((w, k) => (k === i ? { ...w, ...p } : w)) });
  // Einspeisung und § 14a nur, wenn es passende Geräte gibt oder etwas davon schon eingetragen ist.
  const einspeisung = ausstattung.pv || ausstattung.speicher;
  const m1Da = ausstattung.steuerbar || zeiten.modul1.some((z) => z.werte.paragraf14aModul1Aktiv);
  const m3Da = ausstattung.steuerbar || zeiten.modul3.some((z) => z.werte.paragraf14aAktiv);
  return (
    <Seite
      titel="Stromtarif & Zähler"
      info={
        <>
          <p>Aus diesen Angaben berechnet FLUX Bezugskosten, Vergütung und Wirtschaftlichkeit.</p>
          <p>
            Tarif und Netzentgelte gelten je Zeitraum. Einen neuen Tarif kannst du schon vorher eintragen, FLUX rechnet
            ab dem Stichtag damit.
          </p>
        </>
      }
    >
      <Kennzahlen>
        <Kennzahl
          label="Strompreis jetzt"
          wert={zahlText(state.effektiverStrompreis * 100, 2)}
          einheit="ct/kWh"
          neben={jetztTarif.anbieterName || undefined}
        />
        {einspeisung && (
          <Kennzahl
            label="Einspeisevergütung"
            wert={zahlText(einstellungen.einspeiseverguetung * 100, 2)}
            einheit="ct/kWh"
          />
        )}
      </Kennzahlen>
      <ZaehlerKarten
        arten={[
          "strom",
          ...(ausstattung.wasser ? [] : ["wasser"]),
          ...(ausstattung.brennstoff ? [] : ["gas", "waerme"]),
          "sonstiges",
        ]}
      />
      <Karte titel="Stromtarif">
        {zeitraum("stromtarif")}
        <Umschalter
          label="Tarifmodell"
          optionen={[
            { v: "fix", l: "Fester Preis" },
            { v: "dyn", l: "Börsenpreis" },
          ]}
          wert={tarifwerte.tarifMode}
          onChange={(tarifMode) => setze("stromtarif", { tarifMode })}
        />
        <div style={{ marginTop: 10 }}>
          <Formular>
            <TextFeld
              label="Anbieter"
              wert={tarifwerte.anbieterName ?? ""}
              platzhalter="Stadtwerke"
              onChange={(anbieterName) => setze("stromtarif", { anbieterName })}
            />
            {dyn
              ? zahl("stromtarif", "beschaffung", "Aufschlag des Anbieters", "ct/kWh", {
                  hinweis: "netto, zusätzlich zum Börsenpreis",
                })
              : zahl("stromtarif", "strompreis", "Arbeitspreis", "ct/kWh", {
                  faktor: 100,
                  hinweis: "brutto, mit allen Abgaben",
                })}
            {zahl("stromtarif", "grundgebuehrMonat", "Grundgebühr", "€ im Monat")}
            {zahl("stromtarif", "messstelleEuroJahr", "Messstelle extra", "€ im Jahr", {
              hinweis: "nur, wenn sie getrennt abgerechnet wird",
            })}
            {zahl("stromtarif", "sofortbonus", "Sofortbonus", "€")}
            {zahl("stromtarif", "neukundenbonus", "Neukundenbonus", "€")}
          </Formular>
        </div>
        <p className="ui-neben ui-abstand">
          Boni verteilt FLUX auf die ersten 365 Tage ab „Gültig ab“. Legst du im selben Vertrag einen neuen Zeitraum an,
          trage sie dort nur ein, solange dieses erste Jahr noch läuft.
        </p>
        <details className="qu-mehr" key={String(dyn)} open={dyn}>
          <summary>Abgaben und Umlagen</summary>
          <Formular>
            {BESTANDTEILE.map(([f, l]) => zahl("stromtarif", f, l, "ct/kWh"))}
            {zahl("stromtarif", "umsatzsteuer", "Umsatzsteuer", "%")}
          </Formular>
          <p className="ui-neben ui-abstand">
            {dyn ? (
              <>
                Zusammen mit dem Aufschlag und {zahlText(netz, 2)} ct Netzentgelt kommen{" "}
                <strong>{zahlText(summe, 2)} ct/kWh</strong> brutto auf den Börsenpreis.
              </>
            ) : (
              "Beim festen Preis sind sie im Arbeitspreis enthalten. FLUX nutzt sie nur für den Vergleich mit dem Börsenpreis."
            )}{" "}
            Alle Angaben ohne Umsatzsteuer. Den Preisverlauf zeigt die Seite{" "}
            <a href="#/boersenstrompreis">Börsenstrompreis</a>.
          </p>
        </details>
      </Karte>
      {einspeisung && (
        <Karte titel="Einspeisung">
          <Formular>
            <ZahlFeld
              label="Vergütung"
              einheit="ct/kWh"
              min={0}
              hinweis="bei mehreren Anlagen der gewichtete Mittelwert"
              wert={rund(eeg.einspeiseverguetung * 100)}
              onChange={(v) => setzeEeg({ einspeiseverguetung: rund((v === "" ? 0 : v) / 100) })}
            />
            <WahlFeld
              label="Inbetriebnahme der Anlage"
              wert={eeg.eegRegelung}
              optionen={[
                ["vor2502", "vor dem 25.2.2025"],
                ["ab2502", "ab dem 25.2.2025"],
              ]}
              hinweis={
                eeg.eegRegelung === "ab2502"
                  ? "keine Vergütung bei negativem Börsenpreis"
                  : "Vergütung auch bei negativem Börsenpreis"
              }
              onChange={(eegRegelung) => setzeEeg({ eegRegelung })}
            />
          </Formular>
          <p className="ui-neben">Diese Angaben gelten dauerhaft und haben keine Zeiträume.</p>
        </Karte>
      )}
      {m1Da && (
        <Karte
          titel="§ 14a Modul 1"
          info={<p>Modul 1 senkt das Netzentgelt um einen festen Betrag im Jahr.</p>}
          rechts={
            <Schalter
              aktiv={modul1Werte.paragraf14aModul1Aktiv === true}
              label="Modul 1"
              onChange={(v) => setze("modul1", { paragraf14aModul1Aktiv: v })}
            />
          }
        >
          {zeitraum("modul1")}
          <Formular>
            {zahl("modul1", "modul1PauschaleNetto", "Ermäßigung", "€ im Jahr", {
              hinweis: `netto, entspricht ${zahlText((modul1Werte.modul1PauschaleNetto ?? 0) * (1 + ust / 100), 2)} € brutto`,
            })}
          </Formular>
        </Karte>
      )}
      <Karte
        titel={m3Da ? "Netzentgelt, § 14a Modul 3" : "Netzentgelt"}
        rechts={
          m3Da && (
            <Schalter
              aktiv={netzwerte.paragraf14aAktiv === true}
              label="Modul 3"
              onChange={(v) => setze("modul3", { paragraf14aAktiv: v })}
            />
          )
        }
        info={
          !m3Da ? (
            <p>FLUX braucht das Netzentgelt für den Börsenpreis-Tarif und den Tarifvergleich.</p>
          ) : (
            <p>
              Mit Modul 3 ist das Netzentgelt zu bestimmten Uhrzeiten höher oder niedriger. Es gilt der Standardpreis,
              solange kein Zeitfenster zutrifft. Modul 3 gibt es nur zusammen mit Modul 1.
            </p>
          )
        }
      >
        {zeitraum("modul3")}
        {fehlt1 && (
          <Hinweisbox art="fehler">
            Modul 3 ist ab {datum(fehlt1.gueltigAb)} eingeschaltet, Modul 1 in dieser Zeit aber nicht durchgehend.
          </Hinweisbox>
        )}
        <Formular>
          {zahl("modul3", "netzentgeltStandard", "Standard", "ct/kWh", {
            hinweis: m3Da ? "netto, gilt auch ohne Modul 3" : "netto, aus dem Preisblatt des Netzbetreibers",
          })}
          {m3Da && (
            <>
              {zahl("modul3", "netzentgeltHoch", "Hochlast", "ct/kWh")}
              {zahl("modul3", "netzentgeltNiedrig", "Niedriglast", "ct/kWh")}
            </>
          )}
        </Formular>
        {m3Da && (
          <>
            <h4 className="ui-zwischentitel">Zeitfenster</h4>
            {fenster.map((zeitfenster, i) => (
              <Klappzeile
                key={i}
                punkt={zeitfenster.kind === "hoch" ? "#c0503f" : "#3d9142"}
                name={`${zeitfenster.kind === "hoch" ? "Hochlast" : "Niedriglast"} ${zuZeit(zeitfenster.startMin)} bis ${zuZeit(zeitfenster.endMin)} Uhr`}
                neben={
                  zeitfenster.startMin === zeitfenster.endMin ? (
                    <span className="rg-fehlt">Beginn und Ende sind gleich, das Fenster wirkt nicht</span>
                  ) : !zeitfenster.quarters.length ? (
                    <span className="rg-fehlt">kein Quartal gewählt, das Fenster wirkt nicht</span>
                  ) : zeitfenster.quarters.length === 4 ? (
                    "ganzjährig"
                  ) : (
                    `Quartal ${zeitfenster.quarters.join(", ")}`
                  )
                }
              >
                <Formular eng>
                  <WahlFeld
                    label="Art"
                    wert={zeitfenster.kind}
                    optionen={[
                      ["hoch", "Hochlast"],
                      ["niedrig", "Niedriglast"],
                    ]}
                    onChange={(kind) => setzeF(i, { kind })}
                  />
                  <DatumFeld
                    art="time"
                    label="von"
                    wert={zuZeit(zeitfenster.startMin)}
                    onChange={(v) => {
                      if (v) setzeF(i, { startMin: zuMin(v) });
                    }}
                  />
                  <DatumFeld
                    art="time"
                    label="bis"
                    wert={zuZeit(zeitfenster.endMin)}
                    onChange={(v) => {
                      if (v) setzeF(i, { endMin: zuMin(v) });
                    }}
                  />
                </Formular>
                <div className="ui-reihe pf-quartale">
                  <Mehrfach
                    label="Quartale"
                    optionen={[1, 2, 3, 4].map((q) => ({ v: q, l: `Q${q}` }))}
                    istGewaehlt={(q) => zeitfenster.quarters.includes(q)}
                    onToggle={(q) =>
                      setzeF(i, {
                        quarters: zeitfenster.quarters.includes(q)
                          ? zeitfenster.quarters.filter((x) => x !== q)
                          : [...zeitfenster.quarters, q].sort(),
                      })
                    }
                  />
                  <button
                    type="button"
                    className="ui-btn gefahr"
                    onClick={() => setze("modul3", { lastWindows: fenster.filter((_, k) => k !== i) })}
                  >
                    Entfernen
                  </button>
                </div>
              </Klappzeile>
            ))}
            <div className="ui-reihe" style={{ margin: "8px 0 12px" }}>
              {(["hoch", "niedrig"] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  className="ui-btn"
                  onClick={() =>
                    setze("modul3", {
                      lastWindows: [...fenster, { kind, startMin: 0, endMin: 0, quarters: [1, 2, 3, 4] }],
                    })
                  }
                >
                  {kind === "hoch" ? "Hochlast" : "Niedriglast"} hinzufügen
                </button>
              ))}
            </div>
            <NetzentgeltChart
              standard={netzwerte.netzentgeltStandard ?? 0}
              hoch={netzwerte.netzentgeltHoch ?? 0}
              niedrig={netzwerte.netzentgeltNiedrig ?? 0}
              fenster={fenster}
            />
          </>
        )}
      </Karte>
      {tarif.leiste}
    </Seite>
  );
}
