// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Was tun die Geräte der Anlage gerade? Gelesen wird nur, was über die Verbindungen eines Geräts bekannt ist, und zwar
// nach Rolle, Größe und Bedeutung, nie nach Namen. Was niemand misst, bleibt unbekannt (null) und wird nicht vermutet.

import { brennstoffLive, machtWarmwasser } from "../brennstoff.js";
import * as db from "../db.js";
import { getEebusState } from "../eebus.js";
import { getEvccState } from "../evcc.js";
import { getAcState } from "../mitsubishiac.js";
import { getPleosState } from "../pleos.js";
import { getLastRead, getSources, isStale, powerOf } from "../poller.js";
import { sourceStatus } from "../poller/messwerte.js";
import { wasserLaeuft } from "../poller/wasser.js";
import { aussenLuft, raumGeraete, raumTemperatur, raumWerte } from "../raeume.js";
import type { SourceConfig } from "../sources.js";
import { getValloxState } from "../vallox.js";
import { waermeerzeuger } from "../warmwasser.js";
import { istHeishamon } from "../wpGeraet.js";
import { mitZweck, zahlMit } from "../zuordnung.js";
import { aktiv, type Anlage, type Teil } from "./modell.js";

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

const nf = (v: number, n: number) => v.toLocaleString("de-DE", { minimumFractionDigits: n, maximumFractionDigits: n });

const watt = (w: number) =>
  Math.abs(w) >= 1000 ? `${nf(Math.abs(w) / 1000, 1)} kW` : `${nf(Math.abs(Math.round(w)), 0)} W`;

const grad = (v: number) => `${nf(v, 1)} °C`;
const AB = 10; // W, darunter gilt ein Gerät als aus

// Aktuelle Werte zu allen Bausteinen des Modells, für das Anlagenschema und die Seite „Gebäude & Anlagen“.
export function anlageLive(a: Anlage): { teile: Record<string, TeilLive>; aussen: number | null; raum: number | null } {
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
    w == null ? { an: null, ...x } : { an: w > AB, w, wert: w > AB ? watt(w) : "aus", ...x };

  for (const t of aktiv(a)) {
    const l = (t.quellen ?? []).flatMap((id) => alle.filter((q) => q.id === id && q.enabled !== false));
    const rolle = (...r: string[]) => l.filter((q) => r.includes(q.role));
    if (t.status !== "betrieb" || (!l.length && t.art !== "steuerbox")) continue;
    const r = lies(t, l, rolle);
    out[t.id] =
      !r.wert &&
      r.an == null &&
      l.length &&
      !l.some(antwortet) &&
      l.some((q) => sourceStatus[q.id]?.lastError || sourceStatus[q.id]?.lastSuccess) &&
      t.art !== "smgw"
        ? { ...r, wert: "keine Antwort" }
        : r;
  }

  const geraete = a.teile.some((t) => t.art === "raum" && t.fuehler?.length) ? raumGeraete() : [];
  for (const t of aktiv(a)) {
    if (t.art === "raum" && t.status === "betrieb" && t.fuehler?.length) {
      const r = raumWerte(t.fuehler, geraete);
      out[t.id] = {
        raum: r,
        an: r.ventil == null ? null : r.ventil > 0,
        ...(r.ist != null ? { wert: grad(r.ist) } : {}),
        neben: [r.soll != null ? `Soll ${grad(r.soll)}` : "", r.ventil != null ? `Ventil ${r.ventil} %` : ""].filter(
          Boolean,
        ),
      };
    }
  }

  function lies(t: Teil, l: SourceConfig[], rolle: (...r: string[]) => SourceConfig[]): TeilLive {
    switch (t.art) {
      case "netz": {
        const w = summe(l);
        return w == null
          ? { an: null }
          : {
              an: Math.abs(w) > AB,
              w,
              wert: Math.abs(w) <= AB ? "ausgeglichen" : `${w > 0 ? "Bezug" : "Einspeisung"} ${watt(w)}`,
            };
      }
      case "pv":
      case "wind": {
        const w = summe(l);
        return w == null ? { an: null } : { an: w > 5, w, wert: watt(Math.max(0, w)) };
      }
      case "batterie":
        return batterie(l);
      case "speicher": {
        const w = l.flatMap(werte);
        const o = zahlMit(w, "oben");
        const u = zahlMit(w, "unten");
        return {
          an: null,
          ...(o != null || u != null
            ? {
                wert:
                  [o, u]
                    .filter((x): x is number => x != null)
                    .map((x) => nf(x, 0))
                    .join(" / ") + " °C",
                neben: [o != null ? `oben ${grad(o)}` : "", u != null ? `unten ${grad(u)}` : ""].filter(Boolean),
              }
            : {}),
        };
      }
      case "waermepumpe":
      case "wwwp": {
        const w = l.flatMap(werte);
        const p = summe(l);
        const heiz = zahlMit(w, "heizleistung");
        const warm = zahlMit(w, "wwLeistung");
        const hz = zahlMit(w, "kompressor");
        const an = hz != null ? hz > 0 : p == null ? null : p > 200;
        const v = zahlMit(w, "vorlauf");
        const r = zahlMit(w, "ruecklauf");
        const th = Math.max(heiz ?? 0, warm ?? 0);
        return {
          an,
          ...(p != null ? { w: p } : {}),
          ww: t.art === "wwwp" ? true : wwBetrieb(w, heiz, warm),
          ...(kuehltGerade(w, l.some(istHeishamon)) ? { kuehlt: true as const } : {}),
          ...(an === false ? { wert: "aus" } : p != null ? { wert: watt(p) } : an ? { wert: "läuft" } : {}),
          neben: [
            an && th > 0 ? `${watt(th)} Wärme` : "",
            v != null ? `Vorlauf ${grad(v)}` : "",
            r != null ? `Rücklauf ${grad(r)}` : "",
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
        const b = rolle("brennstoff")[0];
        const z = b && brenn.find((x) => x.id === b.id);
        const w = l.flatMap(werte);
        const v = zahlMit(w, "vorlauf");
        const r = zahlMit(w, "ruecklauf");
        const neben = [v != null ? `Vorlauf ${grad(v)}` : "", r != null ? `Rücklauf ${grad(r)}` : ""].filter(Boolean);
        const ww = machtWarmwasser(w);
        if (z?.kw != null) {
          return {
            an: z.kw > 0,
            ww,
            wert: z.kw > 0 ? `${nf(z.kw, 1)} kW` : "aus",
            ...(["laufzeit", "leistung"].includes(String(b.bsMessung)) && z.kw > 0
              ? { schaetzung: true as const }
              : {}),
            neben,
          };
        }

        const e = l.flatMap((q) => erz.filter((x) => x.id === q.id))[0];
        const p = summe(l.filter((q) => q.role !== "brennstoff"));
        if (p == null) return { an: null, ww, neben };
        const an = p > (e?.abW ?? AB);
        return {
          an,
          w: p,
          ww,
          wert: !an ? "aus" : t.art === "heizstab" || t.art === "anderes" ? watt(p) : "läuft",
          neben,
        };
      }
      case "klima": {
        const s = rolle("mitsubishiAc")
          .map((q) => getAcState(q.id))
          .find((x) => x?.ok);
        const p = summe(l);
        const g = gemessen(p, s?.roomTemp != null ? { neben: [`Raum ${grad(s.roomTemp)}`] } : {});
        return s?.power == null
          ? g
          : {
              ...g,
              an: s.power,
              ...(/COOL|DRY/i.test(s.action && !/idle/i.test(s.action) ? s.action : (s.mode ?? ""))
                ? { kuehlt: true as const }
                : {}),
              wert: !s.power ? "aus" : p != null && p > AB ? watt(p) : "an",
            };
      }
      case "lueftung": {
        const s = rolle("vallox")
          .map((q) => getValloxState(q.id))
          .find((x) => x?.ok);
        const p = summe(l);
        if (s?.on == null) return gemessen(p);
        return {
          an: s.on,
          ...(p != null ? { w: p } : {}),
          wert: s.on ? (s.speed != null ? `Stufe ${s.speed}` : "an") : "aus",
          neben: [
            s.tempOutside != null ? `Außenluft ${grad(s.tempOutside)}` : "",
            s.tempIncoming != null ? `Zuluft ${grad(s.tempIncoming)}` : "",
            s.tempInside != null ? `Abluft ${grad(s.tempInside)}` : "",
          ].filter(Boolean),
        };
      }
      case "fahrzeug": {
        const w = l.flatMap(werte);
        const soc =
          zahlMit(w, "ladestand") ??
          rolle("pleosVehicle")
            .map((q) => getPleosState(q.id)?.soc)
            .find((x) => x != null) ??
          null;

        const laedt = mitZweck(w, "laedt")?.value;
        return { an: typeof laedt === "boolean" ? laedt : null, ...(soc != null ? { wert: `${nf(soc, 0)} %` } : {}) };
      }
      case "wallbox": {
        const e = rolle("evcc")
          .map((q) => getEvccState(q.id))
          .find((x) => x?.ok);
        const g = gemessen(summe(l));
        return e && !g.an ? { ...g, an: false, wert: e.connected ? "verbunden" : "frei" } : g;
      }
      case "steuerbox": {
        const e = getEebusState();
        if (!e.enabled || !t.quellen?.includes("eebus")) return { an: null };
        const g = [
          e.lpc.aktiv ? `Bezug höchstens ${watt(e.lpc.wert)}` : "",
          e.lpp.aktiv ? `Einspeisung höchstens ${watt(e.lpp.wert)}` : "",
        ].filter(Boolean);
        return {
          an: g.length > 0,
          wert: g[0] ?? (e.verbunden ? "keine Begrenzung" : "nicht verbunden"),
          neben: g.slice(1),
        };
      }
      case "wasser": {
        const q = l.find((x) => x.role === "water");
        if (!q || !antwortet(q)) return { an: null };
        const d = new Date();
        const p = (n: number) => String(n).padStart(2, "0");
        const tag = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
        const liter = db.getWasserTagesverbrauch(`${tag}T00:00`, `${tag}T23:59`)[0]?.liter ?? 0;
        return { an: wasserLaeuft(), wert: `heute ${nf(liter, 0)} l` };
      }
      case "aussen":
      case "lager":
      case "smgw":
        return { an: null };
      default:
        return gemessen(summe(l));
    }
  }

  // Vorzeichen wie in der Übersicht: positiv lädt, negativ entlädt.
  function batterie(l: SourceConfig[]): TeilLive {
    const entladen = (q: SourceConfig | undefined): number | null => {
      const p = q && strom(q);
      return p == null
        ? null
        : (q!.fields ?? []).some((f) => f.metric === "energyReturnTotal")
          ? Math.max(0, -p)
          : Math.max(0, p);
    };

    const finde = (id?: string) => alle.find((q) => q.id === id && q.enabled !== false);
    const teile: number[] = [];
    const dc = l.find((q) => q.role === "dcBattery");
    const dazu = (v: number | null | undefined, s = 1) => {
      if (v != null) teile.push(s * v);
    };

    if (dc) {
      const p = finde(dc.dcLinkedPv);
      const c = finde(dc.dcLinkedCharger);
      dazu(p && strom(p));
      dazu(c && strom(c));
      dazu(entladen(finde(dc.dcLinkedBatteryOut)), -1);
    } else {
      for (const q of l) {
        if (q.role === "acBattery") {
          dazu(strom(q));
        } else if (q.role === "batteryIn") {
          dazu(strom(q));
        } else if (q.role === "batteryOut") {
          dazu(entladen(q), -1);
        }
      }
    }

    const soc = [...l, ...(dc ? [finde(dc.dcLinkedBatteryOut), finde(dc.dcLinkedPv)] : [])]
      .map(
        (q) =>
          q &&
          getLastRead(q.powerSourceId && getLastRead(q.id)?.values.soc == null ? q.powerSourceId : q.id)?.values.soc,
      )
      .find((x) => x != null);

    const w = teile.length ? teile.reduce((x, y) => x + y, 0) : null;
    const voll = soc != null ? `${nf(soc, 0)} %` : "";
    return {
      an: w == null ? null : Math.abs(w) > AB,
      ...(w != null ? { w } : {}),
      ...(w == null && !voll
        ? {}
        : {
            wert:
              [voll, w == null || Math.abs(w) <= AB ? "" : `${w > 0 ? "lädt" : "entlädt"} ${watt(w)}`]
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
  return m == null
    ? false
    : heisha
      ? [1, 5, 7, 8].includes(Number(m)) && wwBetrieb(w, null, null) !== true
      : /cool|k(ü|ue)hl/i.test(String(m));
}

// Meldet das Gerät selbst, ob es Warmwasser macht? Erst der eigene Wert dafür, dann Ventil, abgegebene Leistung und
// Betriebsart.
export function wwBetrieb(
  w: NonNullable<ReturnType<typeof getLastRead>>["display"],
  heiz: number | null,
  warm: number | null,
): boolean | null {
  const b = mitZweck(w, "wwBetrieb")?.value;
  if (typeof b === "boolean") return b;
  const v = mitZweck(w, "dreiwege")?.value;
  if (v === 1 || v === "1" || v === true) return true;
  if (v === 0 || v === "0" || v === false) return false;
  if ((warm ?? 0) > 0) return true;
  if ((heiz ?? 0) > 0) return false;
  const m = String(mitZweck(w, "betriebsmodus")?.value ?? "");
  return /dhw|wasser|hot.?water/i.test(m) ? true : /heat|heiz|cool|k(ü|ue)hl/i.test(m) ? false : null;
}
