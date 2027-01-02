// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Anlagenmodell laden und jede Änderung sofort speichern.

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { leereAnlage, type Anlage, type Strang, type Vorschlag } from "../../../server/src/gemeinsam/anlage/modell";
import { pruefe } from "../../../server/src/gemeinsam/anlage/modell";
import { Hinweisbox, Karte } from "../ui/Bausteine";
import { sende } from "../rahmen/server";

export interface PvOhne {
  id: string;
  name: string;
  kwp: number;
  quellen: string[];
  straenge: Strang[];
}

export interface AnlageStand {
  pvOhne: PvOhne[];
  a: Anlage | null;
  gespeichert: boolean;
  neu: Vorschlag[];
  quellen: Array<{ id: string; label: string }>;
  fehler: boolean;
  status: "" | "speichert" | "gespeichert" | "fehler";
  setze: (f: (a: Anlage) => Anlage) => void;
  bestaetige: () => Promise<{ ok: boolean; error?: string }>;
  lade: () => void;
}

// Modell laden, ändern und speichern. Jede Änderung wird sofort geschickt.
export function useAnlage(): AnlageStand {
  const [anlage, setAnlage] = useState<Anlage | null>(null);
  const [rest, setRest] = useState<{
    gespeichert: boolean;
    neu: Vorschlag[];
    quellen: Array<{ id: string; label: string }>;
    pvOhne: PvOhne[];
  }>({ gespeichert: false, neu: [], quellen: [], pvOhne: [] });

  const [fehler, setFehler] = useState(false);
  const [status, setStatus] = useState<AnlageStand["status"]>("");
  const jetzt = useRef<Anlage | null>(null);
  const uhr = useRef<ReturnType<typeof setTimeout>>(undefined);
  const kette = useRef<Promise<unknown>>(Promise.resolve());
  const lade = useCallback(async () => {
    try {
      const r = await fetch("api/anlage");
      const j = await r.json();
      if (!r.ok || !j.ok) throw 0;
      jetzt.current = j.anlage;
      setAnlage(j.anlage);
      setRest({ gespeichert: j.gespeichert, neu: j.neu, quellen: j.quellen, pvOhne: j.pvOhne ?? [] });
      setFehler(false);
    } catch {
      setFehler(true);
    }
  }, []);

  // Nacheinander senden, damit nie ein älterer Stand einen neueren überholt.
  const schicke = useCallback((neueAnlage: Anlage) => {
    const speicherung = kette.current.then(() => sende("api/anlage", { anlage: neueAnlage }));
    kette.current = speicherung.catch(() => {});
    return speicherung.then((ergebnis: any) => {
      if (jetzt.current === neueAnlage) setStatus(ergebnis.ok ? "gespeichert" : "fehler");
      if (ergebnis.ok)
        setRest({
          gespeichert: true,
          neu: ergebnis.neu ?? [],
          quellen: ergebnis.quellen ?? [],
          pvOhne: ergebnis.pvOhne ?? [],
        });
      // Hat eine PV-Anlage gerade ihre Quelle bekommen, kennt der Server ihre Modulstränge schon.
      if (ergebnis.ok && jetzt.current === neueAnlage && ergebnis.anlage) {
        const vorhanden = new Map((ergebnis.anlage as Anlage).teile.map((t) => [t.id, t]));
        const bereinigt: Anlage = {
          ...neueAnlage,
          teile: neueAnlage.teile.map((t) =>
            t.art === "pv" && !t.straenge && vorhanden.get(t.id)?.straenge
              ? { ...t, straenge: vorhanden.get(t.id)!.straenge, werte: vorhanden.get(t.id)!.werte }
              : t,
          ),
        };

        if (JSON.stringify(bereinigt) !== JSON.stringify(neueAnlage)) {
          jetzt.current = bereinigt;
          setAnlage(bereinigt);
        }
      }

      return ergebnis as { ok: boolean; error?: string };
    });
  }, []);

  const sofort = useCallback(() => {
    if (uhr.current == null) return;
    clearTimeout(uhr.current);
    uhr.current = undefined;
    if (jetzt.current) void schicke(jetzt.current);
  }, [schicke]);

  const setze = useCallback(
    (f: (a: Anlage) => Anlage) => {
      const n0 = f(jetzt.current ?? leereAnlage());
      const n = n0.bestaetigt && pruefe(n0).some((b) => b.art === "fehler") ? { ...n0, bestaetigt: false } : n0;
      jetzt.current = n;
      setAnlage(n);
      setStatus("speichert");
      clearTimeout(uhr.current);
      uhr.current = setTimeout(sofort, 600);
    },
    [sofort],
  );

  const bestaetige = useCallback(async () => {
    const bestaetigte: Anlage = {
      ...jetzt.current!,
      bestaetigt: true,
      teile: jetzt.current!.teile.map(({ abgeleitet: _a, ...t }) => t),
    };

    clearTimeout(uhr.current);
    uhr.current = undefined;
    const antwort = await schicke(bestaetigte);
    if (antwort.ok) {
      jetzt.current = bestaetigte;
      setAnlage(bestaetigte);
      setStatus("gespeichert");
    }

    return antwort;
  }, [schicke]);

  useEffect(() => {
    void lade();
    window.addEventListener("pagehide", sofort);
    return () => {
      window.removeEventListener("pagehide", sofort);
      sofort();
    };
  }, [lade, sofort]);

  return { a: anlage, ...rest, fehler, status, setze, bestaetige, lade };
}

// Neue Installationen erfassen erst die Anlage, dann die Quellen. Wer schon Quellen hat, wird nicht aufgehalten.
export function AnlageZuerst({ children }: { children: ReactNode }) {
  const [fehlt, setFehlt] = useState<boolean | null>(null);
  useEffect(() => {
    fetch("api/anlage")
      .then((r) => r.json())
      .then((j) => setFehlt(j.ok === true && !j.gespeichert && !j.quellen.length))
      .catch(() => setFehlt(false));
  }, []);

  if (fehlt == null) return null;
  if (!fehlt) return <>{children}</>;
  return (
    <Karte titel="Zuerst: Was gibt es bei dir?">
      <p>
        FLUX braucht als Erstes einen Überblick, was in deinem Haus steht. Das ist in einer Minute angekreuzt. Danach
        legst du fest, woher die Messwerte kommen.
      </p>
      <a className="ui-btn haupt" href="#/anlage">
        Anlage erfassen
      </a>
    </Karte>
  );
}

// Hinweis für bestehende Installationen, bis der Entwurf bestätigt ist.
export function AnlageHinweis() {
  const [text, setText] = useState("");
  useEffect(() => {
    fetch("api/anlage")
      .then((r) => r.json())
      .then((daten) => {
        if (!daten.ok || !daten.quellen.length) return;
        if (!daten.gespeichert) {
          setText(
            "FLUX hat aus deinen Quellen abgeleitet, was in deinem Haus steht. Bitte prüfe den Entwurf und ergänze, was fehlt.",
          );
        } else if (!daten.anlage.bestaetigt) {
          setText("Deine Anlage ist noch nicht bestätigt.");
        } else {
          const n = daten.neu.filter((x: Vorschlag) => !x.inaktiv).length;
          if (n) {
            setText(`${n === 1 ? "Eine Quelle ist" : `${n} Quellen sind`} noch keinem Gerät deiner Anlage zugeordnet.`);
          }
        }
      })
      .catch(() => {});
  }, []);

  return text ? (
    <Hinweisbox>
      {text}{" "}
      <a className="ui-btn" href="#/anlage">
        Anlage ansehen
      </a>
    </Hinweisbox>
  ) : null;
}
