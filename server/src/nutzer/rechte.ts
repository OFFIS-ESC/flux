// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Was darf wer? Drei Stufen, dazu drei Bereiche, die eigens freizugeben sind.
//
//   ansehen    Werte und Auswertungen
//   bedienen   zusätzlich Geräte schalten und Regeln starten
//   verwalten  alles, auch Quellen, Regeln, Zugänge und Updates
//
// Es gilt eine Positivliste: Was hier nicht steht, dürfen nur Verwalter. Eine neue Schnittstelle
// ist damit zunächst gesperrt, bis sie jemand bewusst zuordnet (test/rechte.test.ts).

import type { NextFunction, Request, Response } from "express";
import type { FullState } from "../types.js";

export type Stufe = "ansehen" | "bedienen" | "verwalten";
// Kameras, Türschloss und Alarmanlage, Standort des Autos
export const EXTRAS = ["kameras", "zugang", "standort"] as const;
export type Extra = (typeof EXTRAS)[number];

export interface Rechte {
  stufe: Stufe;
  extras: Extra[];
  name: string;
  nutzer: string | null;
}

export const VOLL: Rechte = { stufe: "verwalten", extras: [...EXTRAS], name: "", nutzer: null };

const vergeben = new WeakMap<object, Rechte>();

// Rechte an die Anfrage heften. Das macht nur die Anmeldung.
export const setzeRechte = (req: object, r: Rechte): void => {
  vergeben.set(req, r);
};

// Ohne Eintrag ist der Zugriffsschutz aus, dann darf jeder alles.
export const rechteVon = (req: object): Rechte => vergeben.get(req) ?? VOLL;
// Darf der Nutzer diesen zusätzlichen Bereich bedienen?
export const hat = (r: Rechte, e: Extra): boolean => r.stufe === "verwalten" || r.extras.includes(e);

const muster = (l: string): RegExp =>
  new RegExp(
    `^/api/(${l
      .trim()
      .split(/\s+/)
      .map((x) => x.replace(/:id/g, "[^/]+").replace(/\*$/, ".*"))
      .join("|")})/?$`,
    "i",
  );

const LESEN = muster(`
  anlage/live anlage/heizlast anlage/kalte-tage state stream version stoerungen switchable source-links
  overviewtiles tileorder tilefolders menu menu/expanded rules rules/running rooms
  bausteine
  hue/devices ccu/devices klima/devices vallox/devices prusa/devices air/devices air/verlauf evcc/devices
  evcc/sessions fuel/devices fuel/history vehicle/devices
  acspeicher/status acspeicher/modbus-list acspeicher/modbus/control-status dcspeicher/status marstek/status
  speicherverluste
  history/all viertelstunden spotpreise spotpreise/dates spotpreise/latest boerse/statistik co2/config co2/tag
  co2/bilanz abrechnung tarifvergleich
  pv/day pv/month pvanlagen/prognose pvanlagen/prognose/historie pvanlagen/prognose/verlauf
  pvanlagen/prognose/skalierung pvanlagen/forecast consumer/:id/day consumer/:id/range consumers/day room/day
  wp/live wp/steuerempfehlung wp/steuerempfehlung/params wp/fahrplanopt wp/optgewichte wp/autofahrplan
  waermepumpe/day waermepumpe/flow waermepumpe/geraete waermepumpe/kpi waermepumpe/kpi/monat
  waermepumpe/kpi/scatter waermepumpe/abkuehlung waermepumpe/autarkie-strahlung waermepumpe/prefs
  heishamon/catalog heishamon/control heishamon/control/log heishamon/profiles heishamon/schedule
  heishamon/wwboost warmwasser/kpi warmwasser/verlauf warmwasser/speicher warmwasser/waermeformel
  wasser/tag wasser/monat wasser/stand wetter wetter/tag rueckblick perioden/stromtarif perioden/modul1
  perioden/modul3 perioden/wasser perioden/gas perioden/fernwaerme waerme/bilanz waerme/live
  waerme/energiekosten brennstoff brennstoff/tag anomalie/status urlaub ladeplaner/config ladeplaner/unterwegs
  sauger sauger/verlauf sauger/:id/karte
`);

// Nur Rechnungen und die Anzeige auf dem eigenen Gerät, ändert nichts an der Anlage.
const HARMLOS = muster("ladeplaner/solve wp/fahrplanopt menu/expanded logs/oberflaeche");

const BEDIENEN = muster(`
  bausteine/schalten
  switch/test hue/switch klima/set vallox/set ccu/switch evcc/mode evcc/limitsoc evcc/mincurrent evcc/maxcurrent
  evcc/phases evcc/alwayscharge
  acspeicher/modbus/force acspeicher/modbus/backup acspeicher/zendure/mode marstek/mode sinks/ctfade
  sinks/ctnoac sinks/ctnoacdischarge
  heishamon/control heishamon/wwboost heishamon/wwboost/stop heishamon/safe heishamon/schedule/active
  rules/:id/trigger stoerungen/erledigt sauger/befehl sauger/reinigen sauger/aktualisieren anomalie/quittieren
  spotpreise/reload
`);

const KAMERAS = muster(
  "securityspy/cameras securityspy/image securityspy/stream securityspy/recordings securityspy/recording",
);

const STANDORT = muster("vehicle/track ladeplaner/orte");
const ZUGANG_LESEN = muster("access/log access/status");
const ZUGANG_BEDIENEN = muster("ccu/alarm ccu/sirene urlaub/schalten");
// Eigenes Konto. Welche Angaben und Sitzungen das sind, prüft auth.ts selbst.
const KONTO = muster("auth/uebersicht auth/passwort auth/abmelden auth/sitzung/:id");
// Die eigenen Kacheln. Fremde und die Vorlage schützt routen/oberflaeche.ts. Schlüssel gehören keiner Person, für sie
// gilt das nicht.
const KACHELN = muster("overviewtiles tilefolders tileorder kacheln/zuruecksetzen");
// Nachrichten im eigenen Profil. Wessen Angaben das sind, prüft routen/regeln.ts.
const PROFIL = muster("profil/nachrichten profil/nachrichten/test");

// Darf ein angemeldeter Nutzer diese Anfrage stellen? Was nicht ausdrücklich erlaubt ist, bleibt Verwaltern
// vorbehalten.
export function darfNutzer(rechte: Rechte, methode: string, pfad: string): boolean {
  if (
    rechte.stufe === "verwalten" ||
    KONTO.test(pfad) ||
    (rechte.nutzer != null && (methode === "GET" || methode === "POST") && PROFIL.test(pfad))
  ) {
    return true;
  }

  if (methode === "GET" || methode === "HEAD") {
    return (
      LESEN.test(pfad) ||
      (KAMERAS.test(pfad) && hat(rechte, "kameras")) ||
      (STANDORT.test(pfad) && hat(rechte, "standort")) ||
      (ZUGANG_LESEN.test(pfad) && hat(rechte, "zugang"))
    );
  }

  if (methode !== "POST") return false;
  if (HARMLOS.test(pfad) || (rechte.nutzer != null && KACHELN.test(pfad))) return true;
  return rechte.stufe === "bedienen" && (BEDIENEN.test(pfad) || (ZUGANG_BEDIENEN.test(pfad) && hat(rechte, "zugang")));
}

// Bedient diese Anfrage ein Gerät, statt etwas einzustellen?
export const istBedienung = (pfad: string): boolean => BEDIENEN.test(pfad) || ZUGANG_BEDIENEN.test(pfad);

// Manche Schnittstellen schalten je nach Inhalt Harmloses oder Heikles. Diese Prüfung läuft
// erst, wenn die Anfrage eingelesen ist.
export const WP_BEDIENEN = new Set([
  "SetHeatpump",
  "SetOperationMode",
  "SetQuietMode",
  "SetPowerfulMode",
  "SetHolidayMode",
  "SetForceDHW",
  "SetDHWTemp",
  "SetZ1HeatRequestTemperature",
  "SetZ1CoolRequestTemperature",
  "SetZ2HeatRequestTemperature",
  "SetZ2CoolRequestTemperature",
]);

export interface Nachschlagen {
  istSchloss: (id: string) => boolean;
  regelGesperrt: (id: string) => boolean;
}

// Zweite Prüfung, wo erst der Inhalt der Anfrage zeigt, was geschaltet werden soll.
export function feinpruefung(nachschlagen: Nachschlagen) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const rechte = rechteVon(req);
    if (rechte.stufe === "verwalten" || req.method !== "POST") return next();
    const pfad = req.path.toLowerCase().replace(/\/$/, "");
    const koerper = req.body ?? {};
    const nein = (t: string) => void res.status(403).json({ ok: false, error: t });
    if (
      pfad === "/api/ccu/switch" &&
      !hat(rechte, "zugang") &&
      (nachschlagen.istSchloss(String(koerper.iseId)) ||
        /lockstate/i.test(String(koerper.iseId)) ||
        /^(un)?locked$|^open$/i.test(String(koerper.wert)))
    ) {
      return nein("Für das Türschloss fehlt dir die Berechtigung.");
    }

    const regel = /^\/api\/rules\/([^/]+)\/trigger$/i.exec(req.path.replace(/\/$/, ""));
    if (regel && !hat(rechte, "zugang") && nachschlagen.regelGesperrt(decodeURIComponent(regel[1]))) {
      return nein("Diese Regel schaltet Türschloss oder Alarmanlage. Dafür fehlt dir die Berechtigung.");
    }
    if (
      pfad === "/api/heishamon/control" &&
      !(Array.isArray(koerper.befehle) && koerper.befehle.every((x: any) => WP_BEDIENEN.has(x?.set)))
    ) {
      return nein("Diese Einstellung der Wärmepumpe dürfen nur Verwalter ändern.");
    }

    next();
  };
}

// Der Gesamtzustand ohne Adressen, Fehlertexte und Werte aus Bereichen, die nicht freigegeben sind.
const VERTRAULICH: Record<string, Extra> = {
  ccuHub: "zugang",
  accessReader: "zugang",
  securitySpy: "kameras",
  pleosVehicle: "standort",
};

// Zustand auf das kürzen, was der Nutzer sehen darf.
export function filtereState(zustand: FullState, rechte: Rechte): FullState {
  if (rechte.stufe === "verwalten") return zustand;
  // Adressen von Verbrauchern sind anklickbare Links, ohne Zugangsdaten und Parameter.
  return {
    ...zustand,
    live: {
      ...zustand.live,
      consumers: zustand.live.consumers.map((c) => ({
        ...c,
        url: (c.url ?? "").replace(/\/\/[^/@]*@/, "//").replace(/[?#].*$/, ""),
      })),
    },
    stoerungen: zustand.stoerungen.map(({ detail: _d, ...x }) => x),
    sources: zustand.sources.map((q) => ({
      ...q,
      url: "",
      lastError: q.lastError ? "nicht erreichbar" : null,
      fehler: undefined,
      values: VERTRAULICH[q.role] && !hat(rechte, VERTRAULICH[q.role]) ? [] : q.values,
    })),
  };
}
