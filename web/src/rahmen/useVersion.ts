// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Lädt die Anwendungsversion einmal vom Server (/api/version) und cached sie
// modulweit, damit mehrere Aufrufer nicht mehrfach anfragen.

import { useEffect, useState } from "react";
import { darf } from "./rechte";

let cached: string | null = null,
  demo = false,
  port = 0;

const listeners = new Set<(v: string) => void>();

// Version des laufenden Servers.
export function useVersion(): string {
  const [version, setVersion] = useState<string>(cached ?? "");
  useEffect(() => {
    if (cached) {
      setVersion(cached);
      return;
    }
    const onVal = (v: string) => setVersion(v);
    listeners.add(onVal);
    if (listeners.size === 1) {
      fetch("api/version")
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          cached = j?.version ?? "";
          demo = j?.demo === true;
          port = j?.port ?? 0;
          for (const l of listeners) l(cached as string);
        })
        .catch(() => {
          /* ignore */
        });
    }

    return () => {
      listeners.delete(onVal);
    };
  }, []);

  return version;
}

// Läuft FLUX mit dem erfundenen Beispielhaus?
export function useDemo(): boolean {
  return useVersion() !== "" && demo;
}

// Adresse, unter der andere Geräte FLUX direkt erreichen. In der Seitenleiste von Home Assistant
// steht im Browser dessen Adresse, dort hilft nur der Port von FLUX weiter.
export function useDirekt(): string {
  useVersion();
  const { origin, hostname, pathname } = window.location;
  return pathname === "/" || !port ? origin : `http://${hostname}:${port}`;
}

// Gibt es eine neuere Version, und läuft gerade ein Update? Alle Stellen, die das
// anzeigen, teilen sich einen Stand. Während eines Updates wird öfter nachgefragt.
export interface UpdateLauf {
  schritt: "laden" | "pruefen" | "entpacken" | "bauen" | "umschalten";
  version: string | null;
  anteil: number | null;
}

export interface UpdateStand {
  aktuell: string;
  neueste: string | null;
  verfuegbar: boolean;
  url: string;
  notizen: string;
  datum: string | null;
  geprueft: string | null;
  fehler: string | null;
  an: boolean;
  nachts: boolean;
  nachtsUhr: number;
  art: "homeassistant" | "container" | "direkt";
  paket: boolean;
  ausgeblendet: boolean;
  einspielen: {
    moeglich: boolean;
    hindernis: "container" | "starter" | "passwort" | null;
    lauf: UpdateLauf | null;
    fehler: string | null;
    ergebnis: { ok: boolean; von: string; nach: string; am: string; grund?: string } | null;
  };
}

let update: UpdateStand | null = null,
  uhr = 0;

const hoerer = new Set<() => void>();

function setzeUpdate(s: UpdateStand): void {
  // Läuft eine andere Version als beim Öffnen der Seite, muss auch die Oberfläche neu geladen werden.
  if (update && update.aktuell !== s.aktuell) {
    window.location.reload();
    return;
  }
  update = s;
  hoerer.forEach((h) => h());
}

async function ladeUpdate(): Promise<void> {
  window.clearTimeout(uhr);
  if (!darf("verwalten")) return; // Updates sehen nur Verwalter
  try {
    const r = await fetch("api/update");
    const j = r.ok ? await r.json() : null;
    if (j?.einspielen) setzeUpdate(j);
  } catch {
    /* startet gerade neu */
  }

  window.clearTimeout(uhr);
  if (hoerer.size) uhr = window.setTimeout(ladeUpdate, update?.einspielen.lauf ? 1500 : 60_000);
}

// Stand der Suche nach Updates, auf allen Seiten derselbe.
export function useUpdate(): [UpdateStand | null, (s: UpdateStand) => void] {
  const [, neu] = useState(0);
  useEffect(() => {
    const zeichneNeu = () => neu((n) => n + 1);
    hoerer.add(zeichneNeu);
    if (hoerer.size === 1) {
      void ladeUpdate();
    } else {
      zeichneNeu();
    }

    return () => {
      hoerer.delete(zeichneNeu);
      if (!hoerer.size) window.clearTimeout(uhr);
    };
  }, []);

  return [
    update,
    (s) => {
      setzeUpdate(s);
      if (s.einspielen.lauf) {
        window.clearTimeout(uhr);
        uhr = window.setTimeout(ladeUpdate, 800);
      }
    },
  ];
}

// Stand der Suche nach Updates neu laden.
export const updateNeuLaden = () => ladeUpdate();
