// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Saugroboter“: Räume antippen und reinigen, dazu Wochenplan, Aufträge, Statistik und die Karten der Roboter.

import { useCallback, useState } from "react";
import { darf } from "./rechte";
import { AuftragDialog, AuftragListe } from "./sauger/Auftraege";
import {
  ARTNAME,
  aktiv,
  auftragText,
  ausserhalb,
  geschossName,
  geschosse,
  kannHaus,
  useKarte,
  useSauger,
  vorTagen,
  type Auftrag,
  type Auswahl,
  type Robo,
  type Stand,
  type Tue,
} from "./sauger/daten";
import { GeschossPlan, PlanLegende, type Ebene } from "./sauger/GeschossPlan";
import { KartePflege } from "./sauger/KartePflege";
import { SaugerStatistik } from "./sauger/Statistik";
import { Stufen } from "./sauger/Stufen";
import { Wochenplan } from "./sauger/Wochenplan";
import { Hinweisbox, Karte, Meldung, Seite, Symbol, Umschalter, type Rueckmeldung } from "./ui/Bausteine";
import { zahlText } from "./chartUtils";

type Ansicht = "reinigen" | "plan" | "auftraege" | "statistik" | "karte";
const START: Omit<Auswahl, "raeume"> = { art: "saugen", saug: 1, wasser: 2, mal: 1 };

// Gemerkt wird nur die zuletzt benutzte Art samt Stufen, je Gerät.
const gemerkt = (): Omit<Auswahl, "raeume"> => {
  try {
    const j = JSON.parse(localStorage.getItem("fluxSauger") ?? "null");
    return j && typeof j.art === "string" && j.art in ARTNAME ? { ...START, ...j } : START;
  } catch {
    return START;
  }
};

// Ein Roboter in einer Zeile: Zustand, Akku und die Knöpfe, die gerade Sinn ergeben.
function RoboZeile({ roboter, tue, melde }: { roboter: Robo; tue: Tue; melde: (m: Rueckmeldung) => void }) {
  const [busy, setBusy] = useState(false);
  const sendeBefehl = async (befehl: string, text = "") => {
    setBusy(true);
    const e = await tue("befehl", { id: roboter.id, befehl });
    setBusy(false);
    if (!e.ok) {
      melde({ ok: false, text: `${roboter.label}: ${e.error}` });
    } else if (text) {
      melde({ ok: true, text });
    }
  };

  const kann = darf("bedienen");
  const knopf = (symbol: Parameters<typeof Symbol>[0]["name"], label: string, befehl: string, text?: string) => (
    <button
      type="button"
      className="ui-iconbtn sr-knopf"
      disabled={busy}
      aria-label={`${label}, ${roboter.label}`}
      title={label}
      onClick={() => void sendeBefehl(befehl, text)}
    >
      <Symbol name={symbol} />
    </button>
  );

  return (
    <div className={`sr-robo-zeile ${roboter.lage}`}>
      <span className="sr-robo-bild">
        <Symbol name="sauger" groesse={24} />
      </span>
      <span className="sr-robo-text">
        <b>{roboter.label}</b>
        <span className="ui-neben">
          {roboter.fehler ??
            [
              roboter.text,
              aktiv(roboter) && roboter.m2 != null
                ? `${zahlText(roboter.m2, 0)} m² in ${zahlText(roboter.minuten ?? 0, 0)} min`
                : "",
              roboter.auftrag ?? "",
            ]
              .filter(Boolean)
              .join(", ")}
        </span>
        {roboter.hinweis && <span className="ui-neben">{roboter.hinweis}</span>}
        {roboter.wartet.length > 0 && <span className="ui-neben">Danach: {roboter.wartet.join(", ")}</span>}
      </span>
      {roboter.akku != null && (
        <span className="sr-akku" title={`Akku ${roboter.akku} %${roboter.laedt ? ", lädt" : ""}`}>
          {roboter.laedt && <Symbol name="blitz" groesse={14} />}
          {zahlText(roboter.akku, 0)} %
        </span>
      )}
      {kann && roboter.lage !== "offline" && roboter.lage !== "unbekannt" && (
        <span className="sr-knoepfe">
          {roboter.lage === "reinigt" && knopf("pause", "Pause", "pause")}
          {roboter.lage === "pausiert" && knopf("spielen", "Weiter", "start")}
          {(aktiv(roboter) || roboter.lage === "rueckweg") && knopf("haus", "Abbrechen und zur Station", "basis")}
          {!aktiv(roboter) &&
            roboter.lage !== "station" &&
            knopf("orten", "Roboter orten, er meldet sich mit einem Ton", "orten", `${roboter.label} meldet sich.`)}
        </span>
      )}
    </div>
  );
}

// Räume antippen, Art wählen, starten.
function Reinigen({
  stand,
  tue,
  melde,
  onAuftrag,
  onKarte,
}: {
  stand: Stand;
  tue: Tue;
  melde: (m: Rueckmeldung) => void;
  onAuftrag: (a: Auswahl) => void;
  onKarte: () => void;
}) {
  const geschossliste = geschosse(
    stand.raeume.filter((r) => r.punkte || stand.sauger.some((x) => x.erreicht.includes(r.id))),
  );
  const [wunsch, setG] = useState<string | null>(null);
  const geschoss =
    wunsch && geschossliste.includes(wunsch)
      ? wunsch
      : (geschossliste.find((x) => stand.sauger.some((r) => r.geschoss === x)) ?? geschossliste[0] ?? "");
  const [wahl, setWahl] = useState<Set<string>>(new Set());
  const koennen = kannHaus(stand.sauger);
  const [gewuenscht, setWas] = useState(gemerkt);
  const was = {
    ...gewuenscht,
    art: koennen.arten.some((x) => x.v === (gewuenscht.art === "nacheinander" ? "beides" : gewuenscht.art))
      ? gewuenscht.art
      : ("saugen" as const),
    mal: Math.min(gewuenscht.mal, koennen.mal),
  };

  const [busy, setBusy] = useState(false);
  const [mehr, setMehr] = useState(false);
  const hier = stand.raeume.filter((r) => r.geschoss === geschoss);
  const robo = stand.sauger.find((r) => r.geschoss === geschoss) ?? null;
  const [karte] = useKarte(robo?.id ?? null);
  const erreicht = new Set(stand.sauger.flatMap((r) => r.erreicht));
  const setze = (p: Partial<typeof was>) => {
    const n = { ...was, ...p };
    setWas(n);
    try {
      localStorage.setItem("fluxSauger", JSON.stringify(n));
    } catch {
      /* ohne Merken */
    }
  };

  const tippe = (id: string) => {
    if (!erreicht.has(id)) {
      return melde({
        ok: false,
        text: `„${stand.raeume.find((r) => r.id === id)?.name}“ ist noch keinem Roboter zugeordnet. Das geht unter „Karte“.`,
      });
    }

    const mit = stand.sauger.flatMap((r) => r.gruppen).find((l) => l.includes(id)) ?? [id];
    const neu = new Set(wahl);
    const aktiv = !wahl.has(id);
    mit.forEach((x) => (aktiv ? neu.add(x) : neu.delete(x)));
    setWahl(neu);
  };

  const starte = async (body: unknown, fertig?: () => void) => {
    setBusy(true);
    const r = await tue("reinigen", body);
    setBusy(false);
    melde({ ok: r.ok && !r.teilweise, text: r.ok ? r.text : r.error });
    if (r.ok) fertig?.();
  };

  const ebenen: Ebene[] =
    karte?.zuordnung && robo ? [{ id: robo.id, name: robo.label, karte, passung: karte.zuordnung.passung }] : [];
  const alle = hier.filter((r) => erreicht.has(r.id)).map((r) => r.id);
  const alleAn = alle.length > 0 && alle.every((x) => wahl.has(x));
  const kann = darf("bedienen");
  const offen = stand.sauger.filter((r) => r.karte && !r.karte.bereit);
  const anderswo = [...wahl].filter((id) => !hier.some((r) => r.id === id)).length;
  return (
    <>
      <Karte className="sr-robos">
        {stand.sauger.map((r) => (
          <RoboZeile key={r.id} roboter={r} tue={tue} melde={melde} />
        ))}
      </Karte>
      {offen.length > 0 && (
        <Hinweisbox>
          {offen.map((r) => `„${r.label}“`).join(" und ")} {offen.length > 1 ? "kennen" : "kennt"} die Räume deines
          Hauses noch nicht.{" "}
          {darf("verwalten") ? (
            <>
              Lege {offen.length > 1 ? "ihre Karten" : "seine Karte"} einmal auf den Grundriss.{" "}
              <button type="button" className="ui-btn" onClick={onKarte}>
                Karte zuordnen
              </button>
            </>
          ) : (
            "Ein Verwalter ordnet sie unter „Karte“ zu."
          )}
        </Hinweisbox>
      )}
      {kann && stand.auftraege.length > 0 && (
        <div className="sr-schnell" role="group" aria-label="Aufträge starten">
          {stand.auftraege.map((auftrag) => (
            <button
              key={auftrag.id}
              type="button"
              className="ui-btn"
              disabled={busy}
              title={auftragText(auftrag, stand.raeume)}
              onClick={() => void starte({ auftrag: auftrag.id, warten: true })}
            >
              <Symbol name="spielen" groesse={16} />
              {auftrag.name}
            </button>
          ))}
        </div>
      )}
      <Karte
        titel="Was soll gereinigt werden?"
        rechts={
          geschossliste.length > 1 ? (
            <Umschalter
              label="Geschoss"
              wert={geschoss}
              onChange={setG}
              optionen={geschossliste.map((x) => ({ v: x, l: geschossName(x, true) }))}
            />
          ) : undefined
        }
      >
        {!stand.raeume.length ? (
          <div className="ui-leer">
            FLUX kennt noch keine Räume. Lege sie unter <a href="#/anlage">Gebäude & Anlagen</a> an und zeichne den
            Grundriss.
          </div>
        ) : (
          <>
            <GeschossPlan
              raeume={hier}
              ebenen={ebenen}
              gewaehlt={wahl}
              reinigt={new Set(robo && aktiv(robo) ? robo.raeume : [])}
              fremd={(id) => !erreicht.has(id)}
              neben={(id) => vorTagen(stand.letzte[id])}
              onRaum={kann ? tippe : undefined}
              label={`Räume, ${geschossName(geschoss)}`}
            />
            {hier.some((r) => !r.punkte && erreicht.has(r.id)) && (
              <div className="ui-mehrfach" role="group" aria-label="Räume ohne Umriss im Grundriss">
                {hier
                  .filter((r) => !r.punkte && erreicht.has(r.id))
                  .map((r) => (
                    <button key={r.id} type="button" aria-pressed={wahl.has(r.id)} onClick={() => tippe(r.id)}>
                      {r.name}
                    </button>
                  ))}
              </div>
            )}
            <PlanLegende ebenen={ebenen} />
          </>
        )}
      </Karte>
      {kann && (
        <div className="sr-leiste">
          <div className="sr-leiste-oben">
            <span>
              {wahl.size
                ? `${wahl.size} ${wahl.size === 1 ? "Raum" : "Räume"}${anderswo ? `, davon ${anderswo} in einem anderen Geschoss` : ""}`
                : "Tippe Räume an"}
            </span>
            {alle.length > 1 && (
              <button
                type="button"
                className="sr-link"
                onClick={() => {
                  const n = new Set(wahl);
                  alle.forEach((x) => (alleAn ? n.delete(x) : n.add(x)));
                  setWahl(n);
                }}
              >
                {alleAn ? "Keine" : `Alle im ${geschossName(geschoss, true)}`}
              </button>
            )}
            <button type="button" className="sr-link" aria-expanded={mehr} onClick={() => setMehr(!mehr)}>
              {mehr ? "Weniger" : "Stärke"}
            </button>
          </div>
          {mehr && (
            <div className="sr-mehr">
              <Stufen kann={koennen} auswahl={was} set={setze} />
              {darf("verwalten") && (
                <div className="ui-reihe">
                  <button
                    type="button"
                    className="ui-btn"
                    disabled={!wahl.size}
                    onClick={() => onAuftrag({ ...was, raeume: [...wahl] })}
                  >
                    Als Auftrag merken
                  </button>
                </div>
              )}
            </div>
          )}
          {koennen.wischt && (
            <Umschalter
              breit
              label="Art der Reinigung"
              optionen={koennen.arten}
              wert={was.art === "nacheinander" ? "beides" : was.art}
              onChange={(art) => setze({ art })}
            />
          )}
          <button
            type="button"
            className="ui-btn haupt sr-los"
            disabled={busy || !wahl.size}
            onClick={() => void starte({ ...was, raeume: [...wahl] }, () => setWahl(new Set()))}
          >
            {busy
              ? "Startet …"
              : wahl.size
                ? `${was.art === "beides" || was.art === "nacheinander" ? "Saugen und wischen" : ARTNAME[was.art]} starten`
                : "Starten"}
          </button>
        </div>
      )}
    </>
  );
}

export function SaugerPage() {
  const { s: stand, fehler, lade, tue } = useSauger();
  const [ansicht, setAnsicht] = useState<Ansicht>("reinigen");
  const [meldung, setMeldung] = useState<Rueckmeldung | null>(null);
  const [dialog, setDialog] = useState<Partial<Auftrag> | null>(null);
  const schliesseMeldung = useCallback(() => setMeldung(null), []);
  const voll = darf("verwalten");
  const info = (
    <>
      <p>
        Tippe die Räume an, wähle die Art und starte. Sind mehrere Roboter zuständig, verteilt FLUX die Räume, auch wenn
        die Geräte von verschiedenen Herstellern sind.
      </p>
      <p>
        Räume und Namen stammen aus dem Grundriss unter „Gebäude & Anlagen“. Die Roboter fahren weiter mit ihrer eigenen
        Karte, FLUX übersetzt dazwischen.
      </p>
      <p>
        Den Wochenplan führt FLUX selbst. Schalte Zeitpläne {ausserhalb(stand?.sauger ?? [])} aus, sonst fährt der
        Roboter doppelt.
      </p>
    </>
  );

  if (!stand) {
    return (
      <Seite titel="Saugroboter">
        {fehler ? (
          <Hinweisbox art="fehler">
            Die Saugroboter konnten nicht geladen werden.{" "}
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

  if (!stand.sauger.length) {
    return (
      <Seite titel="Saugroboter" info={info}>
        <Karte>
          <div className="ui-leer">
            Es ist noch kein Saugroboter eingerichtet.
            {voll && (
              <>
                {" "}
                Lege unter <a href="#/quellen">Quellen</a> je Roboter eine Quelle „Saugroboter“ an. Mova und Dreame
                bindet FLUX über das Konto beim Hersteller an, viele andere über die freie Software Valetudo.
              </>
            )}
          </div>
        </Karte>
      </Seite>
    );
  }

  const ansichten: Array<{ v: Ansicht; l: string }> = [
    { v: "reinigen", l: "Reinigen" },
    { v: "plan", l: "Wochenplan" },
    { v: "auftraege", l: "Aufträge" },
    { v: "statistik", l: "Statistik" },
    ...(voll ? [{ v: "karte" as const, l: "Karte" }] : []),
  ];

  const speichere = async (p: Partial<Pick<Stand, "auftraege" | "plan" | "imUrlaub">>, text: string) => {
    const r = await tue("plan", p);
    setMeldung(r.ok ? { ok: true, text } : { ok: false, text: `Nicht gespeichert: ${r.error}` });
    return !!r.ok;
  };

  return (
    <Seite
      titel="Saugroboter"
      info={info}
      aktionen={<Umschalter label="Ansicht" optionen={ansichten} wert={ansicht} onChange={setAnsicht} />}
    >
      {ansicht === "reinigen" && (
        <Reinigen
          stand={stand}
          tue={tue}
          melde={setMeldung}
          onAuftrag={(a) => setDialog(a)}
          onKarte={() => setAnsicht("karte")}
        />
      )}
      {ansicht === "plan" && (
        <Wochenplan stand={stand} darfAendern={voll} speichere={speichere} onAuftrag={() => setDialog({})} />
      )}
      {ansicht === "auftraege" && (
        <AuftragListe
          stand={stand}
          darfAendern={voll}
          speichere={speichere}
          tue={tue}
          melde={setMeldung}
          onDialog={setDialog}
        />
      )}
      {ansicht === "statistik" && <SaugerStatistik stand={stand} tue={tue} melde={setMeldung} />}
      {ansicht === "karte" && voll && <KartePflege stand={stand} tue={tue} melde={setMeldung} />}
      {dialog && (
        <AuftragDialog
          start={dialog}
          stand={stand}
          onZu={() => setDialog(null)}
          onFertig={async (auftrag) => {
            const neu = !stand.auftraege.some((x) => x.id === auftrag.id);
            if (
              await speichere(
                {
                  auftraege: neu
                    ? [...stand.auftraege, auftrag]
                    : stand.auftraege.map((x) => (x.id === auftrag.id ? auftrag : x)),
                },
                `„${auftrag.name}“ ist gespeichert.`,
              )
            ) {
              setDialog(null);
            }
          }}
        />
      )}
      <Meldung meldung={meldung} onZu={schliesseMeldung} />
    </Seite>
  );
}
