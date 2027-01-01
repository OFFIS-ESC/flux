// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Datenmodell des Ladeplaners: Beispiel, Umstellung älterer Stände und kleine
// Rechenhilfen. Die Optimierung selbst läuft im Server (HiGHS).

export const FARBEN = ["#0057b8", "#d98e00", "#00875a", "#6a3fb5", "#555555", "#c2185b", "#00838f", "#8d6e00"];

const ALEGO = () => [
  { id: "a3", type: "cb", provider: "al", name: "Cashback", rate: 0.2, from: "", to: "2026-12-31" },
  {
    id: "a4",
    type: "first",
    provider: "al",
    name: "Startbonus",
    from: "",
    to: "",
    rewardTo: "",
    tiers: [
      [5, 10],
      [10, 15],
      [15, 20],
      [20, 25],
      [25, 30],
    ].map(([min, reward]) => ({ min, reward })),
  },
];

// Mitgelieferte Beispiel mit erfundenen Werten.
export const EMBED: any = {
  v: 4,
  t: 0,
  cur: "sc1",
  list: [
    {
      id: "sc1",
      name: "Beispiel",
      st: {
        v: 4,
        cons: 18,
        maxKwh: 50,
        lambda: 0,
        refPrice: "",
        stopCost: 0,
        providers: [
          { id: "a", name: "Anbieter A", price: 0.59, specials: [] },
          { id: "b", name: "Anbieter B", price: 0.49, specials: [] },
        ],
        credits: [
          { id: "c1", provider: "a", name: "Gutschein", kind: "voucher", value: 10, count: 1, from: "", to: "" },
        ],
        actions: [],
        demands: [
          { id: "d1", date: "", mode: "kwh", kwh: 40, km: 200, stops: "", off: [] },
          { id: "d2", date: "", mode: "km", kwh: 90, km: 500, stops: 2, off: [] },
        ],
        subs: [
          { id: "s1", provider: "a", name: "Abo", fee: 9.99, price: 0.39, months: 1, from: "", to: "", activeTo: "" },
        ],
      },
    },
  ],
};

// Beispielszenario für den ersten Start.
export const DEFAULT = (): any => {
  const z = JSON.parse(JSON.stringify(EMBED.list[0])).st;
  return z;
};

// Leeres Szenario: ein eigenständiges Szenario enthält ALLE Angaben (Anbieter,
// Tarife, Aktionen, Guthaben, Bedarfe), damit sich zwischen Szenarien – etwa für
// einzelne Reisen – geänderte Tarife/Aktionen festhalten lassen. „+ Neu" startet
// daher leer; nur „+ Kopie" übernimmt die Einstellungen des aktiven Szenarios.
export const LEER = (): any => ({
  v: 4,
  cons: 20,
  maxKwh: 50,
  lambda: 0,
  refPrice: "",
  stopCost: 0,
  providers: [],
  credits: [],
  actions: [],
  demands: [],
  subs: [],
});

// Älteres Szenario auf den aktuellen Aufbau bringen.
export function migrate(stand: any): any {
  if (!stand || !stand.demands) stand = DEFAULT();
  if ((stand.v || 0) < 2) stand.lambda = 0;
  if ((stand.v || 0) < 3) {
    if (!stand.providers.some((p: any) => /alego/i.test(p.name))) {
      stand.providers.push({ id: "al", name: "Alego", price: 0.59, specials: [] });
      stand.actions.push(...ALEGO());
    }
  }

  if ((stand.v || 0) < 4) {
    stand.subs = stand.subs || [];
    const allego = stand.providers.find((p: any) => /al+ego/i.test(p.name));
    if (allego && !stand.subs.length) {
      stand.subs.push({
        id: "s1",
        provider: allego.id,
        name: "Plus",
        fee: 9.99,
        price: 0.39,
        months: 1,
        from: "",
        to: "",
        activeTo: "",
      });
    }
  }

  stand.subs = stand.subs || [];
  stand.v = 4;
  sortDem(stand);
  return stand;
}

// Wie migrate, für alle gespeicherten Szenarien.
export function migrateBook(eingabe: any): any {
  if (eingabe && Array.isArray(eingabe.list) && eingabe.list.length) {
    eingabe.list.forEach((z: any) => (z.st = migrate(z.st)));
    if (!eingabe.list.some((z: any) => z.id === eingabe.cur)) eingabe.cur = eingabe.list[0].id;
    eingabe.t = eingabe.t || 0;
    return eingabe;
  }

  const stand = migrate(eingabe && eingabe.demands ? eingabe : null);
  return { v: 4, t: stand.t || 0, cur: "sc1", list: [{ id: "sc1", name: "Aktueller Plan", st: stand }] };
}

// Ladungen nach Datum ordnen, ohne Datum ans Ende.
export const sortDem = (s: any) =>
  s.demands.sort((a: any, b: any) =>
    (a.date || "9999") < (b.date || "9999") ? -1 : (a.date || "9999") > (b.date || "9999") ? 1 : 0,
  );

const zeitpunkt = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};

const inWin = (date: string, from: string, to: string) =>
  (!from || zeitpunkt(date) >= zeitpunkt(from)) && (!to || zeitpunkt(date) <= zeitpunkt(to));
// Bedarf in kWh, bei Angabe in Kilometern über den Verbrauch.
export const demandKwh = (d: any, st: any) => (d.mode === "km" ? (d.km * st.cons) / 100 : +d.kwh);

// Preis eines Anbieters an einem Tag, Aktionen gehen vor.
export function priceOn(p: any, date: string) {
  for (const s of p.specials || []) if (s.price !== "" && s.price != null && inWin(date, s.from, s.to)) return +s.price;
  return +p.price;
}

// Kennung mit Vorsatz.
export const uid = (p: string) => p + Math.random().toString(36).slice(2, 8);
const lok = (v: number, o: Intl.NumberFormatOptions) => (v || 0).toLocaleString("de-DE", o);
// Betrag in Euro.
export const eur = (v: number) => lok(Math.abs(v) < 0.005 ? 0 : v, { style: "currency", currency: "EUR" });
// Energie in kWh. Der Name täuscht, eine Leistung ist es nicht.
export const kw = (v: number) => `${lok(v, { maximumFractionDigits: 1 })} kWh`;
// Preis in Cent, übergeben in Euro.
export const cent = (v: number) => `${lok(v * 100, { maximumFractionDigits: 1 })} ct`;

// Datum in deutscher Schreibweise.
export const dlang = (s: string) =>
  s
    ? s
        .split("-")
        .reverse()
        .map((x) => String(Number(x)))
        .join(".")
    : "";

// Datum mit Wochentag.
export const dtag = (s: string) =>
  s
    ? new Date(`${s}T12:00:00`).toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "long" })
    : "ohne Datum";
