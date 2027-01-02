// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Gespeichertes Anlagenmodell. Solange der Nutzer nichts bestätigt hat, gilt der Entwurf aus seinen Quellen.
// Was Auswertungen aus dem bestätigten Modell lesen, steht in stand.ts.

import * as db from "../db.js";
import { getEebusState } from "../strom/eebus.js";
import { getSources } from "../poller.js";
import { loadPvAnlagen } from "../strom/pvanlagen.js";
import { heizRaeume } from "../waerme/raeume.js";
import { leiteAb } from "./ableiten.js";
import { ladeAnlage } from "./stand.js";
import { mitStraengen, pvOhneTeil, uebernimmStraenge } from "./pvStraenge.js";
import { mitGeometrie, uebernimmGeometrie } from "./speicherGeometrie.js";
import { lesAnlage, vorschlaege, type Anlage, type Vorschlag } from "../gemeinsam/anlage/modell.js";

const SCHLUESSEL = "anlage";
export { ladeAnlage };

// Modell prüfen und speichern. Modulfelder bleiben draußen, sie gehören zu den PV-Anlagen.
export function speichereAnlage(roh: unknown): Anlage {
  const a = lesAnlage(roh);
  db.setSettingRaw(SCHLUESSEL, JSON.stringify({ ...a, teile: a.teile.map(({ straenge: _s, ...t }) => t) }));
  return a;
}

// Speichern aus der Oberfläche: Änderungen an PV-Anlagen gehen auch an die Prognose, die Maße der Speicher an ihre
// Quelle.
export function speichereMitPv(roh: unknown): Anlage {
  const alt = ladeAnlage();
  const a = speichereAnlage(roh);
  uebernimmStraenge(alt, a);
  uebernimmGeometrie(a);
  return a;
}

// Modell, das sich allein aus den Quellen ergibt. Grundlage der Vorschläge, wird nie gespeichert.
export const entwurf = (auchInaktive = false): Anlage =>
  leiteAb(
    getSources(),
    loadPvAnlagen(),
    heizRaeume().map((r) => ({ name: r.name, ventil: r.ventil, geraete: r.geraete })),
    getEebusState().enabled && !!getEebusState().steuerboxSki,
    auchInaktive,
  );

// `neu`: Geräte, die seit dem Speichern als Quelle dazugekommen sind und noch keinen Baustein haben. Auch abgeschaltete
// zählen, denn das Gerät steht ja trotzdem im Haus.
export function anlageStand(): {
  anlage: Anlage;
  gespeichert: boolean;
  neu: Vorschlag[];
  quellen: Array<{ id: string; label: string }>;
  pvOhne: ReturnType<typeof pvOhneTeil>;
} {
  const anlage = ladeAnlage();
  const quellen = getSources().map((s) => ({ id: s.id, label: s.label }));
  return anlage
    ? {
        anlage: mitGeometrie(mitStraengen(anlage)),
        pvOhne: pvOhneTeil(anlage),
        gespeichert: true,
        neu: vorschlaege(
          anlage,
          entwurf(true),
          new Set(
            getSources()
              .filter((s) => s.enabled !== false)
              .map((s) => s.id),
          ),
        ).sort((x, y) => Number(!!x.inaktiv) - Number(!!y.inaktiv)),
        quellen,
      }
    : { anlage: mitGeometrie(mitStraengen(entwurf())), pvOhne: [], gespeichert: false, neu: [], quellen };
}
