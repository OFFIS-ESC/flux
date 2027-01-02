// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Grundriss zeichnen: je Geschoss die Räume als Rechtecke oder Vielecke, auf Wunsch über dem Bauplan als Hintergrund.
// Daraus entstehen auf Wunsch die Außenflächen der Räume.

import { useMemo, useRef, useState, type PointerEvent as Zeiger, type ReactNode } from "react";
import {
  wandTeile,
  drehe,
  mitteVon,
  winkelVon,
  ausrichtung,
  auswerten,
  bildRahmen,
  deckung,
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
import {
  aendere,
  neueId,
  raumDazu,
  wertText,
  type Anlage,
  type Teil,
} from "../../../server/src/gemeinsam/anlage/modell";
import { Karte, Umschalter } from "../ui/Bausteine";
import { Formular, ZahlFeld } from "../ui/Formular";
import { benenneInListe, merke } from "./AnlageRaeume";
import {
  FOLGE,
  GrundrissHilfe,
  GrundrissWerkzeuge,
  Arbeitsschritt,
  Wandlegende,
  NeuerRaum,
  RaumMasse,
  AussenflaechenKarte,
} from "./GrundrissBedienung";
import {
  FELD,
  rund,
  RASTER,
  type Modus,
  type Zug,
  type Zieh,
  schieb,
  eckig,
  Zeichenflaeche,
  Nordpfeil,
} from "./GrundrissZeichnung";
import type { AnlageStand } from "./anlageStand";
import { liesBauplan, speichereBauplan } from "./bauplan";

const FANG = 0.2;

const raster = (x: number) => rund(Math.round(x / RASTER) * RASTER);
const leer = (): Plan => ({ nord: 0, wand: 40, stockwerke: [] });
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
function fang(eigene: number[], andere: number[], toleranz: number, luecke: number, nah = FANG): number {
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

// Zeichenfläche für ein Geschoss: Räume anlegen, verschieben, drehen und Maße eingeben.
export function GrundrissKarte({
  stand,
  anlage,
  melde,
  reiter,
}: {
  stand: AnlageStand;
  anlage: Anlage;
  reiter?: ReactNode;
  melde: (m: { ok: boolean; text: string }) => void;
}) {
  const raeume = anlage.teile.filter((t) => t.art === "raum" && t.status === "betrieb");
  const plan = anlage.plan ?? leer();
  const [extra, setExtra] = useState<string[]>([]);
  const belegt = FOLGE.filter(
    (g) => extra.includes(g) || plan.bilder?.[g] || raeume.some((t) => t.werte.geschoss === g),
  );
  const stoecke = belegt.length ? belegt : ["eg"];
  const ohneGeschoss = raeume.filter((t) => !FOLGE.includes(String(t.werte.geschoss)));
  const [wunsch, setGeschoss] = useState<string | null>(null);
  const geschoss = wunsch && stoecke.includes(wunsch) ? wunsch : stoecke.includes("eg") ? "eg" : stoecke[0];
  const [wahl, setWahl] = useState<string | null>(null);
  const [zug, setZug] = useState<Zug | null>(null);
  const [vorher, setVorher] = useState<Plan[]>([]);
  const [modus, setModus] = useState<Modus | null>(null);
  const [zieh, setZieh] = useState<Zieh | null>(null);
  const [zoom, setZoom] = useState(1);
  const [mitte, setMitte] = useState<Punkt | null>(null);
  const [meter, setMeter] = useState<number | "">("");
  const [neuName, setNeuName] = useState("");
  const [laedt, setLaedt] = useState(false);
  const [blass, setBlass] = useState(false);
  const svg = useRef<SVGSVGElement>(null);
  const sicht = useRef({ x: 0, y: 0, b: 10, h: 8 });
  const name = (id: string) => anlage.teile.find((t) => t.id === id)?.name ?? "Raum";
  const setze = (p: Plan) => {
    setVorher((v) => [...v.slice(-29), plan]);
    stand.setze((x) => ({ ...x, plan: p }));
  };
  // Wechselt ein Raum das Geschoss, gehört auch seine Zeichnung dorthin. Gezeigt wird deshalb nach dem Geschoss des
  // Raums.
  const passend = (g: string): PlanRaum[] =>
    plan.stockwerke
      .find((x) => x.geschoss === g)
      ?.raeume.filter((r) => raeume.some((t) => t.id === r.raum && t.werte.geschoss === g)) ?? [];
  const hier = geschoss ? passend(geschoss) : [];
  const fehlt = raeume.filter((t) => t.werte.geschoss === geschoss && !hier.some((r) => r.raum === t.id));
  // Zum Vergleich gestrichelt: das Geschoss darunter, im untersten das darüber.
  const bezugG = geschoss
    ? (FOLGE.slice(0, FOLGE.indexOf(geschoss))
        .reverse()
        .find((g) => passend(g).length) ?? FOLGE.slice(FOLGE.indexOf(geschoss) + 1).find((g) => passend(g).length))
    : undefined;

  const unten = bezugG ? passend(bezugG) : [];
  const gewaehlt = hier.find((r) => r.raum === wahl);
  const bild = geschoss ? plan.bilder?.[geschoss] : undefined;
  const ruck: Punkt = zieh?.art === "geschoss" ? rueck(zieh) : [0, 0];
  const bildJetzt =
    zieh?.art === "geschoss" && bild
      ? { ...bild, x: rund(bild.x + ruck[0]), y: rund(bild.y + ruck[1]) }
      : zieh?.art === "bild" && zieh.bild
        ? {
            ...zieh.bild,
            x: rund(zieh.bild.x + zieh.bis[0] - zieh.von[0]),
            y: rund(zieh.bild.y + zieh.bis[1] - zieh.von[1]),
          }
        : bild;

  const punkteVon = (r: PlanRaum) =>
    zug && r.raum === wahl ? zug.jetzt : ruck[0] || ruck[1] ? schieb(r.punkte, ruck[0], ruck[1]) : r.punkte;

  function rueck(ziehen: Zieh): Punkt {
    const eigenePunkte = hier.flatMap((r) => r.punkte);
    const punkteDarunter = unten.flatMap((r) => r.punkte);
    const ausrichten = (k: 0 | 1) =>
      fang(
        eigenePunkte.map((q) => q[k]),
        punkteDarunter.map((q) => q[k]),
        ziehen.bis[k] - ziehen.von[k],
        0,
        0.12,
      );

    return [rund(ausrichten(0)), rund(ausrichten(1))];
  }

  const gesamtrahmen = rahmen([...[...hier, ...unten].map((r) => r.punkte), ...(bild ? [bildRahmen(bild)] : [])]);
  const luecke = plan.wand ? 0.12 : 0;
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

  const sichtfeld = sicht.current;
  const breite = svg.current?.clientWidth || Math.min(1080, window.innerWidth - 50);
  const schriftgroesse = (sichtfeld.b / breite) * (breite < 600 ? 10 : 16);
  // etwa 10 oder 16 Pixel
  const ort = (e: Zeiger): Punkt => {
    const m = svg.current!.getScreenCTM()!.inverse();
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    return [p.x, p.y];
  };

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

  const benenne = (id: string, neu: string) => {
    const n = neu.trim().slice(0, 60);
    const alt = name(id);
    if (!n || n === alt) return;
    if (raeume.some((t) => t.id !== id && t.name.toLowerCase() === n.toLowerCase())) {
      return melde({ ok: false, text: `„${n}“ gibt es schon.` });
    }
    stand.setze((x) => aendere(x, id, { name: n }));
    void benenneInListe(alt, n);
  };

  // Welche Geschosse liegen nicht übereinander? Dann stimmen Böden und Decken nicht.
  const schief = stoecke
    .filter((g) => passend(g).length)
    .flatMap((g, i, l) =>
      i &&
      FOLGE.indexOf(g) - FOLGE.indexOf(l[i - 1]) === 1 &&
      deckung(
        passend(g).map((r) => r.punkte),
        passend(l[i - 1]).map((r) => r.punkte),
      ) < 0.6
        ? [[l[i - 1], g]]
        : [],
    );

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

      setModus(null);
    }
  };

  const messbar = modus?.art === "mass" && modus.p.length === 2;
  const nimmMass = () => {
    if (modus?.art !== "mass" || !bild || modus.p.length < 2 || !meter) return;
    setzeBild(skaliere(bild, modus.p[0], modus.p[1], meter));
    setModus(unten.length && !hier.length ? { art: "bild" } : null);
    setMeter("");
    setZoom(1);
  };

  // Wände nach dem, was dahinter liegt, auch während des Ziehens. Dazu Hilfslinien, wo der Raum gerade eingerastet ist.
  const lage3 = JSON.stringify(hier.map((r) => [r.raum, punkteVon(r)]));
  const kaltJetzt = raeume
    .filter((t) => t.werte.unbeheizt === true)
    .map((t) => t.id)
    .join();
  const waende = useMemo(
    () =>
      wandTeile(
        (JSON.parse(lage3) as Array<[string, Punkt[]]>).map(([raum, punkte]) => ({ raum, punkte })),
        new Set(kaltJetzt.split(",")),
      ),
    [lage3, kaltJetzt],
  );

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
  const ergebnis = auswerten(
    { ...plan, stockwerke: stoecke.map((g) => ({ geschoss: g, raeume: passend(g) })) },
    {
      keller: anlage.gebaeude.keller,
      dach: anlage.gebaeude.dach,
      raeume: raeume.map((t) => ({ id: t.id, unbeheizt: t.werte.unbeheizt === true, geschoss: t.werte.geschoss })),
    },
  );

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

  return (
    <>
      <Karte
        titel="Grundriss"
        zusatz={`${raeume.length - ohneGeschoss.length ? stoecke.reduce((n, g) => n + passend(g).length, 0) : 0} von ${raeume.length} Räumen`}
        info={<GrundrissHilfe />}
        rechts={
          vorher.length > 0 &&
          !modus && (
            <button
              type="button"
              className="ui-btn"
              onClick={() => {
                const p = vorher.at(-1)!;
                setVorher(vorher.slice(0, -1));
                stand.setze((x) => ({ ...x, plan: p }));
              }}
            >
              Rückgängig
            </button>
          )
        }
      >
        {reiter}
        {stoecke.length > 1 && (
          <Umschalter
            label="Geschoss"
            wert={geschoss}
            onChange={(g: string) => {
              setGeschoss(g);
              setWahl(null);
              setModus(null);
              setZoom(1);
            }}
            optionen={stoecke.map((g) => ({ v: g, l: wertText(FELD, g) }))}
          />
        )}
        {ohneGeschoss.length > 0 && (
          <p className="ui-neben ui-abstand">
            Ohne Geschoss und deshalb nicht im Plan: {ohneGeschoss.map((t) => t.name).join(", ")}. Trage das Geschoss
            beim Raum ein.
          </p>
        )}
        {geschoss && (
          <>
            <GrundrissWerkzeuge
              modus={modus}
              laedt={laedt}
              bild={bild}
              lade={lade}
              hier={hier}
              unten={unten}
              setWahl={setWahl}
              setModus={setModus}
              blass={blass}
              setBlass={setBlass}
              stoecke={stoecke}
              setExtra={setExtra}
              extra={extra}
              geschoss={geschoss}
              setGeschoss={setGeschoss}
              zoom={zoom}
              setZoom={setZoom}
              setMitte={setMitte}
              sichtfeld={sichtfeld}
            />
            {modus && (
              <Arbeitsschritt
                modus={modus}
                bezugG={bezugG}
                unten={unten}
                hier={hier}
                messbar={messbar}
                nimmMass={nimmMass}
                meter={meter}
                setMeter={setMeter}
                richteAus={richteAus}
                setModus={setModus}
                bild={bild}
                setzeBild={setzeBild}
                geschoss={geschoss}
              />
            )}
            <div className="gr-rahmen">
              <Zeichenflaeche
                svg={svg}
                sichtfeld={sichtfeld}
                modus={modus}
                zoom={zoom}
                bildJetzt={bildJetzt}
                blass={blass}
                geschoss={geschoss}
                hebeAn={hebeAn}
                fuehre={fuehre}
                lasse={lasse}
                schriftgroesse={schriftgroesse}
                unten={unten}
                hier={hier}
                wahl={wahl}
                punkteVon={punkteVon}
                anlage={anlage}
                name={name}
                setWahl={setWahl}
                setzePunkte={setzePunkte}
                beginne={beginne}
                waende={waende}
                zug={zug}
                zieh={zieh}
                flucht={flucht}
                gewaehlt={gewaehlt}
              />
              <Nordpfeil plan={plan} />
            </div>
            {hier.length > 0 && <Wandlegende hier={hier} waende={waende} />}
            {!modus && fehlt.length > 0 && (
              <div className="ui-reihe ui-abstand" role="group" aria-label="Raum in den Plan setzen">
                {fehlt.map((teil) => (
                  <button
                    key={teil.id}
                    type="button"
                    className="ui-btn"
                    onClick={() =>
                      bild ? (setWahl(null), setModus({ art: "neu", raum: teil.id, name: teil.name })) : dazu(teil)
                    }
                  >
                    + {teil.name}
                  </button>
                ))}
              </div>
            )}
            {!modus && (
              <NeuerRaum
                neuName={neuName}
                setNeuName={setNeuName}
                raeume={raeume}
                ohneGeschoss={ohneGeschoss}
                melde={melde}
                stand={stand}
                geschoss={geschoss}
                setWahl={setWahl}
                setModus={setModus}
              />
            )}
            {modus ? null : gewaehlt ? (
              <RaumMasse
                name={name}
                gewaehlt={gewaehlt}
                anlage={anlage}
                setzePunkte={setzePunkte}
                setWahl={setWahl}
                benenne={benenne}
              />
            ) : (
              hier.length > 0 && (
                <p className="ui-neben ui-abstand">
                  Tippe einen Raum an, um ihn zu verschieben oder seine Maße einzugeben.
                </p>
              )
            )}
            <Formular>
              <ZahlFeld
                label="Norden im Plan"
                einheit="°"
                min={-360}
                max={360}
                hinweis="0 ist oben, 90 ist rechts"
                wert={plan.nord}
                onChange={(x) => setze({ ...plan, nord: x === "" ? 0 : x })}
              />
              <ZahlFeld
                label="Dicke der Außenwand"
                einheit="cm"
                min={1}
                max={100}
                hinweis="bei Innenmaßen, leer bei Außenmaßen"
                wert={plan.wand ?? ""}
                onChange={(x) => {
                  const { wand: _w, ...p } = plan;
                  setze(x === "" ? p : { ...p, wand: x });
                }}
              />
            </Formular>
          </>
        )}
      </Karte>
      {ergebnis.length > 0 && (
        <AussenflaechenKarte
          schief={schief}
          setGeschoss={setGeschoss}
          setWahl={setWahl}
          setModus={setModus}
          setZoom={setZoom}
          svg={svg}
          ergebnis={ergebnis}
          name={name}
          fertig={fertig}
        />
      )}
    </>
  );
}
