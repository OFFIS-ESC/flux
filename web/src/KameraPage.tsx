// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Kameras“: Livebilder der Kameras.

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { nf } from "./chartUtils";
import { Hinweisbox, Karte, Klappzeile, Seite, Symbol, Umschalter } from "./ui/Bausteine";
import { WahlFeld } from "./ui/Formular";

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
  return !k.mdEnabled
    ? "Bewegungserkennung aus"
    : s == null
      ? "keine Bewegung bekannt"
      : s < 60
        ? "Bewegung gerade eben"
        : s < 3600
          ? `Bewegung vor ${Math.round(s / 60)} min`
          : s < 172800
            ? `Bewegung vor ${Math.round(s / 3600)} h`
            : `Bewegung vor ${Math.round(s / 86400)} Tagen`;
};

// Einzelbilder nacheinander laden: Das nächste wird erst geholt, wenn das vorige
// da ist. Bei langsamer Verbindung stauen sich so keine Anfragen auf. Im
// Hintergrund pausiert die Anzeige.
function Kamerabild({ k, live, pause }: { k: Kamera; live: boolean; pause: number }) {
  const [n, setN] = useState(0);
  const [fehler, setFehler] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  const weiter = (ms: number) => {
    if (t.current) clearTimeout(t.current);
    const f = () => {
      if (document.hidden) {
        t.current = setTimeout(f, 1000);
      } else {
        setN((x) => x + 1);
      }
    };

    t.current = setTimeout(f, ms);
  };

  useEffect(
    () => () => {
      if (t.current) clearTimeout(t.current);
    },
    [],
  );

  useEffect(() => {
    if (!live) setN((x) => x + 1);
  }, [live, pause]);
  if (live) return <img src={adresse("stream", k.sourceId, k.number)} alt={`Live-Bild ${k.name}`} />;
  return (
    <>
      {fehler && <span style={{ position: "absolute" }}>Kein Bild</span>}
      <img
        src={`${adresse("image", k.sourceId, k.number)}&t=${n}`}
        alt={`Bild ${k.name}`}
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
  const zu = useRef(onZu);
  zu.current = onZu;
  const knopf = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const vorher = document.activeElement as HTMLElement | null;
    knopf.current?.focus();
    const f = (e: KeyboardEvent) => {
      if (e.key === "Escape") zu.current();
    };
    window.addEventListener("keydown", f);
    return () => {
      window.removeEventListener("keydown", f);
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

    lade();
    const t = setInterval(lade, 15000);
    return () => clearInterval(t);
  }, []);

  const da = (kameras?.length ?? 0) > 0;
  const ladeAufnahmen = useCallback(() => {
    let ab = false;
    setListe(null);
    setMehr(30);
    fetch(`api/securityspy/recordings?tage=14${filter !== "" ? `&cam=${filter}` : ""}`)
      .then((r) => r.json())
      .then((j) => {
        if (!ab) {
          setListe(
            (j.recordings ?? [])
              .map((a: Aufnahme) => ({ ...a, sourceId: j.sourceId }))
              .sort((a: Aufnahme, b: Aufnahme) => (a.updated < b.updated ? 1 : -1)),
          );
        }
      })
      .catch(() => {
        if (!ab) setListe([]);
      });

    return () => {
      ab = true;
    };
  }, [filter]);

  useEffect(() => {
    if (da) return ladeAufnahmen();
  }, [da, ladeAufnahmen]);

  const name = (n: number) => kameras?.find((k) => k.number === n)?.name ?? `Kamera ${n}`;
  const zeit = (s: string) => {
    const d = new Date(s);
    return isNaN(d.getTime())
      ? s
      : d.toLocaleString("de-DE", {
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
        da ? (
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
      ) : !da ? (
        <Karte>
          <div className="ui-leer">
            Es wurden keine Kameras gefunden. Läuft der Webserver von SecuritySpy, und stimmen die Zugangsdaten bei der
            Quelle?
          </div>
        </Karte>
      ) : (
        <>
          <div className="ka-gitter">
            {kameras.map((k) => (
              <Karte key={`${k.sourceId}:${k.number}`} titel={k.name} zusatz={k.connected ? bewegung(k) : undefined}>
                <button
                  type="button"
                  className="ka-bild"
                  aria-label={`${k.name} groß anzeigen`}
                  disabled={!k.connected}
                  onClick={() => setGross(k)}
                >
                  {k.connected ? <Kamerabild k={k} live={live && !gross && !film} pause={pause} /> : "nicht verbunden"}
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
                {liste.slice(0, mehr).map((a) => (
                  <Klappzeile
                    key={a.href}
                    name={zeit(a.updated)}
                    neben={`${name(a.cameraNum)}, ${a.length > 1048576 ? `${nf(a.length / 1048576, 0)} MB` : `${nf(a.length / 1024, 0)} KB`}`}
                    rechts={
                      <span className="ui-reihe" style={{ flexWrap: "nowrap", padding: "4px 0" }}>
                        <button type="button" className="ui-btn" onClick={() => setFilm(a)}>
                          Ansehen
                        </button>
                        <a
                          className="ui-btn ui-btn-quad"
                          href={datei(a)}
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
