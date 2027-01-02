// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ort und Bewertung eines Ladevorgangs: Name, Punkt auf der Karte, Sterne und Notiz. Alles ist freiwillig.
import { useEffect, useId, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { pruefeLadeort, type Ladeort, type Ladeplatz } from "../../../server/src/gemeinsam/ladeplaner/ladeort";
import { darf } from "../rahmen/rechte";
import { Hinweisbox } from "../ui/Bausteine";
import { Feld, Formular, TextFeld } from "../ui/Formular";
import { SterneFeld } from "../ui/Sterne";
import { nadel, osmKarte, osmSuche } from "./osm";

interface Punkt {
  lat: number;
  lon: number;
}

// Kleine Karte, auf der man den Ladepunkt antippt oder die Nadel verschiebt.
function PunktWahl({ punkt, onPunkt }: { punkt: Punkt | null; onPunkt: (punkt: Punkt) => void }) {
  const bezug = useRef<HTMLDivElement>(null);
  const karte = useRef<L.Map | null>(null);
  const stecknadel = useRef<L.Marker | null>(null);
  const melde = useRef(onPunkt);
  melde.current = onPunkt;

  useEffect(() => {
    const neu = L.map(bezug.current!).setView([51.16, 10.45], 5);
    osmKarte(neu);
    neu.on("click", ({ latlng }: L.LeafletMouseEvent) => melde.current({ lat: latlng.lat, lon: latlng.lng }));
    karte.current = neu;
    return () => {
      neu.remove();
      karte.current = null;
      stecknadel.current = null;
    };
  }, []);

  useEffect(() => {
    const aktuell = karte.current;
    if (!aktuell || !punkt) return;
    const stelle: L.LatLngTuple = [punkt.lat, punkt.lon];
    if (stecknadel.current) {
      stecknadel.current.setLatLng(stelle);
    } else {
      const neu = L.marker(stelle, { icon: nadel(), draggable: true, title: "Ladepunkt" }).addTo(aktuell);
      neu.on("dragend", () => {
        const { lat, lng } = neu.getLatLng();
        melde.current({ lat, lon: lng });
      });
      stecknadel.current = neu;
      aktuell.setView(stelle, 15);
    }
    if (!aktuell.getBounds().contains(stelle)) aktuell.setView(stelle, Math.max(aktuell.getZoom(), 15));
    // oxlint-disable-next-line react/exhaustive-deps -- der Punkt zählt nur mit seinen Koordinaten
  }, [punkt?.lat, punkt?.lon]);

  return <div ref={bezug} className="pv-karte lo-wahl" role="application" aria-label="Karte, Ladepunkt antippen" />;
}

const NUR_HTTPS =
  "Der Browser gibt den Standort nur über https frei, FLUX läuft im Heimnetz meist ohne. " +
  "Suche den Ort oder tippe ihn auf der Karte an.";

// Standort des Geräts. Browser geben ihn nur über eine verschlüsselte Verbindung her.
function geraetestandort(): Promise<Punkt> {
  return new Promise((fertig, fehler) => {
    if (!window.isSecureContext || !navigator.geolocation) {
      return fehler(new Error(NUR_HTTPS));
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => fertig({ lat: coords.latitude, lon: coords.longitude }),
      ({ code }) =>
        fehler(
          new Error(
            code === 1
              ? "Der Zugriff auf den Standort ist für diese Seite nicht erlaubt."
              : "Der Standort ließ sich nicht bestimmen.",
          ),
        ),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    );
  });
}

async function autostandort(): Promise<Punkt> {
  const antwort = await fetch("api/vehicle/devices").then((r) => r.json());
  const auto = (antwort.devices ?? []).find((d: Partial<Punkt>) => d.lat != null && d.lon != null);
  if (!auto) throw new Error("Das Auto meldet gerade keinen Standort.");
  return { lat: auto.lat, lon: auto.lon };
}

async function gesuchterOrt(name: string): Promise<Punkt> {
  const treffer = await osmSuche(name).catch(() => {
    throw new Error("Die Ortssuche ist nicht erreichbar.");
  });
  if (!treffer[0]) throw new Error("Dazu gibt es keinen Treffer. Versuche es mit Straße und Ort.");
  return { lat: Number(treffer[0].lat), lon: Number(treffer[0].lon) };
}

export function LadeortFelder({
  wert,
  onChange,
}: {
  wert: Ladeort | undefined;
  onChange: (ort: Ladeort | undefined) => void;
}) {
  const ort = wert ?? { name: "" };
  const liste = useId();
  const [bekannte, setBekannte] = useState<Ladeplatz[]>([]);
  const [mitAuto, setMitAuto] = useState(false);
  const [karteAuf, setKarteAuf] = useState(ort.lat != null);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState("");
  const darfStandort = darf("ansehen", "standort");

  useEffect(() => {
    if (!darfStandort) return;
    fetch("api/ladeplaner/orte")
      .then((r) => r.json())
      .then((j) => setBekannte(j.orte ?? []))
      .catch(() => {});
    fetch("api/vehicle/devices")
      .then((r) => r.json())
      .then((j) => setMitAuto((j.devices ?? []).some((d: Partial<Punkt>) => d.lat != null)))
      .catch(() => {});
  }, [darfStandort]);

  // Beim Tippen bleibt der Name, wie er ist. Ohne jede Angabe gibt es keinen Ort.
  const aendere = (neu: Partial<Ladeort>) => {
    const voll = { ...ort, ...neu };
    onChange(pruefeLadeort(voll) && voll);
  };

  // Ein bekannter Ort bringt seinen Punkt auf der Karte mit, solange noch keiner gesetzt ist.
  const benenne = (name: string) => {
    const bekannt = ort.lat == null ? bekannte.find((platz) => platz.name === name && platz.lat != null) : undefined;
    aendere({ name, ...(bekannt && { lat: bekannt.lat, lon: bekannt.lon }) });
    if (bekannt) setKarteAuf(true);
  };

  const setzePunkt = async (hole: () => Promise<Punkt>) => {
    setBusy(true);
    setFehler("");
    try {
      aendere(await hole());
      setKarteAuf(true);
    } catch (e) {
      setFehler((e as Error).message);
    }
    setBusy(false);
  };

  return (
    <>
      <div className="ui-zwischen">Ort und Bewertung</div>
      <Formular>
        <Feld label="Ort" breit hinweis="Mit einem Punkt auf der Karte erscheint er unter „Ladeorte“.">
          <input
            type="text"
            className="ui-eingabe"
            autoComplete="off"
            list={liste}
            maxLength={120}
            value={ort.name}
            placeholder="zum Beispiel Rasthof oder Straße und Ort"
            onChange={(e) => benenne(e.target.value)}
          />
          <datalist id={liste}>
            {[...new Set(bekannte.map((platz) => platz.name))].map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </Feld>
      </Formular>
      <div className="ui-reihe lo-knoepfe">
        <button
          type="button"
          className="ui-btn"
          disabled={busy || !ort.name.trim()}
          onClick={() => void setzePunkt(() => gesuchterOrt(ort.name.trim()))}
        >
          Ort suchen
        </button>
        <button type="button" className="ui-btn" disabled={busy} onClick={() => void setzePunkt(geraetestandort)}>
          Mein Standort
        </button>
        {mitAuto && (
          <button type="button" className="ui-btn" disabled={busy} onClick={() => void setzePunkt(autostandort)}>
            Standort des Autos
          </button>
        )}
        {ort.lat != null ? (
          <button
            type="button"
            className="ui-btn"
            onClick={() => {
              aendere({ lat: undefined, lon: undefined });
              setKarteAuf(false);
            }}
          >
            Punkt entfernen
          </button>
        ) : (
          <button type="button" className="ui-btn" aria-expanded={karteAuf} onClick={() => setKarteAuf(!karteAuf)}>
            {karteAuf ? "Karte schließen" : "Auf Karte wählen"}
          </button>
        )}
      </div>
      {fehler && <Hinweisbox>{fehler}</Hinweisbox>}
      {karteAuf && (
        <PunktWahl
          punkt={ort.lat != null && ort.lon != null ? { lat: ort.lat, lon: ort.lon } : null}
          onPunkt={(punkt) => aendere(punkt)}
        />
      )}
      <Formular>
        <SterneFeld
          label="Ladeerlebnis"
          hinweis="Tempo, Bezahlen, freie Plätze"
          wert={ort.laden}
          onChange={(laden) => aendere({ laden })}
        />
        <SterneFeld
          label="Umgebung"
          hinweis="Toilette, Einkaufen, Essen"
          wert={ort.umgebung}
          onChange={(umgebung) => aendere({ umgebung })}
        />
        <TextFeld
          label="Notiz"
          breit
          wert={ort.notiz ?? ""}
          platzhalter="zum Beispiel: Toilette im Supermarkt, bis 22 Uhr"
          onChange={(notiz) => aendere({ notiz })}
        />
      </Formular>
    </>
  );
}
