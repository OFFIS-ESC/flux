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

import { meldungVon } from "../gemeinsam/fehlermeldung.js";
import { randomBytes } from "node:crypto";
import mqtt, { type MqttClient } from "mqtt";
import { ALS_APP, DEMO } from "../config.js";
import * as db from "../db.js";
import { mqttDienst, type Dienst } from "./app.js";
import { anzeige, baueBefehle, fuehreAus, letzter, type Befehl } from "./bedienung.js";
import { baueGeraete, kennung, type Entitaet, type Geraet } from "./geraete.js";
import type { Erklaerung } from "../betrieb/fehlertexte.js";
import { getSources } from "../poller.js";
import { behoben, erklaere, stoerung, mitTechnik } from "../betrieb/stoerungen.js";
import { APP_VERSION } from "../version.js";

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
  const bereinigt = adresse.trim().replace(/\/+$/, "");
  if (!bereinigt) return "";
  try {
    const u = new URL(/^\w+:\/\//.test(bereinigt) ? bereinigt : `mqtt://${bereinigt}`);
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
function bedienfelder(entitaet: Entitaet, thema: string, werte: string, konfig: string): object {
  const mitVorlage = (t: string) => ({
    [`${t}_stat_t`]: werte,
    [`${t}_stat_tpl`]: `{{ value_json['${konfig}'].${{ mode: "modus", temp: "temp", fan_mode: "luefter" }[t]} }}`,
  });

  if (entitaet.art === "climate") {
    return {
      mode_cmd_t: `${thema}/modus/set`,
      ...mitVorlage("mode"),
      modes: entitaet.optionen,
      temp_cmd_t: `${thema}/temp/set`,
      ...mitVorlage("temp"),
      curr_temp_t: werte,
      curr_temp_tpl: `{{ value_json['${konfig}'].ist }}`,
      fan_mode_cmd_t: `${thema}/luefter/set`,
      ...mitVorlage("fan_mode"),
      fan_modes: entitaet.stufen,
      min_temp: entitaet.min,
      max_temp: entitaet.max,
      temp_step: entitaet.schritt,
      temp_unit: "C",
      val_tpl: undefined,
    };
  }

  return {
    cmd_t: `${thema}/set`,
    ...(entitaet.art === "switch"
      ? { pl_on: "True", pl_off: "False" }
      : entitaet.art === "button"
        ? { pl_prs: "1", val_tpl: undefined }
        : entitaet.art === "select"
          ? { ops: entitaet.optionen }
          : { min: entitaet.min, max: entitaet.max, step: entitaet.schritt, mode: "box" }),
  };
}

function anmeldung(geraet: Geraet, ents: Record<string, Entitaet>, weg: Array<[string, string]> = []): string {
  const instanzId = instanz();
  const basis = `flux/${instanzId}/${geraet.id}`;
  const haupt = `flux_${instanzId}`;
  return JSON.stringify({
    dev: {
      ids: [geraet.id === "haus" ? haupt : `${haupt}_${geraet.id}`],
      name: geraet.name,
      mf: "FLUX",
      mdl: geraet.modell,
      ...(geraet.id === "haus" ? { sw: APP_VERSION } : { via_device: haupt }),
      ...(geraet.raum ? { sa: geraet.raum } : {}),
    },
    o: { name: "FLUX", sw: APP_VERSION, url: "https://github.com/OFFIS-ESC/flux" },
    avty: [{ t: `flux/${instanzId}/status` }, { t: `${basis}/status` }],
    avty_mode: "all",
    stat_t: `${basis}/werte`,
    qos: 0,
    cmps: Object.fromEntries([
      ...weg.map(([k, p]) => [k, { p }] as [string, object]),
      ...Object.entries(ents).map(([schluessel, entitaet]): [string, object] => [
        schluessel,
        {
          p: entitaet.art,
          name: entitaet.name,
          uniq_id: `${haupt}_${geraet.id}_${schluessel}`,
          val_tpl:
            entitaet.art === "update"
              ? `{{ value_json['${schluessel}'] | tojson }}`
              : `{{ value_json['${schluessel}'] }}`,
          ...(entitaet.klasse ? { dev_cla: entitaet.klasse } : {}),
          ...(entitaet.einheit ? { unit_of_meas: entitaet.einheit } : {}),
          ...(entitaet.zustand ? { stat_cla: entitaet.zustand } : {}),
          ...(entitaet.stellen != null ? { sug_dsp_prc: entitaet.stellen } : {}),
          ...(entitaet.symbol ? { ic: `mdi:${entitaet.symbol}` } : {}),
          ...(entitaet.nebensache ? { ent_cat: "diagnostic" } : {}),
          ...(entitaet.zunaechstAus ? { en: false } : {}),
          ...(entitaet.zusatz ? { json_attr_t: `${basis}/${schluessel}` } : {}),
          ...(entitaet.art === "binary_sensor" ? { pl_on: "True", pl_off: "False" } : {}),
          ...(BEDIENT.has(entitaet.art)
            ? bedienfelder(entitaet, `${basis}/${schluessel}`, `${basis}/werte`, schluessel)
            : {}),
        },
      ]),
    ]),
  });
}

// Geänderte Geräte und Werte an Home Assistant senden.
export function haSende(): void {
  if (!client || !verbunden) return;
  const konfig = haKonfig();
  const instanzId = instanz();
  const merk = bekannt();
  const vorher = JSON.stringify(merk);
  const alle = baueGeraete();
  const geraete = alle.filter((g) => !konfig.ohne.includes(g.id));
  const frei = freigegeben(konfig, alle);
  for (const befehl of frei) {
    geraete
      .find((g) => g.id === befehl.geraet)
      ?.werte.push({
        id: befehl.id,
        name: befehl.name,
        art: befehl.art,
        symbol: befehl.symbol,
        einheit: befehl.einheit,
        min: befehl.min,
        max: befehl.max,
        schritt: befehl.schritt,
        optionen: befehl.optionen,
        stufen: befehl.stufen,
        wert: anzeige(befehl),
      });
  }

  for (const geraet of geraete) {
    // Entzogene Befehle ausdrücklich abmelden, sonst blieben sie in Home Assistant stehen.
    const weg = Object.entries(merk[geraet.id] ?? {}).filter(
      ([id, e]) => BEDIENT.has(e.art) && !geraet.werte.some((w) => w.id === id),
    );
    for (const [id] of weg) delete merk[geraet.id][id];
    const ents = {
      ...merk[geraet.id],
      ...Object.fromEntries(geraet.werte.map(({ wert: _w, zusatz, ...e }) => [e.id, { ...e, zusatz: !!zusatz }])),
    };
    merk[geraet.id] = ents;
    if (weg.length) {
      sende(
        `${praefix(konfig)}/device/flux_${instanzId}_${geraet.id}/config`,
        anmeldung(
          geraet,
          ents,
          weg.map(([id, e]) => [id, e.art]),
        ),
        1,
      );
    }

    sende(`${praefix(konfig)}/device/flux_${instanzId}_${geraet.id}/config`, anmeldung(geraet, ents), 1);
    sende(`flux/${instanzId}/${geraet.id}/status`, geraet.da ? "online" : "offline");
    if (geraet.da) {
      sende(
        `flux/${instanzId}/${geraet.id}/werte`,
        JSON.stringify(
          Object.fromEntries(Object.keys(ents).map((id) => [id, geraet.werte.find((w) => w.id === id)?.wert ?? null])),
        ),
      );
    }

    for (const w of geraet.werte)
      if (w.zusatz) sende(`flux/${instanzId}/${geraet.id}/${w.id}`, JSON.stringify(w.zusatz));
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
      if (pausiert.has(id) && !konfig.ohne.includes(id)) {
        sende(`flux/${instanzId}/${id}/status`, "offline");
        continue;
      }
      entferne(konfig, id, merk[id]);
      delete merk[id];
    }
  }

  if (JSON.stringify(merk) !== vorher) db.setSettingRaw("haGeraete", JSON.stringify(merk));
  hoere(frei.length > 0);
  sende(`flux/${instanzId}/status`, "online", 1);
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
  const treffer = new RegExp(`^flux/${instanz()}/([a-z0-9_]+)/([a-z0-9_]+)(?:/([a-z]+))?/set$`).exec(thema);
  if (!treffer) return;
  // Gespeicherte Nachrichten kämen bei jeder Verbindung erneut und würden immer wieder schalten.
  if (gespeichert) return db.addLog(db.LOG_LEVELS.warn, "homeassistant", `Gespeicherten Befehl ignoriert: ${thema}`);
  const suche = () =>
    freigegeben(haKonfig(), baueGeraete()).find((b) => b.id === treffer[2] && b.geraet === treffer[1]);
  const anzukuendigen = suche();
  if (!anzukuendigen || wert.length > 100) {
    return db.addLog(
      db.LOG_LEVELS.warn,
      "homeassistant",
      `Befehl abgelehnt, nicht freigegeben: ${treffer[1]}/${treffer[2]}`,
    );
  }
  void fuehreAus(anzukuendigen.id, treffer[3], wert, suche, () => {
    try {
      haSende();
    } catch {
      /* der nächste Takt sendet wieder */
    }
  });
}

function entferne(konfig: HaKonfig, id: string, ents: Record<string, Entitaet>): void {
  const instanzId = instanz();
  for (const topic of [
    `${praefix(konfig)}/device/flux_${instanzId}_${id}/config`,
    ...[
      "status",
      "werte",
      ...Object.entries(ents)
        .filter(([, e]) => e.zusatz)
        .map(([x]) => x),
    ].map((x) => `flux/${instanzId}/${id}/${x}`),
  ]) {
    gesendet.delete(topic);
    client!.publish(topic, "", { retain: true, qos: 1 });
  }
}

function trenne(): Promise<void> {
  const verbindung = client;
  client = null;
  if (takt) clearInterval(takt);
  takt = null;
  gesendet.clear();
  if (!verbindung) return Promise.resolve();
  const warVerbunden = verbunden;
  verbunden = false;
  verbindung.removeAllListeners();
  verbindung.on("error", () => {});
  return new Promise((ok) => {
    const fertig = () => {
      clearTimeout(wecker);
      ok();
    };
    const wecker = setTimeout(() => {
      verbindung.end(true);
      ok();
    }, 3000);
    if (warVerbunden) {
      verbindung.publish(`flux/${instanz()}/status`, "offline", { retain: true, qos: 1 }, () =>
        verbindung.end(false, {}, fertig),
      );
    } else {
      verbindung.end(true, {}, fertig);
    }
  });
}

// Verbindung nach Home Assistant neu aufbauen, auch nach geänderten Einstellungen.
export async function starteHomeAssistant(): Promise<void> {
  const ich = ++startNr;
  await trenne();
  fehler = null;
  haGesehen = null;
  const konfig = haKonfig().an ? await mitDienst(haKonfig()) : haKonfig();
  const url = brokerUrl(konfig.adresse);
  if (ich !== startNr) return; // inzwischen neu gestartet oder beendet
  // Beim Start des Rechners ist die Mosquitto-App womöglich noch nicht so weit.
  if (nochmal) clearTimeout(nochmal);
  nochmal = null;
  if (ALS_APP && konfig.an && !url) {
    fehler = "Home Assistant nennt keinen MQTT-Broker";
    nochmal = setTimeout(() => void starteHomeAssistant(), 30_000);
    return;
  }

  if (!konfig.an || !url || DEMO) return void behoben("homeassistant");
  const neuerClient = mqtt.connect(url, {
    ...optionen(konfig),
    clientId: `flux_${instanz()}`,
    reconnectPeriod: 10_000,
    will: { topic: `flux/${instanz()}/status`, payload: Buffer.from("offline"), retain: true, qos: 1 },
  });

  client = neuerClient;
  const melde = () => {
    const erklaerung = erklaereMqtt(fehler ?? "Keine Verbindung");
    stoerung(
      "homeassistant",
      {
        stufe: "warnung",
        titel: "Home Assistant bekommt keine Werte",
        folge: "Die Geräte von FLUX sind dort „nicht verfügbar“, Automatisierungen damit laufen nicht.",
        tun: erklaerung.tun ?? "Prüfe, ob der MQTT-Broker läuft.",
        detail: mitTechnik(erklaerung),
        seite: "senken",
      },
      { nachMin: 5 },
    );
  };

  neuerClient.on("connect", () => {
    verbunden = true;
    fehler = null;
    behoben("homeassistant");
    gesendet.clear();
    hoert = false;
    neuerClient.subscribe(`${praefix(konfig)}/status`);
    haSende();
  });

  neuerClient.on("close", () => {
    verbunden = false;
    melde();
  });
  neuerClient.on("error", (e) => {
    fehler = (e as any)?.errors?.[0]?.message || e?.message || (e as any)?.code || String(e);
  });

  // Home Assistant meldet seinen Start. Dann alles noch einmal schicken, verteilt über ein
  // paar Sekunden, damit nicht alle Geräte gleichzeitig senden.
  neuerClient.on("message", (topic, puffer, paket) => {
    if (topic !== `${praefix(konfig)}/status`) return befehl(topic, puffer.toString(), paket.retain);
    if (puffer.toString() !== "online") return;
    haGesehen = Date.now();
    setTimeout(
      () => {
        if (client === neuerClient) {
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
    } catch (e) {
      fehler = meldungVon(e);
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
export function erklaereMqtt(meldung: string): Erklaerung {
  if (/keinen MQTT-Broker/.test(meldung)) {
    return {
      text: meldung,
      tun: "Installiere und starte in Home Assistant unter Einstellungen, Apps den „Mosquitto broker“.",
    };
  }

  if (/not authori[sz]ed|bad user|identifier rejected/i.test(meldung)) {
    return {
      text: "Der Broker lehnt die Anmeldung ab.",
      technisch: meldung,
      tun: "Prüfe Benutzer und Passwort. Bei der Mosquitto-App ist das ein Benutzer von Home Assistant.",
    };
  }

  return erklaere(meldung);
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
  const konfig = await mitDienst(roh);
  if (ALS_APP && !konfig.adresse) {
    return {
      ok: false,
      error: "In Home Assistant läuft kein MQTT-Broker",
      tun: "Installiere und starte dort unter Einstellungen, Apps den „Mosquitto broker“.",
    };
  }

  const url = brokerUrl(konfig.adresse);
  if (!url) return Promise.resolve({ ok: false, error: "Die Adresse des Brokers ist ungültig. Beispiel: 192.168.1.5" });
  if (DEMO) return Promise.resolve({ ok: false, error: "In der Demo gibt es keine Verbindung nach außen." });
  return new Promise((antwort) => {
    const client = mqtt.connect(url, { ...optionen(konfig), connectTimeout: 6000, reconnectPeriod: 0 });
    const thema = `flux/pruefung/${randomBytes(4).toString("hex")}`;
    const vorhanden = new Set<string>();
    let letzter = "",
      steht = false;
    const ende = (r: { ok: boolean; error?: string; tun?: string; technisch?: string }) => {
      clearTimeout(wecker);
      client.removeAllListeners();
      client.on("error", () => {});
      client.end(true);
      antwort(r);
    };

    const schlecht = (m: string) => {
      const u = erklaereMqtt(m);
      ende({ ok: false, error: u.text, tun: u.tun, technisch: u.technisch });
    };

    const wecker = setTimeout(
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

    const themen = [thema, `${praefix(konfig)}/device/${thema.replace(/\//g, "_")}/pruefung`];
    client.on("connect", () => {
      steht = true;
      client.subscribe(themen, () => {
        for (const x of themen) client.publish(x, "1");
      });
    });

    client.on("message", (x) => {
      vorhanden.add(x);
      if (vorhanden.size === themen.length) ende({ ok: true });
    });
    client.on("error", (e) =>
      schlecht((e as any)?.errors?.[0]?.message || e?.message || (e as any)?.code || String(e)),
    );
    client.on("close", () => {
      if (!steht) schlecht(letzter || "ECONNREFUSED");
    });
  });
}

function befehlsliste() {
  const konfig = haKonfig();
  const geraete = baueGeraete();
  return baueBefehle(new Set(geraete.map((x) => x.id))).map((b) => ({
    id: b.id,
    gruppe: b.gruppe,
    name: b.name,
    hinweis: b.hinweis ?? null,
    frei: konfig.bedienung.includes(b.id),
    gesendet: !konfig.ohne.includes(b.geraet),
  }));
}

// Zustand für die Einstellungsseite, ohne Passwort.
export function haStand() {
  const { passwort, ...konfig } = haKonfig();
  return {
    ok: true,
    konfig: { ...konfig, passwortGesetzt: !!passwort },
    app: ALS_APP,
    demo: DEMO,
    verbunden,
    fehler: konfig.an && !verbunden && fehler ? erklaereMqtt(fehler) : null,
    zuletzt,
    haGesehen,
    geraete: baueGeraete().map((g) => ({
      id: g.id,
      name: g.name,
      art: g.modell,
      raum: g.raum ?? null,
      da: g.da,
      an: !konfig.ohne.includes(g.id),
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
  const konfig = haKonfig();
  const gemerkte = bekannt();
  for (const [id, e] of Object.entries(gemerkte)) entferne(konfig, id, e);
  db.setSettingRaw("haGeraete", "{}");
  db.setSettingRaw("haKonfig", JSON.stringify({ ...konfig, an: false }));
  client.publish(`flux/${instanz()}/status`, "", { retain: true, qos: 1 });
  const verbindung = client;
  client = null;
  verbunden = false;
  if (takt) clearInterval(takt);
  takt = null;
  gesendet.clear();
  await new Promise<void>((ok) => {
    const t = setTimeout(() => {
      verbindung.end(true);
      ok();
    }, 4000);
    verbindung.end(false, {}, () => {
      clearTimeout(t);
      ok();
    });
  });

  return { ok: true };
}
