// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstelle zum Anlagenmodell.

import { Router } from "express";
import * as db from "../db.js";
import { anlageLive } from "../anlage/live.js";
import { anlagenBau } from "../anlage/wpBau.js";
import { ANTEILE, heizlast } from "../anlage/heizlast.js";
import { heizflaechen, type Kurve } from "../anlage/heizflaechen.js";
import { aussenFuerHeizlast } from "../anlage/normaussen.js";
import { messeVorlauf, type VorlaufMessung } from "../vorlaufMessung.js";
import { kalteTage, type KalteTage } from "../raumverlauf.js";
import { raumGeraete, raumVorschlaege } from "../raeume.js";
import { getHeishaRawValue } from "../fetcher.js";
import { getSources } from "../poller.js";
import { steuerWp } from "../wpGeraet.js";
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
// Heizkurve der Wärmepumpe, wenn sie danach regelt. Der kalte Punkt gehört zum hohen Vorlauf.
function heizkurve(): Kurve | null {
  const wp = steuerWp(getSources()), v = (n: string) => (wp ? getHeishaRawValue(wp.id, n) : null), l = ["Outside_Low", "Target_High", "Outside_High", "Target_Low"].map((n) => v(`Z1_Heat_Curve_${n}_Temp`)); if (l.some((x) => x == null) || v("Heating_Mode") !== 0) return null;
  const [ok, tk, ow, tw] = l as number[], s = v("Z1_Heat_Request_Temp"); return { kalt: [ok, tk], warm: [ow, tw], versatz: s != null && Math.abs(s) <= 5 ? s : 0 };
}
// Gemessener Vorlauf der Wärmepumpe. Auch hier gilt die Auswertung eine Stunde.
let vorlauf: { id: string; ab: number; m: VorlaufMessung | null } | null = null;
function vorlaufMessung(): VorlaufMessung | null {
  const l = getSources(), wp = steuerWp(l) ?? l.find((s) => s.id === db.wpSourceId()); if (!wp) return null;
  if (vorlauf?.id !== wp.id || Date.now() - vorlauf.ab > 3600_000) vorlauf = { id: wp.id, ab: Date.now(), m: messeVorlauf(wp) }; return vorlauf.m;
}
// Heizlast je Raum, dazu der Verlustwert, den die Wärmepumpe über die Tage zeigt.
router.get("/api/anlage/heizlast", async (_req, res) => {
  const a = ladeAnlage(); if (!a?.teile.some((t) => t.art === "raum")) return void res.json({ ok: true, heizlast: null });
  const aussen = await aussenFuerHeizlast(a); let gemessen: number | null = null; try { const r = schaetzeWaermeRegression(); if (r && r.a < 0) gemessen = Math.round((-r.a / 24) * 1000); } catch { /* ohne Vergleich */ }
  const h = heizlast(a, aussen.wert), m = vorlaufMessung(); res.json({ ok: true, aussen, gemessen, anteile: ANTEILE, heizlast: h, flaechen: heizflaechen(a, h, aussen.wert, gemessen, heizkurve(), m), vorlauf: m && { vorlauf: m.vorlauf, spreizung: m.spreizung, abweichung: m.abweichung, tage: m.tage } });
});
// Gemessene Raumtemperaturen an den kältesten Tagen. Die Auswertung liest viele Werte, deshalb gilt sie eine Stunde.
let kalt: { schluessel: string; ab: number; k: KalteTage } | null = null;
router.get("/api/anlage/kalte-tage", (_req, res) => {
  const a = ladeAnlage(); if (!a) return void res.json({ ok: true, messung: null });
  const schluessel = JSON.stringify([a.gebaeude.soll, a.teile.filter((t) => t.art === "raum").map((t) => [t.id, t.name, t.status, t.werte.soll, t.werte.nutzung, t.werte.unbeheizt, t.fuehler])]);
  if (kalt?.schluessel !== schluessel || Date.now() - kalt.ab > 3600_000) kalt = { schluessel, ab: Date.now(), k: kalteTage(a) };
  res.json({ ok: true, messung: kalt.k });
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
