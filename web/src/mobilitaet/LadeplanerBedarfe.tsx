// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ladebedarfe eines Szenarios: wann wie viel geladen werden soll und was davon schon geladen ist.
import { Karte, Klappzeile } from "../ui/Bausteine";
import { DatumFeld, Formular, Haken, Mehrfach, WahlFeld, ZahlFeld } from "../ui/Formular";
import { isoLokal, plusTage } from "../ui/zeitraum";
import {
  demandKwh,
  priceOn,
  type ErledigteLadung as Ladung,
  type Ladebedarf as Bedarf,
  type Szenario,
} from "../../../server/src/gemeinsam/ladeplaner/szenario";
import { LadeortFelder } from "./LadeortFelder";
import { cent, dtag, eur, kw, sortDem, uid } from "./ladeplanerDaten";

export type Edit = (fn: (s: Szenario) => void) => void;

// Listen eines Szenarios und wie man einen Eintrag anhängt.
export type Listen = Pick<Szenario, "providers" | "credits" | "actions" | "demands" | "subs">;
export type Anhaengen = <L extends keyof Listen>(liste: L, eintrag: Listen[L][number]) => void;

export type Auswahl = Array<[string, string]>; // Wert und Bezeichnung

// Wert eines Zahlenfelds, leer bleibt leer.
export const zahl = (v: number | "") => v;

// Knopf, der den ganzen Eintrag entfernt.
export const Weg = ({ text, onClick }: { text: string; onClick: () => void }) => (
  <button type="button" className="ui-btn gefahr" style={{ marginTop: 12 }} onClick={onClick}>
    {text}
  </button>
);

// Knopf oben rechts in einer Karte.
export const mehr = (l: string, fn: () => void, gesperrt = false) => (
  <button type="button" className="ui-btn" disabled={gesperrt} onClick={fn}>
    {l}
  </button>
);

// Eine erledigte Ladung eines Ladebedarfs.
function ErledigteLadung({
  ladung,
  nummer,
  stand,
  fahrt,
  bearbeite,
  zahlung,
  rabatte,
  farbe,
  anb,
}: {
  ladung: Ladung;
  nummer: number;
  stand: Szenario;
  fahrt: Bedarf;
  bearbeite: (fn: (x: Bedarf) => void) => void;
  zahlung: Auswahl;
  rabatte: Auswahl;
  farbe: (id: string) => string;
  anb: Auswahl;
}) {
  const anbieter = stand.providers.find((y) => y.id === ladung.provider);
  const tarif = anbieter && fahrt.date ? priceOn(anbieter, fahrt.date) : 0;
  const bearbeiteLadung = (fn: (x: Ladung) => void) => bearbeite((x) => fn(x.done![nummer]));
  const preis = ladung.price !== "" && ladung.price != null ? +ladung.price : tarif;
  const guthaben = zahlung.find(([v]) => v === (ladung.credit || ""))?.[1] ?? "unbekanntes Guthaben";
  const betrag = ladung.amt !== "" && ladung.amt != null ? ` (${eur(+ladung.amt)})` : "";
  const rabatt = rabatte.find(([v]) => v === ladung.action)?.[1] ?? "";
  return (
    <Klappzeile
      punkt={farbe(ladung.provider)}
      name={anbieter?.name ?? "unbekannt"}
      wert={kw(+ladung.kwh || 0)}
      neben={[ladung.ort?.name, cent(preis), guthaben + betrag, ladung.action && rabatt].filter(Boolean).join(", ")}
    >
      <Formular>
        <WahlFeld
          label="Geladen bei"
          wert={ladung.provider}
          optionen={anb}
          onChange={(v) =>
            bearbeiteLadung((x) => {
              x.provider = v;
            })
          }
        />
        <ZahlFeld
          label="Menge"
          einheit="kWh"
          min={0}
          wert={ladung.kwh}
          onChange={(v) =>
            bearbeiteLadung((x) => {
              x.kwh = zahl(v);
            })
          }
        />
        <ZahlFeld
          label="Preis"
          einheit="€/kWh"
          min={0}
          wert={ladung.price}
          platzhalter={String(tarif).replace(".", ",")}
          hinweis="leer: laut Tarif"
          onChange={(v) =>
            bearbeiteLadung((x) => {
              x.price = zahl(v);
            })
          }
        />
        <WahlFeld
          label="Bezahlt mit"
          wert={ladung.credit || ""}
          optionen={zahlung}
          onChange={(v) =>
            bearbeiteLadung((x) => {
              x.credit = v;
            })
          }
        />
        {ladung.credit && (
          <ZahlFeld
            label="Davon aus Guthaben"
            einheit="€"
            min={0}
            wert={ladung.amt}
            platzhalter="so viel wie möglich"
            onChange={(v) =>
              bearbeiteLadung((x) => {
                x.amt = zahl(v);
              })
            }
          />
        )}
        <WahlFeld
          label="Rabattaktion"
          wert={ladung.action || ""}
          optionen={rabatte}
          onChange={(v) =>
            bearbeiteLadung((x) => {
              x.action = v;
            })
          }
        />
      </Formular>
      <LadeortFelder
        wert={ladung.ort}
        onChange={(ort) =>
          bearbeiteLadung((x) => {
            x.ort = ort;
          })
        }
      />
      <Weg
        text="Ladevorgang entfernen"
        onClick={() =>
          bearbeite((x) => {
            x.done?.splice(nummer, 1);
          })
        }
      />
    </Klappzeile>
  );
}

// Ein Ladebedarf mit seinen bereits erledigten Ladungen.
function Ladebedarf({
  fahrt,
  i,
  stand,
  edit,
  geplant,
  neu,
  farbe,
  zahlung,
  rabatte,
  anb,
  leer,
  erster,
}: {
  fahrt: Bedarf;
  i: number;
  stand: Szenario;
  edit: Edit;
  geplant: (d: Bedarf) => Ladung[];
  neu: string;
  farbe: (id: string) => string;
  zahlung: Auswahl;
  rabatte: Auswahl;
  anb: Auswahl;
  leer: (d: Bedarf) => Ladung;
  erster: string;
}) {
  const done = fahrt.done ?? [];
  const menge = demandKwh(fahrt, stand);
  const bearbeite = (fn: (x: Bedarf) => void) => edit((s) => fn(s.demands[i]));
  const plan = geplant(fahrt);
  return (
    <Klappzeile
      auf={fahrt.id === neu && "hin"}
      name={dtag(fahrt.date)}
      wert={kw(menge)}
      neben={
        [
          fahrt.mode === "km" && `${(+fahrt.km || 0).toLocaleString("de-DE")} km`,
          done.length > 0 && `${kw(done.reduce((s, x) => s + (+x.kwh || 0), 0))} geladen`,
          (fahrt.off ?? []).length > 0 &&
            `${stand.providers.filter((p) => !fahrt.off?.includes(p.id)).length} von ${stand.providers.length} Anbietern`,
        ]
          .filter(Boolean)
          .join(", ") || undefined
      }
    >
      <Formular eng>
        <DatumFeld
          label="Datum"
          wert={fahrt.date}
          onChange={(v) =>
            edit((s) => {
              s.demands[i].date = v;
              sortDem(s);
            })
          }
        />
        <WahlFeld
          label="Angabe in"
          wert={fahrt.mode}
          optionen={[
            ["kwh", "kWh"],
            ["km", "km"],
          ]}
          onChange={(v) =>
            bearbeite((x) => {
              x.mode = v;
            })
          }
        />
        {fahrt.mode === "km" ? (
          <ZahlFeld
            label="Strecke"
            einheit="km"
            min={0}
            wert={fahrt.km}
            hinweis={`etwa ${kw(menge)}`}
            onChange={(v) =>
              bearbeite((x) => {
                x.km = zahl(v);
              })
            }
          />
        ) : (
          <ZahlFeld
            label="Menge"
            einheit="kWh"
            min={0}
            wert={fahrt.kwh}
            onChange={(v) =>
              bearbeite((x) => {
                x.kwh = zahl(v);
              })
            }
          />
        )}
        <ZahlFeld
          label="Ladestopps"
          min={1}
          wert={fahrt.stops}
          platzhalter={`mind. ${Math.max(1, Math.ceil(menge / (+stand.maxKwh || 60)))}`}
          hinweis="leer: so wenige wie nötig"
          onChange={(v) =>
            bearbeite((x) => {
              x.stops = zahl(v);
            })
          }
        />
      </Formular>
      <div className="ui-zwischen">Anbieter auf der Strecke</div>
      <Mehrfach
        label="Anbieter auf der Strecke"
        optionen={stand.providers.map((p) => ({ v: p.id, l: p.name, farbe: farbe(p.id) }))}
        istGewaehlt={(v) => !(fahrt.off ?? []).includes(v)}
        onToggle={(v) =>
          bearbeite((x) => {
            x.off = x.off?.includes(v) ? x.off.filter((y) => y !== v) : [...(x.off ?? []), v];
          })
        }
      />
      <div className="ui-zwischen">Schon geladen</div>
      {done.map((ladung, nummer) => (
        <ErledigteLadung
          key={nummer}
          ladung={ladung}
          nummer={nummer}
          stand={stand}
          fahrt={fahrt}
          bearbeite={bearbeite}
          zahlung={zahlung}
          rabatte={rabatte}
          farbe={farbe}
          anb={anb}
        />
      ))}
      <div className="ui-reihe" style={{ marginTop: 8 }}>
        {plan.length > 0 &&
          mehr(plan.length > 1 ? "Nächsten Stopp übernehmen" : "Stopp aus Plan übernehmen", () =>
            bearbeite((x) => {
              (x.done ||= []).push(plan[0]);
              x.planRest = plan.length > 1 || x.planRest !== false;
            }),
          )}
        {plan.length > 1 &&
          mehr(`Alle ${plan.length} Stopps übernehmen`, () =>
            bearbeite((x) => {
              (x.done ||= []).push(...plan);
              x.planRest = false;
            }),
          )}
        {mehr(
          "Von Hand eintragen",
          () =>
            bearbeite((x) => {
              (x.done ||= []).push(leer(x));
              x.planRest ??= true;
            }),
          !erster,
        )}
      </div>
      {done.length > 0 && (
        <Haken
          aktiv={!!fahrt.planRest}
          label="Restbedarf weiter planen"
          onChange={(v) =>
            bearbeite((x) => {
              x.planRest = v;
            })
          }
        />
      )}
      <div>
        <Weg
          text="Bedarf löschen"
          onClick={() =>
            edit((s) => {
              s.demands.splice(i, 1);
            })
          }
        />
      </div>
    </Klappzeile>
  );
}

// Karte „Ladebedarfe“: wann wie viel geladen werden soll.
export function Ladebedarfe({
  undo,
  stand,
  dazu,
  edit,
  geplant,
  neu,
  farbe,

  name,
  anb,

  erster,
}: {
  undo: (() => void) | undefined;
  stand: Szenario;
  dazu: Anhaengen;
  edit: Edit;
  geplant: (d: Bedarf) => Ladung[];
  neu: string;
  farbe: (id: string) => string;

  name: (id: string) => string;
  anb: Auswahl;

  erster: string;
}) {
  const zahlung: Auswahl = [
    ["", "nur Geld"],
    ...stand.credits.map((c): [string, string] => [c.id, `${name(c.provider)}: ${c.name}`]),
    ...stand.actions
      .filter((a) => a.type === "first")
      .map((a): [string, string] => [`bonus:${a.id}`, `${name(a.provider)}: ${a.name}`]),
  ];

  const rabatte: Auswahl = [
    ["", "keine"],
    ...stand.actions
      .filter((a) => (a.type || "pct") === "pct")
      .map((a): [string, string] => [a.id, `${name(a.provider)}: ${a.name}`]),
  ];

  const leer = (d: Bedarf): Ladung => ({
    provider: d.done?.[d.done.length - 1]?.provider || erster,
    kwh: "",
    price: "",
    credit: "",
    amt: "",
    action: "",
  });

  return (
    <Karte
      titel="Ladebedarfe"
      rechts={
        <>
          {undo && mehr("Rückgängig", undo)}
          {mehr("Neuer Bedarf", () => {
            const letzte = stand.demands
              .map((d) => d.date)
              .filter(Boolean)
              .sort()
              .pop();

            dazu("demands", {
              id: uid("d"),
              date: letzte ? plusTage(letzte, 7) : isoLokal(),
              mode: "kwh",
              kwh: 50,
              km: 250,
              stops: "",
              off: [],
            });
          })}
        </>
      }
      info={
        <p>
          Trage ein, wann du unterwegs wie viel laden musst. Bereits geladene Mengen hältst du beim jeweiligen Tag fest,
          dann wird nur der Rest geplant.
        </p>
      }
    >
      {stand.demands.length === 0 && <div className="ui-leer">Es ist noch kein Bedarf eingetragen.</div>}
      {stand.demands.map((fahrt, i) => (
        <Ladebedarf
          key={fahrt.id}
          fahrt={fahrt}
          i={i}
          stand={stand}
          edit={edit}
          geplant={geplant}
          neu={neu}
          farbe={farbe}
          zahlung={zahlung}
          rabatte={rabatte}
          anb={anb}
          leer={leer}
          erster={erster}
        />
      ))}
    </Karte>
  );
}
