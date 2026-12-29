// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstellen zur Anbindung an Home Assistant. Das Passwort wird nie zurückgegeben.

import { fluxRaum } from "../anlage/modell.js";
import { ladeAnlage } from "../anlage/stand.js";
import { Router } from "express";
import { einKonfig, eingangStand, haEntitaeten, pruefeEingang, schlageVor, speichereEingang, starteEingang, type EinKonfig } from "../homeassistant/eingang.js";
import { ortVorschlag } from "../zuordnung.js";
import { aendere, vorschau } from "../homeassistant/energie.js";
import { entferneHistorie, historieStand, starteHistorie } from "../homeassistant/historie.js";
import { kandidaten, leseHaus } from "../homeassistant/hausgeraete.js";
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
router.get("/api/homeassistant/entitaeten", async (_req, res) => { const e = await haEntitaeten(), a = ladeAnlage(); res.json({ ok: true, verbunden: eingangStand().verbunden, entitaeten: e, geraete: schlageVor(e).map((x) => (x.quelle.room ? { ...x, quelle: { ...x.quelle, room: fluxRaum(a, "ha", x.quelle.room) } } : x)) }); });

// ---- Energie-Dashboard und Vergangenheit übernehmen ----
router.get("/api/homeassistant/energie", async (_req, res) => { const v = await vorschau(); res.status(v.ok ? 200 : 502).json({ ...v, posten: v.posten.map(({ quelle: _q, ...p }) => p) }); });
// Angelegt wird, was FLUX selbst aus dem Dashboard liest. Der Aufruf nennt, welche Einträge, und was der Nutzer an der Zuordnung geändert hat.
router.post("/api/homeassistant/energie/uebernehmen", async (req, res) => {
  const wahl = new Set<string>(Array.isArray(req.body?.schluessel) ? req.body.schluessel.filter((x: unknown) => typeof x === "string") : []), v = await vorschau(), l = v.posten.filter((p) => wahl.has(p.schluessel) && !p.sperre);
  if (!l.length) return void res.status(400).json({ ok: false, error: v.error ?? (v.verbunden ? "Wähle mindestens einen Eintrag aus." : "Home Assistant ist nicht verbunden.") });
  const alleE = await haEntitaeten(), fertig = l.map((p) => ({ p, r: aendere(p.quelle?.fields ?? [], req.body?.aenderungen?.[p.schluessel], alleE) })), schlecht = fertig.find((x) => x.r.error || !x.r.fields.length);
  if (schlecht) return void res.status(400).json({ ok: false, error: `${schlecht.p.name}: ${schlecht.r.error ?? "Es ist kein Wert mehr zugeordnet."}` });
  const mitNetz = l.some((p) => p.schluessel === "netz"), neu = fertig.map(({ p, r }) => ({ ...p.quelle, fields: r.fields, id: `quelle_${Math.random().toString(36).slice(2, 10)}` }) as SourceConfig), alle = [...getSources().map((s) => (mitNetz && s.role === "gridEmu" && s.enabled ? { ...s, enabled: false } : s)), ...neu];
  const fehler = validateGridCoreValues(alle); if (fehler) return void res.status(400).json({ ok: false, error: fehler });
  setSources(alle); const h = req.body?.vergangenheit === true ? starteHistorie() : null; res.json({ ok: true, angelegt: neu.map((s) => s.label), ...(h && !h.ok ? { hinweis: h.error } : {}) });
});
router.get("/api/homeassistant/historie", (_req, res) => res.json({ ok: true, ...historieStand() }));
router.post("/api/homeassistant/historie", (_req, res) => { const r = starteHistorie(); res.status(r.ok ? 200 : 409).json(r.ok ? { ok: true, ...historieStand() } : r); });
router.post("/api/homeassistant/historie/entfernen", (_req, res) => { const r = entferneHistorie(); res.status(r.ok ? 200 : 409).json(r.ok ? { ok: true, ...historieStand() } : r); });

// ---- Licht, Rollläden, Kontakte und Raumklima ----
const hausQuelle = () => getSources().find((s) => s.role === "ccuHub" && s.hubTyp === "homeassistant");
const hausListe = async () => { const l = getSources().filter((s) => s.enabled); return kandidaten(await haEntitaeten(), { homematic: l.some((s) => s.role === "ccuHub" && s.hubTyp !== "homeassistant"), hue: l.some((s) => s.role === "hueBridge") }); };
// Zählt ein Fühler als Raum oder außen? Die Angabe gilt für alle Werte derselben Entität.
const MIT_ORT = new Set(["heizung", "temperatur", "feuchte"]), ortVon = (q: SourceConfig | undefined, id: string) => Object.entries(q?.sensorOrt ?? {}).find(([k]) => k.split(":")[1] === id)?.[1] ?? null;
const hausStand = async () => { const q = hausQuelle(), an = new Set(q?.haGeraete ?? []); return { ok: true, verbunden: eingangStand().verbunden, eingerichtet: !!q, geraete: (await hausListe()).map(({ vorschlag, ...k }) => ({ ...k, gewaehlt: q ? an.has(k.id) : vorschlag, ...(MIT_ORT.has(k.art) ? { ort: ortVon(q, k.id), ortVorschlag: ortVorschlag({ name: `${k.name} ${k.geraet ?? ""}`, room: k.raum ?? "" }) } : {}) })) }; };
router.get("/api/homeassistant/haus", async (_req, res) => res.json(await hausStand()));
router.post("/api/homeassistant/haus", async (req, res) => {
  if (!eingangStand().verbunden) return void res.status(409).json({ ok: false, error: "Home Assistant ist nicht verbunden." });
  const wahl = new Set<unknown>(Array.isArray(req.body?.geraete) ? req.body.geraete : []), da = await hausListe(), q = hausQuelle(), bekannt = new Set(da.map((k) => k.id));
  // Was gerade fehlt, weil die Integration dort stillsteht, bleibt ausgewählt.
  const haGeraete = [...da.filter((k) => wahl.has(k.id)).map((k) => k.id), ...(q?.haGeraete ?? []).filter((id) => !bekannt.has(id))];
  if (!haGeraete.length && !q) return void res.status(400).json({ ok: false, error: "Wähle mindestens ein Gerät aus." });
  const orte = req.body?.orte && typeof req.body.orte === "object" ? req.body.orte as Record<string, unknown> : {}, alle = await haEntitaeten();
  const mitOrt = (s: SourceConfig): SourceConfig => ({ ...s, sensorOrt: { ...Object.fromEntries(Object.entries(s.sensorOrt ?? {}).filter(([k]) => !((k.split(":")[1] ?? "") in orte))), ...Object.fromEntries(leseHaus(s, alle).hub.subDevices.flatMap((d) => { const o = orte[d.channelId]; return (d.kind === "temperature" || d.kind === "humidity") && (o === "innen" || o === "aussen") ? [[d.id, o]] : []; })) } });
  if (q) setSources(getSources().map((s) => (s.id === q.id ? mitOrt({ ...s, haGeraete, enabled: true }) : s)));
  else {
    const neu = mitOrt({ id: `quelle_${Math.random().toString(36).slice(2, 10)}`, label: "Haus (Home Assistant)", role: "ccuHub", hubTyp: "homeassistant", haGeraete, url: "", enabled: true, intervalSec: 5, timeoutMs: 3000, fields: [] } as SourceConfig);
    // Raumtemperaturen gleich aufzeichnen, daraus ermittelt FLUX, wie schnell das Haus auskühlt.
    neu.persistLabels = leseHaus(neu, alle).hub.subDevices.filter((d) => d.kind === "temperature").map((d) => d.id); setSources([...getSources(), neu]);
  }
  res.json(await hausStand());
});
