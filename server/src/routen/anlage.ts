// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstelle zum Anlagenmodell.

import { Router } from "express";
import { anlageLive } from "../anlage/live.js";
import { anlagenBau } from "../anlage/wpBau.js";
import { ANTEILE, heizlast } from "../anlage/heizlast.js";
import { aussenFuerHeizlast } from "../anlage/normaussen.js";
import { raumGeraete, raumVorschlaege } from "../raeume.js";
import { schaetzeWaermeRegression } from "./prognosedaten.js";
import { hat, rechteVon } from "../rechte.js";
import { anlageStand, ladeAnlage, speichereAnlage, speichereMitPv } from "../anlage/speicher.js";
import { pruefe } from "../anlage/modell.js";

export const router = Router();
router.get("/api/anlage", (_req, res) => res.json({ ok: true, ...anlageStand() }));
// Thermostate und Fühler zum Zuordnen zu Räumen.
router.get("/api/anlage/fuehler", (_req, res) => { const m = (l: number[]) => (l.length ? Math.round((l.reduce((a, b) => a + b, 0) / l.length) * 10) / 10 : null); res.json({ ok: true, geraete: raumGeraete().filter((g) => g.regelt || g.ist.length || g.ventil.length).map((g) => ({ id: g.id, name: g.name, raum: g.raum, ist: m(g.ist), regelt: g.regelt })), raeume: raumVorschlaege() }); });
// Wie das Detailbild der Liveansicht für die eingetragene Anlage aussehen wird, für den Einrichtungsassistenten.
router.get("/api/anlage/ansicht", (_req, res) => { const a = anlageStand().anlage; res.json({ ok: true, bau: a ? anlagenBau(a) : null }); });
// Heizlast je Raum, dazu der Verlustwert, den die Wärmepumpe über die Tage zeigt.
router.get("/api/anlage/heizlast", async (_req, res) => {
  const a = ladeAnlage(); if (!a?.teile.some((t) => t.art === "raum")) return void res.json({ ok: true, heizlast: null });
  const aussen = await aussenFuerHeizlast(a); let gemessen: number | null = null; try { const r = schaetzeWaermeRegression(); if (r && r.a < 0) gemessen = Math.round((-r.a / 24) * 1000); } catch { /* ohne Vergleich */ }
  res.json({ ok: true, aussen, gemessen, anteile: ANTEILE, heizlast: heizlast(a, aussen.wert) });
});
// Für die Schemata mit Livewerten. Auch wer nur ansehen darf, sieht sie, aber ohne Kennungen der Verbindungen.
router.get("/api/anlage/live", (req, res) => {
  const a = ladeAnlage(); if (!a?.bestaetigt) return void res.json({ ok: true, anlage: null });
  const l = anlageLive(a); if (!hat(rechteVon(req), "standort")) for (const t of a.teile) if (t.art === "fahrzeug") delete l.teile[t.id]; // wie bei den übrigen Fahrzeugdaten
  res.json({ ok: true, anlage: { ...a, verworfen: [], teile: a.teile.map(({ quellen: _q, ...t }) => t) }, ...l });
});
router.post("/api/anlage", (req, res) => {
  const a = req.body?.anlage; if (!a || !Array.isArray(a.teile)) return void res.status(400).json({ ok: false, error: "Es fehlt das Anlagenmodell." });
  const n = speichereMitPv(a), fehler = pruefe(n).filter((b) => b.art === "fehler");
  // Bestätigen lässt sich nur eine Anlage ohne Fehler. Gespeichert ist der Stand trotzdem.
  if (n.bestaetigt && fehler.length) { speichereAnlage({ ...n, bestaetigt: false }); return void res.status(400).json({ ok: false, error: fehler[0].text }); }
  res.json({ ok: true, ...anlageStand() });
});
