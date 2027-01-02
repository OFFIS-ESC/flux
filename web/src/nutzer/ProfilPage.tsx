// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Mein Profil“: alles, was zu einer Person gehört. Nachrichten, Kacheln, Darstellung, Passwort und angemeldete
// Geräte. Verwalter bearbeiten hier auch die Profile der anderen, samt Rechten.

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  DesignWahl,
  GroessenWahl,
  Hinweisbox,
  Karte,
  Meldung,
  Schalter,
  Seite,
  type Rueckmeldung,
} from "../ui/Bausteine";
import { SpeicherLeiste, darfVerlassen } from "../ui/entwurf";
import { Formular, GeheimFeld, Haken, TextFeld, WahlFeld } from "../ui/Formular";
import { MeldungsWahl, type WahlKanal } from "./MeldungsWahl";
import { RechteFelder, type Nutzer } from "./NutzerKarte";
import { EXTRAS, STUFEN, darf, useIch, type Stufe } from "../rahmen/rechte";
import { setzeKachelFuer } from "../ui/SortableGrid";
import { sende } from "../rahmen/server";

interface Sitzung {
  id: string;
  nutzer?: string;
  wer: string;
  geraet: string;
  zuletzt: string;
  dieses: boolean;
}

interface Uebersicht {
  aktiv: boolean;
  start?: boolean;
  ich: { id: string; name: string; stufe: Stufe } | null;
  nutzer: Nutzer[];
  sitzungen: Sitzung[];
}

interface Empfang {
  an: boolean;
  topic: string;
  priority: number;
  server?: string;
}

interface Nachrichten {
  empfang: Empfang;
  server: string;
  vorschlag: string;
  kanaele: WahlKanal[];
}

type Tue = (pfad: string, body: unknown, gut: string, method?: string) => Promise<any>;

const PRIO: Array<[number, string]> = [
  [1, "sehr niedrig, ohne Ton"],
  [2, "niedrig, ohne Ton"],
  [3, "normal"],
  [4, "hoch"],
  [5, "dringend"],
];

const tag = (s: string) =>
  new Date(s).toLocaleDateString("de-DE", { day: "numeric", month: "numeric", year: "numeric" });

let fuer = "";

// Das Profil eines anderen Nutzers öffnen, nur für Verwalter. Mit "" das eigene.
export function oeffneProfil(id: string): void {
  fuer = id;
  window.location.hash = "#/profil";
  window.dispatchEvent(new Event("fluxprofil"));
}

// Dieses Gerät abmelden. Danach erscheint die Anmeldung.
export async function meldeAb(): Promise<void> {
  if (!darfVerlassen()) return;
  fuer = "";
  await sende("api/auth/abmelden", {});
  window.dispatchEvent(new CustomEvent("fluxabgemeldet", { detail: "selbst" }));
}

window.addEventListener("fluxabgemeldet", () => {
  fuer = "";
});

// Empfang auf dem Handy und die Auswahl der Meldungen.
function NachrichtenKarte({ wer, name, melde }: { wer: string; name: string; melde: (m: Rueckmeldung) => void }) {
  const [nachrichten, setNachrichten] = useState<Nachrichten | null>(null);
  const [entwurf, setEntwurf] = useState<Nachrichten | null>(null);
  const [fehler, setFehler] = useState(false);
  const [busy, setBusy] = useState(false);
  const voll = darf("verwalten", undefined, useIch());
  const lade = useCallback(() => {
    setFehler(false);
    fetch(`api/profil/nachrichten${wer ? `?fuer=${encodeURIComponent(wer)}` : ""}`)
      .then((r) => {
        if (!r.ok) throw 0;
        return r.json();
      })
      .then(setNachrichten)
      .catch(() => setFehler(true));
  }, [wer]);

  useEffect(() => {
    setNachrichten(null);
    setEntwurf(null);
    lade();
  }, [lade]);

  if (!nachrichten) {
    return (
      <Karte titel="Nachrichten aufs Handy">
        {fehler ? (
          <Hinweisbox art="fehler">
            Die Einstellungen konnten nicht geladen werden.{" "}
            <button type="button" className="ui-btn" onClick={lade}>
              Erneut versuchen
            </button>
          </Hinweisbox>
        ) : (
          <div className="ui-leer">Wird geladen …</div>
        )}
      </Karte>
    );
  }

  const angezeigt = entwurf ?? nachrichten;
  const emp = (p: Partial<Empfang>) => setEntwurf({ ...angezeigt, empfang: { ...angezeigt.empfang, ...p } });
  const server = (
    angezeigt.empfang.server || (angezeigt.empfang.server === "" ? "https://ntfy.sh" : nachrichten.server)
  ).replace(/\/+$/, "");
  const adresse = `${server}/${angezeigt.empfang.topic.trim()}`;
  const speichern = async () => {
    setBusy(true);
    const ergebnis = await sende("api/profil/nachrichten", {
      ...(wer ? { fuer: wer } : {}),
      empfang: angezeigt.empfang,
      kanaele: angezeigt.kanaele.filter((k) => k.an).map((k) => k.id),
      ausnahmen: Object.fromEntries(angezeigt.kanaele.flatMap((k) => k.meldungen.map((m) => [m.id, m.an]))),
    });

    setBusy(false);
    if (ergebnis.ok) {
      setNachrichten(angezeigt);
      setEntwurf(null);
      lade();
    }

    melde(
      ergebnis.ok ? { ok: true, text: "Gespeichert." } : { ok: false, text: `Nicht gespeichert: ${ergebnis.error}` },
    );
  };

  const teste = async () => {
    setBusy(true);
    const r = await sende("api/profil/nachrichten/test", wer ? { fuer: wer } : {});
    setBusy(false);
    melde(
      r.ok ? { ok: true, text: "Testnachricht gesendet." } : { ok: false, text: `Test fehlgeschlagen: ${r.error}` },
    );
  };

  const gewaehlt = angezeigt.kanaele.some((k) => k.meldungen.some((m) => m.an));
  return (
    <>
      <Karte
        titel="Nachrichten aufs Handy"
        rechts={<Schalter aktiv={angezeigt.empfang.an} label="Nachrichten empfangen" onChange={(an) => emp({ an })} />}
        info={
          <>
            <p>
              FLUX sendet Nachrichten über den kostenlosen Dienst ntfy. Dein Handy bekommt sie über die App „ntfy“, die
              es für Android und iPhone gibt.
            </p>
            <p>
              Ein Topic ist die Adresse deiner Nachrichten. Wer es kennt, kann mitlesen. Nimm deshalb den Vorschlag oder
              etwas, das niemand errät. Auf mehreren Geräten abonnierst du einfach dasselbe Topic.
            </p>
          </>
        }
      >
        {!angezeigt.empfang.topic ? (
          <>
            <p>
              {wer ? `${name} bekommt noch keine Nachrichten.` : "Du bekommst noch keine Nachrichten."} Mit einem
              eigenen Topic geht es los.
            </p>
            <button
              type="button"
              className="ui-btn haupt"
              onClick={() => emp({ topic: nachrichten.vorschlag, an: true })}
            >
              Einrichten
            </button>
          </>
        ) : (
          <>
            <ol className="ha-schritte">
              <li>Installiere auf dem Handy die App „ntfy“.</li>
              <li>
                Tippe dort auf „+“ und trage das Topic ein
                {server !== "https://ntfy.sh" && (
                  <>
                    , dazu den Server <code>{server}</code>
                  </>
                )}
                .
              </li>
              <li>Speichere hier und schicke dir eine Testnachricht.</li>
            </ol>
            <Formular>
              <GeheimFeld
                label="Topic"
                wert={angezeigt.empfang.topic}
                hinweis="Wer es kennt, kann mitlesen."
                onChange={(topic) => emp({ topic })}
              />
              <WahlFeld
                label="Priorität"
                wert={angezeigt.empfang.priority}
                optionen={PRIO}
                hinweis="Dringende Meldungen können sie überschreiben."
                onChange={(priority) => emp({ priority })}
              />
              {voll && (
                <TextFeld
                  label="Server"
                  wert={angezeigt.empfang.server ?? ""}
                  platzhalter="https://ntfy.sh"
                  hinweis="leer lassen, außer du betreibst einen eigenen"
                  onChange={(x) => emp({ server: x })}
                />
              )}
            </Formular>
            <div className="ui-reihe ui-abstand">
              <button type="button" className="ui-btn" disabled={busy || !!entwurf} onClick={teste}>
                Testnachricht senden
              </button>
              {navigator.clipboard && (
                <button
                  type="button"
                  className="ui-btn"
                  onClick={() =>
                    navigator.clipboard.writeText(adresse).then(
                      () => melde({ ok: true, text: "Adresse kopiert." }),
                      () => melde({ ok: false, text: "Kopieren ist hier gesperrt." }),
                    )
                  }
                >
                  Adresse kopieren
                </button>
              )}
              {entwurf && <span className="ui-neben">erst speichern, dann testen</span>}
            </div>
          </>
        )}
      </Karte>
      <Karte
        titel={wer ? `Worüber ${name} informiert wird` : "Worüber ich informiert werden möchte"}
        info={
          <>
            <p>
              Schalte ganze Kanäle ein oder klappe sie auf und wähle einzelne Meldungen. Kommt in einen eingeschalteten
              Kanal später eine Meldung dazu, etwa durch eine neue Regel, erhältst du sie ebenfalls.
            </p>
            <p>Meldungen zu Türschloss und Alarmanlage stehen nur hier, wenn du dafür freigegeben bist.</p>
          </>
        }
      >
        {!angezeigt.empfang.topic && gewaehlt && (
          <Hinweisbox>Ohne eingerichteten Empfang kommt noch nichts an.</Hinweisbox>
        )}
        <MeldungsWahl kanaele={angezeigt.kanaele} onChange={(kanaele) => setEntwurf({ ...angezeigt, kanaele })} />
      </Karte>
      <SpeicherLeiste offen={!!entwurf} busy={busy} onSpeichern={speichern} onVerwerfen={() => setEntwurf(null)} />
    </>
  );
}

function Pass({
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

// Eigenes Passwort ändern. Dafür ist das bisherige nötig.
function PasswortKarte({ name, busy, tue }: { name: string; busy: boolean; tue: Tue }) {
  const [alt, setAlt] = useState("");
  const [neu, setNeu] = useState("");
  const [nochmal, setNochmal] = useState("");
  const kurz = neu.length > 0 && neu.length < 8;
  const ungleich = nochmal.length > 0 && neu !== nochmal;
  const speichern = async (e: FormEvent) => {
    e.preventDefault();
    if ((await tue("api/auth/passwort", { alt, neu }, "Passwort geändert. Deine anderen Geräte sind abgemeldet.")).ok) {
      setAlt("");
      setNeu("");
      setNochmal("");
    }
  };

  return (
    <details className="ui-karte ui-klapp">
      <summary>Passwort ändern</summary>
      <form className="zg-formular" onSubmit={speichern}>
        <input type="text" name="username" autoComplete="username" value={name} readOnly hidden />
        <Formular>
          <Pass label="Bisheriges Passwort" wert={alt} onChange={setAlt} />
          <Pass label="Neues Passwort" wert={neu} onChange={setNeu} neu />
          <Pass label="Passwort wiederholen" wert={nochmal} onChange={setNochmal} neu />
        </Formular>
        {(kurz || ungleich) && (
          <p className="ui-neben ui-abstand">
            {kurz ? "Das Passwort braucht mindestens 8 Zeichen." : "Die beiden Eingaben stimmen nicht überein."}
          </p>
        )}
        <button
          type="submit"
          className="ui-btn haupt ui-abstand"
          disabled={busy || !alt || neu.length < 8 || neu !== nochmal}
        >
          Passwort ändern
        </button>
      </form>
    </details>
  );
}

// Name, Rechte und Passwort eines anderen Nutzers. Auch der Verwalter selbst ändert hier seinen Namen.
function RechteKarte({
  nutzer,
  selbst,
  busy,
  tue,
  onWeg,
}: {
  nutzer: Nutzer;
  selbst: boolean;
  busy: boolean;
  tue: Tue;
  onWeg: () => void;
}) {
  const start = { name: nutzer.name, stufe: nutzer.stufe, extras: nutzer.extras, passwort: "", wechsel: true };
  const [eingabe, setEingabe] = useState(start);
  const kurz = eingabe.passwort.length > 0 && eingabe.passwort.length < 8;
  const anders = JSON.stringify(eingabe) !== JSON.stringify(start);
  const speichern = async (x: FormEvent) => {
    x.preventDefault();
    if ((await tue(`api/auth/nutzer/${nutzer.id}`, eingabe, "Gespeichert.")).ok)
      setEingabe({ ...eingabe, passwort: "", wechsel: true });
  };

  return (
    <Karte titel={selbst ? "Name und Rechte" : "Name, Rechte und Passwort"}>
      <form className="zg-formular" onSubmit={speichern}>
        <RechteFelder entwurf={eingabe} setze={(p) => setEingabe({ ...eingabe, ...p })} ohnePasswort={selbst} />
        {!selbst && eingabe.passwort && (
          <div className="ui-abstand">
            <Haken
              aktiv={eingabe.wechsel}
              label="Muss beim nächsten Anmelden ein eigenes Passwort festlegen"
              onChange={(wechsel) => setEingabe({ ...eingabe, wechsel })}
            />
          </div>
        )}
        {kurz && <p className="ui-neben">Das Passwort braucht mindestens 8 Zeichen.</p>}
        <div className="ui-reihe ui-abstand">
          <button type="submit" className="ui-btn haupt" disabled={busy || !anders || !eingabe.name.trim() || kurz}>
            Speichern
          </button>
          {!selbst && (
            <button
              type="button"
              className="ui-btn gefahr"
              disabled={busy}
              onClick={async () => {
                if (
                  window.confirm(
                    `„${nutzer.name}“ löschen? Alle angemeldeten Geräte verlieren den Zugriff, Kacheln und Nachrichten gehen verloren.`,
                  ) &&
                  (await tue(`api/auth/nutzer/${nutzer.id}`, undefined, `„${nutzer.name}“ gelöscht.`, "DELETE")).ok
                ) {
                  onWeg();
                }
              }}
            >
              Nutzer löschen
            </button>
          )}
        </div>
      </form>
    </Karte>
  );
}

export function ProfilPage({ navigate }: { navigate: (r: string) => void }) {
  const ich = useIch();
  const voll = darf("verwalten", undefined, ich);
  const [wer, setWer] = useState(fuer);
  const [uebersicht, setUebersicht] = useState<Uebersicht | null>(null);
  const [fehler, setFehler] = useState(false);
  const [meldung, setMeldung] = useState<Rueckmeldung | null>(null);
  const [busy, setBusy] = useState(false);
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

  const schliesseMeldung = useCallback(() => setMeldung(null), []);
  useEffect(lade, [lade]);
  useEffect(() => {
    const h = () => setWer(fuer);
    window.addEventListener("fluxprofil", h);
    return () => window.removeEventListener("fluxprofil", h);
  }, []);

  const waehle = (id: string) => {
    if (!darfVerlassen()) return;
    fuer = id === uebersicht?.ich?.id ? "" : id;
    setWer(fuer);
    window.scrollTo(0, 0);
  };

  const tue: Tue = async (pfad, body, gut, method = "POST") => {
    setBusy(true);
    const r: any = await sende(pfad, body, method);
    setBusy(false);
    setMeldung(r.ok ? { ok: true, text: gut } : { ok: false, text: r.error ?? "Das hat nicht geklappt." });
    lade();
    return r;
  };

  const titel = "Mein Profil";
  if (!uebersicht) {
    return (
      <Seite titel={titel}>
        {fehler ? (
          <Hinweisbox art="fehler">
            Das Profil konnte nicht geladen werden.{" "}
            <button type="button" className="ui-btn" onClick={lade}>
              Erneut versuchen
            </button>
          </Hinweisbox>
        ) : (
          <Karte>
            <div className="ui-leer">Wird geladen …</div>
          </Karte>
        )}
      </Seite>
    );
  }

  const darstellung = (
    <Karte titel="Darstellung auf diesem Gerät">
      <div className="pr-wahl">
        <DesignWahl />
        <GroessenWahl />
      </div>
    </Karte>
  );

  if (!uebersicht.aktiv || uebersicht.start || !uebersicht.ich) {
    return (
      <Seite titel={titel}>
        <Karte titel="FLUX läuft ohne Anmeldung">
          <p>
            Jedes Gerät im Heimnetz kann gerade alles sehen und ändern. Erst mit einem Passwort gibt es Nutzer mit
            eigenem Profil, eigenen Kacheln und eigenen Nachrichten.
          </p>
          <button type="button" className="ui-btn haupt" onClick={() => navigate("zugriff")}>
            Anmeldung einrichten
          </button>
        </Karte>
        {darstellung}
      </Seite>
    );
  }

  const nutzer = uebersicht.nutzer.find((x) => x.id === (wer || uebersicht.ich!.id));
  const fremd = !!wer && !!nutzer;
  const name = nutzer?.name ?? uebersicht.ich.name;
  const stufe = nutzer?.stufe ?? uebersicht.ich.stufe;
  const extras = nutzer?.extras ?? ich.extras;
  const geraete = uebersicht.sitzungen.filter((s) => s.wer === name || !uebersicht.nutzer.length);
  const eigene = nutzer?.kacheln;
  return (
    <Seite
      titel={fremd ? `Profil von ${name}` : titel}
      info={
        <p>
          Hier steht alles, was zu einer Person gehört: Nachrichten, Kacheln, Darstellung, Passwort und angemeldete
          Geräte.{voll && " Als Verwalter kannst du auch die Profile der anderen bearbeiten."}
        </p>
      }
    >
      <Karte>
        <div className="pr-kopf">
          <span className="pr-bild" aria-hidden="true">
            {name.trim().charAt(0).toUpperCase()}
          </span>
          <div className="pr-name">
            <b>{name}</b>
            <div className="ui-neben">
              {[STUFEN[stufe][0], ...(stufe === "verwalten" ? [] : extras.map((x) => EXTRAS[x][0]))].join(", ")}
            </div>
          </div>
          {fremd ? (
            <button type="button" className="ui-btn" onClick={() => waehle("")}>
              Zu meinem Profil
            </button>
          ) : (
            ich.name &&
            !ich.name.endsWith("(Home Assistant)") &&
            uebersicht.sitzungen.some((s) => s.dieses) && (
              <button type="button" className="ui-btn" onClick={() => void meldeAb()}>
                Abmelden
              </button>
            )
          )}
        </div>
        {voll && uebersicht.nutzer.length > 1 && (
          <div className="ui-abstand">
            <Formular>
              <WahlFeld
                label="Profil bearbeiten"
                wert={wer || uebersicht.ich.id}
                optionen={uebersicht.nutzer.map((x): [string, string] => [
                  x.id,
                  x.id === uebersicht.ich!.id ? `${x.name} (ich)` : x.name,
                ])}
                onChange={waehle}
              />
            </Formular>
          </div>
        )}
      </Karte>
      <NachrichtenKarte key={wer} wer={fremd ? wer : ""} name={name} melde={setMeldung} />
      <Karte titel="Kacheln auf der Übersicht">
        <p className="ui-neben">
          {eigene === false || (!nutzer && !uebersicht.nutzer.length)
            ? fremd
              ? `${name} sieht die Vorlage für alle.`
              : "Auf der Übersicht stellst du dir eigene Kacheln zusammen, zum Beispiel Regeln, Geräte und Links."
            : fremd
              ? `${name} hat eigene Kacheln.`
              : "Was du änderst, sehen andere nicht."}
        </p>
        <button
          type="button"
          className="ui-btn ui-abstand"
          onClick={() => {
            setzeKachelFuer(fremd ? wer : "");
            navigate("");
          }}
        >
          {fremd ? `Kacheln von ${name} öffnen` : "Zur Übersicht"}
        </button>
      </Karte>
      {!fremd && darstellung}
      {nutzer && voll && (
        <RechteKarte
          key={nutzer.id + nutzer.name + nutzer.stufe + nutzer.extras.join()}
          nutzer={nutzer}
          selbst={!fremd}
          busy={busy}
          tue={tue}
          onWeg={() => waehle("")}
        />
      )}
      <Karte titel="Angemeldete Geräte">
        {geraete.length ? (
          geraete.map((sitzung) => (
            <div key={sitzung.id} className="ui-wahlzeile">
              <div>
                <b>{sitzung.geraet}</b>
                <div className="ui-neben">{sitzung.dieses ? "dieses Gerät" : `zuletzt am ${tag(sitzung.zuletzt)}`}</div>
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
          ))
        ) : (
          <div className="ui-leer">Zurzeit ist kein Gerät angemeldet.</div>
        )}
      </Karte>
      {!fremd && <PasswortKarte name={name} busy={busy} tue={tue} />}
      <Meldung meldung={meldung} onZu={schliesseMeldung} />
    </Seite>
  );
}
