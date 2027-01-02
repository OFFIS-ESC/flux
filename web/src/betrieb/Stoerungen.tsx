// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Anzeige von Störungen: kurze Meldung auf der Gesamtansicht, Einzelheiten auf der Statusseite.

import { useEffect, useState } from "react";
import type { Stoerung } from "../types";
import { Hinweisbox, Karte, Klappzeile, Werteliste, type Rueckmeldung } from "../ui/Bausteine";
import { sende } from "../rahmen/server";
import { darf, darfSeite } from "../rahmen/rechte";

const zeit = (ms: number) => {
  const d = new Date(ms);
  const heute = d.toDateString() === new Date().toDateString();
  return heute
    ? `${d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })} Uhr`
    : `${d.toLocaleString("de-DE", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })} Uhr`;
};

const FARBE = { fehler: "#c62f26", warnung: "#c77f14" };

const SEITE: Record<string, string> = {
  automatisierung: "Zu den Regeln",
  eebus: "Zur Netzsteuerung",
  senken: "Zu den Senken",
  quellen: "Zu den Quellen",
  "wp-steuerung": "Zur Steuerung der Wärmepumpe",
  "wp-fahrplan": "Zum Fahrplan",
  benachrichtigungen: "Zu den Benachrichtigungen",
  boersenstrompreis: "Zum Börsenstrompreis",
  anlage: "Zu Gebäude & Anlagen",
  datenverwaltung: "Zur Datenverwaltung",
  spritpreise: "Zu den Spritpreisen",
  elektroauto: "Zum Elektroauto",
  zugangskontrolle: "Zur Zugangskontrolle",
};

// Gesamtansicht: das Wichtigste in einem Satz, Einzelheiten stehen unter Status.
export function StoerungsBanner({ alle }: { alle: Stoerung[] }) {
  const stoerungen = alle.filter((s) => !s.stumm);
  if (!stoerungen.length) return null;
  return (
    <section className={`up-banner warnung${stoerungen[0].stufe === "fehler" ? " schwer" : ""}`} aria-label="Störungen">
      {stoerungen.slice(0, 2).map((s) => (
        <p key={s.id}>
          <b>{s.titel}.</b> {s.folge}
        </p>
      ))}
      <div className="ui-reihe">
        <a className="ui-btn" href="#/status">
          {stoerungen.length > 2 ? `Alle ${stoerungen.length} Störungen ansehen` : "Was tun?"}
        </a>
      </div>
    </section>
  );
}

// Alle Störungen mit Rat und der Möglichkeit, Nachrichten dazu stumm zu schalten.
export function StoerungsKarte({ alle, melde }: { alle: Stoerung[]; melde: (m: Rueckmeldung) => void }) {
  const [zeigeStumme, setZeigeStumme] = useState(false);
  const laut = alle.filter((s) => !s.stumm);
  const stumm = alle.filter((s) => s.stumm);
  if (!alle.length) return null;
  const tue = async (pfad: string, body: object) => {
    const r = await sende(pfad, body);
    if (!r.ok) melde({ ok: false, text: `Nicht ausgeführt: ${r.error}` });
  };

  const zeile = (stoerung: Stoerung) => (
    <Klappzeile
      key={stoerung.id}
      punkt={FARBE[stoerung.stufe]}
      name={stoerung.titel}
      ruht={stoerung.stumm}
      neben={stoerung.ereignis ? zeit(stoerung.zuletzt) : `seit ${zeit(stoerung.seit)}`}
    >
      <p className="st-text">{stoerung.folge}</p>
      {stoerung.tun && (
        <p className="st-text">
          <b>Das hilft:</b> {stoerung.tun}
        </p>
      )}
      <Werteliste
        zeilen={[
          !!stoerung.detail && ["Meldung", stoerung.detail],
          !!stoerung.ereignis &&
            stoerung.anzahl > 1 && ["Aufgetreten", `${stoerung.anzahl}-mal, zuerst ${zeit(stoerung.seit)}`],
        ]}
      />
      <div className="ui-reihe ui-abstand">
        {stoerung.seite && SEITE[stoerung.seite] && darfSeite(stoerung.seite) && (
          <a className="ui-btn" href={`#/${stoerung.seite}`}>
            {SEITE[stoerung.seite]}
          </a>
        )}
        {stoerung.ereignis && darf("bedienen") && (
          <button type="button" className="ui-btn" onClick={() => tue("api/stoerungen/erledigt", { id: stoerung.id })}>
            Erledigt
          </button>
        )}
        {darf("verwalten") && (
          <button
            type="button"
            className="ui-btn"
            onClick={() => tue("api/stoerungen/stumm", { id: stoerung.id, an: !stoerung.stumm })}
          >
            {stoerung.stumm ? "Wieder melden" : "Nicht mehr melden"}
          </button>
        )}
      </div>
    </Klappzeile>
  );

  return (
    <Karte titel="Störungen" zusatz={laut.length ? undefined : "keine"}>
      {laut.map(zeile)}
      {stumm.length > 0 && (
        <button type="button" className="ui-btn ui-abstand" onClick={() => setZeigeStumme(!zeigeStumme)}>
          {zeigeStumme ? "Stummgeschaltete ausblenden" : `${stumm.length} stummgeschaltete anzeigen`}
        </button>
      )}
      {zeigeStumme && stumm.map(zeile)}
    </Karte>
  );
}

// Reißt die Verbindung ab, bleiben die letzten Werte stehen. Das muss man sehen.
export function Verbindung({ connected, stand }: { connected: boolean; stand: string }) {
  const [weg, setWeg] = useState(false);
  useEffect(() => {
    if (connected) {
      setWeg(false);
      return;
    }
    const t = setTimeout(() => setWeg(true), 6000);
    return () => clearTimeout(t);
  }, [connected]);

  return weg ? (
    <div className="st-getrennt">
      <Hinweisbox art="fehler">
        <b>Keine Verbindung zu FLUX.</b> Alle Werte sind von {stand.slice(0, 5)} Uhr. Die Seite verbindet sich von
        selbst wieder.
      </Hinweisbox>
    </div>
  ) : null;
}
