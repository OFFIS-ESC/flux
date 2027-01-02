// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Nachgestellter Saugroboter mit Valetudo für den Demo-Modus und die Tests. Er beantwortet die Anfragen der
// Schnittstelle
// /api/v2/robot und reinigt die Räume eines Geschosses im Beispielhaus.
import { flaecheVon, innen, rahmen, type Punkt } from "../gemeinsam/anlage/grundriss.js";
import { DEMO_RAEUME } from "./demoSauger.js";
import { zumRoboter, type Passung } from "../gemeinsam/sauger/lage.js";

const TEMPO = 1.1,
  MITTE = 2560,
  RASTERWEITE = 5; // m² je Minute, Mitte der Karte und Raster in cm

// Ein Roboter im Speicher. `antworte` nimmt Anfragen wie die des Geräts entgegen.
export class ValetudoRobo {
  befehle: Array<{ pfad: string; body: unknown }> = [];
  status = "docked";
  flag = "none";
  dock = "idle";
  akku = 100;
  laedt = false;
  fehler: string | null = null;
  weg = 0;
  ziel = 0;
  seit = 0;
  pause = 0;
  wahl: number[] = [];
  aus = false;
  zugang: string | null = null;
  stufen: Record<string, string> = { fan_speed: "medium", water_grade: "medium", operation_mode: "vacuum_and_mop" };
  zonen: { virtualWalls: any[]; restrictedZones: any[] } = { virtualWalls: [], restrictedZones: [] };
  verbrauch: Record<string, number> = {
    "brush/main": 7200,
    "brush/side_right": 3000,
    "filter/main": 6300,
    "cleaning/sensor": 300,
  };
  raeume: typeof DEMO_RAEUME;
  private ebene: unknown[] | null = null;
  constructor(
    readonly host: string,
    geschoss: "eg" | "og1",
    readonly lage: Passung,
    readonly kann = { wischt: true, mal: 2 },
  ) {
    this.raeume = DEMO_RAEUME.filter((r) => r.geschoss === geschoss);
    const zone = (x0: number, y0: number, x1: number, y1: number, type: string) => {
      const [punktA, punktB, punktC, punktD] = (
        [
          [x0, y0],
          [x1, y0],
          [x1, y1],
          [x0, y1],
        ] as Punkt[]
      ).map((q) => {
        const [x, y] = this.cm(q);
        return { x, y };
      });

      return { type, points: { pA: punktA, pB: punktB, pC: punktC, pD: punktD } };
    };

    if (geschoss === "og1") {
      this.zonen.restrictedZones = [
        zone(0.2, 3.4, 1.2, 4.2, "regular"),
        ...(kann.wischt ? [zone(6.2, 6, 8.6, 7.6, "mop")] : []),
      ];
    }
  }
  // Punkt im Plan in die Zentimeter des Roboters, y zeigt dort nach unten.
  cm(q: Punkt): [number, number] {
    const [x, y] = zumRoboter(this.lage, q);
    return [Math.round(x / 10 + MITTE), Math.round(MITTE - y / 10)];
  }
  private rechne(): void {
    if (this.status !== "cleaning") return;
    this.weg = Math.min(this.ziel, ((Date.now() - this.seit) / 60_000) * TEMPO);
    this.akku = Math.max(20, Math.round(100 - this.weg * 0.6));
    if (this.weg >= this.ziel) {
      this.status = "docked";
      this.laedt = true;
    }
  }
  private attribute(): unknown[] {
    return [
      {
        __class: "StatusStateAttribute",
        metaData: {},
        value: this.status,
        flag: this.flag,
        error: this.fehler ? { __class: "ValetudoRobotError", message: this.fehler, subsystem: "motor" } : undefined,
      },
      {
        __class: "BatteryStateAttribute",
        metaData: {},
        level: this.akku,
        flag: this.laedt ? "charging" : this.akku === 100 ? "charged" : "none",
      },
      { __class: "DockStatusStateAttribute", metaData: {}, value: this.dock },
      { __class: "AttachmentStateAttribute", metaData: {}, type: "mop", attached: this.kann.wischt },
      ...Object.entries(this.stufen)
        .filter(([t]) => this.kann.wischt || t === "fan_speed")
        .map(([type, value]) => ({ __class: "PresetSelectionStateAttribute", metaData: {}, type, value })),
    ];
  }
  private bahn(): Punkt[] {
    const punkte: Punkt[] = [];
    for (const n of this.wahl) {
      const f = rahmen([this.raeume[n - 1].punkte])!;
      let hin = true;
      for (let y = f.y + 0.2; y < f.y + f.h; y += 0.25) {
        const z = [f.x + 0.2, f.x + f.b - 0.2].map((x): Punkt => [x, y]);
        punkte.push(...(hin ? z : z.reverse()));
        hin = !hin;
      }
    }

    return punkte;
  }
  private karte(): unknown {
    this.ebene ??= this.raeume.map((raum, i) => {
      const punkte = raum.punkte.map((q): Punkt => this.cm(q));
      const umriss = rahmen([punkte])!;
      const pixel: number[] = [];
      for (let y = Math.floor(umriss.y / RASTERWEITE); y <= (umriss.y + umriss.h) / RASTERWEITE; y++) {
        let laufanfang = -1;
        for (let x = Math.floor(umriss.x / RASTERWEITE); x <= (umriss.x + umriss.b) / RASTERWEITE + 1; x++) {
          const da = innen([(x + 0.5) * RASTERWEITE, (y + 0.5) * RASTERWEITE], punkte);
          if (da && laufanfang < 0) laufanfang = x;
          if (!da && laufanfang >= 0) {
            pixel.push(laufanfang, y, x - laufanfang);
            laufanfang = -1;
          }
        }
      }

      return {
        __class: "MapLayer",
        type: "segment",
        metaData: {
          segmentId: String(i + 1),
          active: false,
          source: "regular",
          name: i ? undefined : "Living Room",
          area: Math.round(flaecheVon(raum.punkte) * 1e4),
        },
        pixels: [],
        compressedPixels: pixel,
      };
    });

    const punkt = (type: string, q: Punkt, angle = 0) => ({
      __class: "PointMapEntity",
      metaData: { angle },
      points: this.cm(q),
      type,
    });

    const start: Punkt = [this.raeume[0].punkte[0][0] + 0.4, this.raeume[0].punkte[0][1] + 0.4];
    const alle = this.bahn();
    const weg =
      this.status === "cleaning" || this.status === "paused"
        ? alle.slice(0, Math.max(2, Math.round((alle.length * this.weg) / (this.ziel || 1))))
        : [];

    return {
      __class: "ValetudoMap",
      metaData: { version: 2 },
      size: { x: MITTE * 2, y: MITTE * 2 },
      pixelSize: RASTERWEITE,
      layers: [
        { __class: "MapLayer", type: "wall", metaData: {}, pixels: [], compressedPixels: [500, 500, 1] },
        ...this.ebene,
      ],
      entities: [
        punkt("charger_location", start),
        punkt("robot_position", weg[weg.length - 1] ?? start),
        ...(weg.length
          ? [{ __class: "PathMapEntity", metaData: {}, type: "path", points: weg.flatMap((q) => this.cm(q)) }]
          : []),
        ...this.zonen.virtualWalls.map((w) => ({
          __class: "LineMapEntity",
          metaData: {},
          type: "virtual_wall",
          points: [w.points.pA.x, w.points.pA.y, w.points.pB.x, w.points.pB.y],
        })),
        ...this.zonen.restrictedZones.map((z) => ({
          __class: "PolygonMapEntity",
          metaData: {},
          type: z.type === "mop" ? "no_mop_area" : "no_go_area",
          points: ["pA", "pB", "pC", "pD"].flatMap((k) => [z.points[k].x, z.points[k].y]),
        })),
      ],
    };
  }
  private tue(art: string, eingabe: any): string | null {
    const geht = [
      "BasicControlCapability",
      "MapSegmentationCapability",
      "FanSpeedControlCapability",
      "LocateCapability",
      "AutoEmptyDockManualTriggerCapability",
      "ConsumableMonitoringCapability",
      "CombinedVirtualRestrictionsCapability",
      ...(this.kann.wischt
        ? ["WaterUsageControlCapability", "OperationModeControlCapability", "MopDockCleanManualTriggerCapability"]
        : []),
    ];

    const [name, ...rest] = art.split("/");
    if (!geht.includes(name)) return "unbekannt";
    this.rechne();
    if (rest[0] === "preset") {
      this.stufen[
        {
          FanSpeedControlCapability: "fan_speed",
          WaterUsageControlCapability: "water_grade",
          OperationModeControlCapability: "operation_mode",
        }[name]!
      ] = eingabe.name;
    } else if (name === "MapSegmentationCapability") {
      if (
        eingabe.action !== "start_segment_action" ||
        !eingabe.segment_ids.every((x: unknown) => typeof x === "string")
      ) {
        return "Ungültig";
      }
      this.wahl = eingabe.segment_ids.map(Number);
      this.ziel = this.wahl.reduce((n, i) => n + flaecheVon(this.raeume[i - 1].punkte) * (eingabe.iterations ?? 1), 0);
      this.weg = 0;
      this.seit = Date.now();
      this.status = "cleaning";
      this.flag = "segment";
      this.laedt = false;
    } else if (name === "BasicControlCapability") {
      if (eingabe.action === "pause" && this.status === "cleaning") {
        this.status = "paused";
        this.pause = Date.now();
      } else if (eingabe.action === "start" && this.status === "paused") {
        this.status = "cleaning";
        this.seit += Date.now() - this.pause;
      } else if (eingabe.action === "stop") {
        this.status = "idle";
        this.flag = "none";
      } else if (eingabe.action === "home") {
        this.status = "docked";
        this.flag = "none";
      }
    } else if (name === "CombinedVirtualRestrictionsCapability") {
      this.zonen = eingabe;
    } else if (name === "ConsumableMonitoringCapability") {
      this.verbrauch[rest.join("/")] = 18000;
    }

    return null;
  }
  // Anfrage an das Gerät beantworten. `null`, wenn die Adresse nicht dazugehört.
  antworte(url: string, opt?: { method?: string; body?: unknown; headers?: any }): Response | null {
    const adresse = new URL(url);
    if (adresse.host !== this.host) return null;
    if (this.aus) throw Object.assign(new TypeError("fetch failed"), { cause: new Error("connect ECONNREFUSED") });
    const antworte = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status });
    const pfad = adresse.pathname.replace(/^\/api\/v2\/robot\/?/, "");
    if (this.zugang && opt?.headers?.Authorization !== `Basic ${Buffer.from(this.zugang).toString("base64")}`) {
      return new Response("Unauthorized.", { status: 401 });
    }
    this.rechne();
    if (opt?.method === "PUT") {
      const b = JSON.parse(String(opt.body));
      this.befehle.push({ pfad: pfad, body: b });
      const f = this.tue(pfad.replace("capabilities/", ""), b);
      return f ? antworte(f, 500) : new Response("OK");
    }

    const max: Record<string, number> = {
      "brush/main": 18000,
      "brush/side_right": 12000,
      "filter/main": 9000,
      "cleaning/sensor": 1800,
    };

    const teil = (k: string) => ({ type: k.split("/")[0], subType: k.split("/")[1] });
    switch (pfad) {
      case "":
        return antworte({
          manufacturer: "Roborock",
          modelName: this.kann.wischt ? "S7" : "S5",
          implementation: "Nachbau",
        });
      case "state/attributes":
        return antworte(this.attribute());
      case "state/map":
        return antworte(this.karte());
      case "capabilities":
        return antworte([
          "BasicControlCapability",
          "MapSegmentationCapability",
          "FanSpeedControlCapability",
          "LocateCapability",
          "CurrentStatisticsCapability",
          "TotalStatisticsCapability",
          "ConsumableMonitoringCapability",
          "CombinedVirtualRestrictionsCapability",
          ...(this.kann.wischt ? ["WaterUsageControlCapability", "OperationModeControlCapability"] : []),
        ]);
      case "capabilities/MapSegmentationCapability/properties":
        return antworte({ iterationCount: { min: 1, max: this.kann.mal }, customOrderSupport: false });
      case "capabilities/FanSpeedControlCapability/presets":
        return antworte(["low", "medium", "high", "max"]);
      case "capabilities/WaterUsageControlCapability/presets":
        return antworte(["low", "medium", "high"]);
      case "capabilities/OperationModeControlCapability/presets":
        return antworte(["vacuum", "mop", "vacuum_and_mop"]);
      case "capabilities/CurrentStatisticsCapability":
        return antworte([
          { type: "time", value: Math.round((this.weg / TEMPO) * 60) },
          { type: "area", value: Math.round(this.weg * 1e4) },
        ]);
      case "capabilities/TotalStatisticsCapability":
        return antworte([
          { type: "time", value: 421_000 },
          { type: "area", value: 81_200_000 },
          { type: "count", value: 206 },
        ]);
      case "capabilities/ConsumableMonitoringCapability/properties":
        return antworte({
          availableConsumables: Object.keys(max).map((k) => ({ ...teil(k), unit: "minutes", maxValue: max[k] })),
        });
      case "capabilities/ConsumableMonitoringCapability":
        return antworte(
          Object.entries(this.verbrauch).map(([k, value]) => ({ ...teil(k), remaining: { value, unit: "minutes" } })),
        );
    }

    return antworte("Not found", 404);
  }
}
