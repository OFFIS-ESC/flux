// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Anbindung an Home Assistant über MQTT. FLUX meldet sich dort selbst an (Discovery):
// ein Gerät für das Haus, dazu je PV-Anlage, Speicher, Verbraucher und Wärmepumpe eines.
// Bedienen lässt sich FLUX darüber nur, soweit es einzeln freigegeben ist.
//
// Aufbau: homeassistant/geraete.ts stellt Geräte und Werte zusammen,
// homeassistant/bedienung.ts die Befehle, diese Datei hält die
// Verbindung und sendet. Der eingebaute Broker von FLUX eignet sich nicht, weil Home
// Assistant MQTT 5 verlangt.

import { randomBytes } from "node:crypto";
import mqtt, { type MqttClient } from "mqtt";
import { ALS_APP, DEMO } from "./config.js";
import * as db from "./db.js";
import { mqttDienst, type Dienst } from "./homeassistant/app.js";
import { anzeige, baueBefehle, fuehreAus, letzter, type Befehl } from "./homeassistant/bedienung.js";
import { baueGeraete, kennung, type Entitaet, type Geraet } from "./homeassistant/geraete.js";
import type { Erklaerung } from "./fehlertexte.js";
import { getSources } from "./poller.js";
import { behoben, erklaere, stoerung, mitTechnik } from "./stoerungen.js";
import { APP_VERSION } from "./version.js";

export interface HaKonfig {
  an: boolean;
  adresse: string;
  benutzer: string;
  passwort: string;
  praefix: string;
  ohne: string[];
  bedienung: string[];
} // ohne: nicht gesendete Quellen, bedienung: freigegebene Befehle

const LEER: HaKonfig = {
  an: false,
  adresse: "",
  benutzer: "",
  passwort: "",
  praefix: "homeassistant",
  ohne: [],
  bedienung: [],
};

const lies = <T>(k: string, sonst: T): T => {
  try {
    return JSON.parse(db.getSettingRaw(k) || "null") ?? sonst;
  } catch {
    return sonst;
  }
};

// Einstellungen für den Weg nach Home Assistant.
export const haKonfig = (): HaKonfig => ({ ...LEER, ...lies<Partial<HaKonfig>>("haKonfig", {}) });

// Eigene Kennung, damit zwei FLUX am selben Broker sich nicht in die Quere kommen. Sie
// bleibt für immer gleich, denn an ihr hängt der Verlauf in Home Assistant.
export function instanz(): string {
  let i = db.getSettingRaw("haInstanz");
  if (!i) db.setSettingRaw("haInstanz", (i = randomBytes(3).toString("hex")));
  return i;
}

// „192.168.1.5“ genügt, Protokoll und Port ergänzt FLUX.
export function brokerUrl(adresse: string): string {
  const a = adresse.trim().replace(/\/+$/, "");
  if (!a) return "";
  try {
    const u = new URL(/^\w+:\/\//.test(a) ? a : `mqtt://${a}`);
    if (!/^(mqtts?|wss?|ssl|tcp|tls):$/.test(u.protocol) || !u.hostname) return "";
    return `${u.protocol}//${u.hostname}:${u.port || (/^(mqtts|ssl|tls):$/.test(u.protocol) ? 8883 : 1883)}${u.pathname.replace(/^\/$/, "")}`;
  } catch {
    return "";
  }
}

// In der App ohne eingetragene Adresse den Broker von Home Assistant nehmen. Sein Zugang wird bei
// jeder Verbindung frisch geholt und nicht gespeichert.
const mitDienst = async (k: HaKonfig): Promise<HaKonfig> => {
  if (!ALS_APP || k.adresse) return k;
  dienst = await mqttDienst();
  return dienst ? { ...k, ...dienst } : k;
};

let dienst: Dienst | null = null;
let nochmal: ReturnType<typeof setTimeout> | null = null;
let startNr = 0;
const praefix = (k: HaKonfig) => k.praefix.trim().replace(/^\/+|\/+$/g, "") || "homeassistant";

const optionen = (k: HaKonfig) => ({
  username: k.benutzer || undefined,
  password: k.passwort || undefined,
  connectTimeout: 10_000,
});

let client: MqttClient | null = null;
let verbunden = false;
let fehler: string | null = null;
let haGesehen: number | null = null;
let zuletzt: number | null = null;
let takt: ReturnType<typeof setInterval> | null = null;
const gesendet = new Map<string, string>();

const sende = (thema: string, wert: string, qos: 0 | 1 = 0) => {
  if (gesendet.get(thema) === wert) return;
  gesendet.set(thema, wert);
  client!.publish(thema, wert, { retain: true, qos });
};

// Was Home Assistant von uns kennt: je Gerät die Entitäten. Fällt ein Gerät aus oder fehlt
// ein Wert, bleibt die Anmeldung stehen, sonst verschwände dort der Verlauf.
type Bekannt = Record<string, Record<string, Entitaet>>;
const bekannt = (): Bekannt => lies<Bekannt>("haGeraete", {});

// Freigegebene Befehle, deren Gerät auch gesendet wird.
function freigegeben(k: HaKonfig, geraete: Geraet[]): Befehl[] {
  if (!k.bedienung.length) return [];
  return baueBefehle(new Set(geraete.map((g) => g.id))).filter(
    (b) => k.bedienung.includes(b.id) && !k.ohne.includes(b.geraet),
  );
}

const BEDIENT = new Set<string>(["switch", "select", "number", "button", "climate"]);

// Befehlsthemen je Art. Alles andere (Name, Zustand) kommt wie bei den Messwerten.
function bedienfelder(e: Entitaet, thema: string, werte: string, k: string): object {
  const v = (t: string) => ({
    [`${t}_stat_t`]: werte,
    [`${t}_stat_tpl`]: `{{ value_json['${k}'].${{ mode: "modus", temp: "temp", fan_mode: "luefter" }[t]} }}`,
  });

  if (e.art === "climate") {
    return {
      mode_cmd_t: `${thema}/modus/set`,
      ...v("mode"),
      modes: e.optionen,
      temp_cmd_t: `${thema}/temp/set`,
      ...v("temp"),
      curr_temp_t: werte,
      curr_temp_tpl: `{{ value_json['${k}'].ist }}`,
      fan_mode_cmd_t: `${thema}/luefter/set`,
      ...v("fan_mode"),
      fan_modes: e.stufen,
      min_temp: e.min,
      max_temp: e.max,
      temp_step: e.schritt,
      temp_unit: "C",
      val_tpl: undefined,
    };
  }

  return {
    cmd_t: `${thema}/set`,
    ...(e.art === "switch"
      ? { pl_on: "True", pl_off: "False" }
      : e.art === "button"
        ? { pl_prs: "1", val_tpl: undefined }
        : e.art === "select"
          ? { ops: e.optionen }
          : { min: e.min, max: e.max, step: e.schritt, mode: "box" }),
  };
}

function anmeldung(g: Geraet, ents: Record<string, Entitaet>, weg: Array<[string, string]> = []): string {
  const i = instanz();
  const basis = `flux/${i}/${g.id}`;
  const haupt = `flux_${i}`;
  return JSON.stringify({
    dev: {
      ids: [g.id === "haus" ? haupt : `${haupt}_${g.id}`],
      name: g.name,
      mf: "FLUX",
      mdl: g.modell,
      ...(g.id === "haus" ? { sw: APP_VERSION } : { via_device: haupt }),
      ...(g.raum ? { sa: g.raum } : {}),
    },
    o: { name: "FLUX", sw: APP_VERSION, url: "https://github.com/OFFIS-ESC/flux" },
    avty: [{ t: `flux/${i}/status` }, { t: `${basis}/status` }],
    avty_mode: "all",
    stat_t: `${basis}/werte`,
    qos: 0,
    cmps: Object.fromEntries([
      ...weg.map(([k, p]) => [k, { p }] as [string, object]),
      ...Object.entries(ents).map(([k, e]): [string, object] => [
        k,
        {
          p: e.art,
          name: e.name,
          uniq_id: `${haupt}_${g.id}_${k}`,
          val_tpl: e.art === "update" ? `{{ value_json['${k}'] | tojson }}` : `{{ value_json['${k}'] }}`,
          ...(e.klasse ? { dev_cla: e.klasse } : {}),
          ...(e.einheit ? { unit_of_meas: e.einheit } : {}),
          ...(e.zustand ? { stat_cla: e.zustand } : {}),
          ...(e.stellen != null ? { sug_dsp_prc: e.stellen } : {}),
          ...(e.symbol ? { ic: `mdi:${e.symbol}` } : {}),
          ...(e.nebensache ? { ent_cat: "diagnostic" } : {}),
          ...(e.zunaechstAus ? { en: false } : {}),
          ...(e.zusatz ? { json_attr_t: `${basis}/${k}` } : {}),
          ...(e.art === "binary_sensor" ? { pl_on: "True", pl_off: "False" } : {}),
          ...(BEDIENT.has(e.art) ? bedienfelder(e, `${basis}/${k}`, `${basis}/werte`, k) : {}),
        },
      ]),
    ]),
  });
}

// Geänderte Geräte und Werte an Home Assistant senden.
export function haSende(): void {
  if (!client || !verbunden) return;
  const k = haKonfig();
  const i = instanz();
  const merk = bekannt();
  const vorher = JSON.stringify(merk);
  const alle = baueGeraete();
  const geraete = alle.filter((g) => !k.ohne.includes(g.id));
  const frei = freigegeben(k, alle);
  for (const b of frei) {
    geraete
      .find((g) => g.id === b.geraet)
      ?.werte.push({
        id: b.id,
        name: b.name,
        art: b.art,
        symbol: b.symbol,
        einheit: b.einheit,
        min: b.min,
        max: b.max,
        schritt: b.schritt,
        optionen: b.optionen,
        stufen: b.stufen,
        wert: anzeige(b),
      });
  }

  for (const g of geraete) {
    // Entzogene Befehle ausdrücklich abmelden, sonst blieben sie in Home Assistant stehen.
    const weg = Object.entries(merk[g.id] ?? {}).filter(
      ([id, e]) => BEDIENT.has(e.art) && !g.werte.some((w) => w.id === id),
    );
    for (const [id] of weg) delete merk[g.id][id];
    const ents = {
      ...merk[g.id],
      ...Object.fromEntries(g.werte.map(({ wert: _w, zusatz, ...e }) => [e.id, { ...e, zusatz: !!zusatz }])),
    };
    merk[g.id] = ents;
    if (weg.length) {
      sende(
        `${praefix(k)}/device/flux_${i}_${g.id}/config`,
        anmeldung(
          g,
          ents,
          weg.map(([id, e]) => [id, e.art]),
        ),
        1,
      );
    }

    sende(`${praefix(k)}/device/flux_${i}_${g.id}/config`, anmeldung(g, ents), 1);
    sende(`flux/${i}/${g.id}/status`, g.da ? "online" : "offline");
    if (g.da) {
      sende(
        `flux/${i}/${g.id}/werte`,
        JSON.stringify(
          Object.fromEntries(Object.keys(ents).map((id) => [id, g.werte.find((w) => w.id === id)?.wert ?? null])),
        ),
      );
    }

    for (const w of g.werte) if (w.zusatz) sende(`flux/${i}/${g.id}/${w.id}`, JSON.stringify(w.zusatz));
  }

  // Gelöschte oder abgewählte Quellen auch in Home Assistant entfernen. Nur deaktivierte
  // bleiben als „nicht verfügbar“ stehen, sonst gingen dort Namen und Zuordnungen verloren.
  const pausiert = new Set(
    getSources()
      .filter((s) => !s.enabled)
      .map((s) => kennung(s.id)),
  );

  for (const id of Object.keys(merk)) {
    if (!geraete.some((g) => g.id === id)) {
      if (pausiert.has(id) && !k.ohne.includes(id)) {
        sende(`flux/${i}/${id}/status`, "offline");
        continue;
      }
      entferne(k, id, merk[id]);
      delete merk[id];
    }
  }

  if (JSON.stringify(merk) !== vorher) db.setSettingRaw("haGeraete", JSON.stringify(merk));
  hoere(frei.length > 0);
  sende(`flux/${i}/status`, "online", 1);
  zuletzt = Date.now();
}

// Befehle nur abonnieren, wenn etwas freigegeben ist.
let hoert = false;

function hoere(an: boolean): void {
  if (an === hoert || !client) return;
  hoert = an;
  const t = ["+/+/set", "+/+/+/set"].map((x) => `flux/${instanz()}/${x}`);
  if (an) {
    client.subscribe(t, { qos: 1 });
  } else {
    client.unsubscribe(t);
  }
}

function befehl(thema: string, wert: string, gespeichert: boolean): void {
  const m = new RegExp(`^flux/${instanz()}/([a-z0-9_]+)/([a-z0-9_]+)(?:/([a-z]+))?/set$`).exec(thema);
  if (!m) return;
  // Gespeicherte Nachrichten kämen bei jeder Verbindung erneut und würden immer wieder schalten.
  if (gespeichert) return db.addLog(db.LOG_LEVELS.warn, "homeassistant", `Gespeicherten Befehl ignoriert: ${thema}`);
  const suche = () => freigegeben(haKonfig(), baueGeraete()).find((b) => b.id === m[2] && b.geraet === m[1]);
  const b = suche();
  if (!b || wert.length > 100) {
    return db.addLog(db.LOG_LEVELS.warn, "homeassistant", `Befehl abgelehnt, nicht freigegeben: ${m[1]}/${m[2]}`);
  }
  void fuehreAus(b.id, m[3], wert, suche, () => {
    try {
      haSende();
    } catch {
      /* der nächste Takt sendet wieder */
    }
  });
}

function entferne(k: HaKonfig, id: string, ents: Record<string, Entitaet>): void {
  const i = instanz();
  for (const t of [
    `${praefix(k)}/device/flux_${i}_${id}/config`,
    ...[
      "status",
      "werte",
      ...Object.entries(ents)
        .filter(([, e]) => e.zusatz)
        .map(([x]) => x),
    ].map((x) => `flux/${i}/${id}/${x}`),
  ]) {
    gesendet.delete(t);
    client!.publish(t, "", { retain: true, qos: 1 });
  }
}

function trenne(): Promise<void> {
  const c = client;
  client = null;
  if (takt) clearInterval(takt);
  takt = null;
  gesendet.clear();
  if (!c) return Promise.resolve();
  const warVerbunden = verbunden;
  verbunden = false;
  c.removeAllListeners();
  c.on("error", () => {});
  return new Promise((ok) => {
    const fertig = () => {
      clearTimeout(t);
      ok();
    };
    const t = setTimeout(() => {
      c.end(true);
      ok();
    }, 3000);
    if (warVerbunden) {
      c.publish(`flux/${instanz()}/status`, "offline", { retain: true, qos: 1 }, () => c.end(false, {}, fertig));
    } else {
      c.end(true, {}, fertig);
    }
  });
}

// Verbindung nach Home Assistant neu aufbauen, auch nach geänderten Einstellungen.
export async function starteHomeAssistant(): Promise<void> {
  const ich = ++startNr;
  await trenne();
  fehler = null;
  haGesehen = null;
  const k = haKonfig().an ? await mitDienst(haKonfig()) : haKonfig();
  const url = brokerUrl(k.adresse);
  if (ich !== startNr) return; // inzwischen neu gestartet oder beendet
  // Beim Start des Rechners ist die Mosquitto-App womöglich noch nicht so weit.
  if (nochmal) clearTimeout(nochmal);
  nochmal = null;
  if (ALS_APP && k.an && !url) {
    fehler = "Home Assistant nennt keinen MQTT-Broker";
    nochmal = setTimeout(() => void starteHomeAssistant(), 30_000);
    return;
  }

  if (!k.an || !url || DEMO) return void behoben("homeassistant");
  const c = mqtt.connect(url, {
    ...optionen(k),
    clientId: `flux_${instanz()}`,
    reconnectPeriod: 10_000,
    will: { topic: `flux/${instanz()}/status`, payload: Buffer.from("offline"), retain: true, qos: 1 },
  });

  client = c;
  const melde = () => {
    const u = erklaereMqtt(fehler ?? "Keine Verbindung");
    stoerung(
      "homeassistant",
      {
        stufe: "warnung",
        titel: "Home Assistant bekommt keine Werte",
        folge: "Die Geräte von FLUX sind dort „nicht verfügbar“, Automatisierungen damit laufen nicht.",
        tun: u.tun ?? "Prüfe, ob der MQTT-Broker läuft.",
        detail: mitTechnik(u),
        seite: "senken",
      },
      { nachMin: 5 },
    );
  };

  c.on("connect", () => {
    verbunden = true;
    fehler = null;
    behoben("homeassistant");
    gesendet.clear();
    hoert = false;
    c.subscribe(`${praefix(k)}/status`);
    haSende();
  });

  c.on("close", () => {
    verbunden = false;
    melde();
  });
  c.on("error", (e) => {
    fehler = (e as any)?.errors?.[0]?.message || e?.message || (e as any)?.code || String(e);
  });

  // Home Assistant meldet seinen Start. Dann alles noch einmal schicken, verteilt über ein
  // paar Sekunden, damit nicht alle Geräte gleichzeitig senden.
  c.on("message", (t, p, paket) => {
    if (t !== `${praefix(k)}/status`) return befehl(t, p.toString(), paket.retain);
    if (p.toString() !== "online") return;
    haGesehen = Date.now();
    setTimeout(
      () => {
        if (client === c) {
          gesendet.clear();
          haSende();
        }
      },
      1000 + Math.random() * 4000,
    );
  });

  takt = setInterval(() => {
    try {
      haSende();
    } catch (e: any) {
      fehler = e?.message ?? String(e);
      db.addLog(db.LOG_LEVELS.error, "homeassistant", fehler!);
      melde();
    }
  }, 10_000);
}

// Verbindung beenden.
export const stoppeHomeAssistant = (): Promise<void> => {
  startNr++;
  if (nochmal) clearTimeout(nochmal);
  nochmal = null;
  return trenne();
};

// Technische Fehlermeldung in einen Satz und einen Rat übersetzen.
export function erklaereMqtt(m: string): Erklaerung {
  if (/keinen MQTT-Broker/.test(m)) {
    return {
      text: m,
      tun: "Installiere und starte in Home Assistant unter Einstellungen, Apps den „Mosquitto broker“.",
    };
  }

  if (/not authori[sz]ed|bad user|identifier rejected/i.test(m)) {
    return {
      text: "Der Broker lehnt die Anmeldung ab.",
      technisch: m,
      tun: "Prüfe Benutzer und Passwort. Bei der Mosquitto-App ist das ein Benutzer von Home Assistant.",
    };
  }

  return erklaere(m);
}

// Einstellungen prüfen und speichern.
export function speichereHa(neu: Partial<HaKonfig>): { ok: boolean; error?: string } {
  const k = { ...haKonfig(), ...neu };
  if (k.adresse && !brokerUrl(k.adresse)) {
    return { ok: false, error: "Die Adresse des Brokers ist ungültig. Beispiel: 192.168.1.5" };
  }
  if (k.an && !k.adresse && !ALS_APP) return { ok: false, error: "Trage zuerst die Adresse des Brokers ein." };
  if (/[+#]/.test(k.praefix)) return { ok: false, error: "Das Präfix darf kein + oder # enthalten." };
  db.setSettingRaw("haKonfig", JSON.stringify(k));
  return { ok: true };
}

// Verbinden, schreiben und das Geschriebene wieder empfangen: So fallen auch fehlende
// Rechte am Broker auf.
export async function pruefeBroker(
  roh: HaKonfig,
): Promise<{ ok: boolean; error?: string; tun?: string; technisch?: string }> {
  const k = await mitDienst(roh);
  if (ALS_APP && !k.adresse) {
    return {
      ok: false,
      error: "In Home Assistant läuft kein MQTT-Broker",
      tun: "Installiere und starte dort unter Einstellungen, Apps den „Mosquitto broker“.",
    };
  }

  const url = brokerUrl(k.adresse);
  if (!url) return Promise.resolve({ ok: false, error: "Die Adresse des Brokers ist ungültig. Beispiel: 192.168.1.5" });
  if (DEMO) return Promise.resolve({ ok: false, error: "In der Demo gibt es keine Verbindung nach außen." });
  return new Promise((antwort) => {
    const c = mqtt.connect(url, { ...optionen(k), connectTimeout: 6000, reconnectPeriod: 0 });
    const thema = `flux/pruefung/${randomBytes(4).toString("hex")}`;
    const da = new Set<string>();
    let letzter = "",
      steht = false;
    const ende = (r: { ok: boolean; error?: string; tun?: string; technisch?: string }) => {
      clearTimeout(t);
      c.removeAllListeners();
      c.on("error", () => {});
      c.end(true);
      antwort(r);
    };

    const schlecht = (m: string) => {
      const u = erklaereMqtt(m);
      ende({ ok: false, error: u.text, tun: u.tun, technisch: u.technisch });
    };

    const t = setTimeout(
      () =>
        steht
          ? ende({
              ok: false,
              error: "Die Verbindung steht, aber der Benutzer darf nicht schreiben.",
              tun: "Gib ihm am Broker Schreib- und Leserechte für flux/# und homeassistant/#.",
            })
          : schlecht(letzter || "timeout"),
      8000,
    );

    const themen = [thema, `${praefix(k)}/device/${thema.replace(/\//g, "_")}/pruefung`];
    c.on("connect", () => {
      steht = true;
      c.subscribe(themen, () => {
        for (const x of themen) c.publish(x, "1");
      });
    });

    c.on("message", (x) => {
      da.add(x);
      if (da.size === themen.length) ende({ ok: true });
    });
    c.on("error", (e) => schlecht((e as any)?.errors?.[0]?.message || e?.message || (e as any)?.code || String(e)));
    c.on("close", () => {
      if (!steht) schlecht(letzter || "ECONNREFUSED");
    });
  });
}

function befehlsliste() {
  const k = haKonfig();
  const g = baueGeraete();
  return baueBefehle(new Set(g.map((x) => x.id))).map((b) => ({
    id: b.id,
    gruppe: b.gruppe,
    name: b.name,
    hinweis: b.hinweis ?? null,
    frei: k.bedienung.includes(b.id),
    gesendet: !k.ohne.includes(b.geraet),
  }));
}

// Zustand für die Einstellungsseite, ohne Passwort.
export function haStand() {
  const { passwort, ...k } = haKonfig();
  return {
    ok: true,
    konfig: { ...k, passwortGesetzt: !!passwort },
    app: ALS_APP,
    demo: DEMO,
    verbunden,
    fehler: k.an && !verbunden && fehler ? erklaereMqtt(fehler) : null,
    zuletzt,
    haGesehen,
    geraete: baueGeraete().map((g) => ({
      id: g.id,
      name: g.name,
      art: g.modell,
      raum: g.raum ?? null,
      da: g.da,
      an: !k.ohne.includes(g.id),
      zaehler: g.werte.filter((w) => w.zustand === "total_increasing").map((w) => w.name),
      werte: g.werte.length,
    })),
    bedienung: befehlsliste(),
    letzter: letzter.homeassistant ?? null,
  };
}

// Alles in Home Assistant löschen, etwa vor dem Umzug auf einen anderen Broker.
export async function raeumeHa(): Promise<{ ok: boolean; error?: string }> {
  if (!client || !verbunden) return { ok: false, error: "Zum Entfernen muss die Verbindung stehen." };
  const k = haKonfig();
  const m = bekannt();
  for (const [id, e] of Object.entries(m)) entferne(k, id, e);
  db.setSettingRaw("haGeraete", "{}");
  db.setSettingRaw("haKonfig", JSON.stringify({ ...k, an: false }));
  client.publish(`flux/${instanz()}/status`, "", { retain: true, qos: 1 });
  const c = client;
  client = null;
  verbunden = false;
  if (takt) clearInterval(takt);
  takt = null;
  gesendet.clear();
  await new Promise<void>((ok) => {
    const t = setTimeout(() => {
      c.end(true);
      ok();
    }, 4000);
    c.end(false, {}, () => {
      clearTimeout(t);
      ok();
    });
  });

  return { ok: true };
}
