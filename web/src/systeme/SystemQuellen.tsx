// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Karte „Andere Systeme“ auf der Seite „Quellen“: Home Assistant, ioBroker und openHAB verbinden und
// Geräte von dort übernehmen.

import { useEffect, useState } from "react";
import { AnlageZuerst } from "../anlageStand";
import { EnergieDashboard } from "../HaUebernahme";
import { HaHaus } from "../HaHaus";
import { HaAuswahl, haNeuLaden } from "../HaEntitaet";
import type { Quelle } from "../quellenModell";
import { Karte, Klappzeile } from "../ui/Bausteine";
import { alsFehler, Fehlerhinweis, type Erklaerung } from "../ui/Fehlerhinweis";
import { Formular, GeheimFeld, TextFeld } from "../ui/Formular";
import { sende } from "../wpSteuerung";
import { SYSTEMNAME, type SystemArt } from "./ausdruck";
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

function HomeAssistant(p: Uebernahme) {
  const [d, setD] = useState<EinStand | null>(null);
  const [e, setE] = useState<{ adresse: string; token: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<Erklaerung | null>(null);
  const E = "api/homeassistant/eingang";
  const nimm = (j: any, neu = false) => {
    if (typeof j?.tokenGesetzt !== "boolean") return;
    setD(j);
    setE((x) => (x && !neu ? x : { adresse: j.adresse, token: "" }));
  };

  useEffect(() => {
    const lade = () =>
      fetch(E)
        .then((r) => r.json())
        .then((j) => nimm(j))
        .catch(() => {
          /* die Seite zeigt den Ausfall schon an */
        });

    lade();
    const t = setInterval(lade, 5000);
    return () => clearInterval(t);
  }, []);

  if (!d || !e) return <div className="ui-leer">Wird geladen …</div>;
  const setze = async (body: object, gut: string) => {
    setBusy(true);
    const r = await sende(E, body);
    setBusy(false);
    haNeuLaden();
    if (!r.ok) return setFehler(alsFehler(r));
    nimm(r, true);
    p.melde({ ok: true, text: gut });
  };

  const verbinde = async () => {
    setFehler(null);
    setBusy(true);
    const r = await sende(`${E}/pruefen`, e);
    setBusy(false);
    if (!r.ok) return setFehler(alsFehler(r));
    await setze({ ...e, an: true }, "Verbunden. Jetzt kannst du Geräte aus Home Assistant hinzufügen.");
  };

  const geaendert = e.adresse !== d.adresse || !!e.token;
  const selbst = d.app && !e.adresse.trim();
  // Als App ist FLUX schon angemeldet, Adresse und Token braucht es dann nicht.
  const felder = (
    <Formular>
      <TextFeld
        label="Adresse von Home Assistant"
        wert={e.adresse}
        platzhalter="192.168.1.5"
        hinweis="ohne Angabe mit Port 8123"
        onChange={(adresse) => setE({ ...e, adresse })}
      />
      <GeheimFeld
        label="Zugriffstoken"
        breit
        wert={e.token}
        platzhalter={d.tokenGesetzt ? "gespeichert" : ""}
        onChange={(token) => setE({ ...e, token })}
      />
    </Formular>
  );

  return (
    <>
      {fehler ? (
        <Fehlerhinweis f={fehler} />
      ) : (
        d.an && !d.verbunden && d.fehler && <Fehlerhinweis f={d.fehler}>FLUX versucht es weiter.</Fehlerhinweis>
      )}
      {!d.app && !d.tokenGesetzt && (
        <ol className="ha-schritte">
          <li>Lege in Home Assistant am besten einen eigenen Benutzer für FLUX an und melde dich damit an.</li>
          <li>
            Öffne unten links sein Profil, dort <i>Sicherheit, Langlebige Zugriffstoken</i>, und erzeuge ein Token.
          </li>
          <li>Trage es hier zusammen mit der Adresse von Home Assistant ein.</li>
        </ol>
      )}
      {d.app ? (
        <>
          {!d.verbunden && !d.an && <p>FLUX läuft als App in Home Assistant und meldet sich dort selbst an.</p>}
          <details className="qu-mehr">
            <summary>Anderes Home Assistant verwenden</summary>
            {felder}
          </details>
        </>
      ) : (
        felder
      )}
      <div className="ui-reihe ui-abstand">
        {(!d.an || geaendert) && (
          <button
            type="button"
            className="ui-btn haupt"
            disabled={busy || !(selbst || (e.adresse.trim() && (e.token.trim() || d.tokenGesetzt)))}
            onClick={verbinde}
          >
            {busy ? "Einen Moment …" : d.an ? "Prüfen und übernehmen" : "Prüfen und verbinden"}
          </button>
        )}
        {d.an && (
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
      {d.verbunden && (
        <>
          <p className="ui-neben">
            Home Assistant {d.version}, {d.entitaeten} Entitäten.
          </p>
          <Uebernehmen art="homeassistant" {...p} />
        </>
      )}
    </>
  );
}

function Rest({ art, ...p }: Uebernahme & { art: RestSystem }) {
  const { d, busy, rufe } = useRest(art);
  if (!d) return <div className="ui-leer">Wird geladen …</div>;
  return (
    <>
      <RestZugang
        d={d}
        richtung="lesen"
        busy={busy}
        rufe={async (w, b) => {
          const r = await rufe(w, b);
          haNeuLaden();
          return r;
        }}
        melde={p.melde}
      />
      {d.lesen.verbunden && (
        <>
          <p className="ui-neben">
            {art === "iobroker"
              ? `Adapter REST-API ${d.lesen.version ?? ""}, ${d.lesen.entitaeten} Datenpunkte`
              : `openHAB ${d.lesen.version ?? ""}, ${d.lesen.entitaeten} Items`}
            .
          </p>
          <Uebernehmen art={art} {...p} />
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

export function SystemQuellen(p: Uebernahme) {
  const { l, lade } = useSysteme();
  const ruf = useAufgerufen();
  if (!l) return null;
  const q: Uebernahme = {
    ...p,
    melde: (m) => {
      lade();
      p.melde(m);
    },
    onNeu: () => {
      lade();
      p.onNeu();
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
      {l.map((k) => (
        <Klappzeile
          key={`${k.art}${ruf.art === k.art ? ruf.n : ""}`}
          auf={ruf.art === k.art ? "hin" : false}
          punkt={farbe(k.lesen)}
          name={SYSTEMNAME[k.art]}
          neben={neben(k)}
          ruht={!k.lesen.an}
        >
          {k.art === "homeassistant" ? <HomeAssistant {...q} /> : <Rest art={k.art} {...q} />}
        </Klappzeile>
      ))}
    </Karte>
  );
}
