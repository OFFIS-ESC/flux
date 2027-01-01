// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Zwei nachgestellte Saugroboter für den Demo-Modus und die Tests: eine Cloud im Kleinen, die Anmeldung, Geräteliste,
// Werte, Befehle und Karten so beantwortet wie die des Herstellers. Dazu die Räume des Beispielhauses.
import { deflateSync } from "node:zlib";
import { innen, rahmen, flaecheVon, type Punkt } from "./anlage/grundriss.js";
import { zumRoboter, type Passung } from "./sauger/lage.js";

const re = (x0: number, y0: number, x1: number, y1: number): Punkt[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

export const DEMO_RAEUME: Array<{ id: string; name: string; geschoss: "eg" | "og1"; punkte: Punkt[] }> = [
  { id: "r_wohnen", name: "Wohnzimmer", geschoss: "eg", punkte: re(0, 0, 5.6, 5.2) },
  { id: "r_kueche", name: "Küche", geschoss: "eg", punkte: re(5.72, 0, 10, 3.8) },
  {
    id: "r_flur_eg",
    name: "Flur",
    geschoss: "eg",
    punkte: [
      [5.72, 3.92],
      [10, 3.92],
      [10, 5.6],
      [7.48, 5.6],
      [7.48, 8.4],
      [5.72, 8.4],
    ],
  },
  { id: "r_arbeiten", name: "Arbeitszimmer", geschoss: "eg", punkte: re(0, 5.32, 3.9, 8.4) },
  { id: "r_wc", name: "Gäste-WC", geschoss: "eg", punkte: re(4.02, 5.32, 5.6, 8.4) },
  { id: "r_hwr", name: "Hauswirtschaft", geschoss: "eg", punkte: re(7.6, 5.72, 10, 8.4) },
  { id: "r_schlafen", name: "Schlafzimmer", geschoss: "og1", punkte: re(0, 0, 4.6, 4.4) },
  { id: "r_kind1", name: "Kinderzimmer 1", geschoss: "og1", punkte: re(4.72, 0, 10, 3.6) },
  { id: "r_flur_og", name: "Galerie", geschoss: "og1", punkte: re(4.72, 3.72, 10, 5) },
  { id: "r_bad", name: "Bad", geschoss: "og1", punkte: re(0, 4.52, 4.6, 8.4) },
  { id: "r_kind2", name: "Kinderzimmer 2", geschoss: "og1", punkte: re(4.72, 5.12, 10, 8.4) },
];

interface Emu {
  did: string;
  name: string;
  lage: Passung;
  raeume: typeof DEMO_RAEUME;
  zonen: { line: number[][]; rect: number[][]; mop: number[][]; addcpt: number[][]; nocpt: number[][] };
  modus: number;
  genial: number;
  aufgabe: number;
  seit: number;
  ziel: number;
  weg: number;
  pause: number;
  akku: number;
  karte: number;
  stand: [number, number, number];
  selects: number[][];
}

const TEMPO = 1.1; // m² je Minute

// Karte so verpacken, wie der Roboter sie speichert.
export function packe(
  e: Pick<Emu, "lage" | "raeume" | "zonen" | "karte">,
  extra: Record<string, unknown> = {},
): string {
  const R = 50;
  const p = e.raeume.flatMap((r) => r.punkte.map((q) => zumRoboter(e.lage, q)));
  const f = rahmen([p])!;
  const links = Math.floor(f.x / R) * R - 100;
  const unten = Math.floor(f.y / R) * R - 100;
  const b = Math.ceil(f.b / R) + 5;
  const h = Math.ceil(f.h / R) + 5;
  const z = Buffer.alloc(b * h);
  const um = e.raeume.map((r) => r.punkte.map((q): Punkt => zumRoboter(e.lage, q)));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < b; x++) {
      const q: Punkt = [links + (x + 0.5) * R, unten + (y + 0.5) * R];
      const n = um.findIndex((r) => innen(q, r));
      if (n >= 0) z[y * b + x] = n + 1;
    }
  }

  const k = Buffer.alloc(27);
  const seg = Object.fromEntries(e.raeume.map((r, i) => [i + 1, { type: 0, index: 0, name: "", nei_id: [] }]));
  k.writeInt16LE(e.karte, 0);
  k.writeInt8(73, 4);
  [
    32767,
    32767,
    0,
    ...zumRoboter(e.lage, [e.raeume[0].punkte[0][0] + 0.4, e.raeume[0].punkte[0][1] + 0.4]),
    90,
    R,
    b,
    h,
    links,
    unten,
  ].forEach((v, i) => k.writeInt16LE(v, 5 + i * 2));

  return deflateSync(Buffer.concat([k, z, Buffer.from(JSON.stringify({ seg_inf: seg, vw: e.zonen, ...extra }))]))
    .toString("base64")
    .replace(/\//g, "_")
    .replace(/\+/g, "-");
}

// Cloud samt zwei Robotern im Speicher. `antworte` nimmt Anfragen wie die des Herstellers entgegen.
export class SaugerCloud {
  geraete: Emu[];
  befehle: Array<{ did: string; method: string; params: any }> = [];
  passwort: string | null = null;
  offline = new Set<string>();
  verlauf: any[] = [];
  constructor() {
    const e = (did: string, name: string, g: "eg" | "og1", lage: Passung, akku: number): Emu => ({
      did,
      name,
      lage,
      raeume: DEMO_RAEUME.filter((r) => r.geschoss === g),
      zonen: { line: [], rect: [], mop: [], addcpt: [], nocpt: [] },
      modus: 5122,
      genial: 1,
      aufgabe: 0,
      seit: 0,
      ziel: 0,
      weg: 0,
      pause: 0,
      akku,
      karte: g === "eg" ? 3 : 7,
      stand: [0, 0, 0],
      selects: [],
    });

    this.geraete = [
      e("demo-eg", "P50 Ultra unten", "eg", { dreh: 90, x: 8.1, y: 0.6, mass: 1 }, 100),
      e("demo-og", "P50 Ultra oben", "og1", { dreh: 178, x: 9.4, y: 7.7, mass: 1 }, 82),
    ];
    const zone = (g: Emu, x0: number, y0: number, x1: number, y1: number) => {
      const [a, b] = [zumRoboter(g.lage, [x0, y0]), zumRoboter(g.lage, [x1, y1])];
      return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
    };
    const [u, o] = this.geraete;
    u.zonen.addcpt = [[...zone(u, 1.2, 1.4, 3.8, 3.4), 1]];
    u.zonen.rect = [zone(u, 4.5, 0.1, 5.5, 1.1)];
    u.zonen.mop = [zone(u, 0.3, 5.6, 1.8, 6.6)];
    o.zonen.addcpt = [
      [...zone(o, 1, 1.4, 3.4, 3.4), 1],
      [...zone(o, 6.2, 6, 8.6, 7.6), 2],
    ];
  }
  private rechne(g: Emu): void {
    if (g.aufgabe !== 3) return;
    g.weg = Math.min(g.ziel, ((Date.now() - g.seit) / 60_000) * TEMPO);
    g.akku = Math.max(20, 100 - g.weg * 0.6);
    if (g.weg >= g.ziel) {
      g.aufgabe = 0;
      g.akku = 60;
    }
  }
  private werte(g: Emu): Record<string, unknown> {
    this.rechne(g);
    const a = g.aufgabe;
    const art = [12, 7, 1, 1][g.modus & 3];
    return {
      "2.1": a === 3 ? art : a === 8 ? 3 : g.akku >= 100 ? 13 : 6,
      "2.2": 0,
      "3.1": Math.round(g.akku),
      "3.2": a ? 2 : 1,
      "4.1": a ? 18 : 6,
      "4.2": Math.round(g.weg / TEMPO),
      "4.3": Math.round(g.weg),
      "4.4": 1,
      "4.5": 2,
      "4.7": a,
      "4.23": g.modus,
      "4.26": 0,
      "4.45": 1,
      "4.50": JSON.stringify([{ k: "SmartHost", v: g.genial }]),
      "9.2": 71,
      "10.2": 44,
      "11.1": 63,
      "12.2": 5210,
      "12.3": 148,
      "12.4": 5480,
      "16.1": 18,
      "18.1": 52,
      "28.1": 16,
      "6.8": JSON.stringify({ object_name: `liste/${g.did}`, md5: "x" }),
      "6.3": JSON.stringify([`lauf/${g.did}`]),
    };
  }
  private tue(g: Emu, p: any): any {
    const ein = (n: number) => p.in?.find((x: any) => x.piid === n)?.value;
    this.rechne(g);
    switch (`${p.siid}.${p.aiid}`) {
      case "4.1":
        g.selects = JSON.parse(ein(10)).selects;
        g.ziel = g.selects.reduce((n, s) => n + flaecheVon(g.raeume[s[0] - 1]?.punkte ?? []) * s[1], 0);
        g.weg = 0;
        g.seit = Date.now();
        g.aufgabe = 3;
        break;
      case "2.2":
        if (g.aufgabe === 3) {
          g.aufgabe = 8;
          g.pause = Date.now();
        }
        break;
      case "2.1":
        if (g.aufgabe === 8) {
          g.aufgabe = 3;
          g.seit += Date.now() - g.pause;
        }
        break;
      case "4.2":
      case "3.1":
        g.aufgabe = 0;
        break;
      case "6.1":
        return { code: 0, out: [{ piid: 3, value: `lauf/${g.did}` }] };
      case "6.2": {
        const d = JSON.parse(ein(4));
        if (d.vw) Object.assign(g.zonen, { line: d.vw.line, rect: d.vw.rect, mop: d.vw.mop });
        if (d.cpt) Object.assign(g.zonen, d.cpt);
      }
    }

    return { code: 0, out: [] };
  }
  // Roboter und Weg während der Fahrt: in Bahnen durch die gewählten Räume.
  private lauf(g: Emu): string {
    const bahn: Punkt[] = [];
    for (const s of g.selects) {
      const r = g.raeume[s[0] - 1];
      if (!r) continue;
      const f = rahmen([r.punkte])!;
      let hin = true;
      for (let y = f.y + 0.2; y < f.y + f.h; y += 0.25) {
        const z = [f.x + 0.2, f.x + f.b - 0.2].map((x): Punkt => [x, y]);
        bahn.push(...(hin ? z : z.reverse()));
        hin = !hin;
      }
    }

    const da = bahn
      .slice(0, Math.max(2, Math.round((bahn.length * g.weg) / (g.ziel || 1))))
      .map((q) => zumRoboter(g.lage, q));
    const e = da[da.length - 1];
    return packe(g, {
      tr: da.map((q, i) => (i ? `L${q[0] - da[i - 1][0]},${q[1] - da[i - 1][1]}` : `S${q[0]},${q[1]}`)).join(""),
      ...(e ? { robot: [e[0], e[1]] } : {}),
      rism: packe(g),
    });
  }
  // Anfrage an die Cloud beantworten. `null`, wenn die Adresse nicht dazugehört.
  antworte(url: string, opt?: { body?: unknown }): Response | null {
    const u = new URL(url);
    const j = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status });
    if (u.hostname === "dateien.sauger.test") {
      const [, art, did] = u.pathname.split("/");
      const g = this.geraete.find((x) => x.did === did)!;
      return new Response(
        art === "liste"
          ? JSON.stringify({ curr_id: g.karte, mapstr: [{ map: packe(g), name: "", angle: 0 }] })
          : this.lauf(g),
      );
    }

    if (!/\.iot\.(mova-tech\.com|dreame\.tech)$/.test(u.hostname)) return null;
    if (u.pathname.endsWith("/oauth/token")) {
      const p = new URLSearchParams(String(opt?.body));
      return p.get("grant_type") === "password" && this.passwort != null && p.get("password") !== this.passwort
        ? j({ error: "invalid_grant", error_description: "Bad credentials" }, 400)
        : j({ access_token: "t", refresh_token: "r", expires_in: 7200, uid: "u" });
    }

    const b = JSON.parse(String(opt?.body ?? "{}"));
    const g = this.geraete.find((x) => x.did === b.did);
    if (u.pathname.endsWith("/device/listV2")) {
      return j({
        code: 0,
        data: {
          page: {
            records: this.geraete.map((x) => ({
              did: x.did,
              customName: x.name,
              model: "mova.vacuum.r2519a",
              bindDomain: "10000.mt.eu.iot.mova-tech.com:19973",
              masterUid: "u",
              online: true,
            })),
          },
        },
      });
    }

    if (u.pathname.endsWith("/iotstatus/history")) {
      return j({ code: 0, data: { list: this.verlauf.filter((v) => v.did === b.did) } });
    }
    if (/DownloadUrl$/.test(u.pathname)) return j({ code: 0, data: `https://dateien.sauger.test/${b.filename}` });
    if (!u.pathname.endsWith("/device/sendCommand") || !g) return j({ code: 10001, msg: "unbekannt" });
    const { method, params } = b.data;
    this.befehle.push({ did: g.did, method, params });
    if (this.offline.has(g.did)) return j({ code: 80001, msg: "device offline" });
    if (method === "action") return j({ code: 0, data: { result: this.tue(g, params) } });
    const w = this.werte(g);
    if (method === "set_properties") {
      for (const p of params) {
        if (p.siid === 4 && p.piid === 23) g.modus = p.value;
        if (p.siid === 4 && p.piid === 50) g.genial = JSON.parse(p.value).v;
      }
      return j({ code: 0, data: { result: params.map((p: any) => ({ siid: p.siid, piid: p.piid, code: 0 })) } });
    }

    return j({
      code: 0,
      data: {
        result: params.map((p: any) => {
          const v = w[`${p.siid}.${p.piid}`];
          return v === undefined
            ? { siid: p.siid, piid: p.piid, code: -704 }
            : { siid: p.siid, piid: p.piid, code: 0, value: v };
        }),
      },
    });
  }
}
