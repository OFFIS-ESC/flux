// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Das gespeicherte Anlagenmodell und was Auswertungen daraus brauchen. Diese Datei hängt nur an der Datenbank, damit
// auch die Rechenteile sie lesen können. Gefragt wird das Modell erst, wenn der Nutzer es bestätigt hat.

import * as db from "../db.js";
import { RAEUME, aktiv, lesAnlage, teil, type Anlage, type Teil } from "./modell.js";

let cache: { roh: string; a: Anlage | null } | null = null;

// Gespeichertes Modell, auch ein unfertiges. null, wenn noch keins angelegt ist.
export function ladeAnlage(): Anlage | null {
  const r = db.getSettingRaw("anlage");
  if (!r) return null;
  if (cache?.roh !== r) {
    let a: Anlage | null = null;
    try {
      a = lesAnlage(JSON.parse(r));
    } catch {
      /* unlesbar wie nicht vorhanden */
    }

    cache = { roh: r, a };
  }

  return cache.a;
}

// Modell nur, wenn der Nutzer es bestätigt hat. Alles, was rechnet oder regelt, nimmt dieses.
export const bestaetigt = (): Anlage | null => {
  const a = ladeAnlage();
  return a?.bestaetigt ? a : null;
};

// Baustein zu einer Quelle. Maßgeblich ist die Zuordnung im Modell, nie der Name.
export const teilZu = (a: Anlage, quelle: string): Teil | undefined =>
  aktiv(a).find((t) => t.quellen?.includes(quelle));

// Was erreicht die Wärme eines Geräts, auch über Speicher und Frischwasserstation hinweg?
// `null`, solange das Schema dazu nichts hergibt.
export function versorgt(a: Anlage, t: Teil): { heizung: boolean; warmwasser: boolean } | null {
  const gesehen = new Set<string>();
  const out = { heizung: false, warmwasser: false };
  const l = [...t.ziele];
  while (l.length) {
    const z = l.pop()!;
    if (z.zu === RAEUME) {
      out.heizung = true;
      continue;
    }
    if (gesehen.has(z.zu)) continue;
    gesehen.add(z.zu);
    const s = teil(a, z.zu);
    if (!s || s.status !== "betrieb") continue;
    if (s.art === "heizkreis" || s.art === "raum") {
      out.heizung = true;
    } else if (
      s.art === "zapfstellen" ||
      (s.art === "speicher" && s.werte.inhalt !== "heizung" && s.werte.inhalt !== "eis")
    ) {
      out.warmwasser = true;
    }

    l.push(...s.ziele);
  }

  return out.heizung || out.warmwasser ? out : null;
}

// Verbindungen der Speicher, die ein Gerät lädt.
export const geladeneSpeicher = (a: Anlage, t: Teil): string[] =>
  t.ziele.flatMap((z) => {
    const s = teil(a, z.zu);
    return s?.art === "speicher" ? (s.quellen ?? []) : [];
  });
