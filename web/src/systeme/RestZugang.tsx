// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Zugang zu ioBroker oder openHAB. Derselbe für beide Richtungen, auf „Quellen“ und „Senken“.

import { useState, type ReactNode } from "react";
import { Hinweisbox } from "../ui/Bausteine";
import { alsFehler, Fehlerhinweis, type Erklaerung } from "../ui/Fehlerhinweis";
import { Formular, GeheimFeld, TextFeld } from "../ui/Formular";
import { SYSTEMNAME } from "../../../server/src/gemeinsam/systeme/ausdruck";
import type { Melde, RestStand, RestSystem, Richtung } from "./gemeinsam";

const SCHRITTE: Record<RestSystem, ReactNode> = {
  iobroker: (
    <ol className="ha-schritte">
      <li>
        Installiere in ioBroker unter <i>Adapter</i> den Adapter „REST-API“ und starte ihn.
      </li>
      <li>
        Ist dort die Anmeldung eingeschaltet, trage Benutzer und Passwort von ioBroker ein. Sonst lass beides leer.
      </li>
    </ol>
  ),
  openhab: (
    <ol className="ha-schritte">
      <li>openHAB braucht keine Erweiterung, die Adresse genügt zum Lesen und Schalten.</li>
      <li>
        Zum Senden an openHAB brauchst du zusätzlich ein API-Token. Melde dich dort als Administrator an, öffne unten
        links dein Profil und erzeuge eins.
      </li>
    </ol>
  ),
};

export function RestZugang({
  stand,
  richtung,
  busy,
  rufe,
  melde,
  mitToken,
}: {
  stand: RestStand;
  richtung: "lesen" | "senden";
  busy: boolean;
  rufe: (pfad: string, body: object) => Promise<any>;
  melde: Melde;
  mitToken?: boolean;
}) {
  const art = stand.art;
  const name = SYSTEMNAME[art];
  const zugang = stand.zugang;
  const richtungsstand: Richtung = stand[richtung];
  const [eingabe, setEingabe] = useState({
    adresse: zugang.adresse,
    benutzer: zugang.benutzer,
    passwort: "",
    token: "",
  });
  const [fehler, setFehler] = useState<Erklaerung | null>(null);
  const geaendert =
    eingabe.adresse !== zugang.adresse || eingabe.benutzer !== zugang.benutzer || !!eingabe.passwort || !!eingabe.token;
  const andere = richtung === "lesen" ? zugang.senden : zugang.lesen;
  const verbinde = async () => {
    setFehler(null);
    const pruefung = await rufe("/pruefen", { ...eingabe, richtung });
    if (!pruefung.ok) return setFehler(alsFehler(pruefung));
    const speicherung = await rufe("", { ...eingabe, [richtung]: true });
    if (!speicherung.ok) return setFehler(alsFehler(speicherung));
    setEingabe({ ...eingabe, passwort: "", token: "" });
    melde({
      ok: true,
      text:
        richtung === "lesen"
          ? `Verbunden. Jetzt kannst du Geräte aus ${name} hinzufügen.`
          : `Eingeschaltet. FLUX legt seine Werte jetzt in ${name} an.`,
    });
  };

  return (
    <>
      {stand.demo && <Hinweisbox>In der Demo gibt es keine Verbindung nach außen.</Hinweisbox>}
      {fehler ? (
        <Fehlerhinweis erklaerung={fehler} />
      ) : (
        richtungsstand.an &&
        !richtungsstand.verbunden &&
        richtungsstand.fehler && (
          <Fehlerhinweis erklaerung={richtungsstand.fehler}>FLUX versucht es weiter.</Fehlerhinweis>
        )
      )}
      {!zugang.adresse && SCHRITTE[art]}
      <Formular>
        <TextFeld
          label={`Adresse von ${name}`}
          wert={eingabe.adresse}
          platzhalter="192.168.1.5"
          hinweis={`ohne Angabe mit Port ${art === "iobroker" ? "8093" : "8080"}`}
          onChange={(adresse) => setEingabe({ ...eingabe, adresse })}
        />
        {art === "iobroker" ? (
          <>
            <TextFeld
              label="Benutzer"
              wert={eingabe.benutzer}
              hinweis="leer, wenn dort keine Anmeldung nötig ist"
              onChange={(benutzer) => setEingabe({ ...eingabe, benutzer })}
            />
            {(eingabe.benutzer || zugang.passwortGesetzt) && (
              <GeheimFeld
                label="Passwort"
                wert={eingabe.passwort}
                platzhalter={zugang.passwortGesetzt ? "gespeichert" : ""}
                onChange={(passwort) => setEingabe({ ...eingabe, passwort })}
              />
            )}
          </>
        ) : (
          <GeheimFeld
            label={mitToken ? "API-Token" : "API-Token (meist nicht nötig)"}
            wert={eingabe.token}
            platzhalter={zugang.tokenGesetzt ? "gespeichert" : ""}
            onChange={(token) => setEingabe({ ...eingabe, token })}
          />
        )}
      </Formular>
      {andere && geaendert && (
        <p className="ui-neben">Der Zugang gilt für beide Richtungen, auf „Quellen“ und auf „Senken“.</p>
      )}
      <div className="ui-reihe ui-abstand">
        {(!richtungsstand.an || geaendert) && (
          <button
            type="button"
            className="ui-btn haupt"
            disabled={busy || stand.demo || !eingabe.adresse.trim()}
            onClick={verbinde}
          >
            {busy ? "Einen Moment …" : richtungsstand.an ? "Prüfen und übernehmen" : "Prüfen und verbinden"}
          </button>
        )}
        {richtungsstand.an && (
          <button
            type="button"
            className="ui-btn"
            disabled={busy}
            onClick={async () => {
              const speicherung = await rufe("", { [richtung]: false });
              melde(
                speicherung.ok
                  ? {
                      ok: true,
                      text:
                        richtung === "lesen"
                          ? `Verbindung beendet. Quellen aus ${name} liefern jetzt keine Werte.`
                          : `${name} bekommt keine neuen Werte mehr. Die vorhandenen bleiben dort stehen.`,
                    }
                  : { ok: false, text: speicherung.error },
              );
            }}
          >
            {richtung === "lesen" ? "Verbindung beenden" : "Nicht mehr senden"}
          </button>
        )}
      </div>
    </>
  );
}
