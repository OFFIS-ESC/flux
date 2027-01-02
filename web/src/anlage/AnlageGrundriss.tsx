// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Grundriss zeichnen: je Geschoss die Räume als Rechtecke oder Vielecke, auf Wunsch über dem Bauplan als Hintergrund.
// Daraus entstehen auf Wunsch die Außenflächen der Räume.

import { useMemo, useRef, useState, type PointerEvent as Zeiger, type ReactNode } from "react";
import {
  wandTeile,
  auswerten,
  bildRahmen,
  deckung,
  rahmen,
  type Plan,
  type PlanBild,
  type PlanRaum,
  type Punkt,
} from "../../../server/src/gemeinsam/anlage/grundriss";
import { aendere, wertText, type Anlage, type Teil } from "../../../server/src/gemeinsam/anlage/modell";
import { Karte, Umschalter } from "../ui/Bausteine";
import { Formular, ZahlFeld } from "../ui/Formular";
import { benenneInListe } from "./AnlageRaeume";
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
import { FELD, rund, type Modus, type Zug, type Zieh, schieb, Zeichenflaeche, Nordpfeil } from "./GrundrissZeichnung";
import type { AnlageStand } from "./anlageStand";
import {
  leer,
  fang,
  setzeSicht,
  bauplanAktionen,
  raumZiehen,
  raumSetzen,
  zeigerBedienung,
  fluchtlinien,
  flaechenUebernahme,
} from "./grundrissAktionen";

// Himmelsrichtung und Dicke der Außenwand.
function PlanAngaben({ plan, setze }: { plan: Plan; setze: (p: Plan) => void }) {
  return (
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
  );
}

// Räume dieses Geschosses, die noch nicht gezeichnet sind.
function FehlendeRaeume({
  fehlt,
  bild,
  setWahl,
  setModus,
  dazu,
}: {
  fehlt: Teil[];
  bild: PlanBild | undefined;
  setWahl: React.Dispatch<React.SetStateAction<string | null>>;
  setModus: React.Dispatch<React.SetStateAction<Modus | null>>;
  dazu: (teil: Teil) => void;
}) {
  return (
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
  );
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
  setzeSicht({ zug, zieh, bild, gesamtrahmen, zoom, mitte, sicht });

  const sichtfeld = sicht.current;
  const breite = svg.current?.clientWidth || Math.min(1080, window.innerWidth - 50);
  const schriftgroesse = (sichtfeld.b / breite) * (breite < 600 ? 10 : 16);
  // etwa 10 oder 16 Pixel
  const ort = (e: Zeiger): Punkt => {
    const m = svg.current!.getScreenCTM()!.inverse();
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    return [p.x, p.y];
  };

  const { setzeBild, schiebeGeschoss, lade, nimmMass, richteAus } = bauplanAktionen({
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
  });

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

  const { ziehe, ende, beginne } = raumZiehen({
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
  });

  const { raumGezeichnet, setzePunkte, dazu } = raumSetzen({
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
  });

  const { hebeAn, fuehre, lasse } = zeigerBedienung({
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
  });

  const messbar = modus?.art === "mass" && modus.p.length === 2;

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

  const { flucht } = fluchtlinien({ zug, zieh, hier, wahl, unten, luecke });

  const ergebnis = auswerten(
    { ...plan, stockwerke: stoecke.map((g) => ({ geschoss: g, raeume: passend(g) })) },
    {
      keller: anlage.gebaeude.keller,
      dach: anlage.gebaeude.dach,
      raeume: raeume.map((t) => ({ id: t.id, unbeheizt: t.werte.unbeheizt === true, geschoss: t.werte.geschoss })),
    },
  );

  const { fertig } = flaechenUebernahme({ ergebnis, anlage, stand, melde });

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
              <FehlendeRaeume fehlt={fehlt} bild={bild} setWahl={setWahl} setModus={setModus} dazu={dazu} />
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
            <PlanAngaben plan={plan} setze={setze} />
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
