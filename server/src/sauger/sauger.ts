// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Saugroboter abfragen und steuern: Zustand, Karte, Start einer Reinigung, Warteschlange, Wochenplan und Aufzeichnung der Fahrten.
import * as db from "../db.js";
import { sendNtfy } from "../notify.js";
import type { SourceConfig } from "../sources.js";
import { urlaubMelder } from "../urlaubMelder.js";
import { aendereConfig, faellig, hausRaeume, iso, ladeConfig, type Auswahl, type Zuordnung } from "./auftraege.js";
import { Cloud, NichtErreichbar, type CloudGeraet, type Konto } from "./cloud.js";
import { liesKarte, liesLauf, liesListe, type Ecke, type RoboKarte, type Zonen } from "./karte.js";
import { ARTEN, BEFEHLE, FEUCHTE, KARTE, WERTE, artVon, fehlerText, hebtAn, lageVon, rohVon, zustandText, type Art, type Befehl, type Lage, type Wertname } from "./protokoll.js";

interface Wartend { auswahl: Auswahl; name: string | null; bis: number }
interface Lauf { start: string; art: Art | null; raeume: string[]; auftrag: string | null; m2: number; minuten: number }
interface Robo {
  cloud: Cloud; schluessel: string; geraet: CloudGeraet | null; geraetAm: number; werte: Partial<Record<Wertname, number>>; genial: boolean; am: number; fehler: string | null; offline: boolean;
  karte: RoboKarte | null; karteAm: number; karteFehler: string | null; roboter: RoboKarte["roboter"]; weg: Ecke[][]; wegAm: number; gesehen: number;
  lauf: Lauf | null; warten: Wartend[]; gestartet: { raeume: string[]; auftrag: string | null; am: number } | null; verlaufAm: number;
}
const robos = new Map<string, Robo>(), clouds = new Map<string, Cloud>(), LAUF = "saugerLauf", PLAN_LIEF = "saugerPlanLief";
const RUHE_MS = 55_000, WARTE_MS = 3 * 3600_000, KARTE_MS = 15 * 60_000, VERLAUF_MS = 6 * 3600_000, ZUSCHAUER_MS = 45_000;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const zeit = (d: Date) => `${iso(d)}T${[d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":")}`;
const merke = <T>(k: string, leer: T): T => { try { return JSON.parse(db.getSettingRaw(k) || "null") ?? leer; } catch { return leer; } };
let quellen: () => SourceConfig[] = () => [];
// Der Abfragetakt reicht die Quellenliste herein, damit dieses Modul nicht von ihm abhängt.
export function setSaugerQuellen(f: () => SourceConfig[]): void { quellen = f; }
const sauger = () => quellen().filter((s) => s.role === "sauger" && s.enabled);

const konto = (s: SourceConfig): Konto => ({ marke: s.saugerMarke === "dreame" ? "dreame" : "mova", region: /^[a-z]{2}$/.test(s.saugerRegion ?? "") ? s.saugerRegion! : "eu", nutzer: (s.saugerNutzer ?? "").trim(), passwort: s.saugerPasswort ?? "" });
// Roboter desselben Kontos teilen sich eine Anmeldung. Geänderte Zugangsdaten ergeben eine neue.
function cloudZu(k: Konto): Cloud { const s = JSON.stringify(k); let c = clouds.get(s); if (!c) clouds.set(s, (c = new Cloud(k))); return c; }
function robo(s: SourceConfig): Robo {
  const k = konto(s), schluessel = JSON.stringify([k, s.saugerDid]); let r = robos.get(s.id);
  if (!r || r.schluessel !== schluessel) { r = { cloud: cloudZu(k), schluessel, geraet: null, geraetAm: 0, werte: {}, genial: false, am: 0, fehler: null, offline: false, karte: null, karteAm: 0, karteFehler: null, roboter: null, weg: [], wegAm: 0, gesehen: 0, lauf: merke<Record<string, Lauf>>(LAUF, {})[s.id] ?? null, warten: [], gestartet: null, verlaufAm: 0 }; robos.set(s.id, r); }
  return r;
}
// Saugroboter eines Kontos auflisten, für die Auswahl beim Anlegen der Quelle.
export const listeGeraete = (s: SourceConfig): Promise<CloudGeraet[]> => cloudZu(konto(s)).geraete();
async function geraet(s: SourceConfig, r: Robo): Promise<CloudGeraet> {
  if (r.geraet && Date.now() - r.geraetAm < 6 * 3600_000) return r.geraet;
  if (!s.saugerDid) throw new Error("Es ist noch kein Roboter ausgewählt. Wähle ihn unter Quellen mit „Roboter suchen“.");
  const g = (await r.cloud.geraete()).find((x) => x.did === s.saugerDid); if (!g) throw new Error("Der ausgewählte Roboter ist in diesem Konto nicht mehr vorhanden.");
  r.geraet = g; r.geraetAm = Date.now(); return g;
}

// ---- Abfrage -----------------------------------------------------------------
async function liesWerte(s: SourceConfig, r: Robo): Promise<void> {
  const g = await geraet(s, r), namen = Object.keys(WERTE) as Wertname[], l = await r.cloud.lies(g, namen.map((n) => WERTE[n])), w: Partial<Record<Wertname, number>> = {};
  for (const n of namen) { const [a, b] = WERTE[n], e = l.find((x) => x.siid === a && x.piid === b); if (e == null) continue; if (n === "automatik") { r.genial = /"k":"SmartHost","v":[1-9]/.test(String(e.value).replace(/\s/g, "")); continue; } const z = Number(e.value); if (Number.isFinite(z)) w[n] = z; }
  if (w.zustand == null && w.akku == null) throw new NichtErreichbar("Der Roboter liefert keine Werte");
  r.werte = w; r.am = Date.now(); r.fehler = null; r.offline = false; verfolge(s, r);
}
// Beginn und Ende einer Fahrt erkennen, auch wenn sie in der App des Herstellers oder am Gerät gestartet wurde.
function verfolge(s: SourceConfig, r: Robo): void {
  const faehrt = (r.werte.aufgabe ?? 0) > 0 && r.werte.aufgabe !== 5 && r.werte.aufgabe !== 27, sichere = () => { const l = merke<Record<string, Lauf>>(LAUF, {}); if (r.lauf) l[s.id] = r.lauf; else delete l[s.id]; db.setSettingRaw(LAUF, JSON.stringify(l)); };
  if (faehrt && !r.lauf) { const von = r.gestartet && Date.now() - r.gestartet.am < 10 * 60_000 ? r.gestartet : null; r.gestartet = null; r.lauf = { start: zeit(new Date(Date.now() - (r.werte.minuten ?? 0) * 60_000)), art: artVon(r.werte.modus, hebt(r)), raeume: von?.raeume ?? [], auftrag: von?.auftrag ?? null, m2: 0, minuten: 0 }; sichere(); }
  if (!r.lauf) return;
  r.lauf.m2 = Math.max(r.lauf.m2, r.werte.flaeche ?? 0); r.lauf.minuten = Math.max(r.lauf.minuten, r.werte.minuten ?? 0);
  if (faehrt) return;
  const { start, art, raeume, auftrag, m2, minuten } = r.lauf; r.lauf = null; sichere(); r.verlaufAm = 0; r.weg = []; r.karteAm = 0;
  if (m2 > 0 || minuten > 0) db.saveReinigung({ quelle: s.id, start, minuten, m2, art, raeume, auftrag, fertig: null });
}
const hebt = (r: Robo): boolean => hebtAn(r.geraet?.modell ?? "", r.werte);

// Reinigungen aus der Cloud ergänzen: was ohne FLUX lief, und ob eine Fahrt zu Ende kam.
async function gleicheVerlaufAb(s: SourceConfig, r: Robo): Promise<void> {
  const letzte = db.letzteReinigung(s.id), ab = letzte ? Math.floor(new Date(letzte).getTime() / 1000) - 86400 : 0, l = await r.cloud.verlauf(r.geraet!, ab, 100);
  for (const e of l) {
    let f: any[]; try { f = JSON.parse(e.history ?? e.value); } catch { continue; } if (!Array.isArray(f)) continue;
    const w = (p: number) => { const x = f.find((y) => y?.piid === p); return x ? x.value ?? x.val : undefined; }, t = Number(w(8)), m2 = Number(w(3)) || 0, minuten = Number(w(2)) || 0; if (!(t > 1e9) || (!m2 && !minuten)) continue;
    const d = new Date(t * 1000), nah = db.getReinigungen(zeit(new Date(d.getTime() - 15 * 60_000)), zeit(new Date(d.getTime() + 15 * 60_000)), s.id).sort((a, b) => Math.abs(new Date(a.start).getTime() - d.getTime()) - Math.abs(new Date(b.start).getTime() - d.getTime()))[0], ende = w(13);
    db.saveReinigung({ ...(nah ?? { quelle: s.id, art: null, raeume: [], auftrag: null, start: zeit(d) }), m2, minuten, fertig: ende == null ? nah?.fertig ?? null : Number(ende) === 1 });
  }
}
// Gespeicherte Karte holen: erst aus dem Kartenverzeichnis, sonst aus der laufenden Karte.
async function holeKarte(r: Robo): Promise<void> {
  const g = r.geraet!, l = await r.cloud.lies(g, [KARTE.liste, KARTE.objekt]), wert = (k: readonly [number, number]) => String(l.find((x) => x.siid === k[0] && x.piid === k[1])?.value ?? ""), name = (t: string) => { try { const j = JSON.parse(t); return String(Array.isArray(j) ? j[0] : j.object_name ?? j.obj_name ?? ""); } catch { return t; } };
  const verz = name(wert(KARTE.liste)); let fehler: unknown = null;
  if (verz) try {
    const v = liesListe((await r.cloud.datei(g, verz.split(",")[0])).toString("utf8"));
    for (const k of v.karten) { const text = k.text ?? (await r.cloud.datei(g, k.objekt!.split(",")[0])).toString("utf8"), karte = liesKarte(text, k.name, k.objekt?.split(",")[1]); if (karte.id === v.aktiv || v.karten.length === 1) { r.karte = karte; return; } }
  } catch (e) { fehler = e; }
  const obj = name(wert(KARTE.objekt)); if (!obj) throw fehler ?? new Error("Der Roboter hat noch keine gespeicherte Karte");
  const [datei, key] = obj.split(","), lauf = liesLauf((await r.cloud.datei(g, datei)).toString("utf8"), key); if (!lauf.gespeichert) throw fehler ?? new Error("Der Roboter hat noch keine gespeicherte Karte");
  r.karte = liesKarte(lauf.gespeichert); r.roboter = lauf.roboter; r.weg = lauf.weg;
}
// Ort und Weg während der Fahrt, nur solange jemand zusieht.
async function holeLauf(r: Robo): Promise<void> {
  const g = r.geraet!, aus = await r.cloud.tue(g, BEFEHLE.karteHolen, [{ piid: 2, value: JSON.stringify({ req_type: 1, frame_type: "I", force_type: 1 }) }]).catch(() => []), w = (p: number) => String(aus.find((x) => x.piid === p)?.value ?? "");
  let text = w(1), key: string | undefined; if (!text) { let o = w(3); if (!o) { const e = await r.cloud.lies(g, [KARTE.objekt]); o = String(e[0]?.value ?? ""); } try { const j = JSON.parse(o); if (Array.isArray(j)) o = String(j[0]); } catch { /* schon der Name */ } if (!o) return; const [d, k] = o.split(","); key = k; text = (await r.cloud.datei(g, d)).toString("utf8"); }
  const l = liesLauf(text, key); r.roboter = l.roboter; r.weg = l.weg;
}
const beschaeftigt = (r: Robo) => (r.werte.aufgabe ?? 0) > 0, belegt = (r: Robo) => beschaeftigt(r) || (r.gestartet != null && Date.now() - r.gestartet.am < 60_000);
class Belegt extends Error {}
// Abfrage im Takt der Quelle. In Ruhe genügt einmal je Minute, das schont die Cloud des Herstellers.
export async function pollSauger(s: SourceConfig, sofort = false): Promise<SaugerStand> {
  const r = robo(s), aktiv = beschaeftigt(r) || r.warten.length > 0 || Date.now() - r.gesehen < ZUSCHAUER_MS || (r.gestartet != null && Date.now() - r.gestartet.am < 120_000);
  if (!sofort && !aktiv && Date.now() - r.am < RUHE_MS && !r.fehler) return stand(s);
  try { await liesWerte(s, r); } catch (e: any) { r.fehler = e?.message ?? String(e); r.offline = e instanceof NichtErreichbar; throw e; }
  if (Date.now() - r.karteAm > (r.karte ? KARTE_MS : 2 * 60_000)) { r.karteAm = Date.now(); try { await holeKarte(r); r.karteFehler = null; } catch (e: any) { r.karteFehler = e?.message ?? String(e); } }
  if (!beschaeftigt(r) && Date.now() - r.verlaufAm > VERLAUF_MS) { r.verlaufAm = Date.now(); await gleicheVerlaufAb(s, r).catch((e) => db.addLog(db.LOG_LEVELS.warn, "sauger", `„${s.label}“: Der Verlauf ließ sich nicht abrufen: ${e?.message ?? e}`)); }
  if (beschaeftigt(r) && Date.now() - r.gesehen < ZUSCHAUER_MS && Date.now() - r.wegAm > 12_000) { r.wegAm = Date.now(); await holeLauf(r).catch(() => {}); }
  await arbeiteAb(s, r); return stand(s);
}

// ---- Zustand für die Oberfläche ------------------------------------------------
export interface SaugerStand {
  id: string; label: string; modell: string; lage: Lage | "offline" | "unbekannt"; text: string; fehler: string | null; hinweis: string | null; akku: number | null; laedt: boolean; art: Art | null; m2: number | null; minuten: number | null;
  auftrag: string | null; raeume: string[]; wartet: string[]; saug: number | null; genial: boolean; am: number; gesamt: { m2: number | null; minuten: number | null; fahrten: number | null }; verschleiss: Partial<Record<Wertname, number>>;
  karte: null | { id: number; am: number; passt: boolean; bereit: boolean }; karteFehler: string | null; geschoss: string | null; erreicht: string[]; gruppen: string[][]; // gruppen: Räume, die für den Roboter ein einziger sind
}
const zuordnung = (id: string, r: Robo): Zuordnung | null => (r.karte ? ladeConfig().karten[id]?.[r.karte.id] ?? null : null);
// Was über einen Roboter bekannt ist, ohne ihn zu fragen.
export function stand(s: SourceConfig): SaugerStand {
  const r = robo(s), w = r.werte, f = fehlerText(w.fehler), z = zuordnung(s.id, r), lage = !r.am ? (r.offline ? "offline" : "unbekannt") : r.fehler ? "offline" : lageVon(w), aktiv = beschaeftigt(r), los = !aktiv && r.gestartet && Date.now() - r.gestartet.am < 60_000 && !r.fehler ? r.gestartet : null, n = (x: number | undefined) => x ?? null, erreicht = z ? [...new Set(Object.values(z.raeume).flat())] : [];
  return { id: s.id, label: s.label, modell: r.geraet?.modell ?? "", lage: los ? "reinigt" : lage, text: los ? "Startet" : lage === "offline" ? "Nicht erreichbar" : lage === "unbekannt" ? r.fehler ? "Keine Verbindung" : "Wird abgefragt" : lage === "pausiert" ? "Pausiert" : zustandText(w.zustand), fehler: r.fehler ?? (f && !f.hinweis && lage === "fehler" ? f.text : null), hinweis: f?.hinweis ? f.text : null, akku: n(w.akku), laedt: w.laden === 1,
    art: artVon(w.modus, hebt(r)), m2: aktiv ? n(w.flaeche) : null, minuten: aktiv ? n(w.minuten) : null, auftrag: r.lauf?.auftrag ?? los?.auftrag ?? null, raeume: r.lauf?.raeume ?? los?.raeume ?? [], wartet: r.warten.map((x) => x.name ?? ARTEN[x.auswahl.art]), saug: n(w.saugstufe), genial: r.genial, am: r.am,
    gesamt: { m2: n(w.gesamtM2), minuten: n(w.gesamtMin), fahrten: n(w.gesamtZahl) }, verschleiss: Object.fromEntries((["buerste", "seitenbuerste", "filter", "sensor", "mopp"] as const).filter((k) => w[k] != null && w[k]! >= 0).map((k) => [k, w[k]])),
    karte: r.karte && { id: r.karte.id, am: r.karteAm, passt: !!z, bereit: erreicht.length > 0 }, karteFehler: r.karte ? null : r.karteFehler, geschoss: z?.geschoss ?? null, erreicht, gruppen: z ? Object.values(z.raeume).filter((l) => l.length > 1) : [] };
}
// Alle eingerichteten Roboter.
export const alleSauger = (): SaugerStand[] => sauger().map(stand);
// Karte eines Roboters. Der Aufruf gilt als Zuschauen: Solange er sich wiederholt, holt FLUX auch Ort und Weg.
export function karteVon(id: string): (Omit<RoboKarte, "zellen"> & { zuordnung: Zuordnung | null }) | null { const s = sauger().find((x) => x.id === id); if (!s) return null; const r = robo(s); r.gesehen = Date.now(); if (!r.karte) return null; const { zellen: _z, ...k } = r.karte; return { ...k, roboter: r.roboter, weg: beschaeftigt(r) ? r.weg : [], zuordnung: zuordnung(id, r) }; }
// Rasterzellen der Karte, für die Suche nach der passenden Lage.
export const rohKarte = (id: string): RoboKarte | null => robos.get(id)?.karte ?? null;
// Zuordnung der aktiven Karte speichern, erst damit lassen sich Räume ansteuern.
export function speichereZuordnung(id: string, z: Zuordnung): boolean { const k = robos.get(id)?.karte; if (!k) return false; const c = ladeConfig(); aendereConfig({ karten: { ...c.karten, [id]: { ...c.karten[id], [k.id]: z } } }); return true; }

// ---- Steuern -------------------------------------------------------------------
export interface Antwort { ok: boolean; text: string; roboter?: string }
async function fahre(s: SourceConfig, r: Robo, abschnitte: number[], a: Auswahl, name: string | null): Promise<void> {
  await liesWerte(s, r); const g = r.geraet!, lage = lageVon(r.werte); if (beschaeftigt(r)) throw new Belegt("Er arbeitet gerade."); if (lage === "fehler") throw new Error(fehlerText(r.werte.fehler)!.text); if ((r.werte.akku ?? 100) < 15 && r.werte.laden !== 1) throw new Error("Der Akku ist zu leer.");
  // Trocknet oder wäscht die Station noch Wischpads, startet reines Saugen sonst nicht.
  if (a.art === "saugen" && (r.werte.zustand === 8 || r.werte.zustand === 9)) { await r.cloud.tue(g, BEFEHLE.stopp); await pause(800); }
  // Zwei Automatiken des Herstellers würden die gewählte Art überstimmen: CleanGenius und die Einstellungen je Raum.
  if (r.genial) await r.cloud.setze(g, [{ siid: 4, piid: 50, value: JSON.stringify({ k: "SmartHost", v: 0 }) }]);
  const extra = await r.cloud.lies(g, [[4, 26], [28, 1]]).catch(() => []); if (extra.some((x) => x.siid === 4 && Number(x.value) === 1)) await r.cloud.setze(g, [{ siid: 4, piid: 26, value: 0 }]);
  const modus = rohVon(a.art, hebt(r), r.werte.modus); if (modus !== r.werte.modus) await r.cloud.setze(g, [{ siid: WERTE.modus[0], piid: WERTE.modus[1], value: modus }]);
  if (a.art !== "saugen" && extra.some((x) => x.siid === 28)) await r.cloud.setze(g, [{ siid: 28, piid: 1, value: FEUCHTE[a.wasser - 1] }]);
  r.gestartet = { raeume: a.raeume, auftrag: name, am: Date.now() };
  try { await r.cloud.tue(g, BEFEHLE.auftrag, [{ piid: 1, value: 18 }, { piid: 10, value: JSON.stringify({ selects: abschnitte.map((n) => [n, a.mal, a.saug, a.wasser, 1]) }) }]); } catch (e) { r.gestartet = null; throw e; }
  db.addLog(db.LOG_LEVELS.info, "sauger", `„${s.label}“: ${ARTEN[a.art]} gestartet${name ? ` (${name})` : ""}.`);
  setTimeout(() => void pollSauger(s, true).catch(() => {}), 4000).unref();
}
const abschnitteFuer = (z: Zuordnung | null, raeume: string[]): number[] => (z ? Object.entries(z.raeume).filter(([, l]) => l.some((x) => raeume.includes(x))).map(([id]) => Number(id)) : []);
// Räume reinigen. FLUX verteilt sie auf die Roboter, die sie laut Zuordnung erreichen. `warten`: einem beschäftigten Roboter als Nächstes geben.
export async function reinige(a: Auswahl, name: string | null = null, warten = false): Promise<Antwort[]> {
  const offen = new Set(a.raeume), out: Antwort[] = [], je: Array<[SourceConfig, string[]]> = [];
  for (const s of sauger()) { const e = new Set(stand(s).erreicht), l = [...offen].filter((x) => e.has(x)); if (l.length) { l.forEach((x) => offen.delete(x)); je.push([s, l]); } }
  await Promise.all(je.map(async ([s, raeume]) => {
    const r = robo(s), w = { ...a, raeume }, gib = (ok: boolean, text: string) => out.push({ ok, text, roboter: s.label });
    const reihe = () => { r.warten.push({ auswahl: w, name, bis: Date.now() + WARTE_MS }); gib(true, "fährt, sobald die laufende Reinigung beendet ist"); }; if (warten && belegt(r)) return reihe();
    try { await fahre(s, r, abschnitteFuer(zuordnung(s.id, r), raeume), w, name); gib(true, "ist gestartet"); } catch (e: any) { if (warten && e instanceof Belegt) reihe(); else gib(false, e?.message ?? String(e)); }
  }));
  if (offen.size) { const n = new Map(hausRaeume().map((x) => [x.id, x.name])); out.push({ ok: false, text: `Kein Roboter erreicht ${[...offen].map((x) => `„${n.get(x) ?? "gelöschter Raum"}“`).join(", ")}. Ordne den Raum unter „Karte“ einem Roboter zu.` }); }
  return out;
}
async function arbeiteAb(s: SourceConfig, r: Robo): Promise<void> {
  while (r.warten.length && !belegt(r)) { const w = r.warten.shift()!; if (Date.now() > w.bis) { melde(`„${s.label}“: „${w.name ?? ARTEN[w.auswahl.art]}“ entfällt, der Roboter war zu lange beschäftigt.`); continue; } try { await fahre(s, r, abschnitteFuer(zuordnung(s.id, r), w.auswahl.raeume), w.auswahl, w.name); return; } catch (e: any) { melde(`„${s.label}“: „${w.name ?? ARTEN[w.auswahl.art]}“ startet nicht. ${e?.message ?? e}`); } }
}
const melde = (text: string) => { db.addLog(db.LOG_LEVELS.warn, "sauger", text); void sendNtfy(text, { title: "FLUX: Saugroboter", tags: ["broom"], triggerId: "sauger:fehler" }).catch(() => {}); };
const ERLAUBT: Befehl[] = ["pause", "start", "stopp", "basis", "orten", "absaugen", "waschen", "quittieren", "buerste", "seitenbuerste", "filter", "sensor", "mopp"];
// Einzelnen Befehl geben: pausieren, weiterfahren, abbrechen, zur Station, orten, Station, Verschleiß zurücksetzen.
export async function befehl(id: string, b: unknown): Promise<Antwort> {
  const s = sauger().find((x) => x.id === id); if (!s || !ERLAUBT.includes(b as Befehl)) return { ok: false, text: "Unbekannter Roboter oder Befehl" }; const r = robo(s);
  try { const g = await geraet(s, r); if (b === "start" && lageVon(r.werte) !== "pausiert") return { ok: false, text: "Es ist nichts pausiert." }; if (b === "stopp") r.warten = []; await r.cloud.tue(g, BEFEHLE[b as Befehl]); await pause(1200); await pollSauger(s, true); return { ok: true, text: "" }; } catch (e: any) { return { ok: false, text: e?.message ?? String(e), roboter: s.label }; }
}

// ---- Sperrzonen und Teppiche ---------------------------------------------------
const gleich = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
// Zonen zum Roboter schicken. Er speichert sie in seiner Karte, FLUX liest sie danach zurück.
export async function speichereZonen(id: string, neu: Zonen): Promise<Antwort> {
  const s = sauger().find((x) => x.id === id), r = s && robo(s), k = r?.karte; if (!s || !r || !k) return { ok: false, text: "Die Karte des Roboters fehlt noch" }; if (beschaeftigt(r)) return { ok: false, text: "Während einer Reinigung lässt sich die Karte nicht ändern." };
  const rein = (l: unknown, max: number): number[][] => (Array.isArray(l) ? l : []).slice(0, 60).filter((z) => Array.isArray(z) && z.length >= 4 && z.length <= max && z.slice(0, 4).every((n: unknown) => typeof n === "number" && Math.abs(n) < 32000)).map((z) => z.map((n: unknown, i: number) => (i < 4 ? Math.round(n as number) : n))) as number[][];
  const z: Zonen = { linien: rein(neu.linien, 8), sperr: rein(neu.sperr, 8), keinWisch: rein(neu.keinWisch, 8), teppiche: rein(neu.teppiche, 14), keinTeppich: rein(neu.keinTeppich, 8) };
  // Jeder Teppich braucht eine eigene Nummer.
  const nr = new Set(z.teppiche.map((t) => t[4]).filter((n) => n != null)); let n = 1; z.teppiche = z.teppiche.map((t) => { if (t.length > 4) return t; while (nr.has(n)) n++; nr.add(n); return [...t, n]; });
  const sende = (d: unknown) => r.cloud.tue(r.geraet!, BEFEHLE.karteAendern, [{ piid: 4, value: JSON.stringify(d) }]), alt = k.zonen;
  try {
    await geraet(s, r); if (!gleich([z.linien, z.sperr, z.keinWisch], [alt.linien, alt.sperr, alt.keinWisch])) await sende({ vw: { line: z.linien, rect: z.sperr, mop: z.keinWisch } });
    if (!gleich([z.teppiche, z.keinTeppich], [alt.teppiche, alt.keinTeppich])) await sende({ cpt: { addcpt: z.teppiche.map((t) => t.slice(0, 6)), nocpt: z.keinTeppich } });
    r.karte = { ...k, zonen: z }; r.karteAm = Date.now() - KARTE_MS + 30_000; return { ok: true, text: "" };
  } catch (e: any) { return { ok: false, text: e?.message ?? String(e) }; }
}

// ---- Wochenplan ----------------------------------------------------------------
// Fällige Termine starten. Läuft alle 20 Sekunden.
export async function pruefePlan(jetzt = new Date()): Promise<void> {
  const c = ladeConfig(), lief = merke<Record<string, string>>(PLAN_LIEF, {}), dran = c.plan.filter((t) => faellig(t, lief[t.id], jetzt)); if (!dran.length) return;
  for (const t of dran) lief[t.id] = iso(jetzt); db.setSettingRaw(PLAN_LIEF, JSON.stringify(Object.fromEntries(Object.entries(lief).filter(([id]) => c.plan.some((t) => t.id === id)))));
  if (!c.imUrlaub && urlaubMelder.laeuft()) return void db.addLog(db.LOG_LEVELS.info, "sauger", "Der Wochenplan ruht, solange der Urlaubsmodus läuft.");
  for (const t of dran) { const a = c.auftraege.find((x) => x.id === t.auftrag)!; for (const e of await reinige(a, a.name, true)) if (!e.ok) melde(`„${a.name}“ um ${t.zeit} Uhr${e.roboter ? ` (${e.roboter})` : ""}: ${e.text}`); }
}
