// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Eingaben eines Szenarios. `edit` ändert das aktive Szenario (mit Rückgängig),
// Berechnung und Speicherung stößt die Seite selbst an.

import { useState, type ReactNode } from "react";
import { Karte, Klappzeile } from "./ui/Bausteine";
import { DatumFeld, Formular, Haken, Mehrfach, TextFeld, WahlFeld, ZahlFeld } from "./ui/Formular";
import { isoLokal, plusTage } from "./ui/zeitraum";
import { ct, demandKwh, dlang, dtag, eur, kw, priceOn, sortDem, uid } from "./ladeplanerDaten";

type Edit = (fn: (s: any) => void) => void;

interface Props {
  st: any;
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

export function LadeplanerAngaben({ st, edit, farbe, name, geplant, undo }: Props) {
  const [neu, setNeu] = useState("");
  const anb = st.providers.map((p: any) => [p.id, p.name] as [string, string]);
  const dazu = (liste: string, e: any) => {
    setNeu(e.id);
    edit((s) => {
      (s[liste] ||= []).push(e);
      if (liste === "demands") sortDem(s);
    });
  };

  const erster = st.providers[0]?.id ?? "";
  const mehr = (l: string, fn: () => void, gesperrt = false) => (
    <button type="button" className="ui-btn" disabled={gesperrt} onClick={fn}>
      {l}
    </button>
  );

  const zahlung: Array<[string, string]> = [
    ["", "nur Geld"],
    ...st.credits.map((c: any) => [c.id, `${name(c.provider)}: ${c.name}`]),
    ...st.actions
      .filter((a: any) => a.type === "first")
      .map((a: any) => [`bonus:${a.id}`, `${name(a.provider)}: ${a.name}`]),
  ];

  const rabatte: Array<[string, string]> = [
    ["", "keine"],
    ...st.actions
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
              const l = st.demands
                .map((d: any) => d.date)
                .filter(Boolean)
                .sort()
                .pop();

              dazu("demands", {
                id: uid("d"),
                date: l ? plusTage(l, 7) : isoLokal(),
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
        {st.demands.length === 0 && <div className="ui-leer">Es ist noch kein Bedarf eingetragen.</div>}
        {st.demands.map((d: any, i: number) => {
          const done = d.done ?? [];
          const menge = demandKwh(d, st);
          const ed = (fn: (x: any) => void) => edit((s) => fn(s.demands[i]));
          const plan = geplant(d);
          return (
            <Klappzeile
              key={d.id}
              auf={d.id === neu && "hin"}
              name={dtag(d.date)}
              wert={kw(menge)}
              neben={
                [
                  d.mode === "km" && `${(+d.km || 0).toLocaleString("de-DE")} km`,
                  done.length > 0 && `${kw(done.reduce((s: number, x: any) => s + (+x.kwh || 0), 0))} geladen`,
                  (d.off ?? []).length > 0 &&
                    `${st.providers.filter((p: any) => !d.off.includes(p.id)).length} von ${st.providers.length} Anbietern`,
                ]
                  .filter(Boolean)
                  .join(", ") || undefined
              }
            >
              <Formular eng>
                <DatumFeld
                  label="Datum"
                  wert={d.date}
                  onChange={(v) =>
                    edit((s) => {
                      s.demands[i].date = v;
                      sortDem(s);
                    })
                  }
                />
                <WahlFeld
                  label="Angabe in"
                  wert={d.mode}
                  optionen={[
                    ["kwh", "kWh"],
                    ["km", "km"],
                  ]}
                  onChange={(v) =>
                    ed((x) => {
                      x.mode = v;
                    })
                  }
                />
                {d.mode === "km" ? (
                  <ZahlFeld
                    label="Strecke"
                    einheit="km"
                    min={0}
                    wert={d.km}
                    hinweis={`etwa ${kw(menge)}`}
                    onChange={(v) =>
                      ed((x) => {
                        x.km = zahl(v);
                      })
                    }
                  />
                ) : (
                  <ZahlFeld
                    label="Menge"
                    einheit="kWh"
                    min={0}
                    wert={d.kwh}
                    onChange={(v) =>
                      ed((x) => {
                        x.kwh = zahl(v);
                      })
                    }
                  />
                )}
                <ZahlFeld
                  label="Ladestopps"
                  min={1}
                  wert={d.stops}
                  platzhalter={`mind. ${Math.max(1, Math.ceil(menge / (+st.maxKwh || 60)))}`}
                  hinweis="leer: so wenige wie nötig"
                  onChange={(v) =>
                    ed((x) => {
                      x.stops = zahl(v);
                    })
                  }
                />
              </Formular>
              <div className="ui-zwischen">Anbieter auf der Strecke</div>
              <Mehrfach
                label="Anbieter auf der Strecke"
                optionen={st.providers.map((p: any) => ({ v: p.id, l: p.name, farbe: farbe(p.id) }))}
                an={(v) => !(d.off ?? []).includes(v)}
                onToggle={(v) =>
                  ed((x) => {
                    x.off = (x.off ?? []).includes(v) ? x.off.filter((y: string) => y !== v) : [...(x.off ?? []), v];
                  })
                }
              />
              <div className="ui-zwischen">Schon geladen</div>
              {done.map((g: any, k: number) => {
                const p = st.providers.find((y: any) => y.id === g.provider);
                const tarif = p && d.date ? priceOn(p, d.date) : 0;
                const eg = (fn: (x: any) => void) => ed((x) => fn(x.done[k]));
                const preis = g.price !== "" && g.price != null ? +g.price : tarif;
                const guthaben = zahlung.find(([v]) => v === (g.credit || ""))?.[1] ?? "unbekanntes Guthaben";
                const betrag = g.amt !== "" && g.amt != null ? ` (${eur(+g.amt)})` : "";
                const rabatt = rabatte.find(([v]) => v === g.action)?.[1] ?? "";
                return (
                  <Klappzeile
                    key={k}
                    punkt={farbe(g.provider)}
                    name={p?.name ?? "unbekannt"}
                    wert={kw(+g.kwh || 0)}
                    neben={[ct(preis), guthaben + betrag, ...(g.action ? [rabatt] : [])].join(", ")}
                  >
                    <Formular>
                      <WahlFeld
                        label="Geladen bei"
                        wert={g.provider}
                        optionen={anb}
                        onChange={(v) =>
                          eg((x) => {
                            x.provider = v;
                          })
                        }
                      />
                      <ZahlFeld
                        label="Menge"
                        einheit="kWh"
                        min={0}
                        wert={g.kwh}
                        onChange={(v) =>
                          eg((x) => {
                            x.kwh = zahl(v);
                          })
                        }
                      />
                      <ZahlFeld
                        label="Preis"
                        einheit="€/kWh"
                        min={0}
                        wert={g.price}
                        platzhalter={String(tarif).replace(".", ",")}
                        hinweis="leer: laut Tarif"
                        onChange={(v) =>
                          eg((x) => {
                            x.price = zahl(v);
                          })
                        }
                      />
                      <WahlFeld
                        label="Bezahlt mit"
                        wert={g.credit || ""}
                        optionen={zahlung}
                        onChange={(v) =>
                          eg((x) => {
                            x.credit = v;
                          })
                        }
                      />
                      {g.credit && (
                        <ZahlFeld
                          label="Davon aus Guthaben"
                          einheit="€"
                          min={0}
                          wert={g.amt}
                          platzhalter="so viel wie möglich"
                          onChange={(v) =>
                            eg((x) => {
                              x.amt = zahl(v);
                            })
                          }
                        />
                      )}
                      <WahlFeld
                        label="Rabattaktion"
                        wert={g.action || ""}
                        optionen={rabatte}
                        onChange={(v) =>
                          eg((x) => {
                            x.action = v;
                          })
                        }
                      />
                    </Formular>
                    <Weg
                      text="Ladevorgang entfernen"
                      onClick={() =>
                        ed((x) => {
                          x.done.splice(k, 1);
                        })
                      }
                    />
                  </Klappzeile>
                );
              })}
              <div className="ui-reihe" style={{ marginTop: 8 }}>
                {plan.length > 0 &&
                  mehr(plan.length > 1 ? "Nächsten Stopp übernehmen" : "Stopp aus Plan übernehmen", () =>
                    ed((x) => {
                      (x.done ||= []).push(plan[0]);
                      x.planRest = plan.length > 1 || x.planRest !== false;
                    }),
                  )}
                {plan.length > 1 &&
                  mehr(`Alle ${plan.length} Stopps übernehmen`, () =>
                    ed((x) => {
                      (x.done ||= []).push(...plan);
                      x.planRest = false;
                    }),
                  )}
                {mehr(
                  "Von Hand eintragen",
                  () =>
                    ed((x) => {
                      (x.done ||= []).push(leer(x));
                      x.planRest ??= true;
                    }),
                  !erster,
                )}
              </div>
              {done.length > 0 && (
                <Haken
                  an={!!d.planRest}
                  label="Restbedarf weiter planen"
                  onChange={(v) =>
                    ed((x) => {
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
        {st.providers.map((p: any, i: number) => {
          const ed = (fn: (x: any) => void) => edit((s) => fn(s.providers[i]));
          const bef = (p.specials ?? []).filter((x: any) => x.price !== "" && x.price != null);
          const haengt = [...st.credits, ...st.actions, ...st.subs].filter((x: any) => x.provider === p.id).length;
          return (
            <Klappzeile
              key={p.id}
              auf={p.id === neu && "hin"}
              punkt={farbe(p.id)}
              name={p.name}
              wert={p.price === "" ? "–" : ct(+p.price)}
              neben={bef.map((x: any) => `${ct(+x.price)} ${spanne(x.from, x.to)}`).join(", ") || undefined}
            >
              <Formular>
                <TextFeld
                  label="Name"
                  wert={p.name}
                  onChange={(v) =>
                    ed((x) => {
                      x.name = v;
                    })
                  }
                />
                <ZahlFeld
                  label="Regulärer Preis"
                  einheit="€/kWh"
                  min={0}
                  wert={p.price}
                  onChange={(v) =>
                    ed((x) => {
                      x.price = zahl(v);
                    })
                  }
                />
              </Formular>
              {(p.specials ?? []).map((x: any, k: number) => (
                <Teil
                  key={k}
                  text="Befristeten Preis entfernen"
                  onWeg={() =>
                    ed((y) => {
                      y.specials.splice(k, 1);
                    })
                  }
                >
                  <ZahlFeld
                    label="Befristeter Preis"
                    einheit="€/kWh"
                    min={0}
                    wert={x.price}
                    onChange={(v) =>
                      ed((y) => {
                        y.specials[k].price = zahl(v);
                      })
                    }
                  />
                  <DatumFeld
                    label="ab"
                    wert={x.from}
                    hinweis="leer: sofort"
                    onChange={(v) =>
                      ed((y) => {
                        y.specials[k].from = v;
                      })
                    }
                  />
                  <DatumFeld
                    label="bis"
                    wert={x.to}
                    onChange={(v) =>
                      ed((y) => {
                        y.specials[k].to = v;
                      })
                    }
                  />
                </Teil>
              ))}
              <div className="ui-reihe" style={{ marginTop: 10 }}>
                {mehr("Befristeter Preis", () =>
                  ed((x) => {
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
        {st.credits.map((c: any, i: number) => {
          const ed = (fn: (x: any) => void) => edit((s) => fn(s.credits[i]));
          const kauf = c.erwerb === "kauf";
          const gut = c.kind === "voucher";
          return (
            <Klappzeile
              key={c.id}
              auf={c.id === neu && "hin"}
              punkt={farbe(c.provider)}
              name={`${name(c.provider)}: ${c.name}`}
              wert={gut ? `${c.count || 0} × ${eur(+c.value)}` : eur(+c.value)}
              neben={`${kauf ? `kaufbar für ${eur(+c.price)}` : +c.price > 0 ? `bezahlt ${eur(+c.price)}` : "kostenlos"}, ${spanne(c.from, c.to)}`}
            >
              <Formular>
                <TextFeld
                  label="Bezeichnung"
                  wert={c.name}
                  onChange={(v) =>
                    ed((x) => {
                      x.name = v;
                    })
                  }
                />
                <WahlFeld
                  label="Anbieter"
                  wert={c.provider}
                  optionen={anb}
                  onChange={(v) =>
                    ed((x) => {
                      x.provider = v;
                    })
                  }
                />
                <WahlFeld
                  label="Art"
                  wert={c.kind}
                  optionen={[
                    ["pool", "Guthaben"],
                    ["voucher", "Gutschein"],
                  ]}
                  onChange={(v) =>
                    ed((x) => {
                      x.kind = v;
                    })
                  }
                />
                <ZahlFeld
                  label={gut ? "Wert je Gutschein" : "Betrag"}
                  einheit="€"
                  min={0}
                  wert={c.value}
                  onChange={(v) =>
                    ed((x) => {
                      x.value = zahl(v);
                    })
                  }
                />
                {gut && (
                  <ZahlFeld
                    label="Anzahl"
                    min={1}
                    wert={c.count}
                    onChange={(v) =>
                      ed((x) => {
                        x.count = zahl(v);
                      })
                    }
                  />
                )}
                <WahlFeld
                  label="Besitz"
                  wert={c.erwerb || "vorhanden"}
                  optionen={[
                    ["vorhanden", "vorhanden"],
                    ["kauf", "noch kaufen"],
                  ]}
                  onChange={(v) =>
                    ed((x) => {
                      x.erwerb = v;
                    })
                  }
                />
                <ZahlFeld
                  label={kauf ? "Kaufpreis" : "Dafür bezahlt"}
                  einheit="€"
                  min={0}
                  wert={c.price}
                  platzhalter={kauf ? "" : "nichts"}
                  onChange={(v) =>
                    ed((x) => {
                      x.price = zahl(v);
                    })
                  }
                />
                <DatumFeld
                  label="gültig ab"
                  wert={c.from}
                  onChange={(v) =>
                    ed((x) => {
                      x.from = v;
                    })
                  }
                />
                <DatumFeld
                  label="gültig bis"
                  wert={c.to}
                  onChange={(v) =>
                    ed((x) => {
                      x.to = v;
                    })
                  }
                />
              </Formular>
              <Haken
                an={c.auto !== false}
                label="Schon beim nächsten Ladevorgang verrechnen, wie in der App des Anbieters"
                onChange={(v) =>
                  ed((x) => {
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
        {st.actions.map((a: any, i: number) => {
          const ed = (fn: (x: any) => void) => edit((s) => fn(s.actions[i]));
          const t = a.type || "pct";
          return (
            <Klappzeile
              key={a.id}
              auf={a.id === neu && "hin"}
              punkt={farbe(a.provider)}
              name={`${name(a.provider)}: ${a.name}`}
              neben={spanne(a.from, a.to)}
              wert={
                t === "pct"
                  ? `${a.uses || 0} × −${a.pct || 0} %`
                  : t === "cb"
                    ? `${ct(+a.rate)} je kWh`
                    : `bis ${eur(Math.max(0, ...(a.tiers ?? []).map((x: any) => +x.reward || 0)))}`
              }
            >
              <Formular>
                <TextFeld
                  label="Bezeichnung"
                  wert={a.name}
                  onChange={(v) =>
                    ed((x) => {
                      x.name = v;
                    })
                  }
                />
                <WahlFeld
                  label="Anbieter"
                  wert={a.provider}
                  optionen={anb}
                  onChange={(v) =>
                    ed((x) => {
                      x.provider = v;
                    })
                  }
                />
                <WahlFeld
                  label="Art"
                  wert={t}
                  optionen={[
                    ["pct", "Rabatt"],
                    ["cb", "Cashback"],
                    ["first", "Startbonus"],
                  ]}
                  onChange={(v) =>
                    ed((x) => {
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
                {t === "pct" && (
                  <>
                    <ZahlFeld
                      label="Rabatt"
                      einheit="%"
                      min={0}
                      max={100}
                      wert={a.pct}
                      onChange={(v) =>
                        ed((x) => {
                          x.pct = zahl(v);
                        })
                      }
                    />
                    <ZahlFeld
                      label="Anzahl Vorgänge"
                      min={0}
                      wert={a.uses}
                      onChange={(v) =>
                        ed((x) => {
                          x.uses = zahl(v);
                        })
                      }
                    />
                    <ZahlFeld
                      label="Höchstens je Vorgang"
                      einheit="kWh"
                      min={0}
                      wert={a.capKwh}
                      platzhalter="unbegrenzt"
                      onChange={(v) =>
                        ed((x) => {
                          x.capKwh = zahl(v);
                        })
                      }
                    />
                  </>
                )}
                {t === "cb" && (
                  <ZahlFeld
                    label="Cashback"
                    einheit="€/kWh"
                    min={0}
                    wert={a.rate}
                    onChange={(v) =>
                      ed((x) => {
                        x.rate = zahl(v);
                      })
                    }
                  />
                )}
                <DatumFeld
                  label={t === "first" ? "erster Vorgang ab" : "gültig ab"}
                  wert={a.from}
                  onChange={(v) =>
                    ed((x) => {
                      x.from = v;
                    })
                  }
                />
                <DatumFeld
                  label={t === "first" ? "erster Vorgang bis" : "gültig bis"}
                  wert={a.to}
                  onChange={(v) =>
                    ed((x) => {
                      x.to = v;
                    })
                  }
                />
                {t === "first" && (
                  <DatumFeld
                    label="Bonus einlösbar bis"
                    wert={a.rewardTo}
                    onChange={(v) =>
                      ed((x) => {
                        x.rewardTo = v;
                      })
                    }
                  />
                )}
              </Formular>
              {t === "first" && (
                <>
                  <div className="ui-zwischen">Bonusstufen</div>
                  {(a.tiers ?? []).map((x: any, k: number) => (
                    <Teil
                      key={k}
                      text="Stufe entfernen"
                      onWeg={() =>
                        ed((y) => {
                          y.tiers.splice(k, 1);
                        })
                      }
                    >
                      <ZahlFeld
                        label="erster Vorgang ab"
                        einheit="€"
                        min={0}
                        wert={x.min}
                        onChange={(v) =>
                          ed((y) => {
                            y.tiers[k].min = zahl(v);
                          })
                        }
                      />
                      <ZahlFeld
                        label="Bonus"
                        einheit="€"
                        min={0}
                        wert={x.reward}
                        onChange={(v) =>
                          ed((y) => {
                            y.tiers[k].reward = zahl(v);
                          })
                        }
                      />
                    </Teil>
                  ))}
                  <div className="ui-reihe" style={{ marginTop: 10 }}>
                    {mehr("Weitere Stufe", () =>
                      ed((x) => {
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
        {(st.subs ?? []).map((z: any, i: number) => {
          const ed = (fn: (x: any) => void) => edit((s) => fn(s.subs[i]));
          return (
            <Klappzeile
              key={z.id}
              auf={z.id === neu && "hin"}
              punkt={farbe(z.provider)}
              name={`${name(z.provider)}: ${z.name}`}
              wert={ct(+z.price)}
              neben={`${eur(+z.fee)} im Monat${z.activeTo ? `, aktiv bis ${dlang(z.activeTo)}` : ""}`}
            >
              <Formular>
                <TextFeld
                  label="Bezeichnung"
                  wert={z.name}
                  onChange={(v) =>
                    ed((x) => {
                      x.name = v;
                    })
                  }
                />
                <WahlFeld
                  label="Anbieter"
                  wert={z.provider}
                  optionen={anb}
                  onChange={(v) =>
                    ed((x) => {
                      x.provider = v;
                    })
                  }
                />
                <ZahlFeld
                  label="Gebühr im Monat"
                  einheit="€"
                  min={0}
                  wert={z.fee}
                  onChange={(v) =>
                    ed((x) => {
                      x.fee = zahl(v);
                    })
                  }
                />
                <ZahlFeld
                  label="Preis"
                  einheit="€/kWh"
                  min={0}
                  wert={z.price}
                  onChange={(v) =>
                    ed((x) => {
                      x.price = zahl(v);
                    })
                  }
                />
                <ZahlFeld
                  label="Mindestlaufzeit"
                  einheit="Monate"
                  min={1}
                  wert={z.months}
                  onChange={(v) =>
                    ed((x) => {
                      x.months = zahl(v);
                    })
                  }
                />
                <DatumFeld
                  label="buchbar ab"
                  wert={z.from}
                  onChange={(v) =>
                    ed((x) => {
                      x.from = v;
                    })
                  }
                />
                <DatumFeld
                  label="buchbar bis"
                  wert={z.to}
                  onChange={(v) =>
                    ed((x) => {
                      x.to = v;
                    })
                  }
                />
                <DatumFeld
                  label="schon aktiv bis"
                  wert={z.activeTo}
                  onChange={(v) =>
                    ed((x) => {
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
            wert={st.cons}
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
            wert={st.maxKwh}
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
            wert={st.stopCost}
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
            wert={st.lambda}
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
            wert={st.refPrice}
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
