// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstellen für Menü und Kacheln.

import { Router } from "express";
import * as db from "../db.js";

export const router = Router();

// Menüstruktur (vom Nutzer per Editor anpassbare Reihenfolge/Gruppierung). Es
// wird nur die Struktur (IDs + Gruppen) gespeichert; die Labels kommen weiterhin
// aus dem Frontend, damit Umbenennungen in Updates automatisch greifen. Liefert
// null, wenn der Nutzer nichts angepasst hat (Frontend nutzt dann den Default).
router.get("/api/menu", (_req, res) => {
  const raw = db.getSettingRaw("menuConfig");
  let config: unknown = null;
  if (raw) { try { config = JSON.parse(raw); } catch { config = null; } }
  res.json({ ok: true, config });
});
router.post("/api/menu", (req, res) => {
  const cfg = req.body?.config;
  // Grundvalidierung: Array aus Items mit id (string) und optionalen children.
  if (!Array.isArray(cfg)) {
    return res.status(400).json({ ok: false, error: "config muss ein Array sein" });
  }
  // Rekursive Säuberung: beliebige Tiefe, erhält id (string), optionales
  // Label (nur für benutzererstellte/umbenannte Gruppen) und Sichtbarkeit.
  // `children` kennzeichnet eine Gruppe. Tiefe wird begrenzt (Schutz).
  const cleanNodes = (arr: any[], tiefe: number): any[] => {
    if (tiefe > 12) return [];
    return arr
      .filter((n) => n && typeof n.id === "string")
      .map((n) => ({
        id: String(n.id),
        label: typeof n.label === "string" && n.label.trim() ? String(n.label).slice(0, 80) : undefined,
        hidden: n.hidden === true ? true : undefined,
        immer: n.immer === true ? true : undefined, // zeigen, auch wenn das passende Gerät fehlt
        children: Array.isArray(n.children) ? cleanNodes(n.children, tiefe + 1) : undefined,
      }));
  };
  const clean = cleanNodes(cfg, 0);
  db.setSettingRaw("menuConfig", JSON.stringify(clean));
  res.json({ ok: true, config: clean });
});

// Auf-/Zuklapp-Zustand der Menügruppen (geräteübergreifend serverseitig gemerkt).
router.get("/api/menu/expanded", (_req, res) => {
  const raw = db.getSettingRaw("menuExpanded");
  let ids: string[] = [];
  if (raw) { try { const p = JSON.parse(raw); if (Array.isArray(p)) ids = p.filter((x) => typeof x === "string"); } catch { /* ignore */ } }
  res.json({ ok: true, expanded: ids, gesetzt: raw != null });
});
router.post("/api/menu/expanded", (req, res) => {
  const ids = Array.isArray(req.body?.expanded) ? req.body.expanded.filter((x: any) => typeof x === "string") : [];
  db.setSettingRaw("menuExpanded", JSON.stringify(ids));
  res.json({ ok: true });
});
router.delete("/api/menu", (_req, res) => {
  db.setSettingRaw("menuConfig", "");
  res.json({ ok: true });
});

// --- Reihenfolge sortierbarer Kachel-Bereiche (Drag&Drop) ---
// Gespeichert wird ein Objekt { [bereich]: string[] } mit der gewünschten
// Reihenfolge der Kachel-IDs je Bereich (z.B. "wpkpi", "wwkpi", "acspeicher",
// "sharing", "rules"). Unbekannte/fehlende IDs werden im Frontend robust
// ans Ende gehängt bzw. ausgefiltert, damit neue Kacheln nicht verloren gehen.
router.get("/api/tileorder", (_req, res) => {
  const raw = db.getSettingRaw("tileOrder");
  let order: Record<string, string[]> = {};
  if (raw) { try { const p = JSON.parse(raw); if (p && typeof p === "object") order = p; } catch { order = {}; } }
  res.json({ ok: true, order });
});
router.post("/api/tileorder", (req, res) => {
  const bereich = typeof req.body?.bereich === "string" ? req.body.bereich.trim() : "";
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((x: any) => typeof x === "string") : null;
  if (!bereich || !ids) {
    return res.status(400).json({ ok: false, error: "bereich (string) und ids (string[]) erwartet" });
  }
  const raw = db.getSettingRaw("tileOrder");
  let order: Record<string, string[]> = {};
  if (raw) { try { const p = JSON.parse(raw); if (p && typeof p === "object") order = p; } catch { order = {}; } }
  order[bereich] = ids;
  db.setSettingRaw("tileOrder", JSON.stringify(order));
  res.json({ ok: true, order });
});
router.delete("/api/tileorder", (req, res) => {
  const bereich = typeof req.query?.bereich === "string" ? req.query.bereich.trim() : "";
  const raw = db.getSettingRaw("tileOrder");
  let order: Record<string, string[]> = {};
  if (raw) { try { const p = JSON.parse(raw); if (p && typeof p === "object") order = p; } catch { order = {}; } }
  if (bereich) delete order[bereich]; else order = {};
  db.setSettingRaw("tileOrder", JSON.stringify(order));
  res.json({ ok: true, order });
});

// Links oder rechts neben den Stromflüssen der Gesamtansicht.
const seite = (x: any) => (x.seite === "links" || x.seite === "rechts" ? { seite: x.seite } : {});

// --- Kachel-Ordner (je Bereich). Getrennt von tileOrder gespeichert, damit die
// bestehende flache Sortierung unberührt und rückwärtskompatibel bleibt.
// Struktur: { bereich: [ { id, name, tiles: string[] }, ... ] }
router.get("/api/tilefolders", (_req, res) => {
  const raw = db.getSettingRaw("tileFolders");
  let folders: Record<string, unknown> = {};
  if (raw) { try { const p = JSON.parse(raw); if (p && typeof p === "object") folders = p; } catch { folders = {}; } }
  res.json({ ok: true, folders });
});
router.post("/api/tilefolders", (req, res) => {
  const bereich = typeof req.body?.bereich === "string" ? req.body.bereich.trim() : "";
  const folders = Array.isArray(req.body?.folders) ? req.body.folders : null;
  if (!bereich || !folders) return res.status(400).json({ ok: false, error: "bereich (string) und folders (array) erwartet" });
  // Validieren: jeder Ordner braucht id, name, tiles[]. Optionales parent (id des
  // übergeordneten Ordners) für verschachtelte Ordner wird mitgespeichert.
  const clean = folders
    .filter((f: any) => f && typeof f.id === "string" && typeof f.name === "string" && Array.isArray(f.tiles))
    .map((f: any) => ({ id: f.id, name: String(f.name).slice(0, 60), tiles: f.tiles.filter((t: any) => typeof t === "string"), parent: typeof f.parent === "string" ? f.parent : null, ...seite(f) }));
  const raw = db.getSettingRaw("tileFolders");
  let all: Record<string, unknown> = {};
  if (raw) { try { const p = JSON.parse(raw); if (p && typeof p === "object") all = p; } catch { all = {}; } }
  all[bereich] = clean;
  db.setSettingRaw("tileFolders", JSON.stringify(all));
  res.json({ ok: true, folders: all });
});

// --- Generisches Kachel-System der Übersicht ---
// Eine Kachel ist ein eigenständiges Objekt: { id, typ, ... }. typ bestimmt die
// Bedeutung: "rule" (Regel), "shelly" (schaltbare Quelle). Weitere Typen (hue,
// homematic, alarm, szene, info) folgen. Gespeichert unter overviewTiles.
// Migration: existieren noch keine Kacheln, werden aus den Regeln mit
// showOnOverview=true automatisch rule-Kacheln erzeugt (einmalig).
function ladeOverviewTiles(): any[] {
  const raw = db.getSettingRaw("overviewTiles");
  if (raw) { try { const p = JSON.parse(raw); if (Array.isArray(p)) return p; } catch { /* neu aufbauen */ } }
  // Migration aus showOnOverview-Regeln.
  const migr: any[] = [];
  try {
    for (const r of db.loadRules()) {
      if ((r as any).showOnOverview === true) migr.push({ id: `tile_rule_${r.id}`, typ: "rule", ruleId: r.id });
    }
  } catch { /* ignore */ }
  db.setSettingRaw("overviewTiles", JSON.stringify(migr));
  return migr;
}
router.get("/api/overviewtiles", (_req, res) => {
  res.json({ ok: true, tiles: ladeOverviewTiles() });
});
router.post("/api/overviewtiles", (req, res) => {
  const tiles = Array.isArray(req.body?.tiles) ? req.body.tiles : null;
  if (!tiles) return res.status(400).json({ ok: false, error: "tiles (array) erwartet" });
  // Validieren: jede Kachel braucht id + typ.
  const clean = tiles
    .filter((t: any) => t && typeof t.id === "string" && typeof t.typ === "string")
    .map((t: any) => {
      const base: any = { id: t.id, typ: t.typ };
      // sourceId GENERISCH durchreichen: jeder gerätebasierte Kacheltyp (shelly,
      // hue, hmGroup, alarm, klima, vallox, prusa, airSensor und künftige) nutzt
      // sie. So kann kein neuer Typ mehr "vergessen" werden und zu "Unbekannt"
      // führen. Typspezifische Zusatzfelder folgen darunter explizit.
      if (typeof t.sourceId === "string") base.sourceId = t.sourceId;
      if (t.typ === "rule" && typeof t.ruleId === "string") base.ruleId = t.ruleId;
      if (t.typ === "shelly" && t.channel != null) base.channel = Number(t.channel);
      if (t.typ === "hue" && typeof t.serviceId === "string") base.serviceId = t.serviceId;
      if (t.typ === "hmGroup" && typeof t.iseId === "string") base.iseId = t.iseId;
      if (t.typ === "sauger" && typeof t.auftrag === "string") base.auftrag = t.auftrag;
      if (t.typ === "scene") { base.actions = Array.isArray(t.actions) ? t.actions : []; }
      // Link-Kachel: interne Route ODER externe URL, plus Beschriftung/Icon.
      if (t.typ === "link") {
        if (typeof t.linkRoute === "string") base.linkRoute = t.linkRoute;
        if (typeof t.linkUrl === "string") base.linkUrl = t.linkUrl.slice(0, 500);
        if (typeof t.linkLabel === "string") base.linkLabel = t.linkLabel.slice(0, 80);
        if (typeof t.linkIcon === "string") base.linkIcon = t.linkIcon.slice(0, 8);
      }
      // Spritpreis-Kachel: gewählte Spritsorte erhalten.
      if (t.typ === "fuel" && (t.fuelSorte === "e5" || t.fuelSorte === "e10" || t.fuelSorte === "diesel")) base.fuelSorte = t.fuelSorte;
      if (typeof t.name === "string") base.name = t.name.slice(0, 60);
      return { ...base, ...seite(t) };
    });
  db.setSettingRaw("overviewTiles", JSON.stringify(clean));
  res.json({ ok: true, tiles: clean });
});
