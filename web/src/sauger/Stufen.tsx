// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ablauf, Saugkraft, Wasser und Durchgänge einer Reinigung.

import { Umschalter } from "../ui/Bausteine";
import { SAUGSTUFEN, WASSERSTUFEN, type Auswahl, type kannHaus } from "./daten";

export function Stufen({
  auswahl,
  set,
  kann,
}: {
  kann: ReturnType<typeof kannHaus>;
  auswahl: Omit<Auswahl, "raeume">;
  set: (p: Partial<Auswahl>) => void;
}) {
  const alsOptionen = (l: Array<[number, string]>) => l.map(([v, t]) => ({ v, l: t }));
  return (
    <div className="sr-stufen">
      {kann.ablauf && (auswahl.art === "beides" || auswahl.art === "nacheinander") && (
        <div>
          <span>Ablauf</span>
          <Umschalter
            breit
            label="Ablauf"
            wert={auswahl.art}
            onChange={(art) => set({ art })}
            optionen={[
              { v: "beides", l: "Zugleich" },
              { v: "nacheinander", l: "Erst saugen" },
            ]}
          />
        </div>
      )}
      {auswahl.art !== "wischen" && (
        <div>
          <span>Saugkraft</span>
          <Umschalter
            breit
            label="Saugkraft"
            wert={auswahl.saug}
            onChange={(saug) => set({ saug })}
            optionen={alsOptionen(SAUGSTUFEN)}
          />
        </div>
      )}
      {auswahl.art !== "saugen" && (
        <div>
          <span>Wasser</span>
          <Umschalter
            breit
            label="Wasser"
            wert={auswahl.wasser}
            onChange={(wasser) => set({ wasser })}
            optionen={alsOptionen(WASSERSTUFEN)}
          />
        </div>
      )}
      {kann.mal > 1 && (
        <div>
          <span>Durchgänge</span>
          <Umschalter
            breit
            label="Durchgänge"
            wert={Math.min(auswahl.mal, kann.mal)}
            onChange={(mal) => set({ mal })}
            optionen={[1, 2, 3].slice(0, kann.mal).map((v) => ({ v, l: `${v}×` }))}
          />
        </div>
      )}
    </div>
  );
}
