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
export function iobDomaene(c: any): { domaene: string; klasse?: string } | null {
  const rolle = String(c?.role ?? "");
  const typ = String(c?.type ?? "");
  const schreibbar = c?.write !== false;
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
    const f = (p: string) => frage("iobroker", this.z, p, { frist: 40_000 });
    const [punkte, geraete, kanaele, raeume, werte, selbst] = await Promise.all([
      f("/v1/objects?filter=*&type=state"),
      f("/v1/objects?filter=*&type=device"),
      f("/v1/objects?filter=*&type=channel"),
      f("/v1/objects?filter=enum.rooms.*&type=enum"),
      f("/v1/states?filter=*"),
      f("/v1/objects?filter=system.adapter.rest-api.*&type=instance").catch(() => null),
    ]);

    this.version = text(
      (Object.values(selbst ?? {})[0] as any)?.common?.installedVersion ??
        (Object.values(selbst ?? {})[0] as any)?.common?.version,
    );
    const raumVon = new Map<string, string>();
    for (const r of Object.values(raeume ?? {}) as any[]) {
      for (const m of r?.common?.members ?? []) {
        if (!raumVon.has(m)) {
          raumVon.set(
            m,
            text(r.common?.name) ||
              String(r._id ?? "")
                .split(".")
                .pop()!,
          );
        }
      }
    }

    const neu = new Map<string, Stamm>();
    for (const [id, o] of Object.entries(punkte ?? {}) as Array<[string, any]>) {
      if (TECHNIK.test(id) || this.eigen(id)) continue;
      const c = o?.common ?? {};
      const d = iobDomaene(c);
      if (!d) continue;
      const teile = id.split(".");
      // vom nächsten zum fernsten
      const eltern = teile.slice(1).map((_, i) => teile.slice(0, teile.length - 1 - i).join("."));
      const dev =
        eltern.find((e) => geraete?.[e]) ?? eltern.find((e) => kanaele?.[e]) ?? (teile.length > 3 ? eltern[0] : null);
      const devName = dev ? text((geraete?.[dev] ?? kanaele?.[dev])?.common?.name) || dev.split(".").pop()! : null;
      const eig = text(c.name) || teile[teile.length - 1];
      const name = !devName || eig.toLowerCase().includes(devName.toLowerCase()) ? eig : `${devName} ${eig}`;
      const einheit = String(c.unit ?? "").replace(/^l\/min$/i, "l/min");
      const rolle = String(c.role ?? "");
      const wort = `${id} ${eig} ${rolle}`;
      const klasse =
        d.klasse ??
        (d.domaene === "sensor"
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
          ...d,
          klasse,
          einheit: c.type === "number" ? einheit : "",
          geraet: devName,
          geraetId: dev,
          raum: [id, ...eltern].map((e) => raumVon.get(e)).find(Boolean) ?? null,
          zaehler:
            ["energy", "water", "gas"].includes(klasse ?? "") && !HEUTE.test(`${teile.slice(-2).join(" ")} ${eig}`),
          nebensache:
            (/^(indicator|info|value\.(rssi|time|interval|battery))/.test(rolle) &&
              !(klasse === "battery" && /storage|speicher|ess|batterie|battery/i.test(id))) ||
            c.expert === true,
          plattform: teile.slice(0, 2).join("."),
          roh: c,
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
  private uebernimm(id: string, z: any): void {
    const s = this.stamm.get(id);
    if (!s) return;
    const v = z?.val;
    const c = s.roh;
    const max = Number.isFinite(Number(c.max)) && c.max != null ? Number(c.max) : 100;
    const min = Number(c.min) || 0;
    const anteil = (n: number) => ((n - min) / (max - min || 1)) * 100;
    const ts = Number(z?.ts) || undefined;
    // Qualität: die unteren Bits „2“ bedeuten, dass Gerät oder Adapter nicht verbunden ist.
    if (z == null || v == null) return this.setze(id, "unknown", {}, ts);
    if ((Number(z.q) & 0x0f) === 2) return this.setze(id, "unavailable", {}, ts);
    const n = typeof v === "boolean" ? Number(v) : Number(v);
    const da = Number.isFinite(n);
    if (s.domaene === "cover") {
      return this.setze(id, n > min ? "open" : "closed", { current_position: Math.round(anteil(n)) }, ts);
    }

    if (s.domaene === "climate") {
      const ist = [...this.stamm.values()].find(
        (x) =>
          x.geraetId === s.geraetId &&
          x.geraetId &&
          x.domaene === "sensor" &&
          /^value\.temperature/.test(x.roh.role ?? ""),
      );

      return this.setze(
        id,
        String(v),
        {
          temperature: n,
          current_temperature: ist ? Number(this.zustaende.get(ist.id)?.state) : undefined,
          unit_of_measurement: undefined,
        },
        ts,
      );
    }

    if (s.domaene === "light") {
      return this.setze(
        id,
        n > min ? "on" : "off",
        c.type === "number"
          ? { brightness: Math.round(anteil(n) * 2.55), supported_color_modes: ["brightness"] }
          : { supported_color_modes: ["onoff"] },
        ts,
      );
    }

    if (s.domaene === "device_tracker") {
      const [a, b] = String(v).split(/[;,]/).map(Number);
      return this.setze(id, "not_home", { latitude: a, longitude: b }, ts);
    }
    if (s.domaene !== "sensor") {
      return this.setze(id, (da ? n > 0 : /^(true|on|open)$/i.test(String(v))) ? "on" : "off", {}, ts);
    }
    this.setze(id, String(v), {}, ts);
  }
  protected async sendeBefehl(s: Stamm, service: string, w: Record<string, any>): Promise<void> {
    const c = s.roh;
    const zahl = c.type === "number";
    const max = c.max != null ? Number(c.max) : 100;
    const min = Number(c.min) || 0;
    const von = (p: number) => Math.round(min + (p / 100) * (max - min));
    let val: unknown;
    let ziel = s.id;
    if (service === "turn_on") {
      val = zahl ? von(w.brightness_pct ?? 100) : true;
    } else if (service === "turn_off") {
      val = zahl ? min : false;
    } else if (service === "open_cover") {
      val = max;
    } else if (service === "close_cover") {
      val = min;
    } else if (service === "set_cover_position") {
      val = von(w.position);
    } else if (service === "stop_cover") {
      const vor = s.id.split(".").slice(0, -1).join(".");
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
export async function liesPunkte(z: Zugang, ids: string[]): Promise<any[]> {
  const pfad = (l: string[]) => `/v1/state/${l.map(encodeURIComponent).join(",")}`;
  try {
    const r = await frage("iobroker", z, pfad(ids));
    return Array.isArray(r) ? r : [{ ...r, id: r?.id ?? ids[0] }];
  } catch (e: any) {
    if (!/HTTP (404|500)/.test(e?.message)) throw e;
    if (ids.length === 1) return /HTTP 404/.test(e.message) ? [{ id: ids[0], val: null }] : Promise.reject(e);
    const l: any[] = [];
    for (const id of ids) l.push(...(await liesPunkte(z, [id])));
    return l;
  }
}

export const iobroker = new IoBroker();
