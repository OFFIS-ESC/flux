// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.
//
// Optimierungskern des Ladeplaners (MILP). Dieser Kern ist bewusst
// framework-unabhaengig und erwartet lediglich ein Objekt `LP` mit einer
// synchronen Methode `Solve(model)`, die ein Modell im javascript-lp-solver-
// Format entgegennimmt und `{ feasible, result, [variablenname]: wert }`
// zurueckgibt. In FLUX wird dafuer der vorhandene HiGHS-Solver verwendet
// (siehe ladeplaner.ts). Die Logik ist absichtlich unveraendert gehalten,
// damit das Ergebnis exakt dem urspruenglichen Planer entspricht. Aufgeteilt ist sie in die Abschnitte des Modells.

import type {
  BonusNutzung,
  ErsterVorgang,
  GuthabenNutzung,
  Ladestopp,
  Planergebnis,
  Plantag,
  RabattNutzung,
  Sitzung,
} from "../gemeinsam/ladeplaner/plan.js";
import {
  demandKwh,
  inZeitraum,
  priceOn,
  zeitpunkt,
  type Abo,
  type Aktion,
  type Anbieter,
  type Guthaben,
  type Ladebedarf,
  type Szenario,
  type Zahl,
} from "../gemeinsam/ladeplaner/szenario.js";

// ---- Optimierungskern (framework-unabhaengig, mit node testbar) ----

type Grenze = { max?: number; min?: number; equal?: number };

// Modell im Format des javascript-lp-solver.
export interface Optimierungsmodell {
  optimize: string;
  opType: string;
  constraints: Record<string, Grenze>;
  variables: Record<string, Record<string, number>>; // je Variable: Kosten (obj) und Anteil an den Bedingungen
  ints: Record<string, number>; // Variablen, die ganzzahlig sein müssen
}

// Lösung: `feasible`, Zielwert `result` und je Variable ihr Wert.
export type Loesung = { feasible: boolean; result?: number } & Record<string, number | boolean | undefined>;

export interface Loeser {
  Solve: (modell: Optimierungsmodell) => Loesung;
}

type Ladung = Ladebedarf & { e: number; S: number }; // Bedarf in kWh und Höchstzahl der Stopps
type Verbrauch = Record<string, { amt: number; cnt: number }>; // je Guthaben: Betrag und Anzahl
type Bonusstand = Record<string, { got: number; used: number; date?: string }>; // je Startbonus

// Szenario mit Vorgaben für einen Rechenlauf.
interface Arbeitsstand extends Szenario {
  _last?: string; // letzter Tag mit Bedarf
  _fixB?: Record<string, number>; // vorgegebener Abo-Beginn: Nummer der Ladung, -1 heißt kein Abo
  _relax?: boolean; // ohne Ganzzahligkeit, als schnelle Schranke
}

// Abo, das für eine Ladung in Frage kommt.
interface AboVariante {
  sb: Abo;
  delta: number; // Ersparnis je kWh
  cov: string[]; // Variablen der Abo-Starts, die diese Ladung abdecken
  fixed: boolean;
  an: string; // Variable: kWh zum Abo-Preis
}

interface AboStart {
  k: number; // Nummer der Ladung, ab der das Abo läuft
  sb: Abo;
  L: number; // Monate
  fee: number;
  forced?: boolean;
}

// Angaben, mit denen die Abschnitte das Modell aufbauen.
interface Modell {
  dem: Ladung[]; // Ladungen nach Datum
  maxKwh: number; // höchstens je Stopp
  warn: string[]; // Hinweise für den Nutzer
  con: (name: string, grenze: Grenze) => void; // Bedingung eintragen
  stand: Arbeitsstand; // das Szenario
  eff: (i: number, anbieter: Anbieter) => number; // Preis eines Anbieters bei Ladung i, samt laufendem Abo
  variablen: Optimierungsmodell["variables"];
  pen: number; // Aufwand je Stopp in Euro
  model: Optimierungsmodell;
  fut: (guthaben: Guthaben) => number; // Restwert je Euro Guthaben nach dem Zeitraum
  prov: Record<string, Anbieter>;
  addM: (datum: string, monate: number) => number;
  subStarts: AboStart[]; // mögliche Abo-Starts
  fixkosten: { abo: number }; // feststehende Grundgebühren
  aboInfo: Record<string, AboVariante[]>; // Abos je Ladung und Anbieter
  last: string; // letzter Tag des Zeitraums
  lam: number; // Gewicht des Restwerts, 0 bis 1
  ref: number; // Vergleichspreis je kWh
  bedingungen: Optimierungsmodell["constraints"];
}

// Angabe als Zahl. Fehlt sie, kommt NaN heraus, damit jeder Vergleich scheitert.
const alsZahl = (wert: Zahl | undefined): number => Number(wert);

const gutscheinzahl = (guthaben: Guthaben) => Math.max(1, alsZahl(guthaben.count) || 1);

// Nennwert eines Guthabens oder aller Gutscheine zusammen, Euro.
const gesamtWert = (guthaben: Guthaben) =>
  guthaben.kind === "voucher" ? +guthaben.value * gutscheinzahl(guthaben) : +guthaben.value;

// Stufen mit Bonus, aufsteigend nach Mindestbetrag.
const bonusstufen = (aktion: Aktion) =>
  (aktion.tiers || []).filter((stufe) => +stufe.reward > 0).sort((a, b) => +a.min - +b.min);

// Variablen je Ladung und Anbieter: Menge, Stopps, Rabatte und Einsatz von Guthaben.
function baueLadungen(modell: Modell) {
  const { dem, maxKwh, warn, con, stand, eff, variablen, pen, model, fut } = modell;

  dem.forEach((fahrt, i) => {
    const stopps = Math.max(1, +fahrt.stops || Math.ceil(fahrt.e / maxKwh));
    if (stopps * maxKwh < fahrt.e - 1e-9)
      warn.push(`${fmtD(fahrt.date)}: ${stopps} Stopp(s) × ${maxKwh} kWh reichen nicht für ${gerundet(fahrt.e)} kWh.`);
    fahrt.S = stopps;
    con(`dem${i}`, { equal: fahrt.e });
    con(`stops${i}`, { max: stopps });
    const allowed = stand.providers.filter((p) => !(fahrt.off || []).includes(p.id));
    if (!allowed.length) warn.push(`${fmtD(fahrt.date)}: kein Anbieter ausgewählt.`);
    for (const anbieter of allowed) {
      const anbieterId = anbieter.id;
      const preis = eff(i, anbieter);
      const schluessel = `${i}_${anbieterId}`;
      variablen[`x_${schluessel}`] = {
        obj: preis,
        [`dem${i}`]: 1,
        [`cap${schluessel}`]: 1,
        [`net${schluessel}`]: -preis,
        [`hx${schluessel}`]: -1,
      };
      variablen[`n_${schluessel}`] = {
        obj: pen,
        [`cap${schluessel}`]: -maxKwh,
        [`stops${i}`]: 1,
        [`dc${schluessel}`]: -1,
        [`vc${schluessel}`]: -1,
      };
      model.ints[`n_${schluessel}`] = 1;
      for (const a of stand.actions) {
        if (a.type === "cb" && a.provider === anbieterId && inZeitraum(fahrt.date, a.from, a.to))
          variablen[`x_${schluessel}`].obj -= alsZahl(a.rate) || 0;
      }
      con(`cap${schluessel}`, { max: 0 });
      con(`net${schluessel}`, { max: 0 });
      con(`hx${schluessel}`, { max: 0 });
      con(`dc${schluessel}`, { max: 0 });
      con(`vc${schluessel}`, { max: 0 });
      for (const aktion of stand.actions) {
        if (
          (aktion.type || "pct") !== "pct" ||
          aktion.provider !== anbieterId ||
          !inZeitraum(fahrt.date, aktion.from, aktion.to) ||
          !(alsZahl(aktion.uses) > 0)
        )
          continue;
        const rabatt = alsZahl(aktion.pct) / 100;
        const cap = Math.min(maxKwh, alsZahl(aktion.capKwh) || maxKwh);
        const aktionsSchluessel = `${i}_${aktion.id}`;
        variablen[`h_${aktionsSchluessel}`] = {
          obj: -rabatt * preis,
          [`net${schluessel}`]: rabatt * preis,
          [`hx${schluessel}`]: 1,
          [`hc${aktionsSchluessel}`]: 1,
        };
        variablen[`m_${aktionsSchluessel}`] = {
          [`hc${aktionsSchluessel}`]: -cap,
          [`dc${schluessel}`]: 1,
          [`au${aktion.id}`]: 1,
        };
        model.ints[`m_${aktionsSchluessel}`] = 1;
        con(`hc${aktionsSchluessel}`, { max: 0 });
        con(`au${aktion.id}`, { max: alsZahl(aktion.uses) });
      }

      for (const guthaben of stand.credits) {
        if (
          guthaben.provider !== anbieterId ||
          !inZeitraum(fahrt.date, guthaben.from, guthaben.to) ||
          !(+guthaben.value > 0)
        )
          continue;
        // Gratis-Guthaben (kein bezahlter Preis) erhaelt einen winzigen Vorrang,
        // damit es immer vor bezahltem Guthaben aufgebraucht wird. Bezahltes
        // Guthaben traegt ueber fut() seinen realen Preis je Einheit.
        const gratis = !(alsZahl(guthaben.price) > 0);
        const guthabenSchluessel = `${i}_${guthaben.id}`;
        const cost = -1 + fut(guthaben) - (gratis ? 1e-4 : 0);
        if (guthaben.kind === "voucher") {
          variablen[`u_${guthabenSchluessel}`] = {
            obj: cost,
            [`net${schluessel}`]: 1,
            [`uc${guthabenSchluessel}`]: 1,
          };
          variablen[`k_${guthabenSchluessel}`] = {
            [`uc${guthabenSchluessel}`]: -+guthaben.value,
            [`vc${schluessel}`]: 1,
            [`vu${guthaben.id}`]: 1,
          };
          model.ints[`k_${guthabenSchluessel}`] = 1;
          con(`uc${guthabenSchluessel}`, { max: 0 });
          con(`vu${guthaben.id}`, { max: gutscheinzahl(guthaben) });
        } else {
          variablen[`u_${guthabenSchluessel}`] = { obj: cost, [`net${schluessel}`]: 1, [`cr${guthaben.id}`]: 1 };
          con(`cr${guthaben.id}`, { max: +guthaben.value });
        }
      }
    }
  });
}

// Abo-Tarife: Grundgebühr je Laufzeit, reduzierter Preis, solange das Abo aktiv ist.
function baueAboTarife(modell: Modell) {
  const { stand, prov, dem, addM, subStarts, fixkosten, variablen, model, eff, maxKwh, aboInfo, con } = modell;

  for (const abo of stand.subs || []) {
    const anbieterId = abo.provider;
    const anbieter = prov[anbieterId];
    if (!anbieter || abo.price === "" || abo.price == null || isNaN(+abo.price)) continue;
    const laufzeit = Math.max(1, Math.round(+abo.months || 1));
    const fee = (+abo.fee || 0) * laufzeit;
    const forced = stand._fixB && abo.id in stand._fixB ? stand._fixB[abo.id] : null;
    const inForced = (d: Ladung) =>
      forced !== null &&
      forced >= 0 &&
      zeitpunkt(dem[forced].date) <= zeitpunkt(d.date) &&
      zeitpunkt(d.date) < addM(dem[forced].date, laufzeit);
    const isFixed = (d: Ladung) => (abo.activeTo && zeitpunkt(d.date) <= zeitpunkt(abo.activeTo)) || inForced(d);
    const starts: number[] = [];
    if (forced !== null) {
      if (forced >= 0) {
        subStarts.push({ k: forced, sb: abo, L: laufzeit, fee, forced: true });
        fixkosten.abo += fee + 0.001 * (dem.length - forced);
      }
    } else {
      dem.forEach((fahrt, index) => {
        if (
          isFixed(fahrt) ||
          (abo.from && zeitpunkt(fahrt.date) < zeitpunkt(abo.from)) ||
          (abo.to && zeitpunkt(fahrt.date) > zeitpunkt(abo.to))
        )
          return;
        starts.push(index);
        variablen[`b_${index}_${abo.id}`] = { obj: fee + 0.001 * (dem.length - index) };
        model.ints[`b_${index}_${abo.id}`] = 1;
        subStarts.push({ k: index, sb: abo, L: laufzeit, fee });
      });
    }

    dem.forEach((fahrt, i) => {
      const schluessel = `${i}_${anbieterId}`;
      if (!variablen[`x_${schluessel}`]) return;
      const fixed = isFixed(fahrt);
      if (fixed) return;
      const delta = Math.max(0, eff(i, anbieter) - +abo.price);
      if (delta <= 1e-9) return;
      const cov = fixed
        ? []
        : starts.filter(
            (k) =>
              zeitpunkt(dem[k].date) <= zeitpunkt(fahrt.date) && zeitpunkt(fahrt.date) < addM(dem[k].date, laufzeit),
          );
      if (!fixed && !cov.length) return;
      const BIG = Math.min(maxKwh * fahrt.S, fahrt.e);
      const aboNutzung = `a_${i}_${abo.id}`;
      variablen[aboNutzung] = { obj: -delta, [`net${schluessel}`]: delta, [`ax${schluessel}`]: 1 };
      if (!aboInfo[schluessel]) {
        aboInfo[schluessel] = [];
        con(`ax${schluessel}`, { max: 0 });
        variablen[`x_${schluessel}`][`ax${schluessel}`] = -1;
      }

      if (!fixed) {
        con(`ab${i}_${abo.id}`, { max: 0 });
        variablen[aboNutzung][`ab${i}_${abo.id}`] = 1;
        con(`cv${i}_${abo.id}`, { max: 1 });
        for (const k of cov) {
          variablen[`b_${k}_${abo.id}`][`ab${i}_${abo.id}`] = -BIG;
          variablen[`b_${k}_${abo.id}`][`cv${i}_${abo.id}`] = 1;
        }
      }

      aboInfo[schluessel].push({ sb: abo, delta, cov: cov.map((k) => `b_${k}_${abo.id}`), fixed, an: aboNutzung });
    });
  }
}

// Startbonus: erster Ladevorgang, Stufen und Einlösen.
function baueStartboni(modell: Modell) {
  const { last, lam, ref, prov, stand, dem, variablen, con, eff, maxKwh, model, aboInfo } = modell;

  const futTo = (to: string | undefined, j: string) =>
    !to || zeitpunkt(to) > zeitpunkt(last) ? lam * Math.min(1, ref / (+prov[j]?.price || ref)) : 0;
  for (const aktion of stand.actions.filter((a) => a.type === "first")) {
    const anbieterId = aktion.provider;
    const anbieter = prov[anbieterId];
    if (!anbieter) continue;
    const idx = dem.map((d, i) => i).filter((i) => variablen[`x_${i}_${anbieterId}`]);
    const tiers = bonusstufen(aktion);
    const hoechsterBonus = Math.max(0, ...tiers.map((t) => +t.reward));
    const restwert = -1 + futTo(aktion.rewardTo, anbieterId);
    con(`fs${aktion.id}`, { max: 1 });
    con(`rw${aktion.id}`, { max: 0 });
    idx.forEach((i, pos) => {
      const fahrt = dem[i];
      const schluessel = `${i}_${anbieterId}`;
      const aktionsSchluessel = `${i}_${aktion.id}`;
      const preis = eff(i, anbieter);
      const before = idx.slice(0, pos + 1);
      variablen[`f_${aktionsSchluessel}`] = {
        [`fs${aktion.id}`]: 1,
        [`fn${aktionsSchluessel}`]: 1,
        [`fy${aktionsSchluessel}`]: -maxKwh,
        [`fz${aktionsSchluessel}`]: -1,
      };
      model.ints[`f_${aktionsSchluessel}`] = 1;
      con(`fn${aktionsSchluessel}`, { max: 0 });
      variablen[`n_${schluessel}`][`fn${aktionsSchluessel}`] = -1;
      con(`fo${aktionsSchluessel}`, { max: 0 });
      variablen[`n_${schluessel}`][`fo${aktionsSchluessel}`] = 1;
      for (const i2 of before) variablen[`f_${i2}_${aktion.id}`][`fo${aktionsSchluessel}`] = -fahrt.S;
      variablen[`y_${aktionsSchluessel}`] = { [`fy${aktionsSchluessel}`]: 1, [`fyx${aktionsSchluessel}`]: 1 };
      con(`fy${aktionsSchluessel}`, { max: 0 });
      con(`fyx${aktionsSchluessel}`, { max: 0 });
      con(`fz${aktionsSchluessel}`, { max: 0 });
      variablen[`x_${schluessel}`][`fyx${aktionsSchluessel}`] = -1;
      // erster Ladevorgang belegt einen eigenen Stopp
      con(`fr${aktionsSchluessel}`, { max: 0 });
      variablen[`x_${schluessel}`][`fr${aktionsSchluessel}`] = 1;
      variablen[`y_${aktionsSchluessel}`][`fr${aktionsSchluessel}`] = -1;
      variablen[`n_${schluessel}`][`fr${aktionsSchluessel}`] = -maxKwh;
      variablen[`f_${aktionsSchluessel}`][`fr${aktionsSchluessel}`] = maxKwh;
      const abos = aboInfo[schluessel] || [];
      if (abos.length) {
        con(`ayy${aktionsSchluessel}`, { max: 0 });
        variablen[`y_${aktionsSchluessel}`][`ayy${aktionsSchluessel}`] = -1;
      }

      for (const aboVariante of abos) {
        const aboVariable = `ay_${aktionsSchluessel}_${aboVariante.sb.id}`;
        variablen[aboVariable] = {
          [`ayy${aktionsSchluessel}`]: 1,
          [`aya${aktionsSchluessel}_${aboVariante.sb.id}`]: 1,
          [`ayf${aktionsSchluessel}_${aboVariante.sb.id}`]: -1,
        };
        con(`aya${aktionsSchluessel}_${aboVariante.sb.id}`, { max: 0 });
        variablen[aboVariante.an][`aya${aktionsSchluessel}_${aboVariante.sb.id}`] = -1;
        variablen[`y_${aktionsSchluessel}`][`ayf${aktionsSchluessel}_${aboVariante.sb.id}`] = 1;
        if (aboVariante.fixed) {
          con(`ayf${aktionsSchluessel}_${aboVariante.sb.id}`, { max: 0 });
        } else {
          con(`ayf${aktionsSchluessel}_${aboVariante.sb.id}`, { max: maxKwh });
          for (const b of aboVariante.cov) variablen[b][`ayf${aktionsSchluessel}_${aboVariante.sb.id}`] = maxKwh;
        }
      }

      if (inZeitraum(fahrt.date, aktion.from, aktion.to)) {
        tiers.forEach((stufe, stufenIndex) => {
          const stufenVariable = `z_${aktionsSchluessel}_${stufenIndex}`;
          variablen[stufenVariable] = {
            [`fz${aktionsSchluessel}`]: 1,
            [`ft${aktionsSchluessel}_${stufenIndex}`]: +stufe.min > 0 ? +stufe.min + 0.01 : 0,
            [`rw${aktion.id}`]: -+stufe.reward,
          };
          model.ints[stufenVariable] = 1;
          con(`ft${aktionsSchluessel}_${stufenIndex}`, { max: 0 });
          variablen[`y_${aktionsSchluessel}`][`ft${aktionsSchluessel}_${stufenIndex}`] = -preis;
          for (const zz of abos)
            variablen[`ay_${aktionsSchluessel}_${zz.sb.id}`][`ft${aktionsSchluessel}_${stufenIndex}`] = zz.delta;
        });
      }

      if (hoechsterBonus > 0 && (!aktion.rewardTo || zeitpunkt(fahrt.date) <= zeitpunkt(aktion.rewardTo))) {
        variablen[`r_${aktionsSchluessel}`] = {
          obj: restwert,
          [`net${schluessel}`]: 1,
          [`rw${aktion.id}`]: 1,
          [`ru${aktionsSchluessel}`]: 1,
          [`rt${aktionsSchluessel}`]: 1,
        };
        con(`ru${aktionsSchluessel}`, { max: 0 });
        variablen[`x_${schluessel}`][`ru${aktionsSchluessel}`] = -preis;
        variablen[`y_${aktionsSchluessel}`][`ru${aktionsSchluessel}`] = preis;
        for (const zz of abos) {
          variablen[zz.an][`ru${aktionsSchluessel}`] = zz.delta;
          variablen[`ay_${aktionsSchluessel}_${zz.sb.id}`][`ru${aktionsSchluessel}`] = -zz.delta;
        }
        con(`rt${aktionsSchluessel}`, { max: 0 });
        for (const i2 of before) variablen[`f_${i2}_${aktion.id}`][`rt${aktionsSchluessel}`] = -hoechsterBonus;
      }
    });
  }
}

// Guthaben und Gutscheine gelten der Reihe nach, sie lassen sich nicht aufsparen.
function baueGuthabenFolge(modell: Modell) {
  const { stand, dem, variablen, eff, model, con, aboInfo } = modell;

  // ---- Guthaben/Gutscheine werden automatisch in zeitlicher Reihenfolge verrechnet (nicht aufsparbar) ----
  for (const anbieter of stand.providers) {
    const anbieterId = anbieter.id;
    // Kaufbares Guthaben (erwerb='kauf' mit Kaufpreis) wird NICHT automatisch greedy
    // verrechnet, sondern als Kaufentscheidung optimal eingesetzt (s. u.). Bereits
    // vorhandenes Guthaben (auch vergünstigt gekauftes) folgt dem auto-Flag.
    const istKauf = (c: Guthaben) => c.erwerb === "kauf" && alsZahl(c.price) > 0;
    const pools = stand.credits.filter(
      (c) => c.provider === anbieterId && c.kind !== "voucher" && c.auto !== false && +c.value > 0 && !istKauf(c),
    );
    const vouch = stand.credits.filter(
      (c) => c.provider === anbieterId && c.kind === "voucher" && c.auto !== false && +c.value > 0 && !istKauf(c),
    );
    if (!pools.length && !vouch.length) continue;
    dem.forEach((fahrt, i) => {
      const schluessel = `${i}_${anbieterId}`;
      if (!variablen[`x_${schluessel}`]) return;
      const pv = pools.filter((c) => variablen[`u_${i}_${c.id}`]);
      const gutscheine = vouch.filter((c) => variablen[`k_${i}_${c.id}`]);
      const preis = eff(i, anbieter);
      if (pv.length) {
        const guthabenSumme = pv.reduce((t, c) => t + +c.value, 0);
        const BIG = Math.max(guthabenSumme, preis * fahrt.e) + 1;
        const binaer = `wa_${schluessel}`;
        variablen[binaer] = {};
        model.ints[binaer] = 1;
        // (1) entweder deckt das Guthaben den Restbetrag ganz ...
        con(`pa1${schluessel}`, { max: 0 });
        variablen[binaer][`pa1${schluessel}`] = -BIG;
        variablen[`x_${schluessel}`][`pa1${schluessel}`] = preis;
        for (const z of aboInfo[schluessel] || []) variablen[z.an][`pa1${schluessel}`] = -z.delta;
        for (const a of stand.actions) {
          if (a.provider !== anbieterId) continue;
          if (variablen[`h_${i}_${a.id}`])
            variablen[`h_${i}_${a.id}`][`pa1${schluessel}`] = -(alsZahl(a.pct) / 100) * preis;
          if (variablen[`r_${i}_${a.id}`]) variablen[`r_${i}_${a.id}`][`pa1${schluessel}`] = -1;
        }

        for (const c of stand.credits)
          if (c.provider === anbieterId && variablen[`u_${i}_${c.id}`])
            variablen[`u_${i}_${c.id}`][`pa1${schluessel}`] = -1;
        // (2) ... oder es ist danach aufgebraucht
        con(`pa2${schluessel}`, { max: BIG - guthabenSumme });
        variablen[binaer][`pa2${schluessel}`] = BIG;
        for (const c of pv) {
          dem.forEach((d2, i2) => {
            if (i2 <= i && variablen[`u_${i2}_${c.id}`]) variablen[`u_${i2}_${c.id}`][`pa2${schluessel}`] = -1;
          });
        }
      }

      if (gutscheine.length) {
        const gutscheinZahl = gutscheine.reduce((t, c) => t + gutscheinzahl(c), 0);
        const BIG = Math.max(gutscheinZahl, fahrt.S) + 1;
        const binaer = `wv_${schluessel}`;
        variablen[binaer] = {};
        model.ints[binaer] = 1;
        con(`pv1${schluessel}`, { max: 0 });
        variablen[binaer][`pv1${schluessel}`] = -BIG;
        variablen[`n_${schluessel}`][`pv1${schluessel}`] = 1;
        for (const c of gutscheine) variablen[`k_${i}_${c.id}`][`pv1${schluessel}`] = -1;
        con(`pv2${schluessel}`, { max: BIG - gutscheinZahl });
        variablen[binaer][`pv2${schluessel}`] = BIG;
        for (const c of gutscheine) {
          dem.forEach((d2, i2) => {
            if (i2 <= i && variablen[`k_${i2}_${c.id}`]) variablen[`k_${i2}_${c.id}`][`pv2${schluessel}`] = -1;
          });
        }
      }
    });
  }
}

// Der Startbonus wird nach dem ersten Ladevorgang ebenfalls der Reihe nach verrechnet.
function baueBonusFolge(modell: Modell) {
  const { stand, prov, dem, variablen, eff, model, con, aboInfo } = modell;

  // Startbonus: nach dem ersten Ladevorgang ebenfalls automatisch verrechnen
  for (const aktion of stand.actions.filter((a) => a.type === "first")) {
    const anbieterId = aktion.provider;
    const anbieter = prov[anbieterId];
    if (!anbieter) continue;
    const tiers = bonusstufen(aktion);
    const hoechsterBonus = Math.max(0, ...tiers.map((t) => +t.reward));
    if (!(hoechsterBonus > 0)) continue;
    dem.forEach((fahrt, i) => {
      const schluessel = `${i}_${anbieterId}`;
      const aktionsSchluessel = `${i}_${aktion.id}`;
      if (!variablen[`r_${aktionsSchluessel}`]) return;
      const preis = eff(i, anbieter);
      const BIG = Math.max(hoechsterBonus, preis * fahrt.e) + 1;
      const binaer = `wr_${aktionsSchluessel}`;
      variablen[binaer] = {};
      model.ints[binaer] = 1;
      con(`pr1${aktionsSchluessel}`, { max: 0 });
      variablen[binaer][`pr1${aktionsSchluessel}`] = -BIG;
      variablen[`x_${schluessel}`][`pr1${aktionsSchluessel}`] = preis;
      variablen[`y_${aktionsSchluessel}`][`pr1${aktionsSchluessel}`] = -preis;
      for (const z of aboInfo[schluessel] || []) {
        variablen[z.an][`pr1${aktionsSchluessel}`] = -z.delta;
        if (variablen[`ay_${aktionsSchluessel}_${z.sb.id}`])
          variablen[`ay_${aktionsSchluessel}_${z.sb.id}`][`pr1${aktionsSchluessel}`] = z.delta;
      }
      for (const b of stand.actions) {
        if (b.provider === anbieterId && variablen[`h_${i}_${b.id}`])
          variablen[`h_${i}_${b.id}`][`pr1${aktionsSchluessel}`] = -(alsZahl(b.pct) / 100) * preis;
      }
      for (const c of stand.credits)
        if (c.provider === anbieterId && variablen[`u_${i}_${c.id}`])
          variablen[`u_${i}_${c.id}`][`pr1${aktionsSchluessel}`] = -1;
      variablen[`r_${aktionsSchluessel}`][`pr1${aktionsSchluessel}`] = -1;
      con(`pr2${aktionsSchluessel}`, { max: BIG });
      variablen[binaer][`pr2${aktionsSchluessel}`] = BIG;
      dem.forEach((d2, i2) => {
        if (i2 > i) return;
        tiers.forEach((t, l) => {
          const z = `z_${i2}_${aktion.id}_${l}`;
          if (variablen[z]) variablen[z][`pr2${aktionsSchluessel}`] = +t.reward;
        });
        if (variablen[`r_${i2}_${aktion.id}`]) variablen[`r_${i2}_${aktion.id}`][`pr2${aktionsSchluessel}`] = -1;
      });
    });
  }
}

// Kaufbares Guthaben: lohnt sich der Kauf?
function baueKaufentscheidungen(modell: Modell) {
  const { stand, bedingungen, variablen, model, con } = modell;

  // ---- Bezahltes Ladeguthaben: Kaufentscheidung (binär) ----
  // Guthaben mit Kaufpreis > 0 ist nur nutzbar, wenn der Planer es "kauft";
  // der Kaufpreis fließt dann als echte Ausgabe in die Zielfunktion ein. Ohne
  // Kaufpreis bleibt es bereits vorhandenes/kostenloses Guthaben (wie bisher).
  for (const guthaben of stand.credits) {
    const price = alsZahl(guthaben.price) || 0;
    if (guthaben.erwerb !== "kauf" || !(price > 0) || !(+guthaben.value > 0)) continue;
    const capName = guthaben.kind === "voucher" ? `vu${guthaben.id}` : `cr${guthaben.id}`;
    if (!bedingungen[capName]) continue; // im Planungszeitraum ohnehin nicht einsetzbar
    const cap = guthaben.kind === "voucher" ? gutscheinzahl(guthaben) : +guthaben.value;
    const kaufVariable = `bc_${guthaben.id}`;
    variablen[kaufVariable] = { obj: price, [`bl_${guthaben.id}`]: 1, [capName]: -cap };
    model.ints[kaufVariable] = 1;
    con(`bl_${guthaben.id}`, { max: 1 });
    bedingungen[capName] = { max: 0 };
  }
}

// Angaben, mit denen die Lösung in Ladungen zurückübersetzt wird.
interface Auswertung {
  stand: Arbeitsstand;
  loesung: (variable: string) => number; // Wert einer Variable im besten Plan
  fixedAbo: Record<string, { sb: Abo; delta: number }>; // laufende Abos je Ladung und Anbieter
  aboInfo: Modell["aboInfo"];
  usedAct: Record<string, number>;
  usedCredit: Verbrauch;
  bonus: Bonusstand;
  summen: { cash: number };
  maxKwh: number;
  subStarts: AboStart[];
  addM: Modell["addM"];
}

// Ein Tag des Plans: Ladungen je Anbieter mit Rabatten, Guthaben, Bonus und Abos.
function werteTagAus(fahrt: Ladung, i: number, auswertung: Auswertung): Plantag {
  const { stand, loesung, fixedAbo, aboInfo, usedAct, usedCredit, bonus, summen, maxKwh, subStarts, addM } = auswertung;

  const legs: Ladestopp[] = [];
  for (const anbieter of stand.providers) {
    const schluessel = `${i}_${anbieter.id}`;
    const x = loesung(`x_${schluessel}`);
    const stopps = Math.round(loesung(`n_${schluessel}`));
    if (x < 1e-6) continue;
    const pr0 = priceOn(anbieter, fahrt.date);
    const festesAbo = fixedAbo[schluessel];
    const abo = [
      ...(festesAbo && festesAbo.delta > 0
        ? [{ sb: festesAbo.sb, kwh: x, save: x * festesAbo.delta, delta: festesAbo.delta }]
        : []),
      ...(aboInfo[schluessel] || []).map((z) => ({
        sb: z.sb,
        kwh: loesung(z.an),
        save: loesung(z.an) * z.delta,
        delta: z.delta,
      })),
    ].filter((z) => z.kwh > 1e-6);
    const aboSave = abo.reduce((t, z) => t + z.save, 0);
    const preis = pr0 - aboSave / x;
    let disc = 0;
    const acts: RabattNutzung[] = [];
    for (const aktion of stand.actions.filter((a) => a.provider === anbieter.id)) {
      const aktionsSchluessel = `${i}_${aktion.id}`;
      const anzahl = Math.round(loesung(`m_${aktionsSchluessel}`));
      const menge = loesung(`h_${aktionsSchluessel}`);
      if (menge > 1e-6 && anzahl > 0) {
        const v = (menge * preis * alsZahl(aktion.pct)) / 100;
        disc += v;
        acts.push({ a: aktion, m: anzahl, h: menge, v });
        usedAct[aktion.id] = (usedAct[aktion.id] || 0) + anzahl;
      }
    }

    const crs: GuthabenNutzung[] = [];
    for (const guthaben of stand.credits.filter((c) => c.provider === anbieter.id)) {
      const guthabenSchluessel = `${i}_${guthaben.id}`;
      const genutzt = loesung(`u_${guthabenSchluessel}`);
      if (genutzt > 1e-6) {
        const kk = guthaben.kind === "voucher" ? Math.round(loesung(`k_${guthabenSchluessel}`)) : 0;
        crs.push({ c: guthaben, u: genutzt, k: kk });
        usedCredit[guthaben.id] = usedCredit[guthaben.id] || { amt: 0, cnt: 0 };
        usedCredit[guthaben.id].amt += genutzt;
        usedCredit[guthaben.id].cnt += kk;
      }
    }

    let rueckzahlung = 0;
    let first: ErsterVorgang | null = null;
    const rew: BonusNutzung[] = [];
    for (const aktion of stand.actions.filter((a) => a.provider === anbieter.id)) {
      const aktionsSchluessel = `${i}_${aktion.id}`;
      if (aktion.type === "cb" && inZeitraum(fahrt.date, aktion.from, aktion.to))
        rueckzahlung += x * (alsZahl(aktion.rate) || 0);
      if (aktion.type === "first") {
        if (Math.round(loesung(`f_${aktionsSchluessel}`)) === 1) {
          const tiers = bonusstufen(aktion);
          const tier = tiers.find((t, l) => Math.round(loesung(`z_${aktionsSchluessel}_${l}`)) === 1);
          const got = tier ? +tier.reward : 0;
          const y = loesung(`y_${aktionsSchluessel}`);
          const ays = (aboInfo[schluessel] || []).reduce(
            (t, z) => t + loesung(`ay_${aktionsSchluessel}_${z.sb.id}`) * z.delta,
            0,
          );
          first = {
            a: aktion,
            kwh: y,
            cost: y * (pr0 - (festesAbo?.delta || 0)) - ays,
            got,
            tierMin: tier ? +tier.min : null,
            cbFirst: stand.actions
              .filter((c) => c.type === "cb" && c.provider === anbieter.id && inZeitraum(fahrt.date, c.from, c.to))
              .reduce((s, c) => s + y * (alsZahl(c.rate) || 0), 0),
          };

          bonus[aktion.id] = bonus[aktion.id] || { got: 0, used: 0, date: fahrt.date };
          bonus[aktion.id].got += got;
          bonus[aktion.id].date = fahrt.date;
        }

        const eingeloest = loesung(`r_${aktionsSchluessel}`);
        if (eingeloest > 1e-6) {
          rew.push({ a: aktion, u: eingeloest });
          bonus[aktion.id] = bonus[aktion.id] || { got: 0, used: 0 };
          bonus[aktion.id].used += eingeloest;
        }
      }
    }

    const gross = x * preis;
    const pay = Math.max(0, gross - disc - crs.reduce((s, z) => s + z.u, 0) - rew.reduce((s, z) => s + z.u, 0));
    summen.cash += pay - rueckzahlung;
    legs.push({
      p: anbieter,
      x,
      n: stopps,
      pr: preis,
      pr0,
      abo,
      gross,
      disc,
      acts,
      crs,
      rew,
      cb: rueckzahlung,
      first,
      pay: pay - rueckzahlung,
      sessions: splitSessions(x, stopps, acts, maxKwh, first),
    });
  }

  const subs = subStarts
    .filter((z) => z.k === i && (z.forced || Math.round(loesung(`b_${z.k}_${z.sb.id}`)) === 1))
    .map((z) => {
      const e = new Date(addM(fahrt.date, z.L));
      e.setUTCDate(e.getUTCDate() - 1);
      return { sb: z.sb, fee: z.fee, L: z.L, from: fahrt.date, to: e.toISOString().slice(0, 10) };
    });

  const fees = subs.reduce((t, z) => t + z.fee, 0);
  summen.cash += fees;
  return { d: fahrt, legs, subs, pay: legs.reduce((s, l) => s + l.pay, 0) + fees };
}

// Ergebnis eines Rechenlaufs, noch ohne die schon erledigten Ladungen.
interface Kernergebnis {
  infeasible?: undefined;
  days: Plantag[];
  cash: number;
  usedCredit: Verbrauch;
  usedAct: Record<string, number>;
  bonus: Bonusstand;
  warn: string[];
  fut: Modell["fut"];
  later: (guthaben: Guthaben) => boolean; // gilt es über den Zeitraum hinaus?
  ref: number;
  objVal: number;
}

// Modell aufstellen und lösen. Mit `_relax` nur der Zielwert, null ohne Lösung.
function solveCore(stand: Arbeitsstand & { _relax: true }, loeser: Loeser): number | null;
function solveCore(stand: Arbeitsstand, loeser: Loeser): Kernergebnis | { infeasible: true; warn: string[] };
function solveCore(stand: Arbeitsstand, loeser: Loeser) {
  const maxKwh = +stand.maxKwh || 60;
  const lam = +stand.lambda / 100;
  const pen = (+stand.stopCost || 0) + 0.01;
  const dem: Ladung[] = stand.demands
    .filter((d) => d.date && demandKwh(d, stand) > 0)
    .map((d) => ({ ...d, e: demandKwh(d, stand), S: 0 }))
    .sort((a, b) => zeitpunkt(a.date) - zeitpunkt(b.date));
  const last = stand._last!;
  const prov = Object.fromEntries(stand.providers.map((p) => [p.id, p]));
  const model: Optimierungsmodell = { optimize: "obj", opType: "min", constraints: {}, variables: {}, ints: {} };
  const bedingungen = model.constraints;
  const variablen = model.variables;
  const con: Modell["con"] = (n, o) => {
    bedingungen[n] = o;
  };
  const later = (c: Guthaben) => !c.to || zeitpunkt(c.to) > zeitpunkt(last);
  const ref =
    stand.refPrice !== "" && stand.refPrice != null && +stand.refPrice > 0
      ? +stand.refPrice
      : Math.min(...stand.providers.map((p) => +p.price));
  // Bezahltes, bereits vorhandenes Guthaben ist ein wiederverwendbarer
  // Vermoegenswert: sein Einsatz "kostet" den bezahlten Preis je Einheit
  // (Preis / Gesamtwert). Es wird daher nur genutzt, wenn Laden sonst teurer
  // waere als dieser Preis; andernfalls bleibt es (es laeuft Jahre, also ueber
  // den Planungszeitraum hinaus) fuer kuenftige Szenarien erhalten. Laeuft es
  // dagegen im Zeitraum ab, hat es keinen Zukunftswert und wird grenzkostenfrei
  // verwertet. Kaufbares Guthaben (erwerb='kauf') wird separat ueber die
  // Kaufentscheidung bepreist und behaelt die bisherige lambda-Heuristik.
  const preisJeEinheit = (c: Guthaben) => {
    if (c.erwerb === "kauf") return null;
    const p = alsZahl(c.price) || 0;
    const tv = gesamtWert(c);
    return p > 0 && tv > 0 ? p / tv : null;
  };

  const fut = (c: Guthaben) => {
    if (!later(c)) return 0;
    const pu = preisJeEinheit(c);
    return pu != null ? pu : lam * Math.min(1, ref / (+prov[c.provider]?.price || ref));
  };

  const warn: string[] = [];
  if (!dem.length) return { days: [], cash: 0, usedCredit: {}, usedAct: {}, bonus: {}, warn, fut, later, ref };
  // Abos beim selben Anbieter wie ein Startbonus: Abo-Beginn außen durchprobieren (schneller und exakt)
  if (!stand._fixB) {
    const subOk = (sb: Abo, d: Ladung) =>
      !(sb.activeTo && zeitpunkt(d.date) <= zeitpunkt(sb.activeTo)) &&
      !(sb.from && zeitpunkt(d.date) < zeitpunkt(sb.from)) &&
      !(sb.to && zeitpunkt(d.date) > zeitpunkt(sb.to));

    const mitStartbonus = (stand.subs || [])
      .filter(
        (sb) =>
          prov[sb.provider] &&
          sb.price !== "" &&
          sb.price != null &&
          stand.actions.some((a) => a.type === "first" && a.provider === sb.provider),
      )
      .map((sb) => ({
        id: sb.id,
        opts: [-1, ...dem.map((d, k) => (subOk(sb, d) ? k : null)).filter((k) => k !== null)],
      }));

    if (mitStartbonus.length) {
      let combos: Array<Record<string, number>> = [{}];
      for (const e of mitStartbonus) {
        const nx: typeof combos = [];
        for (const c of combos) for (const o of e.opts) nx.push({ ...c, [e.id]: o });
        combos = nx;
        if (combos.length > 60) break;
      }

      // zuerst Relaxierung (schnell) als untere Schranke, dann nur aussichtsreiche Varianten exakt lösen
      const cand = combos
        .slice(0, 60)
        .map((c) => ({ c, lb: solveCore({ ...stand, _fixB: c, _relax: true }, loeser) }))
        .filter((z): z is { c: Record<string, number>; lb: number } => z.lb !== null)
        .sort((a, b) => a.lb - b.lb);

      let best: Kernergebnis | null = null;
      for (const z of cand) {
        if (best && z.lb >= best.objVal - 1e-6) break;
        const r = solveCore({ ...stand, _fixB: z.c }, loeser);
        if (!r.infeasible && (!best || r.objVal < best.objVal - 1e-9)) best = r;
      }

      return best || { infeasible: true, warn };
    }
  }

  const addM: Modell["addM"] = (s, n) => {
    const [y, m, d] = s.split("-").map(Number);
    return Date.UTC(y, m - 1 + n, d);
  };
  const subValid = (sb: Abo) => prov[sb.provider] && sb.price !== "" && sb.price != null && !isNaN(+sb.price);
  const fixedAbo: Auswertung["fixedAbo"] = {};
  for (const abo of stand.subs || []) {
    if (!subValid(abo)) continue;
    const laufzeit = Math.max(1, Math.round(+abo.months || 1));
    const forced = stand._fixB && abo.id in stand._fixB ? stand._fixB[abo.id] : null;
    dem.forEach((fahrt, i) => {
      const ausgeschlossen =
        (abo.activeTo && zeitpunkt(fahrt.date) <= zeitpunkt(abo.activeTo)) ||
        (forced !== null &&
          forced >= 0 &&
          zeitpunkt(dem[forced].date) <= zeitpunkt(fahrt.date) &&
          zeitpunkt(fahrt.date) < addM(dem[forced].date, laufzeit));
      if (!ausgeschlossen) return;
      const delta = Math.max(0, priceOn(prov[abo.provider], fahrt.date) - +abo.price);
      const key = `${i}_${abo.provider}`;
      if (!fixedAbo[key] || fixedAbo[key].delta < delta) fixedAbo[key] = { sb: abo, delta };
    });
  }

  const eff: Modell["eff"] = (i, p) => priceOn(p, dem[i].date) - (fixedAbo[`${i}_${p.id}`]?.delta || 0);

  // ---- Abo-Tarife: Grundgebühr je Laufzeit, reduzierter kWh-Preis solange aktiv ----
  const aboInfo: Modell["aboInfo"] = {};
  const subStarts: AboStart[] = [];
  const fixkosten = { abo: 0 };

  const modell: Modell = {
    dem,
    maxKwh,
    warn,
    con,
    stand,
    eff,
    variablen,
    pen,
    model,
    fut,
    prov,
    addM,
    subStarts,
    fixkosten,
    aboInfo,
    last,
    lam,
    ref,
    bedingungen,
  };

  baueLadungen(modell);

  baueAboTarife(modell);

  baueStartboni(modell);

  baueGuthabenFolge(modell);

  baueBonusFolge(modell);

  baueKaufentscheidungen(modell);

  if (stand._relax) {
    model.ints = {};
    const rr = loeser.Solve(model);
    return rr.feasible ? (rr.result || 0) + fixkosten.abo : null;
  }

  const res = loeser.Solve(model);
  if (!res.feasible) return { infeasible: true, warn };
  const loesung = (n: string) => +(res[n] || 0);

  // Ergebnis aufbereiten
  const summen = { cash: 0 };
  const usedCredit: Verbrauch = {};
  const usedAct: Record<string, number> = {};
  const bonus: Bonusstand = {};

  const auswertung: Auswertung = {
    stand,
    loesung,
    fixedAbo,
    aboInfo,
    usedAct,
    usedCredit,
    bonus,
    summen,
    maxKwh,
    subStarts,
    addM,
  };

  const days = dem.map((fahrt, i) => werteTagAus(fahrt, i, auswertung));

  // Kaufpreis gekauften (bezahlten) Guthabens als echte Ausgabe aufschlagen.
  for (const c of stand.credits) {
    const price = alsZahl(c.price) || 0;
    if (c.erwerb === "kauf" && price > 0 && loesung(`bc_${c.id}`) > 0.5) summen.cash += price;
  }
  return {
    days,
    cash: summen.cash,
    usedCredit,
    usedAct,
    bonus,
    warn,
    fut,
    later,
    ref,
    objVal: (res.result || 0) + fixkosten.abo,
  };
}

// ---- bereits getätigte Ladevorgänge vorab verbuchen ----
function applyFixed(st0: Szenario) {
  const stand: Arbeitsstand = JSON.parse(JSON.stringify(st0));
  const prov = Object.fromEntries(stand.providers.map((p) => [p.id, p]));
  const cred = Object.fromEntries(stand.credits.map((c) => [c.id, c]));
  const fertig: Record<string, Ladestopp[]> = {};
  const guthabenGenutzt: Verbrauch = {};
  const aktionGenutzt: Record<string, number> = {};
  const bon: Bonusstand = {};
  const done: Record<string, number> = {};
  const num = (v: Zahl | undefined) => v !== "" && v != null && !isNaN(+v);
  const list: Array<{ d: Ladebedarf; s: NonNullable<Ladebedarf["done"]>[number] }> = [];
  stand.demands.forEach((d) =>
    (d.done || []).forEach((s) => {
      if (d.date && +s.kwh > 0 && prov[s.provider]) list.push({ d, s });
    }),
  );

  list.sort((a, b) => zeitpunkt(a.d.date) - zeitpunkt(b.d.date));
  for (const { d: fahrt, s: ladung } of list) {
    const anbieter = prov[ladung.provider];
    const kwh = +ladung.kwh;
    const preis = num(ladung.price) ? +ladung.price : priceOn(anbieter, fahrt.date);
    const gross = kwh * preis;
    let disc = 0;
    let act: Aktion | null = null;
    if (ladung.action) {
      const a = stand.actions.find((a) => a.id === ladung.action);
      if (a && (a.type || "pct") === "pct" && alsZahl(a.uses) > 0) {
        disc = (alsZahl(a.pct) / 100) * Math.min(kwh, alsZahl(a.capKwh) || Infinity) * preis;
        a.uses = alsZahl(a.uses) - 1;
        aktionGenutzt[a.id] = (aktionGenutzt[a.id] || 0) + 1;
        act = a;
      }
    }

    const net = gross - disc;
    let first: ErsterVorgang | null = null;
    for (const aktion of stand.actions.filter((a) => a.type === "first" && a.provider === anbieter.id && !done[a.id])) {
      done[aktion.id] = 1;
      let got = 0;
      let tierMin: number | null = null;

      if (inZeitraum(fahrt.date, aktion.from, aktion.to)) {
        for (const t of bonusstufen(aktion)) {
          if (gross >= +t.min) {
            got = +t.reward;
            tierMin = +t.min;
          }
        }
      }

      bon[aktion.id] = { got, used: 0, date: fahrt.date };
      first = { a: aktion, kwh, cost: gross, got, tierMin, cbFirst: 0 };
    }

    let crUse: ({ kind: "bonus" } & BonusNutzung) | ({ kind: "credit" } & GuthabenNutzung) | null = null;
    const lim = num(ladung.amt) ? +ladung.amt : Infinity;
    if (ladung.credit && ladung.credit.startsWith("bonus:")) {
      const id = ladung.credit.slice(6);
      const b = bon[id];
      if (b && first?.a.id !== id) {
        const u = Math.max(0, Math.min(b.got - b.used, net, lim));
        b.used += u;
        crUse = { kind: "bonus", a: stand.actions.find((a) => a.id === id)!, u };
      }
    } else if (ladung.credit && cred[ladung.credit] && cred[ladung.credit].provider === anbieter.id) {
      const guthaben = cred[ladung.credit];
      const zaehler = (guthabenGenutzt[guthaben.id] = guthabenGenutzt[guthaben.id] || { amt: 0, cnt: 0 });
      if (guthaben.kind === "voucher") {
        if (gutscheinzahl(guthaben) - zaehler.cnt > 0) {
          const u = Math.max(0, Math.min(+guthaben.value, net, lim));
          zaehler.amt += u;
          zaehler.cnt += 1;
          crUse = { kind: "credit", c: guthaben, u, k: 1 };
        }
      } else {
        const u = Math.max(0, Math.min(+guthaben.value - zaehler.amt, net, lim));
        zaehler.amt += u;
        crUse = { kind: "credit", c: guthaben, u, k: 0 };
      }
    }

    const rueckzahlung = stand.actions
      .filter((a) => a.type === "cb" && a.provider === anbieter.id && inZeitraum(fahrt.date, a.from, a.to))
      .reduce((t, a) => t + kwh * (alsZahl(a.rate) || 0), 0);
    if (first) first.cbFirst = rueckzahlung;
    const pay = Math.max(0, net - (crUse?.u || 0)) - rueckzahlung;
    (fertig[fahrt.id] = fertig[fahrt.id] || []).push({
      fixed: true,
      p: anbieter,
      x: kwh,
      n: 1,
      pr: preis,
      gross,
      disc,
      cb: rueckzahlung,
      pay,
      first,
      crs: crUse?.kind === "credit" ? [{ c: crUse.c, u: crUse.u, k: crUse.k }] : [],
      rew: crUse?.kind === "bonus" ? [{ a: crUse.a, u: crUse.u }] : [],
      sessions: [{ kwh, act, first, done: true }],
    });
  }

  // Rest für den Optimierer
  stand.credits = stand.credits.map((guthaben) => {
    const zaehler = guthabenGenutzt[guthaben.id];
    if (!zaehler) return guthaben;
    // Bereits (teilweise) genutztes Guthaben wurde in der Vergangenheit erworben:
    // der Rest ist damit bereits bezahlt (price: 0, keine erneute Kaufentscheidung).
    return guthaben.kind === "voucher"
      ? {
          ...guthaben,
          price: 0,
          count: Math.max(0, gutscheinzahl(guthaben) - zaehler.cnt),
          value: gutscheinzahl(guthaben) - zaehler.cnt > 0 ? guthaben.value : 0,
        }
      : { ...guthaben, price: 0, value: Math.max(0, +guthaben.value - zaehler.amt) };
  });

  for (const aktion of stand.actions.filter((a) => a.type === "first" && done[a.id])) {
    const bonus = bon[aktion.id];
    stand.credits.push({
      id: "bonus_" + aktion.id,
      provider: aktion.provider,
      name: aktion.name,
      kind: "pool",
      value: Math.max(0, bonus.got - bonus.used),
      count: 1,
      from: bonus.date,
      to: aktion.rewardTo || "",
      synthetic: aktion.id,
    });
  }

  stand.actions = stand.actions.filter((a) => !(a.type === "first" && done[a.id]));
  stand.demands = stand.demands.map((fahrt) => {
    const erledigt = fertig[fahrt.id];
    if (!erledigt) return fahrt;
    const sum = erledigt.reduce((t, l) => t + l.x, 0);
    const bedarf = demandKwh(fahrt, stand);
    if (!fahrt.planRest) return { ...fahrt, mode: "kwh", kwh: 0 };
    return {
      ...fahrt,
      mode: "kwh",
      kwh: Math.max(0, bedarf - sum),
      stops: num(fahrt.stops) ? Math.max(1, +fahrt.stops - erledigt.length) : "",
    };
  });

  return { st: stand, fx: fertig, cu: guthabenGenutzt, au: aktionGenutzt, bon };
}

function solvePlan(st0: Szenario, loeser: Loeser): Planergebnis {
  const dates = st0.demands
    .filter((d) => d.date)
    .map((d) => d.date)
    .sort((a, b) => zeitpunkt(a) - zeitpunkt(b));
  if (!dates.length) return { empty: true };
  const last = dates[dates.length - 1];
  const pre = applyFixed(st0);
  const stand = pre.st;
  stand._last = last;
  const ergebnis = solveCore(stand, loeser);
  if (ergebnis.infeasible) return ergebnis;
  const { fut, later } = ergebnis;
  const days: Plantag[] = [];
  let base = 0;
  let kwh = 0;
  let cash = ergebnis.cash;
  for (const fahrt of [...st0.demands].filter((d) => d.date).sort((a, b) => zeitpunkt(a.date) - zeitpunkt(b.date))) {
    const fixed = pre.fx[fahrt.id] || [];
    const geplant = ergebnis.days.find((z) => z.d.id === fahrt.id);
    const legs = [...fixed, ...(geplant ? geplant.legs : [])];
    if (!legs.length && !(geplant?.subs || []).length) continue;
    const energie = legs.reduce((t, l) => t + l.x, 0);
    const prices = st0.providers.filter((p) => !(fahrt.off || []).includes(p.id)).map((p) => priceOn(p, fahrt.date));
    base += (prices.length ? Math.min(...prices) : 0) * energie;
    kwh += energie;
    for (const l of fixed) cash += l.pay;
    const subs = geplant?.subs || [];
    days.push({
      d: { ...fahrt, e: energie },
      legs,
      subs,
      pay: legs.reduce((t, l) => t + l.pay, 0) + subs.reduce((t, z) => t + z.fee, 0),
      done: fixed.length > 0 && !geplant,
      partial: fixed.length > 0 && !!geplant,
    });
  }

  // Bezahltes, vorhandenes Guthaben: als echtes Geld zaehlt nur der tatsaechlich
  // eingesetzte Anteil zu seinem bezahlten Preis je Einheit. Nicht genutztes
  // Guthaben bleibt ein Vermoegenswert fuer kuenftige Szenarien und wird NICHT
  // belastet – der Solver setzt es ohnehin nur ein, wenn Laden sonst teurer
  // waere als dieser Preis (siehe fut()/preisJeEinheit in solveCore).
  let vorhandenKosten = 0;
  for (const guthaben of st0.credits) {
    if (guthaben.erwerb === "kauf") continue;
    const price = alsZahl(guthaben.price) || 0;
    if (!(price > 0)) continue;
    const gesamtwert = gesamtWert(guthaben);
    if (!(gesamtwert > 0)) continue;
    if (!later(guthaben)) continue; // laeuft im Zeitraum ab -> Einsatz ist Restverwertung, kostet nichts
    const used = (pre.cu[guthaben.id]?.amt || 0) + (ergebnis.usedCredit[guthaben.id]?.amt || 0);
    const kosten = used * (price / gesamtwert);
    cash += kosten;
    vorhandenKosten += kosten;
  }

  const credits = st0.credits.map((guthaben) => {
    const total = gesamtWert(guthaben);
    const used = (pre.cu[guthaben.id]?.amt || 0) + (ergebnis.usedCredit[guthaben.id]?.amt || 0);
    const cnt = (pre.cu[guthaben.id]?.cnt || 0) + (ergebnis.usedCredit[guthaben.id]?.cnt || 0);
    // Kaufbares Guthaben, das NICHT gekauft wird (nichts eingesetzt), ist kein
    // Bestand: es zaehlt weder zum Restguthaben noch zum Verfall.
    const kaufNichtGekauft = guthaben.erwerb === "kauf" && (alsZahl(guthaben.price) || 0) > 0 && used <= 0.005;
    let lost = 0,
      keep = 0;

    if (kaufNichtGekauft) {
      keep = 0;
      lost = 0;
    } else if (guthaben.kind === "voucher") {
      const left = gutscheinzahl(guthaben) - cnt;
      lost += cnt * +guthaben.value - used;
      if (later(guthaben)) {
        keep = left * +guthaben.value;
      } else {
        lost += left * +guthaben.value;
      }
    } else {
      const rest = Math.max(0, total - used);
      if (later(guthaben)) {
        keep = rest;
      } else {
        lost = rest;
      }
    }

    return {
      c: guthaben,
      total,
      used,
      lost: Math.max(0, lost),
      keep,
      cnt,
      futVal: keep * fut(guthaben),
      price: alsZahl(guthaben.price) || 0,
      kauf: guthaben.erwerb === "kauf",
      bought: guthaben.erwerb === "kauf" && (alsZahl(guthaben.price) || 0) > 0 && used > 0.005,
    };
  });

  const actions = st0.actions
    .filter((a) => (a.type || "pct") === "pct")
    .map((a) => ({ a, used: (pre.au[a.id] || 0) + (ergebnis.usedAct[a.id] || 0) }));

  const bonuses = st0.actions
    .filter((a) => a.type === "first")
    .map((aktion) => {
      const bonus = pre.bon[aktion.id]
        ? {
            got: pre.bon[aktion.id].got,
            used: pre.bon[aktion.id].used + (ergebnis.usedCredit["bonus_" + aktion.id]?.amt || 0),
            date: pre.bon[aktion.id].date,
          }
        : ergebnis.bonus[aktion.id] || { got: 0, used: 0 };

      const rest = Math.max(0, bonus.got - bonus.used);
      const ok = !aktion.rewardTo || zeitpunkt(aktion.rewardTo) > zeitpunkt(last);
      return {
        a: aktion,
        got: bonus.got,
        used: bonus.used,
        date: bonus.date,
        keep: ok ? rest : 0,
        lost: ok ? 0 : rest,
      };
    });

  if (!days.length) return { empty: true };
  const subs = days.flatMap((z) => z.subs);
  const subRows = (st0.subs || []).map((sb) => ({ sb, terms: subs.filter((z) => z.sb.id === sb.id) }));
  return {
    days,
    cash,
    base,
    credits,
    actions,
    bonuses,
    subs,
    subRows,
    fees: subs.reduce((t, z) => t + z.fee, 0),
    kwh,
    warn: ergebnis.warn,
    last,
    ref: ergebnis.ref,
    vorhandenKosten,
  };
}

function splitSessions(
  menge: number,
  stopps: number,
  acts: RabattNutzung[],
  maxKwh: number,
  first: ErsterVorgang | null,
): Sitzung[] {
  // konkrete Ladestopps: erster Ladevorgang und Aktions-Stopps zuerst, Rest gleichmäßig
  const teile: Sitzung[] = [];
  if (first && first.kwh > 1e-6) {
    teile.push({ kwh: first.kwh, first, fixed: true });
    menge -= first.kwh;
  }
  for (const z of acts) for (let q = 0; q < z.m; q++) teile.push({ kwh: z.h / z.m, act: z.a });
  let rest = menge - acts.reduce((t, z) => t + z.h, 0);
  const free = stopps - teile.length;
  for (let q = 0; q < free; q++) teile.push({ kwh: 0 });
  // Rest zuerst auf Stopps ohne Aktion, dann auffüllen
  const plain = teile.filter((z) => !z.act && !z.fixed);
  if (plain.length) {
    const each = Math.min(maxKwh, rest / plain.length);
    plain.forEach((z) => (z.kwh = each));
    rest -= each * plain.length;
  }

  for (const z of teile) {
    if (rest <= 1e-9) break;
    if (z.fixed) continue;
    const add = Math.min(maxKwh - z.kwh, rest);
    z.kwh += add;
    rest -= add;
  }

  return teile.filter((z) => z.kwh > 1e-6);
}

const gerundet = (v: number) => Math.round(v * 10) / 10;

function fmtD(s: string) {
  const [, m, d] = s.split("-");
  return `${d}.${m}.`;
}

export { solvePlan, applyFixed };
