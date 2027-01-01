// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Reinigungsaufträge: feste Kombination aus Räumen und Art, zum Starten per Kachel, Regel oder Wochenplan.

import { useState } from "react";
import { Dialog } from "../KachelTeile";
import { darf } from "../rechte";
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
  s,
  darfAendern,
  speichere,
  tue,
  melde,
  onDialog,
}: {
  s: Stand;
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

  const weg = (a: Auftrag) => {
    const n = s.plan.filter((t) => t.auftrag === a.id).length;
    if (
      window.confirm(
        `Auftrag „${a.name}“ löschen${n ? `? ${n === 1 ? "Ein Termin" : `${n} Termine`} im Wochenplan ${n === 1 ? "entfällt" : "entfallen"}` : ""}?`.replace(
          "??",
          "?",
        ),
      )
    ) {
      void speichere(
        { auftraege: s.auftraege.filter((x) => x.id !== a.id), plan: s.plan.filter((t) => t.auftrag !== a.id) },
        `„${a.name}“ ist gelöscht.`,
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
      {!s.auftraege.length && (
        <div className="ui-leer">Noch kein Auftrag. Ein Beispiel: „Küche nach dem Essen“, saugen und wischen.</div>
      )}
      {s.auftraege.map((a) => (
        <div key={a.id} className="sr-auftrag">
          <span>
            <b>{a.name}</b>
            <span className="ui-neben">
              {auftragText(a, s.raeume)}
              {a.mal > 1 ? `, ${a.mal} Durchgänge` : ""}
            </span>
          </span>
          <span className="ui-reihe">
            {darf("bedienen") && (
              <button type="button" className="ui-btn haupt" disabled={busy} onClick={() => void starte(a)}>
                Starten
              </button>
            )}
            {darfAendern && (
              <>
                <button type="button" className="ui-btn" onClick={() => onDialog(a)}>
                  Ändern
                </button>
                <button type="button" className="ui-btn" onClick={() => weg(a)}>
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
  s,
  onZu,
  onFertig,
}: {
  start: Partial<Auftrag>;
  s: Stand;
  onZu: () => void;
  onFertig: (a: Auftrag) => void;
}) {
  const [a, setA] = useState<Auftrag>(() => ({
    id: neueKennung(),
    name: "",
    raeume: [],
    art: "saugen",
    saug: 1,
    wasser: 2,
    mal: 1,
    ...start,
  }));

  const set = (p: Partial<Auftrag>) => setA((x) => ({ ...x, ...p }));
  const erreicht = new Set(s.sauger.flatMap((r) => r.erreicht));
  const g = geschosse(s.raeume);
  const [geschoss, setG] = useState(
    () => s.raeume.find((r) => a.raeume.includes(r.id))?.geschoss ?? (g.includes("eg") ? "eg" : (g[0] ?? "")),
  );
  const gruppe = (id: string) => s.sauger.flatMap((r) => r.gruppen).find((l) => l.includes(id)) ?? [id];
  const tippe = (id: string) => {
    const l = gruppe(id);
    set({ raeume: a.raeume.includes(id) ? a.raeume.filter((x) => !l.includes(x)) : [...a.raeume, ...l] });
  };
  const hier = s.raeume.filter((r) => r.geschoss === geschoss);
  const ohne = hier.filter((r) => !r.punkte);
  const namen = a.raeume.map((id) => s.raeume.find((r) => r.id === id)?.name).filter(Boolean);
  const fremd = a.raeume.filter((x) => !erreicht.has(x));
  const kann = kannHaus(s.sauger);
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
            disabled={!a.raeume.length}
            onClick={() => onFertig({ ...a, name: a.name.trim() || namen.slice(0, 3).join(", ").slice(0, 60) })}
          >
            Speichern
          </button>
        </>
      }
    >
      <TextFeld
        label="Name"
        breit
        wert={a.name}
        platzhalter={namen.slice(0, 3).join(", ") || "zum Beispiel Küche nach dem Essen"}
        onChange={(name) => set({ name })}
      />
      {kann.wischt && (
        <div className="sr-dialog-art">
          <Umschalter
            breit
            label="Art der Reinigung"
            optionen={kann.arten}
            wert={a.art === "nacheinander" ? "beides" : a.art}
            onChange={(art: Art) => set({ art })}
          />
        </div>
      )}
      {g.length > 1 && (
        <Umschalter
          label="Geschoss"
          wert={geschoss}
          onChange={setG}
          optionen={g.map((x) => ({ v: x, l: geschossName(x, true) }))}
        />
      )}
      <GeschossPlan
        raeume={hier}
        gewaehlt={new Set(a.raeume)}
        onRaum={tippe}
        fremd={(id) => !erreicht.has(id)}
        zonen={false}
        label={`Räume, ${geschossName(geschoss)}`}
      />
      {ohne.length > 0 && (
        <div className="ui-mehrfach" role="group" aria-label="Räume ohne Umriss im Grundriss">
          {ohne.map((r) => (
            <button key={r.id} type="button" aria-pressed={a.raeume.includes(r.id)} onClick={() => tippe(r.id)}>
              {r.name}
            </button>
          ))}
        </div>
      )}
      <p className="ui-neben">
        {namen.length ? namen.join(", ") : "Tippe die Räume an."}
        {fremd.length > 0 && " Mindestens einen davon erreicht bisher kein Roboter."}
      </p>
      <Stufen kann={kann} a={a} set={set} />
    </Dialog>
  );
}
