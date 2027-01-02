// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Import/Export der Einstellungsdaten als JSON.
//
// Enthalten ist die komplette KONFIGURATION – auch die Quellen (Geräte, Rollen,
// URLs, Felder). NICHT enthalten sind die im Betrieb aufgelaufenen Messwerte
// (Historie, Viertelstunden, Zählerstände, Reset-Anker, Logs, Spotpreise): Diese
// entstehen zur Laufzeit aus den Quellen und werden bewusst nicht mitgesichert.
// Exportierte Bereiche:
//   - quellen       : Quellen-Konfiguration (Geräte/Rollen/URLs/Felder)
//   - anlage        : Anlagenmodell (anlage/modell.ts)
//   - pvanlagen     : PV-Anlagendaten (Strings, Standort, Quellenzuordnung)
//   - energiekosten : Tarif, Preisbestandteile, Einspeisung, §14a
//   - visualisierung: Chart-Farben
//   - sharing       : §42c-Modus + Abnehmerliste
//   - senken        : Senken-Definitionen (Speicheransteuerung)
//   - lastprofile   : benutzerdefinierte Lastprofile (für Emulation)
//   - raeume        : Raumliste
//
// Dateiformat (JSON):
// {
//   "hemsExport": true,
//   "version": 2,
//   "exportedAt": "<ISO-Zeit>",
//   "sections": { "<bereich>": <daten>, ... }
// }

import { starteSysteme } from "../systeme/ausgang.js";
import { ersetzeConfig, ladeConfig } from "../sauger/auftraege.js";
import { exportiere as exportiereNachrichten, importiere as importiereNachrichten } from "../nutzer/nachrichten.js";
import { exportiere as exportiereKacheln, importiere as importiereKacheln } from "../nutzer/kacheln.js";
import * as zaehler from "../strom/zaehler.js";
import { uebernimmAlt } from "../quellen/zuordnung.js";
import * as db from "../db.js";
import { starteEingang } from "../homeassistant/eingang.js";
import { starteHomeAssistant } from "../homeassistant/homeassistant.js";
import * as pvanlagen from "../strom/pvanlagen.js";
import { ladeAnlage, speichereAnlage } from "../anlage/speicher.js";
import type { Settings } from "../types.js";

export const EXPORT_VERSION = 4;

// Alle exportierbaren Bereiche mit menschenlesbarem Namen.
export const SECTIONS = [
  { key: "quellen", label: "Quellen (Geräte-Konfiguration)" },
  { key: "anlage", label: "Gebäude & Anlagen (Haus, Räume, Technik)" },
  { key: "pvanlagen", label: "PV-Module und Standort" },
  { key: "energiekosten", label: "Einspeisevergütung & EEG-Regelung" },
  { key: "kostenperioden", label: "Kostenperioden (Strom, §14a, Wasser, Gas, Fernwärme)" },
  { key: "visualisierung", label: "Visualisierung (Farben, Schriftgrößen)" },
  { key: "sharing", label: "Energy Sharing (§42c)" },
  { key: "senken", label: "Senken" },
  { key: "lastprofile", label: "Lastprofile" },
  { key: "raeume", label: "Räume" },
  { key: "regeln", label: "Automatisierungsregeln" },
  { key: "regelgruppen", label: "Regelgruppen" },
  { key: "benachrichtigungen", label: "Benachrichtigungen (ntfy)" },
  { key: "eebus", label: "EEBUS (§14a/§9: Anbindung, WR-Regelung, SteuVE)" },
  { key: "schnellstart", label: "Kacheln der Gesamtansicht (Vorlage und eigene)" },
  { key: "anomalie", label: "Anomalie-Erkennung (Einstellungen)" },
  { key: "zugangskontrolle", label: "Zugangskontrolle (gültige Tags/PINs)" },
  { key: "zaehler", label: "Zähler (Nummern, Ein- und Ausbau)" },
  { key: "ladeplaner", label: "Ladeplaner (Szenarien, Tarife & Aktionen)" },
  { key: "sauger", label: "Saugroboter (Aufträge, Wochenplan, Karten)" },
  { key: "homeassistant", label: "Andere Systeme (Home Assistant, ioBroker, openHAB)" },
  { key: "standort", label: "Standort (PV-Prognose und Wetter)" },
  { key: "waermepumpe", label: "Wärmepumpe (Fahrplan, Profile, Formeln)" },
  { key: "menu", label: "Menüstruktur (eigene Gruppen & Anordnung)" },
] as const;

export type SectionKey = (typeof SECTIONS)[number]["key"];

// Welche Settings-Felder gehören zu "energiekosten" bzw. "visualisierung"?
// Visualisierung = alle vizColor*-Felder; Energiekosten = der Rest der
// tariflichen/rechtlichen Felder (ohne die reinen Anzeige-/Reset-Felder).
// Nur die NICHT zeitversionierten Kostenfelder. Die versionierten Blöcke
// (Stromtarif, §14a Modul 1/3, Wasserkosten) werden über den Bereich
// "kostenperioden" exportiert/importiert – sie hier zu doppeln würde beim
// Import zu Widersprüchen führen. Einspeisevergütung und EEG-Regelung sind
// bewusst global (dauerhaft gültig) und gehören daher hierher.
const ENERGIEKOSTEN_KEYS: (keyof Settings)[] = ["einspeiseverguetung", "eegRegelung"];

const einmalig = <T>(l: T[]): T[] => [...new Map(l.map((x) => [JSON.stringify(x), x])).values()];

function pickKeys<T extends object>(obj: T, keys: (keyof T)[]): Partial<T> {
  const out: Partial<T> = {};
  for (const k of keys) if (k in obj) out[k] = obj[k];
  return out;
}

// Liefert die ANZAHL der Datensätze eines Bereichs für die UI-Anzeige. Anders
// als ein einfaches Object.keys().length berücksichtigt dies verschachtelte
// Strukturen sinnvoll (z.B. Visualisierung = Farben + einzelne Schriftgrößen,
// Kostenperioden = Summe der Perioden über alle Blöcke), damit die angezeigte
// Zahl der tatsächlich exportierten Datenmenge entspricht.
export function countSection(key: SectionKey): number {
  const data = collectSection(key);
  if (data == null) return 0;
  if (Array.isArray(data)) return data.length;
  if (key === "anlage") return data.teile?.length ?? 0;

  if (key === "visualisierung") {
    // Jede Farbe zählt als ein Datensatz; jede konfigurierte Schriftgröße
    // ebenfalls (fontSizes ist ein verschachteltes Objekt).
    let anzahl = 0;
    for (const [k, v] of Object.entries(data)) {
      if (k === "fontSizes" && v && typeof v === "object") {
        anzahl += Object.keys(v).length;
      } else {
        anzahl += 1;
      }
    }

    return anzahl;
  }

  if (key === "kostenperioden") {
    // Summe aller Perioden über die vier versionierten Blöcke.
    let n = 0;
    for (const v of Object.values(data)) if (Array.isArray(v)) n += v.length;
    return n;
  }

  if (key === "sharing") {
    // sharingMode (1) + Anzahl Abnehmer.
    const ab = Array.isArray((data as any).abnehmer) ? (data as any).abnehmer.length : 0;
    return 1 + ab;
  }

  if (
    key === "eebus" ||
    key === "schnellstart" ||
    key === "anomalie" ||
    key === "homeassistant" ||
    key === "zugangskontrolle"
  ) {
    // Nur tatsächlich vorhandene (nicht-null) Konfigurationen zählen.
    let n = 0;
    for (const v of Object.values(data)) if (v != null) n += 1;
    return n;
  }

  if (key === "sauger") return data.auftraege.length + data.plan.length + Object.keys(data.karten).length;
  if (key === "zaehler") return data.liste?.length ?? 0;
  if (key === "ladeplaner") {
    // Anzahl der gespeicherten Szenarien.
    const book = (data as any)?.ladeplanerConfig;
    return book && Array.isArray(book.list) ? book.list.length : 0;
  }

  if (key === "menu") {
    // Anzahl der Einträge auf oberster Ebene (0 = Standardmenü).
    const cfg = (data as any)?.menuConfig;
    return Array.isArray(cfg) ? cfg.length : 0;
  }

  if (typeof data === "object") return Object.keys(data).length;
  return 1;
}

// Gewichte und Formeln. Ob der Fahrplan läuft, gehört bewusst nicht dazu: Nach dem Einlesen
// schaltet die Wärmepumpe erst, wenn ihn jemand einschaltet.
const WP_SCHLUESSEL = ["wpOptGewichte", "steuerParams", "wpChartPrefs"];

// Sammelt die Daten eines einzelnen Bereichs.
export function collectSection(key: SectionKey): any {
  const einstellungen = db.loadSettings();
  switch (key) {
    case "quellen":
      return db.loadSources();
    case "anlage":
      return ladeAnlage();
    case "sauger":
      return ladeConfig();
    case "pvanlagen":
      return pvanlagen.loadPvAnlagen();
    case "energiekosten":
      return pickKeys(einstellungen, ENERGIEKOSTEN_KEYS);
    case "kostenperioden":
      return {
        stromtarif: db.loadStromtarifPerioden(),
        modul1: db.loadModul1Perioden(),
        modul3: db.loadModul3Perioden(),
        wasser: db.loadWasserPerioden(),
        gas: db.loadBrennstoffPerioden("gas"),
        fernwaerme: db.loadBrennstoffPerioden("fernwaerme"),
      };
    case "visualisierung": {
      const vizKeys = (Object.keys(einstellungen) as (keyof Settings)[]).filter((k) =>
        String(k).startsWith("vizColor"),
      );
      const out: any = pickKeys(einstellungen, vizKeys);
      // Die konfigurierbaren Schriftgrößen gehören ebenfalls zur Visualisierung.
      if (einstellungen.fontSizes) out.fontSizes = einstellungen.fontSizes;
      return out;
    }
    case "sharing":
      return { sharingMode: einstellungen.sharingMode, abnehmer: db.loadAbnehmer(true) };
    case "senken":
      return db.loadSinks();
    case "lastprofile":
      return db.loadCustomProfiles();
    case "raeume":
      return db.loadRooms();
    case "regeln":
      return db.loadRules();
    case "regelgruppen":
      return db.loadRuleGroups();
    case "benachrichtigungen":
      return {
        ...db.loadNotifySettings(),
        kanaele: db.loadNtfyChannels(),
        zuordnung: db.loadNotifyRouting(),
        ...exportiereNachrichten(),
      };
    case "eebus": {
      // Die drei EEBUS-Konfigurationen als Roh-JSON-Strings bündeln.
      const parse = (raw: string | undefined) => {
        if (!raw) return null;
        try {
          return JSON.parse(raw);
        } catch {
          return null;
        }
      };

      return {
        eebusConfig: parse(db.getSettingRaw("eebusConfig")),
        lppControlConfig: parse(db.getSettingRaw("lppControlConfig")),
        lpcMonitorConfig: parse(db.getSettingRaw("lpcMonitorConfig")),
      };
    }
    case "schnellstart": {
      // Schnellstart-Kacheln der Übersicht: Kacheln, Ordner und Reihenfolge.
      const parse = (raw: string | undefined) => {
        if (!raw) return null;
        try {
          return JSON.parse(raw);
        } catch {
          return null;
        }
      };

      return {
        overviewTiles: parse(db.getSettingRaw("overviewTiles")),
        tileFolders: parse(db.getSettingRaw("tileFolders")),
        tileOrder: parse(db.getSettingRaw("tileOrder")),
        personen: exportiereKacheln(), // eigene Kacheln, nach Name des Nutzers
      };
    }
    case "anomalie": {
      const parse = (raw: string | undefined) => {
        if (!raw) return null;
        try {
          return JSON.parse(raw);
        } catch {
          return null;
        }
      };

      return { anomalieConfig: parse(db.getSettingRaw("anomalieConfig")) };
    }
    case "zugangskontrolle": {
      return { accessEntries: db.loadAccessEntries() };
    }
    case "zaehler":
      return zaehler.sichern();
    case "ladeplaner": {
      const parse = (raw: string | undefined) => {
        if (!raw) return null;
        try {
          return JSON.parse(raw);
        } catch {
          return null;
        }
      };

      return {
        ladeplanerConfig: parse(db.getSettingRaw("ladeplanerConfig")),
        ladungUnterwegs: parse(db.getSettingRaw("ladungUnterwegs")),
      };
    }
    case "homeassistant": {
      const lies = (k: string) => {
        try {
          return JSON.parse(db.getSettingRaw(k) || "null");
        } catch {
          return null;
        }
      };

      return { haKonfig: lies("haKonfig"), haEingang: lies("haEingang"), systeme: lies("systeme") };
    }
    case "standort":
      return { ...pvanlagen.getPvStandort() };
    case "waermepumpe":
      return {
        fahrplan: db.getWpSchedule().map(({ id: _i, ...e }) => e),
        profile: db.getWpProfiles().map(({ id: _i, ...p }) => p),
        einstellungen: Object.fromEntries(WP_SCHLUESSEL.map((k) => [k, db.getSettingRaw(k) ?? null])),
      };
    case "menu": {
      const parse = (raw: string | undefined) => {
        if (!raw) return null;
        try {
          return JSON.parse(raw);
        } catch {
          return null;
        }
      };

      return { menuConfig: parse(db.getSettingRaw("menuConfig")) };
    }
    default:
      return null;
  }
}

// Baut das Export-Objekt für die gewählten Bereiche.
export function buildExport(sections: SectionKey[]): any {
  const out: Record<string, any> = {};
  for (const key of sections) out[key] = collectSection(key);
  return {
    hemsExport: true,
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    sections: out,
  };
}

// Prüft ein hochgeladenes Objekt und liefert die enthaltenen Bereiche zurück
// (für die Auswahl beim Import). Wirft bei ungültigem Format.
export function inspectImport(obj: any): { version: number; sections: SectionKey[] } {
  if (!obj || typeof obj !== "object" || obj.hemsExport !== true || !obj.sections) {
    throw new Error("Keine gültige HEMS-Export-Datei.");
  }
  const known = new Set(SECTIONS.map((s) => s.key));
  const present = Object.keys(obj.sections).filter((k) => known.has(k as SectionKey)) as SectionKey[];
  return { version: Number(obj.version) || 0, sections: present };
}

export type ImportMode = "merge" | "replace";

// Wendet einen einzelnen Bereich an.
//   mode "merge"   : bestehende Daten ergänzen/überschreiben (Schlüssel-weise)
//   mode "replace" : bestehenden Bestand dieses Bereichs komplett ersetzen
function applySection(key: SectionKey, data: any, mode: ImportMode, applySources?: (list: any[]) => void): void {
  switch (key) {
    case "quellen": {
      if (!Array.isArray(data)) break;
      data = uebernimmAlt(data).quellen; // Export aus der Zeit vor v778
      let next: any[];
      if (mode === "replace") {
        next = data;
      } else {
        const existing = db.loadSources();
        const byId = new Map(existing.map((x) => [x.id, x]));
        for (const x of data) byId.set(x.id, x);
        next = [...byId.values()];
      }

      // Über den Poller setzen, damit die Timer/Abfragen sofort neu starten.
      if (applySources) {
        applySources(next);
      } else {
        db.saveSources(next);
      }

      break;
    }
    case "energiekosten":
    case "visualisierung":
      // Settings sind immer ein Merge auf Feldebene (es gibt nur EIN
      // Settings-Objekt; "replace" würde die übrigen Felder nicht antasten).
      if (data && typeof data === "object") db.saveSettings(data);
      break;
    case "sharing": {
      if (data?.sharingMode) db.saveSettings({ sharingMode: data.sharingMode });
      if (Array.isArray(data?.abnehmer)) {
        if (mode === "replace") {
          db.saveAbnehmer(data.abnehmer);
        } else {
          const existing = db.loadAbnehmer(true);
          const byId = new Map(existing.map((a) => [a.id, a]));
          for (const a of data.abnehmer) byId.set(a.id, a);
          db.saveAbnehmer([...byId.values()]);
        }
      }

      break;
    }
    case "senken": {
      if (!Array.isArray(data)) break;
      if (mode === "replace") {
        db.saveSinks(data);
      } else {
        const existing = db.loadSinks();
        const byId = new Map(existing.map((x) => [x.id, x]));
        for (const x of data) byId.set(x.id, x);
        db.saveSinks([...byId.values()]);
      }

      break;
    }
    case "anlage": {
      if (data && Array.isArray(data.teile)) speichereAnlage(data); // ein Modell ist nur als Ganzes sinnvoll
      break;
    }
    case "pvanlagen": {
      if (!Array.isArray(data)) break;
      if (mode === "replace") {
        pvanlagen.savePvAnlagen(data);
      } else {
        const existing = pvanlagen.loadPvAnlagen();
        const byId = new Map(existing.map((x) => [x.id, x]));
        for (const x of data) byId.set(x.id, x);
        pvanlagen.savePvAnlagen([...byId.values()]);
      }

      break;
    }
    case "lastprofile": {
      if (!data || typeof data !== "object") break;
      const merged = mode === "replace" ? data : { ...db.loadCustomProfiles(), ...data };
      db.saveCustomProfiles(merged);
      break;
    }
    case "raeume": {
      if (!Array.isArray(data)) break;
      if (mode === "replace") {
        db.saveRooms(data);
      } else {
        db.saveRooms([...new Set([...db.loadRooms(), ...data])]);
      }

      break;
    }
    case "regeln": {
      if (!Array.isArray(data)) break;
      if (mode === "replace") {
        db.saveRules(data);
      } else {
        const existing = db.loadRules();
        const byId = new Map(existing.map((x) => [x.id, x]));
        for (const x of data) byId.set(x.id, x);
        db.saveRules([...byId.values()]);
      }

      break;
    }
    case "regelgruppen": {
      if (!Array.isArray(data)) break;
      if (mode === "replace") {
        db.saveRuleGroups(data);
      } else {
        const existing = db.loadRuleGroups();
        const byId = new Map(existing.map((x) => [x.id, x]));
        for (const x of data) byId.set(x.id, x);
        db.saveRuleGroups([...byId.values()]);
      }

      break;
    }
    case "benachrichtigungen": {
      // ntfy-Einstellungen sind ein einzelnes Objekt -> immer Merge auf Feldebene.
      if (data && typeof data === "object") {
        const { kanaele, zuordnung, themen, personen, ...rest } = data;
        importiereNachrichten({ themen, personen });
        db.saveNotifySettings(rest);
        if (Array.isArray(kanaele)) {
          db.saveNtfyChannels(
            mode === "replace"
              ? kanaele
              : [...new Map([...db.loadNtfyChannels(), ...kanaele].map((k) => [k.id, k])).values()],
          );
        }

        if (zuordnung && typeof zuordnung === "object") {
          db.saveNotifyRouting(mode === "replace" ? zuordnung : { ...db.loadNotifyRouting(), ...zuordnung });
        }
      }

      break;
    }
    case "eebus": {
      // Die drei EEBUS-Konfigurationen als Roh-JSON zurückschreiben. Nur
      // vorhandene (nicht-null) Blöcke anwenden. Wirkt nach Neustart bzw. beim
      // nächsten Laden der jeweiligen Config.
      if (data && typeof data === "object") {
        if (data.eebusConfig != null) db.setSettingRaw("eebusConfig", JSON.stringify(data.eebusConfig));
        if (data.lppControlConfig != null) db.setSettingRaw("lppControlConfig", JSON.stringify(data.lppControlConfig));
        if (data.lpcMonitorConfig != null) db.setSettingRaw("lpcMonitorConfig", JSON.stringify(data.lpcMonitorConfig));
      }

      break;
    }
    case "schnellstart": {
      // Schnellstart-Kacheln (Kacheln, Ordner, Reihenfolge) zurückschreiben.
      if (data && typeof data === "object") {
        if (data.overviewTiles != null) db.setSettingRaw("overviewTiles", JSON.stringify(data.overviewTiles));
        if (data.tileFolders != null) db.setSettingRaw("tileFolders", JSON.stringify(data.tileFolders));
        if (data.tileOrder != null) db.setSettingRaw("tileOrder", JSON.stringify(data.tileOrder));
        importiereKacheln(data.personen);
      }

      break;
    }
    case "anomalie": {
      if (data && typeof data === "object" && data.anomalieConfig != null) {
        db.setSettingRaw("anomalieConfig", JSON.stringify(data.anomalieConfig));
      }
      break;
    }
    case "zugangskontrolle": {
      if (data && typeof data === "object" && Array.isArray(data.accessEntries)) {
        db.saveAccessEntries(data.accessEntries);
      }
      break;
    }
    case "zaehler":
      zaehler.einlesen(data);
      break;
    case "sauger":
      if (data && typeof data === "object") ersetzeConfig(data);
      break;
    case "ladeplaner": {
      // Ganze Ladeplaner-Konfiguration (Szenarien) ersetzen.
      if (data && typeof data === "object" && data.ladeplanerConfig != null) {
        db.setSettingRaw("ladeplanerConfig", JSON.stringify(data.ladeplanerConfig));
      }
      if (Array.isArray(data?.ladungUnterwegs)) {
        db.setSettingRaw("ladungUnterwegs", JSON.stringify(data.ladungUnterwegs));
      }
      break;
    }
    case "standort":
      if (data && typeof data === "object") pvanlagen.setPvStandort(data);
      break;
    case "waermepumpe": {
      if (Array.isArray(data?.fahrplan)) {
        db.setWpSchedule(
          mode === "replace"
            ? data.fahrplan
            : einmalig([...db.getWpSchedule().map(({ id: _i, ...e }) => e), ...data.fahrplan]),
        );
      }

      if (Array.isArray(data?.profile)) {
        const da = db.getWpProfiles();
        if (mode === "replace") for (const p of da) db.deleteWpProfile(p.id);
        for (const p of data.profile) {
          if (mode === "replace" || !da.some((x) => x.name === p.name && x.ts === p.ts)) {
            db.saveWpProfile(p.name, p.settings, p.ts);
          }
        }
      }

      for (const k of WP_SCHLUESSEL) {
        if (typeof data?.einstellungen?.[k] === "string") db.setSettingRaw(k, data.einstellungen[k]);
      }
      break;
    }
    case "homeassistant": {
      if (data?.haKonfig && typeof data.haKonfig === "object") {
        db.setSettingRaw("haKonfig", JSON.stringify(data.haKonfig));
        void starteHomeAssistant();
      }
      if (data?.haEingang && typeof data.haEingang === "object") {
        db.setSettingRaw("haEingang", JSON.stringify(data.haEingang));
        void starteEingang();
      }
      if (data?.systeme && typeof data.systeme === "object") {
        db.setSettingRaw("systeme", JSON.stringify(data.systeme));
        starteSysteme();
      }
      break;
    }
    case "menu": {
      // Menüstruktur (eigene Gruppen/Anordnung) zurückschreiben. Wirkt sofort,
      // sobald das Menü neu lädt (Event „menuconfigchanged" bzw. Seitenwechsel).
      if (data && typeof data === "object" && data.menuConfig != null) {
        db.setSettingRaw("menuConfig", JSON.stringify(data.menuConfig));
      }
      break;
    }
    case "kostenperioden": {
      // Ganze Perioden-Listen ersetzen (feldweiser Merge ergäbe keinen Sinn).
      if (data && typeof data === "object") {
        if (Array.isArray(data.stromtarif)) db.saveStromtarifPerioden(data.stromtarif);
        if (Array.isArray(data.modul1)) db.saveModul1Perioden(data.modul1);
        if (Array.isArray(data.modul3)) db.saveModul3Perioden(data.modul3);
        if (Array.isArray(data.wasser)) db.saveWasserPerioden(data.wasser);
        for (const art of ["gas", "fernwaerme"] as const) {
          if (Array.isArray(data[art])) db.saveBrennstoffPerioden(art, data[art]);
        }
      }

      break;
    }
  }
}

// Führt den Import der gewählten Bereiche aus. Gibt die tatsächlich
// angewandten Bereiche zurück.
export function applyImport(
  obj: any,
  sections: SectionKey[],
  mode: ImportMode,
  applySources?: (list: any[]) => void,
): SectionKey[] {
  const known = new Set(SECTIONS.map((s) => s.key));
  const applied: SectionKey[] = [];
  for (const key of sections) {
    if (!known.has(key)) continue;
    if (!(key in obj.sections)) continue;
    applySection(key, obj.sections[key], mode, applySources);
    applied.push(key);
  }

  return applied;
}
