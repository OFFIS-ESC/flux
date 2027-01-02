// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Karte „Andere Systeme“ auf der Seite „Quellen“: Home Assistant, ioBroker und openHAB verbinden und
// Geräte von dort übernehmen.

import { useEffect, useState } from "react";
import { AnlageZuerst } from "../anlage/anlageStand";
import { EnergieDashboard } from "./HaUebernahme";
import { HaHaus } from "./HaHaus";
import { HaAuswahl, haNeuLaden } from "./HaEntitaet";
import type { Quelle } from "../quellen/quellenModell";
import { Karte, Klappzeile } from "../ui/Bausteine";
import { alsFehler, Fehlerhinweis, type Erklaerung } from "../ui/Fehlerhinweis";
import { Formular, GeheimFeld, TextFeld } from "../ui/Formular";
import { sende } from "../rahmen/server";
import { SYSTEMNAME, type SystemArt } from "../../../server/src/gemeinsam/systeme/ausdruck";
import {
  Block,
  farbe,
  SystemLink,
  useAufgerufen,
  useRest,
  useSysteme,
  type Kurz,
  type Melde,
  type RestSystem,
} from "./gemeinsam";
import { RestZugang } from "./RestZugang";

interface Uebernahme {
  zuerst: boolean;
  vorhanden: Quelle[];
  offen: boolean;
  onWahl: (q: Partial<Quelle>) => void;
  onNeu: () => void;
  melde: Melde;
}

// Was sich aus einem verbundenen System übernehmen lässt.
function Uebernehmen({ art, zuerst, vorhanden, offen, onWahl, onNeu, melde }: Uebernahme & { art: SystemArt }) {
  const name = SYSTEMNAME[art];
  if (zuerst) return <AnlageZuerst>{null}</AnlageZuerst>;
  return (
    <>
      {art === "homeassistant" && !offen && <EnergieDashboard melde={melde} fertig={onNeu} />}
      <Block titel="Einzelne Geräte hinzufügen" auf={art !== "homeassistant"}>
        <HaAuswahl system={art} vorhanden={vorhanden} onWahl={onWahl} />
      </Block>
      {offen ? (
        <p className="ui-neben">Speichere deine Änderungen, dann kannst du hier weitere Geräte übernehmen.</p>
      ) : (
        <HaHaus system={art} melde={melde} fertig={onNeu} />
      )}
      <p className="ui-neben">
        Geschaltet wird nur, was du dafür auswählst. Schlösser, Alarmanlagen und Tore schaltet FLUX über {name} nicht.
        Umgekehrt kann FLUX seine Werte auch{" "}
        <SystemLink art={art} seite="senken">
          an {name} senden
        </SystemLink>
        .
      </p>
    </>
  );
}

interface EinStand {
  an: boolean;
  app: boolean;
  adresse: string;
  tokenGesetzt: boolean;
  verbunden: boolean;
  version: string | null;
  entitaeten: number;
  fehler: Erklaerung | null;
}

function HomeAssistant(uebernahme: Uebernahme) {
  const [stand, setStand] = useState<EinStand | null>(null);
  const [eingabe, setEingabe] = useState<{ adresse: string; token: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<Erklaerung | null>(null);
  const PFAD = "api/homeassistant/eingang";
  const nimm = (j: any, neu = false) => {
    if (typeof j?.tokenGesetzt !== "boolean") return;
    setStand(j);
    setEingabe((x) => (x && !neu ? x : { adresse: j.adresse, token: "" }));
  };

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
  }, []);

  if (!stand || !eingabe) return <div className="ui-leer">Wird geladen …</div>;
  const setze = async (body: object, gut: string) => {
    setBusy(true);
    const r = await sende(PFAD, body);
    setBusy(false);
    haNeuLaden();
    if (!r.ok) return setFehler(alsFehler(r));
    nimm(r, true);
    uebernahme.melde({ ok: true, text: gut });
  };

  const verbinde = async () => {
    setFehler(null);
    setBusy(true);
    const r = await sende(`${PFAD}/pruefen`, eingabe);
    setBusy(false);
    if (!r.ok) return setFehler(alsFehler(r));
    await setze({ ...eingabe, an: true }, "Verbunden. Jetzt kannst du Geräte aus Home Assistant hinzufügen.");
  };

  const geaendert = eingabe.adresse !== stand.adresse || !!eingabe.token;
  const selbst = stand.app && !eingabe.adresse.trim();
  // Als App ist FLUX schon angemeldet, Adresse und Token braucht es dann nicht.
  const felder = (
    <Formular>
      <TextFeld
        label="Adresse von Home Assistant"
        wert={eingabe.adresse}
        platzhalter="192.168.1.5"
        hinweis="ohne Angabe mit Port 8123"
        onChange={(adresse) => setEingabe({ ...eingabe, adresse })}
      />
      <GeheimFeld
        label="Zugriffstoken"
        breit
        wert={eingabe.token}
        platzhalter={stand.tokenGesetzt ? "gespeichert" : ""}
        onChange={(token) => setEingabe({ ...eingabe, token })}
      />
    </Formular>
  );

  return (
    <>
      {fehler ? (
        <Fehlerhinweis erklaerung={fehler} />
      ) : (
        stand.an &&
        !stand.verbunden &&
        stand.fehler && <Fehlerhinweis erklaerung={stand.fehler}>FLUX versucht es weiter.</Fehlerhinweis>
      )}
      {!stand.app && !stand.tokenGesetzt && (
        <ol className="ha-schritte">
          <li>Lege in Home Assistant am besten einen eigenen Benutzer für FLUX an und melde dich damit an.</li>
          <li>
            Öffne unten links sein Profil, dort <i>Sicherheit, Langlebige Zugriffstoken</i>, und erzeuge ein Token.
          </li>
          <li>Trage es hier zusammen mit der Adresse von Home Assistant ein.</li>
        </ol>
      )}
      {stand.app ? (
        <>
          {!stand.verbunden && !stand.an && <p>FLUX läuft als App in Home Assistant und meldet sich dort selbst an.</p>}
          <details className="qu-mehr">
            <summary>Anderes Home Assistant verwenden</summary>
            {felder}
          </details>
        </>
      ) : (
        felder
      )}
      <div className="ui-reihe ui-abstand">
        {(!stand.an || geaendert) && (
          <button
            type="button"
            className="ui-btn haupt"
            disabled={busy || !(selbst || (eingabe.adresse.trim() && (eingabe.token.trim() || stand.tokenGesetzt)))}
            onClick={verbinde}
          >
            {busy ? "Einen Moment …" : stand.an ? "Prüfen und übernehmen" : "Prüfen und verbinden"}
          </button>
        )}
        {stand.an && (
          <button
            type="button"
            className="ui-btn"
            disabled={busy}
            onClick={() =>
              setze({ an: false }, "Verbindung beendet. Quellen aus Home Assistant liefern jetzt keine Werte.")
            }
          >
            Verbindung beenden
          </button>
        )}
      </div>
      {stand.verbunden && (
        <>
          <p className="ui-neben">
            Home Assistant {stand.version}, {stand.entitaeten} Entitäten.
          </p>
          <Uebernehmen art="homeassistant" {...uebernahme} />
        </>
      )}
    </>
  );
}

function Rest({ art, ...angaben }: Uebernahme & { art: RestSystem }) {
  const { d: stand, busy, rufe } = useRest(art);
  if (!stand) return <div className="ui-leer">Wird geladen …</div>;
  return (
    <>
      <RestZugang
        stand={stand}
        richtung="lesen"
        busy={busy}
        rufe={async (w, b) => {
          const r = await rufe(w, b);
          haNeuLaden();
          return r;
        }}
        melde={angaben.melde}
      />
      {stand.lesen.verbunden && (
        <>
          <p className="ui-neben">
            {art === "iobroker"
              ? `Adapter REST-API ${stand.lesen.version ?? ""}, ${stand.lesen.entitaeten} Datenpunkte`
              : `openHAB ${stand.lesen.version ?? ""}, ${stand.lesen.entitaeten} Items`}
            .
          </p>
          <Uebernehmen art={art} {...angaben} />
        </>
      )}
    </>
  );
}

const neben = (k: Kurz) =>
  !k.lesen.an
    ? k.quellen
      ? `ausgeschaltet, ${k.quellen} Quellen ohne Werte`
      : "nicht eingerichtet"
    : `${k.lesen.verbunden ? "verbunden" : "nicht verbunden"}${k.quellen ? `, ${k.quellen === 1 ? "eine Quelle" : `${k.quellen} Quellen`}` : ", noch keine Quelle übernommen"}`;

export function SystemQuellen(angaben: Uebernahme) {
  const { l: kurzformen, lade } = useSysteme();
  const ruf = useAufgerufen();
  if (!kurzformen) return null;
  const weiter: Uebernahme = {
    ...angaben,
    melde: (m) => {
      lade();
      angaben.melde(m);
    },
    onNeu: () => {
      lade();
      angaben.onNeu();
    },
  };

  return (
    <Karte
      titel="Andere Systeme"
      info={
        <>
          <p>
            Nutzt du schon Home Assistant, ioBroker oder openHAB, holt FLUX Messwerte und Schalter von dort. Jedes
            übernommene Gerät wird eine eigene Quelle und steht unten in der Liste.
          </p>
          <p>
            Geräte, die FLUX auch direkt erreicht, bindest du besser direkt an. Dann hängen sie nicht von einem zweiten
            System ab.
          </p>
        </>
      }
    >
      {kurzformen.map((kurzform) => (
        <Klappzeile
          key={`${kurzform.art}${ruf.art === kurzform.art ? ruf.n : ""}`}
          auf={ruf.art === kurzform.art ? "hin" : false}
          punkt={farbe(kurzform.lesen)}
          name={SYSTEMNAME[kurzform.art]}
          neben={neben(kurzform)}
          ruht={!kurzform.lesen.an}
        >
          {kurzform.art === "homeassistant" ? <HomeAssistant {...weiter} /> : <Rest art={kurzform.art} {...weiter} />}
        </Klappzeile>
      ))}
    </Karte>
  );
}
