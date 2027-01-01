// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schnittstelle zum Anlagenmodell.

import { Router } from "express";
import * as db from "../db.js";
import { anlageLive } from "../anlage/live.js";
import { anlagenBau, quellenBau } from "../anlage/wpBau.js";
import { ANTEILE, heizlast } from "../anlage/heizlast.js";
import { heizflaechen, type Kurve } from "../anlage/heizflaechen.js";
import { aussenFuerHeizlast } from "../anlage/normaussen.js";
import { messeVorlauf, type VorlaufMessung } from "../vorlaufMessung.js";
import { kalteTage, type KalteTage } from "../raumverlauf.js";
import { externeRaeume, raumGeraete, raumVorschlaege } from "../raeume.js";
import { haBereiche } from "../homeassistant/eingang.js";
import { getHeishaRawValue } from "../fetcher.js";
import { getSources } from "../poller.js";
import { steuerWp } from "../wpGeraet.js";
import { hausWaerme } from "../hauswaerme.js";
import { gemessenerVerlust } from "../hauswerte.js";
import { hausBilanz, type HausBilanz } from "../verlustwert.js";
import { hat, rechteVon } from "../rechte.js";
import { anlageStand, ladeAnlage, speichereAnlage, speichereMitPv } from "../anlage/speicher.js";
import { sonnenFenster, sonnenTag } from "../anlage/sonne.js";
import { getPvStandort } from "../pvanlagen.js";
import { mitThermostaten } from "../thermostatSoll.js";
import { pruefe, type Anlage } from "../anlage/modell.js";

export const router = Router();
router.get("/api/anlage", (_req, res) => res.json({ ok: true, ...anlageStand() }));

// Thermostate und Fühler zum Zuordnen zu Räumen.
router.get("/api/anlage/fuehler", (_req, res) => {
  const m = (l: number[]) => (l.length ? Math.round((l.reduce((a, b) => a + b, 0) / l.length) * 10) / 10 : null);
  res.json({
    ok: true,
    geraete: raumGeraete()
      .filter((g) => g.regelt || g.ist.length || g.ventil.length)
      .map((g) => ({ id: g.id, name: g.name, raum: g.raum, ist: m(g.ist), regelt: g.regelt })),
    raeume: raumVorschlaege(),
    extern: externeRaeume(haBereiche()),
  });
});

// Bauplan als Hintergrund für den Grundriss. Das Bild kommt verkleinert aus dem Browser und bleibt in dieser Datenbank.
const GESCHOSS = /^(keller|eg|og[123]|dach)$/;

const BILDART: Array<[string, (d: Buffer) => boolean]> = [
  ["image/jpeg", (d) => d[0] === 0xff && d[1] === 0xd8],
  ["image/png", (d) => d.subarray(1, 4).toString("latin1") === "PNG"],
  ["image/webp", (d) => d.subarray(8, 12).toString("latin1") === "WEBP"],
];

router.get("/api/anlage/bauplan/:geschoss", (req, res) => {
  const b = GESCHOSS.test(req.params.geschoss) ? db.loadBauplan(req.params.geschoss) : null;
  if (!b) return void res.status(404).json({ ok: false, error: "Für dieses Geschoss gibt es keinen Bauplan." });
  res.setHeader("Content-Type", b.typ);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, max-age=31536000");
  res.end(Buffer.from(b.daten));
});

router.post("/api/anlage/bauplan/:geschoss", (req, res) => {
  const d = Buffer.from(typeof req.body?.daten === "string" ? req.body.daten : "", "base64");
  const typ = BILDART.find(([, passt]) => d.length > 100 && passt(d))?.[0];
  if (!GESCHOSS.test(req.params.geschoss) || !typ) {
    return void res.status(400).json({ ok: false, error: "Das ist kein Bild, das FLUX anzeigen kann." });
  }
  if (d.length > 12_000_000) return void res.status(413).json({ ok: false, error: "Das Bild ist zu groß." });
  db.saveBauplan(req.params.geschoss, typ, d);
  res.json({ ok: true });
});

router.post("/api/anlage/bauplan/:geschoss/entfernen", (req, res) => {
  if (GESCHOSS.test(req.params.geschoss)) db.deleteBauplan(req.params.geschoss);
  res.json({ ok: true });
});

// Wie das Detailbild der Liveansicht für die eingetragene Anlage aussehen wird, für den Einrichtungsassistenten.
router.get("/api/anlage/ansicht", (_req, res) => {
  const { anlage, gespeichert } = anlageStand();
  const b = anlagenBau(anlage);
  const q = quellenBau(getSources());
  // Ein Entwurf aus den Quellen weiß meist nichts über den Speicher. Dann gilt das Übliche.
  res.json({
    ok: true,
    bau:
      b && (gespeichert || b.tank || !q)
        ? b
        : q && { ...q, ...(b ? { extras: b.extras, unpassend: b.unpassend } : {}) },
  });
});

// Heizkurve der Wärmepumpe, wenn sie danach regelt. Der kalte Punkt gehört zum hohen Vorlauf.
function heizkurve(): Kurve | null {
  const wp = steuerWp(getSources());
  const v = (n: string) => (wp ? getHeishaRawValue(wp.id, n) : null);
  const l = ["Outside_Low", "Target_High", "Outside_High", "Target_Low"].map((n) => v(`Z1_Heat_Curve_${n}_Temp`));
  if (l.some((x) => x == null) || v("Heating_Mode") !== 0) return null;
  const [ok, tk, ow, tw] = l as number[];
  const s = v("Z1_Heat_Request_Temp");
  return { kalt: [ok, tk], warm: [ow, tw], versatz: s != null && Math.abs(s) <= 5 ? s : 0 };
}

// Gemessener Vorlauf der Wärmepumpe. Auch hier gilt die Auswertung eine Stunde.
let vorlauf: { id: string; ab: number; m: VorlaufMessung | null } | null = null;

function vorlaufMessung(): VorlaufMessung | null {
  const l = getSources();
  const wp = steuerWp(l) ?? l.find((s) => s.id === db.wpSourceId());
  if (!wp) return null;
  if (vorlauf?.id !== wp.id || Date.now() - vorlauf.ab > 3600_000) {
    vorlauf = { id: wp.id, ab: Date.now(), m: messeVorlauf(wp) };
  }
  return vorlauf.m;
}

// Bilanz der kältesten Tage. Vom Stromverbrauch zählt, was im Haus zu Wärme wird: ohne Wärmepumpe, Heizstab und Auto.
function bilanz(a: Anlage, k: KalteTage): HausBilanz | null {
  const h = heizlast(a, 0);
  if (!h.vollstaendig || !k.tage.length) return null;
  const hw = hausWaerme(180);
  if (hw.mitWarmwasser) return null;
  const waerme = new Map(hw.tage.map((t) => [t.tag, t]));
  const ohne = new Set(
    getSources()
      .filter(
        (s) =>
          hw.ids.includes(s.id) ||
          s.role === "evcc" ||
          (s.role === "consumer" && ["heatpump", "heater", "car"].includes(s.deviceType ?? "")),
      )
      .map((s) => s.id),
  );

  const ort = getPvStandort();
  const { fenster } = sonnenFenster(a);
  const sonneW = (tag: string) =>
    ort && fenster.length
      ? sonnenTag(
          db
            .getWetterStunden(`${tag}T00:00`, `${tag}T23:59`)
            .map((x) => ({ t: new Date(x.ts).getTime(), solar: x.solar })),
          fenster,
          ort.lat,
          ort.lon,
        )
      : null;

  const tage = k.tage.flatMap((tag) => {
    const w = waerme.get(tag);
    if (!w) return [];
    const { von, bis } = db.dayBounds(tag);
    const s = db.getViertelstundenSummen(von, bis)?.verbrauch;
    const ab = Object.entries(db.getConsumerDaySums(von, bis)).reduce(
      (n, [id, kwh]) => n + (ohne.has(id) ? kwh : 0),
      0,
    );
    return [{ aussen: w.aussen, heizKwh: w.kwh, stromKwh: s ? Math.max(0, s - ab) : null, sonneW: sonneW(tag) }];
  });

  return hausBilanz(
    h.wk,
    k.mittel ?? h.raeume.reduce((n, r) => n + r.soll, 0) / h.raeume.length,
    tage,
    typeof a.gebaeude.personen === "number" ? a.gebaeude.personen : null,
  );
}

// Heizlast je Raum, dazu der Verlustwert, den die Heizwärme über die Tage zeigt.
router.get("/api/anlage/heizlast", (_req, res) => {
  const roh = ladeAnlage();
  if (!roh?.teile.some((t) => t.art === "raum")) return void res.json({ ok: true, heizlast: null });
  const { a, quelle } = mitThermostaten(roh);
  const aussen = aussenFuerHeizlast(a);
  const gemessen = gemessenerVerlust();
  const h = heizlast(a, aussen.wert);
  const m = vorlaufMessung();
  res.json({
    ok: true,
    aussen,
    htAusweis: typeof a.gebaeude.ht === "number" && a.gebaeude.ht > 0 ? a.gebaeude.ht : null,
    sollThermostat: a.gebaeude.sollThermostat === true,
    gemessen: gemessen && Math.round(gemessen.wk),
    waerme: ((w) => ({
      quellen: w.quellen,
      ohne: w.ohne,
      mitWarmwasser: w.mitWarmwasser,
      abgelesen: !!w.ablesungen,
      tage: w.tage.filter((t) => t.kwh > 0).length,
    }))(hausWaerme()),
    heizgrenze: gemessen?.grenze ?? null,
    anteile: ANTEILE,
    heizlast: { ...h, raeume: h.raeume.map((r) => ({ ...r, sollAus: quelle.get(r.id) })) },
    flaechen: heizflaechen(
      a,
      h,
      aussen.wert,
      gemessen?.grenze != null ? { wk: gemessen.wk, grenze: gemessen.grenze } : null,
      heizkurve(),
      m,
    ),
    vorlauf: m && {
      vorlauf: m.vorlauf,
      spreizung: m.spreizung,
      abweichung: m.abweichung,
      durchfluss: m.durchfluss,
      tage: m.tage,
    },
  });
});

// Gemessene Raumtemperaturen an den kältesten Tagen. Die Auswertung liest viele Werte, deshalb gilt sie eine Stunde.
let kalt: { schluessel: string; ab: number; k: KalteTage } | null = null;

router.get("/api/anlage/kalte-tage", (_req, res) => {
  const roh = ladeAnlage();
  if (!roh) return void res.json({ ok: true, messung: null });
  const { a } = mitThermostaten(roh);
  const schluessel = JSON.stringify([
    a.gebaeude.soll,
    a.teile
      .filter((t) => t.art === "raum")
      .map((t) => [t.id, t.name, t.status, t.werte.soll, t.werte.nutzung, t.werte.unbeheizt, t.fuehler]),
  ]);

  if (kalt?.schluessel !== schluessel || Date.now() - kalt.ab > 3600_000) {
    kalt = { schluessel, ab: Date.now(), k: kalteTage(a) };
  }
  let b: HausBilanz | null = null;
  try {
    b = bilanz(a, kalt.k);
  } catch {
    /* ohne Bilanz */
  }

  res.json({ ok: true, messung: kalt.k, bilanz: b, fensterOhneRichtung: sonnenFenster(a).ohneRichtung });
});

// Für die Schemata mit Livewerten. Auch wer nur ansehen darf, sieht sie, aber ohne Kennungen der Verbindungen.
router.get("/api/anlage/live", (req, res) => {
  const a = ladeAnlage();
  if (!a?.bestaetigt) return void res.json({ ok: true, anlage: null });
  const l = anlageLive(a);
  // wie bei den übrigen Fahrzeugdaten
  if (!hat(rechteVon(req), "standort")) for (const t of a.teile) if (t.art === "fahrzeug") delete l.teile[t.id];
  res.json({
    ok: true,
    anlage: { ...a, plan: undefined, verworfen: [], teile: a.teile.map(({ quellen: _q, extern: _e, ...t }) => t) },
    ...l,
  });
});

router.post("/api/anlage", (req, res) => {
  const a = req.body?.anlage;
  if (!a || !Array.isArray(a.teile)) {
    return void res.status(400).json({ ok: false, error: "Es fehlt das Anlagenmodell." });
  }
  const n = speichereMitPv(a);
  const fehler = pruefe(n).filter((b) => b.art === "fehler");
  // Bestätigen lässt sich nur eine Anlage ohne Fehler. Gespeichert ist der Stand trotzdem.
  if (n.bestaetigt && fehler.length) {
    speichereAnlage({ ...n, bestaetigt: false });
    return void res.status(400).json({ ok: false, error: fehler[0].text });
  }
  res.json({ ok: true, ...anlageStand() });
});
