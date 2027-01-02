// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Andere Hauszentralen: gemeinsame Bausteine für „Quellen“ und „Senken“ und der Stand aller drei.

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { type Rueckmeldung, Schalter } from "../ui/Bausteine";
import type { Erklaerung } from "../ui/Fehlerhinweis";
import { sende } from "../rahmen/server";
import { SYSTEMNAME, type SystemArt } from "../../../server/src/gemeinsam/systeme/ausdruck";

export type Melde = (m: Rueckmeldung) => void;
export type RestSystem = Exclude<SystemArt, "homeassistant">;

export interface Richtung {
  an: boolean;
  verbunden: boolean;
  fehler: Erklaerung | null;
}

export interface Kurz {
  art: SystemArt;
  quellen: number;
  lesen: Richtung;
  senden: Richtung;
}

// Kurzer Stand aller drei Systeme, alle fünf Sekunden neu.
export function useSysteme(): { l: Kurz[] | null; lade: () => void } {
  const [kurzformen, setKurzformen] = useState<Kurz[] | null>(null);
  const lade = useCallback(() => {
    fetch("api/systeme")
      .then((r) => r.json())
      .then((j) => {
        if (Array.isArray(j.systeme)) setKurzformen(j.systeme);
      })
      .catch(() => {
        /* die Seite zeigt den Ausfall schon an */
      });
  }, []);

  useEffect(() => {
    lade();
    const t = setInterval(lade, 5000);
    return () => clearInterval(t);
  }, [lade]);

  return { l: kurzformen, lade };
}

// Farbe des Punkts vor einem System: grau aus, grün verbunden, rot gestört.
export const farbe = (r: Richtung): string => (!r.an ? "var(--c-linie)" : r.verbunden ? "#2e8b57" : "#c62f26");

export interface GeraetZeile {
  id: string;
  name: string;
  art: string;
  raum: string | null;
  da: boolean;
  an: boolean;
  zaehler: string[];
  werte: number;
}

export interface Funktion {
  id: string;
  gruppe: string;
  name: string;
  hinweis: string | null;
  frei: boolean;
  gesendet: boolean;
}

export type Letzter = { zeit: number; name: string; wert: string; ok: boolean; error?: string } | null;

export interface RestStand {
  art: RestSystem;
  demo: boolean;
  zugang: {
    adresse: string;
    benutzer: string;
    lesen: boolean;
    senden: boolean;
    ohne: string[];
    bedienung: string[];
    passwortGesetzt: boolean;
    tokenGesetzt: boolean;
  };
  lesen: Richtung & { version: string | null; entitaeten: number };
  senden: Richtung & { geraete: GeraetZeile[]; bedienung: Funktion[]; letzter: Letzter };
}

// Stand und Einstellungen von ioBroker oder openHAB.
export function useRest(art: RestSystem) {
  const [stand, setStand] = useState<RestStand | null>(null);
  const [busy, setBusy] = useState(false);
  const PFAD = `api/systeme/${art}`;
  const lade = useCallback(() => {
    fetch(PFAD)
      .then((r) => r.json())
      .then((j) => {
        if (j?.zugang) setStand(j);
      })
      .catch(() => {
        /* nächster Versuch folgt */
      });
  }, [PFAD]);

  useEffect(() => {
    lade();
    const t = setInterval(lade, 5000);
    return () => clearInterval(t);
  }, [lade]);

  const rufe = async (pfad: string, body: object): Promise<any> => {
    setBusy(true);
    const r = await sende(`${PFAD}${pfad}`, body);
    setBusy(false);
    if (r.ok && r.zugang) setStand(r);
    return r;
  };

  return { d: stand, busy, rufe, setD: setStand };
}

// Abschnitt zum Aufklappen innerhalb eines Eintrags.
export function Block({
  titel,
  rechts,
  info,
  auf,
  children,
}: {
  titel: ReactNode;
  rechts?: ReactNode;
  info?: ReactNode;
  auf?: boolean;
  children?: ReactNode;
}) {
  return (
    <details className="qu-mehr" open={auf || undefined}>
      <summary>
        {titel}
        {rechts && <span className="sy-rechts">{rechts}</span>}
      </summary>
      {info && <div className="ui-neben">{info}</div>}
      {children}
    </details>
  );
}

// Verweis auf den Eintrag eines Systems, auch von derselben Seite aus.
const MERKER = "fluxSystem";

// Link, der die Seite öffnet und den Eintrag aufklappt.
export function SystemLink({
  art,
  seite = "quellen",
  children,
}: {
  art: SystemArt;
  seite?: "quellen" | "senken";
  children?: ReactNode;
}) {
  return (
    <a
      href={`#/${seite}`}
      onClick={() => {
        window.sessionStorage.setItem(MERKER, art);
        window.dispatchEvent(new Event(MERKER));
      }}
    >
      {children ?? SYSTEMNAME[art]}
    </a>
  );
}

// Welcher Eintrag soll offen sein? Gilt für den letzten Klick auf einen SystemLink.
export function useAufgerufen(): { art: SystemArt | null; n: number } {
  const [auswahl, setAuswahl] = useState<{ art: SystemArt | null; n: number }>({ art: null, n: 0 });
  useEffect(() => {
    const nimm = () => {
      const a = window.sessionStorage.getItem(MERKER) as SystemArt | null;
      if (!a) return;
      window.sessionStorage.removeItem(MERKER);
      setAuswahl((y) => ({ art: a, n: y.n + 1 }));
    };

    nimm();
    window.addEventListener(MERKER, nimm);
    return () => window.removeEventListener(MERKER, nimm);
  }, []);

  return auswahl;
}

// Auswahl der gesendeten Geräte. Das Haus selbst geht immer mit.
export function GesendeteGeraete({
  zeilen,
  name,
  busy,
  onWahl,
}: {
  zeilen: GeraetZeile[];
  name: string;
  busy: boolean;
  onWahl: (g: GeraetZeile, an: boolean) => void;
}) {
  return (
    <Block titel="Gesendete Geräte" rechts={`${zeilen.filter((g) => g.an).length} von ${zeilen.length}`}>
      <p className="ui-neben">
        Bindest du ein Gerät in {name} schon direkt an, schalte es hier aus, sonst taucht es dort doppelt auf.
      </p>
      {zeilen.map((geraetZeile) => (
        <div key={geraetZeile.id} className="ui-wahlzeile ha-zeile">
          <div>
            <b>{geraetZeile.name}</b>
            <div className="ui-neben">
              {[
                geraetZeile.art,
                geraetZeile.raum,
                geraetZeile.zaehler.length ? `Zähler: ${geraetZeile.zaehler.join(", ")}` : null,
                geraetZeile.da ? null : "liefert gerade nichts",
              ]
                .filter(Boolean)
                .join(" · ")}
            </div>
          </div>
          {geraetZeile.id !== "haus" && (
            <Schalter
              aktiv={geraetZeile.an}
              label={`${geraetZeile.name} senden`}
              disabled={busy}
              onChange={(v) => onWahl(geraetZeile, v)}
            />
          )}
        </div>
      ))}
    </Block>
  );
}

// Freigabe der einzelnen Funktionen, je Gerät ein aufklappbarer Block.
export function Bedienung({
  funktionen,
  letzter,
  name,
  busy,
  onWahl,
}: {
  funktionen: Funktion[];
  letzter: Letzter;
  name: string;
  busy: boolean;
  onWahl: (f: Funktion, frei: boolean) => void;
}) {
  const gruppen = [...new Set(funktionen.map((f) => f.gruppe))];
  const freigegeben = funktionen.filter((f) => f.frei).length;
  return (
    <Block titel={`FLUX aus ${name} bedienen`} rechts={freigegeben ? `${freigegeben} frei` : "gesperrt"}>
      <p className="ui-neben">
        Gib nur frei, was du brauchst. Wer in {name} angemeldet ist, kann diese Funktionen nutzen, auch ohne das
        Passwort von FLUX. Es gelten dieselben Grenzen wie in FLUX. Türschlösser und die Alarmanlage lassen sich nicht
        freigeben.
      </p>
      {letzter && (
        <p className="ui-neben">
          Letzter Befehl {new Date(letzter.zeit).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}{" "}
          Uhr: {letzter.name}, {letzter.wert}
          {letzter.ok ? "" : `. Nicht ausgeführt: ${letzter.error}`}
        </p>
      )}
      {gruppen.map((gruppe) => {
        const zugehoerige = funktionen.filter((f) => f.gruppe === gruppe);
        const frei = zugehoerige.filter((f) => f.frei).length;
        return (
          <details key={gruppe} className="qu-mehr">
            <summary>
              {gruppe}
              {frei > 0 && ` (${frei} frei)`}
            </summary>
            {!zugehoerige[0].gesendet && (
              <p className="ui-neben">Dieses Gerät wird nicht gesendet. Schalte es unter „Gesendete Geräte“ ein.</p>
            )}
            {zugehoerige.map((f) => (
              <div key={f.id} className="ui-wahlzeile ha-zeile">
                <div>
                  <b>{f.name}</b>
                  {f.hinweis && <div className="ui-neben">{f.hinweis}</div>}
                </div>
                <Schalter aktiv={f.frei} label={`${f.name} freigeben`} disabled={busy} onChange={(v) => onWahl(f, v)} />
              </div>
            ))}
          </details>
        );
      })}
      {!funktionen.length && (
        <div className="ui-leer">Es gibt noch nichts zu bedienen. Schaltbare Quellen und Regeln erscheinen hier.</div>
      )}
    </Block>
  );
}
