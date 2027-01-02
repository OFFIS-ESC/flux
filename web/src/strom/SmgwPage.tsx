// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Alles, was das Smart Meter Gateway an der lokalen HAN-Schnittstelle (BSI
// TR-03109-1) preisgibt: Geräteangaben, Zähler mit OBIS-Werten, Tarifanwendungsfälle.

import { useCallback, useEffect, useState } from "react";
import { zahlText } from "../ui/chartUtils";
import {
  Hinweisbox,
  Karte,
  Kennzahl,
  Kennzahlen,
  Meldung,
  Seite,
  Werteliste,
  type Rueckmeldung,
} from "../ui/Bausteine";
import { sende } from "../rahmen/server";

interface Messwert {
  obis: string;
  label: string;
  value: number | null;
  rawValue: string;
  unit: string;
  timestamp?: string;
}

interface Stand {
  ok: boolean;
  error?: string;
  at: number;
  gatewayTime?: string;
  deviceId?: string;
  firmware?: string;
  meters: Array<{ meterId: string; name?: string; readings: Messwert[] }>;
  tafs: string[];
  profiles: string[];
  logEntries: string[];
  powerW?: number;
  bezugKwh?: number;
  einspeisungKwh?: number;
  rawPreview?: string;
}

interface Quelle {
  sourceId: string;
  label: string;
  enabled: boolean;
  host: string;
  variant: string;
  state: Stand | null;
}

interface Taf {
  id: string;
  name: string;
  beschreibung: string;
}

const VARIANTE: Record<string, string> = {
  ppc: "PPC / EMH CASA",
  theben: "Theben CONEXA 3.0",
  generic: "allgemein (BSI-Format)",
};

const zahl = (v: number) => v.toLocaleString("de-DE", { maximumFractionDigits: 4 });

function QuelleKarte({
  quelle,
  laden,
  melde,
}: {
  quelle: Quelle;
  laden: () => void;
  melde: (m: Rueckmeldung) => void;
}) {
  const [laeuft, setLaeuft] = useState(false);
  const stand = quelle.state;
  const abrufen = async () => {
    setLaeuft(true);
    const ergebnis = await sende("api/smgw/test", { sourceId: quelle.sourceId });
    melde(
      ergebnis.ok
        ? { ok: true, text: "Werte vom Gateway abgerufen." }
        : { ok: false, text: `Abruf nicht möglich: ${ergebnis.error}` },
    );

    setLaeuft(false);
    laden();
  };

  return (
    <Karte
      titel={quelle.label}
      zusatz={`${VARIANTE[quelle.variant] ?? quelle.variant}${quelle.host ? `, ${quelle.host}` : ""}`}
      rechts={
        <>
          <span className={`ui-marke${quelle.enabled && stand?.ok ? " an" : ""}`}>
            {!quelle.enabled ? "deaktiviert" : !stand ? "noch kein Abruf" : stand.ok ? "verbunden" : "nicht verbunden"}
          </span>
          <button type="button" className="ui-btn" disabled={laeuft || !quelle.enabled} onClick={abrufen}>
            {laeuft ? "Ruft ab …" : "Jetzt abrufen"}
          </button>
        </>
      }
    >
      {!quelle.enabled ? (
        <div className="ui-leer">
          FLUX fragt das Gateway gerade nicht ab. Schalte die Quelle unter <a href="#/quellen">Quellen</a> ein, dann
          erscheinen hier die Werte.
        </div>
      ) : !stand ? (
        <div className="ui-leer">
          Es wurden noch keine Werte gelesen.
          {!quelle.host && " Bei der Quelle ist noch keine Adresse des Gateways eingetragen."}
        </div>
      ) : !stand.ok ? (
        <Hinweisbox art="fehler">
          Der letzte Abruf ist fehlgeschlagen{stand.error ? `: ${stand.error}` : "."}
        </Hinweisbox>
      ) : (
        <>
          <Kennzahlen>
            <Kennzahl
              label="Leistung jetzt"
              wert={stand.powerW != null ? zahlText(stand.powerW, 0) : "–"}
              einheit="W"
              neben={stand.powerW != null ? (stand.powerW < 0 ? "Einspeisung" : "Bezug") : undefined}
            />
            <Kennzahl
              label="Bezug gesamt"
              wert={stand.bezugKwh != null ? zahlText(stand.bezugKwh, 1) : "–"}
              einheit="kWh"
            />
            <Kennzahl
              label="Einspeisung gesamt"
              wert={stand.einspeisungKwh != null ? zahlText(stand.einspeisungKwh, 1) : "–"}
              einheit="kWh"
            />
            <Kennzahl
              label="Stand"
              wert={new Date(stand.at).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}
              neben={`${stand.meters.length} ${stand.meters.length === 1 ? "Zähler" : "Zähler"}`}
            />
          </Kennzahlen>
          {stand.meters.map((zaehler) => (
            <div key={zaehler.meterId}>
              <div className="ui-zwischen">
                Zähler {zaehler.name && zaehler.name !== zaehler.meterId ? `${zaehler.name}, ` : ""}
                {zaehler.meterId}
              </div>
              {zaehler.readings.length === 0 ? (
                <div className="ui-leer">Keine Messwerte.</div>
              ) : (
                <div className="ui-tabrahmen">
                  <table className="ui-tab ui-tab-umbruch">
                    <thead>
                      <tr>
                        <th scope="col">Messwert</th>
                        <th scope="col">Wert</th>
                        <th scope="col">Zeit</th>
                      </tr>
                    </thead>
                    <tbody>
                      {zaehler.readings.map((messwert, i) => (
                        <tr key={i}>
                          <th scope="row">
                            {messwert.label}
                            <div className="ui-neben">{messwert.obis}</div>
                          </th>
                          <td>
                            {messwert.value != null
                              ? `${zahl(messwert.value)} ${messwert.unit}`
                              : messwert.rawValue
                                ? `${messwert.rawValue} ${messwert.unit}`
                                : "–"}
                          </td>
                          <td>{messwert.timestamp ?? ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))}
          <details className="ui-klapp" style={{ marginTop: 10 }}>
            <summary>Gerät</summary>
            <Werteliste
              zeilen={[
                ["Zeit des Gateways", stand.gatewayTime ?? "–"],
                ["Geräte-ID", stand.deviceId ?? "–"],
                ["Firmware", stand.firmware ?? "–"],
                stand.tafs.length > 0 && ["Tarifanwendungsfälle", stand.tafs.join(", ")],
                stand.profiles.length > 0 && ["Profile", stand.profiles.join(", ")],
              ]}
            />
          </details>
          {stand.logEntries.length > 0 && (
            <details className="ui-klapp" style={{ marginTop: 6 }}>
              <summary>Protokoll ({stand.logEntries.length})</summary>
              <ul className="ui-punkte">
                {stand.logEntries.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
            </details>
          )}
          {stand.rawPreview && (
            <details className="ui-klapp" style={{ marginTop: 6 }}>
              <summary>Antwort des Gateways im Original</summary>
              <pre className="ui-code">{stand.rawPreview}</pre>
            </details>
          )}
        </>
      )}
    </Karte>
  );
}

export function SmgwPage() {
  const [daten, setDaten] = useState<{ quellen: Quelle[]; tafs: Taf[] } | null>(null);
  const [fehler, setFehler] = useState(false);
  const [meldung, setMeldung] = useState<Rueckmeldung | null>(null);
  const schliesseMeldung = useCallback(() => setMeldung(null), []);
  const laden = useCallback(() => {
    fetch("api/smgw")
      .then((r) => r.json())
      .then((j) => {
        setDaten({ quellen: j.quellen ?? [], tafs: j.tafKatalog ?? [] });
        setFehler(false);
      })
      .catch(() => setFehler(true));
  }, []);

  useEffect(() => {
    laden();
    const t = setInterval(laden, 15000);
    return () => clearInterval(t);
  }, [laden]);

  const erkannt = new Set((daten?.quellen ?? []).flatMap((q) => q.state?.tafs ?? []));
  return (
    <Seite
      titel="Smart Meter Gateway"
      info={
        <>
          <p>
            FLUX liest das Gateway über die lokale Kundenschnittstelle (HAN) nach BSI TR-03109-1. Zu sehen ist alles,
            was es dort bereitstellt.
          </p>
          <p>
            Adresse und Zugangsdaten erhältst du vom Messstellenbetreiber. Eingetragen werden sie unter Einstellungen,
            Quellen.
          </p>
        </>
      }
    >
      {!daten ? (
        <Karte>
          <div className="ui-leer">{fehler ? "Die Werte konnten nicht geladen werden." : "Wird geladen …"}</div>
        </Karte>
      ) : daten.quellen.length === 0 ? (
        <Karte>
          <div className="ui-leer">
            Es ist kein Smart Meter Gateway eingerichtet. Lege unter Einstellungen, Quellen eine neue mit der Rolle
            „Smart Meter Gateway“ an.
          </div>
        </Karte>
      ) : (
        daten.quellen.map((q) => <QuelleKarte key={q.sourceId} quelle={q} laden={laden} melde={setMeldung} />)
      )}
      {daten && daten.tafs.length > 0 && (
        <details className="ui-karte ui-klapp">
          <summary>Tarifanwendungsfälle (TAF)</summary>
          <p className="ui-neben">
            Sie legen fest, welche Werte das Gateway wie oft erfasst und an wen es sie übermittelt. Eingestellt werden
            sie vom Messstellenbetreiber. Für FLUX sind TAF7 mit Viertelstundenwerten und TAF14 mit minütlichen Werten
            wichtig.{erkannt.size > 0 && " Grün hinterlegte Fälle sind bei dir aktiv."}
          </p>
          <div className="ui-stapel" style={{ gap: 0, marginTop: 6 }}>
            {daten.tafs.map((taf) => (
              <div
                key={taf.id}
                className="ui-posten"
                style={erkannt.has(taf.id) ? { background: "var(--c-gewaehlt)", padding: "7px 8px" } : undefined}
              >
                <div>
                  <b>
                    {taf.id}, {taf.name}
                  </b>
                  {erkannt.has(taf.id) && <span>aktiv</span>}
                </div>
                <div className="ui-neben">{taf.beschreibung}</div>
              </div>
            ))}
          </div>
        </details>
      )}
      <Meldung meldung={meldung} onZu={schliesseMeldung} />
    </Seite>
  );
}
