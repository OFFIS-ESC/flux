// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Quelle „Saugroboter“ über die Cloud von Dreame oder Mova: mit den Zugangsdaten nach Robotern suchen und einen davon
// der Quelle zuweisen.

import { useState } from "react";
import type { Quelle } from "../quellenModell";
import { Hinweisbox } from "../ui/Bausteine";
import { sende } from "../wpSteuerung";

interface Fund {
  did: string;
  name: string;
  modell: string;
  online: boolean;
}

export function RoboterSuche({ s, set, alle }: { s: Quelle; set: (p: Partial<Quelle>) => void; alle: Quelle[] }) {
  const [l, setL] = useState<Fund[] | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const did = s.saugerDid as string | undefined;
  const suche = async () => {
    setLaeuft(true);
    setFehler(null);
    const r = await sende("api/sauger/suchen", {
      id: s.id,
      role: s.role,
      saugerMarke: s.saugerMarke ?? "mova",
      saugerRegion: s.saugerRegion ?? "eu",
      saugerNutzer: s.saugerNutzer,
      saugerPasswort: s.saugerPasswort,
    });

    setLaeuft(false);
    if (r.ok) {
      setL(r.geraete);
    } else {
      setL(null);
      setFehler(r.error);
    }
  };

  const nimm = (g: Fund) =>
    set({ saugerDid: g.did, ...(!s.label || s.label === "Neue Quelle" ? { label: g.name } : {}) });
  const bei = (g: Fund) => alle.find((q) => q.id !== s.id && q.role === "sauger" && q.saugerDid === g.did)?.label;
  if (s.saugerMarke === "valetudo") {
    return (
      <p className="ui-neben">
        Valetudo ist eine freie Software, die auf dem Roboter läuft und die Cloud des Herstellers ersetzt. Ob es sie für
        deinen gibt, steht auf{" "}
        <a href="https://valetudo.cloud" target="_blank" rel="noreferrer">
          valetudo.cloud
        </a>
        . Die Adresse ist die, unter der du Valetudo im Browser öffnest.
      </p>
    );
  }

  return (
    <>
      <p className="ui-neben">
        Nimm dieselbe E-Mail und dasselbe Passwort wie in der App MOVAhome oder Dreamehome. Meldest du dich dort mit
        Apple oder Google an, lege in der App zuerst ein Passwort fest.
      </p>
      <div className="ui-reihe ui-abstand">
        <button
          type="button"
          className="ui-btn haupt"
          disabled={laeuft || !s.saugerNutzer || !s.saugerPasswort}
          onClick={() => void suche()}
        >
          {laeuft ? "Sucht …" : "Roboter suchen"}
        </button>
        <span className={did ? "ui-gut" : "ui-neben"}>
          {did
            ? `${l?.find((g) => g.did === did)?.name ?? "Ein Roboter"} ist ausgewählt.`
            : "Noch kein Roboter ausgewählt."}
        </span>
      </div>
      {fehler && <Hinweisbox art="fehler">{fehler}</Hinweisbox>}
      {l &&
        (l.length ? (
          <div className="sr-funde" role="radiogroup" aria-label="Roboter">
            {l.map((g) => (
              <label key={g.did} className="ui-haken">
                <input
                  type="radio"
                  name={`robo-${s.id}`}
                  checked={did === g.did}
                  disabled={!!bei(g)}
                  onChange={() => nimm(g)}
                />
                <span>
                  {g.name}
                  <span className="ui-neben">
                    {" "}
                    {g.modell}
                    {g.online ? "" : ", offline"}
                    {bei(g) ? `, gehört schon zu „${bei(g)}“` : ""}
                  </span>
                </span>
              </label>
            ))}
          </div>
        ) : (
          <Hinweisbox>In diesem Konto ist kein Saugroboter. Prüfe Hersteller und Region.</Hinweisbox>
        ))}
      {l && l.length > 1 && (
        <p className="ui-neben">
          Für jeden weiteren Roboter legst du eine eigene Quelle mit denselben Zugangsdaten an.
        </p>
      )}
    </>
  );
}
