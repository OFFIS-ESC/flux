// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Aus Grundriss, Raumhöhen, Fenstern und Dachangaben wird ein räumliches Modell des Hauses. Hier entsteht nur die Geometrie,
// gezeichnet wird sie in Haus3D.tsx. Was fehlt oder angenommen ist, steht in `hinweise`, damit niemand eine Annahme für
// eine Messung hält. Grenzen: ein Dach über dem obersten Geschoss, keine Gauben, Anbauten bekommen ein flaches Dach.

import C from "clipper-lib";
import { RICHTUNGEN, azimutVon } from "./huelle";
import { deckung, flaecheVon, rahmen, schildPlatz, wandTeile, type PlanRaum, type Punkt } from "./grundriss";
import { ARTEN, wertText, type Anlage, type Teil } from "./modell";

export type P3 = [number, number, number]; // x nach rechts im Plan, Höhe, y nach unten im Plan. Alles in Metern
export type FlaechenTyp = "wand" | "innen" | "schnitt" | "dach" | "flachdach" | "boden" | "unten" | "fenster" | "tuer";
export interface Flaeche3D { art: FlaechenTyp; punkte: P3[]; loecher?: P3[][]; kalt?: boolean; angenommen?: boolean }
export interface Schild { text: string; ort: P3 }
// fehlt: Ohne diese Angabe fehlt etwas im Bild. angenommen: FLUX hat einen üblichen Wert eingesetzt. ziel: wo man es einträgt.
export interface Hinweis3D { art: "fehlt" | "angenommen"; text: string; ziel: "haus" | "raeume" | "grundriss" | "dach" }
export interface Modell3D { flaechen: Flaeche3D[]; schilder: Schild[]; hinweise: Hinweis3D[]; geschosse: string[]; mitte: P3; radius: number; nord: Punkt; dach: { form: string; neigung: number; abgeleitet: boolean } | null }

const FOLGE = ["keller", "eg", "og1", "og2", "og3", "dach"], RAUMHOEHE = 2.5, DECKE = 0.3, DICK = 0.18, S = 1000; // Clipper rechnet mit ganzen Millimetern
type Flaechig = { aussen: Punkt[]; loecher: Punkt[][] };
type Pfad = Array<{ X: number; Y: number }>;
const hin = (p: Punkt[]): Pfad => { const q = p.map(([x, y]) => ({ X: Math.round(x * S), Y: Math.round(y * S) })); return C.Clipper.Orientation(q) ? q : q.reverse(); }, her = (p: Pfad): Punkt[] => p.map((q) => [q.X / S, q.Y / S]), pfade = (l: Flaechig[]): Pfad[] => l.flatMap((f) => [hin(f.aussen), ...f.loecher.map((x) => hin(x).reverse())]);
function rechne(op: number, a: Pfad[], b: Pfad[] = []): Flaechig[] { if (!a.length) return []; const c = new C.Clipper(), t = new C.PolyTree(), n = C.PolyFillType.pftNonZero; c.AddPaths(a, C.PolyType.ptSubject, true); if (b.length) c.AddPaths(b, C.PolyType.ptClip, true); c.Execute(op, t, n, n); return C.JS.PolyTreeToExPolygons(t).map((x) => ({ aussen: her(x.outer), loecher: x.holes.map(her) })); }
function versetzt(a: Pfad[], m: number): Pfad[] { if (!a.length || !m) return a; const o = new C.ClipperOffset(3), r: Pfad[] = []; o.AddPaths(a, C.JoinType.jtMiter, C.EndType.etClosedPolygon); o.Execute(r, m * S); return r; }
const ohne = (a: Flaechig[], b: Flaechig[]) => rechne(C.ClipType.ctDifference, pfade(a), pfade(b)).filter((x) => versetzt([hin(x.aussen)], -0.05).length), schnitt = (a: Flaechig[], b: Punkt[]) => (b.length < 3 ? [] : rechne(C.ClipType.ctIntersection, pfade(a), [hin(b)]));
// Räume zu einer Fläche verbinden: Die Lücken der Innenwände schließen sich, außen kommt die Wand dazu.
function umriss(raeume: PlanRaum[], wand: number): Flaechig[] { const a = Math.max(0.2, wand); return rechne(C.ClipType.ctUnion, versetzt(versetzt(raeume.map((r) => hin(r.punkte)), a), wand - a)); }

const mittel = (l: number[]): number | null => { if (!l.length) return null; const s = [...l].sort((a, b) => a - b); return s[Math.floor((s.length - 1) / 2)]; }, zahl = (v: unknown, a: number, b: number): number | null => (typeof v === "number" && v >= a && v <= b ? v : null);
const liste = (l: string[]) => (l.length > 3 ? `${l.slice(0, 3).join(", ")} und ${l.length - 3} weiteren` : l.join(", ")), winkelAb = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

// Dachform aus den Dachflächen der Räume lesen: eine Richtung ist ein Pultdach, zwei gegenüberliegende ein Satteldach.
function ausFlaechen(raeume: Teil[], drehung: number): { form: string; neigung: number; azimut: number } | null {
  const l = raeume.flatMap((t) => t.flaechen ?? []).filter((f) => f.art === "dach" && (f.neigung ?? 0) >= 1 && (f.neigung ?? 0) < 80 && azimutVon(f, drehung) != null); if (!l.length) return null;
  const neigung = mittel(l.map((f) => f.neigung!))!, r = new Map<number, number>(); for (const f of l) { const a = Math.round(azimutVon(f, drehung)! / 45) % 8; r.set(a, (r.get(a) ?? 0) + (f.m2 ?? 1)); }
  const haupt = [...r].sort((a, b) => b[1] - a[1])[0][0], azimut = azimutVon(l.find((f) => Math.round(azimutVon(f, drehung)! / 45) % 8 === haupt)!, drehung)!;
  return { form: r.size > 2 ? "walm" : r.size === 2 || neigung >= 20 ? "sattel" : "pult", neigung, azimut };
}

// Das Modell aufbauen. `nur`: allein dieses Geschoss in voller Höhe, ohne Decke und Dach, sodass man von oben in die Räume sieht.
export function baueModell(a: Anlage, nur?: string): Modell3D {
  const flaechen: Flaeche3D[] = [], schilder: Schild[] = [], hinweise: Hinweis3D[] = [], g = a.gebaeude, drehung = zahl(g.drehung, -360, 360) ?? 0, plan = a.plan, nw = ((plan?.nord ?? 0) * Math.PI) / 180, nord: Punkt = [Math.sin(nw), -Math.cos(nw)];
  const teile = a.teile.filter((t) => t.art === "raum" && t.status === "betrieb"), von = new Map(teile.map((t) => [t.id, t])), name = (x: string) => wertText(ARTEN.raum.felder[0], x), plus = (art: Hinweis3D["art"], ziel: Hinweis3D["ziel"], text: string) => hinweise.push({ art, ziel, text });
  const alle = FOLGE.map((geschoss) => ({ geschoss, raeume: plan?.stockwerke.find((s) => s.geschoss === geschoss)?.raeume.filter((r) => von.get(r.raum)?.werte.geschoss === geschoss) ?? [] })).filter((s) => s.raeume.length), leer: Modell3D = { flaechen, schilder, hinweise, geschosse: alle.map((s) => s.geschoss), mitte: [0, 0, 0], radius: 10, nord, dach: null };
  if (!teile.length) { plus("fehlt", "raeume", "Es sind noch keine Räume eingetragen."); return leer; }
  const ohneStock = teile.filter((t) => !FOLGE.includes(String(t.werte.geschoss))); if (ohneStock.length) plus("fehlt", "raeume", `Das Geschoss fehlt bei ${liste(ohneStock.map((t) => t.name))}.`);
  if (!alle.length) { plus("fehlt", "grundriss", "Im Grundriss ist noch kein Raum gezeichnet. Daraus entstehen die Wände."); return leer; }
  const gezeichnet = new Set(alle.flatMap((s) => s.raeume.map((r) => r.raum))), fehlen = teile.filter((t) => !gezeichnet.has(t.id) && !ohneStock.includes(t)); if (fehlen.length) plus("fehlt", "grundriss", `Noch nicht im Grundriss gezeichnet: ${liste(fehlen.map((t) => t.name))}.`);
  if ((g.keller === "kalt" || g.keller === "warm") && !alle.some((s) => s.geschoss === "keller")) plus("fehlt", "grundriss", "Der Keller ist nicht gezeichnet.");
  const voll = alle.filter((s) => s.geschoss !== "keller" && s.geschoss !== "dach").length, soll = zahl(g.vollgeschosse, 1, 9); if (soll && voll < soll) plus("fehlt", "grundriss", `Eingetragen sind ${soll} Vollgeschosse, gezeichnet ${voll === 1 ? "ist eins" : `sind ${voll}`}.`);

  const wand = (plan!.wand ?? 0) / 100, ohneHoehe: string[] = [];
  const stock = alle.map((s, i) => {
    const t = s.raeume.map((r) => von.get(r.raum)!), h = t.flatMap((x) => { const w = zahl(x.werte.hoehe, 1.5, 12); if (w == null) ohneHoehe.push(x.name); return w == null ? [] : [w]; }), waende = t.flatMap((x) => (x.flaechen ?? []).filter((f) => f.art === "wand").flatMap((f) => zahl(f.hoehe, 0.2, 14) ?? []));
    const raum = h.length ? Math.max(...h) : RAUMHOEHE, oben = !alle[i + 1], w = mittel(waende), hoehe = !oben && w != null && w >= raum ? w : raum + DECKE;
    return { ...s, hoehe, traufe: waende.length ? Math.min(...waende) : null, tief: h.length ? Math.min(...h) : RAUMHOEHE, aussen: umriss(s.raeume, wand), z: 0 };
  });
  const null0 = Math.max(0, stock.findIndex((s) => s.geschoss !== "keller")); let z = 0; for (const s of stock.slice(null0)) { s.z = z; z += s.hoehe; } z = 0; for (const s of stock.slice(0, null0).reverse()) { z -= s.hoehe; s.z = z; }
  if (ohneHoehe.length) plus("angenommen", "raeume", `Die Raumhöhe fehlt bei ${liste(ohneHoehe)}. Gezeichnet ist ${String(RAUMHOEHE).replace(".", ",")} m.`);
  stock.forEach((s, i) => { const u = stock[i - 1]; if (!u) return; if (FOLGE.indexOf(s.geschoss) - FOLGE.indexOf(u.geschoss) > 1 && s.geschoss !== "dach") plus("fehlt", "grundriss", `Zwischen ${name(u.geschoss)} und ${name(s.geschoss)} fehlt ein Geschoss.`); if (deckung(s.raeume.map((r) => r.punkte), u.raeume.map((r) => r.punkte)) < 0.6) plus("fehlt", "grundriss", `${name(u.geschoss)} und ${name(s.geschoss)} liegen nicht übereinander. Richte sie im Grundriss aus.`); });

  // ---- Dach: Form, Neigung und Richtung ----
  const top = stock.at(-1)!, dg = top.geschoss === "dach", abgel = ausFlaechen(top.raeume.map((r) => von.get(r.raum)!), drehung), gewaehlt = typeof g.dachform === "string" && g.dachform !== "?" ? g.dachform : null, form = gewaehlt ?? abgel?.form ?? (g.dach === "flach" && !dg ? "flach" : "sattel"), sicherForm = !!gewaehlt || !!abgel || (g.dach === "flach" && !dg);
  const passt = abgel && abgel.form === form, neigungAn = zahl(g.dachneigung, 0.5, 75) ?? (passt ? abgel.neigung : null), neigung = neigungAn ?? (form === "pult" ? 10 : 35), box = rahmen(top.aussen.map((x) => x.aussen))!;
  if (!sicherForm) plus("fehlt", "dach", "Die Dachform fehlt. Gezeichnet ist ein Satteldach.");
  const schraeg = form !== "flach", i0 = RICHTUNGEN.findIndex(([r]) => r === g.dachrichtung), azimutAn = i0 >= 0 ? i0 * 45 + drehung : passt ? abgel.azimut : null;
  // Hausachse: die längste Außenwand. Das Dach richtet sich nach ihr, auch wenn nur „Südwesten“ bekannt ist.
  let achse = 0, lang = 0; for (const f of top.aussen) f.aussen.forEach((p, i, l) => { const q = l[(i + 1) % l.length], n = Math.hypot(q[0] - p[0], q[1] - p[1]); if (n > lang + 0.01) { lang = n; achse = (Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI; } });
  const wunsch = azimutAn != null ? azimutAn + (plan!.nord ?? 0) - 90 : null, kandidaten = [0, 90, 180, 270].map((x) => achse + x), quer = box.b >= box.h ? 90 : 0, grad = wunsch != null ? (() => { const k = kandidaten.sort((x, y) => winkelAb(x, wunsch) - winkelAb(y, wunsch))[0]; return winkelAb(k, wunsch) <= 30 ? k : wunsch; })() : kandidaten.sort((x, y) => winkelAb(x, quer) - winkelAb(y, quer))[0];
  if (schraeg && neigungAn == null) plus("angenommen", "dach", `Die Dachneigung fehlt. Gezeichnet sind ${neigung}°.`); if ((form === "pult" || form === "sattel") && azimutAn == null) plus("angenommen", "dach", form === "pult" ? "Es fehlt, wohin das Pultdach abfällt." : "Es fehlt, wohin die Dachflächen zeigen. Der First läuft im Bild entlang der langen Hausseite.");
  const ux = Math.cos((grad * Math.PI) / 180), uy = Math.sin((grad * Math.PI) / 180), uv = ([x, y]: Punkt): Punkt => [x * ux + y * uy, y * ux - x * uy], xy = ([u, v]: Punkt): Punkt => [u * ux - v * uy, u * uy + v * ux];
  const knie = zahl(g.kniestock, 0, 400); if (dg && schraeg && knie == null && top.traufe == null) plus("angenommen", "dach", "Der Kniestock im Dachgeschoss fehlt. Gezeichnet sind 80 cm.");
  const traufe = top.z + (!schraeg ? top.hoehe : dg ? (knie != null ? knie / 100 : top.traufe ?? 0.8) : top.traufe ?? top.tief + DECKE), steil = Math.tan((neigung * Math.PI) / 180), eck = top.aussen.flatMap((f) => f.aussen.map(uv)), rand = { u0: Math.min(...eck.map((e) => e[0])), u1: Math.max(...eck.map((e) => e[0])), v0: Math.min(...eck.map((e) => e[1])), v1: Math.max(...eck.map((e) => e[1])) };
  // Jede Dachfläche steigt von ihrer Traufe an. Das Dach ist überall die niedrigste davon.
  const ebenen: Array<(q: Punkt) => number> = form === "pult" ? [([u]) => rand.u1 - u] : [([u]) => rand.u1 - u, ([u]) => u - rand.u0, ...(form === "walm" ? [([, v]: Punkt) => rand.v1 - v, ([, v]: Punkt) => v - rand.v0] : [])], hoeheUv = (q: Punkt) => traufe + steil * Math.min(...ebenen.map((e) => e(q))), dachH = (p: Punkt) => (schraeg ? hoeheUv(uv(p)) : traufe);

  // ---- Flächen ----
  const eben = (l: Flaechig[], h: number, art: FlaechenTyp, x: Partial<Flaeche3D> = {}) => { for (const f of l) flaechen.push({ art, punkte: f.aussen.map(([p, q]): P3 => [p, h, q]), ...(f.loecher.length ? { loecher: f.loecher.map((o) => o.map(([p, q]): P3 => [p, h, q])) } : {}), ...x }); };
  const mantel = (l: Flaechig[], unten: number, oben: (p: Punkt) => number, art: FlaechenTyp, teilen = false, x: Partial<Flaeche3D> = {}) => { for (const f of l) for (const ring of [f.aussen, ...f.loecher]) ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length], n = Math.hypot(q[0] - p[0], q[1] - p[1]); if (n < 0.005) return;
    // Knicke der Oberkante, zum Beispiel am First: überall dort, wo zwei Dachflächen gleich hoch sind.
    const t = [0, 1]; if (teilen) for (let m = 0; m < ebenen.length; m++) for (let k = 0; k < m; k++) { const A = uv(p), B = uv(q), d0 = ebenen[m](A) - ebenen[k](A), d1 = ebenen[m](B) - ebenen[k](B); if (d0 * d1 < 0) t.push(d0 / (d0 - d1)); }
    const pkt = [...new Set(t)].sort((x, y) => x - y).map((s): Punkt => [p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s]); flaechen.push({ art, ...x, punkte: [[p[0], unten, p[1]], [q[0], unten, q[1]], ...pkt.reverse().map((e): P3 => [e[0], Math.max(unten, oben(e)), e[1]])] }); }); };

  const offen = !!nur && stock.some((s) => s.geschoss === nur), sicht = stock.filter((s, i) => (offen ? s.geschoss === nur : i >= null0));
  // Eine Fläche unter dem Dach in Stücke teilen, je Dachfläche eines, und auf deren Höhe heben.
  const unterDach = (l: Flaechig[], dick: number, art: FlaechenTyp, x: Partial<Flaeche3D> = {}) => { const gross = 500; ebenen.forEach((e, i) => { let p: Punkt[] = [[rand.u0 - gross, rand.v0 - gross], [rand.u1 + gross, rand.v0 - gross], [rand.u1 + gross, rand.v1 + gross], [rand.u0 - gross, rand.v1 + gross]]; for (const o of ebenen) if (o !== ebenen[i]) { const d = (q: Punkt) => o(q) - e(q); p = p.flatMap((q, k) => { const n = p[(k + 1) % p.length], a0 = d(q), a1 = d(n), s: Punkt[] = a0 >= 0 ? [q] : []; if (a0 * a1 < 0) s.push([q[0] + ((n[0] - q[0]) * a0) / (a0 - a1), q[1] + ((n[1] - q[1]) * a0) / (a0 - a1)]); return s; }); }
    for (const f of schnitt(l, p.map(xy))) { const auf = (r: Punkt[]) => r.map((q): P3 => [q[0], traufe + steil * e(uv(q)) + dick, q[1]]); flaechen.push({ art, punkte: auf(f.aussen), ...(f.loecher.length ? { loecher: f.loecher.map(auf) } : {}), ...x }); } }); };
  const fenster = teile.reduce((n, t) => n + (t.flaechen ?? []).reduce((k, f) => k + (f.oeffnungen ?? []).filter((o) => o.breite && o.hoehe).length, 0), 0); const platzlos: string[] = [];
  for (const s of sicht) {
    const i = stock.indexOf(s), ueber = offen ? undefined : stock[i + 1], oben = s.z + s.hoehe, mitDach = s === top, hoch = (p: Punkt) => (mitDach ? dachH(p) : oben);
    mantel(s.aussen, s.z, hoch, "wand", mitDach && schraeg); const unter = sicht[sicht.indexOf(s) - 1]; if (unter) eben(ohne(s.aussen, unter.aussen), s.z, "unten"); if (ueber) eben(ohne(s.aussen, ueber.aussen), oben, "flachdach");
    if (offen) { const innenwand = ohne(s.aussen, rechne(C.ClipType.ctUnion, s.raeume.map((r) => hin(r.punkte)))); if (mitDach && schraeg) unterDach(innenwand, 0, "schnitt"); else eben(innenwand, oben, "schnitt");
      for (const r of s.raeume) { const t = von.get(r.raum)!, f = [{ aussen: r.punkte, loecher: [] }], k = schildPlatz(r.punkte); mantel(f, s.z, hoch, "innen", mitDach && schraeg); eben(f, s.z + 0.03, "boden", { kalt: t.werte.unbeheizt === true }); schilder.push({ text: t.name, ort: [k.x, s.z + 0.1, k.y] }); } }
    // Fenster und Türen: Breite, Höhe und Himmelsrichtung stehen beim Raum. Wo sie in der Wand sitzen, weiß FLUX nicht, sie stehen gleichmäßig verteilt.
    const stuecke = wandTeile(s.raeume, new Set()).filter((w) => w.art === "aussen").map((w) => { const l = Math.hypot(w.bis[0] - w.von[0], w.bis[1] - w.von[1]), ex = (w.bis[0] - w.von[0]) / l, ey = (w.bis[1] - w.von[1]) / l, p = s.raeume.find((r) => r.raum === w.raum)!.punkte, dreh = p.reduce((n, [x, y], k) => { const [c, d] = p[(k + 1) % p.length]; return n + x * d - c * y; }, 0) > 0 ? 1 : -1, nx = ey * dreh, ny = -ex * dreh; return { ...w, l, ex, ey, nx, ny, azimut: (Math.atan2(nx, -ny) * 180) / Math.PI - (plan!.nord ?? 0), rein: [] as Array<{ b: number; h: number; art: "fenster" | "tuer" }>, frei: l - 0.1 }; });
    for (const r of s.raeume) { const t = von.get(r.raum)!; for (const f of t.flaechen ?? []) { const oe = (f.oeffnungen ?? []).flatMap((o) => (o.breite && o.hoehe ? Array.from({ length: Math.min(20, o.anzahl ?? 1) }, () => ({ b: o.breite!, h: o.hoehe!, art: o.art })) : [])); if (!oe.length) continue; const az = azimutVon(f, drehung);
      if (f.art === "wand" && f.grenzt === "aussen" && az != null) for (const o of oe.sort((x, y) => y.b - x.b)) { const w = stuecke.filter((x) => x.raum === r.raum && winkelAb(x.azimut, az) <= 30 && x.frei >= o.b * 0.7).sort((x, y) => y.frei - x.frei)[0]; if (!w) { if (!platzlos.includes(t.name)) platzlos.push(t.name); continue; } w.rein.push({ ...o, b: Math.min(o.b, w.frei) }); w.frei -= o.b + 0.1; }
      if (f.art === "dach" && mitDach && schraeg) { const k = schildPlatz(r.punkte), [u0, v0] = uv([k.x, k.y]), n = oe.length, hierE = ebenen.indexOf(ebenen.reduce((x, y) => (y([u0, v0]) < x([u0, v0]) ? y : x)));
        // Auf welcher Dachfläche? Nach der Himmelsrichtung, sonst dort, wo der Raum liegt. Reicht er über den First, rückt das Fenster auf die richtige Seite.
        const zeigt = [0, 180, 90, 270].map((x) => grad + x + 90 - (plan!.nord ?? 0)), e = az == null ? hierE : ebenen.map((_, x) => x).sort((x, y) => winkelAb(zeigt[x], az) - winkelAb(zeigt[y], az))[0], u = e === hierE || e > 1 ? u0 : e === 0 ? rand.u0 * 0.25 + rand.u1 * 0.75 : rand.u0 * 0.75 + rand.u1 * 0.25, v = e === hierE || e < 2 ? v0 : e === 2 ? rand.v0 * 0.2 + rand.v1 * 0.8 : rand.v0 * 0.8 + rand.v1 * 0.2;
        oe.forEach((o, j) => { const tief = (o.h / 2) * Math.cos((neigung * Math.PI) / 180), neben = (j - (n - 1) / 2) * (o.b + 0.3), [x, y] = e < 2 ? [u, v + neben] : [u + neben, v], [a1, b1] = e < 2 ? [tief, o.b / 2] : [o.b / 2, tief], quad: Punkt[] = [[x - a1, y - b1], [x + a1, y - b1], [x + a1, y + b1], [x - a1, y + b1]]; flaechen.push({ art: "fenster", punkte: quad.map((q): P3 => { const [x, y] = xy(q); return [x, traufe + steil * ebenen[e](q) + DICK + 0.04, y]; }) }); }); } } }
    for (const w of stuecke) { const summe = w.rein.reduce((n, o) => n + o.b, 0), luecke = (w.l - summe) / (w.rein.length + 1); let pos = luecke; const ort = (d: number, vor: number): Punkt => [w.von[0] + w.ex * d + w.nx * vor, w.von[1] + w.ey * d + w.ny * vor];
      for (const o of w.rein) { const da = pos, p = ort(da, wand + 0.02), q = ort(da + o.b, wand + 0.02); pos += o.b + luecke; const decke = Math.min(hoch(p), hoch(q)) - 0.12, unten = s.z + (o.art === "tuer" || o.h >= 1.9 ? 0.05 : Math.max(0.3, 2.2 - o.h)), y0 = Math.max(s.z + 0.05, Math.min(unten, decke - o.h)), y1 = Math.min(y0 + o.h, decke); if (y1 - y0 <= 0.1) continue;
        // Sieht man von oben in die Räume, gehört das Fenster auch auf die Innenseite der Wand.
        for (const [c, d] of offen ? [[p, q], [ort(da, -0.02), ort(da + o.b, -0.02)]] : [[p, q]]) flaechen.push({ art: o.art, punkte: [[c[0], y0, c[1]], [d[0], y0, d[1]], [d[0], y1, d[1]], [c[0], y1, c[1]]] }); } }
  }
  if (!offen) {
    if (!schraeg) eben(top.aussen, traufe, "flachdach");
    else { const ueb = (zahl(g.dachueberstand, 0, 300) ?? 40) / 100, flaeche = rechne(C.ClipType.ctUnion, versetzt(pfade(top.aussen), ueb)), x: Partial<Flaeche3D> = sicherForm ? {} : { angenommen: true };
      unterDach(flaeche, DICK, "dach", x);
      for (const f of flaeche) for (const ring of [f.aussen, ...f.loecher]) ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length], t = [0, 1]; for (let m = 0; m < ebenen.length; m++) for (let k = 0; k < m; k++) { const A = uv(p), B = uv(q), d0 = ebenen[m](A) - ebenen[k](A), d1 = ebenen[m](B) - ebenen[k](B); if (d0 * d1 < 0) t.push(d0 / (d0 - d1)); } const l = t.sort((a1, b1) => a1 - b1).map((s): Punkt => [p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s]); flaechen.push({ art: "dach", ...x, punkte: [...l.map((e): P3 => [e[0], dachH(e), e[1]]), ...l.reverse().map((e): P3 => [e[0], dachH(e) + DICK, e[1]])] }); }); }
  }
  if (!fenster) plus("fehlt", "raeume", "Fenster und Türen fehlen. Trage sie bei den Außenwänden der Räume ein."); else if (platzlos.length) plus("fehlt", "raeume", `Fenster passen nicht zu den gezeichneten Wänden bei ${liste(platzlos)}. Prüfe Himmelsrichtung und Breite.`);
  const r = rahmen(sicht.flatMap((s) => s.aussen.map((f) => f.aussen)))!, ys = flaechen.flatMap((f) => f.punkte.map((p) => p[1])), y0 = Math.min(...ys), y1 = Math.max(...ys);
  return { flaechen, schilder, hinweise, geschosse: alle.map((s) => s.geschoss), mitte: [r.x + r.b / 2, (y0 + y1) / 2, r.y + r.h / 2], radius: Math.hypot(r.b, r.h, y1 - y0) / 2, nord, dach: { form, neigung: schraeg ? neigung : 0, abgeleitet: !gewaehlt && !!abgel } };
}
// Gibt es genug für ein Bild? Dafür muss mindestens ein Raum gezeichnet sein.
export const zeichenbar = (a: Anlage): boolean => !!a.plan?.stockwerke.some((s) => s.raeume.some((r) => flaecheVon(r.punkte) > 0.2 && a.teile.some((t) => t.id === r.raum && t.werte.geschoss === s.geschoss)));
