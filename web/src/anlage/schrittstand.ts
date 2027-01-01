// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Was fehlt in den Schritten Haus, Räume und Grundriss noch? „Weiß ich nicht“ gilt als beantwortet.
import { GEBAEUDE, type Anlage } from "./modell";

const l = (k: string) => GEBAEUDE.find((f) => f.k === k)!.l;

const aufzaehlung = (x: string[]) =>
  x.length > 3 ? `${x.slice(0, 3).join(", ")} und ${x.length - 3} weitere` : x.join(", ");

// Was fehlt noch, damit dieser Schritt als erledigt gilt?
export function fehltIm(a: Anlage, schritt: "haus" | "raeume" | "grundriss"): string[] {
  const raeume = a.teile.filter((t) => t.art === "raum" && t.status === "betrieb");
  const g = a.gebaeude;
  if (schritt === "haus") {
    return [
      ...["typ", "flaeche", "keller", "dach"].filter((k) => g[k] == null).map(l),
      ...(g.baujahr == null && g.standard == null ? [l("baujahr")] : []),
      ...(g.normaussen == null ? [l("normaussen")] : []),
      ...(a.aufbauten?.length ? [] : ["Aufbauten"]),
    ];
  }

  if (!raeume.length) return ["Räume"];
  if (schritt === "grundriss") {
    const da = new Set((a.plan?.stockwerke ?? []).flatMap((s) => s.raeume.map((r) => r.raum)));
    const o = raeume.filter((t) => !da.has(t.id)).map((t) => t.name);
    return o.length ? [aufzaehlung(o)] : [];
  }

  const ohne = (was: string, f: (t: (typeof raeume)[number]) => boolean) => {
    const o = raeume.filter(f).map((t) => t.name);
    return o.length ? [`${was} bei ${aufzaehlung(o)}`] : [];
  };
  return [
    ...ohne("Geschoss", (t) => t.werte.geschoss == null),
    ...ohne("Fläche", (t) => t.werte.flaeche == null),
    ...ohne("Heizfläche", (t) => t.werte.unbeheizt !== true && !t.heizflaechen?.length),
  ];
}
