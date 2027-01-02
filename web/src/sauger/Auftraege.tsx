// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Reinigungsaufträge: feste Kombination aus Räumen und Art, zum Starten per Kachel, Regel oder Wochenplan.

import { useState } from "react";
import { Dialog } from "../start/KachelTeile";
import { darf } from "../rahmen/rechte";
import { Karte, Umschalter, type Rueckmeldung } from "../ui/Bausteine";
import { TextFeld } from "../ui/Formular";
import {
  auftragText,
  geschossName,
  geschosse,
  kannHaus,
  neueKennung,
  type Art,
  type Auftrag,
  type Stand,
  type Tue,
} from "./daten";
import { GeschossPlan } from "./GeschossPlan";
import { Stufen } from "./Stufen";

// Liste der Aufträge mit Start, Ändern und Löschen.
export function AuftragListe({
  stand,
  darfAendern,
  speichere,
  tue,
  melde,
  onDialog,
}: {
  stand: Stand;
  darfAendern: boolean;
  speichere: (p: Partial<Pick<Stand, "auftraege" | "plan">>, text: string) => Promise<boolean>;
  tue: Tue;
  melde: (m: Rueckmeldung) => void;
  onDialog: (a: Partial<Auftrag>) => void;
}) {
  const [busy, setBusy] = useState(false);
  const starte = async (a: Auftrag) => {
    setBusy(true);
    const r = await tue("reinigen", { auftrag: a.id, warten: true });
    setBusy(false);
    melde({ ok: r.ok && !r.teilweise, text: r.ok ? r.text : r.error });
  };

  const weg = (auftrag: Auftrag) => {
    const termine = stand.plan.filter((t) => t.auftrag === auftrag.id).length;
    if (
      window.confirm(
        `Auftrag „${auftrag.name}“ löschen${termine ? `? ${termine === 1 ? "Ein Termin" : `${termine} Termine`} im Wochenplan ${termine === 1 ? "entfällt" : "entfallen"}` : ""}?`.replace(
          "??",
          "?",
        ),
      )
    ) {
      void speichere(
        {
          auftraege: stand.auftraege.filter((x) => x.id !== auftrag.id),
          plan: stand.plan.filter((t) => t.auftrag !== auftrag.id),
        },
        `„${auftrag.name}“ ist gelöscht.`,
      );
    }
  };

  return (
    <Karte
      titel="Aufträge"
      info={
        <>
          <p>
            Ein Auftrag nennt Räume und Art. Du startest ihn hier, im Wochenplan, als Kachel auf der Gesamtansicht oder
            über eine Regel.
          </p>
          <p>
            Für einen Taster lege unter <a href="#/automatisierung">Automatisierungsregeln</a> eine Regel an: Bedingung
            ist der Taster, Aktion „Saugroboter“.
          </p>
        </>
      }
      rechts={
        darfAendern ? (
          <button type="button" className="ui-btn haupt" onClick={() => onDialog({})}>
            Neuer Auftrag
          </button>
        ) : undefined
      }
    >
      {!stand.auftraege.length && (
        <div className="ui-leer">Noch kein Auftrag. Ein Beispiel: „Küche nach dem Essen“, saugen und wischen.</div>
      )}
      {stand.auftraege.map((auftrag) => (
        <div key={auftrag.id} className="sr-auftrag">
          <span>
            <b>{auftrag.name}</b>
            <span className="ui-neben">
              {auftragText(auftrag, stand.raeume)}
              {auftrag.mal > 1 ? `, ${auftrag.mal} Durchgänge` : ""}
            </span>
          </span>
          <span className="ui-reihe">
            {darf("bedienen") && (
              <button type="button" className="ui-btn haupt" disabled={busy} onClick={() => void starte(auftrag)}>
                Starten
              </button>
            )}
            {darfAendern && (
              <>
                <button type="button" className="ui-btn" onClick={() => onDialog(auftrag)}>
                  Ändern
                </button>
                <button type="button" className="ui-btn" onClick={() => weg(auftrag)}>
                  Löschen
                </button>
              </>
            )}
          </span>
        </div>
      ))}
    </Karte>
  );
}

// Auftrag anlegen oder ändern.
export function AuftragDialog({
  start,
  stand,
  onZu,
  onFertig,
}: {
  start: Partial<Auftrag>;
  stand: Stand;
  onZu: () => void;
  onFertig: (a: Auftrag) => void;
}) {
  const [auftrag, setAuftrag] = useState<Auftrag>(() => ({
    id: neueKennung(),
    name: "",
    raeume: [],
    art: "saugen",
    saug: 1,
    wasser: 2,
    mal: 1,
    ...start,
  }));

  const set = (p: Partial<Auftrag>) => setAuftrag((x) => ({ ...x, ...p }));
  const erreicht = new Set(stand.sauger.flatMap((r) => r.erreicht));
  const geschossliste = geschosse(stand.raeume);
  const [geschoss, setG] = useState(
    () =>
      stand.raeume.find((r) => auftrag.raeume.includes(r.id))?.geschoss ??
      (geschossliste.includes("eg") ? "eg" : (geschossliste[0] ?? "")),
  );
  const gruppe = (id: string) => stand.sauger.flatMap((r) => r.gruppen).find((l) => l.includes(id)) ?? [id];
  const tippe = (id: string) => {
    const l = gruppe(id);
    set({
      raeume: auftrag.raeume.includes(id) ? auftrag.raeume.filter((x) => !l.includes(x)) : [...auftrag.raeume, ...l],
    });
  };
  const hier = stand.raeume.filter((r) => r.geschoss === geschoss);
  const ohne = hier.filter((r) => !r.punkte);
  const namen = auftrag.raeume.map((id) => stand.raeume.find((r) => r.id === id)?.name).filter(Boolean);
  const fremd = auftrag.raeume.filter((x) => !erreicht.has(x));
  const kann = kannHaus(stand.sauger);
  return (
    <Dialog
      titel={start.id ? "Auftrag ändern" : "Neuer Auftrag"}
      onZu={onZu}
      fuss={
        <>
          <button type="button" className="ui-btn" onClick={onZu}>
            Abbrechen
          </button>
          <button
            type="button"
            className="ui-btn haupt"
            disabled={!auftrag.raeume.length}
            onClick={() =>
              onFertig({ ...auftrag, name: auftrag.name.trim() || namen.slice(0, 3).join(", ").slice(0, 60) })
            }
          >
            Speichern
          </button>
        </>
      }
    >
      <TextFeld
        label="Name"
        breit
        wert={auftrag.name}
        platzhalter={namen.slice(0, 3).join(", ") || "zum Beispiel Küche nach dem Essen"}
        onChange={(name) => set({ name })}
      />
      {kann.wischt && (
        <div className="sr-dialog-art">
          <Umschalter
            breit
            label="Art der Reinigung"
            optionen={kann.arten}
            wert={auftrag.art === "nacheinander" ? "beides" : auftrag.art}
            onChange={(art: Art) => set({ art })}
          />
        </div>
      )}
      {geschossliste.length > 1 && (
        <Umschalter
          label="Geschoss"
          wert={geschoss}
          onChange={setG}
          optionen={geschossliste.map((x) => ({ v: x, l: geschossName(x, true) }))}
        />
      )}
      <GeschossPlan
        raeume={hier}
        gewaehlt={new Set(auftrag.raeume)}
        onRaum={tippe}
        fremd={(id) => !erreicht.has(id)}
        zonen={false}
        label={`Räume, ${geschossName(geschoss)}`}
      />
      {ohne.length > 0 && (
        <div className="ui-mehrfach" role="group" aria-label="Räume ohne Umriss im Grundriss">
          {ohne.map((r) => (
            <button key={r.id} type="button" aria-pressed={auftrag.raeume.includes(r.id)} onClick={() => tippe(r.id)}>
              {r.name}
            </button>
          ))}
        </div>
      )}
      <p className="ui-neben">
        {namen.length ? namen.join(", ") : "Tippe die Räume an."}
        {fremd.length > 0 && " Mindestens einen davon erreicht bisher kein Roboter."}
      </p>
      <Stufen kann={kann} auswahl={auftrag} set={set} />
    </Dialog>
  );
}
