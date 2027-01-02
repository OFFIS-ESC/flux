// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Regeln von außen starten oder beenden, für Taster, Kurzbefehle und andere Systeme. Es gibt zwei Wege:
//
//   HTTP  /api/trigger?name=<Regel> (routen/regeln.ts)
//   MQTT  Nachricht an flux/regel/start mit {"regel": "<Name>", "start": true, "antwort": "<gerät>/antwort"}
//
// Über MQTT gilt der Zugang des Geräts am Broker als Ausweis. Ohne Zugang braucht es das Token, das auch für HTTP gilt.
import { schutzAktiv } from "../nutzer/auth.js";
import * as db from "../db.js";
import { onMqttMessage, publishLocal } from "../netzwerk/mqttbroker.js";
import { manualTrigger } from "./rules.js";

export const THEMA = "flux/regel/start";

export type Ergebnis =
  | { ok: true; regel: string; start: boolean }
  | { ok: false; fehler: "name" | "regel" | "token" | "fehler"; text: string };

// Kennwort für Auslöser von außen, leer heißt keins.
export const tokenGesetzt = (): string => db.getSettingRaw("externerTriggerToken") ?? "";

// Regel über ihren Namen starten oder beenden. `weg` steht im Protokoll.
export async function loeseAus(name: string, start: boolean, weg: string): Promise<Ergebnis> {
  if (!name.trim()) return { ok: false, fehler: "name", text: "Regel-Name fehlt (Parameter name)" };
  // Regel per Name finden (Groß-/Kleinschreibung egal, erste Übereinstimmung).
  const regel = db.loadRules().find((r: any) => (r.name ?? "").trim().toLowerCase() === name.trim().toLowerCase());
  if (!regel) return { ok: false, fehler: "regel", text: `Keine Regel mit Name "${name}"` };
  const ok = await manualTrigger(regel.id, start);
  db.addLog(
    db.LOG_LEVELS.info,
    "trigger",
    `Von außen über ${weg}: Regel "${regel.name}" ${start ? "gestartet" : "gestoppt"}`,
  );

  return ok
    ? { ok, regel: regel.name, start }
    : { ok: false, fehler: "fehler", text: "Die Regel wurde nicht ausgeführt." };
}

// Geantwortet wird nur an Themen, die auf /antwort enden. Sonst könnte ein Gerät FLUX benutzen, um anderen etwas zu
// schicken.
const antwortThema = (v: unknown): string | null =>
  typeof v === "string" && v.length <= 100 && /^[^#+$][^#+]*\/antwort$/.test(v) ? v : null;

// Auslöser aus einer MQTT-Nachricht ausführen. Liefert Antwort und das Thema dafür.
export async function ausMqtt(
  nutzlast: string,
  angemeldet: boolean,
): Promise<{ thema: string | null; antwort: Ergebnis }> {
  let daten: any;
  try {
    daten = JSON.parse(nutzlast);
  } catch {
    daten = null;
  }

  if (!daten || typeof daten !== "object") {
    return { thema: null, antwort: { ok: false, fehler: "name", text: "Die Nachricht ist kein JSON." } };
  }
  const thema = antwortThema(daten.antwort);
  const token = tokenGesetzt();
  const offen = !token && !schutzAktiv();
  if (!angemeldet && !offen && !(token && daten.token === token)) {
    return {
      thema,
      antwort: { ok: false, fehler: "token", text: "Das Gerät braucht einen Zugang am MQTT-Broker oder das Token." },
    };
  }

  return {
    thema,
    antwort: await loeseAus(typeof daten.regel === "string" ? daten.regel : "", daten.start !== false, "MQTT"),
  };
}

// Auf Auslöser am eingebauten Broker hören.
export function starteAusloeser(): void {
  onMqttMessage((thema, nutzlast, von) => {
    if (thema !== THEMA || von?.hinterlegt) return; // eine hinterlegte Nachricht käme bei jedem Neustart wieder
    void ausMqtt(nutzlast, !!von?.angemeldet)
      .then(({ thema: t, antwort }) => {
        if (!antwort.ok) db.addLog(db.LOG_LEVELS.warn, "trigger", `Auslöser über MQTT abgelehnt: ${antwort.text}`);
        if (t) publishLocal(t, JSON.stringify(antwort));
      })
      .catch(() => {});
  });
}
