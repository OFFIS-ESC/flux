// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Zustand für Oberfläche und Diagnose zusammenstellen.

import { istSystem } from "../gemeinsam/systeme/ausdruck.js";
import { erklaere } from "../betrieb/fehlertexte.js";
import * as db from "../db.js";
import { getStoerungen } from "../betrieb/stoerungen.js";
import type { SourceConfig } from "../quellen/sources.js";
import type { FullState, SourceStatus } from "../types.js";
import { lastRead, powerOf, sourceStatus } from "./messwerte.js";
import { brennstoffLive, wwFeld } from "../waerme/brennstoff.js";
import { aktiv, leereAnlage } from "../gemeinsam/anlage/modell.js";
import { bestaetigt } from "../anlage/stand.js";
import { alleFelder } from "../quellen/zuordnung.js";
import { mitBild } from "../waerme/wpGeraet.js";
import { aktuellerBezugspreis } from "./preise.js";
import { currentDrosselung, switchStateCache } from "./regelwerk.js";
import { getSinkStatus } from "./senken.js";
import { energyAnchorKey, gridInAnchorKey, gridOutAnchorKey, resetsReady } from "./tageswerte.js";
import { day, live, now, settings, sourceEnabled, sources } from "./zustand.js";

// --- State-Snapshot ---
export function getState(): FullState {
  const { date, time } = now();
  const srcById = new Map(sources.map((s) => [s.id, s]));
  // Für DC-Speicher (dcBattery): Werte aus den verlinkten Quellen einsammeln,
  // jeweils mit der Herkunftsquelle beschriftet.
  const dcLinkedValues = (src: SourceConfig) => {
    const out: Array<{ label: string; value: number | boolean | string; unit: string }> = [];
    const linkIds = [src.dcLinkedPv, src.dcLinkedBatteryOut, src.dcLinkedCharger].filter(Boolean) as string[];
    for (const id of linkIds) {
      const linked = srcById.get(id);
      const disp = lastRead[id]?.display;
      if (!linked || !disp) continue;
      for (const d of disp) out.push({ label: `${linked.label}: ${d.label}`, value: d.value, unit: d.unit ?? "" });
    }

    return out;
  };

  // Untergeordnete Quellen (subordinateOf): ihre Werte werden in die übergeordnete
  // Quelle integriert, mit Herkunft beschriftet. So erscheint ein AC-Speicher mit
  // zwischengeschaltetem Shelly als EIN zusammengefasster Block (analog DC).
  const subordinatesOf = (parentId: string) => sources.filter((s) => s.subordinateOf === parentId);
  const subordinateValues = (parentId: string) => {
    const out: Array<{ label: string; value: number | boolean | string; unit: string }> = [];
    for (const sub of subordinatesOf(parentId)) {
      const disp = lastRead[sub.id]?.display;
      if (!disp) continue;
      for (const d of disp) out.push({ label: `${sub.label}: ${d.label}`, value: d.value, unit: d.unit ?? "" });
    }

    return out;
  };

  const imHaus = new Set(
    aktiv(bestaetigt() ?? leereAnlage())
      .filter((t) => t.status === "betrieb")
      .flatMap((t) => t.quellen ?? []),
  );

  const srcStatus: SourceStatus[] = sources
    // Untergeordnete Quellen nicht separat listen – sie erscheinen integriert in
    // ihrer übergeordneten Quelle.
    .filter((src) => !src.subordinateOf)
    .map((src) => ({
      key: src.id,
      label: src.label,
      url: src.url,
      role: src.role,
      deviceType: src.deviceType,
      wwArt: src.wwArt,
      ...(src.deviceType === "heatpump" &&
      !istSystem(src.connection) &&
      String(src.wpAnbindung ?? "").startsWith("heishamon")
        ? { heishamon: true }
        : {}),
      ...(mitBild(src) ? { mitWpBild: true } : {}),
      ...(src.role === "brennstoff" && wwFeld(src) ? { mitWarmwasser: true } : {}),
      ...(src.role === "brennstoff" &&
      alleFelder(src).some((f) => ["vorlauf", "ruecklauf", "modulation"].includes(f.zweck ?? ""))
        ? { mitKesselbild: true }
        : {}),
      ...(imHaus.has(src.id) ? { inAnlage: true } : {}),
      icon: src.icon,
      lastSuccess:
        src.role === "dcBattery"
          ? // DC-Speicher gilt als „frisch", wenn eine verlinkte Quelle frisch ist.
            [src.dcLinkedPv, src.dcLinkedBatteryOut, src.dcLinkedCharger]
              .filter(Boolean)
              .map((id) => sourceStatus[id as string]?.lastSuccess ?? null)
              .reduce<number | null>((acc, v) => (v == null ? acc : Math.max(acc ?? 0, v)), null)
          : (sourceStatus[src.id]?.lastSuccess ?? null),
      lastError: sourceStatus[src.id]?.lastError ?? null,
      ...(sourceStatus[src.id]?.lastError ? { fehler: erklaere(sourceStatus[src.id].lastError, src) } : {}),
      ausgeschaltet: sourceStatus[src.id]?.ausgeschaltet ?? false,
      intervalSec: src.intervalSec,
      // Schaltbar: entweder die Quelle selbst, ODER eine verlinkte Leistungsquelle
      // (powerSourceId), die schaltbar ist (z. B. Prusa-Drucker mit verlinktem
      // Shelly). Dann wird über die verlinkte Quelle geschaltet.
      ...(() => {
        if (src.switchable) {
          return { switchable: true, switchState: switchStateCache[src.id] ?? null, switchVia: src.id };
        }
        const linkId = (src as any).powerSourceId as string | undefined;
        if (linkId) {
          const linked = sources.find((x) => x.id === linkId);
          if (linked?.switchable) {
            return { switchable: true, switchState: switchStateCache[linkId] ?? null, switchVia: linkId };
          }
        }

        return { switchable: false, switchState: undefined, switchVia: undefined };
      })(),
      enabled: sourceEnabled(src),
      values:
        src.role === "dcBattery"
          ? dcLinkedValues(src)
          : (() => {
              const eigene =
                lastRead[src.id]?.display ??
                src.fields.map((f) => ({
                  label: f.label,
                  value: 0 as number | boolean | string,
                  unit: f.unit,
                }));

              const subs = subordinateValues(src.id);
              let alle = [...eigene, ...subs];
              // Leere/namenlose Einträge entfernen (z. B. ein Feld ohne Label, das
              // sonst als ": 0 W" erscheint).
              alle = alle.filter((v) => (v.label ?? "").trim() !== "");
              // Geräte-Rollen mit verlinkter Leistungsquelle: genau EINEN sauberen
              // Leistungs-Eintrag zeigen (Momentanleistung der verlinkten Quelle),
              // und etwaige doppelte/rohe Leistungszeilen der Unterquelle entfernen.
              const geraeteRolle =
                src.role === "prusa" ||
                src.role === "vallox" ||
                src.role === "mitsubishiAc" ||
                src.role === "airSensor";

              if (geraeteRolle && (src as any).powerSourceId) {
                // vorhandene Leistungszeilen (Einheit W) herausfiltern, dann eine
                // einheitliche hinzufügen.
                alle = alle.filter((v) => v.unit !== "W");
                const pEl = powerOf(src.id);
                if (typeof pEl === "number" && !Number.isNaN(pEl)) {
                  alle.push({ label: "Leistung", value: Math.round(pEl), unit: "W" });
                }
              }

              return alle;
            })(),
    }));

  return {
    stoerungen: getStoerungen(),
    brennstoff: brennstoffLive(powerOf),
    live: { ...live },
    day: { ...day },
    history: db.getHistory(),
    // Aktuelle Drosselungen aus dem Live-Tracking (nicht mehr aus einer eigenen
    // Tabelle – die Historie steht als Info-Meldung auf der Debug-Seite). Nur
    // aktive Drosselungen (< 100 %), damit der Indikator im Hauptdiagramm den
    // jüngsten Wert zeigt.
    drosselungen: Object.entries(currentDrosselung)
      .filter(([, v]) => v < 100)
      .map(([source, value]) => ({ date: "", value, source })),
    settings: { ...settings },
    sources: srcStatus,
    sinks: getSinkStatus(),
    time,
    date,
    initDone: db.getInitDone(),
    effektiverStrompreis: aktuellerBezugspreis(),
    anlage: !!bestaetigt(),
    anlageArten: [...new Set(aktiv(bestaetigt() ?? leereAnlage()).map((t) => t.art))],
  };
}

// Anfangsstände, Zähler und letzte Werte zur Fehlersuche.
export function getDiagnostics() {
  const anchors: Record<string, number> = {};
  for (const src of sources) {
    if (src.role === "grid" || src.role === "gridEmu") {
      anchors[gridInAnchorKey(src.id)] = db.getReset(gridInAnchorKey(src.id), -1);
      anchors[gridOutAnchorKey(src.id)] = db.getReset(gridOutAnchorKey(src.id), -1);
    } else if (src.role === "pv" || src.role === "batteryOut" || src.role === "batteryIn") {
      anchors[energyAnchorKey(src.id)] = db.getReset(energyAnchorKey(src.id), -1);
    }
  }

  return {
    initDone: db.getInitDone(),
    dayReset: db.getDayReset(),
    today: now().date,
    resetsReady: resetsReady(),
    anchors,
    day: { ...day },
    sourceCount: sources.length,
  };
}
