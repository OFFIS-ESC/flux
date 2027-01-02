// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Ladeorte“ (Mobilität): alle bewerteten Ladeorte als Stecknadeln auf der Karte und als Liste.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { Besuch, Ladeplatz } from "../../../server/src/gemeinsam/ladeplaner/ladeort";
import { Nur, darf } from "../rahmen/rechte";
import { Hinweisbox, Karte, Klappzeile, Seite, Umschalter } from "../ui/Bausteine";
import { zahlText } from "../ui/chartUtils";
import { Mehrfach } from "../ui/Formular";
import { Sterne, sterneText } from "../ui/Sterne";
import { isoLokal } from "../ui/zeitraum";
import { dlang } from "./ladeplanerDaten";
import { nadel, osmKarte } from "./osm";
import { UnterwegsDialog, type Unterwegs } from "./UnterwegsDialog";

// Die Farbe ist nur eine zweite Hilfe, die Sterne stehen als Zahl in der Nadel.
const farbeFuer = (sterne: number) => (sterne >= 4 ? "#2f6b00" : sterne >= 3 ? "#a15c00" : "#b3261e");
const kennung = (platz: Ladeplatz) => `${platz.anbieter}|${platz.name}|${platz.lat}|${platz.lon}`;

function LadeKarte({ orte, waehle }: { orte: Ladeplatz[]; waehle: (kennung: string) => void }) {
  const bezug = useRef<HTMLDivElement>(null);
  const karte = useRef<L.Map | null>(null);
  const ebene = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    const neu = L.map(bezug.current!).setView([51.16, 10.45], 6);
    osmKarte(neu);
    karte.current = neu;
    ebene.current = L.layerGroup().addTo(neu);
    return () => void neu.remove();
  }, []);

  // Nadeln neu setzen und den Ausschnitt anpassen, sobald sich die Auswahl ändert.
  useEffect(() => {
    ebene.current!.clearLayers();
    for (const platz of orte) {
      const text = `${platz.name}, ${platz.anbieter}, ${sterneText(platz.sterne)} von 5 Sternen`;
      L.marker([platz.lat!, platz.lon!], {
        icon: nadel(farbeFuer(platz.sterne), sterneText(platz.sterne)),
        title: text,
        alt: text,
        zIndexOffset: Math.round(platz.sterne * 100),
      })
        .on("click", () => waehle(kennung(platz)))
        .addTo(ebene.current!);
    }
    if (orte.length) {
      const grenzen = L.latLngBounds(orte.map((platz): L.LatLngTuple => [platz.lat!, platz.lon!]));
      karte.current!.fitBounds(grenzen, { padding: [40, 40], maxZoom: 14, animate: false });
    }
  }, [orte, waehle]);

  return <div ref={bezug} className="pv-karte lo-karte" role="application" aria-label="Karte der Ladeorte" />;
}

function Besuchszeile({ besuch, bearbeite }: { besuch: Besuch; bearbeite: (id: string) => void }) {
  const { ort, id } = besuch;
  return (
    <li>
      {dlang(besuch.datum)}, {zahlText(besuch.kwh, 1)} kWh
      {ort.laden != null && `, Laden ${ort.laden}`}
      {ort.umgebung != null && `, Umgebung ${ort.umgebung}`}
      {ort.notiz && <div>„{ort.notiz}“</div>}
      {id && darf("verwalten") ? (
        <div>
          <button type="button" className="ui-link" onClick={() => bearbeite(id)}>
            Ändern
          </button>
        </div>
      ) : (
        !id && <div className="ui-neben">im Ladeplaner eingetragen</div>
      )}
    </li>
  );
}

function Ortszeile({ platz, auf, bearbeite }: { platz: Ladeplatz; auf: boolean; bearbeite: (id: string) => void }) {
  const ziel = `https://www.openstreetmap.org/?mlat=${platz.lat}&mlon=${platz.lon}#map=17/${platz.lat}/${platz.lon}`;
  return (
    <Klappzeile
      auf={auf && "hin"}
      punkt={farbeFuer(platz.sterne)}
      name={platz.name}
      neben={[
        platz.anbieter !== platz.name && platz.anbieter,
        platz.besuche.length === 1 ? "1 Besuch" : `${platz.besuche.length} Besuche`,
        platz.lat == null && "ohne Punkt auf der Karte",
      ]
        .filter(Boolean)
        .join(", ")}
      wert={<Sterne wert={platz.sterne} />}
    >
      <dl className="lo-werte">
        {(
          [
            ["Ladeerlebnis", platz.laden],
            ["Umgebung", platz.umgebung],
          ] as const
        ).map(
          ([name, wert]) =>
            wert != null && (
              <div key={name}>
                <dt>{name}</dt>
                <dd>
                  <Sterne wert={wert} /> {sterneText(wert)}
                </dd>
              </div>
            ),
        )}
      </dl>
      <ul className="ui-punkte">
        {platz.besuche.map((besuch, i) => (
          <Besuchszeile key={besuch.id ?? i} besuch={besuch} bearbeite={bearbeite} />
        ))}
      </ul>
      {platz.lat != null && (
        <p className="ui-neben zg-link">
          <a href={ziel} target="_blank" rel="noopener">
            In OpenStreetMap öffnen
          </a>
        </p>
      )}
    </Klappzeile>
  );
}

export function LadeortePage() {
  const [orte, setOrte] = useState<Ladeplatz[] | null>(null);
  const [ladefehler, setLadefehler] = useState(false);
  const [anbieter, setAnbieter] = useState<Set<string>>(new Set()); // leer: alle
  const [mindestens, setMindestens] = useState(0);
  const [gewaehlt, setGewaehlt] = useState("");
  const [form, setForm] = useState<Unterwegs | null>(null);

  const lade = useCallback(() => {
    fetch("api/ladeplaner/orte")
      .then((r) => r.json())
      .then((j) => {
        if (!j.ok) throw new Error();
        setOrte(j.orte);
        setLadefehler(false);
      })
      .catch(() => setLadefehler(true));
  }, []);
  useEffect(lade, [lade]);

  const alleAnbieter = useMemo(
    () => [...new Set((orte ?? []).map((platz) => platz.anbieter))].sort((a, b) => a.localeCompare(b, "de")),
    [orte],
  );
  const sichtbar = useMemo(
    () =>
      (orte ?? []).filter(
        (platz) => (!anbieter.size || anbieter.has(platz.anbieter)) && platz.sterne >= mindestens - 0.001,
      ),
    [orte, anbieter, mindestens],
  );
  const aufKarte = useMemo(() => sichtbar.filter((platz) => platz.lat != null), [sichtbar]);

  const schalte = (name: string) =>
    setAnbieter((alt) => {
      const neu = new Set(alt);
      if (!neu.delete(name)) neu.add(name);
      return neu;
    });

  const bearbeite = async (id: string) => {
    const antwort = await fetch("api/ladeplaner/unterwegs").then((r) => r.json());
    setForm(antwort.eigene?.find((ladung: Unterwegs) => ladung.id === id) ?? null);
  };

  const eintragen = (
    <Nur ab="verwalten">
      <button
        type="button"
        className="ui-btn"
        onClick={() => setForm({ datum: isoLokal(), anbieter: "", kwh: 0, kosten: null })}
      >
        Ladevorgang eintragen
      </button>
    </Nur>
  );

  return (
    <Seite
      titel="Ladeorte"
      aktionen={orte?.length ? eintragen : undefined}
      info={
        <>
          <p>
            Hier stehen alle öffentlichen Ladeorte, die du bewertet hast. Ort und Sterne gibst du beim Ladevorgang an,
            im <a href="#/ladeplaner">Ladeplaner</a> unter „Schon geladen“, beim <a href="#/elektroauto">Elektroauto</a>{" "}
            oder direkt hier.
          </p>
          <p>
            Die Zahl in der Nadel ist das Mittel aus Ladeerlebnis und Umgebung, bei mehreren Besuchen über alle Besuche.
            Derselbe Anbieter im Umkreis von 75 Metern zählt als ein Ort.
          </p>
          <p>
            Die Angaben bleiben auf deinem Rechner. Kartenbilder und Ortssuche kommen von OpenStreetMap, dabei sieht der
            Dienst den Ausschnitt und den Suchtext.
          </p>
        </>
      }
    >
      {ladefehler && <Hinweisbox art="fehler">Die Ladeorte konnten nicht geladen werden.</Hinweisbox>}
      {!orte && !ladefehler && (
        <Karte>
          <div className="ui-leer">Ladeorte werden geladen …</div>
        </Karte>
      )}
      {orte?.length === 0 && (
        <Karte>
          <div className="ui-leer">
            <p>Noch kein Ladeort bewertet. Trage einen Ladevorgang ein und vergib dabei Sterne.</p>
            {eintragen}
          </div>
        </Karte>
      )}
      {orte && orte.length > 0 && (
        <>
          <Karte titel="Filter">
            <div className="ui-zwischen">Anbieter, ohne Auswahl alle</div>
            <Mehrfach
              label="Anbieter"
              optionen={alleAnbieter.map((name) => ({ v: name, l: name }))}
              istGewaehlt={(name) => anbieter.has(name)}
              onToggle={schalte}
            />
            <div className="ui-zwischen">Bewertung</div>
            <Umschalter
              label="Bewertung"
              optionen={[
                { v: 0, l: "Alle" },
                { v: 2, l: "ab 2 ★" },
                { v: 3, l: "ab 3 ★" },
                { v: 4, l: "ab 4 ★" },
                { v: 5, l: "5 ★" },
              ]}
              wert={mindestens}
              onChange={setMindestens}
            />
          </Karte>
          <Karte titel="Karte" zusatz={aufKarte.length === 1 ? "1 Ort" : `${aufKarte.length} Orte`}>
            <LadeKarte orte={aufKarte} waehle={setGewaehlt} />
          </Karte>
          <Karte titel="Liste" zusatz="beste zuerst">
            {sichtbar.length === 0 && <div className="ui-leer">Mit diesem Filter bleibt kein Ort übrig.</div>}
            {sichtbar.map((platz) => (
              <Ortszeile
                key={`${kennung(platz)}${kennung(platz) === gewaehlt}`}
                platz={platz}
                auf={kennung(platz) === gewaehlt}
                bearbeite={(id) => void bearbeite(id)}
              />
            ))}
          </Karte>
        </>
      )}
      {form &&
        createPortal(
          <UnterwegsDialog
            start={form}
            schliesse={() => setForm(null)}
            fertig={() => {
              setForm(null);
              lade();
            }}
          />,
          document.querySelector(".content") ?? document.body,
        )}
    </Seite>
  );
}
