// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.
// Liveansicht der Wärmepumpe. Das Bild steht in WpSchema.tsx und richtet sich nach der Anlage, hier stehen Abruf,
// Kurzfassung fürs Handy und die Listen darunter. Werte: /api/waermepumpe/flow.

import type { Raum } from "../waerme/gasheizungModell";
import { useGeraetewahl } from "../ui/geraetewahl";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { HeizungLive } from "../waerme/HeizungLive";
import { zahlText } from "../ui/chartUtils";
import { bildKessel } from "../waerme/gasheizungModell";
import { GebaeudeErklaerung, GebaeudeKarte } from "../waerme/GebaeudeKarte";
import { HausKarte } from "../waerme/HausKarte";
import { AnsichtLink } from "../betrieb/einrichtungStart";
import { Hinweisbox, Karte, Kennzahl, Kennzahlen, Seite, Umschalter, Weblinks, Werteliste } from "../ui/Bausteine";
import { bereinigt } from "./WpSchema";
import { mitNachkomma, watttext } from "./SchemaGeraet";
import { betrieb, type Werte, type WwAnlage } from "./schemaLage";
import { ERKLAERUNG, QUELLE, VOLL, variante, type WpBau } from "./wpBau";

interface FlowResp {
  ok: boolean;
  hatQuelle: boolean;
  erreichbar?: boolean;
  serie?: string;
  heishamon?: boolean;
  bau?: WpBau;
  werte?: Werte;
  warmwasser?: WwAnlage;
  raeume?: Raum[];
}

const MERKER = "fluxHeizungAnsicht";

// Merken, ob die Liveansicht Wärmepumpe oder Kessel zeigt.
export const merkeHeizung = (v: "wp" | "gas"): void => {
  try {
    localStorage.setItem(MERKER, v);
  } catch {
    /* ohne Merker */
  }
};

export function WpEnergieflussPage() {
  const [resp, setResp] = useState<FlowResp | null>(null);
  const [fehler, setFehler] = useState(false);
  const geraetewahl = useGeraetewahl("waermepumpe", { nur: (x) => x.bild === true });
  const timer = useRef<number | null>(null);
  // Heizt neben der Wärmepumpe ein Kessel oder Fernwärme, hat er seine eigene Ansicht. Die Wahl merkt sich der Browser.
  const [ansicht, setAnsicht] = useState<"wp" | "gas">(() => {
    try {
      return localStorage.getItem(MERKER) === "gas" ? "gas" : "wp";
    } catch {
      return "wp";
    }
  });

  const zweiter = bildKessel(resp?.warmwasser?.kessel ?? []);
  const beides = resp?.hatQuelle === true && !!zweiter;
  const zeigeGas = ansicht === "gas" && (beides || !resp);
  const umschalter = (
    <>
      {!zeigeGas && geraetewahl.wahl}
      {beides && (
        <Umschalter
          label="Ansicht"
          optionen={[
            { v: "wp", l: "Wärmepumpe" },
            { v: "gas", l: zweiter!.label },
          ]}
          wert={ansicht}
          onChange={(v) => {
            setAnsicht(v);
            try {
              localStorage.setItem(MERKER, v);
            } catch {
              /* ohne Merker */
            }
          }}
        />
      )}
    </>
  );

  const laden = () => {
    fetch(`api/waermepumpe/flow?${geraetewahl.frage.slice(1)}`)
      .then((r) => r.json())
      .then((j: FlowResp) => {
        setResp(j);
        setFehler(false);
      })
      .catch(() => setFehler(true));
  };

  useEffect(() => {
    laden();
    timer.current = window.setInterval(laden, 5000);
    return () => {
      if (timer.current) window.clearInterval(timer.current);
    };
    // oxlint-disable-next-line react/exhaustive-deps -- neu laden nur bei einem anderen Gerät
  }, [geraetewahl.frage]);

  // Ohne Angaben aus der Anlage gilt ein Monoblock im Freien.
  const bau: WpBau = resp?.bau ?? { ...VOLL, solar: false, heizstab: false, tank: false, tauscher: [] };
  const art = variante(bau);
  const ww = resp?.warmwasser ?? null;
  const heisha = resp?.heishamon !== false;
  const raeume = resp?.raeume ?? [];
  const ohneQuelle = resp?.ok === true && !resp.hatQuelle;
  const werte: Werte | null = resp?.werte ? bereinigt(resp.werte) : null;
  const erreichbar = resp?.erreichbar !== false;
  const { modus, thermW, elektrW, cop, kuehlen, solarAktiv: solarLaeuft, stabAktiv } = betrieb(werte, erreichbar);
  const mitStab = bau.heizstab;
  const mitSolar = bau.solar;
  const solarAktiv = mitSolar && solarLaeuft;
  const heizstabAktiv = mitStab && stabAktiv;
  const kessel = ww?.kessel?.[0] ?? null;
  const geraet = heisha ? "HeishaMon" : "Die Wärmepumpe";
  const mitEinheit = (v: number | null | undefined, e: string, d = 1) =>
    v == null ? "–" : `${mitNachkomma(v, d)} ${e}`;
  const zeile = (k: string, v: string, hinweis?: string): [string, ReactNode] => [
    k,
    <>
      {v}
      {hinweis && <span className="ui-neben"> {hinweis}</span>}
    </>,
  ];

  if (ohneQuelle || zeigeGas) return <HeizungLive aktionen={umschalter} />;
  return (
    <Seite
      titel="Wärmepumpe live"
      aktionen={umschalter}
      info={
        <>
          <p>
            Das Bild zeigt, wie die Wärmepumpe gerade arbeitet: links der Kältekreis, rechts das Haus mit Heizung
            {bau.tank && " und Warmwasser"}. {ERKLAERUNG[art]}
          </p>
          <p>
            Gezeichnet wird, was unter <a href="#/anlage">Gebäude & Anlagen</a> steht: Bauart, Wärmequelle, Speicher mit
            Wärmetauschern, Heizstab, Solarthermie, Puffer, Heizflächen und Räume. Neue Werte kommen alle fünf Sekunden.
          </p>
          <AnsichtLink />
        </>
      }
    >
      {!erreichbar && (
        <Hinweisbox art="fehler">
          {geraet} liefert gerade keine Daten. Zu sehen ist der letzte bekannte Stand.
        </Hinweisbox>
      )}
      {fehler && !resp && <Hinweisbox art="fehler">Die Werte konnten nicht geladen werden.</Hinweisbox>}
      <Kennzahlen>
        <Kennzahl
          label="Betrieb"
          wert={werte ? modus : "–"}
          neben={werte?.kompressorHz ? `Verdichter ${mitNachkomma(werte.kompressorHz, 0)} Hz` : undefined}
        />
        <Kennzahl label="COP jetzt" wert={cop != null ? zahlText(cop, 1) : "–"} />
        <Kennzahl label={kuehlen ? "Kälte" : "Wärme"} wert={mitNachkomma(thermW, 0)} einheit="W" />
        <Kennzahl
          label="Strom"
          wert={mitNachkomma(elektrW, 0)}
          einheit="W"
          neben={
            !werte || elektrW == null ? undefined : werte.elektrischW != null ? "gemessen" : "von HeishaMon geschätzt"
          }
        />
      </Kennzahlen>
      <HausKarte werte={werte} bau={bau} ww={ww} raeume={raeume} erreichbar={erreichbar} />
      <div className="ui-spalten">
        <Karte
          titel="Heizkreis"
          info={
            <p>
              Vorlauf ist das Wasser zum Haus, Rücklauf das zurückkommende. Aus dem Unterschied (Spreizung) und dem
              Durchfluss ergibt sich die abgegebene Leistung.
            </p>
          }
        >
          <Werteliste
            zeilen={[
              zeile(
                "Vorlauf",
                mitEinheit(werte?.vorlauf, "°C"),
                werte?.vorlaufZiel != null ? `Ziel ${mitNachkomma(werte.vorlaufZiel)}` : undefined,
              ),
              zeile("Rücklauf", mitEinheit(werte?.ruecklauf, "°C")),
              zeile("Spreizung", mitEinheit(werte?.spreizung, "K")),
              zeile("Durchfluss", mitEinheit(werte?.durchfluss, "l/min")),
              werte?.pumpeW != null && zeile("Umwälzpumpe", watttext(werte.pumpeW)),
              zeile("Heizleistung", watttext(werte?.heizThermW)),
              werte?.wasserdruck != null && zeile("Wasserdruck", mitEinheit(werte.wasserdruck, "bar")),
            ]}
          />
        </Karte>
        <Karte
          titel="Warmwasser"
          info={
            <p>
              Hier stehen die Geräte, die als Warmwassererzeuger eingetragen sind. Die gespeicherte Wärme wird wie auf
              der Seite Warmwasser berechnet.
            </p>
          }
        >
          <Werteliste
            zeilen={[
              werte?.wwObenC != null &&
                zeile(werte.wwUntenC != null ? "Speicher oben" : "Speicher", mitEinheit(werte.wwObenC, "°C")),
              werte?.wwUntenC != null && zeile("Speicher unten", mitEinheit(werte.wwUntenC, "°C")),
              werte?.wwIst != null &&
                zeile(
                  "Fühler der Wärmepumpe",
                  mitEinheit(werte.wwIst, "°C"),
                  werte.wwZiel != null ? `Ziel ${mitNachkomma(werte.wwZiel, 0)}` : undefined,
                ),
              werte?.wwSpeicherKwh != null && zeile("Gespeicherte Wärme", mitEinheit(werte.wwSpeicherKwh, "kWh")),
              mitStab && zeile("Heizstab", heizstabAktiv ? watttext(werte?.heizstabW) : "aus"),
              mitSolar && zeile("Solarthermie, Pumpe", solarAktiv ? watttext(werte?.solarThermPumpeW) : "aus"),
              ...(ww?.erzeuger ?? [])
                .filter((e) => !["heizstab", "solar"].includes(e.art))
                .map((e) => zeile(e.label, e.an ? "läuft" : "aus")),
            ]}
          />
        </Karte>
        {kessel && (
          <Karte titel="Weitere Wärmeerzeuger">
            <Werteliste
              zeilen={ww!.kessel!.map((k) =>
                zeile(
                  k.label,
                  k.kw == null ? "–" : k.kw > 0 ? `${zahlText(k.kw, 1)} kW` : "aus",
                  [k.heizung && "Heizung", k.warmwasser && "Warmwasser"].filter(Boolean).join(" und "),
                ),
              )}
            />
            {ww!.kessel!.filter((k) => !k.extra).length > 1 && (
              <p className="ui-neben">Das Schema zeigt davon den ersten.</p>
            )}
            <p className="ui-neben">
              Kosten und Vergleich stehen in der <a href="#/waermebilanz">Wärmebilanz</a>.
            </p>
          </Karte>
        )}
        <Karte
          titel="Kältekreis"
          info={
            <p>
              Der Verdichter bringt das Kältemittel auf hohen Druck und hohe Temperatur (Heißgas). Am Wärmetauscher gibt
              es die Wärme an das Heizwasser ab, am Verdampfer nimmt es neue auf, aus{" "}
              {QUELLE[bau.quelle ?? "luft"] === "Außenluft"
                ? "der Außenluft"
                : bau.quelle === "abluft"
                  ? "der Abluft"
                  : "der Wärmequelle"}
              . „–“ bedeutet, dass die Wärmepumpe keinen Wert liefert.
            </p>
          }
        >
          <Werteliste
            zeilen={[
              zeile("Außentemperatur", mitEinheit(werte?.aussen, "°C")),
              zeile(
                "Verdichter",
                werte?.kompressorHz == null && werte
                  ? werte.kompressorAn
                    ? "läuft"
                    : "aus"
                  : mitEinheit(werte?.kompressorHz, werte?.kompressorEinheit ?? "Hz", 0),
                werte?.kompressorStrom != null ? `${mitNachkomma(werte.kompressorStrom)} A` : undefined,
              ),
              art !== "erde" &&
                (heisha || werte?.luefterRpm != null) &&
                zeile(
                  "Lüfter",
                  mitEinheit(werte?.luefterRpm, "U/min", 0),
                  werte?.luefter2Rpm ? `zweiter ${mitNachkomma(werte.luefter2Rpm, 0)}` : undefined,
                ),
              (heisha || werte?.hochdruck != null) && zeile("Hochdruck", mitEinheit(werte?.hochdruck, "kgf/cm²")),
              (heisha || werte?.niederdruck != null) && zeile("Niederdruck", mitEinheit(werte?.niederdruck, "kgf/cm²")),
              (heisha || werte?.heissgas != null) && zeile("Heißgas", mitEinheit(werte?.heissgas, "°C")),
              (heisha || werte?.hexAustritt != null) &&
                zeile("Wärmetauscher, Austritt", mitEinheit(werte?.hexAustritt, "°C")),
              (heisha || werte?.verdampferAus != null) &&
                zeile("Verdampfer, Austritt", mitEinheit(werte?.verdampferAus, "°C")),
              (heisha || werte?.aussenrohr != null) && zeile("Außenrohr", mitEinheit(werte?.aussenrohr, "°C")),
              werte?.innenrohr != null && zeile("Innenrohr", mitEinheit(werte.innenrohr, "°C")),
              werte?.bypass != null && zeile("Bypass, Austritt", mitEinheit(werte.bypass, "°C")),
              werte?.soleEin != null && zeile("Sole vom Erdreich", mitEinheit(werte.soleEin, "°C")),
              werte?.soleAus != null && zeile("Sole zum Erdreich", mitEinheit(werte.soleAus, "°C")),
              werte?.ipm != null && zeile("Leistungselektronik", mitEinheit(werte.ipm, "°C")),
            ]}
          />
        </Karte>
        <GebaeudeKarte werte={werte} />
      </div>
      <GebaeudeErklaerung werte={werte} />
      <Weblinks roles="heatpump" titel="Weboberfläche der Wärmepumpe" />
    </Seite>
  );
}
