// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstelle zum Anlagenmodell.

import { Router } from "express";
import * as db from "../db.js";
import { anlageLive } from "../anlage/live.js";
import { anlagenBau } from "../anlage/wpBau.js";
import { ANTEILE, heizlast } from "../anlage/heizlast.js";
import { heizflaechen, type Kurve } from "../anlage/heizflaechen.js";
import { aussenFuerHeizlast, wetterAussen } from "../anlage/normaussen.js";
import { messeVorlauf, type VorlaufMessung } from "../vorlaufMessung.js";
import { kalteTage, type KalteTage } from "../raumverlauf.js";
import { raumGeraete, raumVorschlaege } from "../raeume.js";
import { getHeishaRawValue } from "../fetcher.js";
import { getSources } from "../poller.js";
import { steuerWp } from "../wpGeraet.js";
import { heizwaermeTage } from "./prognosedaten.js";
import { hausBilanz, verlustwert, type HausBilanz, type Verlustwert } from "../verlustwert.js";
import { hat, rechteVon } from "../rechte.js";
import { anlageStand, ladeAnlage, speichereAnlage, speichereMitPv } from "../anlage/speicher.js";
import { sonnenFenster, sonnenTag } from "../anlage/sonne.js";
import { getPvStandort } from "../pvanlagen.js";
import { mitThermostaten } from "../thermostatSoll.js";
import { pruefe, type Anlage } from "../anlage/modell.js";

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
const verlust = (): Verlustwert | null => { try { return verlustwert(heizwaermeTage()); } catch { return null; } };
// Bilanz der kältesten Tage. Vom Stromverbrauch zählt, was im Haus zu Wärme wird: ohne Wärmepumpe, Heizstab und Auto.
function bilanz(a: Anlage, k: KalteTage): HausBilanz | null {
  const h = heizlast(a, 0); if (!h.vollstaendig || !k.tage.length) return null;
  const waerme = new Map(heizwaermeTage(180).map((t) => [t.tag, t])), ohne = new Set(getSources().filter((s) => s.role === "evcc" || (s.role === "consumer" && ["heatpump", "heater", "car"].includes(s.deviceType ?? ""))).map((s) => s.id));
  const ort = getPvStandort(), { fenster } = sonnenFenster(a), sonneW = (tag: string) => (ort && fenster.length ? sonnenTag(db.getWetterStunden(`${tag}T00:00`, `${tag}T23:59`).map((x) => ({ t: new Date(x.ts).getTime(), solar: x.solar })), fenster, ort.lat, ort.lon) : null);
  const tage = k.tage.flatMap((tag) => { const w = waerme.get(tag); if (!w) return []; const { von, bis } = db.dayBounds(tag), s = db.getViertelstundenSummen(von, bis)?.verbrauch, ab = Object.entries(db.getConsumerDaySums(von, bis)).reduce((n, [id, kwh]) => n + (ohne.has(id) ? kwh : 0), 0); return [{ aussen: w.aussen, heizKwh: w.kwh, stromKwh: s ? Math.max(0, s - ab) : null, sonneW: sonneW(tag) }]; });
  return hausBilanz(h.wk, k.mittel ?? h.raeume.reduce((n, r) => n + r.soll, 0) / h.raeume.length, tage, typeof a.gebaeude.personen === "number" ? a.gebaeude.personen : null);
}
// Heizlast je Raum, dazu der Verlustwert, den die Wärmepumpe über die Tage zeigt.
router.get("/api/anlage/heizlast", async (_req, res) => {
  const roh = ladeAnlage(); if (!roh?.teile.some((t) => t.art === "raum")) return void res.json({ ok: true, heizlast: null });
  const { a, quelle } = mitThermostaten(roh);
  const aussen = await aussenFuerHeizlast(a); const gemessen = verlust();
  const h = heizlast(a, aussen.wert), m = vorlaufMessung(); res.json({ ok: true, aussen, sollThermostat: a.gebaeude.sollThermostat === true, gemessen: gemessen && Math.round(gemessen.wk), heizgrenze: gemessen?.grenze ?? null, anteile: ANTEILE, heizlast: { ...h, raeume: h.raeume.map((r) => ({ ...r, sollAus: quelle.get(r.id) })) }, flaechen: heizflaechen(a, h, aussen.wert, gemessen, heizkurve(), m), vorlauf: m && { vorlauf: m.vorlauf, spreizung: m.spreizung, abweichung: m.abweichung, durchfluss: m.durchfluss, tage: m.tage } });
});
// Außentemperatur für die Heizlast: was eingetragen ist und was die Wetterdaten am Standort ergeben. POST ruft sie neu ab.
router.get("/api/anlage/aussentemperatur", async (_req, res) => { res.json({ ok: true, eingetragen: ladeAnlage()?.gebaeude.normaussen ?? null, ...(await wetterAussen()) }); });
router.post("/api/anlage/aussentemperatur", async (_req, res) => { const w = await wetterAussen(true); if (!w.standort) return void res.status(400).json({ ok: false, error: "Es ist noch kein Standort eingetragen." }); if (w.fehler) return void res.status(502).json({ ok: false, error: `Die Wetterdaten sind nicht erreichbar: ${w.fehler}`, ...w }); res.json({ ok: true, ...w }); });
// Gemessene Raumtemperaturen an den kältesten Tagen. Die Auswertung liest viele Werte, deshalb gilt sie eine Stunde.
let kalt: { schluessel: string; ab: number; k: KalteTage } | null = null;
router.get("/api/anlage/kalte-tage", (_req, res) => {
  const roh = ladeAnlage(); if (!roh) return void res.json({ ok: true, messung: null }); const { a } = mitThermostaten(roh);
  const schluessel = JSON.stringify([a.gebaeude.soll, a.teile.filter((t) => t.art === "raum").map((t) => [t.id, t.name, t.status, t.werte.soll, t.werte.nutzung, t.werte.unbeheizt, t.fuehler])]);
  if (kalt?.schluessel !== schluessel || Date.now() - kalt.ab > 3600_000) kalt = { schluessel, ab: Date.now(), k: kalteTage(a) };
  let b: HausBilanz | null = null; try { b = bilanz(a, kalt.k); } catch { /* ohne Bilanz */ }
  res.json({ ok: true, messung: kalt.k, bilanz: b, fensterOhneRichtung: sonnenFenster(a).ohneRichtung });
});
// Für die Schemata mit Livewerten. Auch wer nur ansehen darf, sieht sie, aber ohne Kennungen der Verbindungen.
router.get("/api/anlage/live", (req, res) => {
  const a = ladeAnlage(); if (!a?.bestaetigt) return void res.json({ ok: true, anlage: null });
  const l = anlageLive(a); if (!hat(rechteVon(req), "standort")) for (const t of a.teile) if (t.art === "fahrzeug") delete l.teile[t.id]; // wie bei den übrigen Fahrzeugdaten
  res.json({ ok: true, anlage: { ...a, plan: undefined, verworfen: [], teile: a.teile.map(({ quellen: _q, ...t }) => t) }, ...l });
});
router.post("/api/anlage", (req, res) => {
  const a = req.body?.anlage; if (!a || !Array.isArray(a.teile)) return void res.status(400).json({ ok: false, error: "Es fehlt das Anlagenmodell." });
  const n = speichereMitPv(a), fehler = pruefe(n).filter((b) => b.art === "fehler");
  // Bestätigen lässt sich nur eine Anlage ohne Fehler. Gespeichert ist der Stand trotzdem.
  if (n.bestaetigt && fehler.length) { speichereAnlage({ ...n, bestaetigt: false }); return void res.status(400).json({ ok: false, error: fehler[0].text }); }
  res.json({ ok: true, ...anlageStand() });
});
