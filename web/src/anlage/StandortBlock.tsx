// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Standort des Hauses, wählbar per Karte oder Adresssuche
// (OpenStreetMap). Grundlage der Ertragsprognose und Ersatz für die Wetterquelle.

import { useCallback, useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { zahlText } from "../ui/chartUtils";
import { osmKarte, osmSuche } from "../mobilitaet/osm";
import { Hinweisbox, Karte } from "../ui/Bausteine";
import { sende } from "../rahmen/server";

interface Standort {
  lat: number;
  lon: number;
  label?: string;
}

const NADEL = L.divIcon({
  className: "pv-nadel",
  iconSize: [30, 40],
  iconAnchor: [15, 39],
  html: '<svg viewBox="0 0 30 40" width="30" height="40"><path d="M15 39C9 28 2 23 2 14a13 13 0 0 1 26 0c0 9-7 14-13 25z" fill="#2f6b00" stroke="#fff" stroke-width="2"/><circle cx="15" cy="14" r="5" fill="#fff"/></svg>',
});

export function StandortBlock({ melde }: { melde: (m: { ok: boolean; text: string }) => void }) {
  const bezug = useRef<HTMLDivElement>(null);
  const karte = useRef<L.Map | null>(null);
  const nadel = useRef<L.Marker | null>(null);
  const [stand, setStand] = useState<Standort | null>(null);
  const [wahl, setWahl] = useState<Standort | null>(null); // noch nicht gespeichert
  const [suche, setSuche] = useState("");
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState("");
  const [auf, setAuf] = useState(false);
  const jetzt = wahl ?? stand;
  useEffect(() => {
    fetch("api/pvanlagen/standort")
      .then((r) => r.json())
      .then((j) => {
        if (j.standort) {
          setStand(j.standort);
        } else {
          setAuf(true);
        }
      })
      .catch(() => {});
  }, []);

  const setze = useCallback((lat: number, lon: number, zentrieren = false) => {
    const aktuelleKarte = karte.current;
    if (!aktuelleKarte) return;
    if (nadel.current) {
      nadel.current.setLatLng([lat, lon]);
    } else {
      nadel.current = L.marker([lat, lon], { icon: NADEL, draggable: true }).addTo(aktuelleKarte);
      nadel.current.on("dragend", () => {
        const p = nadel.current!.getLatLng();
        setWahl({ lat: p.lat, lon: p.lng });
      });
    }

    if (zentrieren) aktuelleKarte.setView([lat, lon], 15);
  }, []);

  useEffect(() => {
    if (!auf || !bezug.current) return;
    const neueKarte = L.map(bezug.current).setView([51.16, 10.45], 6);
    karte.current = neueKarte;
    osmKarte(neueKarte);
    neueKarte.on("click", (e: L.LeafletMouseEvent) => {
      setze(e.latlng.lat, e.latlng.lng);
      setWahl({ lat: e.latlng.lat, lon: e.latlng.lng });
    });
    if (jetzt) setze(jetzt.lat, jetzt.lon, true);
    return () => {
      neueKarte.remove();
      karte.current = null;
      nadel.current = null;
    };
  }, [auf]);

  const suchen = async () => {
    const suchtext = suche.trim();
    if (!suchtext) return;
    setBusy(true);
    setFehler("");
    try {
      const [t] = await osmSuche(suchtext);
      if (t) {
        const s = { lat: Number(t.lat), lon: Number(t.lon), label: String(t.display_name ?? suchtext) };
        setze(s.lat, s.lon, true);
        setWahl(s);
      } else {
        setFehler("Zu dieser Adresse gibt es keinen Treffer.");
      }
    } catch {
      setFehler("Die Adresssuche ist nicht erreichbar.");
    }

    setBusy(false);
  };

  const speichern = async () => {
    if (!wahl) return;
    const ergebnis = await sende("api/pvanlagen/standort", { lat: wahl.lat, lon: wahl.lon, label: wahl.label ?? "" });
    if (ergebnis.ok) {
      setStand(wahl);
      setWahl(null);
    }
    melde(
      ergebnis.ok
        ? { ok: true, text: "Standort gespeichert." }
        : { ok: false, text: `Standort nicht gespeichert: ${ergebnis.error}` },
    );
  };

  return (
    <Karte
      titel="Standort"
      zusatz={jetzt ? `${zahlText(jetzt.lat, 4)}, ${zahlText(jetzt.lon, 4)}` : "nicht gesetzt"}
      info={
        <p>
          FLUX braucht den Standort für Wetter, Sonnenstand und Ertragsprognose. Suche eine Adresse oder tippe auf die
          Karte, die Nadel lässt sich verschieben.
        </p>
      }
      rechts={
        <button type="button" className="ui-btn" aria-expanded={auf} onClick={() => setAuf(!auf)}>
          {auf ? "Karte schließen" : "Ändern"}
        </button>
      }
    >
      {jetzt?.label && <div className="ui-neben">{jetzt.label}</div>}
      {auf && (
        <>
          <form
            className="ui-reihe"
            onSubmit={(e) => {
              e.preventDefault();
              suchen();
            }}
          >
            <input
              type="search"
              className="ui-eingabe"
              style={{ flex: "1 1 200px" }}
              aria-label="Adresse suchen"
              placeholder="Straße und Ort"
              value={suche}
              onChange={(e) => setSuche(e.target.value)}
            />
            <button className="ui-btn" disabled={busy || !suche.trim()}>
              {busy ? "Sucht …" : "Suchen"}
            </button>
          </form>
          {fehler && <Hinweisbox art="fehler">{fehler}</Hinweisbox>}
          <div ref={bezug} className="pv-karte" />
        </>
      )}
      {wahl && (
        <div className="ui-reihe" style={{ marginTop: 8 }}>
          <button type="button" className="ui-btn haupt" onClick={speichern}>
            Standort speichern
          </button>
          <button
            type="button"
            className="ui-btn"
            onClick={() => {
              setWahl(null);
              if (stand) {
                setze(stand.lat, stand.lon, true);
              } else {
                nadel.current?.remove();
                nadel.current = null;
              }
            }}
          >
            Verwerfen
          </button>
        </div>
      )}
    </Karte>
  );
}
