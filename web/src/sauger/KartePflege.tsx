// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Karte eines Roboters auf den Grundriss legen, seine Abschnitte den Räumen zuordnen, Sperrzonen und Teppiche
// bearbeiten.

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { innen, type Punkt } from "../../../server/src/gemeinsam/anlage/grundriss";
import { zahlText } from "../ui/chartUtils";
import { Hinweisbox, Karte, Umschalter, type Rueckmeldung } from "../ui/Bausteine";
import { Mehrfach } from "../ui/Formular";
import { SpeicherLeiste } from "../ui/entwurf";
import {
  aktiv,
  geschossName,
  geschosse,
  useKarte,
  type Robo,
  type RoboKarte,
  type Stand,
  type Tue,
  type Zonen,
  type Zuordnung,
} from "./daten";
import { GeschossPlan, PlanLegende, ZonenBild, zonenEck } from "./GeschossPlan";
import { stelle, zumPlan, zumRoboter, type Passung } from "../../../server/src/gemeinsam/sauger/lage";

const KEINE: Passung = { dreh: 0, x: 0, y: 0, mass: 1 };
const mitteVon = (k: RoboKarte): Punkt => [k.links + (k.b * k.raster) / 2, k.unten + (k.h * k.raster) / 2];

const ort = (svg: SVGSVGElement, e: PointerEvent): Punkt => {
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse());
  return [p.x, p.y];
};

export function KartePflege({ stand, tue, melde }: { stand: Stand; tue: Tue; melde: (m: Rueckmeldung) => void }) {
  const [id, setId] = useState(stand.sauger.find((r) => r.karte && !r.karte.bereit)?.id ?? stand.sauger[0].id);
  const roboter = stand.sauger.find((x) => x.id === id) ?? stand.sauger[0];
  const [karte, lade] = useKarte(roboter.id, 30_000);
  const [teil, setTeil] = useState<"lage" | "zonen">("lage");
  const bereit = !!karte?.zuordnung;
  return (
    <>
      {stand.sauger.length > 1 && (
        <Umschalter
          label="Roboter"
          wert={roboter.id}
          onChange={(v) => {
            setId(v);
            setTeil("lage");
          }}
          optionen={stand.sauger.map((x) => ({ v: x.id, l: x.label }))}
        />
      )}
      {!karte ? (
        <Karte>
          <div className="ui-leer">
            {roboter.karteFehler ? (
              <>
                {roboter.karteFehler}. Lege die Karte {roboter.kann.app} an, FLUX versucht es alle zwei Minuten erneut.
              </>
            ) : (
              (roboter.fehler ?? "Die Karte wird geladen …")
            )}
          </div>
        </Karte>
      ) : (
        <>
          {bereit && roboter.kann.zonen && (
            <Umschalter
              label="Was bearbeiten"
              wert={teil}
              onChange={setTeil}
              optionen={[
                { v: "lage", l: "Räume zuordnen" },
                { v: "zonen", l: roboter.kann.teppiche ? "Sperrzonen und Teppiche" : "Sperrzonen" },
              ]}
            />
          )}
          {teil === "zonen" && bereit && roboter.kann.zonen ? (
            <ZonenPflege
              key={`z${roboter.id}${karte.id}`}
              s={stand}
              r={roboter}
              k={karte}
              tue={tue}
              melde={melde}
              lade={lade}
            />
          ) : (
            <LagePflege
              key={`l${roboter.id}${karte.id}`}
              s={stand}
              r={roboter}
              k={karte}
              tue={tue}
              melde={melde}
              lade={lade}
            />
          )}
        </>
      )}
    </>
  );
}

interface Teil {
  s: Stand;
  r: Robo;
  k: RoboKarte;
  tue: Tue;
  melde: (m: Rueckmeldung) => void;
  lade: () => Promise<void>;
}

// Lage der Karte und Zuordnung der Räume. Beim ersten Mal schlägt FLUX beides vor, gespeichert wird erst auf
// Knopfdruck.
function LagePflege({ s: stand, r: roboter, k: karte, tue, melde, lade }: Teil) {
  const mitPlan = geschosse(stand.raeume.filter((x) => x.punkte));
  const alle = geschosse(stand.raeume);
  const [zuordnung, setZuordnung] = useState<Zuordnung>(
    () => karte.zuordnung ?? { geschoss: mitPlan[0] ?? alle[0] ?? "", passung: KEINE, raeume: {} },
  );
  const [offen, setOffen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [guete, setGuete] = useState<number | null>(null);
  const [wahl, setWahl] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [zug, setZug] = useState<{ von: Punkt; p: Passung } | null>(null);
  const aendere = (p: Partial<Zuordnung>) => {
    setZuordnung((x) => ({ ...x, ...p }));
    setOffen(true);
  };
  const hier = stand.raeume.filter((x) => x.geschoss === zuordnung.geschoss);
  const plan = hier.some((x) => x.punkte);
  const name = (x: string) => stand.raeume.find((y) => y.id === x)?.name ?? "gelöschter Raum";
  const suche = async (geschoss?: string) => {
    setBusy(true);
    try {
      const j = await (await fetch(`api/sauger/${roboter.id}/lage${geschoss ? `?geschoss=${geschoss}` : ""}`)).json();
      if (j.ok) {
        aendere({ geschoss: j.geschoss, passung: j.passung, raeume: j.raeume });
        setGuete(j.guete);
      } else {
        melde({ ok: false, text: j.error });
      }
    } catch {
      melde({ ok: false, text: "FLUX ist nicht erreichbar" });
    }

    setBusy(false);
  };

  useEffect(() => {
    if (!karte.zuordnung && mitPlan.length) void suche();
    // oxlint-disable-next-line react/exhaustive-deps -- eigene Eingaben bleiben stehen
  }, []);
  const neuVorschlagen = async () => {
    const j = await tue(`${roboter.id}/vorschlag`, zuordnung);
    if (j.ok) aendere({ raeume: j.raeume });
  };
  const dreh = (g: number) =>
    aendere({
      passung: stelle(zuordnung.passung, { dreh: (zuordnung.passung.dreh + g + 360) % 360 }, mitteVon(karte)),
    });
  const mass = (f: number) =>
    aendere({
      passung: stelle(
        zuordnung.passung,
        { mass: Math.round(Math.max(0.7, Math.min(1.4, zuordnung.passung.mass + f)) * 1000) / 1000 },
        mitteVon(karte),
      ),
    });

  const speichere = async () => {
    setBusy(true);
    const ergebnis = await tue(`${roboter.id}/zuordnung`, zuordnung);
    setBusy(false);
    if (ergebnis.ok) {
      setOffen(false);
      setGuete(null);
      await lade();
    }

    melde(
      ergebnis.ok
        ? { ok: true, text: `„${roboter.label}“ kennt jetzt die Räume.` }
        : { ok: false, text: ergebnis.error },
    );
  };

  const verwerfe = () => {
    setZuordnung(karte.zuordnung ?? { ...zuordnung, raeume: {} });
    setOffen(false);
    setGuete(null);
  };

  const belegt = new Map(Object.entries(zuordnung.raeume).flatMap(([a, l]) => l.map((x) => [x, Number(a)] as const)));
  const frei = karte.abschnitte.filter((a) => !zuordnung.raeume[a.id]?.length);
  const fehlt = hier.filter((x) => !belegt.has(x.id) && !x.kalt);
  const umrisseVon = (abschnittId: number) =>
    karte.abschnitte
      .find((x) => x.id === abschnittId)!
      .umrisse.map(
        (l) =>
          `M${l
            .map((q) =>
              zumPlan(zuordnung.passung, q)
                .map((n) => n.toFixed(2))
                .join(" "),
            )
            .join("L")}Z`,
      )
      .join("");

  return (
    <>
      <Karte
        titel="Karte und Räume"
        zusatz={karte.zuordnung ? undefined : "noch nicht bestätigt"}
        rechts={
          alle.length > 1 ? (
            <Umschalter
              label="Geschoss"
              wert={zuordnung.geschoss}
              onChange={(g) => (mitPlan.includes(g) ? void suche(g) : aendere({ geschoss: g, raeume: {} }))}
              optionen={alle.map((g) => ({ v: g, l: geschossName(g, true) }))}
            />
          ) : undefined
        }
        info={
          <>
            <p>
              Farbig liegt die Karte des Roboters über deinem Grundriss. FLUX sucht die passende Lage selbst. Stimmt sie
              nicht, ziehe die Karte mit dem Finger oder der Maus und drehe sie mit den Knöpfen.
            </p>
            <p>
              Darunter steht, welcher Abschnitt der Karte zu welchem Raum gehört. Umfasst ein Abschnitt mehrere Räume,
              reinigt der Roboter sie immer zusammen. Trennen lässt er sich nur {roboter.kann.app}.
            </p>
            <p>
              Wird der Roboter in ein anderes Geschoss getragen, hat er dort eine andere Karte. FLUX merkt sich die
              Zuordnung je Karte.
            </p>
          </>
        }
      >
        {!karte.zuordnung && offen && (
          <Hinweisbox>
            {guete == null
              ? "FLUX hat noch keinen Vorschlag."
              : guete > 0.75
                ? "FLUX hat die Karte eingepasst. Prüfe Lage und Räume und speichere dann."
                : "FLUX ist sich bei der Lage nicht sicher. Prüfe sie genau oder rücke die Karte selbst zurecht."}
          </Hinweisbox>
        )}
        {plan ? (
          <>
            <GeschossPlan
              svgRef={svg}
              raeume={hier}
              rand={1.2}
              label={`Karte von ${roboter.label} auf dem Grundriss`}
              className="sr-schieben"
              onPointerDown={(e) => {
                svg.current!.setPointerCapture(e.pointerId);
                setZug({ von: ort(svg.current!, e), p: zuordnung.passung });
              }}
              onPointerMove={(e) => {
                if (!zug) return;
                const q = ort(svg.current!, e);
                aendere({ passung: { ...zug.p, x: zug.p.x + q[0] - zug.von[0], y: zug.p.y + q[1] - zug.von[1] } });
              }}
              onPointerUp={() => setZug(null)}
              onPointerCancel={() => setZug(null)}
            >
              {(groesse) => (
                <g className="sr-abschnitte" pointerEvents="none" strokeWidth={groesse * 0.16}>
                  {karte.abschnitte.map((a, i) => (
                    <path
                      key={a.id}
                      className={wahl === a.id ? "an" : ""}
                      style={{ "--af": `hsl(${(i * 67) % 360} 62% 45%)` } as React.CSSProperties}
                      d={umrisseVon(a.id)}
                    />
                  ))}
                </g>
              )}
            </GeschossPlan>
            <div className="ui-reihe ui-abstand">
              <button
                type="button"
                className="ui-btn haupt"
                disabled={busy}
                onClick={() => void suche(zuordnung.geschoss)}
              >
                {busy ? "Sucht …" : "Automatisch einpassen"}
              </button>
              <span className="ui-reihe" role="group" aria-label="Karte drehen">
                <button type="button" className="ui-btn" onClick={() => dreh(-90)}>
                  −90°
                </button>
                <button type="button" className="ui-btn" onClick={() => dreh(-1)}>
                  −1°
                </button>
                <button type="button" className="ui-btn" onClick={() => dreh(1)}>
                  +1°
                </button>
                <button type="button" className="ui-btn" onClick={() => dreh(90)}>
                  +90°
                </button>
              </span>
              <span className="ui-reihe" role="group" aria-label="Karte kleiner oder größer">
                <button type="button" className="ui-btn" aria-label="Karte kleiner" onClick={() => mass(-0.01)}>
                  −
                </button>
                <button type="button" className="ui-btn" aria-label="Karte größer" onClick={() => mass(0.01)}>
                  +
                </button>
              </span>
              <button type="button" className="ui-btn" onClick={() => void neuVorschlagen()}>
                Räume neu vorschlagen
              </button>
            </div>
          </>
        ) : (
          <Hinweisbox>
            In diesem Geschoss ist noch kein Grundriss gezeichnet. Du kannst die Räume trotzdem zuordnen, sie erscheinen
            dann als Liste. Den Grundriss zeichnest du unter <a href="#/anlage">Gebäude & Anlagen</a>.
          </Hinweisbox>
        )}
      </Karte>
      <Karte titel="Welcher Abschnitt ist welcher Raum?" zusatz={frei.length ? `${frei.length} offen` : "vollständig"}>
        {karte.abschnitte.map((abschnitt, i) => (
          <div
            key={abschnitt.id}
            className="sr-zuordnung"
            onPointerEnter={() => setWahl(abschnitt.id)}
            onPointerLeave={() => setWahl(null)}
            style={{ "--af": `hsl(${(i * 67) % 360} 62% 45%)` } as React.CSSProperties}
          >
            <span className="sr-abschnitt">
              <i />
              {abschnitt.name}
              <span className="ui-neben">{zahlText(abschnitt.m2, 0)} m²</span>
            </span>
            <Mehrfach
              label={`Räume für ${abschnitt.name}`}
              optionen={hier.map((x) => ({ v: x.id, l: x.name }))}
              istGewaehlt={(x) => belegt.get(x) === abschnitt.id}
              onToggle={(x) => {
                const n = Object.fromEntries(
                  Object.entries(zuordnung.raeume).map(([b, l]) => [b, l.filter((y) => y !== x)]),
                );
                if (belegt.get(x) !== abschnitt.id) n[abschnitt.id] = [...(n[abschnitt.id] ?? []), x];
                aendere({ raeume: n });
              }}
            />
          </div>
        ))}
        {fehlt.length > 0 && (
          <p className="ui-neben">
            Ohne Abschnitt, also für diesen Roboter nicht erreichbar: {fehlt.map((x) => name(x.id)).join(", ")}
          </p>
        )}
      </Karte>
      <SpeicherLeiste offen={offen} busy={busy} onSpeichern={() => void speichere()} onVerwerfen={verwerfe} />
    </>
  );
}

const WERKZEUG: Array<{ v: keyof Zonen; l: string; neu: string }> = [
  { v: "sperr", l: "Sperrzone", neu: "Der Roboter fährt hier nicht hinein." },
  { v: "keinWisch", l: "Nicht wischen", neu: "Hier saugt er nur." },
  { v: "linien", l: "Virtuelle Wand", neu: "Diese Linie überquert er nicht." },
  {
    v: "teppiche",
    l: "Teppich",
    neu: "Hier hebt er die Wischpads an, je nach Einstellung in der App des Herstellers.",
  },
];

type Zug = { art: "neu"; von: Punkt; bis: Punkt } | { art: "schieben" | "groesse"; von: Punkt; alt: number[] };

// Zonen zeichnen, verschieben, in der Größe ändern und löschen. Sie gelten, sobald sie beim Roboter gespeichert sind.
function ZonenPflege({ s: stand, r: roboter, k: karte, tue, melde, lade }: Teil) {
  const passung = karte.zuordnung!.passung;
  const hier = stand.raeume.filter((x) => x.geschoss === karte.zuordnung!.geschoss);
  const [zonen, setZonen] = useState<Zonen>(karte.zonen);
  const [offen, setOffen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [werk, setWerk] = useState<keyof Zonen | null>(null);
  const [wahl, setWahl] = useState<[keyof Zonen, number] | null>(null);
  const [zug, setZug] = useState<Zug | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!offen) setZonen(karte.zonen);
    // oxlint-disable-next-line react/exhaustive-deps -- eigene Eingaben bleiben stehen
  }, [karte.zonen]);
  const setze = (art: keyof Zonen, i: number, w: number[]) => {
    setZonen((x) => ({ ...x, [art]: x[art].map((y, n) => (n === i ? w : y)) }));
    setOffen(true);
  };
  const rob = (q: Punkt) => zumRoboter(passung, q);
  const recht = (a: Punkt, b: Punkt): number[] => [
    Math.min(a[0], b[0]),
    Math.min(a[1], b[1]),
    Math.max(a[0], b[0]),
    Math.max(a[1], b[1]),
  ];

  const ausZug = (a: Punkt, b: Punkt): number[] => (werk === "linien" ? [...rob(a), ...rob(b)] : recht(rob(a), rob(b)));
  const faengtAn = (e: PointerEvent) => {
    const q = ort(svg.current!, e);
    svg.current!.setPointerCapture(e.pointerId);
    if (werk) {
      setZug({ art: "neu", von: q, bis: q });
    } else {
      setWahl(null);
    }
  };

  const bewegt = (ereignis: PointerEvent) => {
    if (!zug) return;
    const punkt = ort(svg.current!, ereignis);
    if (zug.art === "neu") return setZug({ ...zug, bis: punkt });
    if (!wahl) return;
    const vonPunkt = rob(zug.von);
    const bisPunkt = rob(punkt);
    const dx = bisPunkt[0] - vonPunkt[0];
    const dy = bisPunkt[1] - vonPunkt[1];
    const alteZone = zug.alt;
    const rest = alteZone.slice(4);
    setze(
      wahl[0],
      wahl[1],
      zug.art === "schieben"
        ? [alteZone[0] + dx, alteZone[1] + dy, alteZone[2] + dx, alteZone[3] + dy, ...rest]
        : [alteZone[0], alteZone[1], alteZone[2] + dx, alteZone[3] + dy, ...rest],
    );
  };

  const fertig = () => {
    if (zug?.art === "neu" && werk) {
      const zonenwerte = ausZug(zug.von, zug.bis);
      const gross =
        werk === "linien"
          ? Math.hypot(zonenwerte[2] - zonenwerte[0], zonenwerte[3] - zonenwerte[1]) > 200
          : zonenwerte[2] - zonenwerte[0] > 200 && zonenwerte[3] - zonenwerte[1] > 200;
      if (gross) {
        setWahl([werk, zonen[werk].length]);
        setZonen({ ...zonen, [werk]: [...zonen[werk], zonenwerte] });
        setOffen(true);
        setWerk(null);
      } else {
        melde({ ok: false, text: "Ziehe ein größeres Stück auf, mindestens 20 cm." });
      }
    } else if (zug?.art === "groesse" && wahl && wahl[0] !== "linien") {
      const w = zonen[wahl[0]][wahl[1]];
      setze(wahl[0], wahl[1], [...recht([w[0], w[1]], [w[2], w[3]]), ...w.slice(4)]);
    }

    setZug(null);
  };

  const speichere = async () => {
    setBusy(true);
    const ergebnis = await tue(`${roboter.id}/zonen`, zonen);
    setBusy(false);
    if (ergebnis.ok) {
      setOffen(false);
      setWahl(null);
      await lade();
    }

    melde(
      ergebnis.ok
        ? { ok: true, text: `An „${roboter.label}“ übertragen.` }
        : { ok: false, text: `Nicht übertragen: ${ergebnis.error}` },
    );
  };

  const gewaehlteZone = wahl && zonen[wahl[0]][wahl[1]];
  const ecke = gewaehlteZone ? zumPlan(passung, [gewaehlteZone[2], gewaehlteZone[3]]) : null;
  const beschreibung = (w: number[]): string => {
    const l = zonenEck(passung, w);
    const m: Punkt = [(l[0][0] + l[2][0]) / 2, (l[0][1] + l[2][1]) / 2];
    return hier.find((x) => x.punkte && innen(m, x.punkte))?.name ?? "außerhalb der Räume";
  };

  const groesse = (art: keyof Zonen, w: number[]) =>
    art === "linien"
      ? `${zahlText((Math.hypot(w[2] - w[0], w[3] - w[1]) * passung.mass) / 1000, 1)} m`
      : `${zahlText((Math.abs(w[2] - w[0]) * passung.mass) / 1000, 1)} × ${zahlText((Math.abs(w[3] - w[1]) * passung.mass) / 1000, 1)} m`;

  return (
    <>
      <Karte
        titel={roboter.kann.teppiche ? "Sperrzonen und Teppiche" : "Sperrzonen"}
        info={
          <>
            <p>
              Wähle oben, was du zeichnen willst, und ziehe es im Plan auf. Tippe etwas Vorhandenes an, um es zu
              verschieben, an der Ecke zu vergrößern oder zu löschen.
            </p>
            <p>
              Gespeichert wird in der Karte des Roboters. Was du {roboter.kann.app} änderst, erscheint hier nach
              spätestens 15 Minuten.
            </p>
            {!roboter.kann.teppiche && (
              <p>Teppiche erkennt dieser Roboter selbst, von Hand einzeichnen lassen sie sich bei ihm nicht.</p>
            )}
          </>
        }
      >
        {aktiv(roboter) && (
          <Hinweisbox>„{roboter.label}“ ist unterwegs. Ändern kannst du die Karte, sobald er fertig ist.</Hinweisbox>
        )}
        <Mehrfach
          label="Neu zeichnen"
          optionen={WERKZEUG.filter(
            (w) =>
              (w.v !== "teppiche" || roboter.kann.teppiche) &&
              (w.v !== "keinWisch" || roboter.kann.arten.some((x) => x !== "saugen")),
          ).map((w) => ({ v: w.v, l: `+ ${w.l}` }))}
          istGewaehlt={(v) => werk === v}
          onToggle={(v) => {
            setWerk(werk === v ? null : v);
            setWahl(null);
          }}
        />
        {werk && (
          <p className="ui-neben">
            {werk === "linien" ? "Ziehe die Linie im Plan." : "Ziehe im Plan von einer Ecke zur gegenüberliegenden."}{" "}
            {WERKZEUG.find((w) => w.v === werk)!.neu}
          </p>
        )}
        <GeschossPlan
          svgRef={svg}
          raeume={hier}
          ebenen={[
            { id: roboter.id, name: roboter.label, karte: { ...karte, weg: [], roboter: null }, passung: passung },
          ]}
          zonen={false}
          weg={false}
          label="Zonen im Grundriss"
          className={werk || zug || wahl ? "sr-zeichnen" : undefined}
          onPointerDown={faengtAn}
          onPointerMove={bewegt}
          onPointerUp={fertig}
          onPointerCancel={() => setZug(null)}
        >
          {(groesse) => (
            <>
              <ZonenBild
                passung={passung}
                zonen={zonen}
                erkannt={karte.erkannt}
                groesse={groesse}
                wahl={wahl}
                onWahl={
                  werk
                    ? undefined
                    : (e, art, i) => {
                        e.stopPropagation();
                        svg.current!.setPointerCapture(e.pointerId);
                        setWahl([art, i]);
                        if (e.pointerType === "mouse" || (wahl?.[0] === art && wahl[1] === i)) {
                          setZug({ art: "schieben", von: ort(svg.current!, e), alt: zonen[art][i] });
                        }
                      }
                }
              />
              {zug?.art === "neu" && werk && (
                <ZonenBild
                  passung={passung}
                  groesse={groesse}
                  zonen={{
                    linien: [],
                    sperr: [],
                    keinWisch: [],
                    teppiche: [],
                    keinTeppich: [],
                    [werk]: [ausZug(zug.von, zug.bis)],
                  }}
                />
              )}
              {ecke && !werk && (
                <g
                  className="sr-griff"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    svg.current!.setPointerCapture(e.pointerId);
                    setZug({ art: "groesse", von: ort(svg.current!, e), alt: gewaehlteZone! });
                  }}
                >
                  <circle cx={ecke[0]} cy={ecke[1]} r={groesse * 1.7} fill="transparent" />
                  <circle cx={ecke[0]} cy={ecke[1]} r={groesse * 0.6} strokeWidth={groesse * 0.2} className="punkt" />
                </g>
              )}
            </>
          )}
        </GeschossPlan>
        <PlanLegende
          ebenen={[{ id: roboter.id, name: roboter.label, karte: { ...karte, zonen: zonen }, passung: passung }]}
        />
        {wahl && gewaehlteZone && (
          <div className="ui-reihe ui-abstand">
            <span>
              {WERKZEUG.find((w) => w.v === wahl[0])?.l}, {beschreibung(gewaehlteZone)},{" "}
              {groesse(wahl[0], gewaehlteZone)}
            </span>
            <button
              type="button"
              className="ui-btn"
              onClick={() => {
                setZonen({ ...zonen, [wahl[0]]: zonen[wahl[0]].filter((_, i) => i !== wahl[1]) });
                setWahl(null);
                setOffen(true);
              }}
            >
              Löschen
            </button>
          </div>
        )}
      </Karte>
      <SpeicherLeiste
        offen={offen}
        busy={busy || aktiv(roboter)}
        onSpeichern={() => void speichere()}
        onVerwerfen={() => {
          setZonen(karte.zonen);
          setOffen(false);
          setWahl(null);
        }}
      />
    </>
  );
}
