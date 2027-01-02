// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Werte aus ioBroker lesen und dort schalten, über den Adapter „REST-API“ (iobroker.rest-api, Port 8093).
//
// Ein Datenpunkt wird zu einem Wert. Gerät und Kanal stehen in den übergeordneten Objekten, Räume in
// den Aufzählungen (enum.rooms). Große Anlagen haben zehntausende Datenpunkte, deshalb liest FLUX nach
// dem ersten Mal nur noch die, nach denen in der letzten Viertelstunde jemand gefragt hat.

import { Abfrage, HEUTE, klasseVon, type Stamm } from "./abfrage.js";
import { frage, type Zugang } from "./zugang.js";
import type { Zustand } from "./zugriff.js";

// Hierhin schreibt die Senke (ausgang.ts). Nichts davon wird wieder eingelesen.
export const IOB_BASIS = "0_userdata.0.flux";

const text = (n: unknown): string =>
  (typeof n === "string"
    ? n
    : n && typeof n === "object"
      ? String((n as any).de ?? (n as any).en ?? Object.values(n)[0] ?? "")
      : ""
  ).trim();

const TECHNIK = /^(system|script|alias\.system|admin|_design|enum)\./;

// Art eines Datenpunkts aus Typ und Rolle. null heißt: nichts, womit FLUX etwas anfangen kann.
export function iobDomaene(merkmale: any): { domaene: string; klasse?: string } | null {
  const rolle = String(merkmale?.role ?? "");
  const typ = String(merkmale?.type ?? "");
  const schreibbar = merkmale?.write !== false;
  if (/^(button|json|html|url|media|date|text\.url)/.test(rolle) || ["object", "array", "file", "json"].includes(typ)) {
    return null;
  }
  if (/\block\b|^switch\.gate|^level\.gate/.test(rolle)) return { domaene: "lock" };
  if (schreibbar && /^switch\.light|^switch\.lamp/.test(rolle) && typ === "boolean") return { domaene: "light" };
  if (schreibbar && /^level\.(dimmer|brightness)/.test(rolle) && typ === "number") return { domaene: "light" };
  if (schreibbar && /^level\.(blind|shutter|curtain)$/.test(rolle) && typ === "number") return { domaene: "cover" };
  if (/^level\.temperature/.test(rolle) && typ === "number") return { domaene: "climate" };
  if (/^(sensor\.(window|door)|value\.(window|door))/.test(rolle)) {
    return { domaene: "binary_sensor", klasse: /door/.test(rolle) ? "door" : "window" };
  }
  if (/^sensor\.(motion|occupancy|presence)/.test(rolle)) return { domaene: "binary_sensor", klasse: "motion" };
  if (/^value\.gps/.test(rolle) && typ === "string") return { domaene: "device_tracker" };
  if (typ === "boolean") return { domaene: schreibbar && /^switch/.test(rolle) ? "switch" : "binary_sensor" };
  return { domaene: "sensor" };
}

class IoBroker extends Abfrage {
  private gefragt = new Map<string, number>();
  constructor() {
    super("iobroker");
  }
  eigen(id: string): boolean {
    return id.startsWith(`${IOB_BASIS}.`);
  }
  protected override nimm(id: string): Zustand | undefined {
    this.gefragt.set(id, Date.now());
    return super.nimm(id);
  }
  async pruefe(z: Zugang): Promise<void> {
    const o = await frage("iobroker", z, "/v1/objects?filter=system.adapter.rest-api.*&type=instance");
    if (!o || typeof o !== "object") throw new Error("Unter dieser Adresse antwortet kein ioBroker");
  }

  protected async hole(): Promise<void> {
    const hole = (p: string) => frage("iobroker", this.z, p, { frist: 40_000 });
    const [punkte, geraete, kanaele, raeume, werte, selbst] = await Promise.all([
      hole("/v1/objects?filter=*&type=state"),
      hole("/v1/objects?filter=*&type=device"),
      hole("/v1/objects?filter=*&type=channel"),
      hole("/v1/objects?filter=enum.rooms.*&type=enum"),
      hole("/v1/states?filter=*"),
      hole("/v1/objects?filter=system.adapter.rest-api.*&type=instance").catch(() => null),
    ]);

    this.version = text(
      (Object.values(selbst ?? {})[0] as any)?.common?.installedVersion ??
        (Object.values(selbst ?? {})[0] as any)?.common?.version,
    );
    const raumVon = new Map<string, string>();
    for (const raum of Object.values(raeume ?? {}) as any[]) {
      for (const mitglied of raum?.common?.members ?? []) {
        if (!raumVon.has(mitglied)) {
          raumVon.set(
            mitglied,
            text(raum.common?.name) ||
              String(raum._id ?? "")
                .split(".")
                .pop()!,
          );
        }
      }
    }

    const neu = new Map<string, Stamm>();
    for (const [id, objekt] of Object.entries(punkte ?? {}) as Array<[string, any]>) {
      if (TECHNIK.test(id) || this.eigen(id)) continue;
      const merkmale = objekt?.common ?? {};
      const domaene = iobDomaene(merkmale);
      if (!domaene) continue;
      const teile = id.split(".");
      // vom nächsten zum fernsten
      const eltern = teile.slice(1).map((_, i) => teile.slice(0, teile.length - 1 - i).join("."));
      const dev =
        eltern.find((e) => geraete?.[e]) ?? eltern.find((e) => kanaele?.[e]) ?? (teile.length > 3 ? eltern[0] : null);
      const devName = dev ? text((geraete?.[dev] ?? kanaele?.[dev])?.common?.name) || dev.split(".").pop()! : null;
      const eig = text(merkmale.name) || teile[teile.length - 1];
      const name = !devName || eig.toLowerCase().includes(devName.toLowerCase()) ? eig : `${devName} ${eig}`;
      const einheit = String(merkmale.unit ?? "").replace(/^l\/min$/i, "l/min");
      const rolle = String(merkmale.role ?? "");
      const wort = `${id} ${eig} ${rolle}`;
      const klasse =
        domaene.klasse ??
        (domaene.domaene === "sensor"
          ? /humidity/.test(rolle)
            ? "humidity"
            : rolle === "value.battery"
              ? "battery"
              : klasseVon(einheit, wort)
          : null);

      neu.set(
        id,
        this.sicher({
          id,
          name,
          ...domaene,
          klasse,
          einheit: merkmale.type === "number" ? einheit : "",
          geraet: devName,
          geraetId: dev,
          raum: [id, ...eltern].map((e) => raumVon.get(e)).find(Boolean) ?? null,
          zaehler:
            ["energy", "water", "gas"].includes(klasse ?? "") && !HEUTE.test(`${teile.slice(-2).join(" ")} ${eig}`),
          nebensache:
            (/^(indicator|info|value\.(rssi|time|interval|battery))/.test(rolle) &&
              !(klasse === "battery" && /storage|speicher|ess|batterie|battery/i.test(id))) ||
            merkmale.expert === true,
          plattform: teile.slice(0, 2).join("."),
          roh: merkmale,
        }),
      );
    }

    this.stamm = neu;
    for (const id of this.zustaende.keys()) if (!neu.has(id)) this.zustaende.delete(id);
    for (const id of neu.keys()) this.uebernimm(id, werte?.[id]);
  }
  // Nur nachlesen, was gebraucht wird, in Päckchen zu 40.
  protected async frische(): Promise<void> {
    const seit = Date.now() - 900_000;
    const ids: string[] = [];
    for (const [id, am] of this.gefragt) {
      if (am < seit || !this.stamm.has(id)) {
        this.gefragt.delete(id);
      } else {
        ids.push(id);
      }
    }

    if (!ids.length) return void (await this.pruefe(this.z));
    for (let i = 0; i < ids.length; i += 40) {
      for (const s of await liesPunkte(this.z, ids.slice(i, i + 40))) this.uebernimm(s.id, s);
    }
  }
  private uebernimm(id: string, zustand: any): void {
    const stamm = this.stamm.get(id);
    if (!stamm) return;
    const wert = zustand?.val;
    const merkmale = stamm.roh;
    const max = Number.isFinite(Number(merkmale.max)) && merkmale.max != null ? Number(merkmale.max) : 100;
    const min = Number(merkmale.min) || 0;
    const anteil = (n: number) => ((n - min) / (max - min || 1)) * 100;
    const ts = Number(zustand?.ts) || undefined;
    // Qualität: die unteren Bits „2“ bedeuten, dass Gerät oder Adapter nicht verbunden ist.
    if (zustand == null || wert == null) return this.setze(id, "unknown", {}, ts);
    if ((Number(zustand.q) & 0x0f) === 2) return this.setze(id, "unavailable", {}, ts);
    const zahl = typeof wert === "boolean" ? Number(wert) : Number(wert);
    const gueltig = Number.isFinite(zahl);
    if (stamm.domaene === "cover") {
      return this.setze(id, zahl > min ? "open" : "closed", { current_position: Math.round(anteil(zahl)) }, ts);
    }

    if (stamm.domaene === "climate") {
      const ist = [...this.stamm.values()].find(
        (x) =>
          x.geraetId === stamm.geraetId &&
          x.geraetId &&
          x.domaene === "sensor" &&
          /^value\.temperature/.test(x.roh.role ?? ""),
      );

      return this.setze(
        id,
        String(wert),
        {
          temperature: zahl,
          current_temperature: ist ? Number(this.zustaende.get(ist.id)?.state) : undefined,
          unit_of_measurement: undefined,
        },
        ts,
      );
    }

    if (stamm.domaene === "light") {
      return this.setze(
        id,
        zahl > min ? "on" : "off",
        merkmale.type === "number"
          ? { brightness: Math.round(anteil(zahl) * 2.55), supported_color_modes: ["brightness"] }
          : { supported_color_modes: ["onoff"] },
        ts,
      );
    }

    if (stamm.domaene === "device_tracker") {
      const [a, b] = String(wert).split(/[;,]/).map(Number);
      return this.setze(id, "not_home", { latitude: a, longitude: b }, ts);
    }
    if (stamm.domaene !== "sensor") {
      return this.setze(id, (gueltig ? zahl > 0 : /^(true|on|open)$/i.test(String(wert))) ? "on" : "off", {}, ts);
    }
    this.setze(id, String(wert), {}, ts);
  }
  protected async sendeBefehl(stamm: Stamm, service: string, werte: Record<string, any>): Promise<void> {
    const merkmale = stamm.roh;
    const zahl = merkmale.type === "number";
    const max = merkmale.max != null ? Number(merkmale.max) : 100;
    const min = Number(merkmale.min) || 0;
    const von = (p: number) => Math.round(min + (p / 100) * (max - min));
    let val: unknown;
    let ziel = stamm.id;
    if (service === "turn_on") {
      val = zahl ? von(werte.brightness_pct ?? 100) : true;
    } else if (service === "turn_off") {
      val = zahl ? min : false;
    } else if (service === "open_cover") {
      val = max;
    } else if (service === "close_cover") {
      val = min;
    } else if (service === "set_cover_position") {
      val = von(werte.position);
    } else if (service === "stop_cover") {
      const vor = stamm.id.split(".").slice(0, -1).join(".");
      const stop = Object.entries(
        (await frage("iobroker", this.z, `/v1/objects?filter=${encodeURIComponent(`${vor}.*`)}&type=state`)) ?? {},
      ).find(([, o]: [string, any]) => /^button\.stop/.test(o?.common?.role ?? ""));
      if (!stop) throw new Error("Dieser Rollladen lässt sich in ioBroker nicht anhalten");
      ziel = stop[0];
      val = true;
    } else {
      throw new Error("unbekannter Befehl");
    }

    await frage("iobroker", this.z, `/v1/state/${encodeURIComponent(ziel)}`, {
      method: "PATCH",
      json: { val, ack: false },
    });
  }
}

// Mehrere Datenpunkte auf einmal lesen. Fehlt einer, antwortet die Schnittstelle nur mit einem Fehler, dann einzeln.
export async function liesPunkte(zugang: Zugang, ids: string[]): Promise<any[]> {
  const pfad = (l: string[]) => `/v1/state/${l.map(encodeURIComponent).join(",")}`;
  try {
    const r = await frage("iobroker", zugang, pfad(ids));
    return Array.isArray(r) ? r : [{ ...r, id: r?.id ?? ids[0] }];
  } catch (e: any) {
    if (!/HTTP (404|500)/.test(e?.message)) throw e;
    if (ids.length === 1) return /HTTP 404/.test(e.message) ? [{ id: ids[0], val: null }] : Promise.reject(e);
    const l: unknown[] = [];
    for (const id of ids) l.push(...(await liesPunkte(zugang, [id])));
    return l;
  }
}

export const iobroker = new IoBroker();
