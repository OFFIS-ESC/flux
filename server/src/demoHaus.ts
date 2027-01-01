// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Beispielhaus für den Demo-Modus: Wetter, Sonne, Verbraucher, Wärmepumpe, Speicher und
// Elektroauto, vollständig erfunden. Alles hängt nur von der Uhrzeit ab, deshalb passen
// Verlauf, Livewerte und Vorhersagen zusammen. Keine Datenbank, kein Netzwerk.

export const ORT = { lat: 52.37, lon: 9.73, label: "Beispielhaus" };
const STD = 3600_000;
const TAG = 24 * STD;
const klemm = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const zwei = (n: number) => String(n).padStart(2, "0");
// Datum in Ortszeit als JJJJ-MM-TT.
export const datum = (d: Date) => `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`;
// Zeitpunkt in Ortszeit, wie er in der Datenbank steht.
export const zeit = (d: Date) => `${datum(d)}T${zwei(d.getHours())}:${zwei(d.getMinutes())}`;

const mitVersatz = (t: number) => {
  const d = new Date(t);
  const v = -d.getTimezoneOffset();
  const a = Math.abs(v);
  return `${zeit(d)}:${zwei(d.getSeconds())}${v < 0 ? "-" : "+"}${zwei(Math.floor(a / 60))}:${zwei(a % 60)}`;
}; // wie evcc

// --- Zufall, der bei jedem Start gleich ausfällt ---
function wurf(n: number, art: number): number {
  let x = Math.imul((n | 0) ^ Math.imul(art + 1, 0x9e3779b1), 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

function glatt(x: number, art: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const g = f * f * (3 - 2 * f);
  return wurf(i, art) * (1 - g) + wurf(i + 1, art) * g;
}

interface Uhr {
  t: number;
  tage: number;
  nr: number;
  h: number;
  wt: number;
  jahr: number;
}

function uhr(t: number): Uhr {
  const d = new Date(t);
  const lokal = t - d.getTimezoneOffset() * 60_000;
  const tage = lokal / TAG;
  return {
    t,
    tage,
    nr: Math.floor(tage),
    h: d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600,
    wt: d.getDay(),
    jahr: 2 * Math.PI * ((tage % 365.25) / 365.25),
  };
}

// --- Wetter und Sonne ---
export function wetter(t: number) {
  const u = uhr(t);
  const grund = 0.47 + 0.2 * Math.cos(u.jahr);
  const bewoelkung = klemm(grund + (glatt(u.tage * 0.7, 1) - 0.5) * 1.3 + (glatt(u.tage * 8, 2) - 0.5) * 0.35, 0, 1);
  const temperatur =
    10.2 -
    8.6 * Math.cos(u.jahr - 0.3) +
    (glatt(u.tage * 0.35, 3) - 0.5) * 11 +
    (1.2 + 3.2 * (1 - bewoelkung)) * Math.cos((2 * Math.PI * (u.h - 15)) / 24);

  const wind = 1.5 + 9 * glatt(u.tage * 1.1, 4) ** 1.5;
  const regen = bewoelkung > 0.78 ? Math.max(0, glatt(u.tage * 6, 5) - 0.45) * 3 : 0;
  return {
    bewoelkung,
    temperatur,
    wind,
    regen,
    feuchte: klemm(88 - (temperatur - 5) * 0.9 - 25 * (1 - bewoelkung) * (u.h > 9 && u.h < 19 ? 1 : 0.2), 35, 99),
  };
}

// Einstrahlung in W/m² auf eine Fläche. azimut: 0 = Süden, 90 = Westen, neigung: 0 = flach.
export function strahlung(t: number, azimut = 0, neigung = 0, w = wetter(t)): number {
  const u = uhr(t);
  const utc = new Date(t);
  const rad = Math.PI / 180;
  const dekl = -23.44 * rad * Math.cos(u.jahr + 0.17);
  const stunde =
    (((utc.getUTCHours() + utc.getUTCMinutes() / 60 + utc.getUTCSeconds() / 3600 + ORT.lon / 15) % 24) - 12) * 15 * rad;
  const br = ORT.lat * rad;
  const sinH = Math.sin(br) * Math.sin(dekl) + Math.cos(br) * Math.cos(dekl) * Math.cos(stunde);
  if (sinH <= 0.01) return 0;
  const ost = -Math.cos(dekl) * Math.sin(stunde);
  const sued = Math.sin(br) * Math.cos(dekl) * Math.cos(stunde) - Math.cos(br) * Math.sin(dekl);
  const a = azimut * rad;
  const n = neigung * rad;
  const auftreffen = Math.max(0, sinH * Math.cos(n) + Math.sin(n) * (sued * Math.cos(a) - ost * Math.sin(a)));
  const direkt = 1060 * Math.exp(-0.14 / sinH) * (1 - w.bewoelkung ** 1.6 * 0.97);
  const diffus = (75 + 150 * w.bewoelkung * (1 - 0.35 * w.bewoelkung)) * sinH ** 0.7;
  return direkt * auftreffen + (diffus * (1 + Math.cos(n))) / 2;
}

export const DACH = [
  { id: "demo_pv_dach", feld: "dach", name: "PV Dach Süd", module: 18, wp: 430, azimut: 5, neigung: 38 },
  { id: "demo_pv_garage", feld: "garage", name: "PV Garage West", module: 8, wp: 430, azimut: 88, neigung: 15 },
];

const pvW = (t: number, i: number, w = wetter(t)) => {
  const d = DACH[i];
  const p = ((d.module * d.wp * strahlung(t, d.azimut, d.neigung, w)) / 1000) * 0.79;
  return p < 6 ? 0 : Math.min(p, d.module * d.wp * 0.95);
};

// --- Strommarkt ---
export function boersenpreis(t: number): number {
  // ct/kWh
  const u = uhr(t);
  const w = wetter(t);
  const werk = u.wt === 0 || u.wt === 6 ? 0.75 : 1;
  const spitze = (m: number, b: number) => Math.exp(-(((u.h - m) / b) ** 2));
  return (
    9 +
    1.6 * Math.cos(u.jahr) +
    werk * (4.2 * spitze(7.7, 1.6) + 6.5 * spitze(18.8, 1.9)) -
    1.6 * spitze(3, 2.5) -
    10 * (strahlung(t, 0, 0, w) / 850) -
    0.55 * (w.wind - 3.5) +
    (glatt(u.tage * 0.8, 6) - 0.5) * 3
  );
}

// Erfundene CO₂-Intensität des Stromnetzes (g/kWh): niedrig bei Wind und Sonne, hoch am Abend.
export function co2Intensitaet(t: number): number {
  // g/kWh
  const w = wetter(t);
  return Math.round(
    klemm(455 - 24 * w.wind - 0.24 * strahlung(t, 0, 0, w) + 35 * Math.exp(-(((uhr(t).h - 18.5) / 2.5) ** 2)), 95, 560),
  );
}

// --- Verbraucher ---
export const STECKDOSEN = [
  { id: "demo_waschmaschine", name: "Waschmaschine", raum: "Keller", icon: "🧺" },
  { id: "demo_spuelmaschine", name: "Geschirrspüler", raum: "Küche", icon: "🍽️" },
  { id: "demo_kuehlschrank", name: "Kühlschrank", raum: "Küche", icon: "🧊" },
  { id: "demo_buero", name: "Arbeitsplatz", raum: "Büro", icon: "💻" },
  { id: "demo_medien", name: "Fernseher und Router", raum: "Wohnzimmer", icon: "📺" },
];

const daheim = (wt: number) => wt === 3 || wt === 5; // Homeoffice

function steckdoseW(u: Uhr, i: number): number {
  const frei = u.wt === 0 || u.wt === 6;
  const seit = (start: number) => (u.h - start) * 60;
  if (i === 0) {
    if (wurf(u.nr, 10) < 0.45) return 1;
    const m = seit(frei ? 10.3 + 2 * wurf(u.nr, 11) : 17.6 + wurf(u.nr, 11));
    return m < 0 || m > 112 ? 1 : m > 6 && m < 36 ? 1950 : m > 100 ? 420 : 170;
  }

  if (i === 1) {
    if (wurf(u.nr, 12) < 0.2) return 1;
    const m = seit(19.8 + 0.8 * wurf(u.nr, 13));
    return m < 0 || m > 118 ? 1 : (m > 8 && m < 27) || (m > 72 && m < 88) ? 1850 : 55;
  }

  if (i === 2) return (u.tage * 24 * 60) % 52 < 19 ? 82 : 3;
  if (i === 3) return daheim(u.wt) && u.h > 7.9 && u.h < 16.8 ? 115 + 60 * glatt(u.tage * 90, 14) : 6;
  return 14 + (u.h > 18.4 && u.h < 22.7 + 0.6 * wurf(u.nr, 15) ? 105 + 25 * glatt(u.tage * 60, 16) : 0);
}

function sonstigesW(u: Uhr): number {
  const frei = u.wt === 0 || u.wt === 6;
  const um = (start: number, min: number) => u.h >= start && u.h < start + min / 60;
  const frueh = (frei ? 8.4 : 6.5) + 0.4 * wurf(u.nr, 17);
  const kochen = (frei ? 12.2 : 18.1) + 0.5 * wurf(u.nr, 18);
  return (
    135 +
    45 * glatt(u.tage * 70, 19) +
    (um(frueh, 9) ? 1500 : 0) +
    (um(kochen, 28) ? 2100 : 0) +
    (u.h > frueh && u.h < frueh + 1.2 ? 110 : 0) +
    (u.h > 17 && u.h < 22.8 ? 90 + 60 * Math.cos(u.jahr) : 0)
  );
}

function wasserLProMin(u: Uhr): number {
  const frei = u.wt === 0 || u.wt === 6;
  const start = (frei ? 8.2 : 6.3) + 0.5 * wurf(u.nr, 20);
  const um = (s: number, min: number) => u.h >= s && u.h < s + min / 60;
  if (um(start, 7) || um(start + 0.35, 6)) return 9;
  if (wurf(u.nr, 21) > 0.5 && um(21.2, 7)) return 9;
  if (u.h > 6 && u.h < 23) return glatt(u.tage * 96, 22) > 0.82 ? 1.4 : 0;
  return 0;
}

const autoDa = (u: Uhr) => {
  if (u.wt === 0) return !(wurf(u.nr, 23) > 0.5 && u.h > 14 && u.h < 17.2);
  if (u.wt === 6) return !(u.h > 10 && u.h < 12.8);
  return daheim(u.wt) || u.h < 7.3 || u.h > 17.2;
};

export interface Ladung {
  created: string;
  finished: string;
  kwh: number;
  sonne: number;
  sek: number;
}

const AKKU = 10.2,
  AUTO = 58;

// Der Zustand des Hauses. rechne() führt ihn bis zu einem Zeitpunkt fort.
export class Haus {
  t: number;
  // Zählerstände in kWh, Wasser in m³
  z = {
    bezug: 8421,
    einspeisung: 6312,
    pv: [18240, 5130],
    akku: 5210,
    akkuEnt: 2480,
    wp: 4312,
    auto: 3120,
    dosen: [812, 640, 402, 388, 296],
    haus: 0,
    wasser: 412.35,
  };
  w = { netz: 0, pv: [0, 0], akku: 0, wp: 0, auto: 0, dosen: [0, 0, 0, 0, 0], sonstiges: 0 };
  soc = 0.55;
  autoSoc = 0.62;
  autoHier = true;
  laedt = false;
  warm = 47;
  bedarf = 1;
  wpArt: 0 | 1 | 2 = 0;
  wpTh = 0;
  abtauen = 0;
  laufzeit = 0;
  starts = 1840;
  stunden = 6120;
  temp = 8;
  modus = "smart";
  dauer = "off";
  limit = 80;
  phasen = 0;
  aus = new Set<number>();
  wpWerte: Record<string, number> = {};
  ladungen: Ladung[] = [];
  private offen: Ladung | null = null;
  sitzung = 0;
  autoSeit = 0;
  constructor(t: number) {
    this.t = t;
  }

  rechne(bis: number, takt = 300_000): void {
    while (this.t < bis) this.schritt(Math.min(takt, bis - this.t));
  }
  private schritt(ms: number): void {
    const mitte = this.t + ms / 2;
    const u = uhr(mitte);
    const h = ms / STD;
    const w = wetter(mitte);
    const z = this.z;
    const l = this.w;
    l.pv = [pvW(mitte, 0, w), pvW(mitte, 1, w)];
    const pv = l.pv[0] + l.pv[1];
    l.dosen = STECKDOSEN.map((_, i) => (this.aus.has(i) ? 0 : steckdoseW(u, i)));
    l.sonstiges = sonstigesW(u);
    // Wasser und Warmwasser
    const liter = wasserLProMin(u) * (ms / 60_000);
    z.wasser += liter / 1000;
    this.warm = Math.max(18, this.warm - liter * 0.42 * 0.135 - 0.11 * h);
    this.waermepumpe(u, w.temperatur, h, ms);
    const grund = l.dosen.reduce((a, b) => a + b, 0) + l.sonstiges + l.wp;
    this.auto(u, pv - grund, h);
    // Speicher: Überschuss laden, Bedarf decken. Nachts lädt er das Auto nicht auf.
    const last = grund + l.auto;
    const rest = pv - last;
    if (rest > 40 && this.soc < 0.995) {
      l.akku = Math.min(rest, 4600, ((1 - this.soc) * AKKU * 1000) / (0.95 * h));
    } else if (rest < -20 && this.soc > 0.08) {
      l.akku = -Math.min(Math.max(0, grund + (pv > 300 ? l.auto : 0) - pv), 4600, ((this.soc - 0.08) * AKKU * 950) / h);
    } else {
      l.akku = 0;
    }

    this.soc = klemm(this.soc + ((l.akku > 0 ? l.akku * 0.95 : l.akku / 0.95) * h) / 1000 / AKKU, 0, 1);
    l.netz = last + l.akku - pv;
    if (l.netz > 0) {
      z.bezug += (l.netz * h) / 1000;
    } else {
      z.einspeisung += (-l.netz * h) / 1000;
    }

    l.pv.forEach((p, i) => {
      z.pv[i] += (p * h) / 1000;
    });
    l.dosen.forEach((p, i) => {
      z.dosen[i] += (p * h) / 1000;
    });
    z.akku += (Math.abs(l.akku) * h) / 1000;
    if (l.akku < 0) z.akkuEnt += (-l.akku * h) / 1000;
    z.wp += (l.wp * h) / 1000;
    z.auto += (l.auto * h) / 1000;
    z.haus += (last * h) / 1000;
    this.t += ms;
  }
  private waermepumpe(u: Uhr, temp: number, h: number, ms: number): void {
    this.temp = temp;
    const last =
      this.wpWerte.Heatpump_State === 0
        ? -1
        : 0.15 * (15.5 - (temp * 0.5 + 0.5 * (10.2 - 8.6 * Math.cos(u.jahr - 0.3))));
    const ziel = this.wpWerte.DHW_Target_Temp ?? 50;
    if (last > 0.25) {
      this.bedarf = Math.min(12, this.bedarf + last * h);
    } else if (last <= 0) {
      this.bedarf = 0;
    }

    const vorher = this.wpArt;
    if (last === -1) {
      this.wpArt = 0;
    } else if (this.wpArt === 2) {
      if (this.warm >= ziel) this.wpArt = 0;
    } else if (this.warm < ziel - 13 || (this.warm < ziel - 4 && u.h > 12.4 && u.h < 15)) {
      this.wpArt = 2;
    } else if (this.wpArt === 1) {
      if (this.bedarf <= 0) this.wpArt = 0;
    } else if (this.bedarf > 3) {
      this.wpArt = 1;
    }

    if (this.wpArt && !vorher) {
      this.starts++;
      this.laufzeit = 0;
    }
    this.wpTh = this.wpArt === 2 ? 4.1 : this.wpArt === 1 ? klemm(last * 1.3, 2.5, 7.5) : 0;
    if (this.wpArt === 1) {
      this.laufzeit += ms;
      if (temp < 2.5 && this.laufzeit > 110 * 60_000) {
        this.abtauen = 6 * 60_000;
        this.laufzeit = 0;
      }
    }

    const taut = this.abtauen > 0;
    if (taut) {
      this.abtauen -= ms;
      this.wpTh *= 0.2;
    }
    const cop = this.wpArt === 2 ? klemm(2.5 + 0.045 * temp, 1.9, 3.7) : klemm(3.7 + 0.09 * temp, 2.3, 5.6);
    this.w.wp = this.wpArt ? (taut ? 900 : (this.wpTh * 1000) / cop) : 12;
    if (this.wpArt === 2) {
      this.warm += (this.wpTh * h) / 0.2326;
    } else if (this.wpArt === 1) {
      this.bedarf -= this.wpTh * h;
    }

    if (this.wpArt) this.stunden += h;
  }
  private auto(u: Uhr, ueberschuss: number, h: number): void {
    const hier = autoDa(u);
    if (hier && !this.autoHier) {
      this.autoSoc = Math.max(0.12, this.autoSoc - (u.wt === 0 || u.wt === 6 ? 0.08 : 0.14));
      this.sitzung = 0;
      this.autoSeit = 0;
    }

    this.autoHier = hier;
    const voll = this.autoSoc * 100 >= this.limit;
    const max = this.phasen === 1 ? 3680 : 11_000;
    let p = 0;
    if (hier && !voll && this.modus !== "off") {
      if (this.modus === "now") {
        p = max;
      } else if (this.autoSoc < 0.55 && u.h >= 1 && u.h < 5) {
        p = max;
      } else if (ueberschuss > (this.laedt ? 1100 : 1700)) {
        p = Math.min(max, Math.max(1400, ueberschuss));
      }

      if (this.dauer !== "off") p = Math.max(p, 1400);
    }

    this.w.auto = p;
    const kwh = (p * h) / 1000;
    this.autoSoc = Math.min(1, this.autoSoc + (kwh * 0.92) / AUTO);
    if (p > 0) {
      const jetzt = mitVersatz(this.t);
      this.sitzung += kwh;
      this.autoSeit += h * 3600;
      if (!this.offen || Date.parse(jetzt) - Date.parse(this.offen.finished) > 3 * STD) {
        this.offen = { created: jetzt, finished: jetzt, kwh: 0, sonne: 0, sek: 0 };
        this.ladungen.push(this.offen);
        if (this.ladungen.length > 600) this.ladungen.shift();
      }

      this.offen.finished = mitVersatz(this.t + h * STD);
      this.offen.kwh += kwh;
      this.offen.sonne += kwh * klemm(ueberschuss / p, 0, 1);
      this.offen.sek += h * 3600;
    }

    this.laedt = p > 0;
  }

  // --- Antworten der Geräte, in der Form echter Geräte ---
  zaehler() {
    const r = Math.round;
    return {
      "em:0": { id: 0, total_act_power: r(this.w.netz * 10) / 10 },
      "emdata:0": { id: 0, total_act: r(this.z.bezug * 1000), total_act_ret: r(this.z.einspeisung * 1000) },
    };
  }
  wechselrichter() {
    return Object.fromEntries(
      DACH.map((d, i) => [
        d.feld,
        {
          Power: { v: Math.round(this.w.pv[i]), u: "W" },
          YieldTotal: { v: Math.round(this.z.pv[i] * 1000) / 1000, u: "kWh" },
        },
      ]),
    );
  }
  speicher() {
    const r = (x: number) => Math.round(x * 1000) / 1000;
    return {
      power: Math.round(this.w.akku),
      soc: Math.round(this.soc * 100),
      voltage: Math.round((49.2 + 4.4 * this.soc) * 10) / 10,
      temperature: Math.round((21 + Math.abs(this.w.akku) / 700) * 10) / 10,
      energy_total: r(this.z.akku),
      energy_discharged: r(this.z.akkuEnt),
    };
  }
  steckdosen() {
    return Object.fromEntries(
      STECKDOSEN.map((_, i) => [
        `switch:${i}`,
        {
          id: i,
          output: !this.aus.has(i),
          apower: Math.round(this.w.dosen[i] * 10) / 10,
          aenergy: { total: Math.round(this.z.dosen[i] * 1000) },
        },
      ]),
    );
  }
  wpZaehler() {
    return {
      "switch:0": {
        id: 0,
        output: true,
        apower: Math.round(this.w.wp),
        aenergy: { total: Math.round(this.z.wp * 1000) },
      },
    };
  }
  wasser() {
    return { main: { value: this.z.wasser.toFixed(4), error: "no error" } };
  }
  tank() {
    return { oben: Math.round((this.warm + 1.4) * 10) / 10, unten: Math.round((this.warm - 4.5) * 10) / 10 };
  }
  wp(): Record<string, number> {
    const an = this.wpArt > 0;
    const th = this.wpTh * 1000;
    const fluss = an ? (this.wpArt === 2 ? 15.2 : 17.4) : 0;
    const vor =
      this.wpArt === 2
        ? Math.min(55, this.warm + 6)
        : this.wpArt === 1
          ? klemm(35.5 - 0.42 * this.temp, 26, 42)
          : 24 + 0.1 * this.warm;

    const r = (x: number) => Math.round(x * 10) / 10;
    return {
      Heatpump_State: 1,
      Pump_Flow: fluss,
      Force_DHW_State: 0,
      Operating_Mode_State: 4,
      ThreeWay_Valve_State: this.wpArt === 2 ? 1 : 0,
      Main_Outlet_Temp: r(vor),
      Main_Inlet_Temp: r(an ? vor - th / (fluss * 69.7) : vor - 0.4),
      Main_Target_Temp: Math.round(klemm(35.5 - 0.42 * this.temp, 26, 42)),
      Compressor_Freq: an ? Math.round(18 + this.wpTh * 9) : 0,
      DHW_Target_Temp: 50,
      DHW_Temp: Math.round(this.warm),
      Operations_Hours: Math.round(this.stunden),
      Operations_Counter: this.starts,
      Outside_Temp: Math.round(this.temp),
      Z1_Heat_Curve_Target_High_Temp: 41,
      Z1_Heat_Curve_Target_Low_Temp: 27,
      Z1_Heat_Curve_Outside_High_Temp: 16,
      Z1_Heat_Curve_Outside_Low_Temp: -12,
      Heating_Mode: 0,
      Z1_Sensor_Settings: 0,
      Holiday_Mode_State: 0,
      Zones_State: 0,
      Z1_Heat_Request_Temp: 0,
      DHW_Heat_Delta: -8,
      DHW_Heater_State: 0,
      Room_Heater_State: 0,
      Heating_Off_Outdoor_Temp: 17,
      Heater_On_Outdoor_Temp: -10,
      Heat_Delta: 5,
      Quiet_Mode_Level: 0,
      Powerful_Mode_Time: 0,
      Main_Schedule_State: 0,
      Heat_Power_Production: this.wpArt === 1 ? Math.round(th / 200) * 200 : 0,
      DHW_Power_Production: this.wpArt === 2 ? Math.round(th / 200) * 200 : 0,
      Defrosting_State: this.abtauen > 0 && this.wpArt ? 1 : 0,
      Discharge_Temp: an ? Math.round(48 + this.wpTh * 5) : 22,
      High_Pressure: an ? 21.4 : 9.8,
      Water_Pressure: 1.7,
      ...this.wpWerte,
    };
  }
  evcc() {
    return {
      siteTitle: ORT.label,
      loadpoints: [
        {
          title: "Carport",
          mode: this.modus,
          alwaysCharge: this.dauer,
          connected: this.autoHier,
          charging: this.laedt,
          chargePower: Math.round(this.w.auto),
          chargedEnergy: Math.round(this.sitzung * 1000),
          sessionEnergy: Math.round(this.sitzung * 1000),
          vehicleSoc: Math.round(this.autoSoc * 100),
          vehicleRange: Math.round(this.autoSoc * 390),
          vehicleTitle: "Familienauto",
          limitSoc: this.limit,
          effectiveLimitSoc: this.limit,
          phasesActive: this.laedt ? (this.w.auto > 4100 ? 3 : 1) : 0,
          phasesConfigured: this.phasen,
          phasesEnabled: this.phasen || 3,
          chargerPhases1p3p: true,
          minCurrent: 6,
          maxCurrent: 16,
          chargeDuration: Math.round(this.autoSeit) * 1e9,
          chargeRemainingDuration: this.laedt
            ? Math.round((Math.max(0, this.limit / 100 - this.autoSoc) * AUTO * 3600_000) / Math.max(1, this.w.auto)) *
              1e9
            : 0,
        },
      ],
    };
  }
  evccLadungen() {
    return this.ladungen
      .filter((l) => l.kwh > 0.3)
      .map((l) => ({
        created: l.created,
        finished: l.finished,
        loadpoint: "Carport",
        vehicle: "Familienauto",
        chargedEnergy: l.kwh,
        chargeDuration: Math.round(l.sek) * 1e9,
        solarPercentage: Math.round((100 * l.sonne) / l.kwh),
      }));
  }
  // Dieselben Befehle wie bei echten Geräten. Sie wirken nur auf das Beispielhaus.
  evccBefehl(was: string, wert: string): void {
    if (was === "mode") {
      if (wert === "minpv") {
        this.modus = "smart";
        this.dauer = "on";
      } else {
        this.modus = wert === "pv" ? "smart" : wert;
      }
    } else if (was === "alwayscharge") {
      this.dauer = wert;
    } else if (was === "limitsoc") {
      this.limit = klemm(Number(wert) || 80, 20, 100);
    } else if (was === "phases") {
      this.phasen = Number(wert) || 0;
    }
  }
  wpBefehl(set: string, wert: string): void {
    const name: Record<string, string> = {
      SetHeatpump: "Heatpump_State",
      SetQuietMode: "Quiet_Mode_Level",
      SetOperationMode: "Operating_Mode_State",
      SetDHWTemp: "DHW_Target_Temp",
      SetZ1HeatRequestTemperature: "Z1_Heat_Request_Temp",
      SetHolidayMode: "Holiday_Mode_State",
      SetForceDHW: "Force_DHW_State",
      SetDHWHeatDelta: "DHW_Heat_Delta",
      SetFloorHeatDelta: "Heat_Delta",
      SetHeatingOffOutdoorTemp: "Heating_Off_Outdoor_Temp",
      SetHeaterOnOutdoorTemp: "Heater_On_Outdoor_Temp",
      SetDHWHeaterState: "DHW_Heater_State",
      SetRoomHeaterState: "Room_Heater_State",
    };

    const n = Number(wert);
    if (!name[set] || !Number.isFinite(n)) return;
    this.wpWerte[name[set]] = set === "SetOperationMode" ? ([0, 1, 2, 3, 4, 5, 6][n] ?? 4) : n;
    if (set === "SetForceDHW" && n === 1) this.wpArt = 2;
  }
}

// --- Vorhersagen, in der Form der echten Dienste ---
export function boersentag(tag: string): number[] {
  const a = new Date(`${tag}T00:00:00`).getTime();
  return Array.from({ length: 96 }, (_, i) => Math.round(boersenpreis(a + (i + 0.5) * 900_000) * 1000) / 1000);
}

// Um diesen Faktor liegt die Ertragsprognose im Beispielhaus neben dem Ertrag.
export function vorhersagefehler(t: number): number {
  return 0.9 + 0.2 * wurf(uhr(t).nr, 30);
}

// Antworten, die sonst Dienste im Internet geben, etwa der Wetterdienst.
export function dienst(url: string, jetzt = Date.now()): unknown {
  const u = new URL(url);
  const p = u.searchParams;
  if (u.hostname === "api.brightsky.dev") {
    const a = new Date(`${p.get("date")}T00:00:00Z`).getTime();
    const b = new Date(`${p.get("last_date")}T00:00:00Z`).getTime();
    const l = [];
    for (let t = a; t <= b; t += STD) {
      const m = t - STD / 2;
      const w = wetter(m);
      const s = strahlung(m, 0, 0, w);
      const hell = s > 0;
      const sonne = hell ? Math.round(60 * klemm(1.1 - w.bewoelkung * 1.2, 0, 1)) : 0;
      const icon =
        w.regen > 0.05
          ? w.temperatur < 0.5
            ? "snow"
            : "rain"
          : w.bewoelkung > 0.8
            ? "cloudy"
            : `${w.bewoelkung > 0.3 ? "partly-cloudy" : "clear"}-${hell ? "day" : "night"}`;

      l.push({
        timestamp: new Date(t).toISOString().replace(".000Z", "+00:00"),
        temperature: Math.round(w.temperatur * 10) / 10,
        cloud_cover: Math.round(w.bewoelkung * 100),
        relative_humidity: Math.round(w.feuchte),
        solar: Math.round(s) / 1000,
        precipitation: Math.round(w.regen * 10) / 10,
        precipitation_probability: Math.round(klemm(w.regen * 90 + (w.bewoelkung > 0.8 ? 15 : 0), 0, 95)),
        sunshine: sonne,
        condition: w.regen > 0.05 ? (w.temperatur < 0.5 ? "snow" : "rain") : "dry",
        icon,
        wind_speed: Math.round(w.wind * 36) / 10,
      });
    }

    return { weather: l, sources: [{ station_name: "erfundenes Wetter" }] };
  }

  if (u.hostname === "api.forecast.solar") {
    const [neigung, azimut, kwp] = u.pathname.split("/").slice(-3).map(Number);
    const watts: Record<string, number> = {};
    const tage: Record<string, number> = {};
    const d = new Date(jetzt);
    d.setHours(0, 0, 0, 0);
    for (let t = d.getTime(), e = new Date(d).setDate(d.getDate() + 3); t < e; t += 900_000) {
      const s = strahlung(t, azimut, neigung) * kwp * 0.79 * vorhersagefehler(t);
      const tag = datum(new Date(t));
      watts[new Date(t).toISOString().replace(".000Z", "+00:00")] = Math.round(s);
      tage[tag] = (tage[tag] ?? 0) + s / 4;
    }

    return { result: { watts, watt_hours_day: tage } };
  }

  if (u.hostname === "api.energy-charts.info") {
    const tag = p.get("start") ?? "";
    return tag > datum(new Date(jetzt)) && new Date(jetzt).getHours() < 13
      ? { price: [] }
      : { price: boersentag(tag).map((x) => x * 10) };
  }

  return null;
}
