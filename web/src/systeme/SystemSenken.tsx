// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Karte „Andere Systeme“ auf der Seite „Senken“: Werte von FLUX an Home Assistant, ioBroker und
// openHAB senden und festlegen, was sich von dort bedienen lässt.

import { useCallback, useEffect, useState } from "react";
import { Hinweisbox, Karte, Klappzeile } from "../ui/Bausteine";
import { alsFehler, Fehlerhinweis, type Erklaerung } from "../ui/Fehlerhinweis";
import { Formular, GeheimFeld, TextFeld } from "../ui/Formular";
import { sende } from "../rahmen/server";
import { SYSTEMNAME } from "../../../server/src/gemeinsam/systeme/ausdruck";
import {
  Bedienung,
  Block,
  farbe,
  GesendeteGeraete,
  useAufgerufen,
  useRest,
  useSysteme,
  type Funktion,
  type GeraetZeile,
  type Letzter,
  type Melde,
  type RestSystem,
} from "./gemeinsam";
import { RestZugang } from "./RestZugang";

interface Stand {
  konfig: {
    an: boolean;
    adresse: string;
    benutzer: string;
    praefix: string;
    ohne: string[];
    bedienung: string[];
    passwortGesetzt: boolean;
  };
  app: boolean;
  demo: boolean;
  verbunden: boolean;
  fehler: Erklaerung | null;
  geraete: GeraetZeile[];
  bedienung: Funktion[];
  letzter: Letzter;
}

const ohneDas = (l: string[], id: string, an: boolean) => (an ? l.filter((x) => x !== id) : [...l, id]);
const mitDem = (l: string[], id: string, an: boolean) => (an ? [...l, id] : l.filter((x) => x !== id));

// Home Assistant bekommt seine Werte über MQTT, damit die Geräte dort von selbst erscheinen.
function HomeAssistant({ melde }: { melde: Melde }) {
  const PFAD = "api/homeassistant";
  const [stand, setStand] = useState<Stand | null>(null);
  const [eingabe, setEingabe] = useState<{
    adresse: string;
    benutzer: string;
    praefix: string;
    passwort: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<Erklaerung | null>(null);
  const nimm = useCallback((j: any, neu = false) => {
    if (!j?.konfig) return;
    setStand(j);
    setEingabe((x) =>
      x && !neu
        ? x
        : { adresse: j.konfig.adresse, benutzer: j.konfig.benutzer, praefix: j.konfig.praefix, passwort: "" },
    );
  }, []);

  useEffect(() => {
    const lade = () =>
      fetch(PFAD)
        .then((r) => r.json())
        .then((j) => nimm(j))
        .catch(() => {
          /* die Seite zeigt den Ausfall schon an */
        });

    void lade();
    const wecker = setInterval(lade, 5000);
    return () => clearInterval(wecker);
  }, [nimm]);

  if (!stand || !eingabe) return <div className="ui-leer">Wird geladen …</div>;
  const tue = async (body: object, gut: string) => {
    setBusy(true);
    const ergebnis = await sende(PFAD, body);
    setBusy(false);
    if (ergebnis.ok) {
      nimm(ergebnis, true);
      melde({ ok: true, text: gut });
    } else {
      setFehler(alsFehler(ergebnis));
    }
  };

  const verbinde = async () => {
    setFehler(null);
    setBusy(true);
    const ergebnis = await sende(`${PFAD}/pruefen`, eingabe);
    setBusy(false);
    if (!ergebnis.ok) return setFehler(alsFehler(ergebnis));
    await tue(
      { ...eingabe, an: true },
      "Verbunden. In Home Assistant erscheint jetzt unter Einstellungen, Geräte das Gerät „FLUX“.",
    );
  };

  const entfernen = async () => {
    if (
      !window.confirm(
        "Alle Geräte von FLUX aus Home Assistant entfernen? Dashboards und Automatisierungen damit funktionieren dann nicht mehr. FLUX beendet die Verbindung.",
      )
    ) {
      return;
    }

    setBusy(true);
    const ergebnis = await sende(`${PFAD}/entfernen`, {});
    setBusy(false);
    if (ergebnis.ok) nimm(ergebnis, true);
    melde(ergebnis.ok ? { ok: true, text: "Aus Home Assistant entfernt." } : { ok: false, text: ergebnis.error });
  };

  const konfig = stand.konfig;
  const geaendert =
    eingabe.adresse !== konfig.adresse ||
    eingabe.benutzer !== konfig.benutzer ||
    eingabe.praefix !== konfig.praefix ||
    !!eingabe.passwort;
  const zugang = (
    <Formular>
      <TextFeld
        label="MQTT-Broker"
        wert={eingabe.adresse}
        platzhalter="192.168.1.5"
        hinweis="Adresse, meist die von Home Assistant"
        onChange={(adresse) => setEingabe({ ...eingabe, adresse })}
      />
      <TextFeld
        label="Benutzer"
        wert={eingabe.benutzer}
        platzhalter="flux"
        onChange={(benutzer) => setEingabe({ ...eingabe, benutzer })}
      />
      <GeheimFeld
        label="Passwort"
        breit
        wert={eingabe.passwort}
        platzhalter={konfig.passwortGesetzt ? "gespeichert" : ""}
        onChange={(passwort) => setEingabe({ ...eingabe, passwort })}
      />
    </Formular>
  );

  return (
    <>
      {stand.demo && (
        <Hinweisbox>
          In der Demo gibt es keine Verbindung nach außen. Hier siehst du nur, welche Geräte FLUX senden würde.
        </Hinweisbox>
      )}
      {fehler ? (
        <Fehlerhinweis erklaerung={fehler} />
      ) : (
        konfig.an &&
        !stand.verbunden &&
        stand.fehler && <Fehlerhinweis erklaerung={stand.fehler}>FLUX versucht es weiter.</Fehlerhinweis>
      )}
      {!stand.app && !konfig.adresse && (
        <ol className="ha-schritte">
          <li>Installiere in Home Assistant die App „Mosquitto broker“ und starte sie.</li>
          <li>
            Lege dort unter <i>Einstellungen, Personen, Benutzer</i> einen Benutzer für FLUX an, zum Beispiel „flux“.
          </li>
          <li>
            Füge unter <i>Einstellungen, Geräte &amp; Dienste</i> die Integration „MQTT“ hinzu, falls Home Assistant sie
            nicht schon anbietet.
          </li>
          <li>Trage hier die Adresse von Home Assistant und den Benutzer ein.</li>
        </ol>
      )}
      {stand.app ? (
        <>
          {!konfig.an && (
            <p>
              FLUX verwendet den „Mosquitto broker“ von Home Assistant und meldet sich dort selbst an. Installiere und
              starte ihn vorher unter <i>Einstellungen, Apps</i>.
            </p>
          )}
          <details className="qu-mehr">
            <summary>Anderen MQTT-Broker verwenden</summary>
            {zugang}
          </details>
        </>
      ) : (
        zugang
      )}
      <div className="ui-reihe ui-abstand">
        {(!konfig.an || geaendert) && (
          <button
            type="button"
            className="ui-btn haupt"
            disabled={busy || stand.demo || !(stand.app || eingabe.adresse.trim())}
            onClick={verbinde}
          >
            {busy ? "Einen Moment …" : konfig.an ? "Prüfen und übernehmen" : "Prüfen und verbinden"}
          </button>
        )}
        {konfig.an && (
          <button
            type="button"
            className="ui-btn"
            disabled={busy}
            onClick={() =>
              tue(
                { an: false },
                "Verbindung beendet. Die Geräte bleiben in Home Assistant, sind dort aber nicht verfügbar.",
              )
            }
          >
            Nicht mehr senden
          </button>
        )}
        {stand.verbunden && (
          <button type="button" className="ui-btn gefahr" disabled={busy} onClick={entfernen}>
            Aus Home Assistant entfernen
          </button>
        )}
      </div>
      <GesendeteGeraete
        zeilen={stand.geraete}
        name="Home Assistant"
        busy={busy}
        onWahl={(g, an) =>
          tue(
            { ohne: ohneDas(konfig.ohne, g.id, an) },
            an ? `„${g.name}“ wird gesendet.` : `„${g.name}“ ist aus Home Assistant entfernt.`,
          )
        }
      />
      <Bedienung
        funktionen={stand.bedienung}
        letzter={stand.letzter}
        name="Home Assistant"
        busy={busy}
        onWahl={(f, frei) =>
          tue(
            { bedienung: mitDem(konfig.bedienung, f.id, frei) },
            frei ? `„${f.name}“ ist freigegeben.` : `„${f.name}“ ist gesperrt.`,
          )
        }
      />
      <Block titel="FLUX im Energie-Dashboard verwenden">
        <p>
          Öffne in Home Assistant <i>Einstellungen, Dashboards, Energie</i> und wähle:
        </p>
        <ul className="ha-schritte">
          <li>
            <b>Stromnetz:</b> „Netzbezug“ und „Einspeisung“, als Preis „Strompreis“ und „Einspeisevergütung“
          </li>
          <li>
            <b>Solarmodule:</b> bei jeder PV-Anlage „Ertrag“
          </li>
          <li>
            <b>Batteriespeicher:</b> „Entladen“ und „Geladen“
          </li>
          <li>
            <b>Einzelne Geräte:</b> „Verbrauch“
          </li>
          <li>
            <b>Wasser:</b> „Wasserzähler“
          </li>
        </ul>
        <p className="ui-neben">
          Neue Zähler bietet Home Assistant dort erst nach einigen Minuten an. Vergangene Tage überträgt FLUX nicht.
        </p>
      </Block>
      <Block titel="Erweitert">
        <Formular>
          <TextFeld
            label="Discovery-Präfix"
            wert={eingabe.praefix}
            platzhalter="homeassistant"
            hinweis="nur ändern, wenn es in Home Assistant geändert wurde"
            onChange={(praefix) => setEingabe({ ...eingabe, praefix })}
          />
        </Formular>
        <p className="ui-neben">
          Verschlüsselt geht es mit <code>mqtts://</code> vor der Adresse. Der eingebaute Broker von FLUX eignet sich
          nicht, weil Home Assistant MQTT 5 verlangt.
        </p>
      </Block>
    </>
  );
}

const ABLAGE: Record<RestSystem, string> = {
  iobroker: "FLUX legt seine Geräte in ioBroker unter 0_userdata.0.flux an.",
  openhab:
    "FLUX legt in openHAB die Gruppe „FLUX“ an, darin je Gerät eine Gruppe mit Items. Alle Namen beginnen mit FLUX_.",
};

function Rest({ art, melde }: { art: RestSystem; melde: Melde }) {
  const { d: stand, busy, rufe } = useRest(art);
  const name = SYSTEMNAME[art];
  if (!stand) return <div className="ui-leer">Wird geladen …</div>;
  const tue = async (body: object, gut: string) => {
    const r = await rufe("", body);
    melde(r.ok ? { ok: true, text: gut } : { ok: false, text: r.error });
  };

  const entfernen = async () => {
    if (
      !window.confirm(
        `Alle Geräte von FLUX aus ${name} entfernen? Was sie dort verwendet, funktioniert dann nicht mehr. FLUX sendet danach nicht mehr.`,
      )
    ) {
      return;
    }

    const ergebnis = await rufe("/entfernen", {});
    melde(ergebnis.ok ? { ok: true, text: `Aus ${name} entfernt.` } : { ok: false, text: ergebnis.error });
  };

  return (
    <>
      <p className="ui-neben">{ABLAGE[art]}</p>
      <RestZugang stand={stand} richtung="senden" busy={busy} rufe={rufe} melde={melde} mitToken />
      <GesendeteGeraete
        zeilen={stand.senden.geraete}
        name={name}
        busy={busy}
        onWahl={(g, an) =>
          tue(
            { ohne: ohneDas(stand.zugang.ohne, g.id, an) },
            an ? `„${g.name}“ wird gesendet.` : `„${g.name}“ verschwindet aus ${name}.`,
          )
        }
      />
      <Bedienung
        funktionen={stand.senden.bedienung}
        letzter={stand.senden.letzter}
        name={name}
        busy={busy}
        onWahl={(f, frei) =>
          tue(
            { bedienung: mitDem(stand.zugang.bedienung, f.id, frei) },
            frei ? `„${f.name}“ ist freigegeben.` : `„${f.name}“ ist gesperrt.`,
          )
        }
      />
      {stand.senden.an && (
        <div className="ui-reihe ui-abstand">
          <button type="button" className="ui-btn gefahr" disabled={busy} onClick={entfernen}>
            Aus {name} entfernen
          </button>
        </div>
      )}
    </>
  );
}

export function SystemSenken({ melde }: { melde: Melde }) {
  const { l: kurzformen, lade } = useSysteme();
  const ruf = useAufgerufen();
  const sage: Melde = (m) => {
    lade();
    melde(m);
  };
  if (!kurzformen) return null;
  return (
    <Karte
      titel="Andere Systeme"
      info={
        <>
          <p>
            FLUX kann seine Werte an Home Assistant, ioBroker und openHAB senden: Netz, PV, Speicher, Verbraucher,
            Wärmepumpe, Preise, Prognose und Störungen.
          </p>
          <p>
            Bedienen lässt sich FLUX von dort nur mit Funktionen, die du einzeln freigibst. Daten von Nachbarn, Kameras,
            Zugang und Alarmanlage sendet FLUX nie.
          </p>
        </>
      }
    >
      {kurzformen.map((kurzform) => (
        <Klappzeile
          key={`${kurzform.art}${ruf.art === kurzform.art ? ruf.n : ""}`}
          auf={ruf.art === kurzform.art ? "hin" : false}
          punkt={farbe(kurzform.senden)}
          name={SYSTEMNAME[kurzform.art]}
          neben={
            !kurzform.senden.an
              ? "bekommt keine Werte"
              : kurzform.senden.verbunden
                ? "bekommt Werte von FLUX"
                : "nicht verbunden"
          }
          ruht={!kurzform.senden.an}
        >
          {kurzform.art === "homeassistant" ? <HomeAssistant melde={sage} /> : <Rest art={kurzform.art} melde={sage} />}
        </Klappzeile>
      ))}
    </Karte>
  );
}
