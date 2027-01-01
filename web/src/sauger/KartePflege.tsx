// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Karte eines Roboters auf den Grundriss legen, seine Abschnitte den Räumen zuordnen, Sperrzonen und Teppiche
// bearbeiten.

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { innen, type Punkt } from "../anlage/grundriss";
import { nf } from "../chartUtils";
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
import { stelle, zumPlan, zumRoboter, type Passung } from "./lage";

const KEINE: Passung = { dreh: 0, x: 0, y: 0, mass: 1 };
const mitteVon = (k: RoboKarte): Punkt => [k.links + (k.b * k.raster) / 2, k.unten + (k.h * k.raster) / 2];

const ort = (svg: SVGSVGElement, e: PointerEvent): Punkt => {
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse());
  return [p.x, p.y];
};

export function KartePflege({ s, tue, melde }: { s: Stand; tue: Tue; melde: (m: Rueckmeldung) => void }) {
  const [id, setId] = useState(s.sauger.find((r) => r.karte && !r.karte.bereit)?.id ?? s.sauger[0].id);
  const r = s.sauger.find((x) => x.id === id) ?? s.sauger[0];
  const [k, lade] = useKarte(r.id, 30_000);
  const [teil, setTeil] = useState<"lage" | "zonen">("lage");
  const bereit = !!k?.zuordnung;
  return (
    <>
      {s.sauger.length > 1 && (
        <Umschalter
          label="Roboter"
          wert={r.id}
          onChange={(v) => {
            setId(v);
            setTeil("lage");
          }}
          optionen={s.sauger.map((x) => ({ v: x.id, l: x.label }))}
        />
      )}
      {!k ? (
        <Karte>
          <div className="ui-leer">
            {r.karteFehler ? (
              <>
                {r.karteFehler}. Lege die Karte {r.kann.app} an, FLUX versucht es alle zwei Minuten erneut.
              </>
            ) : (
              (r.fehler ?? "Die Karte wird geladen …")
            )}
          </div>
        </Karte>
      ) : (
        <>
          {bereit && r.kann.zonen && (
            <Umschalter
              label="Was bearbeiten"
              wert={teil}
              onChange={setTeil}
              optionen={[
                { v: "lage", l: "Räume zuordnen" },
                { v: "zonen", l: r.kann.teppiche ? "Sperrzonen und Teppiche" : "Sperrzonen" },
              ]}
            />
          )}
          {teil === "zonen" && bereit && r.kann.zonen ? (
            <ZonenPflege key={`z${r.id}${k.id}`} s={s} r={r} k={k} tue={tue} melde={melde} lade={lade} />
          ) : (
            <LagePflege key={`l${r.id}${k.id}`} s={s} r={r} k={k} tue={tue} melde={melde} lade={lade} />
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
function LagePflege({ s, r, k, tue, melde, lade }: Teil) {
  const mitPlan = geschosse(s.raeume.filter((x) => x.punkte));
  const alle = geschosse(s.raeume);
  const [z, setZ] = useState<Zuordnung>(
    () => k.zuordnung ?? { geschoss: mitPlan[0] ?? alle[0] ?? "", passung: KEINE, raeume: {} },
  );
  const [offen, setOffen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [guete, setGuete] = useState<number | null>(null);
  const [wahl, setWahl] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [zug, setZug] = useState<{ von: Punkt; p: Passung } | null>(null);
  const aendere = (p: Partial<Zuordnung>) => {
    setZ((x) => ({ ...x, ...p }));
    setOffen(true);
  };
  const hier = s.raeume.filter((x) => x.geschoss === z.geschoss);
  const plan = hier.some((x) => x.punkte);
  const name = (x: string) => s.raeume.find((y) => y.id === x)?.name ?? "gelöschter Raum";
  const suche = async (g?: string) => {
    setBusy(true);
    try {
      const j = await (await fetch(`api/sauger/${r.id}/lage${g ? `?geschoss=${g}` : ""}`)).json();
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
    if (!k.zuordnung && mitPlan.length) void suche();
  }, []);
  const neuVorschlagen = async () => {
    const j = await tue(`${r.id}/vorschlag`, z);
    if (j.ok) aendere({ raeume: j.raeume });
  };
  const dreh = (g: number) =>
    aendere({ passung: stelle(z.passung, { dreh: (z.passung.dreh + g + 360) % 360 }, mitteVon(k)) });
  const mass = (f: number) =>
    aendere({
      passung: stelle(
        z.passung,
        { mass: Math.round(Math.max(0.7, Math.min(1.4, z.passung.mass + f)) * 1000) / 1000 },
        mitteVon(k),
      ),
    });

  const speichere = async () => {
    setBusy(true);
    const e = await tue(`${r.id}/zuordnung`, z);
    setBusy(false);
    if (e.ok) {
      setOffen(false);
      setGuete(null);
      await lade();
    }

    melde(e.ok ? { ok: true, text: `„${r.label}“ kennt jetzt die Räume.` } : { ok: false, text: e.error });
  };

  const verwerfe = () => {
    setZ(k.zuordnung ?? { ...z, raeume: {} });
    setOffen(false);
    setGuete(null);
  };

  const belegt = new Map(Object.entries(z.raeume).flatMap(([a, l]) => l.map((x) => [x, Number(a)] as const)));
  const frei = k.abschnitte.filter((a) => !z.raeume[a.id]?.length);
  const fehlt = hier.filter((x) => !belegt.has(x.id) && !x.kalt);
  const um = (a: number) =>
    k.abschnitte
      .find((x) => x.id === a)!
      .umrisse.map(
        (l) =>
          `M${l
            .map((q) =>
              zumPlan(z.passung, q)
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
        zusatz={k.zuordnung ? undefined : "noch nicht bestätigt"}
        rechts={
          alle.length > 1 ? (
            <Umschalter
              label="Geschoss"
              wert={z.geschoss}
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
              reinigt der Roboter sie immer zusammen. Trennen lässt er sich nur {r.kann.app}.
            </p>
            <p>
              Wird der Roboter in ein anderes Geschoss getragen, hat er dort eine andere Karte. FLUX merkt sich die
              Zuordnung je Karte.
            </p>
          </>
        }
      >
        {!k.zuordnung && offen && (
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
              label={`Karte von ${r.label} auf dem Grundriss`}
              className="sr-schieben"
              onPointerDown={(e) => {
                svg.current!.setPointerCapture(e.pointerId);
                setZug({ von: ort(svg.current!, e), p: z.passung });
              }}
              onPointerMove={(e) => {
                if (!zug) return;
                const q = ort(svg.current!, e);
                aendere({ passung: { ...zug.p, x: zug.p.x + q[0] - zug.von[0], y: zug.p.y + q[1] - zug.von[1] } });
              }}
              onPointerUp={() => setZug(null)}
              onPointerCancel={() => setZug(null)}
            >
              {(gr) => (
                <g className="sr-abschnitte" pointerEvents="none" strokeWidth={gr * 0.16}>
                  {k.abschnitte.map((a, i) => (
                    <path
                      key={a.id}
                      className={wahl === a.id ? "an" : ""}
                      style={{ "--af": `hsl(${(i * 67) % 360} 62% 45%)` } as React.CSSProperties}
                      d={um(a.id)}
                    />
                  ))}
                </g>
              )}
            </GeschossPlan>
            <div className="ui-reihe ui-abstand">
              <button type="button" className="ui-btn haupt" disabled={busy} onClick={() => void suche(z.geschoss)}>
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
        {k.abschnitte.map((a, i) => (
          <div
            key={a.id}
            className="sr-zuordnung"
            onPointerEnter={() => setWahl(a.id)}
            onPointerLeave={() => setWahl(null)}
            style={{ "--af": `hsl(${(i * 67) % 360} 62% 45%)` } as React.CSSProperties}
          >
            <span className="sr-abschnitt">
              <i />
              {a.name}
              <span className="ui-neben">{nf(a.m2, 0)} m²</span>
            </span>
            <Mehrfach
              label={`Räume für ${a.name}`}
              optionen={hier.map((x) => ({ v: x.id, l: x.name }))}
              an={(x) => belegt.get(x) === a.id}
              onToggle={(x) => {
                const n = Object.fromEntries(Object.entries(z.raeume).map(([b, l]) => [b, l.filter((y) => y !== x)]));
                if (belegt.get(x) !== a.id) n[a.id] = [...(n[a.id] ?? []), x];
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
function ZonenPflege({ s, r, k, tue, melde, lade }: Teil) {
  const p = k.zuordnung!.passung;
  const hier = s.raeume.filter((x) => x.geschoss === k.zuordnung!.geschoss);
  const [z, setZ] = useState<Zonen>(k.zonen);
  const [offen, setOffen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [werk, setWerk] = useState<keyof Zonen | null>(null);
  const [wahl, setWahl] = useState<[keyof Zonen, number] | null>(null);
  const [zug, setZug] = useState<Zug | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!offen) setZ(k.zonen);
  }, [k.zonen]);
  const setze = (art: keyof Zonen, i: number, w: number[]) => {
    setZ((x) => ({ ...x, [art]: x[art].map((y, n) => (n === i ? w : y)) }));
    setOffen(true);
  };
  const rob = (q: Punkt) => zumRoboter(p, q);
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

  const bewegt = (e: PointerEvent) => {
    if (!zug) return;
    const q = ort(svg.current!, e);
    if (zug.art === "neu") return setZug({ ...zug, bis: q });
    if (!wahl) return;
    const a = rob(zug.von);
    const b = rob(q);
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const o = zug.alt;
    const rest = o.slice(4);
    setze(
      wahl[0],
      wahl[1],
      zug.art === "schieben"
        ? [o[0] + dx, o[1] + dy, o[2] + dx, o[3] + dy, ...rest]
        : [o[0], o[1], o[2] + dx, o[3] + dy, ...rest],
    );
  };

  const fertig = () => {
    if (zug?.art === "neu" && werk) {
      const w = ausZug(zug.von, zug.bis);
      const gross =
        werk === "linien" ? Math.hypot(w[2] - w[0], w[3] - w[1]) > 200 : w[2] - w[0] > 200 && w[3] - w[1] > 200;
      if (gross) {
        setWahl([werk, z[werk].length]);
        setZ({ ...z, [werk]: [...z[werk], w] });
        setOffen(true);
        setWerk(null);
      } else {
        melde({ ok: false, text: "Ziehe ein größeres Stück auf, mindestens 20 cm." });
      }
    } else if (zug?.art === "groesse" && wahl && wahl[0] !== "linien") {
      const w = z[wahl[0]][wahl[1]];
      setze(wahl[0], wahl[1], [...recht([w[0], w[1]], [w[2], w[3]]), ...w.slice(4)]);
    }

    setZug(null);
  };

  const speichere = async () => {
    setBusy(true);
    const e = await tue(`${r.id}/zonen`, z);
    setBusy(false);
    if (e.ok) {
      setOffen(false);
      setWahl(null);
      await lade();
    }

    melde(
      e.ok ? { ok: true, text: `An „${r.label}“ übertragen.` } : { ok: false, text: `Nicht übertragen: ${e.error}` },
    );
  };

  const g = wahl && z[wahl[0]][wahl[1]];
  const ecke = g ? zumPlan(p, [g[2], g[3]]) : null;
  const im = (w: number[]): string => {
    const l = zonenEck(p, w);
    const m: Punkt = [(l[0][0] + l[2][0]) / 2, (l[0][1] + l[2][1]) / 2];
    return hier.find((x) => x.punkte && innen(m, x.punkte))?.name ?? "außerhalb der Räume";
  };

  const groesse = (art: keyof Zonen, w: number[]) =>
    art === "linien"
      ? `${nf((Math.hypot(w[2] - w[0], w[3] - w[1]) * p.mass) / 1000, 1)} m`
      : `${nf((Math.abs(w[2] - w[0]) * p.mass) / 1000, 1)} × ${nf((Math.abs(w[3] - w[1]) * p.mass) / 1000, 1)} m`;

  return (
    <>
      <Karte
        titel={r.kann.teppiche ? "Sperrzonen und Teppiche" : "Sperrzonen"}
        info={
          <>
            <p>
              Wähle oben, was du zeichnen willst, und ziehe es im Plan auf. Tippe etwas Vorhandenes an, um es zu
              verschieben, an der Ecke zu vergrößern oder zu löschen.
            </p>
            <p>
              Gespeichert wird in der Karte des Roboters. Was du {r.kann.app} änderst, erscheint hier nach spätestens 15
              Minuten.
            </p>
            {!r.kann.teppiche && (
              <p>Teppiche erkennt dieser Roboter selbst, von Hand einzeichnen lassen sie sich bei ihm nicht.</p>
            )}
          </>
        }
      >
        {aktiv(r) && (
          <Hinweisbox>„{r.label}“ ist unterwegs. Ändern kannst du die Karte, sobald er fertig ist.</Hinweisbox>
        )}
        <Mehrfach
          label="Neu zeichnen"
          optionen={WERKZEUG.filter(
            (w) =>
              (w.v !== "teppiche" || r.kann.teppiche) &&
              (w.v !== "keinWisch" || r.kann.arten.some((x) => x !== "saugen")),
          ).map((w) => ({ v: w.v, l: `+ ${w.l}` }))}
          an={(v) => werk === v}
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
          ebenen={[{ id: r.id, name: r.label, karte: { ...k, weg: [], roboter: null }, passung: p }]}
          zonen={false}
          weg={false}
          label="Zonen im Grundriss"
          className={werk || zug || wahl ? "sr-zeichnen" : undefined}
          onPointerDown={faengtAn}
          onPointerMove={bewegt}
          onPointerUp={fertig}
          onPointerCancel={() => setZug(null)}
        >
          {(gr) => (
            <>
              <ZonenBild
                p={p}
                z={z}
                erkannt={k.erkannt}
                gr={gr}
                wahl={wahl}
                onWahl={
                  werk
                    ? undefined
                    : (e, art, i) => {
                        e.stopPropagation();
                        svg.current!.setPointerCapture(e.pointerId);
                        setWahl([art, i]);
                        if (e.pointerType === "mouse" || (wahl?.[0] === art && wahl[1] === i)) {
                          setZug({ art: "schieben", von: ort(svg.current!, e), alt: z[art][i] });
                        }
                      }
                }
              />
              {zug?.art === "neu" && werk && (
                <ZonenBild
                  p={p}
                  gr={gr}
                  z={{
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
                    setZug({ art: "groesse", von: ort(svg.current!, e), alt: g! });
                  }}
                >
                  <circle cx={ecke[0]} cy={ecke[1]} r={gr * 1.7} fill="transparent" />
                  <circle cx={ecke[0]} cy={ecke[1]} r={gr * 0.6} strokeWidth={gr * 0.2} className="punkt" />
                </g>
              )}
            </>
          )}
        </GeschossPlan>
        <PlanLegende ebenen={[{ id: r.id, name: r.label, karte: { ...k, zonen: z }, passung: p }]} />
        {wahl && g && (
          <div className="ui-reihe ui-abstand">
            <span>
              {WERKZEUG.find((w) => w.v === wahl[0])?.l}, {im(g)}, {groesse(wahl[0], g)}
            </span>
            <button
              type="button"
              className="ui-btn"
              onClick={() => {
                setZ({ ...z, [wahl[0]]: z[wahl[0]].filter((_, i) => i !== wahl[1]) });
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
        busy={busy || aktiv(r)}
        onSpeichern={() => void speichere()}
        onVerwerfen={() => {
          setZ(k.zonen);
          setOffen(false);
          setWahl(null);
        }}
      />
    </>
  );
}
