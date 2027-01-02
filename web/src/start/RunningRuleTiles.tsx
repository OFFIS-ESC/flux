// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Generisches Kachel-System der Übersicht. Eine Kachel hat einen Typ und ein Ziel.
// Der Typ (rule, shelly, hue, klima, wp, scene, link, …) bestimmt Aussehen und Bedienung,
// das Ziel nennt die Regel, Quelle oder Seite.

import { useEffect, useState, useCallback, useRef } from "react";
import { darf } from "../rahmen/rechte";
import { UrlaubDialog } from "../regeln/UrlaubPage";
import { Symbol } from "../ui/Bausteine";
import { Formular, WahlFeld } from "../ui/Formular";
import {
  SortableGrid,
  kachelFuer,
  setzeKachelFuer,
  useTileOrder,
  vergissOrder,
  type SortableItem,
} from "../ui/SortableGrid";
import { KachelHinzufuegen, SzenenEditor } from "./KachelDialoge";
import { KachelPersonen } from "./KachelPersonen";
import { Dialog } from "./KachelTeile";
import { Startseite } from "./Startseite";
import { useGeraeteStaende } from "./geraeteStaende";
import type { OverviewTile, TileFolder } from "./kachelTypen";
import { useKacheln, BEREICH, ordnung } from "./kachelVerwaltung";
import { kachelZeichner } from "./kachelZeichner";
import { type KachelUmfeld, KLIMA_MODUS } from "./kacheln";
import { schaltbefehle } from "./schaltbefehle";
import { SEITEN, type Seitenname } from "./startseiten";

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
  const { loadTiles, folders, tiles, saveTiles, saveFolders, stand, fertigGeladen } = useKacheln();
  const [urlaubDialog, setUrlaubDialog] = useState(false);
  const urlaubZu = useCallback(() => setUrlaubDialog(false), []);
  const [sortMode, setSortMode] = useState(() => kachelFuer() !== "");

  const [openFolder, setOpenFolder] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState<{ ordner: string | null; seite: Seitenname } | null>(null);
  const { order } = useTileOrder(BEREICH);

  const [zielSeite, setZielSeite] = useState<Seitenname | null>(null);
  const [sceneEdit, setSceneEdit] = useState<string | null>(null);
  const [mehrOffen, setMehrOffen] = useState<string | null>(null); // Klima-Kachel mit offenen weiteren Einstellungen
  const dragTileRef = useRef<string | null>(null);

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

  useEffect(() => {
    const handler = () => setOpenFolder(null);
    window.addEventListener("flux-close-folder", handler);
    return () => window.removeEventListener("flux-close-folder", handler);
  }, []);

  const {
    triggerRule,
    schalteShelly,
    schalteHue,
    dimmeHue,
    faerbeHue,
    schalteHm,
    setzeAlarm,
    schicke,
    fuehreSzeneAus,
    setzeKlima,
    setzeVallox,
  } = schaltbefehle({ loadData, rules, switchables, setHueDevs });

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

  const {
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
  } = ordnung({ folders, tiles, order, saveTiles, saveFolders, openFolder, setOpenFolder, setAddOpen });

  const { tileById, tileNode, ordnerTileNode } = kachelZeichner({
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
  });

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
            const id = e.dataTransfer?.getData?.("text/plain");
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
