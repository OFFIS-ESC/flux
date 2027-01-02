// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Das gespeicherte Anlagenmodell und was Auswertungen daraus brauchen. Diese Datei hängt nur an der Datenbank, damit
// auch die Rechenteile sie lesen können. Gefragt wird das Modell erst, wenn der Nutzer es bestätigt hat.

import * as db from "../db.js";
import { RAEUME, aktiv, lesAnlage, teil, type Anlage, type Teil } from "../gemeinsam/anlage/modell.js";

let cache: { roh: string; a: Anlage | null } | null = null;

// Gespeichertes Modell, auch ein unfertiges. null, wenn noch keins angelegt ist.
export function ladeAnlage(): Anlage | null {
  const gespeichert = db.getSettingRaw("anlage");
  if (!gespeichert) return null;
  if (cache?.roh !== gespeichert) {
    let a: Anlage | null = null;
    try {
      a = lesAnlage(JSON.parse(gespeichert));
    } catch {
      /* unlesbar wie nicht vorhanden */
    }

    cache = { roh: gespeichert, a };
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
export function versorgt(anlage: Anlage, erzeuger: Teil): { heizung: boolean; warmwasser: boolean } | null {
  const gesehen = new Set<string>();
  const out = { heizung: false, warmwasser: false };
  const ziele = [...erzeuger.ziele];
  while (ziele.length) {
    const ziel = ziele.pop()!;
    if (ziel.zu === RAEUME) {
      out.heizung = true;
      continue;
    }
    if (gesehen.has(ziel.zu)) continue;
    gesehen.add(ziel.zu);
    const zielteil = teil(anlage, ziel.zu);
    if (!zielteil || zielteil.status !== "betrieb") continue;
    if (zielteil.art === "heizkreis" || zielteil.art === "raum") {
      out.heizung = true;
    } else if (
      zielteil.art === "zapfstellen" ||
      (zielteil.art === "speicher" && zielteil.werte.inhalt !== "heizung" && zielteil.werte.inhalt !== "eis")
    ) {
      out.warmwasser = true;
    }

    ziele.push(...zielteil.ziele);
  }

  return out.heizung || out.warmwasser ? out : null;
}

// Verbindungen der Speicher, die ein Gerät lädt.
export const geladeneSpeicher = (a: Anlage, t: Teil): string[] =>
  t.ziele.flatMap((z) => {
    const s = teil(a, z.zu);
    return s?.art === "speicher" ? (s.quellen ?? []) : [];
  });
