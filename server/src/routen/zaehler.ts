// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstellen zum Verwalten der Strom-, Gas- und Wasserzähler und zum Eintragen eines Zählerwechsels.

import { meldungVon } from "../gemeinsam/fehlermeldung.js";
import { Router } from "express";
import { neuRechnen } from "../waerme/brennstoff.js";
import { getSources } from "../poller.js";
import { vergleichNeu } from "../waerme/waermebilanz.js";
import * as z from "../strom/zaehler.js";

export const router = Router();

const stelle = (id: unknown): z.Stelle => {
  const s = z.stellen(getSources()).find((x) => x.id === id);
  if (!s) throw new Error("Diese Messstelle gibt es nicht mehr.");
  return s;
};

// Gasverbrauch aus Ablesungen hängt von den eingetragenen Wechseln ab.
const tue = (f: (b: any) => object | void) => (req: { body?: unknown }, res: any) => {
  try {
    const r = f(req.body ?? {}) ?? {};
    neuRechnen();
    vergleichNeu();
    res.json({ ok: true, ...r });
  } catch (e) {
    res.status(400).json({ ok: false, error: meldungVon(e) });
  }
};

router.get("/api/zaehler", (_req, res) => {
  const geraete = z.geraete();
  const quellen = getSources();
  res.json({
    ok: true,
    stellen: z.stellen(quellen).map((stelle) => ({
      ...stelle,
      kandidaten: z.kandidaten(stelle, quellen),
      stand: Object.fromEntries(
        stelle.werke.map((w) => [
          w,
          stelle.quellen
            .map((q) => z.letzterStand(q, w))
            .filter((x) => x != null)
            .sort((a, b) => b.ts - a.ts)[0] ?? null,
        ]),
      ),
      zaehler: geraete.filter((g) => g.stelle === stelle.id),
    })),
  });
});

router.post(
  "/api/zaehler",
  tue((b) => ({ zaehler: z.speichereGeraet(b.zaehler, stelle(b.zaehler?.stelle)) })),
);

router.post(
  "/api/zaehler/wechsel",
  tue((b) => z.wechsle(stelle(b.stelle), b)),
);

router.post(
  "/api/zaehler/loeschen",
  tue((b) => {
    if (!z.loescheGeraet(String(b.id ?? ""))) throw new Error("Diesen Zähler gibt es nicht mehr.");
  }),
);

router.post(
  "/api/zaehler/stelle",
  tue((b) => ({ stelle: z.neueStelle(b.name, b.art) })),
);

router.post(
  "/api/zaehler/stelle/loeschen",
  tue((b) => {
    if (!z.loescheStelle(String(b.id ?? ""))) throw new Error("Der Zähler am Hausanschluss lässt sich nicht löschen.");
  }),
);
