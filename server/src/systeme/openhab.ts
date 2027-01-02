// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Items aus openHAB lesen und dort schalten, über die eingebaute REST-Schnittstelle (Port 8080).
//
// Gerät und Raum kommen aus dem semantischen Modell von openHAB. Wer keines angelegt hat, sieht jedes
// Item einzeln. Lesen und Schalten geht ab Werk ohne Token, außer die „Implicit User Role“ ist aus.

import { Abfrage, HEUTE, klasseVon, type Stamm } from "./abfrage.js";
import { frage, type Zugang } from "./zugang.js";

// So beginnen die Items, die die Senke (ausgang.ts) anlegt. Nichts davon wird wieder eingelesen.
export const OH_VORSATZ = "FLUX_";
const FELDER = "name,state,lastStateUpdate";

// Art eines Items aus Typ und Bedeutung. null heißt: nichts, womit FLUX etwas anfangen kann.
export function ohDomaene(item: any, geraet: string): { domaene: string; klasse?: string } | null {
  const typ = String(item.type ?? "").split(":")[0];
  const tags: string[] = item.tags ?? [];
  const sinn = `${tags.join(" ")} ${item.category ?? ""} ${geraet}`;
  if (["Group", "Player", "Image", "Call", "DateTime"].includes(typ)) return null;
  if (/\b(Lock|SmartLock|Gate|GarageDoor|AlarmSystem|AlarmDevice)\b/.test(sinn) && typ !== "Contact") {
    return { domaene: "lock" };
  }
  if (typ === "Rollershutter") return { domaene: "cover" };
  if (typ === "Color") return { domaene: "light" };
  if (typ === "Dimmer" || typ === "Switch") {
    if (item.stateDescription?.readOnly === true) {
      return {
        domaene: typ === "Dimmer" ? "sensor" : "binary_sensor",
        ...(/\b(Motion|Presence|MotionDetector)\b/i.test(sinn) ? { klasse: "motion" } : {}),
      };
    }

    return {
      domaene:
        typ === "Dimmer" || /\b(Light|Lightbulb|LightSource|LightStripe|WallLight|CeilingLight)\b/i.test(sinn)
          ? "light"
          : "switch",
    };
  }

  if (typ === "Contact") {
    return {
      domaene: "binary_sensor",
      klasse: /\b(Motion|Presence|MotionDetector)\b/i.test(sinn)
        ? "motion"
        : /\b\w*Door\b/i.test(sinn)
          ? "door"
          : "window",
    };
  }

  if (typ === "Location") return { domaene: "device_tracker" };
  if (typ === "Number" && /\bSetpoint\b/.test(sinn) && /\bTemperature\b/.test(sinn)) return { domaene: "climate" };
  return { domaene: "sensor" };
}

// „123.4 W“ in Zahl und Einheit trennen.
export const ohWert = (s: string): { wert: string; einheit: string } => {
  const m = /^(-?\d+(?:\.\d+)?(?:E[+-]?\d+)?)(?:\s+(.+))?$/i.exec(s.trim());
  return m ? { wert: String(Number(m[1])), einheit: m[2] ?? "" } : { wert: s, einheit: "" };
};

class OpenHab extends Abfrage {
  constructor() {
    super("openhab");
  }
  eigen(id: string): boolean {
    return id.startsWith(OH_VORSATZ);
  }
  async pruefe(z: Zugang): Promise<void> {
    const l = await frage("openhab", z, "/rest/items?recursive=false&fields=name");
    if (!Array.isArray(l)) throw new Error("Unter dieser Adresse antwortet kein openHAB");
  }
  protected async hole(): Promise<void> {
    const [items, wurzel] = await Promise.all([
      frage("openhab", this.z, "/rest/items?recursive=false&metadata=semantics", { frist: 30_000 }),
      frage("openhab", this.z, "/rest/").catch(() => null),
    ]);
    if (!Array.isArray(items)) throw new Error("Unter dieser Adresse antwortet kein openHAB");
    this.version = String(wurzel?.runtimeInfo?.version ?? "");
    const von = new Map<string, any>(items.map((i: any) => [i.name, i]));
    const sinn = (i: any) => i?.metadata?.semantics ?? null;
    const name = (n?: string) => (n ? String(von.get(n)?.label ?? n).trim() : null);
    const neu = new Map<string, Stamm>();
    // Der Raum steht am Item, an seinem Gerät oder an dessen übergeordnetem Gerät.
    const ort = (n: string | undefined, tiefe = 0): string | null => {
      const c = sinn(von.get(n ?? ""))?.config;
      return !c || tiefe > 6 ? null : c.hasLocation ? name(c.hasLocation) : ort(c.isPointOf ?? c.isPartOf, tiefe + 1);
    };

    for (const item of items) {
      if (this.eigen(item.name)) continue;
      const geraetName: string | undefined = sinn(item)?.config?.isPointOf;
      const domaene = ohDomaene(
        item,
        `${sinn(von.get(geraetName ?? ""))?.value ?? ""} ${(von.get(geraetName ?? "")?.tags ?? []).join(" ")}`.replace(
          /_/g,
          " ",
        ),
      );
      if (!domaene) continue;
      const muster = /%[^\s%]*[dfs]\s+([^\s%]{1,6}|%%)\s*$/.exec(String(item.stateDescription?.pattern ?? ""))?.[1];
      const einheit =
        ohWert(String(item.state ?? "")).einheit || item.unitSymbol || (muster === "%%" ? "%" : (muster ?? ""));
      const eig = String(item.label || item.name)
        .replace(/\s*\[.*\]\s*$/, "")
        .trim();
      const geraet = name(geraetName);
      const wort = `${item.name} ${eig} ${(item.tags ?? []).join(" ")}`;
      const klasse = domaene.klasse ?? (domaene.domaene === "sensor" ? klasseVon(einheit, wort) : null);
      neu.set(
        item.name,
        this.sicher({
          id: item.name,
          name: !geraet || eig.toLowerCase().includes(geraet.toLowerCase()) ? eig : `${geraet} ${eig}`,
          ...domaene,
          klasse,
          einheit: domaene.domaene === "sensor" ? einheit : "",
          geraet,
          geraetId: geraetName ?? null,
          raum: ort(item.name),
          zaehler:
            ["energy", "water", "gas"].includes(klasse ?? "") && !HEUTE.test(`${item.name.replace(/_/g, " ")} ${eig}`),
          nebensache: /\b(LowBattery|RSSI|SignalStrength)\b/i.test(wort),
          roh: item,
        }),
      );
    }

    this.stamm = neu;
    for (const id of this.zustaende.keys()) if (!neu.has(id)) this.zustaende.delete(id);
    for (const i of items) this.uebernimm(i);
  }
  protected async frische(): Promise<void> {
    const l = await frage("openhab", this.z, `/rest/items?recursive=false&fields=${FELDER}`);
    if (!Array.isArray(l)) throw new Error("Unter dieser Adresse antwortet kein openHAB");
    for (const i of l) this.uebernimm(i);
  }
  private uebernimm(item: any): void {
    const stamm = this.stamm.get(item.name);
    if (!stamm) return;
    const roh = String(item.state ?? "NULL");
    const ts = Number(item.lastStateUpdate) || undefined;
    if (roh === "NULL" || roh === "UNDEF") {
      return this.setze(item.name, roh === "NULL" ? "unknown" : "unavailable", {}, ts);
    }
    const { wert, einheit } = ohWert(roh);
    const zahl = Number(wert);
    const hell = stamm.roh.type === "Color" ? Number(roh.split(",")[2]) : zahl;
    if (stamm.domaene === "cover") {
      return this.setze(item.name, zahl < 100 ? "open" : "closed", { current_position: 100 - zahl }, ts); // openHAB: 100 ist zu
    }

    if (stamm.domaene === "light") {
      return this.setze(
        item.name,
        roh === "ON" || hell > 0 ? "on" : "off",
        stamm.roh.type === "Switch"
          ? { supported_color_modes: ["onoff"] }
          : { brightness: Math.round(hell * 2.55), supported_color_modes: ["brightness"] },
        ts,
      );
    }

    if (stamm.domaene === "climate") {
      const ist = [...this.stamm.values()].find(
        (x) =>
          x.geraetId === stamm.geraetId &&
          x.geraetId &&
          x.klasse === "temperature" &&
          (x.roh.tags ?? []).includes("Measurement"),
      );

      return this.setze(
        item.name,
        wert,
        {
          temperature: zahl,
          current_temperature: ist ? Number(this.zustaende.get(ist.id)?.state) : undefined,
          unit_of_measurement: undefined,
        },
        ts,
      );
    }

    if (stamm.domaene === "device_tracker") {
      const [a, b] = roh.split(",").map(Number);
      return this.setze(item.name, "not_home", { latitude: a, longitude: b }, ts);
    }
    if (stamm.domaene !== "sensor") return this.setze(item.name, ["ON", "OPEN"].includes(roh) ? "on" : "off", {}, ts);
    this.setze(item.name, wert, einheit ? { unit_of_measurement: einheit } : {}, ts);
  }
  protected async sendeBefehl(s: Stamm, service: string, w: Record<string, unknown>): Promise<void> {
    const text = befehlstext(service, w, s.roh.type !== "Switch");

    if (text == null) throw new Error("unbekannter Befehl");
    await frage("openhab", this.z, `/rest/items/${encodeURIComponent(s.id)}`, { method: "POST", text });
  }
}

// Der Befehl, den openHAB für einen Dienst erwartet. null heißt: kennt openHAB nicht.
function befehlstext(service: string, werte: Record<string, any>, stufen: boolean): string | null {
  switch (service) {
    case "turn_on":
      return stufen && werte.brightness_pct != null ? String(Math.round(werte.brightness_pct)) : "ON";
    case "turn_off":
      return "OFF";
    case "open_cover":
      return "UP";
    case "close_cover":
      return "DOWN";
    case "stop_cover":
      return "STOP";
    case "set_cover_position":
      return String(Math.round(100 - werte.position));
    default:
      return null;
  }
}

export const openhab = new OpenHab();
