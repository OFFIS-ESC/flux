// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Editor für die Menüstruktur. Gruppen lassen sich anlegen, umbenennen und
// auflösen, Seiten und Gruppen frei verschieben und ausblenden. Namen der Seiten
// gibt das Programm vor, gespeichert werden nur eigene Gruppennamen.

import type { ReactNode } from "react";
import type { MenuConfigNode, MenuNode } from "./Menu";
import { useAusstattung } from "./haus";
import { SEITEN } from "./ausstattung";
import { Klappzeile, Schalter, Symbol } from "./ui/Bausteine";
import { Formular, TextFeld } from "./ui/Formular";

function finde(l: MenuNode[], id: string): { arr: MenuNode[]; i: number } | null {
  for (let i = 0; i < l.length; i++) {
    if (l[i].id === id) return { arr: l, i };
    const f = l[i].children && finde(l[i].children!, id);
    if (f) return f;
  }

  return null;
}

function ziele(l: MenuNode[], ohne: string, tiefe = 0): Array<{ id: string; l: string }> {
  return l.flatMap((n) =>
    !n.children || n.id === ohne
      ? []
      : [{ id: n.id, l: `${"\u00A0\u00A0".repeat(tiefe)}${n.label}` }, ...ziele(n.children, ohne, tiefe + 1)],
  );
}

// Nur die Abweichungen vom Standardmenü, so wie sie gespeichert werden.
export function menueKonfig(l: MenuNode[], standard: MenuNode[]): MenuConfigNode[] {
  const namen = new Map<string, string>();
  (function f(x: MenuNode[]) {
    for (const n of x) {
      namen.set(n.id, n.label);
      if (n.children) f(n.children);
    }
  })(standard);

  const g = (x: MenuNode[]): MenuConfigNode[] =>
    x.map((n) => ({
      id: n.id,
      ...(n.hidden && { hidden: true }),
      ...(n.immer && { immer: true }),
      ...(n.children && { ...(namen.get(n.id) !== n.label && { label: n.label }), children: g(n.children) }),
    }));

  return g(l);
}

export function MenuEditor({ nodes, onChange }: { nodes: MenuNode[]; onChange: (n: MenuNode[]) => void }) {
  const aendere = (id: string, fn: (c: { arr: MenuNode[]; i: number }, t: MenuNode[]) => void) => {
    const t = structuredClone(nodes);
    const c = finde(t, id);
    if (c) {
      fn(c, t);
      onChange(t);
    }
  };

  const tausche = (id: string, d: -1 | 1) =>
    aendere(id, (c) => {
      const [x] = c.arr.splice(c.i, 1);
      c.arr.splice(c.i + d, 0, x);
    });

  // Eine Seite, für die noch das Gerät fehlt, erscheint von selbst. Der Schalter zeigt sie schon jetzt.
  const a = useAusstattung();
  const wartet = (n: MenuNode) => !n.children && !!SEITEN[n.id] && !SEITEN[n.id].da(a);
  const zu = (n: MenuNode) => !!n.hidden || (wartet(n) && !n.immer);
  const ebene = (l: MenuNode[]): ReactNode =>
    l.map((n, i) => (
      <div key={n.id || "start"}>
        <Klappzeile
          ruht={zu(n)}
          name={n.children ? <strong>{n.label}</strong> : n.label || "Gesamtansicht"}
          neben={
            n.children
              ? `Gruppe, ${n.children.length} ${n.children.length === 1 ? "Eintrag" : "Einträge"}`
              : wartet(n) && !n.immer && !n.hidden
                ? `erscheint ${SEITEN[n.id].wann}`
                : wartet(n) && n.immer && !n.hidden
                  ? `von dir eingeblendet, erscheint sonst ${SEITEN[n.id].wann}`
                  : undefined
          }
          rechts={
            <Schalter
              an={!zu(n)}
              label={`${n.label || "Gesamtansicht"} anzeigen`}
              onChange={(v) =>
                aendere(n.id, (c) => {
                  const x = c.arr[c.i];
                  x.hidden = !v && !wartet(n);
                  if (wartet(n)) x.immer = v;
                })
              }
            />
          }
        >
          {n.children && (
            <Formular>
              <TextFeld
                label="Name der Gruppe"
                wert={n.label}
                onChange={(label) =>
                  aendere(n.id, (c) => {
                    c.arr[c.i].label = label;
                  })
                }
              />
            </Formular>
          )}
          <div className="ui-reihe" style={{ marginTop: 8 }}>
            <button
              type="button"
              className="ui-btn ui-btn-quad"
              aria-label="Nach oben"
              disabled={i === 0}
              onClick={() => tausche(n.id, -1)}
            >
              <Symbol name="hoch" groesse={16} />
            </button>
            <button
              type="button"
              className="ui-btn ui-btn-quad"
              aria-label="Nach unten"
              disabled={i === l.length - 1}
              onClick={() => tausche(n.id, 1)}
            >
              <Symbol name="runter" groesse={16} />
            </button>
            <select
              className="ui-auswahl"
              aria-label="Verschieben nach"
              value=""
              onChange={(e) => {
                const z = e.target.value;
                if (z) {
                  aendere(n.id, (c, t) => {
                    const [x] = c.arr.splice(c.i, 1);
                    const g = z === "__oben__" ? null : finde(t, z);
                    (g ? g.arr[g.i].children! : t).push(x);
                  });
                }
              }}
            >
              <option value="">Verschieben nach …</option>
              <option value="__oben__">Oberste Ebene</option>
              {ziele(nodes, n.id).map((z) => (
                <option key={z.id} value={z.id}>
                  {z.l}
                </option>
              ))}
            </select>
            {n.children && (
              <>
                <button
                  type="button"
                  className="ui-btn"
                  onClick={() =>
                    aendere(n.id, (c) => {
                      c.arr[c.i].children!.push(neueGruppe());
                    })
                  }
                >
                  Untergruppe
                </button>
                <button
                  type="button"
                  className="ui-btn"
                  onClick={() =>
                    aendere(n.id, (c) => {
                      c.arr.splice(c.i, 1, ...c.arr[c.i].children!);
                    })
                  }
                >
                  Gruppe auflösen
                </button>
              </>
            )}
          </div>
        </Klappzeile>
        {!!n.children?.length && <div className="me-ebene">{ebene(n.children)}</div>}
      </div>
    ));

  return <>{ebene(nodes)}</>;
}

// Leere Gruppe.
export const neueGruppe = (): MenuNode => ({
  id: `grp_${Math.random().toString(36).slice(2, 8)}`,
  label: "Neue Gruppe",
  children: [],
});
