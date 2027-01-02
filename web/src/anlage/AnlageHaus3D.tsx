// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Karte mit dem 3D-Modell des Hauses. Daneben steht, was dafür noch fehlt oder angenommen ist, mit dem Weg dorthin.
// Die Angaben zum Dach werden nur für dieses Bild gebraucht und deshalb hier abgefragt.

import { Suspense, lazy, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Angaben } from "./AnlageTeile";
import type { AnlageStand } from "./anlageStand";
import { baueModell, zeichenbar, type Hinweis3D } from "./modell3d";
import { ARTEN, DACH, GEBAEUDE, wertText, type Anlage } from "../../../server/src/gemeinsam/anlage/modell";
import { zahlText } from "../ui/chartUtils";
import { Karte, Klappzeile, Umschalter } from "../ui/Bausteine";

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
  stand,
  anlage,
  geh,
  reiter,
}: {
  stand: AnlageStand;
  anlage: Anlage;
  reiter?: ReactNode;
  geh: (schritt: "haus" | "raeume" | "grundriss") => void;
}) {
  const [bis, setBis] = useState("");
  const [dachAuf, setDachAuf] = useState(false);
  const dach = useRef<HTMLDivElement>(null);
  const vorhanden = zeichenbar(anlage);
  // Beim Tippen ändert sich die Anlage oft. Neu gebaut wird nur, wenn sich etwas ändert, das man im Bild sieht.
  const key = JSON.stringify([
    anlage.gebaeude,
    anlage.plan && { ...anlage.plan, bilder: undefined },
    anlage.teile.filter((t) => t.art === "raum"),
  ]);

  const modell = useMemo(() => {
    try {
      return baueModell(anlage, bis || undefined);
    } catch {
      return null;
    }
    // oxlint-disable-next-line react/exhaustive-deps -- key ist der Inhalt der Anlage
  }, [key, bis]);

  useEffect(() => {
    if (bis && modell && !modell.geschosse.includes(bis)) setBis("");
  }, [bis, modell]);
  const springe = (z: Hinweis3D["ziel"]) => {
    if (z !== "dach") return geh(z);
    setDachAuf(true);
    setTimeout(() => dach.current?.scrollIntoView({ block: "center", behavior: "smooth" }), 60);
  };

  const felder = GEBAEUDE.filter(
    (f) =>
      DACH.includes(f.k) &&
      (f.k === "dachform" ||
        (anlage.gebaeude.dachform !== "flach" &&
          !(f.k === "dachrichtung" && anlage.gebaeude.dachform === "walm") &&
          !(f.k === "krueppelhoehe" && anlage.gebaeude.dachform !== "kruppelwalm"))),
  );

  const text = modell?.dach
    ? `${FORM[modell.dach.form]}${modell.dach.neigung ? ` mit ${zahlText(modell.dach.neigung, modell.dach.neigung % 1 ? 1 : 0)}° Neigung` : ""}${modell.dach.abgeleitet ? ", abgeleitet aus den Dachflächen der Räume" : ""}.`
    : "";
  const fehlt = modell?.hinweise.filter((h) => h.art === "fehlt") ?? [];
  const angenommen = modell?.hinweise.filter((h) => h.art === "angenommen") ?? [];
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
      zusatz={modell?.dach ? text.replace(/\.$/, "").replace(/, abgeleitet.*/, "") : undefined}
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
      {vorhanden && modell ? (
        <>
          {modell.geschosse.length > 0 && (
            <Umschalter
              label="Ansicht"
              wert={bis}
              onChange={setBis}
              optionen={[
                { v: "", l: "Ganzes Haus" },
                ...modell.geschosse.map((g) => ({ v: g, l: wertText(ARTEN.raum.felder[0], g) })),
              ]}
            />
          )}
          <div className="h3-platz">
            <Suspense fallback={<div className="ui-leer">Das Modell wird geladen …</div>}>
              <Haus3D modell={modell} text={text} />
            </Suspense>
          </div>
        </>
      ) : (
        <div className="h3-leer">
          <b>{vorhanden ? "Aus diesem Grundriss lässt sich kein Modell bauen." : "Hier erscheint dein Haus in 3D."}</b>
          <span>
            {vorhanden
              ? "Prüfe, ob sich Wände eines Raums überschneiden."
              : "Dafür braucht FLUX mindestens einen gezeichneten Raum im Grundriss."}
          </span>
        </div>
      )}
      {(fehlt.length > 0 || angenommen.length > 0) && (
        <div className="h3-hinweise" role="status">
          {fehlt.length > 0 && (
            <>
              <b>{vorhanden ? "Im Modell fehlt noch etwas" : "Das fehlt noch"}</b>
              <ul>{fehlt.map(zeile)}</ul>
            </>
          )}
          {vorhanden && angenommen.length > 0 && (
            <>
              <b>Angenommen, weil nichts eingetragen ist</b>
              <ul>{angenommen.map(zeile)}</ul>
            </>
          )}
        </div>
      )}
      <div ref={dach}>
        <Klappzeile key={dachAuf ? "auf" : "zu"} auf={dachAuf} name="Dach" neben={text || "noch keine Angaben"}>
          <Angaben
            liste={felder}
            werte={anlage.gebaeude}
            onChange={(gebaeude) => stand.setze((x) => ({ ...x, gebaeude }))}
          />
        </Klappzeile>
      </div>
    </Karte>
  );
}
