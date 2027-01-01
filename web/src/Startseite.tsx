// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Aufteilung der Gesamtansicht. Am Handy drei Seiten zum Wischen, in der Mitte die Stromflüsse. Am Rechner stehen die
// Kacheln links und rechts daneben, in schmalen Fenstern darunter. Das entscheidet allein die Breite, siehe ui.css
// (.st).

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

type Platz = "links" | "mitte" | "rechts";
const NAME: Record<Platz, string> = { links: "Linke Kacheln", mitte: "Stromflüsse", rechts: "Rechte Kacheln" };
export const ZUR_MITTE = "flux-start-mitte"; // Ereignis: „Übersicht“ unten angetippt, obwohl sie schon offen ist

// `links` und `rechts` sind null, wenn dort nichts steht. Dann entfällt am Handy auch die Seite.
export function Startseite({
  links,
  mitte,
  rechts,
}: {
  links: ReactNode | null;
  mitte: ReactNode;
  rechts: ReactNode | null;
}) {
  const bahn = useRef<HTMLDivElement>(null);
  const rahmen = useRef<HTMLDivElement>(null);
  const jetzt = useRef<Platz>("mitte");
  const [aktiv, setAktiv] = useState<Platz>("mitte");
  const plaetze: Platz[] = [
    ...(links != null ? ["links" as const] : []),
    "mitte",
    ...(rechts != null ? ["rechts" as const] : []),
  ];

  const key = plaetze.join();
  const zeige = useCallback((platz: Platz, weich = false) => {
    const behaelter = bahn.current;
    const zielelement =
      behaelter?.querySelector<HTMLElement>(`[data-platz="${platz}"]`) ??
      behaelter?.querySelector<HTMLElement>('[data-platz="mitte"]');
    if (behaelter && zielelement) {
      behaelter.scrollTo({
        left: zielelement.offsetLeft - behaelter.offsetLeft,
        behavior: weich && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "instant",
      });
    }
  }, []);

  // Vor dem ersten Bild auf die Mitte stellen, und dort bleiben, wenn die Kacheln erst später geladen sind oder sich
  // das Handy dreht.
  useLayoutEffect(() => {
    zeige(jetzt.current);
  }, [key, zeige]);

  useEffect(() => {
    const element = rahmen.current!;
    const miss = () => {
      element.style.setProperty(
        "--st-oben",
        `${Math.max(0, Math.round(element.getBoundingClientRect().top + window.scrollY))}px`,
      );
      zeige(jetzt.current);
    };
    const groessenwaechter = new ResizeObserver(miss);
    groessenwaechter.observe(element);
    const nachbarn = () => {
      for (const x of element.parentElement?.children ?? []) if (x !== element) groessenwaechter.observe(x);
      miss();
    };
    const beobachter = new MutationObserver(nachbarn);
    beobachter.observe(element.parentElement!, { childList: true });
    nachbarn();
    const heim = () => {
      jetzt.current = "mitte";
      zeige("mitte", true);
    };
    window.addEventListener(ZUR_MITTE, heim);
    return () => {
      groessenwaechter.disconnect();
      beobachter.disconnect();
      window.removeEventListener(ZUR_MITTE, heim);
    };
  }, [zeige]);

  const gescrollt = () => {
    const b = bahn.current!;
    if (b.scrollWidth <= b.clientWidth + 2) return;
    const i = Math.round(b.scrollLeft / b.clientWidth);
    const p = plaetze[i];
    if (p && Math.abs(b.scrollLeft / b.clientWidth - i) < 0.3 && p !== jetzt.current) {
      jetzt.current = p;
      setAktiv(p);
    }
  };

  return (
    <div className="st-rahmen" ref={rahmen}>
      <div className={`st${links == null && rechts == null ? " allein" : ""}`} ref={bahn} onScroll={gescrollt}>
        {plaetze.map((p) => (
          <div key={p} className={`st-seite ${p}`} data-platz={p}>
            {p === "mitte" ? mitte : p === "links" ? links : rechts}
          </div>
        ))}
      </div>
      {plaetze.length > 1 && (
        <nav className="st-punkte" aria-label="Seiten der Gesamtansicht">
          {plaetze.map((platz) => (
            <button
              key={platz}
              type="button"
              aria-label={NAME[platz]}
              aria-current={platz === aktiv ? "true" : undefined}
              onClick={() => zeige(platz, true)}
            >
              <i />
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}
