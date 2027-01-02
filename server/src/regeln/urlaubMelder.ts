// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Verbindet Regeln und Urlaubsmodus, ohne dass sich die beiden Module gegenseitig laden müssen.
export const urlaubMelder: { laeuft: () => boolean } = { laeuft: () => false };

// Beginn und Ende stehen als Tag („2026-07-12“, der ganze Tag zählt mit) oder mit Uhrzeit („2026-07-12T14:00“).
const alsZeit = (t: string, ende: boolean): number => {
  if (t.length > 10) return new Date(t).getTime();
  const d = new Date(`${t}T00:00`);
  if (ende) d.setDate(d.getDate() + 1);
  return d.getTime();
};

// Vor, während oder nach dem Urlaub?
export function urlaubsPhase(
  start: string | null | undefined,
  ende: string | null | undefined,
  jetztMs: number,
): "geplant" | "laeuft" | "vorbei" {
  if (ende && jetztMs >= alsZeit(ende, true)) return "vorbei";
  return start && jetztMs < alsZeit(start, false) ? "geplant" : "laeuft";
}

// Der letzte Moment liegt nicht vor dem ersten?
export const zeitraumPasst = (start: string, ende: string): boolean => alsZeit(ende, true) > alsZeit(start, false);

// Zeitpunkt in der üblichen Schreibweise.
export const urlaubsZeit = (t: string): string => {
  const [d, u] = t.split("T");
  return `${d.split("-").reverse().map(Number).join(".")}${u ? `, ${u} Uhr` : ""}`;
};
