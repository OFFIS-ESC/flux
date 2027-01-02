// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Grundriss zeichnen: je Geschoss die Räume als Rechtecke oder Vielecke, auf Wunsch über dem Bauplan als Hintergrund.
// Daraus entstehen auf Wunsch die Außenflächen der Räume.

import { useMemo, useRef, useState, type PointerEvent as Zeiger, type ReactNode } from "react";
import { entferneBauplan, liesBauplan, speichereBauplan } from "./bauplan";
import { benenneInListe, merke } from "./AnlageRaeume";
import type { AnlageStand } from "./anlageStand";
import { zahlText } from "../ui/chartUtils";
import {
  ARTEN,
  aendere,
  neueId,
  raumDazu,
  wertText,
  type Anlage,
  type Teil,
} from "../../../server/src/gemeinsam/anlage/modell";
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
  innen,
  rahmen,
  rueckeEcke,
  schildPlatz,
  seite,
  setzeSeite,
  teileSeite,
  uebernehme,
  type Plan,
  type PlanBild,
  type PlanFlaeche,
  type PlanRaum,
  type Punkt,
} from "../../../server/src/gemeinsam/anlage/grundriss";
import { FLAECHEN, GRENZEN, RICHTUNGEN, richtungVon } from "../../../server/src/gemeinsam/anlage/huelle";
import { Hinweisbox, Karte, Klappzeile, Umschalter } from "../ui/Bausteine";
import { DateiWahl, Feld, Formular, ZahlFeld } from "../ui/Formular";

const FELD = ARTEN.raum.felder[0];
const FOLGE = FELD.optionen!.map(([k]) => k);
const RASTER = 0.05;
const FANG = 0.2;
const rund = (x: number) => Math.round(x * 100) / 100;
const genau = (x: number) => Math.round(x * 1000) / 1000;
const raster = (x: number) => rund(Math.round(x / RASTER) * RASTER);
const leer = (): Plan => ({ nord: 0, wand: 40, stockwerke: [] });
const raumM2 = (t: Teil) => (typeof t.werte.flaeche === "number" ? t.werte.flaeche : 12);
const schieb = (p: Punkt[], dx: number, dy: number): Punkt[] => p.map(([x, y]) => [genau(x + dx), genau(y + dy)]);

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

const text = (f: PlanFlaeche) =>
  `${FLAECHEN[f.art].l}${f.azimut != null ? ` nach ${RICHTUNGEN.find(([k]) => k === richtungVon(f.azimut!))![1]}` : ""}${f.grenzt !== "aussen" ? ` (${GRENZEN[f.grenzt]})` : ""}`;

// Was der Finger gerade tut, wenn er keinen Raum bewegt: einen Raum über dem Bauplan aufziehen, den Maßstab setzen, das
// Bild schieben.
type Modus =
  | { art: "neu"; raum: string | null; name: string }
  | { art: "mass"; p: Punkt[] }
  | { art: "bild" }
  | { art: "geschoss" };

type Zieh = {
  id: number;
  art: "neu" | "mass" | "bild" | "geschoss" | "sicht";
  i: number;
  von: Punkt;
  bis: Punkt;
  bild?: PlanBild;
  mitte?: Punkt;
};

type Zug = { id: number; art: "raum" | "ecke" | "dreh"; i: number; start: Punkt; punkte: Punkt[]; jetzt: Punkt[] };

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

  const eckig = (ziehen: Zieh): Punkt[] => {
    const x0 = Math.min(ziehen.von[0], ziehen.bis[0]);
    const x1 = Math.max(ziehen.von[0], ziehen.bis[0]);
    const y0 = Math.min(ziehen.von[1], ziehen.bis[1]);
    const y1 = Math.max(ziehen.von[1], ziehen.bis[1]);
    return [
      [rund(x0), rund(y0)],
      [rund(x1), rund(y0)],
      [rund(x1), rund(y1)],
      [rund(x0), rund(y1)],
    ];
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

  const linien = (von: number, l: number) => Array.from({ length: Math.ceil(l) + 1 }, (_, i) => Math.ceil(von) + i);
  return (
    <>
      <Karte
        titel="Grundriss"
        zusatz={`${raeume.length - ohneGeschoss.length ? stoecke.reduce((n, g) => n + passend(g).length, 0) : 0} von ${raeume.length} Räumen`}
        info={
          <>
            <p>
              Hast du einen Bauplan? Lade ihn als Foto, Scan oder PDF. Dann zeigst du FLUX eine Strecke, deren Länge du
              kennst, und ziehst die Räume darüber auf. Fotografiere möglichst gerade von oben. Das Bild bleibt auf
              deinem eigenen Rechner.
            </p>
            <p>
              Ohne Bauplan fügst du die Räume hinzu, tippst die Seitenlängen ein und ziehst sie an ihren Platz. Wände
              rasten aneinander ein, eine gestrichelte Linie zeigt, woran.
            </p>
            <p>
              Die Farben zeigen, wie FLUX den Plan liest: Außenwände sind blau, Wände zwischen beheizten Räumen dünn und
              grau. Ist eine Innenwand blau, liegen die Räume zu weit auseinander.
            </p>
            <p>
              Für einen Raum in L-Form teile eine Wand, dann lässt sich die eine Hälfte verschieben. Steht ein
              Gebäudeteil schräg, etwa eine Garage, drehst du ihn am runden Pfeil. Das Geschoss darunter siehst du
              gestrichelt, im untersten das darüber. Die Geschosse müssen übereinander liegen, sonst hält FLUX den Boden
              für Erdreich. Mit „Geschoss ausrichten“ verschiebst du alle Räume samt Bauplan auf einmal.
            </p>
            <p>
              FLUX erkennt daraus Außenwände mit Richtung, Böden, Decken und Dach. In die Heizlast gehen sie erst ein,
              wenn du sie unten übernimmst.
            </p>
          </>
        }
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
            <div className="ui-reihe ui-abstand">
              {!modus && (
                <>
                  <DateiWahl
                    label={laedt ? "Wird gelesen …" : bild ? "Anderer Bauplan" : "Bauplan laden"}
                    art="image/*,application/pdf"
                    disabled={laedt}
                    onDatei={(d) => void lade(d)}
                  />
                  {hier.length > 0 && unten.length > 0 && (
                    <button
                      type="button"
                      className="ui-btn"
                      onClick={() => {
                        setWahl(null);
                        setModus({ art: "geschoss" });
                      }}
                    >
                      Geschoss ausrichten
                    </button>
                  )}
                  {bild && (
                    <>
                      <button
                        type="button"
                        className="ui-btn"
                        onClick={() => {
                          setWahl(null);
                          setModus({ art: "mass", p: [] });
                        }}
                      >
                        Maßstab
                      </button>
                      <button
                        type="button"
                        className="ui-btn"
                        onClick={() => {
                          setWahl(null);
                          setModus({ art: "bild" });
                        }}
                      >
                        Bild verschieben
                      </button>
                      <button type="button" className="ui-btn" aria-pressed={blass} onClick={() => setBlass(!blass)}>
                        {blass ? "Bild zeigen" : "Bild ausblenden"}
                      </button>
                    </>
                  )}
                  {stoecke.length < FOLGE.length && (
                    <select
                      className="ui-auswahl"
                      aria-label="Geschoss hinzufügen"
                      value=""
                      onChange={(e) => {
                        if (e.target.value) {
                          setExtra([...extra, geschoss, e.target.value]);
                          setGeschoss(e.target.value);
                          setWahl(null);
                        }
                      }}
                    >
                      <option value="">Geschoss hinzufügen …</option>
                      {FOLGE.filter((g) => !stoecke.includes(g)).map((g) => (
                        <option key={g} value={g}>
                          {wertText(FELD, g)}
                        </option>
                      ))}
                    </select>
                  )}
                </>
              )}
              <span className="ui-reihe gr-zoom">
                <button
                  type="button"
                  className="ui-btn ui-btn-quad"
                  aria-label="Kleiner"
                  disabled={zoom <= 1}
                  onClick={() => {
                    const z = Math.max(1, zoom / 1.5);
                    setZoom(z < 1.1 ? 1 : z);
                    if (z < 1.1) setMitte(null);
                  }}
                >
                  −
                </button>
                <button
                  type="button"
                  className="ui-btn ui-btn-quad"
                  aria-label="Größer"
                  disabled={zoom > 7}
                  onClick={() => {
                    setMitte([sichtfeld.x + sichtfeld.b / 2, sichtfeld.y + sichtfeld.h / 2]);
                    setZoom(zoom * 1.5);
                  }}
                >
                  +
                </button>
              </span>
            </div>
            {modus && (
              <div className="gr-modus" role="status">
                <div>
                  {modus.art === "neu" ? (
                    <>
                      Ziehe <b>{modus.name}</b> im Plan auf: Finger auf eine Ecke setzen und zur gegenüberliegenden
                      ziehen. Verwinkelte Räume passt du danach an.
                    </>
                  ) : modus.art === "geschoss" ? (
                    <>
                      Schiebe das ganze Geschoss, bis Treppe und Außenwände über dem gestrichelten liegen:{" "}
                      <b>{wertText(FELD, bezugG)}</b>. Räume und Bauplan wandern zusammen.
                    </>
                  ) : modus.art === "bild" ? (
                    <>
                      {unten.length ? (
                        <>
                          Ziehe das Bild so, dass Treppe und Außenwände über dem gestrichelten Geschoss liegen:{" "}
                          <b>{wertText(FELD, bezugG)}</b>.
                        </>
                      ) : (
                        <>Ziehe das Bild an die richtige Stelle.</>
                      )}
                      {hier.length > 0 && " Gezeichnete Räume bleiben dabei stehen."}
                    </>
                  ) : modus.p.length < 2 ? (
                    <>
                      Tippe{" "}
                      {modus.p.length
                        ? "das andere Ende der Strecke an"
                        : "zwei Punkte an, deren Abstand du kennst. Am besten eine ganze Hauswand oder eine Maßkette"}
                      .
                    </>
                  ) : (
                    <>Schiebe die Punkte genau an ihre Stelle und trage die Länge ein.</>
                  )}
                </div>
                <div className="ui-reihe">
                  {messbar && (
                    <div
                      onKeyDown={(e) => {
                        if (e.key === "Enter") nimmMass();
                      }}
                    >
                      <ZahlFeld
                        label="Länge in Wirklichkeit"
                        einheit="m"
                        min={0.2}
                        max={200}
                        wert={meter}
                        onChange={setMeter}
                      />
                    </div>
                  )}
                  {messbar && (
                    <button type="button" className="ui-btn haupt" disabled={!meter} onClick={nimmMass}>
                      Maßstab übernehmen
                    </button>
                  )}
                  {modus.art === "geschoss" && (
                    <button type="button" className="ui-btn haupt" onClick={richteAus}>
                      Automatisch ausrichten
                    </button>
                  )}
                  <button type="button" className="ui-btn" onClick={() => setModus(null)}>
                    {modus.art === "bild" || modus.art === "geschoss" ? "Fertig" : "Abbrechen"}
                  </button>
                </div>
                {modus.art === "bild" && bild && (
                  <div className="ui-reihe">
                    <button
                      type="button"
                      className="ui-btn"
                      onClick={() => setzeBild({ ...bild, dreh: (bild.dreh + 90) % 360 })}
                    >
                      Um 90° drehen
                    </button>
                    <div>
                      <ZahlFeld
                        label="Fein drehen"
                        einheit="°"
                        min={-360}
                        max={360}
                        wert={bild.dreh}
                        onChange={(x) => setzeBild({ ...bild, dreh: x === "" ? 0 : x })}
                      />
                    </div>
                    <button
                      type="button"
                      className="ui-btn gefahr"
                      onClick={() => {
                        if (
                          window.confirm("Den Bauplan dieses Geschosses entfernen? Die gezeichneten Räume bleiben.")
                        ) {
                          setzeBild(null);
                          setModus(null);
                          void entferneBauplan(geschoss);
                        }
                      }}
                    >
                      Bauplan entfernen
                    </button>
                  </div>
                )}
              </div>
            )}
            <div className="gr-rahmen">
              <svg
                ref={svg}
                viewBox={`${sichtfeld.x} ${sichtfeld.y} ${sichtfeld.b} ${sichtfeld.h}`}
                className={`gr-plan${modus || zoom > 1 ? " fest" : ""}${bildJetzt && !blass ? " mitbild" : ""}${modus ? " modus" : ""}`}
                role="group"
                aria-label={`Grundriss ${wertText(FELD, geschoss)}`}
                onPointerDown={hebeAn}
                onPointerMove={fuehre}
                onPointerUp={() => lasse(true)}
                onPointerCancel={() => lasse(false)}
              >
                {bildJetzt && !blass && (
                  <image
                    href={`api/anlage/bauplan/${geschoss}?t=${bildJetzt.am}`}
                    x={bildJetzt.x - bildJetzt.b / 2}
                    y={bildJetzt.y - (bildJetzt.b * bildJetzt.v) / 2}
                    width={bildJetzt.b}
                    height={bildJetzt.b * bildJetzt.v}
                    transform={`rotate(${bildJetzt.dreh} ${bildJetzt.x} ${bildJetzt.y})`}
                    preserveAspectRatio="none"
                    pointerEvents="none"
                  />
                )}
                <g className="gr-raster" strokeWidth={schriftgroesse * 0.05}>
                  {linien(sichtfeld.x, sichtfeld.b).map((x) => (
                    <path key={`x${x}`} d={`M${x} ${sichtfeld.y}v${sichtfeld.h}`} />
                  ))}
                  {linien(sichtfeld.y, sichtfeld.h).map((y) => (
                    <path key={`y${y}`} d={`M${sichtfeld.x} ${y}h${sichtfeld.b}`} />
                  ))}
                </g>
                {unten.map((r) => (
                  <polygon
                    key={`u${r.raum}`}
                    className="gr-unten"
                    strokeWidth={schriftgroesse * 0.12}
                    strokeDasharray={`${schriftgroesse * 0.6} ${schriftgroesse * 0.4}`}
                    points={r.punkte.join(" ")}
                  />
                ))}
                {[...hier]
                  .sort((x, y) => Number(x.raum === wahl) - Number(y.raum === wahl))
                  .map((raum) => {
                    const punkte = punkteVon(raum);
                    const schild = schildPlatz(punkte);
                    const aktiv = raum.raum === wahl;
                    const kalt = anlage.teile.find((t) => t.id === raum.raum)?.werte.unbeheizt === true;
                    const raumname = name(raum.raum);
                    const schildgroesse = Math.min(
                      schriftgroesse * 1.5,
                      (schild.b * 1.7) / Math.max(6, raumname.length),
                    );
                    return (
                      <g key={raum.raum}>
                        <polygon
                          className={`gr-raum${aktiv ? " an" : ""}${kalt ? " kalt" : ""}`}
                          strokeWidth={schriftgroesse * (aktiv ? 0.7 : 0.08)}
                          points={punkte.join(" ")}
                          tabIndex={0}
                          role="button"
                          aria-pressed={aktiv}
                          aria-label={`${raumname}, ${zahlText(flaecheVon(punkte), 1)} m²`}
                          onKeyDown={(ereignis) => {
                            if (ereignis.key === "Enter" || ereignis.key === " ") {
                              ereignis.preventDefault();
                              setWahl(raum.raum);
                              return;
                            }

                            const punkt = (
                              { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<
                                string,
                                Punkt
                              >
                            )[ereignis.key];

                            if (punkt && aktiv) {
                              ereignis.preventDefault();
                              setzePunkte(schieb(raum.punkte, punkt[0] * RASTER, punkt[1] * RASTER));
                            }
                          }}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            beginne(e, raum, "raum");
                          }}
                        />
                        <text
                          x={schild.x}
                          y={schild.y}
                          fontSize={schildgroesse}
                          textAnchor="middle"
                          pointerEvents="none"
                        >
                          <tspan>{raumname}</tspan>
                          <tspan x={schild.x} dy={schildgroesse * 1.2} className="gr-klein">
                            {zahlText(flaecheVon(punkte), 1)} m²
                          </tspan>
                        </text>
                      </g>
                    );
                  })}
                <g className="gr-waende" pointerEvents="none">
                  {waende.map((x, i) => (
                    <path
                      key={i}
                      className={x.art}
                      d={`M${x.von}L${x.bis}`}
                      strokeWidth={schriftgroesse * (x.art === "aussen" ? 0.42 : x.art === "kalt" ? 0.34 : 0.16)}
                    />
                  ))}
                </g>
                {(zug || zieh?.art === "neu") && (
                  <g
                    className="gr-flucht"
                    pointerEvents="none"
                    strokeWidth={schriftgroesse * 0.12}
                    strokeDasharray={`${schriftgroesse * 0.35} ${schriftgroesse * 0.3}`}
                  >
                    {flucht(0).map((x) => (
                      <path key={`x${x}`} d={`M${x} ${sichtfeld.y}v${sichtfeld.h}`} />
                    ))}
                    {flucht(1).map((y) => (
                      <path key={`y${y}`} d={`M${sichtfeld.x} ${y}h${sichtfeld.b}`} />
                    ))}
                  </g>
                )}
                {gewaehlt &&
                  punkteVon(gewaehlt).map((anfang, i, punkte) => {
                    const ende = punkte[(i + 1) % punkte.length];
                    const laenge = Math.hypot(ende[0] - anfang[0], ende[1] - anfang[1]) || 1;
                    const mitte: Punkt = [(anfang[0] + ende[0]) / 2, (anfang[1] + ende[1]) / 2];
                    const normaleX = (ende[1] - anfang[1]) / laenge;
                    const normaleY = (anfang[0] - ende[0]) / laenge;
                    const richtungssinn = innen([mitte[0] + normaleX * 0.02, mitte[1] + normaleY * 0.02], punkte)
                      ? -1
                      : 1;
                    return (
                      <text
                        key={`t${i}`}
                        className="gr-mass"
                        x={mitte[0] + normaleX * richtungssinn * schriftgroesse * 2}
                        y={mitte[1] + normaleY * richtungssinn * schriftgroesse * 1.1}
                        dy={schriftgroesse * 0.45}
                        fontSize={schriftgroesse * 1.25}
                        strokeWidth={schriftgroesse * 0.4}
                        textAnchor="middle"
                        pointerEvents="none"
                      >
                        {zahlText(seite(punkte, i), 2)}
                      </text>
                    );
                  })}
                {gewaehlt &&
                  punkteVon(gewaehlt).map((punkt, i) => (
                    <g
                      key={`e${i}`}
                      className="gr-ecke"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        beginne(e, gewaehlt, "ecke", i);
                      }}
                    >
                      <circle cx={punkt[0]} cy={punkt[1]} r={schriftgroesse * 1.8} fill="transparent" />
                      <circle
                        cx={punkt[0]}
                        cy={punkt[1]}
                        r={schriftgroesse * 0.6}
                        strokeWidth={schriftgroesse * 0.2}
                        className="punkt"
                      />
                    </g>
                  ))}
                {gewaehlt &&
                  !modus &&
                  (() => {
                    const punkte = punkteVon(gewaehlt);
                    const umriss = rahmen([punkte])!;
                    const punkt = mitteVon(punkte);
                    const oben = umriss.y - schriftgroesse * 3.6 > sichtfeld.y + schriftgroesse * 1.4;
                    const x = punkt[0];
                    const y = oben
                      ? umriss.y - schriftgroesse * 3.6
                      : Math.min(
                          umriss.y + umriss.h + schriftgroesse * 3.6,
                          sichtfeld.y + sichtfeld.h - schriftgroesse * 1.4,
                        );
                    const griff = schriftgroesse * 0.75;
                    return (
                      <g
                        className="gr-dreh"
                        role="img"
                        aria-label="Raum drehen"
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          beginne(e, gewaehlt, "dreh");
                        }}
                      >
                        <circle cx={x} cy={y} r={schriftgroesse * 1.9} fill="transparent" />
                        <circle
                          cx={x}
                          cy={y}
                          r={schriftgroesse * 1.25}
                          strokeWidth={schriftgroesse * 0.16}
                          className="punkt"
                        />
                        <path
                          d={`M${x + griff * 0.7} ${y - griff * 0.7}A${griff} ${griff} 0 1 0 ${x + griff} ${y + griff * 0.15}M${x + griff * 0.75} ${y - griff * 1.25}V${y - griff * 0.6}H${x + griff * 0.1}`}
                          strokeWidth={schriftgroesse * 0.2}
                          fill="none"
                        />
                        {zug?.art === "dreh" && (
                          <text
                            x={x - schriftgroesse * 1.8}
                            y={y + schriftgroesse * 0.45}
                            textAnchor="end"
                            fontSize={schriftgroesse * 1.25}
                            className="gr-mass"
                            strokeWidth={schriftgroesse * 0.4}
                          >
                            {zahlText(winkelVon(punkte), 0)}°
                          </text>
                        )}
                      </g>
                    );
                  })()}
                {(modus?.art === "bild" || modus?.art === "geschoss") &&
                  unten.map((r) => (
                    <polygon
                      key={`b${r.raum}`}
                      className="gr-unten stark"
                      strokeWidth={schriftgroesse * 0.25}
                      strokeDasharray={`${schriftgroesse * 0.8} ${schriftgroesse * 0.4}`}
                      points={r.punkte.join(" ")}
                    />
                  ))}
                {zieh?.art === "neu" &&
                  (() => {
                    const punkte = eckig(zieh);
                    const schild = schildPlatz(punkte);
                    return (
                      <g pointerEvents="none">
                        <polygon className="gr-raum an" strokeWidth={schriftgroesse * 0.3} points={punkte.join(" ")} />
                        {seite(punkte, 0) > 0.3 && (
                          <text x={schild.x} y={schild.y} fontSize={schriftgroesse * 1.4} textAnchor="middle">
                            {zahlText(seite(punkte, 0), 2)} × {zahlText(seite(punkte, 1), 2)} m
                          </text>
                        )}
                      </g>
                    );
                  })()}
                {modus?.art === "mass" && (
                  <g className="gr-strecke" pointerEvents="none">
                    {modus.p.length === 2 && (
                      <path d={`M${modus.p[0]}L${modus.p[1]}`} strokeWidth={schriftgroesse * 0.25} />
                    )}
                    {modus.p.map((q, i) => (
                      <g key={i}>
                        <circle cx={q[0]} cy={q[1]} r={schriftgroesse * 1.3} strokeWidth={schriftgroesse * 0.25} />
                        <path
                          d={`M${q[0] - schriftgroesse * 0.7} ${q[1]}h${schriftgroesse * 1.4}M${q[0]} ${q[1] - schriftgroesse * 0.7}v${schriftgroesse * 1.4}`}
                          strokeWidth={schriftgroesse * 0.12}
                        />
                      </g>
                    ))}
                  </g>
                )}
              </svg>
              <svg
                viewBox="-20 -20 40 40"
                className="gr-nord"
                role="img"
                aria-label={`Norden liegt bei ${zahlText(plan.nord, 0)} Grad`}
              >
                <g transform={`rotate(${plan.nord})`}>
                  <path d="M0-9 6 11 0 7-6 11Z" />
                  <text y={-11} textAnchor="middle" fontSize={9} transform={`rotate(${-plan.nord} 0 -14)`}>
                    N
                  </text>
                </g>
              </svg>
            </div>
            {hier.length > 0 && (
              <ul className="gr-legende" aria-label="Farben der Wände">
                <li>
                  <i className="aussen" />
                  Außenwand
                </li>
                {hier.length > 1 && (
                  <li>
                    <i className="innen" />
                    zwischen beheizten Räumen
                  </li>
                )}
                {waende.some((x) => x.art === "kalt") && (
                  <li>
                    <i className="kalt" />
                    zu unbeheiztem Raum
                  </li>
                )}
              </ul>
            )}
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
              <div className="ui-reihe ui-abstand">
                <input
                  className="ui-eingabe"
                  style={{ flex: "1 1 160px", maxWidth: 260 }}
                  aria-label="Name des neuen Raums"
                  placeholder="Neuer Raum, zum Beispiel Küche"
                  value={neuName}
                  onChange={(e) => setNeuName(e.target.value)}
                />
                <button
                  type="button"
                  className="ui-btn"
                  disabled={!neuName.trim()}
                  onClick={() => {
                    const bezeichnung = neuName.trim().slice(0, 60);
                    const teil = raeume.find((t) => t.name.toLowerCase() === bezeichnung.toLowerCase());
                    if (teil && !ohneGeschoss.includes(teil)) {
                      return melde({ ok: false, text: `„${teil.name}“ gibt es schon.` });
                    }
                    if (teil) stand.setze((x) => aendere(x, teil.id, { werte: { ...teil.werte, geschoss } }));
                    setNeuName("");
                    setWahl(null);
                    setModus({ art: "neu", raum: teil?.id ?? null, name: teil?.name ?? bezeichnung });
                  }}
                >
                  Einzeichnen
                </button>
              </div>
            )}
            {modus ? null : gewaehlt ? (
              <div className="an-heizflaeche">
                <div className="ui-wahlzeile">
                  <b>
                    {name(gewaehlt.raum)}
                    <span className="ui-neben">
                      , {zahlText(flaecheVon(gewaehlt.punkte), 1)} m²
                      {(() => {
                        const t = anlage.teile.find((x) => x.id === gewaehlt.raum)?.werte.flaeche;
                        return typeof t === "number" ? `, eingetragen ${zahlText(t, 1)} m²` : "";
                      })()}
                    </span>
                  </b>
                  <div className="ui-reihe">
                    <button type="button" className="ui-btn" onClick={() => setzePunkte(drehe(gewaehlt.punkte, 90))}>
                      Um 90° drehen
                    </button>
                    <button
                      type="button"
                      className="ui-btn"
                      onClick={() => {
                        setzePunkte(null);
                        setWahl(null);
                      }}
                    >
                      Aus dem Plan nehmen
                    </button>
                  </div>
                </div>
                <NameFeld
                  key={gewaehlt.raum + name(gewaehlt.raum)}
                  wert={name(gewaehlt.raum)}
                  onFertig={(n) => benenne(gewaehlt.raum, n)}
                />
                <div className="gr-name">
                  <FertigFeld
                    label="Winkel im Plan"
                    einheit="°"
                    min={-360}
                    max={360}
                    hinweis="für schräg stehende Gebäudeteile, zum Beispiel eine Garage. Oder ziehe am runden Pfeil"
                    wert={winkelVon(gewaehlt.punkte)}
                    onFertig={(x) => setzePunkte(drehe(gewaehlt.punkte, x - winkelVon(gewaehlt.punkte)))}
                  />
                </div>
                <div className="gr-seiten">
                  {gewaehlt.punkte.map((_, i) => (
                    <div key={i}>
                      <FertigFeld
                        einheit="m"
                        min={0.2}
                        max={100}
                        label={`Wand ${i + 1}, ${lage(gewaehlt.punkte, i)}`}
                        wert={seite(gewaehlt.punkte, i)}
                        onFertig={(x) => setzePunkte(setzeSeite(gewaehlt.punkte, i, x))}
                      />
                      <button
                        type="button"
                        className="ui-btn"
                        aria-label={`Wand ${i + 1} teilen`}
                        onClick={() => setzePunkte(teileSeite(gewaehlt.punkte, i))}
                      >
                        Teilen
                      </button>
                    </div>
                  ))}
                </div>
              </div>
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
        <Karte
          titel="Außenflächen aus dem Grundriss"
          info={
            <p>
              So liest FLUX den Plan. Fehlt eine Wand oder ist eine zu viel, liegen zwei Räume zu weit auseinander: Bis
              45 cm Abstand gelten sie als Nachbarn. Beim geneigten Dach zählt hier die Grundfläche, mit eingetragener
              Neigung rechnet FLUX beim Übernehmen um.
            </p>
          }
        >
          {schief.map(([unten, oben]) => (
            <Hinweisbox key={unten + oben}>
              {wertText(FELD, unten)} und {wertText(FELD, oben)} liegen im Plan nicht übereinander. Böden und Decken
              stimmen dann nicht, zum Beispiel steht „Erdreich“ statt Keller.{" "}
              <button
                type="button"
                className="ui-btn"
                onClick={() => {
                  setGeschoss(unten === "keller" ? unten : oben);
                  setWahl(null);
                  setModus({ art: "geschoss" });
                  setZoom(1);
                  svg.current?.scrollIntoView({ block: "center", behavior: "smooth" });
                }}
              >
                Ausrichten
              </button>
            </Hinweisbox>
          ))}
          {ergebnis.map((ergebnis) => (
            <Klappzeile
              key={ergebnis.raum}
              name={name(ergebnis.raum)}
              neben={
                ergebnis.flaechen.length
                  ? `${ergebnis.flaechen.length} ${ergebnis.flaechen.length === 1 ? "Fläche" : "Flächen"}`
                  : "keine Außenflächen"
              }
              wert={`${zahlText(ergebnis.m2, 1)} m²`}
            >
              <ul className="gr-liste">
                {ergebnis.flaechen.map((x, i) => (
                  <li key={i}>
                    <span>{text(x)}</span>
                    <span>{x.laenge != null ? `${zahlText(x.laenge, 2)} m` : `${zahlText(x.m2!, 1)} m²`}</span>
                  </li>
                ))}
              </ul>
            </Klappzeile>
          ))}
          <button type="button" className="ui-btn haupt ui-abstand" onClick={fertig}>
            Bei den Räumen übernehmen
          </button>
        </Karte>
      )}
    </>
  );
}

// Umbenennen erst am Ende der Eingabe, sonst entstünde für jeden Buchstaben ein neuer Name.
function NameFeld({ wert, onFertig }: { wert: string; onFertig: (n: string) => void }) {
  const [neu, setNeu] = useState(wert);
  return (
    <div className="gr-name">
      <Feld label="Name des Raums">
        <input
          className="ui-eingabe"
          value={neu}
          onChange={(e) => setNeu(e.target.value)}
          onBlur={() => {
            if (neu.trim()) {
              onFertig(neu);
            } else {
              setNeu(wert);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
        />
      </Feld>
    </div>
  );
}

// Erst am Ende der Eingabe übernehmen, sonst springt der Raum bei jeder Ziffer.
function FertigFeld({
  wert,
  onFertig,
  ...feldangaben
}: {
  label: string;
  einheit: string;
  min: number;
  max: number;
  hinweis?: string;
  wert: number;
  onFertig: (x: number) => void;
}) {
  const [neu, setNeu] = useState<number | null>(null);
  const fertig = () => {
    if (neu != null && neu !== wert) onFertig(neu);
    setNeu(null);
  };

  return (
    <div
      onBlur={fertig}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLElement).blur();
      }}
    >
      <ZahlFeld {...feldangaben} wert={neu ?? wert} onChange={(x) => setNeu(x === "" ? null : x)} />
    </div>
  );
}

// Wo liegt die Wand im Plan? Unabhängig von der Himmelsrichtung, damit man sie im Bild findet.
function lage(p: Punkt[], i: number): string {
  const r = rahmen([p])!;
  const a = p[i];
  const b = p[(i + 1) % p.length];
  const mx = (a[0] + b[0]) / 2 - r.x - r.b / 2;
  const my = (a[1] + b[1]) / 2 - r.y - r.h / 2;
  const quer = Math.abs(a[1] - b[1]) < Math.abs(a[0] - b[0]);
  return quer ? (my < 0 ? "oben" : "unten") : mx < 0 ? "links" : "rechts";
}
