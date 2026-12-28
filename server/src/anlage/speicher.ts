// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Gespeichertes Anlagenmodell. Solange der Nutzer nichts bestätigt hat, gilt der Entwurf aus seinen Quellen.
// Auswertungen lesen das Modell noch nicht, sie arbeiten weiter mit den Quellen.

import * as db from "../db.js";
import { getEebusState } from "../eebus.js";
import { getSources } from "../poller.js";
import { loadPvAnlagen } from "../pvanlagen.js";
import { heizRaeume } from "../raeume.js";
import { leiteAb } from "./ableiten.js";
import { fehlende, lesAnlage, type Anlage, type Teil } from "./modell.js";

const SCHLUESSEL = "anlage";
export function ladeAnlage(): Anlage | null { const r = db.getSettingRaw(SCHLUESSEL); if (!r) return null; try { return lesAnlage(JSON.parse(r)); } catch { return null; } }
export function speichereAnlage(roh: unknown): Anlage { const a = lesAnlage(roh); db.setSettingRaw(SCHLUESSEL, JSON.stringify(a)); return a; }
export const entwurf = (): Anlage => leiteAb(getSources(), loadPvAnlagen(), heizRaeume().map((r) => ({ name: r.name, ventil: r.ventil, geraete: r.geraete })), getEebusState().enabled && !!getEebusState().steuerboxSki);
// `neu`: Geräte, die seit dem Speichern als Quelle dazugekommen sind und noch keinen Baustein haben.
export function anlageStand(): { anlage: Anlage; gespeichert: boolean; neu: Teil[]; quellen: Array<{ id: string; label: string }> } {
  const g = ladeAnlage(), e = entwurf(), quellen = getSources().map((s) => ({ id: s.id, label: s.label }));
  return g ? { anlage: g, gespeichert: true, neu: fehlende(g, e), quellen } : { anlage: e, gespeichert: false, neu: [], quellen };
}
