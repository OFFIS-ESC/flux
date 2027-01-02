// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Bedienelemente rund um den Grundriss: Werkzeuge, Arbeitsschritte, Maße des gewählten Raums und die Übernahme in die Heizlast.
import { useState } from "react";
import {
  type WandTeil,
  type PlanErgebnis,
  drehe,
  winkelVon,
  flaecheVon,
  rahmen,
  seite,
  setzeSeite,
  teileSeite,
  type PlanBild,
  type PlanFlaeche,
  type PlanRaum,
  type Punkt,
} from "../../../server/src/gemeinsam/anlage/grundriss";
import { FLAECHEN, GRENZEN, RICHTUNGEN, richtungVon } from "../../../server/src/gemeinsam/anlage/huelle";
import { aendere, wertText, type Anlage, type Teil } from "../../../server/src/gemeinsam/anlage/modell";
import { Hinweisbox, Karte, Klappzeile } from "../ui/Bausteine";
import { DateiWahl, Feld, ZahlFeld } from "../ui/Formular";
import { zahlText } from "../ui/chartUtils";
import { FELD, type Modus } from "./GrundrissZeichnung";
import type { AnlageStand } from "./anlageStand";
import { entferneBauplan } from "./bauplan";

export const FOLGE = FELD.optionen!.map(([k]) => k);

const text = (f: PlanFlaeche) =>
  `${FLAECHEN[f.art].l}${f.azimut != null ? ` nach ${RICHTUNGEN.find(([k]) => k === richtungVon(f.azimut!))![1]}` : ""}${f.grenzt !== "aussen" ? ` (${GRENZEN[f.grenzt]})` : ""}`;

// Erklärung hinter dem Info-Zeichen: So entsteht ein Grundriss.
export function GrundrissHilfe() {
  return (
    <>
      <p>
        Hast du einen Bauplan? Lade ihn als Foto, Scan oder PDF. Dann zeigst du FLUX eine Strecke, deren Länge du
        kennst, und ziehst die Räume darüber auf. Fotografiere möglichst gerade von oben. Das Bild bleibt auf deinem
        eigenen Rechner.
      </p>
      <p>
        Ohne Bauplan fügst du die Räume hinzu, tippst die Seitenlängen ein und ziehst sie an ihren Platz. Wände rasten
        aneinander ein, eine gestrichelte Linie zeigt, woran.
      </p>
      <p>
        Die Farben zeigen, wie FLUX den Plan liest: Außenwände sind blau, Wände zwischen beheizten Räumen dünn und grau.
        Ist eine Innenwand blau, liegen die Räume zu weit auseinander.
      </p>
      <p>
        Für einen Raum in L-Form teile eine Wand, dann lässt sich die eine Hälfte verschieben. Steht ein Gebäudeteil
        schräg, etwa eine Garage, drehst du ihn am runden Pfeil. Das Geschoss darunter siehst du gestrichelt, im
        untersten das darüber. Die Geschosse müssen übereinander liegen, sonst hält FLUX den Boden für Erdreich. Mit
        „Geschoss ausrichten“ verschiebst du alle Räume samt Bauplan auf einmal.
      </p>
      <p>
        FLUX erkennt daraus Außenwände mit Richtung, Böden, Decken und Dach. In die Heizlast gehen sie erst ein, wenn du
        sie unten übernimmst.
      </p>
    </>
  );
}

// Zeile über dem Plan: Bauplan laden, Maßstab, Geschoss hinzufügen und Vergrößern.
export function GrundrissWerkzeuge({
  modus,
  laedt,
  bild,
  lade,
  hier,
  unten,
  setWahl,
  setModus,
  blass,
  setBlass,
  stoecke,
  setExtra,
  extra,
  geschoss,
  setGeschoss,
  zoom,
  setZoom,
  setMitte,
  sichtfeld,
}: {
  modus: Modus | null;
  laedt: boolean;
  bild: PlanBild | undefined;
  lade: (datei: File) => Promise<void>;
  hier: PlanRaum[];
  unten: PlanRaum[];
  setWahl: React.Dispatch<React.SetStateAction<string | null>>;
  setModus: React.Dispatch<React.SetStateAction<Modus | null>>;
  blass: boolean;
  setBlass: React.Dispatch<React.SetStateAction<boolean>>;
  stoecke: string[];
  setExtra: React.Dispatch<React.SetStateAction<string[]>>;
  extra: string[];
  geschoss: string;
  setGeschoss: React.Dispatch<React.SetStateAction<string | null>>;
  zoom: number;
  setZoom: React.Dispatch<React.SetStateAction<number>>;
  setMitte: React.Dispatch<React.SetStateAction<Punkt | null>>;
  sichtfeld: { x: number; y: number; b: number; h: number };
}) {
  return (
    <div className="ui-reihe ui-abstand">
      {!modus && (
        <>
          <DateiWahl
            label={laedt ? "Wird gelesen …" : bild ? "Anderer Bauplan" : "Bauplan laden"}
            art="image/*,application/pdf"
            disabled={laedt}
            onDatei={(d) => void lade(d)}
          />
          {hier.length > 0 && unten.length > 0 && (
            <button
              type="button"
              className="ui-btn"
              onClick={() => {
                setWahl(null);
                setModus({ art: "geschoss" });
              }}
            >
              Geschoss ausrichten
            </button>
          )}
          {bild && (
            <>
              <button
                type="button"
                className="ui-btn"
                onClick={() => {
                  setWahl(null);
                  setModus({ art: "mass", p: [] });
                }}
              >
                Maßstab
              </button>
              <button
                type="button"
                className="ui-btn"
                onClick={() => {
                  setWahl(null);
                  setModus({ art: "bild" });
                }}
              >
                Bild verschieben
              </button>
              <button type="button" className="ui-btn" aria-pressed={blass} onClick={() => setBlass(!blass)}>
                {blass ? "Bild zeigen" : "Bild ausblenden"}
              </button>
            </>
          )}
          {stoecke.length < FOLGE.length && (
            <select
              className="ui-auswahl"
              aria-label="Geschoss hinzufügen"
              value=""
              onChange={(e) => {
                if (e.target.value) {
                  setExtra([...extra, geschoss, e.target.value]);
                  setGeschoss(e.target.value);
                  setWahl(null);
                }
              }}
            >
              <option value="">Geschoss hinzufügen …</option>
              {FOLGE.filter((g) => !stoecke.includes(g)).map((g) => (
                <option key={g} value={g}>
                  {wertText(FELD, g)}
                </option>
              ))}
            </select>
          )}
        </>
      )}
      <span className="ui-reihe gr-zoom">
        <button
          type="button"
          className="ui-btn ui-btn-quad"
          aria-label="Kleiner"
          disabled={zoom <= 1}
          onClick={() => {
            const z = Math.max(1, zoom / 1.5);
            setZoom(z < 1.1 ? 1 : z);
            if (z < 1.1) setMitte(null);
          }}
        >
          −
        </button>
        <button
          type="button"
          className="ui-btn ui-btn-quad"
          aria-label="Größer"
          disabled={zoom > 7}
          onClick={() => {
            setMitte([sichtfeld.x + sichtfeld.b / 2, sichtfeld.y + sichtfeld.h / 2]);
            setZoom(zoom * 1.5);
          }}
        >
          +
        </button>
      </span>
    </div>
  );
}

// Anweisung zum laufenden Arbeitsschritt.
function Anweisung({
  modus,
  bezugG,
  unten,
  hier,
}: {
  modus: Modus;
  bezugG: string | undefined;
  unten: PlanRaum[];
  hier: PlanRaum[];
}) {
  return (
    <div>
      {modus.art === "neu" ? (
        <>
          Ziehe <b>{modus.name}</b> im Plan auf: Finger auf eine Ecke setzen und zur gegenüberliegenden ziehen.
          Verwinkelte Räume passt du danach an.
        </>
      ) : modus.art === "geschoss" ? (
        <>
          Schiebe das ganze Geschoss, bis Treppe und Außenwände über dem gestrichelten liegen:{" "}
          <b>{wertText(FELD, bezugG)}</b>. Räume und Bauplan wandern zusammen.
        </>
      ) : modus.art === "bild" ? (
        <>
          {unten.length ? (
            <>
              Ziehe das Bild so, dass Treppe und Außenwände über dem gestrichelten Geschoss liegen:{" "}
              <b>{wertText(FELD, bezugG)}</b>.
            </>
          ) : (
            <>Ziehe das Bild an die richtige Stelle.</>
          )}
          {hier.length > 0 && " Gezeichnete Räume bleiben dabei stehen."}
        </>
      ) : modus.p.length < 2 ? (
        <>
          Tippe{" "}
          {modus.p.length
            ? "das andere Ende der Strecke an"
            : "zwei Punkte an, deren Abstand du kennst. Am besten eine ganze Hauswand oder eine Maßkette"}
          .
        </>
      ) : (
        <>Schiebe die Punkte genau an ihre Stelle und trage die Länge ein.</>
      )}
    </div>
  );
}

// Was gerade zu tun ist, etwa Maßstab setzen oder Bild verschieben, mit den Knöpfen dazu.
export function Arbeitsschritt({
  modus,
  bezugG,
  unten,
  hier,
  messbar,
  nimmMass,
  meter,
  setMeter,
  richteAus,
  setModus,
  bild,
  setzeBild,
  geschoss,
}: {
  modus: Modus;
  bezugG: string | undefined;
  unten: PlanRaum[];
  hier: PlanRaum[];
  messbar: boolean;
  nimmMass: () => void;
  meter: number | "";
  setMeter: React.Dispatch<React.SetStateAction<number | "">>;
  richteAus: () => void;
  setModus: React.Dispatch<React.SetStateAction<Modus | null>>;
  bild: PlanBild | undefined;
  setzeBild: (b: PlanBild | null) => void;
  geschoss: string;
}) {
  return (
    <div className="gr-modus" role="status">
      <Anweisung modus={modus} bezugG={bezugG} unten={unten} hier={hier} />
      <div className="ui-reihe">
        {messbar && (
          <div
            onKeyDown={(e) => {
              if (e.key === "Enter") nimmMass();
            }}
          >
            <ZahlFeld label="Länge in Wirklichkeit" einheit="m" min={0.2} max={200} wert={meter} onChange={setMeter} />
          </div>
        )}
        {messbar && (
          <button type="button" className="ui-btn haupt" disabled={!meter} onClick={nimmMass}>
            Maßstab übernehmen
          </button>
        )}
        {modus.art === "geschoss" && (
          <button type="button" className="ui-btn haupt" onClick={richteAus}>
            Automatisch ausrichten
          </button>
        )}
        <button type="button" className="ui-btn" onClick={() => setModus(null)}>
          {modus.art === "bild" || modus.art === "geschoss" ? "Fertig" : "Abbrechen"}
        </button>
      </div>
      {modus.art === "bild" && bild && (
        <div className="ui-reihe">
          <button type="button" className="ui-btn" onClick={() => setzeBild({ ...bild, dreh: (bild.dreh + 90) % 360 })}>
            Um 90° drehen
          </button>
          <div>
            <ZahlFeld
              label="Fein drehen"
              einheit="°"
              min={-360}
              max={360}
              wert={bild.dreh}
              onChange={(x) => setzeBild({ ...bild, dreh: x === "" ? 0 : x })}
            />
          </div>
          <button
            type="button"
            className="ui-btn gefahr"
            onClick={() => {
              if (window.confirm("Den Bauplan dieses Geschosses entfernen? Die gezeichneten Räume bleiben.")) {
                setzeBild(null);
                setModus(null);
                void entferneBauplan(geschoss);
              }
            }}
          >
            Bauplan entfernen
          </button>
        </div>
      )}
    </div>
  );
}

// Farben der Wände.
export function Wandlegende({ hier, waende }: { hier: PlanRaum[]; waende: WandTeil[] }) {
  return (
    <ul className="gr-legende" aria-label="Farben der Wände">
      <li>
        <i className="aussen" />
        Außenwand
      </li>
      {hier.length > 1 && (
        <li>
          <i className="innen" />
          zwischen beheizten Räumen
        </li>
      )}
      {waende.some((x) => x.art === "kalt") && (
        <li>
          <i className="kalt" />
          zu unbeheiztem Raum
        </li>
      )}
    </ul>
  );
}

// Neuen Raum benennen und danach einzeichnen.
export function NeuerRaum({
  neuName,
  setNeuName,
  raeume,
  ohneGeschoss,
  melde,
  stand,
  geschoss,
  setWahl,
  setModus,
}: {
  neuName: string;
  setNeuName: React.Dispatch<React.SetStateAction<string>>;
  raeume: Teil[];
  ohneGeschoss: Teil[];
  melde: (m: { ok: boolean; text: string }) => void;
  stand: AnlageStand;
  geschoss: string;
  setWahl: React.Dispatch<React.SetStateAction<string | null>>;
  setModus: React.Dispatch<React.SetStateAction<Modus | null>>;
}) {
  return (
    <div className="ui-reihe ui-abstand">
      <input
        className="ui-eingabe"
        style={{ flex: "1 1 160px", maxWidth: 260 }}
        aria-label="Name des neuen Raums"
        placeholder="Neuer Raum, zum Beispiel Küche"
        value={neuName}
        onChange={(e) => setNeuName(e.target.value)}
      />
      <button
        type="button"
        className="ui-btn"
        disabled={!neuName.trim()}
        onClick={() => {
          const bezeichnung = neuName.trim().slice(0, 60);
          const teil = raeume.find((t) => t.name.toLowerCase() === bezeichnung.toLowerCase());
          if (teil && !ohneGeschoss.includes(teil)) {
            return melde({ ok: false, text: `„${teil.name}“ gibt es schon.` });
          }
          if (teil) stand.setze((x) => aendere(x, teil.id, { werte: { ...teil.werte, geschoss } }));
          setNeuName("");
          setWahl(null);
          setModus({ art: "neu", raum: teil?.id ?? null, name: teil?.name ?? bezeichnung });
        }}
      >
        Einzeichnen
      </button>
    </div>
  );
}

// Gewählter Raum: Name, Winkel und Länge jeder Wand.
export function RaumMasse({
  name,
  gewaehlt,
  anlage,
  setzePunkte,
  setWahl,
  benenne,
}: {
  name: (id: string) => string;
  gewaehlt: PlanRaum;
  anlage: Anlage;
  setzePunkte: (punkte: Punkt[] | null) => void;
  setWahl: React.Dispatch<React.SetStateAction<string | null>>;
  benenne: (id: string, neu: string) => void;
}) {
  return (
    <div className="an-heizflaeche">
      <div className="ui-wahlzeile">
        <b>
          {name(gewaehlt.raum)}
          <span className="ui-neben">
            , {zahlText(flaecheVon(gewaehlt.punkte), 1)} m²
            {(() => {
              const t = anlage.teile.find((x) => x.id === gewaehlt.raum)?.werte.flaeche;
              return typeof t === "number" ? `, eingetragen ${zahlText(t, 1)} m²` : "";
            })()}
          </span>
        </b>
        <div className="ui-reihe">
          <button type="button" className="ui-btn" onClick={() => setzePunkte(drehe(gewaehlt.punkte, 90))}>
            Um 90° drehen
          </button>
          <button
            type="button"
            className="ui-btn"
            onClick={() => {
              setzePunkte(null);
              setWahl(null);
            }}
          >
            Aus dem Plan nehmen
          </button>
        </div>
      </div>
      <NameFeld
        key={gewaehlt.raum + name(gewaehlt.raum)}
        wert={name(gewaehlt.raum)}
        onFertig={(n) => benenne(gewaehlt.raum, n)}
      />
      <div className="gr-name">
        <FertigFeld
          label="Winkel im Plan"
          einheit="°"
          min={-360}
          max={360}
          hinweis="für schräg stehende Gebäudeteile, zum Beispiel eine Garage. Oder ziehe am runden Pfeil"
          wert={winkelVon(gewaehlt.punkte)}
          onFertig={(x) => setzePunkte(drehe(gewaehlt.punkte, x - winkelVon(gewaehlt.punkte)))}
        />
      </div>
      <div className="gr-seiten">
        {gewaehlt.punkte.map((_, i) => (
          <div key={i}>
            <FertigFeld
              einheit="m"
              min={0.2}
              max={100}
              label={`Wand ${i + 1}, ${lage(gewaehlt.punkte, i)}`}
              wert={seite(gewaehlt.punkte, i)}
              onFertig={(x) => setzePunkte(setzeSeite(gewaehlt.punkte, i, x))}
            />
            <button
              type="button"
              className="ui-btn"
              aria-label={`Wand ${i + 1} teilen`}
              onClick={() => setzePunkte(teileSeite(gewaehlt.punkte, i))}
            >
              Teilen
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

// Karte „Außenflächen aus dem Grundriss“: was FLUX aus dem Plan liest, und die Übernahme.
export function AussenflaechenKarte({
  schief,
  setGeschoss,
  setWahl,
  setModus,
  setZoom,
  svg,
  ergebnis,
  name,
  fertig,
}: {
  schief: string[][];
  setGeschoss: React.Dispatch<React.SetStateAction<string | null>>;
  setWahl: React.Dispatch<React.SetStateAction<string | null>>;
  setModus: React.Dispatch<React.SetStateAction<Modus | null>>;
  setZoom: React.Dispatch<React.SetStateAction<number>>;
  svg: React.RefObject<SVGSVGElement | null>;
  ergebnis: PlanErgebnis[];
  name: (id: string) => string;
  fertig: () => void;
}) {
  return (
    <Karte
      titel="Außenflächen aus dem Grundriss"
      info={
        <p>
          So liest FLUX den Plan. Fehlt eine Wand oder ist eine zu viel, liegen zwei Räume zu weit auseinander: Bis 45
          cm Abstand gelten sie als Nachbarn. Beim geneigten Dach zählt hier die Grundfläche, mit eingetragener Neigung
          rechnet FLUX beim Übernehmen um.
        </p>
      }
    >
      {schief.map(([unten, oben]) => (
        <Hinweisbox key={unten + oben}>
          {wertText(FELD, unten)} und {wertText(FELD, oben)} liegen im Plan nicht übereinander. Böden und Decken stimmen
          dann nicht, zum Beispiel steht „Erdreich“ statt Keller.{" "}
          <button
            type="button"
            className="ui-btn"
            onClick={() => {
              setGeschoss(unten === "keller" ? unten : oben);
              setWahl(null);
              setModus({ art: "geschoss" });
              setZoom(1);
              svg.current?.scrollIntoView({ block: "center", behavior: "smooth" });
            }}
          >
            Ausrichten
          </button>
        </Hinweisbox>
      ))}
      {ergebnis.map((ergebnis) => (
        <Klappzeile
          key={ergebnis.raum}
          name={name(ergebnis.raum)}
          neben={
            ergebnis.flaechen.length
              ? `${ergebnis.flaechen.length} ${ergebnis.flaechen.length === 1 ? "Fläche" : "Flächen"}`
              : "keine Außenflächen"
          }
          wert={`${zahlText(ergebnis.m2, 1)} m²`}
        >
          <ul className="gr-liste">
            {ergebnis.flaechen.map((x, i) => (
              <li key={i}>
                <span>{text(x)}</span>
                <span>{x.laenge != null ? `${zahlText(x.laenge, 2)} m` : `${zahlText(x.m2!, 1)} m²`}</span>
              </li>
            ))}
          </ul>
        </Klappzeile>
      ))}
      <button type="button" className="ui-btn haupt ui-abstand" onClick={fertig}>
        Bei den Räumen übernehmen
      </button>
    </Karte>
  );
}

// Umbenennen erst am Ende der Eingabe, sonst entstünde für jeden Buchstaben ein neuer Name.
function NameFeld({ wert, onFertig }: { wert: string; onFertig: (n: string) => void }) {
  const [neu, setNeu] = useState(wert);
  return (
    <div className="gr-name">
      <Feld label="Name des Raums">
        <input
          className="ui-eingabe"
          value={neu}
          onChange={(e) => setNeu(e.target.value)}
          onBlur={() => {
            if (neu.trim()) {
              onFertig(neu);
            } else {
              setNeu(wert);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
        />
      </Feld>
    </div>
  );
}

// Erst am Ende der Eingabe übernehmen, sonst springt der Raum bei jeder Ziffer.
function FertigFeld({
  wert,
  onFertig,
  ...feldangaben
}: {
  label: string;
  einheit: string;
  min: number;
  max: number;
  hinweis?: string;
  wert: number;
  onFertig: (x: number) => void;
}) {
  const [neu, setNeu] = useState<number | null>(null);
  const fertig = () => {
    if (neu != null && neu !== wert) onFertig(neu);
    setNeu(null);
  };

  return (
    <div
      onBlur={fertig}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLElement).blur();
      }}
    >
      <ZahlFeld {...feldangaben} wert={neu ?? wert} onChange={(x) => setNeu(x === "" ? null : x)} />
    </div>
  );
}

// Wo liegt die Wand im Plan? Unabhängig von der Himmelsrichtung, damit man sie im Bild findet.
function lage(p: Punkt[], i: number): string {
  const r = rahmen([p])!;
  const a = p[i];
  const b = p[(i + 1) % p.length];
  const mx = (a[0] + b[0]) / 2 - r.x - r.b / 2;
  const my = (a[1] + b[1]) / 2 - r.y - r.h / 2;
  const quer = Math.abs(a[1] - b[1]) < Math.abs(a[0] - b[0]);
  return quer ? (my < 0 ? "oben" : "unten") : mx < 0 ? "links" : "rechts";
}
