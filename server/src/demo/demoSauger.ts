// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Zwei nachgestellte Saugroboter für den Demo-Modus und die Tests: eine Cloud im Kleinen, die Anmeldung, Geräteliste,
// Werte, Befehle und Karten so beantwortet wie die des Herstellers. Dazu die Räume des Beispielhauses.
import { deflateSync } from "node:zlib";
import { innen, rahmen, flaecheVon, type Punkt } from "../gemeinsam/anlage/grundriss.js";
import { zumRoboter, type Passung } from "../gemeinsam/sauger/lage.js";

const rechteck = (x0: number, y0: number, x1: number, y1: number): Punkt[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

export const DEMO_RAEUME: Array<{ id: string; name: string; geschoss: "eg" | "og1"; punkte: Punkt[] }> = [
  { id: "r_wohnen", name: "Wohnzimmer", geschoss: "eg", punkte: rechteck(0, 0, 5.6, 5.2) },
  { id: "r_kueche", name: "Küche", geschoss: "eg", punkte: rechteck(5.72, 0, 10, 3.8) },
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
  { id: "r_arbeiten", name: "Arbeitszimmer", geschoss: "eg", punkte: rechteck(0, 5.32, 3.9, 8.4) },
  { id: "r_wc", name: "Gäste-WC", geschoss: "eg", punkte: rechteck(4.02, 5.32, 5.6, 8.4) },
  { id: "r_hwr", name: "Hauswirtschaft", geschoss: "eg", punkte: rechteck(7.6, 5.72, 10, 8.4) },
  { id: "r_schlafen", name: "Schlafzimmer", geschoss: "og1", punkte: rechteck(0, 0, 4.6, 4.4) },
  { id: "r_kind1", name: "Kinderzimmer 1", geschoss: "og1", punkte: rechteck(4.72, 0, 10, 3.6) },
  { id: "r_flur_og", name: "Galerie", geschoss: "og1", punkte: rechteck(4.72, 3.72, 10, 5) },
  { id: "r_bad", name: "Bad", geschoss: "og1", punkte: rechteck(0, 4.52, 4.6, 8.4) },
  { id: "r_kind2", name: "Kinderzimmer 2", geschoss: "og1", punkte: rechteck(4.72, 5.12, 10, 8.4) },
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
  emu: Pick<Emu, "lage" | "raeume" | "zonen" | "karte">,
  extra: Record<string, unknown> = {},
): string {
  const RASTERWEITE = 50;
  const punkte = emu.raeume.flatMap((r) => r.punkte.map((q) => zumRoboter(emu.lage, q)));
  const umriss = rahmen([punkte])!;
  const links = Math.floor(umriss.x / RASTERWEITE) * RASTERWEITE - 100;
  const unten = Math.floor(umriss.y / RASTERWEITE) * RASTERWEITE - 100;
  const breite = Math.ceil(umriss.b / RASTERWEITE) + 5;
  const hoehe = Math.ceil(umriss.h / RASTERWEITE) + 5;
  const zellen = Buffer.alloc(breite * hoehe);
  const umrisse = emu.raeume.map((r) => r.punkte.map((q): Punkt => zumRoboter(emu.lage, q)));
  for (let y = 0; y < hoehe; y++) {
    for (let x = 0; x < breite; x++) {
      const q: Punkt = [links + (x + 0.5) * RASTERWEITE, unten + (y + 0.5) * RASTERWEITE];
      const n = umrisse.findIndex((r) => innen(q, r));
      if (n >= 0) zellen[y * breite + x] = n + 1;
    }
  }

  const kopf = Buffer.alloc(27);
  const seg = Object.fromEntries(emu.raeume.map((r, i) => [i + 1, { type: 0, index: 0, name: "", nei_id: [] }]));
  kopf.writeInt16LE(emu.karte, 0);
  kopf.writeInt8(73, 4);
  [
    32767,
    32767,
    0,
    ...zumRoboter(emu.lage, [emu.raeume[0].punkte[0][0] + 0.4, emu.raeume[0].punkte[0][1] + 0.4]),
    90,
    RASTERWEITE,
    breite,
    hoehe,
    links,
    unten,
  ].forEach((v, i) => kopf.writeInt16LE(v, 5 + i * 2));

  return deflateSync(
    Buffer.concat([kopf, zellen, Buffer.from(JSON.stringify({ seg_inf: seg, vw: emu.zonen, ...extra }))]),
  )
    .toString("base64")
    .replace(/\//g, "_")
    .replace(/\+/g, "-");
}

// Cloud samt zwei Robotern im Speicher. `antworte` nimmt Anfragen wie die des Herstellers entgegen.
export class SaugerCloud {
  geraete: Emu[];
  befehle: Array<{ did: string; method: string; params: unknown }> = [];
  passwort: string | null = null;
  offline = new Set<string>();
  verlauf: any[] = [];
  constructor() {
    const emuVon = (did: string, name: string, geschoss: "eg" | "og1", lage: Passung, akku: number): Emu => ({
      did,
      name,
      lage,
      raeume: DEMO_RAEUME.filter((r) => r.geschoss === geschoss),
      zonen: { line: [], rect: [], mop: [], addcpt: [], nocpt: [] },
      modus: 5122,
      genial: 1,
      aufgabe: 0,
      seit: 0,
      ziel: 0,
      weg: 0,
      pause: 0,
      akku,
      karte: geschoss === "eg" ? 3 : 7,
      stand: [0, 0, 0],
      selects: [],
    });

    this.geraete = [
      emuVon("demo-eg", "P50 Ultra unten", "eg", { dreh: 90, x: 8.1, y: 0.6, mass: 1 }, 100),
      emuVon("demo-og", "P50 Ultra oben", "og1", { dreh: 178, x: 9.4, y: 7.7, mass: 1 }, 82),
    ];
    const zone = (g: Emu, x0: number, y0: number, x1: number, y1: number) => {
      const [a, b] = [zumRoboter(g.lage, [x0, y0]), zumRoboter(g.lage, [x1, y1])];
      return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
    };
    const [eigener, anderer] = this.geraete;
    eigener.zonen.addcpt = [[...zone(eigener, 1.2, 1.4, 3.8, 3.4), 1]];
    eigener.zonen.rect = [zone(eigener, 4.5, 0.1, 5.5, 1.1)];
    eigener.zonen.mop = [zone(eigener, 0.3, 5.6, 1.8, 6.6)];
    anderer.zonen.addcpt = [
      [...zone(anderer, 1, 1.4, 3.4, 3.4), 1],
      [...zone(anderer, 6.2, 6, 8.6, 7.6), 2],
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
  private werte(emu: Emu): Record<string, unknown> {
    this.rechne(emu);
    const aufgabe = emu.aufgabe;
    const art = [12, 7, 1, 1][emu.modus & 3];
    return {
      "2.1": aufgabe === 3 ? art : aufgabe === 8 ? 3 : emu.akku >= 100 ? 13 : 6,
      "2.2": 0,
      "3.1": Math.round(emu.akku),
      "3.2": aufgabe ? 2 : 1,
      "4.1": aufgabe ? 18 : 6,
      "4.2": Math.round(emu.weg / TEMPO),
      "4.3": Math.round(emu.weg),
      "4.4": 1,
      "4.5": 2,
      "4.7": aufgabe,
      "4.23": emu.modus,
      "4.26": 0,
      "4.45": 1,
      "4.50": JSON.stringify([{ k: "SmartHost", v: emu.genial }]),
      "9.2": 71,
      "10.2": 44,
      "11.1": 63,
      "12.2": 5210,
      "12.3": 148,
      "12.4": 5480,
      "16.1": 18,
      "18.1": 52,
      "28.1": 16,
      "6.8": JSON.stringify({ object_name: `liste/${emu.did}`, md5: "x" }),
      "6.3": JSON.stringify([`lauf/${emu.did}`]),
    };
  }
  private tue(emu: Emu, eingabe: any): unknown {
    const ein = (n: number) => eingabe.in?.find((x: any) => x.piid === n)?.value;
    this.rechne(emu);
    switch (`${eingabe.siid}.${eingabe.aiid}`) {
      case "4.1":
        emu.selects = JSON.parse(ein(10)).selects;
        emu.ziel = emu.selects.reduce((n, s) => n + flaecheVon(emu.raeume[s[0] - 1]?.punkte ?? []) * s[1], 0);
        emu.weg = 0;
        emu.seit = Date.now();
        emu.aufgabe = 3;
        break;
      case "2.2":
        if (emu.aufgabe === 3) {
          emu.aufgabe = 8;
          emu.pause = Date.now();
        }
        break;
      case "2.1":
        if (emu.aufgabe === 8) {
          emu.aufgabe = 3;
          emu.seit += Date.now() - emu.pause;
        }
        break;
      case "4.2":
      case "3.1":
        emu.aufgabe = 0;
        break;
      case "6.1":
        return { code: 0, out: [{ piid: 3, value: `lauf/${emu.did}` }] };
      case "6.2": {
        const d = JSON.parse(ein(4));
        if (d.vw) Object.assign(emu.zonen, { line: d.vw.line, rect: d.vw.rect, mop: d.vw.mop });
        if (d.cpt) Object.assign(emu.zonen, d.cpt);
      }
    }

    return { code: 0, out: [] };
  }
  // Roboter und Weg während der Fahrt: in Bahnen durch die gewählten Räume.
  private lauf(emu: Emu): string {
    const bahn: Punkt[] = [];
    for (const auswahl of emu.selects) {
      const raum = emu.raeume[auswahl[0] - 1];
      if (!raum) continue;
      const umriss = rahmen([raum.punkte])!;
      let hin = true;
      for (let y = umriss.y + 0.2; y < umriss.y + umriss.h; y += 0.25) {
        const z = [umriss.x + 0.2, umriss.x + umriss.b - 0.2].map((x): Punkt => [x, y]);
        bahn.push(...(hin ? z : z.reverse()));
        hin = !hin;
      }
    }

    const punkte = bahn
      .slice(0, Math.max(2, Math.round((bahn.length * emu.weg) / (emu.ziel || 1))))
      .map((q) => zumRoboter(emu.lage, q));
    const punkt = punkte[punkte.length - 1];
    return packe(emu, {
      tr: punkte
        .map((q, i) => (i ? `L${q[0] - punkte[i - 1][0]},${q[1] - punkte[i - 1][1]}` : `S${q[0]},${q[1]}`))
        .join(""),
      ...(punkt ? { robot: [punkt[0], punkt[1]] } : {}),
      rism: packe(emu),
    });
  }
  // Anfrage an die Cloud beantworten. `null`, wenn die Adresse nicht dazugehört.
  antworte(url: string, opt?: { body?: unknown }): Response | null {
    const adresse = new URL(url);
    const antworte = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status });
    if (adresse.hostname === "dateien.sauger.test") {
      const [, art, did] = adresse.pathname.split("/");
      const g = this.geraete.find((x) => x.did === did)!;
      return new Response(
        art === "liste"
          ? JSON.stringify({ curr_id: g.karte, mapstr: [{ map: packe(g), name: "", angle: 0 }] })
          : this.lauf(g),
      );
    }

    if (!/\.iot\.(mova-tech\.com|dreame\.tech)$/.test(adresse.hostname)) return null;
    if (adresse.pathname.endsWith("/oauth/token")) {
      const p = new URLSearchParams(String(opt?.body));
      return p.get("grant_type") === "password" && this.passwort != null && p.get("password") !== this.passwort
        ? antworte({ error: "invalid_grant", error_description: "Bad credentials" }, 400)
        : antworte({ access_token: "t", refresh_token: "r", expires_in: 7200, uid: "u" });
    }

    const koerper = JSON.parse(String(opt?.body ?? "{}"));
    const emu = this.geraete.find((x) => x.did === koerper.did);
    if (adresse.pathname.endsWith("/device/listV2")) {
      return antworte({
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

    if (adresse.pathname.endsWith("/iotstatus/history")) {
      return antworte({ code: 0, data: { list: this.verlauf.filter((v) => v.did === koerper.did) } });
    }
    if (/DownloadUrl$/.test(adresse.pathname))
      return antworte({ code: 0, data: `https://dateien.sauger.test/${koerper.filename}` });
    if (!adresse.pathname.endsWith("/device/sendCommand") || !emu) return antworte({ code: 10001, msg: "unbekannt" });
    const { method, params } = koerper.data;
    this.befehle.push({ did: emu.did, method, params });
    if (this.offline.has(emu.did)) return antworte({ code: 80001, msg: "device offline" });
    if (method === "action") return antworte({ code: 0, data: { result: this.tue(emu, params) } });
    const werte = this.werte(emu);
    if (method === "set_properties") {
      for (const p of params) {
        if (p.siid === 4 && p.piid === 23) emu.modus = p.value;
        if (p.siid === 4 && p.piid === 50) emu.genial = JSON.parse(p.value).v;
      }
      return antworte({ code: 0, data: { result: params.map((p: any) => ({ siid: p.siid, piid: p.piid, code: 0 })) } });
    }

    return antworte({
      code: 0,
      data: {
        result: params.map((p: any) => {
          const v = werte[`${p.siid}.${p.piid}`];
          return v === undefined
            ? { siid: p.siid, piid: p.piid, code: -704 }
            : { siid: p.siid, piid: p.piid, code: 0, value: v };
        }),
      },
    });
  }
}
