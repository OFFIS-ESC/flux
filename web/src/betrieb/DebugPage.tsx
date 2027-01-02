// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Meldungen des Servers. Gespeichert werden höchstens 5000 ab einer Mindeststufe.

import { useCallback, useEffect, useState } from "react";
import {
  Hinweisbox,
  Karte,
  Klappzeile,
  Meldung,
  Schalter,
  Seite,
  Umschalter,
  type Rueckmeldung,
} from "../ui/Bausteine";
import { Formular, TextFeld, WahlFeld, speichereDatei } from "../ui/Formular";
import { isoLokal } from "../ui/zeitraum";
import { sende } from "../rahmen/server";

interface Eintrag {
  id: number;
  ts: string;
  level: number;
  source: string;
  msg: string;
}

interface Daten {
  logs: Eintrag[];
  counts: Record<string, number>;
  minStoreLevel: number;
}

const STUFEN = [
  { v: 10, id: "debug", l: "Details", farbe: "#a9b6ae" },
  { v: 20, id: "info", l: "Hinweise", farbe: "#3d9142" },
  { v: 30, id: "warn", l: "Warnungen", farbe: "#c77f14" },
  { v: 40, id: "error", l: "Fehler", farbe: "#c62f26" },
];

const zeit = (s: string) =>
  new Date(s).toLocaleString("de-DE", {
    day: "numeric",
    month: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

export function DebugPage() {
  const [daten, setDaten] = useState<Daten | null>(null);
  const [fehler, setFehler] = useState(false);
  const [startstelle, setStartstelle] = useState(0);
  const [quelle, setQuelle] = useState("");
  const [suche, setSuche] = useState("");
  const [laufend, setLaufend] = useState(true);
  const [sichtbar, setSichtbar] = useState(50);
  const [meldung, setMeldung] = useState<Rueckmeldung | null>(null);
  const schliesseMeldung = useCallback(() => setMeldung(null), []);
  const lade = useCallback(async () => {
    try {
      const r = await fetch(`api/logs?min=${startstelle}&limit=2000`);
      const j = await r.json();
      if (!r.ok || !Array.isArray(j.logs)) throw new Error();
      setDaten(j);
      setFehler(false);
    } catch {
      setFehler(true);
    }
  }, [startstelle]);

  useEffect(() => {
    void lade();
    if (!laufend) return;
    const t = setInterval(lade, 4000);
    return () => clearInterval(t);
  }, [lade, laufend]);

  useEffect(() => setSichtbar(50), [startstelle, quelle, suche]);

  const tue = async (r: Promise<any>, text: string) => {
    const x = await r;
    setMeldung(x.ok ? { ok: true, text } : { ok: false, text: `Nicht ausgeführt: ${x.error}` });
    void lade();
  };

  const alle = daten?.logs ?? [];
  const suchtext = suche.trim().toLowerCase();
  const quellen = [...new Set([...alle.map((l) => l.source), quelle].filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, "de"),
  );
  const liste = alle.filter(
    (l) => (!quelle || l.source === quelle) && (!suchtext || `${l.source} ${l.msg}`.toLowerCase().includes(suchtext)),
  );
  const stufe = (l: number) => STUFEN.find((x) => x.v === l) ?? STUFEN[1];
  return (
    <Seite
      titel="Debugging"
      info={
        <p>
          Meldungen des FLUX-Servers, die neuesten zuerst. Sie helfen bei der Fehlersuche, zum Beispiel wenn eine Quelle
          keine Werte liefert.
        </p>
      }
    >
      {fehler && (
        <Hinweisbox art="fehler">
          Die Meldungen konnten nicht geladen werden.{" "}
          <button type="button" className="ui-btn" onClick={lade}>
            Erneut versuchen
          </button>
        </Hinweisbox>
      )}
      <Karte
        titel="Meldungen"
        zusatz={
          daten ? `${daten.counts.error ?? 0} Fehler, ${daten.counts.warn ?? 0} Warnungen gespeichert` : undefined
        }
      >
        <Umschalter
          label="Anzeigen"
          optionen={[
            { v: 0, l: "Alle" },
            { v: 30, l: "ab Warnung" },
            { v: 40, l: "Fehler" },
          ]}
          wert={startstelle}
          onChange={setStartstelle}
        />
        <div style={{ margin: "10px 0" }}>
          <Formular>
            <WahlFeld
              label="Bereich"
              wert={quelle}
              optionen={[["", "alle"], ...quellen.map((q) => [q, q] as [string, string])]}
              onChange={setQuelle}
            />
            <TextFeld label="Suche" wert={suche} platzhalter="Text in der Meldung" onChange={setSuche} />
          </Formular>
        </div>
        {daten && !liste.length && <div className="ui-leer">Keine passenden Meldungen.</div>}
        {liste.slice(0, sichtbar).map((l) => (
          <Klappzeile
            key={l.id}
            punkt={stufe(l.level).farbe}
            name={<span className="db-text">{l.msg}</span>}
            neben={`${zeit(l.ts)}, ${l.source}`}
          />
        ))}
        {liste.length > sichtbar && (
          <button type="button" className="ui-btn ui-abstand" onClick={() => setSichtbar(sichtbar + 200)}>
            Ältere anzeigen
          </button>
        )}
      </Karte>
      <Karte titel="Aufzeichnung">
        <div className="ui-wahlzeile">
          <div className="ui-schritt-text">Anzeige laufend aktualisieren</div>
          <Schalter aktiv={laufend} label="Anzeige laufend aktualisieren" onChange={setLaufend} />
        </div>
        {daten && (
          <Formular>
            <WahlFeld
              label="Speichern ab"
              wert={daten.minStoreLevel}
              optionen={STUFEN.map((x) => [x.v, x.l] as [number, string])}
              hinweis="„Details“ nur zur Fehlersuche wählen, dabei verdrängen viele Meldungen schnell die älteren"
              onChange={(level) => tue(sende("api/logs/level", { level }), "Einstellung gespeichert.")}
            />
          </Formular>
        )}
        <div className="ui-reihe ui-abstand">
          <button
            type="button"
            className="ui-btn"
            disabled={!liste.length}
            onClick={() =>
              speichereDatei(
                new Blob([liste.map((l) => `${l.ts}\t${stufe(l.level).id}\t${l.source}\t${l.msg}`).join("\n")], {
                  type: "text/plain",
                }),
                `flux-meldungen-${isoLokal()}.txt`,
              )
            }
          >
            Angezeigte herunterladen
          </button>
          <button
            type="button"
            className="ui-btn gefahr"
            onClick={() => {
              if (window.confirm("Alle Meldungen löschen?")) {
                void tue(sende("api/logs", undefined, "DELETE"), "Meldungen gelöscht.");
              }
            }}
          >
            Alle löschen
          </button>
        </div>
      </Karte>
      <Meldung meldung={meldung} onZu={schliesseMeldung} />
    </Seite>
  );
}
