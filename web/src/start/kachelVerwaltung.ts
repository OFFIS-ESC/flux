// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Kacheln und Ordner der Gesamtansicht: laden, speichern, anlegen, löschen und umsortieren.
import { useEffect, useState, useCallback } from "react";
import { befehl } from "../rahmen/server";
import { applyOrder, fuerAdresse, fuerInhalt, kachelFuer, setzeKachelFuer } from "../ui/SortableGrid";
import type { KachelStand } from "./KachelPersonen";
import type { OverviewTile, TileFolder } from "./kachelTypen";
import { seitenVon, type Seitenname } from "./startseiten";

export const BEREICH = "rules";

// Kacheln und Ordner laden und speichern.
export function useKacheln() {
  const [tiles, setTiles] = useState<OverviewTile[]>([]);

  // wessen Kacheln, siehe KachelPersonen.tsx
  const [stand, setStand] = useState<KachelStand>({ eigene: false, persoenlich: false, personen: [] });

  const [folders, setFolders] = useState<TileFolder[]>([]);

  const [fertigGeladen, setFertigGeladen] = useState(false);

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

  const saveTiles = useCallback((next: OverviewTile[]) => {
    setTiles(next);
    nunEigene();
    void befehl("api/overviewtiles", { tiles: next, ...fuerInhalt() }, "Kacheln nicht gespeichert");
  }, []);

  useEffect(() => {
    loadTiles();
  }, [loadTiles]);

  const saveFolders = useCallback((next: TileFolder[]) => {
    setFolders(next);
    void befehl("api/tilefolders", { bereich: BEREICH, folders: next, ...fuerInhalt() }, "Ordner nicht gespeichert");
  }, []);

  return { loadTiles, folders, tiles, saveTiles, saveFolders, stand, fertigGeladen };
}

// Was ordnung braucht.
interface OrdnungAngaben {
  folders: TileFolder[];
  tiles: OverviewTile[];
  order: string[] | undefined;
  saveTiles: (next: OverviewTile[]) => void;
  saveFolders: (next: TileFolder[]) => void;
  openFolder: string | null;
  setOpenFolder: React.Dispatch<React.SetStateAction<string | null>>;
  setAddOpen: React.Dispatch<React.SetStateAction<{ ordner: string | null; seite: Seitenname } | null>>;
}

// Aufteilung auf die zwei Seiten und in Ordner, samt aller Änderungen daran.
export function ordnung({
  folders,
  tiles,
  order,
  saveTiles,
  saveFolders,
  openFolder,
  setOpenFolder,
  setAddOpen,
}: OrdnungAngaben) {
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

  return {
    seiten,
    aufSeite,
    kachelAusOrdner,
    kachelEntfernen,
    ordnerVerschieben,
    kachelInOrdner,
    ordnerSeite,
    ordnerErstellen,
    ordnerUmbenennen,
    ordnerLoeschen,
    kachelHinzufuegenInOrdner,
    kachelHinzufuegen,
  };
}
