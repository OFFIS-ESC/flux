// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Gespeichertes Anlagenmodell. Solange der Nutzer nichts bestätigt hat, gilt der Entwurf aus seinen Quellen.
// Was Auswertungen aus dem bestätigten Modell lesen, steht in stand.ts.

import * as db from "../db.js";
import { getEebusState } from "../eebus.js";
import { getSources } from "../poller.js";
import { loadPvAnlagen } from "../pvanlagen.js";
import { heizRaeume } from "../raeume.js";
import { leiteAb } from "./ableiten.js";
import { ladeAnlage } from "./stand.js";
import { lesAnlage, vorschlaege, type Anlage, type Vorschlag } from "./modell.js";

const SCHLUESSEL = "anlage";
export { ladeAnlage };
export function speichereAnlage(roh: unknown): Anlage { const a = lesAnlage(roh); db.setSettingRaw(SCHLUESSEL, JSON.stringify(a)); return a; }
export const entwurf = (auchInaktive = false): Anlage => leiteAb(getSources(), loadPvAnlagen(), heizRaeume().map((r) => ({ name: r.name, ventil: r.ventil, geraete: r.geraete })), getEebusState().enabled && !!getEebusState().steuerboxSki, auchInaktive);
// `neu`: Geräte, die seit dem Speichern als Quelle dazugekommen sind und noch keinen Baustein haben. Auch abgeschaltete zählen, denn das
// Gerät steht ja trotzdem im Haus.
export function anlageStand(): { anlage: Anlage; gespeichert: boolean; neu: Vorschlag[]; quellen: Array<{ id: string; label: string }> } {
  const g = ladeAnlage(), quellen = getSources().map((s) => ({ id: s.id, label: s.label }));
  return g ? { anlage: g, gespeichert: true, neu: vorschlaege(g, entwurf(true), new Set(getSources().filter((s) => s.enabled !== false).map((s) => s.id))).sort((x, y) => Number(!!x.inaktiv) - Number(!!y.inaktiv)), quellen } : { anlage: entwurf(), gespeichert: false, neu: [], quellen };
}
