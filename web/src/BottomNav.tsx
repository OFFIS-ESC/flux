// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import { useEffect, useState } from "react";
import { Symbol, type SymbolName } from "./ui/Bausteine";
import type { MenuNode } from "./Menu";

// Untere Leiste am Handy. Jeder Bereich öffnet die Liste seiner Seiten; gibt es
// nur eine, geht es direkt dorthin. Welche Seiten erscheinen, richtet sich nach
// dem Menü des Nutzers: ausgeblendete fehlen auch hier, Umsortiertes behält
// seine Reihenfolge.
const BEREICHE: Array<{ id: string; label: string; symbol: SymbolName; seiten: string[] }> = [
  { id: "strom", label: "Strom", symbol: "blitz", seiten: ["verbraucher", "stromverbrauch", "stromerzeugung", "boersenstrompreis", "marstek", "energysharing", "smgw", "energiekosten"] },
  { id: "waerme", label: "Wärme", symbol: "waerme", seiten: ["wp-energiefluss", "wp-monitoring", "wp-messwertverlauf", "wp-steuerung", "wp-fahrplan"] },
  { id: "wasser", label: "Wasser", symbol: "tropfen", seiten: ["warmwasser", "wasserverbrauch", "wassertarif"] },
  { id: "mobilitaet", label: "Mobilität", symbol: "auto", seiten: ["elektroauto", "spritpreise", "ladeplaner"] },
  { id: "sicherheit", label: "Sicherheit", symbol: "schild", seiten: ["kameras", "zugangskontrolle", "urlaub"] },
];
// Alte Adressen, die weiterhin auf eine Seite zeigen.
const ALT: Record<string, string> = { waermepumpe: "wp-monitoring", "waermepumpe-steuerung": "wp-steuerung" };

function blaetter(nodes: MenuNode[], out: MenuNode[] = []): MenuNode[] {
  for (const n of nodes) n.children ? blaetter(n.children, out) : out.push(n);
  return out;
}

export function BottomNav({ items, route, navigate, menuOffen, setMenuOffen }: {
  items: MenuNode[]; route: string; navigate: (r: string) => void; menuOffen: boolean; setMenuOffen: (o: boolean) => void;
}) {
  const [offen, setOffen] = useState<string | null>(null);
  useEffect(() => setOffen(null), [route]);
  useEffect(() => {
    if (!offen) return;
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") setOffen(null); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [offen]);

  const ziel = ALT[route] ?? route;
  const sichtbar = blaetter(items);
  const bereiche = BEREICHE.map((b) => ({ ...b, blaetter: sichtbar.filter((n) => b.seiten.includes(n.id)) })).filter((b) => b.blaetter.some((n) => n.id !== "urlaub")); // allein lohnt er keinen eigenen Bereich, dann führt der Weg über das Menü
  const liste = bereiche.find((b) => b.id === offen);
  const tab = (key: string, label: string, symbol: SymbolName, aktiv: boolean, onClick: () => void, aufklapp?: boolean) => (
    <button key={key} type="button" className={aktiv ? "aktiv" : ""} aria-current={aktiv ? "page" : undefined} aria-expanded={aufklapp} onClick={onClick}>
      <Symbol name={symbol} groesse={22} /><span>{label}</span>
    </button>
  );

  return (
    <>
      {liste && <div className="ui-blatt-grund" onClick={() => setOffen(null)} />}
      {liste && (
        <div className="ui-blatt" role="dialog" aria-label={liste.label}>
          <div className="ui-blatt-titel">{liste.label}</div>
          <div className="ui-blatt-liste">
            {liste.blaetter.map((n) => (
              <a key={n.id} href={`#/${n.id}`} className={n.id === ziel ? "aktiv" : ""} aria-current={n.id === ziel ? "page" : undefined} onClick={() => setOffen(null)}>{n.label}</a>
            ))}
          </div>
        </div>
      )}
      <nav className="ui-leiste" aria-label="Hauptbereiche">
        {tab("start", "Übersicht", "haus", route === "" && !offen, () => { setOffen(null); setMenuOffen(false); navigate(""); })}
        {bereiche.map((b) => tab(b.id, b.label, b.symbol, offen ? offen === b.id : b.blaetter.some((n) => n.id === ziel), () => {
          setMenuOffen(false);
          if (b.blaetter.length === 1) { setOffen(null); navigate(b.blaetter[0].id); } else setOffen(offen === b.id ? null : b.id);
        }, b.blaetter.length > 1 ? offen === b.id : undefined))}
        {tab("menue", "Menü", "menue", false, () => { setOffen(null); setMenuOffen(!menuOffen); }, menuOffen)}
      </nav>
    </>
  );
}
