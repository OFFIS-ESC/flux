// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Anbindung an Home Assistant über MQTT. FLUX meldet sich dort selbst an (Discovery):
// ein Gerät für das Haus, dazu je PV-Anlage, Speicher, Verbraucher und Wärmepumpe eines.
// Es werden nur Werte gesendet, bedienen lässt sich FLUX darüber nicht.
//
// Aufbau: homeassistant/geraete.ts stellt Geräte und Werte zusammen, diese Datei hält die
// Verbindung und sendet. Der eingebaute Broker von FLUX eignet sich nicht, weil Home
// Assistant MQTT 5 verlangt.

import { randomBytes } from "node:crypto";
import mqtt, { type MqttClient } from "mqtt";
import { DEMO } from "./config.js";
import * as db from "./db.js";
import { baueGeraete, kennung, type Entitaet, type Geraet } from "./homeassistant/geraete.js";
import { getSources } from "./poller.js";
import { behoben, erklaere, stoerung } from "./stoerungen.js";
import { APP_VERSION } from "./version.js";

export interface HaKonfig { an: boolean; adresse: string; benutzer: string; passwort: string; praefix: string; ohne: string[] } // ohne: nicht gesendete Quellen
const LEER: HaKonfig = { an: false, adresse: "", benutzer: "", passwort: "", praefix: "homeassistant", ohne: [] };
const lies = <T>(k: string, sonst: T): T => { try { return JSON.parse(db.getSettingRaw(k) || "null") ?? sonst; } catch { return sonst; } };
export const haKonfig = (): HaKonfig => ({ ...LEER, ...lies<Partial<HaKonfig>>("haKonfig", {}) });

// Eigene Kennung, damit zwei FLUX am selben Broker sich nicht in die Quere kommen. Sie
// bleibt für immer gleich, denn an ihr hängt der Verlauf in Home Assistant.
export function instanz(): string { let i = db.getSettingRaw("haInstanz"); if (!i) db.setSettingRaw("haInstanz", (i = randomBytes(3).toString("hex"))); return i; }

// „192.168.1.5“ genügt, Protokoll und Port ergänzt FLUX.
export function brokerUrl(adresse: string): string {
  const a = adresse.trim().replace(/\/+$/, ""); if (!a) return "";
  try { const u = new URL(/^\w+:\/\//.test(a) ? a : `mqtt://${a}`); if (!/^(mqtts?|wss?|ssl|tcp|tls):$/.test(u.protocol) || !u.hostname) return ""; return `${u.protocol}//${u.hostname}:${u.port || (/^(mqtts|ssl|tls):$/.test(u.protocol) ? 8883 : 1883)}${u.pathname.replace(/^\/$/, "")}`; } catch { return ""; }
}
const praefix = (k: HaKonfig) => k.praefix.trim().replace(/^\/+|\/+$/g, "") || "homeassistant";
const optionen = (k: HaKonfig) => ({ username: k.benutzer || undefined, password: k.passwort || undefined, connectTimeout: 10_000 });

let client: MqttClient | null = null, verbunden = false, fehler: string | null = null, haGesehen: number | null = null, zuletzt: number | null = null, takt: ReturnType<typeof setInterval> | null = null;
const gesendet = new Map<string, string>();
const sende = (thema: string, wert: string, qos: 0 | 1 = 0) => { if (gesendet.get(thema) === wert) return; gesendet.set(thema, wert); client!.publish(thema, wert, { retain: true, qos }); };

// Was Home Assistant von uns kennt: je Gerät die Entitäten. Fällt ein Gerät aus oder fehlt
// ein Wert, bleibt die Anmeldung stehen, sonst verschwände dort der Verlauf.
type Bekannt = Record<string, Record<string, Entitaet>>;
const bekannt = (): Bekannt => lies<Bekannt>("haGeraete", {});

function anmeldung(g: Geraet, ents: Record<string, Entitaet>): string {
  const i = instanz(), basis = `flux/${i}/${g.id}`, haupt = `flux_${i}`;
  return JSON.stringify({
    dev: { ids: [g.id === "haus" ? haupt : `${haupt}_${g.id}`], name: g.name, mf: "FLUX", mdl: g.modell, ...(g.id === "haus" ? { sw: APP_VERSION } : { via_device: haupt }), ...(g.raum ? { sa: g.raum } : {}) },
    o: { name: "FLUX", sw: APP_VERSION, url: "https://github.com/OFFIS-ESC/flux" },
    avty: [{ t: `flux/${i}/status` }, { t: `${basis}/status` }], avty_mode: "all", stat_t: `${basis}/werte`, qos: 0,
    cmps: Object.fromEntries(Object.entries(ents).map(([k, e]) => [k, {
      p: e.art, name: e.name, uniq_id: `${haupt}_${g.id}_${k}`, val_tpl: e.art === "update" ? `{{ value_json['${k}'] | tojson }}` : `{{ value_json['${k}'] }}`,
      ...(e.klasse ? { dev_cla: e.klasse } : {}), ...(e.einheit ? { unit_of_meas: e.einheit } : {}), ...(e.zustand ? { stat_cla: e.zustand } : {}), ...(e.stellen != null ? { sug_dsp_prc: e.stellen } : {}),
      ...(e.symbol ? { ic: `mdi:${e.symbol}` } : {}), ...(e.nebensache ? { ent_cat: "diagnostic" } : {}), ...(e.zunaechstAus ? { en: false } : {}), ...(e.zusatz ? { json_attr_t: `${basis}/${k}` } : {}),
      ...(e.art === "binary_sensor" ? { pl_on: "True", pl_off: "False" } : {}),
    }])),
  });
}

export function haSende(): void {
  if (!client || !verbunden) return;
  const k = haKonfig(), i = instanz(), merk = bekannt(), vorher = JSON.stringify(merk), geraete = baueGeraete().filter((g) => !k.ohne.includes(g.id));
  for (const g of geraete) {
    const ents = { ...merk[g.id], ...Object.fromEntries(g.werte.map(({ wert: _w, zusatz, ...e }) => [e.id, { ...e, zusatz: !!zusatz }])) }; merk[g.id] = ents;
    sende(`${praefix(k)}/device/flux_${i}_${g.id}/config`, anmeldung(g, ents), 1);
    sende(`flux/${i}/${g.id}/status`, g.da ? "online" : "offline");
    if (g.da) sende(`flux/${i}/${g.id}/werte`, JSON.stringify(Object.fromEntries(Object.keys(ents).map((id) => [id, g.werte.find((w) => w.id === id)?.wert ?? null]))));
    for (const w of g.werte) if (w.zusatz) sende(`flux/${i}/${g.id}/${w.id}`, JSON.stringify(w.zusatz));
  }
  // Gelöschte oder abgewählte Quellen auch in Home Assistant entfernen. Nur deaktivierte
  // bleiben als „nicht verfügbar“ stehen, sonst gingen dort Namen und Zuordnungen verloren.
  const pausiert = new Set(getSources().filter((s) => !s.enabled).map((s) => kennung(s.id)));
  for (const id of Object.keys(merk)) if (!geraete.some((g) => g.id === id)) { if (pausiert.has(id) && !k.ohne.includes(id)) { sende(`flux/${i}/${id}/status`, "offline"); continue; } entferne(k, id, merk[id]); delete merk[id]; }
  if (JSON.stringify(merk) !== vorher) db.setSettingRaw("haGeraete", JSON.stringify(merk));
  sende(`flux/${i}/status`, "online", 1); zuletzt = Date.now();
}
function entferne(k: HaKonfig, id: string, ents: Record<string, Entitaet>): void {
  const i = instanz();
  for (const t of [`${praefix(k)}/device/flux_${i}_${id}/config`, ...["status", "werte", ...Object.entries(ents).filter(([, e]) => e.zusatz).map(([x]) => x)].map((x) => `flux/${i}/${id}/${x}`)]) { gesendet.delete(t); client!.publish(t, "", { retain: true, qos: 1 }); }
}

function trenne(): Promise<void> {
  const c = client; client = null; if (takt) clearInterval(takt); takt = null; gesendet.clear();
  if (!c) return Promise.resolve();
  const warVerbunden = verbunden; verbunden = false; c.removeAllListeners(); c.on("error", () => {});
  return new Promise((ok) => { const fertig = () => { clearTimeout(t); ok(); }, t = setTimeout(() => { c.end(true); ok(); }, 3000); if (warVerbunden) c.publish(`flux/${instanz()}/status`, "offline", { retain: true, qos: 1 }, () => c.end(false, {}, fertig)); else c.end(true, {}, fertig); });
}

export async function starteHomeAssistant(): Promise<void> {
  await trenne(); fehler = null; haGesehen = null;
  const k = haKonfig(), url = brokerUrl(k.adresse);
  if (!k.an || !url || DEMO) return void behoben("homeassistant");
  const c = mqtt.connect(url, { ...optionen(k), clientId: `flux_${instanz()}`, reconnectPeriod: 10_000, will: { topic: `flux/${instanz()}/status`, payload: Buffer.from("offline"), retain: true, qos: 1 } }); client = c;
  const melde = () => { const u = erklaereMqtt(fehler ?? "Keine Verbindung"); stoerung("homeassistant", { stufe: "warnung", titel: "Home Assistant bekommt keine Werte", folge: "Die Geräte von FLUX sind dort „nicht verfügbar“, Automatisierungen damit laufen nicht.", tun: u.tun ?? "Prüfe, ob der MQTT-Broker läuft.", detail: u.text, seite: "homeassistant" }, { nachMin: 5 }); };
  c.on("connect", () => { verbunden = true; fehler = null; behoben("homeassistant"); gesendet.clear(); c.subscribe(`${praefix(k)}/status`); haSende(); });
  c.on("close", () => { verbunden = false; melde(); });
  c.on("error", (e) => { fehler = (e as any)?.errors?.[0]?.message || e?.message || (e as any)?.code || String(e); });
  // Home Assistant meldet seinen Start. Dann alles noch einmal schicken, verteilt über ein
  // paar Sekunden, damit nicht alle Geräte gleichzeitig senden.
  c.on("message", (_t, p) => { if (p.toString() !== "online") return; haGesehen = Date.now(); setTimeout(() => { if (client === c) { gesendet.clear(); haSende(); } }, 1000 + Math.random() * 4000); });
  takt = setInterval(() => { try { haSende(); } catch (e: any) { fehler = e?.message ?? String(e); db.addLog(db.LOG_LEVELS.error, "homeassistant", fehler!); melde(); } }, 10_000);
}
export const stoppeHomeAssistant = trenne;

export function erklaereMqtt(m: string): { text: string; tun?: string } {
  if (/not authori[sz]ed|bad user|identifier rejected/i.test(m)) return { text: `Der Broker lehnt die Anmeldung ab (${m})`, tun: "Prüfe Benutzer und Passwort. Bei der Mosquitto-App ist das ein Benutzer von Home Assistant." };
  return erklaere(m);
}

export function speichereHa(neu: Partial<HaKonfig>): { ok: boolean; error?: string } {
  const k = { ...haKonfig(), ...neu };
  if (k.adresse && !brokerUrl(k.adresse)) return { ok: false, error: "Die Adresse des Brokers ist ungültig. Beispiel: 192.168.1.5" };
  if (k.an && !k.adresse) return { ok: false, error: "Trage zuerst die Adresse des Brokers ein." };
  if (/[+#]/.test(k.praefix)) return { ok: false, error: "Das Präfix darf kein + oder # enthalten." };
  db.setSettingRaw("haKonfig", JSON.stringify(k)); return { ok: true };
}

// Verbinden, schreiben und das Geschriebene wieder empfangen: So fallen auch fehlende
// Rechte am Broker auf.
export function pruefeBroker(k: HaKonfig): Promise<{ ok: boolean; error?: string; tun?: string }> {
  const url = brokerUrl(k.adresse); if (!url) return Promise.resolve({ ok: false, error: "Die Adresse des Brokers ist ungültig. Beispiel: 192.168.1.5" });
  if (DEMO) return Promise.resolve({ ok: false, error: "In der Demo gibt es keine Verbindung nach außen." });
  return new Promise((antwort) => {
    const c = mqtt.connect(url, { ...optionen(k), connectTimeout: 6000, reconnectPeriod: 0 }), thema = `flux/pruefung/${randomBytes(4).toString("hex")}`, da = new Set<string>(); let letzter = "", steht = false;
    const ende = (r: { ok: boolean; error?: string; tun?: string }) => { clearTimeout(t); c.removeAllListeners(); c.on("error", () => {}); c.end(true); antwort(r); };
    const schlecht = (m: string) => { const u = erklaereMqtt(m); ende({ ok: false, error: u.text, tun: u.tun }); };
    const t = setTimeout(() => (steht ? ende({ ok: false, error: "Die Verbindung steht, aber der Benutzer darf nicht schreiben.", tun: "Gib ihm am Broker Schreib- und Leserechte für flux/# und homeassistant/#." }) : schlecht(letzter || "timeout")), 8000);
    const themen = [thema, `${praefix(k)}/device/${thema.replace(/\//g, "_")}/pruefung`];
    c.on("connect", () => { steht = true; c.subscribe(themen, () => { for (const x of themen) c.publish(x, "1"); }); });
    c.on("message", (x) => { da.add(x); if (da.size === themen.length) ende({ ok: true }); });
    c.on("error", (e) => schlecht((e as any)?.errors?.[0]?.message || e?.message || (e as any)?.code || String(e)));
    c.on("close", () => { if (!steht) schlecht(letzter || "ECONNREFUSED"); });
  });
}

export function haStand() {
  const { passwort, ...k } = haKonfig();
  return { ok: true, konfig: { ...k, passwortGesetzt: !!passwort }, demo: DEMO, verbunden, fehler: k.an && !verbunden && fehler ? erklaereMqtt(fehler) : null, zuletzt, haGesehen,
    geraete: baueGeraete().map((g) => ({ id: g.id, name: g.name, art: g.modell, raum: g.raum ?? null, da: g.da, an: !k.ohne.includes(g.id), zaehler: g.werte.filter((w) => w.zustand === "total_increasing").map((w) => w.name), werte: g.werte.length })) };
}
// Alles in Home Assistant löschen, etwa vor dem Umzug auf einen anderen Broker.
export async function raeumeHa(): Promise<{ ok: boolean; error?: string }> {
  if (!client || !verbunden) return { ok: false, error: "Zum Entfernen muss die Verbindung stehen." };
  const k = haKonfig(), m = bekannt(); for (const [id, e] of Object.entries(m)) entferne(k, id, e);
  db.setSettingRaw("haGeraete", "{}"); db.setSettingRaw("haKonfig", JSON.stringify({ ...k, an: false }));
  client.publish(`flux/${instanz()}/status`, "", { retain: true, qos: 1 }); const c = client; client = null; verbunden = false; if (takt) clearInterval(takt); takt = null; gesendet.clear();
  await new Promise<void>((ok) => { const t = setTimeout(() => { c.end(true); ok(); }, 4000); c.end(false, {}, () => { clearTimeout(t); ok(); }); });
  return { ok: true };
}
