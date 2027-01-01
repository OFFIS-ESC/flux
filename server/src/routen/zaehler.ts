// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstellen zum Verwalten der Zähler und zum Eintragen eines Zählerwechsels.

import { Router } from "express";
import { neuRechnen } from "../brennstoff.js";
import { getSources } from "../poller.js";
import { vergleichNeu } from "../waermebilanz.js";
import * as z from "../zaehler.js";

export const router = Router();
const stelle = (id: unknown): z.Stelle => { const s = z.stellen(getSources()).find((x) => x.id === id); if (!s) throw new Error("Diese Messstelle gibt es nicht mehr."); return s; };
// Gasverbrauch aus Ablesungen hängt von den eingetragenen Wechseln ab.
const tue = (f: (b: any) => object | void) => (req: { body?: any }, res: any) => { try { const r = f(req.body ?? {}) ?? {}; neuRechnen(); vergleichNeu(); res.json({ ok: true, ...r }); } catch (e: any) { res.status(400).json({ ok: false, error: e?.message ?? String(e) }); } };

router.get("/api/zaehler", (_req, res) => {
  const l = z.geraete(), da = z.stellen(getSources()), fort = [...new Set(l.map((g) => g.stelle))].filter((id) => !da.some((s) => s.id === id));
  res.json({ ok: true, stellen: [...da, ...fort.map((id) => ({ id, name: "Gelöschte Quelle", art: "sonstiges", einheit: "", werke: z.WERKE.filter((w) => l.some((g) => g.stelle === id && (g.anfang[w] != null || g.ende[w] != null))), quelle: false }))].map((s) => ({ ...s, stand: Object.fromEntries(s.werke.map((w) => [w, z.letzterStand(s.id, w)])), zaehler: l.filter((g) => g.stelle === s.id) })) });
});
router.post("/api/zaehler", tue((b) => ({ zaehler: z.speichereGeraet(b.zaehler, stelle(b.zaehler?.stelle)) })));
router.post("/api/zaehler/wechsel", tue((b) => z.wechsle(stelle(b.stelle), b)));
router.post("/api/zaehler/loeschen", tue((b) => { if (!z.loescheGeraet(String(b.id ?? ""))) throw new Error("Diesen Zähler gibt es nicht mehr."); }));
router.post("/api/zaehler/stelle", tue((b) => ({ stelle: z.neueStelle(b.name, b.art) })));
router.post("/api/zaehler/stelle/loeschen", tue((b) => { if (!z.loescheStelle(String(b.id ?? ""))) throw new Error("Diese Messstelle kommt aus einer Quelle und lässt sich hier nicht löschen."); }));
