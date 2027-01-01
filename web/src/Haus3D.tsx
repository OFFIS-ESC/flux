// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Zeichnet das Modell aus anlage/modell3d.ts mit three.js. Wird erst geladen, wenn jemand das 3D-Modell öffnet.
// Ziehen dreht das Haus, zwei Finger oder die Knöpfe zoomen, Pfeiltasten gehen auch.

import { useEffect, useRef, useState } from "react";
import {
  BufferGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshLambertMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  ShapeUtils,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import type { Flaeche3D, FlaechenTyp, Modell3D, P3 } from "./anlage/modell3d";
import { Hinweisbox } from "./ui/Bausteine";
import { useDesign } from "./ui/design";

const FARBE: Record<FlaechenTyp, [string, string]> = {
  wand: ["#f3eee3", "#cfc9bc"],
  innen: ["#fbf9f4", "#d8d3c8"],
  schnitt: ["#5d6a70", "#8d9aa0"],
  dach: ["#a4543f", "#a65a46"],
  flachdach: ["#b9c0c2", "#8f999c"],
  boden: ["#e6d9bf", "#b3a68b"],
  unten: ["#d9d4c8", "#a8a498"],
  fenster: ["#6fa8d0", "#5f9ccc"],
  tuer: ["#7a5137", "#8a6045"],
};

const KALT: [string, string] = ["#cdd3d6", "#8b959a"];

// Eine ebene Fläche in Dreiecke zerlegen. Gerechnet wird in der Ebene, in der sie am größten erscheint.
function dreiecke(flaeche: Flaeche3D): number[] {
  const ecken = flaeche.punkte;
  const vektor = new Vector3();
  ecken.forEach((a, i) => {
    const b = ecken[(i + 1) % ecken.length];
    vektor.x += (a[1] - b[1]) * (a[2] + b[2]);
    vektor.y += (a[2] - b[2]) * (a[0] + b[0]);
    vektor.z += (a[0] - b[0]) * (a[1] + b[1]);
  });

  const x = Math.abs(vektor.x);
  const y = Math.abs(vektor.y);
  const steilheit = Math.abs(vektor.z);
  const flach = ([a, b, c]: P3) =>
    y >= x && y >= steilheit ? new Vector2(a, c) : x >= steilheit ? new Vector2(c, b) : new Vector2(a, b);
  const alle = [ecken, ...(flaeche.loecher ?? [])].flat();
  return ShapeUtils.triangulateShape(
    ecken.map(flach),
    (flaeche.loecher ?? []).map((l) => l.map(flach)),
  ).flatMap((t) => t.flatMap((i) => alle[i]));
}

// Anfangs blickt man aus Südwesten auf das Haus, dort scheint im Bild die Sonne.
const anfang = (m: Modell3D) => ({ dreh: Math.atan2(-m.nord[0], -m.nord[1]) - 0.6, neig: 1.05, weit: 1 });

const SEITEN: Array<[string, number]> = [
  ["N", 0],
  ["O", 90],
  ["S", 180],
  ["W", 270],
];

export default function Haus3D({ modell, text }: { modell: Modell3D; text: string }) {
  const rahmen = useRef<HTMLDivElement>(null);
  const leinwand = useRef<HTMLCanvasElement>(null);
  const schilder = useRef<HTMLDivElement>(null);
  const blick = useRef(anfang(modell));
  const male = useRef<() => void>(() => {});
  const [ohne, setOhne] = useState(false);
  const { dunkel } = useDesign();
  useEffect(() => {
    const element = rahmen.current!;
    const variante = dunkel ? 1 : 0;
    let zeichner: WebGLRenderer;
    try {
      zeichner = new WebGLRenderer({ canvas: leinwand.current!, antialias: true, alpha: true });
    } catch {
      setOhne(true);
      return;
    }

    zeichner.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    zeichner.shadowMap.enabled = true;
    zeichner.shadowMap.type = PCFShadowMap;
    zeichner.setClearColor(0, 0);
    const szene = new Scene();
    const haus = new Group();
    const kamera = new PerspectiveCamera(35, 1, 0.1, 2000);
    const radius = Math.max(3, modell.radius);
    const weg: Array<{ dispose(): void }> = [zeichner];
    szene.add(haus);
    const netz = (punkte: number[], farbe: string, optionen: { schatten?: boolean; durch?: number } = {}) => {
      const geometrie = new BufferGeometry();
      geometrie.setAttribute("position", new Float32BufferAttribute(punkte, 3));
      geometrie.computeVertexNormals();
      const material = new MeshLambertMaterial({
        color: new Color(farbe),
        side: DoubleSide,
        flatShading: true,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
        ...(optionen.durch ? { transparent: true, opacity: optionen.durch } : {}),
      });

      const koerper = new Mesh(geometrie, material);
      koerper.castShadow = optionen.schatten !== false;
      koerper.receiveShadow = true;
      weg.push(geometrie, material);
      haus.add(koerper);
    };

    const gruppen = new Map<string, { punkte: number[]; farbe: string; durch?: number }>();
    const kanten: number[] = [];
    for (const f of modell.flaechen) {
      const farbe = (f.kalt ? KALT : FARBE[f.art])[variante];
      const key = `${farbe}${f.angenommen ? "?" : ""}`;
      const da = gruppen.get(key) ?? { punkte: [], farbe, ...(f.angenommen ? { durch: 0.55 } : {}) };
      gruppen.set(key, da);
      for (const x of dreiecke(f)) da.punkte.push(x);
      for (const ring of [f.punkte, ...(f.loecher ?? [])]) {
        ring.forEach((p, i) => kanten.push(...p, ...ring[(i + 1) % ring.length]));
      }
    }

    for (const x of gruppen.values()) netz(x.punkte, x.farbe, { durch: x.durch });
    const kantengeometrie = new BufferGeometry();
    kantengeometrie.setAttribute("position", new Float32BufferAttribute(kanten, 3));
    const linienmaterial = new LineBasicMaterial({
      color: dunkel ? "#1b2529" : "#54626a",
      transparent: true,
      opacity: 0.55,
    });
    weg.push(kantengeometrie, linienmaterial);
    haus.add(new LineSegments(kantengeometrie, linienmaterial));
    // Boden mit Nordpfeil, knapp unter dem Haus. Die Sonne steht im Süden, so passen die Schatten zur Lage.
    const [mitteX, , mitteZ] = modell.mitte;
    const tief = Math.min(...modell.flaechen.flatMap((f) => f.punkte.map((p) => p[1]))) - 0.03;
    const [nordX, nordZ] = modell.nord;
    const weit = radius * 1.35;
    const rund = Array.from({ length: 64 }, (_, i) => {
      const w = (i / 64) * Math.PI * 2;
      return [mitteX + Math.cos(w) * weit, tief, mitteZ + Math.sin(w) * weit];
    });
    netz(
      rund.flatMap((p, i) => [mitteX, tief, mitteZ, ...rund[(i + 1) % 64], ...p]),
      dunkel ? "#27353a" : "#dfe8da",
      { schatten: false },
    );

    const pfeilpunkt = (v: number, q: number) => [
      mitteX + nordX * v - nordZ * q,
      tief + 0.02,
      mitteZ + nordZ * v + nordX * q,
    ];
    const pfeilbreite = radius * 0.05;
    netz(
      [
        ...pfeilpunkt(weit * 0.8, -pfeilbreite * 1.6),
        ...pfeilpunkt(weit * 0.99, 0),
        ...pfeilpunkt(weit * 0.8, pfeilbreite * 1.6),
      ],
      dunkel ? "#9bd13c" : "#2f6b00",
      { schatten: false },
    );

    szene.add(new HemisphereLight(0xffffff, dunkel ? 0x9aa4a8 : 0xcfc8b8, 2.1));
    const sonne = new DirectionalLight(0xffffff, 1.9);
    sonne.position.set(
      mitteX - nordX * radius * 2 - nordZ * radius,
      modell.mitte[1] + radius * 2.4,
      mitteZ - nordZ * radius * 2 + nordX * radius,
    );
    sonne.target.position.set(mitteX, modell.mitte[1], mitteZ);
    sonne.castShadow = true;
    sonne.shadow.mapSize.set(2048, 2048);
    sonne.shadow.bias = -0.002;
    sonne.shadow.normalBias = 0.08;
    const schattenkamera = sonne.shadow.camera;
    schattenkamera.left = schattenkamera.bottom = -radius * 1.7;
    schattenkamera.right = schattenkamera.top = radius * 1.7;
    schattenkamera.near = 0.1;
    schattenkamera.far = radius * 8;
    szene.add(sonne, sonne.target);
    const texte = [...schilder.current!.children] as HTMLElement[];
    const orte = [
      ...SEITEN.map(([, w]) => {
        const a = (w * Math.PI) / 180;
        const c = Math.cos(a);
        const s = Math.sin(a);
        return new Vector3(
          mitteX + (nordX * c - nordZ * s) * weit * 1.1,
          tief,
          mitteZ + (nordX * s + nordZ * c) * weit * 1.1,
        );
      }),
      ...modell.schilder.map((s) => new Vector3(...s.ort)),
    ];

    const vektor = new Vector3();
    male.current = () => {
      const breite = element.clientWidth;
      const hoehe = element.clientHeight;
      if (!breite || !hoehe) return;
      const { dreh, neig, weit: blickpunkt } = blick.current;
      const abstand =
        ((radius * 1.32) / Math.tan((kamera.fov * Math.PI) / 360) / Math.min(1, breite / hoehe)) * blickpunkt;
      zeichner.setSize(breite, hoehe, false);
      kamera.aspect = breite / hoehe;
      kamera.updateProjectionMatrix();
      kamera.position.set(
        mitteX + abstand * Math.sin(neig) * Math.sin(dreh),
        modell.mitte[1] + abstand * Math.cos(neig),
        mitteZ + abstand * Math.sin(neig) * Math.cos(dreh),
      );

      kamera.lookAt(mitteX, modell.mitte[1] - radius * 0.08, mitteZ);
      zeichner.render(szene, kamera);
      orte.forEach((o, i) => {
        vektor.copy(o).project(kamera);
        const t = texte[i];
        if (t) {
          t.style.transform = `translate(-50%, -50%) translate(${((vektor.x + 1) / 2) * breite}px, ${((1 - vektor.y) / 2) * hoehe}px)`;
          /* Himmelsrichtungen hinter dem Haus nicht über das Dach schreiben */ const hinten =
            i > 0 && i < 4 && neig > 0.5 && o.distanceTo(kamera.position) > abstand && Math.abs(vektor.x) < 0.45;
          t.style.visibility = vektor.z < 1 && !hinten ? "visible" : "hidden";
        }
      });
    };

    male.current();
    const beobachter = new ResizeObserver(() => male.current());
    beobachter.observe(element);
    return () => {
      beobachter.disconnect();
      male.current = () => {};
      weg.reverse().forEach((x) => x.dispose());
    };
  }, [modell, dunkel]);

  const dreheUm = (dx: number, dy: number) => {
    const b = blick.current;
    b.dreh -= dx;
    b.neig = Math.max(0.02, Math.min(1.54, b.neig - dy));
    male.current();
  };

  const zoome = (f: number) => {
    const b = blick.current;
    b.weit = Math.max(0.25, Math.min(2.5, b.weit * f));
    male.current();
  };

  const finger = useRef(new Map<number, [number, number]>());
  if (ohne) {
    return (
      <Hinweisbox art="fehler">
        Dieser Browser kann keine 3D-Bilder zeichnen (WebGL fehlt oder ist abgeschaltet).
      </Hinweisbox>
    );
  }

  return (
    <div
      className="h3-rahmen"
      ref={rahmen}
      tabIndex={0}
      role="application"
      aria-label={`3D-Modell des Hauses. ${text} Mit den Pfeiltasten drehen, mit Plus und Minus zoomen.`}
      onKeyDown={(ereignis) => {
        const drehung = (
          { ArrowLeft: [-0.12, 0], ArrowRight: [0.12, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] } as Record<
            string,
            [number, number]
          >
        )[ereignis.key];

        if (drehung) {
          ereignis.preventDefault();
          dreheUm(...drehung);
        } else if (ereignis.key === "+" || ereignis.key === "-") {
          ereignis.preventDefault();
          zoome(ereignis.key === "+" ? 0.85 : 1.18);
        }
      }}
    >
      <canvas
        ref={leinwand}
        onWheel={(e) => {
          if (document.activeElement === rahmen.current) zoome(Math.exp(e.deltaY * 0.001));
        }}
        onPointerDown={(e) => {
          rahmen.current!.focus({ preventScroll: true });
          e.currentTarget.setPointerCapture(e.pointerId);
          finger.current.set(e.pointerId, [e.clientX, e.clientY]);
        }}
        onPointerMove={(ereignis) => {
          const fingerListe = finger.current;
          const alt = fingerListe.get(ereignis.pointerId);
          if (!alt) return;
          const neu: [number, number] = [ereignis.clientX, ereignis.clientY];
          if (fingerListe.size === 2) {
            const andere = [...fingerListe].find(([id]) => id !== ereignis.pointerId)![1];
            const weit = (p: [number, number]) => Math.hypot(p[0] - andere[0], p[1] - andere[1]);
            zoome(weit(alt) / Math.max(1, weit(neu)));
          } else if (fingerListe.size === 1) {
            dreheUm((neu[0] - alt[0]) * 0.008, (neu[1] - alt[1]) * 0.006);
          }

          fingerListe.set(ereignis.pointerId, neu);
        }}
        onPointerUp={(e) => finger.current.delete(e.pointerId)}
        onPointerCancel={(e) => finger.current.delete(e.pointerId)}
      />
      <div className="h3-schilder" ref={schilder} aria-hidden="true">
        {SEITEN.map(([t]) => (
          <span key={t} className={t === "N" ? "nord" : "seite"}>
            {t}
          </span>
        ))}
        {modell.schilder.map((s, i) => (
          <span key={`${s.text}${i}`}>{s.text}</span>
        ))}
      </div>
      <div className="h3-knoepfe">
        <button type="button" className="ui-btn ui-btn-quad" aria-label="Größer" onClick={() => zoome(0.8)}>
          +
        </button>
        <button type="button" className="ui-btn ui-btn-quad" aria-label="Kleiner" onClick={() => zoome(1.25)}>
          −
        </button>
      </div>
      <div className="h3-knoepfe unten">
        <button
          type="button"
          className="ui-btn"
          onClick={() => {
            blick.current = { ...blick.current, neig: 0.02, dreh: Math.atan2(-modell.nord[0], -modell.nord[1]) };
            male.current();
          }}
        >
          Von oben
        </button>
        <button
          type="button"
          className="ui-btn"
          onClick={() => {
            blick.current = anfang(modell);
            male.current();
          }}
        >
          Zurücksetzen
        </button>
      </div>
    </div>
  );
}
