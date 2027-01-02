// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Editor für die Menüstruktur. Gruppen lassen sich anlegen, umbenennen und
// auflösen, Seiten und Gruppen frei verschieben und ausblenden. Namen der Seiten
// gibt das Programm vor, gespeichert werden nur eigene Gruppennamen.

import type { ReactNode } from "react";
import type { MenuConfigNode, MenuNode } from "./Menu";
import { useAusstattung } from "./haus";
import { SEITEN } from "./ausstattung";
import { Klappzeile, Schalter, Symbol } from "../ui/Bausteine";
import { Formular, TextFeld } from "../ui/Formular";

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
export function menueKonfig(eintraege: MenuNode[], standard: MenuNode[]): MenuConfigNode[] {
  const namen = new Map<string, string>();
  (function f(x: MenuNode[]) {
    for (const n of x) {
      namen.set(n.id, n.label);
      if (n.children) f(n.children);
    }
  })(standard);

  const gekuerzt = (x: MenuNode[]): MenuConfigNode[] =>
    x.map((n) => ({
      id: n.id,
      ...(n.hidden && { hidden: true }),
      ...(n.immer && { immer: true }),
      ...(n.children && { ...(namen.get(n.id) !== n.label && { label: n.label }), children: gekuerzt(n.children) }),
    }));

  return gekuerzt(eintraege);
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
  const ausstattung = useAusstattung();
  const wartet = (n: MenuNode) => !n.children && !!SEITEN[n.id] && !SEITEN[n.id].da(ausstattung);
  const istVerborgen = (n: MenuNode) => !!n.hidden || (wartet(n) && !n.immer);
  const ebene = (eintraege: MenuNode[]): ReactNode =>
    eintraege.map((menuepunkt, i) => (
      <div key={menuepunkt.id || "start"}>
        <Klappzeile
          ruht={istVerborgen(menuepunkt)}
          name={menuepunkt.children ? <strong>{menuepunkt.label}</strong> : menuepunkt.label || "Gesamtansicht"}
          neben={
            menuepunkt.children
              ? `Gruppe, ${menuepunkt.children.length} ${menuepunkt.children.length === 1 ? "Eintrag" : "Einträge"}`
              : wartet(menuepunkt) && !menuepunkt.immer && !menuepunkt.hidden
                ? `erscheint ${SEITEN[menuepunkt.id].wann}`
                : wartet(menuepunkt) && menuepunkt.immer && !menuepunkt.hidden
                  ? `von dir eingeblendet, erscheint sonst ${SEITEN[menuepunkt.id].wann}`
                  : undefined
          }
          rechts={
            <Schalter
              aktiv={!istVerborgen(menuepunkt)}
              label={`${menuepunkt.label || "Gesamtansicht"} anzeigen`}
              onChange={(v) =>
                aendere(menuepunkt.id, (c) => {
                  const x = c.arr[c.i];
                  x.hidden = !v && !wartet(menuepunkt);
                  if (wartet(menuepunkt)) x.immer = v;
                })
              }
            />
          }
        >
          {menuepunkt.children && (
            <Formular>
              <TextFeld
                label="Name der Gruppe"
                wert={menuepunkt.label}
                onChange={(label) =>
                  aendere(menuepunkt.id, (c) => {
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
              onClick={() => tausche(menuepunkt.id, -1)}
            >
              <Symbol name="hoch" groesse={16} />
            </button>
            <button
              type="button"
              className="ui-btn ui-btn-quad"
              aria-label="Nach unten"
              disabled={i === eintraege.length - 1}
              onClick={() => tausche(menuepunkt.id, 1)}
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
                  aendere(menuepunkt.id, (c, t) => {
                    const [x] = c.arr.splice(c.i, 1);
                    const g = z === "__oben__" ? null : finde(t, z);
                    (g ? g.arr[g.i].children! : t).push(x);
                  });
                }
              }}
            >
              <option value="">Verschieben nach …</option>
              <option value="__oben__">Oberste Ebene</option>
              {ziele(nodes, menuepunkt.id).map((z) => (
                <option key={z.id} value={z.id}>
                  {z.l}
                </option>
              ))}
            </select>
            {menuepunkt.children && (
              <>
                <button
                  type="button"
                  className="ui-btn"
                  onClick={() =>
                    aendere(menuepunkt.id, (c) => {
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
                    aendere(menuepunkt.id, (c) => {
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
        {!!menuepunkt.children?.length && <div className="me-ebene">{ebene(menuepunkt.children)}</div>}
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
