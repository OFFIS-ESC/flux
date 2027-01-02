// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Kacheln und Ordner der Gesamtansicht zeichnen.
import { Symbol } from "../ui/Bausteine";
import type { SortableItem } from "../ui/SortableGrid";
import { Kachel, KachelKnopf } from "./KachelTeile";
import type { OverviewTile, TileFolder } from "./kachelTypen";
import { type KachelUmfeld, type Teile, zeichneKachel, kachelAn, artSymbol } from "./kacheln";
import { andere, type Seitenname } from "./startseiten";

// Was kachelZeichner braucht.
interface KachelZeichnerAngaben {
  seiten: Map<string, Seitenname>;
  aufSeite: (id: string, s: Seitenname) => void;
  setSceneEdit: React.Dispatch<React.SetStateAction<string | null>>;
  kachelAusOrdner: (tileId: string) => void;
  kachelEntfernen: (id: string) => void;
  sortMode: boolean;
  umfeld: KachelUmfeld;
  tiles: OverviewTile[];
  folders: TileFolder[];
  dragTileRef: React.MutableRefObject<string | null>;
  ordnerVerschieben: (fid: string, zielId: string | null) => void;
  kachelInOrdner: (tileId: string, fid: string) => void;
  setOpenFolder: React.Dispatch<React.SetStateAction<string | null>>;
}

// Zeichnet Kacheln und Ordner, beim Anpassen mit Werkzeugen statt Bedienelementen.
export function kachelZeichner({
  seiten,
  aufSeite,
  setSceneEdit,
  kachelAusOrdner,
  kachelEntfernen,
  sortMode,
  umfeld,
  tiles,
  folders,
  dragTileRef,
  ordnerVerschieben,
  kachelInOrdner,
  setOpenFolder,
}: KachelZeichnerAngaben) {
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

  return { tileById, tileNode, ordnerTileNode };
}
