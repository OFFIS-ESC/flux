// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Eingaben eines Szenarios. `edit` ändert das aktive Szenario (mit Rückgängig),
// Berechnung und Speicherung stößt die Seite selbst an.

import { useState } from "react";
import { Karte, Klappzeile } from "../ui/Bausteine";
import { DatumFeld, Formular, TextFeld, ZahlFeld } from "../ui/Formular";
import type {
  Anbieter as Anbieterangaben,
  ErledigteLadung,
  Ladebedarf,
  Szenario,
} from "../../../server/src/gemeinsam/ladeplaner/szenario";
import { type Anhaengen, type Edit, zahl, mehr, Weg, Ladebedarfe } from "./LadeplanerBedarfe";
import { spanne, Teil, GuthabenUndGutscheine, Aktionen, AboTarife } from "./LadeplanerVertraege";
import { cent, sortDem, uid } from "./ladeplanerDaten";

interface Props {
  stand: Szenario;
  edit: Edit;
  farbe: (id: string) => string;
  name: (id: string) => string;
  geplant: (d: Ladebedarf) => ErledigteLadung[];
  undo?: () => void;
}

// Ein Anbieter mit Preis und Sonderpreisen.
function Anbieter({
  anbieter,
  i,
  edit,
  stand,
  neu,
  farbe,
}: {
  anbieter: Anbieterangaben;
  i: number;
  edit: Edit;
  stand: Szenario;
  neu: string;
  farbe: (id: string) => string;
}) {
  const bearbeite = (fn: (x: Anbieterangaben) => void) => edit((s) => fn(s.providers[i]));
  const bef = (anbieter.specials ?? []).filter((x) => x.price !== "" && x.price != null);
  const haengt = [...stand.credits, ...stand.actions, ...stand.subs].filter((x) => x.provider === anbieter.id).length;
  return (
    <Klappzeile
      auf={anbieter.id === neu && "hin"}
      punkt={farbe(anbieter.id)}
      name={anbieter.name}
      wert={anbieter.price === "" ? "–" : cent(+anbieter.price)}
      neben={bef.map((x) => `${cent(+x.price)} ${spanne(x.from, x.to)}`).join(", ") || undefined}
    >
      <Formular>
        <TextFeld
          label="Name"
          wert={anbieter.name}
          onChange={(v) =>
            bearbeite((x) => {
              x.name = v;
            })
          }
        />
        <ZahlFeld
          label="Regulärer Preis"
          einheit="€/kWh"
          min={0}
          wert={anbieter.price}
          onChange={(v) =>
            bearbeite((x) => {
              x.price = zahl(v);
            })
          }
        />
      </Formular>
      {(anbieter.specials ?? []).map((sonderpreis, nummer) => (
        <Teil
          key={nummer}
          text="Befristeten Preis entfernen"
          onWeg={() =>
            bearbeite((y) => {
              y.specials?.splice(nummer, 1);
            })
          }
        >
          <ZahlFeld
            label="Befristeter Preis"
            einheit="€/kWh"
            min={0}
            wert={sonderpreis.price}
            onChange={(v) =>
              bearbeite((y) => {
                y.specials![nummer].price = zahl(v);
              })
            }
          />
          <DatumFeld
            label="ab"
            wert={sonderpreis.from}
            hinweis="leer: sofort"
            onChange={(v) =>
              bearbeite((y) => {
                y.specials![nummer].from = v;
              })
            }
          />
          <DatumFeld
            label="bis"
            wert={sonderpreis.to}
            onChange={(v) =>
              bearbeite((y) => {
                y.specials![nummer].to = v;
              })
            }
          />
        </Teil>
      ))}
      <div className="ui-reihe" style={{ marginTop: 10 }}>
        {mehr("Befristeter Preis", () =>
          bearbeite((x) => {
            (x.specials ||= []).push({ from: "", to: "", price: "" });
          }),
        )}
      </div>
      <Weg
        text={haengt ? `Anbieter mit ${haengt} Guthaben, Aktionen und Abos löschen` : "Anbieter löschen"}
        onClick={() =>
          edit((s) => {
            const [g] = s.providers.splice(i, 1);
            const behalten = (x: { provider: string }) => x.provider !== g.id;
            s.credits = (s.credits ?? []).filter(behalten);
            s.actions = (s.actions ?? []).filter(behalten);
            s.subs = (s.subs ?? []).filter(behalten);
          })
        }
      />
    </Klappzeile>
  );
}

// Karte „Anbieter und Tarife“.
function AnbieterUndTarife({
  dazu,
  stand,
  edit,
  neu,
  farbe,
}: {
  dazu: Anhaengen;
  stand: Szenario;
  edit: Edit;
  neu: string;
  farbe: (id: string) => string;
}) {
  return (
    <Karte
      titel="Anbieter und Tarife"
      rechts={mehr("Neuer Anbieter", () =>
        dazu("providers", { id: uid("p"), name: "Neuer Anbieter", price: 0.59, specials: [] }),
      )}
    >
      {stand.providers.map((anbieter, i) => (
        <Anbieter key={anbieter.id} anbieter={anbieter} i={i} edit={edit} stand={stand} neu={neu} farbe={farbe} />
      ))}
    </Karte>
  );
}

// Karte „Annahmen“: Verbrauch, Aufwand je Stopp und Stoppgröße.
function Annahmen({ stand, edit }: { stand: Szenario; edit: Edit }) {
  return (
    <Karte
      titel="Annahmen"
      info={
        <p>
          Der Aufwand je Stopp verhindert, dass für wenige Cent ein zusätzlicher Halt geplant wird. „Wert von
          Restguthaben“ bestimmt, wie viel übriges Guthaben zählt: Bei 0 % wird möglichst alles ausgeschöpft. Der
          Vergleichspreis bewertet das Restguthaben.
        </p>
      }
    >
      <Formular>
        <ZahlFeld
          label="Verbrauch"
          einheit="kWh/100 km"
          min={0}
          wert={stand.cons}
          onChange={(v) =>
            edit((s) => {
              s.cons = zahl(v);
            })
          }
        />
        <ZahlFeld
          label="Höchstens je Stopp"
          einheit="kWh"
          min={0}
          wert={stand.maxKwh}
          onChange={(v) =>
            edit((s) => {
              s.maxKwh = zahl(v);
            })
          }
        />
        <ZahlFeld
          label="Aufwand je Stopp"
          einheit="€"
          min={0}
          wert={stand.stopCost}
          onChange={(v) =>
            edit((s) => {
              s.stopCost = zahl(v);
            })
          }
        />
        <ZahlFeld
          label="Wert von Restguthaben"
          einheit="%"
          min={0}
          max={100}
          wert={stand.lambda}
          onChange={(v) =>
            edit((s) => {
              s.lambda = zahl(v);
            })
          }
        />
        <ZahlFeld
          label="Vergleichspreis"
          einheit="€/kWh"
          min={0}
          wert={stand.refPrice}
          platzhalter="automatisch"
          onChange={(v) =>
            edit((s) => {
              s.refPrice = zahl(v);
            })
          }
        />
      </Formular>
    </Karte>
  );
}

export function LadeplanerAngaben({ stand, edit, farbe, name, geplant, undo }: Props) {
  const [neu, setNeu] = useState("");
  const anb = stand.providers.map((p): [string, string] => [p.id, p.name]);
  const dazu: Anhaengen = (liste, eintrag) => {
    setNeu(eintrag.id);
    edit((s) => {
      ((s[liste] ||= []) as Array<typeof eintrag>).push(eintrag);
      if (liste === "demands") sortDem(s);
    });
  };

  const erster = stand.providers[0]?.id ?? "";

  return (
    <div className="ui-stapel">
      <Ladebedarfe
        undo={undo}
        stand={stand}
        dazu={dazu}
        edit={edit}
        geplant={geplant}
        neu={neu}
        farbe={farbe}
        name={name}
        anb={anb}
        erster={erster}
      />

      <AnbieterUndTarife dazu={dazu} stand={stand} edit={edit} neu={neu} farbe={farbe} />

      <GuthabenUndGutscheine
        dazu={dazu}
        erster={erster}
        stand={stand}
        edit={edit}
        neu={neu}
        farbe={farbe}
        name={name}
        anb={anb}
      />

      <Aktionen dazu={dazu} erster={erster} stand={stand} edit={edit} neu={neu} farbe={farbe} name={name} anb={anb} />

      <AboTarife dazu={dazu} erster={erster} stand={stand} edit={edit} neu={neu} farbe={farbe} name={name} anb={anb} />

      <Annahmen stand={stand} edit={edit} />
    </div>
  );
}
