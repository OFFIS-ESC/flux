// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Zugangsdaten zu ioBroker und openHAB und ein kleiner HTTP-Zugriff dafür.
//
// Beide Richtungen nutzen denselben Zugang: `lesen` schaltet die Quelle, `senden` die Senke. Passwort
// und Token verlassen den Server nie.

import * as db from "../db.js";
import type { SystemArt } from "../gemeinsam/systeme/ausdruck.js";

export type RestSystem = Exclude<SystemArt, "homeassistant">;
export const RESTSYSTEME: RestSystem[] = ["iobroker", "openhab"];

// ohne: nicht gesendete Geräte, bedienung: freigegebene Befehle
export interface Zugang {
  adresse: string;
  benutzer: string;
  passwort: string;
  token: string;
  lesen: boolean;
  senden: boolean;
  ohne: string[];
  bedienung: string[];
}

const LEER: Zugang = {
  adresse: "",
  benutzer: "",
  passwort: "",
  token: "",
  lesen: false,
  senden: false,
  ohne: [],
  bedienung: [],
};

const PORT: Record<RestSystem, string> = { iobroker: "8093", openhab: "8080" };

const alle = (): Partial<Record<RestSystem, Partial<Zugang>>> => {
  try {
    return JSON.parse(db.getSettingRaw("systeme") || "{}") ?? {};
  } catch {
    return {};
  }
};

// Gespeicherter Zugang. Enthält Passwort und Token.
export const zugang = (art: RestSystem): Zugang => ({ ...LEER, ...alle()[art] });

// Adresse, wie ein Mensch sie eingibt, in die der Schnittstelle übersetzen. Leer, wenn sie ungültig ist.
export function basis(art: RestSystem, adresse: string): string {
  const bereinigt = adresse.trim().replace(/\/+$/, "");
  if (!bereinigt) return "";
  try {
    const ganz = /^\w+:\/\//.test(bereinigt);
    const u = new URL(ganz ? bereinigt : `http://${bereinigt}`);
    if (!/^https?:$/.test(u.protocol) || !u.hostname) return "";
    const port = u.port || (u.protocol === "http:" && !ganz ? PORT[art] : "");
    return `${u.protocol}//${u.hostname}${port ? `:${port}` : ""}${u.pathname.replace(/\/(rest|v1)?\/?$/, "")}`;
  } catch {
    return "";
  }
}

// Einstellungen prüfen und speichern.
export function speichere(art: RestSystem, neu: Partial<Zugang>): { ok: boolean; error?: string } {
  const z = { ...zugang(art), ...neu };
  if (z.adresse && !basis(art, z.adresse)) {
    return { ok: false, error: "Die Adresse ist ungültig. Beispiel: 192.168.1.5" };
  }
  if ((z.lesen || z.senden) && !z.adresse) return { ok: false, error: "Trage zuerst die Adresse ein." };
  db.setSettingRaw("systeme", JSON.stringify({ ...alle(), [art]: z }));
  return { ok: true };
}

export interface Anfrage {
  method?: string;
  json?: unknown;
  text?: string;
  frist?: number;
}

// Anfrage an ioBroker oder openHAB. Wirft bei jedem Fehler, mit dem Grund, den die Gegenstelle nennt.
export async function frage(art: RestSystem, zugang: Zugang, pfad: string, anfrage: Anfrage = {}): Promise<any> {
  const url = basis(art, zugang.adresse);
  if (!url) throw new Error("Die Adresse ist ungültig");
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(anfrage.json !== undefined
      ? { "Content-Type": "application/json" }
      : anfrage.text !== undefined
        ? { "Content-Type": "text/plain" }
        : {}),
  };

  if (art === "openhab" && zugang.token) {
    headers.Authorization = `Bearer ${zugang.token}`;
  } else if (zugang.benutzer) {
    headers.Authorization = `Basic ${Buffer.from(`${zugang.benutzer}:${zugang.passwort}`).toString("base64")}`;
  }

  let antwort: Response;
  try {
    antwort = await fetch(`${url}${pfad}`, {
      method: anfrage.method ?? "GET",
      headers,
      body: anfrage.json !== undefined ? JSON.stringify(anfrage.json) : anfrage.text,
      redirect: "error",
      signal: AbortSignal.timeout(anfrage.frist ?? 8000),
    });
  } catch (e: any) {
    const c = e?.cause;
    throw new Error(
      e?.name === "TimeoutError" ? "timeout" : c?.errors?.[0]?.message || c?.message || e?.message || String(e),
      { cause: e },
    );
  }

  const roh = await antwort.text();
  let daten: any = null;
  try {
    daten = roh ? JSON.parse(roh) : null;
  } catch {
    /* kein JSON */
  }

  if (!antwort.ok) {
    const grund = daten?.error?.message ?? daten?.error;
    throw new Error(`HTTP ${antwort.status}${typeof grund === "string" ? `: ${grund.slice(0, 200)}` : ""}`);
  }
  if (roh && daten === null && !/^\s*null\s*$/.test(roh) && (anfrage.method ?? "GET") === "GET") {
    throw new Error("Die Antwort ist kein JSON");
  }
  return daten;
}
