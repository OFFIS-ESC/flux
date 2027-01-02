// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Energieeinstellungen, Benachrichtigungen und Tarifzeiträume.

import { DEFAULTS } from "../config.js";
import {
  MIN_DATE,
  modul1FromSettings,
  modul3FromSettings,
  pickPeriode,
  stromtarifFromSettings,
  wasserFromSettings,
} from "../strom/periods.js";
import type {
  BrennstoffPeriode,
  Modul1Periode,
  Modul3Periode,
  NotifySettings,
  Settings,
  StromtarifPeriode,
  WasserPeriode,
} from "../types.js";
import { ENERGY_DEFAULTS, getSetting, setSetting, setSettingRaw } from "./verbindung.js";

// Standard-Schriftgrößen je Text-Typ (Desktop/Mobil, px) – entsprechen dem
// CSS-Raster. Mobil identisch zum Desktop, bis der Nutzer es anpasst.
export const FONT_SIZE_DEFAULTS = {
  h1: { desktop: 26, mobile: 20 },
  h2: { desktop: 20, mobile: 16 },
  h3: { desktop: 18, mobile: 14 },
  h4: { desktop: 16, mobile: 12 },
  body: { desktop: 14, mobile: 11 },
  hint: { desktop: 14, mobile: 10 },
  table: { desktop: 13, mobile: 10 },
  small: { desktop: 12, mobile: 10 },
  tiny: { desktop: 11, mobile: 9 },
  "diagram-value": { desktop: 14, mobile: 14 },
  "diagram-text": { desktop: 20, mobile: 20 },
  kpi: { desktop: 24, mobile: 20 },
  nav: { desktop: 15, mobile: 15 },
  charttitle: { desktop: 15, mobile: 15 },
  badge: { desktop: 12, mobile: 12 },
  axis: { desktop: 10, mobile: 10 },
};

// Defaults initialisieren, falls leer
if (getSetting("strompreis") === undefined) setSetting("strompreis", DEFAULTS.strompreis);
if (getSetting("hourLastReset") === undefined) setSetting("hourLastReset", -1);
if (getSetting("minuteLastReset") === undefined) setSetting("minuteLastReset", -1);

// Energiekosten-Defaults (Skalare als settings-Zeilen, Zeitfenster als JSON)
for (const [k, v] of Object.entries(ENERGY_DEFAULTS)) {
  if (k === "lastWindows") continue;
  if (getSetting(k) === undefined) setSetting(k, v as number | string);
}

if (getSetting("lastWindows") === undefined) setSetting("lastWindows", JSON.stringify(ENERGY_DEFAULTS.lastWindows));

function getNum(key: string, fallback: number): number {
  const v = getSetting(key);
  return v === undefined ? fallback : Number(v);
}

// Lädt die konfigurierten Schriftgrößen (als JSON gespeichert) und füllt fehlende
// Typen/Werte robust aus den Defaults auf.
function loadFontSizes() {
  let raw: any = {};
  try {
    raw = JSON.parse(getSetting("fontSizes") ?? "{}");
  } catch {
    raw = {};
  }

  const out: any = {};
  for (const key of Object.keys(FONT_SIZE_DEFAULTS) as Array<keyof typeof FONT_SIZE_DEFAULTS>) {
    const def = FONT_SIZE_DEFAULTS[key];
    const cur = raw && typeof raw === "object" ? raw[key] : undefined;
    out[key] = {
      desktop: cur && Number.isFinite(Number(cur.desktop)) ? Number(cur.desktop) : def.desktop,
      mobile: cur && Number.isFinite(Number(cur.mobile)) ? Number(cur.mobile) : def.mobile,
    };
  }

  return out;
}

// Alle Einstellungen zu Tarif und Netzentgelt, fehlende mit Vorgabewerten. Für einen bestimmten Tag effectiveSettings
// nehmen.
export function loadSettings(): Settings {
  let lastWindows: Settings["lastWindows"];
  try {
    lastWindows = JSON.parse(getSetting("lastWindows") ?? "[]");
    if (!Array.isArray(lastWindows)) lastWindows = ENERGY_DEFAULTS.lastWindows;
  } catch {
    lastWindows = ENERGY_DEFAULTS.lastWindows;
  }

  return {
    strompreis: Number(getSetting("strompreis")),
    tarifMode: (getSetting("tarifMode") as "fix" | "dyn") ?? ENERGY_DEFAULTS.tarifMode,
    anbieterName: (getSetting("anbieterName") as string) ?? ENERGY_DEFAULTS.anbieterName,
    prognoseIntervalMin: getNum("prognoseIntervalMin", ENERGY_DEFAULTS.prognoseIntervalMin),
    grundgebuehrMonat: getNum("grundgebuehrMonat", ENERGY_DEFAULTS.grundgebuehrMonat),
    messstelleEuroJahr: getNum("messstelleEuroJahr", ENERGY_DEFAULTS.messstelleEuroJahr),
    sofortbonus: getNum("sofortbonus", ENERGY_DEFAULTS.sofortbonus),
    neukundenbonus: getNum("neukundenbonus", ENERGY_DEFAULTS.neukundenbonus),
    beschaffung: getNum("beschaffung", ENERGY_DEFAULTS.beschaffung),
    stromsteuer: getNum("stromsteuer", ENERGY_DEFAULTS.stromsteuer),
    konzessionsabgabe: getNum("konzessionsabgabe", ENERGY_DEFAULTS.konzessionsabgabe),
    aufschlagNetznutzung: getNum("aufschlagNetznutzung", ENERGY_DEFAULTS.aufschlagNetznutzung),
    offshoreUmlage: getNum("offshoreUmlage", ENERGY_DEFAULTS.offshoreUmlage),
    kwkgUmlage: getNum("kwkgUmlage", ENERGY_DEFAULTS.kwkgUmlage),
    umsatzsteuer: getNum("umsatzsteuer", ENERGY_DEFAULTS.umsatzsteuer),
    einspeiseverguetung: getNum("einspeiseverguetung", ENERGY_DEFAULTS.einspeiseverguetung),
    eegRegelung: (getSetting("eegRegelung") as "vor2502" | "ab2502") ?? "vor2502",
    paragraf14aModul1Aktiv:
      getSetting("paragraf14aModul1Aktiv") == null
        ? ENERGY_DEFAULTS.paragraf14aModul1Aktiv
        : getSetting("paragraf14aModul1Aktiv") === "1",
    modul1PauschaleNetto: getNum("modul1PauschaleNetto", ENERGY_DEFAULTS.modul1PauschaleNetto),
    paragraf14aAktiv:
      getSetting("paragraf14aAktiv") == null
        ? ENERGY_DEFAULTS.paragraf14aAktiv
        : getSetting("paragraf14aAktiv") === "1",
    netzentgeltStandard: getNum("netzentgeltStandard", ENERGY_DEFAULTS.netzentgeltStandard),
    netzentgeltHoch: getNum("netzentgeltHoch", ENERGY_DEFAULTS.netzentgeltHoch),
    netzentgeltNiedrig: getNum("netzentgeltNiedrig", ENERGY_DEFAULTS.netzentgeltNiedrig),
    lastWindows,
    sharingMode: (getSetting("sharingMode") as "dynamisch" | "statisch") ?? "dynamisch",
    vizColorSpotPositiv: getSetting("vizColorSpotPositiv") ?? ENERGY_DEFAULTS.vizColorSpotPositiv,
    vizColorSpotNegativ: getSetting("vizColorSpotNegativ") ?? ENERGY_DEFAULTS.vizColorSpotNegativ,
    vizColorVerbrauchGesamt: getSetting("vizColorVerbrauchGesamt") ?? ENERGY_DEFAULTS.vizColorVerbrauchGesamt,
    vizColorVerbrauchPv: getSetting("vizColorVerbrauchPv") ?? ENERGY_DEFAULTS.vizColorVerbrauchPv,
    vizColorVerbrauchSpeicher: getSetting("vizColorVerbrauchSpeicher") ?? ENERGY_DEFAULTS.vizColorVerbrauchSpeicher,
    vizColorNetzbezug: getSetting("vizColorNetzbezug") ?? ENERGY_DEFAULTS.vizColorNetzbezug,
    vizColorEinspeisungGesamt: getSetting("vizColorEinspeisungGesamt") ?? ENERGY_DEFAULTS.vizColorEinspeisungGesamt,
    vizColorEinspeisungPv: getSetting("vizColorEinspeisungPv") ?? ENERGY_DEFAULTS.vizColorEinspeisungPv,
    vizColorEinspeisungSpeicher:
      getSetting("vizColorEinspeisungSpeicher") ?? ENERGY_DEFAULTS.vizColorEinspeisungSpeicher,
    hourLastReset: Number(getSetting("hourLastReset")),
    minuteLastReset: Number(getSetting("minuteLastReset")),
    fontSizes: loadFontSizes(),
    wasserFrischEuroM3: getNum("wasserFrischEuroM3", 2.0),
    wasserAbwasserEuroM3: getNum("wasserAbwasserEuroM3", 3.0),
    wasserGrundpreisMonat: getNum("wasserGrundpreisMonat", 10.0),
  };
}

// Speichert das komplette Energiekosten-Settings-Objekt (außer Reset-Zeiten).
export function saveSettings(aenderung: Partial<Settings>): void {
  const scalar: Array<keyof Settings> = [
    "strompreis",
    "tarifMode",
    "anbieterName",
    "prognoseIntervalMin",
    "grundgebuehrMonat",
    "messstelleEuroJahr",
    "sofortbonus",
    "neukundenbonus",
    "beschaffung",
    "stromsteuer",
    "konzessionsabgabe",
    "aufschlagNetznutzung",
    "offshoreUmlage",
    "kwkgUmlage",
    "umsatzsteuer",
    "einspeiseverguetung",
    "eegRegelung",
    "modul1PauschaleNetto",
    "netzentgeltStandard",
    "netzentgeltHoch",
    "netzentgeltNiedrig",
    "sharingMode",
    "vizColorSpotPositiv",
    "vizColorSpotNegativ",
    "vizColorVerbrauchGesamt",
    "vizColorVerbrauchPv",
    "vizColorVerbrauchSpeicher",
    "vizColorNetzbezug",
    "vizColorEinspeisungGesamt",
    "vizColorEinspeisungPv",
    "vizColorEinspeisungSpeicher",
    "wasserFrischEuroM3",
    "wasserAbwasserEuroM3",
    "wasserGrundpreisMonat",
  ];

  for (const k of scalar) {
    if (aenderung[k] !== undefined) setSetting(k, aenderung[k] as number | string);
  }
  if (aenderung.paragraf14aAktiv !== undefined) setSetting("paragraf14aAktiv", aenderung.paragraf14aAktiv ? "1" : "0");
  if (aenderung.paragraf14aModul1Aktiv !== undefined) {
    setSetting("paragraf14aModul1Aktiv", aenderung.paragraf14aModul1Aktiv ? "1" : "0");
  }
  if (aenderung.lastWindows !== undefined) setSetting("lastWindows", JSON.stringify(aenderung.lastWindows));
  if (aenderung.fontSizes !== undefined) setSetting("fontSizes", JSON.stringify(aenderung.fontSizes));
}

// Eine einzelne Einstellung speichern.
export function saveSetting(key: string, value: number | string): void {
  setSetting(key, value);
}

const NOTIFY_DEFAULTS: NotifySettings = {
  enabled: false,
  server: "https://ntfy.sh",
  topic: "",
  minIntervalMin: 15,
  notifyLpc: true,
  notifyLpp: true,
  notifyRules: true,
  notifyAnomalie: {},
};

// Wann FLUX benachrichtigt. Fehlende Angaben werden mit Vorgaben ergänzt.
export function loadNotifySettings(): NotifySettings {
  const raw = getSetting("notifySettings");
  let parsed: any = {};
  if (raw) {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = {};
    }
  }

  const merged = { ...NOTIFY_DEFAULTS, ...parsed };
  return {
    enabled: !!merged.enabled,
    server: merged.server,
    topic: merged.topic,
    minIntervalMin: Number(merged.minIntervalMin) || NOTIFY_DEFAULTS.minIntervalMin,
    // Neue thematische Schalter: fehlen sie (Altbestand), gilt "an" als Default,
    // damit bisheriges Verhalten erhalten bleibt.
    notifyLpc: merged.notifyLpc !== false,
    notifyLpp: merged.notifyLpp !== false,
    notifyRules: merged.notifyRules !== false,
    notifyAnomalie: merged.notifyAnomalie && typeof merged.notifyAnomalie === "object" ? merged.notifyAnomalie : {},
  };
}

// --- Mehrere ntfy-Kanäle + Auslöser-Zuordnung (Routing) ---
export interface NtfyChannel {
  id: string;
  name: string;
  server: string;
  topic: string;
  priority?: number;
  enabled: boolean;
}

// Routing: Auslöser-ID -> Liste von Kanal-IDs.
export type NotifyRouting = Record<string, string[]>;

// Kanäle für Nachrichten.
export function loadNtfyChannels(): NtfyChannel[] {
  const raw = getSetting("ntfyChannels");
  if (raw) {
    try {
      const p = JSON.parse(raw);
      if (Array.isArray(p)) return p;
    } catch {
      /* ignore */
    }
  }

  // Migration: alten Einzelkanal als ersten Kanal übernehmen.
  const alt = loadNotifySettings();
  if (alt.topic) {
    return [
      { id: "ch_default", name: "Standard", server: alt.server, topic: alt.topic, priority: 3, enabled: alt.enabled },
    ];
  }

  return [];
}

// Kanäle für Nachrichten speichern.
export function saveNtfyChannels(channels: NtfyChannel[]): void {
  setSettingRaw("ntfyChannels", JSON.stringify(channels));
}

// Welche Nachricht geht an welchen Kanal?
export function loadNotifyRouting(): NotifyRouting {
  const raw = getSetting("notifyRouting");
  if (raw) {
    try {
      const p = JSON.parse(raw);
      if (p && typeof p === "object") return p;
    } catch {
      /* ignore */
    }
  }

  return {};
}

// Zuordnung von Nachrichten zu Kanälen speichern.
export function saveNotifyRouting(routing: NotifyRouting): void {
  setSettingRaw("notifyRouting", JSON.stringify(routing));
}

// Einzelne Angaben ändern, die übrigen bleiben.
export function saveNotifySettings(s: Partial<NotifySettings>): void {
  const merged = { ...loadNotifySettings(), ...s };
  setSetting("notifySettings", JSON.stringify(merged));
}

function loadPerioden<T>(key: string): T[] | null {
  const raw = getSetting(key);
  if (!raw) return null;
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) && arr.length > 0 ? arr : null;
  } catch {
    return null;
  }
}

// Migration: existiert noch keine Perioden-Liste, wird beim ersten Zugriff aus
// den bisherigen (zeitlosen) Settings eine einzige Periode ab MIN_DATE erzeugt.
// Dadurch rechnet alles unverändert weiter, aber eine Historie ist möglich.
function ensurePerioden(): void {
  const einstellungen = loadSettings();
  if (!getSetting("stromtarifPerioden")) {
    setSetting(
      "stromtarifPerioden",
      JSON.stringify([{ gueltigAb: MIN_DATE, werte: stromtarifFromSettings(einstellungen) }]),
    );
  }
  if (!getSetting("modul1Perioden")) {
    setSetting("modul1Perioden", JSON.stringify([{ gueltigAb: MIN_DATE, werte: modul1FromSettings(einstellungen) }]));
  }
  if (!getSetting("modul3Perioden")) {
    setSetting("modul3Perioden", JSON.stringify([{ gueltigAb: MIN_DATE, werte: modul3FromSettings(einstellungen) }]));
  }
  if (!getSetting("wasserPerioden")) {
    setSetting("wasserPerioden", JSON.stringify([{ gueltigAb: MIN_DATE, werte: wasserFromSettings(einstellungen) }]));
  }
}

// Stromtarife mit dem Tag, ab dem sie gelten.
export function loadStromtarifPerioden(): StromtarifPeriode[] {
  ensurePerioden();
  const list = loadPerioden<StromtarifPeriode>("stromtarifPerioden") ?? [];
  // Aufräumen: frühere Versionen haben einspeiseverguetung/eegRegelung in die
  // Stromtarif-Periode migriert. Diese Felder sind nicht mehr versioniert und
  // werden hier entfernt, damit sie die globalen Settings nicht überschreiben.
  return list.map((p) => {
    const w = { ...(p.werte as any) };
    delete w.einspeiseverguetung;
    delete w.eegRegelung;
    return { ...p, werte: w };
  });
}

// Pauschale nach § 14a EnWG, Modul 1, je Zeitraum.
export function loadModul1Perioden(): Modul1Periode[] {
  ensurePerioden();
  return loadPerioden<Modul1Periode>("modul1Perioden") ?? [];
}

// Zeitvariable Netzentgelte nach § 14a EnWG, Modul 3, je Zeitraum.
export function loadModul3Perioden(): Modul3Periode[] {
  ensurePerioden();
  return loadPerioden<Modul3Periode>("modul3Perioden") ?? [];
}

// Wasserpreise je Zeitraum.
export function loadWasserPerioden(): WasserPeriode[] {
  ensurePerioden();
  return loadPerioden<WasserPeriode>("wasserPerioden") ?? [];
}

// Verträge für Leitungsenergie. Vorgabe sind übliche Umrechnungswerte und ein noch leerer Preis.
const BRENNSTOFF_LEER = {
  arbeitspreisCt: 0,
  grundpreisMonat: 0,
  leistungspreisJahr: 0,
  anschlussKw: 0,
  brennwert: 11.2,
  zustandszahl: 0.95,
  sofortbonus: 0,
  neukundenbonus: 0,
};

// Verträge für Gas oder Fernwärme je Zeitraum.
export function loadBrennstoffPerioden(art: "gas" | "fernwaerme"): BrennstoffPeriode[] {
  const l = getSetting(`${art}Perioden`) ? loadPerioden<BrennstoffPeriode>(`${art}Perioden`) : null;
  return l?.length
    ? l.map((p) => ({ ...p, werte: { ...BRENNSTOFF_LEER, ...p.werte } }))
    : [{ gueltigAb: MIN_DATE, werte: { ...BRENNSTOFF_LEER } }];
}

// Verträge für Gas oder Fernwärme speichern.
export function saveBrennstoffPerioden(art: "gas" | "fernwaerme", p: BrennstoffPeriode[]): void {
  setSetting(`${art}Perioden`, JSON.stringify(p));
}

// Stromtarife speichern und den heute gültigen in die Einstellungen übernehmen.
export function saveStromtarifPerioden(p: StromtarifPeriode[]): void {
  setSetting("stromtarifPerioden", JSON.stringify(p));
  // Die zeitlosen Settings weiter mit der HEUTE gültigen Periode synchron halten,
  // damit Anzeigen/Altpfade, die noch loadSettings() nutzen, konsistent sind.
  syncSettingsFromPerioden();
}

// Wie saveStromtarifPerioden, für Modul 1.
export function saveModul1Perioden(p: Modul1Periode[]): void {
  setSetting("modul1Perioden", JSON.stringify(p));
  syncSettingsFromPerioden();
}

// Wie saveStromtarifPerioden, für Modul 3.
export function saveModul3Perioden(p: Modul3Periode[]): void {
  setSetting("modul3Perioden", JSON.stringify(p));
  syncSettingsFromPerioden();
}

// Wie saveStromtarifPerioden, für Wasser.
export function saveWasserPerioden(p: WasserPeriode[]): void {
  setSetting("wasserPerioden", JSON.stringify(p));
  syncSettingsFromPerioden();
}

// Schreibt die heute gültigen Periodenwerte zurück in die flachen Settings.
function syncSettingsFromPerioden(): void {
  const datum = new Date();
  const heute = `${datum.getFullYear()}-${String(datum.getMonth() + 1).padStart(2, "0")}-${String(datum.getDate()).padStart(2, "0")}`;
  const patch: Record<string, unknown> = {};
  const stromtarif = pickPeriode(loadStromtarifPerioden(), heute); // gefiltert (ohne EEG)
  if (stromtarif) Object.assign(patch, stromtarif.werte);
  const modul1 = pickPeriode(loadModul1Perioden(), heute);
  if (modul1) Object.assign(patch, modul1.werte);
  const modul3 = pickPeriode(loadModul3Perioden(), heute);
  if (modul3) Object.assign(patch, modul3.werte);
  const wasser = pickPeriode(loadWasserPerioden(), heute);
  if (wasser) Object.assign(patch, wasser.werte);
  // Einspeisevergütung/EEG-Regelung sind nicht versioniert -> nie überschreiben.
  delete patch.einspeiseverguetung;
  delete patch.eegRegelung;
  if (Object.keys(patch).length > 0) saveSettings(patch as any);
}

// Liefert ein Settings-Objekt, dessen versionierte Felder (Stromtarif, §14a
// Modul 1/3, Wasserkosten) auf die für DATE gültige Periode gesetzt sind. Nicht
// versionierte Felder stammen aus den Basis-Settings. Zentrale Eintrittsstelle
// für die datumsabhängige Kostenberechnung.
export function effectiveSettings(date: string): Settings {
  const base = loadSettings();
  const stromtarif = pickPeriode(loadStromtarifPerioden(), date);
  const modul1 = pickPeriode(loadModul1Perioden(), date);
  const modul3 = pickPeriode(loadModul3Perioden(), date);
  const wasser = pickPeriode(loadWasserPerioden(), date);
  return {
    ...base,
    ...(stromtarif?.werte ?? {}),
    ...(modul1?.werte ?? {}),
    ...(modul3?.werte ?? {}),
    ...(wasser?.werte ?? {}),
    // Einspeisevergütung und EEG-Regelung sind nicht versioniert: sie gelten
    // dauerhaft und kommen immer aus den globalen Settings – auch wenn eine
    // alte, migrierte Periode diese Felder noch enthalten sollte.
    einspeiseverguetung: base.einspeiseverguetung,
    eegRegelung: base.eegRegelung,
  };
}
