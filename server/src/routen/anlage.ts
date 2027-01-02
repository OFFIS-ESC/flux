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
import { messeVorlauf, type VorlaufMessung } from "../waerme/vorlaufMessung.js";
import { kalteTage, type KalteTage } from "../waerme/raumverlauf.js";
import { externeRaeume, raumGeraete, raumVorschlaege } from "../waerme/raeume.js";
import { haBereiche } from "../homeassistant/eingang.js";
import { getHeishaRawValue } from "../quellen/fetcher.js";
import { getSources } from "../poller.js";
import { steuerWp } from "../waerme/wpGeraet.js";
import { hausWaerme } from "../waerme/hauswaerme.js";
import { gemessenerVerlust } from "../waerme/hauswerte.js";
import { hausBilanz, type HausBilanz } from "../waerme/verlustwert.js";
import { hat, rechteVon } from "../nutzer/rechte.js";
import { anlageStand, ladeAnlage, speichereAnlage, speichereMitPv } from "../anlage/speicher.js";
import { sonnenFenster, sonnenTag } from "../anlage/sonne.js";
import { getPvStandort } from "../strom/pvanlagen.js";
import { mitThermostaten } from "../waerme/thermostatSoll.js";
import { pruefe, type Anlage } from "../gemeinsam/anlage/modell.js";

export const router = Router();
router.get("/api/anlage", (_req, res) => res.json({ ok: true, ...anlageStand() }));

// Thermostate und Fühler zum Zuordnen zu Räumen.
router.get("/api/anlage/fuehler", (_req, res) => {
  const mittel = (l: number[]) => (l.length ? Math.round((l.reduce((a, b) => a + b, 0) / l.length) * 10) / 10 : null);
  res.json({
    ok: true,
    geraete: raumGeraete()
      .filter((g) => g.regelt || g.ist.length || g.ventil.length)
      .map((g) => ({ id: g.id, name: g.name, raum: g.raum, ist: mittel(g.ist), regelt: g.regelt })),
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
  const ausAnlage = anlagenBau(anlage);
  const ausQuellen = quellenBau(getSources());
  // Ein Entwurf aus den Quellen weiß meist nichts über den Speicher. Dann gilt das Übliche.
  res.json({
    ok: true,
    bau:
      ausAnlage && (gespeichert || ausAnlage.tank || !ausQuellen)
        ? ausAnlage
        : ausQuellen && {
            ...ausQuellen,
            ...(ausAnlage ? { extras: ausAnlage.extras, unpassend: ausAnlage.unpassend } : {}),
          },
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
function bilanz(anlage: Anlage, kalteTage: KalteTage): HausBilanz | null {
  const last = heizlast(anlage, 0);
  if (!last.vollstaendig || !kalteTage.tage.length) return null;
  const gemesseneWaerme = hausWaerme(180);
  if (gemesseneWaerme.mitWarmwasser) return null;
  const waerme = new Map(gemesseneWaerme.tage.map((t) => [t.tag, t]));
  const ohne = new Set(
    getSources()
      .filter(
        (s) =>
          gemesseneWaerme.ids.includes(s.id) ||
          s.role === "evcc" ||
          (s.role === "consumer" && ["heatpump", "heater", "car"].includes(s.deviceType ?? "")),
      )
      .map((s) => s.id),
  );

  const ort = getPvStandort();
  const { fenster } = sonnenFenster(anlage);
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

  const tage = kalteTage.tage.flatMap((tag) => {
    const heizwaerme = waerme.get(tag);
    if (!heizwaerme) return [];
    const { von, bis } = db.dayBounds(tag);
    const verbrauch = db.getViertelstundenSummen(von, bis)?.verbrauch;
    const abzug = Object.entries(db.getConsumerDaySums(von, bis)).reduce(
      (n, [id, kwh]) => n + (ohne.has(id) ? kwh : 0),
      0,
    );
    return [
      {
        aussen: heizwaerme.aussen,
        heizKwh: heizwaerme.kwh,
        stromKwh: verbrauch ? Math.max(0, verbrauch - abzug) : null,
        sonneW: sonneW(tag),
      },
    ];
  });

  return hausBilanz(
    last.wk,
    kalteTage.mittel ?? last.raeume.reduce((n, r) => n + r.soll, 0) / last.raeume.length,
    tage,
    typeof anlage.gebaeude.personen === "number" ? anlage.gebaeude.personen : null,
  );
}

// Heizlast je Raum, dazu der Verlustwert, den die Heizwärme über die Tage zeigt.
router.get("/api/anlage/heizlast", (_req, res) => {
  const roh = ladeAnlage();
  if (!roh?.teile.some((t) => t.art === "raum")) return void res.json({ ok: true, heizlast: null });
  const { a: anlage, quelle } = mitThermostaten(roh);
  const aussen = aussenFuerHeizlast(anlage);
  const gemessen = gemessenerVerlust();
  const last = heizlast(anlage, aussen.wert);
  const messung = vorlaufMessung();
  res.json({
    ok: true,
    aussen,
    htAusweis: typeof anlage.gebaeude.ht === "number" && anlage.gebaeude.ht > 0 ? anlage.gebaeude.ht : null,
    sollThermostat: anlage.gebaeude.sollThermostat === true,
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
    heizlast: { ...last, raeume: last.raeume.map((r) => ({ ...r, sollAus: quelle.get(r.id) })) },
    flaechen: heizflaechen(
      anlage,
      last,
      aussen.wert,
      gemessen?.grenze != null ? { wk: gemessen.wk, grenze: gemessen.grenze } : null,
      heizkurve(),
      messung,
    ),
    vorlauf: messung && {
      vorlauf: messung.vorlauf,
      spreizung: messung.spreizung,
      abweichung: messung.abweichung,
      durchfluss: messung.durchfluss,
      tage: messung.tage,
    },
  });
});

// Gemessene Raumtemperaturen an den kältesten Tagen. Die Auswertung liest viele Werte, deshalb gilt sie eine Stunde.
let kalt: { schluessel: string; ab: number; k: KalteTage } | null = null;

router.get("/api/anlage/kalte-tage", (_req, res) => {
  const roh = ladeAnlage();
  if (!roh) return void res.json({ ok: true, messung: null });
  const { a: anlage } = mitThermostaten(roh);
  const schluessel = JSON.stringify([
    anlage.gebaeude.soll,
    anlage.teile
      .filter((t) => t.art === "raum")
      .map((t) => [t.id, t.name, t.status, t.werte.soll, t.werte.nutzung, t.werte.unbeheizt, t.fuehler]),
  ]);

  if (kalt?.schluessel !== schluessel || Date.now() - kalt.ab > 3600_000) {
    kalt = { schluessel, ab: Date.now(), k: kalteTage(anlage) };
  }
  let hausBilanz: HausBilanz | null = null;
  try {
    hausBilanz = bilanz(anlage, kalt.k);
  } catch {
    /* ohne Bilanz */
  }

  res.json({ ok: true, messung: kalt.k, bilanz: hausBilanz, fensterOhneRichtung: sonnenFenster(anlage).ohneRichtung });
});

// Für die Schemata mit Livewerten. Auch wer nur ansehen darf, sieht sie, aber ohne Kennungen der Verbindungen.
router.get("/api/anlage/live", (req, res) => {
  const anlage = ladeAnlage();
  if (!anlage?.bestaetigt) return void res.json({ ok: true, anlage: null });
  const live = anlageLive(anlage);
  // wie bei den übrigen Fahrzeugdaten
  if (!hat(rechteVon(req), "standort")) for (const t of anlage.teile) if (t.art === "fahrzeug") delete live.teile[t.id];
  res.json({
    ok: true,
    anlage: {
      ...anlage,
      plan: undefined,
      verworfen: [],
      teile: anlage.teile.map(({ quellen: _q, extern: _e, ...t }) => t),
    },
    ...live,
  });
});

router.post("/api/anlage", (req, res) => {
  const eingabe = req.body?.anlage;
  if (!eingabe || !Array.isArray(eingabe.teile)) {
    return void res.status(400).json({ ok: false, error: "Es fehlt das Anlagenmodell." });
  }
  const anlage = speichereMitPv(eingabe);
  const fehler = pruefe(anlage).filter((b) => b.art === "fehler");
  // Bestätigen lässt sich nur eine Anlage ohne Fehler. Gespeichert ist der Stand trotzdem.
  if (anlage.bestaetigt && fehler.length) {
    speichereAnlage({ ...anlage, bestaetigt: false });
    return void res.status(400).json({ ok: false, error: fehler[0].text });
  }
  res.json({ ok: true, ...anlageStand() });
});
