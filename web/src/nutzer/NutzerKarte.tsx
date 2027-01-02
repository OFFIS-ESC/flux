// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Nutzer auflisten und anlegen, Teil der Seite „Nutzer & Zugriff“. Geändert wird ein Nutzer in seinem Profil
// (ProfilPage.tsx).

import { useState, type FormEvent } from "react";
import { EXTRAS, STUFEN, type Extra, type Stufe } from "../rahmen/rechte";
import { Hinweisbox, Karte } from "../ui/Bausteine";
import { oeffneProfil } from "./ProfilPage";
import { Formular, Haken, TextFeld, WahlFeld } from "../ui/Formular";

export interface Nutzer {
  id: string;
  name: string;
  stufe: Stufe;
  extras: Extra[];
  geraete?: number;
  zuletzt?: string | null;
  kacheln?: boolean;
  wechsel?: boolean;
}

type Tue = (pfad: string, body: unknown, gut: string, method?: string) => Promise<any>;
type Entwurf = { name: string; stufe: Stufe; extras: Extra[]; passwort: string; wechsel: boolean; kachelnWie?: string };

// Wann und auf wie vielen Geräten jemand angemeldet ist.
function unterwegs(n: Nutzer): string {
  if (!n.geraete) return "auf keinem Gerät angemeldet";
  const geraete = `${n.geraete} ${n.geraete === 1 ? "Gerät" : "Geräte"}`;
  if (!n.zuletzt) return geraete;
  const t = new Date(n.zuletzt);
  const heute = t.toDateString() === new Date().toDateString();
  const datum = t.toLocaleDateString("de-DE", { day: "numeric", month: "numeric", year: "numeric" });
  return `${geraete}, zuletzt ${heute ? "heute" : `am ${datum}`}`;
}

const wahl = (Object.keys(STUFEN) as Stufe[]).map((s): [string, string] => [s, STUFEN[s][0]]);

// Eingaben für Name, Stufe, zusätzliche Freigaben und Passwort.
export function RechteFelder({
  entwurf,
  setze,
  neu,
  ohnePasswort,
  andere = [],
}: {
  entwurf: Entwurf;
  setze: (p: Partial<Entwurf>) => void;
  neu?: boolean;
  ohnePasswort?: boolean;
  andere?: Nutzer[];
}) {
  return (
    <>
      <Formular>
        <TextFeld label="Name" wert={entwurf.name} platzhalter="z. B. Anna" onChange={(name) => setze({ name })} />
        <WahlFeld
          label="Darf"
          wert={entwurf.stufe}
          optionen={wahl}
          hinweis={STUFEN[entwurf.stufe][1]}
          onChange={(v) => setze({ stufe: v as Stufe })}
        />
        {!ohnePasswort && (
          <label className="ui-feld">
            <span>{neu ? "Passwort" : "Neues Passwort"}</span>
            <input
              className="ui-eingabe"
              type="password"
              autoComplete="new-password"
              placeholder={neu ? "mindestens 8 Zeichen" : "leer lassen, um es zu behalten"}
              value={entwurf.passwort}
              onChange={(x) => setze({ passwort: x.target.value })}
            />
          </label>
        )}
        {neu && andere.length > 1 && (
          <WahlFeld
            label="Kacheln am Anfang"
            wert={entwurf.kachelnWie ?? ""}
            optionen={[
              ["", "Vorlage für alle"],
              ...andere.filter((n) => n.kacheln).map((n): [string, string] => [n.id, `wie ${n.name}`]),
            ]}
            hinweis="Lassen sich danach selbst anpassen."
            onChange={(kachelnWie) => setze({ kachelnWie })}
          />
        )}
      </Formular>
      {entwurf.stufe !== "verwalten" && (
        <div className="ui-abstand">
          <div className="ui-neben">Zusätzlich erlauben</div>
          {(Object.keys(EXTRAS) as Extra[]).map((extra) => (
            <div key={extra}>
              <Haken
                aktiv={entwurf.extras.includes(extra)}
                label={`${EXTRAS[extra][0]}, ${EXTRAS[extra][1]}`}
                onChange={(an) =>
                  setze({ extras: an ? [...entwurf.extras, extra] : entwurf.extras.filter((y) => y !== extra) })
                }
              />
            </div>
          ))}
        </div>
      )}
    </>
  );
}

// Liste aller Nutzer. „Profil“ führt zu Rechten, Nachrichten, Kacheln und Passwort.
export function NutzerKarte({
  nutzer,
  ich,
  busy,
  tue,
}: {
  nutzer: Nutzer[];
  ich: string | undefined;
  busy: boolean;
  tue: Tue;
}) {
  const LEER: Entwurf = { name: "", stufe: "bedienen", extras: [], passwort: "", wechsel: true };
  const [neu, setNeu] = useState<Entwurf | null>(null);
  const anlegen = async (x: FormEvent) => {
    x.preventDefault();
    if (neu && (await tue("api/auth/nutzer", neu, `„${neu.name.trim()}“ kann sich jetzt anmelden.`)).ok) setNeu(null);
  };

  return (
    <Karte
      titel="Nutzer"
      info={
        <>
          <p>
            Jeder meldet sich mit eigenem Namen und Passwort an. So lässt sich einzeln festlegen, was jemand darf, und
            im Verlauf steht, wer etwas geschaltet hat.
          </p>
          <p>
            Im Profil stehen Rechte, Nachrichten, Kacheln und Passwort. Jeder stellt dort auch selbst ein, worüber er
            informiert werden möchte.
          </p>
          {(Object.keys(STUFEN) as Stufe[]).map((s) => (
            <p key={s}>
              <b>{STUFEN[s][0]}:</b> {STUFEN[s][1]}.
            </p>
          ))}
        </>
      }
    >
      {nutzer.map((nutzer) => (
        <div key={nutzer.id} className="ui-wahlzeile">
          <div>
            <b>{nutzer.name}</b>
            {nutzer.id === ich && " (du)"}
            <div className="ui-neben">
              {[
                STUFEN[nutzer.stufe][0],
                ...(nutzer.stufe === "verwalten" ? [] : nutzer.extras.map((x) => EXTRAS[x][0])),
              ].join(", ")}
            </div>
            <div className="ui-neben">{nutzer.wechsel ? "hat noch kein eigenes Passwort" : unterwegs(nutzer)}</div>
          </div>
          <button type="button" className="ui-btn" onClick={() => oeffneProfil(nutzer.id === ich ? "" : nutzer.id)}>
            Profil
          </button>
        </div>
      ))}
      {neu ? (
        <form className="zg-formular ui-abstand" onSubmit={anlegen}>
          <RechteFelder neu andere={nutzer} entwurf={neu} setze={(p) => setNeu({ ...neu, ...p })} />
          <div className="ui-abstand">
            <Haken
              aktiv={neu.wechsel}
              label="Muss beim ersten Anmelden ein eigenes Passwort festlegen"
              onChange={(wechsel) => setNeu({ ...neu, wechsel })}
            />
          </div>
          <Hinweisbox>
            {nutzer.length === 1 ? (
              <>
                Danach fragt FLUX beim Anmelden auch nach dem Namen. Du heißt zurzeit „{nutzer[0].name}“, das kannst du
                in deinem Profil ändern. Geräte, die schon angemeldet sind, bleiben es.
              </>
            ) : (
              <>
                Zum Anmelden öffnet die Person FLUX auf ihrem eigenen Gerät. Ist dort schon jemand angemeldet, hilft
                „Abmelden“ unten im Menü.
              </>
            )}
          </Hinweisbox>
          <div className="ui-reihe ui-abstand">
            <button
              type="submit"
              className="ui-btn haupt"
              disabled={busy || !neu.name.trim() || neu.passwort.length < 8}
            >
              Nutzer anlegen
            </button>
            <button type="button" className="ui-btn" onClick={() => setNeu(null)}>
              Abbrechen
            </button>
          </div>
        </form>
      ) : (
        <button type="button" className="ui-btn ui-abstand" onClick={() => setNeu(LEER)}>
          Neuer Nutzer
        </button>
      )}
    </Karte>
  );
}

// Anmeldungen und Änderungen am Zugriffsschutz.
export function VerlaufKarte() {
  const [eintraege, setEintraege] = useState<Array<{ ts: string; text: string }> | null>(null);
  const lade = () => {
    fetch("api/auth/verlauf")
      .then((r) => r.json())
      .then((j) => setEintraege(j.eintraege ?? []))
      .catch(() => setEintraege([]));
  };

  return (
    <details
      className="ui-karte ui-klapp"
      onToggle={(e) => {
        if (e.currentTarget.open) lade();
      }}
    >
      <summary>Wer hat was geschaltet?</summary>
      <p className="ui-neben">
        Die letzten 100 Schaltvorgänge in FLUX. Was Regeln von selbst schalten, steht unter Automatisierungsregeln.
      </p>
      {eintraege == null ? (
        <div className="ui-leer">Wird geladen …</div>
      ) : !eintraege.length ? (
        <div className="ui-leer">Bisher wurde nichts geschaltet.</div>
      ) : (
        eintraege.map((eintrag, i) => (
          <div key={i} className="ui-wahlzeile">
            <span>{eintrag.text}</span>
            <span className="ui-neben">
              {new Date(eintrag.ts).toLocaleString("de-DE", {
                day: "numeric",
                month: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          </div>
        ))
      )}
    </details>
  );
}
