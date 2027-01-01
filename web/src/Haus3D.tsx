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
function dreiecke(f: Flaeche3D): number[] {
  const p = f.punkte;
  const n = new Vector3();
  p.forEach((a, i) => {
    const b = p[(i + 1) % p.length];
    n.x += (a[1] - b[1]) * (a[2] + b[2]);
    n.y += (a[2] - b[2]) * (a[0] + b[0]);
    n.z += (a[0] - b[0]) * (a[1] + b[1]);
  });

  const x = Math.abs(n.x);
  const y = Math.abs(n.y);
  const z = Math.abs(n.z);
  const flach = ([a, b, c]: P3) =>
    y >= x && y >= z ? new Vector2(a, c) : x >= z ? new Vector2(c, b) : new Vector2(a, b);
  const alle = [p, ...(f.loecher ?? [])].flat();
  return ShapeUtils.triangulateShape(
    p.map(flach),
    (f.loecher ?? []).map((l) => l.map(flach)),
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

export default function Haus3D({ m, text }: { m: Modell3D; text: string }) {
  const rahmen = useRef<HTMLDivElement>(null);
  const leinwand = useRef<HTMLCanvasElement>(null);
  const schilder = useRef<HTMLDivElement>(null);
  const blick = useRef(anfang(m));
  const male = useRef<() => void>(() => {});
  const [ohne, setOhne] = useState(false);
  const { dunkel } = useDesign();
  useEffect(() => {
    const el = rahmen.current!;
    const k = dunkel ? 1 : 0;
    let r: WebGLRenderer;
    try {
      r = new WebGLRenderer({ canvas: leinwand.current!, antialias: true, alpha: true });
    } catch {
      setOhne(true);
      return;
    }

    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    r.shadowMap.enabled = true;
    r.shadowMap.type = PCFShadowMap;
    r.setClearColor(0, 0);
    const szene = new Scene();
    const haus = new Group();
    const kamera = new PerspectiveCamera(35, 1, 0.1, 2000);
    const R = Math.max(3, m.radius);
    const weg: Array<{ dispose(): void }> = [r];
    szene.add(haus);
    const netz = (punkte: number[], farbe: string, x: { schatten?: boolean; durch?: number } = {}) => {
      const g = new BufferGeometry();
      g.setAttribute("position", new Float32BufferAttribute(punkte, 3));
      g.computeVertexNormals();
      const t = new MeshLambertMaterial({
        color: new Color(farbe),
        side: DoubleSide,
        flatShading: true,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
        ...(x.durch ? { transparent: true, opacity: x.durch } : {}),
      });

      const o = new Mesh(g, t);
      o.castShadow = x.schatten !== false;
      o.receiveShadow = true;
      weg.push(g, t);
      haus.add(o);
    };

    const gruppen = new Map<string, { punkte: number[]; farbe: string; durch?: number }>();
    const kanten: number[] = [];
    for (const f of m.flaechen) {
      const farbe = (f.kalt ? KALT : FARBE[f.art])[k];
      const key = `${farbe}${f.angenommen ? "?" : ""}`;
      const da = gruppen.get(key) ?? { punkte: [], farbe, ...(f.angenommen ? { durch: 0.55 } : {}) };
      gruppen.set(key, da);
      for (const x of dreiecke(f)) da.punkte.push(x);
      for (const ring of [f.punkte, ...(f.loecher ?? [])]) {
        ring.forEach((p, i) => kanten.push(...p, ...ring[(i + 1) % ring.length]));
      }
    }

    for (const x of gruppen.values()) netz(x.punkte, x.farbe, { durch: x.durch });
    const kg = new BufferGeometry();
    kg.setAttribute("position", new Float32BufferAttribute(kanten, 3));
    const km = new LineBasicMaterial({ color: dunkel ? "#1b2529" : "#54626a", transparent: true, opacity: 0.55 });
    weg.push(kg, km);
    haus.add(new LineSegments(kg, km));
    // Boden mit Nordpfeil, knapp unter dem Haus. Die Sonne steht im Süden, so passen die Schatten zur Lage.
    const [mx, , mz] = m.mitte;
    const tief = Math.min(...m.flaechen.flatMap((f) => f.punkte.map((p) => p[1]))) - 0.03;
    const [nx, nz] = m.nord;
    const weit = R * 1.35;
    const rund = Array.from({ length: 64 }, (_, i) => {
      const w = (i / 64) * Math.PI * 2;
      return [mx + Math.cos(w) * weit, tief, mz + Math.sin(w) * weit];
    });
    netz(
      rund.flatMap((p, i) => [mx, tief, mz, ...rund[(i + 1) % 64], ...p]),
      dunkel ? "#27353a" : "#dfe8da",
      { schatten: false },
    );

    const pf = (v: number, q: number) => [mx + nx * v - nz * q, tief + 0.02, mz + nz * v + nx * q];
    const b = R * 0.05;
    netz(
      [...pf(weit * 0.8, -b * 1.6), ...pf(weit * 0.99, 0), ...pf(weit * 0.8, b * 1.6)],
      dunkel ? "#9bd13c" : "#2f6b00",
      { schatten: false },
    );

    szene.add(new HemisphereLight(0xffffff, dunkel ? 0x9aa4a8 : 0xcfc8b8, 2.1));
    const sonne = new DirectionalLight(0xffffff, 1.9);
    sonne.position.set(mx - nx * R * 2 - nz * R, m.mitte[1] + R * 2.4, mz - nz * R * 2 + nx * R);
    sonne.target.position.set(mx, m.mitte[1], mz);
    sonne.castShadow = true;
    sonne.shadow.mapSize.set(2048, 2048);
    sonne.shadow.bias = -0.002;
    sonne.shadow.normalBias = 0.08;
    const sk = sonne.shadow.camera;
    sk.left = sk.bottom = -R * 1.7;
    sk.right = sk.top = R * 1.7;
    sk.near = 0.1;
    sk.far = R * 8;
    szene.add(sonne, sonne.target);
    const texte = [...schilder.current!.children] as HTMLElement[];
    const orte = [
      ...SEITEN.map(([, w]) => {
        const a = (w * Math.PI) / 180;
        const c = Math.cos(a);
        const s = Math.sin(a);
        return new Vector3(mx + (nx * c - nz * s) * weit * 1.1, tief, mz + (nx * s + nz * c) * weit * 1.1);
      }),
      ...m.schilder.map((s) => new Vector3(...s.ort)),
    ];

    const v = new Vector3();
    male.current = () => {
      const B = el.clientWidth;
      const H = el.clientHeight;
      if (!B || !H) return;
      const { dreh, neig, weit: z } = blick.current;
      const d = ((R * 1.32) / Math.tan((kamera.fov * Math.PI) / 360) / Math.min(1, B / H)) * z;
      r.setSize(B, H, false);
      kamera.aspect = B / H;
      kamera.updateProjectionMatrix();
      kamera.position.set(
        mx + d * Math.sin(neig) * Math.sin(dreh),
        m.mitte[1] + d * Math.cos(neig),
        mz + d * Math.sin(neig) * Math.cos(dreh),
      );

      kamera.lookAt(mx, m.mitte[1] - R * 0.08, mz);
      r.render(szene, kamera);
      orte.forEach((o, i) => {
        v.copy(o).project(kamera);
        const t = texte[i];
        if (t) {
          t.style.transform = `translate(-50%, -50%) translate(${((v.x + 1) / 2) * B}px, ${((1 - v.y) / 2) * H}px)`;
          /* Himmelsrichtungen hinter dem Haus nicht über das Dach schreiben */ const hinten =
            i > 0 && i < 4 && neig > 0.5 && o.distanceTo(kamera.position) > d && Math.abs(v.x) < 0.45;
          t.style.visibility = v.z < 1 && !hinten ? "visible" : "hidden";
        }
      });
    };

    male.current();
    const ro = new ResizeObserver(() => male.current());
    ro.observe(el);
    return () => {
      ro.disconnect();
      male.current = () => {};
      weg.reverse().forEach((x) => x.dispose());
    };
  }, [m, dunkel]);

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
      onKeyDown={(e) => {
        const d = (
          { ArrowLeft: [-0.12, 0], ArrowRight: [0.12, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] } as Record<
            string,
            [number, number]
          >
        )[e.key];

        if (d) {
          e.preventDefault();
          dreheUm(...d);
        } else if (e.key === "+" || e.key === "-") {
          e.preventDefault();
          zoome(e.key === "+" ? 0.85 : 1.18);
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
        onPointerMove={(e) => {
          const f = finger.current;
          const alt = f.get(e.pointerId);
          if (!alt) return;
          const neu: [number, number] = [e.clientX, e.clientY];
          if (f.size === 2) {
            const andere = [...f].find(([id]) => id !== e.pointerId)![1];
            const weit = (p: [number, number]) => Math.hypot(p[0] - andere[0], p[1] - andere[1]);
            zoome(weit(alt) / Math.max(1, weit(neu)));
          } else if (f.size === 1) {
            dreheUm((neu[0] - alt[0]) * 0.008, (neu[1] - alt[1]) * 0.006);
          }

          f.set(e.pointerId, neu);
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
        {m.schilder.map((s, i) => (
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
            blick.current = { ...blick.current, neig: 0.02, dreh: Math.atan2(-m.nord[0], -m.nord[1]) };
            male.current();
          }}
        >
          Von oben
        </button>
        <button
          type="button"
          className="ui-btn"
          onClick={() => {
            blick.current = anfang(m);
            male.current();
          }}
        >
          Zurücksetzen
        </button>
      </div>
    </div>
  );
}
