// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Welche Geräte und Werte Home Assistant von FLUX bekommt.
//
// Für das Energie-Dashboard zählen nur Zählerstände (zustand "total_increasing"). Damit
// dort nichts doppelt auftaucht, tragen Tageswerte wie „Netzbezug heute“ keine solche
// Kennzeichnung. Daten von Nachbarn (§ 42c), Kameras, Zugang und Alarmanlage werden nie
// gesendet, ebenso Hue und Homematic, die Home Assistant selbst anbinden kann.

import type { SystemArt } from "../systeme/ausdruck.js";
import { getLetzteCo2Intensitaet } from "../co2.js";
import { einspeiseVerguetungVS } from "../costs.js";
import { brennstoffLive } from "../brennstoff.js";
import * as db from "../db.js";
import { getEebusState } from "../eebus.js";
import { day, live } from "../poller.js";
import { batteryOutMeter, batteryOutHasReturn, energyMetricOf, lastRead, powerOf } from "../poller/messwerte.js";
import { stummeQuellen } from "../poller/pruefung.js";
import { aktuellerBezugspreis, currentSpotPrice } from "../poller/preise.js";
import { sources } from "../poller/zustand.js";
import * as pvanlagen from "../pvanlagen.js";
import type { SourceConfig } from "../sources.js";
import { getStoerungen } from "../stoerungen.js";
import type { ConsumerEntry } from "../types.js";
import { updateStand } from "../updates.js";
import { APP_VERSION } from "../version.js";

export type Bedienart = "switch" | "select" | "number" | "button" | "climate"; // siehe bedienung.ts

export interface Entitaet {
  id: string;
  name: string;
  art: "sensor" | "binary_sensor" | "update" | Bedienart;
  klasse?: string;
  einheit?: string;
  zustand?: "measurement" | "total_increasing";
  stellen?: number;
  symbol?: string;
  nebensache?: boolean;
  zunaechstAus?: boolean;
  zusatz?: boolean;
  min?: number;
  max?: number;
  schritt?: number;
  optionen?: string[];
  stufen?: string[];
}

export interface Wert extends Omit<Entitaet, "zusatz"> {
  wert: unknown;
  zusatz?: object;
}

export interface Geraet {
  id: string;
  name: string;
  modell: string;
  raum?: string;
  da: boolean;
  werte: Wert[];
}

const zahl = (v: unknown, stellen: number): number | null =>
  typeof v === "number" && Number.isFinite(v) ? Number(v.toFixed(stellen)) : null;

const watt = (id: string, name: string, v: unknown): Wert => ({
  id,
  name,
  art: "sensor",
  klasse: "power",
  einheit: "W",
  zustand: "measurement",
  stellen: 0,
  wert: zahl(v, 0),
});

const heute = (id: string, name: string, v: unknown): Wert => ({
  id,
  name,
  art: "sensor",
  klasse: "energy",
  einheit: "kWh",
  stellen: 2,
  wert: zahl(v, 3),
});

const euro = (id: string, name: string, v: unknown): Wert => ({
  id,
  name,
  art: "sensor",
  klasse: "monetary",
  einheit: "EUR",
  stellen: 2,
  wert: zahl(v, 2),
});

const zaehler = (id: string, name: string, v: number | null | undefined, merker: string, tag?: string): Wert => ({
  id,
  name,
  art: "sensor",
  klasse: "energy",
  einheit: "kWh",
  zustand: "total_increasing",
  stellen: 2,
  wert: zahl(pruefeZaehler(merker, v, tag), 3),
});

// Zählerstände absichern. Home Assistant deutet jeden Rückgang als neuen Zähler und zählt
// den ganzen Stand noch einmal. Ein einzelner Aussetzer (0 oder ein Sprung) würde dort also
// dauerhaft falsche Kilowattstunden hinterlassen. Rückgänge und unmögliche Sprünge gelten
// deshalb erst, wenn sie zehn Minuten anhalten (Gerät getauscht).
const staende = new Map<string, { v: number; t: number; tag?: string; neu?: { v: number; seit: number } }>();

// Zählerstand, der nach Home Assistant darf. Bei einem unglaubwürdigen Wert der letzte gute.
export function pruefeZaehler(
  id: string,
  v: number | null | undefined,
  tag?: string,
  jetzt = Date.now(),
): number | null {
  const s = staende.get(id);
  if (v == null || !Number.isFinite(v) || v < 0 || (v === 0 && !tag && !s)) return s && s.tag === tag ? s.v : null;
  if (!s || s.tag !== tag) {
    staende.set(id, { v, t: jetzt, tag });
    return v;
  } // erster Wert oder neuer Tag
  const erlaubt = 5 + ((jetzt - s.t) / 3600_000) * 100; // kWh: großzügig 100 kW Dauerleistung
  if (v >= s.v && v - s.v <= erlaubt) {
    staende.set(id, { v, t: jetzt, tag });
    return v;
  }
  const n =
    s.neu && Math.abs(v - s.neu.v) <= 5 + ((jetzt - s.neu.seit) / 3600_000) * 100 && v >= s.neu.v
      ? s.neu
      : { v, seit: jetzt };
  if (jetzt - n.seit >= 600_000) {
    staende.set(id, { v, t: jetzt, tag });
    return v;
  }
  s.neu = n;
  return s.v;
}

// Gemerkte Zählerstände verwerfen.
export const vergissZaehler = () => staende.clear();

const EINHEIT: Record<string, [string, string]> = {
  "°C": ["°C", "temperature"],
  W: ["W", "power"],
  kW: ["kW", "power"],
  V: ["V", "voltage"],
  A: ["A", "current"],
  Hz: ["Hz", "frequency"],
  "l/min": ["L/min", "volume_flow_rate"],
  "L/min": ["L/min", "volume_flow_rate"],
  bar: ["bar", "pressure"],
  hPa: ["hPa", "pressure"],
  ppm: ["ppm", "carbon_dioxide"],
};

// Namen in eine Kennung aus kleinen Buchstaben, Ziffern und Unterstrichen wandeln.
export const kennung = (s: string) =>
  s
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "") || "wert";

const BETRIEBSART = [
  "Heizen",
  "Kühlen",
  "Auto (Heizen)",
  "Warmwasser",
  "Heizen + Warmwasser",
  "Kühlen + Warmwasser",
  "Auto + Warmwasser",
  "Auto (Kühlen)",
  "Auto (Kühlen) + Warmwasser",
]; // HeishaMon, Operating_Mode_State

// Alle weiteren Werte einer Quelle, wie sie auch unter Status stehen.
function weitere(s: SourceConfig, schon: Set<string>): Wert[] {
  const fertig = new Set(
    (s.fields ?? [])
      .filter((f) => ["power", "energyTotal", "energyReturnTotal", "gridInTotal", "gridOutTotal"].includes(f.metric))
      .map((f) => f.label),
  );

  const out: Wert[] = [];
  for (const d of lastRead[s.id]?.display ?? []) {
    const name = String(d.label ?? "").trim();
    if (!name || fertig.has(d.label) || out.length >= 80) continue;
    const id = kennung(name);
    if (schon.has(id)) continue;
    schon.add(id); // z. B. der Ladestand steht schon oben
    const e = EINHEIT[d.unit];
    const prozent = d.unit === "%";
    const wichtig = !!d.zweck || d.unit === "°C";
    const rest = { nebensache: !wichtig, zunaechstAus: !wichtig };
    if (
      s.deviceType === "heatpump" &&
      d.zweck === "betriebsmodus" &&
      BETRIEBSART[Number(d.value)] &&
      String(d.value).trim() !== ""
    ) {
      out.push({ id, name, art: "sensor", wert: BETRIEBSART[Number(d.value)], ...rest });
    } else if (typeof d.value === "boolean") {
      out.push({ id, name, art: "binary_sensor", wert: d.value, ...rest });
    } else if (typeof d.value === "number") {
      out.push({
        id,
        name,
        art: "sensor",
        einheit: e?.[0] ?? (d.unit || undefined),
        klasse: e?.[1] ?? (d.unit === "kWh" ? "energy" : prozent && d.zweck === "ladestand" ? "battery" : undefined),
        zustand: d.unit === "kWh" || !d.unit ? undefined : "measurement",
        wert: zahl(d.value, 2),
        ...rest,
      });
    } else {
      out.push({
        id,
        name,
        art: "sensor",
        wert: d.value == null || d.value === "" ? null : String(d.value).slice(0, 250),
        ...rest,
      });
    }
  }

  return out;
}

const tagIso = (plus = 0) => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + plus).toLocaleDateString("sv-SE");
};

// Börsenpreise für heute und morgen als Liste, etwa für Diagramme und Automatisierungen.
let preisCache = { schluessel: "", liste: [] as Array<{ start: string; preis: number }> };

function preisListe() {
  const tage = [tagIso(), tagIso(1)].map((t) => ({ t, p: db.getSpotpreise(t)?.prices ?? [] }));
  const schluessel = tage.map((x) => `${x.t}:${x.p.length}`).join();
  if (preisCache.schluessel !== schluessel) {
    preisCache = {
      schluessel,
      liste: tage.flatMap(({ t, p }) => {
        const [j, m, d] = t.split("-").map(Number);
        const ab = new Date(j, m - 1, d).getTime();
        const min = p.length <= 25 ? 60 : 15;
        return p.map((ct, i) => ({
          start: new Date(ab + i * min * 60_000).toISOString().replace(".000", ""),
          preis: Number((ct / 100).toFixed(5)),
        }));
      }),
    };
  }

  return preisCache.liste;
}

function haus(): Geraet {
  const eff = db.effectiveSettings(tagIso());
  const spot = currentSpotPrice();
  const hat = (r: (s: SourceConfig) => boolean) => sources.some((s) => s.enabled && r(s));
  const pv = hat((s) => s.role === "pv");
  const netz = hat((s) => s.role === "grid" || s.role === "gridEmu");
  const pvAc = Math.max(0, live.pvPower - live.pvDcPower);
  const w: Wert[] = [];
  if (netz) {
    w.push(
      watt("netzleistung", "Netzleistung", live.gridPower),
      zaehler("netzbezug", "Netzbezug", live.gridInTotal || null, "netz.ein"),
      zaehler("einspeisung", "Einspeisung", live.gridOutTotal || null, "netz.aus"),
      watt(
        "hausverbrauch",
        "Hausverbrauch",
        Math.max(0, pvAc + live.batteryOutPower + live.gridPower - live.batteryInPower),
      ),
      heute("netzbezug_heute", "Netzbezug heute", day.gridDayBezug),
      heute("einspeisung_heute", "Einspeisung heute", day.gridDayEingespeist),
      heute("verbrauch_heute", "Hausverbrauch heute", day.hausverbrauchDayMonoton),
      euro("kosten_heute", "Stromkosten heute", day.tagesBezugskosten),
      euro("verguetung_heute", "Einspeisevergütung heute", day.tagesEinspeiseverguetung),
    );
  }

  if (pv) {
    const h = pvanlagen.loadStoredPrognose(tagIso());
    const m = pvanlagen.loadStoredPrognose(tagIso(1));
    w.push(watt("pv_leistung", "PV-Leistung", live.pvPower), heute("pv_heute", "PV-Ertrag heute", day.pvDay), {
      id: "autarkie_heute",
      name: "Autarkie heute",
      art: "sensor",
      einheit: "%",
      zustand: "measurement",
      stellen: 0,
      symbol: "home-battery",
      wert: zahl(day.energyAutarkie, 1),
    });

    if (pvanlagen.aktivePvAnlagen().length || h.vorhanden) {
      w.push(
        heute("prognose_heute", "PV-Prognose heute", h.vorhanden ? h.kwhTotal : null),
        heute("prognose_rest", "PV-Prognose Rest heute", h.vorhanden ? h.remainingKwh : null),
        heute("prognose_morgen", "PV-Prognose morgen", m.vorhanden ? m.kwhTotal : null),
      );
    }
  }

  const preis = (id: string, name: string, v: number | null, zusatz?: object): Wert => ({
    id,
    name,
    art: "sensor",
    einheit: "EUR/kWh",
    zustand: "measurement",
    stellen: 4,
    symbol: "cash",
    wert: zahl(v, 5),
    zusatz,
  });

  w.push(
    preis("strompreis", "Strompreis", aktuellerBezugspreis()),
    preis("verguetung", "Einspeisevergütung", einspeiseVerguetungVS(eff, spot)),
  );
  if (spot != null || preisListe().length) {
    w.push(preis("boersenpreis", "Börsenstrompreis", spot == null ? null : spot / 100, { preise: preisListe() }));
  }
  const co2 = getLetzteCo2Intensitaet();
  if (co2 || hat((s) => s.role === "entsoe")) {
    w.push({
      id: "co2",
      name: "CO₂ im Netzstrom",
      art: "sensor",
      einheit: "g/kWh",
      zustand: "measurement",
      stellen: 0,
      symbol: "molecule-co2",
      wert: co2 && Date.now() - co2.ts < 6 * 3600_000 ? zahl(co2.gPerKwh, 0) : null,
    });
  }

  if (hat((s) => s.role === "water")) {
    const v = db.getLetzterWasserStand()?.stand;
    w.push({
      id: "wasser",
      name: "Wasserzähler",
      art: "sensor",
      klasse: "water",
      einheit: "m³",
      zustand: "total_increasing",
      stellen: 3,
      wert: zahl(pruefeZaehler("wasser", v || null), 3),
    });
  }

  // Energie für das Energie-Dashboard gibt es nur für Gas, dort in m³. Alles andere sind einfache Messwerte.
  for (const b of brennstoffLive(powerOf)) {
    const k = kennung(b.id);
    if (b.kw != null) {
      w.push({
        id: `${k}_leistung`,
        name: `${b.label} Leistung`,
        art: "sensor",
        klasse: "power",
        einheit: "kW",
        zustand: "measurement",
        stellen: 1,
        wert: zahl(b.kw, 2),
      });
    }

    if (b.heuteKosten != null) w.push(euro(`${k}_kosten_heute`, `${b.label} Kosten heute`, b.heuteKosten));
    if (b.vorrat != null) {
      w.push({
        id: `${k}_vorrat`,
        name: `${b.label} Vorrat`,
        art: "sensor",
        einheit: b.einheit,
        zustand: "measurement",
        stellen: 0,
        symbol: "storage-tank",
        wert: zahl(b.vorrat, 0),
      });
    }

    const st0 = b.art === "gas" ? db.getBrennstoffStand(b.id)?.stand : null;
    if (st0) {
      w.push({
        id: `${k}_zaehler`,
        name: `${b.label} Zähler`,
        art: "sensor",
        klasse: "gas",
        einheit: "m³",
        zustand: "total_increasing",
        stellen: 2,
        wert: zahl(pruefeZaehler(k, st0), 3),
      });
    }
  }

  const st = getStoerungen().filter((s) => !s.stumm);
  w.push({
    id: "stoerung",
    name: "Störung",
    art: "binary_sensor",
    klasse: "problem",
    wert: st.length > 0,
    zusatz: {
      anzahl: st.length,
      stoerungen: st
        .slice(0, 10)
        .map((s) => ({ titel: s.titel, folge: s.folge, seit: new Date(s.seit).toISOString() })),
    },
  });

  const e = getEebusState();
  if (e.enabled) {
    w.push(
      {
        id: "bezug_begrenzt",
        name: "Bezug begrenzt (§ 14a)",
        art: "binary_sensor",
        symbol: "transmission-tower",
        wert: e.lpc.aktiv,
      },
      {
        id: "einspeisung_begrenzt",
        name: "Einspeisung begrenzt (§ 9)",
        art: "binary_sensor",
        symbol: "transmission-tower",
        wert: e.lpp.aktiv,
      },
    );
  }

  const u = updateStand(APP_VERSION);
  w.push({
    id: "version",
    name: "Version",
    art: "update",
    nebensache: true,
    wert: { installed_version: u.aktuell, latest_version: u.neueste ?? u.aktuell, title: "FLUX", release_url: u.url },
  });

  return { id: "haus", name: "FLUX", modell: "Energiemanagement", da: true, werte: w };
}

const ROLLEN = new Set([
  "pv",
  "acBattery",
  "dcBattery",
  "batteryIn",
  "batteryOut",
  "consumer",
  "evcc",
  "waterTank",
  "airSensor",
  "vallox",
  "mitsubishiAc",
  "prusa",
  "helper",
  "info",
]);

const MODELL: Record<string, string> = {
  pv: "PV-Anlage",
  acBattery: "Batteriespeicher",
  dcBattery: "Batteriespeicher",
  batteryIn: "Ladegerät",
  batteryOut: "Batteriespeicher",
  evcc: "Wallbox",
  waterTank: "Warmwasserspeicher",
  airSensor: "Luftsensor",
  vallox: "Lüftung",
  mitsubishiAc: "Klimaanlage",
  prusa: "3D-Drucker",
  helper: "Sensor",
  info: "Sensor",
};

// Alle Geräte und Werte, die FLUX an eine andere Hauszentrale meldet. Was von ihr selbst kommt, fehlt.
export function baueGeraete(ziel: SystemArt = "homeassistant"): Geraet[] {
  const stumm = new Set(stummeQuellen().map((x) => x.s.id));
  const verbraucher = new Map<string, ConsumerEntry>(live.consumers.map((c) => [c.id, c]));
  // Messgeräte, die nur einer anderen Quelle zuarbeiten, erscheinen dort.
  const teil = new Set(
    sources
      .filter((s) => s.enabled)
      .flatMap((s) => [s.powerSourceId, ...(s.role === "dcBattery" ? [s.dcLinkedBatteryOut, s.dcLinkedCharger] : [])])
      .filter(Boolean) as string[],
  );

  const ac = sources.filter(
    (s) => s.role === "acBattery" && s.enabled && !sources.some((x) => x.powerSourceId === s.id),
  );
  const dc = sources.filter((s) => s.role === "dcBattery" && s.enabled);
  const out = [haus()];
  for (const s of sources) {
    if (s.connection === ziel) continue; // kommt von dort und ist dort schon vorhanden
    if (!s.enabled || s.subordinateOf || teil.has(s.id) || !ROLLEN.has(s.role)) continue;
    const id = kennung(s.id);
    const w: Wert[] = [];
    const c = verbraucher.get(s.id);
    const summe = (...t: Array<number | undefined | null>) =>
      t.some((x) => x == null) ? null : t.reduce<number>((a, b) => a + b!, 0);
    const lade = (v: number | null | undefined) => zaehler("geladen", "Geladen", v, `${id}.ein`);
    const entlade = (v: number | null | undefined) => zaehler("entladen", "Entladen", v, `${id}.aus`);
    if (s.role === "pv") {
      w.push(
        watt("leistung", "Leistung", powerOf(s.id)),
        zaehler(
          "ertrag",
          "Ertrag",
          energyMetricOf(s.id, "energyTotal") ?? lastRead[s.id]?.values.energyTotal,
          `${id}.pv`,
        ),
      );
    } else if (s.role === "acBattery" || s.role === "dcBattery") {
      const b = live.batterySocs?.[s.role === "acBattery" ? ac.indexOf(s) : ac.length + dc.indexOf(s)];
      w.push(
        { ...watt("leistung", "Leistung", b?.power), symbol: "home-battery" },
        {
          id: "ladestand",
          name: "Ladestand",
          art: "sensor",
          klasse: "battery",
          einheit: "%",
          zustand: "measurement",
          stellen: 0,
          wert: zahl(b?.soc, 0),
        },
      );

      if (s.role === "acBattery") {
        const g = energyMetricOf(s.id, "energyTotal");
        const r = energyMetricOf(s.id, "energyReturnTotal");
        if (r != null || merkt(`${id}.aus`)) w.push(entlade(r));
        if ((g != null && r != null) || merkt(`${id}.ein`)) {
          w.push(lade(g != null && r != null ? Math.max(0, g - r) : null));
        }
      } else {
        const aus = sources.find((x) => x.id === s.dcLinkedBatteryOut);
        const ein = [s.dcLinkedPv, s.dcLinkedCharger].filter(Boolean) as string[];
        if (aus) w.push(entlade(batteryOutMeter(aus)));
        if (ein.length) w.push(lade(summe(...ein.map((x) => lastRead[x]?.values.energyTotal))));
      }
    } else if (s.role === "batteryIn") {
      w.push(watt("leistung", "Leistung", powerOf(s.id)), lade(lastRead[s.id]?.values.energyTotal));
    } else if (s.role === "batteryOut") {
      w.push(
        watt("leistung", "Leistung", batteryOutHasReturn(s) ? Math.max(0, -powerOf(s.id)) : Math.abs(powerOf(s.id))),
        entlade(batteryOutMeter(s)),
      );
    } else if (c || s.role === "consumer" || s.role === "evcc") {
      w.push(watt("leistung", "Leistung", c?.power ?? powerOf(s.id)));
      // Echter Zähler, wenn er genau dieses Gerät misst. Sonst die von FLUX aufsummierte Tagesenergie.
      const z = s.powerCorrections?.length
        ? undefined
        : (energyMetricOf(s.id, "energyTotal") ?? lastRead[s.id]?.values.energyTotal);
      const hatZaehler =
        !s.powerCorrections?.length &&
        [s, sources.find((x) => x.id === s.powerSourceId)].some((x) =>
          x?.fields?.some((f) => f.metric === "energyTotal"),
        );

      w.push(
        hatZaehler
          ? zaehler("verbrauch", "Verbrauch", z, `${id}.v`)
          : zaehler("verbrauch", "Verbrauch", c?.energyDay, `${id}.t`, tagIso()),
      );
    }

    w.push(...weitere(s, new Set(w.map((x) => x.id))));
    if (w.length) {
      out.push({
        id,
        name: s.label || s.id,
        modell: s.deviceType === "heatpump" ? "Wärmepumpe" : (MODELL[s.role] ?? "Verbraucher"),
        raum: s.room || undefined,
        da: !stumm.has(s.id) && !stumm.has(s.powerSourceId ?? ""),
        werte: w,
      });
    }
  }

  return out;
}

const merkt = (id: string) => staende.has(id);
