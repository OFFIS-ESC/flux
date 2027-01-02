// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Zuletzt gelesene Messwerte je Quelle und ob sie noch frisch sind.

import type { Anzeige } from "../quellen/zuordnung.js";
import { mqttAlter } from "../netzwerk/mqttClient.js";
import * as db from "../db.js";
import { istSystem } from "../gemeinsam/systeme/ausdruck.js";
import { systemAlter } from "../systeme/zugriff.js";
import type { SourceConfig } from "../quellen/sources.js";
import { getSources, sources } from "./zustand.js";

// =====================================================================
// Datengetriebener Poller
//
// Quellen kommen aus der DB (loadSources). Jede Quelle hat eine Rolle
// (grid/pv/batteryOut/load/info) und Felder mit JSON-Pfaden. Die
// Aggregation summiert über alle Quellen je Rolle – beliebig viele.
// Tagesdifferenzen werden pro Quelle mit Lazy-Init geführt (Anker wird
// erst beim ersten Wert > 0 gesetzt).
// =====================================================================

// --- State ---
// Startzeitpunkt von FLUX (für die Neustart-Schonfrist der Anomalie-Erkennung).
export const FLUX_START_MS = Date.now();

// Pro Quelle der zuletzt gelesene Stand (für Aggregation + Anzeige).
interface LastRead {
  values: Partial<Record<string, number>>; // metric -> Wert
  display: Anzeige[];
  modules?: Array<{
    index: number;
    soc: number | null;
    cellMinV: number | null;
    cellMaxV: number | null;
    imbalanceV: number | null;
  }>;
}

export const lastRead: Record<string, LastRead> = {};

// Zuletzt gelesener Stand einer Quelle (values + display) für externe Nutzung
// (z. B. AC-Speicher-Statusseite bei REST/MQTT-Anbindung).
export function getLastRead(id: string): LastRead | null {
  return lastRead[id] ?? null;
}

// Status-Tracking pro Quelle
export const sourceStatus: Record<
  string,
  {
    lastSuccess: number | null;
    lastError: string | null;
    // true, sobald der aktuelle (erwartbare) Offline-/Nichterreichbar-Zustand
    // EINMAL geloggt wurde. Verhindert, dass ein nachts abgeschalteter
    // Wechselrichter bei jedem Poll-Zyklus (alle paar Sekunden) erneut eine
    // Logzeile erzeugt. Wird bei erfolgreichem Lesen zurückgesetzt.
    offlineLogged?: boolean;
    // Zeitpunkt (ms), seit dem die Quelle DURCHGEHEND wegen Nichterreichbarkeit
    // (Host/Netz nicht erreichbar) fehlschlägt. null = aktuell erreichbar bzw.
    // Fehler anderer Art. Basis für die Regel "Quelle seit X nicht erreichbar".
    unreachableSince?: number | null;
    // true, wenn die Quelle über einen verlinkten schaltbaren Messer AUS ist –
    // dann ist ein fehlgeschlagener Abruf normal (kein Fehler, kein roter Punkt).
    ausgeschaltet?: boolean;
  }
> = {};

// Zustand einer Quelle, beim ersten Zugriff angelegt.
export function ensureStatus(id: string) {
  if (!sourceStatus[id]) sourceStatus[id] = { lastSuccess: null, lastError: null };
  return sourceStatus[id];
}

// Wie viele eingeschaltete Quellen haben in den letzten fünf Minuten Werte geliefert?
export function quellenFrisch(): { an: number; frisch: number } {
  const an = getSources().filter((s) => s.enabled !== false);
  const ab = Date.now() - 300_000;
  return { an: an.length, frisch: an.filter((s) => (sourceStatus[s.id]?.lastSuccess ?? 0) > ab).length };
}

// Quelle hat geantwortet.
export function recordSuccess(id: string) {
  const status = ensureStatus(id);
  const warOffline = status.offlineLogged;
  status.lastSuccess = Date.now();
  status.lastError = null;
  status.offlineLogged = false;
  status.unreachableSince = null;
  status.ausgeschaltet = false;
  // Wiedererreichbar nach gemeldetem Ausfall: einmalige Entwarnung (debug).
  if (warOffline) {
    db.addLog(db.LOG_LEVELS.debug, "poll", `${id}: wieder erreichbar.`);
  }
}

// Abruf ist gescheitert. Die letzten Werte bleiben stehen, siehe isStale.
export function recordError(id: string, msg: string) {
  ensureStatus(id).lastError = msg;
}

// Markiert eine Quelle als (weiterhin) nicht erreichbar. Setzt den Startzeitpunkt
// der Nichterreichbarkeit beim ERSTEN solchen Fehler; folgende Fehler lassen ihn
// stehen, sodass die Dauer fortlaufend gemessen wird.
export function markUnreachable(id: string) {
  const s = ensureStatus(id);
  if (s.unreachableSince == null) s.unreachableSince = Date.now();
}

// Maximales Alter eines erfolgreichen Lesens, ab dem die Momentanleistung als
// veraltet gilt. DC-gepowerte Wechselrichter sind nach Sonnenuntergang nicht
// mehr erreichbar; ihr letzter Leistungswert (z.B. 12 W) würde sonst stehen
// bleiben. Zählerstände bleiben davon unberührt – nur die Momentanleistung
// wird nach Ablauf auf 0 gesetzt.
const STALE_POWER_MS = 3 * 60 * 1000;

// Ist der letzte Leistungswert zu alt für die Anzeige? Zum Regeln gilt das strengere isFreshForControl.
export function isStale(id: string): boolean {
  const ls = sourceStatus[id]?.lastSuccess;
  if (ls == null) return false; // noch nie gelesen -> kein alter Wert vorhanden
  return Date.now() - ls > STALE_POWER_MS;
}

// Strenge Frische-Pruefung fuer die REGELUNG (nicht die Anzeige): Ein Regler
// darf nicht auf einem veralteten Netz-Messwert weiterrechnen. Faellt der
// Netzzaehler nur kurz aus, liefert powerOf() weiter den zuletzt erfolgreich
// gelesenen (eingefrorenen) Wert – fuer die Anzeige unkritisch, fuer die
// CT-Regelung aber fatal: Ein eingefrorener Bezugswert laesst die Speicher
// konstant einspeisen, obwohl real laengst ins Netz zurueckgespeist wird. Diese
// Pruefung gilt eine Quelle nur dann als regeltauglich frisch, wenn der letzte
// erfolgreiche Messwert nicht aelter als das Doppelte ihres Poll-Intervalls
// (mind. 10 s, max. 30 s) ist.
export function isFreshForControl(id: string): boolean {
  const letzterErfolg = sourceStatus[id]?.lastSuccess;
  if (letzterErfolg == null) return false; // noch nie erfolgreich gelesen -> nicht regeltauglich
  const cfg = sources.find((s) => s.id === id);
  // Aus Home Assistant kommt der letzte Wert auch dann, wenn der Zähler längst schweigt.
  if (cfg && istSystem(cfg.connection) && (systemAlter(cfg) ?? Infinity) > 30_000) return false;
  // Dasselbe gilt für MQTT. Zähler, die von Haus aus seltener senden, bekommen entsprechend mehr Zeit.
  if (cfg?.connection === "mqtt") {
    const a = mqttAlter(cfg);
    if (a.ms > Math.max(30_000, Math.min(300_000, a.ueblich * 2.5))) return false;
  }
  const pollMs = Math.max(2, cfg?.intervalSec ?? 5) * 1000;
  const maxAgeMs = Math.min(30_000, Math.max(10_000, pollMs * 2));
  return Date.now() - letzterErfolg <= maxAgeMs;
}

// Momentanleistung einer Quelle, aber 0 wenn das letzte erfolgreiche Lesen
// länger als STALE_POWER_MS zurückliegt (Quelle nicht mehr erreichbar).
export function powerOf(id: string): number {
  // Quelle mit verknüpfter Leistungsquelle (z. B. WP-Betriebsdaten hier,
  // Leistung von einem separaten Shelly): deren power-Wert übernehmen.
  const cfg = sources.find((s) => s.id === id);
  if (cfg?.powerSourceId) {
    const linked = cfg.powerSourceId;
    if (isStale(linked)) return 0;
    return lastRead[linked]?.values.power ?? 0;
  }

  if (isStale(id)) return 0;
  return lastRead[id]?.values.power ?? 0;
}

// Zählerstand (kWh) einer Quelle für eine Energie-Metrik. WICHTIG zur Semantik
// bei diesen AC-Speicher-Shellys: energyTotal (=aenergy) zaehlt die GESAMT-
// Wirkenergie BEIDER Richtungen (Laden + Entladen), energyReturnTotal
// (=ret_aenergy) nur die Rueckrichtung (Entladung). Die reine Ladung ergibt
// sich daher als energyTotal - energyReturnTotal (siehe acBattery-Zweig). Loest
// wie powerOf die powerSourceId-Verknuepfung auf: Bei AC-Speichern mit separatem
// Mess-Shelly (z. B. Venus A) sitzen die Zaehler auf der verknuepften Quelle,
// nicht auf der acBattery-Hauptquelle. Gibt undefined zurueck, wenn kein Wert
// vorliegt (damit die Anker-Logik einen fehlenden Zaehler von echter 0
// unterscheiden kann).
export function energyMetricOf(id: string, metric: "energyTotal" | "energyReturnTotal"): number | undefined {
  const cfg = sources.find((s) => s.id === id);
  const readId = cfg?.powerSourceId ? cfg.powerSourceId : id;
  return lastRead[readId]?.values[metric];
}

// Einspeise-Zählerstand (kWh) einer batteryOut-Quelle für die Viertelstunden-
// und Tagesbilanz. Bidirektionale Quellen (mit energyReturnTotal-Feld) messen
// die Einspeisung als Rückrichtung ret_aenergy; rein einspeisende Quellen haben
// nur energyTotal, das dort komplett Einspeisung ist. So bleibt der bestehende
// (rein zählende) Fall unverändert und der neue bidirektionale Fall zählt nur
// die tatsächliche Einspeisung – der Standby-Eigenverbrauch fließt NICHT in die
// Speicher-Einspeisebilanz.
export function batteryOutHasReturn(s: SourceConfig): boolean {
  return (s.fields ?? []).some((f) => f.metric === "energyReturnTotal");
}

// Zählerstand (kWh) für abgegebenen Strom eines Speichers, je nach Bauart aus einem anderen Feld.
export function batteryOutMeter(s: SourceConfig): number | undefined {
  const vals = lastRead[s.id]?.values;
  if (!vals) return undefined;
  return batteryOutHasReturn(s) ? vals.energyReturnTotal : vals.energyTotal;
}
