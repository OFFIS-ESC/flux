// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Datenbereitstellung für externe HEMS (sinkRole "extHems").
//
// FLUX publiziert ausgewählte Live-Größen per MQTT an einen Broker, damit ein
// anderes Energiemanagementsystem (z. B. das eines §42c-Abnehmers mit eigenem
// HEMS) darauf reagieren kann. Dieses Modul definiert die kuratierte Liste der
// bereitstellbaren Größen, berechnet ihre aktuellen Werte aus dem Live-Zustand,
// wertet benutzerdefinierte Formel-Größen aus und übernimmt das änderungs-
// basierte Publizieren je Topic.

import { INTERNER_BROKER } from "../netzwerk/mqttIntern.js";
import type { Sink, SinkDaten, ExtHemsFormelGroesse } from "../types.js";
import { evalFormula } from "../regeln/formula.js";
import { publishExtHemsMqtt, publisherVerbunden } from "../netzwerk/mqttClient.js";

// Eine kuratierte, für den HEMS-zu-HEMS-Austausch sinnvolle Größe.
export interface HemsGroesse {
  id: string;
  name: string;
  einheit: string;
  beschreibung: string; // verständliche Erklärung fürs externe HEMS
}

// Die kuratierte Liste. Reihenfolge = Anzeigereihenfolge in der Auswahl.
// IDs sind stabil und dienen zugleich als JSON-Schlüssel beim Publizieren.
export const HEMS_GROESSEN: HemsGroesse[] = [
  {
    id: "verfuegbarerUeberschuss",
    name: "Verfügbarer Überschuss",
    einheit: "W",
    beschreibung:
      "Aktuell ins Netz eingespeiste Leistung (PV-Überschuss plus einspeisende Batterie). " +
      "Zeigt an, wie viel Leistung FLUX gerade abgeben kann.",
  },
  {
    id: "abgebbaresLimit",
    name: "Abgebbares Leistungslimit",
    einheit: "W",
    beschreibung:
      "Maximale Leistung, die FLUX über die Speicheransteuerung zusätzlich ins Netz " +
      "abgeben könnte (Grenze der für §42c/externe Abgabe konfigurierten Senken). " +
      "0 bedeutet unbegrenzt bzw. nicht limitiert.",
  },
  {
    id: "batterieSoc",
    name: "Speicherstand (SoC)",
    einheit: "%",
    beschreibung: "Höchster aktueller Ladezustand der Batteriespeicher in Prozent.",
  },
  {
    id: "batterieLeistung",
    name: "Batterie-Leistung",
    einheit: "W",
    beschreibung: "Aktuelle Batterieleistung. Positiv = Entladung (Abgabe), negativ = Ladung.",
  },
  {
    id: "pvLeistung",
    name: "PV-Leistung",
    einheit: "W",
    beschreibung: "Aktuelle Gesamt-Erzeugungsleistung der PV-Anlagen.",
  },
  {
    id: "hausverbrauch",
    name: "Hausverbrauch",
    einheit: "W",
    beschreibung: "Aktueller eigener Hausverbrauch (Näherung aus der Leistungsbilanz).",
  },
  {
    id: "netzleistung",
    name: "Netzleistung",
    einheit: "W",
    beschreibung: "Leistung am Netzanschlusspunkt. Positiv = Bezug aus dem Netz, negativ = Einspeisung.",
  },
  {
    id: "sharingLeistung",
    name: "Aktuell bereitgestellte Sharing-Leistung",
    einheit: "W",
    beschreibung: "Leistung, die FLUX gerade über die eigene Einspeisung zum Bedarf von " + "§42c-Abnehmern beiträgt.",
  },
  {
    id: "restertragHeute",
    name: "Prognostizierter Rest-PV-Ertrag heute",
    einheit: "kWh",
    beschreibung: "Für den restlichen Tag prognostizierte, noch zu erwartende PV-Erzeugung.",
  },
  {
    id: "warmwasserTemp",
    name: "Warmwassertemperatur (oben)",
    einheit: "°C",
    beschreibung: "Aktuelle obere Speichertemperatur des Warmwasserspeichers.",
  },
];

// Bündel der aktuellen Roh-Werte, aus denen sowohl die kuratierten Größen als
// auch die Variablen für Formel-Größen gespeist werden.
export interface ExtHemsInputs {
  ueberschuss: number;
  abgebbaresLimit: number;
  batterieSoc: number;
  batterieLeistung: number; // >0 Entladung, <0 Ladung
  pvLeistung: number;
  hausverbrauch: number;
  netzleistung: number; // >0 Bezug, <0 Einspeisung
  sharingLeistung: number;
  restertragHeute: number; // kWh
  warmwasserTemp: number | null; // °C, obere Speichertemperatur (null wenn unbekannt)
}

// Liefert den aktuellen Wert einer kuratierten Größe aus den Inputs.
function kuratierterWert(id: string, inp: ExtHemsInputs): number | null {
  switch (id) {
    case "verfuegbarerUeberschuss":
      return inp.ueberschuss;
    case "abgebbaresLimit":
      return inp.abgebbaresLimit;
    case "batterieSoc":
      return inp.batterieSoc;
    case "batterieLeistung":
      return inp.batterieLeistung;
    case "pvLeistung":
      return inp.pvLeistung;
    case "hausverbrauch":
      return inp.hausverbrauch;
    case "netzleistung":
      return inp.netzleistung;
    case "sharingLeistung":
      return inp.sharingLeistung;
    case "restertragHeute":
      return inp.restertragHeute;
    case "warmwasserTemp":
      return inp.warmwasserTemp;
    default:
      return null;
  }
}

// Variablen, die in benutzerdefinierten Formel-Größen verwendet werden dürfen.
// Namen bewusst identisch zu den kuratierten IDs, damit sie intuitiv sind.
export function extHemsVariables(inp: ExtHemsInputs): Record<string, number> {
  return {
    verfuegbarerUeberschuss: inp.ueberschuss,
    abgebbaresLimit: inp.abgebbaresLimit,
    batterieSoc: inp.batterieSoc,
    batterieLeistung: inp.batterieLeistung,
    pvLeistung: inp.pvLeistung,
    hausverbrauch: inp.hausverbrauch,
    netzleistung: inp.netzleistung,
    sharingLeistung: inp.sharingLeistung,
    restertragHeute: inp.restertragHeute,
    warmwasserTemp: inp.warmwasserTemp ?? 0,
  };
}

export const EXTHEMS_VARIABLE_NAMEN = [
  "verfuegbarerUeberschuss",
  "abgebbaresLimit",
  "batterieSoc",
  "batterieLeistung",
  "pvLeistung",
  "hausverbrauch",
  "netzleistung",
  "sharingLeistung",
  "restertragHeute",
];

// Liefert den Wert einer Formel-Größe (oder null bei ungültiger Formel).
function formelWert(f: ExtHemsFormelGroesse, inp: ExtHemsInputs): number | null {
  const r = evalFormula(f.formel, extHemsVariables(inp));
  return r.ok && Number.isFinite(r.value) ? r.value : null;
}

// Ermittelt den aktuellen Wert einer beliebigen Größen-ID (kuratiert oder Formel).
export function groesseWert(id: string, inp: ExtHemsInputs, formeln: ExtHemsFormelGroesse[]): number | null {
  const kur = kuratierterWert(id, inp);
  if (kur != null) return kur;
  const f = formeln.find((x) => x.id === id);
  if (f) return formelWert(f, inp);
  return null;
}

// Anzeigename + Einheit einer Größe (für die Schnittstellenbeschreibung).
export function groesseMeta(
  id: string,
  formeln: ExtHemsFormelGroesse[],
): { name: string; einheit: string; beschreibung: string } | null {
  const k = HEMS_GROESSEN.find((g) => g.id === id);
  if (k) return { name: k.name, einheit: k.einheit, beschreibung: k.beschreibung };
  const f = formeln.find((x) => x.id === id);
  if (f) return { name: f.name, einheit: f.einheit, beschreibung: `Benutzerdefinierte Formel-Größe: ${f.formel}` };
  return null;
}

// Letzter publizierter Payload je (Senke, Topic) – für Änderungserkennung.
const lastPublished = new Map<string, Record<string, number>>();
// Signatur der zuletzt gesendeten HA-Discovery-Config je Topic (nur neu senden, wenn
// sich Größen oder Prefix geändert haben – nicht bei jedem Messwert).
const haDiscoverySig = new Map<string, string>();

// Passende Home-Assistant device_class aus der Einheit ableiten (für Icon/Gruppierung
// und die Energie-/Leistungs-Dashboards). Nur eindeutige Fälle.
function haDeviceClass(einheit: string): string | null {
  switch (einheit) {
    case "W":
      return "power";
    case "kWh":
      return "energy";
    case "°C":
      return "temperature";
    case "%":
      return "battery"; // SoC-Größen; neutral genug für Prozentwerte
    case "V":
      return "voltage";
    case "A":
      return "current";
    default:
      return null;
  }
}

// Rundet gemäß Schwelle, damit Rauschen nicht dauernd publiziert. Zwei Werte
// gelten als "gleich", wenn sie sich um weniger als threshold unterscheiden.
function unveraendert(
  prev: Record<string, number> | undefined,
  next: Record<string, number>,
  threshold: number,
): boolean {
  if (!prev) return false;
  const keys = Object.keys(next);
  if (keys.length !== Object.keys(prev).length) return false;
  for (const k of keys) {
    if (!(k in prev)) return false;
    if (Math.abs((prev[k] ?? 0) - (next[k] ?? 0)) >= threshold) return false;
  }
  return true;
}

const brokerVon = (sink: Sink) =>
  sink.mqttIntern
    ? INTERNER_BROKER
    : {
        mqttUrl: sink.mqttUrl,
        mqttAuthType: sink.mqttAuthType,
        mqttUsername: sink.mqttUsername,
        mqttPassword: sink.mqttPassword,
      };

// Aktuelle Werte einer Senke für die Statusseite.
const zuletztGesendet = new Map<string, string>();

// Aktuelle Werte und Verbindung einer Senke, die Daten an ein anderes HEMS sendet.
export function extHemsStatus(sink: Sink, inp: ExtHemsInputs): SinkDaten {
  const formeln = sink.extHemsFormeln ?? [];
  return {
    verbunden: publisherVerbunden(brokerVon(sink)),
    topics: (sink.extHemsTopics ?? [])
      .filter((t) => t.topic && t.groessen?.length)
      .map((t) => ({
        topic: t.topic,
        gesendet: zuletztGesendet.get(`${sink.id}::${t.topic}`) ?? null,
        werte: t.groessen.map((id) => {
          const m = groesseMeta(id, formeln);
          return { id, name: m?.name ?? id, einheit: m?.einheit ?? "", wert: groesseWert(id, inp, formeln) };
        }),
      })),
  };
}

// Publiziert alle Topics einer extHems-Senke, sofern sich Werte geändert haben.
// Wird regelmäßig aus dem Poll-Zyklus aufgerufen; sendet aber nur bei Änderung.
export function publishExtHems(sink: Sink, inp: ExtHemsInputs, onLog?: (msg: string) => void): void {
  if (sink.sinkRole !== "extHems" || sink.enabled === false) return;
  if (!sink.extHemsTopics || sink.extHemsTopics.length === 0) return;
  // Ziel-Broker: interner FLUX-Broker (localhost:1883) wenn mqttIntern gesetzt,
  // sonst die konfigurierte externe URL. Ohne beides nichts zu tun.
  const brokerCfg = brokerVon(sink);
  if (!brokerCfg.mqttUrl) return;
  const formeln = sink.extHemsFormeln ?? [];
  const threshold = sink.extHemsChangeThreshold ?? 1;

  for (const topic of sink.extHemsTopics) {
    if (!topic.topic || !topic.groessen || topic.groessen.length === 0) continue;
    // JSON-Objekt aus den zugeordneten Größen bauen (immer Objekt, auch bei einer).
    const payloadObj: Record<string, number> = {};
    for (const gid of topic.groessen) {
      const v = groesseWert(gid, inp, formeln);
      if (v != null) payloadObj[gid] = Math.round(v * 1000) / 1000;
    }
    if (Object.keys(payloadObj).length === 0) continue;

    const key = `${sink.id}::${topic.topic}`;

    // Home-Assistant-Discovery: je Größe einmalig (bzw. bei Config-Änderung) ein
    // Discovery-Config-Topic publizieren, retained. HA legt daraus Sensoren an, die
    // ihren Wert per value_template aus dem State-Topic (diesem JSON) lesen.
    if (sink.haDiscovery) {
      const prefix = (sink.haDiscoveryPrefix || "homeassistant").replace(/\/+$/, "");
      const nodeId = `flux_${sink.id}`.replace(/[^a-zA-Z0-9_]/g, "_");
      const discKey = `${key}::hadisc`;
      // Nur neu senden, wenn sich die Größen-Menge/Topic geändert hat.
      const discSig = JSON.stringify({ topic: topic.topic, groessen: topic.groessen, prefix });
      if (haDiscoverySig.get(discKey) !== discSig) {
        haDiscoverySig.set(discKey, discSig);
        for (const gid of topic.groessen) {
          const meta = groesseMeta(gid, formeln);
          if (!meta) continue;
          const objectId = gid.replace(/[^a-zA-Z0-9_]/g, "_");
          const configTopic = `${prefix}/sensor/${nodeId}/${objectId}/config`;
          const config: Record<string, unknown> = {
            name: meta.name,
            unique_id: `${nodeId}_${objectId}`,
            state_topic: topic.topic,
            value_template: `{{ value_json.${gid} }}`,
            device: { identifiers: [nodeId], name: sink.name || "FLUX", manufacturer: "FLUX", model: "HEMS" },
          };

          if (meta.einheit) config.unit_of_measurement = meta.einheit;
          const geraeteklasse = haDeviceClass(meta.einheit);
          if (geraeteklasse) config.device_class = geraeteklasse;
          config.state_class = "measurement";
          publishExtHemsMqtt(brokerCfg, configTopic, JSON.stringify(config), true, onLog);
        }
      }
    }

    if (unveraendert(lastPublished.get(key), payloadObj, threshold)) continue;
    lastPublished.set(key, payloadObj);
    zuletztGesendet.set(key, new Date().toISOString());

    // Zeitstempel ergänzen (hilft dem Empfänger, Aktualität zu prüfen).
    const payload = JSON.stringify({ ...payloadObj, ts: new Date().toISOString() });
    publishExtHemsMqtt(brokerCfg, topic.topic, payload, topic.retain !== false, onLog);
  }
}

// Setzt den Änderungs-Cache einer Senke zurück (z. B. nach Config-Änderung),
// damit beim nächsten Zyklus garantiert einmal publiziert wird.
export function resetExtHemsCache(sinkId?: string): void {
  if (!sinkId) {
    lastPublished.clear();
    return;
  }
  for (const k of [...lastPublished.keys()]) {
    if (k.startsWith(`${sinkId}::`)) lastPublished.delete(k);
  }
}

// Baut die Schnittstellenbeschreibung (verständlicher Text) für eine Senke.
// Erklärt dem externen HEMS, welche Topics welche Größen in welcher Einheit
// liefern und wie das JSON aufgebaut ist.
export function beschreibungFuerSenke(sink: Sink): string {
  const formeln = sink.extHemsFormeln ?? [];
  const zeilen: string[] = [];
  zeilen.push(`Schnittstellenbeschreibung – FLUX Datenbereitstellung "${sink.name}"`);
  zeilen.push("");
  zeilen.push(`Broker: ${sink.mqttUrl ?? "(nicht gesetzt)"}`);
  zeilen.push("Übertragung: MQTT. Jeder unten genannte Topic erhält ein JSON-Objekt.");
  zeilen.push("Es wird nur bei Wertänderung gesendet; jedes JSON enthält zusätzlich das");
  zeilen.push('Feld "ts" (ISO-8601-Zeitstempel des Sendezeitpunkts).');
  zeilen.push("");
  for (const topic of sink.extHemsTopics ?? []) {
    if (!topic.topic || !topic.groessen?.length) continue;
    zeilen.push(`Topic: ${topic.topic}`);
    zeilen.push("  JSON-Felder:");
    for (const gid of topic.groessen) {
      const m = groesseMeta(gid, formeln);
      if (!m) continue;
      zeilen.push(`   - "${gid}" (${m.einheit}): ${m.name}. ${m.beschreibung}`);
    }

    zeilen.push('   - "ts" (ISO-8601): Sendezeitpunkt.');
    zeilen.push("");
  }

  return zeilen.join("\n");
}
