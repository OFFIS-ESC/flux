// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstellen für Menü und Kacheln.

import { Router, type Request, type Response } from "express";
import { nutzer, schutzAktiv } from "../nutzer/auth.js";
import * as db from "../db.js";
import {
  VORLAGE,
  ablage,
  aendereAblage,
  hatEigene,
  menueOffen,
  merkeMenue,
  person,
  saeubere,
  saeubereOrdner,
  zurVorlage,
} from "../nutzer/kacheln.js";
import { rechteVon } from "../nutzer/rechte.js";

export const router = Router();

// Menüstruktur (vom Nutzer per Editor anpassbare Reihenfolge/Gruppierung). Es
// wird nur die Struktur (IDs + Gruppen) gespeichert; die Labels kommen weiterhin
// aus dem Frontend, damit Umbenennungen in Updates automatisch greifen. Liefert
// null, wenn der Nutzer nichts angepasst hat (Frontend nutzt dann den Default).
router.get("/api/menu", (_req, res) => {
  const raw = db.getSettingRaw("menuConfig");
  let config: unknown = null;
  if (raw) {
    try {
      config = JSON.parse(raw);
    } catch {
      config = null;
    }
  }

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
  const cleanNodes = (arr: any[], tiefe: number): unknown[] => {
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

// Auf-/Zuklapp-Zustand der Menügruppen, je Person und auf allen ihren Geräten gleich.
router.get("/api/menu/expanded", (req, res) => {
  const ids = menueOffen(person(req));
  res.json({ ok: true, expanded: (ids ?? []).filter((x) => typeof x === "string"), gesetzt: ids != null });
});

router.post("/api/menu/expanded", (req, res) => {
  merkeMenue(
    person(req),
    Array.isArray(req.body?.expanded)
      ? req.body.expanded.filter((x: unknown) => typeof x === "string").slice(0, 200)
      : [],
  );
  res.json({ ok: true });
});

router.delete("/api/menu", (_req, res) => {
  db.setSettingRaw("menuConfig", "");
  res.json({ ok: true });
});

// ---- Kacheln der Gesamtansicht -----------------------------------------------------
// Jeder ändert nur die eigenen. Verwalter können mit `fuer` auch die Vorlage und die Kacheln anderer Nutzer bearbeiten.
function wessen(req: Request, res: Response): string | null | undefined {
  const gewuenscht = req.method === "GET" || req.method === "DELETE" ? req.query.fuer : req.body?.fuer;
  if (gewuenscht == null || gewuenscht === "") return person(req);
  if (rechteVon(req).stufe !== "verwalten") {
    return void res.status(403).json({ ok: false, error: "Die Kacheln anderer Nutzer dürfen nur Verwalter ändern." });
  }
  if (gewuenscht !== VORLAGE && gewuenscht !== person(req) && !nutzer().some((n) => n.id === gewuenscht)) {
    return void res.status(404).json({ ok: false, error: "Diesen Nutzer gibt es nicht mehr." });
  }
  return String(gewuenscht);
}

router.get("/api/overviewtiles", (req, res) => {
  const fuer = wessen(req, res);
  if (fuer === undefined) return;
  const ich = person(req);
  // persoenlich: Gibt es für den Fragenden überhaupt eigene Kacheln? personen: wessen Kacheln er bearbeiten darf.
  res.json({
    ok: true,
    tiles: ablage(fuer).tiles,
    eigene: hatEigene(fuer),
    persoenlich: ich != null,
    personen:
      schutzAktiv() && nutzer().length > 1 && rechteVon(req).stufe === "verwalten"
        ? [
            ...(ich ? [{ id: VORLAGE, name: "Vorlage für alle", eigene: true }] : []),
            ...nutzer()
              .filter((n) => n.id !== ich)
              .map((n) => ({ id: n.id, name: n.name, eigene: hatEigene(n.id) })),
          ]
        : [],
  });
});

router.post("/api/overviewtiles", (req, res) => {
  if (!Array.isArray(req.body?.tiles)) return res.status(400).json({ ok: false, error: "tiles (array) erwartet" });
  const w = wessen(req, res);
  if (w === undefined) return;
  res.json({ ok: true, tiles: aendereAblage(w, { tiles: saeubere(req.body.tiles) }).tiles });
});

// Ordner je Bereich: { bereich: [{ id, name, tiles, parent, seite }] }
router.get("/api/tilefolders", (req, res) => {
  const w = wessen(req, res);
  if (w !== undefined) res.json({ ok: true, folders: ablage(w).folders });
});

router.post("/api/tilefolders", (req, res) => {
  const bereich = typeof req.body?.bereich === "string" ? req.body.bereich.trim().slice(0, 120) : "";
  if (!bereich || !Array.isArray(req.body?.folders)) {
    return res.status(400).json({ ok: false, error: "bereich (string) und folders (array) erwartet" });
  }
  const fuer = wessen(req, res);
  if (fuer === undefined) return;
  res.json({
    ok: true,
    folders: aendereAblage(fuer, { folders: { ...ablage(fuer).folders, [bereich]: saeubereOrdner(req.body.folders) } })
      .folders,
  });
});

// Reihenfolge je Bereich: { bereich: [Kennungen] }. Unbekannte und fehlende Kennungen gleicht die Oberfläche aus.
router.get("/api/tileorder", (req, res) => {
  const w = wessen(req, res);
  if (w !== undefined) res.json({ ok: true, order: ablage(w).order });
});

router.post("/api/tileorder", (req, res) => {
  const bereich = typeof req.body?.bereich === "string" ? req.body.bereich.trim().slice(0, 120) : "";
  const ids = Array.isArray(req.body?.ids)
    ? req.body.ids.filter((x: unknown) => typeof x === "string").slice(0, 600)
    : null;
  if (!bereich || !ids) {
    return res.status(400).json({ ok: false, error: "bereich (string) und ids (string[]) erwartet" });
  }
  const fuer = wessen(req, res);
  if (fuer === undefined) return;
  res.json({ ok: true, order: aendereAblage(fuer, { order: { ...ablage(fuer).order, [bereich]: ids } }).order });
});

router.delete("/api/tileorder", (req, res) => {
  const w = wessen(req, res);
  if (w === undefined) return;
  const bereich = typeof req.query.bereich === "string" ? req.query.bereich.trim() : "";
  const { [bereich]: _weg, ...rest } = ablage(w).order;
  res.json({ ok: true, order: aendereAblage(w, { order: bereich ? rest : {} }).order });
});

// Eigene Kacheln verwerfen, danach gilt wieder die Vorlage.
router.post("/api/kacheln/zuruecksetzen", (req, res) => {
  const w = wessen(req, res);
  if (w === undefined) return;
  if (!w || w === VORLAGE) {
    return res.status(400).json({ ok: false, error: "Die Vorlage selbst lässt sich nicht zurücksetzen." });
  }
  zurVorlage(w);
  res.json({ ok: true });
});

// Kacheln einer Person für eine andere übernehmen. `von` und `fuer` sind Nutzer oder die Vorlage.
router.post("/api/kacheln/uebernehmen", (req, res) => {
  const nach = wessen(req, res);
  if (nach === undefined) return;
  const von = req.body?.von === "ich" ? person(req) : req.body?.von;
  if (
    typeof von !== "string" ||
    von === nach ||
    (von !== VORLAGE && von !== person(req) && !nutzer().some((n) => n.id === von))
  ) {
    return res.status(400).json({ ok: false, error: "Wähle, wessen Kacheln übernommen werden sollen." });
  }

  aendereAblage(nach, structuredClone(ablage(von)));
  res.json({ ok: true });
});
