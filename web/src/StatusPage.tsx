// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Status“: Dienste, Quellen ohne Werte, Senken und MQTT-Topics.

import { Fehlerhinweis } from "./ui/Fehlerhinweis";
import { useCallback, useEffect, useState } from "react";
import { nf } from "./chartUtils";
import { effectiveIcon } from "./iconDefaults";
import { StoerungsKarte } from "./Stoerungen";
import { StatusHaus } from "./StatusHaus";
import type { FullState, SinkStatus, SourceStatus } from "./types";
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
} from "./ui/Bausteine";
import { sende } from "./wpSteuerung";
import { darf, NurAnsehen } from "./rechte";

type Ansicht = "quellen" | "haus" | "mqtt";

const GUT = "#3d9142",
  FEHLER = "#c62f26",
  NEUTRAL = "#a9b6ae";

// Senke, die Messwerte per MQTT sendet, etwa für ein Display
function Datensenke({ s }: { s: SinkStatus }) {
  const d = s.daten;
  const werte = d?.topics.flatMap((t) => t.werte) ?? [];
  const fehlt = werte.some((w) => w.wert == null);
  const text = (w: { wert: number | null; einheit: string }) =>
    w.wert == null ? "kein Wert" : `${nf(w.wert, w.einheit === "W" ? 0 : 1)} ${w.einheit}`;
  const stoerung = !d
    ? undefined
    : werte.length === 0
      ? "kein Wert ausgewählt"
      : fehlt
        ? "Messwert fehlt"
        : !d.verbunden
          ? "MQTT-Broker nicht verbunden"
          : undefined;

  return (
    <Klappzeile
      punkt={!s.enabled || !d ? NEUTRAL : stoerung ? FEHLER : GUT}
      name={s.name}
      ruht={!s.enabled}
      neben={s.enabled ? (stoerung ?? "Daten per MQTT") : "inaktiv"}
      wert={!s.enabled || !werte.length ? undefined : werte.length === 1 ? text(werte[0]) : `${werte.length} Werte`}
    >
      {d?.topics.map((t) => (
        <Werteliste
          key={t.topic}
          zeilen={[
            ...t.werte.map((w): [string, string] => [w.name, text(w)]),
            ["Topic", t.topic],
            [
              "Zuletzt gesendet",
              !d.verbunden && t.gesendet
                ? "wartet auf Verbindung"
                : t.gesendet
                  ? `${new Date(t.gesendet).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })} Uhr`
                  : "seit dem Start noch nicht",
            ],
          ]}
        />
      ))}
    </Klappzeile>
  );
}

const HAUS = ["hueBridge", "ccuHub", "mitsubishiAc", "vallox"];

const GRUPPEN: Array<{ rollen: string[]; titel: string }> = [
  { rollen: ["grid"], titel: "Netz" },
  { rollen: ["grid42c", "grid42cEmu"], titel: "Energy Sharing" },
  { rollen: ["pv"], titel: "PV-Erzeugung" },
  { rollen: ["batteryOut", "batteryIn", "acBattery", "dcBattery"], titel: "Speicher" },
  { rollen: ["consumer"], titel: "Verbraucher" },
  { rollen: ["evcc"], titel: "Wallbox" },
  { rollen: ["brennstoff"], titel: "Heizung" },
  { rollen: ["waterTank", "water"], titel: "Wasser" },
  { rollen: ["info", "airSensor", "helper"], titel: "Sensoren und Hilfswerte" },
  { rollen: HAUS, titel: "Haustechnik" },
  { rollen: ["sauger", "prusa", "securitySpy"], titel: "Weitere Geräte" },
];

const vor = (ms: number | null | undefined) => {
  if (!ms) return "noch nie";
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  return s < 60
    ? `vor ${s} s`
    : s < 5400
      ? `vor ${Math.round(s / 60)} min`
      : s < 172800
        ? `vor ${Math.round(s / 3600)} h`
        : `vor ${Math.round(s / 86400)} Tagen`;
};

const fmt = (v: number | boolean | string, e = "") =>
  `${typeof v === "boolean" ? (v ? "ja" : "nein") : typeof v === "string" ? v || "–" : !Number.isFinite(v) ? "–" : v.toLocaleString("de-DE", { maximumFractionDigits: Math.abs(v) >= 100 || e === "W" ? 1 : 2 })}${e ? ` ${e}` : ""}`;

// Als gestört gilt eine Quelle, die seit dem Vierfachen ihres Abfrageintervalls
// nicht gelesen wurde. Über einen Schalter stromlose Geräte sind kein Fehler.
const gestoert = (s: SourceStatus) =>
  s.enabled && s.ausgeschaltet !== true && (s.lastSuccess == null || Date.now() - s.lastSuccess > s.intervalSec * 4000);

function Quellzeile({ s, melde }: { s: SourceStatus; melde: (m: Rueckmeldung) => void }) {
  const [ziel, setZiel] = useState<{ on: boolean; t: number } | null>(null); // geschaltet, noch nicht zurückgemeldet
  const st = s.switchState ?? null;
  const wartet = ziel && Date.now() - ziel.t < 8000 && st !== ziel.on ? ziel.on : null;
  const schlecht = gestoert(s);
  const icon = effectiveIcon({ icon: s.icon, deviceType: s.deviceType, role: s.role });
  const haupt = s.values[0];
  const schalte = async (on: boolean) => {
    setZiel({ on, t: Date.now() });
    const r = await sende("api/switch/test", { sourceId: s.switchVia ?? s.key, on });
    if (!r.ok) {
      setZiel(null);
      melde({ ok: false, text: `${s.label} wurde nicht geschaltet: ${r.error}` });
    }
  };

  return (
    <Klappzeile
      punkt={!s.enabled || s.ausgeschaltet ? NEUTRAL : schlecht ? FEHLER : GUT}
      icon={icon || undefined}
      name={s.label}
      ruht={!s.enabled}
      neben={
        !s.enabled
          ? "deaktiviert"
          : s.ausgeschaltet
            ? "ausgeschaltet"
            : schlecht
              ? s.lastSuccess
                ? `zuletzt gelesen ${vor(s.lastSuccess)}`
                : "noch nie gelesen"
              : undefined
      }
      wert={
        s.enabled && !schlecht && !s.ausgeschaltet && haupt && !HAUS.includes(s.role)
          ? fmt(haupt.value, haupt.unit)
          : undefined
      }
      rechts={
        s.switchable ? <Schalter an={wartet ?? st} label={`${s.label} schalten`} onChange={schalte} /> : undefined
      }
    >
      {s.lastError && s.enabled && <Fehlerhinweis f={s.fehler ?? { text: s.lastError }} />}
      <Werteliste
        zeilen={[
          ...(HAUS.includes(s.role)
            ? [["Einzelwerte", "siehe Haus"] as [string, string]]
            : s.values.map((v): [string, string] => [v.label, fmt(v.value, v.unit)])),
          ["Zuletzt gelesen", vor(s.lastSuccess)],
          ["Abfrage", `alle ${s.intervalSec} s`],
        ]}
      />
      {/^https?:/.test(s.url) && (
        <div className="ui-weblinks">
          <a href={s.url} target="_blank" rel="noreferrer">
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
    const t = setInterval(lade, 30000);
    return () => clearInterval(t);
  }, []);

  if (!auto.length && !sprit.length && !co2?.tokenGesetzt) return null;
  const min = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);
  return (
    <Karte titel="Dienste">
      {auto.map((d) => (
        <Klappzeile
          key={d.sourceId}
          punkt={d.ok ? GUT : FEHLER}
          name={d.label}
          neben={
            d.ok
              ? d.charging
                ? "lädt"
                : d.pluggedIn
                  ? "verbunden"
                  : "nicht verbunden"
              : (d.error ?? "nicht erreichbar")
          }
          wert={d.ok && d.soc != null ? `${nf(d.soc, 0)} %` : undefined}
        >
          {d.ok ? (
            <Werteliste
              zeilen={[
                d.rangeKm != null && ["Reichweite", `${nf(d.rangeKm, 0)} km`],
                d.charging && d.timeToFullMin != null && ["Voll in", min(d.timeToFullMin)],
                d.odometerKm != null && ["Kilometerstand", `${nf(d.odometerKm, 0)} km`],
                d.innenTemp != null && ["Innentemperatur", `${nf(d.innenTemp, 1)} °C`],
                d.doorsLocked != null && ["Türen", d.doorsLocked ? "verriegelt" : "nicht verriegelt"],
                d.lat != null && d.lon != null && ["Position", `${nf(d.lat, 4)}, ${nf(d.lon, 4)}`],
              ]}
            />
          ) : undefined}
        </Klappzeile>
      ))}
      {sprit.map((d) => (
        <Klappzeile
          key={d.sourceId}
          punkt={d.ok ? GUT : FEHLER}
          name={d.stationName || d.label}
          neben={d.ok ? undefined : (d.error ?? "nicht erreichbar")}
          wert={d.ok && d.e10 != null ? `E10 ${nf(d.e10, 3)} €` : undefined}
        >
          {d.ok ? (
            <Werteliste
              zeilen={[
                d.e5 != null && ["Super E5", `${nf(d.e5, 3)} €`],
                d.e10 != null && ["Super E10", `${nf(d.e10, 3)} €`],
                d.diesel != null && ["Diesel", `${nf(d.diesel, 3)} €`],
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
          wert={co2.aktuelleIntensitaet != null ? `${nf(co2.aktuelleIntensitaet, 0)} g/kWh` : undefined}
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
  const an = bekannt.filter((s) => s.enabled);
  const aus = bekannt.length - an.length;
  const schlecht = an.filter(gestoert);
  return (
    <>
      <Kennzahlen>
        <Kennzahl
          label="Quellen in Ordnung"
          wert={String(an.length - schlecht.length)}
          neben={`von ${an.length} aktiven`}
        />
        <Kennzahl
          label="Gestört"
          wert={String(schlecht.length)}
          neben={schlecht.length === 0 ? "alles wird gelesen" : undefined}
        />
        <Kennzahl
          label="Ausgeschaltet"
          wert={String(an.filter((s) => s.ausgeschaltet).length)}
          neben="stromlos, kein Fehler"
        />
        <Kennzahl label="Deaktiviert" wert={String(aus)} />
      </Kennzahlen>
      {schlecht.length > 0 && (
        <Karte titel="Quellen ohne Werte">
          {schlecht.map((s) => (
            <Quellzeile key={s.key} s={s} melde={melde} />
          ))}
        </Karte>
      )}
      <div className="ui-saeulen">
        {GRUPPEN.map((g) => {
          const l = bekannt.filter((s) => g.rollen.includes(s.role) && (alle || s.enabled));
          return l.length === 0 ? null : (
            <Karte key={g.titel} titel={g.titel}>
              {l.map((s) => (
                <Quellzeile key={s.key} s={s} melde={melde} />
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
            {state.sinks.map((s) =>
              s.sinkRole === "extHems" ? (
                <Datensenke key={s.id} s={s} />
              ) : (
                <Klappzeile
                  key={s.id}
                  punkt={s.enabled ? GUT : NEUTRAL}
                  name={s.name}
                  ruht={!s.enabled}
                  neben={s.enabled ? undefined : "inaktiv"}
                  wert={s.enabled ? `${nf(s.outputPowerW, 0)} W` : undefined}
                >
                  <Werteliste
                    zeilen={[
                      ["Grundlage", s.baseSourceLabel],
                      ["Eigener Netzbezug", `${nf(s.eigenBezugW, 0)} W`],
                      ["Bezug der Abnehmer", `${nf(s.abnehmerBezugW, 0)} W`],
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
  const [st, setSt] = useState<{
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
          if (j.ok) setSt(j);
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
    const t = setInterval(lade, 5000);
    return () => clearInterval(t);
  }, []);

  if (!st) {
    return (
      <Karte>
        <div className="ui-leer">Wird geladen …</div>
      </Karte>
    );
  }

  const q = suche.trim().toLowerCase();
  const l = q ? topics.filter((t) => t.topic.toLowerCase().includes(q)) : topics;
  return (
    <>
      {st.an === false && (
        <Hinweisbox>
          Der MQTT-Broker von FLUX ist ausgeschaltet.{" "}
          {st.app
            ? "Geräte können den „Mosquitto broker“ von Home Assistant verwenden, das wählst du bei der Quelle."
            : "Zum Einschalten FLUX_MQTT_PORT entfernen oder einen Port angeben."}
        </Hinweisbox>
      )}
      {!st.laeuft && st.an !== false && (
        <Hinweisbox art="fehler">Der MQTT-Broker läuft nicht{st.fehler ? `: ${st.fehler}` : "."}</Hinweisbox>
      )}
      <Kennzahlen>
        <Kennzahl
          label="Broker"
          wert={st.laeuft ? "läuft" : "aus"}
          neben={st.an === false ? undefined : `Port ${st.port}`}
        />
        <Kennzahl label="Verbundene Geräte" wert={st.clients != null ? String(st.clients) : "–"} />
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
        {l.length === 0 ? (
          <div className="ui-leer">
            {topics.length ? "Kein Topic passt zur Suche." : "Es wurden noch keine Nachrichten empfangen."}
          </div>
        ) : (
          l.map((t) => (
            <Klappzeile
              key={t.topic}
              name={<span style={{ overflowWrap: "anywhere" }}>{t.topic}</span>}
              neben={`${nf(t.count, 0)} ${t.count === 1 ? "Nachricht" : "Nachrichten"}, zuletzt ${vor(t.lastTs)}`}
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
  const [a, setA] = useState<Ansicht>(() => {
    try {
      const v = localStorage.getItem(MERKER);
      if (v === "haus" || v === "mqtt") return v;
    } catch {
      /* ohne Merker */
    }

    return "quellen";
  });

  const [m, setM] = useState<Rueckmeldung | null>(null);
  const zu = useCallback(() => setM(null), []);
  // Zeitangaben und Ampeln altern lassen, auch wenn keine neuen Daten kommen.
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 5000);
    return () => clearInterval(t);
  }, []);
  const haus = state.sources.some((s) => s.enabled && HAUS.includes(s.role));
  const zeige = (a === "haus" && !haus) || (a === "mqtt" && !darf("verwalten")) ? "quellen" : a;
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
            setA(v);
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
      <StoerungsKarte alle={state.stoerungen ?? []} melde={setM} />
      {zeige === "quellen" ? (
        <Quellen state={state} melde={setM} />
      ) : zeige === "haus" ? (
        <StatusHaus sources={state.sources} melde={setM} />
      ) : (
        <Mqtt />
      )}
      <Meldung m={m} onZu={zu} />
    </Seite>
  );
}
