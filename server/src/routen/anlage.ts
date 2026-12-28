// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstelle zum Anlagenmodell.

import { Router } from "express";
import { anlageStand, speichereAnlage } from "../anlage/speicher.js";
import { pruefe } from "../anlage/modell.js";

export const router = Router();
router.get("/api/anlage", (_req, res) => res.json({ ok: true, ...anlageStand() }));
router.post("/api/anlage", (req, res) => {
  const a = req.body?.anlage; if (!a || !Array.isArray(a.teile)) return void res.status(400).json({ ok: false, error: "Es fehlt das Anlagenmodell." });
  const n = speichereAnlage(a), fehler = pruefe(n).filter((b) => b.art === "fehler");
  // Bestätigen lässt sich nur eine Anlage ohne Fehler. Gespeichert ist der Stand trotzdem.
  if (n.bestaetigt && fehler.length) { speichereAnlage({ ...n, bestaetigt: false }); return void res.status(400).json({ ok: false, error: fehler[0].text }); }
  res.json({ ok: true, ...anlageStand() });
});
