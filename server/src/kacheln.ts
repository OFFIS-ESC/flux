// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Kacheln der Gesamtansicht, je Person. Es gibt eine gemeinsame Vorlage. Wer nichts geändert hat, sieht sie. Mit der
// ersten Änderung entsteht eine eigene Kopie, ab dann wirken Änderungen an der Vorlage für diese Person nicht mehr.
//
// Die Vorlage liegt in den Einstellungen overviewTiles, tileFolders und tileOrder, wo bis v824 die einzigen Kacheln
// lagen.
import { nutzer } from "./auth.js";
import * as db from "./db.js";
import { rechteVon } from "./rechte.js";

export const VORLAGE = "vorlage";

export interface Ablage {
  tiles: any[];
  folders: Record<string, any[]>;
  order: Record<string, string[]>;
}

interface Person {
  ablage?: Ablage;
  menue?: string[];
}

const K = {
  tiles: "overviewTiles",
  folders: "tileFolders",
  order: "tileOrder",
  personen: "kachelnPersonen",
  menue: "menuExpanded",
} as const;

const json = <T>(k: string, gut: (x: any) => boolean, leer: T): T => {
  try {
    const p = JSON.parse(db.getSettingRaw(k) || "null");
    return gut(p) ? p : leer;
  } catch {
    return leer;
  }
};

const istObjekt = (x: any) => !!x && typeof x === "object" && !Array.isArray(x);
const personen = (): Record<string, Person> => json(K.personen, istObjekt, {});

const sichere = (p: Record<string, Person>) =>
  db.setSettingRaw(K.personen, JSON.stringify(Object.fromEntries(Object.entries(p).slice(-200))));

// Wer fragt? Gibt es nur einen Nutzer, sind seine Kacheln zugleich die Vorlage. Ohne Anmeldung, in der Seitenleiste von
// Home Assistant und für Schlüssel gilt ebenfalls die Vorlage.
export function person(req: object): string | null {
  const n = rechteVon(req).nutzer;
  return n && (personen()[n]?.ablage || nutzer().length > 1) ? n : null;
}

// Beim allerersten Mal werden Regeln, die auf der Übersicht stehen sollten, zu Kacheln.
function vorlage(): Ablage {
  let tiles = json<any[] | null>(K.tiles, Array.isArray, null);
  if (!tiles) {
    tiles = db
      .loadRules()
      .filter((r: any) => r.showOnOverview === true)
      .map((r) => ({ id: `tile_rule_${r.id}`, typ: "rule", ruleId: r.id }));
    db.setSettingRaw(K.tiles, JSON.stringify(tiles));
  }

  return { tiles, folders: json(K.folders, istObjekt, {}), order: json(K.order, istObjekt, {}) };
}

// Hat diese Person eigene Kacheln?
export const hatEigene = (wer: string | null): boolean => !!wer && wer !== VORLAGE && !!personen()[wer]?.ablage;

// Die Kacheln einer Person, ohne eigene die der Vorlage.
export const ablage = (wer: string | null): Ablage =>
  (wer && wer !== VORLAGE ? personen()[wer]?.ablage : undefined) ?? vorlage();

// Einen Teil ändern. Hatte die Person noch keine eigenen Kacheln, entstehen sie hier als Kopie der Vorlage.
export function aendereAblage(wer: string | null, teil: Partial<Ablage>): Ablage {
  const neu = { ...ablage(wer), ...teil };
  if (wer && wer !== VORLAGE) {
    const p = personen();
    p[wer] = { ...p[wer], ablage: neu };
    sichere(p);
  } else {
    for (const k of ["tiles", "folders", "order"] as const) {
      if (teil[k]) db.setSettingRaw(K[k], JSON.stringify(teil[k]));
    }
  }

  return neu;
}

// Eigene Kacheln verwerfen, es gilt wieder die Vorlage.
export function zurVorlage(wer: string): void {
  const p = personen();
  if (p[wer]?.ablage) {
    delete p[wer].ablage;
    sichere(p);
  }
}

// Alles vergessen, was zu einer Person gehört. Beim Löschen eines Nutzers.
export function vergissPerson(wer: string): void {
  const p = personen();
  if (p[wer]) {
    delete p[wer];
    sichere(p);
  }
  const n = json<Record<string, unknown>>("nachrichtenPersonen", istObjekt, {});
  if (n[wer]) {
    delete n[wer];
    db.setSettingRaw("nachrichtenPersonen", JSON.stringify(n));
  } // Empfangsadresse, siehe nachrichten.ts
}

// Kachelliste in der Vorlage und bei allen Personen umschreiben, zum Beispiel wenn eine Regel durch etwas anderes
// ersetzt wird.
export function aendereUeberall(f: (tiles: any[]) => any[]): void {
  aendereAblage(null, { tiles: f(vorlage().tiles) });
  const p = personen();
  for (const x of Object.values(p)) if (x.ablage) x.ablage.tiles = f(x.ablage.tiles);
  sichere(p);
}

// Welche Menügruppen offen sind, merkt sich FLUX ebenfalls je Person.
export function menueOffen(wer: string | null): string[] | null {
  return (wer ? personen()[wer]?.menue : undefined) ?? json<string[] | null>(K.menue, Array.isArray, null);
}

// Offene Menügruppen speichern.
export function merkeMenue(wer: string | null, ids: string[]): void {
  if (!wer) return void db.setSettingRaw(K.menue, JSON.stringify(ids));
  const p = personen();
  p[wer] = { ...p[wer], menue: ids };
  sichere(p);
}

// Eigene Kacheln für die Sicherung, nach Namen statt Kennung. Auf einer anderen Installation haben Nutzer andere
// Kennungen.
export function exportiere(): Record<string, Ablage> {
  const p = personen();
  return Object.fromEntries(nutzer().flatMap((n) => (p[n.id]?.ablage ? [[n.name, p[n.id].ablage!]] : [])));
}

// Und zurück. Kacheln von Personen, die es hier nicht gibt, entfallen.
export function importiere(d: unknown): void {
  if (!istObjekt(d)) return;
  const gleich = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  for (const [name, a] of Object.entries(d as Record<string, any>)) {
    const n = nutzer().find((x) => gleich(x.name, name));
    if (n && Array.isArray(a?.tiles)) {
      aendereAblage(n.id, {
        tiles: saeubere(a.tiles),
        folders: istObjekt(a.folders) ? a.folders : {},
        order: istObjekt(a.order) ? a.order : {},
      });
    }
  }
}

// ---- Prüfen, was die Oberfläche schickt ------------------------------------------
// Links oder rechts neben den Stromflüssen der Gesamtansicht.
const seite = (x: any) => (x.seite === "links" || x.seite === "rechts" ? { seite: x.seite } : {});
// Adressen, die der Browser als Programm ausführen würde, sind keine Links.
const harmlos = (u: string) => !/^(javascript|data|vbscript):/i.test(u.replace(/[\u0000-\u0020\u007f-\u009f]/g, ""));

// Nur bekannte Angaben übernehmen. sourceId gilt für alle Geräte-Kacheln, damit ein neuer Typ hier nicht vergessen
// wird.
export function saeubere(tiles: any[]): any[] {
  return tiles
    .filter((t) => t && typeof t.id === "string" && typeof t.typ === "string")
    .slice(0, 300)
    .map((t) => {
      const b: any = { id: t.id.slice(0, 120), typ: t.typ.slice(0, 40) };
      const nimm = (...f: string[]) => {
        for (const k of f) if (typeof t[k] === "string") b[k] = t[k].slice(0, 300);
      };
      nimm("sourceId");
      if (t.typ === "rule") nimm("ruleId");
      if (t.typ === "shelly" && t.channel != null) b.channel = Number(t.channel);
      if (t.typ === "hue") nimm("serviceId");
      if (t.typ === "hmGroup") nimm("iseId");
      if (t.typ === "sauger") nimm("auftrag");
      if (t.typ === "scene") b.actions = Array.isArray(t.actions) ? t.actions.slice(0, 100) : [];
      // Interne Seite oder fremde Adresse, dazu Beschriftung und Zeichen.
      if (t.typ === "link") {
        nimm("linkRoute");
        if (typeof t.linkUrl === "string" && harmlos(t.linkUrl)) b.linkUrl = t.linkUrl.slice(0, 500);
        if (typeof t.linkLabel === "string") b.linkLabel = t.linkLabel.slice(0, 80);
        if (typeof t.linkIcon === "string") b.linkIcon = t.linkIcon.slice(0, 8);
      }

      if (t.typ === "fuel" && ["e5", "e10", "diesel"].includes(t.fuelSorte)) b.fuelSorte = t.fuelSorte;
      if (typeof t.name === "string") b.name = t.name.slice(0, 60);
      return { ...b, ...seite(t) };
    });
}

// Ordner: Name, enthaltene Kacheln und der Ordner darüber.
export const saeubereOrdner = (l: any[]): any[] =>
  l
    .filter((f) => f && typeof f.id === "string" && typeof f.name === "string" && Array.isArray(f.tiles))
    .slice(0, 200)
    .map((f) => ({
      id: f.id,
      name: f.name.slice(0, 60),
      tiles: f.tiles.filter((t: any) => typeof t === "string"),
      parent: typeof f.parent === "string" ? f.parent : null,
      ...seite(f),
    }));
