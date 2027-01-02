// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// PV-Anlagen stehen im Anlagenmodell. Ihre Modulstränge braucht die Ertragsprognose, deshalb liegen sie weiter dort
// (pvanlagen.ts), mit derselben Kennung wie bisher, damit gespeicherte Prognosen dazugehören. Zusammen gehören ein
// Baustein und ein Eintrag der Prognose über die gemerkte Kennung oder über eine gemeinsame Quelle, nie über den Namen.
import { getSources } from "../poller.js";
import { loadPvAnlagen, prognoseBald, savePvAnlagen, type PvAnlage } from "../strom/pvanlagen.js";
import { setzeStraenge, strangKwp, type Anlage, type Strang, type Teil } from "../gemeinsam/anlage/modell.js";

const pvTeile = (a: Anlage): Teil[] => a.teile.filter((t) => t.art === "pv");

// PV-Anlage auf der Seite „Photovoltaik“, die zu diesem Baustein gehört.
export const eintragZu = (l: PvAnlage[], t: Teil): PvAnlage | undefined =>
  l.find((p) => p.teil === t.id) ??
  l.find((p) => !p.teil && (t.quellen?.includes(p.id) || p.sourceIds?.some((q) => t.quellen?.includes(q))));

const straenge = (p: PvAnlage): Strang[] =>
  (p.strings ?? []).map(({ id, nr, moduleCount, moduleWp, azimuth, tilt }) => ({
    id,
    nr,
    moduleCount,
    moduleWp,
    azimuth,
    tilt,
  }));

// Modulfelder in das Modell übernehmen. Gespeichert sind sie nur bei den PV-Anlagen.
export function mitStraengen(anlage: Anlage): Anlage {
  const anlagen = loadPvAnlagen();
  if (!anlagen.length) return anlage;
  return {
    ...anlage,
    teile: anlage.teile.map((t) => {
      const p = t.art === "pv" ? eintragZu(anlagen, t) : undefined;
      return p ? setzeStraenge(t, straenge(p)) : t;
    }),
  };
}

// Einträge der Prognose, die zu keiner PV-Anlage im Modell gehören.
export function pvOhneTeil(
  anlage: Anlage,
): Array<{ id: string; name: string; kwp: number; quellen: string[]; straenge: Strang[] }> {
  const anlagen = loadPvAnlagen();
  const vorhanden = new Set(pvTeile(anlage).map((t) => eintragZu(anlagen, t)?.id));
  const teile = new Set(anlage.teile.map((t) => t.id));
  return anlagen
    .filter((p) => !vorhanden.has(p.id) && !(p.teil && teile.has(p.teil)))
    .map((p) => ({
      id: p.id,
      name: p.name,
      kwp: strangKwp(straenge(p)),
      quellen: p.sourceIds?.length ? p.sourceIds : [p.id],
      straenge: straenge(p),
    }));
}

// Was der Nutzer an den PV-Anlagen geändert hat, gilt auch für die Prognose. `alt` ist der Stand davor: Entfernt er
// eine Anlage, verschwindet sie aus der Prognose. Geplante und stillgelegte bleiben gespeichert, zählen dort aber
// nicht.
export function uebernimmStraenge(alt: Anlage | null, neu: Anlage): boolean {
  let anlagen = loadPvAnlagen();
  const vorher = JSON.stringify(anlagen);
  const pvQuellen = new Set(
    getSources()
      .filter((s) => s.role === "pv")
      .map((s) => s.id),
  );

  const ids = new Set(neu.teile.map((t) => t.id));
  const weg = new Set((alt ? pvTeile(alt) : []).filter((t) => !ids.has(t.id)).map((t) => eintragZu(anlagen, t)?.id));
  for (const teil of pvTeile(neu)) {
    const bisherige = eintragZu(anlagen, teil);
    if (!bisherige && !teil.straenge?.length) continue;
    const quellen = (teil.quellen ?? []).filter((q) => pvQuellen.has(q));
    const { ruht: _r, ...rest } = bisherige ?? ({ id: teil.id, strings: [], sourceIds: [] } as unknown as PvAnlage);
    const neue: PvAnlage = {
      ...rest,
      name: teil.name,
      teil: teil.id,
      sourceIds: quellen.length ? quellen : (rest.sourceIds ?? []),
      strings: teil.straenge ?? rest.strings,
      ...(teil.status !== "betrieb" ? { ruht: true } : {}),
    };

    weg.delete(neue.id);
    anlagen = bisherige ? anlagen.map((x) => (x === bisherige ? neue : x)) : [...anlagen, neue];
  }

  anlagen = anlagen.filter((p) => !weg.has(p.id));
  if (JSON.stringify(anlagen) === vorher) return false;
  savePvAnlagen(anlagen);
  prognoseBald();
  return true;
}
