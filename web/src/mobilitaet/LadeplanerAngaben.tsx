// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Eingaben eines Szenarios. `edit` ändert das aktive Szenario (mit Rückgängig),
// Berechnung und Speicherung stößt die Seite selbst an.

import { useState, type ReactNode } from "react";
import { Karte, Klappzeile } from "../ui/Bausteine";
import { DatumFeld, Formular, Haken, Mehrfach, TextFeld, WahlFeld, ZahlFeld } from "../ui/Formular";
import { isoLokal, plusTage } from "../ui/zeitraum";
import { cent, demandKwh, dlang, dtag, eur, kw, priceOn, sortDem, uid } from "./ladeplanerDaten";

type Edit = (fn: (s: any) => void) => void;

interface Props {
  stand: any;
  edit: Edit;
  farbe: (id: string) => string;
  name: (id: string) => string;
  geplant: (d: any) => any[];
  undo?: () => void;
}

const zahl = (v: number | "") => v;

const spanne = (von: string, bis: string) =>
  von && bis ? `${dlang(von)} bis ${dlang(bis)}` : von ? `ab ${dlang(von)}` : bis ? `bis ${dlang(bis)}` : "unbefristet";

const Weg = ({ text, onClick }: { text: string; onClick: () => void }) => (
  <button type="button" className="ui-btn gefahr" style={{ marginTop: 12 }} onClick={onClick}>
    {text}
  </button>
);

const Teil = ({ children, onWeg, text }: { children: ReactNode; onWeg: () => void; text: string }) => (
  <div className="lp-teil">
    <Formular eng>{children}</Formular>
    <button type="button" className="ui-btn" style={{ marginTop: 8 }} onClick={onWeg}>
      {text}
    </button>
  </div>
);

export function LadeplanerAngaben({ stand, edit, farbe, name, geplant, undo }: Props) {
  const [neu, setNeu] = useState("");
  const anb = stand.providers.map((p: any) => [p.id, p.name] as [string, string]);
  const dazu = (liste: string, e: any) => {
    setNeu(e.id);
    edit((s) => {
      (s[liste] ||= []).push(e);
      if (liste === "demands") sortDem(s);
    });
  };

  const erster = stand.providers[0]?.id ?? "";
  const mehr = (l: string, fn: () => void, gesperrt = false) => (
    <button type="button" className="ui-btn" disabled={gesperrt} onClick={fn}>
      {l}
    </button>
  );

  const zahlung: Array<[string, string]> = [
    ["", "nur Geld"],
    ...stand.credits.map((c: any) => [c.id, `${name(c.provider)}: ${c.name}`]),
    ...stand.actions
      .filter((a: any) => a.type === "first")
      .map((a: any) => [`bonus:${a.id}`, `${name(a.provider)}: ${a.name}`]),
  ];

  const rabatte: Array<[string, string]> = [
    ["", "keine"],
    ...stand.actions
      .filter((a: any) => (a.type || "pct") === "pct")
      .map((a: any) => [a.id, `${name(a.provider)}: ${a.name}`]),
  ];

  const leer = (d: any) => ({
    provider: d.done?.[d.done.length - 1]?.provider || erster,
    kwh: "",
    price: "",
    credit: "",
    amt: "",
    action: "",
  });

  return (
    <div className="ui-stapel">
      <Karte
        titel="Ladebedarfe"
        rechts={
          <>
            {undo && mehr("Rückgängig", undo)}
            {mehr("Neuer Bedarf", () => {
              const letzte = stand.demands
                .map((d: any) => d.date)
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
            Trage ein, wann du unterwegs wie viel laden musst. Bereits geladene Mengen hältst du beim jeweiligen Tag
            fest, dann wird nur der Rest geplant.
          </p>
        }
      >
        {stand.demands.length === 0 && <div className="ui-leer">Es ist noch kein Bedarf eingetragen.</div>}
        {stand.demands.map((fahrt: any, i: number) => {
          const done = fahrt.done ?? [];
          const menge = demandKwh(fahrt, stand);
          const bearbeite = (fn: (x: any) => void) => edit((s) => fn(s.demands[i]));
          const plan = geplant(fahrt);
          return (
            <Klappzeile
              key={fahrt.id}
              auf={fahrt.id === neu && "hin"}
              name={dtag(fahrt.date)}
              wert={kw(menge)}
              neben={
                [
                  fahrt.mode === "km" && `${(+fahrt.km || 0).toLocaleString("de-DE")} km`,
                  done.length > 0 && `${kw(done.reduce((s: number, x: any) => s + (+x.kwh || 0), 0))} geladen`,
                  (fahrt.off ?? []).length > 0 &&
                    `${stand.providers.filter((p: any) => !fahrt.off.includes(p.id)).length} von ${stand.providers.length} Anbietern`,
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
                optionen={stand.providers.map((p: any) => ({ v: p.id, l: p.name, farbe: farbe(p.id) }))}
                istGewaehlt={(v) => !(fahrt.off ?? []).includes(v)}
                onToggle={(v) =>
                  bearbeite((x) => {
                    x.off = (x.off ?? []).includes(v) ? x.off.filter((y: string) => y !== v) : [...(x.off ?? []), v];
                  })
                }
              />
              <div className="ui-zwischen">Schon geladen</div>
              {done.map((ladung: any, nummer: number) => {
                const anbieter = stand.providers.find((y: any) => y.id === ladung.provider);
                const tarif = anbieter && fahrt.date ? priceOn(anbieter, fahrt.date) : 0;
                const bearbeiteLadung = (fn: (x: any) => void) => bearbeite((x) => fn(x.done[nummer]));
                const preis = ladung.price !== "" && ladung.price != null ? +ladung.price : tarif;
                const guthaben = zahlung.find(([v]) => v === (ladung.credit || ""))?.[1] ?? "unbekanntes Guthaben";
                const betrag = ladung.amt !== "" && ladung.amt != null ? ` (${eur(+ladung.amt)})` : "";
                const rabatt = rabatte.find(([v]) => v === ladung.action)?.[1] ?? "";
                return (
                  <Klappzeile
                    key={nummer}
                    punkt={farbe(ladung.provider)}
                    name={anbieter?.name ?? "unbekannt"}
                    wert={kw(+ladung.kwh || 0)}
                    neben={[cent(preis), guthaben + betrag, ...(ladung.action ? [rabatt] : [])].join(", ")}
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
                    <Weg
                      text="Ladevorgang entfernen"
                      onClick={() =>
                        bearbeite((x) => {
                          x.done.splice(nummer, 1);
                        })
                      }
                    />
                  </Klappzeile>
                );
              })}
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
        })}
      </Karte>

      <Karte
        titel="Anbieter und Tarife"
        rechts={mehr("Neuer Anbieter", () =>
          dazu("providers", { id: uid("p"), name: "Neuer Anbieter", price: 0.59, specials: [] }),
        )}
      >
        {stand.providers.map((anbieter: any, i: number) => {
          const bearbeite = (fn: (x: any) => void) => edit((s) => fn(s.providers[i]));
          const bef = (anbieter.specials ?? []).filter((x: any) => x.price !== "" && x.price != null);
          const haengt = [...stand.credits, ...stand.actions, ...stand.subs].filter(
            (x: any) => x.provider === anbieter.id,
          ).length;
          return (
            <Klappzeile
              key={anbieter.id}
              auf={anbieter.id === neu && "hin"}
              punkt={farbe(anbieter.id)}
              name={anbieter.name}
              wert={anbieter.price === "" ? "–" : cent(+anbieter.price)}
              neben={bef.map((x: any) => `${cent(+x.price)} ${spanne(x.from, x.to)}`).join(", ") || undefined}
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
              {(anbieter.specials ?? []).map((sonderpreis: any, nummer: number) => (
                <Teil
                  key={nummer}
                  text="Befristeten Preis entfernen"
                  onWeg={() =>
                    bearbeite((y) => {
                      y.specials.splice(nummer, 1);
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
                        y.specials[nummer].price = zahl(v);
                      })
                    }
                  />
                  <DatumFeld
                    label="ab"
                    wert={sonderpreis.from}
                    hinweis="leer: sofort"
                    onChange={(v) =>
                      bearbeite((y) => {
                        y.specials[nummer].from = v;
                      })
                    }
                  />
                  <DatumFeld
                    label="bis"
                    wert={sonderpreis.to}
                    onChange={(v) =>
                      bearbeite((y) => {
                        y.specials[nummer].to = v;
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
                    for (const l of ["credits", "actions", "subs"]) {
                      s[l] = (s[l] ?? []).filter((x: any) => x.provider !== g.id);
                    }
                  })
                }
              />
            </Klappzeile>
          );
        })}
      </Karte>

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
              Hast du für vorhandenes Guthaben etwas bezahlt, trage den Betrag ein. Der Planer setzt es dann nur ein,
              wenn Laden sonst teurer wäre, und hebt es andernfalls auf. Ohne Betrag gilt es als kostenlos.
            </p>
            <p>Bei „noch kaufen“ entscheidet der Planer, ob sich der Kauf lohnt, und rechnet den Kaufpreis ein.</p>
          </>
        }
      >
        {stand.credits.map((guthaben: any, i: number) => {
          const bearbeite = (fn: (x: any) => void) => edit((s) => fn(s.credits[i]));
          const kauf = guthaben.erwerb === "kauf";
          const gut = guthaben.kind === "voucher";
          return (
            <Klappzeile
              key={guthaben.id}
              auf={guthaben.id === neu && "hin"}
              punkt={farbe(guthaben.provider)}
              name={`${name(guthaben.provider)}: ${guthaben.name}`}
              wert={gut ? `${guthaben.count || 0} × ${eur(+guthaben.value)}` : eur(+guthaben.value)}
              neben={`${kauf ? `kaufbar für ${eur(+guthaben.price)}` : +guthaben.price > 0 ? `bezahlt ${eur(+guthaben.price)}` : "kostenlos"}, ${spanne(guthaben.from, guthaben.to)}`}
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
        })}
      </Karte>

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
        {stand.actions.map((aktion: any, i: number) => {
          const bearbeite = (fn: (x: any) => void) => edit((s) => fn(s.actions[i]));
          const aktionsart = aktion.type || "pct";
          return (
            <Klappzeile
              key={aktion.id}
              auf={aktion.id === neu && "hin"}
              punkt={farbe(aktion.provider)}
              name={`${name(aktion.provider)}: ${aktion.name}`}
              neben={spanne(aktion.from, aktion.to)}
              wert={
                aktionsart === "pct"
                  ? `${aktion.uses || 0} × −${aktion.pct || 0} %`
                  : aktionsart === "cb"
                    ? `${cent(+aktion.rate)} je kWh`
                    : `bis ${eur(Math.max(0, ...(aktion.tiers ?? []).map((x: any) => +x.reward || 0)))}`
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
                  {(aktion.tiers ?? []).map((stufe: any, nummer: number) => (
                    <Teil
                      key={nummer}
                      text="Stufe entfernen"
                      onWeg={() =>
                        bearbeite((y) => {
                          y.tiers.splice(nummer, 1);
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
                            y.tiers[nummer].min = zahl(v);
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
                            y.tiers[nummer].reward = zahl(v);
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
        })}
      </Karte>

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
            Ein Abo kostet eine monatliche Gebühr und senkt den Preis je kWh. Der Planer schließt es nur ab, wenn es
            sich lohnt. Läuft es schon, trage bei „schon aktiv bis“ das Ende ein, bis dahin rechnet er keine Gebühr.
          </p>
        }
      >
        {(stand.subs ?? []).map((abo: any, i: number) => {
          const bearbeite = (fn: (x: any) => void) => edit((s) => fn(s.subs[i]));
          return (
            <Klappzeile
              key={abo.id}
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
        })}
      </Karte>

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
    </div>
  );
}
