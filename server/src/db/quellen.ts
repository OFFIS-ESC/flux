// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Messquellen, Räume, Abnehmer und eigene Profile.

import { uebernimmAlt } from "../zuordnung.js";
import { is42cRole, type SourceConfig } from "../sources.js";
import type { Abnehmer } from "../types.js";
import { LOG_LEVELS, addLog } from "./protokoll.js";
import { getSetting, setSetting } from "./verbindung.js";
import { getSharingQuellen } from "./viertelstunden.js";

export function loadSources(): SourceConfig[] {
  try {
    const arr = JSON.parse(getSetting("sourcesConfig") ?? "[]");
    // Emu-Rollen immer normalisieren (mock + Standard-Felder erzwingen), damit
    // eine §42c-/Netz-Emulation nie versehentlich per HTTP abgefragt wird –
    // unabhängig davon, wie die Quelle in die Konfiguration gelangt ist.
    if (Array.isArray(arr)) return (arr as SourceConfig[]).map(normalizeEmuSource).map((s) => ({ ...s, fields: (s.fields ?? []).map((f) => ({ ...f })) }));
  } catch {
    /* beschädigter Eintrag: ohne Quellen starten */
  }
  return [];
}

// Einmal beim Start und nach jedem Import alter Einstellungen, siehe zuordnung.ts. Der Stand davor bleibt erhalten.
export function schreibeZuordnungFest(): void {
  const l = loadSources(); if (!l.some((s) => !s.zuordnung)) return;
  const r = uebernimmAlt(l); if (getSetting("sourcesConfigVorV778") === undefined) setSetting("sourcesConfigVorV778", getSetting("sourcesConfig") ?? "[]");
  saveSources(r.quellen); if (r.geaendert.length) addLog(LOG_LEVELS.info, "quellen", `Zuordnung der Messwerte festgeschrieben: ${r.geaendert.join(", ")}`);
}

// Erzwingt für die Emulations-Rollen die passende mock-Kennung und die
// Standard-Felder (power / meter / meterOut). So funktioniert eine im Editor
// per Rollenwechsel angelegte Emu-Quelle ohne manuelle Feldpflege.
const EMU_FIELDS = [
  { metric: "power", jsonPath: "power", label: "Leistung Ø/Viertelstunde", unit: "W" },
  { metric: "gridInTotal", jsonPath: "meter", label: "Bezug gesamt", unit: "kWh" },
  { metric: "gridOutTotal", jsonPath: "meterOut", label: "Einspeisung gesamt", unit: "kWh" },
] as const;

function normalizeEmuSource(s: SourceConfig): SourceConfig {
  if (s.role === "grid42cEmu") {
    return { ...s, mock: "emu", url: "", fields: EMU_FIELDS.map((f) => ({ ...f })) };
  }
  if (s.role === "gridEmu") {
    return { ...s, mock: "gridEmu", url: "", fields: EMU_FIELDS.map((f) => ({ ...f })) };
  }
  // Rolle ist keine Emu-Rolle mehr: eventuell gesetzten mock entfernen.
  if (s.mock) {
    const { mock, ...rest } = s;
    return rest as SourceConfig;
  }
  return s;
}

export const quellenStand = { n: 0 }; // zählt jede Änderung, damit abgeleitete Werte wissen, wann sie veraltet sind
export function saveSources(sources: SourceConfig[]): void {
  const normalized = sources.map(normalizeEmuSource).map((s) => ({ ...s, zuordnung: 1 })); // was gespeichert wird, ist ausdrücklich zugeordnet
  // Konsistenz der Geräte-Verknüpfung (powerSourceId <-> subordinateOf):
  // Jede Quelle, die als powerSourceId einer anderen referenziert wird, bekommt
  // subordinateOf gesetzt; nicht mehr referenzierte Quellen verlieren es wieder.
  const referenced = new Map<string, string>(); // leistungsquelle -> hauptquelle
  for (const s of normalized) {
    if (s.powerSourceId && s.powerSourceId !== s.id) referenced.set(s.powerSourceId, s.id);
  }
  for (const s of normalized) {
    if (referenced.has(s.id)) s.subordinateOf = referenced.get(s.id);
    else if (s.subordinateOf) delete s.subordinateOf;
  }
  setSetting("sourcesConfig", JSON.stringify(normalized)); quellenStand.n++;
}

// --- Raumliste (persistent, im Editor verwaltbar) ---
// Beim ersten Start mit Default-Räumen befüllt; danach frei editierbar.
const DEFAULT_ROOMS = ["Wohnzimmer", "Küche", "Schlafzimmer", "Bad", "Büro", "Flur", "Keller", "Technikraum", "Garage"];

if (getSetting("rooms") === undefined)
  setSetting("rooms", JSON.stringify(DEFAULT_ROOMS));

export function loadRooms(): string[] {
  try {
    const arr = JSON.parse(getSetting("rooms") ?? "[]");
    if (Array.isArray(arr)) return arr as string[];
  } catch {
    /* fällt auf Defaults zurück */
  }
  return DEFAULT_ROOMS;
}

export function saveRooms(rooms: string[]): void {
  // dedupliziert, leere raus, getrimmt
  const clean = [...new Set(rooms.map((r) => r.trim()).filter(Boolean))];
  setSetting("rooms", JSON.stringify(clean));
}

// --- Abnehmer (Energy Sharing §42c) ---
// 1:1-Beziehung: pro §42c-Quelle (grid42c / grid42cEmu) genau ein Abnehmer.
// Die Abnehmerliste wird daher aus den Quellen ABGELEITET – nicht mehr frei
// hinzugefügt/gelöscht. Nur die editierbaren Attribute (Vergütung, Quote)
// werden pro Quelle gespeichert; Name und Quelle ergeben sich aus der Quelle.
type AbnehmerAttr = { verguetung: number; quote: number };

// Editierbare Attribute je Quelle laden (Map sourceId -> {verguetung, quote}).
function loadAbnehmerAttrs(): Record<string, AbnehmerAttr> {
  try {
    const raw = JSON.parse(getSetting("abnehmerAttrs") ?? "{}");
    if (raw && typeof raw === "object") return raw as Record<string, AbnehmerAttr>;
  } catch {
    /* Defaults unten */
  }
  return {};
}

// Leitet die Abnehmerliste aus den aktuellen §42c-Quellen ab. Jede Quelle
// ergibt genau einen Abnehmer; der Name kommt aus dem Quellen-Label, die
// id ist an die sourceId gebunden. Editierbare Attribute werden gemerged,
// fehlen sie, werden Defaults (Vergütung aus sharingQuote/0.10 €/kWh) genutzt.
//
// mitHistorie = true: zusätzlich deaktivierte Quellen, für die bereits
// Sharing-Viertelstundenwerte vorliegen. Diese Variante ist für jede Auswertung
// vergangener Tage zu verwenden, damit Erlöse nicht rückwirkend verschwinden,
// sobald eine Abnehmer-Quelle abgeschaltet wird. An Tagen ohne Messwerte ist
// der Bedarf einer solchen Quelle 0, sie verändert dort also nichts.
export function loadAbnehmer(mitHistorie = false): Abnehmer[] {
  const attrs = loadAbnehmerAttrs();
  const mitDaten = mitHistorie ? new Set(getSharingQuellen()) : null;
  return loadSources()
    .filter((s) => is42cRole(s.role) && (s.enabled || (mitDaten?.has(s.id) ?? false)))
    .map((s) => {
      const a = attrs[s.id];
      return {
        id: `abn_${s.id}`,
        name: s.label,
        sourceId: s.id,
        verguetung: a && Number.isFinite(a.verguetung) ? a.verguetung : 0.1,
        quote: a && Number.isFinite(a.quote) ? a.quote : s.sharingQuote ?? 0,
      } as Abnehmer;
    });
}

// Speichert nur die editierbaren Attribute (Vergütung, Quote) je Quelle.
// Quoten werden so gedeckelt, dass die Summe der aktiven Abnehmer ≤ 100 bleibt.
// Attribute von Quellen, die nicht in der Liste stehen (z. B. gerade
// deaktiviert), bleiben erhalten – sonst ginge deren vereinbarter Preis verloren.
export function saveAbnehmer(list: Abnehmer[]): void {
  let rest = 100;
  const aktiv = new Set(loadSources().filter((s) => s.enabled).map((s) => s.id));
  const m: Record<string, AbnehmerAttr> = { ...loadAbnehmerAttrs() };
  for (const a of list) {
    if (!a.sourceId) continue;
    let q = Math.min(100, Math.max(0, Math.round(a.quote) || 0));
    if (aktiv.has(a.sourceId)) {
      if (q > rest) q = rest;
      rest -= q;
    }
    m[a.sourceId] = {
      verguetung: Number.isFinite(a.verguetung) ? a.verguetung : 0.1,
      quote: q,
    };
  }
  setSetting("abnehmerAttrs", JSON.stringify(m));
}

// --- Benutzerdefinierte Lastprofile (für den Emulations-Simulator) ---
// JSON { profilName: { monat: { WT/SA/FT: [96] } } }.
export function loadCustomProfiles(): Record<string, any> {
  try {
    const obj = JSON.parse(getSetting("customProfiles") ?? "{}");
    if (obj && typeof obj === "object") return obj;
  } catch {
    /* leer */
  }
  return {};
}
export function saveCustomProfiles(profiles: Record<string, any>): void {
  setSetting("customProfiles", JSON.stringify(profiles));
}

// --- Erzeugungsprofile (auf 1 kWp normiert, für den gridEmu-Simulator) ---
export function loadGenProfiles(): Record<string, any> {
  try {
    const obj = JSON.parse(getSetting("genProfiles") ?? "{}");
    if (obj && typeof obj === "object") return obj;
  } catch {
    /* leer */
  }
  return {};
}
export function saveGenProfiles(profiles: Record<string, any>): void {
  setSetting("genProfiles", JSON.stringify(profiles));
}

schreibeZuordnungFest();
