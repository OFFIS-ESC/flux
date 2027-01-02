// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Was tun die Geräte der Anlage gerade? Gelesen wird nur, was über die Verbindungen eines Geräts bekannt ist, und zwar
// nach Rolle, Größe und Bedeutung, nie nach Namen. Was niemand misst, bleibt unbekannt (null) und wird nicht vermutet.

import { brennstoffLive, machtWarmwasser } from "../waerme/brennstoff.js";
import * as db from "../db.js";
import { getEebusState } from "../strom/eebus.js";
import { getEvccState } from "../geraete/evcc.js";
import { getAcState } from "../geraete/mitsubishiac.js";
import { getPleosState } from "../geraete/pleos.js";
import { getLastRead, getSources, isStale, powerOf } from "../poller.js";
import { sourceStatus } from "../poller/messwerte.js";
import { wasserLaeuft } from "../poller/wasser.js";
import { aussenLuft, raumGeraete, raumTemperatur, raumWerte } from "../waerme/raeume.js";
import type { SourceConfig } from "../quellen/sources.js";
import { getValloxState } from "../geraete/vallox.js";
import { waermeerzeuger } from "../waerme/warmwasser.js";
import { istHeishamon } from "../waerme/wpGeraet.js";
import { mitZweck, zahlMit } from "../quellen/zuordnung.js";
import { aktiv, type Anlage, type Teil } from "../gemeinsam/anlage/modell.js";

// an: läuft gerade. w: elektrische Leistung, beim Netz positiv für Bezug, bei der Batterie positiv für Laden.
// ww: macht gerade Warmwasser (true) oder heizt (false). schaetzung: Wert ist berechnet, nicht gemessen.
// kuehlt: gibt Wärme nach draußen ab, statt sie von dort zu holen.
export interface TeilLive {
  an: boolean | null;
  w?: number;
  ww?: boolean | null;
  kuehlt?: true;
  wert?: string;
  schaetzung?: true;
  neben?: string[];
  raum?: { ist: number | null; soll: number | null; ventil: number | null };
}

const zahlText = (v: number, n: number) =>
  v.toLocaleString("de-DE", { minimumFractionDigits: n, maximumFractionDigits: n });

const watt = (w: number) =>
  Math.abs(w) >= 1000 ? `${zahlText(Math.abs(w) / 1000, 1)} kW` : `${zahlText(Math.abs(Math.round(w)), 0)} W`;

const grad = (v: number) => `${zahlText(v, 1)} °C`;
const AB_WATT = 10; // W, darunter gilt ein Gerät als aus

// Aktuelle Werte zu allen Bausteinen des Modells, für das Anlagenschema und die Seite „Gebäude & Anlagen“.
export function anlageLive(anlage: Anlage): {
  teile: Record<string, TeilLive>;
  aussen: number | null;
  raum: number | null;
} {
  const alle = getSources();
  const jetzt = Date.now();
  const brenn = brennstoffLive(powerOf);
  const erz = waermeerzeuger(alle);
  const out: Record<string, TeilLive> = {};
  const antwortet = (q: SourceConfig) => {
    const t = sourceStatus[q.id]?.lastSuccess;
    return t != null && jetzt - t < Math.max(180_000, (q.intervalSec ?? 5) * 4000);
  };
  // Leistung nur, wenn wirklich ein Leistungswert ankommt. powerOf liefert sonst 0, das wäre eine Behauptung.
  const strom = (q: SourceConfig): number | null => {
    const id = q.powerSourceId || q.id;
    const s = q.powerSourceId ? alle.find((x) => x.id === q.powerSourceId) : q;
    if (!s || s.enabled === false) return null;
    const p = getLastRead(id)?.values.power;
    return p == null || !antwortet(s) ? null : p;
  };

  const summe = (l: SourceConfig[]): number | null => {
    const w = l.map(strom).filter((x): x is number => x != null);
    return w.length ? w.reduce((x, y) => x + y, 0) : null;
  };
  const werte = (q: SourceConfig) => (isStale(q.id) || !antwortet(q) ? [] : (getLastRead(q.id)?.display ?? []));
  const gemessen = (w: number | null, x: Partial<TeilLive> = {}): TeilLive =>
    w == null ? { an: null, ...x } : { an: w > AB_WATT, w, wert: w > AB_WATT ? watt(w) : "aus", ...x };

  for (const teil of aktiv(anlage)) {
    const quellen = (teil.quellen ?? []).flatMap((id) => alle.filter((q) => q.id === id && q.enabled !== false));
    const rolle = (...r: string[]) => quellen.filter((q) => r.includes(q.role));
    if (teil.status !== "betrieb" || (!quellen.length && teil.art !== "steuerbox")) continue;
    const live = lies(teil, quellen, rolle);
    out[teil.id] =
      !live.wert &&
      live.an == null &&
      quellen.length &&
      !quellen.some(antwortet) &&
      quellen.some((q) => sourceStatus[q.id]?.lastError || sourceStatus[q.id]?.lastSuccess) &&
      teil.art !== "smgw"
        ? { ...live, wert: "keine Antwort" }
        : live;
  }

  const geraete = anlage.teile.some((t) => t.art === "raum" && t.fuehler?.length) ? raumGeraete() : [];
  for (const teil of aktiv(anlage)) {
    if (teil.art === "raum" && teil.status === "betrieb" && teil.fuehler?.length) {
      const raum = raumWerte(teil.fuehler, geraete);
      out[teil.id] = {
        raum: raum,
        an: raum.ventil == null ? null : raum.ventil > 0,
        ...(raum.ist != null ? { wert: grad(raum.ist) } : {}),
        neben: [
          raum.soll != null ? `Soll ${grad(raum.soll)}` : "",
          raum.ventil != null ? `Ventil ${raum.ventil} %` : "",
        ].filter(Boolean),
      };
    }
  }

  function lies(teil: Teil, quellen: SourceConfig[], rolle: (...r: string[]) => SourceConfig[]): TeilLive {
    switch (teil.art) {
      case "netz": {
        const w = summe(quellen);
        return w == null
          ? { an: null }
          : {
              an: Math.abs(w) > AB_WATT,
              w,
              wert: Math.abs(w) <= AB_WATT ? "ausgeglichen" : `${w > 0 ? "Bezug" : "Einspeisung"} ${watt(w)}`,
            };
      }
      case "pv":
      case "wind": {
        const w = summe(quellen);
        return w == null ? { an: null } : { an: w > 5, w, wert: watt(Math.max(0, w)) };
      }
      case "batterie":
        return batterie(quellen);
      case "speicher": {
        const anzeigen = quellen.flatMap(werte);
        const oben = zahlMit(anzeigen, "oben");
        const unten = zahlMit(anzeigen, "unten");
        return {
          an: null,
          ...(oben != null || unten != null
            ? {
                wert:
                  [oben, unten]
                    .filter((x): x is number => x != null)
                    .map((x) => zahlText(x, 0))
                    .join(" / ") + " °C",
                neben: [oben != null ? `oben ${grad(oben)}` : "", unten != null ? `unten ${grad(unten)}` : ""].filter(
                  Boolean,
                ),
              }
            : {}),
        };
      }
      case "waermepumpe":
      case "wwwp": {
        const anzeigen = quellen.flatMap(werte);
        const leistung = summe(quellen);
        const heiz = zahlMit(anzeigen, "heizleistung");
        const warm = zahlMit(anzeigen, "wwLeistung");
        const frequenz = zahlMit(anzeigen, "kompressor");
        const aktiv = frequenz != null ? frequenz > 0 : leistung == null ? null : leistung > 200;
        const vorlauf = zahlMit(anzeigen, "vorlauf");
        const ruecklauf = zahlMit(anzeigen, "ruecklauf");
        const waermeleistung = Math.max(heiz ?? 0, warm ?? 0);
        return {
          an: aktiv,
          ...(leistung != null ? { w: leistung } : {}),
          ww: teil.art === "wwwp" ? true : wwBetrieb(anzeigen, heiz, warm),
          ...(kuehltGerade(anzeigen, quellen.some(istHeishamon)) ? { kuehlt: true as const } : {}),
          ...(aktiv === false
            ? { wert: "aus" }
            : leistung != null
              ? { wert: watt(leistung) }
              : aktiv
                ? { wert: "läuft" }
                : {}),
          neben: [
            aktiv && waermeleistung > 0 ? `${watt(waermeleistung)} Wärme` : "",
            vorlauf != null ? `Vorlauf ${grad(vorlauf)}` : "",
            ruecklauf != null ? `Rücklauf ${grad(ruecklauf)}` : "",
          ].filter(Boolean),
        };
      }
      case "kessel":
      case "fernwaerme":
      case "ofen":
      case "bhkw":
      case "solarthermie":
      case "heizstab":
      case "anderes": {
        const quelle = rolle("brennstoff")[0];
        const live = quelle && brenn.find((x) => x.id === quelle.id);
        const anzeigen = quellen.flatMap(werte);
        const vorlauf = zahlMit(anzeigen, "vorlauf");
        const ruecklauf = zahlMit(anzeigen, "ruecklauf");
        const neben = [
          vorlauf != null ? `Vorlauf ${grad(vorlauf)}` : "",
          ruecklauf != null ? `Rücklauf ${grad(ruecklauf)}` : "",
        ].filter(Boolean);
        const ww = machtWarmwasser(anzeigen);
        if (live?.kw != null) {
          return {
            an: live.kw > 0,
            ww,
            wert: live.kw > 0 ? `${zahlText(live.kw, 1)} kW` : "aus",
            ...(["laufzeit", "leistung"].includes(String(quelle.bsMessung)) && live.kw > 0
              ? { schaetzung: true as const }
              : {}),
            neben,
          };
        }

        const geraet = quellen.flatMap((q) => erz.filter((x) => x.id === q.id))[0];
        const leistung = summe(quellen.filter((q) => q.role !== "brennstoff"));
        if (leistung == null) return { an: null, ww, neben };
        const aktiv = leistung > (geraet?.abW ?? AB_WATT);
        return {
          an: aktiv,
          w: leistung,
          ww,
          wert: !aktiv ? "aus" : teil.art === "heizstab" || teil.art === "anderes" ? watt(leistung) : "läuft",
          neben,
        };
      }
      case "klima": {
        const zustand = rolle("mitsubishiAc")
          .map((q) => getAcState(q.id))
          .find((x) => x?.ok);
        const leistung = summe(quellen);
        const live = gemessen(leistung, zustand?.roomTemp != null ? { neben: [`Raum ${grad(zustand.roomTemp)}`] } : {});
        return zustand?.power == null
          ? live
          : {
              ...live,
              an: zustand.power,
              ...(/COOL|DRY/i.test(
                zustand.action && !/idle/i.test(zustand.action) ? zustand.action : (zustand.mode ?? ""),
              )
                ? { kuehlt: true as const }
                : {}),
              wert: !zustand.power ? "aus" : leistung != null && leistung > AB_WATT ? watt(leistung) : "an",
            };
      }
      case "lueftung": {
        const zustand = rolle("vallox")
          .map((q) => getValloxState(q.id))
          .find((x) => x?.ok);
        const leistung = summe(quellen);
        if (zustand?.on == null) return gemessen(leistung);
        return {
          an: zustand.on,
          ...(leistung != null ? { w: leistung } : {}),
          wert: zustand.on ? (zustand.speed != null ? `Stufe ${zustand.speed}` : "an") : "aus",
          neben: [
            zustand.tempOutside != null ? `Außenluft ${grad(zustand.tempOutside)}` : "",
            zustand.tempIncoming != null ? `Zuluft ${grad(zustand.tempIncoming)}` : "",
            zustand.tempInside != null ? `Abluft ${grad(zustand.tempInside)}` : "",
          ].filter(Boolean),
        };
      }
      case "fahrzeug": {
        const anzeigen = quellen.flatMap(werte);
        const soc =
          zahlMit(anzeigen, "ladestand") ??
          rolle("pleosVehicle")
            .map((q) => getPleosState(q.id)?.soc)
            .find((x) => x != null) ??
          null;

        const laedt = mitZweck(anzeigen, "laedt")?.value;
        return {
          an: typeof laedt === "boolean" ? laedt : null,
          ...(soc != null ? { wert: `${zahlText(soc, 0)} %` } : {}),
        };
      }
      case "wallbox": {
        const e = rolle("evcc")
          .map((q) => getEvccState(q.id))
          .find((x) => x?.ok);
        const g = gemessen(summe(quellen));
        return e && !g.an ? { ...g, an: false, wert: e.connected ? "verbunden" : "frei" } : g;
      }
      case "steuerbox": {
        const zustand = getEebusState();
        if (!zustand.enabled || !teil.quellen?.includes("eebus")) return { an: null };
        const grenzen = [
          zustand.lpc.aktiv ? `Bezug höchstens ${watt(zustand.lpc.wert)}` : "",
          zustand.lpp.aktiv ? `Einspeisung höchstens ${watt(zustand.lpp.wert)}` : "",
        ].filter(Boolean);
        return {
          an: grenzen.length > 0,
          wert: grenzen[0] ?? (zustand.verbunden ? "keine Begrenzung" : "nicht verbunden"),
          neben: grenzen.slice(1),
        };
      }
      case "wasser": {
        const q = quellen.find((x) => x.role === "water");
        if (!q || !antwortet(q)) return { an: null };
        const d = new Date();
        const p = (n: number) => String(n).padStart(2, "0");
        const tag = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
        const liter = db.getWasserTagesverbrauch(`${tag}T00:00`, `${tag}T23:59`)[0]?.liter ?? 0;
        return { an: wasserLaeuft(), wert: `heute ${zahlText(liter, 0)} l` };
      }
      case "aussen":
      case "lager":
      case "smgw":
        return { an: null };
      default:
        return gemessen(summe(quellen));
    }
  }

  // Vorzeichen wie in der Übersicht: positiv lädt, negativ entlädt.
  function batterie(quellen: SourceConfig[]): TeilLive {
    const entladen = (q: SourceConfig | undefined): number | null => {
      const p = q && strom(q);
      if (p == null) return null;
      if ((q!.fields ?? []).some((f) => f.metric === "energyReturnTotal")) return Math.max(0, -p);
      return Math.max(0, p);
    };

    const finde = (id?: string) => alle.find((q) => q.id === id && q.enabled !== false);
    const teile: number[] = [];
    const quelle = quellen.find((q) => q.role === "dcBattery");
    const dazu = (v: number | null | undefined, s = 1) => {
      if (v != null) teile.push(s * v);
    };

    if (quelle) {
      const p = finde(quelle.dcLinkedPv);
      const c = finde(quelle.dcLinkedCharger);
      dazu(p && strom(p));
      dazu(c && strom(c));
      dazu(entladen(finde(quelle.dcLinkedBatteryOut)), -1);
    } else {
      for (const q of quellen) {
        if (q.role === "acBattery") {
          dazu(strom(q));
        } else if (q.role === "batteryIn") {
          dazu(strom(q));
        } else if (q.role === "batteryOut") {
          dazu(entladen(q), -1);
        }
      }
    }

    const soc = [...quellen, ...(quelle ? [finde(quelle.dcLinkedBatteryOut), finde(quelle.dcLinkedPv)] : [])]
      .map(
        (q) =>
          q &&
          getLastRead(q.powerSourceId && getLastRead(q.id)?.values.soc == null ? q.powerSourceId : q.id)?.values.soc,
      )
      .find((x) => x != null);

    const summenwert = teile.length ? teile.reduce((x, y) => x + y, 0) : null;
    const voll = soc != null ? `${zahlText(soc, 0)} %` : "";
    return {
      an: summenwert == null ? null : Math.abs(summenwert) > AB_WATT,
      ...(summenwert != null ? { w: summenwert } : {}),
      ...(summenwert == null && !voll
        ? {}
        : {
            wert:
              [
                voll,
                summenwert == null || Math.abs(summenwert) <= AB_WATT
                  ? ""
                  : `${summenwert > 0 ? "lädt" : "entlädt"} ${watt(summenwert)}`,
              ]
                .filter(Boolean)
                .join(", ") || "ruht",
          }),
    };
  }

  return { teile: out, aussen: aussenLuft().temp, raum: raumTemperatur().mittel };
}

// HeishaMon meldet die Betriebsart als Zahl (1, 5, 7 und 8 heißen Kühlen), andere Geräte als Text.
function kuehltGerade(w: NonNullable<ReturnType<typeof getLastRead>>["display"], heisha: boolean): boolean {
  const m = mitZweck(w, "betriebsmodus")?.value;
  if (m == null) return false;
  if (heisha) return [1, 5, 7, 8].includes(Number(m)) && wwBetrieb(w, null, null) !== true;
  return /cool|k(ü|ue)hl/i.test(String(m));
}

// Meldet das Gerät selbst, ob es Warmwasser macht? Erst der eigene Wert dafür, dann Ventil, abgegebene Leistung und
// Betriebsart.
export function wwBetrieb(
  anzeigen: NonNullable<ReturnType<typeof getLastRead>>["display"],
  heiz: number | null,
  warm: number | null,
): boolean | null {
  const betrieb = mitZweck(anzeigen, "wwBetrieb")?.value;
  if (typeof betrieb === "boolean") return betrieb;
  const ventil = mitZweck(anzeigen, "dreiwege")?.value;
  if (ventil === 1 || ventil === "1" || ventil === true) return true;
  if (ventil === 0 || ventil === "0" || ventil === false) return false;
  if ((warm ?? 0) > 0) return true;
  if ((heiz ?? 0) > 0) return false;
  const modus = String(mitZweck(anzeigen, "betriebsmodus")?.value ?? "");
  return /dhw|wasser|hot.?water/i.test(modus) ? true : /heat|heiz|cool|k(ü|ue)hl/i.test(modus) ? false : null;
}
