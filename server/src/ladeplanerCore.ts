// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.
//
// Optimierungskern des Ladeplaners (MILP). Dieser Kern ist bewusst
// framework-unabhaengig und erwartet lediglich ein Objekt `LP` mit einer
// synchronen Methode `Solve(model)`, die ein Modell im javascript-lp-solver-
// Format entgegennimmt und `{ feasible, result, [variablenname]: wert }`
// zurueckgibt. In FLUX wird dafuer der vorhandene HiGHS-Solver verwendet
// (siehe ladeplaner.ts). Die Logik ist absichtlich unveraendert gehalten,
// damit das Ergebnis exakt dem urspruenglichen Planer entspricht.
/* eslint-disable */
// @ts-nocheck

// ---- Optimierungskern (framework-unabhaengig, mit node testbar) ----
const D = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};

const inWin = (date, from, to) => (!from || D(date) >= D(from)) && (!to || D(date) <= D(to));

function demandKwh(d, st) {
  return d.mode === "km" ? (d.km * st.cons) / 100 : +d.kwh;
}

function priceOn(p, date) {
  for (const s of p.specials || []) if (s.price !== "" && s.price != null && inWin(date, s.from, s.to)) return +s.price;
  return +p.price;
}

function solveCore(st, LP) {
  const M = +st.maxKwh || 60;
  const lam = +st.lambda / 100;
  const pen = (+st.stopCost || 0) + 0.01;
  const dem = st.demands
    .filter((d) => d.date && demandKwh(d, st) > 0)
    .map((d) => ({ ...d, e: demandKwh(d, st) }))
    .sort((a, b) => D(a.date) - D(b.date));
  const last = st._last;
  const prov = Object.fromEntries(st.providers.map((p) => [p.id, p]));
  const model = { optimize: "obj", opType: "min", constraints: {}, variables: {}, ints: {} };
  const C = model.constraints;
  const V = model.variables;
  const con = (n, o) => {
    C[n] = o;
  };
  const later = (c) => !c.to || D(c.to) > D(last);
  const ref =
    st.refPrice !== "" && st.refPrice != null && +st.refPrice > 0
      ? +st.refPrice
      : Math.min(...st.providers.map((p) => +p.price));
  // Bezahltes, bereits vorhandenes Guthaben ist ein wiederverwendbarer
  // Vermoegenswert: sein Einsatz "kostet" den bezahlten Preis je Einheit
  // (Preis / Gesamtwert). Es wird daher nur genutzt, wenn Laden sonst teurer
  // waere als dieser Preis; andernfalls bleibt es (es laeuft Jahre, also ueber
  // den Planungszeitraum hinaus) fuer kuenftige Szenarien erhalten. Laeuft es
  // dagegen im Zeitraum ab, hat es keinen Zukunftswert und wird grenzkostenfrei
  // verwertet. Kaufbares Guthaben (erwerb='kauf') wird separat ueber die
  // Kaufentscheidung bepreist und behaelt die bisherige lambda-Heuristik.
  const gesamtWert = (c) => (c.kind === "voucher" ? +c.value * Math.max(1, +c.count || 1) : +c.value);
  const preisJeEinheit = (c) => {
    if (c.erwerb === "kauf") return null;
    const p = +c.price || 0;
    const tv = gesamtWert(c);
    return p > 0 && tv > 0 ? p / tv : null;
  };

  const fut = (c) => {
    if (!later(c)) return 0;
    const pu = preisJeEinheit(c);
    return pu != null ? pu : lam * Math.min(1, ref / (+prov[c.provider]?.price || ref));
  };

  const warn = [];
  if (!dem.length) return { days: [], cash: 0, usedCredit: {}, usedAct: {}, bonus: {}, warn, fut, later, ref };
  // Abos beim selben Anbieter wie ein Startbonus: Abo-Beginn außen durchprobieren (schneller und exakt)
  if (!st._fixB) {
    const subOk = (sb, d) =>
      !(sb.activeTo && D(d.date) <= D(sb.activeTo)) &&
      !(sb.from && D(d.date) < D(sb.from)) &&
      !(sb.to && D(d.date) > D(sb.to));

    const en = (st.subs || [])
      .filter(
        (sb) =>
          prov[sb.provider] &&
          sb.price !== "" &&
          sb.price != null &&
          st.actions.some((a) => a.type === "first" && a.provider === sb.provider),
      )
      .map((sb) => ({
        id: sb.id,
        opts: [-1, ...dem.map((d, k) => (subOk(sb, d) ? k : null)).filter((k) => k !== null)],
      }));

    if (en.length) {
      let combos = [{}];
      for (const e of en) {
        const nx = [];
        for (const c of combos) for (const o of e.opts) nx.push({ ...c, [e.id]: o });
        combos = nx;
        if (combos.length > 60) break;
      }

      // zuerst Relaxierung (schnell) als untere Schranke, dann nur aussichtsreiche Varianten exakt lösen
      const cand = combos
        .slice(0, 60)
        .map((c) => ({ c, lb: solveCore({ ...st, _fixB: c, _relax: true }, LP) }))
        .filter((z) => z.lb !== null)
        .sort((a, b) => a.lb - b.lb);

      let best = null;
      for (const z of cand) {
        if (best && z.lb >= best.objVal - 1e-6) break;
        const r = solveCore({ ...st, _fixB: z.c }, LP);
        if (!r.infeasible && (!best || r.objVal < best.objVal - 1e-9)) best = r;
      }

      return best || { infeasible: true, warn };
    }
  }

  const addM = (s, n) => {
    const [y, m, d] = s.split("-").map(Number);
    return Date.UTC(y, m - 1 + n, d);
  };
  const subValid = (sb) => prov[sb.provider] && sb.price !== "" && sb.price != null && !isNaN(+sb.price);
  const fixedAbo = {};
  for (const sb of st.subs || []) {
    if (!subValid(sb)) continue;
    const L = Math.max(1, Math.round(+sb.months || 1));
    const forced = st._fixB && sb.id in st._fixB ? st._fixB[sb.id] : null;
    dem.forEach((d, i) => {
      const fx =
        (sb.activeTo && D(d.date) <= D(sb.activeTo)) ||
        (forced !== null && forced >= 0 && D(dem[forced].date) <= D(d.date) && D(d.date) < addM(dem[forced].date, L));
      if (!fx) return;
      const delta = Math.max(0, priceOn(prov[sb.provider], d.date) - +sb.price);
      const key = `${i}_${sb.provider}`;
      if (!fixedAbo[key] || fixedAbo[key].delta < delta) fixedAbo[key] = { sb, delta };
    });
  }

  const eff = (i, p) => priceOn(p, dem[i].date) - (fixedAbo[`${i}_${p.id}`]?.delta || 0);
  dem.forEach((d, i) => {
    const S = Math.max(1, +d.stops || Math.ceil(d.e / M));
    if (S * M < d.e - 1e-9) warn.push(`${fmtD(d.date)}: ${S} Stopp(s) × ${M} kWh reichen nicht für ${r1(d.e)} kWh.`);
    d.S = S;
    con(`dem${i}`, { equal: d.e });
    con(`stops${i}`, { max: S });
    const allowed = st.providers.filter((p) => !(d.off || []).includes(p.id));
    if (!allowed.length) warn.push(`${fmtD(d.date)}: kein Anbieter ausgewählt.`);
    for (const p of allowed) {
      const j = p.id;
      const pr = eff(i, p);
      const k = `${i}_${j}`;
      V[`x_${k}`] = { obj: pr, [`dem${i}`]: 1, [`cap${k}`]: 1, [`net${k}`]: -pr, [`hx${k}`]: -1 };
      V[`n_${k}`] = { obj: pen, [`cap${k}`]: -M, [`stops${i}`]: 1, [`dc${k}`]: -1, [`vc${k}`]: -1 };
      model.ints[`n_${k}`] = 1;
      for (const a of st.actions) {
        if (a.type === "cb" && a.provider === j && inWin(d.date, a.from, a.to)) V[`x_${k}`].obj -= +a.rate || 0;
      }
      con(`cap${k}`, { max: 0 });
      con(`net${k}`, { max: 0 });
      con(`hx${k}`, { max: 0 });
      con(`dc${k}`, { max: 0 });
      con(`vc${k}`, { max: 0 });
      for (const a of st.actions) {
        if ((a.type || "pct") !== "pct" || a.provider !== j || !inWin(d.date, a.from, a.to) || !(+a.uses > 0)) continue;
        const r = +a.pct / 100;
        const cap = Math.min(M, +a.capKwh || M);
        const ka = `${i}_${a.id}`;
        V[`h_${ka}`] = { obj: -r * pr, [`net${k}`]: r * pr, [`hx${k}`]: 1, [`hc${ka}`]: 1 };
        V[`m_${ka}`] = { [`hc${ka}`]: -cap, [`dc${k}`]: 1, [`au${a.id}`]: 1 };
        model.ints[`m_${ka}`] = 1;
        con(`hc${ka}`, { max: 0 });
        con(`au${a.id}`, { max: +a.uses });
      }

      for (const c of st.credits) {
        if (c.provider !== j || !inWin(d.date, c.from, c.to) || !(+c.value > 0)) continue;
        // Gratis-Guthaben (kein bezahlter Preis) erhaelt einen winzigen Vorrang,
        // damit es immer vor bezahltem Guthaben aufgebraucht wird. Bezahltes
        // Guthaben traegt ueber fut() seinen realen Preis je Einheit.
        const gratis = !(+c.price > 0);
        const kc = `${i}_${c.id}`;
        const cost = -1 + fut(c) - (gratis ? 1e-4 : 0);
        if (c.kind === "voucher") {
          V[`u_${kc}`] = { obj: cost, [`net${k}`]: 1, [`uc${kc}`]: 1 };
          V[`k_${kc}`] = { [`uc${kc}`]: -+c.value, [`vc${k}`]: 1, [`vu${c.id}`]: 1 };
          model.ints[`k_${kc}`] = 1;
          con(`uc${kc}`, { max: 0 });
          con(`vu${c.id}`, { max: Math.max(1, +c.count || 1) });
        } else {
          V[`u_${kc}`] = { obj: cost, [`net${k}`]: 1, [`cr${c.id}`]: 1 };
          con(`cr${c.id}`, { max: +c.value });
        }
      }
    }
  });

  // ---- Abo-Tarife: Grundgebühr je Laufzeit, reduzierter kWh-Preis solange aktiv ----
  const aboInfo = {};
  const subStarts = [];
  let fixedFee = 0;
  for (const sb of st.subs || []) {
    const j = sb.provider;
    const p = prov[j];
    if (!p || sb.price === "" || sb.price == null || isNaN(+sb.price)) continue;
    const L = Math.max(1, Math.round(+sb.months || 1));
    const fee = (+sb.fee || 0) * L;
    const forced = st._fixB && sb.id in st._fixB ? st._fixB[sb.id] : null;
    const inForced = (d) =>
      forced !== null && forced >= 0 && D(dem[forced].date) <= D(d.date) && D(d.date) < addM(dem[forced].date, L);
    const isFixed = (d) => (sb.activeTo && D(d.date) <= D(sb.activeTo)) || inForced(d);
    const starts = [];
    if (forced !== null) {
      if (forced >= 0) {
        subStarts.push({ k: forced, sb, L, fee, forced: true });
        fixedFee += fee + 0.001 * (dem.length - forced);
      }
    } else {
      dem.forEach((d, k) => {
        if (isFixed(d) || (sb.from && D(d.date) < D(sb.from)) || (sb.to && D(d.date) > D(sb.to))) return;
        starts.push(k);
        V[`b_${k}_${sb.id}`] = { obj: fee + 0.001 * (dem.length - k) };
        model.ints[`b_${k}_${sb.id}`] = 1;
        subStarts.push({ k, sb, L, fee });
      });
    }

    dem.forEach((d, i) => {
      const kx = `${i}_${j}`;
      if (!V[`x_${kx}`]) return;
      const fixed = isFixed(d);
      if (fixed) return;
      const delta = Math.max(0, eff(i, p) - +sb.price);
      if (delta <= 1e-9) return;
      const cov = fixed ? [] : starts.filter((k) => D(dem[k].date) <= D(d.date) && D(d.date) < addM(dem[k].date, L));
      if (!fixed && !cov.length) return;
      const BIG = Math.min(M * d.S, d.e);
      const an = `a_${i}_${sb.id}`;
      V[an] = { obj: -delta, [`net${kx}`]: delta, [`ax${kx}`]: 1 };
      if (!aboInfo[kx]) {
        aboInfo[kx] = [];
        con(`ax${kx}`, { max: 0 });
        V[`x_${kx}`][`ax${kx}`] = -1;
      }

      if (!fixed) {
        con(`ab${i}_${sb.id}`, { max: 0 });
        V[an][`ab${i}_${sb.id}`] = 1;
        con(`cv${i}_${sb.id}`, { max: 1 });
        for (const k of cov) {
          V[`b_${k}_${sb.id}`][`ab${i}_${sb.id}`] = -BIG;
          V[`b_${k}_${sb.id}`][`cv${i}_${sb.id}`] = 1;
        }
      }

      aboInfo[kx].push({ sb, delta, cov: cov.map((k) => `b_${k}_${sb.id}`), fixed, an });
    });
  }

  const futTo = (to, j) => (!to || D(to) > D(last) ? lam * Math.min(1, ref / (+prov[j]?.price || ref)) : 0);
  for (const a of st.actions.filter((a) => a.type === "first")) {
    const j = a.provider;
    const p = prov[j];
    if (!p) continue;
    const idx = dem.map((d, i) => i).filter((i) => V[`x_${i}_${j}`]);
    const tiers = (a.tiers || []).filter((t) => +t.reward > 0).sort((x, y) => x.min - y.min);
    const R = Math.max(0, ...tiers.map((t) => +t.reward));
    const fr = -1 + futTo(a.rewardTo, j);
    con(`fs${a.id}`, { max: 1 });
    con(`rw${a.id}`, { max: 0 });
    idx.forEach((i, pos) => {
      const d = dem[i];
      const k = `${i}_${j}`;
      const ka = `${i}_${a.id}`;
      const pr = eff(i, p);
      const before = idx.slice(0, pos + 1);
      V[`f_${ka}`] = { [`fs${a.id}`]: 1, [`fn${ka}`]: 1, [`fy${ka}`]: -M, [`fz${ka}`]: -1 };
      model.ints[`f_${ka}`] = 1;
      con(`fn${ka}`, { max: 0 });
      V[`n_${k}`][`fn${ka}`] = -1;
      con(`fo${ka}`, { max: 0 });
      V[`n_${k}`][`fo${ka}`] = 1;
      for (const i2 of before) V[`f_${i2}_${a.id}`][`fo${ka}`] = -d.S;
      V[`y_${ka}`] = { [`fy${ka}`]: 1, [`fyx${ka}`]: 1 };
      con(`fy${ka}`, { max: 0 });
      con(`fyx${ka}`, { max: 0 });
      con(`fz${ka}`, { max: 0 });
      V[`x_${k}`][`fyx${ka}`] = -1;
      // erster Ladevorgang belegt einen eigenen Stopp
      con(`fr${ka}`, { max: 0 });
      V[`x_${k}`][`fr${ka}`] = 1;
      V[`y_${ka}`][`fr${ka}`] = -1;
      V[`n_${k}`][`fr${ka}`] = -M;
      V[`f_${ka}`][`fr${ka}`] = M;
      const ab = aboInfo[k] || [];
      if (ab.length) {
        con(`ayy${ka}`, { max: 0 });
        V[`y_${ka}`][`ayy${ka}`] = -1;
      }

      for (const z of ab) {
        const ay = `ay_${ka}_${z.sb.id}`;
        V[ay] = { [`ayy${ka}`]: 1, [`aya${ka}_${z.sb.id}`]: 1, [`ayf${ka}_${z.sb.id}`]: -1 };
        con(`aya${ka}_${z.sb.id}`, { max: 0 });
        V[z.an][`aya${ka}_${z.sb.id}`] = -1;
        V[`y_${ka}`][`ayf${ka}_${z.sb.id}`] = 1;
        if (z.fixed) {
          con(`ayf${ka}_${z.sb.id}`, { max: 0 });
        } else {
          con(`ayf${ka}_${z.sb.id}`, { max: M });
          for (const b of z.cov) V[b][`ayf${ka}_${z.sb.id}`] = M;
        }
      }

      if (inWin(d.date, a.from, a.to)) {
        tiers.forEach((t, l) => {
          const z = `z_${ka}_${l}`;
          V[z] = { [`fz${ka}`]: 1, [`ft${ka}_${l}`]: +t.min > 0 ? +t.min + 0.01 : 0, [`rw${a.id}`]: -+t.reward };
          model.ints[z] = 1;
          con(`ft${ka}_${l}`, { max: 0 });
          V[`y_${ka}`][`ft${ka}_${l}`] = -pr;
          for (const zz of ab) V[`ay_${ka}_${zz.sb.id}`][`ft${ka}_${l}`] = zz.delta;
        });
      }

      if (R > 0 && (!a.rewardTo || D(d.date) <= D(a.rewardTo))) {
        V[`r_${ka}`] = { obj: fr, [`net${k}`]: 1, [`rw${a.id}`]: 1, [`ru${ka}`]: 1, [`rt${ka}`]: 1 };
        con(`ru${ka}`, { max: 0 });
        V[`x_${k}`][`ru${ka}`] = -pr;
        V[`y_${ka}`][`ru${ka}`] = pr;
        for (const zz of ab) {
          V[zz.an][`ru${ka}`] = zz.delta;
          V[`ay_${ka}_${zz.sb.id}`][`ru${ka}`] = -zz.delta;
        }
        con(`rt${ka}`, { max: 0 });
        for (const i2 of before) V[`f_${i2}_${a.id}`][`rt${ka}`] = -R;
      }
    });
  }

  // ---- Guthaben/Gutscheine werden automatisch in zeitlicher Reihenfolge verrechnet (nicht aufsparbar) ----
  for (const p of st.providers) {
    const j = p.id;
    // Kaufbares Guthaben (erwerb='kauf' mit Kaufpreis) wird NICHT automatisch greedy
    // verrechnet, sondern als Kaufentscheidung optimal eingesetzt (s. u.). Bereits
    // vorhandenes Guthaben (auch vergünstigt gekauftes) folgt dem auto-Flag.
    const istKauf = (c: any) => c.erwerb === "kauf" && +c.price > 0;
    const pools = st.credits.filter(
      (c) => c.provider === j && c.kind !== "voucher" && c.auto !== false && +c.value > 0 && !istKauf(c),
    );
    const vouch = st.credits.filter(
      (c) => c.provider === j && c.kind === "voucher" && c.auto !== false && +c.value > 0 && !istKauf(c),
    );
    if (!pools.length && !vouch.length) continue;
    dem.forEach((d, i) => {
      const k = `${i}_${j}`;
      if (!V[`x_${k}`]) return;
      const pv = pools.filter((c) => V[`u_${i}_${c.id}`]);
      const vv = vouch.filter((c) => V[`k_${i}_${c.id}`]);
      const pr = eff(i, p);
      if (pv.length) {
        const B = pv.reduce((t, c) => t + +c.value, 0);
        const BIG = Math.max(B, pr * d.e) + 1;
        const w = `wa_${k}`;
        V[w] = {};
        model.ints[w] = 1;
        // (1) entweder deckt das Guthaben den Restbetrag ganz ...
        con(`pa1${k}`, { max: 0 });
        V[w][`pa1${k}`] = -BIG;
        V[`x_${k}`][`pa1${k}`] = pr;
        for (const z of aboInfo[k] || []) V[z.an][`pa1${k}`] = -z.delta;
        for (const a of st.actions) {
          if (a.provider !== j) continue;
          if (V[`h_${i}_${a.id}`]) V[`h_${i}_${a.id}`][`pa1${k}`] = -(+a.pct / 100) * pr;
          if (V[`r_${i}_${a.id}`]) V[`r_${i}_${a.id}`][`pa1${k}`] = -1;
        }

        for (const c of st.credits) if (c.provider === j && V[`u_${i}_${c.id}`]) V[`u_${i}_${c.id}`][`pa1${k}`] = -1;
        // (2) ... oder es ist danach aufgebraucht
        con(`pa2${k}`, { max: BIG - B });
        V[w][`pa2${k}`] = BIG;
        for (const c of pv) {
          dem.forEach((d2, i2) => {
            if (i2 <= i && V[`u_${i2}_${c.id}`]) V[`u_${i2}_${c.id}`][`pa2${k}`] = -1;
          });
        }
      }

      if (vv.length) {
        const K = vv.reduce((t, c) => t + Math.max(1, +c.count || 1), 0);
        const BIG = Math.max(K, d.S) + 1;
        const w = `wv_${k}`;
        V[w] = {};
        model.ints[w] = 1;
        con(`pv1${k}`, { max: 0 });
        V[w][`pv1${k}`] = -BIG;
        V[`n_${k}`][`pv1${k}`] = 1;
        for (const c of vv) V[`k_${i}_${c.id}`][`pv1${k}`] = -1;
        con(`pv2${k}`, { max: BIG - K });
        V[w][`pv2${k}`] = BIG;
        for (const c of vv) {
          dem.forEach((d2, i2) => {
            if (i2 <= i && V[`k_${i2}_${c.id}`]) V[`k_${i2}_${c.id}`][`pv2${k}`] = -1;
          });
        }
      }
    });
  }

  // Startbonus: nach dem ersten Ladevorgang ebenfalls automatisch verrechnen
  for (const a of st.actions.filter((a) => a.type === "first")) {
    const j = a.provider;
    const p = prov[j];
    if (!p) continue;
    const tiers = (a.tiers || []).filter((t) => +t.reward > 0).sort((x, y) => x.min - y.min);
    const R = Math.max(0, ...tiers.map((t) => +t.reward));
    if (!(R > 0)) continue;
    dem.forEach((d, i) => {
      const k = `${i}_${j}`;
      const ka = `${i}_${a.id}`;
      if (!V[`r_${ka}`]) return;
      const pr = eff(i, p);
      const BIG = Math.max(R, pr * d.e) + 1;
      const w = `wr_${ka}`;
      V[w] = {};
      model.ints[w] = 1;
      con(`pr1${ka}`, { max: 0 });
      V[w][`pr1${ka}`] = -BIG;
      V[`x_${k}`][`pr1${ka}`] = pr;
      V[`y_${ka}`][`pr1${ka}`] = -pr;
      for (const z of aboInfo[k] || []) {
        V[z.an][`pr1${ka}`] = -z.delta;
        if (V[`ay_${ka}_${z.sb.id}`]) V[`ay_${ka}_${z.sb.id}`][`pr1${ka}`] = z.delta;
      }
      for (const b of st.actions) {
        if (b.provider === j && V[`h_${i}_${b.id}`]) V[`h_${i}_${b.id}`][`pr1${ka}`] = -(+b.pct / 100) * pr;
      }
      for (const c of st.credits) if (c.provider === j && V[`u_${i}_${c.id}`]) V[`u_${i}_${c.id}`][`pr1${ka}`] = -1;
      V[`r_${ka}`][`pr1${ka}`] = -1;
      con(`pr2${ka}`, { max: BIG });
      V[w][`pr2${ka}`] = BIG;
      dem.forEach((d2, i2) => {
        if (i2 > i) return;
        tiers.forEach((t, l) => {
          const z = `z_${i2}_${a.id}_${l}`;
          if (V[z]) V[z][`pr2${ka}`] = +t.reward;
        });
        if (V[`r_${i2}_${a.id}`]) V[`r_${i2}_${a.id}`][`pr2${ka}`] = -1;
      });
    });
  }

  // ---- Bezahltes Ladeguthaben: Kaufentscheidung (binär) ----
  // Guthaben mit Kaufpreis > 0 ist nur nutzbar, wenn der Planer es "kauft";
  // der Kaufpreis fließt dann als echte Ausgabe in die Zielfunktion ein. Ohne
  // Kaufpreis bleibt es bereits vorhandenes/kostenloses Guthaben (wie bisher).
  for (const c of st.credits) {
    const price = +c.price || 0;
    if (c.erwerb !== "kauf" || !(price > 0) || !(+c.value > 0)) continue;
    const capName = c.kind === "voucher" ? `vu${c.id}` : `cr${c.id}`;
    if (!C[capName]) continue; // im Planungszeitraum ohnehin nicht einsetzbar
    const cap = c.kind === "voucher" ? Math.max(1, +c.count || 1) : +c.value;
    const b = `bc_${c.id}`;
    V[b] = { obj: price, [`bl_${c.id}`]: 1, [capName]: -cap };
    model.ints[b] = 1;
    con(`bl_${c.id}`, { max: 1 });
    C[capName] = { max: 0 };
  }

  if (st._relax) {
    model.ints = {};
    const rr = LP.Solve(model);
    return rr.feasible ? (+rr.result || 0) + fixedFee : null;
  }

  const res = LP.Solve(model);
  if (!res.feasible) return { infeasible: true, warn };
  const g = (n) => +(res[n] || 0);

  // Ergebnis aufbereiten
  let cash = 0;
  const usedCredit = {};
  const usedAct = {};
  const bonus = {};
  const days = dem.map((d, i) => {
    const legs = [];
    for (const p of st.providers) {
      const k = `${i}_${p.id}`;
      const x = g(`x_${k}`);
      const n = Math.round(g(`n_${k}`));
      if (x < 1e-6) continue;
      const pr0 = priceOn(p, d.date);
      const fa = fixedAbo[k];
      const abo = [
        ...(fa && fa.delta > 0 ? [{ sb: fa.sb, kwh: x, save: x * fa.delta, delta: fa.delta }] : []),
        ...(aboInfo[k] || []).map((z) => ({ sb: z.sb, kwh: g(z.an), save: g(z.an) * z.delta, delta: z.delta })),
      ].filter((z) => z.kwh > 1e-6);
      const aboSave = abo.reduce((t, z) => t + z.save, 0);
      const pr = pr0 - aboSave / x;
      let disc = 0;
      const acts = [];
      for (const a of st.actions.filter((a) => a.provider === p.id)) {
        const ka = `${i}_${a.id}`;
        const m = Math.round(g(`m_${ka}`));
        const h = g(`h_${ka}`);
        if (h > 1e-6 && m > 0) {
          const v = (h * pr * a.pct) / 100;
          disc += v;
          acts.push({ a, m, h, v });
          usedAct[a.id] = (usedAct[a.id] || 0) + m;
        }
      }

      const crs = [];
      for (const c of st.credits.filter((c) => c.provider === p.id)) {
        const kc = `${i}_${c.id}`;
        const u = g(`u_${kc}`);
        if (u > 1e-6) {
          const kk = c.kind === "voucher" ? Math.round(g(`k_${kc}`)) : 0;
          crs.push({ c, u, k: kk });
          usedCredit[c.id] = usedCredit[c.id] || { amt: 0, cnt: 0 };
          usedCredit[c.id].amt += u;
          usedCredit[c.id].cnt += kk;
        }
      }

      let cb = 0;
      let first = null;
      let rew = [];
      for (const a of st.actions.filter((a) => a.provider === p.id)) {
        const ka = `${i}_${a.id}`;
        if (a.type === "cb" && inWin(d.date, a.from, a.to)) cb += x * (+a.rate || 0);
        if (a.type === "first") {
          if (Math.round(g(`f_${ka}`)) === 1) {
            const tiers = (a.tiers || []).filter((t) => +t.reward > 0).sort((x, y) => x.min - y.min);
            const tier = tiers.find((t, l) => Math.round(g(`z_${ka}_${l}`)) === 1);
            const got = tier ? +tier.reward : 0;
            const y = g(`y_${ka}`);
            const ays = (aboInfo[k] || []).reduce((t, z) => t + g(`ay_${ka}_${z.sb.id}`) * z.delta, 0);
            first = {
              a,
              kwh: y,
              cost: y * (pr0 - (fa?.delta || 0)) - ays,
              got,
              tierMin: tier ? +tier.min : null,
              cbFirst: st.actions
                .filter((c) => c.type === "cb" && c.provider === p.id && inWin(d.date, c.from, c.to))
                .reduce((s, c) => s + y * (+c.rate || 0), 0),
            };

            bonus[a.id] = bonus[a.id] || { got: 0, used: 0, date: d.date };
            bonus[a.id].got += got;
            bonus[a.id].date = d.date;
          }

          const r = g(`r_${ka}`);
          if (r > 1e-6) {
            rew.push({ a, u: r });
            bonus[a.id] = bonus[a.id] || { got: 0, used: 0 };
            bonus[a.id].used += r;
          }
        }
      }

      const gross = x * pr;
      const pay = Math.max(0, gross - disc - crs.reduce((s, z) => s + z.u, 0) - rew.reduce((s, z) => s + z.u, 0));
      cash += pay - cb;
      legs.push({
        p,
        x,
        n,
        pr,
        pr0,
        abo,
        gross,
        disc,
        acts,
        crs,
        rew,
        cb,
        first,
        pay: pay - cb,
        sessions: splitSessions(x, n, acts, M, first),
      });
    }

    const subs = subStarts
      .filter((z) => z.k === i && (z.forced || Math.round(g(`b_${z.k}_${z.sb.id}`)) === 1))
      .map((z) => {
        const e = new Date(addM(d.date, z.L));
        e.setUTCDate(e.getUTCDate() - 1);
        return { sb: z.sb, fee: z.fee, L: z.L, from: d.date, to: e.toISOString().slice(0, 10) };
      });

    const fees = subs.reduce((t, z) => t + z.fee, 0);
    cash += fees;
    return { d, legs, subs, pay: legs.reduce((s, l) => s + l.pay, 0) + fees };
  });

  // Kaufpreis gekauften (bezahlten) Guthabens als echte Ausgabe aufschlagen.
  for (const c of st.credits) {
    const price = +c.price || 0;
    if (c.erwerb === "kauf" && price > 0 && g(`bc_${c.id}`) > 0.5) cash += price;
  }
  return { days, cash, usedCredit, usedAct, bonus, warn, fut, later, ref, objVal: (+res.result || 0) + fixedFee };
}

// ---- bereits getätigte Ladevorgänge vorab verbuchen ----
function applyFixed(st0) {
  const st = JSON.parse(JSON.stringify(st0));
  const prov = Object.fromEntries(st.providers.map((p) => [p.id, p]));
  const cred = Object.fromEntries(st.credits.map((c) => [c.id, c]));
  const fx = {};
  const cu = {};
  const au = {};
  const bon = {};
  const done = {};
  const num = (v) => v !== "" && v != null && !isNaN(+v);
  const list = [];
  st.demands.forEach((d) =>
    (d.done || []).forEach((s) => {
      if (d.date && +s.kwh > 0 && prov[s.provider]) list.push({ d, s });
    }),
  );

  list.sort((a, b) => D(a.d.date) - D(b.d.date));
  for (const { d, s } of list) {
    const p = prov[s.provider];
    const kwh = +s.kwh;
    const pr = num(s.price) ? +s.price : priceOn(p, d.date);
    const gross = kwh * pr;
    let disc = 0,
      act = null;
    if (s.action) {
      const a = st.actions.find((a) => a.id === s.action);
      if (a && (a.type || "pct") === "pct" && +a.uses > 0) {
        disc = (+a.pct / 100) * Math.min(kwh, +a.capKwh || Infinity) * pr;
        a.uses = +a.uses - 1;
        au[a.id] = (au[a.id] || 0) + 1;
        act = a;
      }
    }

    const net = gross - disc;
    let first = null;
    for (const a of st.actions.filter((a) => a.type === "first" && a.provider === p.id && !done[a.id])) {
      done[a.id] = 1;
      let got = 0,
        tierMin = null;

      if (inWin(d.date, a.from, a.to)) {
        for (const t of (a.tiers || []).filter((t) => +t.reward > 0).sort((x, y) => x.min - y.min)) {
          if (gross >= +t.min) {
            got = +t.reward;
            tierMin = +t.min;
          }
        }
      }

      bon[a.id] = { got, used: 0, date: d.date };
      first = { a, kwh, cost: gross, got, tierMin, cbFirst: 0 };
    }

    let crUse = null;
    const lim = num(s.amt) ? +s.amt : Infinity;
    if (s.credit && s.credit.startsWith("bonus:")) {
      const id = s.credit.slice(6);
      const b = bon[id];
      if (b && first?.a.id !== id) {
        const u = Math.max(0, Math.min(b.got - b.used, net, lim));
        b.used += u;
        crUse = { kind: "bonus", a: st.actions.find((a) => a.id === id), u };
      }
    } else if (s.credit && cred[s.credit] && cred[s.credit].provider === p.id) {
      const c = cred[s.credit];
      const z = (cu[c.id] = cu[c.id] || { amt: 0, cnt: 0 });
      if (c.kind === "voucher") {
        if (Math.max(1, +c.count || 1) - z.cnt > 0) {
          const u = Math.max(0, Math.min(+c.value, net, lim));
          z.amt += u;
          z.cnt += 1;
          crUse = { kind: "credit", c, u, k: 1 };
        }
      } else {
        const u = Math.max(0, Math.min(+c.value - z.amt, net, lim));
        z.amt += u;
        crUse = { kind: "credit", c, u, k: 0 };
      }
    }

    const cb = st.actions
      .filter((a) => a.type === "cb" && a.provider === p.id && inWin(d.date, a.from, a.to))
      .reduce((t, a) => t + kwh * (+a.rate || 0), 0);
    if (first) first.cbFirst = cb;
    const pay = Math.max(0, net - (crUse?.u || 0)) - cb;
    (fx[d.id] = fx[d.id] || []).push({
      fixed: true,
      p,
      x: kwh,
      n: 1,
      pr,
      gross,
      disc,
      cb,
      pay,
      first,
      crs: crUse?.kind === "credit" ? [{ c: crUse.c, u: crUse.u, k: crUse.k }] : [],
      rew: crUse?.kind === "bonus" ? [{ a: crUse.a, u: crUse.u }] : [],
      sessions: [{ kwh, act, first, done: true }],
    });
  }

  // Rest für den Optimierer
  st.credits = st.credits.map((c) => {
    const z = cu[c.id];
    if (!z) return c;
    // Bereits (teilweise) genutztes Guthaben wurde in der Vergangenheit erworben:
    // der Rest ist damit bereits bezahlt (price: 0, keine erneute Kaufentscheidung).
    return c.kind === "voucher"
      ? {
          ...c,
          price: 0,
          count: Math.max(0, Math.max(1, +c.count || 1) - z.cnt),
          value: Math.max(1, +c.count || 1) - z.cnt > 0 ? c.value : 0,
        }
      : { ...c, price: 0, value: Math.max(0, +c.value - z.amt) };
  });

  for (const a of st.actions.filter((a) => a.type === "first" && done[a.id])) {
    const b = bon[a.id];
    st.credits.push({
      id: "bonus_" + a.id,
      provider: a.provider,
      name: a.name,
      kind: "pool",
      value: Math.max(0, b.got - b.used),
      count: 1,
      from: b.date,
      to: a.rewardTo || "",
      synthetic: a.id,
    });
  }

  st.actions = st.actions.filter((a) => !(a.type === "first" && done[a.id]));
  st.demands = st.demands.map((d) => {
    const f = fx[d.id];
    if (!f) return d;
    const sum = f.reduce((t, l) => t + l.x, 0);
    const e = demandKwh(d, st);
    if (!d.planRest) return { ...d, mode: "kwh", kwh: 0 };
    return {
      ...d,
      mode: "kwh",
      kwh: Math.max(0, e - sum),
      stops: num(d.stops) ? Math.max(1, +d.stops - f.length) : "",
    };
  });

  return { st, fx, cu, au, bon };
}

function solvePlan(st0, LP) {
  const dates = st0.demands
    .filter((d) => d.date)
    .map((d) => d.date)
    .sort((a, b) => D(a) - D(b));
  if (!dates.length) return { empty: true };
  const last = dates[dates.length - 1];
  const pre = applyFixed(st0);
  const st = pre.st;
  st._last = last;
  const r = solveCore(st, LP);
  if (r.infeasible) return r;
  const { fut, later } = r;
  const days = [];
  let base = 0;
  let kwh = 0;
  let cash = r.cash;
  for (const d0 of [...st0.demands].filter((d) => d.date).sort((a, b) => D(a.date) - D(b.date))) {
    const fixed = pre.fx[d0.id] || [];
    const pl = r.days.find((z) => z.d.id === d0.id);
    const legs = [...fixed, ...(pl ? pl.legs : [])];
    if (!legs.length && !(pl?.subs || []).length) continue;
    const e = legs.reduce((t, l) => t + l.x, 0);
    const prices = st0.providers.filter((p) => !(d0.off || []).includes(p.id)).map((p) => priceOn(p, d0.date));
    base += (prices.length ? Math.min(...prices) : 0) * e;
    kwh += e;
    for (const l of fixed) cash += l.pay;
    const subs = pl?.subs || [];
    days.push({
      d: { ...d0, e },
      legs,
      subs,
      pay: legs.reduce((t, l) => t + l.pay, 0) + subs.reduce((t, z) => t + z.fee, 0),
      done: fixed.length > 0 && !pl,
      partial: fixed.length > 0 && !!pl,
    });
  }

  // Bezahltes, vorhandenes Guthaben: als echtes Geld zaehlt nur der tatsaechlich
  // eingesetzte Anteil zu seinem bezahlten Preis je Einheit. Nicht genutztes
  // Guthaben bleibt ein Vermoegenswert fuer kuenftige Szenarien und wird NICHT
  // belastet – der Solver setzt es ohnehin nur ein, wenn Laden sonst teurer
  // waere als dieser Preis (siehe fut()/preisJeEinheit in solveCore).
  let vorhandenKosten = 0;
  for (const c of st0.credits) {
    if (c.erwerb === "kauf") continue;
    const price = +c.price || 0;
    if (!(price > 0)) continue;
    const tv = c.kind === "voucher" ? +c.value * Math.max(1, +c.count || 1) : +c.value;
    if (!(tv > 0)) continue;
    if (!later(c)) continue; // laeuft im Zeitraum ab -> Einsatz ist Restverwertung, kostet nichts
    const used = (pre.cu[c.id]?.amt || 0) + (r.usedCredit[c.id]?.amt || 0);
    const kosten = used * (price / tv);
    cash += kosten;
    vorhandenKosten += kosten;
  }

  const credits = st0.credits.map((c) => {
    const total = c.kind === "voucher" ? +c.value * Math.max(1, +c.count || 1) : +c.value;
    const used = (pre.cu[c.id]?.amt || 0) + (r.usedCredit[c.id]?.amt || 0);
    const cnt = (pre.cu[c.id]?.cnt || 0) + (r.usedCredit[c.id]?.cnt || 0);
    // Kaufbares Guthaben, das NICHT gekauft wird (nichts eingesetzt), ist kein
    // Bestand: es zaehlt weder zum Restguthaben noch zum Verfall.
    const kaufNichtGekauft = c.erwerb === "kauf" && (+c.price || 0) > 0 && used <= 0.005;
    let lost = 0,
      keep = 0;

    if (kaufNichtGekauft) {
      keep = 0;
      lost = 0;
    } else if (c.kind === "voucher") {
      const left = Math.max(1, +c.count || 1) - cnt;
      lost += cnt * +c.value - used;
      if (later(c)) {
        keep = left * +c.value;
      } else {
        lost += left * +c.value;
      }
    } else {
      const rest = Math.max(0, total - used);
      if (later(c)) {
        keep = rest;
      } else {
        lost = rest;
      }
    }

    return {
      c,
      total,
      used,
      lost: Math.max(0, lost),
      keep,
      cnt,
      futVal: keep * fut(c),
      price: +c.price || 0,
      kauf: c.erwerb === "kauf",
      bought: c.erwerb === "kauf" && (+c.price || 0) > 0 && used > 0.005,
    };
  });

  const actions = st0.actions
    .filter((a) => (a.type || "pct") === "pct")
    .map((a) => ({ a, used: (pre.au[a.id] || 0) + (r.usedAct[a.id] || 0) }));

  const bonuses = st0.actions
    .filter((a) => a.type === "first")
    .map((a) => {
      const b = pre.bon[a.id]
        ? {
            got: pre.bon[a.id].got,
            used: pre.bon[a.id].used + (r.usedCredit["bonus_" + a.id]?.amt || 0),
            date: pre.bon[a.id].date,
          }
        : r.bonus[a.id] || { got: 0, used: 0 };

      const rest = Math.max(0, b.got - b.used);
      const ok = !a.rewardTo || D(a.rewardTo) > D(last);
      return { a, got: b.got, used: b.used, date: b.date, keep: ok ? rest : 0, lost: ok ? 0 : rest };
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
    warn: r.warn,
    last,
    ref: r.ref,
    vorhandenKosten,
  };
}

function splitSessions(x, n, acts, M, first) {
  // konkrete Ladestopps: erster Ladevorgang und Aktions-Stopps zuerst, Rest gleichmäßig
  const s = [];
  if (first && first.kwh > 1e-6) {
    s.push({ kwh: first.kwh, first, fixed: true });
    x -= first.kwh;
  }
  for (const z of acts) for (let q = 0; q < z.m; q++) s.push({ kwh: z.h / z.m, act: z.a });
  let rest = x - acts.reduce((t, z) => t + z.h, 0);
  const free = n - s.length;
  for (let q = 0; q < free; q++) s.push({ kwh: 0 });
  // Rest zuerst auf Stopps ohne Aktion, dann auffüllen
  const plain = s.filter((z) => !z.act && !z.fixed);
  if (plain.length) {
    const each = Math.min(M, rest / plain.length);
    plain.forEach((z) => (z.kwh = each));
    rest -= each * plain.length;
  }

  for (const z of s) {
    if (rest <= 1e-9) break;
    if (z.fixed) continue;
    const add = Math.min(M - z.kwh, rest);
    z.kwh += add;
    rest -= add;
  }

  return s.filter((z) => z.kwh > 1e-6);
}

const r1 = (v) => Math.round(v * 10) / 10;

function fmtD(s) {
  const [y, m, d] = s.split("-");
  return `${d}.${m}.`;
}

export { solvePlan, applyFixed, priceOn, demandKwh };
