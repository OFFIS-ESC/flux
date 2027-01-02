// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Welche Geräte und Werte Home Assistant von FLUX bekommt.
//
// Für das Energie-Dashboard zählen nur Zählerstände (zustand "total_increasing"). Damit
// dort nichts doppelt auftaucht, tragen Tageswerte wie „Netzbezug heute“ keine solche
// Kennzeichnung. Daten von Nachbarn (§ 42c), Kameras, Zugang und Alarmanlage werden nie
// gesendet, ebenso Hue und Homematic, die Home Assistant selbst anbinden kann.

import { beschreibungZu } from "../geraete/bausteine/beschreibungen.js";
import type { SystemArt } from "../gemeinsam/systeme/ausdruck.js";
import { getLetzteCo2Intensitaet } from "../strom/co2.js";
import { einspeiseVerguetungVS } from "../strom/costs.js";
import { brennstoffLive } from "../waerme/brennstoff.js";
import * as db from "../db.js";
import { getEebusState } from "../strom/eebus.js";
import { day, live } from "../poller.js";
import { batteryOutMeter, batteryOutHasReturn, energyMetricOf, lastRead, powerOf } from "../poller/messwerte.js";
import { stummeQuellen } from "../poller/pruefung.js";
import { aktuellerBezugspreis, currentSpotPrice } from "../poller/preise.js";
import { sources } from "../poller/zustand.js";
import * as pvanlagen from "../strom/pvanlagen.js";
import type { SourceConfig } from "../quellen/sources.js";
import { getStoerungen } from "../betrieb/stoerungen.js";
import type { ConsumerEntry } from "../types.js";
import { updateStand } from "../betrieb/updates.js";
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
  wert: number | null | undefined,
  tag?: string,
  jetzt = Date.now(),
): number | null {
  const stand = staende.get(id);
  if (wert == null || !Number.isFinite(wert) || wert < 0 || (wert === 0 && !tag && !stand))
    return stand && stand.tag === tag ? stand.v : null;
  if (!stand || stand.tag !== tag) {
    staende.set(id, { v: wert, t: jetzt, tag });
    return wert;
  } // erster Wert oder neuer Tag
  const erlaubt = 5 + ((jetzt - stand.t) / 3600_000) * 100; // kWh: großzügig 100 kW Dauerleistung
  if (wert >= stand.v && wert - stand.v <= erlaubt) {
    staende.set(id, { v: wert, t: jetzt, tag });
    return wert;
  }
  const neu =
    stand.neu && Math.abs(wert - stand.neu.v) <= 5 + ((jetzt - stand.neu.seit) / 3600_000) * 100 && wert >= stand.neu.v
      ? stand.neu
      : { v: wert, seit: jetzt };
  if (jetzt - neu.seit >= 600_000) {
    staende.set(id, { v: wert, t: jetzt, tag });
    return wert;
  }
  stand.neu = neu;
  return stand.v;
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
function weitere(quelle: SourceConfig, schon: Set<string>): Wert[] {
  const fertig = new Set(
    (quelle.fields ?? [])
      .filter((f) => ["power", "energyTotal", "energyReturnTotal", "gridInTotal", "gridOutTotal"].includes(f.metric))
      .map((f) => f.label),
  );

  const out: Wert[] = [];
  for (const anzeige of lastRead[quelle.id]?.display ?? []) {
    const name = String(anzeige.label ?? "").trim();
    if (!name || fertig.has(anzeige.label) || out.length >= 80) continue;
    const id = kennung(name);
    if (schon.has(id)) continue;
    schon.add(id); // z. B. der Ladestand steht schon oben
    const einheit = EINHEIT[anzeige.unit];
    const prozent = anzeige.unit === "%";
    const wichtig = !!anzeige.zweck || anzeige.unit === "°C";
    const rest = { nebensache: !wichtig, zunaechstAus: !wichtig };
    if (
      quelle.deviceType === "heatpump" &&
      anzeige.zweck === "betriebsmodus" &&
      BETRIEBSART[Number(anzeige.value)] &&
      String(anzeige.value).trim() !== ""
    ) {
      out.push({ id, name, art: "sensor", wert: BETRIEBSART[Number(anzeige.value)], ...rest });
    } else if (typeof anzeige.value === "boolean") {
      out.push({ id, name, art: "binary_sensor", wert: anzeige.value, ...rest });
    } else if (typeof anzeige.value === "number") {
      out.push({
        id,
        name,
        art: "sensor",
        einheit: einheit?.[0] ?? (anzeige.unit || undefined),
        klasse:
          einheit?.[1] ??
          (anzeige.unit === "kWh" ? "energy" : prozent && anzeige.zweck === "ladestand" ? "battery" : undefined),
        zustand: anzeige.unit === "kWh" || !anzeige.unit ? undefined : "measurement",
        wert: zahl(anzeige.value, 2),
        ...rest,
      });
    } else {
      out.push({
        id,
        name,
        art: "sensor",
        wert: anzeige.value == null || anzeige.value === "" ? null : String(anzeige.value).slice(0, 250),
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
  const werte: Wert[] = [];
  if (netz) {
    werte.push(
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
    const prognoseHeute = pvanlagen.loadStoredPrognose(tagIso());
    const prognoseMorgen = pvanlagen.loadStoredPrognose(tagIso(1));
    werte.push(watt("pv_leistung", "PV-Leistung", live.pvPower), heute("pv_heute", "PV-Ertrag heute", day.pvDay), {
      id: "autarkie_heute",
      name: "Autarkie heute",
      art: "sensor",
      einheit: "%",
      zustand: "measurement",
      stellen: 0,
      symbol: "home-battery",
      wert: zahl(day.energyAutarkie, 1),
    });

    if (pvanlagen.aktivePvAnlagen().length || prognoseHeute.vorhanden) {
      werte.push(
        heute("prognose_heute", "PV-Prognose heute", prognoseHeute.vorhanden ? prognoseHeute.kwhTotal : null),
        heute("prognose_rest", "PV-Prognose Rest heute", prognoseHeute.vorhanden ? prognoseHeute.remainingKwh : null),
        heute("prognose_morgen", "PV-Prognose morgen", prognoseMorgen.vorhanden ? prognoseMorgen.kwhTotal : null),
      );
    }
  }

  const preis = (id: string, name: string, wert: number | null, zusatz?: object): Wert => ({
    id,
    name,
    art: "sensor",
    einheit: "EUR/kWh",
    zustand: "measurement",
    stellen: 4,
    symbol: "cash",
    wert: zahl(wert, 5),
    zusatz,
  });

  werte.push(
    preis("strompreis", "Strompreis", aktuellerBezugspreis()),
    preis("verguetung", "Einspeisevergütung", einspeiseVerguetungVS(eff, spot)),
  );
  if (spot != null || preisListe().length) {
    werte.push(preis("boersenpreis", "Börsenstrompreis", spot == null ? null : spot / 100, { preise: preisListe() }));
  }
  const co2 = getLetzteCo2Intensitaet();
  if (co2 || hat((s) => s.role === "entsoe")) {
    werte.push({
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
    const zaehlerstand = db.getLetzterWasserStand()?.stand;
    werte.push({
      id: "wasser",
      name: "Wasserzähler",
      art: "sensor",
      klasse: "water",
      einheit: "m³",
      zustand: "total_increasing",
      stellen: 3,
      wert: zahl(pruefeZaehler("wasser", zaehlerstand || null), 3),
    });
  }

  // Energie für das Energie-Dashboard gibt es nur für Gas, dort in m³. Alles andere sind einfache Messwerte.
  for (const live of brennstoffLive(powerOf)) {
    const kennungB = kennung(live.id);
    if (live.kw != null) {
      werte.push({
        id: `${kennungB}_leistung`,
        name: `${live.label} Leistung`,
        art: "sensor",
        klasse: "power",
        einheit: "kW",
        zustand: "measurement",
        stellen: 1,
        wert: zahl(live.kw, 2),
      });
    }

    if (live.heuteKosten != null)
      werte.push(euro(`${kennungB}_kosten_heute`, `${live.label} Kosten heute`, live.heuteKosten));
    if (live.vorrat != null) {
      werte.push({
        id: `${kennungB}_vorrat`,
        name: `${live.label} Vorrat`,
        art: "sensor",
        einheit: live.einheit,
        zustand: "measurement",
        stellen: 0,
        symbol: "storage-tank",
        wert: zahl(live.vorrat, 0),
      });
    }

    const st0 = live.art === "gas" ? db.getBrennstoffStand(live.id)?.stand : null;
    if (st0) {
      werte.push({
        id: `${kennungB}_zaehler`,
        name: `${live.label} Zähler`,
        art: "sensor",
        klasse: "gas",
        einheit: "m³",
        zustand: "total_increasing",
        stellen: 2,
        wert: zahl(pruefeZaehler(kennungB, st0), 3),
      });
    }
  }

  const stoerungen = getStoerungen().filter((s) => !s.stumm);
  werte.push({
    id: "stoerung",
    name: "Störung",
    art: "binary_sensor",
    klasse: "problem",
    wert: stoerungen.length > 0,
    zusatz: {
      anzahl: stoerungen.length,
      stoerungen: stoerungen
        .slice(0, 10)
        .map((s) => ({ titel: s.titel, folge: s.folge, seit: new Date(s.seit).toISOString() })),
    },
  });

  const zustand = getEebusState();
  if (zustand.enabled) {
    werte.push(
      {
        id: "bezug_begrenzt",
        name: "Bezug begrenzt (§ 14a)",
        art: "binary_sensor",
        symbol: "transmission-tower",
        wert: zustand.lpc.aktiv,
      },
      {
        id: "einspeisung_begrenzt",
        name: "Einspeisung begrenzt (§ 9)",
        art: "binary_sensor",
        symbol: "transmission-tower",
        wert: zustand.lpp.aktiv,
      },
    );
  }

  const stand = updateStand(APP_VERSION);
  werte.push({
    id: "version",
    name: "Version",
    art: "update",
    nebensache: true,
    wert: {
      installed_version: stand.aktuell,
      latest_version: stand.neueste ?? stand.aktuell,
      title: "FLUX",
      release_url: stand.url,
    },
  });

  return { id: "haus", name: "FLUX", modell: "Energiemanagement", da: true, werte: werte };
}

// Gerätebausteine melden sich von selbst, außer ihre Beschreibung schließt das aus.
const meldetSich = (rolle: string) => {
  const beschreibung = beschreibungZu(rolle);
  return !!beschreibung && !beschreibung.nurInFlux;
};

const ROLLEN = new Set([
  "pv",
  "acBattery",
  "dcBattery",
  "batteryIn",
  "batteryOut",
  "consumer",
  "evcc",
  "waterTank",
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

  const acSpeicher = sources.filter(
    (s) => s.role === "acBattery" && s.enabled && !sources.some((x) => x.powerSourceId === s.id),
  );
  const dcSpeicher = sources.filter((s) => s.role === "dcBattery" && s.enabled);
  const out = [haus()];
  for (const quelle of sources) {
    if (quelle.connection === ziel) continue; // kommt von dort und ist dort schon vorhanden
    if (
      !quelle.enabled ||
      quelle.subordinateOf ||
      teil.has(quelle.id) ||
      !(ROLLEN.has(quelle.role) || meldetSich(quelle.role))
    )
      continue;
    const id = kennung(quelle.id);
    const werte: Wert[] = [];
    const verbrauch = verbraucher.get(quelle.id);
    const summe = (...t: Array<number | undefined | null>) =>
      t.some((x) => x == null) ? null : t.reduce<number>((a, b) => a + b!, 0);
    const lade = (v: number | null | undefined) => zaehler("geladen", "Geladen", v, `${id}.ein`);
    const entlade = (v: number | null | undefined) => zaehler("entladen", "Entladen", v, `${id}.aus`);
    if (quelle.role === "pv") {
      werte.push(
        watt("leistung", "Leistung", powerOf(quelle.id)),
        zaehler(
          "ertrag",
          "Ertrag",
          energyMetricOf(quelle.id, "energyTotal") ?? lastRead[quelle.id]?.values.energyTotal,
          `${id}.pv`,
        ),
      );
    } else if (quelle.role === "acBattery" || quelle.role === "dcBattery") {
      const speicher =
        live.batterySocs?.[
          quelle.role === "acBattery" ? acSpeicher.indexOf(quelle) : acSpeicher.length + dcSpeicher.indexOf(quelle)
        ];
      werte.push(
        { ...watt("leistung", "Leistung", speicher?.power), symbol: "home-battery" },
        {
          id: "ladestand",
          name: "Ladestand",
          art: "sensor",
          klasse: "battery",
          einheit: "%",
          zustand: "measurement",
          stellen: 0,
          wert: zahl(speicher?.soc, 0),
        },
      );

      if (quelle.role === "acBattery") {
        const g = energyMetricOf(quelle.id, "energyTotal");
        const r = energyMetricOf(quelle.id, "energyReturnTotal");
        if (r != null || merkt(`${id}.aus`)) werte.push(entlade(r));
        if ((g != null && r != null) || merkt(`${id}.ein`)) {
          werte.push(lade(g != null && r != null ? Math.max(0, g - r) : null));
        }
      } else {
        const aus = sources.find((x) => x.id === quelle.dcLinkedBatteryOut);
        const ein = [quelle.dcLinkedPv, quelle.dcLinkedCharger].filter(Boolean) as string[];
        if (aus) werte.push(entlade(batteryOutMeter(aus)));
        if (ein.length) werte.push(lade(summe(...ein.map((x) => lastRead[x]?.values.energyTotal))));
      }
    } else if (quelle.role === "batteryIn") {
      werte.push(watt("leistung", "Leistung", powerOf(quelle.id)), lade(lastRead[quelle.id]?.values.energyTotal));
    } else if (quelle.role === "batteryOut") {
      werte.push(
        watt(
          "leistung",
          "Leistung",
          batteryOutHasReturn(quelle) ? Math.max(0, -powerOf(quelle.id)) : Math.abs(powerOf(quelle.id)),
        ),
        entlade(batteryOutMeter(quelle)),
      );
    } else if (verbrauch || quelle.role === "consumer" || quelle.role === "evcc") {
      werte.push(watt("leistung", "Leistung", verbrauch?.power ?? powerOf(quelle.id)));
      // Echter Zähler, wenn er genau dieses Gerät misst. Sonst die von FLUX aufsummierte Tagesenergie.
      const zaehlergroesse = quelle.powerCorrections?.length
        ? undefined
        : (energyMetricOf(quelle.id, "energyTotal") ?? lastRead[quelle.id]?.values.energyTotal);
      const hatZaehler =
        !quelle.powerCorrections?.length &&
        [quelle, sources.find((x) => x.id === quelle.powerSourceId)].some((x) =>
          x?.fields?.some((f) => f.metric === "energyTotal"),
        );

      werte.push(
        hatZaehler
          ? zaehler("verbrauch", "Verbrauch", zaehlergroesse, `${id}.v`)
          : zaehler("verbrauch", "Verbrauch", verbrauch?.energyDay, `${id}.t`, tagIso()),
      );
    }

    werte.push(...weitere(quelle, new Set(werte.map((x) => x.id))));
    if (werte.length) {
      out.push({
        id,
        name: quelle.label || quelle.id,
        modell:
          quelle.deviceType === "heatpump"
            ? "Wärmepumpe"
            : (beschreibungZu(quelle.role)?.kurz ??
              beschreibungZu(quelle.role)?.name ??
              MODELL[quelle.role] ??
              "Verbraucher"),
        raum: quelle.room || undefined,
        da: !stumm.has(quelle.id) && !stumm.has(quelle.powerSourceId ?? ""),
        werte: werte,
      });
    }
  }

  return out;
}

const merkt = (id: string) => staende.has(id);
