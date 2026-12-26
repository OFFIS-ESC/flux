// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import { useEffect, useState } from "react";

// Lädt die Anwendungsversion einmal vom Server (/api/version) und cached sie
// modulweit, damit mehrere Aufrufer nicht mehrfach anfragen.
let cached: string | null = null;
const listeners = new Set<(v: string) => void>();

export function useVersion(): string {
  const [version, setVersion] = useState<string>(cached ?? "");
  useEffect(() => {
    if (cached) { setVersion(cached); return; }
    const onVal = (v: string) => setVersion(v);
    listeners.add(onVal);
    if (listeners.size === 1) {
      fetch("/api/version")
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          cached = j?.version ?? "";
          for (const l of listeners) l(cached as string);
        })
        .catch(() => { /* ignore */ });
    }
    return () => { listeners.delete(onVal); };
  }, []);
  return version;
}

// Gibt es eine neuere Version? Der Server fragt einmal am Tag bei GitHub nach.
export interface UpdateStand { aktuell: string; neueste: string | null; verfuegbar: boolean; url: string; notizen: string; datum: string | null; geprueft: string | null; fehler: string | null; an: boolean; art: "container" | "direkt" }
export function useUpdate(): [UpdateStand | null, (s: UpdateStand) => void] {
  const [stand, setStand] = useState<UpdateStand | null>(null);
  useEffect(() => { let ab = false; fetch("/api/update").then((r) => (r.ok ? r.json() : null)).then((j) => { if (!ab && j?.aktuell) setStand(j); }).catch(() => {}); return () => { ab = true; }; }, []);
  return [stand, setStand];
}
