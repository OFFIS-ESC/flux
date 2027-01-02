// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Knopf an Diagrammen: speichert das Diagramm als Bild.

import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { chartAlsJpg } from "./chartDownload";
import { Dialog } from "../start/KachelTeile";
import { speichereDatei } from "./Formular";
import { Symbol } from "./Bausteine";

// Auf Handy und Tablet ist ein direkter Download unzuverlässig (als App auf dem Home-Bildschirm
// geht er gar nicht). Dort erscheint das Bild zum Sichern durch langes Drücken oder Teilen.
const handy = () => window.matchMedia("(pointer: coarse)").matches;

const alsApp = () =>
  window.matchMedia("(display-mode: standalone)").matches ||
  (navigator as { standalone?: boolean }).standalone === true;

async function alsDatei(url: string, name: string): Promise<File> {
  const b = atob(url.split(",")[1]);
  return new File([Uint8Array.from(b, (c) => c.charCodeAt(0))], name, { type: "image/jpeg" });
}

// Wiederverwendbarer Download-Button für Charts. Er sucht beim Klick selbst den
// umschließenden Chart-Container (das nächste Vorfahren-Element, das ein <svg>
// enthält – bevorzugt eine .card/.chart-wrap/section), sodass er ohne ref-
// Verwaltung in jede Chart-Datei mit einer Zeile eingefügt werden kann.
export function ChartDownloadButton({ dateiname }: { dateiname: string }) {
  const btnRef = useRef<HTMLButtonElement>(null);
  const [bild, setBild] = useState<{ url: string; datei: File } | null>(null);
  const [fehler, setFehler] = useState(false);
  const schliesse = () => {
    setBild(null);
    setFehler(false);
  };

  const erstelle = async () => {
    const element = findeContainer();
    if (!element) return;
    try {
      const url = await chartAlsJpg(element);
      if (!url) throw new Error("kein Bild");
      const datei = await alsDatei(url, `${dateiname}.jpg`);
      if (handy()) {
        setBild({ url, datei });
      } else {
        speichereDatei(datei, datei.name);
      }
    } catch {
      setFehler(true);
    }
  };

  const teilbar =
    bild != null && typeof navigator.canShare === "function" && navigator.canShare({ files: [bild.datei] });

  const findeContainer = (): HTMLElement | null => {
    let element: HTMLElement | null = btnRef.current;
    // Nach oben laufen, bis ein Vorfahre ein <svg> enthält.
    while (element) {
      element = element.parentElement;
      if (element && element.querySelector("svg:not(.ui-symbol)")) {
        // Bevorzugt einen "sauberen" Container (Karte/Chart-Wrapper) nehmen, wenn
        // wir tiefer als nötig sind – sonst reicht das erste svg-haltige Element.
        return element;
      }
    }

    return null;
  };

  return (
    <>
      <button
        ref={btnRef}
        className="chart-download-btn"
        title="Als Bild herunterladen"
        aria-label="Als Bild herunterladen"
        onClick={() => void erstelle()}
      >
        <Symbol name="laden" groesse={17} />
      </button>
      {(bild || fehler) &&
        createPortal(
          <Dialog
            titel="Bild sichern"
            onZu={schliesse}
            fuss={
              <>
                <button type="button" className="ui-btn" onClick={schliesse}>
                  Schließen
                </button>
                {bild && teilbar && (
                  <button
                    type="button"
                    className="ui-btn haupt"
                    onClick={() => {
                      navigator.share({ files: [bild.datei] }).catch(() => {});
                    }}
                  >
                    Teilen oder sichern
                  </button>
                )}
                {bild && !teilbar && !alsApp() && (
                  <button
                    type="button"
                    className="ui-btn haupt"
                    onClick={() => speichereDatei(bild.datei, bild.datei.name)}
                  >
                    Herunterladen
                  </button>
                )}
              </>
            }
          >
            {bild ? (
              <>
                <p className="ui-neben">Halte das Bild gedrückt, um es zu sichern oder zu teilen.</p>
                <img className="bild-sichern" src={bild.url} alt="Grafik zum Sichern" />
              </>
            ) : (
              <p>Das Bild ließ sich nicht erstellen. Lade die Seite neu und versuche es noch einmal.</p>
            )}
          </Dialog>,
          document.querySelector(".content") ?? document.body,
        )}
    </>
  );
}
