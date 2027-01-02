// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Diagnose-Log des Balancers: zeichnet ab Knopfdruck jeden Regelzyklus je
// AC-Speicher auf. Der CSV-Export dient der Analyse des Regelverhaltens.

import { useEffect, useState } from "react";

interface LogInfo {
  ok: boolean;
  aktiv?: boolean;
  start?: number;
  zeilen?: number;
  error?: string;
}

export function BalancerLog() {
  const [info, setInfo] = useState<LogInfo | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const laden = () =>
      fetch("api/balancer/log")
        .then((r) => r.json())
        .then(setInfo)
        .catch(() => {});

    void laden();
    const wecker = setInterval(laden, 3000);
    return () => clearInterval(wecker);
  }, []);

  const aktion = (pfad: string) => {
    setBusy(true);
    fetch(`api/balancer/log/${pfad}`, { method: "POST" })
      .then((r) => r.json())
      .then((d) => setInfo({ ok: true, ...d }))
      .catch(() => {})
      .finally(() => setBusy(false));
  };

  const aktiv = info?.aktiv === true;
  const zeilen = info?.zeilen ?? 0;
  const dauer = aktiv && info?.start ? Math.round((Date.now() - info.start) / 1000) : 0;
  return (
    <details className="ui-karte ui-klapp">
      <summary>Diagnose-Log des Balancers{aktiv ? " (läuft)" : ""}</summary>
      <p className="ui-neben" style={{ marginBottom: 10 }}>
        Hält jeden Regelzyklus der AC-Speicher mit Zeitstempel fest: Netzabweichung, Ziele, gemeldete Leistung,
        gesendete Änderung, aktiven Speicher, Ladezustand und gelernte Grenzen. Die Aufzeichnung liegt im
        Arbeitsspeicher (bis etwa 50.000 Zeilen). Starte sie, löse den fraglichen Vorgang aus, stoppe nach ein paar
        Minuten und lade die CSV-Datei herunter.
      </p>
      {info && !info.ok && info.error && <p className="ui-fehler">{info.error}</p>}
      <div className="ui-reihe">
        <button type="button" className="ui-btn" disabled={busy} onClick={() => aktion(aktiv ? "stop" : "start")}>
          {aktiv ? "Aufzeichnung stoppen" : "Aufzeichnung starten"}
        </button>
        {zeilen > 0 && (
          <a className="ui-btn" href="api/balancer/log/csv">
            CSV herunterladen
          </a>
        )}
        {zeilen > 0 && (
          <button type="button" className="ui-btn" disabled={busy} onClick={() => aktion("clear")}>
            Log leeren
          </button>
        )}
        <span className="ui-neben">
          {aktiv ? `läuft seit ${dauer} s, ` : ""}
          {zeilen} Zeilen aufgezeichnet
        </span>
      </div>
    </details>
  );
}
