// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Dialog, um einen Ladevorgang unterwegs von Hand einzutragen, samt Ort und Bewertung.
import { useState } from "react";
import type { Ladeort } from "../../../server/src/gemeinsam/ladeplaner/ladeort";
import { sende } from "../rahmen/server";
import { Dialog } from "../start/KachelTeile";
import { Hinweisbox } from "../ui/Bausteine";
import { zahlText } from "../ui/chartUtils";
import { DatumFeld, Formular, TextFeld, ZahlFeld } from "../ui/Formular";
import { LadeortFelder } from "./LadeortFelder";

// Ladevorgang unterwegs: im Ladeplaner als geladen eingetragen oder von Hand (dann mit id).
export interface Unterwegs {
  id?: string;
  datum: string;
  anbieter: string;
  kwh: number;
  kosten: number | null;
  guthaben?: number;
  ort?: Ladeort;
}

// Ladevorgang unterwegs von Hand eintragen, ändern oder löschen.
export function UnterwegsDialog({
  start,
  schliesse,
  fertig,
}: {
  start: Unterwegs;
  schliesse: () => void;
  fertig: (datum?: string) => void;
}) {
  const [eingabe, setEingabe] = useState<{
    datum: string;
    anbieter: string;
    kwh: number | "";
    kosten: number | "";
    ort: Ladeort | undefined;
  }>({
    datum: start.datum,
    anbieter: start.anbieter,
    kwh: start.kwh || "",
    kosten: start.kosten ?? "",
    ort: start.ort,
  });

  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState("");
  const tue = async (loeschen: boolean) => {
    if (loeschen && !window.confirm("Diesen Ladevorgang löschen?")) return;
    setBusy(true);
    setFehler("");
    const ergebnis = loeschen
      ? await sende(`api/ladeplaner/unterwegs/${start.id}`, undefined, "DELETE")
      : await sende("api/ladeplaner/unterwegs", {
          ...eingabe,
          kosten: eingabe.kosten === "" ? null : eingabe.kosten,
          id: start.id,
        });
    if (ergebnis.ok) return fertig(loeschen ? undefined : eingabe.datum);
    setFehler(ergebnis.error ?? "Das hat nicht geklappt.");
    setBusy(false);
  };

  return (
    <Dialog
      titel={start.id ? "Ladevorgang ändern" : "Ladevorgang eintragen"}
      onZu={schliesse}
      fuss={
        <>
          {start.id && (
            <button type="button" className="ui-btn gefahr" disabled={busy} onClick={() => void tue(true)}>
              Löschen
            </button>
          )}
          <button
            type="button"
            className="ui-btn haupt"
            disabled={busy || !eingabe.datum || eingabe.kwh === "" || !(eingabe.kwh > 0)}
            onClick={() => void tue(false)}
          >
            Speichern
          </button>
        </>
      }
    >
      <Formular>
        <DatumFeld label="Datum" wert={eingabe.datum} onChange={(datum) => setEingabe({ ...eingabe, datum })} />
        <TextFeld
          label="Anbieter"
          wert={eingabe.anbieter}
          onChange={(anbieter) => setEingabe({ ...eingabe, anbieter })}
        />
        <ZahlFeld
          label="Geladen"
          einheit="kWh"
          min={0}
          wert={eingabe.kwh}
          onChange={(kwh) => setEingabe({ ...eingabe, kwh })}
        />
        <ZahlFeld
          label="Kosten insgesamt"
          einheit="€"
          min={0}
          wert={eingabe.kosten}
          hinweis={
            eingabe.kwh !== "" && eingabe.kwh > 0 && eingabe.kosten !== ""
              ? `${zahlText((eingabe.kosten / eingabe.kwh) * 100, 1)} ct je kWh`
              : "leer: unbekannt"
          }
          onChange={(kosten) => setEingabe({ ...eingabe, kosten })}
        />
      </Formular>
      <LadeortFelder wert={eingabe.ort} onChange={(ort) => setEingabe({ ...eingabe, ort })} />
      {fehler && <Hinweisbox art="fehler">{fehler}</Hinweisbox>}
    </Dialog>
  );
}
