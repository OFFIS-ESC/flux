// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Wie ist das Haus gebaut, was steht darin, und wie ist es verbunden? Alles, was fest ist: Gebäude, Räume, Technik.
// Drei Bereiche, jeder mit eigener Übersicht und wenigen Schritten: das Gebäude, alles mit Wärme und Wasser, alles mit
// Strom. Wärme- und Stromschema stehen bei ihrem Bereich und wachsen mit. Jede Änderung ist sofort gespeichert,
// abbrechen geht jederzeit.

import { useCallback, useEffect, useState } from "react";
import { Ankreuzen, Marke, TeilFormular } from "./AnlageTeile";
import { fehltIm } from "./schrittstand";
import { nimmWeiter } from "../betrieb/einrichtungStart";
import { speicherName } from "./schema";
import { SchemaKlapp } from "./AnlagenSchema";
import { useAnlage, type AnlageStand } from "./anlageStand";
import { HausSchritt, HausUebersicht } from "./AnlageHaus";
import { HausAnsichten, HausVorschau } from "./HausAnsichten";
import { PvOhneEintrag } from "./AnlagePv";
import { FehlendeWerte, messText, Messwerte, useMessdaten } from "./AnlageMesswerte";
import { RaeumeSchritt, RaumListe, useRaumVorschlaege } from "./AnlageRaeume";
import { belegung } from "./messstellen";
import {
  ARTEN,
  ERZEUGER,
  KACHELN,
  VERB,
  aktiv,
  konkurrenz,
  nimmAuf,
  offen,
  neuesTeil,
  plus,
  pruefe,
  setzeRang,
  zielName,
  type Anlage,
  type Art,
  type Bereich,
  type Teil,
  type Vorschlag,
} from "../../../server/src/gemeinsam/anlage/modell";
import { Hinweisbox, Karte, Klappzeile, Meldung, Seite, type Rueckmeldung } from "../ui/Bausteine";

type Schritt =
  | "haus"
  | "raeume"
  | "grundriss"
  | "waermeDa"
  | "erzeuger"
  | "speicher"
  | "verteilung"
  | "luft"
  | "wasser"
  | "stromDa"
  | "netz"
  | "erzeugung"
  | "batterie"
  | "mobil"
  | "pruefen";

type Teilbereich = "gebaeude" | "waerme" | "strom";

// Die Bereiche der Seite mit ihren Schritten und den Gerätegruppen, die dort angekreuzt und aufgelistet werden.
const BEREICHE3: Record<Teilbereich, { l: string; schritte: Schritt[]; gruppen: Array<[string, Bereich[]]> }> = {
  gebaeude: { l: "Gebäude", schritte: ["haus", "raeume", "grundriss"], gruppen: [] },
  waerme: {
    l: "Wärme & Wasser",
    schritte: ["waermeDa", "erzeuger", "speicher", "verteilung", "luft", "wasser"],
    gruppen: [
      ["Heizen und Warmwasser", ["Heizen", "Warmwasser", "Verteilung"]],
      ["Kühlen und Lüften", ["Kühlen und Lüften"]],
      ["Wasser und Umgebung", ["Wasser und Umgebung"]],
    ],
  },
  strom: {
    l: "Strom & E-Mobilität",
    schritte: ["stromDa", "netz", "erzeugung", "batterie", "mobil", "pruefen"],
    gruppen: [
      ["Strom", ["Strom"]],
      ["Laden", ["Laden"]],
    ],
  },
};

const ALLE = Object.keys(BEREICHE3) as Teilbereich[];

const bereichVon = (t: Teil): Teilbereich => {
  if (t.art === "raum") return "gebaeude";
  if (BEREICHE3.strom.gruppen.some(([, b]) => b.includes(ARTEN[t.art].bereich))) return "strom";
  return "waerme";
};

const bereichDes = (s: Schritt): Teilbereich => ALLE.find((b) => BEREICHE3[b].schritte.includes(s))!;
const technikIn = (a: Anlage, b: Teilbereich) => a.teile.filter((t) => t.art !== "raum" && bereichVon(t) === b);
let zuletzt: Teilbereich = "gebaeude"; // merkt sich den Bereich, solange FLUX offen ist

const NAMEN: Record<Schritt, string> = {
  haus: "Haus",
  raeume: "Räume",
  grundriss: "Grundriss",
  waermeDa: "Geräte",
  erzeuger: "Wärmeerzeuger",
  speicher: "Wärmespeicher",
  verteilung: "Verteilung",
  luft: "Lüftung",
  wasser: "Wasser",
  stromDa: "Geräte",
  netz: "Netz und Zähler",
  erzeugung: "Stromerzeugung",
  batterie: "Batteriespeicher",
  mobil: "E-Mobilität",
  pruefen: "Prüfen",
};

const nameVon = (a: Anlage, s: Schritt) => (s === "speicher" ? speicherName(a) : NAMEN[s]);

const ARTEN_JE_SCHRITT: Partial<Record<Schritt, Art[]>> = {
  erzeuger: ERZEUGER,
  luft: ["lueftung"],
  speicher: ["speicher", "frischwasser"],
  verteilung: ["heizkreis", "zapfstellen"],
  wasser: ["wasser"],
  netz: ["netz", "zaehler", "smgw", "steuerbox"],
  erzeugung: ["pv", "wind", "wechselrichter"],
  batterie: ["batterie"],
  mobil: ["wallbox", "fahrzeug"],
};

// Wer zuerst liefert, wird dort gefragt, wo das Ziel steht: beim Speicher, sonst bei der Verteilung.
const imSpeicher = (a: Anlage, id: string) =>
  a.teile.some((t) => t.id === id && ARTEN_JE_SCHRITT.speicher!.includes(t.art));

const schritte = (a: Anlage, b: Teilbereich): Schritt[] =>
  BEREICHE3[b].schritte.filter(
    (s) =>
      !ARTEN_JE_SCHRITT[s] ||
      a.teile.some((t) => ARTEN_JE_SCHRITT[s]!.includes(t.art)) ||
      (s === "verteilung" && konkurrenz(a).some((k) => !imSpeicher(a, k.zu))),
  );

// Ist in diesem Schritt alles beantwortet? Danach richtet sich der Haken und wo es nach den Ersten Schritten
// weitergeht.
function fertig(anlage: Anlage, schritt: Schritt): boolean {
  if (schritt === "haus" || schritt === "raeume" || schritt === "grundriss") return !fehltIm(anlage, schritt).length;
  if (schritt === "waermeDa" || schritt === "stromDa") return technikIn(anlage, bereichDes(schritt)).length > 0;
  if (schritt === "pruefen") return anlage.bestaetigt;
  const ids = new Set(
    anlage.teile
      .filter((t) => ARTEN_JE_SCHRITT[schritt]!.includes(t.art) && t.status !== "stillgelegt")
      .map((t) => t.id),
  );
  const rang =
    (schritt === "speicher" || schritt === "verteilung") &&
    konkurrenz(anlage).some(
      (k) =>
        imSpeicher(anlage, k.zu) === (schritt === "speicher") &&
        !k.von.every((t) => t.ziele.find((z) => z.zu === k.zu)?.rang != null),
    );

  return (
    !rang &&
    !offen(anlage).some((x) => ids.has(x.teil.id) && !x.unbekannt) &&
    !pruefe(anlage).some((b) => b.teil && ids.has(b.teil))
  );
}

const erster = (a: Anlage, b: Teilbereich): Schritt =>
  schritte(a, b).find((s) => !fertig(a, s)) ?? BEREICHE3[b].schritte[0];

// Wo es nach den Ersten Schritten weitergeht: im ersten Bereich, in dem noch etwas fehlt.
const ersterImGanzen = (a: Anlage): Schritt => {
  const b = ALLE.find((x) => schritte(a, x).some((s) => !fertig(a, s))) ?? "gebaeude";
  return erster(a, b);
};

export function AnlagePage() {
  const stand = useAnlage();
  const { a: anlage } = stand;
  const [schritt, setSchritt] = useState<Schritt | null>(null);
  const [bereich, setBereich] = useState<Teilbereich>(zuletzt);
  const [gewaehlt, setGewaehlt] = useState<string | null>(null);
  const [meldung, setMeldung] = useState<Rueckmeldung | null>(null);
  const schliesseMeldung = useCallback(() => setMeldung(null), []);
  const leer = !!anlage && !anlage.teile.length && !Object.keys(anlage.gebaeude).length;
  useEffect(() => {
    if (leer) geh("haus");
  }, [leer]);
  const [weiter] = useState(nimmWeiter);
  const los = !!anlage && weiter;
  useEffect(() => {
    if (los) geh(ersterImGanzen(anlage!));
    // oxlint-disable-next-line react/exhaustive-deps -- nur beim Start
  }, [los]);
  const nimm = (b: Teilbereich) => {
    zuletzt = b;
    setBereich(b);
  };

  function geh(n: Schritt | null) {
    setSchritt(n);
    if (n) nimm(bereichDes(n));
    setGewaehlt(null);
    window.scrollTo(0, 0);
  }

  const wechsle = (b: Teilbereich) => {
    nimm(b);
    setGewaehlt(null);
    setSchritt(schritt ? erster(anlage!, b) : null);
  };

  // Ein Gerät öffnen, auch wenn es in einem anderen Bereich steht.
  const waehle = (id: string | null) => {
    const t = id && anlage?.teile.find((x) => x.id === id);
    if (t && bereichVon(t) !== bereich) {
      nimm(bereichVon(t));
      if (schritt)
        setSchritt(schritte(anlage!, bereichVon(t)).find((x) => ARTEN_JE_SCHRITT[x]?.includes(t.art)) ?? null);
    }
    setGewaehlt(id);
  };

  const bestaetige = async () => {
    const r = await stand.bestaetige();
    setMeldung(
      r.ok
        ? { ok: true, text: "Deine Anlage ist bestätigt." }
        : { ok: false, text: r.error ?? "Das hat nicht geklappt." },
    );

    if (r.ok) geh(null);
  };

  const info = (
    <>
      <p>
        Hier steht alles, was fest gebaut ist: das Haus mit seinen Räumen und die Technik darin, unabhängig davon, was
        gemessen wird. Geplantes kannst du auch schon eintragen.
      </p>
      <p>
        Die Seite hat drei Bereiche: das Gebäude, „Wärme & Wasser“ mit dem Wärmeschema und „Strom & E-Mobilität“ mit dem
        Stromschema. Bestätigt wird alles zusammen.
      </p>
      <p>
        Klappe ein Gerät auf, um zu sehen, welche Werte FLUX davon kennt, und um fehlende zuzuordnen. Adressen und
        Zugänge stehen unter <a href="#/quellen">Quellen</a>. Ist die Anlage bestätigt, rechnen die Auswertungen damit:
        welches Gerät Heizung und Warmwasser versorgt und welchen Speicher es lädt.
      </p>
    </>
  );

  return (
    <Seite
      titel="Gebäude & Anlagen"
      info={info}
      aktionen={
        anlage && (
          <>
            <span className="ui-neben an-status" role="status">
              {stand.status === "speichert"
                ? "Wird gespeichert …"
                : stand.status === "gespeichert"
                  ? "Gespeichert"
                  : ""}
            </span>
            {schritt ? (
              !leer && (
                <button type="button" className="ui-btn" onClick={() => geh(null)}>
                  Zur Übersicht
                </button>
              )
            ) : (
              <button
                type="button"
                className={`ui-btn${anlage.bestaetigt ? "" : " haupt"}`}
                onClick={() => geh(erster(anlage, bereich))}
              >
                {anlage.bestaetigt ? "Abfrage öffnen" : "Schritt für Schritt prüfen"}
              </button>
            )}
          </>
        )
      }
    >
      {stand.fehler && (
        <Hinweisbox art="fehler">
          Die Anlage konnte nicht geladen werden.{" "}
          <button type="button" className="ui-btn" onClick={stand.lade}>
            Erneut versuchen
          </button>
        </Hinweisbox>
      )}
      {stand.status === "fehler" && (
        <Hinweisbox art="fehler">
          Die letzte Änderung ist nicht gespeichert.{" "}
          <button type="button" className="ui-btn" onClick={() => stand.setze((x) => ({ ...x }))}>
            Noch einmal speichern
          </button>
        </Hinweisbox>
      )}
      {anlage && (
        <nav className="an-bereiche" aria-label="Bereich">
          {ALLE.map((teilbereich) => {
            const schrittliste = schritte(anlage, teilbereich).filter((x) => x !== "pruefen");
            const fertige = schrittliste.filter((x) => fertig(anlage, x)).length;
            return (
              <button
                key={teilbereich}
                type="button"
                aria-current={teilbereich === bereich ? "page" : undefined}
                onClick={() => wechsle(teilbereich)}
              >
                <b>{BEREICHE3[teilbereich].l}</b>
                <span className="ui-neben">
                  {fertige === schrittliste.length
                    ? "vollständig"
                    : `${fertige} von ${schrittliste.length} vollständig`}
                </span>
              </button>
            );
          })}
        </nav>
      )}
      {!anlage ? (
        !stand.fehler && (
          <Karte>
            <div className="ui-leer">Wird geladen …</div>
          </Karte>
        )
      ) : schritt ? (
        <Abfrage
          melde={setMeldung}
          s={stand}
          a={anlage}
          bereich={bereich}
          schritt={schritt}
          geh={geh}
          gewaehlt={gewaehlt}
          setGewaehlt={waehle}
          bestaetige={bestaetige}
        />
      ) : (
        <Uebersicht
          melde={setMeldung}
          s={stand}
          a={anlage}
          bereich={bereich}
          gewaehlt={gewaehlt}
          setGewaehlt={waehle}
          bestaetige={bestaetige}
          geh={geh}
        />
      )}
      <Meldung meldung={meldung} onZu={schliesseMeldung} />
    </Seite>
  );
}

const Marken = ({ t }: { t: Teil }) => (
  <>
    {t.abgeleitet && <Marke>aus Quellen abgeleitet</Marke>}
    {t.status === "geplant" && <Marke>geplant</Marke>}
    {t.status === "stillgelegt" && <Marke>stillgelegt</Marke>}
  </>
);

function Befunde({
  anlage,
  onWahl,
  nurTeile,
  wenn,
}: {
  anlage: Anlage;
  onWahl?: (id: string) => void;
  nurTeile?: Set<string>;
  wenn?: (teil?: string) => boolean;
}) {
  const befunde = pruefe(anlage).filter(
    (b) => (!nurTeile || (b.teil && nurTeile.has(b.teil))) && (!wenn || wenn(b.teil)),
  );
  if (!befunde.length) return null;
  return (
    <Karte titel={nurTeile ? "Noch offen" : "Was noch fehlt"}>
      {befunde.map((befund) => (
        <div key={`${befund.teil}${befund.text}`} className="an-befund">
          <div>
            <b className={befund.art === "fehler" ? "ui-schlecht" : undefined}>
              {befund.art === "fehler" ? "Passt nicht: " : ""}
            </b>
            {befund.text}
            {befund.auswege && <div className="ui-neben">Möglich sind: {befund.auswege.join(", ")}.</div>}
          </div>
          {befund.teil && onWahl && anlage.teile.some((t) => t.id === befund.teil) && (
            <button type="button" className="ui-btn" onClick={() => onWahl(befund.teil!)}>
              Bearbeiten
            </button>
          )}
        </div>
      ))}
    </Karte>
  );
}

// Geräte, die nach dem Erfassen als Quelle dazugekommen sind. Ein passender Baustein ist vorgeschlagen, der Nutzer
// entscheidet.
function Neue({ stand, anlage }: { stand: AnlageStand; anlage: Anlage }) {
  const [wahl, setWahl] = useState<Record<string, string>>({});
  if (!stand.neu.length) return null;
  const passend = (n: Vorschlag) => aktiv(anlage).filter((t) => t.art === n.art && !t.quellen?.length);
  const jetzt = (n: Vorschlag) => wahl[n.id] ?? (passend(n).length === 1 ? passend(n)[0].id : "");
  return (
    <Karte
      titel="Neue Quellen"
      info={
        <p>
          Für diese Geräte gibt es Quellen, sie stehen aber noch nicht in deiner Anlage. „Übernehmen“ trägt sie mit
          allen zugehörigen Quellen ein, zum Beispiel einen DC-Speicher samt Ladegerät und Einspeisung.
        </p>
      }
    >
      {stand.neu.map((vorschlag) => (
        <div key={vorschlag.id} className="ui-wahlzeile">
          <div>
            <b>{vorschlag.name}</b>
            <div className="ui-neben">
              {[
                ARTEN[vorschlag.art].l,
                vorschlag.quellen!.length > 1 &&
                  `${vorschlag.quellen!.length} Quellen: ${vorschlag.quellen!.map((q) => stand.quellen.find((x) => x.id === q)?.label ?? q).join(", ")}`,
                vorschlag.von?.length &&
                  `lädt aus ${vorschlag.von.map((v) => anlage.teile.find((t) => t.id === v)?.name).join(", ")}`,
                vorschlag.inaktiv && "gerade nicht aktiv",
              ]
                .filter(Boolean)
                .join(", ")}
            </div>
          </div>
          <div className="ui-reihe">
            <select
              className="ui-auswahl"
              aria-label={`Was ist ${vorschlag.name}?`}
              value={jetzt(vorschlag)}
              onChange={(e) => setWahl({ ...wahl, [vorschlag.id]: e.target.value })}
            >
              <option value="">ein weiteres Gerät</option>
              {passend(vorschlag).map((t) => (
                <option key={t.id} value={t.id}>
                  das eingetragene Gerät „{t.name}“
                </option>
              ))}
            </select>
            <button
              type="button"
              className="ui-btn haupt"
              onClick={() => stand.setze((x) => nimmAuf(x, vorschlag, jetzt(vorschlag) || undefined))}
            >
              Übernehmen
            </button>
            <button
              type="button"
              className="ui-btn"
              onClick={() => stand.setze((x) => ({ ...x, verworfen: [...x.verworfen, ...(vorschlag.quellen ?? [])] }))}
            >
              Gehört nicht dazu
            </button>
          </div>
        </div>
      ))}
    </Karte>
  );
}

interface Teilen {
  bereich: Teilbereich;
  melde: (m: Rueckmeldung) => void;
  s: AnlageStand;
  a: Anlage;
  gewaehlt: string | null;
  setGewaehlt: (id: string | null) => void;
  bestaetige: () => void;
}

const zeige = (id: string) =>
  setTimeout(() => document.getElementById(`teil-${id}`)?.scrollIntoView({ block: "center", behavior: "smooth" }), 60);

// Räume mit Messwerten, die noch nicht in der Anlage stehen.
function RaeumeHinweis({ anlage, geh }: { anlage: Anlage; geh: (n: Schritt | null) => void }) {
  const offene = useRaumVorschlaege(anlage).offen.filter((r) => r.geraete.length).length;
  if (!offene) return null;
  return (
    <Karte titel="Räume">
      <div className="ui-wahlzeile">
        <div>
          {offene === 1
            ? "Für einen weiteren Raum"
            : `Für ${offene}${anlage.teile.some((t) => t.art === "raum") ? " weitere" : ""} Räume`}{" "}
          kennt FLUX Temperaturen.
          <div className="ui-neben">Übernommen erscheinen sie im Wärmeschema und in der Liveansicht.</div>
        </div>
        <button type="button" className="ui-btn haupt" onClick={() => geh("raeume")}>
          Räume auswählen
        </button>
      </div>
    </Karte>
  );
}

// Übersicht eines Bereichs. Gebäude zeigt Haus, Räume und Grundriss, die beiden anderen ihr Schema und ihre Geräte.
function Uebersicht({
  bereich,
  melde,
  s: stand,
  a: anlage,
  gewaehlt,
  setGewaehlt,
  bestaetige,
  geh,
}: Teilen & { geh: (n: Schritt | null) => void }) {
  const daten = useMessdaten();
  const waehle = (id: string) => {
    setGewaehlt(id);
    zeige(id);
  };
  const hier = (id?: string) => {
    const t = anlage.teile.find((x) => x.id === id);
    return t ? bereichVon(t) === bereich : bereich === "gebaeude";
  };
  const fehler = pruefe(anlage).some((b) => b.art === "fehler");
  const luecken = offen(anlage).filter((x) => hier(x.teil.id));
  const haus = bereich === "gebaeude";
  return (
    <>
      {!anlage.bestaetigt && (
        <Hinweisbox>
          {!stand.gespeichert
            ? "Diesen Entwurf hat FLUX aus Rollen, Gerätetypen und Einstellungen deiner Quellen abgeleitet. Verbindungen, Wärmetauscher und Heizkreise kennt FLUX nicht, ergänze sie bitte."
            : "Die Anlage ist noch nicht bestätigt."}{" "}
          {fehler ? (
            "Bestätigen kannst du sie, sobald die Punkte mit „Passt nicht“ behoben sind."
          ) : (
            <button type="button" className="ui-btn" onClick={bestaetige}>
              So bestätigen
            </button>
          )}
        </Hinweisbox>
      )}
      {!haus && <SchemaKlapp art={bereich} anlage={anlage} gewaehlt={gewaehlt} onWahl={waehle} />}
      <Neue stand={stand} anlage={anlage} />
      {bereich === "strom" && <PvOhneEintrag stand={stand} onNeu={waehle} />}
      {haus && <RaeumeHinweis anlage={anlage} geh={geh} />}
      <Befunde anlage={anlage} onWahl={waehle} wenn={hier} />
      <FehlendeWerte anlage={anlage} daten={daten} onWahl={waehle} wenn={hier} />
      {luecken.length > 0 && (
        <Karte
          titel="Offene Angaben"
          zusatz={String(luecken.length)}
          info={
            <p>
              Diese Angaben braucht FLUX später für Auswertungen und Darstellung. Du kannst sie jederzeit nachtragen.
            </p>
          }
        >
          {luecken.map(({ teil, feld, unbekannt }) => (
            <div key={teil.id + feld.k} className="ui-posten an-befund">
              <div>
                {teil.name}: {feld.l.replace(/\?$/, "")}
                {unbekannt && <span className="ui-neben">bisher unbekannt</span>}
              </div>
              <button type="button" className="ui-btn" onClick={() => waehle(teil.id)}>
                Bearbeiten
              </button>
            </div>
          ))}
        </Karte>
      )}
      {haus && <HausUebersicht stand={stand} anlage={anlage} melde={melde} />}
      {haus && <HausVorschau stand={stand} anlage={anlage} geh={geh} />}
      {haus && <RaumListe stand={stand} anlage={anlage} offenId={gewaehlt} onWeg={() => setGewaehlt(null)} />}
      {BEREICHE3[bereich].gruppen.map(([titel, karte]) => {
        const teile = anlage.teile.filter((t) => t.art !== "raum" && karte.includes(ARTEN[t.art].bereich));
        return (
          teile.length > 0 && (
            <Karte key={titel} titel={titel} zusatz={String(teile.length)}>
              {teile.map((teil) => (
                <div key={teil.id} id={`teil-${teil.id}`}>
                  <Klappzeile
                    key={gewaehlt === teil.id ? "auf" : "zu"}
                    auf={gewaehlt === teil.id}
                    ruht={teil.status === "stillgelegt"}
                    name={teil.name}
                    neben={[
                      teil.name !== ARTEN[teil.art].l && ARTEN[teil.art].l,
                      teil.ziele.length > 0 &&
                        `${VERB[teil.art] ?? "liefert an"} ${teil.ziele.length > 3 ? `${teil.ziele.length} Ziele` : teil.ziele.map((z) => zielName(anlage, z.zu)).join(", ")}`,
                      messText(teil, daten),
                    ]
                      .filter(Boolean)
                      .join(", ")}
                    rechts={<Marken t={teil} />}
                  >
                    <Messwerte anlage={anlage} teil={teil} daten={daten} stand={stand} />
                    {daten.quellen && belegung(teil, daten.quellen).length > 0 && (
                      <h4 className="ui-zwischentitel">Angaben</h4>
                    )}
                    <TeilFormular
                      anlage={anlage}
                      teil={teil}
                      setze={stand.setze}
                      quellen={stand.quellen}
                      onWeg={() => setGewaehlt(null)}
                    />
                  </Klappzeile>
                </div>
              ))}
            </Karte>
          )
        );
      })}
      {!haus && !technikIn(anlage, bereich).length && (
        <Karte>
          <div className="ui-leer">
            Hier ist noch nichts eingetragen.{" "}
            <button type="button" className="ui-btn haupt" onClick={() => geh(erster(anlage, bereich))}>
              Geräte ankreuzen
            </button>
          </div>
        </Karte>
      )}
      {!haus && (
        <Karte titel="Etwas hinzufügen">
          <Hinzufuegen stand={stand} onNeu={waehle} arten={artenIn(bereich)} />
        </Karte>
      )}
    </>
  );
}

const artenIn = (b: Teilbereich): Art[] =>
  [...KACHELN.map((k) => k.art), "heizkreis", "zapfstellen"].filter(
    (x, i, l) => l.indexOf(x) === i && BEREICHE3[b].gruppen.some(([, g]) => g.includes(ARTEN[x as Art].bereich)),
  ) as Art[];

function Hinzufuegen({ stand, arten, onNeu }: { stand: AnlageStand; arten: Art[]; onNeu?: (id: string) => void }) {
  const optionen: Array<[string, string, (x: Anlage) => Anlage]> = [
    ...KACHELN.filter((k) => arten.includes(k.art)).map(
      (k) => [k.v, k.l, (x: Anlage) => plus(x, k)] as [string, string, (x: Anlage) => Anlage],
    ),
    ...(["heizkreis", "zapfstellen", "raum"] as Art[])
      .filter((x) => arten.includes(x))
      .map(
        (art) =>
          [art, ARTEN[art].l, (x: Anlage) => ({ ...x, teile: [...x.teile, neuesTeil(x, art)] })] as [
            string,
            string,
            (x: Anlage) => Anlage,
          ],
      ),
  ];

  if (!optionen.length) return null;
  return (
    <select
      className="ui-auswahl"
      aria-label="Gerät hinzufügen"
      value=""
      onChange={(ereignis) => {
        const gewaehlte = optionen.find(([v]) => v === ereignis.target.value);
        if (!gewaehlte) return;
        let id = "";
        stand.setze((x) => {
          const da = new Set(x.teile.map((t) => t.id));
          const n = gewaehlte[2](x);
          id = n.teile.find((t) => !da.has(t.id))?.id ?? "";
          return n;
        });

        if (id) onNeu?.(id);
      }}
    >
      <option value="">Hinzufügen …</option>
      {optionen.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}

function Abfrage({
  bereich,
  melde,
  s: stand,
  a: anlage,
  schritt,
  geh,
  gewaehlt,
  setGewaehlt,
  bestaetige,
}: Teilen & { schritt: Schritt; geh: (n: Schritt | null) => void }) {
  const schrittliste = schritte(anlage, bereich);
  const i = Math.max(0, schrittliste.indexOf(schritt));
  const hier = schrittliste[i];
  const teile = ARTEN_JE_SCHRITT[hier]
    ? anlage.teile.filter((t) => ARTEN_JE_SCHRITT[hier]!.includes(t.art) && t.status !== "stillgelegt")
    : [];
  const fehler = pruefe(anlage).some((b) => b.art === "fehler");
  const danach = ALLE[ALLE.indexOf(bereich) + 1];
  const waehle = (id: string) => {
    const baustein = anlage.teile.find((x) => x.id === id);
    const ziel =
      baustein &&
      (baustein.art === "raum"
        ? ("raeume" as Schritt)
        : schritte(anlage, bereichVon(baustein)).find((x) => ARTEN_JE_SCHRITT[x]?.includes(baustein.art)));
    if (ziel && ziel !== hier) geh(ziel);
    setGewaehlt(id);
    zeige(id);
  };

  return (
    <div className="er">
      <ol className="er-schritte" aria-label="Schritte">
        {schrittliste.map((schritt, nummer) => (
          <li key={schritt} className={`${nummer === i ? "jetzt" : ""}${fertig(anlage, schritt) ? " fertig" : ""}`}>
            <button
              type="button"
              aria-label={`${nummer + 1} ${nameVon(anlage, schritt)}${fertig(anlage, schritt) ? ", vollständig" : ""}`}
              aria-current={nummer === i ? "step" : undefined}
              onClick={() => geh(schritt)}
            >
              <b>{nummer + 1}</b>
              <span>{nameVon(anlage, schritt)}</span>
            </button>
          </li>
        ))}
      </ol>
      {(hier === "haus" || hier === "raeume" || hier === "grundriss") && fehltIm(anlage, hier).length > 0 && (
        <p className="ui-neben er-fehlt">
          {hier === "grundriss" ? "Noch nicht im Plan" : "Noch offen"}: {fehltIm(anlage, hier).join(", ")}.
        </p>
      )}
      {(hier === "waermeDa" || hier === "stromDa") && (
        <Karte
          titel="Was gibt es bei dir?"
          info={
            <p>
              Kreuze an, was im Haus steht, auch wenn FLUX es noch nicht messen kann. Mit Plus trägst du weitere Geräte
              derselben Art ein.
            </p>
          }
        >
          <Ankreuzen anlage={anlage} setze={stand.setze} bereiche={BEREICHE3[bereich].gruppen.flatMap(([, b]) => b)} />
        </Karte>
      )}
      {ARTEN_JE_SCHRITT[hier] && (
        <>
          <Karte titel={nameVon(anlage, hier)} zusatz={teile.length ? String(teile.length) : undefined}>
            {teile.map((teil) => {
              const auf = gewaehlt === teil.id || teile.length === 1;
              const offeneStellen = offen(anlage).filter((x) => x.teil.id === teil.id && !x.unbekannt).length;
              return (
                <div key={teil.id} id={`teil-${teil.id}`}>
                  <Klappzeile
                    key={auf ? "auf" : "zu"}
                    auf={auf}
                    name={teil.name}
                    neben={
                      [
                        teil.name !== ARTEN[teil.art].l && ARTEN[teil.art].l,
                        teil.ziele.length > 0 &&
                          `${VERB[teil.art] ?? "liefert an"} ${teil.ziele.length > 3 ? `${teil.ziele.length} Ziele` : teil.ziele.map((z) => zielName(anlage, z.zu)).join(", ")}`,
                        offeneStellen > 0 && `${offeneStellen} ${offeneStellen === 1 ? "Angabe" : "Angaben"} offen`,
                      ]
                        .filter(Boolean)
                        .join(", ") || "vollständig"
                    }
                    rechts={<Marken t={teil} />}
                  >
                    <TeilFormular
                      anlage={anlage}
                      teil={teil}
                      setze={stand.setze}
                      quellen={stand.quellen}
                      onWeg={() => setGewaehlt(null)}
                    />
                  </Klappzeile>
                </div>
              );
            })}
            <div className="ui-abstand">
              <Hinzufuegen
                stand={stand}
                arten={ARTEN_JE_SCHRITT[hier]!}
                onNeu={(id) => {
                  setGewaehlt(id);
                  zeige(id);
                }}
              />
            </div>
          </Karte>
          <Befunde anlage={anlage} nurTeile={new Set(teile.map((t) => t.id))} />
        </>
      )}
      {hier === "erzeugung" && <PvOhneEintrag stand={stand} onNeu={waehle} />}
      {hier === "raeume" && <RaeumeSchritt stand={stand} anlage={anlage} />}
      {hier === "grundriss" && <HausAnsichten stand={stand} anlage={anlage} melde={melde} geh={geh} />}
      {hier === "haus" && <HausSchritt stand={stand} anlage={anlage} melde={melde} />}
      {(hier === "speicher" || hier === "verteilung") &&
        konkurrenz(anlage)
          .filter((k) => imSpeicher(anlage, k.zu) === (hier === "speicher"))
          .map((konflikt) => {
            const folge = konflikt.von.map((t) => t.id);
            const gesetzt = konflikt.von.every((t) => t.ziele.find((z) => z.zu === konflikt.zu)?.rang != null);
            const tausche = (n: number, d: number) => {
              const f = [...folge];
              [f[n], f[n + d]] = [f[n + d], f[n]];
              stand.setze((x) => setzeRang(x, konflikt.zu, f));
            };

            return (
              <Karte
                key={konflikt.zu}
                titel={`Wer versorgt „${zielName(anlage, konflikt.zu)}“ zuerst?`}
                info={<p>Oben steht, was bevorzugt läuft. Was darunter steht, springt ein, wenn es nicht reicht.</p>}
              >
                {konflikt.von.map((teil, nummer) => (
                  <div key={teil.id} className="ui-wahlzeile">
                    <div>
                      <b>{nummer + 1}.</b> {teil.name}
                    </div>
                    <div className="ui-reihe">
                      <button
                        type="button"
                        className="ui-btn ui-btn-quad"
                        aria-label={`${teil.name} nach oben`}
                        disabled={!nummer}
                        onClick={() => tausche(nummer, -1)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="ui-btn ui-btn-quad"
                        aria-label={`${teil.name} nach unten`}
                        disabled={nummer === konflikt.von.length - 1}
                        onClick={() => tausche(nummer, 1)}
                      >
                        ↓
                      </button>
                    </div>
                  </div>
                ))}
                {!gesetzt && (
                  <button
                    type="button"
                    className="ui-btn haupt ui-abstand"
                    onClick={() => stand.setze((x) => setzeRang(x, konflikt.zu, folge))}
                  >
                    Diese Reihenfolge stimmt
                  </button>
                )}
              </Karte>
            );
          })}
      {hier === "pruefen" && (
        <>
          <Befunde anlage={anlage} onWahl={waehle} />
          <SchemaKlapp anlage={anlage} gewaehlt={gewaehlt} onWahl={waehle} />
          <Karte titel={fehler ? "Noch nicht ganz fertig" : "Stimmt das so?"}>
            <p>
              {fehler
                ? "Behebe zuerst die Punkte mit „Passt nicht“. Dein Stand ist gespeichert, du kannst jederzeit weitermachen."
                : "Vergleiche das Schema mit deiner Technik. Offene Angaben kannst du später nachtragen."}
            </p>
            <button
              type="button"
              className="ui-btn haupt ui-abstand"
              disabled={fehler || !anlage.teile.length}
              onClick={bestaetige}
            >
              Anlage bestätigen
            </button>
          </Karte>
        </>
      )}
      {bereich !== "gebaeude" && hier !== "pruefen" && (
        <SchemaKlapp art={bereich} anlage={anlage} gewaehlt={gewaehlt} onWahl={waehle} />
      )}
      <div className="ui-reihe er-nav">
        {i > 0 && (
          <button type="button" className="ui-btn" onClick={() => geh(schrittliste[i - 1])}>
            Zurück
          </button>
        )}
        {i < schrittliste.length - 1 ? (
          <button type="button" className="ui-btn haupt" onClick={() => geh(schrittliste[i + 1])}>
            Weiter
          </button>
        ) : (
          danach && (
            <button type="button" className="ui-btn haupt" onClick={() => geh(BEREICHE3[danach].schritte[0])}>
              Weiter zu {BEREICHE3[danach].l}
            </button>
          )
        )}
      </div>
    </div>
  );
}
