// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Sensoren und Schalter aus Home Assistant als Quellen nutzen (WebSocket-Schnittstelle).
//
// FLUX hält eine Verbindung und bekommt jede Änderung sofort. Quellen mit der Anbindung
// "homeassistant" lesen daraus. Im Feld jsonPath steht die Entität, auch als Summe oder
// Differenz ("sensor.a - sensor.b") oder mit Attribut ("climate.bad#current_temperature").
// Geschaltet werden nur Schalter, Licht, Lüfter und Hilfsschalter, die eine Quelle
// ausdrücklich nennt. Schlösser, Alarmanlagen und Tore bleiben außen vor.

import { erkenne, felderFuer, hinweisFuer, ROLLE, kesselZweck } from "./geraetearten.js";
import { ALS_APP, DEMO } from "../config.js";
import { APP_WS, appToken } from "./app.js";
import * as db from "../db.js";
import type { SourceConfig } from "../sources.js";
import { behoben, erklaere, stoerung } from "../stoerungen.js";
import { instanz } from "../homeassistant.js";

export interface EinKonfig { an: boolean; adresse: string; token: string }
// Einstellungen zum Lesen aus Home Assistant. Enthält das Zugriffstoken.
export const einKonfig = (): EinKonfig => { try { return { an: false, adresse: "", token: "", ...JSON.parse(db.getSettingRaw("haEingang") || "{}") }; } catch { return { an: false, adresse: "", token: "" }; } };
// In der App genügt es, die Verbindung einzuschalten. Eine eingetragene Adresse hat Vorrang.
const ziel = (k: EinKonfig): { url: string; token: string } => (ALS_APP && !k.adresse ? { url: APP_WS, token: appToken() } : { url: wsUrl(k.adresse), token: k.token });
export interface Zustand { entity_id: string; state: string; attributes: Record<string, any>; last_updated: string; am?: number }
interface Eintrag { entity_id: string; platform: string; unique_id?: string; device_id: string | null; area_id: string | null; entity_category?: string | null; hidden_by?: string | null; disabled_by?: string | null; name?: string | null; original_name?: string | null }

const SCHALTBAR = new Set(["switch", "light", "input_boolean", "fan"]);
const LESBAR = new Set([...SCHALTBAR, "sensor", "binary_sensor", "input_number", "number", "climate", "water_heater", "device_tracker", "cover"]);

// Adresse, wie ein Mensch sie eingibt, in die der Schnittstelle übersetzen. Leer, wenn sie ungültig ist.
export function wsUrl(adresse: string): string {
  const a = adresse.trim().replace(/\/+$/, ""); if (!a) return "";
  try { const u = new URL(/^\w+:\/\//.test(a) ? a : `http://${a}`); if (!/^https?:$/.test(u.protocol) || !u.hostname) return ""; const port = u.port || (u.protocol === "http:" && !/^\w+:\/\//.test(a) ? "8123" : ""); return `${u.protocol === "https:" ? "wss" : "ws"}://${u.hostname}${port ? `:${port}` : ""}${u.pathname.replace(/\/$/, "")}/api/websocket`; } catch { return ""; }
}

// ---- Verbindung --------------------------------------------------------------
class Verbindung {
  bereit = false; version = ""; fehler: string | null = null; abgelehnt = false;
  zustaende = new Map<string, Zustand>(); register = new Map<string, Eintrag>(); geraete = new Map<string, any>(); bereiche = new Map<string, string>(); ebene = new Map<string, number>(); registerAm = 0;
  private ws: WebSocket | null = null; private nr = 0; private offen = new Map<number, { ok: (v: any) => void; nein: (e: Error) => void; t: NodeJS.Timeout }>(); private lebt: NodeJS.Timeout | null = null;
  constructor(private url: string, private token: string, private zu: () => void) {}
  verbinde(): Promise<void> {
    return new Promise((ok, nein) => {
      const ws = new WebSocket(this.url); this.ws = ws; let fertig = false;
      const aus = (m: string) => { if (!this.fehler || this.bereit) this.fehler = m; if (!fertig) { fertig = true; clearTimeout(t); nein(new Error(this.fehler!)); } };
      const t = setTimeout(() => { aus("timeout"); this.schliesse(); }, 15_000);
      ws.onerror = (e: any) => aus(String(e?.error?.cause?.message || e?.error?.message || e?.message || "Verbindung nicht möglich"));
      ws.onclose = () => { aus("Home Assistant hat die Verbindung beendet"); this.ende(); this.zu(); };
      ws.onmessage = async (e) => {
        let m: any; try { m = JSON.parse(String(e.data)); } catch { return; }
        if (m.type === "auth_required") return ws.send(JSON.stringify({ type: "auth", access_token: this.token }));
        if (m.type === "auth_invalid") { this.abgelehnt = true; aus("Home Assistant lehnt das Token ab"); return this.schliesse(); }
        if (m.type === "auth_ok") {
          this.version = m.ha_version ?? "";
          try {
            // Erst abonnieren, dann den Bestand holen, damit dazwischen nichts verloren geht.
            await this.rufe({ type: "subscribe_events", event_type: "state_changed" });
            for (const z of await this.rufe({ type: "get_states" })) this.nimm(z);
            await this.ladeRegister(); this.bereit = true; this.fehler = null; fertig = true; clearTimeout(t); this.puls(); ok();
          } catch (x: any) { aus(x?.message ?? String(x)); this.schliesse(); }
          return;
        }
        if (m.type === "event") { const d = m.event?.data; if (d?.new_state) this.nimm({ ...d.new_state, am: Date.now() }); else if (d?.entity_id) this.zustaende.delete(d.entity_id); return; }
        const w = this.offen.get(m.id); if (!w) return; this.offen.delete(m.id); clearTimeout(w.t);
        if (m.type === "pong" || m.success) w.ok(m.result); else w.nein(new Error(m.error?.message ?? "Home Assistant meldet einen Fehler"));
      };
    });
  }
  // Ein älterer Stand (Bestand nach Ereignis) darf einen neueren nicht überschreiben.
  private nimm(z: Zustand) { const alt = this.zustaende.get(z.entity_id); if (alt && Date.parse(alt.last_updated) > Date.parse(z.last_updated)) return; this.zustaende.set(z.entity_id, z); }
  rufe(b: object, frist = 10_000): Promise<any> {
    return new Promise((ok, nein) => {
      if (this.ws?.readyState !== WebSocket.OPEN) return nein(new Error("keine Verbindung zu Home Assistant"));
      const id = ++this.nr, t = setTimeout(() => { this.offen.delete(id); nein(new Error("timeout")); }, frist); this.offen.set(id, { ok, nein, t }); this.ws.send(JSON.stringify({ id, ...b }));
    });
  }
  async ladeRegister() {
    const [e, g, b] = await Promise.all(["entity", "device", "area"].map((x) => this.rufe({ type: `config/${x}_registry/list` }).catch(() => null)));
    if (e) this.register = new Map(e.map((x: Eintrag) => [x.entity_id, x])); if (g) this.geraete = new Map(g.map((x: any) => [x.id, x])); if (b) { this.bereiche = new Map(b.map((x: any) => [x.area_id, x.name]));
      // Etagen gibt es in Home Assistant erst seit 2024, und nicht jeder trägt sie ein.
      const f = b.some((x: any) => x.floor_id) ? await this.rufe({ type: "config/floor_registry/list" }).catch(() => null) : null, hoch = new Map((f ?? []).map((x: any) => [x.floor_id, x.level])); this.ebene = new Map(b.flatMap((x: any) => (typeof hoch.get(x.floor_id) === "number" ? [[x.name, hoch.get(x.floor_id)]] : [])) as Array<[string, number]>); }
    this.registerAm = Date.now();
  }
  // Eine stehende, aber tote Verbindung erkennen.
  private puls() { this.lebt = setInterval(() => { if (Date.now() - this.registerAm > 600_000) void this.ladeRegister().catch(() => {}); this.rufe({ type: "ping" }).catch(() => { this.fehler = "Home Assistant antwortet nicht mehr"; this.schliesse(); this.zu(); }); }, 20_000); }
  private ende() { this.bereit = false; if (this.lebt) clearInterval(this.lebt); this.lebt = null; for (const w of this.offen.values()) { clearTimeout(w.t); w.nein(new Error("Verbindung beendet")); } this.offen.clear(); }
  schliesse() { this.ende(); const w = this.ws; this.ws = null; if (w) { w.onclose = null; w.onerror = null; w.onmessage = null; try { w.close(); } catch { /* war nicht offen */ } } }
}

let v: Verbindung | null = null, warten: NodeJS.Timeout | null = null, pause = 5000;
// Verbindung zu Home Assistant aufbauen und halten.
export async function starteEingang(): Promise<void> {
  if (warten) clearTimeout(warten); warten = null; v?.schliesse(); v = null; pause = 5000;
  const k = einKonfig(); if (!k.an || !ziel(k).token || !ziel(k).url || DEMO) return void behoben("homeassistant_ein");
  await versuche(k);
}
async function versuche(k: EinKonfig): Promise<void> {
  let einmal = false;
  // Nach einem Abbruch erneut verbinden, bei abgelehntem Token nur noch alle zehn Minuten,
  // sonst füllt FLUX dort die Liste fehlgeschlagener Anmeldungen.
  const nochmal = () => { if (einmal || v !== c) return; einmal = true; melde(); warten = setTimeout(() => { if (v === c) { c.schliesse(); void versuche(k); } }, c.abgelehnt ? 600_000 : pause); pause = Math.min(60_000, pause * 1.7); };
  const c = new Verbindung(ziel(k).url, ziel(k).token, () => nochmal()); v = c;
  try { await c.verbinde(); pause = 5000; behoben("homeassistant_ein"); } catch { nochmal(); }
}
function melde() {
  const u = erklaereWs(v?.fehler ?? "keine Verbindung");
  stoerung("homeassistant_ein", { stufe: "warnung", titel: "FLUX erreicht Home Assistant nicht", folge: "Quellen von dort liefern keine Werte, und ihre Schalter lassen sich nicht bedienen.", tun: u.tun ?? "Prüfe, ob Home Assistant läuft.", detail: u.text, seite: "homeassistant" }, { nachMin: 3 });
}
// Verbindung beenden, ohne neuen Versuch.
export const stoppeEingang = () => { if (warten) clearTimeout(warten); warten = null; v?.schliesse(); v = null; };
// Steht die Verbindung, und sind alle Zustände gelesen?
export const eingangBereit = () => v?.bereit === true;
// Beliebige Anfrage an Home Assistant. Lehnt ab, wenn keine Verbindung besteht.
export const frageHa = (b: object, frist?: number): Promise<any> => (v?.bereit ? v.rufe(b, frist) : Promise.reject(new Error("keine Verbindung zu Home Assistant")));
function erklaereWs(m: string): { text: string; tun?: string } {
  if (/Token/.test(m)) return { text: m, tun: "Erzeuge in Home Assistant ein neues langlebiges Zugriffstoken und trage es hier ein." };
  if (/network error|non-101/i.test(m)) return { text: `Unter dieser Adresse antwortet kein Home Assistant (${m})`, tun: "Prüfe Adresse und Port, meist 8123." };
  return erklaere(m);
}

// ---- Lesen -------------------------------------------------------------------
// Alles auf die Einheiten bringen, mit denen FLUX rechnet.
const UM: Record<string, [string, number, number?]> = { kW: ["W", 1000], MW: ["W", 1e6], mW: ["W", 0.001], Wh: ["kWh", 0.001], MWh: ["kWh", 1000], GWh: ["kWh", 1e6], mV: ["V", 0.001], mA: ["A", 0.001], L: ["m³", 0.001], l: ["m³", 0.001], "°F": ["°C", 5 / 9, -32], mi: ["km", 1.609344] };
// Wert in die Einheit umrechnen, mit der FLUX rechnet, etwa kW in W oder Liter in m³.
export function normiert(wert: number, einheit?: string): { wert: number; einheit: string } { const u = einheit ? UM[einheit] : undefined; return u ? { wert: (wert + (u[2] ?? 0)) * u[1], einheit: u[0] } : { wert, einheit: einheit ?? "" }; }
// Liefert diese Entität gerade keinen Wert?
export const fehlt = (z?: Zustand) => !z || z.state === "unavailable" || z.state === "unknown";
// Werte, die FLUX selbst nach Home Assistant geschickt hat, nie wieder einlesen: Sie würden doppelt zählen.
const eigen = (id: string) => { const e = v?.register.get(id); return e?.platform === "mqtt" && String(e.unique_id ?? "").startsWith(`flux_${instanz()}_`); };

type Teil = { vz: 1 | -1; id: string; attribut?: string };
// Ausdruck wie „sensor.a - sensor.b#attribut“ in seine Entitäten zerlegen. Wirft bei allem anderen.
export function zerlege(ausdruck: string): Teil[] {
  const rest = ausdruck.trim(); if (!/^-?\s*[a-z_]+\.[a-z0-9_]+(#\w+)?(\s*[+-]\s*[a-z_]+\.[a-z0-9_]+(#\w+)?)*$/.test(rest)) throw new Error(`„${ausdruck}“ ist keine Entität. Beispiel: sensor.stromzaehler_leistung`);
  return [...rest.matchAll(/([+-]?)\s*([a-z_]+\.[a-z0-9_]+)(?:#(\w+))?/g)].map((m) => ({ vz: m[1] === "-" ? -1 : 1, id: m[2], attribut: m[3] }));
}
function rohwert(t: Teil): number | string | boolean {
  const z = v?.zustaende.get(t.id);
  if (eigen(t.id)) throw new Error(`${t.id} stammt von diesem FLUX und würde doppelt zählen`);
  if (!z) throw new Error(`${t.id} gibt es in Home Assistant nicht`);
  if (fehlt(z)) throw new Error(`${t.id} ist in Home Assistant gerade nicht verfügbar`);
  const roh = t.attribut ? z.attributes?.[t.attribut] : z.state; if (roh == null) throw new Error(`${t.id} hat kein Attribut ${t.attribut}`);
  if (roh === "on" || roh === true) return true; if (roh === "off" || roh === false) return false;
  const n = typeof roh === "number" ? roh : roh === "" ? NaN : Number(roh); return Number.isFinite(n) ? normiert(n, t.attribut ? undefined : z.attributes?.unit_of_measurement).wert : String(roh);
}

// Liest die Felder einer Quelle. Fehlt ein Messwert, gilt die ganze Quelle als nicht
// gelesen, statt still mit 0 weiterzurechnen. Reine Anzeigewerte dürfen fehlen.
export function leseHa(src: SourceConfig): { src: SourceConfig; doc: Record<string, unknown> } {
  if (!eingangBereit()) throw new Error(einKonfig().an ? "keine Verbindung zu Home Assistant" : "Die Verbindung zu Home Assistant ist nicht eingerichtet");
  const brennstoff = src.role === "brennstoff", doc: Record<string, unknown> = {}, fields = (src.fields ?? []).map((f, i) => {
    try {
      const w = zerlege(f.jsonPath).map((t) => ({ t, w: rohwert(t) }));
      if (w.length === 1 && w[0].t.vz === 1) doc[`w${i}`] = w[0].w;
      else { const n = w.map((x) => (typeof x.w === "number" ? x.t.vz * x.w : NaN)), s = n.reduce((a, b) => a + b, 0); if (!Number.isFinite(s)) throw new Error(`„${f.jsonPath}“ lässt sich nicht berechnen, weil ein Wert keine Zahl ist`); doc[`w${i}`] = s; }
      if (f.metric !== "info" && (f.valueType ?? "number") === "number" && typeof doc[`w${i}`] === "string") throw new Error(`${f.jsonPath} liefert keine Zahl, sondern „${doc[`w${i}`]}“`);
      if (brennstoff && f.unit === "l" && f.scale == null && zerlege(f.jsonPath).every((t) => /^(l|L|m³)$/.test(v?.zustaende.get(t.id)?.attributes?.unit_of_measurement ?? ""))) doc[`w${i}`] = Number(doc[`w${i}`]) * 1000; // Öl in Litern, nicht in m³
    } catch (e) { delete doc[`w${i}`]; if (f.metric !== "info" || (brennstoff && i === 0)) throw e; } // ohne Zähler ist die Quelle nicht gelesen
    return { ...f, jsonPath: `w${i}` };
  });
  return { src: { ...src, fields }, doc };
}
// Standort eines Autos. Ohne GPS kennt Home Assistant nur „zuhause“ oder „unterwegs“.
export function haStandort(src: SourceConfig): { lat: number; lon: number } | null {
  const a = v?.zustaende.get((src.fields ?? []).find((f) => f.zweck === "standort")?.jsonPath ?? "")?.attributes, lat = Number(a?.latitude), lon = Number(a?.longitude);
  return a?.latitude != null && Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
}
// Alter der Leistungsmessung in ms. Home Assistant meldet nur Änderungen. Ob ein Wert noch
// frisch ist, zeigt also nur sein letzter Zeitpunkt, wichtig für die Regelung der Speicher.
export function haAlter(src: SourceConfig): number | null {
  const f = (src.fields ?? []).find((x) => x.metric === "power"); if (!f || !eingangBereit()) return null;
  // Ab der ersten Änderung zählt die eigene Uhr, damit eine falsch gehende Uhr drüben nichts ausmacht.
  try { const t = zerlege(f.jsonPath).map((x) => { const z = v!.zustaende.get(x.id); return z?.am ?? Date.parse(z?.last_updated ?? ""); }); return t.some(Number.isNaN) ? null : Date.now() - Math.max(...t); } catch { return null; }
}

// ---- Schalten ----------------------------------------------------------------
export const haSchaltbar = (id: string) => SCHALTBAR.has(id.split(".")[0]) && /^[a-z_]+\.[a-z0-9_]+$/.test(id);
// Ist die Entität an? null, wenn sie weder an noch aus meldet.
export function haSchaltzustand(id: string): boolean | null { const z = eingangBereit() ? v!.zustaende.get(id) : undefined; return z?.state === "on" ? true : z?.state === "off" ? false : null; }
// Entität ein- oder ausschalten. Aufrufer übergeben nur, was der Nutzer ausgewählt hat.
export async function schalteHa(id: string, an: boolean): Promise<{ ok: boolean; error?: string }> {
  if (!haSchaltbar(id)) return { ok: false, error: `${id} darf FLUX nicht schalten` };
  return haBefehl(id, "homeassistant", an ? "turn_on" : "turn_off");
}
// Aktueller Zustand einer Entität samt Attributen.
export const haZustand = (id: string): Zustand | undefined => (eingangBereit() ? v!.zustaende.get(id) : undefined);
// Ob das Gerät geschaltet werden darf, prüfen schalteHa und hausgeraete.ts vorher.
export async function haBefehl(id: string, domain: string, service: string, service_data: object = {}): Promise<{ ok: boolean; error?: string }> {
  if (!eingangBereit()) return { ok: false, error: "keine Verbindung zu Home Assistant" };
  if (eigen(id)) return { ok: false, error: `${id} stammt von diesem FLUX` };
  if (fehlt(v!.zustaende.get(id))) return { ok: false, error: `${id} ist in Home Assistant nicht verfügbar` };
  try { await v!.rufe({ type: "call_service", domain, service, service_data, target: { entity_id: id } }); return { ok: true }; }
  catch (e: any) { return { ok: false, error: /timeout/.test(e?.message) ? "Home Assistant hat den Befehl nicht bestätigt" : e?.message ?? String(e) }; }
}

// ---- Auswahl und Vorschläge für die Oberfläche ---------------------------------
export interface HaEntitaet { id: string; name: string; geraet: string | null; geraetId: string | null; raum: string | null; wert: string; einheit: string; klasse: string | null; zaehler: boolean; schaltbar: boolean; nebensache: boolean; plattform?: string }
// Alle lesbaren Entitäten zur Auswahl, ohne die von FLUX selbst angelegten.
export async function haEntitaeten(): Promise<HaEntitaet[]> {
  if (!eingangBereit()) return [];
  if (Date.now() - v!.registerAm > 30_000) await v!.ladeRegister().catch(() => {});
  return [...v!.zustaende.values()].filter((z) => LESBAR.has(z.entity_id.split(".")[0]) && !eigen(z.entity_id) && !v!.register.get(z.entity_id)?.hidden_by).map((z) => {
    const e = v!.register.get(z.entity_id), g = e?.device_id ? v!.geraete.get(e.device_id) : null, n = Number(z.state), w = z.state !== "" && Number.isFinite(n) ? normiert(n, z.attributes.unit_of_measurement) : null;
    return { id: z.entity_id, name: String(z.attributes.friendly_name ?? z.entity_id), geraet: g ? g.name_by_user || g.name || null : null, geraetId: e?.device_id ?? null, raum: v!.bereiche.get(e?.area_id ?? g?.area_id ?? "") ?? null,
      wert: w ? String(Number(w.wert.toFixed(3))) : z.state, einheit: w?.einheit ?? "", klasse: z.attributes.device_class ?? null, zaehler: /^total/.test(z.attributes.state_class ?? ""), schaltbar: haSchaltbar(z.entity_id), nebensache: !!e?.entity_category, plattform: e?.platform };
  }).sort((a, b) => a.name.localeCompare(b.name, "de"));
}

// Die Bereiche von Home Assistant mit ihrer Etage, um sie Räumen in FLUX zuzuordnen.
const ETAGE: Record<number, string> = { [-1]: "keller", 0: "eg", 1: "og1", 2: "og2", 3: "og3" };
// Bereiche mit Geschoss, sofern die Etage in Home Assistant eingetragen ist.
export const haBereiche = (): Array<{ name: string; geschoss?: string }> => (eingangBereit() ? [...v!.bereiche.values()].map((name) => { const g = ETAGE[v!.ebene.get(name) ?? NaN]; return { name, ...(g ? { geschoss: g } : {}) }; }) : []);

const WORT: Record<string, string> = { on: "an", off: "aus", unavailable: "nicht verfügbar", unknown: "unbekannt", not_home: "unterwegs", home: "zuhause" };
export interface Vorschlag { schluessel: string; name: string; raum: string | null; rolle: string; rolleText: string; quelle: Partial<SourceConfig>; werte: string[]; hinweis?: string }
// Aus den Entitäten eines Geräts eine fertige Quelle vorschlagen. Der Nutzer prüft sie vor
// dem Speichern, deshalb lieber eine einfache Rolle als eine falsch geratene.
export function schlageVor(alle: HaEntitaet[]): Vorschlag[] {
  const gruppen = new Map<string, HaEntitaet[]>(); for (const e of alle) if (!e.nebensache) { const k = e.geraetId ?? e.id; gruppen.set(k, [...(gruppen.get(k) ?? []), e]); }
  const out: Vorschlag[] = [];
  for (const [schluessel, l] of gruppen) {
    const name = l[0].geraet ?? l[0].name, raum = l.find((e) => e.raum)?.raum ?? null, ganz = l[0].geraetId ? alle.filter((e) => e.geraetId === l[0].geraetId) : l, art = erkenne(name, ganz), sensor = l.filter((e) => e.id.startsWith("sensor."));
    if (art) {
      const fields = felderFuer(art, name, ganz), r = ROLLE[art];
      if (fields.length) { out.push({ schluessel, name, raum, rolle: r.quelle.role!, rolleText: r.text, hinweis: hinweisFuer(art, name, ganz, fields), werte: fields.map((x) => { const e = alle.find((y) => y.id === x.jsonPath); return e && e.wert.length < 30 ? `${x.label} ${WORT[e.wert] ?? e.wert} ${e.einheit}`.trim() : x.label; }),
        quelle: { label: name, connection: "homeassistant", url: "", enabled: true, intervalSec: 5, timeoutMs: 3000, fields, ...(raum && art !== "auto" ? { room: raum } : {}), ...r.quelle } }); continue; }
    }
    const leistung = sensor.filter((e) => e.klasse === "power"), energie = sensor.filter((e) => e.klasse === "energy" && e.zaehler), soc = sensor.find((e) => e.klasse === "battery"), wasser = sensor.find((e) => e.klasse === "water" && e.zaehler), gas = sensor.find((e) => e.klasse === "gas" && e.zaehler && /^m(³|3)$/.test(e.einheit)), schalter = l.find((e) => e.schaltbar);
    const text = (e: HaEntitaet) => `${e.id} ${e.name.replace(name, "")}`, such = (x: HaEntitaet[], r: RegExp) => x.find((e) => r.test(text(e))), alles = `${name} ${l.map((e) => e.id).join(" ")}`;
    const EIN = /import|bezug|consum|verbrauch|from_grid|eingang/i, AUS = /export|einspeis|return|to_grid|feed|ausgang/i, LADEN = /(?<!ent)gelad|(?<!ent|dis)lad(e|ung)|(?<!dis)charg/i, ENTLADEN = /entlad|discharg/i;
    const f = (metric: string, jsonPath: string, label: string, unit: string) => ({ metric, jsonPath, label, unit, valueType: "number" }) as SourceConfig["fields"][number], P = leistung[0], felder: SourceConfig["fields"] = []; let rolle = "", rolleText = "", hinweis: string | undefined;
    // Heizkessel: Zähler für Gas, sonst die Leistung des Brenners. Temperaturen und Zustände kommen zur Anzeige dazu.
    const KURZ = /today|heute|daily|tag|day|week|woche|month|monat|year|jahr|yesterday|gestern/i, kessel = /boiler|kessel|therme|gas.?heiz|heizung|burner|brenner|ems.?esp|vicare|viessmann|vaillant|buderus|junkers|ecotec|weishaupt/i.test(alles) && !/heat.?pump|w(ä|ae)rmepumpe/i.test(alles);
    const gasKwh = energie.filter((e) => /gas|fuel|brennstoff/i.test(text(e))), kZaehler = kessel ? gas ?? gasKwh.find((e) => !KURZ.test(text(e))) ?? gasKwh[0] : undefined;
    const kBrenner = kessel && !kZaehler ? sensor.find((e) => e.einheit === "%" && /modul|burner|brenner/i.test(text(e))) ?? l.find((e) => e.id.startsWith("binary_sensor.") && /burner|brenner|flame|flamme/i.test(text(e))) : undefined, haupt = kZaehler ?? kBrenner;
    let bs: Partial<SourceConfig> = {};
    if (haupt) {
      // Vorschlag, welcher Wert was bedeutet. Der Nutzer sieht ihn beim Hinzufügen als „Bedeutung“ und kann ihn ändern.
      const mitVorschlag = (x: SourceConfig["fields"][number], t: string) => { const z = kesselZweck(t, x.unit, x.valueType === "bool"); return z && !felder.some((y) => y !== x && y.zweck === z) ? { ...x, zweck: z } : x; };
      const kurz = (e: HaEntitaet) => e.name.replace(name, "").trim() || e.name, an = haupt.id.startsWith("binary_sensor.");
      rolle = "brennstoff"; rolleText = "Heizkessel"; felder.push({ ...f("info", haupt.id, kZaehler ? "Zählerstand" : an ? "Brenner" : "Modulation", haupt.einheit), zweck: "haupt", ...(an ? { valueType: "bool" as const } : {}) });
      for (const e of sensor.filter((x) => x !== haupt && (x.klasse === "temperature" || (x.einheit === "%" && /modul/i.test(text(x))) || x.klasse === "pressure")).slice(0, 8)) felder.push(mitVorschlag(f("info", e.id, kurz(e), e.einheit), text(e)));
      for (const e of l.filter((x) => x !== haupt && x.id.startsWith("binary_sensor.") && /burner|brenner|flame|flamme|dhw|warmwasser|hot.?water|tapwater|pump/i.test(text(x))).slice(0, 4)) felder.push({ ...f("info", e.id, /dhw|warmwasser|hot.?water|tapwater/i.test(text(e)) && !/warmwasser|dhw/i.test(kurz(e)) ? `Warmwasser ${kurz(e)}` : kurz(e), ""), valueType: "bool" }), felder[felder.length - 1] = mitVorschlag(felder[felder.length - 1], text(e));
      const doppelt = new Map<string, number>(); for (const x of felder) { const n = (doppelt.get(x.label) ?? 0) + 1; doppelt.set(x.label, n); if (n > 1) x.label += ` ${n}`; }
      bs = kZaehler ? { bsArt: "gas", bsMessung: "zaehler", ...(kZaehler.einheit === "kWh" ? { bsEinheit: "kwh" as const } : {}) } : { bsArt: "gas", bsMessung: "leistung" };
      hinweis = kZaehler ? `Prüfe die Art des Brennstoffs.${KURZ.test(text(kZaehler)) ? " Der Zähler beginnt wohl jeden Tag neu, ein durchlaufender ist genauer." : ""} Den Preis trägst du unter Wärme, Brennstofftarif ein.` : "Trage die Leistung des Kessels ein. FLUX schätzt den Verbrauch daraus, wie stark der Brenner läuft.";
    } else if (energie.length >= 2 && such(energie, AUS) && such(energie, EIN) && !soc && !schalter && /grid|netz|z(ä|ae)hler|meter|smart|strom|p1|hichi|import/i.test(alles)) {
      rolle = "grid"; rolleText = "Netzanschluss"; if (P) felder.push(f("power", P.id, "Leistung", "W")); felder.push(f("gridInTotal", such(energie, EIN)!.id, "Bezug gesamt", "kWh"), f("gridOutTotal", such(energie, AUS)!.id, "Einspeisung gesamt", "kWh"));
      hinweis = "Prüfe das Vorzeichen: Bezug muss positiv sein, Einspeisung negativ.";
    } else if (soc && P && !/phone|handy|tablet|car|auto|vehicle/i.test(alles)) {
      const ein = such(energie, LADEN), aus = such(energie, ENTLADEN), pE = such(leistung, LADEN), pA = such(leistung, ENTLADEN);
      rolle = "acBattery"; rolleText = "Speicher"; felder.push(f("power", pE && pA && pE !== pA ? `${pE.id} - ${pA.id}` : P.id, "Leistung", "W"), f("soc", soc.id, "Ladestand", "%"));
      if (ein && aus) felder.push(f("energyTotal", `${ein.id} + ${aus.id}`, "Energie gesamt", "kWh"), f("energyReturnTotal", aus.id, "Energie entladen", "kWh"));
      hinweis = "Prüfe das Vorzeichen: Laden muss positiv sein, Entladen negativ. Sonst ein Minus vor die Entität setzen.";
    } else if ((P || energie.length) && /solar|pv|photovolt|wechselrichter|inverter|yield|ertrag|balkon/i.test(alles)) {
      rolle = "pv"; rolleText = "PV-Anlage"; const e = energie.find((x) => !/today|heute|daily|tag/i.test(text(x))) ?? energie[0]; if (P) felder.push(f("power", P.id, "Leistung", "W")); if (e) felder.push(f("energyTotal", e.id, "Ertrag gesamt", "kWh"));
    } else if (P || energie.length) {
      rolle = "consumer"; rolleText = "Verbraucher"; const e = energie.find((x) => !/today|heute|daily|tag|yesterday|gestern/i.test(text(x))) ?? energie[0]; if (P) felder.push(f("power", P.id, "Leistung", "W")); if (e) felder.push(f("energyTotal", e.id, "Energie gesamt", "kWh"));
    } else if (wasser) { rolle = "water"; rolleText = "Wasserzähler"; felder.push({ ...f("info", wasser.id, "Zählerstand", "m³"), zweck: "haupt" }); }
    else if (gas) { rolle = "brennstoff"; rolleText = "Gaszähler"; felder.push({ ...f("info", gas.id, "Zählerstand", "m³"), zweck: "haupt" }); hinweis = "Den Gaspreis trägst du danach unter Wärme, Brennstofftarif ein."; }
    else {
      const w = sensor.filter((e) => e.einheit && e.klasse !== "battery" && e.klasse !== "signal_strength").slice(0, 6); if (!w.length && !schalter) continue;
      rolle = "helper"; rolleText = schalter ? "Schalter" : "Sensor"; for (const e of w) felder.push(f(e.klasse === "temperature" ? "temperature" : "info", e.id, e.name.replace(name, "").trim() || e.name, e.einheit));
    }
    out.push({ schluessel, name, raum, rolle, rolleText, hinweis, werte: [...felder.map((x) => { const e = alle.find((y) => y.id === x.jsonPath); return e ? `${x.label} ${e.wert} ${e.einheit}`.trim() : x.label; }), ...(schalter && !["grid", "brennstoff"].includes(rolle) ? [`schaltbar, gerade ${schalter.wert === "on" ? "an" : schalter.wert === "off" ? "aus" : "nicht verfügbar"}`] : [])],
      quelle: { label: name, role: rolle as SourceConfig["role"], connection: "homeassistant", url: "", enabled: true, intervalSec: 5, timeoutMs: 3000, fields: felder, ...(rolle === "brennstoff" ? { bsArt: "gas" as const, bsMessung: "zaehler" as const, intervalSec: 30, ...bs } : {}), ...(rolle === "acBattery" ? { acModel: "generic" } : {}), ...(raum && ["consumer", "acBattery"].includes(rolle) ? { room: raum } : {}), ...(schalter && !["grid", "brennstoff"].includes(rolle) ? { switchable: true, haSchalter: schalter.id } : {}) } });
  }
  const rang = ["grid", "pv", "acBattery", "evcc", "pleosVehicle", "consumer", "water", "brennstoff", "helper"]; return out.sort((a, b) => rang.indexOf(a.rolle) - rang.indexOf(b.rolle) || a.name.localeCompare(b.name, "de"));
}

// Einstellungen prüfen und speichern.
export function speichereEingang(neu: Partial<EinKonfig>): { ok: boolean; error?: string } {
  const k = { ...einKonfig(), ...neu };
  if (k.adresse && !wsUrl(k.adresse)) return { ok: false, error: "Die Adresse ist ungültig. Beispiel: 192.168.1.5" };
  if (k.an && (!ziel(k).url || !ziel(k).token)) return { ok: false, error: "Trage Adresse und Zugriffstoken ein." };
  db.setSettingRaw("haEingang", JSON.stringify(k)); return { ok: true };
}
// Verbindung mit diesen Angaben versuchen, ohne sie zu speichern.
export async function pruefeEingang(k: EinKonfig): Promise<{ ok: boolean; error?: string; tun?: string }> {
  if (DEMO) return { ok: false, error: "In der Demo gibt es keine Verbindung nach außen." };
  const { url, token } = ziel(k); if (!url) return { ok: false, error: "Die Adresse ist ungültig. Beispiel: 192.168.1.5" }; if (!token) return { ok: false, error: "Das Zugriffstoken fehlt." };
  const c = new Verbindung(url, token, () => {});
  try { await c.verbinde(); return { ok: true }; } catch (e: any) { const u = erklaereWs(e?.message ?? String(e)); return { ok: false, error: u.text, tun: u.tun }; } finally { c.schliesse(); }
}
// Zustand für die Einstellungsseite, ohne Token.
export function eingangStand() { const k = einKonfig(); return { an: k.an, app: ALS_APP, adresse: k.adresse, tokenGesetzt: !!k.token, verbunden: eingangBereit(), version: v?.version || null, entitaeten: v?.bereit ? v.zustaende.size : 0, fehler: k.an && !eingangBereit() && v?.fehler ? erklaereWs(v.fehler) : null }; }
