// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Anfragen der Oberfläche an den Server, die etwas ändern. Gelesen wird direkt mit fetch.

// Anfrage an den Server. Fehler kommen als { ok: false } zurück.
export const sende = async (pfad: string, body?: unknown, method = "POST"): Promise<any> => {
  try {
    const r = await fetch(pfad, {
      method,
      ...(body !== undefined ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
    });
    const j = await r.json().catch(() => null);
    if (r.ok && j?.ok !== false) return j ?? { ok: true };
    return { ...j, ok: false, error: j?.error ?? j?.results?.find((x: any) => x.error)?.error ?? "unbekannter Fehler" };
  } catch {
    return { ok: false, error: "FLUX ist nicht erreichbar" };
  }
};

// Wie sende(), zeigt einen Fehlschlag aber selbst am unteren Rand an (siehe App.tsx).
// Für Stellen ohne eigene Rückmeldung, etwa Kacheln.
export const befehl = async (pfad: string, body: unknown, was: string, method = "POST"): Promise<unknown> => {
  const r = await sende(pfad, body, method);
  if (!r.ok) window.dispatchEvent(new CustomEvent("fluxmeldung", { detail: `${was}: ${r.error}` }));
  return r;
};
