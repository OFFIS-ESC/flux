// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Generisches Kachel-System der Übersicht. Eine Kachel hat einen Typ und ein Ziel.
// Der Typ (rule, shelly, hue, klima, wp, scene, link, …) bestimmt Aussehen und Bedienung,
// das Ziel nennt die Regel, Quelle oder Seite.

import { beschreibungZu } from "../../../server/src/geraete/bausteine/beschreibungen";
import { allgemeine, hauptschalter, punktText, type GeraeteStand } from "../haus/geraeteStand";
import { ARTFARBE, ARTNAME, aktiv, type Stand as SaugerStand } from "../sauger/daten";
import { ladestand, type FahrzeugKurz } from "../mobilitaet/ladestand";
import { befehl } from "../rahmen/server";
import { useEffect, useState, useCallback, useRef } from "react";
import {
  SortableGrid,
  applyOrder,
  fuerAdresse,
  fuerInhalt,
  kachelFuer,
  setzeKachelFuer,
  useTileOrder,
  vergissOrder,
  type SortableItem,
} from "../ui/SortableGrid";
import { KachelPersonen, type KachelStand } from "./KachelPersonen";
import { Startseite } from "./Startseite";
import { SEITEN, andere, seitenVon, type Seitenname } from "./startseiten";
import { zahlText } from "../ui/chartUtils";
import { Dialog, Kachel, KachelBalken, KachelKnopf, KachelWahl, KachelWert, KachelWerte } from "./KachelTeile";
import { KachelHinzufuegen, SzenenEditor } from "./KachelDialoge";
import { Regler, Schalter, Schrittwahl, Symbol, type SymbolName } from "../ui/Bausteine";
import { Formular, WahlFeld } from "../ui/Formular";
import { WAERME_FARBEN, WP_FARBEN } from "../ui/farben";
import type { BrennstoffLive } from "../types";
import { darf } from "../rahmen/rechte";
import { darfUrlaub, UrlaubDialog, urlaubText, type Urlaub } from "../regeln/UrlaubPage";

export interface OverviewTile {
  id: string;
  typ:
    | "rule"
    | "shelly"
    | "hue"
    | "hmGroup"
    | "alarm"
    | "scene"
    | "klima"
    | "geraet"
    | "vallox"
    | "prusa"
    | "airSensor"
    | "link"
    | "evcc"
    | "fuel"
    | "wp"
    | "urlaub"
    | "brennstoff"
    | "sauger";
  auftrag?: string; // sauger: Kennung des Reinigungsauftrags
  fuelSorte?: "e5" | "e10" | "diesel";
  ruleId?: string;
  sourceId?: string;
  channel?: number;
  // link: Sprungziel – interne Menüseite (linkRoute) ODER externe URL (linkUrl).
  linkRoute?: string;
  linkUrl?: string;
  linkLabel?: string;
  linkIcon?: string;
  // hue: serviceId der Leuchte; hmGroup: iseId (group:...) ; alarm: sourceId
  serviceId?: string;
  iseId?: string;
  // scene: Liste von Aktionen
  actions?: SceneAction[];
  name?: string;
  seite?: Seitenname; // links oder rechts neben den Stromflüssen, zählt nur außerhalb von Ordnern
}

// Eine Szenen-Aktion (Sammelaktion). Wiederverwendung der vorhandenen Schalt-APIs.
export interface SceneAction {
  art: "shelly" | "hue" | "hmGroup" | "alarm";
  sourceId?: string;
  channel?: number;
  serviceId?: string;
  iseId?: string;
  on?: boolean;
  shutter?: "up" | "down" | "stop";
  alarmModus?: string;
}

interface TileFolder {
  id: string;
  name: string;
  tiles: string[];
  parent?: string | null;
  seite?: Seitenname;
}

export interface RunningRule {
  id: string;
  name: string;
  enabled: boolean;
  startedAt: number | null;
}

export interface SwitchableSrc {
  id: string;
  label: string;
  channels: number;
}

type Teile = Omit<Parameters<typeof Kachel>[0], "children"> & { inhalt?: React.ReactNode };
type Bau = (teile: Teile) => React.JSX.Element; // zeichnet eine Kachel, beim Sortieren mit Werkzeug
type Fehler = (text: string) => React.JSX.Element; // Kachel, deren Gerät es nicht mehr gibt

const BEREICH = "rules";

// RGB(hex) -> CIE xy für Hue-Farbwahl (vereinfacht).
function hexToXy(hex: string): { x: number; y: number } {
  const rotAnteil = parseInt(hex.slice(1, 3), 16) / 255;
  const gruenAnteil = parseInt(hex.slice(3, 5), 16) / 255;
  const blauAnteil = parseInt(hex.slice(5, 7), 16) / 255;
  const inv = (c: number) => (c > 0.04045 ? Math.pow((c + 0.055) / 1.055, 2.4) : c / 12.92);
  const rot = inv(rotAnteil);
  const gruen = inv(gruenAnteil);
  const blau = inv(blauAnteil);
  const X = rot * 0.664511 + gruen * 0.154324 + blau * 0.162028;
  const Y = rot * 0.283881 + gruen * 0.668433 + blau * 0.047685;
  const Z = rot * 0.000088 + gruen * 0.07231 + blau * 0.986039;
  const summe = X + Y + Z;
  if (summe <= 0) return { x: 0.3127, y: 0.329 };
  return { x: +(X / summe).toFixed(4), y: +(Y / summe).toFixed(4) };
}

// CIE xy -> RGB(hex) für die Anzeige der aktuellen Lampenfarbe im Farbwähler.
function xyToHex(x: number, y: number): string {
  if (y <= 0) return "#ffffff";
  const z = 1 - x - y;
  const Y = 1;
  const X = (Y / y) * x;
  const Z = (Y / y) * z;
  let rot = X * 1.656492 - Y * 0.354851 - Z * 0.255038;
  let gruen = -X * 0.707196 + Y * 1.655397 + Z * 0.036152;
  let blau = X * 0.051713 - Y * 0.121364 + Z * 1.01153;
  const gamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
  rot = gamma(rot);
  gruen = gamma(gruen);
  blau = gamma(blau);
  const groesster = Math.max(rot, gruen, blau, 1);
  rot /= groesster;
  gruen /= groesster;
  blau /= groesster;
  const hexadezimal = (c: number) =>
    Math.max(0, Math.min(255, Math.round(c * 255)))
      .toString(16)
      .padStart(2, "0");
  return `#${hexadezimal(rot)}${hexadezimal(gruen)}${hexadezimal(blau)}`;
}

// Gesamtansicht: `mitte` sind die Stromflüsse, links und rechts davon stehen die Kacheln.
export function RunningRuleTiles({ mitte }: { mitte: React.ReactNode }) {
  const [tiles, setTiles] = useState<OverviewTile[]>([]);
  const [rules, setRules] = useState<Map<string, RunningRule>>(new Map());
  const [switchables, setSwitchables] = useState<SwitchableSrc[]>([]);
  const [switchStates, setSwitchStates] = useState<Map<string, boolean | null>>(new Map());
  const [hueDevs, setHueDevs] = useState<any[]>([]);
  const [ccuDevs, setCcuDevs] = useState<any[]>([]);
  const [alarmQuellen, setAlarmQuellen] = useState<Array<{ id: string; modus: string }>>([]);
  const [klimaDevs, setKlimaDevs] = useState<any[]>([]);
  const [geraete, setGeraete] = useState<GeraeteStand[]>([]);
  const [valloxDevs, setValloxDevs] = useState<any[]>([]);
  const [prusaDevs, setPrusaDevs] = useState<any[]>([]);
  const [airDevs, setAirDevs] = useState<any[]>([]);
  const [evccDevs, setEvccDevs] = useState<any[]>([]);
  const [fahrzeuge, setFahrzeuge] = useState<FahrzeugKurz[]>([]);
  const [fuelDevs, setFuelDevs] = useState<any[]>([]);
  const [sauger, setSauger] = useState<SaugerStand | null>(null);
  const [brennstoff, setBrennstoff] = useState<BrennstoffLive[]>([]);
  const [urlaub, setUrlaub] = useState<Urlaub | null>(null);
  const [urlaubDialog, setUrlaubDialog] = useState(false);
  const urlaubZu = useCallback(() => setUrlaubDialog(false), []);
  const [wpLive, setWpLive] = useState<any | null>(null);
  const [sortMode, setSortMode] = useState(() => kachelFuer() !== "");
  // wessen Kacheln, siehe KachelPersonen.tsx
  const [stand, setStand] = useState<KachelStand>({ eigene: false, persoenlich: false, personen: [] });
  const [folders, setFolders] = useState<TileFolder[]>([]);
  const [openFolder, setOpenFolder] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState<{ ordner: string | null; seite: Seitenname } | null>(null);
  const { order } = useTileOrder(BEREICH);
  const [fertigGeladen, setFertigGeladen] = useState(false);
  const [zielSeite, setZielSeite] = useState<Seitenname | null>(null);
  const [sceneEdit, setSceneEdit] = useState<string | null>(null);
  const [mehrOffen, setMehrOffen] = useState<string | null>(null); // Klima-Kachel mit offenen weiteren Einstellungen
  const dragTileRef = useRef<string | null>(null);

  // Kacheln laden.
  const loadTiles = useCallback(() => {
    const wer = kachelFuer();
    Promise.all([fetch(`api/overviewtiles${fuerAdresse()}`), fetch(`api/tilefolders${fuerAdresse()}`)])
      .then((l) => Promise.all(l.map((r) => r.json())))
      .then(([kacheldaten, ordnerdaten]) => {
        if (wer !== kachelFuer()) return;
        if (!kacheldaten?.ok && wer) {
          setzeKachelFuer("");
          return loadTiles();
        }
        if (kacheldaten?.ok && Array.isArray(kacheldaten.tiles)) {
          setTiles(kacheldaten.tiles);
          setStand({
            eigene: kacheldaten.eigene === true,
            persoenlich: kacheldaten.persoenlich === true,
            personen: kacheldaten.personen ?? [],
          });
        }
        if (ordnerdaten?.ok)
          setFolders(Array.isArray(ordnerdaten.folders?.[BEREICH]) ? ordnerdaten.folders[BEREICH] : []);
        setFertigGeladen(true);
      })
      .catch(() => {});
  }, []);

  // Nach der ersten eigenen Änderung gelten eigene Kacheln.
  const nunEigene = () =>
    setStand((s) =>
      kachelFuer() === "vorlage" || (!kachelFuer() && !s.persoenlich)
        ? s
        : { ...s, eigene: true, personen: s.personen.map((p) => (p.id === kachelFuer() ? { ...p, eigene: true } : p)) },
    );

  const wechsle = (f: string) => {
    setzeKachelFuer(f);
    setOpenFolder(null);
    loadTiles();
  };

  const fertig = () => {
    setSortMode(false);
    if (kachelFuer()) wechsle("");
  };
  useEffect(
    () => () => {
      if (kachelFuer()) setzeKachelFuer("");
    },
    [],
  ); // beim Verlassen der Seite wieder die eigenen

  const saveTiles = useCallback((next: OverviewTile[]) => {
    setTiles(next);
    nunEigene();
    void befehl("api/overviewtiles", { tiles: next, ...fuerInhalt() }, "Kacheln nicht gespeichert");
  }, []);

  // Regel-Status + schaltbare Quellen + deren Zustände laden.
  const loadData = useCallback(() => {
    Promise.all([
      fetch("api/rules")
        .then((r) => r.json())
        .catch(() => []),
      fetch("api/rules/running")
        .then((r) => r.json())
        .catch(() => []),
      fetch("api/switchable")
        .then((r) => r.json())
        .catch(() => []),
      fetch("api/state")
        .then((r) => r.json())
        .catch(() => null),
      fetch("api/hue/devices")
        .then((r) => r.json())
        .catch(() => null),
      fetch("api/ccu/devices")
        .then((r) => r.json())
        .catch(() => null),
      fetch("api/klima/devices")
        .then((r) => r.json())
        .catch(() => null),
      fetch("api/vallox/devices")
        .then((r) => r.json())
        .catch(() => null),
      fetch("api/prusa/devices")
        .then((r) => r.json())
        .catch(() => null),
      fetch("api/air/devices")
        .then((r) => r.json())
        .catch(() => null),
      fetch("api/evcc/devices")
        .then((r) => r.json())
        .catch(() => null),
      fetch("api/fuel/devices")
        .then((r) => r.json())
        .catch(() => null),
      fetch("api/wp/live")
        .then((r) => r.json())
        .catch(() => null),
      fetch("api/urlaub")
        .then((r) => r.json())
        .catch(() => null),
      fetch("api/sauger")
        .then((r) => r.json())
        .catch(() => null),
      fetch("api/vehicle/devices")
        .then((r) => r.json())
        .catch(() => null),
      fetch("api/bausteine")
        .then((r) => r.json())
        .catch(() => null),
    ])
      .then(
        ([
          all,
          running,
          schaltdaten,
          state,
          hue,
          ccu,
          klima,
          vallox,
          prusa,
          air,
          evcc,
          fuel,
          wp,
          url,
          regeldaten,
          auto,
          bausteine,
        ]: any[]) => {
          const runById = new Map((running ?? []).map((r: any) => [r.id, r]));
          const regelnNachId = new Map<string, RunningRule>();
          for (const r of all ?? []) {
            const run: any = runById.get(r.id);
            regelnNachId.set(r.id, {
              id: r.id,
              name: r.name,
              enabled: r.enabled === true,
              startedAt: run ? run.startedAt : null,
            });
          }
          setRules(regelnNachId);
          setSwitchables(schaltdaten ?? []);
          const schaltzustaende = new Map<string, boolean | null>();
          for (const s of state?.sources ?? []) {
            if (s.switchState != null || s.switchable) schaltzustaende.set(s.key ?? s.id, s.switchState ?? null);
          }
          setSwitchStates(schaltzustaende);
          if (hue?.ok) setHueDevs(hue.devices ?? []);
          if (ccu?.ok) {
            setCcuDevs(ccu.devices ?? []);
            if (ccu.alarm) setAlarmQuellen(Object.keys(ccu.alarm).map((id) => ({ id, modus: ccu.alarm[id].modus })));
          }
          if (klima?.ok) setKlimaDevs(klima.devices ?? []);
          if (bausteine?.ok) setGeraete(allgemeine(bausteine.geraete));
          if (vallox?.ok) setValloxDevs(vallox.devices ?? []);
          if (prusa?.ok) setPrusaDevs(prusa.devices ?? []);
          if (air?.ok) setAirDevs(air.devices ?? []);
          if (evcc?.ok) setEvccDevs(evcc.devices ?? []);
          if (fuel?.ok) setFuelDevs(fuel.devices ?? []);
          if (Array.isArray(state?.brennstoff)) setBrennstoff(state.brennstoff);
          if (wp?.ok) setWpLive(wp);
          if (url?.ok) setUrlaub(url);
          if (regeldaten?.ok) setSauger(regeldaten);
          if (auto?.ok) setFahrzeuge(auto.devices ?? []);
        },
      )
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadTiles();
  }, [loadTiles]);
  useEffect(() => {
    loadData();
    const t = setInterval(loadData, 5000);
    return () => clearInterval(t);
  }, [loadData]);

  useEffect(() => {
    const handler = () => setOpenFolder(null);
    window.addEventListener("flux-close-folder", handler);
    return () => window.removeEventListener("flux-close-folder", handler);
  }, []);

  const saveFolders = useCallback((next: TileFolder[]) => {
    setFolders(next);
    void befehl("api/tilefolders", { bereich: BEREICH, folders: next, ...fuerInhalt() }, "Ordner nicht gespeichert");
  }, []);

  const schicke = (pfad: string, body: unknown, was: string, ms = 800) =>
    void befehl(pfad, body, `${was} nicht ausgeführt`).then(() => setTimeout(loadData, ms));

  function triggerRule(id: string, start: boolean) {
    schicke(`api/rules/${id}/trigger`, { start }, `„${rules.get(id)?.name ?? "Regel"}“`, 0);
  }

  function schalteShelly(sourceId: string, on: boolean, channel?: number) {
    schicke(
      "api/switch/test",
      { sourceId, channel, on },
      `„${switchables.find((x) => x.id === sourceId)?.label ?? "Schalten"}“`,
    );
  }

  function schalteHue(sourceId: string, serviceId: string, on: boolean) {
    setHueDevs((prev) => prev.map((d: any) => (d.serviceId === serviceId ? { ...d, on } : d)));
    schicke("api/hue/switch", { sourceId, serviceId, on }, "Licht", 1200);
  }

  function faerbeHue(sourceId: string, serviceId: string, colorX: number, colorY: number) {
    schicke("api/hue/switch", { sourceId, serviceId, on: true, colorX, colorY }, "Lichtfarbe");
  }

  function dimmeHue(sourceId: string, serviceId: string, brightness: number) {
    schicke("api/hue/switch", { sourceId, serviceId, on: true, brightness }, "Helligkeit");
  }

  function schalteHm(sourceId: string, iseId: string, wert: boolean | number | string) {
    schicke("api/ccu/switch", { sourceId, iseId, wert }, "Schaltbefehl");
  }

  function setzeAlarm(sourceId: string, modus: string) {
    schicke("api/ccu/alarm", { sourceId, modus }, "Alarmanlage", 1500);
  }

  function setzeKlima(sourceId: string, feld: string, wert: unknown) {
    schicke("api/klima/set", { sourceId, feld, wert }, "Klimaanlage", 1500);
  }

  function setzeVallox(sourceId: string, feld: string, wert: unknown) {
    schicke("api/vallox/set", { sourceId, feld, wert }, "Lüftung", 1500);
  }

  function fuehreSzeneAus(actions: SceneAction[]) {
    for (const aktion of actions) {
      if (aktion.art === "shelly" && aktion.sourceId) {
        schalteShelly(aktion.sourceId, aktion.on === true, aktion.channel);
      } else if (aktion.art === "hue" && aktion.sourceId && aktion.serviceId) {
        schalteHue(aktion.sourceId, aktion.serviceId, aktion.on === true);
      } else if (aktion.art === "hmGroup" && aktion.sourceId && aktion.iseId) {
        schalteHm(
          aktion.sourceId,
          aktion.iseId,
          aktion.shutter === "up"
            ? 0
            : aktion.shutter === "down"
              ? 100
              : aktion.shutter === "stop"
                ? "stop"
                : aktion.on === true,
        );
      } else if (aktion.art === "alarm" && aktion.sourceId && aktion.alarmModus) {
        setzeAlarm(aktion.sourceId, aktion.alarmModus);
      }
    }
  }

  // Kachel-Verwaltung
  // Oberste Ebene in der Reihenfolge der Anzeige und die Seite jedes Eintrags.
  const obenListe = applyOrder(
    [
      ...folders.filter((f) => f.parent == null).map((f) => ({ id: `F:${f.id}`, seite: f.seite })),
      ...tiles.filter((t) => !folders.some((f) => f.tiles.includes(t.id))).map((t) => ({ id: t.id, seite: t.seite })),
    ],
    order,
  );

  const seiten = seitenVon(obenListe);
  // Sobald jemand etwas ändert, wird die Aufteilung für alles festgehalten. Sonst wanderten andere Kacheln mit.
  const fest = (x: Map<string, Seitenname> = new Map()) => ({
    tiles: tiles.map((t) => {
      const s = x.get(t.id) ?? seiten.get(t.id);
      return s ? { ...t, seite: s } : t;
    }),
    folders: folders.map((f) => {
      const s = x.get(`F:${f.id}`) ?? seiten.get(`F:${f.id}`);
      return s ? { ...f, seite: s } : f;
    }),
  });

  const aufSeite = (id: string, s: Seitenname) => {
    if (!seiten.has(id) || seiten.get(id) === s) return;
    const n = fest(new Map([[id, s]]));
    saveTiles(n.tiles);
    saveFolders(n.folders);
    if (id === `F:${wurzel(openFolder)}`) setOpenFolder(null);
  };

  // Oberster Ordner über einem Ordner und damit die Seite, auf der er erscheint.
  function wurzel(fid: string | null): string | null {
    let f = folders.find((x) => x.id === fid);
    for (let i = 0; f?.parent && i < 30; i++) f = folders.find((x) => x.id === f!.parent) ?? undefined;
    return f?.id ?? null;
  }

  const ordnerSeite = (fid: string | null): Seitenname => seiten.get(`F:${wurzel(fid)}`) ?? "rechts";

  function kachelHinzufuegen(t: OverviewTile, s: Seitenname) {
    const n = fest();
    saveTiles([...n.tiles, { ...t, seite: s }]);
    saveFolders(n.folders);
    setAddOpen(null);
  }

  // Kachel anlegen UND direkt in einen Ordner legen (aus der Ordner-Ansicht).
  function kachelHinzufuegenInOrdner(t: OverviewTile, fid: string) {
    saveTiles([...tiles, t]);
    saveFolders(folders.map((f) => (f.id === fid ? { ...f, tiles: [...f.tiles, t.id] } : f)));
    setAddOpen(null);
  }

  function kachelEntfernen(id: string) {
    saveTiles(tiles.filter((t) => t.id !== id));
    saveFolders(folders.map((f) => ({ ...f, tiles: f.tiles.filter((x) => x !== id) })));
  }

  // Ordner. Verschachtelung über das Feld `parent` (Ordner-id des übergeordneten
  // Ordners; fehlt/null = oberste Ebene). Kacheln bleiben in `tiles[]` ihres Ordners.
  // Ist `moeglicherAhne` ein Vorfahre von `fid` (bzw. fid === Ahne)? Verhindert Zyklen.
  function istNachfahreVon(fid: string, moeglicherAhne: string): boolean {
    if (fid === moeglicherAhne) return true;
    let cur: TileFolder | undefined = folders.find((x) => x.id === fid);
    const gesehen = new Set<string>();
    while (cur && cur.parent != null && !gesehen.has(cur.parent)) {
      if (cur.parent === moeglicherAhne) return true;
      gesehen.add(cur.parent);
      cur = folders.find((x) => x.id === cur!.parent);
    }

    return false;
  }

  // Neuen Ordner anlegen – als Unterordner der aktuell geöffneten Ebene.
  function ordnerErstellen(eltern: string | null, seite: Seitenname) {
    const name = window.prompt("Name des neuen Ordners:", "Neuer Ordner");
    if (!name) return;
    const neu = fest();
    saveTiles(neu.tiles);
    saveFolders([
      ...neu.folders,
      {
        id: `folder_${Date.now()}`,
        name: name.slice(0, 60),
        tiles: [],
        parent: eltern,
        ...(eltern ? {} : { seite: seite }),
      },
    ]);
  }

  function ordnerUmbenennen(fid: string) {
    const f = folders.find((x) => x.id === fid);
    if (!f) return;
    const name = window.prompt("Ordner umbenennen:", f.name);
    if (!name) return;
    saveFolders(folders.map((x) => (x.id === fid ? { ...x, name: name.slice(0, 60) } : x)));
  }

  // Ordner löschen: Unterordner und Kacheln rücken eine Ebene höher (zum Elternordner
  // bzw. auf die oberste Ebene).
  function ordnerLoeschen(fid: string) {
    const ordner = folders.find((x) => x.id === fid);
    if (!ordner) return;
    const unter = folders.filter((x) => x.parent === fid).length;
    const frage =
      ordner.tiles.length > 0 || unter > 0
        ? "Ordner löschen? Enthaltene Kacheln und Unterordner rücken eine Ebene höher."
        : "Ordner löschen?";
    if (!window.confirm(frage)) return;
    const ziel = ordner.parent ?? null;
    const seite = ordnerSeite(fid);
    const alles = fest();
    if (ziel == null) saveTiles(alles.tiles.map((t) => (ordner.tiles.includes(t.id) ? { ...t, seite: seite } : t)));
    let next = alles.folders
      .filter((x) => x.id !== fid)
      .map((x) => (x.parent === fid ? { ...x, parent: ziel, ...(ziel == null ? { seite: seite } : {}) } : x));
    if (ziel != null && ordner.tiles.length) {
      next = next.map((x) => (x.id === ziel ? { ...x, tiles: [...x.tiles, ...ordner.tiles] } : x));
    }
    saveFolders(next);
    if (openFolder === fid) setOpenFolder(ziel);
  }

  // Ordner in einen anderen Ordner (zielId) oder auf die oberste Ebene (null) verschieben.
  function ordnerVerschieben(fid: string, zielId: string | null) {
    if (zielId != null && istNachfahreVon(zielId, fid)) return; // würde Zyklus erzeugen
    const ordner = folders.find((x) => x.id === fid);
    if (!ordner || (ordner.parent ?? null) === zielId) return;
    const neu = fest();
    saveTiles(neu.tiles);
    saveFolders(
      neu.folders.map((x) =>
        x.id === fid ? { ...x, parent: zielId, ...(zielId == null ? { seite: ordnerSeite(fid) } : {}) } : x,
      ),
    );
  }

  function kachelInOrdner(tileId: string, fid: string) {
    const neu = fest();
    saveTiles(neu.tiles);
    saveFolders(
      neu.folders.map((f) => {
        const ohne = { ...f, tiles: f.tiles.filter((t) => t !== tileId) };
        if (f.id === fid) ohne.tiles = [...ohne.tiles, tileId];
        return ohne;
      }),
    );
  }

  // Kachel aus dem aktuell geöffneten Ordner eine Ebene höher holen (in den
  // Elternordner, sonst auf die oberste Ebene).
  function kachelAusOrdner(tileId: string) {
    const aktuell = openFolder != null ? folders.find((x) => x.id === openFolder) : null;
    const ziel = aktuell ? (aktuell.parent ?? null) : null;
    const alles = fest();
    saveTiles(
      ziel == null
        ? alles.tiles.map((t) => (t.id === tileId ? { ...t, seite: ordnerSeite(openFolder) } : t))
        : alles.tiles,
    );

    let next = alles.folders.map((f) => ({ ...f, tiles: f.tiles.filter((t) => t !== tileId) }));
    if (ziel != null) next = next.map((f) => (f.id === ziel ? { ...f, tiles: [...f.tiles, tileId] } : f));
    saveFolders(next);
  }

  const fmtTime = (ms: number | null) => {
    if (ms == null) return null;
    const d = new Date(ms);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  };

  const dauer = (min: number) =>
    min >= 60 ? `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")} h` : `${min} min`;

  // Ist das Gerät einer Kachel gerade eingeschaltet bzw. läuft es? (für die Ordner)
  const kachelAn = (kachel: OverviewTile): boolean => {
    if (kachel.typ === "urlaub") return urlaub?.zustand === "laeuft";
    if (kachel.typ === "rule") return rules.get(kachel.ruleId ?? "")?.startedAt != null;
    if (kachel.typ === "shelly") return switchStates.get(kachel.sourceId ?? "") === true;
    if (kachel.typ === "hue") return hueDevs.find((x) => x.serviceId === kachel.serviceId)?.on === true;
    if (kachel.typ === "hmGroup") return ccuDevs.find((x) => x.id === kachel.iseId)?.wert === true;
    if (kachel.typ === "klima") return klimaDevs.find((x) => x.sourceId === kachel.sourceId)?.power === true;
    if (kachel.typ === "geraet") return geraetZu(kachel)?.haupt?.an === true;
    if (kachel.typ === "vallox") return valloxDevs.find((x) => x.sourceId === kachel.sourceId)?.on === true;
    if (kachel.typ === "evcc") return evccDevs.find((x) => x.sourceId === kachel.sourceId)?.charging === true;
    if (kachel.typ === "sauger") return saugerLage(kachel).laeuft.length > 0;
    if (kachel.typ === "prusa") return prusaDevs.find((x) => x.sourceId === kachel.sourceId)?.jobAktiv === true;
    return false;
  };

  // Gerät einer allgemeinen Kachel samt Beschreibung und Hauptschalter.
  function geraetZu(kachel: OverviewTile) {
    const geraet = geraete.find((g) => g.sourceId === kachel.sourceId);
    const beschreibung = beschreibungZu(geraet?.rolle);
    return geraet && beschreibung ? { geraet, beschreibung, haupt: hauptschalter(geraet) } : null;
  }

  // Auftrag einer Saugroboter-Kachel und die Roboter, die ihn gerade ausführen.
  function saugerLage(t: OverviewTile) {
    const a = sauger?.auftraege.find((x) => x.id === t.auftrag);
    const robos = a ? sauger!.sauger.filter((r) => r.erreicht.some((x) => a.raeume.includes(x))) : [];
    return {
      a,
      robos,
      laeuft: robos.filter((r) => aktiv(r) && r.auftrag === a!.name),
      wartet: robos.some((r) => r.wartet.includes(a!.name)),
    };
  }

  // Symbol für die Art einer Kachel, als kleine Vorschau auf den Ordnern.
  const artSymbol = (kachel: OverviewTile): SymbolName => {
    if (kachel.typ === "hmGroup") {
      const d = ccuDevs.find((x) => x.id === kachel.iseId);
      if (d?.kind === "shutter") return "rollladen";
      if (d?.kind === "lock") return "schloss";
      if (["temperature", "humidity", "climate", "valve"].includes(d?.kind ?? "")) return "waerme";
      return "stecker";
    }

    if (kachel.typ === "link") return kachel.linkUrl ? "verweis" : "seite";
    if (kachel.typ === "geraet") return geraetZu(kachel)?.beschreibung.symbol ?? "stecker";
    return (
      {
        rule: "regel",
        shelly: "stecker",
        hue: "lampe",
        alarm: "schild",
        scene: "szene",
        klima: "flocke",
        vallox: "luefter",
        prusa: "drucker",
        sauger: "sauger",
        airSensor: "luft",
        evcc: "auto",
        fuel: "zapfsaeule",
        wp: "waerme",
        brennstoff: "waerme",
        urlaub: "koffer",
      } as const
    )[kachel.typ];
  };

  // Beim Anpassen ersetzen diese Knöpfe die Bedienelemente der Kachel. So lässt
  // sich beim Verschieben nichts versehentlich schalten.
  const seitenKnopf = (id: string) => {
    const seite = seiten.get(id);
    return (
      seite && (
        <KachelKnopf
          symbol={seite === "links" ? "nachrechts" : "nachlinks"}
          label={`Auf die ${seite === "links" ? "rechte" : "linke"} Seite`}
          onClick={() => aufSeite(id, andere(seite))}
        />
      )
    );
  };

  const werkzeug = (kachel: OverviewTile) => (
    <>
      {seitenKnopf(kachel.id)}
      {kachel.typ === "scene" && (
        <KachelKnopf symbol="stift" label="Szene bearbeiten" onClick={() => setSceneEdit(kachel.id)} />
      )}
      {!seiten.has(kachel.id) && (
        <KachelKnopf
          symbol="hoch"
          label="Aus dem Ordner nehmen, eine Ebene höher"
          onClick={() => kachelAusOrdner(kachel.id)}
        />
      )}
      <KachelKnopf symbol="schliessen" label="Kachel entfernen" onClick={() => kachelEntfernen(kachel.id)} />
    </>
  );

  // Kachel mit Link auf eine Seite von FLUX oder eine fremde Adresse.
  function kachelLink(kachel: OverviewTile, bau: Bau) {
    const extern = !!kachel.linkUrl;
    const name = kachel.linkLabel || kachel.name || (extern ? "Link" : "Seite");
    const host = (() => {
      try {
        return new URL(kachel.linkUrl ?? "").hostname.replace(/^www\./, "");
      } catch {
        return "Externer Link";
      }
    })();

    return bau({
      symbol: extern ? "verweis" : "seite",
      zeichen: kachel.linkIcon,
      farbe: "#5a7fa5",
      name,
      neben: extern ? host : "Seite öffnen",
      rechts: (
        <span className="kt-pfeil">
          <Symbol name="rechts" groesse={18} />
        </span>
      ),
      ziel: { href: extern ? kachel.linkUrl : `#/${kachel.linkRoute ?? ""}`, extern, label: `${name} öffnen` },
    });
  }

  // Kachel zum Starten und Beenden einer Regel.
  function kachelRegel(kachel: OverviewTile, fehler: Fehler, bau: Bau) {
    const laufendeRegel = rules.get(kachel.ruleId!);
    if (!laufendeRegel) return fehler("Regel entfernt");
    const laeuft = laufendeRegel.startedAt != null;
    return bau({
      symbol: "regel",
      farbe: "#4b7d12",
      an: laeuft,
      name: kachel.name || laufendeRegel.name,
      neben: laeuft
        ? `läuft seit ${fmtTime(laufendeRegel.startedAt)} Uhr`
        : laufendeRegel.enabled
          ? "bereit"
          : "startet nur von Hand",
      rechts: (
        <KachelKnopf
          symbol={laeuft ? "stopp" : "spielen"}
          label={`${kachel.name || laufendeRegel.name} ${laeuft ? "stoppen" : "starten"}`}
          aktiv={laeuft}
          onClick={() => triggerRule(laufendeRegel.id, !laeuft)}
        />
      ),
    });
  }

  // Kachel für ein schaltbares Gerät.
  function kachelSchalter(kachel: OverviewTile, bau: Bau) {
    const zustand = switchStates.get(kachel.sourceId!) ?? null;
    const name = kachel.name || switchables.find((s) => s.id === kachel.sourceId)?.label || "Schalter";
    return bau({
      symbol: "stecker",
      farbe: "#b27400",
      an: zustand === true,
      name,
      neben: zustand == null ? "Zustand unbekannt" : zustand ? "Ein" : "Aus",
      rechts: (
        <Schalter aktiv={zustand} label={name} onChange={(v) => schalteShelly(kachel.sourceId!, v, kachel.channel)} />
      ),
    });
  }

  // Kachel für eine Leuchte, mit Helligkeit und Farbe.
  function kachelLeuchte(kachel: OverviewTile, bau: Bau) {
    const leuchte = hueDevs.find((x) => x.serviceId === kachel.serviceId);
    const aktiv = leuchte?.on === true;
    const name = kachel.name || leuchte?.name || "Leuchte";
    const hell = Math.round(leuchte?.brightness ?? 100);
    return bau({
      symbol: "lampe",
      farbe: "#c98a00",
      an: aktiv,
      name,
      neben: leuchte ? (aktiv ? "Ein" : "Aus") : "Zustand unbekannt",
      rechts: (
        <Schalter
          aktiv={leuchte ? aktiv : null}
          label={name}
          onChange={(v) => schalteHue(kachel.sourceId!, kachel.serviceId!, v)}
        />
      ),
      inhalt: aktiv && (leuchte?.hatDimmen || leuchte?.hatFarbe) && (
        <div className="kt-licht">
          {leuchte?.hatDimmen && (
            <Regler
              label="Helligkeit"
              wert={hell}
              min={1}
              onSenden={(v) => dimmeHue(kachel.sourceId!, kachel.serviceId!, v)}
            />
          )}
          {leuchte?.hatFarbe && (
            <input
              type="color"
              className="kt-farbe"
              title="Lichtfarbe"
              aria-label={`Lichtfarbe ${name}`}
              value={
                leuchte?.colorX != null && leuchte?.colorY != null ? xyToHex(leuchte.colorX, leuchte.colorY) : "#ffffff"
              }
              onChange={(e) => {
                const { x, y } = hexToXy(e.target.value);
                faerbeHue(kachel.sourceId!, kachel.serviceId!, x, y);
              }}
            />
          )}
        </div>
      ),
    });
  }

  // Kachel für ein Gerät der Zentrale: Schloss, Messwert, Rollladen oder Schalter.
  function kachelZentrale(kachel: OverviewTile, bau: Bau) {
    const zentralgeraet = ccuDevs.find((x) => x.id === kachel.iseId);
    const senden = (w: boolean | number | string) => schalteHm(kachel.sourceId!, kachel.iseId!, w);
    // Türschloss: Zustand und Verriegeln/Entriegeln/Öffnen statt Ein/Aus.
    if (zentralgeraet?.kind === "lock" || zentralgeraet?.datapoint === "lockState") {
      const zustandstext = typeof zentralgeraet?.wert === "string" ? zentralgeraet.wert.toUpperCase() : "NONE";
      const texte: Record<string, string> = {
        LOCKED: "verriegelt",
        UNLOCKED: "entriegelt",
        OPEN: "offen",
        JAMMED: "klemmt",
      };

      const wenn = (ziel: string) => () => {
        if (zustandstext !== ziel) senden(ziel);
      };

      return bau({
        symbol: zustandstext === "LOCKED" ? "schloss" : zustandstext === "OPEN" ? "tuer" : "schlossauf",
        farbe: zustandstext === "JAMMED" ? "#b3261e" : "#1a7fb5",
        an: zustandstext !== "LOCKED" && zustandstext !== "NONE",
        name: kachel.name || zentralgeraet?.name || "Türschloss",
        neben:
          zustandstext === "JAMMED" ? (
            <span className="ui-schlecht">klemmt, bitte prüfen</span>
          ) : (
            (texte[zustandstext] ?? "Zustand unbekannt")
          ),
        inhalt: (
          <KachelWahl
            label="Türschloss"
            knoepfe={[
              { symbol: "schloss", label: "Verriegeln", aktiv: zustandstext === "LOCKED", onClick: wenn("LOCKED") },
              {
                symbol: "schlossauf",
                label: "Entriegeln",
                aktiv: zustandstext === "UNLOCKED",
                onClick: wenn("UNLOCKED"),
              },
              {
                symbol: "tuer",
                label: "Öffnen",
                aktiv: zustandstext === "OPEN",
                onClick: () => {
                  if (
                    window.confirm(
                      "Türschloss wirklich ÖFFNEN? Der Riegel wird vollständig zurückgezogen und die Tür entriegelt sich – nicht nur entriegeln.",
                    )
                  ) {
                    senden("OPEN");
                  }
                },
              },
            ]}
          />
        ),
      });
    }

    const istRollladen = zentralgeraet?.kind === "shutter";
    // Sensor-Gerät (Temperatur/Feuchte)? Dann Messwerte statt Schalter zeigen.
    if (
      zentralgeraet &&
      !istRollladen &&
      (["temperature", "humidity"].includes(zentralgeraet.kind) ||
        ["actualTemperature", "humidity", "setPointTemperature", "valvePosition"].includes(zentralgeraet.datapoint))
    ) {
      // Alle Datenpunkte desselben Geräts sammeln (gleiche deviceId = id vor ":").
      const devId = String(kachel.iseId).split(":")[0];
      const val = (dp: string) => ccuDevs.find((p) => String(p.id).split(":")[0] === devId && p.datapoint === dp)?.wert;
      const temp = val("actualTemperature");
      const feuchte = val("humidity");
      return bau({
        symbol: "waerme",
        farbe: "#d9622b",
        name: zentralgeraet.room || kachel.name || "Sensor",
        neben: feuchte != null ? `${feuchte} % Luftfeuchte` : "Temperatur",
        rechts:
          temp != null ? (
            <KachelWert wert={typeof temp === "number" ? zahlText(temp, 1) : temp} einheit="°C" />
          ) : undefined,
      });
    }

    const name = kachel.name || zentralgeraet?.name || "Homematic";
    if (istRollladen) {
      const pos = typeof zentralgeraet?.wert === "number" ? zentralgeraet.wert : null; // 0 = offen, 100 = geschlossen
      return bau({
        symbol: "rollladen",
        farbe: "#5a7fa5",
        name,
        neben:
          pos == null
            ? "Stellung unbekannt"
            : pos <= 0
              ? "offen"
              : pos >= 100
                ? "geschlossen"
                : "teilweise geschlossen",
        rechts: pos != null && pos > 0 && pos < 100 ? <KachelWert wert={pos} einheit="%" /> : undefined,
        inhalt: (
          <KachelWahl
            label={name}
            knoepfe={[
              { symbol: "hoch", label: "Hochfahren", onClick: () => senden(0) },
              { symbol: "stopp", label: "Anhalten", onClick: () => senden("stop") },
              { symbol: "runter", label: "Herunterfahren", onClick: () => senden(100) },
            ]}
          />
        ),
      });
    }

    const aktiv = zentralgeraet?.wert === true;
    return bau({
      symbol: "stecker",
      farbe: "#b27400",
      an: aktiv,
      name,
      neben: zentralgeraet ? (aktiv ? "Ein" : "Aus") : "Zustand unbekannt",
      rechts: <Schalter aktiv={zentralgeraet ? aktiv : null} label={name} onChange={(v) => senden(v)} />,
    });
  }

  // Kachel der Alarmanlage.
  function kachelAlarmanlage(kachel: OverviewTile, bau: Bau) {
    const modus = alarmQuellen.find((x) => x.id === kachel.sourceId)?.modus ?? "?";
    const texte: Record<string, string> = {
      vollschutz: "Vollschutz",
      anwesenheit: "Anwesenheit",
      unscharf: "unscharf",
    };

    return bau({
      symbol: "schild",
      farbe: "#b3261e",
      an: modus === "vollschutz" || modus === "anwesenheit",
      name: kachel.name || "Alarmanlage",
      neben: texte[modus] ?? "Zustand unbekannt",
      inhalt: (
        <KachelWahl
          label="Alarmanlage"
          knoepfe={[
            {
              symbol: "schlossauf",
              label: "Unscharf",
              aktiv: modus === "unscharf",
              onClick: () => setzeAlarm(kachel.sourceId!, "unscharf"),
            },
            {
              symbol: "haus",
              label: "Anwesenheit",
              aktiv: modus === "anwesenheit",
              onClick: () => setzeAlarm(kachel.sourceId!, "anwesenheit"),
            },
            {
              symbol: "schild",
              label: "Vollschutz",
              aktiv: modus === "vollschutz",
              onClick: () => setzeAlarm(kachel.sourceId!, "vollschutz"),
            },
          ]}
        />
      ),
    });
  }

  // Kachel für den Urlaubsmodus.
  function kachelUrlaub(bau: Bau, kachel: OverviewTile) {
    const aktiv = urlaub != null && urlaub.zustand !== "aus";
    const meldungszahl = urlaub?.meldungen.length ?? 0;
    return bau({
      symbol: "koffer",
      farbe: "#17806c",
      an: urlaub?.zustand === "laeuft",
      name: kachel.name || "Urlaubsmodus",
      neben: urlaub ? urlaubText(urlaub) : "Zustand unbekannt",
      rechts: (
        <>
          {aktiv && darfUrlaub() && (
            <KachelKnopf symbol="einstellen" label="Zeitraum ändern" onClick={() => setUrlaubDialog(true)} />
          )}
          <Schalter
            aktiv={urlaub ? aktiv : null}
            disabled={!urlaub || !darfUrlaub()}
            label="Urlaubsmodus"
            onChange={(v) =>
              v ? setUrlaubDialog(true) : schicke("api/urlaub/schalten", { an: false }, "Urlaubsmodus", 0)
            }
          />
        </>
      ),
      inhalt: meldungszahl > 0 && (
        <a className="ui-schlecht" href="#/urlaub">
          {meldungszahl === 1 ? urlaub!.meldungen[0].name : `${meldungszahl} Meldungen`}
        </a>
      ),
    });
  }

  // Kachel für eine Szene, die mehrere Geräte schaltet.
  function kachelSzene(kachel: OverviewTile, bau: Bau) {
    const aktionszahl = kachel.actions?.length ?? 0;
    return bau({
      symbol: "szene",
      farbe: "#7a5cc4",
      name: kachel.name || "Szene",
      neben: aktionszahl === 0 ? "noch ohne Aktionen" : `${aktionszahl} ${aktionszahl === 1 ? "Aktion" : "Aktionen"}`,
      rechts: (
        <KachelKnopf
          symbol="spielen"
          label={`${kachel.name || "Szene"} ausführen`}
          onClick={() => fuehreSzeneAus(kachel.actions ?? [])}
        />
      ),
    });
  }

  // Kachel einer Klimaanlage.
  function kachelKlima(kachel: OverviewTile, bau: Bau) {
    const klimaanlage = klimaDevs.find((x) => x.sourceId === kachel.sourceId);
    const aktiv = klimaanlage?.power === true;
    const name = kachel.name || klimaanlage?.label || "Klimaanlage";
    const modus = String(klimaanlage?.mode ?? "").toUpperCase();
    const raum = klimaanlage?.roomTemp != null ? `Raum ${zahlText(klimaanlage.roomTemp, 1)} °C` : null;
    return bau({
      symbol: modus === "HEAT" ? "flamme" : "flocke",
      farbe: modus === "HEAT" ? "#d9622b" : "#1a8fc4",
      an: aktiv,
      name,
      neben: [
        aktiv ? (KLIMA_MODUS.find(([v]) => v === modus)?.[1] ?? "Ein") : klimaanlage ? "Aus" : "Zustand unbekannt",
        raum,
      ]
        .filter(Boolean)
        .join(", "),
      rechts: (
        <>
          {aktiv && (
            <KachelKnopf symbol="einstellen" label="Weitere Einstellungen" onClick={() => setMehrOffen(kachel.id)} />
          )}
          <Schalter
            aktiv={klimaanlage ? aktiv : null}
            label={name}
            onChange={(v) => setzeKlima(kachel.sourceId!, "power", v)}
          />
        </>
      ),
      inhalt: aktiv && klimaanlage?.temp != null && (
        <Schrittwahl
          label="Ziel"
          wert={Math.round(klimaanlage.temp)}
          einheit="°C"
          min={16}
          max={31}
          onSenden={(v) => setzeKlima(kachel.sourceId!, "temp", v)}
        />
      ),
    });
  }

  // Kachel eines Geräts, allein aus seiner Beschreibung: Schalter, Zahlen zum Einstellen, sonst die ersten Messwerte.
  function kachelGeraet(kachel: OverviewTile, fehler: Fehler, bau: Bau) {
    const gefunden = geraetZu(kachel);
    if (!gefunden) return fehler("Gerät nicht gefunden");
    const { geraet, beschreibung, haupt } = gefunden;
    const name = kachel.name || geraet.label;
    const setze = (befehl: string, wert: boolean | number) =>
      schicke("api/bausteine/schalten", { sourceId: geraet.sourceId, befehl, wert }, `„${name}“`, 1500);
    const werte = Object.entries(beschreibung.messpunkte)
      .map(([k, punkt]) => punktText(punkt, geraet.werte[k]))
      .filter((x) => x != null);
    const zahlen = Object.entries(beschreibung.befehle ?? {}).filter(([, x]) => x.art === "zahl");
    return bau({
      symbol: beschreibung.symbol,
      farbe: "#17806c",
      an: haupt?.an === true,
      name,
      neben: !geraet.ok ? "nicht erreichbar" : haupt ? (haupt.an ? "Ein" : "Aus") : werte.slice(0, 2).join(", "),
      rechts: haupt && <Schalter aktiv={haupt.an} label={name} onChange={(v) => setze(haupt.befehl, v)} />,
      inhalt:
        haupt?.an === true &&
        zahlen.map(([schluessel, x]) => {
          const wert = geraet.werte[x.punkt];
          return (
            typeof wert === "number" && (
              <Schrittwahl
                key={schluessel}
                label={x.name}
                wert={wert}
                einheit={x.einheit ?? ""}
                min={x.min ?? 0}
                max={x.max ?? 100}
                schritt={x.schritt}
                onSenden={(v) => setze(schluessel, v)}
              />
            )
          );
        }),
    });
  }

  // Kachel der Lüftungsanlage.
  function kachelLueftung(kachel: OverviewTile, bau: Bau) {
    const lueftung = valloxDevs.find((x) => x.sourceId === kachel.sourceId);
    const aktiv = lueftung?.on === true;
    const name = kachel.name || lueftung?.label || "Lüftung";
    return bau({
      symbol: "luefter",
      farbe: "#17806c",
      an: aktiv,
      name,
      neben: lueftung ? (aktiv ? "Ein" : "Aus") : "Zustand unbekannt",
      rechts: (
        <Schalter
          aktiv={lueftung ? aktiv : null}
          label={name}
          onChange={(v) => setzeVallox(kachel.sourceId!, "power", v)}
        />
      ),
      inhalt: aktiv && lueftung?.speed != null && (
        <Schrittwahl
          label="Stufe"
          wert={lueftung.speed}
          einheit=""
          min={1}
          max={8}
          onSenden={(v) => setzeVallox(kachel.sourceId!, "speed", v)}
        />
      ),
    });
  }

  // Kachel der Wallbox.
  function kachelWallbox(kachel: OverviewTile, bau: Bau) {
    const wallbox = evccDevs.find((x) => x.sourceId === kachel.sourceId);
    const laedt = wallbox?.charging === true;
    const stand = ladestand(wallbox, evccDevs.length, fahrzeuge);
    const soc = stand.soc != null ? Math.round(stand.soc) : null;
    const limit = stand.ziel;
    const kw =
      wallbox?.chargePower != null && wallbox.chargePower > 0 ? `${zahlText(wallbox.chargePower / 1000, 1)} kW` : null;
    const sek = laedt && wallbox.chargeRemainingDuration > 0 ? wallbox.chargeRemainingDuration : null;
    const zeilen: Array<[string, string]> = [];
    if (limit != null) zeilen.push(["Ziel", `${zahlText(limit, 0)} %`]);
    if (sek != null) {
      const ende = new Date(Date.now() + sek * 1000);
      const morgen = ende.getDate() !== new Date().getDate();
      zeilen.push(
        ["Fertig in", dauer(Math.max(1, Math.round(sek / 60)))],
        [
          "Fertig um",
          `${morgen ? `${ende.toLocaleDateString("de-DE", { weekday: "short" })} ` : ""}${ende.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}`,
        ],
      );
    } else if (stand.reichweite != null && stand.reichweite > 0) {
      zeilen.push(["Reichweite", `${zahlText(stand.reichweite, 0)} km`]);
    }

    return bau({
      symbol: "auto",
      farbe: "#2b8a3e",
      an: laedt,
      name: kachel.name || wallbox?.label || "Elektroauto",
      neben: !wallbox?.connected
        ? "nicht angesteckt"
        : laedt
          ? ["lädt", kw && `mit ${kw}`].filter(Boolean).join(" ")
          : "angesteckt, lädt nicht",
      rechts: soc != null ? <KachelWert wert={soc} einheit="%" /> : undefined,
      inhalt: (soc != null || zeilen.length > 0) && (
        <>
          {soc != null && (
            <KachelBalken
              wert={soc}
              marke={limit != null && limit < 100 ? limit : null}
              label={`Ladestand ${soc} %${limit != null ? `, Ziel ${limit} %` : ""}`}
            />
          )}
          {zeilen.length > 0 && <KachelWerte zeilen={zeilen} />}
        </>
      ),
    });
  }

  // Kachel mit Spritpreisen.
  function kachelSprit(kachel: OverviewTile, bau: Bau) {
    const tankstelle = fuelDevs.find((x) => x.sourceId === kachel.sourceId);
    const sorte = kachel.fuelSorte ?? "e10";
    const preis = tankstelle?.[sorte];
    const cent = preis != null ? zahlText(preis, 3) : null;
    return bau({
      symbol: "zapfsaeule",
      farbe: "#8e6fb0",
      name: kachel.name || tankstelle?.label || "Tankstelle",
      neben: `${{ e5: "Super E5", e10: "Super E10", diesel: "Diesel" }[sorte]}${tankstelle?.status === "closed" ? ", geschlossen" : ""}`,
      rechts: (
        <KachelWert
          wert={
            cent ? (
              <>
                {cent.slice(0, -1)}
                <sup>{cent.slice(-1)}</sup>
              </>
            ) : (
              "–"
            )
          }
          einheit="€"
        />
      ),
    });
  }

  // Kachel eines Brennstoffzählers.
  function kachelBrennstoff(kachel: OverviewTile, fehler: Fehler, bau: Bau) {
    const live = brennstoff.find((x) => x.id === kachel.sourceId);
    if (!live) return fehler("Kein Brennstoffzähler");
    const zeilen: Array<[string, string]> = [];
    if (live.heuteKosten != null) zeilen.push(["Kosten heute", `${zahlText(live.heuteKosten, 2)} €`]);
    if (live.vorrat != null) zeilen.push(["Vorrat", `${zahlText(live.vorrat, 0)} ${live.einheit}`]);
    if (live.reichweiteTage != null) {
      zeilen.push(["reicht noch", `${live.reichweiteTage} ${live.reichweiteTage === 1 ? "Tag" : "Tage"}`]);
    }

    return bau({
      symbol: "flamme",
      farbe: WAERME_FARBEN[live.art] ?? WAERME_FARBEN.sonstig,
      an: (live.kw ?? 0) > 0,
      name: kachel.name || live.label,
      neben:
        live.kw != null
          ? live.kw > 0
            ? `läuft mit ${zahlText(live.kw, 1)} kW`
            : "aus"
          : live.heuteMenge != null
            ? "heute"
            : undefined,
      rechts:
        live.heuteMenge != null ? <KachelWert wert={zahlText(live.heuteMenge, 1)} einheit={live.einheit} /> : undefined,
      inhalt: zeilen.length > 0 && <KachelWerte zeilen={zeilen} />,
    });
  }

  // Kachel für einen Reinigungsauftrag.
  function kachelSauger(kachel: OverviewTile, fehler: Fehler, bau: Bau) {
    const { a: auftrag, laeuft, wartet, robos } = saugerLage(kachel);
    if (!auftrag) return fehler("Kein Reinigungsauftrag");
    const alle = (befehlName: string) =>
      laeuft.forEach((x) => schicke("api/sauger/befehl", { id: x.id, befehl: befehlName }, x.label));
    const pausiert = laeuft.length > 0 && laeuft.every((x) => x.lage === "pausiert");
    const stoerung = robos.find((x) => x.fehler);
    const quadratmeter = laeuft.reduce((n, x) => n + (x.m2 ?? 0), 0);
    return bau({
      symbol: "sauger",
      farbe: ARTFARBE[auftrag.art],
      an: laeuft.length > 0,
      name: kachel.name || auftrag.name,
      neben: laeuft.length
        ? `${pausiert ? "Pausiert" : laeuft[0].text}${quadratmeter ? `, ${zahlText(quadratmeter, 0)} m²` : ""}`
        : wartet
          ? "startet danach"
          : stoerung
            ? stoerung.fehler!
            : ARTNAME[auftrag.art],
      rechts: !darf("bedienen") ? undefined : laeuft.length ? (
        <span className="kt-paar">
          <KachelKnopf
            symbol={pausiert ? "spielen" : "pause"}
            label={pausiert ? "Weiter" : "Pause"}
            onClick={() => alle(pausiert ? "start" : "pause")}
          />
          <KachelKnopf symbol="haus" label="Abbrechen und zur Station" onClick={() => alle("basis")} />
        </span>
      ) : (
        <KachelKnopf
          symbol="spielen"
          label={`${auftrag.name} starten`}
          onClick={() =>
            schicke("api/sauger/reinigen", { auftrag: auftrag.id, warten: true }, `„${auftrag.name}“`, 3000)
          }
        />
      ),
    });
  }

  // Kachel des 3D-Druckers.
  function kachelDrucker(kachel: OverviewTile, bau: Bau) {
    const drucker = prusaDevs.find((x) => x.sourceId === kachel.sourceId);
    const druckt = drucker?.jobAktiv === true;
    const prozent = drucker?.jobFortschritt != null ? Math.round(drucker.jobFortschritt) : null;
    const rest = drucker?.jobRestzeitSek != null ? `noch ${dauer(Math.round(drucker.jobRestzeitSek / 60))}` : null;
    const name = kachel.name || drucker?.label || "3D-Drucker";
    return bau({
      symbol: "drucker",
      farbe: "#c2600a",
      an: druckt,
      name,
      neben: druckt
        ? [prozent != null ? `${prozent} %` : null, rest].filter(Boolean).join(", ") || "druckt"
        : drucker?.state || (drucker?.switchState === true ? "Ein" : "Aus"),
      rechts: drucker?.switchSourceId ? (
        <Schalter
          aktiv={drucker.switchState ?? null}
          label={`Steckdose ${name}`}
          onChange={(v) => schalteShelly(drucker.switchSourceId, v)}
        />
      ) : undefined,
      inhalt: druckt && prozent != null && <KachelBalken wert={prozent} label={`Fortschritt ${prozent} %`} />,
    });
  }

  // Kachel des Luftsensors.
  function kachelLuft(kachel: OverviewTile, bau: Bau) {
    const luftsensor = airDevs.find((x) => x.sourceId === kachel.sourceId);
    const zeilen: Array<[string, string]> = [];
    if (luftsensor?.pm25 != null) zeilen.push(["PM2,5", `${zahlText(luftsensor.pm25, 1)} µg/m³`]);
    if (luftsensor?.pm10 != null) zeilen.push(["PM10", `${zahlText(luftsensor.pm10, 1)} µg/m³`]);
    return bau({
      symbol: "luft",
      farbe: "#4a7f9c",
      name: kachel.name || luftsensor?.label || "Luftsensor",
      neben: zeilen.length ? "Feinstaub" : luftsensor ? undefined : "keine Daten",
      rechts:
        luftsensor?.temperature != null ? (
          <KachelWert wert={zahlText(luftsensor.temperature, 1)} einheit="°C" />
        ) : undefined,
      inhalt: zeilen.length > 0 && <KachelWerte zeilen={zeilen} />,
    });
  }

  // Kachel der Wärmepumpe.
  function kachelWaermepumpe(kachel: OverviewTile, fehler: Fehler, bau: Bau) {
    const waermepumpe = kachel.sourceId
      ? [wpLive, ...(wpLive?.weitere ?? [])].find((x) => x?.id === kachel.sourceId)
      : wpLive;
    if (!waermepumpe || !waermepumpe.vorhanden) return fehler("Keine Wärmepumpe");
    const arten: Record<string, { symbol: SymbolName; l: string; farbe: string }> = {
      heizen: { symbol: "flamme", l: "Heizbetrieb", farbe: WP_FARBEN.heizen },
      warmwasser: { symbol: "tropfen", l: "Warmwasser", farbe: WP_FARBEN.warmwasserText },
      enteisung: { symbol: "flocke", l: "Enteisung", farbe: "#4aa0c8" },
      kuehlen: { symbol: "flocke", l: "Kühlen", farbe: "#1a8fc4" },
      aus: { symbol: "pause", l: "Bereitschaft", farbe: "#5c6f78" },
    };

    const betriebsart = arten[waermepumpe.modus] ?? arten.aus;
    const grad = (v: number | null) => (v != null ? zahlText(v, 1) : "–");
    return bau({
      symbol: betriebsart.symbol,
      farbe: betriebsart.farbe,
      an: waermepumpe.laeuft === true,
      name: kachel.name || waermepumpe.label || "Wärmepumpe",
      neben: waermepumpe.aktuell === false ? "keine aktuellen Daten" : betriebsart.l,
      rechts:
        waermepumpe.aktuell !== false && waermepumpe.waermeW != null ? (
          <KachelWert wert={zahlText(waermepumpe.waermeW / 1000, 1)} einheit="kW" />
        ) : undefined,
      inhalt: waermepumpe.aktuell !== false && (
        <KachelWerte
          zeilen={[
            ["Strom", waermepumpe.elektrischW != null ? `${zahlText(Math.round(waermepumpe.elektrischW))} W` : "–"],
            ["Vorlauf", `${grad(waermepumpe.vorlaufC)} °C`],
            ["Rücklauf", `${grad(waermepumpe.ruecklaufC)} °C`],
          ]}
        />
      ),
    });
  }

  // Eine Kachel als Node bauen (je nach Typ).
  const tileNode = (kachel: OverviewTile) => {
    const bau = ({ inhalt, ...k }: Teile) =>
      sortMode ? <Kachel {...k} ziel={undefined} rechts={werkzeug(kachel)} /> : <Kachel {...k}>{inhalt}</Kachel>;
    const fehler = (text: string) =>
      bau({ symbol: "fragezeichen", farbe: "#5c6f78", name: text, neben: "Über „Anpassen“ entfernen", fehlt: true });

    if (kachel.typ === "link") {
      return kachelLink(kachel, bau);
    }

    if (kachel.typ === "rule" && kachel.ruleId) {
      return kachelRegel(kachel, fehler, bau);
    }

    if (kachel.typ === "shelly" && kachel.sourceId) {
      return kachelSchalter(kachel, bau);
    }

    if (kachel.typ === "hue" && kachel.sourceId && kachel.serviceId) {
      return kachelLeuchte(kachel, bau);
    }

    if (kachel.typ === "hmGroup" && kachel.sourceId && kachel.iseId) {
      return kachelZentrale(kachel, bau);
    }

    if (kachel.typ === "alarm" && kachel.sourceId) {
      return kachelAlarmanlage(kachel, bau);
    }

    if (kachel.typ === "urlaub") {
      return kachelUrlaub(bau, kachel);
    }

    if (kachel.typ === "scene") {
      return kachelSzene(kachel, bau);
    }

    if (kachel.typ === "klima" && kachel.sourceId) {
      return kachelKlima(kachel, bau);
    }

    if (kachel.typ === "geraet" && kachel.sourceId) {
      return kachelGeraet(kachel, fehler, bau);
    }

    if (kachel.typ === "vallox" && kachel.sourceId) {
      return kachelLueftung(kachel, bau);
    }

    if (kachel.typ === "evcc" && kachel.sourceId) {
      return kachelWallbox(kachel, bau);
    }

    if (kachel.typ === "fuel" && kachel.sourceId) {
      return kachelSprit(kachel, bau);
    }

    if (kachel.typ === "brennstoff" && kachel.sourceId) {
      return kachelBrennstoff(kachel, fehler, bau);
    }

    if (kachel.typ === "sauger") {
      // Reinigungsauftrag: ein Tipp startet ihn, während der Fahrt lassen sich die beteiligten Roboter anhalten oder
      // zurückschicken.
      return kachelSauger(kachel, fehler, bau);
    }

    if (kachel.typ === "prusa" && kachel.sourceId) {
      return kachelDrucker(kachel, bau);
    }

    if (kachel.typ === "airSensor" && kachel.sourceId) {
      return kachelLuft(kachel, bau);
    }

    if (kachel.typ === "wp") {
      return kachelWaermepumpe(kachel, fehler, bau);
    }

    return fehler("Unbekannte Kachel");
  };

  const tileById = new Map(tiles.map((t) => [t.id, t]));

  // Alle Kacheln eines Ordners samt Unterordnern (für „2 an“).
  const alleIn = (fid: string, gesehen = new Set<string>()): OverviewTile[] => {
    if (gesehen.has(fid)) return [];
    gesehen.add(fid);
    const eigene = (folders.find((x) => x.id === fid)?.tiles ?? [])
      .map((id) => tileById.get(id))
      .filter((t): t is OverviewTile => !!t);
    return [...eigene, ...folders.filter((x) => x.parent === fid).flatMap((x) => alleIn(x.id, gesehen))];
  };

  // Eine Ordner-Kachel als Node (oberste Ebene wie Unterebene gleich aufgebaut).
  // `elternEbene` = Ziel für „eine Ebene höher" (null auf oberster Ebene).
  // Hineinlegen geschieht NUR über das Ordner-Symbol (Drop-Zone). Ein Drop auf den
  // Rest der Kachel läuft an die SortableGrid-Zelle durch und ordnet nur neu an –
  // so bleiben Sortieren (zwischen Ordner ziehen) und Verschachteln getrennt.
  const ordnerDrop = (ordner: TileFolder) => (ereignis: React.DragEvent) => {
    ereignis.preventDefault();
    ereignis.stopPropagation();
    const tid =
      (() => {
        try {
          return ereignis.dataTransfer.getData("text/plain");
        } catch {
          return "";
        }
      })() || dragTileRef.current;

    dragTileRef.current = null;
    if (!tid) return;
    if (tid.startsWith("F:")) {
      const cid = tid.slice(2);
      if (cid !== ordner.id) ordnerVerschieben(cid, ordner.id);
    } else {
      kachelInOrdner(tid, ordner.id);
    }
  };

  const ordnerTileNode = (ordner: TileFolder, imOrdner: boolean, elternEbene: string | null): SortableItem => {
    const unter = folders.filter((x) => x.parent === ordner.id).length;
    const kachelzahl = ordner.tiles.length;
    const aktive = alleIn(ordner.id).filter(kachelAn).length;
    const arten = [...new Set(alleIn(ordner.id).map(artSymbol))].slice(0, 3);
    const neben = [
      `${kachelzahl} ${kachelzahl === 1 ? "Kachel" : "Kacheln"}`,
      unter > 0 ? `${unter} Ordner` : null,
      aktive > 0 ? `${aktive} an` : null,
    ]
      .filter(Boolean)
      .join(", ");

    return {
      id: `F:${ordner.id}`,
      node: (
        <Kachel
          symbol="ordner"
          farbe="#4f7a6a"
          name={ordner.name}
          neben={neben}
          symbolProps={
            sortMode
              ? {
                  className: "kt-ablage",
                  title: "Hier ablegen: in diesen Ordner legen",
                  onDragOver: (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    e.currentTarget.classList.add("ziel");
                  },
                  onDragLeave: (e) => {
                    e.currentTarget.classList.remove("ziel");
                  },
                  onDrop: (e) => {
                    e.currentTarget.classList.remove("ziel");
                    ordnerDrop(ordner)(e);
                  },
                }
              : undefined
          }
          ziel={
            sortMode
              ? undefined
              : { onClick: () => setOpenFolder(ordner.id), label: `Ordner ${ordner.name} öffnen, ${neben}` }
          }
          rechts={
            sortMode ? (
              <>
                {seitenKnopf(`F:${ordner.id}`)}
                {imOrdner && (
                  <KachelKnopf
                    symbol="hoch"
                    label="Ordner eine Ebene höher"
                    onClick={() => ordnerVerschieben(ordner.id, elternEbene)}
                  />
                )}
                <KachelKnopf
                  symbol="rechts"
                  label={`Ordner ${ordner.name} öffnen`}
                  onClick={() => setOpenFolder(ordner.id)}
                />
              </>
            ) : (
              <span className="kt-pfeil">
                {arten.map((a) => (
                  <Symbol key={a} name={a} groesse={17} />
                ))}
                <Symbol name="rechts" groesse={18} />
              </span>
            )
          }
        />
      ),
    };
  };

  const klima = mehrOffen ? tiles.find((x) => x.id === mehrOffen) : undefined;
  const szene = sceneEdit ? tiles.find((x) => x.id === sceneEdit) : undefined;

  const darfAnpassen = stand.persoenlich || darf("verwalten");
  // Kacheln einer Seite. Ein geöffneter Ordner ersetzt nur dort den Inhalt, wo er steht.
  const bereich = (seite: Seitenname) => {
    const ordner =
      openFolder != null && ordnerSeite(openFolder) === seite
        ? (folders.find((x) => x.id === openFolder) ?? null)
        : null;
    // Pfad vom obersten Ordner bis zum geöffneten.
    const pfad: TileFolder[] = [];
    for (
      let cur = ordner, seen = new Set<string>();
      cur && !seen.has(cur.id);
      cur = folders.find((x) => x.id === cur!.parent) ?? null
    ) {
      pfad.unshift(cur);
      seen.add(cur.id);
    }

    const kacheln: SortableItem[] = (
      ordner
        ? ordner.tiles.map((id) => tileById.get(id)).filter((t): t is OverviewTile => !!t)
        : tiles.filter((t) => seiten.get(t.id) === seite)
    ).map((t) => ({ id: t.id, node: tileNode(t) }));

    const ordnerHier = folders
      .filter((f) => (ordner ? f.parent === ordner.id : f.parent == null && seiten.get(`F:${f.id}`) === seite))
      .map((f) => ordnerTileNode(f, ordner != null, ordner?.parent ?? null));
    const inhalt = [...ordnerHier, ...kacheln];
    if (!inhalt.length && !darfAnpassen) return null;
    const gezogen = (e: React.DragEvent) => {
      const id = dragTileRef.current;
      return sortMode && !ordner && !!id && seiten.has(id) && seiten.get(id) !== seite
        ? (e.preventDefault(), id)
        : null;
    };

    return (
      <section
        className={`kt-bereich${zielSeite === seite ? " ziel" : ""}`}
        aria-label={seite === "links" ? "Linke Kacheln" : "Rechte Kacheln"}
        onDragStartCapture={(e) => {
          try {
            const id = (e as any).dataTransfer?.getData?.("text/plain");
            if (id) dragTileRef.current = id;
          } catch {
            /* ignore */
          }
        }}
        onDragStart={(e) => {
          try {
            dragTileRef.current = e.dataTransfer.getData("text/plain") || dragTileRef.current;
          } catch {
            /* ignore */
          }
        }}
        onDragOver={(e) => {
          if (gezogen(e)) setZielSeite(seite);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setZielSeite(null);
        }}
        onDragEnd={() => setZielSeite(null)}
        onDrop={(e) => {
          const id = gezogen(e);
          setZielSeite(null);
          if (id) {
            dragTileRef.current = null;
            aufSeite(id, seite);
          }
        }}
      >
        <div className={`kt-leiste${ordner ? " im-ordner" : sortMode ? "" : " ruhig"}`}>
          {ordner && (
            <button
              type="button"
              className="ui-btn ui-btn-quad"
              aria-label="Eine Ebene höher"
              title="Eine Ebene höher"
              onClick={() => setOpenFolder(ordner.parent ?? null)}
            >
              <Symbol name="links" />
            </button>
          )}
          {ordner ? (
            <nav className="kt-pfad" aria-label="Ordner">
              <button type="button" onClick={() => setOpenFolder(null)}>
                Kacheln
              </button>
              {pfad.map((ordner, i) => (
                <span key={ordner.id}>
                  <Symbol name="rechts" groesse={14} />
                  {i === pfad.length - 1 ? (
                    <b aria-current="page">{ordner.name}</b>
                  ) : (
                    <button type="button" onClick={() => setOpenFolder(ordner.id)}>
                      {ordner.name}
                    </button>
                  )}
                </span>
              ))}
            </nav>
          ) : (
            <span className="kt-pfad" />
          )}
          {sortMode && (
            <>
              <button
                type="button"
                className="ui-btn"
                onClick={() => setAddOpen({ ordner: ordner?.id ?? null, seite: seite })}
              >
                <Symbol name="plus" groesse={16} />
                Kachel
              </button>
              <button type="button" className="ui-btn" onClick={() => ordnerErstellen(ordner?.id ?? null, seite)}>
                <Symbol name="plus" groesse={16} />
                Ordner
              </button>
              {ordner && (
                <button type="button" className="ui-btn" onClick={() => ordnerUmbenennen(ordner.id)}>
                  Umbenennen
                </button>
              )}
              {ordner && (
                <button type="button" className="ui-btn gefahr" onClick={() => ordnerLoeschen(ordner.id)}>
                  Löschen
                </button>
              )}
            </>
          )}
          {darfAnpassen && (
            <button
              type="button"
              className={`ui-btn kt-anpassen ${seite}${sortMode ? " haupt" : " kt-still"}`}
              aria-label={sortMode ? "Anpassen beenden" : "Kacheln anpassen"}
              onClick={() => (sortMode ? fertig() : setSortMode(true))}
            >
              <Symbol name={sortMode ? "haken" : "einstellen"} groesse={16} />
              <span>{sortMode ? "Fertig" : "Anpassen"}</span>
            </button>
          )}
        </div>
        {sortMode && (
          <p className="ui-neben kt-hinweis">
            {ordner
              ? "Kacheln zum Anordnen ziehen."
              : "Kacheln zum Anordnen ziehen. Der Pfeil bringt sie auf die andere Seite. Auf dem Symbol eines Ordners abgelegt, wandern sie in diesen Ordner."}
          </p>
        )}
        {inhalt.length === 0 && fertigGeladen && (ordner || sortMode || tiles.length > 0) && (
          <p className="ui-leer kt-leer">
            {ordner ? "Dieser Ordner ist leer." : "Auf dieser Seite steht noch nichts."}
            {sortMode ? "" : " Über „Anpassen“ lassen sich Kacheln hinzufügen."}
          </p>
        )}
        {inhalt.length > 0 && (
          <SortableGrid
            key={ordner?.id ?? "oben"}
            bereich={ordner ? `folder_${ordner.id}` : BEREICH}
            className="kt-raster"
            items={inhalt}
            sortMode={sortMode}
          />
        )}
      </section>
    );
  };

  const [links, rechts] = SEITEN.map(bereich);

  return (
    <>
      {sortMode && (
        <KachelPersonen
          kachelStand={stand}
          fuer={kachelFuer()}
          onFuer={wechsle}
          onNeu={() => {
            vergissOrder();
            loadTiles();
          }}
        />
      )}
      <Startseite links={links} mitte={mitte} rechts={rechts} />
      {addOpen && (
        <KachelHinzufuegen
          rules={[...rules.values()]}
          switchables={switchables}
          hueDevs={hueDevs}
          ccuDevs={ccuDevs}
          alarmQuellen={alarmQuellen}
          klimaDevs={klimaDevs}
          geraete={geraete}
          valloxDevs={valloxDevs}
          prusaDevs={prusaDevs}
          airDevs={airDevs}
          evccDevs={evccDevs}
          fuelDevs={fuelDevs}
          brennstoff={brennstoff}
          auftraege={sauger?.auftraege ?? []}
          wps={wpLive?.vorhanden ? [wpLive, ...(wpLive.weitere ?? [])] : []}
          onAdd={(t) =>
            addOpen.ordner ? kachelHinzufuegenInOrdner(t, addOpen.ordner) : kachelHinzufuegen(t, addOpen.seite)
          }
          onClose={() => setAddOpen(null)}
        />
      )}
      {urlaubDialog && urlaub && <UrlaubDialog urlaub={urlaub} onZu={urlaubZu} onFertig={setUrlaub} />}
      {klima?.sourceId && (
        <KlimaDialog
          geraet={klimaDevs.find((x) => x.sourceId === klima.sourceId)}
          name={klima.name}
          onSetzen={(f, v) => setzeKlima(klima.sourceId!, f, v)}
          onZu={() => setMehrOffen(null)}
        />
      )}
      {szene && (
        <SzenenEditor
          key={szene.id}
          tile={szene}
          switchables={switchables}
          hueDevs={hueDevs}
          ccuDevs={ccuDevs}
          alarmQuellen={alarmQuellen}
          onSave={(actions, name) => {
            saveTiles(tiles.map((x) => (x.id === szene.id ? { ...x, actions, name } : x)));
            setSceneEdit(null);
          }}
          onClose={() => setSceneEdit(null)}
        />
      )}
    </>
  );
}

const KLIMA_MODUS: Array<[string, string]> = [
  ["AUTO", "Automatik"],
  ["HEAT", "Heizen"],
  ["COOL", "Kühlen"],
  ["DRY", "Trocknen"],
  ["FAN_ONLY", "Lüften"],
];

const KLIMA_LUEFTER: Array<[string, string]> = [
  ["AUTO", "Automatik"],
  ["QUIET", "Leise"],
  ["1", "Stufe 1"],
  ["2", "Stufe 2"],
  ["3", "Stufe 3"],
  ["4", "Stufe 4"],
];

const KLIMA_LAMELLE: Array<[string, string]> = [
  ["AUTO", "Automatik"],
  ["SWING", "Schwenken"],
  ["1", "1"],
  ["2", "2"],
  ["3", "3"],
  ["4", "4"],
  ["5", "5"],
];

// Betriebsart, Lüfter und Lamelle einer Klimaanlage. Jede Auswahl wird sofort gesendet.
function KlimaDialog({
  geraet,
  name,
  onSetzen,
  onZu,
}: {
  geraet: any;
  name?: string;
  onSetzen: (feld: string, wert: string) => void;
  onZu: () => void;
}) {
  const [lokal, setLokal] = useState<Record<string, string>>({});
  const feld = (label: string, feldname: string, opt: Array<[string, string]>) => {
    const feldwert = lokal[feldname] ?? String(geraet?.[feldname] ?? opt[0][0]).toUpperCase();
    return (
      <WahlFeld
        label={label}
        breit
        wert={feldwert}
        onChange={(v) => {
          setLokal({ ...lokal, [feldname]: v });
          onSetzen(feldname, v);
        }}
        optionen={opt.some(([v]) => v === feldwert) ? opt : [[feldwert, feldwert], ...opt]}
      />
    );
  };

  return (
    <Dialog
      titel={name || geraet?.label || "Klimaanlage"}
      onZu={onZu}
      fuss={
        <button type="button" className="ui-btn haupt" onClick={onZu}>
          Fertig
        </button>
      }
    >
      <Formular>
        {feld("Betriebsart", "mode", KLIMA_MODUS)}
        {feld("Lüfter", "fan", KLIMA_LUEFTER)}
        {feld("Lamelle", "vane", KLIMA_LAMELLE)}
      </Formular>
    </Dialog>
  );
}
