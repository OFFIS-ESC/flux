// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Status“: Dienste, Quellen ohne Werte, Senken und MQTT-Topics.

import { BESCHREIBUNGEN } from "../../../server/src/geraete/bausteine/beschreibungen";
import { Fehlerhinweis } from "../ui/Fehlerhinweis";
import { useCallback, useEffect, useState } from "react";
import { messwertText, zahlText } from "../ui/chartUtils";
import { effectiveIcon } from "../ui/iconDefaults";
import { StoerungsKarte } from "./Stoerungen";
import { StatusHaus } from "../haus/StatusHaus";
import type { FullState, SinkStatus, SourceStatus } from "../types";
import {
  Hinweisbox,
  Karte,
  Kennzahl,
  Kennzahlen,
  Klappzeile,
  Meldung,
  Schalter,
  Seite,
  Umschalter,
  Werteliste,
  type Rueckmeldung,
} from "../ui/Bausteine";
import { sende } from "../rahmen/server";
import { darf, NurAnsehen } from "../rahmen/rechte";

type Ansicht = "quellen" | "haus" | "mqtt";

const GUT = "#3d9142",
  FEHLER = "#c62f26",
  NEUTRAL = "#a9b6ae";

// Senke, die Messwerte per MQTT sendet, etwa für ein Display
function Datensenke({ senke }: { senke: SinkStatus }) {
  const daten = senke.daten;
  const werte = daten?.topics.flatMap((t) => t.werte) ?? [];
  const fehlt = werte.some((w) => w.wert == null);
  const text = (w: { wert: number | null; einheit: string }) =>
    w.wert == null ? "kein Wert" : `${zahlText(w.wert, w.einheit === "W" ? 0 : 1)} ${w.einheit}`;
  let stoerung: string | undefined;
  if (daten && werte.length === 0) stoerung = "kein Wert ausgewählt";
  else if (daten && fehlt) stoerung = "Messwert fehlt";
  else if (daten && !daten.verbunden) stoerung = "MQTT-Broker nicht verbunden";

  return (
    <Klappzeile
      punkt={!senke.enabled || !daten ? NEUTRAL : stoerung ? FEHLER : GUT}
      name={senke.name}
      ruht={!senke.enabled}
      neben={senke.enabled ? (stoerung ?? "Daten per MQTT") : "inaktiv"}
      wert={!senke.enabled || !werte.length ? undefined : werte.length === 1 ? text(werte[0]) : `${werte.length} Werte`}
    >
      {daten?.topics.map((topic) => (
        <Werteliste
          key={topic.topic}
          zeilen={[
            ...topic.werte.map((w): [string, string] => [w.name, text(w)]),
            ["Topic", topic.topic],
            [
              "Zuletzt gesendet",
              !daten.verbunden && topic.gesendet
                ? "wartet auf Verbindung"
                : topic.gesendet
                  ? `${new Date(topic.gesendet).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })} Uhr`
                  : "seit dem Start noch nicht",
            ],
          ]}
        />
      ))}
    </Klappzeile>
  );
}

const bausteine = (passt: (b: (typeof BESCHREIBUNGEN)[number]) => unknown) =>
  BESCHREIBUNGEN.filter(passt).map((b) => b.rolle as string);

const HAUS = ["hueBridge", "ccuHub", "mitsubishiAc", ...bausteine((b) => b.befehle)];

const GRUPPEN: Array<{ rollen: string[]; titel: string }> = [
  { rollen: ["grid"], titel: "Netz" },
  { rollen: ["grid42c", "grid42cEmu"], titel: "Energy Sharing" },
  { rollen: ["pv"], titel: "PV-Erzeugung" },
  { rollen: ["batteryOut", "batteryIn", "acBattery", "dcBattery"], titel: "Speicher" },
  { rollen: ["consumer"], titel: "Verbraucher" },
  { rollen: ["evcc"], titel: "Wallbox" },
  { rollen: ["brennstoff"], titel: "Heizung" },
  { rollen: ["waterTank", "water"], titel: "Wasser" },
  { rollen: ["info", ...bausteine((b) => b.messwert), "helper"], titel: "Sensoren und Hilfswerte" },
  { rollen: HAUS, titel: "Haustechnik" },
  { rollen: ["sauger", ...bausteine((b) => !b.befehle && !b.messwert), "securitySpy"], titel: "Weitere Geräte" },
];

const vor = (ms: number | null | undefined) => {
  if (!ms) return "noch nie";
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return `vor ${s} s`;
  if (s < 5400) return `vor ${Math.round(s / 60)} min`;
  if (s < 172800) return `vor ${Math.round(s / 3600)} h`;
  return `vor ${Math.round(s / 86400)} Tagen`;
};

const fmt = (v: number | boolean | string, e = "") =>
  messwertText(v, e, (typeof v === "number" && Math.abs(v) >= 100) || e === "W" ? 1 : 2);

// Als gestört gilt eine Quelle, die seit dem Vierfachen ihres Abfrageintervalls
// nicht gelesen wurde. Über einen Schalter stromlose Geräte sind kein Fehler.
const gestoert = (s: SourceStatus) =>
  s.enabled && s.ausgeschaltet !== true && (s.lastSuccess == null || Date.now() - s.lastSuccess > s.intervalSec * 4000);

function Quellzeile({ quelle, melde }: { quelle: SourceStatus; melde: (m: Rueckmeldung) => void }) {
  const [ziel, setZiel] = useState<{ on: boolean; t: number } | null>(null); // geschaltet, noch nicht zurückgemeldet
  const schaltzustand = quelle.switchState ?? null;
  const wartet = ziel && Date.now() - ziel.t < 8000 && schaltzustand !== ziel.on ? ziel.on : null;
  const schlecht = gestoert(quelle);
  const icon = effectiveIcon({ icon: quelle.icon, deviceType: quelle.deviceType, role: quelle.role });
  const haupt = quelle.values[0];
  const schalte = async (on: boolean) => {
    setZiel({ on, t: Date.now() });
    const r = await sende("api/switch/test", { sourceId: quelle.switchVia ?? quelle.key, on });
    if (!r.ok) {
      setZiel(null);
      melde({ ok: false, text: `${quelle.label} wurde nicht geschaltet: ${r.error}` });
    }
  };

  return (
    <Klappzeile
      punkt={!quelle.enabled || quelle.ausgeschaltet ? NEUTRAL : schlecht ? FEHLER : GUT}
      icon={icon || undefined}
      name={quelle.label}
      ruht={!quelle.enabled}
      neben={
        !quelle.enabled
          ? "deaktiviert"
          : quelle.ausgeschaltet
            ? "ausgeschaltet"
            : schlecht
              ? quelle.lastSuccess
                ? `zuletzt gelesen ${vor(quelle.lastSuccess)}`
                : "noch nie gelesen"
              : undefined
      }
      wert={
        quelle.enabled && !schlecht && !quelle.ausgeschaltet && haupt && !HAUS.includes(quelle.role)
          ? fmt(haupt.value, haupt.unit)
          : undefined
      }
      rechts={
        quelle.switchable ? (
          <Schalter aktiv={wartet ?? schaltzustand} label={`${quelle.label} schalten`} onChange={schalte} />
        ) : undefined
      }
    >
      {quelle.lastError && quelle.enabled && <Fehlerhinweis erklaerung={quelle.fehler ?? { text: quelle.lastError }} />}
      <Werteliste
        zeilen={[
          ...(HAUS.includes(quelle.role)
            ? [["Einzelwerte", "siehe Haus"] as [string, string]]
            : quelle.values.map((v): [string, string] => [v.label, fmt(v.value, v.unit)])),
          ["Zuletzt gelesen", vor(quelle.lastSuccess)],
          ["Abfrage", `alle ${quelle.intervalSec} s`],
        ]}
      />
      {/^https?:/.test(quelle.url) && (
        <div className="ui-weblinks">
          <a href={quelle.url} target="_blank" rel="noreferrer">
            Adresse der Abfrage öffnen
          </a>
        </div>
      )}
    </Klappzeile>
  );
}

// Dienste mit eigener Schnittstelle: Fahrzeug, Spritpreise, CO₂-Intensität.
function Dienste() {
  const [auto, setAuto] = useState<any[]>([]);
  const [sprit, setSprit] = useState<any[]>([]);
  const [co2, setCo2] = useState<any>(null);
  useEffect(() => {
    const hole = (u: string, f: (j: any) => void) =>
      fetch(u)
        .then((r) => r.json())
        .then((j) => {
          if (j.ok) f(j);
        })
        .catch(() => {});

    const lade = () => {
      hole("api/vehicle/devices", (j) => setAuto(j.devices ?? []));
      hole("api/fuel/devices", (j) => setSprit(j.devices ?? []));
      hole("api/co2/config", setCo2);
    };

    lade();
    const wecker = setInterval(lade, 30000);
    return () => clearInterval(wecker);
  }, []);

  if (!auto.length && !sprit.length && !co2?.tokenGesetzt) return null;
  const min = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);
  return (
    <Karte titel="Dienste">
      {auto.map((fahrzeug) => (
        <Klappzeile
          key={fahrzeug.sourceId}
          punkt={fahrzeug.ok ? GUT : FEHLER}
          name={fahrzeug.label}
          neben={
            fahrzeug.ok
              ? fahrzeug.charging
                ? "lädt"
                : fahrzeug.pluggedIn
                  ? "verbunden"
                  : "nicht verbunden"
              : (fahrzeug.error ?? "nicht erreichbar")
          }
          wert={fahrzeug.ok && fahrzeug.soc != null ? `${zahlText(fahrzeug.soc, 0)} %` : undefined}
        >
          {fahrzeug.ok ? (
            <Werteliste
              zeilen={[
                fahrzeug.rangeKm != null && ["Reichweite", `${zahlText(fahrzeug.rangeKm, 0)} km`],
                fahrzeug.charging && fahrzeug.timeToFullMin != null && ["Voll in", min(fahrzeug.timeToFullMin)],
                fahrzeug.odometerKm != null && ["Kilometerstand", `${zahlText(fahrzeug.odometerKm, 0)} km`],
                fahrzeug.innenTemp != null && ["Innentemperatur", `${zahlText(fahrzeug.innenTemp, 1)} °C`],
                fahrzeug.doorsLocked != null && ["Türen", fahrzeug.doorsLocked ? "verriegelt" : "nicht verriegelt"],
                fahrzeug.lat != null &&
                  fahrzeug.lon != null && ["Position", `${zahlText(fahrzeug.lat, 4)}, ${zahlText(fahrzeug.lon, 4)}`],
              ]}
            />
          ) : undefined}
        </Klappzeile>
      ))}
      {sprit.map((tankstelle) => (
        <Klappzeile
          key={tankstelle.sourceId}
          punkt={tankstelle.ok ? GUT : FEHLER}
          name={tankstelle.stationName || tankstelle.label}
          neben={tankstelle.ok ? undefined : (tankstelle.error ?? "nicht erreichbar")}
          wert={tankstelle.ok && tankstelle.e10 != null ? `E10 ${zahlText(tankstelle.e10, 3)} €` : undefined}
        >
          {tankstelle.ok ? (
            <Werteliste
              zeilen={[
                tankstelle.e5 != null && ["Super E5", `${zahlText(tankstelle.e5, 3)} €`],
                tankstelle.e10 != null && ["Super E10", `${zahlText(tankstelle.e10, 3)} €`],
                tankstelle.diesel != null && ["Diesel", `${zahlText(tankstelle.diesel, 3)} €`],
              ]}
            />
          ) : undefined}
        </Klappzeile>
      ))}
      {co2?.tokenGesetzt && (
        <Klappzeile
          punkt={co2.aktuelleIntensitaet != null ? GUT : FEHLER}
          name="CO₂ im Netzstrom"
          neben={co2.aktuelleIntensitaet != null ? undefined : "gerade kein aktueller Wert"}
          wert={co2.aktuelleIntensitaet != null ? `${zahlText(co2.aktuelleIntensitaet, 0)} g/kWh` : undefined}
        >
          <Werteliste
            zeilen={[
              ["Zuletzt abgerufen", vor(co2.stand)],
              co2.daten?.punkte > 0 && ["Aufgezeichnet", `${co2.daten.tage} Tage`],
            ]}
          />
        </Klappzeile>
      )}
    </Karte>
  );
}

function Quellen({ state, melde }: { state: FullState; melde: (m: Rueckmeldung) => void }) {
  const [alle, setAlle] = useState(false);
  const bekannt = state.sources.filter((s) => GRUPPEN.some((g) => g.rollen.includes(s.role)));
  const aktive = bekannt.filter((s) => s.enabled);
  const aus = bekannt.length - aktive.length;
  const schlecht = aktive.filter(gestoert);
  return (
    <>
      <Kennzahlen>
        <Kennzahl
          label="Quellen in Ordnung"
          wert={String(aktive.length - schlecht.length)}
          neben={`von ${aktive.length} aktiven`}
        />
        <Kennzahl
          label="Gestört"
          wert={String(schlecht.length)}
          neben={schlecht.length === 0 ? "alles wird gelesen" : undefined}
        />
        <Kennzahl
          label="Ausgeschaltet"
          wert={String(aktive.filter((s) => s.ausgeschaltet).length)}
          neben="stromlos, kein Fehler"
        />
        <Kennzahl label="Deaktiviert" wert={String(aus)} />
      </Kennzahlen>
      {schlecht.length > 0 && (
        <Karte titel="Quellen ohne Werte">
          {schlecht.map((s) => (
            <Quellzeile key={s.key} quelle={s} melde={melde} />
          ))}
        </Karte>
      )}
      <div className="ui-saeulen">
        {GRUPPEN.map((g) => {
          const l = bekannt.filter((s) => g.rollen.includes(s.role) && (alle || s.enabled));
          return l.length === 0 ? null : (
            <Karte key={g.titel} titel={g.titel}>
              {l.map((s) => (
                <Quellzeile key={s.key} quelle={s} melde={melde} />
              ))}
            </Karte>
          );
        })}
        <Dienste />
        {state.sinks?.length > 0 && (
          <Karte
            titel="Senken"
            info={
              <p>
                Senken geben berechnete Werte nach außen weiter, zum Beispiel als nachgebildeter Stromzähler für einen
                Speicher oder als Messwert per MQTT für ein Display.
              </p>
            }
          >
            {state.sinks.map((senke) =>
              senke.sinkRole === "extHems" ? (
                <Datensenke key={senke.id} senke={senke} />
              ) : (
                <Klappzeile
                  key={senke.id}
                  punkt={senke.enabled ? GUT : NEUTRAL}
                  name={senke.name}
                  ruht={!senke.enabled}
                  neben={senke.enabled ? undefined : "inaktiv"}
                  wert={senke.enabled ? `${zahlText(senke.outputPowerW, 0)} W` : undefined}
                >
                  <Werteliste
                    zeilen={[
                      ["Grundlage", senke.baseSourceLabel],
                      ["Eigener Netzbezug", `${zahlText(senke.eigenBezugW, 0)} W`],
                      ["Bezug der Abnehmer", `${zahlText(senke.abnehmerBezugW, 0)} W`],
                    ]}
                  />
                </Klappzeile>
              ),
            )}
          </Karte>
        )}
      </div>
      {aus > 0 && (
        <button type="button" className="ui-btn" style={{ alignSelf: "flex-start" }} onClick={() => setAlle(!alle)}>
          {alle ? "Deaktivierte Quellen ausblenden" : `${aus} deaktivierte Quellen anzeigen`}
        </button>
      )}
    </>
  );
}

interface Topic {
  topic: string;
  count: number;
  lastTs: number;
  lastPayload: string;
}

const huebsch = (p: string) => {
  try {
    return JSON.stringify(JSON.parse(p), null, 2);
  } catch {
    return p || "(leer)";
  }
};

function Mqtt() {
  const [brokerstand, setBrokerstand] = useState<{
    laeuft: boolean;
    an?: boolean;
    app?: boolean;
    port: number;
    fehler: string | null;
    clients?: number;
  } | null>(null);

  const [topics, setTopics] = useState<Topic[]>([]);
  const [suche, setSuche] = useState("");
  useEffect(() => {
    const lade = () => {
      fetch("api/mqtt/status")
        .then((r) => r.json())
        .then((j) => {
          if (j.ok) setBrokerstand(j);
        })
        .catch(() => {});

      fetch("api/mqtt/topics")
        .then((r) => r.json())
        .then((j) => {
          if (j.ok) setTopics(j.topics ?? []);
        })
        .catch(() => {});
    };

    lade();
    const wecker = setInterval(lade, 5000);
    return () => clearInterval(wecker);
  }, []);

  if (!brokerstand) {
    return (
      <Karte>
        <div className="ui-leer">Wird geladen …</div>
      </Karte>
    );
  }

  const suchtext = suche.trim().toLowerCase();
  const treffer = suchtext ? topics.filter((t) => t.topic.toLowerCase().includes(suchtext)) : topics;
  return (
    <>
      {brokerstand.an === false && (
        <Hinweisbox>
          Der MQTT-Broker von FLUX ist ausgeschaltet.{" "}
          {brokerstand.app
            ? "Geräte können den „Mosquitto broker“ von Home Assistant verwenden, das wählst du bei der Quelle."
            : "Zum Einschalten FLUX_MQTT_PORT entfernen oder einen Port angeben."}
        </Hinweisbox>
      )}
      {!brokerstand.laeuft && brokerstand.an !== false && (
        <Hinweisbox art="fehler">
          Der MQTT-Broker läuft nicht{brokerstand.fehler ? `: ${brokerstand.fehler}` : "."}
        </Hinweisbox>
      )}
      <Kennzahlen>
        <Kennzahl
          label="Broker"
          wert={brokerstand.laeuft ? "läuft" : "aus"}
          neben={brokerstand.an === false ? undefined : `Port ${brokerstand.port}`}
        />
        <Kennzahl label="Verbundene Geräte" wert={brokerstand.clients != null ? String(brokerstand.clients) : "–"} />
        <Kennzahl label="Topics" wert={String(topics.length)} />
        <Kennzahl label="Letzte Nachricht" wert={topics.length ? vor(Math.max(...topics.map((t) => t.lastTs))) : "–"} />
      </Kennzahlen>
      <Karte
        titel="Topics"
        info={
          <p>
            Geräte im Heimnetz senden ihre Werte an den eingebauten MQTT-Broker. Tippe auf ein Topic, um die letzte
            Nachricht zu sehen.
          </p>
        }
      >
        <input
          type="search"
          className="ui-eingabe"
          style={{ width: "100%", maxWidth: 420, marginBottom: 6 }}
          aria-label="Topics durchsuchen"
          placeholder="Suchen"
          value={suche}
          onChange={(e) => setSuche(e.target.value)}
        />
        {treffer.length === 0 ? (
          <div className="ui-leer">
            {topics.length ? "Kein Topic passt zur Suche." : "Es wurden noch keine Nachrichten empfangen."}
          </div>
        ) : (
          treffer.map((t) => (
            <Klappzeile
              key={t.topic}
              name={<span style={{ overflowWrap: "anywhere" }}>{t.topic}</span>}
              neben={`${zahlText(t.count, 0)} ${t.count === 1 ? "Nachricht" : "Nachrichten"}, zuletzt ${vor(t.lastTs)}`}
            >
              <pre className="ui-code">{huebsch(t.lastPayload)}</pre>
            </Klappzeile>
          ))
        )}
      </Karte>
    </>
  );
}

const MERKER = "fluxStatusAnsicht";

export function StatusPage({ state }: { state: FullState }) {
  const [ansicht, setAnsicht] = useState<Ansicht>(() => {
    try {
      const v = localStorage.getItem(MERKER);
      if (v === "haus" || v === "mqtt") return v;
    } catch {
      /* ohne Merker */
    }

    return "quellen";
  });

  const [meldung, setMeldung] = useState<Rueckmeldung | null>(null);
  const schliesseMeldung = useCallback(() => setMeldung(null), []);
  // Zeitangaben und Ampeln altern lassen, auch wenn keine neuen Daten kommen.
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 5000);
    return () => clearInterval(t);
  }, []);
  const haus = state.sources.some((s) => s.enabled && HAUS.includes(s.role));
  const zeige = (ansicht === "haus" && !haus) || (ansicht === "mqtt" && !darf("verwalten")) ? "quellen" : ansicht;
  return (
    <Seite
      titel="Status"
      aktionen={
        <Umschalter
          breit
          label="Ansicht"
          optionen={
            [
              { v: "quellen", l: "Quellen" },
              ...(haus ? [{ v: "haus" as const, l: "Haus" }] : []),
              ...(darf("verwalten") ? [{ v: "mqtt" as const, l: "MQTT" }] : []),
            ] as Array<{ v: Ansicht; l: string }>
          }
          wert={zeige}
          onChange={(v) => {
            setAnsicht(v);
            try {
              localStorage.setItem(MERKER, v);
            } catch {
              /* ohne Merker */
            }
          }}
        />
      }
      info={
        <>
          <p>
            „Quellen“ zeigt, ob alle Geräte gelesen werden. Grün heißt in Ordnung. Rot heißt, dass seit dem Vierfachen
            des Abfrageintervalls kein Wert kam. Grau sind ausgeschaltete oder deaktivierte Geräte.
          </p>
          <p>
            „Störungen“ sammelt alles, was gerade nicht klappt, mit der Folge und einem Rat. Was behoben ist,
            verschwindet von selbst. Einmalige Vorfälle hakst du ab.
          </p>
          <p>
            Unter „Haus“ bedienst du Licht, Rollläden, Klima und Lüftung. „MQTT“ zeigt, was die Geräte an FLUX senden.
          </p>
        </>
      }
    >
      <NurAnsehen />
      <StoerungsKarte alle={state.stoerungen ?? []} melde={setMeldung} />
      {zeige === "quellen" ? (
        <Quellen state={state} melde={setMeldung} />
      ) : zeige === "haus" ? (
        <StatusHaus sources={state.sources} melde={setMeldung} />
      ) : (
        <Mqtt />
      )}
      <Meldung meldung={meldung} onZu={schliesseMeldung} />
    </Seite>
  );
}
