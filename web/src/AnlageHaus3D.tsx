// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Karte mit dem 3D-Modell des Hauses. Daneben steht, was dafür noch fehlt oder angenommen ist, mit dem Weg dorthin.
// Die Angaben zum Dach werden nur für dieses Bild gebraucht und deshalb hier abgefragt.

import { Suspense, lazy, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Angaben } from "./AnlageTeile";
import type { AnlageStand } from "./anlageStand";
import { baueModell, zeichenbar, type Hinweis3D } from "./anlage/modell3d";
import { ARTEN, DACH, GEBAEUDE, wertText, type Anlage } from "./anlage/modell";
import { nf } from "./chartUtils";
import { Karte, Klappzeile, Umschalter } from "./ui/Bausteine";

const Haus3D = lazy(() => import("./Haus3D"));

const KNOPF: Record<Hinweis3D["ziel"], string> = {
  haus: "Zum Haus",
  raeume: "Zu den Räumen",
  grundriss: "Zum Grundriss",
  dach: "Dach angeben",
};

const FORM: Record<string, string> = {
  flach: "Flachdach",
  pult: "Pultdach",
  sattel: "Satteldach",
  walm: "Walmdach",
  kruppelwalm: "Krüppelwalmdach",
};

// 3D-Modell des ganzen Hauses oder eines Geschosses. `reiter` steht oben und wechselt zum Grundriss. `geh` führt zu dem
// Schritt, in dem eine Angabe fehlt.
export function Haus3DKarte({
  s,
  a,
  geh,
  reiter,
}: {
  s: AnlageStand;
  a: Anlage;
  reiter?: ReactNode;
  geh: (schritt: "haus" | "raeume" | "grundriss") => void;
}) {
  const [bis, setBis] = useState("");
  const [dachAuf, setDachAuf] = useState(false);
  const dach = useRef<HTMLDivElement>(null);
  const da = zeichenbar(a);
  // Beim Tippen ändert sich die Anlage oft. Neu gebaut wird nur, wenn sich etwas ändert, das man im Bild sieht.
  const key = JSON.stringify([
    a.gebaeude,
    a.plan && { ...a.plan, bilder: undefined },
    a.teile.filter((t) => t.art === "raum"),
  ]);

  const m = useMemo(() => {
    try {
      return baueModell(a, bis || undefined);
    } catch {
      return null;
    }
  }, [key, bis]);

  useEffect(() => {
    if (bis && m && !m.geschosse.includes(bis)) setBis("");
  }, [bis, m]);
  const springe = (z: Hinweis3D["ziel"]) => {
    if (z !== "dach") return geh(z);
    setDachAuf(true);
    setTimeout(() => dach.current?.scrollIntoView({ block: "center", behavior: "smooth" }), 60);
  };

  const felder = GEBAEUDE.filter(
    (f) =>
      DACH.includes(f.k) &&
      (f.k === "dachform" ||
        (a.gebaeude.dachform !== "flach" &&
          !(f.k === "dachrichtung" && a.gebaeude.dachform === "walm") &&
          !(f.k === "krueppelhoehe" && a.gebaeude.dachform !== "kruppelwalm"))),
  );

  const text = m?.dach
    ? `${FORM[m.dach.form]}${m.dach.neigung ? ` mit ${nf(m.dach.neigung, m.dach.neigung % 1 ? 1 : 0)}° Neigung` : ""}${m.dach.abgeleitet ? ", abgeleitet aus den Dachflächen der Räume" : ""}.`
    : "";
  const fehlt = m?.hinweise.filter((h) => h.art === "fehlt") ?? [];
  const angenommen = m?.hinweise.filter((h) => h.art === "angenommen") ?? [];
  const zeile = (h: Hinweis3D) => (
    <li key={h.text}>
      <span>{h.text}</span>
      <button type="button" className="ui-btn" onClick={() => springe(h.ziel)}>
        {KNOPF[h.ziel]}
      </button>
    </li>
  );

  return (
    <Karte
      titel="Grundriss"
      zusatz={m?.dach ? text.replace(/\.$/, "").replace(/, abgeleitet.*/, "") : undefined}
      info={
        <>
          <p>
            Das Modell entsteht aus dem Grundriss, den Raumhöhen, den Fenstern der Räume und den Angaben zum Dach. Ziehe
            daran, um es zu drehen. Mit zwei Fingern oder den Knöpfen zoomst du.
          </p>
          <p>
            Der grüne Pfeil zeigt nach Norden, die Sonne scheint im Bild von Süden. Wählst du ein Geschoss, siehst du
            nur dieses, ohne Decke, mit allen Räumen und Fenstern.
          </p>
          <p>
            Wo ein Fenster in seiner Wand sitzt, weiß FLUX nicht, deshalb stehen sie gleichmäßig verteilt. Gauben und
            eigene Dächer von Anbauten zeichnet FLUX nicht. Die Wandflächen aus dem Modell gehen in die Heizlast ein: Wo
            das Dach in ein Geschoss reicht, enden die Außenwände an der Dachfläche.
          </p>
        </>
      }
    >
      {reiter}
      {da && m ? (
        <>
          {m.geschosse.length > 0 && (
            <Umschalter
              label="Ansicht"
              wert={bis}
              onChange={setBis}
              optionen={[
                { v: "", l: "Ganzes Haus" },
                ...m.geschosse.map((g) => ({ v: g, l: wertText(ARTEN.raum.felder[0], g) })),
              ]}
            />
          )}
          <div className="h3-platz">
            <Suspense fallback={<div className="ui-leer">Das Modell wird geladen …</div>}>
              <Haus3D m={m} text={text} />
            </Suspense>
          </div>
        </>
      ) : (
        <div className="h3-leer">
          <b>{da ? "Aus diesem Grundriss lässt sich kein Modell bauen." : "Hier erscheint dein Haus in 3D."}</b>
          <span>
            {da
              ? "Prüfe, ob sich Wände eines Raums überschneiden."
              : "Dafür braucht FLUX mindestens einen gezeichneten Raum im Grundriss."}
          </span>
        </div>
      )}
      {(fehlt.length > 0 || angenommen.length > 0) && (
        <div className="h3-hinweise" role="status">
          {fehlt.length > 0 && (
            <>
              <b>{da ? "Im Modell fehlt noch etwas" : "Das fehlt noch"}</b>
              <ul>{fehlt.map(zeile)}</ul>
            </>
          )}
          {da && angenommen.length > 0 && (
            <>
              <b>Angenommen, weil nichts eingetragen ist</b>
              <ul>{angenommen.map(zeile)}</ul>
            </>
          )}
        </div>
      )}
      <div ref={dach}>
        <Klappzeile key={dachAuf ? "auf" : "zu"} auf={dachAuf} name="Dach" neben={text || "noch keine Angaben"}>
          <Angaben liste={felder} werte={a.gebaeude} onChange={(gebaeude) => s.setze((x) => ({ ...x, gebaeude }))} />
        </Klappzeile>
      </div>
    </Karte>
  );
}
