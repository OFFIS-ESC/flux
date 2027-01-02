// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.
// Verbindet sich per Server-Sent Events mit dem Backend und liefert
// den jeweils aktuellen State live. Reconnectet automatisch.

import { useEffect, useRef, useState } from "react";
import type { FullState } from "../types";

// Aktueller Zustand des Servers. Nur einmal verwenden, App.tsx reicht ihn weiter.
export function useLiveState(): {
  state: FullState | null;
  connected: boolean;
  attempts: number; // Anzahl fehlgeschlagener Verbindungsversuche
} {
  const [state, setState] = useState<FullState | null>(null);
  const [connected, setConnected] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const esRef = useRef<EventSource | null>(null);

  useEffect(() => {
    let closed = false;

    function connect() {
      const strom = new EventSource("api/stream");
      esRef.current = strom;

      strom.onopen = () => {
        setConnected(true);
        setAttempts(0);
      };
      strom.onmessage = (ev) => {
        try {
          setState(JSON.parse(ev.data));
        } catch {
          /* ignorieren */
        }
      };

      strom.onerror = () => {
        setConnected(false);
        setAttempts((n) => n + 1);
        strom.close();
        window.dispatchEvent(new Event("fluxstromweg")); // Anmeldung prüfen
        if (!closed) setTimeout(connect, 2000); // Reconnect
      };
    }

    connect();
    return () => {
      closed = true;
      esRef.current?.close();
    };
  }, []);

  return { state, connected, attempts };
}

// Hilfsfunktion: POST an eine Aktions-Route
export async function action(path: string): Promise<void> {
  await fetch(`api/${path}`, { method: "POST" });
}
