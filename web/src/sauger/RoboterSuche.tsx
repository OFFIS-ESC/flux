// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Quelle „Saugroboter“ über die Cloud von Dreame oder Mova: mit den Zugangsdaten nach Robotern suchen und einen davon
// der Quelle zuweisen.

import { useState } from "react";
import type { Quelle } from "../quellen/quellenModell";
import { Hinweisbox } from "../ui/Bausteine";
import { sende } from "../rahmen/server";

interface Fund {
  did: string;
  name: string;
  modell: string;
  online: boolean;
}

export function RoboterSuche({
  quelle,
  set,
  alle,
}: {
  quelle: Quelle;
  set: (p: Partial<Quelle>) => void;
  alle: Quelle[];
}) {
  const [funde, setFunde] = useState<Fund[] | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const did = quelle.saugerDid as string | undefined;
  const suche = async () => {
    setLaeuft(true);
    setFehler(null);
    const ergebnis = await sende("api/sauger/suchen", {
      id: quelle.id,
      role: quelle.role,
      saugerMarke: quelle.saugerMarke ?? "mova",
      saugerRegion: quelle.saugerRegion ?? "eu",
      saugerNutzer: quelle.saugerNutzer,
      saugerPasswort: quelle.saugerPasswort,
    });

    setLaeuft(false);
    if (ergebnis.ok) {
      setFunde(ergebnis.geraete);
    } else {
      setFunde(null);
      setFehler(ergebnis.error);
    }
  };

  const nimm = (g: Fund) =>
    set({ saugerDid: g.did, ...(!quelle.label || quelle.label === "Neue Quelle" ? { label: g.name } : {}) });
  const bei = (g: Fund) => alle.find((q) => q.id !== quelle.id && q.role === "sauger" && q.saugerDid === g.did)?.label;
  if (quelle.saugerMarke === "valetudo") {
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
          disabled={laeuft || !quelle.saugerNutzer || !quelle.saugerPasswort}
          onClick={() => void suche()}
        >
          {laeuft ? "Sucht …" : "Roboter suchen"}
        </button>
        <span className={did ? "ui-gut" : "ui-neben"}>
          {did
            ? `${funde?.find((g) => g.did === did)?.name ?? "Ein Roboter"} ist ausgewählt.`
            : "Noch kein Roboter ausgewählt."}
        </span>
      </div>
      {fehler && <Hinweisbox art="fehler">{fehler}</Hinweisbox>}
      {funde &&
        (funde.length ? (
          <div className="sr-funde" role="radiogroup" aria-label="Roboter">
            {funde.map((fund) => (
              <label key={fund.did} className="ui-haken">
                <input
                  type="radio"
                  name={`robo-${quelle.id}`}
                  checked={did === fund.did}
                  disabled={!!bei(fund)}
                  onChange={() => nimm(fund)}
                />
                <span>
                  {fund.name}
                  <span className="ui-neben">
                    {" "}
                    {fund.modell}
                    {fund.online ? "" : ", offline"}
                    {bei(fund) ? `, gehört schon zu „${bei(fund)}“` : ""}
                  </span>
                </span>
              </label>
            ))}
          </div>
        ) : (
          <Hinweisbox>In diesem Konto ist kein Saugroboter. Prüfe Hersteller und Region.</Hinweisbox>
        ))}
      {funde && funde.length > 1 && (
        <p className="ui-neben">
          Für jeden weiteren Roboter legst du eine eigene Quelle mit denselben Zugangsdaten an.
        </p>
      )}
    </>
  );
}
