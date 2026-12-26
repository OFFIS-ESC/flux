// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstellen zur Anbindung an Home Assistant. Das Passwort wird nie zurückgegeben.

import { Router } from "express";
import { haKonfig, haStand, pruefeBroker, raeumeHa, speichereHa, starteHomeAssistant, type HaKonfig } from "../homeassistant.js";

export const router = Router();

// Nur bekannte Felder übernehmen. Ein leeres Passwort heißt „unverändert“.
function eingabe(b: any): Partial<HaKonfig> {
  const n: Partial<HaKonfig> = {};
  if (typeof b?.an === "boolean") n.an = b.an;
  for (const f of ["adresse", "benutzer", "praefix"] as const) if (typeof b?.[f] === "string") n[f] = b[f].trim().slice(0, 300);
  if (typeof b?.passwort === "string" && b.passwort) n.passwort = b.passwort;
  if (n.benutzer === "") n.passwort = "";
  if (Array.isArray(b?.ohne)) n.ohne = b.ohne.filter((x: unknown) => typeof x === "string" && x !== "haus");
  return n;
}
router.get("/api/homeassistant", (_req, res) => res.json(haStand()));
router.post("/api/homeassistant", async (req, res) => {
  const r = speichereHa(eingabe(req.body)); if (!r.ok) return void res.status(400).json(r);
  await starteHomeAssistant(); res.json(haStand());
});
router.post("/api/homeassistant/pruefen", async (req, res) => res.json(await pruefeBroker({ ...haKonfig(), ...eingabe(req.body) })));
router.post("/api/homeassistant/entfernen", async (_req, res) => { const r = await raeumeHa(); res.status(r.ok ? 200 : 409).json(r.ok ? haStand() : r); });
