// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Die Zuordnung aus dem Energie-Dashboard von Home Assistant in Quellen übersetzen.
// Home Assistant hat das Format mehrfach geändert, gelesen werden alle drei: getrennte Listen für
// Bezug und Einspeisung, ein Eintrag je Netzanschluss, und seit Ende 2026 resource und type.

import { meldungVon } from "../gemeinsam/fehlermeldung.js";
import * as db from "../db.js";
import type { SourceConfig } from "../quellen/sources.js";
import { erkenne, felderFuer, ROLLE, STROM } from "./geraetearten.js";
import { zerlege } from "../gemeinsam/systeme/ausdruck.js";
import type { HaEntitaet } from "../systeme/zugriff.js";
import { eingangBereit, frageHa, haEntitaeten, schlageVor } from "./eingang.js";

export interface Posten {
  schluessel: string;
  name: string;
  raum: string | null;
  rolleText: string;
  werte: Wert[];
  hinweis?: string;
  gewaehlt: boolean;
  sperre?: string;
  quelle?: Partial<SourceConfig>;
}

// Eine Zeile der Vorschau: welche Entität wofür verwendet wird. `platz` ist die feste Kennung für Änderungen.
export interface Wert {
  platz: string;
  l: string;
  einheit: string;
  entitaet: string;
  name: string | null;
  wert: string | null;
}

const platz = (f: SourceConfig["fields"][number]) => f.zweck ?? f.metric;

const zeilen = (fields: SourceConfig["fields"], entitaeten: Map<string, HaEntitaet>): Wert[] =>
  fields.map((feld) => {
    const entitaet = entitaeten.get(feld.jsonPath.split("#")[0]);
    return {
      platz: platz(feld),
      l: feld.label,
      einheit: feld.unit,
      entitaet: feld.jsonPath,
      name: entitaet?.name ?? null,
      wert: entitaet && !feld.jsonPath.includes("#") ? `${entitaet.wert} ${entitaet.einheit}`.trim() : null,
    };
  });

// Änderungen des Nutzers an der vorgeschlagenen Zuordnung. Leer heißt: diesen Wert nicht verwenden.
export function aendere(
  fields: SourceConfig["fields"],
  neu: unknown,
  alle: HaEntitaet[],
): { fields: SourceConfig["fields"]; error?: string } {
  if (!neu || typeof neu !== "object") return { fields };
  const entitaeten = new Map(alle.map((x) => [x.id, x]));
  const out: SourceConfig["fields"] = [];
  for (const feld of fields) {
    const anzahl = (neu as Record<string, unknown>)[platz(feld)];
    if (typeof anzahl !== "string" || anzahl.trim() === feld.jsonPath) {
      out.push(feld);
      continue;
    }
    const id = anzahl.trim();
    if (!id) continue;
    let teile: string[];
    try {
      teile = zerlege(id).map((t) => t.id);
    } catch {
      return { fields, error: `„${feld.label}“: ${id} ist keine Entität.` };
    }

    const fort = teile.find((t) => !entitaeten.has(t));
    if (!teile.length || fort)
      return { fields, error: `„${feld.label}“: ${fort ?? id} gibt es in Home Assistant nicht.` };
    const entitaet = entitaeten.get(teile[0])!;
    const faktor = feld.unit === "l/min" ? STROM[entitaet.einheit] : undefined;
    const falsch =
      feld.unit &&
      teile
        .map((t) => entitaeten.get(t)!)
        .find(
          (y) =>
            y.einheit !== feld.unit &&
            !(feld.unit === "l/min" && (STROM[y.einheit] || /^l\/min$/i.test(y.einheit))) &&
            !(feld.unit === "Hz" && (["rpm", "%"].includes(y.einheit) || y.id.startsWith("binary_sensor."))) &&
            !(feld.unit === "m³" && y.einheit === "m3"),
        );

    if (falsch) {
      return {
        fields,
        error: `„${feld.label}“ braucht einen Wert in ${feld.unit}, ${falsch.id} liefert ${falsch.einheit || "keine Einheit"}.`,
      };
    }

    const { scale: _s, ...rest } = feld;
    out.push({
      ...rest,
      jsonPath: id,
      ...(faktor ? { scale: faktor } : {}),
      valueType: /^(on|off)$/.test(entitaet.wert) ? "bool" : feld.valueType === "bool" ? "string" : feld.valueType,
    });
  }

  return { fields: out };
}

type Feld = SourceConfig["fields"][number];
const ENTITAET = /^[a-z_]+\.[a-z0-9_]+$/;

const ids = (s: Pick<SourceConfig, "fields">) =>
  (s.fields ?? []).flatMap((f) => f.jsonPath.match(/[a-z_]+\.[a-z0-9_]+/g) ?? []);

const text = (x: unknown): string | undefined => (typeof x === "string" && x ? x : undefined);
const liste = (x: unknown): any[] => (Array.isArray(x) ? x : []);

// Leistung als Rechenausdruck, positiv heißt wie in Home Assistant Bezug oder Entladen.
function leistung(quelle: any): { plus: string[]; minus: string[] } | null {
  const leistungsangaben = quelle.rate_config ?? quelle.power_config ?? {};
  const texte = (...k: string[]) => k.map((x) => text(leistungsangaben[x])).filter((x): x is string => !!x);
  if (text(leistungsangaben.stat_rate)) return { plus: texte("stat_rate"), minus: [] };
  if (text(leistungsangaben.stat_rate_inverted)) return { plus: [], minus: texte("stat_rate_inverted") };
  const plus = texte("stat_rate_from", "stat_rate_to_home", "stat_rate_to_grid");
  const minus = texte(
    ...(plus.length && !text(leistungsangaben.stat_rate_from) ? [] : ["stat_rate_to"]),
    "stat_rate_from_grid",
    "stat_rate_from_solar",
  );

  if (plus.length || minus.length) return { plus, minus };
  return text(quelle.stat_rate) ? { plus: [quelle.stat_rate], minus: [] } : null;
}

const rechne = (plus: string[], minus: string[]) =>
  `${plus.join(" + ")}${minus.map((x, i) => (i || plus.length ? ` - ${x}` : `-${x}`)).join("")}`;

// Einstellungen des Energie-Dashboards in Vorschläge für Quellen übersetzen. Angelegt wird erst, was der Nutzer
// bestätigt.
export function uebersetze(
  prefs: any,
  alle: HaEntitaet[],
  vorhanden: SourceConfig[],
  namen: Map<string, string> = new Map(),
): Posten[] {
  const entitaeten = new Map(alle.map((x) => [x.id, x]));
  const aktiv = vorhanden.filter((s) => s.enabled !== false);
  const genutzt = new Map(vorhanden.flatMap((s) => ids(s).map((i) => [i, s.label] as const)));
  const out: Posten[] = [];
  const quellen = liste(prefs?.sources).length ? liste(prefs.sources) : liste(prefs?.energy_sources);
  const art = (quelle: any) =>
    quelle.resource
      ? `${quelle.resource}/${quelle.type}`
      : ((
          {
            grid: "electricity/meter",
            solar: "electricity/production",
            battery: "electricity/storage",
            gas: "gas/meter",
            water: "water/meter",
          } as Record<string, string>
        )[quelle.type] ?? "");

  const feld = (metric: string, jsonPath: string, label: string, unit: string) =>
    ({ metric, jsonPath, label, unit, valueType: "number" }) as Feld;
  const nameVon = (id: string | undefined, ersatz: string) =>
    (id && (entitaeten.get(id)?.geraet || entitaeten.get(id)?.name || namen.get(id))) || ersatz;
  // Einzelne Leistungsmessung am selben Gerät. Gibt es mehrere, etwa je Phase, wird nicht geraten.
  const amGeraet = (id: string): string | undefined => {
    const g = entitaeten.get(id)?.geraetId;
    const l = g ? alle.filter((x) => x.geraetId === g && x.klasse === "power" && x.id.startsWith("sensor.")) : [];
    return l.length === 1 ? l[0].id : undefined;
  };

  const dazu = (
    schluessel: string,
    name: string,
    rolle: SourceConfig["role"],
    rolleText: string,
    fields: Feld[],
    zusatz: Partial<SourceConfig> = {},
    hinweis?: string,
    gewaehlt = true,
  ) => {
    const alleIds = ids({ fields });
    const roh = fields.flatMap((y) =>
      y.jsonPath
        .split(/\s[+-]\s|^-/)
        .map((t) => t.trim())
        .filter(Boolean),
    );

    const extern = roh.find((y) => !ENTITAET.test(y));
    const fort = roh.find((y) => ENTITAET.test(y) && !entitaeten.has(y));
    const schon = alleIds.map((i) => genutzt.get(i)).find(Boolean);
    const sperre = extern
      ? "Dahinter steckt kein Sensor, sondern eine in Home Assistant importierte Statistik. Sie liefert keine laufenden Werte."
      : fort
        ? `${fort} liefert Home Assistant nicht, oder der Wert stammt von FLUX selbst.`
        : schon
          ? `Schon in FLUX: ${schon}`
          : undefined;

    const raum = alleIds.map((i) => entitaeten.get(i)?.raum).find(Boolean) ?? null;
    out.push({
      schluessel,
      name,
      raum,
      rolleText,
      hinweis: sperre ? undefined : hinweis,
      gewaehlt: gewaehlt && !sperre,
      ...(sperre ? { sperre } : {}),
      werte: zeilen(fields, entitaeten),
      quelle: {
        label: name,
        role: rolle,
        connection: "homeassistant",
        url: "",
        enabled: true,
        intervalSec: 5,
        timeoutMs: 3000,
        fields,
        ...(raum && ["consumer", "acBattery", "evcc"].includes(rolle) ? { room: raum } : {}),
        ...zusatz,
      },
    });
  };

  // Netz: Mehrere Zähler, etwa Hoch- und Niedertarif, bilden zusammen einen Anschluss.
  const netz = quellen.filter((s) => art(s) === "electricity/meter");
  const bezugszaehler = netz
    .flatMap((s) => [text(s.stat_energy_from), ...liste(s.flow_from).map((x) => text(x.stat_energy_from))])
    .filter((x): x is string => !!x);
  const einspeisezaehler = netz
    .flatMap((s) => [text(s.stat_energy_to), ...liste(s.flow_to).map((x) => text(x.stat_energy_to))])
    .filter((x): x is string => !!x);

  if (bezugszaehler.length || einspeisezaehler.length) {
    const leistungen = netz
      .flatMap((s) => [leistung(s), ...liste(s.power).map(leistung)])
      .filter((x): x is NonNullable<ReturnType<typeof leistung>> => !!x);
    const geraten = !leistungen.length ? amGeraet(bezugszaehler[0] ?? einspeisezaehler[0]) : undefined;
    const netzleistung = leistungen.length
      ? rechne(
          leistungen.flatMap((x) => x.plus),
          leistungen.flatMap((x) => x.minus),
        )
      : geraten;

    const preis = netz
      .map((s) => Number(s.number_energy_price) || Number(liste(s.flow_from)[0]?.number_energy_price))
      .find((x) => x > 0);
    const sim = aktiv.find((s) => s.role === "gridEmu");
    const quelle = aktiv.find((s) => s.role === "grid");
    dazu(
      "netz",
      netz.map((s) => text(s.name)).find(Boolean) ?? "Stromzähler",
      "grid",
      "Netzanschluss",
      [
        ...(netzleistung ? [feld("power", netzleistung, "Leistung", "W")] : []),
        ...(bezugszaehler.length ? [feld("gridInTotal", bezugszaehler.join(" + "), "Bezug gesamt", "kWh")] : []),
        ...(einspeisezaehler.length
          ? [feld("gridOutTotal", einspeisezaehler.join(" + "), "Einspeisung gesamt", "kWh")]
          : []),
      ],
      {},
      [
        !netzleistung
          ? "Ohne Leistungsmessung mittelt FLUX die Leistung aus dem Zähler. Für Auswertungen reicht das, zum Regeln nicht."
          : geraten && einspeisezaehler.length
            ? "Prüfe danach das Vorzeichen der Leistung: Bezug muss positiv sein, Einspeisung negativ."
            : "",
        sim ? "Der simulierte Netzanschluss wird dafür abgeschaltet." : "",
        preis
          ? `In Home Assistant steht als Preis ${preis.toLocaleString("de-DE", { maximumFractionDigits: 4 })} € je kWh. Trage deinen Tarif unter Stromtarif ein.`
          : "",
      ]
        .filter(Boolean)
        .join(" ") || undefined,
    );

    const posten = out[out.length - 1];
    if (quelle && !posten.sperre) {
      posten.sperre = `FLUX hat schon einen Netzanschluss: ${quelle.label}`;
      posten.gewaehlt = false;
      delete posten.hinweis;
    }
  }

  for (const s of quellen.filter((x) => art(x) === "electricity/production")) {
    const z = text(s.stat_energy_from);
    if (!z) continue;
    const l = leistung(s);
    const p = l ? rechne(l.plus, l.minus) : amGeraet(z);
    dazu(`pv:${z}`, text(s.name) ?? nameVon(z, "PV-Anlage"), "pv", "PV-Anlage", [
      ...(p ? [feld("power", p, "Leistung", "W")] : []),
      feld("energyTotal", z, "Ertrag gesamt", "kWh"),
    ]);
  }

  for (const speicher of quellen.filter((x) => art(x) === "electricity/storage")) {
    const texte = (...k: string[]) => k.map((x) => text(speicher[x])).filter((x): x is string => !!x);
    const jeRichtung = !text(speicher.stat_energy_from);
    const aus = jeRichtung ? texte("stat_energy_to_home", "stat_energy_to_grid") : texte("stat_energy_from");
    const ein = jeRichtung ? texte("stat_energy_from_grid", "stat_energy_from_solar") : texte("stat_energy_to");
    if (!aus.length || !ein.length) continue;
    const leistungswerte = leistung(speicher);
    const soc =
      text(speicher.stat_soc) ??
      alle.find(
        (x) =>
          x.klasse === "battery" &&
          x.geraetId &&
          x.geraetId === entitaeten.get(aus[0])?.geraetId &&
          x.id.startsWith("sensor."),
      )?.id;

    dazu(
      `speicher:${aus[0]}`,
      text(speicher.name) ?? nameVon(aus[0], "Speicher"),
      "acBattery",
      "Speicher",
      [
        ...(leistungswerte ? [feld("power", rechne(leistungswerte.minus, leistungswerte.plus), "Leistung", "W")] : []),
        ...(soc ? [feld("soc", soc, "Ladestand", "%")] : []),
        feld("energyTotal", [...ein, ...aus].join(" + "), "Energie gesamt", "kWh"),
        feld("energyReturnTotal", aus.join(" + "), "Energie entladen", "kWh"),
      ],
      { acModel: "generic" } as Partial<SourceConfig>,
      leistungswerte ? undefined : "Ohne Leistungsmessung mittelt FLUX die Leistung aus den Zählern.",
    );
  }

  for (const quelle of quellen.filter((x) => ["gas/meter", "heat/meter"].includes(art(x)))) {
    const zaehlerstand = text(quelle.stat_energy_from);
    if (!zaehlerstand) continue;
    const waerme = quelle.resource === "heat";
    const kwh = entitaeten.get(zaehlerstand)?.einheit === "kWh";
    dazu(
      `gas:${zaehlerstand}`,
      text(quelle.name) ?? nameVon(zaehlerstand, waerme ? "Fernwärme" : "Gaszähler"),
      "brennstoff",
      waerme ? "Wärmezähler" : "Gaszähler",
      [{ ...feld("info", zaehlerstand, "Zählerstand", kwh ? "kWh" : "m³"), zweck: "haupt" }],
      {
        bsArt: waerme ? "fernwaerme" : "gas",
        bsMessung: "zaehler",
        intervalSec: 30,
        ...(kwh && !waerme ? { bsEinheit: "kwh" as const } : {}),
      },
      "Den Preis trägst du unter Wärme, Brennstofftarif ein.",
    );

    const posten = out[out.length - 1];
    if (!posten.sperre && !(kwh || (!waerme && /^m[³3]$/.test(entitaeten.get(zaehlerstand)?.einheit ?? "")))) {
      posten.sperre = `Die Einheit ${entitaeten.get(zaehlerstand)?.einheit || "des Zählers"} kann FLUX nicht umrechnen.`;
      posten.gewaehlt = false;
      delete posten.hinweis;
    }
  }

  const wasser = quellen
    .filter((x) => art(x) === "water/meter")
    .map((s) => text(s.stat_energy_from))
    .filter((x): x is string => !!x);

  if (wasser.length) {
    dazu(
      "wasser",
      nameVon(wasser[0], "Wasserzähler"),
      "water",
      "Wasserzähler",
      [{ ...feld("info", wasser.join(" + "), "Zählerstand", "m³"), zweck: "haupt" }],
      { intervalSec: 30 },
    );

    const quelle = aktiv.find((s) => s.role === "water");
    const posten = out[out.length - 1];
    if (quelle && !posten.sperre) {
      posten.sperre = `FLUX hat schon einen Wasserzähler: ${quelle.label}`;
      posten.gewaehlt = false;
    }
  }

  // Geräte. Was schon in einem anderen steckt, würde doppelt zählen und ist deshalb nicht vorgewählt.
  const geraete = (liste(prefs?.devices).length ? liste(prefs.devices) : liste(prefs?.device_consumption)).filter(
    (g) => !g.resource || g.resource === "electricity",
  );
  const gName = (g: any) => text(g.name) ?? nameVon(text(g.stat_consumption), "Gerät");
  for (const geraet of geraete) {
    const zaehlerstand = text(geraet.stat_consumption);
    if (!zaehlerstand) continue;
    const leistungswert = text(geraet.stat_rate) ?? amGeraet(zaehlerstand);
    const in_ = text(geraet.included_in_stat);
    const ober = in_ ? geraete.find((x) => x.stat_consumption === in_) : undefined;
    // Wärmepumpe und Wallbox bekommen ihre Rolle und die übrigen Werte ihres Geräts gleich dazu.
    const gid = entitaeten.get(zaehlerstand)?.geraetId;
    const amGeraetAlle = gid ? alle.filter((x) => x.geraetId === gid) : [];
    const geraetename = amGeraetAlle[0]?.geraet ?? gName(geraet);
    const art = amGeraetAlle.length ? erkenne(geraetename, amGeraetAlle) : null;
    const sonder = art === "wp" || art === "wallbox" ? ROLLE[art] : null;
    const mehr = sonder
      ? felderFuer(art!, geraetename, amGeraetAlle).filter(
          (x) => x.metric !== "energyTotal" && x.jsonPath !== zaehlerstand && x.jsonPath !== leistungswert,
        )
      : [];
    const strom = leistungswert ?? mehr.find((x) => x.metric === "power")?.jsonPath;
    dazu(
      `geraet:${zaehlerstand}`,
      gName(geraet),
      sonder?.quelle.role ?? "consumer",
      sonder?.text ?? "Verbraucher",
      [
        ...(strom ? [feld("power", strom, art === "wallbox" ? "Ladeleistung" : "Leistung", "W")] : []),
        feld("energyTotal", zaehlerstand, "Energie gesamt", "kWh"),
        ...mehr.filter((x) => x.metric !== "power"),
      ],
      sonder?.quelle ?? {},
      ober
        ? `Steckt schon in „${gName(ober)}“ und würde doppelt zählen.`
        : strom
          ? undefined
          : "Meldet nur den Zählerstand. FLUX mittelt die Leistung daraus.",
      !ober,
    );
  }

  return out;
}

// Wärmepumpe, Wallbox und Auto, die nicht im Energie-Dashboard stehen.
export function weitere(posten: Posten[], alle: HaEntitaet[], vorhanden: SourceConfig[]): Posten[] {
  const belegt = new Set(posten.flatMap((p) => ids({ fields: p.quelle?.fields ?? [] })));
  const entitaeten = new Map(alle.map((x) => [x.id, x]));
  const genutzt = new Map(vorhanden.flatMap((s) => ids(s).map((i) => [i, s.label] as const)));
  return schlageVor(alle)
    .filter((v) => ["evcc", "pleosVehicle"].includes(v.rolle) || v.quelle.deviceType === "heatpump")
    .flatMap((vorschlag) => {
      const kennungen = ids({ fields: vorschlag.quelle.fields ?? [] });
      if (kennungen.some((i) => belegt.has(i))) return [];
      const schon = kennungen.map((i) => genutzt.get(i)).find(Boolean);
      const leer =
        vorschlag.rolle !== "pleosVehicle" &&
        !vorschlag.quelle.fields?.some((f) => ["power", "energyTotal"].includes(f.metric));

      return [
        {
          schluessel: `art:${vorschlag.schluessel}`,
          name: vorschlag.name,
          raum: vorschlag.raum,
          rolleText: vorschlag.rolleText,
          werte: zeilen(vorschlag.quelle.fields ?? [], entitaeten),
          quelle: vorschlag.quelle,
          gewaehlt: !schon && !leer,
          ...(schon ? { sperre: `Schon in FLUX: ${schon}` } : { hinweis: vorschlag.hinweis }),
        },
      ];
    });
}

export interface Vorschau {
  ok: boolean;
  verbunden: boolean;
  eingerichtet: boolean;
  posten: Posten[];
  error?: string;
}

// Was ließe sich aus dem Energie-Dashboard übernehmen?
export async function vorschau(): Promise<Vorschau> {
  if (!eingangBereit()) return { ok: true, verbunden: false, eingerichtet: false, posten: [] };
  let prefs: unknown;
  try {
    prefs = await frageHa({ type: "energy/get_prefs" });
  } catch (fehler: any) {
    return /prefs/i.test(fehler?.message ?? "")
      ? { ok: true, verbunden: true, eingerichtet: false, posten: weitere([], await haEntitaeten(), db.loadSources()) }
      : {
          ok: false,
          verbunden: true,
          eingerichtet: false,
          posten: [],
          error: `Home Assistant gibt das Energie-Dashboard nicht heraus: ${meldungVon(fehler)}`,
        };
  }

  const namen: unknown[] = await frageHa({ type: "recorder/list_statistic_ids" }, 30_000).catch(() => []);
  const alle = await haEntitaeten();
  const quellen = db.loadSources();
  const posten = uebersetze(
    prefs,
    alle,
    quellen,
    new Map(
      liste(namen)
        .filter((x) => x?.name)
        .map((x) => [x.statistic_id, x.name]),
    ),
  );

  return {
    ok: true,
    verbunden: true,
    eingerichtet: posten.length > 0,
    posten: [...posten, ...weitere(posten, alle, quellen)],
  };
}
