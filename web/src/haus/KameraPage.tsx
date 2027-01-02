// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Kameras“: Livebilder der Kameras.

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { zahlText } from "../ui/chartUtils";
import { Hinweisbox, Karte, Klappzeile, Seite, Symbol, Umschalter } from "../ui/Bausteine";
import { WahlFeld } from "../ui/Formular";

interface Kamera {
  number: number;
  name: string;
  connected: boolean;
  mdEnabled?: boolean;
  secondsSinceMotion?: number | null;
  sourceId: string;
}

interface Aufnahme {
  title: string;
  href: string;
  length: number;
  updated: string;
  cameraNum: number;
  sourceId: string;
}

const adresse = (art: "image" | "stream", s: string, cam: number) =>
  `api/securityspy/${art}?sourceId=${encodeURIComponent(s)}&cam=${cam}`;

const datei = (a: Aufnahme) =>
  `api/securityspy/recording?sourceId=${encodeURIComponent(a.sourceId)}&href=${encodeURIComponent(a.href)}`;

const bewegung = (k: Kamera) => {
  const s = k.secondsSinceMotion;
  if (!k.mdEnabled) return "Bewegungserkennung aus";
  if (s == null) return "keine Bewegung bekannt";
  if (s < 60) return "Bewegung gerade eben";
  if (s < 3600) return `Bewegung vor ${Math.round(s / 60)} min`;
  if (s < 172800) return `Bewegung vor ${Math.round(s / 3600)} h`;
  return `Bewegung vor ${Math.round(s / 86400)} Tagen`;
};

// Einzelbilder nacheinander laden: Das nächste wird erst geholt, wenn das vorige
// da ist. Bei langsamer Verbindung stauen sich so keine Anfragen auf. Im
// Hintergrund pausiert die Anzeige.
function Kamerabild({ kamera, live, pause }: { kamera: Kamera; live: boolean; pause: number }) {
  const [bildnummer, setBildnummer] = useState(0);
  const [fehler, setFehler] = useState(false);
  const bezug = useRef<ReturnType<typeof setTimeout> | null>(null);
  const weiter = (ms: number) => {
    if (bezug.current) clearTimeout(bezug.current);
    const lade = () => {
      if (document.hidden) {
        bezug.current = setTimeout(lade, 1000);
      } else {
        setBildnummer((x) => x + 1);
      }
    };

    bezug.current = setTimeout(lade, ms);
  };

  useEffect(
    () => () => {
      if (bezug.current) clearTimeout(bezug.current);
    },
    [],
  );

  useEffect(() => {
    if (!live) setBildnummer((x) => x + 1);
  }, [live, pause]);
  if (live) return <img src={adresse("stream", kamera.sourceId, kamera.number)} alt={`Live-Bild ${kamera.name}`} />;
  return (
    <>
      {fehler && <span style={{ position: "absolute" }}>Kein Bild</span>}
      <img
        src={`${adresse("image", kamera.sourceId, kamera.number)}&t=${bildnummer}`}
        alt={`Bild ${kamera.name}`}
        loading="lazy"
        style={fehler ? { visibility: "hidden" } : undefined}
        onLoad={() => {
          setFehler(false);
          weiter(pause);
        }}
        onError={() => {
          setFehler(true);
          weiter(5000);
        }}
      />
    </>
  );
}

function Gross({ titel, onZu, children }: { titel: string; onZu: () => void; children: ReactNode }) {
  const schliessen = useRef(onZu);
  schliessen.current = onZu;
  const knopf = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const vorher = document.activeElement as HTMLElement | null;
    knopf.current?.focus();
    const beiTaste = (e: KeyboardEvent) => {
      if (e.key === "Escape") schliessen.current();
    };
    window.addEventListener("keydown", beiTaste);
    return () => {
      window.removeEventListener("keydown", beiTaste);
      vorher?.focus?.();
    };
  }, []);

  return (
    <div
      className="ui-gross"
      role="dialog"
      aria-modal="true"
      aria-label={titel}
      onClick={(e) => {
        if (e.target === e.currentTarget) onZu();
      }}
    >
      <div className="ui-gross-kopf">
        <span>{titel}</span>
        <button ref={knopf} type="button" className="ui-iconbtn" aria-label="Schließen" onClick={onZu}>
          <Symbol name="schliessen" />
        </button>
      </div>
      {children}
    </div>
  );
}

export function KameraPage() {
  const [kameras, setKameras] = useState<Kamera[] | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [pause, setPause] = useState(2000);
  const [gross, setGross] = useState<Kamera | null>(null);
  const [filter, setFilter] = useState<number | "">("");
  const [liste, setListe] = useState<Aufnahme[] | null>(null);
  const [film, setFilm] = useState<Aufnahme | null>(null);
  const [mehr, setMehr] = useState(30);

  useEffect(() => {
    const lade = () =>
      fetch("api/securityspy/cameras")
        .then((r) => r.json())
        .then((j) => {
          setKameras(j.cameras ?? []);
          setFehler(
            (Object.values(j.server ?? {}) as Array<{ error?: string }>).map((s) => s?.error).find(Boolean) ?? null,
          );
        })
        .catch(() => {
          setKameras((p) => p ?? []);
          setFehler("FLUX ist nicht erreichbar");
        });

    void lade();
    const wecker = setInterval(lade, 15000);
    return () => clearInterval(wecker);
  }, []);

  const vorhanden = (kameras?.length ?? 0) > 0;
  const ladeAufnahmen = useCallback(() => {
    let abgebrochen = false;
    setListe(null);
    setMehr(30);
    fetch(`api/securityspy/recordings?tage=14${filter !== "" ? `&cam=${filter}` : ""}`)
      .then((r) => r.json())
      .then((j) => {
        if (!abgebrochen) {
          setListe(
            (j.recordings ?? [])
              .map((a: Aufnahme) => ({ ...a, sourceId: j.sourceId }))
              .sort((a: Aufnahme, b: Aufnahme) => (a.updated < b.updated ? 1 : -1)),
          );
        }
      })
      .catch(() => {
        if (!abgebrochen) setListe([]);
      });

    return () => {
      abgebrochen = true;
    };
  }, [filter]);

  useEffect(() => {
    if (vorhanden) return ladeAufnahmen();
  }, [vorhanden, ladeAufnahmen]);

  const name = (n: number) => kameras?.find((k) => k.number === n)?.name ?? `Kamera ${n}`;
  const zeit = (sekunden: string) => {
    const datum = new Date(sekunden);
    return isNaN(datum.getTime())
      ? sekunden
      : datum.toLocaleString("de-DE", {
          weekday: "short",
          day: "numeric",
          month: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        });
  };

  return (
    <Seite
      titel="Kameras"
      aktionen={
        vorhanden ? (
          <>
            <Umschalter
              label="Anzeige"
              optionen={[
                { v: "bild", l: "Einzelbilder" },
                { v: "live", l: "Live-Video" },
              ]}
              wert={live ? "live" : "bild"}
              onChange={(v) => setLive(v === "live")}
            />
            {!live && (
              <select
                className="ui-auswahl"
                aria-label="Aktualisierung"
                value={pause}
                onChange={(e) => setPause(Number(e.target.value))}
              >
                {[
                  [1000, "jede Sekunde"],
                  [2000, "alle 2 Sekunden"],
                  [5000, "alle 5 Sekunden"],
                  [10000, "alle 10 Sekunden"],
                ].map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            )}
          </>
        ) : undefined
      }
      info={
        <p>
          Bilder der Kameras aus SecuritySpy. Einzelbilder brauchen wenig Bandbreite und eignen sich für unterwegs.
          Tippe auf ein Bild, um es groß und live zu sehen.
        </p>
      }
    >
      {fehler && <Hinweisbox art="fehler">SecuritySpy: {fehler}</Hinweisbox>}
      {!kameras ? (
        <Karte>
          <div className="ui-leer">Kameras werden geladen …</div>
        </Karte>
      ) : !vorhanden ? (
        <Karte>
          <div className="ui-leer">
            Es wurden keine Kameras gefunden. Läuft der Webserver von SecuritySpy, und stimmen die Zugangsdaten bei der
            Quelle?
          </div>
        </Karte>
      ) : (
        <>
          <div className="ka-gitter">
            {kameras.map((kamera) => (
              <Karte
                key={`${kamera.sourceId}:${kamera.number}`}
                titel={kamera.name}
                zusatz={kamera.connected ? bewegung(kamera) : undefined}
              >
                <button
                  type="button"
                  className="ka-bild"
                  aria-label={`${kamera.name} groß anzeigen`}
                  disabled={!kamera.connected}
                  onClick={() => setGross(kamera)}
                >
                  {kamera.connected ? (
                    <Kamerabild kamera={kamera} live={live && !gross && !film} pause={pause} />
                  ) : (
                    "nicht verbunden"
                  )}
                </button>
              </Karte>
            ))}
          </div>
          <Karte titel="Aufnahmen" zusatz="letzte 14 Tage">
            <div style={{ maxWidth: 320, marginBottom: 6 }}>
              <WahlFeld
                label="Kamera"
                wert={filter as string | number}
                onChange={(v) => setFilter(v === "" ? "" : Number(v))}
                optionen={[["", "Alle Kameras"], ...kameras.map((k) => [k.number, k.name] as [number, string])]}
              />
            </div>
            {!liste ? (
              <div className="ui-leer">Aufnahmen werden geladen …</div>
            ) : liste.length === 0 ? (
              <div className="ui-leer">Es gibt keine Aufnahmen.</div>
            ) : (
              <>
                {liste.slice(0, mehr).map((aufnahme) => (
                  <Klappzeile
                    key={aufnahme.href}
                    name={zeit(aufnahme.updated)}
                    neben={`${name(aufnahme.cameraNum)}, ${aufnahme.length > 1048576 ? `${zahlText(aufnahme.length / 1048576, 0)} MB` : `${zahlText(aufnahme.length / 1024, 0)} KB`}`}
                    rechts={
                      <span className="ui-reihe" style={{ flexWrap: "nowrap", padding: "4px 0" }}>
                        <button type="button" className="ui-btn" onClick={() => setFilm(aufnahme)}>
                          Ansehen
                        </button>
                        <a
                          className="ui-btn ui-btn-quad"
                          href={datei(aufnahme)}
                          download
                          aria-label="Herunterladen"
                          title="Herunterladen"
                        >
                          <Symbol name="laden" groesse={17} />
                        </a>
                      </span>
                    }
                  />
                ))}
                {liste.length > mehr && (
                  <button type="button" className="ui-btn" style={{ marginTop: 10 }} onClick={() => setMehr(mehr + 50)}>
                    Weitere Aufnahmen ({liste.length - mehr})
                  </button>
                )}
              </>
            )}
          </Karte>
        </>
      )}
      {gross && (
        <Gross titel={gross.name} onZu={() => setGross(null)}>
          <img src={adresse("stream", gross.sourceId, gross.number)} alt={`Live-Bild ${gross.name}`} />
        </Gross>
      )}
      {film && (
        <Gross titel={`${name(film.cameraNum)}, ${zeit(film.updated)}`} onZu={() => setFilm(null)}>
          <video controls autoPlay playsInline src={datei(film)} />
        </Gross>
      )}
    </Seite>
  );
}
