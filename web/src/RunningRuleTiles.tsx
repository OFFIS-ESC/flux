// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Generisches Kachel-System der Übersicht. Eine Kachel hat einen Typ und ein Ziel.
// Der Typ (rule, shelly, hue, klima, wp, scene, link, …) bestimmt Aussehen und Bedienung,
// das Ziel nennt die Regel, Quelle oder Seite.

import { ARTFARBE, ARTNAME, aktiv, type Stand as SaugerStand } from "./sauger/daten";
import { ladestand, type FahrzeugKurz } from "./ladestand";
import { befehl } from "./wpSteuerung";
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
} from "./SortableGrid";
import { KachelPersonen, type KachelStand } from "./KachelPersonen";
import { Startseite } from "./Startseite";
import { SEITEN, andere, seitenVon, type Seitenname } from "./startseiten";
import { nf } from "./chartUtils";
import { Dialog, Kachel, KachelBalken, KachelKnopf, KachelWahl, KachelWert, KachelWerte } from "./KachelTeile";
import { KachelHinzufuegen, SzenenEditor } from "./KachelDialoge";
import { Regler, Schalter, Schrittwahl, Symbol, type SymbolName } from "./ui/Bausteine";
import { Formular, WahlFeld } from "./ui/Formular";
import { WAERME_FARBEN, WP_FARBEN } from "./ui/farben";
import type { BrennstoffLive } from "./types";
import { darf } from "./rechte";
import { darfUrlaub, UrlaubDialog, urlaubText, type Urlaub } from "./UrlaubPage";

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
  const r0 = parseInt(hex.slice(1, 3), 16) / 255;
  const g0 = parseInt(hex.slice(3, 5), 16) / 255;
  const b0 = parseInt(hex.slice(5, 7), 16) / 255;
  const inv = (c: number) => (c > 0.04045 ? Math.pow((c + 0.055) / 1.055, 2.4) : c / 12.92);
  const r = inv(r0);
  const g = inv(g0);
  const b = inv(b0);
  const X = r * 0.664511 + g * 0.154324 + b * 0.162028;
  const Y = r * 0.283881 + g * 0.668433 + b * 0.047685;
  const Z = r * 0.000088 + g * 0.07231 + b * 0.986039;
  const s = X + Y + Z;
  if (s <= 0) return { x: 0.3127, y: 0.329 };
  return { x: +(X / s).toFixed(4), y: +(Y / s).toFixed(4) };
}

// CIE xy -> RGB(hex) für die Anzeige der aktuellen Lampenfarbe im Farbwähler.
function xyToHex(x: number, y: number): string {
  if (y <= 0) return "#ffffff";
  const z = 1 - x - y;
  const Y = 1;
  const X = (Y / y) * x;
  const Z = (Y / y) * z;
  let r = X * 1.656492 - Y * 0.354851 - Z * 0.255038;
  let g = -X * 0.707196 + Y * 1.655397 + Z * 0.036152;
  let b = X * 0.051713 - Y * 0.121364 + Z * 1.01153;
  const gamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
  r = gamma(r);
  g = gamma(g);
  b = gamma(b);
  const m = Math.max(r, g, b, 1);
  r /= m;
  g /= m;
  b /= m;
  const h = (c: number) =>
    Math.max(0, Math.min(255, Math.round(c * 255)))
      .toString(16)
      .padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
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
      .then(([d, f]) => {
        if (wer !== kachelFuer()) return;
        if (!d?.ok && wer) {
          setzeKachelFuer("");
          return loadTiles();
        }
        if (d?.ok && Array.isArray(d.tiles)) {
          setTiles(d.tiles);
          setStand({ eigene: d.eigene === true, persoenlich: d.persoenlich === true, personen: d.personen ?? [] });
        }
        if (f?.ok) setFolders(Array.isArray(f.folders?.[BEREICH]) ? f.folders[BEREICH] : []);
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
    ])
      .then(([all, running, sw, state, hue, ccu, klima, vallox, prusa, air, evcc, fuel, wp, url, sr, auto]: any[]) => {
        const runById = new Map((running ?? []).map((r: any) => [r.id, r]));
        const rm = new Map<string, RunningRule>();
        for (const r of all ?? []) {
          const run: any = runById.get(r.id);
          rm.set(r.id, { id: r.id, name: r.name, enabled: r.enabled === true, startedAt: run ? run.startedAt : null });
        }
        setRules(rm);
        setSwitchables(sw ?? []);
        const ss = new Map<string, boolean | null>();
        for (const s of state?.sources ?? []) {
          if (s.switchState != null || s.switchable) ss.set(s.key ?? s.id, s.switchState ?? null);
        }
        setSwitchStates(ss);
        if (hue?.ok) setHueDevs(hue.devices ?? []);
        if (ccu?.ok) {
          setCcuDevs(ccu.devices ?? []);
          if (ccu.alarm) setAlarmQuellen(Object.keys(ccu.alarm).map((id) => ({ id, modus: ccu.alarm[id].modus })));
        }
        if (klima?.ok) setKlimaDevs(klima.devices ?? []);
        if (vallox?.ok) setValloxDevs(vallox.devices ?? []);
        if (prusa?.ok) setPrusaDevs(prusa.devices ?? []);
        if (air?.ok) setAirDevs(air.devices ?? []);
        if (evcc?.ok) setEvccDevs(evcc.devices ?? []);
        if (fuel?.ok) setFuelDevs(fuel.devices ?? []);
        if (Array.isArray(state?.brennstoff)) setBrennstoff(state.brennstoff);
        if (wp?.ok) setWpLive(wp);
        if (url?.ok) setUrlaub(url);
        if (sr?.ok) setSauger(sr);
        if (auto?.ok) setFahrzeuge(auto.devices ?? []);
      })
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
    for (const a of actions) {
      if (a.art === "shelly" && a.sourceId) {
        schalteShelly(a.sourceId, a.on === true, a.channel);
      } else if (a.art === "hue" && a.sourceId && a.serviceId) {
        schalteHue(a.sourceId, a.serviceId, a.on === true);
      } else if (a.art === "hmGroup" && a.sourceId && a.iseId) {
        schalteHm(
          a.sourceId,
          a.iseId,
          a.shutter === "up" ? 0 : a.shutter === "down" ? 100 : a.shutter === "stop" ? "stop" : a.on === true,
        );
      } else if (a.art === "alarm" && a.sourceId && a.alarmModus) {
        setzeAlarm(a.sourceId, a.alarmModus);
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
  function ordnerErstellen(eltern: string | null, s: Seitenname) {
    const name = window.prompt("Name des neuen Ordners:", "Neuer Ordner");
    if (!name) return;
    const n = fest();
    saveTiles(n.tiles);
    saveFolders([
      ...n.folders,
      {
        id: `folder_${Date.now()}`,
        name: name.slice(0, 60),
        tiles: [],
        parent: eltern,
        ...(eltern ? {} : { seite: s }),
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
    const f = folders.find((x) => x.id === fid);
    if (!f) return;
    const unter = folders.filter((x) => x.parent === fid).length;
    const frage =
      f.tiles.length > 0 || unter > 0
        ? "Ordner löschen? Enthaltene Kacheln und Unterordner rücken eine Ebene höher."
        : "Ordner löschen?";
    if (!window.confirm(frage)) return;
    const ziel = f.parent ?? null;
    const s = ordnerSeite(fid);
    const alles = fest();
    if (ziel == null) saveTiles(alles.tiles.map((t) => (f.tiles.includes(t.id) ? { ...t, seite: s } : t)));
    let next = alles.folders
      .filter((x) => x.id !== fid)
      .map((x) => (x.parent === fid ? { ...x, parent: ziel, ...(ziel == null ? { seite: s } : {}) } : x));
    if (ziel != null && f.tiles.length) {
      next = next.map((x) => (x.id === ziel ? { ...x, tiles: [...x.tiles, ...f.tiles] } : x));
    }
    saveFolders(next);
    if (openFolder === fid) setOpenFolder(ziel);
  }

  // Ordner in einen anderen Ordner (zielId) oder auf die oberste Ebene (null) verschieben.
  function ordnerVerschieben(fid: string, zielId: string | null) {
    if (zielId != null && istNachfahreVon(zielId, fid)) return; // würde Zyklus erzeugen
    const f = folders.find((x) => x.id === fid);
    if (!f || (f.parent ?? null) === zielId) return;
    const n = fest();
    saveTiles(n.tiles);
    saveFolders(
      n.folders.map((x) =>
        x.id === fid ? { ...x, parent: zielId, ...(zielId == null ? { seite: ordnerSeite(fid) } : {}) } : x,
      ),
    );
  }

  function kachelInOrdner(tileId: string, fid: string) {
    const n = fest();
    saveTiles(n.tiles);
    saveFolders(
      n.folders.map((f) => {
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
  const kachelAn = (t: OverviewTile): boolean => {
    if (t.typ === "urlaub") return urlaub?.zustand === "laeuft";
    if (t.typ === "rule") return rules.get(t.ruleId ?? "")?.startedAt != null;
    if (t.typ === "shelly") return switchStates.get(t.sourceId ?? "") === true;
    if (t.typ === "hue") return hueDevs.find((x) => x.serviceId === t.serviceId)?.on === true;
    if (t.typ === "hmGroup") return ccuDevs.find((x) => x.id === t.iseId)?.wert === true;
    if (t.typ === "klima") return klimaDevs.find((x) => x.sourceId === t.sourceId)?.power === true;
    if (t.typ === "vallox") return valloxDevs.find((x) => x.sourceId === t.sourceId)?.on === true;
    if (t.typ === "evcc") return evccDevs.find((x) => x.sourceId === t.sourceId)?.charging === true;
    if (t.typ === "sauger") return saugerLage(t).laeuft.length > 0;
    if (t.typ === "prusa") return prusaDevs.find((x) => x.sourceId === t.sourceId)?.jobAktiv === true;
    return false;
  };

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
  const artSymbol = (t: OverviewTile): SymbolName => {
    if (t.typ === "hmGroup") {
      const d = ccuDevs.find((x) => x.id === t.iseId);
      if (d?.kind === "shutter") return "rollladen";
      if (d?.kind === "lock") return "schloss";
      if (["temperature", "humidity", "climate", "valve"].includes(d?.kind ?? "")) return "waerme";
      return "stecker";
    }

    if (t.typ === "link") return t.linkUrl ? "verweis" : "seite";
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
    )[t.typ];
  };

  // Beim Anpassen ersetzen diese Knöpfe die Bedienelemente der Kachel. So lässt
  // sich beim Verschieben nichts versehentlich schalten.
  const seitenKnopf = (id: string) => {
    const s = seiten.get(id);
    return (
      s && (
        <KachelKnopf
          symbol={s === "links" ? "nachrechts" : "nachlinks"}
          label={`Auf die ${s === "links" ? "rechte" : "linke"} Seite`}
          onClick={() => aufSeite(id, andere(s))}
        />
      )
    );
  };

  const werkzeug = (t: OverviewTile) => (
    <>
      {seitenKnopf(t.id)}
      {t.typ === "scene" && <KachelKnopf symbol="stift" label="Szene bearbeiten" onClick={() => setSceneEdit(t.id)} />}
      {!seiten.has(t.id) && (
        <KachelKnopf
          symbol="hoch"
          label="Aus dem Ordner nehmen, eine Ebene höher"
          onClick={() => kachelAusOrdner(t.id)}
        />
      )}
      <KachelKnopf symbol="schliessen" label="Kachel entfernen" onClick={() => kachelEntfernen(t.id)} />
    </>
  );

  // Kachel mit Link auf eine Seite von FLUX oder eine fremde Adresse.
  function kachelLink(t: OverviewTile, bau: Bau) {
    const extern = !!t.linkUrl;
    const name = t.linkLabel || t.name || (extern ? "Link" : "Seite");
    const host = (() => {
      try {
        return new URL(t.linkUrl ?? "").hostname.replace(/^www\./, "");
      } catch {
        return "Externer Link";
      }
    })();

    return bau({
      symbol: extern ? "verweis" : "seite",
      zeichen: t.linkIcon,
      farbe: "#5a7fa5",
      name,
      neben: extern ? host : "Seite öffnen",
      rechts: (
        <span className="kt-pfeil">
          <Symbol name="rechts" groesse={18} />
        </span>
      ),
      ziel: { href: extern ? t.linkUrl : `#/${t.linkRoute ?? ""}`, extern, label: `${name} öffnen` },
    });
  }

  // Kachel zum Starten und Beenden einer Regel.
  function kachelRegel(t: OverviewTile, fehler: Fehler, bau: Bau) {
    const r = rules.get(t.ruleId!);
    if (!r) return fehler("Regel entfernt");
    const laeuft = r.startedAt != null;
    return bau({
      symbol: "regel",
      farbe: "#4b7d12",
      an: laeuft,
      name: t.name || r.name,
      neben: laeuft ? `läuft seit ${fmtTime(r.startedAt)} Uhr` : r.enabled ? "bereit" : "startet nur von Hand",
      rechts: (
        <KachelKnopf
          symbol={laeuft ? "stopp" : "spielen"}
          label={`${t.name || r.name} ${laeuft ? "stoppen" : "starten"}`}
          aktiv={laeuft}
          onClick={() => triggerRule(r.id, !laeuft)}
        />
      ),
    });
  }

  // Kachel für ein schaltbares Gerät.
  function kachelSchalter(t: OverviewTile, bau: Bau) {
    const zustand = switchStates.get(t.sourceId!) ?? null;
    const name = t.name || switchables.find((s) => s.id === t.sourceId)?.label || "Schalter";
    return bau({
      symbol: "stecker",
      farbe: "#b27400",
      an: zustand === true,
      name,
      neben: zustand == null ? "Zustand unbekannt" : zustand ? "Ein" : "Aus",
      rechts: <Schalter an={zustand} label={name} onChange={(v) => schalteShelly(t.sourceId!, v, t.channel)} />,
    });
  }

  // Kachel für eine Leuchte, mit Helligkeit und Farbe.
  function kachelLeuchte(t: OverviewTile, bau: Bau) {
    const d = hueDevs.find((x) => x.serviceId === t.serviceId);
    const an = d?.on === true;
    const name = t.name || d?.name || "Leuchte";
    const hell = Math.round(d?.brightness ?? 100);
    return bau({
      symbol: "lampe",
      farbe: "#c98a00",
      an,
      name,
      neben: d ? (an ? "Ein" : "Aus") : "Zustand unbekannt",
      rechts: <Schalter an={d ? an : null} label={name} onChange={(v) => schalteHue(t.sourceId!, t.serviceId!, v)} />,
      inhalt: an && (d?.hatDimmen || d?.hatFarbe) && (
        <div className="kt-licht">
          {d?.hatDimmen && (
            <Regler label="Helligkeit" wert={hell} min={1} onSenden={(v) => dimmeHue(t.sourceId!, t.serviceId!, v)} />
          )}
          {d?.hatFarbe && (
            <input
              type="color"
              className="kt-farbe"
              title="Lichtfarbe"
              aria-label={`Lichtfarbe ${name}`}
              value={d?.colorX != null && d?.colorY != null ? xyToHex(d.colorX, d.colorY) : "#ffffff"}
              onChange={(e) => {
                const { x, y } = hexToXy(e.target.value);
                faerbeHue(t.sourceId!, t.serviceId!, x, y);
              }}
            />
          )}
        </div>
      ),
    });
  }

  // Kachel für ein Gerät der Zentrale: Schloss, Messwert, Rollladen oder Schalter.
  function kachelZentrale(t: OverviewTile, bau: Bau) {
    const d = ccuDevs.find((x) => x.id === t.iseId);
    const senden = (w: boolean | number | string) => schalteHm(t.sourceId!, t.iseId!, w);
    // Türschloss: Zustand und Verriegeln/Entriegeln/Öffnen statt Ein/Aus.
    if (d?.kind === "lock" || d?.datapoint === "lockState") {
      const st = typeof d?.wert === "string" ? d.wert.toUpperCase() : "NONE";
      const texte: Record<string, string> = {
        LOCKED: "verriegelt",
        UNLOCKED: "entriegelt",
        OPEN: "offen",
        JAMMED: "klemmt",
      };

      const wenn = (ziel: string) => () => {
        if (st !== ziel) senden(ziel);
      };

      return bau({
        symbol: st === "LOCKED" ? "schloss" : st === "OPEN" ? "tuer" : "schlossauf",
        farbe: st === "JAMMED" ? "#b3261e" : "#1a7fb5",
        an: st !== "LOCKED" && st !== "NONE",
        name: t.name || d?.name || "Türschloss",
        neben:
          st === "JAMMED" ? (
            <span className="ui-schlecht">klemmt, bitte prüfen</span>
          ) : (
            (texte[st] ?? "Zustand unbekannt")
          ),
        inhalt: (
          <KachelWahl
            label="Türschloss"
            knoepfe={[
              { symbol: "schloss", label: "Verriegeln", aktiv: st === "LOCKED", onClick: wenn("LOCKED") },
              { symbol: "schlossauf", label: "Entriegeln", aktiv: st === "UNLOCKED", onClick: wenn("UNLOCKED") },
              {
                symbol: "tuer",
                label: "Öffnen",
                aktiv: st === "OPEN",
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

    const istRollladen = d?.kind === "shutter";
    // Sensor-Gerät (Temperatur/Feuchte)? Dann Messwerte statt Schalter zeigen.
    if (
      d &&
      !istRollladen &&
      (["temperature", "humidity"].includes(d.kind) ||
        ["actualTemperature", "humidity", "setPointTemperature", "valvePosition"].includes(d.datapoint))
    ) {
      // Alle Datenpunkte desselben Geräts sammeln (gleiche deviceId = id vor ":").
      const devId = String(t.iseId).split(":")[0];
      const val = (dp: string) => ccuDevs.find((p) => String(p.id).split(":")[0] === devId && p.datapoint === dp)?.wert;
      const temp = val("actualTemperature");
      const feuchte = val("humidity");
      return bau({
        symbol: "waerme",
        farbe: "#d9622b",
        name: d.room || t.name || "Sensor",
        neben: feuchte != null ? `${feuchte} % Luftfeuchte` : "Temperatur",
        rechts:
          temp != null ? <KachelWert wert={typeof temp === "number" ? nf(temp, 1) : temp} einheit="°C" /> : undefined,
      });
    }

    const name = t.name || d?.name || "Homematic";
    if (istRollladen) {
      const pos = typeof d?.wert === "number" ? d.wert : null; // 0 = offen, 100 = geschlossen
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

    const an = d?.wert === true;
    return bau({
      symbol: "stecker",
      farbe: "#b27400",
      an,
      name,
      neben: d ? (an ? "Ein" : "Aus") : "Zustand unbekannt",
      rechts: <Schalter an={d ? an : null} label={name} onChange={(v) => senden(v)} />,
    });
  }

  // Kachel der Alarmanlage.
  function kachelAlarmanlage(t: OverviewTile, bau: Bau) {
    const modus = alarmQuellen.find((x) => x.id === t.sourceId)?.modus ?? "?";
    const texte: Record<string, string> = {
      vollschutz: "Vollschutz",
      anwesenheit: "Anwesenheit",
      unscharf: "unscharf",
    };

    return bau({
      symbol: "schild",
      farbe: "#b3261e",
      an: modus === "vollschutz" || modus === "anwesenheit",
      name: t.name || "Alarmanlage",
      neben: texte[modus] ?? "Zustand unbekannt",
      inhalt: (
        <KachelWahl
          label="Alarmanlage"
          knoepfe={[
            {
              symbol: "schlossauf",
              label: "Unscharf",
              aktiv: modus === "unscharf",
              onClick: () => setzeAlarm(t.sourceId!, "unscharf"),
            },
            {
              symbol: "haus",
              label: "Anwesenheit",
              aktiv: modus === "anwesenheit",
              onClick: () => setzeAlarm(t.sourceId!, "anwesenheit"),
            },
            {
              symbol: "schild",
              label: "Vollschutz",
              aktiv: modus === "vollschutz",
              onClick: () => setzeAlarm(t.sourceId!, "vollschutz"),
            },
          ]}
        />
      ),
    });
  }

  // Kachel für den Urlaubsmodus.
  function kachelUrlaub(bau: Bau, t: OverviewTile) {
    const an = urlaub != null && urlaub.zustand !== "aus";
    const n = urlaub?.meldungen.length ?? 0;
    return bau({
      symbol: "koffer",
      farbe: "#17806c",
      an: urlaub?.zustand === "laeuft",
      name: t.name || "Urlaubsmodus",
      neben: urlaub ? urlaubText(urlaub) : "Zustand unbekannt",
      rechts: (
        <>
          {an && darfUrlaub() && (
            <KachelKnopf symbol="einstellen" label="Zeitraum ändern" onClick={() => setUrlaubDialog(true)} />
          )}
          <Schalter
            an={urlaub ? an : null}
            disabled={!urlaub || !darfUrlaub()}
            label="Urlaubsmodus"
            onChange={(v) =>
              v ? setUrlaubDialog(true) : schicke("api/urlaub/schalten", { an: false }, "Urlaubsmodus", 0)
            }
          />
        </>
      ),
      inhalt: n > 0 && (
        <a className="ui-schlecht" href="#/urlaub">
          {n === 1 ? urlaub!.meldungen[0].name : `${n} Meldungen`}
        </a>
      ),
    });
  }

  // Kachel für eine Szene, die mehrere Geräte schaltet.
  function kachelSzene(t: OverviewTile, bau: Bau) {
    const n = t.actions?.length ?? 0;
    return bau({
      symbol: "szene",
      farbe: "#7a5cc4",
      name: t.name || "Szene",
      neben: n === 0 ? "noch ohne Aktionen" : `${n} ${n === 1 ? "Aktion" : "Aktionen"}`,
      rechts: (
        <KachelKnopf
          symbol="spielen"
          label={`${t.name || "Szene"} ausführen`}
          onClick={() => fuehreSzeneAus(t.actions ?? [])}
        />
      ),
    });
  }

  // Kachel einer Klimaanlage.
  function kachelKlima(t: OverviewTile, bau: Bau) {
    const d = klimaDevs.find((x) => x.sourceId === t.sourceId);
    const an = d?.power === true;
    const name = t.name || d?.label || "Klimaanlage";
    const modus = String(d?.mode ?? "").toUpperCase();
    const raum = d?.roomTemp != null ? `Raum ${nf(d.roomTemp, 1)} °C` : null;
    return bau({
      symbol: modus === "HEAT" ? "flamme" : "flocke",
      farbe: modus === "HEAT" ? "#d9622b" : "#1a8fc4",
      an,
      name,
      neben: [an ? (KLIMA_MODUS.find(([v]) => v === modus)?.[1] ?? "Ein") : d ? "Aus" : "Zustand unbekannt", raum]
        .filter(Boolean)
        .join(", "),
      rechts: (
        <>
          {an && <KachelKnopf symbol="einstellen" label="Weitere Einstellungen" onClick={() => setMehrOffen(t.id)} />}
          <Schalter an={d ? an : null} label={name} onChange={(v) => setzeKlima(t.sourceId!, "power", v)} />
        </>
      ),
      inhalt: an && d?.temp != null && (
        <Schrittwahl
          label="Ziel"
          wert={Math.round(d.temp)}
          einheit="°C"
          min={16}
          max={31}
          onSenden={(v) => setzeKlima(t.sourceId!, "temp", v)}
        />
      ),
    });
  }

  // Kachel der Lüftungsanlage.
  function kachelLueftung(t: OverviewTile, bau: Bau) {
    const d = valloxDevs.find((x) => x.sourceId === t.sourceId);
    const an = d?.on === true;
    const name = t.name || d?.label || "Lüftung";
    return bau({
      symbol: "luefter",
      farbe: "#17806c",
      an,
      name,
      neben: d ? (an ? "Ein" : "Aus") : "Zustand unbekannt",
      rechts: <Schalter an={d ? an : null} label={name} onChange={(v) => setzeVallox(t.sourceId!, "power", v)} />,
      inhalt: an && d?.speed != null && (
        <Schrittwahl
          label="Stufe"
          wert={d.speed}
          einheit=""
          min={1}
          max={8}
          onSenden={(v) => setzeVallox(t.sourceId!, "speed", v)}
        />
      ),
    });
  }

  // Kachel der Wallbox.
  function kachelWallbox(t: OverviewTile, bau: Bau) {
    const d = evccDevs.find((x) => x.sourceId === t.sourceId);
    const laedt = d?.charging === true;
    const stand = ladestand(d, evccDevs.length, fahrzeuge);
    const soc = stand.soc != null ? Math.round(stand.soc) : null;
    const limit = stand.ziel;
    const kw = d?.chargePower != null && d.chargePower > 0 ? `${nf(d.chargePower / 1000, 1)} kW` : null;
    const sek = laedt && d.chargeRemainingDuration > 0 ? d.chargeRemainingDuration : null;
    const zeilen: Array<[string, string]> = [];
    if (limit != null) zeilen.push(["Ziel", `${nf(limit, 0)} %`]);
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
      zeilen.push(["Reichweite", `${nf(stand.reichweite, 0)} km`]);
    }

    return bau({
      symbol: "auto",
      farbe: "#2b8a3e",
      an: laedt,
      name: t.name || d?.label || "Elektroauto",
      neben: !d?.connected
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
  function kachelSprit(t: OverviewTile, bau: Bau) {
    const d = fuelDevs.find((x) => x.sourceId === t.sourceId);
    const sorte = t.fuelSorte ?? "e10";
    const preis = d?.[sorte];
    const cent = preis != null ? nf(preis, 3) : null;
    return bau({
      symbol: "zapfsaeule",
      farbe: "#8e6fb0",
      name: t.name || d?.label || "Tankstelle",
      neben: `${{ e5: "Super E5", e10: "Super E10", diesel: "Diesel" }[sorte]}${d?.status === "closed" ? ", geschlossen" : ""}`,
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
  function kachelBrennstoff(t: OverviewTile, fehler: Fehler, bau: Bau) {
    const d = brennstoff.find((x) => x.id === t.sourceId);
    if (!d) return fehler("Kein Brennstoffzähler");
    const zeilen: Array<[string, string]> = [];
    if (d.heuteKosten != null) zeilen.push(["Kosten heute", `${nf(d.heuteKosten, 2)} €`]);
    if (d.vorrat != null) zeilen.push(["Vorrat", `${nf(d.vorrat, 0)} ${d.einheit}`]);
    if (d.reichweiteTage != null) {
      zeilen.push(["reicht noch", `${d.reichweiteTage} ${d.reichweiteTage === 1 ? "Tag" : "Tage"}`]);
    }

    return bau({
      symbol: "flamme",
      farbe: WAERME_FARBEN[d.art] ?? WAERME_FARBEN.sonstig,
      an: (d.kw ?? 0) > 0,
      name: t.name || d.label,
      neben:
        d.kw != null ? (d.kw > 0 ? `läuft mit ${nf(d.kw, 1)} kW` : "aus") : d.heuteMenge != null ? "heute" : undefined,
      rechts: d.heuteMenge != null ? <KachelWert wert={nf(d.heuteMenge, 1)} einheit={d.einheit} /> : undefined,
      inhalt: zeilen.length > 0 && <KachelWerte zeilen={zeilen} />,
    });
  }

  // Kachel für einen Reinigungsauftrag.
  function kachelSauger(t: OverviewTile, fehler: Fehler, bau: Bau) {
    const { a, laeuft, wartet, robos } = saugerLage(t);
    if (!a) return fehler("Kein Reinigungsauftrag");
    const alle = (befehlName: string) =>
      laeuft.forEach((x) => schicke("api/sauger/befehl", { id: x.id, befehl: befehlName }, x.label));
    const pausiert = laeuft.length > 0 && laeuft.every((x) => x.lage === "pausiert");
    const stoerung = robos.find((x) => x.fehler);
    const m2 = laeuft.reduce((n, x) => n + (x.m2 ?? 0), 0);
    return bau({
      symbol: "sauger",
      farbe: ARTFARBE[a.art],
      an: laeuft.length > 0,
      name: t.name || a.name,
      neben: laeuft.length
        ? `${pausiert ? "Pausiert" : laeuft[0].text}${m2 ? `, ${nf(m2, 0)} m²` : ""}`
        : wartet
          ? "startet danach"
          : stoerung
            ? stoerung.fehler!
            : ARTNAME[a.art],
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
          label={`${a.name} starten`}
          onClick={() => schicke("api/sauger/reinigen", { auftrag: a.id, warten: true }, `„${a.name}“`, 3000)}
        />
      ),
    });
  }

  // Kachel des 3D-Druckers.
  function kachelDrucker(t: OverviewTile, bau: Bau) {
    const d = prusaDevs.find((x) => x.sourceId === t.sourceId);
    const druckt = d?.jobAktiv === true;
    const prozent = d?.jobFortschritt != null ? Math.round(d.jobFortschritt) : null;
    const rest = d?.jobRestzeitSek != null ? `noch ${dauer(Math.round(d.jobRestzeitSek / 60))}` : null;
    const name = t.name || d?.label || "3D-Drucker";
    return bau({
      symbol: "drucker",
      farbe: "#c2600a",
      an: druckt,
      name,
      neben: druckt
        ? [prozent != null ? `${prozent} %` : null, rest].filter(Boolean).join(", ") || "druckt"
        : d?.state || (d?.switchState === true ? "Ein" : "Aus"),
      rechts: d?.switchSourceId ? (
        <Schalter
          an={d.switchState ?? null}
          label={`Steckdose ${name}`}
          onChange={(v) => schalteShelly(d.switchSourceId, v)}
        />
      ) : undefined,
      inhalt: druckt && prozent != null && <KachelBalken wert={prozent} label={`Fortschritt ${prozent} %`} />,
    });
  }

  // Kachel des Luftsensors.
  function kachelLuft(t: OverviewTile, bau: Bau) {
    const d = airDevs.find((x) => x.sourceId === t.sourceId);
    const zeilen: Array<[string, string]> = [];
    if (d?.pm25 != null) zeilen.push(["PM2,5", `${nf(d.pm25, 1)} µg/m³`]);
    if (d?.pm10 != null) zeilen.push(["PM10", `${nf(d.pm10, 1)} µg/m³`]);
    return bau({
      symbol: "luft",
      farbe: "#4a7f9c",
      name: t.name || d?.label || "Luftsensor",
      neben: zeilen.length ? "Feinstaub" : d ? undefined : "keine Daten",
      rechts: d?.temperature != null ? <KachelWert wert={nf(d.temperature, 1)} einheit="°C" /> : undefined,
      inhalt: zeilen.length > 0 && <KachelWerte zeilen={zeilen} />,
    });
  }

  // Kachel der Wärmepumpe.
  function kachelWaermepumpe(t: OverviewTile, fehler: Fehler, bau: Bau) {
    const w = t.sourceId ? [wpLive, ...(wpLive?.weitere ?? [])].find((x) => x?.id === t.sourceId) : wpLive;
    if (!w || !w.vorhanden) return fehler("Keine Wärmepumpe");
    const arten: Record<string, { symbol: SymbolName; l: string; farbe: string }> = {
      heizen: { symbol: "flamme", l: "Heizbetrieb", farbe: WP_FARBEN.heizen },
      warmwasser: { symbol: "tropfen", l: "Warmwasser", farbe: WP_FARBEN.warmwasserText },
      enteisung: { symbol: "flocke", l: "Enteisung", farbe: "#4aa0c8" },
      kuehlen: { symbol: "flocke", l: "Kühlen", farbe: "#1a8fc4" },
      aus: { symbol: "pause", l: "Bereitschaft", farbe: "#5c6f78" },
    };

    const a = arten[w.modus] ?? arten.aus;
    const grad = (v: number | null) => (v != null ? nf(v, 1) : "–");
    return bau({
      symbol: a.symbol,
      farbe: a.farbe,
      an: w.laeuft === true,
      name: t.name || w.label || "Wärmepumpe",
      neben: w.aktuell === false ? "keine aktuellen Daten" : a.l,
      rechts:
        w.aktuell !== false && w.waermeW != null ? (
          <KachelWert wert={nf(w.waermeW / 1000, 1)} einheit="kW" />
        ) : undefined,
      inhalt: w.aktuell !== false && (
        <KachelWerte
          zeilen={[
            ["Strom", w.elektrischW != null ? `${nf(Math.round(w.elektrischW))} W` : "–"],
            ["Vorlauf", `${grad(w.vorlaufC)} °C`],
            ["Rücklauf", `${grad(w.ruecklaufC)} °C`],
          ]}
        />
      ),
    });
  }

  // Eine Kachel als Node bauen (je nach Typ).
  const tileNode = (t: OverviewTile) => {
    const bau = ({ inhalt, ...k }: Teile) =>
      sortMode ? <Kachel {...k} ziel={undefined} rechts={werkzeug(t)} /> : <Kachel {...k}>{inhalt}</Kachel>;
    const fehler = (text: string) =>
      bau({ symbol: "fragezeichen", farbe: "#5c6f78", name: text, neben: "Über „Anpassen“ entfernen", fehlt: true });

    if (t.typ === "link") {
      return kachelLink(t, bau);
    }

    if (t.typ === "rule" && t.ruleId) {
      return kachelRegel(t, fehler, bau);
    }

    if (t.typ === "shelly" && t.sourceId) {
      return kachelSchalter(t, bau);
    }

    if (t.typ === "hue" && t.sourceId && t.serviceId) {
      return kachelLeuchte(t, bau);
    }

    if (t.typ === "hmGroup" && t.sourceId && t.iseId) {
      return kachelZentrale(t, bau);
    }

    if (t.typ === "alarm" && t.sourceId) {
      return kachelAlarmanlage(t, bau);
    }

    if (t.typ === "urlaub") {
      return kachelUrlaub(bau, t);
    }

    if (t.typ === "scene") {
      return kachelSzene(t, bau);
    }

    if (t.typ === "klima" && t.sourceId) {
      return kachelKlima(t, bau);
    }

    if (t.typ === "vallox" && t.sourceId) {
      return kachelLueftung(t, bau);
    }

    if (t.typ === "evcc" && t.sourceId) {
      return kachelWallbox(t, bau);
    }

    if (t.typ === "fuel" && t.sourceId) {
      return kachelSprit(t, bau);
    }

    if (t.typ === "brennstoff" && t.sourceId) {
      return kachelBrennstoff(t, fehler, bau);
    }

    if (t.typ === "sauger") {
      // Reinigungsauftrag: ein Tipp startet ihn, während der Fahrt lassen sich die beteiligten Roboter anhalten oder
      // zurückschicken.
      return kachelSauger(t, fehler, bau);
    }

    if (t.typ === "prusa" && t.sourceId) {
      return kachelDrucker(t, bau);
    }

    if (t.typ === "airSensor" && t.sourceId) {
      return kachelLuft(t, bau);
    }

    if (t.typ === "wp") {
      return kachelWaermepumpe(t, fehler, bau);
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
  const ordnerDrop = (f: TileFolder) => (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const tid =
      (() => {
        try {
          return e.dataTransfer.getData("text/plain");
        } catch {
          return "";
        }
      })() || dragTileRef.current;

    dragTileRef.current = null;
    if (!tid) return;
    if (tid.startsWith("F:")) {
      const cid = tid.slice(2);
      if (cid !== f.id) ordnerVerschieben(cid, f.id);
    } else {
      kachelInOrdner(tid, f.id);
    }
  };

  const ordnerTileNode = (f: TileFolder, imOrdner: boolean, elternEbene: string | null): SortableItem => {
    const unter = folders.filter((x) => x.parent === f.id).length;
    const n = f.tiles.length;
    const an = alleIn(f.id).filter(kachelAn).length;
    const arten = [...new Set(alleIn(f.id).map(artSymbol))].slice(0, 3);
    const neben = [
      `${n} ${n === 1 ? "Kachel" : "Kacheln"}`,
      unter > 0 ? `${unter} Ordner` : null,
      an > 0 ? `${an} an` : null,
    ]
      .filter(Boolean)
      .join(", ");

    return {
      id: `F:${f.id}`,
      node: (
        <Kachel
          symbol="ordner"
          farbe="#4f7a6a"
          name={f.name}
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
                    ordnerDrop(f)(e);
                  },
                }
              : undefined
          }
          ziel={
            sortMode ? undefined : { onClick: () => setOpenFolder(f.id), label: `Ordner ${f.name} öffnen, ${neben}` }
          }
          rechts={
            sortMode ? (
              <>
                {seitenKnopf(`F:${f.id}`)}
                {imOrdner && (
                  <KachelKnopf
                    symbol="hoch"
                    label="Ordner eine Ebene höher"
                    onClick={() => ordnerVerschieben(f.id, elternEbene)}
                  />
                )}
                <KachelKnopf symbol="rechts" label={`Ordner ${f.name} öffnen`} onClick={() => setOpenFolder(f.id)} />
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
  const bereich = (s: Seitenname) => {
    const ordner =
      openFolder != null && ordnerSeite(openFolder) === s ? (folders.find((x) => x.id === openFolder) ?? null) : null;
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
        : tiles.filter((t) => seiten.get(t.id) === s)
    ).map((t) => ({ id: t.id, node: tileNode(t) }));

    const ordnerHier = folders
      .filter((f) => (ordner ? f.parent === ordner.id : f.parent == null && seiten.get(`F:${f.id}`) === s))
      .map((f) => ordnerTileNode(f, ordner != null, ordner?.parent ?? null));
    const inhalt = [...ordnerHier, ...kacheln];
    if (!inhalt.length && !darfAnpassen) return null;
    const gezogen = (e: React.DragEvent) => {
      const id = dragTileRef.current;
      return sortMode && !ordner && !!id && seiten.has(id) && seiten.get(id) !== s ? (e.preventDefault(), id) : null;
    };

    return (
      <section
        className={`kt-bereich${zielSeite === s ? " ziel" : ""}`}
        aria-label={s === "links" ? "Linke Kacheln" : "Rechte Kacheln"}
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
          if (gezogen(e)) setZielSeite(s);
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
            aufSeite(id, s);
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
              {pfad.map((p, i) => (
                <span key={p.id}>
                  <Symbol name="rechts" groesse={14} />
                  {i === pfad.length - 1 ? (
                    <b aria-current="page">{p.name}</b>
                  ) : (
                    <button type="button" onClick={() => setOpenFolder(p.id)}>
                      {p.name}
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
                onClick={() => setAddOpen({ ordner: ordner?.id ?? null, seite: s })}
              >
                <Symbol name="plus" groesse={16} />
                Kachel
              </button>
              <button type="button" className="ui-btn" onClick={() => ordnerErstellen(ordner?.id ?? null, s)}>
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
              className={`ui-btn kt-anpassen ${s}${sortMode ? " haupt" : " kt-still"}`}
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
          k={stand}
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
      {urlaubDialog && urlaub && <UrlaubDialog u={urlaub} onZu={urlaubZu} onFertig={setUrlaub} />}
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
  const feld = (label: string, f: string, opt: Array<[string, string]>) => {
    const w = lokal[f] ?? String(geraet?.[f] ?? opt[0][0]).toUpperCase();
    return (
      <WahlFeld
        label={label}
        breit
        wert={w}
        onChange={(v) => {
          setLokal({ ...lokal, [f]: v });
          onSetzen(f, v);
        }}
        optionen={opt.some(([v]) => v === w) ? opt : [[w, w], ...opt]}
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
