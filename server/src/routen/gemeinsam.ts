// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Kleine Helfer, die mehrere Schnittstellen brauchen.

import { parseMarstekTarget } from "../geraete/marstek.js";
import { getSources } from "../poller.js";

// lokales Datum als YYYY-MM-DD
export function isoToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// --- Marstek AC-Batterie: Status + Steuerung ---
// Findet die erste aktive acBattery-Quelle und liefert Host/Port.
export function firstMarstek(): { src: any; host: string; port: number } | null {
  for (const src of getSources()) {
    if (src.role !== "acBattery") continue;
    if (src.enabled === false) continue;
    const target = parseMarstekTarget(src.url, src.acUdpPort ?? 30000);
    if (target) return { src, host: target.host, port: target.port };
  }

  return null;
}

// --- AC-Speicher (allgemein): Status + Steuerung für alle Anbindungen ---
// Effektive Anbindung einer Quelle (abwärtskompatibel).
export function effConnection(src: any): string {
  if (src.connection) return src.connection;
  if (src.role === "acBattery" && (src.acModel ?? "marstek-venus") === "marstek-venus") return "udp";
  return "rest";
}

// Begrenzt eine Promise hart auf maxMs; danach wird der Fallback geliefert.
// Verhindert, dass eine langsame Geräteabfrage (nicht erreichbarer Schalter, der
// ins volle Timeout läuft) einen Status-Endpunkt und damit den Seitenaufbau
// blockiert. Der Schaltzustand erscheint dann als „unbekannt".
export function withTimeout<T>(versprechen: Promise<T>, maxMs: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let done = false;
    const wecker = setTimeout(() => {
      if (!done) {
        done = true;
        resolve(fallback);
      }
    }, maxMs);

    versprechen
      .then((v) => {
        if (!done) {
          done = true;
          clearTimeout(wecker);
          resolve(v);
        }
      })
      .catch(() => {
        if (!done) {
          done = true;
          clearTimeout(wecker);
          resolve(fallback);
        }
      });
  });
}

// Prüft, dass jeder Kernwert der Netzbilanz (Leistung, Bezugszähler,
// Einspeisezähler) von höchstens EINER aktiven grid-Quelle geliefert wird.
// Gibt eine Fehlermeldung zurück, wenn eine Metrik mehrfach aktiv belegt ist,
// sonst null. Die Anzahl der Netz-Quellen selbst ist nicht begrenzt.
export function validateGridCoreValues(list: any[]): string | null {
  const active = list.filter((s) => s?.role === "grid" && s?.enabled);
  const hasMetric = (s: any, m: string) => Array.isArray(s?.fields) && s.fields.some((f: any) => f?.metric === m);
  // power kann aus einem eigenen power-Feld ODER einer verknüpften
  // Leistungsquelle (powerSourceId) stammen.
  const powerSrcs = active.filter((s) => hasMetric(s, "power") || s?.powerSourceId);
  const inSrcs = active.filter((s) => hasMetric(s, "gridInTotal"));
  const outSrcs = active.filter((s) => hasMetric(s, "gridOutTotal"));
  const nameOf = (s: any) => s.label || s.id;
  if (powerSrcs.length > 1) {
    return (
      `Es darf nur eine aktive Netz-Quelle die Leistung (power) liefern. ` +
      `Aktuell: ${powerSrcs.map(nameOf).join(", ")}. Bitte bei den übrigen das ` +
      `Leistungs-Feld auf „info" stellen oder die Verknüpfung entfernen.`
    );
  }

  if (inSrcs.length > 1) {
    return (
      `Es darf nur eine aktive Netz-Quelle den Bezugszähler (gridInTotal) ` +
      `liefern. Aktuell: ${inSrcs.map(nameOf).join(", ")}.`
    );
  }

  if (outSrcs.length > 1) {
    return (
      `Es darf nur eine aktive Netz-Quelle den Einspeisezähler ` +
      `(gridOutTotal) liefern. Aktuell: ${outSrcs.map(nameOf).join(", ")}.`
    );
  }

  return null;
}
