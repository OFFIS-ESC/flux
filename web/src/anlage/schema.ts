// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Vom Anlagenmodell zum Bild: Spalten, Reihenfolge und Leitungswege nach festen Regeln, für jedes Haus dieselben.
// Hier wird nur gerechnet, gezeichnet wird in AnlagenSchema.tsx.

import {
  ARTEN,
  ENERGIE,
  ERZEUGER,
  RAEUME,
  aktiv,
  anschlussName,
  brauchtAnschluss,
  energien,
  felder,
  freieAnschluesse,
  gesteuert,
  MESSEN,
  wertText,
  type Anlage,
  type Art,
  type Teil,
} from "../../../server/src/gemeinsam/anlage/modell.js";

export interface Port {
  id: string;
  l: string;
  art: "belegt" | "frei" | "fehlt";
}

export interface Knoten {
  id: string;
  teil?: string;
  teile?: string[];
  titel: string;
  unter: string;
  spalte: number;
  ports?: Port[];
  geplant: boolean;
  energie?: string;
  marke?: string;
  zaehler?: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Kante {
  von: string;
  zu: string;
  farbe: string;
  port?: string;
  geplant: boolean;
  beide?: boolean;
  d: string;
}

export interface Bild {
  w: number;
  h: number;
  knoten: Knoten[];
  kanten: Kante[];
  spalten: Array<{ x: number; l: string; y?: number }>;
} // mit `y` eine Überschrift über einer eigenen Zeile

const KNOTENBREITE = 170;
const LUECKE = 56;
const HOCH = 48;
const ABSTAND = 18;
const PORT = 24;
const KOPF = 44;
const OBEN = 34;
const RAND = 4;

// Woher holt ein Gerät Wärme aus der Umgebung? Nur, was in der Anlage steht. Fernwärme und Brennstoffe nennt
// energien().
export const UMWELT: Record<string, string> = {
  luft: ENERGIE.luft,
  raumluft: "Raumluft",
  erdwaerme: "Erdwärme",
  grundwasser: "Grundwasser",
  abluft: "Abluft",
  nahwaerme: "Kalte Nahwärme",
};

const AUS_UMWELT: Record<string, string> = {
  luft: "luft",
  aussenluft: "luft",
  umluft: "raumluft",
  sole: "erdwaerme",
  wasser: "grundwasser",
  abluft: "abluft",
  nahwaerme: "nahwaerme",
};

// Woher holt das Gerät Wärme: Luft, Erdreich, Wasser oder Abluft?
export function umwelt(t: Teil, alle: Teil[]): string[] {
  if (t.art === "klima") return ["luft"];
  if (t.art !== "waermepumpe" && t.art !== "wwwp") return [];
  const q = AUS_UMWELT[String(t.werte.quelle ?? "")];
  if (!q) return [];
  // die Abluft kommt schon von der Lüftungsanlage
  return q === "abluft" && alle.some((x) => x.art === "lueftung" && x.ziele.some((z) => z.zu === t.id)) ? [] : [q];
}

// Einbauhöhe in Prozent als Wort.
export const lageVon = (pct: number): string => (pct < 34 ? "unten" : pct <= 66 ? "Mitte" : "oben");

// Solange es nur Trinkwasser gibt, ist vom Warmwasserspeicher die Rede, mit Puffer oder Kombispeicher vom
// Wärmespeicher.
export const speicherName = (a: Anlage): string => {
  const l = aktiv(a).filter((t) => t.art === "speicher" || t.art === "frischwasser");
  return l.length && l.every((t) => t.art === "speicher" && t.werte.inhalt === "trinkwasser")
    ? "Warmwasserspeicher"
    : "Wärmespeicher";
};

type K = Omit<Knoten, "x" | "y" | "w" | "h" | "spalte"> & { stufe: number };
type L = Omit<Kante, "d">;

const unter = (teil: Teil): string => {
  const feldtext = (k: string) => {
    const x = felder(teil).find((y) => y.k === k);
    const v = teil.werte[k];
    return x && v != null && v !== "?" ? wertText(x, v) : "";
  };

  const angaben: Partial<Record<Art, string[]>> = {
    waermepumpe: [feldtext("quelle"), feldtext("leistung")],
    kessel: [teil.werte.brennwert === true ? "Brennwert" : "", feldtext("leistung")],
    speicher: [feldtext("liter")],
    heizkreis: [feldtext("uebergabe")],
    solarthermie: [feldtext("flaeche")],
    pv: [feldtext("kwp")],
    batterie: [feldtext("kapazitaet")],
    wallbox: [feldtext("leistung")],
    fahrzeug: [feldtext("kapazitaet")],
    heizstab: [feldtext("leistung")],
    durchlauferhitzer: [feldtext("leistung")],
    lueftung: [
      teil.werte.bauart === "abluft"
        ? "nur Abluft"
        : feldtext("rueckgewinnung") && `${feldtext("rueckgewinnung")} Rückgewinnung`,
    ],
    steuerbox: [teil.werte.weg === "eebus" ? "EEBUS" : teil.werte.weg === "relais" ? "Schaltkontakte" : ""],
    smgw: [teil.werte.han === true ? "HAN nutzbar" : ""],
    klima: [teil.werte.heizt === true ? "kühlt und heizt" : teil.werte.heizt === false ? "kühlt" : ""],
  };

  return teil.status === "geplant" ? "geplant" : (angaben[teil.art] ?? []).filter(Boolean).join(", ");
};

// Gleichartige Geräte mit gleichen Zielen teilen sich ein Kästchen, sonst wird das Bild unlesbar.
const GRUPPIERT: Partial<Record<Art, number>> = {
  klima: 3,
  direktheizung: 3,
  durchlauferhitzer: 4,
  verbraucher: 2,
  pv: 4,
  fahrzeug: 4,
};

function gruppiere(teile: Teil[], trennt: (t: Teil) => string = () => ""): Map<string, Teil[]> {
  const gruppen = new Map<string, Teil[]>();
  for (const t of teile) {
    const k = `${trennt(t)}|${t.art}|${t.status}|${t.hinter ?? ""}|${t.ziele
      .map((z) => z.zu)
      .sort()
      .join()}|${teile.some((x) => x.ziele.some((z) => z.zu === t.id)) ? t.id : ""}`;
    gruppen.set(k, [...(gruppen.get(k) ?? []), t]);
  }

  const out = new Map<string, Teil[]>();
  for (const g of gruppen.values()) {
    if (g.length >= (GRUPPIERT[g[0].art] ?? 99)) {
      out.set(`g_${g[0].id}`, g);
    } else {
      for (const t of g) out.set(t.id, [t]);
    }
  }

  return out;
}

const knoten = (id: string, g: Teil[], stufe: number): K => ({
  id,
  ...(g.length === 1 ? { teil: g[0].id } : {}),
  teile: g.map((t) => t.id),
  titel: g.length === 1 ? g[0].name : `${g.length} ${ARTEN[g[0].art].viele}`,
  unter: g.length === 1 ? unter(g[0]) : g[0].status === "geplant" ? "geplant" : "",
  stufe,
  geplant: g[0].status === "geplant",
});

// Was durch die Leitung fließt, bestimmt ihre Farbe.
function leitungsfarbe(von: Teil, nach: Teil | undefined) {
  if (von.art === "solarthermie") return "sonne";
  if (nach?.art === "zapfstellen" || nach?.art === "durchlauferhitzer") return "wasser";
  if (von.art === "klima" || von.art === "lueftung") return "luft";
  return von.art === "heizstab" ? "strom" : "waerme";
}

// Lage aller Kästen und Leitungen der Wärmeseite, berechnet aus dem Modell.
export function waermeBild(anlage: Anlage): Bild {
  const aktive = aktiv(anlage);
  const knotenliste: K[] = [];
  const kanten: L[] = [];
  const SCHEMA: Art[] = [...ERZEUGER, "speicher", "frischwasser", "heizkreis", "lueftung", "zapfstellen", "raum"];
  const sichtbare = aktive.filter((t) => SCHEMA.includes(t.art));
  const gespeist = (id: string) => sichtbare.some((t) => t.ziele.some((z) => z.zu === id));
  const raeume = sichtbare.filter((t) => t.art === "raum");
  const einzeln = raeume.length > 0 && raeume.length <= 5;
  const wer = new Map<string, string>();
  const stufe = (t: Teil) => {
    if (t.art === "speicher") return 2;
    if (t.art === "frischwasser" || t.art === "heizkreis") return 3;
    if (t.art === "durchlauferhitzer" && gespeist(t.id)) return 3;
    if (t.art === "zapfstellen" || t.art === "raum") return 4;
    return 1;
  };

  for (const [id, g] of gruppiere(sichtbare.filter((t) => t.art !== "raum" || einzeln))) {
    for (const t of g) wer.set(t.id, id);
    knotenliste.push(knoten(id, g, stufe(g[0])));
  }
  if (!einzeln) for (const r of raeume) wer.set(r.id, RAEUME);
  const verbinde = (von: string, zu: string, farbe: string, geplant: boolean, port?: string) => {
    if (!kanten.some((x) => x.von === von && x.zu === zu && x.port === port)) {
      kanten.push({ von, zu, farbe, geplant, ...(port ? { port } : {}) });
    }
  };

  for (const teil of sichtbare) {
    const ich = wer.get(teil.id)!;
    const plan = teil.status === "geplant";
    if (teil.art === "raum") continue;
    if (knotenliste.find((x) => x.id === ich)!.stufe === 1 || teil.art === "durchlauferhitzer") {
      for (const zusatzquelle of [...energien(teil), ...umwelt(teil, sichtbare)]) {
        if (!knotenliste.some((y) => y.id === `e_${zusatzquelle}`)) {
          knotenliste.push({
            id: `e_${zusatzquelle}`,
            titel: ENERGIE[zusatzquelle] ?? UMWELT[zusatzquelle],
            unter: "",
            stufe: 0,
            geplant: false,
            energie: zusatzquelle,
          });
        }
        verbinde(`e_${zusatzquelle}`, ich, zusatzquelle, plan);
      }
    }

    for (const ziel of teil.ziele) {
      const zielteil = aktive.find((x) => x.id === ziel.zu);
      const zielKnoten = ziel.zu === RAEUME ? RAEUME : wer.get(ziel.zu);
      if (!zielKnoten) continue;
      const farbe = leitungsfarbe(teil, zielteil);

      let port: string | undefined;
      if (zielteil?.art === "speicher") {
        const anschluesse = (knotenliste.find((x) => x.id === zielKnoten)!.ports ??= []);
        const anschluss =
          brauchtAnschluss(teil, zielteil) && zielteil.anschluesse?.find((y) => y.id === ziel.anschluss);
        port = anschluss ? anschluss.id : `p_${ich}`;
        if (!anschluesse.some((y) => y.id === port)) {
          anschluesse.push({
            id: port,
            l: anschluss
              ? anschlussName(zielteil, anschluss.id)
              : !brauchtAnschluss(teil, zielteil)
                ? teil.art === "heizstab"
                  ? `Heizstab${typeof teil.werte.einbau === "number" ? `, ${lageVon(teil.werte.einbau)}` : ""}`
                  : "eingebaut"
                : !zielteil.anschluesse
                  ? "Anschluss offen"
                  : freieAnschluesse(anlage, teil, zielteil).length
                    ? "Anschluss wählen"
                    : "Anschluss fehlt",
            art:
              anschluss || !brauchtAnschluss(teil, zielteil)
                ? "belegt"
                : zielteil.anschluesse && !freieAnschluesse(anlage, teil, zielteil).length
                  ? "fehlt"
                  : "frei",
          });
        }
      }

      verbinde(ich, zielKnoten, farbe, plan || zielteil?.status === "geplant", port);
    }

    if (teil.art === "heizkreis" && !teil.ziele.length) verbinde(ich, RAEUME, "waerme", plan);
  }

  // Freie Anschlüsse gehören mit ins Bild, sie zeigen, was noch möglich ist.
  for (const teil of sichtbare) {
    if (teil.art === "speicher") {
      const n = knotenliste.find((x) => x.teil === teil.id)!;
      n.ports ??= [];
      for (const x of teil.anschluesse ?? []) {
        if (!n.ports.some((p) => p.id === x.id)) {
          n.ports.push({ id: x.id, l: `${anschlussName(teil, x.id)}, frei`, art: "frei" });
        }
      }
    }
  }

  // Kaltwasser: Der Zähler steht am Hausanschluss, alles Wasser im Haus kommt von dort.
  const zapf = sichtbare.filter((t) => t.art === "zapfstellen");
  const kalt = zapf.length ? aktive.filter((t) => t.art === "wasser") : [];
  for (const t of kalt) {
    knotenliste.push(knoten(t.id, [t], 0));
    for (const z of zapf) verbinde(t.id, wer.get(z.id)!, "wasser", t.status === "geplant" || z.status === "geplant");
  }

  if (kanten.some((x) => x.zu === RAEUME)) {
    knotenliste.push({
      id: RAEUME,
      titel: raeume.length && !einzeln ? `${raeume.length} Räume` : "Räume",
      unter: sichtbare.some((t) => t.werte.raumregelung === "einzelraum") ? "einzeln geregelt" : "",
      stufe: 4,
      geplant: false,
    });
  }

  return ordne(knotenliste, kanten, [
    kalt.length ? "Energie und Wasser" : "Energie",
    "Wärmeerzeuger",
    speicherName(anlage),
    "Verteilung",
    "Nutzung",
  ]);
}

// Zähler, Steuerbox und Gateway mit dem verbinden, was sie messen oder steuern.
function zeichneMessung(
  messen: Teil[],
  finde: (id?: string) => Teil | undefined,
  daten: (von: string, zu: string, plan: boolean) => number,
  knotenliste: K[],
) {
  for (const teil of messen) {
    const plan = teil.status === "geplant";
    if (teil.art === "smgw") {
      for (const z of teil.ziele) {
        const s = finde(z.zu);
        if (s && MESSEN.includes(s.art)) daten(teil.id, s.id, plan || s.status === "geplant");
      }
    } else if (teil.werte.an === "flux" || teil.werte.an === "energiemanager") {
      const id = `em_${teil.werte.an}`;
      if (!knotenliste.some((x) => x.id === id)) {
        knotenliste.push({
          id,
          titel: teil.werte.an === "flux" ? "FLUX" : "Energiemanager",
          unter: "verteilt die Leistung",
          stufe: 2,
          geplant: false,
        });
      }

      daten(teil.id, id, plan);
    }
  }
}

// Strom: links Netz und Erzeugung, dann alle Speicher, das Hausnetz und rechts die Verbraucher. Wie ein Speicher
// angeschlossen ist, zeigen seine Leitungen, nicht seine Spalte. Zwischenzähler sind kein eigenes Kästchen: Was sie
// gemeinsam messen, steht zusammen mit ihrem Wert. Messen und Steuern ist kein Stromfluss und steht deshalb als eigene
// Zeile darunter.
export function stromBild(anlage: Anlage): Bild {
  const aktive = aktiv(anlage);
  const knotenliste: K[] = [];
  const kanten: L[] = [];
  const HAUS = "haus";
  const wer = new Map<string, string>();
  const finde = (id?: string) => aktive.find((x) => x.id === id);
  const quelle: Art[] = ["netz", "pv", "wind", "bhkw"];
  const laeuft = (t: Teil) => !quelle.includes(t.art) && energien(t).includes("strom");
  const messen = aktive.filter((t) => MESSEN.includes(t.art));
  const grenze = gesteuert(anlage);
  // Nach welcher Regel darf der Netzbetreiber ein Gerät begrenzen? Erzeuger nach § 9 EEG, alles andere nach § 14a EnWG.
  const regel = (teil: Teil): string => {
    if (!grenze.has(teil.id)) return "";
    const erzeugt = teil.art === "pv" || teil.art === "wechselrichter";
    return messen.some(
      (s) =>
        s.art === "steuerbox" &&
        s.ziele.some((z) => z.zu === teil.id) &&
        s.werte.begrenzt !== (erzeugt ? "bezug" : "einspeisung"),
    )
      ? erzeugt
        ? "§ 9"
        : "§ 14a"
      : "";
  };

  const eigen = (t: Teil) =>
    t.art === "zaehler" &&
    ["wohnung", "sonstiges"].includes(String(t.werte.zweck)) &&
    !aktive.some((x) => x.hinter === t.id); // etwa eine Einliegerwohnung
  const sichtbare = aktive.filter(
    (t) =>
      quelle.includes(t.art) ||
      laeuft(t) ||
      ["batterie", "wechselrichter", "wallbox", "fahrzeug", "verbraucher"].includes(t.art) ||
      eigen(t) ||
      (t.art === "solarthermie" && t.werte.kollektor === "pvt"),
  );

  if (!sichtbare.length && !messen.length) return ordne([], [], []);
  const stufe = (t: Teil) => {
    if (quelle.includes(t.art) || t.art === "solarthermie") return 0;
    if (t.art === "wechselrichter" || t.art === "batterie") return 1;
    if (t.art === "fahrzeug") return 5;
    return 4;
  };

  const marke = (g: Teil[]) => {
    const r = regel(g[0]);
    return r && g.every((t) => regel(t) === r) ? { marke: r } : {};
  };
  const zaehlerVon = (t: Teil) => {
    const z = stufe(t) === 4 ? finde(t.hinter) : undefined;
    return z?.art === "zaehler" ? z : undefined;
  };
  const jeZaehler = new Map<Teil, Teil[]>();
  for (const t of sichtbare) {
    const z = zaehlerVon(t);
    if (z) jeZaehler.set(z, [...(jeZaehler.get(z) ?? []), t]);
  }

  for (const [teil, gruppe] of jeZaehler) {
    const id = gruppe.length === 1 ? gruppe[0].id : `z_${teil.id}`;
    const gleich = gruppe.every((t) => t.art === gruppe[0].art);
    const knotenNeu = knoten(id, gruppe, 4);
    for (const t of gruppe) wer.set(t.id, id);
    knotenliste.push({
      ...knotenNeu,
      ...(gruppe.length > 1
        ? { teil: teil.id, titel: gleich ? knotenNeu.titel : teil.name, unter: "gemeinsam gemessen" }
        : {}),
      zaehler: teil.id,
      geplant: gruppe.every((t) => t.status === "geplant"),
      ...marke(gruppe),
    });
  }

  for (const [id, g] of gruppiere(
    sichtbare.filter((t) => !zaehlerVon(t)),
    regel,
  )) {
    // begrenzte und unbegrenzte Geräte nie in einem Kästchen
    for (const t of g) wer.set(t.id, id);
    knotenliste.push({ ...knoten(id, g, stufe(g[0])), ...marke(g) });
  }

  if (sichtbare.length) knotenliste.push({ id: HAUS, titel: "Hausnetz", unter: "", stufe: 2, geplant: false });
  const verbinde = (von: string, zu: string, plan: boolean, beide = false) => {
    if (von !== zu && !kanten.some((x) => x.von === von && x.zu === zu)) {
      kanten.push({ von, zu, farbe: "strom", geplant: plan, ...(beide ? { beide } : {}) });
    }
  };

  for (const teil of sichtbare) {
    const ich = wer.get(teil.id)!;
    const plan = teil.status === "geplant";
    const ziele = teil.ziele.filter(
      (z) => wer.has(z.zu) && ["batterie", "wechselrichter", "fahrzeug"].includes(finde(z.zu)!.art),
    );
    const gespeist = (...art: Art[]) =>
      aktive.some((x) => art.includes(x.art) && x.ziele.some((z) => z.zu === teil.id));
    for (const z of ziele) {
      verbinde(
        ich,
        wer.get(z.zu)!,
        plan || finde(z.zu)!.status === "geplant",
        teil.art === "wechselrichter" || (teil.art === "wallbox" && teil.werte.bidirektional === true),
      );
    }

    if (quelle.includes(teil.art) || teil.art === "solarthermie") {
      if (!ziele.length) verbinde(ich, HAUS, plan, teil.art === "netz");
    } else if (teil.art === "wechselrichter") {
      verbinde(ich, HAUS, plan);
    }
    // Ein Speicher am Hausnetz lädt und entlädt darüber. Hängt eine PV-Anlage daran, gibt er nur ab, was sie geladen
    // hat.
    else if (teil.art === "batterie") {
      if (!gespeist("wechselrichter")) verbinde(ich, HAUS, plan, !gespeist("pv", "wind"));
    } else if (teil.art !== "fahrzeug") {
      verbinde(HAUS, ich, plan, teil.art === "wallbox" && teil.werte.bidirektional === true);
    } else if (!gespeist("wallbox")) {
      verbinde(HAUS, ich, plan);
    }
  }

  const hat = (...x: Art[]) => sichtbare.some((t) => x.includes(t.art));
  const bild = ordne(knotenliste, kanten, [
    "Netz und Erzeugung",
    hat("wechselrichter") ? "Wechselrichter und Batterie" : "Batteriespeicher",
    "Haus",
    "",
    "Verbrauch",
    "Fahrzeug",
  ]);

  if (!messen.length) return bild;
  // Vom Gateway zur Steuerbox und weiter zu dem, der die Leistung verteilt. Was sie begrenzt, trägt eine Marke.
  const messknoten: K[] = [];
  const messkanten: L[] = [];
  const daten = (von: string, zu: string, plan: boolean) => messkanten.push({ von, zu, farbe: "daten", geplant: plan });
  for (const t of messen) messknoten.push(knoten(t.id, [t], t.art === "smgw" ? 0 : 1));
  zeichneMessung(messen, finde, daten, messknoten);

  return darunter(bild, ordne(messknoten, messkanten, []), "Messen und Steuern");
}

// Eine zweite Zeichnung unter die erste setzen, mit eigener Überschrift.
function darunter(oberes: Bild, unteres: Bild, liste: string): Bild {
  const dy = oberes.h ? oberes.h + 22 : 0;
  const spaltenzahl = oberes.spalten.length;
  const versetzt = (d: string) =>
    d.replace(/([MHVQ])([^MHVQ]*)/g, (_m, c: string, z: string) => {
      const n = z.trim().split(/\s+/).map(Number);
      return (
        c +
        (c === "H" ? n : c === "V" ? n.map((y) => y + dy) : n.map((y, i) => (i % 2 ? y + dy : y)))
          .map((y) => Math.round(y * 10) / 10)
          .join(" ")
      );
    });

  return {
    w: Math.max(oberes.w, unteres.w),
    h: unteres.h + dy,
    knoten: [...oberes.knoten, ...unteres.knoten.map((x) => ({ ...x, y: x.y + dy, spalte: spaltenzahl }))],
    kanten: [...oberes.kanten, ...unteres.kanten.map((x) => ({ ...x, d: versetzt(x.d) }))],
    spalten: [...oberes.spalten, { x: RAND, l: liste, y: dy + 16 }],
  };
}

// ---- Anordnung -------------------------------------------------------------------
// Spalte = Stufe, aber immer rechts von allem, was hineinliefert. Leitungen über mehrere Spalten bekommen in jeder
// Spalte dazwischen einen eigenen Platz, damit sie nie über ein Kästchen laufen. Danach ordnet der Mittelwert der
// Nachbarn die Reihenfolge, das hält Kreuzungen klein.
interface P {
  id: string;
  sp: number;
  y: number;
  h: number;
  weg?: boolean;
}

function ordne(knotenliste: K[], verbindungen: L[], namen: string[]): Bild {
  if (!knotenliste.length) return { w: 0, h: 0, knoten: [], kanten: [], spalten: [] };
  const nachId = new Map(knotenliste.map((x) => [x.id, x]));
  const kanten = verbindungen.filter((x) => nachId.has(x.von) && nachId.has(x.zu));
  // Rang aus Stufe (Hauptteil) und Tiefe innerhalb der Stufe, etwa Speicher hinter Speicher
  const tiefe = new Map(knotenliste.map((x) => [x.id, 0]));
  for (let anzahl = 0; anzahl < knotenliste.length; anzahl++) {
    let neu = false;
    for (const x of kanten) {
      if (
        nachId.get(x.von)!.stufe === nachId.get(x.zu)!.stufe &&
        tiefe.get(x.zu)! < tiefe.get(x.von)! + 1 &&
        tiefe.get(x.von)! < 6
      ) {
        tiefe.set(x.zu, tiefe.get(x.von)! + 1);
        neu = true;
      }
    }

    if (!neu) break;
  }

  const raenge = [...new Set(knotenliste.map((x) => x.stufe * 10 + tiefe.get(x.id)!))].sort((x, y) => x - y);
  const spalteVon = (id: string) => raenge.indexOf(nachId.get(id)!.stufe * 10 + tiefe.get(id)!);
  const grad = (id: string, seite: "von" | "zu") => kanten.filter((x) => x[seite] === id).length;
  const spalten: P[][] = raenge.map(() => []);
  const plaetze = new Map<string, P>();
  for (const knotenpunkt of knotenliste) {
    const platz: P = {
      id: knotenpunkt.id,
      sp: spalteVon(knotenpunkt.id),
      y: 0,
      h: knotenpunkt.ports
        ? KOPF + Math.max(1, knotenpunkt.ports.length) * PORT + 6
        : Math.max(HOCH, 16 * Math.max(grad(knotenpunkt.id, "von"), grad(knotenpunkt.id, "zu")) + 8),
    };

    plaetze.set(knotenpunkt.id, platz);
    spalten[platz.sp].push(platz);
  }

  const wege = kanten.map((kante, i) => {
    const vonPlatz = plaetze.get(kante.von)!;
    const zuPlatz = plaetze.get(kante.zu)!;
    const stationen = [vonPlatz];
    for (let s = vonPlatz.sp + 1; s < zuPlatz.sp; s++) {
      const n: P = { id: `w${i}_${s}`, sp: s, y: 0, h: 10, weg: true };
      spalten[s].push(n);
      stationen.push(n);
    }

    stationen.push(zuPlatz);
    return { x: kante, l: zuPlatz.sp > vonPlatz.sp ? stationen : [vonPlatz, zuPlatz] };
  });

  const nachbarn = new Map<P, { links: P[]; rechts: P[] }>();
  const nachbarnVon = (n: P) => {
    let v = nachbarn.get(n);
    if (!v) nachbarn.set(n, (v = { links: [], rechts: [] }));
    return v;
  };

  for (const { l } of wege) {
    for (let i = 1; i < l.length; i++) {
      nachbarnVon(l[i]).links.push(l[i - 1]);
      nachbarnVon(l[i - 1]).rechts.push(l[i]);
    }
  }

  const mitte = (n: P) => n.y + n.h / 2;
  const stapel = (s: P[]) => {
    let y = 0;
    for (const n of s) {
      n.y = y;
      y += n.h + ABSTAND;
    }
  };

  spalten.forEach(stapel);
  for (let lauf = 0; lauf < 12; lauf++) {
    for (const spalte of lauf % 2 ? [...spalten].reverse() : spalten) {
      const wunsch = new Map(
        spalte.map((n) => {
          const l = lauf % 2 ? nachbarnVon(n).rechts : nachbarnVon(n).links;
          return [n, l.length ? l.reduce((v, x) => v + mitte(x), 0) / l.length : mitte(n)] as const;
        }),
      );

      spalte.sort((x, y) => wunsch.get(x)! - wunsch.get(y)!);
      stapel(spalte);
    }
  }

  // Senkrecht zu den Nachbarn rücken, Reihenfolge und Abstand bleiben
  for (let lauf = 0; lauf < 10; lauf++) {
    for (const spalte of lauf % 2 ? [...spalten].reverse() : spalten) {
      const ziel = spalte.map((n) => {
        const l = [...nachbarnVon(n).links, ...nachbarnVon(n).rechts];
        return l.length ? l.reduce((v, x) => v + mitte(x), 0) / l.length - n.h / 2 : n.y;
      });
      const stufen = [...ziel];
      const auf = [...ziel];
      for (let i = 1; i < spalte.length; i++)
        stufen[i] = Math.max(stufen[i], stufen[i - 1] + spalte[i - 1].h + ABSTAND);
      for (let i = spalte.length - 2; i >= 0; i--) auf[i] = Math.min(auf[i], auf[i + 1] - spalte[i].h - ABSTAND);
      spalte.forEach((n, i) => {
        n.y = (stufen[i] + auf[i]) / 2;
      });
    }
  }

  const min = Math.min(...spalten.flat().map((n) => n.y));
  for (const n of spalten.flat()) n.y += OBEN - min;
  const xDerSpalte = (s: number) => RAND + s * (KNOTENBREITE + LUECKE);
  // Anschlusspunkte: gleichmäßig verteilt, in der Reihenfolge der Gegenseite. Beim Speicher an seinen Anschlüssen.
  for (const x of knotenliste) {
    if (x.ports) {
      const lage = (id: string) => {
        const l = wege.filter((w) => w.x.zu === x.id && w.x.port === id).map((w) => mitte(w.l[w.l.length - 2]));
        return l.length ? l.reduce((v, y) => v + y, 0) / l.length : 1e6;
      };
      x.ports.sort((y, z) => lage(y.id) - lage(z.id));
    }
  }

  const ende = (platz: P, rechts: boolean, weg: (typeof wege)[number], i: number): number => {
    if (platz.weg) return mitte(platz);
    const ports = nachId.get(platz.id)?.ports;
    if (!rechts && ports && weg.x.port)
      return platz.y + KOPF + PORT * (ports.findIndex((q) => q.id === weg.x.port) + 0.5);
    const alle = wege
      .flatMap((v) =>
        v.l.flatMap((q, j) =>
          q === platz && (rechts ? j < v.l.length - 1 : j > 0) ? [{ v, j, y: mitte(v.l[rechts ? j + 1 : j - 1]) }] : [],
        ),
      )
      .sort((q, r) => q.y - r.y);

    return platz.y + (platz.h * (alle.findIndex((q) => q.v === weg && q.j === i) + 1)) / (alle.length + 1);
  };

  const stuecke = wege.flatMap((w) =>
    w.l.slice(1).map((n, i) => ({ w, i, sp: w.l[i].sp, y1: ende(w.l[i], true, w, i), y2: ende(n, false, w, i + 1) })),
  );
  // Kleine Versätze begradigen: Umwege und Kästchen mit nur einer Leitung haben Spielraum, die 8 bleiben unter dem
  // halben Abstand.
  for (const w of wege) {
    let y: number | null = null;
    for (const q of stuecke.filter((z) => z.w === w).sort((a, b) => a.i - b.i)) {
      if (y != null) q.y1 = y;
      const n = w.l[q.i + 1];
      if (Math.abs(q.y1 - q.y2) < 8 && (n.weg || (!nachId.get(n.id)?.ports && grad(n.id, "zu") === 1))) q.y2 = q.y1;
      y = q.y2;
    }
  }

  // Jede senkrechte Strecke bekommt in der Lücke ihre eigene Spur.
  const spur = new Map<(typeof stuecke)[number], number>();
  for (let s = 0; s < spalten.length; s++) {
    const l = stuecke
      .filter((q) => q.sp === s && Math.abs(q.y1 - q.y2) > 0.5)
      .sort((q, r) => (q.y2 > q.y1 !== r.y2 > r.y1 ? (q.y2 > q.y1 ? 1 : -1) : q.y2 > q.y1 ? r.y1 - q.y1 : q.y1 - r.y1));
    l.forEach((q, i) => spur.set(q, xDerSpalte(s) + KNOTENBREITE + 8 + ((LUECKE - 24) * (i + 1)) / (l.length + 1)));
  }

  const gerundet = (n: number) => Math.round(n * 10) / 10;
  const linien = wege.map((weg) => {
    let pfad = "";
    for (const stueck of stuecke.filter((y) => y.w === weg).sort((x, y) => x.i - y.i)) {
      const xAnfang = stueck.i === 0 ? xDerSpalte(stueck.sp) + KNOTENBREITE : xDerSpalte(stueck.sp);
      const xEnde = xDerSpalte(stueck.sp + 1);
      const xMitte = spur.get(stueck);
      if (!pfad) pfad = `M${gerundet(xAnfang)} ${gerundet(stueck.y1)}`;
      if (xMitte == null) {
        pfad += `H${gerundet(xEnde)}`;
      } else {
        const r = Math.min(6, Math.abs(stueck.y2 - stueck.y1) / 2);
        const v = Math.sign(stueck.y2 - stueck.y1);
        pfad += `H${gerundet(xMitte - r)}Q${gerundet(xMitte)} ${gerundet(stueck.y1)} ${gerundet(xMitte)} ${gerundet(stueck.y1 + v * r)}V${gerundet(stueck.y2 - v * r)}Q${gerundet(xMitte)} ${gerundet(stueck.y2)} ${gerundet(xMitte + r)} ${gerundet(stueck.y2)}H${gerundet(xEnde)}`;
      }
    }

    return { ...weg.x, d: pfad };
  });

  const fertig = knotenliste.map(({ stufe: _s, ...x }) => {
    const n = plaetze.get(x.id)!;
    return { ...x, spalte: n.sp, x: xDerSpalte(n.sp), y: gerundet(n.y), w: KNOTENBREITE, h: n.h };
  });
  return {
    w: xDerSpalte(spalten.length - 1) + KNOTENBREITE + RAND,
    h: gerundet(Math.max(...spalten.flat().map((n) => n.y + n.h)) + RAND),
    knoten: fertig,
    kanten: linien,
    spalten: raenge.map((r, i) => ({
      x: xDerSpalte(i) + KNOTENBREITE / 2,
      l: r % 10 ? "" : (namen[Math.floor(r / 10)] ?? ""),
    })),
  };
}
