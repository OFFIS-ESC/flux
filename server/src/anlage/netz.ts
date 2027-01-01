// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Was die Netzsteuerung aus Gebäude & Anlagen übernimmt: welche Geräte die Steuerbox begrenzt, die zugesicherte
// Mindestleistung und die Nennleistung der Wechselrichter. Zugeordnet wird nur über Quellen und Häkchen, die der Nutzer
// selbst gesetzt hat.
import { aktiv, teil, type Anlage, type Art, type Teil } from "./modell.js";
import { bestaetigt, teilZu } from "./stand.js";

export const BEZIEHT: Art[] = ["waermepumpe", "heizstab", "klima", "wallbox", "batterie"];
export const SPEIST: Art[] = ["pv", "wechselrichter"];

export interface Netzvorgabe {
  box: boolean;
  mindestW: number | null;
  bezug: Teil[];
  einspeisung: Teil[];
}

// Was die Steuerboxen im bestätigten Modell begrenzen, getrennt nach Bezug und Einspeisung. mindestW in Watt.
export function netzvorgabe(a: Anlage | null = bestaetigt()): Netzvorgabe {
  const boxen = (a ? aktiv(a) : []).filter((t) => t.art === "steuerbox" && t.status === "betrieb");
  const ziele = (arten: Art[], ausser: string) =>
    [...new Set(boxen.filter((b) => b.werte.begrenzt !== ausser).flatMap((b) => b.ziele.map((z) => z.zu)))].flatMap(
      (id) => {
        const t = teil(a!, id);
        return t && t.status === "betrieb" && arten.includes(t.art) ? [t] : [];
      },
    );

  const mindest = boxen
    .filter((b) => b.werte.begrenzt !== "einspeisung")
    .map((b) => b.werte.mindest)
    .filter((x): x is number => typeof x === "number" && x > 0);
  return {
    box: boxen.length > 0,
    mindestW: mindest.length ? Math.round(mindest.reduce((x, y) => x + y, 0) * 1000) : null,
    bezug: ziele(BEZIEHT, "einspeisung"),
    einspeisung: ziele(SPEIST, "bezug"),
  };
}

// Welches Gerät ist der Wechselrichter der Netzsteuerung, und wie viel leistet er? Hängt die PV-Anlage an einem eigenen
// Wechselrichter, gilt dessen Leistung, aber nur, wenn keine zweite Anlage daran hängt.
export interface WrAusAnlage {
  teil: string;
  name: string;
  status: Teil["status"];
  nennW: number | null;
}

// Gerät und Nennleistung (W) zu einer Quelle. null, wenn sie im Modell keine Einspeisung ist.
export function wechselrichterAus(sourceId: string | undefined, a: Anlage | null = bestaetigt()): WrAusAnlage | null {
  const t = a && sourceId ? teilZu(a, sourceId) : undefined;
  if (!a || !t || !SPEIST.includes(t.art)) return null;
  const eigen = t.ziele.map((z) => teil(a, z.zu)).find((x) => x?.art === "wechselrichter");
  const allein = eigen && aktiv(a).filter((x) => x.art === "pv" && x.ziele.some((z) => z.zu === eigen.id)).length === 1;
  const kw = t.art === "pv" ? (t.werte.wrleistung ?? (allein ? eigen.werte.leistung : undefined)) : t.werte.leistung;
  return {
    teil: t.id,
    name: t.name,
    status: t.status,
    nennW: typeof kw === "number" && kw > 0 ? Math.round(kw * 1000) : null,
  };
}
