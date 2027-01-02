// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Bauart rund um eine Wärmepumpe, einen Kessel, eine Fernwärmestation oder ein BHKW für das Detailbild, aus der
// bestätigten Anlage. Was dort nicht steht, bleibt `null`, die Oberfläche zeichnet dann den üblichen Fall. Gegenstück:
// web/src/waermepumpe/wpBau.ts.

import { teil, type Anlage, type Teil } from "../gemeinsam/anlage/modell.js";
import type { SourceConfig } from "../quellen/sources.js";
import { teilZu } from "./stand.js";

export type Lage = "oben" | "mitte" | "unten" | "ganz";

export interface Tauscher {
  lage: Lage;
  typ: "wendel" | "direkt" | "schicht" | "extern";
  von: "wp" | "solar" | "kessel" | null;
}

// Bausteine neben der Zentralheizung. Mehrere Geräte einer Art stehen zusammen. w, an, modus: was sie gerade tun, null
// = unbekannt.
export type ExtraArt = "ofen" | "direkt" | "dle" | "klima";

export interface Extra {
  art: ExtraArt;
  typ: string | null;
  anzahl: number;
  w: number | null;
  an: boolean | null;
  modus: "heizen" | "kuehlen" | null;
}

// Alles außer Wärmepumpen: Kessel, Fernwärmestation, BHKW
export type KesselArt =
  "gas" | "fluessiggas" | "oel" | "pellets" | "scheitholz" | "hackschnitzel" | "fernwaerme" | "bhkw";

export interface KesselBau {
  art: KesselArt;
  brennwert: boolean;
  kombi: boolean;
  direkt: boolean;
} // kombi: Warmwasser ohne Speicher, direkt: Fernwärme ohne Wärmetauscher

export interface WpBau {
  unpassend?: string[]; // warum das Detailbild diese Anlage nicht richtig zeigen würde, leer oder fehlend = es passt
  wwwp?: { an: boolean | null; w: number | null } | null; // Warmwasser-Wärmepumpe am Speicher
  ohne?: boolean; // keine Heizung mit Heizwasser
  extras?: Extra[];
  kessel?: KesselBau | null; // fehlt bei Wärmepumpen
  quelle: string | null;
  bauform: string | null;
  solarHeizt?: boolean; // Solarthermie am Kombispeicher, durch den auch der Rücklauf der Heizung läuft
  solar: boolean;
  heizstab: boolean;
  stabHoehe?: number;
  tank: boolean;
  tankArt: string | null;
  tauscher: Tauscher[]; // stabHoehe: 0 = Boden, 100 = Deckel
  puffer: { einbindung: "parallel" | "vorlauf" | "ruecklauf"; liter: number | null } | null;
  uebergabe: string | null;
  raumregelung: "keine" | "thermostat" | "einzelraum";
}

// Was die Verbindungen hergeben, auch ohne Anlage.
export interface Bekannt {
  solar: boolean;
  heizstab: boolean;
  tank: boolean;
  kesselWw: boolean;
}

const wort = (x: unknown): string | null => (typeof x === "string" && x ? x : null);

const erreicht = (anlage: Anlage, baustein: Teil): Teil[] => {
  const out: Teil[] = [];
  const ziele = [...baustein.ziele];
  while (ziele.length) {
    const s = teil(anlage, ziele.pop()!.zu);
    if (!s || s.status !== "betrieb" || out.includes(s)) continue;
    out.push(s);
    ziele.push(...s.ziele);
  }

  return out;
};

const ZWEITER = ["kessel", "fernwaerme", "ofen", "bhkw", "waermepumpe"];
const WASSER = ["trinkwasser", "kombi"];

// ---- Geräte neben der Zentralheizung -------------------------------------------
const EXTRA_ART: Partial<Record<Teil["art"], ExtraArt>> = {
  ofen: "ofen",
  direktheizung: "direkt",
  durchlauferhitzer: "dle",
  klima: "klima",
};

const ZENTRAL = ["waermepumpe", "kessel", "fernwaerme", "bhkw"];

export interface ExtraLive {
  an: boolean | null;
  w?: number;
  messung?: string; // messung: woher die Leistung kommt, damit ein gemeinsamer Zähler nur einmal zählt
  modus?: "heizen" | "kuehlen" | null;
}

// Ein Ofen mit Wassertasche gehört zur Zentralheizung und zählt hier nicht.
const istExtra = (t: Teil) =>
  t.status === "betrieb" && !!EXTRA_ART[t.art] && !(t.art === "ofen" && t.werte.wasser === true);

// Steht diese Verbindung als einzelnes Gerät im Haus, etwa ein Pelletofen ohne Wassertasche?
export const alsExtra = (a: Anlage | null, quelle: string): boolean => {
  const t = a ? teilZu(a, quelle) : undefined;
  return !!t && istExtra(t);
};

// Geräte neben der Zentralheizung (Ofen, Direktheizung, Durchlauferhitzer, Klima) für die Liveansicht, je Art
// zusammengefasst.
export function extras(anlage: Anlage | null, live: (t: Teil) => ExtraLive | undefined): Extra[] {
  const jeArt = new Map<ExtraArt, Array<{ t: Teil; l: ExtraLive }>>();
  for (const t of anlage?.teile ?? []) {
    if (istExtra(t)) {
      const art = EXTRA_ART[t.art]!;
      jeArt.set(art, [...(jeArt.get(art) ?? []), { t, l: live(t) ?? { an: null } }]);
    }
  }

  return [...jeArt].map(([art, liste]) => {
    const einzeln = new Map(liste.filter((x) => x.l.w != null).map((x) => [x.l.messung ?? x.t.id, x.l.w!]));
    const leistungen = [...einzeln.values()];
    const ids = liste.map((x) => x.t.id);
    // Misst niemand einzeln, zählt der Zwischenzähler, der genau diese Geräte versorgt.
    const teil = leistungen.length
      ? undefined
      : anlage!.teile.find(
          (t) =>
            t.art === "zaehler" &&
            t.status === "betrieb" &&
            t.ziele.length === ids.length &&
            t.ziele.every((y) => ids.includes(y.zu)),
        );

    const zusatzwaerme = teil ? live(teil)?.w : undefined;
    if (zusatzwaerme != null) leistungen.push(zusatzwaerme);
    const aktiv = liste.some((x) => x.l.an)
      ? true
      : !liste.some((x) => x.l.an == null)
        ? false
        : zusatzwaerme != null
          ? zusatzwaerme > 10
          : null;
    const modi = [...new Set(liste.filter((x) => x.l.an).map((x) => x.l.modus ?? null))];
    return {
      art,
      typ: wort(
        liste[0].t.werte[
          art === "dle" ? "energie" : art === "ofen" ? "brennstoff" : art === "direkt" ? "bauart" : "bauform"
        ],
      ),
      anzahl: liste.length,
      w: leistungen.length ? Math.round(leistungen.reduce((x, y) => x + y, 0)) : null,
      an: aktiv,
      modus: modi.length === 1 ? modi[0] : null,
    };
  });
}

// Die Zeichnung kennt einen Wärmeerzeuger mit einem zweiten daneben, einen Warmwasserspeicher und einen Puffer. Was
// darüber hinausgeht, zeigt sie falsch oder gar nicht. Dann nennt FLUX die Gründe und zeigt das Wärmeschema.
export function unpassend(anlage: Anlage | null): string[] {
  const teile = anlage?.teile.filter((t) => t.status === "betrieb") ?? [];
  const art = (...x: string[]) => teile.filter((t) => x.includes(t.art));
  const out: string[] = [];
  const anWasser = (t: Teil) =>
    t.ziele.some((z) => ["heizkreis", "speicher"].includes(teile.find((y) => y.id === z.zu)?.art ?? ""));
  const zentral = [...art(...ZENTRAL), ...art("ofen").filter((t) => t.werte.wasser === true)];
  const wps = art("waermepumpe");
  if (wps.length > 1) {
    out.push(`${wps.length} Wärmepumpen`);
  } else if (zentral.length > 2) {
    out.push(`${zentral.length} Wärmeerzeuger für das Heizwasser`);
  }

  for (const t of art("anderes").filter(anWasser)) out.push(`„${t.name}“ als Wärmeerzeuger`);
  const inhalt = (...x: string[]) => art("speicher").filter((t) => x.includes(String(t.werte.inhalt ?? "trinkwasser")));
  const ww = inhalt("trinkwasser", "kombi");
  const puffer = inhalt("heizung");
  const sole = art("solarthermie");
  if (ww.length > 1) out.push(`${ww.length} Warmwasserspeicher`);
  if (puffer.length > 1) out.push(`${puffer.length} Pufferspeicher`);
  if (inhalt("eis").length) out.push("Eisspeicher");
  if (art("frischwasser").length) out.push("Frischwasserstation");
  if (sole.some((t) => t.ziele.length && t.ziele.every((z) => puffer.some((p) => p.id === z.zu)))) {
    out.push("Solarthermie am Pufferspeicher");
  } else if (sole.some((t) => t.ziele.some((z) => puffer.some((p) => p.id === z.zu)))) {
    out.push("Solarthermie an Warmwasser- und Pufferspeicher");
  }

  if (ww.some((s) => [...zentral, ...sole].filter((t) => t.ziele.some((z) => z.zu === s.id)).length > 2)) {
    out.push("mehr als zwei Geräte laden den Warmwasserspeicher");
  }
  return out;
}

// Haus ohne Heizwasser, zum Beispiel nur mit Infrarotheizungen, Klimaanlagen oder einem Ofen.
export function ohneZentrale(anlage: Anlage | null, bekannt: Bekannt): WpBau | null {
  const teile = anlage?.teile.filter((t) => t.status === "betrieb") ?? [];
  if (
    !anlage ||
    teile.some((t) => ZENTRAL.includes(t.art) || (t.art === "ofen" && t.werte.wasser === true)) ||
    !teile.some((t) => istExtra(t) && t.art !== "durchlauferhitzer")
  ) {
    return null;
  }

  const id = "__haus";
  const teil: Teil = { id, art: "anderes", name: "", status: "betrieb", werte: {}, ziele: [], quellen: [id] };
  const bau = wpBau({ ...anlage, teile: [...anlage.teile, teil] }, id, bekannt);
  return { ...bau, tauscher: bau.tauscher.filter((x) => x.von !== "wp"), ohne: true, solarHeizt: false, puffer: null };
}

// Wie sähe das Bild dieser Anlage aus? Für den Einrichtungsassistenten, auch ohne Verbindungen und Bestätigung.
export function anlagenBau(anlage: Anlage): WpBau | null {
  const teile = anlage.teile.filter((t) => t.status === "betrieb");
  const id = "__ansicht";
  const teil = ZENTRAL.map((x) => teile.find((t) => t.art === x)).find(Boolean);
  const nichts: Bekannt = { solar: false, heizstab: false, tank: false, kesselWw: false };
  const vorhanden = (x: string) => teile.some((t) => t.art === x);
  const unpassende = unpassend(anlage);
  const dazu = { extras: extras(anlage, () => undefined), ...(unpassende.length ? { unpassend: unpassende } : {}) };
  if (!teil) {
    const b = ohneZentrale(anlage, nichts);
    return b && { ...b, ...dazu };
  }
  const tank = teile.find((t) => t.art === "speicher" && WASSER.includes(String(t.werte.inhalt ?? "trinkwasser")));
  const bekannt: Bekannt = {
    ...nichts,
    solar: !!tank && vorhanden("solarthermie"),
    heizstab: !!tank && vorhanden("heizstab"),
  };
  // Solange noch nichts verbunden ist, lädt der Erzeuger den Speicher und heizt.
  const verbunden = teil.ziele.length
    ? teil.ziele
    : [...(tank ? [{ zu: tank.id }] : []), ...teile.filter((t) => t.art === "heizkreis").map((t) => ({ zu: t.id }))];
  const neu = {
    ...anlage,
    teile: anlage.teile.map((t) =>
      t.id === teil.id ? { ...t, ziele: verbunden, quellen: [...(t.quellen ?? []), id] } : t,
    ),
  };

  const bau =
    teil.art === "waermepumpe"
      ? wpBau(neu, id, bekannt)
      : kesselBau(
          neu,
          id,
          {
            art:
              teil.art === "fernwaerme"
                ? "fernwaerme"
                : teil.art === "bhkw"
                  ? "bhkw"
                  : (["gas", "fluessiggas", "oel", "pellets", "scheitholz", "hackschnitzel"].find(
                      (x) => x === teil.werte.brennstoff,
                    ) ?? "gas"),
            brennwert: teil.werte.brennwert !== false,
          },
          bekannt,
        );

  return { ...bau, ...dazu };
}

// Steht unter „Gebäude & Anlagen“ noch keine Heizung, zählt die Art der Heizung, die als Quelle angelegt ist.
export function quellenBau(
  quellen: Array<Pick<SourceConfig, "role" | "enabled" | "deviceType" | "bsArt" | "bsBrennwert" | "bsWwAnteil">>,
): WpBau | null {
  const aktive = quellen.filter((s) => s.enabled);
  const brenner = aktive.find((s) => s.role === "brennstoff");
  const bekannt: Bekannt = { solar: false, heizstab: false, tank: true, kesselWw: false };
  if (aktive.some((s) => s.role === "consumer" && s.deviceType === "heatpump")) {
    return wpBau(null, "", { ...bekannt, kesselWw: !!brenner });
  }
  return brenner
    ? kesselBau(
        null,
        "",
        { art: brenner.bsArt ?? "gas", brennwert: brenner.bsBrennwert !== false },
        { ...bekannt, tank: brenner.bsWwAnteil !== 0 },
      )
    : null;
}

// `von: "wp"` meint in `tauscher` immer das Gerät selbst, auch wenn es ein Kessel ist, „kessel“ einen zweiten Erzeuger.
export function kesselBau(
  anlage: Anlage | null,
  id: string,
  geraet: { art: string; brennwert: boolean },
  bekannt: Bekannt,
): WpBau {
  const teil = anlage ? teilZu(anlage, id) : undefined;
  const kombi = teil?.art === "kessel" && teil.werte.kombi === true;
  const bau = wpBau(anlage, id, kombi ? { ...bekannt, tank: false } : bekannt);
  return {
    ...bau,
    kessel: {
      art: (teil?.art === "bhkw" ? "bhkw" : geraet.art) as KesselArt,
      brennwert: typeof teil?.werte.brennwert === "boolean" ? teil.werte.brennwert : geraet.brennwert,
      kombi,
      direkt: teil?.art === "fernwaerme" && teil.werte.anschluss === "direkt",
    },
  };
}

// Was zeichnet die Liveansicht um die Wärmepumpe herum? Aus dem Modell, sonst aus dem, was die Quellen verraten.
export function wpBau(anlage: Anlage | null, wpId: string, bekannt: Bekannt): WpBau {
  const teil = anlage ? teilZu(anlage, wpId) : undefined;
  // Ohne Angabe: der Speicher hat für jeden Erzeuger einen Wärmetauscher, einer allein nimmt die ganze Höhe ein.
  const ueblich = (solar: boolean, kessel: boolean): Tauscher[] => [
    { lage: solar || kessel ? "oben" : "ganz", typ: "wendel", von: "wp" },
    ...(solar ? [{ lage: "unten", typ: "wendel", von: "solar" } as const] : []),
  ];

  if (!anlage || !teil) {
    return {
      quelle: null,
      bauform: null,
      solar: bekannt.solar,
      heizstab: bekannt.heizstab,
      tank: bekannt.tank,
      tankArt: null,
      tauscher: bekannt.tank ? ueblich(bekannt.solar, bekannt.kesselWw) : [],
      puffer: null,
      uebergabe: null,
      raumregelung: "keine",
    };
  }

  const weg = erreicht(anlage, teil);
  const alle = anlage.teile.filter((x) => x.status === "betrieb");
  const kreise = weg.filter((x) => x.art === "heizkreis");
  const tank =
    weg.find((x) => x.art === "speicher" && WASSER.includes(String(x.werte.inhalt ?? "trinkwasser"))) ??
    alle.find((x) => x.art === "speicher" && WASSER.includes(String(x.werte.inhalt ?? "trinkwasser")));
  const laedt = (...arten: string[]) =>
    tank
      ? alle.find((x) => x.id !== teil.id && arten.includes(x.art) && x.ziele.some((z) => z.zu === tank.id))
      : undefined;
  const solar = !!laedt("solarthermie") || (bekannt.solar && !!tank);
  const heizstab = !!laedt("heizstab") || (bekannt.heizstab && !!tank);
  const stabHoehe = laedt("heizstab")?.werte.einbau;

  let tauscher: Tauscher[] = [];
  if (tank) {
    const anschluesse = tank.anschluesse ?? [];
    const wendeln = anschluesse.filter((x) => x.typ === "wendel");
    const vonWem = new Map<string, "wp" | "solar" | "kessel">();
    for (const [von, q] of [
      ["kessel", laedt(...ZWEITER)],
      ["solar", laedt("solarthermie")],
      ["wp", teil],
    ] as const) {
      const z = q?.ziele.find((y) => y.zu === tank.id);
      if (z?.anschluss) vonWem.set(z.anschluss, von);
    }

    const lage = (x: (typeof anschluesse)[number], i: number): Lage =>
      x.typ === "wendel" && wendeln.length === 1 ? "ganz" : (x.hoehe ?? (i === 0 ? "oben" : "unten"));
    tauscher = anschluesse.map((x, i) => ({ lage: lage(x, i), typ: x.typ, von: vonWem.get(x.id) ?? null }));
    // Ist nicht angegeben, wer welchen Anschluss nutzt, gilt das Übliche, soweit es eindeutig ist.
    const laedtWp = teil.ziele.some((z) => z.zu === tank.id);
    if (!anschluesse.length) {
      tauscher = ueblich(solar, !!laedt(...ZWEITER)).filter((x) => x.von !== "wp" || laedtWp);
    } else {
      const frei = () => tauscher.filter((x) => !x.von);
      if (solar && !tauscher.some((x) => x.von === "solar") && frei().length) {
        (frei().find((x) => x.lage === "unten") ?? frei().at(-1)!).von = "solar";
      }
      if (laedtWp && !tauscher.some((x) => x.von === "wp") && frei().length) {
        (frei().find((x) => x.lage === "oben") ?? frei()[0]).von = "wp";
      }
    }
  }

  const heiz = (x: Teil) => x.art === "speicher" && x.werte.inhalt === "heizung";
  const waermepumpe = weg.find(heiz) ?? alle.find((x) => heiz(x) && x.werte.einbindung === "ruecklauf");
  // Steht am Heizkreis nichts, zählt, was in den Räumen eingetragen ist.
  const raeume = weg.filter((x) => x.art === "raum");
  const amKreis = kreise.map((x) => wort(x.werte.uebergabe)).filter((x): x is string => !!x && x !== "?");
  const ueber = [
    ...new Set(amKreis.length ? amKreis : raeume.flatMap((x) => (x.heizflaechen ?? []).map((h) => h.art as string))),
  ];
  const regel = [...kreise, ...raeume].map((x) => x.werte.raumregelung ?? x.werte.regelung);
  return {
    ...(solar && kreise.length && tank?.werte.inhalt === "kombi" ? { solarHeizt: true } : {}),
    quelle: wort(teil.werte.quelle),
    bauform: wort(teil.werte.bauform),
    solar,
    heizstab,
    ...(typeof stabHoehe === "number" ? { stabHoehe } : {}),
    tank: !!tank || bekannt.tank,
    tankArt: tank ? (wort(tank.werte.inhalt) ?? "trinkwasser") : null,
    tauscher: tank ? tauscher : bekannt.tank ? ueblich(bekannt.solar, bekannt.kesselWw) : [],
    puffer: waermepumpe
      ? {
          einbindung: (wort(waermepumpe.werte.einbindung) ?? "parallel") as "parallel",
          liter: typeof waermepumpe.werte.liter === "number" ? waermepumpe.werte.liter : null,
        }
      : null,
    uebergabe:
      ueber.length > 1
        ? ueber.includes("fussboden") && ueber.includes("heizkoerper")
          ? "gemischt"
          : ueber[0]
        : (ueber[0] ?? null),
    raumregelung: regel.includes("einzelraum") ? "einzelraum" : regel.includes("thermostat") ? "thermostat" : "keine",
  };
}
