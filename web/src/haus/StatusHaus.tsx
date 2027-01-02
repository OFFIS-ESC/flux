// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Bedienung der Haustechnik: Homematic (Alarm, Schloss, Rollläden, Raumklima),
// Hue-Leuchten, Klimageräte und Lüftung.

import { beschreibungZu } from "../../../server/src/geraete/bausteine/beschreibungen";
import { allgemeine, hauptschalter, punktText, type GeraeteStand } from "./geraeteStand";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { zahlText } from "../ui/chartUtils";
import type { SourceStatus } from "../types";
import {
  Hinweisbox,
  Karte,
  Klappzeile,
  Regler,
  Schalter,
  Schrittwahl,
  Symbol,
  Umschalter,
  Wahlzeile,
  Werteliste,
  type Rueckmeldung,
} from "../ui/Bausteine";
import { sende } from "../rahmen/server";

type Melde = (m: Rueckmeldung) => void;

// Geräteliste laden und nach einem Schaltbefehl den gewünschten Zustand zeigen,
// bis das Gerät ihn bestätigt oder die Frist abläuft.
function useGeraete<T>(url: string, id: (d: T) => string) {
  const [roh, setRoh] = useState<T[] | null>(null);
  const [extra, setExtra] = useState<any>(null);
  const [, neu] = useState(0);
  const offen = useRef<Record<string, { p: Partial<T>; bis: number }>>({});
  const laden = useCallback(() => {
    fetch(url)
      .then((r) => r.json())
      .then((j) => {
        if (j.ok) {
          setRoh(j.devices ?? j.geraete ?? []);
          setExtra(j);
        }
      })
      .catch(() => {});
  }, [url]);

  useEffect(() => {
    laden();
    const t = setInterval(laden, 10000);
    return () => clearInterval(t);
  }, [laden]);

  const liste =
    roh?.map((d) => {
      const o = offen.current[id(d)];
      return o && Date.now() < o.bis ? { ...d, ...o.p } : d;
    }) ?? null;

  const merke = (d: T, p: Partial<T>) => {
    const k = id(d);
    const alt = offen.current[k];
    offen.current[k] = { p: { ...(alt && Date.now() < alt.bis ? alt.p : {}), ...p }, bis: Date.now() + 5000 };
    neu((n) => n + 1);
  };

  const vergiss = (d: T) => {
    delete offen.current[id(d)];
    neu((n) => n + 1);
  };
  const nachladen = () => {
    setTimeout(laden, 1500);
    setTimeout(laden, 5200);
  };
  return { liste, extra, merke, vergiss, nachladen, laden };
}

const raumSort = (a: { room?: string; name: string }, b: { room?: string; name: string }) =>
  (a.room ?? "").localeCompare(b.room ?? "", "de") || a.name.localeCompare(b.name, "de");

const gruppiere = <T extends { room?: string }>(l: T[]) => {
  const m = new Map<string, T[]>();
  for (const d of l) {
    const r = d.room?.trim() || "Ohne Raum";
    m.set(r, [...(m.get(r) ?? []), d]);
  }
  return [...m.entries()].sort(([a], [b]) => a.localeCompare(b, "de"));
};

// `offen` gilt nur beim ersten Anzeigen. Sonst klappte der Raum zu, sobald man die letzte Lampe ausschaltet.
function Klapp({ titel, offen = false, children }: { titel: string; offen?: boolean; children: ReactNode }) {
  const [auf, setAuf] = useState(offen);
  return (
    <details
      className="ui-klapp"
      style={{ marginTop: 8 }}
      open={auf}
      onToggle={(e) => {
        if (e.target === e.currentTarget) setAuf(e.currentTarget.open);
      }}
    >
      <summary>{titel}</summary>
      {children}
    </details>
  );
}

// ---- Homematic ---------------------------------------------------------------
interface Ccu {
  id: string;
  name: string;
  room?: string;
  kind: string;
  datapoint: string;
  wert: number | boolean | string | null;
  einheit?: string;
  schaltbar?: boolean;
  sourceId: string;
  istGruppe?: boolean;
}

interface Alarm {
  modus: string;
  ausgeloest?: boolean;
}

const SCHLOSS: Record<string, string> = {
  LOCKED: "verriegelt",
  UNLOCKED: "entriegelt",
  OPEN: "offen",
  JAMMED: "klemmt oder ist nicht kalibriert",
};

const MODI = [
  { v: "unscharf", l: "Unscharf" },
  { v: "anwesenheit", l: "Anwesend" },
  { v: "vollschutz", l: "Vollschutz" },
];

function Homematic({ melde }: { melde: Melde }) {
  const { liste, extra, merke, vergiss, nachladen, laden } = useGeraete<Ccu>("api/ccu/devices", (d) => d.id);
  const [modusZiel, setModusZiel] = useState<{ v: string; t: number } | null>(null);
  if (!liste) return null;
  const schalte = async (d: Ccu, wert: boolean | number | string) => {
    if (wert !== "stop") merke(d, { wert });
    const r = await sende("api/ccu/switch", { sourceId: d.sourceId, iseId: d.id, wert });
    if (!r.ok) {
      vergiss(d);
      melde({ ok: false, text: `${d.name} wurde nicht geschaltet: ${r.error}` });
    }
    nachladen();
  };

  const alarmSetzen = async (sourceId: string, modus: string) => {
    setModusZiel({ v: modus, t: Date.now() });
    const ergebnis = await sende("api/ccu/alarm", { sourceId, modus });
    if (!ergebnis.ok) setModusZiel(null);
    melde(
      ergebnis.ok
        ? { ok: true, text: `Alarmanlage: ${MODI.find((x) => x.v === modus)?.l} gesendet.` }
        : { ok: false, text: `Alarmanlage nicht umgeschaltet: ${ergebnis.error}` },
    );

    setTimeout(laden, 1500);
    setTimeout(laden, 5000);
  };

  const sirene = async (sourceId: string, ausloesen: boolean) => {
    if (ausloesen && !confirm("Sirene wirklich auslösen? Es ertönt ein lauter Alarm.")) return;
    const r = await sende("api/ccu/sirene", { sourceId, ausloesen });
    melde(
      r.ok
        ? { ok: true, text: ausloesen ? "Sirene ausgelöst." : "Sirene gestoppt." }
        : { ok: false, text: `Sirene: ${r.error}` },
    );
  };

  const art = (k: string, f: (d: Ccu) => boolean = () => true) =>
    liste.filter((d) => d.kind === k && f(d)).sort(raumSort);

  const rollladen = (zentrale: Ccu) => {
    const pos = typeof zentrale.wert === "number" ? Math.round(zentrale.wert) : null;
    const geraetename = zentrale.istGruppe
      ? zentrale.name
      : `${zentrale.room ? `${zentrale.room}, ` : ""}${zentrale.name.replace(/^Rollladenaktor\s*/i, "") || "Rollladen"}`;

    const knopf = (symbol: "hoch" | "stopp" | "runter", beschriftung: string, wert: number | "stop") => (
      <button
        type="button"
        className="ui-btn ui-btn-quad"
        aria-label={`${geraetename} ${beschriftung}`}
        title={beschriftung}
        onClick={() => schalte(zentrale, wert)}
      >
        <Symbol name={symbol} groesse={16} />
      </button>
    );

    return (
      <Klappzeile
        key={zentrale.id}
        name={geraetename}
        wert={pos == null ? "–" : pos === 0 ? "offen" : pos === 100 ? "zu" : `${pos} %`}
        rechts={
          <span style={{ display: "flex", gap: 4 }}>
            {knopf("hoch", "hoch", 0)}
            {knopf("stopp", "anhalten", "stop")}
            {knopf("runter", "runter", 100)}
          </span>
        }
      >
        <Regler label="Geschlossen" wert={pos ?? 0} onSenden={(v) => schalte(zentrale, v)} />
      </Klappzeile>
    );
  };

  const gruppen = art("shutter", (d) => !!d.istGruppe);
  const einzeln = art("shutter", (d) => !d.istGruppe);
  const schloesser = art("lock");
  const schalter = art("switch");
  const dimmer = art("dimmer");
  const kontakte = art("contact");
  const offen = kontakte.filter((d) => d.wert === true);
  // Raumklima: Temperatur, Sollwert und Feuchte eines Sensors in eine Zeile.
  const klima = new Map<string, { raum: string; t?: number; soll?: number; f?: number; v?: number }>();
  for (const zentrale of liste) {
    if (["temperature", "climate", "humidity", "valve"].includes(zentrale.kind) && typeof zentrale.wert === "number") {
      const schluessel = `${zentrale.room ?? ""}|${zentrale.name}`;
      const raumklima = klima.get(schluessel) ?? { raum: zentrale.room || zentrale.name };
      if (zentrale.kind === "temperature") {
        raumklima.t = zentrale.wert;
      } else if (zentrale.kind === "climate") {
        raumklima.soll = zentrale.wert;
      } else if (zentrale.kind === "valve") {
        raumklima.v = zentrale.einheit === "%" ? zentrale.wert : zentrale.wert * 100;
      } else {
        raumklima.f = zentrale.wert;
      }

      klima.set(schluessel, raumklima);
    }
  }

  const raeume = [...klima.values()].sort((a, b) => a.raum.localeCompare(b.raum, "de"));
  const rest = liste
    .filter(
      (d) =>
        !["shutter", "lock", "switch", "dimmer", "contact", "temperature", "climate", "humidity", "valve"].includes(
          d.kind,
        ),
    )
    .sort(raumSort);

  const autos: Array<{ id: string; name: string; aktiv: boolean; zuletzt?: number }> = Object.values(
    extra?.automatisierungen ?? {},
  ).flat() as any;

  return (
    <>
      {Object.entries((extra?.alarm ?? {}) as Record<string, Alarm>).map(([sid, alarm]) => {
        const aktuellerModus = modusZiel && Date.now() - modusZiel.t < 6000 ? modusZiel.v : alarm.modus;
        return (
          <Karte
            key={sid}
            titel="Alarmanlage"
            zusatz={alarm.ausgeloest ? undefined : alarm.modus === "unscharf" ? "nicht scharf" : "scharf"}
          >
            {alarm.ausgeloest && (
              <Hinweisbox art="fehler">
                <b>Alarm ausgelöst</b>
              </Hinweisbox>
            )}
            <Umschalter
              breit
              label="Alarmanlage"
              optionen={MODI}
              wert={aktuellerModus}
              onChange={(m) => alarmSetzen(sid, m)}
            />
            <div className="ui-reihe" style={{ marginTop: 10 }}>
              {alarm.ausgeloest ? (
                <button type="button" className="ui-btn haupt" onClick={() => sirene(sid, false)}>
                  Sirene stoppen
                </button>
              ) : (
                <button type="button" className="ui-btn gefahr" onClick={() => sirene(sid, true)}>
                  Sirene auslösen
                </button>
              )}
            </div>
          </Karte>
        );
      })}
      {(schloesser.length > 0 || kontakte.length > 0) && (
        <Karte titel="Türen und Fenster">
          {schloesser.map((zentrale) => {
            const zustandstext = String(zentrale.wert ?? "").toUpperCase();
            return (
              <div key={zentrale.id} className="ui-wahlzeile" style={{ borderTop: 0 }}>
                <div className="ui-schritt-text">
                  <div>
                    {zentrale.name}
                    {zentrale.room ? `, ${zentrale.room}` : ""}
                  </div>
                  <div className={zustandstext === "JAMMED" || zustandstext === "OPEN" ? "ui-fehler" : "ui-neben"}>
                    {SCHLOSS[zustandstext] ?? "Zustand unbekannt"}
                  </div>
                </div>
                <div className="ui-reihe">
                  <button
                    type="button"
                    className="ui-btn"
                    disabled={zustandstext === "LOCKED"}
                    onClick={() => schalte(zentrale, "LOCKED")}
                  >
                    Verriegeln
                  </button>
                  <button
                    type="button"
                    className="ui-btn"
                    disabled={zustandstext === "UNLOCKED"}
                    onClick={() => {
                      if (confirm(`${zentrale.name} entriegeln?`)) schalte(zentrale, "UNLOCKED");
                    }}
                  >
                    Entriegeln
                  </button>
                  <button
                    type="button"
                    className="ui-btn gefahr"
                    onClick={() => {
                      if (confirm("Tür wirklich öffnen? Der Riegel wird ganz zurückgezogen, die Tür springt auf.")) {
                        schalte(zentrale, "OPEN");
                      }
                    }}
                  >
                    Öffnen
                  </button>
                </div>
              </div>
            );
          })}
          {kontakte.length > 0 && (
            <>
              <p style={{ marginTop: schloesser.length ? 8 : 0 }}>
                {offen.length === 0 ? (
                  <>
                    <b className="ui-gut">Alles geschlossen</b>{" "}
                    <span className="ui-neben">{kontakte.length} Kontakte</span>
                  </>
                ) : (
                  <b className="ui-fehler">
                    {offen.length} offen: {offen.map((d) => d.name.replace(/^Kontakt\s*/i, "")).join(", ")}
                  </b>
                )}
              </p>
              <Klapp titel="Alle Kontakte">
                <Werteliste
                  zeilen={kontakte.map((d) => [
                    d.name.replace(/^Kontakt\s*/i, ""),
                    <span className={d.wert === true ? "ui-schlecht" : undefined}>
                      {d.wert === true ? "offen" : d.wert === false ? "geschlossen" : "unbekannt"}
                    </span>,
                  ])}
                />
              </Klapp>
            </>
          )}
        </Karte>
      )}
      {(gruppen.length > 0 || einzeln.length > 0) && (
        <Karte
          titel="Rollläden"
          info={
            <p>0 % ist ganz offen, 100 % ganz geschlossen. Tippe auf eine Zeile, um eine Zwischenstellung zu wählen.</p>
          }
        >
          {gruppen.map(rollladen)}
          {einzeln.length > 0 &&
            (gruppen.length > 0 ? (
              <Klapp titel={`Einzelne Rollläden (${einzeln.length})`}>{einzeln.map(rollladen)}</Klapp>
            ) : (
              einzeln.map(rollladen)
            ))}
        </Karte>
      )}
      {raeume.length > 0 && (
        <Karte titel="Raumklima">
          <div className="ui-tabrahmen">
            <table className="ui-tab">
              <thead>
                <tr>
                  <th scope="col">Raum</th>
                  <th scope="col">jetzt</th>
                  <th scope="col">Soll</th>
                  <th scope="col">Feuchte</th>
                  {raeume.some((r) => r.v != null) && <th scope="col">Ventil</th>}
                </tr>
              </thead>
              <tbody>
                {raeume.map((r, i) => (
                  <tr key={i}>
                    <th scope="row">{r.raum}</th>
                    <td>{r.t != null ? `${zahlText(r.t, 1)} °C` : "–"}</td>
                    <td>{r.soll != null ? `${zahlText(r.soll, 1)} °C` : "–"}</td>
                    <td>{r.f != null ? `${zahlText(r.f, 0)} %` : "–"}</td>
                    {raeume.some((x) => x.v != null) && <td>{r.v != null ? `${zahlText(r.v, 0)} %` : "–"}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Karte>
      )}
      {(schalter.length > 0 || dimmer.length > 0 || rest.length > 0 || autos.length > 0) && (
        <Karte titel="Weitere Geräte">
          {schalter.map((zentrale) => (
            <Klappzeile
              key={zentrale.id}
              name={zentrale.name}
              neben={zentrale.room}
              rechts={
                <Schalter
                  aktiv={typeof zentrale.wert === "boolean" ? zentrale.wert : null}
                  label={zentrale.name}
                  onChange={(v) => schalte(zentrale, v)}
                />
              }
            />
          ))}
          {dimmer.map((d) => (
            <Klappzeile
              key={d.id}
              name={d.name}
              neben={d.room}
              wert={typeof d.wert === "number" ? `${zahlText(d.wert, 0)} %` : "–"}
            />
          ))}
          {rest.map((zentrale) => (
            <Klappzeile
              key={zentrale.id}
              name={zentrale.name}
              neben={zentrale.room}
              wert={
                zentrale.kind === "motion"
                  ? zentrale.wert
                    ? "Bewegung"
                    : "ruhig"
                  : typeof zentrale.wert === "boolean"
                    ? zentrale.wert
                      ? "ja"
                      : "nein"
                    : zentrale.wert == null
                      ? "–"
                      : `${zentrale.wert}${zentrale.einheit ? ` ${zentrale.einheit}` : ""}`
              }
            />
          ))}
          {autos.length > 0 && (
            <Klapp titel={`Automatisierungen (${autos.length})`}>
              {autos.map((fahrzeug) => (
                <Klappzeile
                  key={fahrzeug.id}
                  punkt={fahrzeug.aktiv ? "#3d9142" : "#a9b6ae"}
                  name={fahrzeug.name}
                  ruht={!fahrzeug.aktiv}
                  neben={
                    fahrzeug.zuletzt
                      ? `zuletzt ${new Date(fahrzeug.zuletzt).toLocaleString("de-DE", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })}`
                      : undefined
                  }
                />
              ))}
            </Klapp>
          )}
        </Karte>
      )}
    </>
  );
}

// ---- Philips Hue ---------------------------------------------------------------
interface Hue {
  serviceId: string;
  name: string;
  kind: string;
  room?: string;
  sourceId: string;
  on?: boolean;
  brightness?: number;
  hatDimmen?: boolean;
  hatFarbe?: boolean;
  colorX?: number;
  colorY?: number;
  motion?: boolean | null;
  temperature?: number;
  lightLevel?: number;
  batteryLevel?: number;
  unreachable?: boolean;
  enabled?: boolean;
}

// CIE-xy und RGB ineinander umrechnen (vereinfacht, für die Farbwahl genau genug).
function xyToHex(x: number, y: number): string {
  if (y <= 0) return "#ffffff";
  const z = 1 - x - y;
  const X = x / y;
  const Z = z / y;
  const gammawert = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
  const rgb = [
    X * 1.656492 - 0.354851 - Z * 0.255038,
    -X * 0.707196 + 1.655397 + Z * 0.036152,
    X * 0.051713 - 0.121364 + Z * 1.01153,
  ].map(gammawert);

  const groesster = Math.max(...rgb, 1);
  return `#${rgb
    .map((c) =>
      Math.max(0, Math.min(255, Math.round((c / groesster) * 255)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

function hexToXy(hex: string): { colorX: number; colorY: number } {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c > 0.04045 ? Math.pow((c + 0.055) / 1.055, 2.4) : c / 12.92));
  const X = r * 0.664511 + g * 0.154324 + b * 0.162028;
  const Y = r * 0.283881 + g * 0.668433 + b * 0.047685;
  const Z = r * 0.000088 + g * 0.07231 + b * 0.986039;
  const s = X + Y + Z;
  return s <= 0 ? { colorX: 0.3127, colorY: 0.329 } : { colorX: +(X / s).toFixed(4), colorY: +(Y / s).toFixed(4) };
}

// Gesendet wird erst, wenn die Farbauswahl geschlossen ist.
function Farbwahl({ wert, onSenden }: { wert: string; onSenden: (v: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const bezug = useRef(onSenden);
  bezug.current = onSenden;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const f = () => bezug.current(el.value);
    el.addEventListener("change", f);
    return () => el.removeEventListener("change", f);
  }, []);

  useEffect(() => {
    if (ref.current && document.activeElement !== ref.current) ref.current.value = wert;
  }, [wert]);
  return (
    <label className="ui-regler">
      <span>Farbe</span>
      <input ref={ref} type="color" className="ui-farbe" style={{ flex: "none" }} defaultValue={wert} />
    </label>
  );
}

function Licht({ melde }: { melde: Melde }) {
  const { liste, merke, vergiss, nachladen } = useGeraete<Hue>("api/hue/devices", (d) => d.serviceId);
  if (!liste?.length) return null;
  const lampen = liste.filter((d) => d.kind === "light");
  const sensoren = liste.filter((d) => d.kind !== "light").sort(raumSort);
  const eingeschaltetZahl = lampen.filter((d) => d.on).length;
  const schalte = async (d: Hue, p: { on?: boolean; brightness?: number; colorX?: number; colorY?: number }) => {
    const on = p.on ?? d.on ?? true;
    merke(d, { ...p, on });
    const r = await sende("api/hue/switch", { sourceId: d.sourceId, serviceId: d.serviceId, on, ...p });
    if (!r.ok) {
      vergiss(d);
      melde({ ok: false, text: `${d.name} wurde nicht geschaltet: ${r.error}` });
    }
    nachladen();
  };

  const wert = (d: Hue) => {
    if (d.enabled === false) return "ausgeschaltet";
    if (d.kind === "motion") return d.motion == null ? "–" : d.motion ? "Bewegung" : "ruhig";
    if (d.kind === "temperature") return d.temperature != null ? `${zahlText(d.temperature, 1)} °C` : "–";
    if (d.kind === "light_level") return d.lightLevel != null ? zahlText(d.lightLevel, 0) : "–";
    if (d.kind === "device_power") return d.batteryLevel != null ? `${d.batteryLevel} %` : "–";
    return "–";
  };

  const ART: Record<string, string> = {
    motion: "Bewegung",
    temperature: "Temperatur",
    light_level: "Helligkeit",
    device_power: "Batterie",
  };

  return (
    <Karte
      titel="Licht"
      zusatz={eingeschaltetZahl === 0 ? "alles aus" : `${eingeschaltetZahl} von ${lampen.length} an`}
      info={
        <p>
          Tippe auf eine eingeschaltete Leuchte, um Helligkeit und Farbe zu ändern. „Nicht erreichbar“ heißt meist, dass
          der Lichtschalter an der Wand aus ist.
        </p>
      }
    >
      {gruppiere(lampen).map(([raum, leuchten]) => {
        const eingeschaltet = leuchten.filter((d) => d.on).length;
        return (
          <Klapp key={raum} titel={`${raum}${eingeschaltet ? `, ${eingeschaltet} an` : ""}`} offen={eingeschaltet > 0}>
            {leuchten.sort(raumSort).map((leuchte) => (
              <Klappzeile
                key={leuchte.serviceId}
                name={leuchte.name}
                ruht={leuchte.unreachable}
                neben={leuchte.unreachable ? "nicht erreichbar" : undefined}
                wert={leuchte.on && leuchte.hatDimmen ? `${zahlText(leuchte.brightness ?? 100, 0)} %` : undefined}
                rechts={
                  <Schalter
                    aktiv={leuchte.on === true}
                    label={`${leuchte.name}, ${raum}`}
                    onChange={(on) => schalte(leuchte, { on })}
                  />
                }
              >
                {leuchte.on && (leuchte.hatDimmen || leuchte.hatFarbe) ? (
                  <>
                    {leuchte.hatDimmen && (
                      <Regler
                        label="Helligkeit"
                        min={1}
                        wert={Math.round(leuchte.brightness ?? 100)}
                        onSenden={(brightness) => schalte(leuchte, { brightness })}
                      />
                    )}
                    {leuchte.hatFarbe && (
                      <Farbwahl
                        wert={
                          leuchte.colorX != null && leuchte.colorY != null
                            ? xyToHex(leuchte.colorX, leuchte.colorY)
                            : "#ffffff"
                        }
                        onSenden={(h) => schalte(leuchte, hexToXy(h))}
                      />
                    )}
                  </>
                ) : undefined}
              </Klappzeile>
            ))}
          </Klapp>
        );
      })}
      {sensoren.length > 0 && (
        <Klapp titel={`Sensoren (${sensoren.length})`}>
          <Werteliste
            zeilen={sensoren.map((d) => [`${d.room ? `${d.room}, ` : ""}${ART[d.kind] ?? d.name}`, wert(d)])}
          />
        </Klapp>
      )}
    </Karte>
  );
}

// ---- Klimageräte ---------------------------------------------------------------
interface Ac {
  sourceId: string;
  ok: boolean;
  power?: boolean;
  mode?: string;
  temp?: number;
  roomTemp?: number;
  fan?: string;
  vane?: string;
  wideVane?: string;
  action?: string;
  compressorFrequency?: number;
  label?: string;
}

const AC_MODUS = [
  { v: "AUTO", l: "Auto" },
  { v: "HEAT", l: "Heizen" },
  { v: "COOL", l: "Kühlen" },
  { v: "DRY", l: "Trocknen" },
  { v: "FAN_ONLY", l: "Lüften" },
];

const AC_AKTION: Record<string, string> = {
  off: "aus",
  idle: "Pause",
  heating: "heizt",
  cooling: "kühlt",
  drying: "trocknet",
  fan: "lüftet",
};

const STUFEN: Record<string, string> = { AUTO: "Auto", QUIET: "Leise", SWING: "Schwenken" };

const stufen = (l: string[]) => l.map((v) => ({ v, l: STUFEN[v] ?? (/^\d$/.test(v) ? `Stufe ${v}` : v) }));

const BREIT = [
  { v: "<<", l: "ganz links" },
  { v: "<", l: "links" },
  { v: "|", l: "Mitte" },
  { v: ">", l: "rechts" },
  { v: ">>", l: "ganz rechts" },
  { v: "SWING", l: "Schwenken" },
];

function Klima({ quellen, melde }: { quellen: string[]; melde: Melde }) {
  const { liste, merke, vergiss, nachladen } = useGeraete<Ac>("api/klima/devices", (d) => d.sourceId);
  const setze = async (d: Ac, feld: keyof Ac, wert: string | number | boolean) => {
    merke(d, { [feld]: wert } as Partial<Ac>);
    const r = await sende("api/klima/set", { sourceId: d.sourceId, feld, wert });
    if (!r.ok) {
      vergiss(d);
      melde({ ok: false, text: `${d.label ?? "Klimagerät"}: ${r.error}` });
    }
    nachladen();
  };

  return (
    <>
      {(liste ?? [])
        .filter((d) => quellen.includes(d.sourceId))
        .map((klimaanlage) => {
          const aktiv = klimaanlage.power === true;
          const gross = (v?: string) => (v ?? "").toUpperCase();
          return (
            <Karte
              key={klimaanlage.sourceId}
              titel={klimaanlage.label ?? "Klimagerät"}
              rechts={
                klimaanlage.ok ? (
                  <Schalter
                    aktiv={klimaanlage.power ?? null}
                    label={`${klimaanlage.label} ein oder aus`}
                    onChange={(v) => setze(klimaanlage, "power", v)}
                  />
                ) : undefined
              }
            >
              {!klimaanlage.ok ? (
                <div className="ui-leer">Das Gerät ist nicht erreichbar.</div>
              ) : (
                <div className="ui-reihen">
                  <Werteliste
                    zeilen={[
                      klimaanlage.roomTemp != null && ["Raumtemperatur", `${zahlText(klimaanlage.roomTemp, 1)} °C`],
                      aktiv &&
                        !!klimaanlage.action && [
                          "Tätigkeit",
                          AC_AKTION[klimaanlage.action.toLowerCase()] ?? klimaanlage.action,
                        ],
                      aktiv &&
                        !!klimaanlage.compressorFrequency && [
                          "Verdichter",
                          `${zahlText(klimaanlage.compressorFrequency, 0)} Hz`,
                        ],
                    ]}
                  />
                  {aktiv && klimaanlage.temp != null && (
                    <Schrittwahl
                      label="Zieltemperatur"
                      einheit="°C"
                      min={16}
                      max={31}
                      wert={Math.round(klimaanlage.temp)}
                      onSenden={(v) => setze(klimaanlage, "temp", v)}
                    />
                  )}
                  {aktiv && (
                    <Klapp titel="Betriebsart und Luftstrom">
                      <Wahlzeile
                        label="Betriebsart"
                        optionen={AC_MODUS}
                        wert={gross(klimaanlage.mode)}
                        onChange={(v) => setze(klimaanlage, "mode", v)}
                      />
                      <Wahlzeile
                        label="Lüfter"
                        optionen={stufen(["AUTO", "QUIET", "1", "2", "3", "4"])}
                        wert={gross(klimaanlage.fan)}
                        onChange={(v) => setze(klimaanlage, "fan", v)}
                      />
                      <Wahlzeile
                        label="Lamelle, Höhe"
                        optionen={stufen(["AUTO", "SWING", "1", "2", "3", "4", "5"])}
                        wert={gross(klimaanlage.vane)}
                        onChange={(v) => setze(klimaanlage, "vane", v)}
                      />
                      <Wahlzeile
                        label="Lamelle, Seite"
                        optionen={BREIT}
                        wert={gross(klimaanlage.wideVane) || "|"}
                        onChange={(v) => setze(klimaanlage, "wideVane", v)}
                      />
                    </Klapp>
                  )}
                </div>
              )}
            </Karte>
          );
        })}
    </>
  );
}

// ---- Lüftung -------------------------------------------------------------------
interface Vallox {
  sourceId: string;
  ok: boolean;
  on?: boolean;
  speed?: number;
  heating?: boolean;
  fault?: boolean;
  serviceNeeded?: boolean;
  tempInside?: number;
  tempOutside?: number;
  tempIncoming?: number;
  tempExhaust?: number;
  label?: string;
}

function Lueftung({ quellen, melde }: { quellen: string[]; melde: Melde }) {
  const { liste, merke, vergiss, nachladen } = useGeraete<Vallox>("api/vallox/devices", (d) => d.sourceId);
  const setze = async (d: Vallox, feld: "power" | "speed", wert: boolean | number) => {
    merke(d, feld === "power" ? { on: wert === true } : { speed: Number(wert) });
    const r = await sende("api/vallox/set", { sourceId: d.sourceId, feld, wert });
    if (!r.ok) {
      vergiss(d);
      melde({ ok: false, text: `Lüftung: ${r.error}` });
    }
    nachladen();
  };

  const tarifzeile = (l: string, v?: number): [string, string] | false => v != null && [l, `${zahlText(v, 1)} °C`];
  return (
    <>
      {(liste ?? [])
        .filter((d) => quellen.includes(d.sourceId))
        .map((vallox) => (
          <Karte
            key={vallox.sourceId}
            titel={vallox.label ?? "Lüftung"}
            rechts={
              vallox.ok ? (
                <Schalter
                  aktiv={vallox.on ?? null}
                  label="Lüftung ein oder aus"
                  onChange={(v) => setze(vallox, "power", v)}
                />
              ) : undefined
            }
          >
            {!vallox.ok ? (
              <div className="ui-leer">Die Lüftung ist nicht erreichbar.</div>
            ) : (
              <div className="ui-reihen">
                {vallox.fault && <Hinweisbox art="fehler">Die Lüftung meldet eine Störung.</Hinweisbox>}
                {vallox.serviceNeeded && <Hinweisbox>Eine Wartung ist fällig.</Hinweisbox>}
                {vallox.on && vallox.speed != null && (
                  <Schrittwahl
                    label="Lüfterstufe"
                    einheit=""
                    min={1}
                    max={8}
                    wert={vallox.speed}
                    onSenden={(v) => setze(vallox, "speed", v)}
                  />
                )}
                <Werteliste
                  zeilen={[
                    tarifzeile("Raumluft", vallox.tempInside),
                    tarifzeile("Außenluft", vallox.tempOutside),
                    tarifzeile("Zuluft", vallox.tempIncoming),
                    tarifzeile("Fortluft", vallox.tempExhaust),
                    vallox.heating && ["Nachheizung", "läuft"],
                  ]}
                />
              </div>
            )}
          </Karte>
        ))}
    </>
  );
}

// ---- Geräte aus server/src/geraete/bausteine, die keine eigene Karte haben ------
function Geraetekarten({ melde }: { melde: Melde }) {
  const { liste, merke, vergiss, nachladen } = useGeraete<GeraeteStand>("api/bausteine", (g) => g.sourceId);
  const setze = async (g: GeraeteStand, befehl: string, punkt: string, wert: boolean | number | string) => {
    merke(g, { werte: { ...g.werte, [punkt]: wert } });
    const r = await sende("api/bausteine/schalten", { sourceId: g.sourceId, befehl, wert });
    if (!r.ok) {
      vergiss(g);
      melde({ ok: false, text: `${g.label} wurde nicht geschaltet: ${r.error}` });
    }
    nachladen();
  };

  return (
    <>
      {allgemeine(liste ?? []).map((geraet) => {
        const beschreibung = beschreibungZu(geraet.rolle)!;
        const befehle = Object.entries(beschreibung.befehle ?? {});
        const haupt = hauptschalter(geraet);
        const bedient = new Set(befehle.map(([, x]) => x.punkt));
        return (
          <Karte
            key={geraet.sourceId}
            titel={geraet.label}
            rechts={
              geraet.ok && haupt ? (
                <Schalter
                  aktiv={haupt.an}
                  label={`${haupt.name} ein oder aus`}
                  onChange={(v) => setze(geraet, haupt.befehl, beschreibung.befehle![haupt.befehl].punkt, v)}
                />
              ) : undefined
            }
          >
            {!geraet.ok ? (
              <div className="ui-leer">Das Gerät ist nicht erreichbar.</div>
            ) : (
              <div className="ui-reihen">
                {befehle.map(([schluessel, x]) => {
                  const wert = geraet.werte[x.punkt];
                  if (x.art === "auswahl") {
                    return (
                      <Wahlzeile
                        key={schluessel}
                        label={x.name}
                        optionen={(x.optionen ?? []).map(([v, l]) => ({ v, l }))}
                        wert={typeof wert === "string" ? wert : undefined}
                        onChange={(v) => setze(geraet, schluessel, x.punkt, v)}
                      />
                    );
                  }
                  return (
                    x.art === "zahl" &&
                    typeof wert === "number" && (
                      <Schrittwahl
                        key={schluessel}
                        label={x.name}
                        einheit={x.einheit ?? ""}
                        min={x.min ?? 0}
                        max={x.max ?? 100}
                        schritt={x.schritt}
                        wert={wert}
                        onSenden={(v) => setze(geraet, schluessel, x.punkt, v)}
                      />
                    )
                  );
                })}
                <Werteliste
                  zeilen={Object.entries(beschreibung.messpunkte).map(([k, punkt]): [string, string] | false => {
                    const text = bedient.has(k) ? undefined : punktText(punkt, geraet.werte[k]);
                    return text != null && [punkt.name, text];
                  })}
                />
              </div>
            )}
          </Karte>
        );
      })}
    </>
  );
}

export function StatusHaus({ sources, melde }: { sources: SourceStatus[]; melde: Melde }) {
  const ids = (r: string) => sources.filter((s) => s.enabled && s.role === r).map((s) => s.key);
  return (
    <div className="ui-saeulen">
      {ids("ccuHub").length > 0 && <Homematic melde={melde} />}
      {(ids("hueBridge").length > 0 || ids("ccuHub").length > 0) && <Licht melde={melde} />}
      {ids("mitsubishiAc").length > 0 && <Klima quellen={ids("mitsubishiAc")} melde={melde} />}
      {ids("vallox").length > 0 && <Lueftung quellen={ids("vallox")} melde={melde} />}
      <Geraetekarten melde={melde} />
    </div>
  );
}
