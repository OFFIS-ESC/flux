// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Prüft einmal am Tag, ob auf GitHub eine neuere Version veröffentlicht wurde.
// FLUX zeigt das an. Eingespielt wird erst auf Knopfdruck (siehe einspielen.ts).

import { meldungVon } from "../gemeinsam/fehlermeldung.js";
import { ALS_APP } from "../config.js";
import * as db from "../db.js";
import {
  einspielStand,
  letztes as letztesErgebnis,
  meldeErgebnis,
  raeumeSicherungen,
  spieleEin,
  type Einspielen,
} from "./einspielen.js";
import { signaturNoetig } from "../signatur.js";
import { ueberwacht } from "./stoerungen.js";
import { zustand as urlaubsZustand } from "../regeln/urlaub.js";
import { sendNtfy } from "../nutzer/notify.js";

const REPO = "OFFIS-ESC/flux";
const API = process.env.FLUX_UPDATE_API || `https://api.github.com/repos/${REPO}/releases/latest`;

export interface UpdateStand {
  aktuell: string;
  neueste: string | null;
  verfuegbar: boolean;
  url: string;
  notizen: string;
  datum: string | null;
  geprueft: string | null;
  fehler: string | null;
  an: boolean;
  nachts: boolean;
  nachtsUhr: number;
  art: "homeassistant" | "container" | "direkt";
  paket: boolean;
  ausgeblendet: boolean;
  einspielen: Einspielen;
}

const nummer = (v: string | null) => Number(/^v?(\d+)$/.exec(v ?? "")?.[1] ?? NaN);
// Ist die erste Versionsnummer höher?
export const istNeuer = (neu: string | null, alt: string) => nummer(neu) > nummer(alt);
let paket: { version: string; paket: string; summen: string } | null = null;

let cache: Pick<UpdateStand, "neueste" | "url" | "notizen" | "datum" | "geprueft" | "fehler"> = {
  neueste: null,
  url: `https://github.com/${REPO}/releases`,
  notizen: "",
  datum: null,
  geprueft: null,
  fehler: null,
};

const sucheAktiv = () => db.getSettingRaw("updateSuche") !== "aus";
// Suche nach neuen Versionen ein- oder ausschalten.
export const setzeUpdateSuche = (v: boolean) => db.setSettingRaw("updateSuche", v ? "an" : "aus");

// Zustand für die Karte „Version und Updates“.
export function updateStand(aktuell: string): UpdateStand {
  return {
    aktuell,
    ...cache,
    verfuegbar: istNeuer(cache.neueste, aktuell),
    an: sucheAktiv(),
    nachts: nachts(),
    nachtsUhr: nachtsUhr(),
    art: ALS_APP ? "homeassistant" : process.env.FLUX_CONTAINER ? "container" : "direkt",
    paket: !!paket && paket.version === cache.neueste,
    ausgeblendet: !!cache.neueste && db.getSettingRaw("updateAusgeblendet") === cache.neueste,
    einspielen: einspielStand(),
  };
}

// Hinweis auf diese Version nicht mehr zeigen.
export function blendeAus(): void {
  if (cache.neueste) db.setSettingRaw("updateAusgeblendet", cache.neueste);
}

// Neueste Version laden, Unterschrift prüfen und einspielen.
export async function spieleNeuesteEin(aktuell: string): Promise<void> {
  await sucheUpdate(aktuell);
  if (!istNeuer(cache.neueste, aktuell)) throw new Error(cache.fehler ?? "FLUX ist schon auf dem neuesten Stand.");
  if (!paket) throw new Error("Zu dieser Version gibt es noch kein fertiges Paket. Bitte später erneut versuchen.");
  await spieleEin({ art: "netz", ...paket }, aktuell);
}

// Auf GitHub nach der neuesten Version sehen. Fehler stehen im Ergebnis.
export async function sucheUpdate(aktuell: string): Promise<UpdateStand> {
  const geprueft = new Date().toISOString();
  try {
    const antwort = await fetch(API, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": `FLUX/${aktuell}` },
      signal: AbortSignal.timeout(10000),
    });

    if (antwort.status === 404) {
      cache = { ...cache, neueste: null, geprueft, fehler: null };
    } else if (!antwort.ok) {
      cache = { ...cache, geprueft, fehler: `GitHub antwortet mit Status ${antwort.status}` };
    } else {
      const daten: any = await antwort.json();
      const tag = String(daten.tag_name ?? "");
      const datei = (n: string) =>
        String((daten.assets ?? []).find((a: any) => a?.name === n)?.browser_download_url ?? "");
      const fertigpaket = datei(`flux-${tag}-fertig.zip`);
      const pruefsummen = datei("SHA256SUMS");
      paket = fertigpaket && pruefsummen ? { version: tag, paket: fertigpaket, summen: pruefsummen } : null;
      const url = String(daten.html_url ?? "");
      cache = {
        neueste: String(daten.tag_name ?? "") || null,
        url: url.startsWith("https://github.com/") ? url : cache.url,
        notizen: String(daten.body ?? "").slice(0, 8000),
        datum: daten.published_at ?? null,
        geprueft,
        fehler: null,
      };
    }
  } catch {
    cache = { ...cache, geprueft, fehler: "GitHub ist nicht erreichbar" };
  }

  return updateStand(aktuell);
}

// ---- Nachts von selbst einspielen ------------------------------------------------
// In der gewählten Stunde, höchstens einmal je Nacht. Nur signierte Pakete, keine übersprungene
// Version und keine, die schon einmal gescheitert ist. Im Urlaub nicht, dann ist niemand da.
const nachts = () => db.getSettingRaw("updateNachts") === "an";

const nachtsUhr = () => {
  const n = Number(db.getSettingRaw("updateNachtsUhr") || 3);
  return Number.isInteger(n) && n >= 0 && n < 24 ? n : 3;
};

// Updates nachts selbst einspielen, und zu welcher Stunde?
export function setzeNachts(v: boolean, uhr?: number): void {
  db.setSettingRaw("updateNachts", v ? "an" : "aus");
  if (Number.isInteger(uhr) && uhr! >= 0 && uhr! < 24) db.setSettingRaw("updateNachtsUhr", String(uhr));
}

const gescheitert = () => new Set((db.getSettingRaw("updateGescheitert") ?? "").split(",").filter(Boolean));
let naechsterVersuch = 0;

// Ist es Zeit für ein nächtliches Update? Liefert, was getan oder warum nichts getan wurde.
export async function pruefeNachts(aktuell: string, jetzt = new Date()): Promise<string> {
  const einspielen = einspielStand();
  const ergebnis = letztesErgebnis();
  const fehl = gescheitert();
  if (ergebnis && !ergebnis.ok && !fehl.has(ergebnis.nach)) {
    db.setSettingRaw("updateGescheitert", [...fehl.add(ergebnis.nach)].slice(-20).join(","));
  }
  if (!nachts() || !sucheAktiv() || !einspielen.moeglich || einspielen.lauf) return "aus";
  // Zehn Minuten Abstand zur vollen Stunde, dann sind Viertelstunde und Schaltpunkte vorbei.
  if (
    jetzt.getHours() !== nachtsUhr() ||
    jetzt.getMinutes() < 10 ||
    jetzt.getMinutes() > 50 ||
    jetzt.getTime() < naechsterVersuch
  ) {
    return "wartet";
  }

  naechsterVersuch = jetzt.getTime() + 600_000;
  if (urlaubsZustand() === "laeuft") return "urlaub";
  if (!signaturNoetig()) return "ohne Signaturschlüssel";
  const stand = await sucheUpdate(aktuell);
  if (stand.fehler) return stand.fehler; // zehn Minuten später noch einmal
  naechsterVersuch = jetzt.getTime() + 3600_000;
  if (!stand.verfuegbar || !stand.paket || stand.ausgeblendet || fehl.has(stand.neueste!)) return "nichts zu tun";
  db.addLog(db.LOG_LEVELS.info, "update", `Version ${stand.neueste} wird jetzt automatisch eingespielt`);
  await spieleNeuesteEin(aktuell);
  return "spielt ein";
}

// Regelmäßig nach Updates suchen.
export function starteUpdateSuche(aktuell: string): void {
  const lauf = async () => {
    if (!sucheAktiv()) return;
    const stand = await sucheUpdate(aktuell);
    if (!stand.verfuegbar || db.getSettingRaw("updateGemeldet") === stand.neueste) return;
    db.setSettingRaw("updateGemeldet", stand.neueste!);
    db.addLog(db.LOG_LEVELS.info, "update", `Neue Version ${stand.neueste} verfügbar`);
    const wieWeiter =
      nachts() && einspielStand().moeglich
        ? `FLUX spielt es nachts nach ${nachtsUhr()} Uhr ein.`
        : "Einspielen kannst du es in FLUX auf der Übersicht.";
    void sendNtfy(`FLUX ${stand.neueste} ist da. Installiert ist ${aktuell}. ${wieWeiter}`, {
      title: "FLUX: Neue Version",
      tags: ["package"],
      triggerId: "system:update",
    }).catch(() => {});
  };

  setTimeout(lauf, 60_000).unref();
  setInterval(lauf, 86400_000).unref();
  setInterval(
    ueberwacht(
      "update:nachts",
      "Das nächtliche Update ist gescheitert",
      "FLUX läuft mit der bisherigen Version weiter.",
      () => pruefeNachts(aktuell),
    ),
    60_000,
  ).unref();

  try {
    raeumeSicherungen();
  } catch (e) {
    db.addLog(db.LOG_LEVELS.warn, "update", `Alte Sicherungen nicht entfernt: ${meldungVon(e)}`);
  }

  meldeErgebnis();
  setInterval(meldeErgebnis, 30_000).unref();
}
