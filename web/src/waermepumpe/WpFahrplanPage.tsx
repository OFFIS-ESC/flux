// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Fahrplan“: Befehle an die Wärmepumpe zu festen Zeiten.

import { SteuerHinweis } from "../ui/geraetewahl";
import { Fragment, useCallback, useEffect, useState } from "react";
import { WpEmpfehlung } from "./WpEmpfehlung";
import {
  Hinweisbox,
  Karte,
  Legende,
  Meldung,
  Seite,
  Symbol,
  Umschalter,
  Weblinks,
  Zahlwahl,
  type Rueckmeldung,
} from "../ui/Bausteine";
import { WP_FARBEN } from "../ui/farben";
import { sende } from "../rahmen/server";
import {
  EINHEITEN,
  name,
  useSteuerung,
  wertText,
  type Aktion,
  type HeishaBefehl,
  type Schaltpunkt,
} from "./wpSteuerung";
import { darf, Sperre } from "../rahmen/rechte";

export const TAGE = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const ALLE = [0, 1, 2, 3, 4, 5, 6];

// Für den Alltag sinnvolle Befehle; alles Weitere steht auf der Seite Steuerung.
const BEFEHLE = [
  "SetHeatpump",
  "SetOperationMode",
  "SetForceDHW",
  "SetZ1HeatRequestTemperature",
  "SetDHWTemp",
  "SetQuietMode",
];

const min = (z: string) => Number(z.slice(0, 2)) * 60 + Number(z.slice(3, 5));
const wochentag = () => (new Date().getDay() + 6) % 7;

const tageText = (tage: number[]) => {
  const sortiert = [...tage].sort((a, b) => a - b).join("");
  if (sortiert === "0123456") return "täglich";
  if (sortiert === "01234") return "Mo bis Fr";
  if (sortiert === "56") return "Sa und So";
  if (tage.length === 0) return "kein Tag";
  return [...tage]
    .sort((a, b) => a - b)
    .map((x) => TAGE[x])
    .join(", ");
};

const START: Record<string, number> = {
  SetHeatpump: 1,
  SetOperationMode: 4,
  SetForceDHW: 1,
  SetZ1HeatRequestTemperature: 0,
  SetDHWTemp: 45,
  SetQuietMode: 1,
};

// Zustand der Wärmepumpe über die Woche, wie ihn der Fahrplan vorgibt. Zwischen
// zwei Schaltpunkten gilt der letzte weiter, auch über Mitternacht und Sonntag hinaus.
function verlauf(plan: Schaltpunkt[]): Array<{ tag: number; von: number; bis: number; modus: number | null }> {
  const ereignisse = plan
    .filter((p) => p.aktiv)
    .flatMap((p) => p.tage.map((t) => ({ t: t * 1440 + min(p.zeit), a: p.aktionen })))
    .sort((a, b) => a.t - b.t);
  const zustand: { an?: boolean; modus: number | null } = { modus: null };
  const wende = (a: Aktion[]) => {
    for (const x of a) {
      if (x.set === "SetHeatpump") zustand.an = Number(x.value) === 1;
      if (x.set === "SetOperationMode") zustand.modus = Number(x.value);
    }
  };

  ereignisse.forEach((x) => wende(x.a)); // Stand am Wochenende = Ausgangslage für Montag
  const out: Array<{ tag: number; von: number; bis: number; modus: number | null }> = [];
  const zeichne = (von: number, bis: number) => {
    if (!zustand.an) return;
    for (let t = von; t < bis;) {
      const ende = Math.min(bis, (Math.floor(t / 1440) + 1) * 1440);
      out.push({ tag: Math.floor(t / 1440), von: t % 1440, bis: ende % 1440 || 1440, modus: zustand.modus });
      t = ende;
    }
  };

  let pos = 0;
  for (const x of ereignisse) {
    zeichne(pos, x.t);
    wende(x.a);
    pos = x.t;
  }

  zeichne(pos, 7 * 1440);
  return out;
}

const farbe = (m: number | null) => {
  const { heizen: h, warmwasser: w, kuehlen: k, standby: s } = WP_FARBEN;
  const halb = (a: string, b: string) => `linear-gradient(${a} 50%, ${b} 50%)`;
  return m == null ? s : ([h, k, s, w, halb(h, w), halb(k, w), halb(s, w)][m] ?? s);
};

function Woche({ plan }: { plan: Schaltpunkt[] }) {
  const abschnitte = verlauf(plan);
  const heute = wochentag();
  const datum = new Date();
  const jetzt = datum.getHours() * 60 + datum.getMinutes();
  const modi = new Set(abschnitte.map((x) => x.modus));
  const hat = (...m: number[]) => m.some((x) => modi.has(x));
  if (abschnitte.length === 0) return null;
  return (
    <>
      <div
        className="wp-woche"
        role="img"
        aria-label={`Laufzeiten nach Fahrplan: ${abschnitte.map((x) => `${TAGE[x.tag]} ${uhr(x.von)} bis ${uhr(x.bis)} ${x.modus != null ? wertText("SetOperationMode", x.modus) : "ein"}`).join(", ")}`}
      >
        {TAGE.map((tagname, i) => (
          <Fragment key={tagname}>
            <span className={i === heute ? "heute" : ""}>{tagname}</span>
            <div className={`wp-woche-spur${i === heute ? " heute" : ""}`}>
              {abschnitte
                .filter((x) => x.tag === i)
                .map((abschnitt, nummer) => (
                  <span
                    key={nummer}
                    title={`${uhr(abschnitt.von)} bis ${uhr(abschnitt.bis)}: ${abschnitt.modus != null ? wertText("SetOperationMode", abschnitt.modus) : "ein"}`}
                    style={{
                      left: `${abschnitt.von / 14.4}%`,
                      width: `${(abschnitt.bis - abschnitt.von) / 14.4}%`,
                      background: farbe(abschnitt.modus),
                    }}
                  />
                ))}
              {[6, 12, 18].map((h) => (
                <i key={h} style={{ left: `${h / 0.24}%` }} />
              ))}
              {i === heute && <b style={{ left: `${jetzt / 14.4}%` }} />}
            </div>
          </Fragment>
        ))}
        <span />
        <div className="wp-woche-skala">
          <span>0</span>
          <span>6</span>
          <span>12</span>
          <span>18</span>
          <span>24</span>
        </div>
      </div>
      <Legende
        eintraege={[
          ...(hat(0, 4) ? [{ id: "h", label: "Heizen", farbe: WP_FARBEN.heizen }] : []),
          ...(hat(3, 4, 5, 6) ? [{ id: "w", label: "Warmwasser", farbe: WP_FARBEN.warmwasser }] : []),
          ...(hat(1, 5) ? [{ id: "k", label: "Kühlen", farbe: WP_FARBEN.kuehlen }] : []),
          ...(hat(2, 6) || modi.has(null)
            ? [{ id: "a", label: "Auto oder ohne Vorgabe", farbe: WP_FARBEN.standby }]
            : []),
        ]}
      />
    </>
  );
}

const uhr = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;

// Wechselt der Plan aus einer Betriebsart mit Warmwasser am selben Tag zurück auf
// reines Heizen oder Kühlen, kann der Kompressor dabei abschalten und takten.
function taktRisiko(plan: Schaltpunkt[]): boolean {
  return ALLE.some((tagnummer) => {
    let ww = false;
    return plan
      .filter((e) => e.aktiv && e.tage.includes(tagnummer))
      .sort((a, b) => a.zeit.localeCompare(b.zeit))
      .some((e) => {
        const m = e.aktionen.find((a) => a.set === "SetOperationMode");
        if (!m) return false;
        if (Number(m.value) >= 3) {
          ww = true;
          return false;
        }
        return ww;
      });
  });
}

export function WpFahrplanPage() {
  const { stand, fehler } = useSteuerung();
  const [meldung, setMeldung] = useState<Rueckmeldung | null>(null);
  const schliesseMeldung = useCallback(() => setMeldung(null), []);
  const [gespeichert, setGespeichert] = useState<Schaltpunkt[] | null>(null);
  const [entwurf, setEntwurf] = useState<Schaltpunkt[] | null>(null); // null = nichts geändert
  const [aktiv, setAktiv] = useState(false);
  const [offen, setOffen] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const laden = useCallback(async () => {
    try {
      const j = await fetch("api/heishamon/schedule").then((r) => r.json());
      if (j.ok) {
        setGespeichert(j.schedule ?? []);
        setAktiv(j.aktiv === true);
        return (j.schedule ?? []) as Schaltpunkt[];
      }
    } catch {
      /* Meldung unten */
    }

    return null;
  }, []);

  useEffect(() => {
    laden();
  }, [laden]);

  const plan = entwurf ?? gespeichert ?? [];
  const frei = stand?.controlEnabled === true;
  const heute = wochentag();
  const cmd = (set: string): HeishaBefehl | undefined => stand?.commands.find((c) => c.set === set);
  const aktionText = (a: Aktion) => {
    const c = cmd(a.set);
    const n = Number(a.value);
    if (a.set === "SetHeatpump" || a.set === "SetOperationMode") return wertText(a.set, n);
    return `${c ? name(c) : a.set} ${wertText(a.set, n)}${EINHEITEN[a.set] ? ` ${EINHEITEN[a.set]}` : ""}`;
  };

  const aendere = (i: number, p: Partial<Schaltpunkt>) =>
    setEntwurf(plan.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const aktion = (i: number, k: number, a: Aktion | null) =>
    aendere(i, {
      aktionen: a ? plan[i].aktionen.map((x, j) => (j === k ? a : x)) : plan[i].aktionen.filter((_, j) => j !== k),
    });

  const schreibe = async (neu: Schaltpunkt[], text: string) => {
    setBusy(true);
    const ergebnis = await sende("api/heishamon/schedule", { schedule: neu });
    if (ergebnis.ok) {
      await laden();
      setEntwurf(null);
      setOffen(null);
    }

    setMeldung(ergebnis.ok ? { ok: true, text } : { ok: false, text: `Nicht gespeichert: ${ergebnis.error}` });
    setBusy(false);
    return ergebnis.ok === true;
  };

  const speichern = () => {
    const schaltpunkt = plan.find(
      (p) => p.tage.length === 0 || p.aktionen.length === 0 || !/^\d{2}:\d{2}$/.test(p.zeit),
    );
    if (schaltpunkt) {
      setOffen(plan.indexOf(schaltpunkt));
      setMeldung({
        ok: false,
        text:
          schaltpunkt.tage.length === 0
            ? `Beim Schaltpunkt um ${schaltpunkt.zeit} Uhr fehlt ein Wochentag.`
            : "Einem Schaltpunkt fehlt die Uhrzeit oder eine Aktion.",
      });

      return;
    }

    schreibe(plan, "Fahrplan gespeichert.");
  };

  const schalte = async (einschalten: boolean) => {
    setBusy(true);
    const ergebnis = await sende("api/heishamon/schedule/active", { on: einschalten });
    if (ergebnis.ok) setAktiv(einschalten);
    setMeldung(
      ergebnis.ok
        ? {
            ok: true,
            text: einschalten
              ? "Fahrplan eingeschaltet. FLUX stellt jetzt den Zustand her, der laut Plan gerade gilt."
              : "Fahrplan ausgeschaltet. Die Wärmepumpe bleibt im jetzigen Zustand.",
          }
        : { ok: false, text: `Nicht umgeschaltet: ${ergebnis.error}` },
    );

    setBusy(false);
  };

  // Vorschlag übernehmen: ersetzt alle Schaltpunkte des Zieltages. Einträge für
  // mehrere Tage verlieren nur diesen Tag. Je Block ein- und ausschalten, das
  // Warmwasser folgt am Ende des letzten Blocks (gleiche Regel wie im Server).
  const uebernehmen = async (
    datum: string,
    tagName: string,
    bloecke: Array<{ startH: number; endH: number }>,
    wwDauerH: number,
    ueberlappMin: number,
  ) => {
    if (entwurf) {
      setMeldung({ ok: false, text: "Im Fahrplan sind Änderungen offen. Bitte erst speichern oder verwerfen." });
      return;
    }
    const jetzt = await laden();
    if (!jetzt) {
      setMeldung({ ok: false, text: "Der Fahrplan konnte nicht geladen werden." });
      return;
    }
    const wochentag = (new Date(`${datum}T12:00:00`).getDay() + 6) % 7;
    const zeit = (h: number) => {
      const m = Math.min(1439, Math.round(h * 60));
      return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    };
    const punkt = (h: number, aktionen: Aktion[]): Schaltpunkt => ({
      tage: [wochentag],
      zeit: zeit(h),
      aktionen,
      aktiv: true,
    });

    const letzter = bloecke[bloecke.length - 1];
    const ww = Math.max(letzter.startH, letzter.endH - wwDauerH);
    const neu = [
      ...jetzt.flatMap((e) =>
        !e.tage.includes(wochentag)
          ? [e]
          : e.tage.length === 1
            ? []
            : [{ ...e, tage: e.tage.filter((t) => t !== wochentag) }],
      ),
      ...bloecke.flatMap((block) => [
        punkt(block.startH, [
          { set: "SetHeatpump", value: 1 },
          { set: "SetOperationMode", value: 0 },
        ]),
        ...(block === letzter
          ? [
              punkt(ww, [{ set: "SetOperationMode", value: 4 }]),
              punkt(Math.min(block.endH, ww + ueberlappMin / 60), [{ set: "SetOperationMode", value: 3 }]),
            ]
          : []),
        punkt(block.endH, [{ set: "SetHeatpump", value: 0 }]),
      ]),
    ];

    await schreibe(
      neu,
      `Vorschlag für ${tagName} in den Fahrplan übernommen.${aktiv ? "" : " Der Fahrplan ist noch ausgeschaltet."}`,
    );
  };

  // Heute zuerst, dann die folgenden Tage, jeweils nach Uhrzeit.
  const abstand = (e: Schaltpunkt) => (e.tage.length ? Math.min(...e.tage.map((t) => (t - heute + 7) % 7)) : 7);
  const sortiert = plan
    .map((e, i) => ({ e, i }))
    .sort((a, b) => abstand(a.e) - abstand(b.e) || a.e.zeit.localeCompare(b.e.zeit));

  return (
    <Seite
      titel="Wärmepumpe Fahrplan"
      info={
        <>
          <p>
            FLUX schaltet die Wärmepumpe nach einem Wochenplan. Zu jedem Schaltpunkt werden die hinterlegten
            Einstellungen gesendet, dazwischen bleibt der letzte Zustand bestehen.
          </p>
          <p>
            Die Empfehlung berechnet aus der Wettervorhersage, wie lange die Wärmepumpe laufen muss, und schlägt dafür
            passende Zeiten vor.
          </p>
        </>
      }
    >
      {!stand ? (
        <Karte>
          <div className="ui-leer">
            {fehler ? "Der Fahrplan konnte nicht geladen werden." : "Fahrplan wird geladen …"}
          </div>
        </Karte>
      ) : !stand.hatQuelle ? (
        <Karte>
          <div className="ui-leer">
            Es ist keine Wärmepumpe mit HeishaMon eingerichtet. Der Fahrplan setzt eine solche Quelle voraus.
          </div>
        </Karte>
      ) : (
        <>
          <SteuerHinweis />
          <Karte
            titel="Wochenfahrplan"
            rechts={
              <Umschalter
                label="Fahrplan"
                optionen={[
                  { v: 0, l: "Aus" },
                  { v: 1, l: "Ein" },
                ]}
                wert={aktiv ? 1 : 0}
                disabled={busy || !frei || !darf("bedienen")}
                onChange={(v) => {
                  if ((v === 1) !== aktiv) schalte(v === 1);
                }}
              />
            }
            info={
              <p>
                Heutige Schaltpunkte sind markiert. Beim Einschalten deaktiviert FLUX das Zeitprogramm in der
                Wärmepumpe, damit sich beide nicht stören. Der senkrechte Strich im Wochenbild zeigt die aktuelle Zeit.
              </p>
            }
          >
            {!frei && (
              <Hinweisbox>
                Einschalten lässt sich der Fahrplan erst, wenn die Steuerung unter Einstellungen, Quellen bei der
                Wärmepumpe freigeschaltet ist. Bearbeiten geht schon jetzt.
              </Hinweisbox>
            )}
            {plan.length === 0 ? (
              <div className="ui-leer">
                {gespeichert
                  ? "Noch keine Schaltpunkte. Lege den ersten an oder übernimm unten einen Vorschlag."
                  : "Wird geladen …"}
              </div>
            ) : (
              <Woche plan={plan} />
            )}
            <Sperre ab="verwalten">
              <div style={{ marginTop: 6 }}>
                {sortiert.map(({ e: schaltpunkt, i }) => {
                  const auf = offen === i;
                  const giltHeute = schaltpunkt.aktiv && schaltpunkt.tage.includes(heute);
                  return (
                    <Fragment key={i}>
                      <div className={`wp-punkt${giltHeute ? " heute" : ""}`}>
                        <button
                          type="button"
                          className={`ui-zeile${schaltpunkt.aktiv ? "" : " ruht"}`}
                          aria-expanded={auf}
                          onClick={() => setOffen(auf ? null : i)}
                        >
                          <span className="wp-punkt-zeit">{schaltpunkt.zeit}</span>
                          <span className="wp-punkt-tage">{tageText(schaltpunkt.tage)}</span>
                          <span className="ui-zeile-name">
                            {schaltpunkt.aktionen.map(aktionText).join(", ") || "keine Aktion"}
                            {!schaltpunkt.aktiv && <span className="ui-neben"> (pausiert)</span>}
                          </span>
                        </button>
                        <button
                          type="button"
                          className="ui-iconbtn"
                          aria-label={`Schaltpunkt ${tageText(schaltpunkt.tage)} ${schaltpunkt.zeit} löschen`}
                          title="Löschen"
                          onClick={() => {
                            setEntwurf(plan.filter((_, k) => k !== i));
                            setOffen(null);
                          }}
                        >
                          <Symbol name="schliessen" groesse={16} />
                        </button>
                      </div>
                      {auf && (
                        <div className="ui-detail">
                          <div className="ui-reihe">
                            <input
                              type="time"
                              className="ui-eingabe"
                              aria-label="Uhrzeit"
                              value={schaltpunkt.zeit}
                              onChange={(ev) => ev.target.value && aendere(i, { zeit: ev.target.value })}
                            />
                            <Umschalter
                              label="Schaltpunkt"
                              optionen={[
                                { v: 1, l: "Aktiv" },
                                { v: 0, l: "Pausiert" },
                              ]}
                              wert={schaltpunkt.aktiv ? 1 : 0}
                              onChange={(v) => aendere(i, { aktiv: v === 1 })}
                            />
                          </div>
                          <div
                            className="ui-umschalter breit"
                            role="group"
                            aria-label="Wochentage"
                            style={{ margin: "8px 0" }}
                          >
                            {TAGE.map((tagname, tagnummer) => (
                              <button
                                key={tagname}
                                type="button"
                                style={{ padding: 0 }}
                                aria-pressed={schaltpunkt.tage.includes(tagnummer)}
                                onClick={() =>
                                  aendere(i, {
                                    tage: schaltpunkt.tage.includes(tagnummer)
                                      ? schaltpunkt.tage.filter((x) => x !== tagnummer)
                                      : [...schaltpunkt.tage, tagnummer].sort((a, b) => a - b),
                                  })
                                }
                              >
                                {tagname}
                              </button>
                            ))}
                          </div>
                          <div className="ui-reihe">
                            <button type="button" className="ui-btn" onClick={() => aendere(i, { tage: [...ALLE] })}>
                              Täglich
                            </button>
                            <button
                              type="button"
                              className="ui-btn"
                              onClick={() => aendere(i, { tage: [0, 1, 2, 3, 4] })}
                            >
                              Mo bis Fr
                            </button>
                            <button type="button" className="ui-btn" onClick={() => aendere(i, { tage: [5, 6] })}>
                              Sa und So
                            </button>
                          </div>
                          <div className="ui-zwischen">Dann einstellen</div>
                          {schaltpunkt.aktionen.map((eintrag, nummer) => {
                            const heishaBefehl = cmd(eintrag.set);
                            return (
                              <div
                                key={nummer}
                                style={{ borderTop: nummer ? "1px solid var(--c-linie)" : undefined, padding: "6px 0" }}
                              >
                                <div className="ui-reihe" style={{ flexWrap: "nowrap" }}>
                                  <select
                                    className="ui-auswahl"
                                    style={{ flex: "1 1 auto", minWidth: 0 }}
                                    aria-label="Einstellung"
                                    value={eintrag.set}
                                    onChange={(ev) =>
                                      aktion(i, nummer, { set: ev.target.value, value: START[ev.target.value] ?? 0 })
                                    }
                                  >
                                    {[...new Set([...BEFEHLE, eintrag.set])].map((s) => (
                                      <option key={s} value={s}>
                                        {cmd(s)
                                          ? s === "SetDHWTemp"
                                            ? "Warmwasser-Zieltemperatur"
                                            : name(cmd(s)!)
                                          : s}
                                      </option>
                                    ))}
                                  </select>
                                  {heishaBefehl?.enumValues && (
                                    <select
                                      className="ui-auswahl"
                                      style={{ flex: "1 1 auto", minWidth: 0 }}
                                      aria-label="Wert"
                                      value={Number(eintrag.value)}
                                      onChange={(ev) =>
                                        aktion(i, nummer, { ...eintrag, value: Number(ev.target.value) })
                                      }
                                    >
                                      {heishaBefehl.enumValues.map((v) => (
                                        <option key={v} value={v}>
                                          {wertText(eintrag.set, v)}
                                        </option>
                                      ))}
                                    </select>
                                  )}
                                  <button
                                    type="button"
                                    className="ui-iconbtn"
                                    aria-label="Einstellung entfernen"
                                    title="Entfernen"
                                    onClick={() => aktion(i, nummer, null)}
                                  >
                                    <Symbol name="schliessen" groesse={16} />
                                  </button>
                                </div>
                                {heishaBefehl && !heishaBefehl.enumValues && (
                                  <div className="ui-reihen">
                                    <Zahlwahl
                                      label="Wert"
                                      neben={
                                        eintrag.set === "SetZ1HeatRequestTemperature"
                                          ? "-5 bis 5 verschiebt die Heizkurve, ab 20 feste Temperatur"
                                          : undefined
                                      }
                                      einheit={EINHEITEN[eintrag.set] ?? ""}
                                      min={heishaBefehl.min ?? 0}
                                      max={heishaBefehl.max ?? 100}
                                      wert={Number(eintrag.value)}
                                      onChange={(v) => aktion(i, nummer, { ...eintrag, value: v })}
                                    />
                                  </div>
                                )}
                              </div>
                            );
                          })}
                          <button
                            type="button"
                            className="ui-btn"
                            style={{ marginTop: 6 }}
                            onClick={() =>
                              aendere(i, { aktionen: [...schaltpunkt.aktionen, { set: "SetOperationMode", value: 4 }] })
                            }
                          >
                            Weitere Einstellung
                          </button>
                        </div>
                      )}
                    </Fragment>
                  );
                })}
              </div>
              {entwurf && (
                <div className="wp-speichern">
                  <span>Es gibt nicht gespeicherte Änderungen.</span>
                  <button type="button" className="ui-btn haupt" disabled={busy} onClick={speichern}>
                    Speichern
                  </button>
                  <button
                    type="button"
                    className="ui-btn"
                    disabled={busy}
                    onClick={() => {
                      setEntwurf(null);
                      setOffen(null);
                    }}
                  >
                    Verwerfen
                  </button>
                </div>
              )}
              <div className="ui-reihe" style={{ marginTop: 10 }}>
                <button
                  type="button"
                  className="ui-btn"
                  disabled={!gespeichert}
                  onClick={() => {
                    setEntwurf([
                      ...plan,
                      { tage: [heute], zeit: "06:00", aktionen: [{ set: "SetHeatpump", value: 1 }], aktiv: true },
                    ]);
                    setOffen(plan.length);
                  }}
                >
                  <Symbol name="plus" groesse={16} />
                  Schaltpunkt
                </button>
                {plan.length > 1 && (
                  <button
                    type="button"
                    className="ui-btn gefahr"
                    onClick={() => {
                      setEntwurf([]);
                      setOffen(null);
                    }}
                  >
                    Alle entfernen
                  </button>
                )}
              </div>
            </Sperre>
            {taktRisiko(plan) && !stand.externerUebergang && (
              <Hinweisbox>
                Der Plan wechselt an einem Tag von Warmwasser zurück auf reines Heizen. Dabei kann der Kompressor
                abschalten und neu starten. Besser ist es, durchgehend „Heizen + WW“ zu wählen und das Warmwasser nur
                über „{cmd("SetForceDHW")?.label ?? "Warmwasser erzwingen"}“ zu steuern. Alternativ gibt es bei der
                Quelle die Option „WW→Heizen-Übergang per HeishaMon-Rule“.
              </Hinweisbox>
            )}
          </Karte>
          <WpEmpfehlung busy={busy || !darf("verwalten")} uebernehmen={uebernehmen} melde={setMeldung} />
        </>
      )}
      <Weblinks roles="heatpump" titel="Weboberfläche der Wärmepumpe" />
      <Meldung meldung={meldung} onZu={schliesseMeldung} />
    </Seite>
  );
}
