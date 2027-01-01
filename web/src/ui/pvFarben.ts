// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Eine Farbe je PV-Anlage, auf allen Seiten dieselbe. Sie hängt an der Verbindung. Eine Anlage aus den PV-Anlagendaten
// bekommt die Farbe der Verbindung, die ihr dort zugeordnet ist.
export const PV_FARBEN = ["#f2b01e", "#c97f0a", "#f9d77e", "#4d3512", "#a35c00", "#fbe7b0", "#7a4a12", "#e08f2c"];

// Jeder PV-Anlage ihre feste Farbe geben, auf allen Seiten dieselbe.
export function pvFarben(
  quellen: string[],
  anlagen: Array<{ id: string; sourceIds?: string[] }> = [],
): Map<string, string> {
  const ids = [...new Set(quellen)];
  const farben = new Map(ids.map((id, i) => [id, PV_FARBEN[i % PV_FARBEN.length]]));
  const vergeben = new Set<string>();
  let anzahl = ids.length;
  for (const a of anlagen) {
    const q = a.sourceIds?.find((s) => farben.has(s) && !vergeben.has(s));
    if (q) vergeben.add(q);
    if (!farben.has(a.id)) farben.set(a.id, q ? farben.get(q)! : PV_FARBEN[anzahl++ % PV_FARBEN.length]);
  }

  return farben;
}
