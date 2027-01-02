// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Was sich auf dem Grundriss tun lässt: Räume ziehen und anlegen, den Bauplan einpassen, Außenflächen übernehmen.
import type { PointerEvent as Zeiger } from "react";
import {
  type PlanErgebnis,
  drehe,
  mitteVon,
  winkelVon,
  ausrichtung,
  skaliere,
  flaecheVon,
  rahmen,
  rueckeEcke,
  seite,
  uebernehme,
  type Plan,
  type PlanBild,
  type PlanRaum,
  type Punkt,
} from "../../../server/src/gemeinsam/anlage/grundriss";
import { aendere, neueId, raumDazu, type Anlage, type Teil } from "../../../server/src/gemeinsam/anlage/modell";
import { merke } from "./AnlageRaeume";
import { rund, RASTER, type Modus, type Zug, type Zieh, schieb, eckig } from "./GrundrissZeichnung";
import type { AnlageStand } from "./anlageStand";
import { liesBauplan, speichereBauplan } from "./bauplan";

const FANG = 0.2;

const raster = (x: number) => rund(Math.round(x / RASTER) * RASTER);

// Plan ohne Räume.
export const leer = (): Plan => ({ nord: 0, wand: 40, stockwerke: [] });

const raumM2 = (t: Teil) => (typeof t.werte.flaeche === "number" ? t.werte.flaeche : 12);

const mitRaum = (plan: Plan, geschoss: string, raum: string, punkte: Punkt[] | null): Plan => {
  const stockwerke = plan.stockwerke.some((s) => s.geschoss === geschoss)
    ? plan.stockwerke
    : [...plan.stockwerke, { geschoss: geschoss, raeume: [] }];
  return {
    ...plan,
    stockwerke: stockwerke.map((stock) => {
      const rest = stock.raeume.filter((r) => r.raum !== raum);
      return stock.geschoss !== geschoss
        ? { ...stock, raeume: rest }
        : {
            ...stock,
            raeume: punkte
              ? stock.raeume.some((r) => r.raum === raum)
                ? stock.raeume.map((r) => (r.raum === raum ? { raum, punkte } : r))
                : [...stock.raeume, { raum, punkte }]
              : rest,
          };
    }),
  };
};

// Beim Schieben rasten Wände an den Wänden der anderen Räume ein, mit Innenmaßen auch im Abstand einer Innenwand.
export function fang(eigene: number[], andere: number[], toleranz: number, luecke: number, nah = FANG): number {
  let best: number | null = null;
  for (const e of eigene) {
    for (const a of andere) {
      for (const l of luecke ? [0, luecke, -luecke] : [0]) {
        const x = a + l - e;
        if (Math.abs(x - toleranz) < nah && (best == null || Math.abs(x - toleranz) < Math.abs(best - toleranz)))
          best = x;
      }
    }
  }

  return best ?? raster(toleranz);
}

// Was setzeSicht braucht.
interface SetzeSichtAngaben {
  zug: Zug | null;
  zieh: Zieh | null;
  bild: PlanBild | undefined;
  gesamtrahmen: { x: number; y: number; b: number; h: number } | null;
  zoom: number;
  mitte: Punkt | null;
  sicht: React.RefObject<{ x: number; y: number; b: number; h: number }>;
}

// Ausschnitt des Plans: alles Gezeichnete, bei Vergrößerung ein Teil davon.
export function setzeSicht({ zug, zieh, bild, gesamtrahmen, zoom, mitte, sicht }: SetzeSichtAngaben) {
  if (!zug && (!zieh || zieh.art === "sicht")) {
    const rand = bild ? 0.6 : 3;
    const gesamtbreite = Math.max(bild ? 1 : 8, (gesamtrahmen?.b ?? 0) + rand);
    const gesamthoehe = Math.max(bild ? 1 : 6, (gesamtrahmen?.h ?? 0) + rand);
    const mitteX = gesamtrahmen ? gesamtrahmen.x + gesamtrahmen.b / 2 : 5;
    const mitteY = gesamtrahmen ? gesamtrahmen.y + gesamtrahmen.h / 2 : 4;
    const sichtbreite = gesamtbreite / zoom;
    const sichthoehe = gesamthoehe / zoom;
    const eng = (x: number, m: number, d: number) => Math.max(m - d, Math.min(m + d, x));
    const sichtmitte = zoom > 1 && mitte ? mitte : [mitteX, mitteY];
    sicht.current = {
      x: eng(sichtmitte[0], mitteX, (gesamtbreite - sichtbreite) / 2) - sichtbreite / 2,
      y: eng(sichtmitte[1], mitteY, (gesamthoehe - sichthoehe) / 2) - sichthoehe / 2,
      b: sichtbreite,
      h: sichthoehe,
    };
  }
}

// Was bauplanAktionen braucht.
interface BauplanAktionenAngaben {
  geschoss: string;
  plan: Plan;
  setze: (p: Plan) => void;
  bild: PlanBild | undefined;
  hier: PlanRaum[];
  unten: PlanRaum[];
  melde: (m: { ok: boolean; text: string }) => void;
  setLaedt: React.Dispatch<React.SetStateAction<boolean>>;
  setZoom: React.Dispatch<React.SetStateAction<number>>;
  setWahl: React.Dispatch<React.SetStateAction<string | null>>;
  setMeter: React.Dispatch<React.SetStateAction<number | "">>;
  setModus: React.Dispatch<React.SetStateAction<Modus | null>>;
  modus: Modus | null;
  meter: number | "";
}

// Bauplan laden, auf Maß bringen und das Geschoss über das darunter schieben.
export function bauplanAktionen({
  geschoss,
  plan,
  setze,
  bild,
  hier,
  unten,
  melde,
  setLaedt,
  setZoom,
  setWahl,
  setMeter,
  setModus,
  modus,
  meter,
}: BauplanAktionenAngaben) {
  // ---- Bauplan ----
  const setzeBild = (b: PlanBild | null) => {
    const { [geschoss!]: _alt, ...rest } = plan.bilder ?? {};
    setze({ ...plan, bilder: b ? { ...rest, [geschoss!]: b } : rest });
  };

  const schiebeGeschoss = ([dx, dy]: Punkt) => {
    if (!dx && !dy) return;
    setze({
      ...plan,
      stockwerke: plan.stockwerke.map((x) =>
        x.geschoss === geschoss
          ? { ...x, raeume: x.raeume.map((r) => ({ ...r, punkte: schieb(r.punkte, dx, dy) })) }
          : x,
      ),
      ...(bild
        ? { bilder: { ...plan.bilder, [geschoss!]: { ...bild, x: rund(bild.x + dx), y: rund(bild.y + dy) } } }
        : {}),
    });
  };

  const richteAus = () => {
    const punkt = ausrichtung(
      hier.map((r) => r.punkte),
      unten.map((r) => r.punkte),
    );
    if (!punkt) return melde({ ok: false, text: "Dafür fehlen Räume in einem der beiden Geschosse." });
    schiebeGeschoss(punkt);
    melde({
      ok: true,
      text:
        punkt[0] || punkt[1]
          ? "Ausgerichtet. Prüfe, ob Treppe und Außenwände übereinander liegen, und schiebe sonst nach."
          : "Das Geschoss liegt schon am besten Platz, den FLUX findet.",
    });
  };

  const lade = async (datei: File) => {
    setLaedt(true);
    try {
      const gelesenerPlan = await liesBauplan(datei, (n) => {
        const x = window.prompt(`Die Datei hat ${n} Seiten. Welche zeigt dieses Geschoss?`, "1");
        return x == null ? null : Math.max(1, parseInt(x, 10) || 1);
      });
      if (!gelesenerPlan) return;
      const antwort = await speichereBauplan(geschoss!, gelesenerPlan.daten);
      if (!antwort.ok)
        return melde({ ok: false, text: antwort.error ?? "Der Bauplan konnte nicht gespeichert werden." });
      const gezeichnet = rahmen([...hier, ...unten].map((x) => x.punkte));
      const bildNeu =
        bild && Math.abs(bild.v - gelesenerPlan.v) < 0.01
          ? { ...bild, am: Date.now() }
          : {
              x: gezeichnet ? gezeichnet.x + gezeichnet.b / 2 : 6,
              y: gezeichnet ? gezeichnet.y + gezeichnet.h / 2 : 5,
              b: gelesenerPlan.v > 1 ? 12 / gelesenerPlan.v : 12,
              v: gelesenerPlan.v,
              dreh: 0,
              am: Date.now(),
            };

      setzeBild(bildNeu);
      setZoom(1);
      setWahl(null);
      setMeter("");
      setModus({ art: "mass", p: [] });
    } catch {
      melde({ ok: false, text: "Diese Datei lässt sich nicht lesen. Es gehen Fotos, Scans und PDF-Dateien." });
    } finally {
      setLaedt(false);
    }
  };

  const nimmMass = () => {
    if (modus?.art !== "mass" || !bild || modus.p.length < 2 || !meter) return;
    setzeBild(skaliere(bild, modus.p[0], modus.p[1], meter));
    setModus(unten.length && !hier.length ? { art: "bild" } : null);
    setMeter("");
    setZoom(1);
  };

  return { setzeBild, schiebeGeschoss, lade, nimmMass, richteAus };
}

// Was raumZiehen braucht.
interface RaumZiehenAngaben {
  wahl: string | null;
  setWahl: React.Dispatch<React.SetStateAction<string | null>>;
  svg: React.RefObject<SVGSVGElement | null>;
  setZug: React.Dispatch<React.SetStateAction<Zug | null>>;
  ort: (e: Zeiger) => Punkt;
  zug: Zug | null;
  hier: PlanRaum[];
  unten: PlanRaum[];
  bild: PlanBild | undefined;
  luecke: 0 | 0.12;
  geschoss: string;
  setze: (p: Plan) => void;
  plan: Plan;
}

// Einen gezeichneten Raum oder eine Ecke ziehen und drehen. Beides rastet an den Nachbarn ein.
export function raumZiehen({
  wahl,
  setWahl,
  svg,
  setZug,
  ort,
  zug,
  hier,
  unten,
  bild,
  luecke,
  geschoss,
  setze,
  plan,
}: RaumZiehenAngaben) {
  const beginne = (e: Zeiger, r: PlanRaum, art: Zug["art"], i = 0) => {
    if (r.raum !== wahl) setWahl(r.raum);
    if (r.raum !== wahl && e.pointerType !== "mouse") return;
    e.stopPropagation();
    svg.current!.setPointerCapture(e.pointerId);
    setZug({ id: e.pointerId, art, i, start: ort(e), punkte: r.punkte, jetzt: r.punkte });
  };

  const ziehe = (ereignis: Zeiger) => {
    if (!zug || ereignis.pointerId !== zug.id) return;
    const [x, y] = ort(ereignis);
    const dx = x - zug.start[0];
    const dy = y - zug.start[1];
    const andere = [...hier.filter((r) => r.raum !== wahl), ...unten].flatMap((r) => r.punkte);
    const xWerte = andere.map((q) => q[0]);
    const yWerte = andere.map((q) => q[1]);
    const nah = bild ? 0.08 : FANG; // über dem Bauplan zählt vor allem, was dort eingezeichnet ist
    if (zug.art === "dreh") {
      // rastet an geraden Wänden und an der Richtung anderer schräger Räume ein, sonst in ganzen Grad
      const punkt = mitteVon(zug.punkte);
      const winkelZu = ([a, b]: Punkt) => (Math.atan2(b - punkt[1], a - punkt[0]) * 180) / Math.PI;
      const ist = winkelVon(zug.punkte);
      const ziel = ist + winkelZu([x, y]) - winkelZu(zug.start);
      const nahe = [0, ...hier.filter((r) => r.raum !== wahl).map((r) => winkelVon(r.punkte))]
        .map((v) => v + 90 * Math.round((ziel - v) / 90))
        .sort((a, b) => Math.abs(a - ziel) - Math.abs(b - ziel))[0];
      return setZug({
        ...zug,
        jetzt: drehe(zug.punkte, (Math.abs(nahe - ziel) < 3 ? nahe : Math.round(ziel)) - ist, punkt),
      });
    }

    if (zug.art === "raum") {
      setZug({
        ...zug,
        jetzt: schieb(
          zug.punkte,
          fang(
            zug.punkte.map((q) => q[0]),
            xWerte,
            dx,
            luecke,
            nah,
          ),
          fang(
            zug.punkte.map((q) => q[1]),
            yWerte,
            dy,
            luecke,
            nah,
          ),
        ),
      });
    } else {
      const [px, py] = zug.punkte[zug.i];
      setZug({
        ...zug,
        jetzt: rueckeEcke(zug.punkte, zug.i, [
          rund(px + fang([px], xWerte, dx, luecke, nah)),
          rund(py + fang([py], yWerte, dy, luecke, nah)),
        ]),
      });
    }
  };

  const ende = (gut: boolean) => {
    if (!zug) return;
    if (
      gut &&
      geschoss &&
      wahl &&
      JSON.stringify(zug.jetzt) !== JSON.stringify(zug.punkte) &&
      flaecheVon(zug.jetzt) > 0.2
    ) {
      setze(mitRaum(plan, geschoss, wahl, zug.jetzt));
    }

    setZug(null);
  };

  return { ziehe, ende, beginne };
}

// Was zeigerBedienung braucht.
interface ZeigerBedienungAngaben {
  hier: PlanRaum[];
  unten: PlanRaum[];
  luecke: 0 | 0.12;
  bild: PlanBild | undefined;
  ort: (e: Zeiger) => Punkt;
  modus: Modus | null;
  zoom: number;
  setWahl: React.Dispatch<React.SetStateAction<string | null>>;
  svg: React.RefObject<SVGSVGElement | null>;
  schriftgroesse: number;
  setModus: React.Dispatch<React.SetStateAction<Modus | null>>;
  setZieh: React.Dispatch<React.SetStateAction<Zieh | null>>;
  sichtfeld: { x: number; y: number; b: number; h: number };
  zug: Zug | null;
  ziehe: (ereignis: Zeiger) => void;
  zieh: Zieh | null;
  setMitte: React.Dispatch<React.SetStateAction<Punkt | null>>;
  ende: (gut: boolean) => void;
  bildJetzt: PlanBild | undefined;
  setzeBild: (b: PlanBild | null) => void;
  schiebeGeschoss: ([dx, dy]: Punkt) => void;
  ruck: Punkt;
  mitte: Punkt | null;
  melde: (m: { ok: boolean; text: string }) => void;
  raumGezeichnet: (modus: { raum: string | null; name: string }, punkte: Punkt[]) => void;
}

// Was ein Zeiger auf der Zeichenfläche auslöst: Raum aufziehen, messen, Bauplan oder Ausschnitt schieben.
export function zeigerBedienung({
  hier,
  unten,
  luecke,
  bild,
  ort,
  modus,
  zoom,
  setWahl,
  svg,
  schriftgroesse,
  setModus,
  setZieh,
  sichtfeld,
  zug,
  ziehe,
  zieh,
  setMitte,
  ende,
  bildJetzt,
  setzeBild,
  schiebeGeschoss,
  ruck,
  mitte,
  melde,
  raumGezeichnet,
}: ZeigerBedienungAngaben) {
  // Ecken beim Aufziehen rasten wie sonst an den Wänden der anderen Räume ein.
  const ranFang = ([x, y]: Punkt): Punkt => {
    const punkte = [...hier, ...unten].flatMap((r) => r.punkte);
    const fangen = (zahlwert: number, achse: 0 | 1) =>
      rund(
        zahlwert +
          fang(
            [zahlwert],
            punkte.map((q) => q[achse]),
            0,
            luecke,
            bild ? 0.08 : FANG,
          ),
      );

    return [fangen(x, 0), fangen(y, 1)];
  };

  const hebeAn = (ereignis: Zeiger) => {
    const punkt = ort(ereignis);
    const art = modus?.art ?? (zoom > 1 ? "sicht" : null);
    if (!art) return setWahl(null);
    svg.current!.setPointerCapture(ereignis.pointerId);
    if (art === "mass") {
      const punkte = (modus as { p: Punkt[] }).p;
      const i =
        punkte.length < 2 && !punkte.some((q) => Math.hypot(q[0] - punkt[0], q[1] - punkt[1]) < schriftgroesse * 2)
          ? punkte.length
          : punkte.reduce(
              (n, q, k) =>
                Math.hypot(q[0] - punkt[0], q[1] - punkt[1]) <
                Math.hypot(punkte[n][0] - punkt[0], punkte[n][1] - punkt[1])
                  ? k
                  : n,
              0,
            );

      const von = punkte[i] ?? punkt;
      setModus({ art: "mass", p: punkte[i] ? punkte : [...punkte, punkt] });
      return setZieh({ id: ereignis.pointerId, art, i, von: [punkt[0] - von[0], punkt[1] - von[1]], bis: punkt });
    }

    const startpunkt = art === "neu" ? ranFang(punkt) : punkt;
    setZieh({
      id: ereignis.pointerId,
      art,
      i: 0,
      von: startpunkt,
      bis: startpunkt,
      bild,
      mitte: [sichtfeld.x + sichtfeld.b / 2, sichtfeld.y + sichtfeld.h / 2],
    });
  };

  const fuehre = (ereignis: Zeiger) => {
    if (zug) return ziehe(ereignis);
    if (!zieh || ereignis.pointerId !== zieh.id) return;
    const punkt = ort(ereignis);
    if (zieh.art === "mass") {
      const l = [...(modus as { p: Punkt[] }).p];
      l[zieh.i] = [rund(punkt[0] - zieh.von[0]), rund(punkt[1] - zieh.von[1])];
      return setModus({ art: "mass", p: l });
    }

    if (zieh.art === "sicht") {
      return setMitte([
        sichtfeld.x + sichtfeld.b / 2 - (punkt[0] - zieh.von[0]),
        sichtfeld.y + sichtfeld.h / 2 - (punkt[1] - zieh.von[1]),
      ]);
    }
    setZieh({ ...zieh, bis: zieh.art === "neu" ? ranFang(punkt) : punkt });
  };

  const lasse = (gut: boolean) => {
    if (zug) return ende(gut);
    if (!zieh) return;
    const ziehen = zieh;
    setZieh(null);
    if (!gut) return;
    if (ziehen.art === "bild" && bildJetzt) setzeBild(bildJetzt);
    if (ziehen.art === "geschoss") schiebeGeschoss(ruck);
    if (
      ziehen.art === "sicht" &&
      Math.hypot(ziehen.bis[0] - ziehen.von[0], ziehen.bis[1] - ziehen.von[1]) === 0 &&
      !mitte
    )
      setWahl(null);
    if (ziehen.art === "neu" && modus?.art === "neu") {
      const punkte = eckig(ziehen);
      if (Math.min(seite(punkte, 0), seite(punkte, 1)) < 0.3) {
        return melde({
          ok: false,
          text: "Ziehe mit gedrücktem Finger von einer Ecke des Raums zur gegenüberliegenden.",
        });
      }

      raumGezeichnet(modus, punkte);
      setModus(null);
    }
  };

  return { hebeAn, fuehre, lasse };
}

// Was fluchtlinien braucht.
interface FluchtlinienAngaben {
  zug: Zug | null;
  zieh: Zieh | null;
  hier: PlanRaum[];
  wahl: string | null;
  unten: PlanRaum[];
  luecke: 0 | 0.12;
}

// Hilfslinien, wo der Raum gerade an anderen Wänden eingerastet ist.
export function fluchtlinien({ zug, zieh, hier, wahl, unten, luecke }: FluchtlinienAngaben) {
  const flucht = (achse: 0 | 1): number[] => {
    const eigene =
      zug && zug.art !== "dreh"
        ? zug.art === "ecke"
          ? [zug.jetzt[zug.i]]
          : zug.jetzt
        : zieh?.art === "neu"
          ? eckig(zieh)
          : null;

    if (!eigene) return [];
    const linien = [...hier.filter((r) => !zug || r.raum !== wahl), ...unten].flatMap((r) =>
      r.punkte.map((q) => q[achse]),
    );
    return [...new Set(eigene.map((q) => q[achse]))].filter((x) =>
      linien.some((y) => Math.abs(x - y) < 0.006 || (luecke > 0 && Math.abs(Math.abs(x - y) - luecke) < 0.006)),
    );
  };

  return { flucht };
}

// Außenflächen aus dem Grundriss nach Rückfrage bei den Räumen eintragen.
export function flaechenUebernahme({
  ergebnis,
  anlage,
  stand,
  melde,
}: {
  ergebnis: PlanErgebnis[];
  anlage: Anlage;
  stand: AnlageStand;
  melde: (m: { ok: boolean; text: string }) => void;
}) {
  const fertig = () => {
    const neu = ergebnis.map((e) => ({
      e,
      ...uebernehme(anlage.teile.find((t) => t.id === e.raum)?.flaechen ?? [], e.flaechen, anlage.aufbauten ?? [], () =>
        neueId("fl"),
      ),
    }));

    const weg = neu.reduce((n, x) => n + x.verloren, 0);
    const raeume = `${neu.length} ${neu.length === 1 ? "Raum" : "Räumen"}`;
    const eintraege = weg === 1 ? "Eintrag mit Fenstern oder Türen fällt" : "Einträge mit Fenstern oder Türen fallen";
    const frage = [
      `Außenflächen von ${raeume} durch die aus dem Grundriss ersetzen?`,
      "Fenster und Aufbauten bleiben an der Wand derselben Richtung.",
      ...(weg ? [`${weg} ${eintraege} weg, weil es die Wand im Plan nicht gibt.`] : []),
    ].join(" ");
    if (!window.confirm(frage)) {
      return;
    }

    stand.setze((x) =>
      neu.reduce((n, { e, flaechen }) => {
        const t = n.teile.find((y) => y.id === e.raum);
        return t
          ? aendere(n, e.raum, {
              flaechen,
              ...(t.werte.flaeche == null ? { werte: { ...t.werte, flaeche: Math.round(e.m2 * 10) / 10 } } : {}),
            })
          : n;
      }, x),
    );

    melde({ ok: true, text: "Außenflächen übernommen. Prüfe jetzt Fenster und Aufbauten bei den Räumen." });
  };

  return { fertig };
}

// Was raumSetzen braucht.
interface RaumSetzenAngaben {
  setze: (p: Plan) => void;
  plan: Plan;
  geschoss: string;
  setWahl: React.Dispatch<React.SetStateAction<string | null>>;
  setVorher: React.Dispatch<React.SetStateAction<Plan[]>>;
  stand: AnlageStand;
  hier: PlanRaum[];
  unten: PlanRaum[];
  luecke: 0 | 0.12;
  wahl: string | null;
}

// Räume in den Plan setzen: aufgezogen, mit ihrer Fläche daneben gestellt oder mit eingegebenen Maßen.
export function raumSetzen({
  setze,
  plan,
  geschoss,
  setWahl,
  setVorher,
  stand,
  hier,
  unten,
  luecke,
  wahl,
}: RaumSetzenAngaben) {
  // Aufgezogenes Rechteck: Platz für einen vorhandenen Raum oder ein neuer Raum.
  const raumGezeichnet = (modus: { raum: string | null; name: string }, punkte: Punkt[]) => {
    if (modus.raum) {
      setze(mitRaum(plan, geschoss!, modus.raum, punkte));
      setWahl(modus.raum);
    } else {
      let id = "";
      setVorher((x) => [...x.slice(-29), plan]);
      stand.setze((bisherige) => {
        const vorhanden = new Set(bisherige.teile.map((t) => t.id));
        const ergaenzt = raumDazu(bisherige, modus.name);
        const teil = ergaenzt.teile.find((y) => !vorhanden.has(y.id))!;
        id = teil.id;
        return {
          ...aendere(ergaenzt, teil.id, {
            werte: { ...teil.werte, geschoss: geschoss!, flaeche: Math.round(flaecheVon(punkte) * 10) / 10 },
          }),
          plan: mitRaum(bisherige.plan ?? leer(), geschoss!, teil.id, punkte),
        };
      });

      setWahl(id);
      void merke([modus.name]);
    }
  };

  const dazu = (teil: Teil) => {
    const quadratmeter = raumM2(teil);
    const breite = raster(Math.sqrt(quadratmeter * 1.25));
    const hoehe = raster(quadratmeter / breite);
    const belegt =
      rahmen(hier.map((r) => r.punkte)) ??
      (unten.length ? { ...rahmen(unten.map((r) => r.punkte))!, b: -luecke } : null);
    const x = belegt ? rund(belegt.x + belegt.b + luecke) : 0;
    const y = belegt?.y ?? 0;
    setze(
      mitRaum(plan, geschoss!, teil.id, [
        [x, y],
        [rund(x + breite), y],
        [rund(x + breite), rund(y + hoehe)],
        [x, rund(y + hoehe)],
      ]),
    );

    setWahl(teil.id);
  };

  const setzePunkte = (punkte: Punkt[] | null) => setze(mitRaum(plan, geschoss!, wahl!, punkte));

  return { raumGezeichnet, setzePunkte, dazu };
}
