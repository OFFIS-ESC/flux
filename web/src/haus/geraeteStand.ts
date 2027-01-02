// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Stand und Bedienung der Geräte aus server/src/geraete/bausteine. Kacheln, Statusseite und Regeln bauen darauf auf.
import { beschreibungZu } from "../../../server/src/geraete/bausteine/beschreibungen";
import type { Messpunkt, Wert } from "../../../server/src/geraete/bausteine/schnittstelle";
import { messwertText } from "../ui/chartUtils";

export interface GeraeteStand {
  sourceId: string;
  rolle: string;
  label: string;
  ok: boolean;
  fehler?: string;
  werte: Record<string, Wert | undefined>;
}

// Geräte, die FLUX allein aus ihrer Beschreibung bedient. Die anderen haben eigene Kacheln und Regeln.
export const allgemeine = (geraete: GeraeteStand[]) =>
  geraete.filter((g) => {
    const b = beschreibungZu(g.rolle);
    return b && !b.eigeneBedienung;
  });

// Messwert als Text, wie ihn die Beschreibung vorsieht. undefined, wenn er fehlt oder ausgeblendet ist.
export function punktText(punkt: Messpunkt, roh: Wert | undefined): string | undefined {
  const wert = roh == null ? undefined : punkt.zeige ? punkt.zeige(roh) : roh;
  return wert == null ? undefined : messwertText(wert, punkt.einheit ?? "", 0);
}

// Erster Schalter eines Geräts: Schlüssel des Befehls und aktueller Zustand.
export function hauptschalter(geraet: GeraeteStand) {
  const treffer = Object.entries(beschreibungZu(geraet.rolle)?.befehle ?? {}).find(([, b]) => b.art === "schalter");
  if (!treffer) return null;
  const an = geraet.ok ? geraet.werte[treffer[1].punkt] : undefined;
  return { befehl: treffer[0], name: treffer[1].name, an: typeof an === "boolean" ? an : null };
}
