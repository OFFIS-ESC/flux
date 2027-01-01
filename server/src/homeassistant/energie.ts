// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Die Zuordnung aus dem Energie-Dashboard von Home Assistant in Quellen übersetzen.
// Home Assistant hat das Format mehrfach geändert, gelesen werden alle drei: getrennte Listen für
// Bezug und Einspeisung, ein Eintrag je Netzanschluss, und seit Ende 2026 resource und type.

import * as db from "../db.js";
import type { SourceConfig } from "../sources.js";
import { erkenne, felderFuer, ROLLE, STROM } from "./geraetearten.js";
import { zerlege } from "../systeme/ausdruck.js";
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

const zeilen = (fields: SourceConfig["fields"], e: Map<string, HaEntitaet>): Wert[] =>
  fields.map((f) => {
    const x = e.get(f.jsonPath.split("#")[0]);
    return {
      platz: platz(f),
      l: f.label,
      einheit: f.unit,
      entitaet: f.jsonPath,
      name: x?.name ?? null,
      wert: x && !f.jsonPath.includes("#") ? `${x.wert} ${x.einheit}`.trim() : null,
    };
  });

// Änderungen des Nutzers an der vorgeschlagenen Zuordnung. Leer heißt: diesen Wert nicht verwenden.
export function aendere(
  fields: SourceConfig["fields"],
  neu: unknown,
  alle: HaEntitaet[],
): { fields: SourceConfig["fields"]; error?: string } {
  if (!neu || typeof neu !== "object") return { fields };
  const e = new Map(alle.map((x) => [x.id, x]));
  const out: SourceConfig["fields"] = [];
  for (const f of fields) {
    const n = (neu as Record<string, unknown>)[platz(f)];
    if (typeof n !== "string" || n.trim() === f.jsonPath) {
      out.push(f);
      continue;
    }
    const id = n.trim();
    if (!id) continue;
    let teile: string[];
    try {
      teile = zerlege(id).map((t) => t.id);
    } catch {
      return { fields, error: `„${f.label}“: ${id} ist keine Entität.` };
    }

    const fort = teile.find((t) => !e.has(t));
    if (!teile.length || fort) return { fields, error: `„${f.label}“: ${fort ?? id} gibt es in Home Assistant nicht.` };
    const x = e.get(teile[0])!;
    const faktor = f.unit === "l/min" ? STROM[x.einheit] : undefined;
    const falsch =
      f.unit &&
      teile
        .map((t) => e.get(t)!)
        .find(
          (y) =>
            y.einheit !== f.unit &&
            !(f.unit === "l/min" && (STROM[y.einheit] || /^l\/min$/i.test(y.einheit))) &&
            !(f.unit === "Hz" && (["rpm", "%"].includes(y.einheit) || y.id.startsWith("binary_sensor."))) &&
            !(f.unit === "m³" && y.einheit === "m3"),
        );

    if (falsch) {
      return {
        fields,
        error: `„${f.label}“ braucht einen Wert in ${f.unit}, ${falsch.id} liefert ${falsch.einheit || "keine Einheit"}.`,
      };
    }

    const { scale: _s, ...rest } = f;
    out.push({
      ...rest,
      jsonPath: id,
      ...(faktor ? { scale: faktor } : {}),
      valueType: /^(on|off)$/.test(x.wert) ? "bool" : f.valueType === "bool" ? "string" : f.valueType,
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
function leistung(s: any): { plus: string[]; minus: string[] } | null {
  const c = s.rate_config ?? s.power_config ?? {};
  const t = (...k: string[]) => k.map((x) => text(c[x])).filter((x): x is string => !!x);
  if (text(c.stat_rate)) return { plus: t("stat_rate"), minus: [] };
  if (text(c.stat_rate_inverted)) return { plus: [], minus: t("stat_rate_inverted") };
  const plus = t("stat_rate_from", "stat_rate_to_home", "stat_rate_to_grid");
  const minus = t(
    ...(plus.length && !text(c.stat_rate_from) ? [] : ["stat_rate_to"]),
    "stat_rate_from_grid",
    "stat_rate_from_solar",
  );

  if (plus.length || minus.length) return { plus, minus };
  return text(s.stat_rate) ? { plus: [s.stat_rate], minus: [] } : null;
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
  const e = new Map(alle.map((x) => [x.id, x]));
  const aktiv = vorhanden.filter((s) => s.enabled !== false);
  const genutzt = new Map(vorhanden.flatMap((s) => ids(s).map((i) => [i, s.label] as const)));
  const out: Posten[] = [];
  const quellen = liste(prefs?.sources).length ? liste(prefs.sources) : liste(prefs?.energy_sources);
  const art = (s: any) =>
    s.resource
      ? `${s.resource}/${s.type}`
      : ((
          {
            grid: "electricity/meter",
            solar: "electricity/production",
            battery: "electricity/storage",
            gas: "gas/meter",
            water: "water/meter",
          } as Record<string, string>
        )[s.type] ?? "");

  const f = (metric: string, jsonPath: string, label: string, unit: string) =>
    ({ metric, jsonPath, label, unit, valueType: "number" }) as Feld;
  const nameVon = (id: string | undefined, ersatz: string) =>
    (id && (e.get(id)?.geraet || e.get(id)?.name || namen.get(id))) || ersatz;
  // Einzelne Leistungsmessung am selben Gerät. Gibt es mehrere, etwa je Phase, wird nicht geraten.
  const amGeraet = (id: string): string | undefined => {
    const g = e.get(id)?.geraetId;
    const l = g ? alle.filter((x) => x.geraetId === g && x.klasse === "power" && x.id.startsWith("sensor.")) : [];
    return l.length === 1 ? l[0].id : undefined;
  };

  const dazu = (
    schluessel: string,
    name: string,
    rolle: SourceConfig["role"],
    rolleText: string,
    fields: Feld[],
    x: Partial<SourceConfig> = {},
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
    const fort = roh.find((y) => ENTITAET.test(y) && !e.has(y));
    const schon = alleIds.map((i) => genutzt.get(i)).find(Boolean);
    const sperre = extern
      ? "Dahinter steckt kein Sensor, sondern eine in Home Assistant importierte Statistik. Sie liefert keine laufenden Werte."
      : fort
        ? `${fort} liefert Home Assistant nicht, oder der Wert stammt von FLUX selbst.`
        : schon
          ? `Schon in FLUX: ${schon}`
          : undefined;

    const raum = alleIds.map((i) => e.get(i)?.raum).find(Boolean) ?? null;
    out.push({
      schluessel,
      name,
      raum,
      rolleText,
      hinweis: sperre ? undefined : hinweis,
      gewaehlt: gewaehlt && !sperre,
      ...(sperre ? { sperre } : {}),
      werte: zeilen(fields, e),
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
        ...x,
      },
    });
  };

  // Netz: Mehrere Zähler, etwa Hoch- und Niedertarif, bilden zusammen einen Anschluss.
  const netz = quellen.filter((s) => art(s) === "electricity/meter");
  const zu = netz
    .flatMap((s) => [text(s.stat_energy_from), ...liste(s.flow_from).map((x) => text(x.stat_energy_from))])
    .filter((x): x is string => !!x);
  const ab = netz
    .flatMap((s) => [text(s.stat_energy_to), ...liste(s.flow_to).map((x) => text(x.stat_energy_to))])
    .filter((x): x is string => !!x);

  if (zu.length || ab.length) {
    const l = netz
      .flatMap((s) => [leistung(s), ...liste(s.power).map(leistung)])
      .filter((x): x is NonNullable<ReturnType<typeof leistung>> => !!x);
    const geraten = !l.length ? amGeraet(zu[0] ?? ab[0]) : undefined;
    const p = l.length
      ? rechne(
          l.flatMap((x) => x.plus),
          l.flatMap((x) => x.minus),
        )
      : geraten;

    const preis = netz
      .map((s) => Number(s.number_energy_price) || Number(liste(s.flow_from)[0]?.number_energy_price))
      .find((x) => x > 0);
    const sim = aktiv.find((s) => s.role === "gridEmu");
    const da = aktiv.find((s) => s.role === "grid");
    dazu(
      "netz",
      netz.map((s) => text(s.name)).find(Boolean) ?? "Stromzähler",
      "grid",
      "Netzanschluss",
      [
        ...(p ? [f("power", p, "Leistung", "W")] : []),
        ...(zu.length ? [f("gridInTotal", zu.join(" + "), "Bezug gesamt", "kWh")] : []),
        ...(ab.length ? [f("gridOutTotal", ab.join(" + "), "Einspeisung gesamt", "kWh")] : []),
      ],
      {},
      [
        !p
          ? "Ohne Leistungsmessung mittelt FLUX die Leistung aus dem Zähler. Für Auswertungen reicht das, zum Regeln nicht."
          : geraten && ab.length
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

    const o = out[out.length - 1];
    if (da && !o.sperre) {
      o.sperre = `FLUX hat schon einen Netzanschluss: ${da.label}`;
      o.gewaehlt = false;
      delete o.hinweis;
    }
  }

  for (const s of quellen.filter((x) => art(x) === "electricity/production")) {
    const z = text(s.stat_energy_from);
    if (!z) continue;
    const l = leistung(s);
    const p = l ? rechne(l.plus, l.minus) : amGeraet(z);
    dazu(`pv:${z}`, text(s.name) ?? nameVon(z, "PV-Anlage"), "pv", "PV-Anlage", [
      ...(p ? [f("power", p, "Leistung", "W")] : []),
      f("energyTotal", z, "Ertrag gesamt", "kWh"),
    ]);
  }

  for (const s of quellen.filter((x) => art(x) === "electricity/storage")) {
    const t = (...k: string[]) => k.map((x) => text(s[x])).filter((x): x is string => !!x);
    const jeRichtung = !text(s.stat_energy_from);
    const aus = jeRichtung ? t("stat_energy_to_home", "stat_energy_to_grid") : t("stat_energy_from");
    const ein = jeRichtung ? t("stat_energy_from_grid", "stat_energy_from_solar") : t("stat_energy_to");
    if (!aus.length || !ein.length) continue;
    const l = leistung(s);
    const soc =
      text(s.stat_soc) ??
      alle.find(
        (x) =>
          x.klasse === "battery" && x.geraetId && x.geraetId === e.get(aus[0])?.geraetId && x.id.startsWith("sensor."),
      )?.id;

    dazu(
      `speicher:${aus[0]}`,
      text(s.name) ?? nameVon(aus[0], "Speicher"),
      "acBattery",
      "Speicher",
      [
        ...(l ? [f("power", rechne(l.minus, l.plus), "Leistung", "W")] : []),
        ...(soc ? [f("soc", soc, "Ladestand", "%")] : []),
        f("energyTotal", [...ein, ...aus].join(" + "), "Energie gesamt", "kWh"),
        f("energyReturnTotal", aus.join(" + "), "Energie entladen", "kWh"),
      ],
      { acModel: "generic" } as Partial<SourceConfig>,
      l ? undefined : "Ohne Leistungsmessung mittelt FLUX die Leistung aus den Zählern.",
    );
  }

  for (const s of quellen.filter((x) => ["gas/meter", "heat/meter"].includes(art(x)))) {
    const z = text(s.stat_energy_from);
    if (!z) continue;
    const waerme = s.resource === "heat";
    const kwh = e.get(z)?.einheit === "kWh";
    dazu(
      `gas:${z}`,
      text(s.name) ?? nameVon(z, waerme ? "Fernwärme" : "Gaszähler"),
      "brennstoff",
      waerme ? "Wärmezähler" : "Gaszähler",
      [{ ...f("info", z, "Zählerstand", kwh ? "kWh" : "m³"), zweck: "haupt" }],
      {
        bsArt: waerme ? "fernwaerme" : "gas",
        bsMessung: "zaehler",
        intervalSec: 30,
        ...(kwh && !waerme ? { bsEinheit: "kwh" as const } : {}),
      },
      "Den Preis trägst du unter Wärme, Brennstofftarif ein.",
    );

    const o = out[out.length - 1];
    if (!o.sperre && !(kwh || (!waerme && /^m[³3]$/.test(e.get(z)?.einheit ?? "")))) {
      o.sperre = `Die Einheit ${e.get(z)?.einheit || "des Zählers"} kann FLUX nicht umrechnen.`;
      o.gewaehlt = false;
      delete o.hinweis;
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
      [{ ...f("info", wasser.join(" + "), "Zählerstand", "m³"), zweck: "haupt" }],
      { intervalSec: 30 },
    );

    const da = aktiv.find((s) => s.role === "water");
    const o = out[out.length - 1];
    if (da && !o.sperre) {
      o.sperre = `FLUX hat schon einen Wasserzähler: ${da.label}`;
      o.gewaehlt = false;
    }
  }

  // Geräte. Was schon in einem anderen steckt, würde doppelt zählen und ist deshalb nicht vorgewählt.
  const geraete = (liste(prefs?.devices).length ? liste(prefs.devices) : liste(prefs?.device_consumption)).filter(
    (g) => !g.resource || g.resource === "electricity",
  );
  const gName = (g: any) => text(g.name) ?? nameVon(text(g.stat_consumption), "Gerät");
  for (const g of geraete) {
    const z = text(g.stat_consumption);
    if (!z) continue;
    const p = text(g.stat_rate) ?? amGeraet(z);
    const in_ = text(g.included_in_stat);
    const ober = in_ ? geraete.find((x) => x.stat_consumption === in_) : undefined;
    // Wärmepumpe und Wallbox bekommen ihre Rolle und die übrigen Werte ihres Geräts gleich dazu.
    const gid = e.get(z)?.geraetId;
    const l = gid ? alle.filter((x) => x.geraetId === gid) : [];
    const gn = l[0]?.geraet ?? gName(g);
    const art = l.length ? erkenne(gn, l) : null;
    const sonder = art === "wp" || art === "wallbox" ? ROLLE[art] : null;
    const mehr = sonder
      ? felderFuer(art!, gn, l).filter((x) => x.metric !== "energyTotal" && x.jsonPath !== z && x.jsonPath !== p)
      : [];
    const strom = p ?? mehr.find((x) => x.metric === "power")?.jsonPath;
    dazu(
      `geraet:${z}`,
      gName(g),
      sonder?.quelle.role ?? "consumer",
      sonder?.text ?? "Verbraucher",
      [
        ...(strom ? [f("power", strom, art === "wallbox" ? "Ladeleistung" : "Leistung", "W")] : []),
        f("energyTotal", z, "Energie gesamt", "kWh"),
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
  const e = new Map(alle.map((x) => [x.id, x]));
  const genutzt = new Map(vorhanden.flatMap((s) => ids(s).map((i) => [i, s.label] as const)));
  return schlageVor(alle)
    .filter((v) => ["evcc", "pleosVehicle"].includes(v.rolle) || v.quelle.deviceType === "heatpump")
    .flatMap((v) => {
      const l = ids({ fields: v.quelle.fields ?? [] });
      if (l.some((i) => belegt.has(i))) return [];
      const schon = l.map((i) => genutzt.get(i)).find(Boolean);
      const leer =
        v.rolle !== "pleosVehicle" && !v.quelle.fields?.some((f) => ["power", "energyTotal"].includes(f.metric));

      return [
        {
          schluessel: `art:${v.schluessel}`,
          name: v.name,
          raum: v.raum,
          rolleText: v.rolleText,
          werte: zeilen(v.quelle.fields ?? [], e),
          quelle: v.quelle,
          gewaehlt: !schon && !leer,
          ...(schon ? { sperre: `Schon in FLUX: ${schon}` } : { hinweis: v.hinweis }),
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
  let prefs: any;
  try {
    prefs = await frageHa({ type: "energy/get_prefs" });
  } catch (e: any) {
    return /prefs/i.test(e?.message ?? "")
      ? { ok: true, verbunden: true, eingerichtet: false, posten: weitere([], await haEntitaeten(), db.loadSources()) }
      : {
          ok: false,
          verbunden: true,
          eingerichtet: false,
          posten: [],
          error: `Home Assistant gibt das Energie-Dashboard nicht heraus: ${e?.message ?? e}`,
        };
  }

  const namen: any[] = await frageHa({ type: "recorder/list_statistic_ids" }, 30_000).catch(() => []);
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
