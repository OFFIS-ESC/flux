// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstellen zur Anbindung an Home Assistant. Das Passwort wird nie zurückgegeben.

import { Router } from "express";
import { einKonfig, eingangStand, haEntitaeten, pruefeEingang, schlageVor, speichereEingang, starteEingang, type EinKonfig } from "../homeassistant/eingang.js";
import { vorschau } from "../homeassistant/energie.js";
import { entferneHistorie, historieStand, starteHistorie } from "../homeassistant/historie.js";
import { getSources, setSources } from "../poller.js";
import { validateGridCoreValues } from "./gemeinsam.js";
import type { SourceConfig } from "../sources.js";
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
  if (Array.isArray(b?.bedienung)) n.bedienung = [...new Set<string>(b.bedienung.filter((x: unknown) => typeof x === "string"))].slice(0, 500);
  return n;
}
router.get("/api/homeassistant", (_req, res) => res.json(haStand()));
router.post("/api/homeassistant", async (req, res) => {
  const r = speichereHa(eingabe(req.body)); if (!r.ok) return void res.status(400).json(r);
  await starteHomeAssistant(); res.json(haStand());
});
router.post("/api/homeassistant/pruefen", async (req, res) => res.json(await pruefeBroker({ ...haKonfig(), ...eingabe(req.body) })));
router.post("/api/homeassistant/entfernen", async (_req, res) => { const r = await raeumeHa(); res.status(r.ok ? 200 : 409).json(r.ok ? haStand() : r); });

// ---- Geräte aus Home Assistant in FLUX nutzen ----
const einEingabe = (b: any): Partial<EinKonfig> => ({ ...(typeof b?.an === "boolean" ? { an: b.an } : {}), ...(typeof b?.adresse === "string" ? { adresse: b.adresse.trim().slice(0, 300) } : {}), ...(typeof b?.token === "string" && b.token.trim() ? { token: b.token.trim() } : {}) });
router.get("/api/homeassistant/eingang", (_req, res) => res.json({ ok: true, ...eingangStand() }));
router.post("/api/homeassistant/eingang", async (req, res) => { const r = speichereEingang(einEingabe(req.body)); if (!r.ok) return void res.status(400).json(r); await starteEingang(); res.json({ ok: true, ...eingangStand() }); });
router.post("/api/homeassistant/eingang/pruefen", async (req, res) => res.json(await pruefeEingang({ ...einKonfig(), ...einEingabe(req.body) })));
router.get("/api/homeassistant/entitaeten", async (_req, res) => { const e = await haEntitaeten(); res.json({ ok: true, verbunden: eingangStand().verbunden, entitaeten: e, geraete: schlageVor(e) }); });

// ---- Energie-Dashboard und Vergangenheit übernehmen ----
router.get("/api/homeassistant/energie", async (_req, res) => { const v = await vorschau(); res.status(v.ok ? 200 : 502).json({ ...v, posten: v.posten.map(({ quelle: _q, ...p }) => p) }); });
// Angelegt wird, was FLUX selbst aus dem Dashboard liest. Der Aufruf nennt nur, welche Einträge.
router.post("/api/homeassistant/energie/uebernehmen", async (req, res) => {
  const wahl = new Set<string>(Array.isArray(req.body?.schluessel) ? req.body.schluessel.filter((x: unknown) => typeof x === "string") : []), v = await vorschau(), l = v.posten.filter((p) => wahl.has(p.schluessel) && !p.sperre);
  if (!l.length) return void res.status(400).json({ ok: false, error: v.error ?? (v.verbunden ? "Wähle mindestens einen Eintrag aus." : "Home Assistant ist nicht verbunden.") });
  const mitNetz = l.some((p) => p.schluessel === "netz"), neu = l.map((p) => ({ ...p.quelle, id: `quelle_${Math.random().toString(36).slice(2, 10)}` }) as SourceConfig), alle = [...getSources().map((s) => (mitNetz && s.role === "gridEmu" && s.enabled ? { ...s, enabled: false } : s)), ...neu];
  const fehler = validateGridCoreValues(alle); if (fehler) return void res.status(400).json({ ok: false, error: fehler });
  setSources(alle); const h = req.body?.vergangenheit === true ? starteHistorie() : null; res.json({ ok: true, angelegt: neu.map((s) => s.label), ...(h && !h.ok ? { hinweis: h.error } : {}) });
});
router.get("/api/homeassistant/historie", (_req, res) => res.json({ ok: true, ...historieStand() }));
router.post("/api/homeassistant/historie", (_req, res) => { const r = starteHistorie(); res.status(r.ok ? 200 : 409).json(r.ok ? { ok: true, ...historieStand() } : r); });
router.post("/api/homeassistant/historie/entfernen", (_req, res) => { const r = entferneHistorie(); res.status(r.ok ? 200 : 409).json(r.ok ? { ok: true, ...historieStand() } : r); });
