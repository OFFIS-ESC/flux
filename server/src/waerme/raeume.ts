// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Beheizte Räume aus den Thermostaten der Zentralen (Quellen mit der Rolle "ccuHub"). Ob sie von Homematic oder aus
// Home Assistant kommen, spielt hier keine Rolle mehr.
import { istSystem, SYSTEMNAME } from "../gemeinsam/systeme/ausdruck.js";
import { getAllHubSubDevices, type HubSubDevice } from "../geraete/ccu.js";
import { getAllAirStates } from "../geraete/airsensor.js";
import { bestaetigt } from "../anlage/stand.js";
import { aktiv as aktiveTeile, type ExternerRaum } from "../gemeinsam/anlage/modell.js";
import * as db from "../db.js";
import { getAllHueSubDevices } from "../geraete/hue.js";
import { getAllAcStates } from "../geraete/mitsubishiac.js";
import { getSources } from "../poller.js";

export interface HeizRaum {
  id: string;
  name: string;
  ist: number | null;
  soll: number | null;
  ventil: number | null;
  geraete?: string[];
}

const mittel = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
const rund = (n: number | null, k = 0) => (n == null ? null : Math.round(n * 10 ** k) / 10 ** k);

// Ein Thermostat oder Fühler einer Zentrale. Mehrere Datenpunkte gehören zu einem Gerät. Gemerkt wird die Kennung eines
// Datenpunkts, denn sie bleibt gleich, wenn jemand Gerät oder Raum umbenennt.
export interface RaumGeraet {
  id: string;
  punkte: string[];
  name: string;
  raum: string;
  ist: number[];
  soll: number[];
  ventil: number[];
  regelt: boolean;
  nebenbei?: boolean;
  aussen?: boolean;
}

// `nebenbei`: misst die Raumtemperatur nur mit, etwa ein Bewegungsmelder oder das Innengerät einer Klimaanlage.
const kennung = (d: HubSubDevice & { sourceId: string }) => `${d.sourceId}|${d.geraetId ?? `${d.channelId}|${d.name}`}`;

// Thermostate und Fühler aller Zentralen, zu Geräten zusammengefasst.
export function raumGeraete(): RaumGeraet[] {
  const aktiv = new Set(
    getSources()
      .filter((s) => s.role === "ccuHub" && s.enabled !== false)
      .map((s) => s.id),
  );

  // Datenpunkte zu Geräten zusammenfassen. Nur was einen Sollwert hat, ist ein Thermostat.
  const geraete = new Map<string, RaumGeraet>();
  for (const geraet of getAllHubSubDevices()) {
    if (!aktiv.has(geraet.sourceId) || !["temperature", "climate", "valve"].includes(geraet.kind)) continue;
    const kennungDesGeraets = kennung(geraet);
    const schluessel = `${geraet.sourceId}|${geraet.id}`;
    const raumgeraet = geraete.get(kennungDesGeraets) ?? {
      id: schluessel,
      punkte: [],
      name: geraet.name,
      raum: geraet.room?.trim() || geraet.name,
      ist: [],
      soll: [],
      ventil: [],
      regelt: false,
    };

    geraete.set(kennungDesGeraets, raumgeraet);
    raumgeraet.punkte.push(schluessel);
    if (schluessel < raumgeraet.id) raumgeraet.id = schluessel;
    if (geraet.kind === "climate") raumgeraet.regelt = true;
    if (typeof geraet.wert !== "number" || !Number.isFinite(geraet.wert)) continue;
    if (geraet.kind === "temperature") {
      if (geraet.wert > 0 && geraet.wert < 45) raumgeraet.ist.push(geraet.wert);
    } else if (geraet.kind === "climate") {
      raumgeraet.soll.push(geraet.wert);
    } else {
      raumgeraet.ventil.push(ventilProzent(geraet));
    }
  }

  // Außen sind Fühler, die bei ihrer Zentrale so eingetragen sind.
  const orte = new Map(
    getSources()
      .filter((s) => s.role === "ccuHub")
      .map((s) => [s.id, s.sensorOrt ?? {}]),
  );

  for (const g of geraete.values()) {
    if (
      g.punkte.some((p) => {
        const i = p.indexOf("|");
        return orte.get(p.slice(0, i))?.[p.slice(i + 1)] === "aussen";
      })
    ) {
      g.aussen = true;
    }
  }

  return [...geraete.values(), ...weitereFuehler()];
}

// Andere Geräte, die eine Raumtemperatur melden. Sie zählen nur, wo der Nutzer sie einem Raum zuordnet.
function weitereFuehler(): RaumGeraet[] {
  const aktive = new Map(
    getSources()
      .filter((s) => s.enabled !== false)
      .map((s) => [s.id, s]),
  );

  const gut = (x: unknown): number[] => (typeof x === "number" && x > 0 && x < 45 ? [x] : []);
  const neu = (id: string, name: string, raum: string | undefined, ist: number[]): RaumGeraet => ({
    id,
    punkte: [id],
    name,
    raum: raum?.trim() ?? "",
    ist,
    soll: [],
    ventil: [],
    regelt: false,
    nebenbei: true,
  });

  return [
    ...getAllHueSubDevices()
      .filter((d) => aktive.has(d.sourceId) && d.kind === "temperature")
      .map((d) => neu(`${d.sourceId}|${d.serviceId}`, d.name, d.room, d.unreachable ? [] : gut(d.temperature))),
    ...getAllAcStates()
      .filter((s) => aktive.has(s.sourceId))
      .map((s) =>
        neu(
          `${s.sourceId}|raum`,
          aktive.get(s.sourceId)!.label,
          aktive.get(s.sourceId)!.room,
          s.ok ? gut(s.roomTemp) : [],
        ),
      ),
    ...getAllAirStates()
      .filter((s) => aktive.get(s.sourceId)?.luftOrt === "innen")
      .map((s) =>
        neu(`${s.sourceId}|raum`, aktive.get(s.sourceId)!.label, aktive.get(s.sourceId)!.room, gut(s.temperature)),
      ),
  ];
}

// Ein Wandthermostat misst besser als der Fühler am Heizkörper oder in einem anderen Gerät, deshalb hat es Vorrang.
const fasse = (l: RaumGeraet[]) => {
  const wand = l.filter((g) => !g.ventil.length && !g.nebenbei && g.ist.length);
  const alle = (f: "ist" | "soll" | "ventil", x = l) => x.flatMap((g) => g[f]);
  return {
    ist: rund(mittel(alle("ist", wand.length ? wand : l)), 1),
    soll: rund(mittel(alle("soll")), 1),
    ventil: rund(mittel(alle("ventil"))),
  };
};

// Räume mit Thermostat und ihre aktuellen Werte.
export function heizRaeume(): HeizRaum[] {
  const raeume = new Map<string, RaumGeraet[]>();
  const alle = raumGeraete();
  for (const g of alle) {
    if (g.regelt) raeume.set(g.raum.toLowerCase(), [...(raeume.get(g.raum.toLowerCase()) ?? []), g]);
  }
  // Stellventile ohne eigenen Sollwert, etwa am Verteiler einer Fußbodenheizung, gehören zum Thermostat im selben Raum
  // der Zentrale.
  for (const g of alle) if (!g.regelt && g.ventil.length) raeume.get(g.raum.toLowerCase())?.push(g);
  return [...raeume]
    .map(([id, l]) => ({ id, name: l[0].raum, ...fasse(l), geraete: l.map((g) => g.id) }))
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
}

// Werte eines Raums aus den Geräten, die der Nutzer ihm im Anlagenmodell zugeordnet hat.
export function raumWerte(
  ids: string[],
  alle = raumGeraete(),
): { ist: number | null; soll: number | null; ventil: number | null } {
  return fasse(alle.filter((g) => g.punkte.some((p) => ids.includes(p))));
}

// Räume für die Anzeige: die aus der bestätigten Anlage, sonst die mit Thermostat.
export function hausRaeume(): HeizRaum[] {
  const l = aktiveTeile(bestaetigt() ?? ({ teile: [] } as any)).filter(
    (t) => t.art === "raum" && t.status === "betrieb",
  );
  const alle = l.length ? raumGeraete() : [];
  if (!l.length) return heizRaeume();
  return l
    .map((t) => ({ id: t.id, name: t.name, ...raumWerte(t.fuehler ?? [], alle) }))
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
}

// Was FLUX an Räumen kennt, als Auswahl für die Anlage: die eigene Raumliste und die Räume der Zentralen. Gleiche Namen
// stehen zusammen, übernommen wird erst, was der Nutzer ankreuzt.
export interface RaumVorschlag {
  name: string;
  geraete: string[];
  ist: number | null;
  soll: number | null;
  ventil: number | null;
}

// Räume zur Auswahl, aus der eigenen Liste und den Zentralen.
export function raumVorschlaege(): RaumVorschlag[] {
  const jeRaum = new Map<string, { name: string; g: RaumGeraet[] }>();
  for (const n of db.loadRooms()) if (n.trim()) jeRaum.set(n.trim().toLowerCase(), { name: n.trim(), g: [] });
  for (const g of raumGeraete()) {
    if (g.aussen || !g.raum || !(g.ist.length || g.regelt || g.ventil.length) || (g.raum === g.name && !g.regelt)) {
      continue;
    }
    const k = g.raum.toLowerCase();
    const x = jeRaum.get(k) ?? { name: g.raum, g: [] };
    jeRaum.set(k, x);
    x.g.push(g);
  }

  return [...jeRaum.values()].map(({ name, g }) => ({ name, geraete: g.map((x) => x.id), ...fasse(g) }));
}

// Räume aller anderen Systeme, jeder unter dem Namen, den er dort hat. Der Nutzer ordnet sie den Räumen in FLUX zu.
// Alles aus Home Assistant zählt als ein System, denn dort gibt es nur eine Liste von Bereichen.
export function externeRaeume(
  bereiche: Array<{ name: string; geschoss?: string }> = [],
  quellen = getSources(),
  geraete = raumGeraete(),
): ExternerRaum[] {
  const von = new Map(quellen.map((s) => [s.id, s]));
  const jeRaum = new Map<
    string,
    { system: string; systemName: string; name: string; geschoss?: string; g: RaumGeraet[] }
  >();
  for (const bereich of bereiche) {
    if (bereich.name.trim()) {
      jeRaum.set(`ha|${bereich.name.trim()}`, {
        system: "ha",
        systemName: "Home Assistant",
        ...bereich,
        name: bereich.name.trim(),
        g: [],
      });
    }
  }

  for (const geraet of geraete) {
    if (
      geraet.aussen ||
      !geraet.raum ||
      !(geraet.ist.length || geraet.regelt || geraet.ventil.length) ||
      (geraet.raum === geraet.name && !geraet.regelt)
    ) {
      continue;
    }
    const id = geraet.id.slice(0, geraet.id.indexOf("|"));
    const quelle = von.get(id);
    if (!quelle || (geraet.nebenbei && quelle.role !== "hueBridge" && !istSystem(quelle.connection))) continue;
    const ha = istSystem(quelle.connection) ? quelle.connection : null;
    const system = ha ? (ha === "homeassistant" ? "ha" : ha) : id;
    const schluessel = `${system}|${geraet.raum}`;
    const raum = jeRaum.get(schluessel) ?? {
      system,
      systemName: ha ? SYSTEMNAME[ha] : quelle.label,
      name: geraet.raum,
      g: [],
    };
    jeRaum.set(schluessel, raum);
    raum.g.push(geraet);
  }

  return [...jeRaum.values()]
    .map(({ g, ...x }) => ({ ...x, geraete: g.map((y) => y.id), ...fasse(g) }))
    .sort((a, b) => a.systemName.localeCompare(b.systemName, "de") || a.name.localeCompare(b.name, "de"));
}

// Die CCU3 meldet die Öffnung von 0 bis 1, alle anderen in Prozent.
const ventilProzent = (d: HubSubDevice) => Math.min(100, Math.max(0, Number(d.wert) * (d.einheit === "%" ? 1 : 100)));

// ---- Innen oder außen --------------------------------------------------------------
// Es zählen nur Fühler, die bei ihrer Zentrale als Raum oder außen eingetragen sind.
export function fuehler(
  ort: "innen" | "aussen",
  kind: "temperature" | "humidity",
  quellen = getSources(),
): Array<HubSubDevice & { sourceId: string }> {
  const orte = new Map(
    quellen.filter((s) => s.role === "ccuHub" && s.enabled !== false).map((s) => [s.id, s.sensorOrt ?? {}]),
  );
  return getAllHubSubDevices().filter((d) => d.kind === kind && orte.get(d.sourceId)?.[d.id] === ort);
}

const gueltig = (d: HubSubDevice, von: number, bis: number): number[] =>
  typeof d.wert === "number" && d.wert > von && d.wert < bis ? [d.wert] : [];

// Mittel der beheizten Räume aus Gebäude & Anlagen. Ist dort kein Fühler zugeordnet, zählen alle Fühler, die als innen
// eingetragen sind.
export function raumTemperatur(): { mittel: number | null; anzahl: number; aus: "raeume" | "fuehler" } {
  const zugeordnet = (bestaetigt()?.teile ?? []).filter(
    (t) => t.art === "raum" && t.status === "betrieb" && t.werte.unbeheizt !== true && t.fuehler?.length,
  );
  const alle = zugeordnet.length ? raumGeraete() : [];
  const temperaturen = zugeordnet.flatMap((t) => {
    const x = raumWerte(t.fuehler!, alle).ist;
    return x == null ? [] : [x];
  });
  const messwerte = temperaturen.length
    ? temperaturen
    : fuehler("innen", "temperature").flatMap((d) => gueltig(d, 0, 45));
  return {
    mittel: rund(mittel(messwerte), 1),
    anzahl: messwerte.length,
    aus: temperaturen.length ? "raeume" : "fuehler",
  };
}

// Temperatur und Feuchte draußen, gemessen von eigenen Fühlern.
export function aussenLuft(): { temp: number | null; feuchte: number | null } {
  const luft = new Set(
    getSources()
      .filter((s) => s.role === "airSensor" && s.enabled !== false && s.luftOrt === "aussen")
      .map((s) => s.id),
  );

  return {
    temp:
      getAllAirStates().find((a) => luft.has(a.sourceId) && typeof a.temperature === "number")?.temperature ??
      fuehler("aussen", "temperature").flatMap((d) => gueltig(d, -45, 55))[0] ??
      null,
    feuchte: fuehler("aussen", "humidity").flatMap((d) => gueltig(d, 0, 101))[0] ?? null,
  };
}
