// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Wie ist das Haus gebaut, was steht darin, und wie ist es verbunden? Alles, was fest ist: Gebäude, Räume, Technik.
// Drei Bereiche, jeder mit eigener Übersicht und wenigen Schritten: das Gebäude, alles mit Wärme und Wasser, alles mit
// Strom. Wärme- und Stromschema stehen bei ihrem Bereich und wachsen mit. Jede Änderung ist sofort gespeichert,
// abbrechen geht jederzeit.

import { useCallback, useEffect, useState } from "react";
import { Ankreuzen, Marke, TeilFormular } from "./AnlageTeile";
import { fehltIm } from "./anlage/schrittstand";
import { nimmWeiter } from "./einrichtungStart";
import { speicherName } from "./anlage/schema";
import { SchemaKlapp } from "./AnlagenSchema";
import { useAnlage, type AnlageStand } from "./anlageStand";
import { HausSchritt, HausUebersicht } from "./AnlageHaus";
import { HausAnsichten, HausVorschau } from "./HausAnsichten";
import { PvOhneEintrag } from "./AnlagePv";
import { FehlendeWerte, messText, Messwerte, useMessdaten } from "./AnlageMesswerte";
import { RaeumeSchritt, RaumListe, useRaumVorschlaege } from "./AnlageRaeume";
import { belegung } from "./anlage/messstellen";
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
} from "./anlage/modell";
import { Hinweisbox, Karte, Klappzeile, Meldung, Seite, type Rueckmeldung } from "./ui/Bausteine";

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

const IN: Partial<Record<Schritt, Art[]>> = {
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
const imSpeicher = (a: Anlage, id: string) => a.teile.some((t) => t.id === id && IN.speicher!.includes(t.art));

const schritte = (a: Anlage, b: Teilbereich): Schritt[] =>
  BEREICHE3[b].schritte.filter(
    (s) =>
      !IN[s] ||
      a.teile.some((t) => IN[s]!.includes(t.art)) ||
      (s === "verteilung" && konkurrenz(a).some((k) => !imSpeicher(a, k.zu))),
  );

// Ist in diesem Schritt alles beantwortet? Danach richtet sich der Haken und wo es nach den Ersten Schritten
// weitergeht.
function fertig(a: Anlage, s: Schritt): boolean {
  if (s === "haus" || s === "raeume" || s === "grundriss") return !fehltIm(a, s).length;
  if (s === "waermeDa" || s === "stromDa") return technikIn(a, bereichDes(s)).length > 0;
  if (s === "pruefen") return a.bestaetigt;
  const ids = new Set(a.teile.filter((t) => IN[s]!.includes(t.art) && t.status !== "stillgelegt").map((t) => t.id));
  const rang =
    (s === "speicher" || s === "verteilung") &&
    konkurrenz(a).some(
      (k) =>
        imSpeicher(a, k.zu) === (s === "speicher") &&
        !k.von.every((t) => t.ziele.find((z) => z.zu === k.zu)?.rang != null),
    );

  return (
    !rang &&
    !offen(a).some((x) => ids.has(x.teil.id) && !x.unbekannt) &&
    !pruefe(a).some((b) => b.teil && ids.has(b.teil))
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
  const s = useAnlage();
  const { a } = s;
  const [schritt, setSchritt] = useState<Schritt | null>(null);
  const [bereich, setBereich] = useState<Teilbereich>(zuletzt);
  const [gewaehlt, setGewaehlt] = useState<string | null>(null);
  const [m, setM] = useState<Rueckmeldung | null>(null);
  const zu = useCallback(() => setM(null), []);
  const leer = !!a && !a.teile.length && !Object.keys(a.gebaeude).length;
  useEffect(() => {
    if (leer) geh("haus");
  }, [leer]);
  const [weiter] = useState(nimmWeiter);
  const los = !!a && weiter;
  useEffect(() => {
    if (los) geh(ersterImGanzen(a!));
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
    setSchritt(schritt ? erster(a!, b) : null);
  };

  // Ein Gerät öffnen, auch wenn es in einem anderen Bereich steht.
  const waehle = (id: string | null) => {
    const t = id && a?.teile.find((x) => x.id === id);
    if (t && bereichVon(t) !== bereich) {
      nimm(bereichVon(t));
      if (schritt) setSchritt(schritte(a!, bereichVon(t)).find((x) => IN[x]?.includes(t.art)) ?? null);
    }
    setGewaehlt(id);
  };

  const bestaetige = async () => {
    const r = await s.bestaetige();
    setM(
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
        a && (
          <>
            <span className="ui-neben an-status" role="status">
              {s.status === "speichert" ? "Wird gespeichert …" : s.status === "gespeichert" ? "Gespeichert" : ""}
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
                className={`ui-btn${a.bestaetigt ? "" : " haupt"}`}
                onClick={() => geh(erster(a, bereich))}
              >
                {a.bestaetigt ? "Abfrage öffnen" : "Schritt für Schritt prüfen"}
              </button>
            )}
          </>
        )
      }
    >
      {s.fehler && (
        <Hinweisbox art="fehler">
          Die Anlage konnte nicht geladen werden.{" "}
          <button type="button" className="ui-btn" onClick={s.lade}>
            Erneut versuchen
          </button>
        </Hinweisbox>
      )}
      {s.status === "fehler" && (
        <Hinweisbox art="fehler">
          Die letzte Änderung ist nicht gespeichert.{" "}
          <button type="button" className="ui-btn" onClick={() => s.setze((x) => ({ ...x }))}>
            Noch einmal speichern
          </button>
        </Hinweisbox>
      )}
      {a && (
        <nav className="an-bereiche" aria-label="Bereich">
          {ALLE.map((b) => {
            const l = schritte(a, b).filter((x) => x !== "pruefen");
            const da = l.filter((x) => fertig(a, x)).length;
            return (
              <button
                key={b}
                type="button"
                aria-current={b === bereich ? "page" : undefined}
                onClick={() => wechsle(b)}
              >
                <b>{BEREICHE3[b].l}</b>
                <span className="ui-neben">
                  {da === l.length ? "vollständig" : `${da} von ${l.length} vollständig`}
                </span>
              </button>
            );
          })}
        </nav>
      )}
      {!a ? (
        !s.fehler && (
          <Karte>
            <div className="ui-leer">Wird geladen …</div>
          </Karte>
        )
      ) : schritt ? (
        <Abfrage
          melde={setM}
          s={s}
          a={a}
          bereich={bereich}
          schritt={schritt}
          geh={geh}
          gewaehlt={gewaehlt}
          setGewaehlt={waehle}
          bestaetige={bestaetige}
        />
      ) : (
        <Uebersicht
          melde={setM}
          s={s}
          a={a}
          bereich={bereich}
          gewaehlt={gewaehlt}
          setGewaehlt={waehle}
          bestaetige={bestaetige}
          geh={geh}
        />
      )}
      <Meldung m={m} onZu={zu} />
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
  a,
  onWahl,
  nurTeile,
  wenn,
}: {
  a: Anlage;
  onWahl?: (id: string) => void;
  nurTeile?: Set<string>;
  wenn?: (teil?: string) => boolean;
}) {
  const l = pruefe(a).filter((b) => (!nurTeile || (b.teil && nurTeile.has(b.teil))) && (!wenn || wenn(b.teil)));
  if (!l.length) return null;
  return (
    <Karte titel={nurTeile ? "Noch offen" : "Was noch fehlt"}>
      {l.map((b) => (
        <div key={`${b.teil}${b.text}`} className="an-befund">
          <div>
            <b className={b.art === "fehler" ? "ui-schlecht" : undefined}>
              {b.art === "fehler" ? "Passt nicht: " : ""}
            </b>
            {b.text}
            {b.auswege && <div className="ui-neben">Möglich sind: {b.auswege.join(", ")}.</div>}
          </div>
          {b.teil && onWahl && a.teile.some((t) => t.id === b.teil) && (
            <button type="button" className="ui-btn" onClick={() => onWahl(b.teil!)}>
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
function Neue({ s, a }: { s: AnlageStand; a: Anlage }) {
  const [wahl, setWahl] = useState<Record<string, string>>({});
  if (!s.neu.length) return null;
  const passend = (n: Vorschlag) => aktiv(a).filter((t) => t.art === n.art && !t.quellen?.length);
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
      {s.neu.map((n) => (
        <div key={n.id} className="ui-wahlzeile">
          <div>
            <b>{n.name}</b>
            <div className="ui-neben">
              {[
                ARTEN[n.art].l,
                n.quellen!.length > 1 &&
                  `${n.quellen!.length} Quellen: ${n.quellen!.map((q) => s.quellen.find((x) => x.id === q)?.label ?? q).join(", ")}`,
                n.von?.length && `lädt aus ${n.von.map((v) => a.teile.find((t) => t.id === v)?.name).join(", ")}`,
                n.inaktiv && "gerade nicht aktiv",
              ]
                .filter(Boolean)
                .join(", ")}
            </div>
          </div>
          <div className="ui-reihe">
            <select
              className="ui-auswahl"
              aria-label={`Was ist ${n.name}?`}
              value={jetzt(n)}
              onChange={(e) => setWahl({ ...wahl, [n.id]: e.target.value })}
            >
              <option value="">ein weiteres Gerät</option>
              {passend(n).map((t) => (
                <option key={t.id} value={t.id}>
                  das eingetragene Gerät „{t.name}“
                </option>
              ))}
            </select>
            <button
              type="button"
              className="ui-btn haupt"
              onClick={() => s.setze((x) => nimmAuf(x, n, jetzt(n) || undefined))}
            >
              Übernehmen
            </button>
            <button
              type="button"
              className="ui-btn"
              onClick={() => s.setze((x) => ({ ...x, verworfen: [...x.verworfen, ...(n.quellen ?? [])] }))}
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
function RaeumeHinweis({ a, geh }: { a: Anlage; geh: (n: Schritt | null) => void }) {
  const n = useRaumVorschlaege(a).offen.filter((r) => r.geraete.length).length;
  if (!n) return null;
  return (
    <Karte titel="Räume">
      <div className="ui-wahlzeile">
        <div>
          {n === 1
            ? "Für einen weiteren Raum"
            : `Für ${n}${a.teile.some((t) => t.art === "raum") ? " weitere" : ""} Räume`}{" "}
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
  s,
  a,
  gewaehlt,
  setGewaehlt,
  bestaetige,
  geh,
}: Teilen & { geh: (n: Schritt | null) => void }) {
  const d = useMessdaten();
  const waehle = (id: string) => {
    setGewaehlt(id);
    zeige(id);
  };
  const hier = (id?: string) => {
    const t = a.teile.find((x) => x.id === id);
    return t ? bereichVon(t) === bereich : bereich === "gebaeude";
  };
  const fehler = pruefe(a).some((b) => b.art === "fehler");
  const luecken = offen(a).filter((x) => hier(x.teil.id));
  const haus = bereich === "gebaeude";
  return (
    <>
      {!a.bestaetigt && (
        <Hinweisbox>
          {!s.gespeichert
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
      {!haus && <SchemaKlapp art={bereich} a={a} gewaehlt={gewaehlt} onWahl={waehle} />}
      <Neue s={s} a={a} />
      {bereich === "strom" && <PvOhneEintrag s={s} onNeu={waehle} />}
      {haus && <RaeumeHinweis a={a} geh={geh} />}
      <Befunde a={a} onWahl={waehle} wenn={hier} />
      <FehlendeWerte a={a} d={d} onWahl={waehle} wenn={hier} />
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
          {luecken.map(({ teil: t, feld, unbekannt }) => (
            <div key={t.id + feld.k} className="ui-posten an-befund">
              <div>
                {t.name}: {feld.l.replace(/\?$/, "")}
                {unbekannt && <span className="ui-neben">bisher unbekannt</span>}
              </div>
              <button type="button" className="ui-btn" onClick={() => waehle(t.id)}>
                Bearbeiten
              </button>
            </div>
          ))}
        </Karte>
      )}
      {haus && <HausUebersicht s={s} a={a} melde={melde} />}
      {haus && <HausVorschau s={s} a={a} geh={geh} />}
      {haus && <RaumListe s={s} a={a} offenId={gewaehlt} onWeg={() => setGewaehlt(null)} />}
      {BEREICHE3[bereich].gruppen.map(([titel, b]) => {
        const l = a.teile.filter((t) => t.art !== "raum" && b.includes(ARTEN[t.art].bereich));
        return (
          l.length > 0 && (
            <Karte key={titel} titel={titel} zusatz={String(l.length)}>
              {l.map((t) => (
                <div key={t.id} id={`teil-${t.id}`}>
                  <Klappzeile
                    key={gewaehlt === t.id ? "auf" : "zu"}
                    auf={gewaehlt === t.id}
                    ruht={t.status === "stillgelegt"}
                    name={t.name}
                    neben={[
                      t.name !== ARTEN[t.art].l && ARTEN[t.art].l,
                      t.ziele.length > 0 &&
                        `${VERB[t.art] ?? "liefert an"} ${t.ziele.length > 3 ? `${t.ziele.length} Ziele` : t.ziele.map((z) => zielName(a, z.zu)).join(", ")}`,
                      messText(t, d),
                    ]
                      .filter(Boolean)
                      .join(", ")}
                    rechts={<Marken t={t} />}
                  >
                    <Messwerte a={a} t={t} d={d} s={s} />
                    {d.quellen && belegung(t, d.quellen).length > 0 && <h4 className="ui-zwischentitel">Angaben</h4>}
                    <TeilFormular a={a} t={t} setze={s.setze} quellen={s.quellen} onWeg={() => setGewaehlt(null)} />
                  </Klappzeile>
                </div>
              ))}
            </Karte>
          )
        );
      })}
      {!haus && !technikIn(a, bereich).length && (
        <Karte>
          <div className="ui-leer">
            Hier ist noch nichts eingetragen.{" "}
            <button type="button" className="ui-btn haupt" onClick={() => geh(erster(a, bereich))}>
              Geräte ankreuzen
            </button>
          </div>
        </Karte>
      )}
      {!haus && (
        <Karte titel="Etwas hinzufügen">
          <Hinzufuegen s={s} onNeu={waehle} arten={artenIn(bereich)} />
        </Karte>
      )}
    </>
  );
}

const artenIn = (b: Teilbereich): Art[] =>
  [...KACHELN.map((k) => k.art), "heizkreis", "zapfstellen"].filter(
    (x, i, l) => l.indexOf(x) === i && BEREICHE3[b].gruppen.some(([, g]) => g.includes(ARTEN[x as Art].bereich)),
  ) as Art[];

function Hinzufuegen({ s, arten, onNeu }: { s: AnlageStand; arten: Art[]; onNeu?: (id: string) => void }) {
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
      onChange={(e) => {
        const o = optionen.find(([v]) => v === e.target.value);
        if (!o) return;
        let id = "";
        s.setze((x) => {
          const da = new Set(x.teile.map((t) => t.id));
          const n = o[2](x);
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
  s,
  a,
  schritt,
  geh,
  gewaehlt,
  setGewaehlt,
  bestaetige,
}: Teilen & { schritt: Schritt; geh: (n: Schritt | null) => void }) {
  const l = schritte(a, bereich);
  const i = Math.max(0, l.indexOf(schritt));
  const hier = l[i];
  const teile = IN[hier] ? a.teile.filter((t) => IN[hier]!.includes(t.art) && t.status !== "stillgelegt") : [];
  const fehler = pruefe(a).some((b) => b.art === "fehler");
  const danach = ALLE[ALLE.indexOf(bereich) + 1];
  const waehle = (id: string) => {
    const t = a.teile.find((x) => x.id === id);
    const ziel =
      t && (t.art === "raum" ? ("raeume" as Schritt) : schritte(a, bereichVon(t)).find((x) => IN[x]?.includes(t.art)));
    if (ziel && ziel !== hier) geh(ziel);
    setGewaehlt(id);
    zeige(id);
  };

  return (
    <div className="er">
      <ol className="er-schritte" aria-label="Schritte">
        {l.map((x, n) => (
          <li key={x} className={`${n === i ? "jetzt" : ""}${fertig(a, x) ? " fertig" : ""}`}>
            <button
              type="button"
              aria-label={`${n + 1} ${nameVon(a, x)}${fertig(a, x) ? ", vollständig" : ""}`}
              aria-current={n === i ? "step" : undefined}
              onClick={() => geh(x)}
            >
              <b>{n + 1}</b>
              <span>{nameVon(a, x)}</span>
            </button>
          </li>
        ))}
      </ol>
      {(hier === "haus" || hier === "raeume" || hier === "grundriss") && fehltIm(a, hier).length > 0 && (
        <p className="ui-neben er-fehlt">
          {hier === "grundriss" ? "Noch nicht im Plan" : "Noch offen"}: {fehltIm(a, hier).join(", ")}.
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
          <Ankreuzen a={a} setze={s.setze} bereiche={BEREICHE3[bereich].gruppen.flatMap(([, b]) => b)} />
        </Karte>
      )}
      {IN[hier] && (
        <>
          <Karte titel={nameVon(a, hier)} zusatz={teile.length ? String(teile.length) : undefined}>
            {teile.map((t) => {
              const auf = gewaehlt === t.id || teile.length === 1;
              const n = offen(a).filter((x) => x.teil.id === t.id && !x.unbekannt).length;
              return (
                <div key={t.id} id={`teil-${t.id}`}>
                  <Klappzeile
                    key={auf ? "auf" : "zu"}
                    auf={auf}
                    name={t.name}
                    neben={
                      [
                        t.name !== ARTEN[t.art].l && ARTEN[t.art].l,
                        t.ziele.length > 0 &&
                          `${VERB[t.art] ?? "liefert an"} ${t.ziele.length > 3 ? `${t.ziele.length} Ziele` : t.ziele.map((z) => zielName(a, z.zu)).join(", ")}`,
                        n > 0 && `${n} ${n === 1 ? "Angabe" : "Angaben"} offen`,
                      ]
                        .filter(Boolean)
                        .join(", ") || "vollständig"
                    }
                    rechts={<Marken t={t} />}
                  >
                    <TeilFormular a={a} t={t} setze={s.setze} quellen={s.quellen} onWeg={() => setGewaehlt(null)} />
                  </Klappzeile>
                </div>
              );
            })}
            <div className="ui-abstand">
              <Hinzufuegen
                s={s}
                arten={IN[hier]!}
                onNeu={(id) => {
                  setGewaehlt(id);
                  zeige(id);
                }}
              />
            </div>
          </Karte>
          <Befunde a={a} nurTeile={new Set(teile.map((t) => t.id))} />
        </>
      )}
      {hier === "erzeugung" && <PvOhneEintrag s={s} onNeu={waehle} />}
      {hier === "raeume" && <RaeumeSchritt s={s} a={a} />}
      {hier === "grundriss" && <HausAnsichten s={s} a={a} melde={melde} geh={geh} />}
      {hier === "haus" && <HausSchritt s={s} a={a} melde={melde} />}
      {(hier === "speicher" || hier === "verteilung") &&
        konkurrenz(a)
          .filter((k) => imSpeicher(a, k.zu) === (hier === "speicher"))
          .map((k) => {
            const folge = k.von.map((t) => t.id);
            const gesetzt = k.von.every((t) => t.ziele.find((z) => z.zu === k.zu)?.rang != null);
            const tausche = (n: number, d: number) => {
              const f = [...folge];
              [f[n], f[n + d]] = [f[n + d], f[n]];
              s.setze((x) => setzeRang(x, k.zu, f));
            };

            return (
              <Karte
                key={k.zu}
                titel={`Wer versorgt „${zielName(a, k.zu)}“ zuerst?`}
                info={<p>Oben steht, was bevorzugt läuft. Was darunter steht, springt ein, wenn es nicht reicht.</p>}
              >
                {k.von.map((t, n) => (
                  <div key={t.id} className="ui-wahlzeile">
                    <div>
                      <b>{n + 1}.</b> {t.name}
                    </div>
                    <div className="ui-reihe">
                      <button
                        type="button"
                        className="ui-btn ui-btn-quad"
                        aria-label={`${t.name} nach oben`}
                        disabled={!n}
                        onClick={() => tausche(n, -1)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="ui-btn ui-btn-quad"
                        aria-label={`${t.name} nach unten`}
                        disabled={n === k.von.length - 1}
                        onClick={() => tausche(n, 1)}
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
                    onClick={() => s.setze((x) => setzeRang(x, k.zu, folge))}
                  >
                    Diese Reihenfolge stimmt
                  </button>
                )}
              </Karte>
            );
          })}
      {hier === "pruefen" && (
        <>
          <Befunde a={a} onWahl={waehle} />
          <SchemaKlapp a={a} gewaehlt={gewaehlt} onWahl={waehle} />
          <Karte titel={fehler ? "Noch nicht ganz fertig" : "Stimmt das so?"}>
            <p>
              {fehler
                ? "Behebe zuerst die Punkte mit „Passt nicht“. Dein Stand ist gespeichert, du kannst jederzeit weitermachen."
                : "Vergleiche das Schema mit deiner Technik. Offene Angaben kannst du später nachtragen."}
            </p>
            <button
              type="button"
              className="ui-btn haupt ui-abstand"
              disabled={fehler || !a.teile.length}
              onClick={bestaetige}
            >
              Anlage bestätigen
            </button>
          </Karte>
        </>
      )}
      {bereich !== "gebaeude" && hier !== "pruefen" && (
        <SchemaKlapp art={bereich} a={a} gewaehlt={gewaehlt} onWahl={waehle} />
      )}
      <div className="ui-reihe er-nav">
        {i > 0 && (
          <button type="button" className="ui-btn" onClick={() => geh(l[i - 1])}>
            Zurück
          </button>
        )}
        {i < l.length - 1 ? (
          <button type="button" className="ui-btn haupt" onClick={() => geh(l[i + 1])}>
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
