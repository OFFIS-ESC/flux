// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Was die Preise eines Szenarios bestimmt: Guthaben, Aktionen und Abo-Tarife.
import type { ReactNode } from "react";
import { Karte, Klappzeile } from "../ui/Bausteine";
import { DatumFeld, Formular, Haken, TextFeld, WahlFeld, ZahlFeld } from "../ui/Formular";
import type {
  Abo as AboTarif,
  Aktion as Aktionsangaben,
  Guthaben as Guthabenangaben,
  Szenario,
} from "../../../server/src/gemeinsam/ladeplaner/szenario";
import { type Anhaengen, type Auswahl, type Edit, zahl, mehr, Weg } from "./LadeplanerBedarfe";
import { cent, dlang, eur, uid } from "./ladeplanerDaten";

// Zeitraum als Text, „unbefristet“ ohne Anfang und Ende.
export const spanne = (von: string | undefined, bis: string | undefined) =>
  von && bis ? `${dlang(von)} bis ${dlang(bis)}` : von ? `ab ${dlang(von)}` : bis ? `bis ${dlang(bis)}` : "unbefristet";

// Unterpunkt eines Eintrags mit eigenem Knopf zum Entfernen.
export const Teil = ({ children, onWeg, text }: { children: ReactNode; onWeg: () => void; text: string }) => (
  <div className="lp-teil">
    <Formular eng>{children}</Formular>
    <button type="button" className="ui-btn" style={{ marginTop: 8 }} onClick={onWeg}>
      {text}
    </button>
  </div>
);

// Ein Guthaben oder Gutschein.
function Guthaben({
  guthaben,
  i,
  edit,
  neu,
  farbe,
  name,
  anb,
}: {
  guthaben: Guthabenangaben;
  i: number;
  edit: Edit;
  neu: string;
  farbe: (id: string) => string;
  name: (id: string) => string;
  anb: Auswahl;
}) {
  const bearbeite = (fn: (x: Guthabenangaben) => void) => edit((s) => fn(s.credits[i]));
  const kauf = guthaben.erwerb === "kauf";
  const gut = guthaben.kind === "voucher";
  return (
    <Klappzeile
      auf={guthaben.id === neu && "hin"}
      punkt={farbe(guthaben.provider)}
      name={`${name(guthaben.provider)}: ${guthaben.name}`}
      wert={gut ? `${guthaben.count || 0} × ${eur(+guthaben.value)}` : eur(+guthaben.value)}
      neben={`${kauf ? `kaufbar für ${eur(Number(guthaben.price))}` : Number(guthaben.price) > 0 ? `bezahlt ${eur(Number(guthaben.price))}` : "kostenlos"}, ${spanne(guthaben.from, guthaben.to)}`}
    >
      <Formular>
        <TextFeld
          label="Bezeichnung"
          wert={guthaben.name}
          onChange={(v) =>
            bearbeite((x) => {
              x.name = v;
            })
          }
        />
        <WahlFeld
          label="Anbieter"
          wert={guthaben.provider}
          optionen={anb}
          onChange={(v) =>
            bearbeite((x) => {
              x.provider = v;
            })
          }
        />
        <WahlFeld
          label="Art"
          wert={guthaben.kind}
          optionen={[
            ["pool", "Guthaben"],
            ["voucher", "Gutschein"],
          ]}
          onChange={(v) =>
            bearbeite((x) => {
              x.kind = v;
            })
          }
        />
        <ZahlFeld
          label={gut ? "Wert je Gutschein" : "Betrag"}
          einheit="€"
          min={0}
          wert={guthaben.value}
          onChange={(v) =>
            bearbeite((x) => {
              x.value = zahl(v);
            })
          }
        />
        {gut && (
          <ZahlFeld
            label="Anzahl"
            min={1}
            wert={guthaben.count}
            onChange={(v) =>
              bearbeite((x) => {
                x.count = zahl(v);
              })
            }
          />
        )}
        <WahlFeld
          label="Besitz"
          wert={guthaben.erwerb || "vorhanden"}
          optionen={[
            ["vorhanden", "vorhanden"],
            ["kauf", "noch kaufen"],
          ]}
          onChange={(v) =>
            bearbeite((x) => {
              x.erwerb = v;
            })
          }
        />
        <ZahlFeld
          label={kauf ? "Kaufpreis" : "Dafür bezahlt"}
          einheit="€"
          min={0}
          wert={guthaben.price}
          platzhalter={kauf ? "" : "nichts"}
          onChange={(v) =>
            bearbeite((x) => {
              x.price = zahl(v);
            })
          }
        />
        <DatumFeld
          label="gültig ab"
          wert={guthaben.from}
          onChange={(v) =>
            bearbeite((x) => {
              x.from = v;
            })
          }
        />
        <DatumFeld
          label="gültig bis"
          wert={guthaben.to}
          onChange={(v) =>
            bearbeite((x) => {
              x.to = v;
            })
          }
        />
      </Formular>
      <Haken
        aktiv={guthaben.auto !== false}
        label="Schon beim nächsten Ladevorgang verrechnen, wie in der App des Anbieters"
        onChange={(v) =>
          bearbeite((x) => {
            x.auto = v;
          })
        }
      />
      <div>
        <Weg
          text="Guthaben löschen"
          onClick={() =>
            edit((s) => {
              s.credits.splice(i, 1);
            })
          }
        />
      </div>
    </Klappzeile>
  );
}

// Karte „Guthaben und Gutscheine“.
export function GuthabenUndGutscheine({
  dazu,
  erster,
  stand,
  edit,
  neu,
  farbe,
  name,
  anb,
}: {
  dazu: Anhaengen;
  erster: string;
  stand: Szenario;
  edit: Edit;
  neu: string;
  farbe: (id: string) => string;
  name: (id: string) => string;
  anb: Auswahl;
}) {
  return (
    <Karte
      titel="Guthaben und Gutscheine"
      rechts={mehr(
        "Neues Guthaben",
        () =>
          dazu("credits", {
            id: uid("c"),
            provider: erster,
            name: "Guthaben",
            kind: "pool",
            value: 20,
            erwerb: "vorhanden",
            price: "",
            count: 1,
            auto: false,
            from: "",
            to: "",
          }),
        !erster,
      )}
      info={
        <>
          <p>
            Guthaben wird über beliebig viele Ladevorgänge verrechnet. Ein Gutschein gilt für einen Vorgang, der Rest
            verfällt.
          </p>
          <p>
            Hast du für vorhandenes Guthaben etwas bezahlt, trage den Betrag ein. Der Planer setzt es dann nur ein, wenn
            Laden sonst teurer wäre, und hebt es andernfalls auf. Ohne Betrag gilt es als kostenlos.
          </p>
          <p>Bei „noch kaufen“ entscheidet der Planer, ob sich der Kauf lohnt, und rechnet den Kaufpreis ein.</p>
        </>
      }
    >
      {stand.credits.map((guthaben, i) => (
        <Guthaben
          key={guthaben.id}
          guthaben={guthaben}
          i={i}
          edit={edit}
          neu={neu}
          farbe={farbe}
          name={name}
          anb={anb}
        />
      ))}
    </Karte>
  );
}

// Eine Aktion mit ihren Bedingungen und Stufen.
function Aktion({
  aktion,
  i,
  edit,
  neu,
  farbe,
  name,
  anb,
}: {
  aktion: Aktionsangaben;
  i: number;
  edit: Edit;
  neu: string;
  farbe: (id: string) => string;
  name: (id: string) => string;
  anb: Auswahl;
}) {
  const bearbeite = (fn: (x: Aktionsangaben) => void) => edit((s) => fn(s.actions[i]));
  const aktionsart = aktion.type || "pct";
  return (
    <Klappzeile
      auf={aktion.id === neu && "hin"}
      punkt={farbe(aktion.provider)}
      name={`${name(aktion.provider)}: ${aktion.name}`}
      neben={spanne(aktion.from, aktion.to)}
      wert={
        aktionsart === "pct"
          ? `${aktion.uses || 0} × −${aktion.pct || 0} %`
          : aktionsart === "cb"
            ? `${cent(Number(aktion.rate))} je kWh`
            : `bis ${eur(Math.max(0, ...(aktion.tiers ?? []).map((x) => +x.reward || 0)))}`
      }
    >
      <Formular>
        <TextFeld
          label="Bezeichnung"
          wert={aktion.name}
          onChange={(v) =>
            bearbeite((x) => {
              x.name = v;
            })
          }
        />
        <WahlFeld
          label="Anbieter"
          wert={aktion.provider}
          optionen={anb}
          onChange={(v) =>
            bearbeite((x) => {
              x.provider = v;
            })
          }
        />
        <WahlFeld
          label="Art"
          wert={aktionsart}
          optionen={[
            ["pct", "Rabatt"],
            ["cb", "Cashback"],
            ["first", "Startbonus"],
          ]}
          onChange={(v) =>
            bearbeite((x) => {
              x.type = v;
              x.pct ??= 50;
              x.uses ??= 1;
              x.capKwh ??= "";
              x.rate ??= 0.2;
              x.rewardTo ??= "";
              x.tiers ??= [];
            })
          }
        />
        {aktionsart === "pct" && (
          <>
            <ZahlFeld
              label="Rabatt"
              einheit="%"
              min={0}
              max={100}
              wert={aktion.pct}
              onChange={(v) =>
                bearbeite((x) => {
                  x.pct = zahl(v);
                })
              }
            />
            <ZahlFeld
              label="Anzahl Vorgänge"
              min={0}
              wert={aktion.uses}
              onChange={(v) =>
                bearbeite((x) => {
                  x.uses = zahl(v);
                })
              }
            />
            <ZahlFeld
              label="Höchstens je Vorgang"
              einheit="kWh"
              min={0}
              wert={aktion.capKwh}
              platzhalter="unbegrenzt"
              onChange={(v) =>
                bearbeite((x) => {
                  x.capKwh = zahl(v);
                })
              }
            />
          </>
        )}
        {aktionsart === "cb" && (
          <ZahlFeld
            label="Cashback"
            einheit="€/kWh"
            min={0}
            wert={aktion.rate}
            onChange={(v) =>
              bearbeite((x) => {
                x.rate = zahl(v);
              })
            }
          />
        )}
        <DatumFeld
          label={aktionsart === "first" ? "erster Vorgang ab" : "gültig ab"}
          wert={aktion.from}
          onChange={(v) =>
            bearbeite((x) => {
              x.from = v;
            })
          }
        />
        <DatumFeld
          label={aktionsart === "first" ? "erster Vorgang bis" : "gültig bis"}
          wert={aktion.to}
          onChange={(v) =>
            bearbeite((x) => {
              x.to = v;
            })
          }
        />
        {aktionsart === "first" && (
          <DatumFeld
            label="Bonus einlösbar bis"
            wert={aktion.rewardTo}
            onChange={(v) =>
              bearbeite((x) => {
                x.rewardTo = v;
              })
            }
          />
        )}
      </Formular>
      {aktionsart === "first" && (
        <>
          <div className="ui-zwischen">Bonusstufen</div>
          {(aktion.tiers ?? []).map((stufe, nummer) => (
            <Teil
              key={nummer}
              text="Stufe entfernen"
              onWeg={() =>
                bearbeite((y) => {
                  y.tiers?.splice(nummer, 1);
                })
              }
            >
              <ZahlFeld
                label="erster Vorgang ab"
                einheit="€"
                min={0}
                wert={stufe.min}
                onChange={(v) =>
                  bearbeite((y) => {
                    y.tiers![nummer].min = zahl(v);
                  })
                }
              />
              <ZahlFeld
                label="Bonus"
                einheit="€"
                min={0}
                wert={stufe.reward}
                onChange={(v) =>
                  bearbeite((y) => {
                    y.tiers![nummer].reward = zahl(v);
                  })
                }
              />
            </Teil>
          ))}
          <div className="ui-reihe" style={{ marginTop: 10 }}>
            {mehr("Weitere Stufe", () =>
              bearbeite((x) => {
                (x.tiers ||= []).push({ min: "", reward: "" });
              }),
            )}
          </div>
        </>
      )}
      <Weg
        text="Aktion löschen"
        onClick={() =>
          edit((s) => {
            s.actions.splice(i, 1);
          })
        }
      />
    </Klappzeile>
  );
}

// Karte „Aktionen“: Rabatte, Cashback und Startboni.
export function Aktionen({
  dazu,
  erster,
  stand,
  edit,
  neu,
  farbe,
  name,
  anb,
}: {
  dazu: Anhaengen;
  erster: string;
  stand: Szenario;
  edit: Edit;
  neu: string;
  farbe: (id: string) => string;
  name: (id: string) => string;
  anb: Auswahl;
}) {
  return (
    <Karte
      titel="Aktionen"
      rechts={mehr(
        "Neue Aktion",
        () =>
          dazu("actions", {
            id: uid("a"),
            type: "pct",
            provider: erster,
            name: "Rabatt",
            pct: 50,
            uses: 1,
            capKwh: "",
            from: "",
            to: "",
          }),
        !erster,
      )}
      info={
        <p>
          Ein Rabatt gilt für eine bestimmte Zahl von Ladevorgängen. Cashback wird je kWh ausgezahlt. Beim Startbonus
          bestimmt der Betrag des ersten Ladevorgangs die Höhe, verrechnet wird er danach.
        </p>
      }
    >
      {stand.actions.map((aktion, i) => (
        <Aktion key={aktion.id} aktion={aktion} i={i} edit={edit} neu={neu} farbe={farbe} name={name} anb={anb} />
      ))}
    </Karte>
  );
}

// Ein Abo-Tarif.
function Abo({
  abo,
  i,
  edit,
  neu,
  farbe,
  name,
  anb,
}: {
  abo: AboTarif;
  i: number;
  edit: Edit;
  neu: string;
  farbe: (id: string) => string;
  name: (id: string) => string;
  anb: Auswahl;
}) {
  const bearbeite = (fn: (x: AboTarif) => void) => edit((s) => fn(s.subs[i]));
  return (
    <Klappzeile
      auf={abo.id === neu && "hin"}
      punkt={farbe(abo.provider)}
      name={`${name(abo.provider)}: ${abo.name}`}
      wert={cent(+abo.price)}
      neben={`${eur(+abo.fee)} im Monat${abo.activeTo ? `, aktiv bis ${dlang(abo.activeTo)}` : ""}`}
    >
      <Formular>
        <TextFeld
          label="Bezeichnung"
          wert={abo.name}
          onChange={(v) =>
            bearbeite((x) => {
              x.name = v;
            })
          }
        />
        <WahlFeld
          label="Anbieter"
          wert={abo.provider}
          optionen={anb}
          onChange={(v) =>
            bearbeite((x) => {
              x.provider = v;
            })
          }
        />
        <ZahlFeld
          label="Gebühr im Monat"
          einheit="€"
          min={0}
          wert={abo.fee}
          onChange={(v) =>
            bearbeite((x) => {
              x.fee = zahl(v);
            })
          }
        />
        <ZahlFeld
          label="Preis"
          einheit="€/kWh"
          min={0}
          wert={abo.price}
          onChange={(v) =>
            bearbeite((x) => {
              x.price = zahl(v);
            })
          }
        />
        <ZahlFeld
          label="Mindestlaufzeit"
          einheit="Monate"
          min={1}
          wert={abo.months}
          onChange={(v) =>
            bearbeite((x) => {
              x.months = zahl(v);
            })
          }
        />
        <DatumFeld
          label="buchbar ab"
          wert={abo.from}
          onChange={(v) =>
            bearbeite((x) => {
              x.from = v;
            })
          }
        />
        <DatumFeld
          label="buchbar bis"
          wert={abo.to}
          onChange={(v) =>
            bearbeite((x) => {
              x.to = v;
            })
          }
        />
        <DatumFeld
          label="schon aktiv bis"
          wert={abo.activeTo}
          onChange={(v) =>
            bearbeite((x) => {
              x.activeTo = v;
            })
          }
        />
      </Formular>
      <Weg
        text="Abo löschen"
        onClick={() =>
          edit((s) => {
            s.subs.splice(i, 1);
          })
        }
      />
    </Klappzeile>
  );
}

// Karte „Abo-Tarife“.
export function AboTarife({
  dazu,
  erster,
  stand,
  edit,
  neu,
  farbe,
  name,
  anb,
}: {
  dazu: Anhaengen;
  erster: string;
  stand: Szenario;
  edit: Edit;
  neu: string;
  farbe: (id: string) => string;
  name: (id: string) => string;
  anb: Auswahl;
}) {
  return (
    <Karte
      titel="Abo-Tarife"
      rechts={mehr(
        "Neues Abo",
        () =>
          dazu("subs", {
            id: uid("s"),
            provider: erster,
            name: "Abo",
            fee: 9.99,
            price: 0.39,
            months: 1,
            from: "",
            to: "",
            activeTo: "",
          }),
        !erster,
      )}
      info={
        <p>
          Ein Abo kostet eine monatliche Gebühr und senkt den Preis je kWh. Der Planer schließt es nur ab, wenn es sich
          lohnt. Läuft es schon, trage bei „schon aktiv bis“ das Ende ein, bis dahin rechnet er keine Gebühr.
        </p>
      }
    >
      {(stand.subs ?? []).map((abo, i) => (
        <Abo key={abo.id} abo={abo} i={i} edit={edit} neu={neu} farbe={farbe} name={name} anb={anb} />
      ))}
    </Karte>
  );
}
