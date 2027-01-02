// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Untere Leiste am Handy. Jeder Bereich öffnet die Liste seiner Seiten; gibt es
// nur eine, geht es direkt dorthin. Welche Seiten das sind, folgt dem Menü des
// Nutzers (siehe leiste.ts): Verschobenes, Ausgeblendetes und Reihenfolge gelten auch hier.

import { ZUR_MITTE } from "../start/Startseite";
import { useEffect, useState } from "react";
import { Symbol, type SymbolName } from "../ui/Bausteine";
import { leistenBereiche } from "./leiste";
import type { MenuNode } from "./Menu";

// Alte Adressen, die weiterhin auf eine Seite zeigen.
const ALT: Record<string, string> = { waermepumpe: "wp-monitoring", "waermepumpe-steuerung": "wp-steuerung" };

export function BottomNav({
  items,
  route,
  navigate,
  menuOffen,
  setMenuOffen,
}: {
  items: MenuNode[];
  route: string;
  navigate: (r: string) => void;
  menuOffen: boolean;
  setMenuOffen: (o: boolean) => void;
}) {
  const [offen, setOffen] = useState<string | null>(null);
  useEffect(() => setOffen(null), [route]);
  useEffect(() => {
    if (!offen) return;
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOffen(null);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [offen]);

  const ziel = ALT[route] ?? route;
  const bereiche = leistenBereiche(items);
  const liste = bereiche.find((b) => b.id === offen);
  const tab = (
    key: string,
    label: string,
    symbol: SymbolName,
    aktiv: boolean,
    onClick: () => void,
    aufklapp?: boolean,
  ) => (
    <button
      key={key}
      type="button"
      className={aktiv ? "aktiv" : ""}
      aria-current={aktiv ? "page" : undefined}
      aria-expanded={aufklapp}
      onClick={onClick}
    >
      <Symbol name={symbol} groesse={22} />
      <span>{label}</span>
    </button>
  );

  return (
    <>
      {liste && <div className="ui-blatt-grund" onClick={() => setOffen(null)} />}
      {liste && (
        <div className="ui-blatt" role="dialog" aria-label={liste.titel}>
          <div className="ui-blatt-titel">{liste.titel}</div>
          {[...new Set(liste.blaetter.map((n) => n.unter))].map((ueberschrift) => (
            <div key={ueberschrift ?? ""}>
              {ueberschrift && <div className="ui-blatt-unter">{ueberschrift}</div>}
              <div className="ui-blatt-liste">
                {liste.blaetter
                  .filter((n) => n.unter === ueberschrift)
                  .map((blatt) => (
                    <a
                      key={blatt.id}
                      href={`#/${blatt.id}`}
                      className={blatt.id === ziel ? "aktiv" : ""}
                      aria-current={blatt.id === ziel ? "page" : undefined}
                      onClick={() => setOffen(null)}
                    >
                      {blatt.label}
                    </a>
                  ))}
              </div>
            </div>
          ))}
        </div>
      )}
      <nav className="ui-leiste" aria-label="Hauptbereiche">
        {tab("start", "Übersicht", "haus", route === "" && !offen, () => {
          setOffen(null);
          setMenuOffen(false);
          if (route === "") window.dispatchEvent(new Event(ZUR_MITTE));
          navigate("");
        })}
        {bereiche.map((bereich) =>
          tab(
            bereich.id,
            bereich.label,
            bereich.symbol,
            offen ? offen === bereich.id : bereich.blaetter.some((n) => n.id === ziel),
            () => {
              setMenuOffen(false);
              if (bereich.blaetter.length === 1) {
                setOffen(null);
                navigate(bereich.blaetter[0].id);
              } else {
                setOffen(offen === bereich.id ? null : bereich.id);
              }
            },
            bereich.blaetter.length > 1 ? offen === bereich.id : undefined,
          ),
        )}
        {tab(
          "menue",
          "Menü",
          "menue",
          false,
          () => {
            setOffen(null);
            setMenuOffen(!menuOffen);
          },
          menuOffen,
        )}
      </nav>
    </>
  );
}
