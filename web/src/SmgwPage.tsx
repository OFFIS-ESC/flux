// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Alles, was das Smart Meter Gateway an der lokalen HAN-Schnittstelle (BSI
// TR-03109-1) preisgibt: Geräteangaben, Zähler mit OBIS-Werten, Tarifanwendungsfälle.

import { useCallback, useEffect, useState } from "react";
import { nf } from "./chartUtils";
import { Hinweisbox, Karte, Kennzahl, Kennzahlen, Meldung, Seite, Werteliste, type Rueckmeldung } from "./ui/Bausteine";
import { sende } from "./wpSteuerung";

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

function QuelleKarte({ q, laden, melde }: { q: Quelle; laden: () => void; melde: (m: Rueckmeldung) => void }) {
  const [laeuft, setLaeuft] = useState(false);
  const s = q.state;
  const abrufen = async () => {
    setLaeuft(true);
    const r = await sende("api/smgw/test", { sourceId: q.sourceId });
    melde(
      r.ok
        ? { ok: true, text: "Werte vom Gateway abgerufen." }
        : { ok: false, text: `Abruf nicht möglich: ${r.error}` },
    );

    setLaeuft(false);
    laden();
  };

  return (
    <Karte
      titel={q.label}
      zusatz={`${VARIANTE[q.variant] ?? q.variant}${q.host ? `, ${q.host}` : ""}`}
      rechts={
        <>
          <span className={`ui-marke${q.enabled && s?.ok ? " an" : ""}`}>
            {!q.enabled ? "deaktiviert" : !s ? "noch kein Abruf" : s.ok ? "verbunden" : "nicht verbunden"}
          </span>
          <button type="button" className="ui-btn" disabled={laeuft || !q.enabled} onClick={abrufen}>
            {laeuft ? "Ruft ab …" : "Jetzt abrufen"}
          </button>
        </>
      }
    >
      {!q.enabled ? (
        <div className="ui-leer">
          FLUX fragt das Gateway gerade nicht ab. Schalte die Quelle unter <a href="#/quellen">Quellen</a> ein, dann
          erscheinen hier die Werte.
        </div>
      ) : !s ? (
        <div className="ui-leer">
          Es wurden noch keine Werte gelesen.
          {!q.host && " Bei der Quelle ist noch keine Adresse des Gateways eingetragen."}
        </div>
      ) : !s.ok ? (
        <Hinweisbox art="fehler">Der letzte Abruf ist fehlgeschlagen{s.error ? `: ${s.error}` : "."}</Hinweisbox>
      ) : (
        <>
          <Kennzahlen>
            <Kennzahl
              label="Leistung jetzt"
              wert={s.powerW != null ? nf(s.powerW, 0) : "–"}
              einheit="W"
              neben={s.powerW != null ? (s.powerW < 0 ? "Einspeisung" : "Bezug") : undefined}
            />
            <Kennzahl label="Bezug gesamt" wert={s.bezugKwh != null ? nf(s.bezugKwh, 1) : "–"} einheit="kWh" />
            <Kennzahl
              label="Einspeisung gesamt"
              wert={s.einspeisungKwh != null ? nf(s.einspeisungKwh, 1) : "–"}
              einheit="kWh"
            />
            <Kennzahl
              label="Stand"
              wert={new Date(s.at).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}
              neben={`${s.meters.length} ${s.meters.length === 1 ? "Zähler" : "Zähler"}`}
            />
          </Kennzahlen>
          {s.meters.map((m) => (
            <div key={m.meterId}>
              <div className="ui-zwischen">
                Zähler {m.name && m.name !== m.meterId ? `${m.name}, ` : ""}
                {m.meterId}
              </div>
              {m.readings.length === 0 ? (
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
                      {m.readings.map((r, i) => (
                        <tr key={i}>
                          <th scope="row">
                            {r.label}
                            <div className="ui-neben">{r.obis}</div>
                          </th>
                          <td>
                            {r.value != null
                              ? `${zahl(r.value)} ${r.unit}`
                              : r.rawValue
                                ? `${r.rawValue} ${r.unit}`
                                : "–"}
                          </td>
                          <td>{r.timestamp ?? ""}</td>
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
                ["Zeit des Gateways", s.gatewayTime ?? "–"],
                ["Geräte-ID", s.deviceId ?? "–"],
                ["Firmware", s.firmware ?? "–"],
                s.tafs.length > 0 && ["Tarifanwendungsfälle", s.tafs.join(", ")],
                s.profiles.length > 0 && ["Profile", s.profiles.join(", ")],
              ]}
            />
          </details>
          {s.logEntries.length > 0 && (
            <details className="ui-klapp" style={{ marginTop: 6 }}>
              <summary>Protokoll ({s.logEntries.length})</summary>
              <ul className="ui-punkte">
                {s.logEntries.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
            </details>
          )}
          {s.rawPreview && (
            <details className="ui-klapp" style={{ marginTop: 6 }}>
              <summary>Antwort des Gateways im Original</summary>
              <pre className="ui-code">{s.rawPreview}</pre>
            </details>
          )}
        </>
      )}
    </Karte>
  );
}

export function SmgwPage() {
  const [d, setD] = useState<{ quellen: Quelle[]; tafs: Taf[] } | null>(null);
  const [fehler, setFehler] = useState(false);
  const [m, setM] = useState<Rueckmeldung | null>(null);
  const zu = useCallback(() => setM(null), []);
  const laden = useCallback(() => {
    fetch("api/smgw")
      .then((r) => r.json())
      .then((j) => {
        setD({ quellen: j.quellen ?? [], tafs: j.tafKatalog ?? [] });
        setFehler(false);
      })
      .catch(() => setFehler(true));
  }, []);

  useEffect(() => {
    laden();
    const t = setInterval(laden, 15000);
    return () => clearInterval(t);
  }, [laden]);

  const erkannt = new Set((d?.quellen ?? []).flatMap((q) => q.state?.tafs ?? []));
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
      {!d ? (
        <Karte>
          <div className="ui-leer">{fehler ? "Die Werte konnten nicht geladen werden." : "Wird geladen …"}</div>
        </Karte>
      ) : d.quellen.length === 0 ? (
        <Karte>
          <div className="ui-leer">
            Es ist kein Smart Meter Gateway eingerichtet. Lege unter Einstellungen, Quellen eine neue mit der Rolle
            „Smart Meter Gateway“ an.
          </div>
        </Karte>
      ) : (
        d.quellen.map((q) => <QuelleKarte key={q.sourceId} q={q} laden={laden} melde={setM} />)
      )}
      {d && d.tafs.length > 0 && (
        <details className="ui-karte ui-klapp">
          <summary>Tarifanwendungsfälle (TAF)</summary>
          <p className="ui-neben">
            Sie legen fest, welche Werte das Gateway wie oft erfasst und an wen es sie übermittelt. Eingestellt werden
            sie vom Messstellenbetreiber. Für FLUX sind TAF7 mit Viertelstundenwerten und TAF14 mit minütlichen Werten
            wichtig.{erkannt.size > 0 && " Grün hinterlegte Fälle sind bei dir aktiv."}
          </p>
          <div className="ui-stapel" style={{ gap: 0, marginTop: 6 }}>
            {d.tafs.map((t) => (
              <div
                key={t.id}
                className="ui-posten"
                style={erkannt.has(t.id) ? { background: "var(--c-gewaehlt)", padding: "7px 8px" } : undefined}
              >
                <div>
                  <b>
                    {t.id}, {t.name}
                  </b>
                  {erkannt.has(t.id) && <span>aktiv</span>}
                </div>
                <div className="ui-neben">{t.beschreibung}</div>
              </div>
            ))}
          </div>
        </details>
      )}
      <Meldung m={m} onZu={zu} />
    </Seite>
  );
}
