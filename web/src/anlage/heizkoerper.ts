// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Normwärmeleistung eines Heizkörpers aus seinen Maßen, bei 75/65/20 °C. Ein Richtwert für alle, die kein Datenblatt
// haben. Diese Datei importiert nichts, test/heizkoerper.test.ts prüft sie.

// Plattenheizkörper: Watt je Meter Länge nach Bauhöhe in cm. Übliche Werte aus einem Herstellerdatenblatt nach EN 442,
// andere Marken weichen um wenige Prozent ab. Beim Typ 20 sind die Höhen außerhalb von 50 bis 70 cm hochgerechnet.
const JE_METER: Record<string, Array<[number, number]>> = {
  "10": [
    [30, 330],
    [40, 424],
    [50, 514],
    [60, 604],
    [70, 694],
    [90, 875],
  ],
  "11": [
    [30, 549],
    [40, 708],
    [50, 858],
    [60, 1002],
    [70, 1139],
    [90, 1394],
  ],
  "20": [
    [50, 838],
    [60, 978],
    [70, 1117],
  ],
  "21": [
    [30, 745],
    [40, 937],
    [50, 1117],
    [60, 1288],
    [70, 1450],
    [90, 1754],
  ],
  "22": [
    [20, 649],
    [30, 966],
    [40, 1216],
    [50, 1452],
    [60, 1679],
    [70, 1897],
    [90, 2313],
  ],
  "33": [
    [20, 934],
    [30, 1379],
    [40, 1738],
    [50, 2079],
    [60, 2406],
    [70, 2723],
    [90, 3328],
  ],
};

const zahl = (v: unknown): number | null => (typeof v === "number" && v > 0 ? v : null);

// Zwischen zwei Bauhöhen gerade, außerhalb als Potenz der Höhe weitergeführt.
function jeMeter(stuetzstellen: Array<[number, number]>, hoehe: number): number {
  const i = stuetzstellen.findIndex(([x]) => x >= hoehe);
  if (i > 0) {
    const [[x0, y0], [x1, y1]] = [stuetzstellen[i - 1], stuetzstellen[i]];
    return y0 + ((hoehe - x0) / (x1 - x0)) * (y1 - y0);
  }
  const [[x0, y0], [x1, y1]] =
    i === 0 ? [stuetzstellen[0], stuetzstellen[1]] : [stuetzstellen.at(-2)!, stuetzstellen.at(-1)!];
  const exponent = Math.log(y1 / y0) / Math.log(x1 / x0);
  const [x, y] = i === 0 ? [x0, y0] : [x1, y1];
  return y * (hoehe / x) ** exponent;
}

// Gliederheizkörper: Watt je Glied nach Bauhöhe und Bautiefe in cm, an Tabellenwerte für Stahlradiatoren nach DIN 4703
// angepasst (Abweichung bis 10 %).
const jeGlied = (h: number, t: number): number => 115 * (h / 100) ** 0.89 * (t / 16) ** 0.8;
const BAD = 0.087; // W je cm² Ansichtsfläche, Badheizkörper aus Rohren

// Normleistung (W) eines Heizkörpers aus Bauart und Maßen. `fehlt` sagt, welche Angabe noch gebraucht wird.
export function normLeistung(
  werte: Record<string, unknown>,
): { watt: number; fehlt?: undefined } | { watt?: undefined; fehlt: string } | null {
  const hoehe = zahl(werte.hoehe);
  const breite = zahl(werte.breite);
  const tiefe = zahl(werte.tiefe);
  const glieder = zahl(werte.glieder);
  const rund = (x: number) => ({ watt: Math.round(x / 10) * 10 });
  const fehlt = (l: Array<[unknown, string]>) => {
    const o = l.filter(([v]) => !v).map(([, n]) => n);
    return o.length ? { fehlt: o.join(" und ") } : null;
  };

  if (werte.bauart === "platten") {
    const l = JE_METER[String(werte.typ)];
    const f = fehlt([
      [l, "Typ"],
      [hoehe, "Höhe"],
      [breite, "Länge"],
    ]);

    return f ?? (hoehe! < 15 || hoehe! > 120 ? null : rund((jeMeter(l, hoehe!) * breite!) / 100));
  }

  if (werte.bauart === "glieder") {
    const f = fehlt([
      [glieder, "Zahl der Glieder"],
      [hoehe, "Höhe"],
      [tiefe, "Tiefe"],
    ]);

    return f ?? (hoehe! < 20 || hoehe! > 300 || tiefe! > 40 ? null : rund(jeGlied(hoehe!, tiefe!) * glieder!));
  }

  if (werte.bauart === "bad") {
    return (
      fehlt([
        [hoehe, "Höhe"],
        [breite, "Länge"],
      ]) ?? rund(BAD * hoehe! * breite!)
    );
  }

  return null;
}
