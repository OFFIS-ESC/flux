// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Zähler verwalten und Zählerwechsel überstehen.
//
// Je Messstelle (meist eine Quelle) steht hier, welcher Zähler wann eingebaut war. Beginnt ein neuer Zähler bei 0 oder
// bei einem beliebigen anderen Stand, zählt FLUX ohne Lücke weiter: fortlaufend() gibt statt des abgelesenen Stands
// einen Stand weiter, der nie springt. Alle Auswertungen rechnen mit Differenzen, sie merken vom Wechsel nichts.
import * as db from "./db.js";
import type { SourceConfig } from "./sources.js";
import { behoben, stoerung } from "./stoerungen.js";

// Ein Zähler kann mehrere Zählwerke haben. „stand“ ist das einzige Zählwerk von Wasser-, Gas- und Erzeugungszählern.
export type Werk = "bezug" | "einspeisung" | "stand";
export const WERKE: Werk[] = ["bezug", "einspeisung", "stand"];
type Staende = Partial<Record<Werk, number>>;
export interface Zaehlgeraet { id: string; stelle: string; nummer: string; betreiber: string; einbau: string | null; ausbau: string | null; anfang: Staende; ende: Staende; notiz: string }
export interface Stelle { id: string; name: string; art: "strom" | "wasser" | "gas" | "waerme" | "sonstiges"; einheit: string; werke: Werk[]; quelle: boolean }
export interface Wechsel { id: string; tag: string; ende: number; anfang: number }

const K = "zaehlerListe", STELLEN = "zaehlerStellen", ERLEDIGT = "zaehlerErledigt", ID = /^[\w-]{1,80}$/, TAG = /^\d{4}-\d{2}-\d{2}$/;
const lies = <T>(k: string): T[] => { try { const l = JSON.parse(db.getSettingRaw(k) || "[]"); return Array.isArray(l) ? l : []; } catch { return []; } };
const schreib = (k: string, v: unknown) => db.setSettingRaw(k, JSON.stringify(v));
const heute = () => { const d = new Date(), p = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const txt = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");

// ---- Messstellen und Zähler -----------------------------------------------------
// Welche Quellen stehen für einen Zähler, und was zählt er? null bei Quellen ohne Zähler.
export function stelleVon(s: SourceConfig): Stelle | null {
  const x = (art: Stelle["art"], einheit: string, werke: Werk[]): Stelle => ({ id: s.id, name: s.label || s.id, art, einheit, werke, quelle: true }), hat = (m: string) => (s.fields ?? []).some((f) => f.metric === m);
  if (s.role === "grid" || s.role === "grid42c") return x("strom", "kWh", hat("gridOutTotal") || !hat("gridInTotal") ? ["bezug", "einspeisung"] : ["bezug"]);
  if (s.role === "water") return x("wasser", "m³", ["stand"]);
  if (s.role === "brennstoff" && s.bsMessung !== "fuellstand" && s.bsMessung !== "leistung" && s.bsMessung !== "laufzeit") { const art = s.bsArt ?? "gas"; return art === "gas" ? x("gas", s.bsEinheit === "kwh" ? "kWh" : "m³", ["stand"]) : art === "fernwaerme" ? x("waerme", "kWh", ["stand"]) : null; }
  return null;
}
// Alle Messstellen: Zähler aus den Quellen und von Hand angelegte, zu denen FLUX keine Messwerte hat.
export const stellen = (quellen: SourceConfig[]): Stelle[] => [...quellen.flatMap((s) => stelleVon(s) ?? []), ...lies<Stelle>(STELLEN)];
// Alle eingetragenen Zähler einer Messstelle, der älteste zuerst. Ohne Angabe die aller Messstellen.
export const geraete = (stelle?: string): Zaehlgeraet[] => lies<Zaehlgeraet>(K).filter((g) => !stelle || g.stelle === stelle).sort((a, b) => (a.ausbau ?? "9999").localeCompare(b.ausbau ?? "9999") || (a.einbau ?? "").localeCompare(b.einbau ?? ""));
// Von Hand angelegte Messstelle ergänzen, etwa für einen Zähler, den FLUX nicht liest.
export function neueStelle(name: unknown, art: unknown): Stelle {
  const n = txt(name, 60), a = (["strom", "wasser", "gas", "waerme", "sonstiges"] as const).find((x) => x === art); if (!n || !a) throw new Error("Gib einen Namen und die Art des Zählers an.");
  const s: Stelle = { id: `mess_${Date.now().toString(36)}`, name: n, art: a, einheit: a === "wasser" || a === "gas" ? "m³" : a === "sonstiges" ? "" : "kWh", werke: ["stand"], quelle: false }; schreib(STELLEN, [...lies<Stelle>(STELLEN), s]); return s;
}
// Von Hand angelegte Messstelle samt ihren Zählern löschen. Messstellen aus Quellen lassen sich nicht löschen.
export function loescheStelle(id: string): boolean { const l = lies<Stelle>(STELLEN), n = l.filter((s) => s.id !== id); if (n.length === l.length) return false; schreib(STELLEN, n); schreib(K, lies<Zaehlgeraet>(K).filter((g) => g.stelle !== id)); return true; }

function pruefe(x: any, s: Stelle): Zaehlgeraet {
  const tag = (v: unknown, was: string): string | null => { if (v == null || v === "") return null; const t = String(v); if (!TAG.test(t) || Number.isNaN(Date.parse(`${t}T12:00:00Z`)) || new Date(`${t}T12:00:00Z`).toISOString().slice(0, 10) !== t) throw new Error(`Das ${was} ist ungültig.`); return t; };
  const st = (v: any): Staende => Object.fromEntries(s.werke.flatMap((w) => { const r = v?.[w]; if (r == null || r === "") return []; const n = Number(r); if (typeof r === "object" || !Number.isFinite(n) || n < 0) throw new Error("Ein Zählerstand ist keine gültige Zahl."); return [[w, n]]; }));
  const g: Zaehlgeraet = { id: ID.test(String(x?.id ?? "")) ? String(x.id) : `z_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, stelle: s.id, nummer: txt(x?.nummer, 60), betreiber: txt(x?.betreiber, 80), einbau: tag(x?.einbau, "Einbaudatum"), ausbau: tag(x?.ausbau, "Ausbaudatum"), anfang: st(x?.anfang), ende: st(x?.ende), notiz: txt(x?.notiz, 300) };
  if (g.einbau && g.ausbau && g.einbau > g.ausbau) throw new Error("Der Ausbau liegt vor dem Einbau.");
  for (const w of s.werke) if (g.anfang[w] != null && g.ende[w] != null && g.ende[w]! < g.anfang[w]!) throw new Error("Der Endstand ist kleiner als der Anfangsstand.");
  return g;
}
// Zähler anlegen oder ändern. Wirft mit verständlicher Meldung bei unbrauchbaren Angaben.
export function speichereGeraet(x: any, s: Stelle): Zaehlgeraet { const g = pruefe(x, s), l = lies<Zaehlgeraet>(K); if (!g.ausbau && l.some((y) => y.stelle === s.id && y.id !== g.id && !y.ausbau)) throw new Error("Hier ist schon ein Zähler eingebaut. Trage zuerst dessen Ausbau ein oder nutze „Zähler gewechselt“."); schreib(K, [...l.filter((y) => y.id !== g.id), g]); return g; }
// Zähler aus der Liste löschen.
export function loescheGeraet(id: string): boolean { const l = lies<Zaehlgeraet>(K), n = l.filter((g) => g.id !== id); if (n.length === l.length) return false; schreib(K, n); return true; }

// Zählerwechsel an einem Stichtag: Der alte Zähler bekommt Ausbau und Endstand, der neue beginnt am selben Tag. War der alte
// noch nicht eingetragen, wird er angelegt. Hat FLUX den neuen Zähler schon gelesen, ist der Sprung bereits verarbeitet.
export function wechsle(s: Stelle, x: any): { alt: Zaehlgeraet; neu: Zaehlgeraet } {
  const tag = String(x?.tag ?? ""), l = lies<Zaehlgeraet>(K), da = l.find((g) => g.stelle === s.id && !g.ausbau); if (!TAG.test(tag)) throw new Error("Gib den Tag des Wechsels an.");
  if (tag > heute()) throw new Error("Der Wechsel liegt in der Zukunft. Trage ihn ein, sobald der neue Zähler eingebaut ist.");
  const alt = pruefe({ ...(da ?? {}), ausbau: tag, ende: x?.ende }, s), neu = pruefe({ nummer: x?.nummer, betreiber: x?.betreiber ?? da?.betreiber, einbau: tag, anfang: x?.anfang, notiz: x?.notiz }, s);
  const fehlt = s.werke.filter((w) => alt.ende[w] == null || neu.anfang[w] == null); if (fehlt.length === s.werke.length) throw new Error("Gib den Endstand des alten und den Anfangsstand des neuen Zählers an.");
  if (l.some((g) => g.stelle === s.id && g.id !== alt.id && g.ausbau && g.ausbau > tag)) throw new Error("Zu dieser Messstelle ist schon ein späterer Wechsel eingetragen.");
  schreib(K, [...l.filter((g) => g.id !== alt.id), alt, neu]);
  for (const w of s.werke) { const z = zustand(s.id, w), e = alt.ende[w], a = neu.anfang[w]; if (e != null && a != null && z && gehoertZumNeuen(z.roh, e, a)) erledige(neu.id, w); }
  behoben(`zaehlersprung:${s.id}`); return { alt, neu };
}
// Alle Wechsel eines Zählwerks, ältester zuerst. Es zählen nur solche, zu denen beide Stände bekannt sind.
export function wechselVon(stelle: string, werk: Werk): Wechsel[] {
  const l = geraete(stelle); return l.slice(1).flatMap((neu, i) => { const e = l[i].ende[werk], a = neu.anfang[werk], tag = l[i].ausbau; return tag && e != null && a != null ? [{ id: neu.id, tag, ende: e, anfang: a }] : []; });
}

// ---- Fortlaufender Stand ----------------------------------------------------------
interface Lauf { roh: number; ts: number; versatz: number; gesichert: number; verdacht?: { roh: number; seit: number }; tief?: { alt: number; seit: number } }
const laeufe = new Map<string, Lauf>(), HALTEN = 120_000, KWH_JE_H = 100; // 100 kW Dauerleistung schafft kein Hausanschluss
const key = (id: string, w: Werk, x: string) => `zaehler.${x}.${id}.${w}`;
function zustand(id: string, w: Werk): Lauf | null {
  const k = `${id}|${w}`, da = laeufe.get(k); if (da) return da; const roh = db.getReset(key(id, w, "roh"), -1); if (roh < 0) return null;
  const z: Lauf = { roh, ts: db.getReset(key(id, w, "ts"), 0), versatz: db.getReset(key(id, w, "versatz"), 0), gesichert: 0 }; laeufe.set(k, z); return z;
}
const gehoertZumNeuen = (roh: number, ende: number, anfang: number): boolean => Math.abs(roh - anfang) < Math.abs(roh - ende);
const erledige = (id: string, w: Werk) => schreib(ERLEDIGT, [...new Set([...lies<string>(ERLEDIGT), `${id}|${w}`])].slice(-400));
// Gespeicherten Zustand vergessen, damit er neu aus der Datenbank gelesen wird. Nur für Tests und nach dem Einspielen einer Sicherung.
export const vergissLaeufe = (): void => laeufe.clear();

const springt = (src: Pick<SourceConfig, "id" | "label">, von: number, auf: number) => stoerung(`zaehlersprung:${src.id}`, { stufe: "warnung", ereignis: true, titel: `Der Zählerstand von „${src.label}“ ist gesprungen`, folge: "FLUX zählt ohne Lücke weiter. Was der Zähler während des Sprungs gezählt hat, kann fehlen.", tun: "Wurde der Zähler gewechselt? Dann trage den Wechsel unter Zähler ein. Hat nur ein Messgerät neu begonnen, ist nichts zu tun.", detail: `von ${von.toFixed(1)} auf ${auf.toFixed(1)}`, seite: "zaehler" });

// Abgelesenen Stand in einen Stand umrechnen, der über Zählerwechsel hinweg weiterzählt. `wache`: Ein Sprung ohne
// eingetragenen Wechsel wird zwei Minuten lang zurückgehalten und dann ohne Verbrauch übernommen, dazu erscheint ein Hinweis.
// Ohne `wache` bleibt ein solcher Sprung sichtbar, dann prüft der Aufrufer selbst.
export function fortlaufend(src: Pick<SourceConfig, "id" | "label">, w: Werk, roh: number, wache: boolean, jetzt = Date.now()): number {
  if (!Number.isFinite(roh) || roh < 0) return roh; const k = `${src.id}|${w}`; let z = zustand(src.id, w);
  const sichere = (sofort: boolean) => { if (!sofort && jetzt - z!.gesichert < 60_000) return; z!.gesichert = jetzt; db.setReset(key(src.id, w, "roh"), z!.roh); db.setReset(key(src.id, w, "ts"), z!.ts); db.setReset(key(src.id, w, "versatz"), z!.versatz); };
  if (!z) { if (roh === 0) return roh; z = { roh, ts: jetzt, versatz: 0, gesichert: 0 }; laeufe.set(k, z); sichere(true); return roh; }
  const weiter = (sofort = false) => { z!.roh = roh; z!.ts = jetzt; delete z!.verdacht; sichere(sofort); return roh + z!.versatz; }, halt = () => z!.roh + z!.versatz;
  if (roh === z.roh) return weiter();
  const plausibel = roh >= z.roh - 0.01 && roh - z.roh <= 5 + (Math.max(0, jetzt - z.ts) / 3_600_000) * KWH_JE_H;
  const offen = plausibel && roh - z.roh < 1 ? undefined : wechselVon(src.id, w).find((x) => x.tag <= heute() && !lies<string>(ERLEDIGT).includes(`${x.id}|${w}`) && gehoertZumNeuen(roh, x.ende, x.anfang));
  if (offen) { // Der neue Zähler meldet sich zum ersten Mal: Rest des alten und Beginn des neuen zählen mit.
    erledige(offen.id, w); z.versatz = Math.max(z.versatz + offen.ende - offen.anfang, halt() - roh); behoben(`zaehlersprung:${src.id}`);
    db.addLog(db.LOG_LEVELS.info, "zaehler", `„${src.label}“: neuer Zähler erkannt, gezählt wird ohne Lücke weiter.`); return weiter(true);
  }
  if (!wache) { // Kameras lesen sich auch mal falsch ab. Erst wenn der Stand lange unten bleibt, war es wohl ein Wechsel.
    if (z.tief && roh >= z.tief.alt - 0.01) delete z.tief; else if (!z.tief && roh > 0 && roh < z.roh - 1) z.tief = { alt: z.roh, seit: jetzt };
    if (z.tief && jetzt - z.tief.seit > 1_800_000) { springt(src, z.tief.alt, roh); delete z.tief; } return weiter();
  }
  if (plausibel) return weiter();
  if (roh < z.roh && z.roh - roh < 1) return halt(); // Rundung
  if (roh === 0) return halt(); // fast immer ein Aussetzer, kein neuer Zähler
  const v = z.verdacht; if (!v || Math.abs(roh - v.roh) > 5 + ((jetzt - v.seit) / 3_600_000) * KWH_JE_H) { z.verdacht = { roh, seit: jetzt }; return halt(); }
  if (jetzt - v.seit < HALTEN) return halt();
  springt(src, z.roh, roh); z.versatz = halt() - roh; return weiter(true);
}
// Zuletzt abgelesener Stand, wie er auf dem Zähler steht. null, solange nichts gelesen wurde.
export const letzterStand = (id: string, w: Werk): { stand: number; ts: number } | null => { const z = zustand(id, w); return z ? { stand: z.roh, ts: z.ts } : null; };

// Ablesungen von Hand über Wechsel hinweg in eine fortlaufende Reihe bringen. Am Tag des Wechsels kommt ein Punkt dazu, damit
// sich der Verbrauch davor und danach richtig verteilt.
export function ueberWechsel(stelle: string, l: Array<{ tag: string; stand: number }>): Array<{ tag: string; stand: number }> {
  const w = wechselVon(stelle, "stand"); if (!w.length) return l;
  const neu = (x: { tag: string; stand: number }, y: Wechsel) => x.tag > y.tag || (x.tag === y.tag && gehoertZumNeuen(x.stand, y.ende, y.anfang));
  const out = l.map((x) => ({ tag: x.tag, stand: x.stand + w.reduce((n, y) => n + (neu(x, y) ? y.ende - y.anfang : 0), 0) }));
  w.forEach((y, i) => { if (!out.some((x) => x.tag === y.tag) && out.some((x) => x.tag < y.tag) && out.some((x) => x.tag > y.tag)) out.push({ tag: y.tag, stand: y.ende + w.slice(0, i).reduce((n, v) => n + v.ende - v.anfang, 0) }); });
  return out.sort((a, b) => a.tag.localeCompare(b.tag));
}

// ---- Sicherung ---------------------------------------------------------------------
// Alles Eingetragene für die Datei unter „Import / Export“.
export const sichern = () => ({ liste: lies<Zaehlgeraet>(K), stellen: lies<Stelle>(STELLEN), erledigt: lies<string>(ERLEDIGT) });
// Gesicherte Zähler einlesen. Unbrauchbare Einträge fallen weg.
export function einlesen(d: any): void {
  if (!d || !Array.isArray(d.liste)) return;
  const st = (Array.isArray(d.stellen) ? d.stellen : []).filter((s: any) => ID.test(String(s?.id)) && txt(s?.name, 60)).slice(0, 100).map((s: any): Stelle => ({ id: s.id, name: txt(s.name, 60), art: ["strom", "wasser", "gas", "waerme"].includes(s.art) ? s.art : "sonstiges", einheit: txt(s.einheit, 10), werke: ["stand"], quelle: false }));
  const l = d.liste.slice(0, 500).flatMap((g: any): Zaehlgeraet[] => { if (!ID.test(String(g?.stelle))) return []; try { return [pruefe(g, { id: g.stelle, name: "", art: "sonstiges", einheit: "", werke: WERKE, quelle: true })]; } catch { return []; } });
  schreib(STELLEN, st); schreib(K, l); schreib(ERLEDIGT, Array.isArray(d.erledigt) ? d.erledigt.filter((x: unknown) => typeof x === "string").slice(-400) : []); vergissLaeufe();
}
