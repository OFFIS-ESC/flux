// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Was gibt es in diesem Haus? Menü und Seiten zeigen nur, was dazu passt. Es zählen eingeschaltete Quellen und
// abgeschaltete, deren Gerät laut bestätigter Anlage in Betrieb ist: Ein Speicher, der im Winter ruht, behält seine
// Seiten. Beim Smart Meter Gateway genügt die Quelle oder der Eintrag in der Anlage.

import { wwArt } from "../quellen/quellenModell.js";
import type { FullState } from "../types.js";

export interface Ausstattung {
  leer: boolean;
  netz: boolean;
  pv: boolean;
  speicher: boolean;
  verbraucher: boolean;
  abnehmer: boolean;
  simuliert: boolean;
  dynamisch: boolean;
  wp: boolean;
  wpWerte: boolean;
  heishamon: boolean;
  wpBild: boolean;
  kesselbild: boolean;
  ohneZentrale: boolean;
  brennstoff: boolean;
  waerme: boolean;
  warmwasser: boolean;
  tank: boolean;
  wasser: boolean;
  wallbox: boolean;
  fahrzeug: boolean;
  sprit: boolean;
  kameras: boolean;
  zutritt: boolean;
  smgw: boolean;
  luft: boolean;
  sauger: boolean;
  steuerbar: boolean;
  anlage: boolean;
  raeume: boolean;
}

// Was gibt es in diesem Haus? Aus Quellen, Senken und dem bestätigten Modell.
export function ausstattung(
  zustand: Pick<FullState, "sources" | "sinks" | "anlage"> & { anlageArten?: string[] } & {
    settings?: { tarifMode?: string };
  },
): Ausstattung {
  const quellen = (zustand.sources ?? []).filter((q) => q.enabled || q.inAnlage);
  const rolle = (...r: string[]) => quellen.some((q) => r.includes(q.role));
  const typ = (t: string) => quellen.some((q) => q.deviceType === t);
  const arten = quellen
    .filter((q) => q.role !== "brennstoff")
    .map((q) => wwArt({ id: q.key, label: q.label, deviceType: q.deviceType, wwArt: q.wwArt }))
    .filter((a) => a !== "nein");
  const wp = typ("heatpump") || arten.includes("wp");
  const brennstoff = rolle("brennstoff");
  // abgeschaltet gibt es nichts zu zeigen, auch wenn das Gateway zur Anlage gehört
  const gateways = (zustand.sources ?? []).filter((q) => q.role === "smgw");
  const hatArt = (...x: string[]) => (zustand.anlageArten ?? []).some((y) => x.includes(y));
  const pv = rolle("pv");
  const speicher = rolle("acBattery", "dcBattery", "batteryIn", "batteryOut");
  const wallbox = rolle("evcc");
  const fahrzeug = wallbox || rolle("pleosVehicle") || typ("car");
  return {
    leer: !quellen.length,
    netz: rolle("grid", "gridEmu"),
    pv,
    speicher,
    verbraucher: rolle("consumer", "evcc", "mitsubishiAc"),
    abnehmer: rolle("grid42c", "grid42cEmu"),
    simuliert: rolle("gridEmu", "grid42cEmu"),
    dynamisch: zustand.settings?.tarifMode === "dyn",
    wp,
    wpWerte: typ("heatpump"),
    heishamon: quellen.some((q) => q.heishamon),
    wpBild: quellen.some((q) => q.mitWpBild || q.heishamon),
    kesselbild: quellen.some((q) => q.mitKesselbild),
    ohneZentrale:
      zustand.anlage === true &&
      hatArt("direktheizung", "klima", "ofen") &&
      !hatArt("waermepumpe", "kessel", "fernwaerme", "bhkw"),
    brennstoff,
    waerme: brennstoff || arten.length > 0 || wp,
    warmwasser: arten.length > 0 || rolle("waterTank") || quellen.some((q) => q.mitWarmwasser),
    tank: rolle("waterTank"),
    wasser: rolle("water"),
    wallbox,
    fahrzeug,
    sprit: rolle("fuel"),
    kameras: rolle("securitySpy"),
    zutritt: rolle("accessReader"),
    smgw: gateways.length ? gateways.some((q) => q.enabled) : hatArt("smgw"),
    luft: rolle("airSensor"),
    sauger: rolle("sauger"),
    anlage: zustand.anlage === true,
    raeume: hatArt("raum"),
    // Geräte, für die § 14a gelten kann
    steuerbar: wp || fahrzeug || speicher || typ("climate") || rolle("mitsubishiAc"),
  };
}

// Wann erscheint eine Seite von selbst? Fehlt sie hier, steht sie immer im Menü. Der Text ergänzt „erscheint …“.
export const SEITEN: Record<string, { da: (a: Ausstattung) => boolean; wann: string }> = {
  anomalie: { da: (a) => !a.leer, wann: "sobald eine Quelle eingerichtet ist" },
  rueckblick: { da: (a) => a.netz, wann: "mit einem Stromzähler" },
  verbraucher: { da: (a) => a.verbraucher, wann: "mit dem ersten Verbraucher" },
  stromverbrauch: { da: (a) => a.netz, wann: "mit einem Stromzähler" },
  energiekosten: { da: (a) => a.netz, wann: "mit einem Stromzähler" },
  stromerzeugung: { da: (a) => a.pv, wann: "mit einer PV-Anlage" },
  boersenstrompreis: {
    da: (a) => a.netz && (a.dynamisch || a.pv),
    wann: "mit einem Börsenpreis-Tarif oder einer PV-Anlage",
  },
  marstek: { da: (a) => a.speicher, wann: "mit einem Speicher" },
  energysharing: { da: (a) => a.abnehmer, wann: "mit einer Quelle „Abnehmer nach § 42c“" },
  smgw: { da: (a) => a.smgw, wann: "mit einem Smart Meter Gateway" },
  // Das Innere eines Geräts. Das einfache Bild aller Erzeuger ersetzt das Wärmeschema, sobald die Anlage bestätigt ist.
  "wp-energiefluss": {
    da: (a) => a.wpBild || a.kesselbild || a.ohneZentrale || (a.waerme && !a.anlage),
    wann: "mit einer Wärmepumpe, die Vorlauf, Rücklauf, Verdichter oder Heizleistung meldet, oder einem Kessel, Fernwärmeanschluss oder BHKW mit Vorlauf, Rücklauf oder Modulation, und in Häusern, die nur mit Klimaanlage, Ofen oder Strom heizen",
  },
  // Eine Warmwasser-Wärmepumpe an einer Messsteckdose liefert dafür zu wenig.
  "wp-monitoring": { da: (a) => a.wpWerte, wann: "mit einer Wärmepumpe" },
  "wp-messwertverlauf": { da: (a) => a.wpWerte, wann: "mit einer Wärmepumpe" },
  "wp-steuerung": { da: (a) => a.heishamon, wann: "mit einer Wärmepumpe an HeishaMon" },
  "wp-fahrplan": { da: (a) => a.heishamon, wann: "mit einer Wärmepumpe an HeishaMon" },
  waermeschema: { da: (a) => a.anlage && a.waerme, wann: "sobald deine Anlage bestätigt ist" },
  stromschema: { da: (a) => a.anlage && a.netz, wann: "sobald deine Anlage bestätigt ist" },
  waermebilanz: { da: (a) => a.waerme, wann: "mit einer Heizung" },
  heizlast: { da: (a) => a.raeume, wann: "sobald unter „Gebäude & Anlagen“ Räume eingetragen sind" },
  brennstofftarif: { da: (a) => a.brennstoff, wann: "mit einem Brennstoffzähler" },
  elektroauto: { da: (a) => a.wallbox || a.fahrzeug, wann: "mit einer Wallbox oder einem Elektroauto" },
  spritpreise: { da: (a) => a.sprit, wann: "mit einer Quelle „Spritpreise“" },
  ladeorte: { da: (a) => a.fahrzeug, wann: "mit einer Wallbox oder einem Elektroauto" },
  ladeplaner: { da: (a) => a.fahrzeug, wann: "mit einer Wallbox oder einem Elektroauto" },
  warmwasser: { da: (a) => a.warmwasser, wann: "mit einem Warmwasserspeicher oder Warmwassererzeuger" },
  wasserverbrauch: { da: (a) => a.wasser, wann: "mit einem Wasserzähler" },
  wassertarif: { da: (a) => a.wasser, wann: "mit einem Wasserzähler" },
  saugroboter: { da: (a) => a.sauger, wann: "mit einer Quelle „Saugroboter“" },
  kameras: { da: (a) => a.kameras, wann: "mit SecuritySpy" },
  zugangskontrolle: { da: (a) => a.zutritt, wann: "mit einem Kartenleser" },
  urlaub: { da: (a) => !a.leer, wann: "sobald eine Quelle eingerichtet ist" },
  eebus: { da: (a) => a.steuerbar || a.pv, wann: "mit PV-Anlage, Speicher, Wallbox oder Wärmepumpe" },
  lastprofile: { da: (a) => a.simuliert, wann: "mit einem simulierten Netzanschluss" },
};
