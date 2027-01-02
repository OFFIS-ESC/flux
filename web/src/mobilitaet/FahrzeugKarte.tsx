// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Karte mit Standort und gefahrenen Strecken eines Fahrzeugs.

import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { zahlText } from "../ui/chartUtils";
import { osmKarte } from "./osm";
import { Blaettern, Karte, Umschalter, Werteliste } from "../ui/Bausteine";
import { isoLokal, kurz, plusTage } from "../ui/zeitraum";

interface FahrzeugDev {
  sourceId: string;
  label: string;
  brand?: string;
  ok: boolean;
  error?: string;
  lat?: number | null;
  lon?: number | null;
  soc?: number | null;
  rangeKm?: number | null;
  odometerKm?: number | null;
  charging?: boolean | null;
  pluggedIn?: boolean | null;
  limitSoc?: number | null;
  ts?: number;
  persistPos?: boolean;
  validUntil?: string | null;
  tokenTageRest?: number | null;
  timeToFullMin?: number | null;
  doorsLocked?: boolean | null;
  anyDoorOpen?: boolean | null;
  trunkOpen?: boolean | null;
  climateOn?: boolean | null;
  innenTemp?: number | null;
  twelveVSoc?: number | null;
}

interface TrackPunkt {
  ts: string;
  lat: number;
  lon: number;
  soc: number | null;
}

export function FahrzeugKarte() {
  const [devs, setDevs] = useState<FahrzeugDev[]>([]);
  const [laden, setLaden] = useState(true);

  const load = () => {
    fetch("api/vehicle/devices")
      .then((r) => r.json())
      .then((j) => {
        if (j.ok) setDevs(j.devices ?? []);
        setLaden(false);
      })
      .catch(() => setLaden(false));
  };

  useEffect(() => {
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, []);

  if (laden) return null;
  if (devs.length === 0) return null; // keine Pleos-Quelle konfiguriert

  return (
    <>
      {devs.map((d) => (
        <FahrzeugKarteEine key={d.sourceId} dev={d} />
      ))}
    </>
  );
}

function FahrzeugKarteEine({ dev }: { dev: FahrzeugDev }) {
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const [track, setTrack] = useState<TrackPunkt[]>([]);
  const [tage, setTage] = useState(1); // Spanne: 1/2/4/7 Tage
  const [bisTag, setBisTag] = useState<string>(() => isoLokal()); // Enddatum des Zeitraums

  // Positionsverlauf des gewählten Zeitraums laden (nur wenn Persistierung aktiv).
  useEffect(() => {
    if (!dev.persistPos) {
      setTrack([]);
      return;
    }
    fetch(`api/vehicle/track?sourceId=${encodeURIComponent(dev.sourceId)}&bis=${bisTag}&tage=${tage}`)
      .then((r) => r.json())
      .then((j) => {
        if (j.ok) setTrack(j.track ?? []);
      })
      .catch(() => {});
  }, [dev.sourceId, dev.persistPos, bisTag, tage]);

  // Pfeilnavigation: Zeitraum um seine Spanne nach vorne/hinten verschieben.
  const verschiebe = (richtung: -1 | 1) => {
    const n = plusTage(bisTag, richtung * tage);
    const heute = isoLokal();
    setBisTag(n > heute ? heute : n);
  };

  const istHeute = bisTag >= isoLokal();

  // Karte einmal initialisieren. Nicht jedes Auto meldet seinen Standort.
  const mitOrt = dev.lat != null && dev.lon != null;
  useEffect(() => {
    if (!mapEl.current || mapRef.current) return;
    const start: [number, number] = dev.lat != null && dev.lon != null ? [dev.lat, dev.lon] : [51.163, 10.448];
    const map = L.map(mapEl.current).setView(start, dev.lat != null ? 14 : 6);
    osmKarte(map);
    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mitOrt, dev.persistPos]);

  // Marker + Chronologie neu zeichnen, wenn sich Standort oder Track ändern.
  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();

    // Frühere Standorte (dezent) + Verbindungslinien.
    if (track.length > 0) {
      const linie = track.map((p) => [p.lat, p.lon] as [number, number]);
      L.polyline(linie, { color: "#4a78c2", weight: 3, opacity: 0.5 }).addTo(layer);
      track.forEach((trackPunkt, i) => {
        const istLetzter = i === track.length - 1;
        if (istLetzter) return; // der letzte wird als aktueller Standort separat hervorgehoben
        L.circleMarker([trackPunkt.lat, trackPunkt.lon], {
          radius: 4,
          color: "#4a78c2",
          weight: 1,
          fillColor: "#8fb0d9",
          fillOpacity: 0.7,
        })
          .addTo(layer)
          .bindTooltip(
            `${trackPunkt.ts.slice(11, 16)}${trackPunkt.soc != null ? ` · ${Math.round(trackPunkt.soc)}%` : ""}`,
          );
      });
    }

    // Aktueller Standort: deutlich hervorgehoben.
    if (dev.lat != null && dev.lon != null) {
      const istGeladen = dev.charging === true;
      const icon = L.divIcon({
        className: "fz-marker",
        html: `<div class="fz-pin${istGeladen ? " laedt" : ""}">🚗</div>`,
        iconSize: [34, 34],
        iconAnchor: [17, 34],
      });

      L.marker([dev.lat, dev.lon], { icon, zIndexOffset: 1000 })
        .addTo(layer)
        .bindTooltip(`Aktuell${dev.soc != null ? ` · ${Math.round(dev.soc)}%` : ""}`, { permanent: false });
      map.setView([dev.lat, dev.lon], map.getZoom() < 12 ? 14 : map.getZoom());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dev.lat, dev.lon, dev.charging, track]);

  const fmt = (v: number | null | undefined, einh: string, nk = 0) => (v == null ? "–" : `${zahlText(v, nk)} ${einh}`);
  const ttf = dev.timeToFullMin;

  return (
    <Karte
      titel={dev.label}
      zusatz={mitOrt ? "Fahrzeug und Standort" : "Fahrzeug"}
      rechts={
        dev.ts ? (
          <span className="ui-neben">
            Stand {new Date(dev.ts).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })} Uhr
          </span>
        ) : undefined
      }
    >
      {!dev.ok && <p className="ui-fehler">Abruf fehlgeschlagen: {dev.error ?? "keine Antwort"}</p>}
      {dev.tokenTageRest != null && dev.tokenTageRest <= 14 && (
        <p className="ui-fehler">
          Der Pleos-API-Key {dev.tokenTageRest <= 0 ? "ist abgelaufen" : `läuft in ${dev.tokenTageRest} Tag(en) ab`}.
          Bitte im Pleos Playground erneuern und in der Quellenkonfiguration eintragen.
        </p>
      )}
      <div className="ui-spalten">
        <Werteliste
          zeilen={[
            ["Ladestand", fmt(dev.soc, "%")],
            ["Reichweite", fmt(dev.rangeKm, "km")],
            ["Kilometerstand", fmt(dev.odometerKm, "km")],
            [
              "Ladekabel",
              dev.charging ? "lädt" : dev.pluggedIn ? "verbunden" : dev.pluggedIn == null ? "–" : "getrennt",
            ],
            dev.charging &&
              ttf != null && [
                "Ladezeit bis voll",
                ttf >= 60 ? `${Math.floor(ttf / 60)} h ${ttf % 60} min` : `${ttf} min`,
              ],
            dev.limitSoc != null && dev.limitSoc > 0 && ["Ladeziel im Auto", fmt(dev.limitSoc, "%")],
            dev.doorsLocked != null && ["Verriegelung", dev.doorsLocked ? "verriegelt" : "offen"],
            dev.climateOn != null && ["Klimatisierung", dev.climateOn ? "an" : "aus"],
            dev.innenTemp != null && ["Innentemperatur", fmt(dev.innenTemp, "°C", 1)],
            dev.twelveVSoc != null && ["12-V-Batterie", fmt(dev.twelveVSoc, "%")],
          ]}
        />
        <div>
          {(mitOrt || dev.persistPos) && <div ref={mapEl} className="fz-karte" />}
          {!mitOrt && !dev.persistPos ? null : dev.persistPos ? (
            <div className="ui-zeitraum" style={{ marginTop: 8 }}>
              <Umschalter
                label="Zeitraum des Standortverlaufs"
                optionen={[
                  { v: 1, l: "1 Tag" },
                  { v: 2, l: "2 Tage" },
                  { v: 4, l: "4 Tage" },
                  { v: 7, l: "Woche" },
                ]}
                wert={tage}
                onChange={setTage}
              />
              <Blaettern
                text={tage === 1 ? kurz(bisTag) : `${kurz(plusTage(bisTag, 1 - tage))} bis ${kurz(bisTag)}`}
                zurueckText="Früherer Zeitraum"
                vorText="Späterer Zeitraum"
                zurueck={() => verschiebe(-1)}
                vor={istHeute ? undefined : () => verschiebe(1)}
                eingabe={{
                  type: "date",
                  value: bisTag,
                  max: isoLokal(),
                  onChange: setBisTag,
                  label: "Letzten Tag wählen",
                }}
              />
              <span className="ui-neben">{track.length} Standorte</span>
            </div>
          ) : (
            <p className="ui-neben" style={{ marginTop: 6 }}>
              Für die Karte mit den Fahrten schalte bei der Quelle unter „Aufzeichnen“ die Standorte ein.
            </p>
          )}
        </div>
      </div>
    </Karte>
  );
}
