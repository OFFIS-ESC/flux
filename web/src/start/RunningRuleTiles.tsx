// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Generisches Kachel-System der Übersicht. Eine Kachel hat einen Typ und ein Ziel.
// Der Typ (rule, shelly, hue, klima, wp, scene, link, …) bestimmt Aussehen und Bedienung,
// das Ziel nennt die Regel, Quelle oder Seite.

import { useEffect, useState, useCallback, useRef } from "react";
import { darf } from "../rahmen/rechte";
import { befehl } from "../rahmen/server";
import { UrlaubDialog } from "../regeln/UrlaubPage";
import { Symbol } from "../ui/Bausteine";
import { Formular, WahlFeld } from "../ui/Formular";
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
import { KachelHinzufuegen, SzenenEditor } from "./KachelDialoge";
import { KachelPersonen, type KachelStand } from "./KachelPersonen";
import { Dialog, Kachel, KachelKnopf } from "./KachelTeile";
import { Startseite } from "./Startseite";
import { useGeraeteStaende } from "./geraeteStaende";
import type { SceneAction, OverviewTile, TileFolder } from "./kachelTypen";
import { type KachelUmfeld, type Teile, zeichneKachel, kachelAn, artSymbol, KLIMA_MODUS } from "./kacheln";
import { SEITEN, andere, seitenVon, type Seitenname } from "./startseiten";

const BEREICH = "rules";

// Leiste über den Kacheln: Pfad im Ordner und die Knöpfe zum Anpassen.
function Kachelleiste({
  ordner,
  sortMode,
  setOpenFolder,
  pfad,
  setAddOpen,
  seite,
  ordnerErstellen,
  ordnerUmbenennen,
  ordnerLoeschen,
  darfAnpassen,
  fertig,
  setSortMode,
}: {
  ordner: TileFolder | null;
  sortMode: boolean;
  setOpenFolder: React.Dispatch<React.SetStateAction<string | null>>;
  pfad: TileFolder[];
  setAddOpen: React.Dispatch<React.SetStateAction<{ ordner: string | null; seite: Seitenname } | null>>;
  seite: Seitenname;
  ordnerErstellen: (eltern: string | null, seite: Seitenname) => void;
  ordnerUmbenennen: (fid: string) => void;
  ordnerLoeschen: (fid: string) => void;
  darfAnpassen: boolean;
  fertig: () => void;
  setSortMode: React.Dispatch<React.SetStateAction<boolean>>;
}) {
  return (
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
  );
}

// Gesamtansicht: `mitte` sind die Stromflüsse, links und rechts davon stehen die Kacheln.
export function RunningRuleTiles({ mitte }: { mitte: React.ReactNode }) {
  const {
    rules,
    switchables,
    switchStates,
    hueDevs,
    ccuDevs,
    alarmQuellen,
    klimaDevs,
    geraete,
    valloxDevs,
    prusaDevs,
    airDevs,
    evccDevs,
    fahrzeuge,
    fuelDevs,
    sauger,
    brennstoff,
    urlaub,
    wpLive,
    setHueDevs,
    setUrlaub,
    loadData,
  } = useGeraeteStaende();
  const [tiles, setTiles] = useState<OverviewTile[]>([]);
  const [urlaubDialog, setUrlaubDialog] = useState(false);
  const urlaubZu = useCallback(() => setUrlaubDialog(false), []);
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

  useEffect(() => {
    loadTiles();
  }, [loadTiles]);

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

  const umfeld: KachelUmfeld = {
    urlaub,
    rules,
    switchStates,
    hueDevs,
    ccuDevs,
    klimaDevs,
    valloxDevs,
    evccDevs,
    prusaDevs,
    geraete,
    sauger,
    triggerRule,
    switchables,
    schalteShelly,
    schalteHue,
    dimmeHue,
    faerbeHue,
    schalteHm,
    alarmQuellen,
    setzeAlarm,
    setUrlaubDialog,
    schicke,
    fuehreSzeneAus,
    setMehrOffen,
    setzeKlima,
    setzeVallox,
    fahrzeuge,
    fuelDevs,
    brennstoff,
    airDevs,
    wpLive,
  };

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

  const tileNode = (kachel: OverviewTile) => {
    const bau = ({ inhalt, ...k }: Teile) =>
      sortMode ? <Kachel {...k} ziel={undefined} rechts={werkzeug(kachel)} /> : <Kachel {...k}>{inhalt}</Kachel>;
    const fehler = (text: string) =>
      bau({ symbol: "fragezeichen", farbe: "#5c6f78", name: text, neben: "Über „Anpassen“ entfernen", fehlt: true });

    return zeichneKachel(kachel, fehler, bau, umfeld);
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
    const aktive = alleIn(ordner.id).filter((kachel) => kachelAn(kachel, umfeld)).length;
    const arten = [...new Set(alleIn(ordner.id).map((kachel) => artSymbol(kachel, umfeld)))].slice(0, 3);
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
        <Kachelleiste
          ordner={ordner}
          sortMode={sortMode}
          setOpenFolder={setOpenFolder}
          pfad={pfad}
          setAddOpen={setAddOpen}
          seite={seite}
          ordnerErstellen={ordnerErstellen}
          ordnerUmbenennen={ordnerUmbenennen}
          ordnerLoeschen={ordnerLoeschen}
          darfAnpassen={darfAnpassen}
          fertig={fertig}
          setSortMode={setSortMode}
        />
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
