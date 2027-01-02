// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Nutzer & Zugriff“: Anmeldung ein oder aus, Nutzer, angemeldete Geräte, Schlüssel und MQTT-Zugang. Nur für
// Verwalter.

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Hinweisbox, Karte, Meldung, Seite, type Rueckmeldung } from "../ui/Bausteine";
import { Formular, TextFeld, WahlFeld } from "../ui/Formular";
import { sende } from "../rahmen/server";
import { MqttSchutz } from "./MqttSchutz";
import { useDirekt } from "../rahmen/useVersion";
import { NutzerKarte, VerlaufKarte, type Nutzer } from "./NutzerKarte";
import type { Stufe } from "../rahmen/rechte";
import { meldeAb } from "./ProfilPage";

type Recht = "lesen" | "regeln" | "bedienen" | "alles";

interface Uebersicht {
  aktiv: boolean;
  start?: boolean;
  ich: { id: string; name: string; stufe: Stufe } | null;
  nutzer: Nutzer[];
  sitzungen: Array<{ id: string; wer: string; geraet: string; erstellt: string; zuletzt: string; dieses: boolean }>;
  schluessel: Array<{ id: string; name: string; recht: Recht; erstellt: string; zuletzt: string | null }>;
}

const RECHT: Record<Recht, string> = {
  regeln: "Nur Regeln auslösen",
  lesen: "Nur Messwerte lesen",
  bedienen: "Lesen und schalten",
  alles: "Alles, auch Einstellungen ändern",
};

const tag = (s: string | null) =>
  s ? new Date(s).toLocaleDateString("de-DE", { day: "numeric", month: "numeric", year: "numeric" }) : "noch nie";

function PasswortFeld({
  label,
  wert,
  onChange,
  neu,
}: {
  label: string;
  wert: string;
  onChange: (v: string) => void;
  neu?: boolean;
}) {
  return (
    <label className="ui-feld">
      <span>{label}</span>
      <input
        className="ui-eingabe"
        type="password"
        autoComplete={neu ? "new-password" : "current-password"}
        value={wert}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

export function ZugriffPage() {
  const direkt = useDirekt();
  const [uebersicht, setUebersicht] = useState<Uebersicht | null>(null);
  const [fehler, setFehler] = useState(false);
  const [meldung, setMeldung] = useState<Rueckmeldung | null>(null);
  const [busy, setBusy] = useState(false);
  const [alt, setAlt] = useState("");
  const [neu, setNeu] = useState("");
  const [nochmal, setNochmal] = useState("");
  const [name, setName] = useState("");
  const [recht, setRecht] = useState<Recht>("regeln");
  const [frisch, setFrisch] = useState<{ name: string; wert: string } | null>(null);
  const lade = useCallback(() => {
    fetch("api/auth/uebersicht")
      .then((r) => {
        if (!r.ok) throw 0;
        return r.json();
      })
      .then((j) => {
        setUebersicht(j);
        setFehler(false);
      })
      .catch(() => setFehler(true));
  }, []);

  useEffect(lade, [lade]);

  const tue = async (pfad: string, body: unknown, gut: string, method = "POST") => {
    setBusy(true);
    const r: any = await sende(pfad, body, method);
    setBusy(false);
    setMeldung(r.ok ? { ok: true, text: gut } : { ok: false, text: r.error ?? "Das hat nicht geklappt." });
    lade();
    return r;
  };

  const speichern = async (ereignis: FormEvent) => {
    ereignis.preventDefault();
    const ergebnis = await tue(
      "api/auth/passwort",
      { neu },
      uebersicht?.aktiv ? "Das Passwort ist festgelegt." : "Der Zugriffsschutz ist eingeschaltet.",
    );

    if (ergebnis.ok) {
      setNeu("");
      setNochmal("");
    }
  };

  const ausschalten = async () => {
    if (
      !window.confirm(
        "Danach kann jeder im Heimnetz FLUX wieder ohne Passwort bedienen. Alle Geräte werden abgemeldet. Zugriffsschutz ausschalten?",
      )
    ) {
      return;
    }

    const ergebnis = await tue("api/auth/aus", { alt }, "Zugriffsschutz ist ausgeschaltet.");
    if (ergebnis.ok) setAlt("");
  };

  const anlegen = async (e: FormEvent) => {
    e.preventDefault();
    const r = await tue("api/auth/schluessel", { name: name.trim(), recht }, "Schlüssel angelegt.");
    if (r.ok) {
      setFrisch({ name: name.trim(), wert: r.schluessel });
      setName("");
    }
  };

  const kurz = neu.length > 0 && neu.length < 8;
  const ungleich = nochmal.length > 0 && neu !== nochmal;

  return (
    <Seite
      titel="Nutzer & Zugriff"
      info={
        <>
          <p>
            Ohne Passwort kann jedes Gerät im Heimnetz FLUX ansehen und bedienen. Mit Passwort meldet sich jedes Gerät
            einmal an und bleibt dann angemeldet. Nach 180 Tagen ohne Nutzung ist eine neue Anmeldung nötig.
          </p>
          <p>
            Dein eigenes Passwort und deine Einstellungen stehen in <a href="#/profil">deinem Profil</a>.
          </p>
          <p>
            Der Schutz ersetzt kein VPN. Mache FLUX nicht direkt über das Internet erreichbar, denn die Verbindung ist
            nicht verschlüsselt.
          </p>
          <p>Geräte, die per MQTT an FLUX senden, brauchen eigene Zugänge. Die legst du unten fest.</p>
        </>
      }
    >
      {fehler && (
        <Hinweisbox art="fehler">
          Der Stand konnte nicht geladen werden.{" "}
          <button type="button" className="ui-btn" onClick={lade}>
            Erneut versuchen
          </button>
        </Hinweisbox>
      )}
      {uebersicht && (
        <>
          {(!uebersicht.aktiv || uebersicht.start) && (
            <Karte
              titel="Passwort festlegen"
              rechts={<span className="ui-marke">{uebersicht.aktiv ? "Schutz ein" : "Schutz aus"}</span>}
            >
              {uebersicht.start && (
                <Hinweisbox>
                  Damit öffnest du FLUX auch außerhalb der Seitenleiste von Home Assistant. Bis dahin ist der direkte
                  Zugang gesperrt.
                </Hinweisbox>
              )}
              {!uebersicht.aktiv && (
                <Hinweisbox>
                  Taster, Kurzbefehle und Programme, die FLUX aufrufen, brauchen danach einen eigenen Schlüssel.
                  Adressen mit dem Token aus den Automatisierungsregeln funktionieren weiter.
                </Hinweisbox>
              )}
              <form className="zg-formular" onSubmit={speichern}>
                <input type="text" name="username" autoComplete="username" value="FLUX" readOnly hidden />
                <Formular>
                  <PasswortFeld label="Neues Passwort" wert={neu} onChange={setNeu} neu />
                  <PasswortFeld label="Passwort wiederholen" wert={nochmal} onChange={setNochmal} neu />
                </Formular>
                {(kurz || ungleich) && (
                  <p className="ui-neben ui-abstand">
                    {kurz ? "Das Passwort braucht mindestens 8 Zeichen." : "Die beiden Eingaben stimmen nicht überein."}
                  </p>
                )}
                <button
                  type="submit"
                  className="ui-btn haupt ui-abstand"
                  disabled={busy || neu.length < 8 || neu !== nochmal}
                >
                  {uebersicht.start ? "Passwort festlegen" : "Zugriffsschutz einschalten"}
                </button>
              </form>
            </Karte>
          )}
          {uebersicht.aktiv && (
            <>
              {!uebersicht.start && (
                <NutzerKarte nutzer={uebersicht.nutzer} ich={uebersicht.ich?.id} busy={busy} tue={tue} />
              )}
              <Karte titel="Angemeldete Geräte">
                {uebersicht.sitzungen.map((sitzung) => (
                  <div key={sitzung.id} className="ui-wahlzeile">
                    <div>
                      <b>{sitzung.geraet}</b>
                      <div className="ui-neben">
                        {uebersicht.nutzer.length > 1 && `${sitzung.wer}, `}
                        {sitzung.dieses ? "dieses Gerät" : `zuletzt am ${tag(sitzung.zuletzt)}`}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="ui-btn"
                      disabled={busy}
                      onClick={() =>
                        sitzung.dieses
                          ? void meldeAb()
                          : tue(`api/auth/sitzung/${sitzung.id}`, undefined, "Gerät abgemeldet.", "DELETE")
                      }
                    >
                      Abmelden
                    </button>
                  </div>
                ))}
              </Karte>
              <Karte
                titel="Schlüssel für Taster und Programme"
                info="Ein Schlüssel ersetzt die Anmeldung für alles, was kein Passwort eingeben kann. Gib jedem Gerät einen eigenen, dann lässt er sich einzeln löschen."
              >
                {frisch && (
                  <Hinweisbox>
                    <b>Schlüssel „{frisch.name}“</b>
                    <br />
                    Er wird nur jetzt angezeigt. Kopiere ihn gleich.<code className="zg-schluessel">{frisch.wert}</code>
                    <span className="ui-reihe">
                      {navigator.clipboard && (
                        <button
                          type="button"
                          className="ui-btn"
                          onClick={() =>
                            navigator.clipboard.writeText(frisch.wert).then(
                              () => setMeldung({ ok: true, text: "Schlüssel kopiert." }),
                              () => setMeldung({ ok: false, text: "Kopieren ist hier gesperrt." }),
                            )
                          }
                        >
                          Kopieren
                        </button>
                      )}
                      <button type="button" className="ui-btn" onClick={() => setFrisch(null)}>
                        Fertig
                      </button>
                    </span>
                  </Hinweisbox>
                )}
                {uebersicht.schluessel.map((zugangsschluessel) => (
                  <div key={zugangsschluessel.id} className="ui-wahlzeile">
                    <div>
                      <b>{zugangsschluessel.name}</b>
                      <div className="ui-neben">
                        {RECHT[zugangsschluessel.recht]}, zuletzt genutzt: {tag(zugangsschluessel.zuletzt)}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="ui-btn gefahr"
                      disabled={busy}
                      onClick={() =>
                        window.confirm(
                          `Schlüssel „${zugangsschluessel.name}“ löschen? Was ihn nutzt, hat danach keinen Zugriff mehr.`,
                        ) &&
                        tue(`api/auth/schluessel/${zugangsschluessel.id}`, undefined, "Schlüssel gelöscht.", "DELETE")
                      }
                    >
                      Löschen
                    </button>
                  </div>
                ))}
                {!uebersicht.schluessel.length && !frisch && <p className="ui-neben">Noch kein Schlüssel angelegt.</p>}
                <form className="zg-formular" style={{ marginTop: 14 }} onSubmit={anlegen}>
                  <Formular>
                    <TextFeld label="Name" wert={name} onChange={setName} platzhalter="z. B. Taster Flur" />
                    <WahlFeld
                      label="Darf"
                      wert={recht}
                      onChange={setRecht}
                      optionen={Object.entries(RECHT) as Array<[Recht, string]>}
                    />
                  </Formular>
                  <button type="submit" className="ui-btn ui-abstand" disabled={busy || !name.trim()}>
                    Schlüssel anlegen
                  </button>
                </form>
                <details className="qu-mehr">
                  <summary>So wird er verwendet</summary>
                  <p>
                    Am einfachsten hinten an der Adresse:
                    <code className="zg-schluessel">{direkt}/api/trigger?name=Regelname&amp;schluessel=…</code>Programme
                    schicken ihn besser im Kopf der Anfrage:
                    <code className="zg-schluessel">Authorization: Bearer …</code>
                  </p>
                </details>
              </Karte>
              <VerlaufKarte />
              {!uebersicht.start && (
                <details className="ui-karte ui-klapp">
                  <summary>Passwort vergessen oder Anmeldung ausschalten</summary>
                  <p>
                    <b>Passwort vergessen?</b> Für andere setzt du es in ihrem Profil neu. Hat der einzige Verwalter
                    seines vergessen: Auf dem Rechner, auf dem FLUX läuft, im Ordner <code>server</code>:
                    <code className="zg-schluessel">npm run passwort-zuruecksetzen</code>Danach meldet sich der erste
                    Verwalter mit <b>flux</b> an und legt gleich ein neues Passwort fest. Alles andere bleibt erhalten.
                  </p>
                  <p>
                    <b>Anmeldung ausschalten.</b> Danach kann jeder im Heimnetz FLUX sehen und bedienen. Nutzer und ihre
                    Einstellungen bleiben gespeichert, gelten aber nicht mehr.
                  </p>
                  <form
                    className="zg-formular"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void ausschalten();
                    }}
                  >
                    <Formular>
                      <PasswortFeld label="Dein Passwort" wert={alt} onChange={setAlt} />
                    </Formular>
                    <button type="submit" className="ui-btn gefahr ui-abstand" disabled={busy || !alt}>
                      Anmeldung ausschalten
                    </button>
                  </form>
                </details>
              )}
            </>
          )}
          <MqttSchutz melde={setMeldung} passwort={uebersicht.aktiv} />
        </>
      )}
      <Meldung meldung={meldung} onZu={() => setMeldung(null)} />
    </Seite>
  );
}
