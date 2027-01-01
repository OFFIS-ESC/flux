// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Karte „Andere Systeme“ auf der Seite „Senken“: Werte von FLUX an Home Assistant, ioBroker und
// openHAB senden und festlegen, was sich von dort bedienen lässt.

import { useCallback, useEffect, useState } from "react";
import { Hinweisbox, Karte, Klappzeile } from "../ui/Bausteine";
import { alsFehler, Fehlerhinweis, type Erklaerung } from "../ui/Fehlerhinweis";
import { Formular, GeheimFeld, TextFeld } from "../ui/Formular";
import { sende } from "../wpSteuerung";
import { SYSTEMNAME } from "./ausdruck";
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
  const P = "api/homeassistant";
  const [d, setD] = useState<Stand | null>(null);
  const [e, setE] = useState<{ adresse: string; benutzer: string; praefix: string; passwort: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<Erklaerung | null>(null);
  const nimm = useCallback((j: any, neu = false) => {
    if (!j?.konfig) return;
    setD(j);
    setE((x) =>
      x && !neu
        ? x
        : { adresse: j.konfig.adresse, benutzer: j.konfig.benutzer, praefix: j.konfig.praefix, passwort: "" },
    );
  }, []);

  useEffect(() => {
    const lade = () =>
      fetch(P)
        .then((r) => r.json())
        .then((j) => nimm(j))
        .catch(() => {
          /* die Seite zeigt den Ausfall schon an */
        });

    lade();
    const t = setInterval(lade, 5000);
    return () => clearInterval(t);
  }, [nimm]);

  if (!d || !e) return <div className="ui-leer">Wird geladen …</div>;
  const tue = async (body: object, gut: string) => {
    setBusy(true);
    const r = await sende(P, body);
    setBusy(false);
    if (r.ok) {
      nimm(r, true);
      melde({ ok: true, text: gut });
    } else {
      setFehler(alsFehler(r));
    }
  };

  const verbinde = async () => {
    setFehler(null);
    setBusy(true);
    const r = await sende(`${P}/pruefen`, e);
    setBusy(false);
    if (!r.ok) return setFehler(alsFehler(r));
    await tue(
      { ...e, an: true },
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
    const r = await sende(`${P}/entfernen`, {});
    setBusy(false);
    if (r.ok) nimm(r, true);
    melde(r.ok ? { ok: true, text: "Aus Home Assistant entfernt." } : { ok: false, text: r.error });
  };

  const k = d.konfig;
  const geaendert = e.adresse !== k.adresse || e.benutzer !== k.benutzer || e.praefix !== k.praefix || !!e.passwort;
  const zugang = (
    <Formular>
      <TextFeld
        label="MQTT-Broker"
        wert={e.adresse}
        platzhalter="192.168.1.5"
        hinweis="Adresse, meist die von Home Assistant"
        onChange={(adresse) => setE({ ...e, adresse })}
      />
      <TextFeld
        label="Benutzer"
        wert={e.benutzer}
        platzhalter="flux"
        onChange={(benutzer) => setE({ ...e, benutzer })}
      />
      <GeheimFeld
        label="Passwort"
        breit
        wert={e.passwort}
        platzhalter={k.passwortGesetzt ? "gespeichert" : ""}
        onChange={(passwort) => setE({ ...e, passwort })}
      />
    </Formular>
  );

  return (
    <>
      {d.demo && (
        <Hinweisbox>
          In der Demo gibt es keine Verbindung nach außen. Hier siehst du nur, welche Geräte FLUX senden würde.
        </Hinweisbox>
      )}
      {fehler ? (
        <Fehlerhinweis f={fehler} />
      ) : (
        k.an && !d.verbunden && d.fehler && <Fehlerhinweis f={d.fehler}>FLUX versucht es weiter.</Fehlerhinweis>
      )}
      {!d.app && !k.adresse && (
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
      {d.app ? (
        <>
          {!k.an && (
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
        {(!k.an || geaendert) && (
          <button
            type="button"
            className="ui-btn haupt"
            disabled={busy || d.demo || !(d.app || e.adresse.trim())}
            onClick={verbinde}
          >
            {busy ? "Einen Moment …" : k.an ? "Prüfen und übernehmen" : "Prüfen und verbinden"}
          </button>
        )}
        {k.an && (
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
        {d.verbunden && (
          <button type="button" className="ui-btn gefahr" disabled={busy} onClick={entfernen}>
            Aus Home Assistant entfernen
          </button>
        )}
      </div>
      <GesendeteGeraete
        l={d.geraete}
        name="Home Assistant"
        busy={busy}
        onWahl={(g, an) =>
          tue(
            { ohne: ohneDas(k.ohne, g.id, an) },
            an ? `„${g.name}“ wird gesendet.` : `„${g.name}“ ist aus Home Assistant entfernt.`,
          )
        }
      />
      <Bedienung
        l={d.bedienung}
        letzter={d.letzter}
        name="Home Assistant"
        busy={busy}
        onWahl={(f, frei) =>
          tue(
            { bedienung: mitDem(k.bedienung, f.id, frei) },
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
            wert={e.praefix}
            platzhalter="homeassistant"
            hinweis="nur ändern, wenn es in Home Assistant geändert wurde"
            onChange={(praefix) => setE({ ...e, praefix })}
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

const WO: Record<RestSystem, string> = {
  iobroker: "FLUX legt seine Geräte in ioBroker unter 0_userdata.0.flux an.",
  openhab:
    "FLUX legt in openHAB die Gruppe „FLUX“ an, darin je Gerät eine Gruppe mit Items. Alle Namen beginnen mit FLUX_.",
};

function Rest({ art, melde }: { art: RestSystem; melde: Melde }) {
  const { d, busy, rufe } = useRest(art);
  const name = SYSTEMNAME[art];
  if (!d) return <div className="ui-leer">Wird geladen …</div>;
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

    const r = await rufe("/entfernen", {});
    melde(r.ok ? { ok: true, text: `Aus ${name} entfernt.` } : { ok: false, text: r.error });
  };

  return (
    <>
      <p className="ui-neben">{WO[art]}</p>
      <RestZugang d={d} richtung="senden" busy={busy} rufe={rufe} melde={melde} mitToken />
      <GesendeteGeraete
        l={d.senden.geraete}
        name={name}
        busy={busy}
        onWahl={(g, an) =>
          tue(
            { ohne: ohneDas(d.zugang.ohne, g.id, an) },
            an ? `„${g.name}“ wird gesendet.` : `„${g.name}“ verschwindet aus ${name}.`,
          )
        }
      />
      <Bedienung
        l={d.senden.bedienung}
        letzter={d.senden.letzter}
        name={name}
        busy={busy}
        onWahl={(f, frei) =>
          tue(
            { bedienung: mitDem(d.zugang.bedienung, f.id, frei) },
            frei ? `„${f.name}“ ist freigegeben.` : `„${f.name}“ ist gesperrt.`,
          )
        }
      />
      {d.senden.an && (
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
  const { l, lade } = useSysteme();
  const ruf = useAufgerufen();
  const sage: Melde = (m) => {
    lade();
    melde(m);
  };
  if (!l) return null;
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
      {l.map((k) => (
        <Klappzeile
          key={`${k.art}${ruf.art === k.art ? ruf.n : ""}`}
          auf={ruf.art === k.art ? "hin" : false}
          punkt={farbe(k.senden)}
          name={SYSTEMNAME[k.art]}
          neben={
            !k.senden.an ? "bekommt keine Werte" : k.senden.verbunden ? "bekommt Werte von FLUX" : "nicht verbunden"
          }
          ruht={!k.senden.an}
        >
          {k.art === "homeassistant" ? <HomeAssistant melde={sage} /> : <Rest art={k.art} melde={sage} />}
        </Klappzeile>
      ))}
    </Karte>
  );
}
