// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Zugang zu ioBroker oder openHAB. Derselbe für beide Richtungen, auf „Quellen“ und „Senken“.

import { useState, type ReactNode } from "react";
import { Hinweisbox } from "../ui/Bausteine";
import { alsFehler, Fehlerhinweis, type Erklaerung } from "../ui/Fehlerhinweis";
import { Formular, GeheimFeld, TextFeld } from "../ui/Formular";
import { SYSTEMNAME } from "./ausdruck";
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
  d,
  richtung,
  busy,
  rufe,
  melde,
  mitToken,
}: {
  d: RestStand;
  richtung: "lesen" | "senden";
  busy: boolean;
  rufe: (pfad: string, body: object) => Promise<any>;
  melde: Melde;
  mitToken?: boolean;
}) {
  const art = d.art;
  const name = SYSTEMNAME[art];
  const z = d.zugang;
  const r: Richtung = d[richtung];
  const [e, setE] = useState({ adresse: z.adresse, benutzer: z.benutzer, passwort: "", token: "" });
  const [fehler, setFehler] = useState<Erklaerung | null>(null);
  const geaendert = e.adresse !== z.adresse || e.benutzer !== z.benutzer || !!e.passwort || !!e.token;
  const andere = richtung === "lesen" ? z.senden : z.lesen;
  const verbinde = async () => {
    setFehler(null);
    const p = await rufe("/pruefen", { ...e, richtung });
    if (!p.ok) return setFehler(alsFehler(p));
    const s = await rufe("", { ...e, [richtung]: true });
    if (!s.ok) return setFehler(alsFehler(s));
    setE({ ...e, passwort: "", token: "" });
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
      {d.demo && <Hinweisbox>In der Demo gibt es keine Verbindung nach außen.</Hinweisbox>}
      {fehler ? (
        <Fehlerhinweis f={fehler} />
      ) : (
        r.an && !r.verbunden && r.fehler && <Fehlerhinweis f={r.fehler}>FLUX versucht es weiter.</Fehlerhinweis>
      )}
      {!z.adresse && SCHRITTE[art]}
      <Formular>
        <TextFeld
          label={`Adresse von ${name}`}
          wert={e.adresse}
          platzhalter="192.168.1.5"
          hinweis={`ohne Angabe mit Port ${art === "iobroker" ? "8093" : "8080"}`}
          onChange={(adresse) => setE({ ...e, adresse })}
        />
        {art === "iobroker" ? (
          <>
            <TextFeld
              label="Benutzer"
              wert={e.benutzer}
              hinweis="leer, wenn dort keine Anmeldung nötig ist"
              onChange={(benutzer) => setE({ ...e, benutzer })}
            />
            {(e.benutzer || z.passwortGesetzt) && (
              <GeheimFeld
                label="Passwort"
                wert={e.passwort}
                platzhalter={z.passwortGesetzt ? "gespeichert" : ""}
                onChange={(passwort) => setE({ ...e, passwort })}
              />
            )}
          </>
        ) : (
          <GeheimFeld
            label={mitToken ? "API-Token" : "API-Token (meist nicht nötig)"}
            wert={e.token}
            platzhalter={z.tokenGesetzt ? "gespeichert" : ""}
            onChange={(token) => setE({ ...e, token })}
          />
        )}
      </Formular>
      {andere && geaendert && (
        <p className="ui-neben">Der Zugang gilt für beide Richtungen, auf „Quellen“ und auf „Senken“.</p>
      )}
      <div className="ui-reihe ui-abstand">
        {(!r.an || geaendert) && (
          <button
            type="button"
            className="ui-btn haupt"
            disabled={busy || d.demo || !e.adresse.trim()}
            onClick={verbinde}
          >
            {busy ? "Einen Moment …" : r.an ? "Prüfen und übernehmen" : "Prüfen und verbinden"}
          </button>
        )}
        {r.an && (
          <button
            type="button"
            className="ui-btn"
            disabled={busy}
            onClick={async () => {
              const s = await rufe("", { [richtung]: false });
              melde(
                s.ok
                  ? {
                      ok: true,
                      text:
                        richtung === "lesen"
                          ? `Verbindung beendet. Quellen aus ${name} liefern jetzt keine Werte.`
                          : `${name} bekommt keine neuen Werte mehr. Die vorhandenen bleiben dort stehen.`,
                    }
                  : { ok: false, text: s.error },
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
