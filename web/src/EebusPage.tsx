// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Steuerbox des Netzbetreibers: Empfang über EEBUS, Überwachung des Bezugs nach
// § 14a EnWG und Drosselung der Einspeisung nach § 9 EEG. Alle Einstellungen der
// Seite liegen in einem Entwurf und werden je Bereich gespeichert.

import { useCallback, useEffect, useState } from "react";
import { nf } from "./chartUtils";
import { aendere, type Anlage } from "./anlage/modell";
import { LppWechselrichter, neuerWechselrichter, type Wechselrichter, type WrAnlage } from "./LppWechselrichter";
import {
  Hinweisbox,
  Karte,
  Kennzahl,
  Kennzahlen,
  Klappzeile,
  Meldung,
  Schalter,
  Seite,
  Werteliste,
  type Rueckmeldung,
} from "./ui/Bausteine";
import { SpeicherLeiste } from "./ui/entwurf";
import { Formular, GeheimFeld, Haken, TextFeld, WahlFeld, ZahlFeld } from "./ui/Formular";
import { sende } from "./wpSteuerung";

interface Grenze {
  aktiv: boolean;
  wert: number;
  dauerSek: number | null;
  gesetztAm: string | null;
  gueltigBis: string | null;
}

interface Ausfall {
  wert: number;
  dauerSek: number;
}

interface EeKonfig {
  enabled: boolean;
  steuerboxSki: string;
  eigenerSki: string;
  lpcFailsafe: Ausfall;
  lppFailsafe: Ausfall;
}

interface EeStand extends Omit<EeKonfig, "steuerboxSki" | "eigenerSki"> {
  steuerboxSki: string | null;
  eigenerSki: string | null;
  verbunden: boolean;
  letzterKontakt: string | null;
  heartbeatOk: boolean;
  letzterHeartbeat: string | null;
  lpc: Grenze;
  lpp: Grenze;
  failsafeAktiv: boolean;
}

interface LpcKonfig {
  enabled: boolean;
  steuve: Array<{ id: string; name: string; sourceId: string }>;
  warnschwelleProzent: number;
}

interface LpcStatus {
  limitAktiv: boolean;
  limitW: number;
  summeW: number;
  auslastungProzent: number;
  status: string;
  ausAnlage: boolean;
  mindestAusAnlage: boolean;
  einzel: Array<{ id: string; name: string; leistungW: number; gemessen?: boolean }>;
  anzahlSteuVe: number;
  berechnetesLimitW: number;
  berechnetFormel: string;
  abweichungBerechnetW: number | null;
}

interface LppKonfig {
  enabled: boolean;
  scharf: boolean;
  inverter: Wechselrichter[];
  persistent: boolean;
  reserveW: number;
  regelIntervalSek: number;
}

interface Entwurf {
  ee: EeKonfig;
  lpc: LpcKonfig;
  lpp: LppKonfig;
}

interface Daten extends Entwurf {
  box: boolean;
  nurHier: Array<{ id: string; name: string; sourceId: string; teil?: string }>;
  wrAnlage: Record<string, WrAnlage>;
  begrenzt: Array<{ id: string; name: string; inListe: boolean }>;
  stand: EeStand;
  lpcStatus: LpcStatus;
  lpcLog: any[];
  lppLog: any[];
  regel: { limitAktiv: boolean; limitW: number; sollProzent: Record<string, number> };
  log: Array<{ ts: string; useCase: string; art: string; text: string }>;
  helfer: { laeuft: boolean; ownSki?: string; remoteSki?: string; connected?: boolean };
}

const hole = async (u: string) => {
  const r = await fetch(u);
  const j = await r.json();
  if (!r.ok || !j.ok) throw new Error();
  return j;
};

const w = (v: number) => `${nf(v, 0)} W`;

const zeit = (s: string | null) =>
  s
    ? new Date(s).toLocaleString("de-DE", {
        day: "numeric",
        month: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "noch nie";

const GUT = "#3d9142";
const RUHE = "#a9b6ae";
const SCHLECHT = "#c62f26";
const WARN = "#c77f14";

const grenze = (g: Grenze) =>
  g.aktiv ? (g.gueltigBis ? `bis ${zeit(g.gueltigBis)}` : "unbefristet") : "keine Vorgabe";

function Protokoll({
  l,
  leer,
}: {
  l: Array<{ ts: string; text: string; punkt: string; neben?: string }>;
  leer: string;
}) {
  const [n, setN] = useState(8);
  return (
    <>
      {l.length === 0 ? (
        <div className="ui-neben">{leer}</div>
      ) : (
        l
          .slice(0, n)
          .map((e, i) => (
            <Klappzeile
              key={`${e.ts}${i}`}
              punkt={e.punkt}
              name={e.text}
              neben={`${zeit(e.ts)}${e.neben ? `, ${e.neben}` : ""}`}
            />
          ))
      )}
      {l.length > n && (
        <button type="button" className="ui-btn" style={{ marginTop: 10 }} onClick={() => setN(n + 40)}>
          Ältere anzeigen
        </button>
      )}
    </>
  );
}

export function EebusPage() {
  const [d, setD] = useState<Daten | null>(null);
  const [fehler, setFehler] = useState(false);
  const [entwurf, setEntwurf] = useState<Entwurf | null>(null);
  const [quellen, setQuellen] = useState<Array<[string, string]>>([]);
  const [neu, setNeu] = useState("");
  const [sim, setSim] = useState({ useCase: "lpc", wert: 4200, dauerSek: 3600 });
  const [busy, setBusy] = useState(false);
  const [m, setM] = useState<Rueckmeldung | null>(null);
  const zu = useCallback(() => setM(null), []);
  const lade = useCallback(async () => {
    try {
      const [a, b, c, e, s] = await Promise.all([
        hole("api/eebus/state"),
        hole("api/lpcmonitor/config"),
        hole("api/lppcontrol/config"),
        hole("api/eebus/log?limit=200"),
        hole("api/eebus/sidecar/status").catch(() => ({ running: false })),
      ]);

      const x: EeStand = a.state;
      setD({
        stand: x,
        ee: {
          enabled: x.enabled,
          steuerboxSki: x.steuerboxSki ?? "",
          eigenerSki: x.eigenerSki ?? "",
          lpcFailsafe: x.lpcFailsafe,
          lppFailsafe: x.lppFailsafe,
        },
        lpc: b.config,
        lpcStatus: b.status,
        lpcLog: b.log ?? [],
        lpp: c.config,
        lppLog: c.log ?? [],
        regel: c.regel,
        box: b.steuerbox === true,
        nurHier: b.nurHier ?? [],
        wrAnlage: c.anlage ?? {},
        begrenzt: c.begrenzt ?? [],
        log: e.log ?? [],
        helfer: { laeuft: !!s.running, ...(s.sidecar ?? {}) },
      });

      setFehler(false);
    } catch {
      setFehler(true);
    }
  }, []);

  useEffect(() => {
    lade();
    const t = setInterval(lade, 5000);
    fetch("api/sources")
      .then((r) => r.json())
      .then((l) => {
        if (Array.isArray(l)) setQuellen(l.map((s: any) => [s.id, s.label ?? s.id]));
      })
      .catch(() => {});

    return () => clearInterval(t);
  }, [lade]);

  if (!d) {
    return (
      <Seite titel="Netzsteuerung">
        {fehler ? (
          <Hinweisbox art="fehler">
            Die Seite konnte nicht geladen werden.{" "}
            <button type="button" className="ui-btn" onClick={lade}>
              Erneut versuchen
            </button>
          </Hinweisbox>
        ) : (
          <Karte>
            <div className="ui-leer">Wird geladen …</div>
          </Karte>
        )}
      </Seite>
    );
  }

  const k = entwurf ?? { ee: d.ee, lpc: d.lpc, lpp: d.lpp };
  const { stand: s, helfer: h, lpcStatus: ls } = d;
  const ee = (p: Partial<EeKonfig>) => setEntwurf({ ...k, ee: { ...k.ee, ...p } });
  const lpc = (p: Partial<LpcKonfig>) => setEntwurf({ ...k, lpc: { ...k.lpc, ...p } });
  const lpp = (p: Partial<LppKonfig>) => setEntwurf({ ...k, lpp: { ...k.lpp, ...p } });
  const speichern = async () => {
    if (!entwurf) return;
    setBusy(true);
    let f: string | undefined;
    for (const [pfad, neuW, alt] of [
      ["eebus", entwurf.ee, d.ee],
      ["lpcmonitor", entwurf.lpc, d.lpc],
      ["lppcontrol", entwurf.lpp, d.lpp],
    ] as const) {
      if (f || JSON.stringify(neuW) === JSON.stringify(alt)) continue;
      const r = await sende(`api/${pfad}/config`, neuW);
      if (!r.ok) f = r.error;
    }

    await lade();
    if (!f) {
      setEntwurf(null);
      setNeu("");
    }
    setM(
      f ? { ok: false, text: `Nicht vollständig gespeichert: ${f}` } : { ok: true, text: "Einstellungen gespeichert." },
    );
    setBusy(false);
  };

  const sofort = async (pfad: string, body: unknown, text: string) => {
    setBusy(true);
    const r = (await sende(pfad, body)) as any;
    setM(r.ok ? { ok: true, text } : { ok: false, text: `Nicht ausgeführt: ${r.fehler ?? r.error}` });
    await lade();
    setBusy(false);
  };

  // Angaben in Gebäude & Anlagen ändern, immer am aktuellen Stand und nur auf Knopfdruck.
  const anlageAendern = async (f: (a: Anlage) => Anlage, text: string) => {
    setBusy(true);
    let ok = false;
    try {
      const j = await hole("api/anlage");
      if (j.gespeichert) ok = (await sende("api/anlage", { anlage: f(j.anlage) })).ok;
    } catch {
      /* Meldung folgt */
    }

    setM(ok ? { ok, text } : { ok, text: "Gebäude & Anlagen ließ sich nicht ändern." });
    await lade();
    setBusy(false);
  };

  const ohneNenn = d.lpp.inverter.filter(
    (x) => d.wrAnlage[x.id] && d.wrAnlage[x.id].nennW == null && x.nennleistungW > 0,
  );
  const fehltHier = d.begrenzt.filter((x) => !x.inListe);
  const gekoppelt = s.verbunden || !!h.connected;
  const echt = d.lpp.enabled && d.lpp.scharf;
  const simuliere = (kind: string, text: string) => {
    if (
      kind === "limit" &&
      sim.useCase === "lpp" &&
      echt &&
      !window.confirm(
        `Die Drosselung ist scharf. Der Test drosselt deine Wechselrichter wirklich auf ${w(sim.wert)} Einspeisung. Trotzdem ausführen?`,
      )
    ) {
      return;
    }

    sofort("api/eebus/simulate", { kind, ...sim }, text);
  };

  const teste = (y: Wechselrichter, prozent: number) => {
    const x = { ...y, name: d.wrAnlage[y.id]?.name ?? y.name };
    if (d.lpp.scharf && !window.confirm(`„${x.name}“ wird jetzt wirklich auf ${prozent} % gestellt. Fortfahren?`)) {
      return;
    }
    sofort(
      "api/lppcontrol/test",
      { invId: x.id, prozent },
      d.lpp.scharf
        ? `„${x.name}“ auf ${prozent} % gestellt.`
        : "Probelauf im Protokoll eingetragen, es wurde nichts gesendet.",
    );
  };

  // Gefundene Geräte ergänzen. Bestehende Einträge behalten Einstellungen und Reihenfolge.
  const erkennen = async () => {
    setBusy(true);
    try {
      const j = await hole("api/lppcontrol/erkennen");
      const fehlend = (j.inverter as Wechselrichter[]).filter(
        (x) => !k.lpp.inverter.some((y) => y.sourceId === x.sourceId || y.id === x.id),
      );
      if (fehlend.length) lpp({ inverter: [...k.lpp.inverter, ...fehlend] });
      setM({
        ok: true,
        text: fehlend.length
          ? `Gefunden: ${fehlend.map((x) => x.name).join(", ")}. Bitte Nennleistung prüfen und speichern.`
          : "Alle erkannten Wechselrichter sind schon eingetragen.",
      });
    } catch {
      setM({ ok: false, text: "Die Suche ist fehlgeschlagen." });
    }

    setBusy(false);
  };

  const ausfall = (l: string, f: "lpcFailsafe" | "lppFailsafe") => (
    <>
      <ZahlFeld
        label={`${l} höchstens`}
        einheit="W"
        min={0}
        wert={k.ee[f].wert}
        onChange={(v) => {
          if (v !== "") ee({ [f]: { ...k.ee[f], wert: v } });
        }}
      />
      <ZahlFeld
        label={`${l} für`}
        einheit="min"
        min={1}
        wert={k.ee[f].dauerSek / 60}
        onChange={(v) => {
          if (v !== "") ee({ [f]: { ...k.ee[f], dauerSek: Math.round(v * 60) } });
        }}
      />
    </>
  );

  return (
    <Seite
      titel="Netzsteuerung"
      info={
        <>
          <p>
            Bei Engpässen im Netz darf der Netzbetreiber den Bezug steuerbarer Geräte (§ 14a EnWG) und die Einspeisung
            (§ 9 EEG) zeitweise begrenzen. Die Vorgabe kommt von einer Steuerbox und erreicht FLUX über EEBUS.
          </p>
          <p>
            Den Bezug überwacht FLUX nur, es greift nicht ein. Die Einspeisung kann FLUX begrenzen, indem es die
            Wechselrichter drosselt.
          </p>
        </>
      }
    >
      {fehler && <Hinweisbox art="fehler">FLUX antwortet gerade nicht. Die Anzeige ist nicht aktuell.</Hinweisbox>}
      {s.failsafeAktiv && (
        <Hinweisbox art="fehler">
          Die Steuerbox meldet sich nicht mehr. FLUX zeigt das nur an. Die Ausfallgrenzen unten werden nicht automatisch
          angewendet.
        </Hinweisbox>
      )}
      <Karte titel="Aktuelle Vorgaben">
        <Kennzahlen>
          <Kennzahl label="Bezug höchstens" wert={s.lpc.aktiv ? w(s.lpc.wert) : "frei"} neben={grenze(s.lpc)} />
          <Kennzahl label="Einspeisung höchstens" wert={s.lpp.aktiv ? w(s.lpp.wert) : "frei"} neben={grenze(s.lpp)} />
        </Kennzahlen>
        <div style={{ marginTop: 8 }}>
          <Klappzeile
            punkt={s.enabled ? GUT : RUHE}
            name="Empfang in FLUX"
            wert={s.enabled ? "eingeschaltet" : "ausgeschaltet"}
          />
          <Klappzeile
            punkt={h.laeuft ? GUT : SCHLECHT}
            name="EEBUS-Dienst"
            neben={h.laeuft ? undefined : "Er startet zusammen mit FLUX, wenn Programm und Zertifikate vorhanden sind."}
            wert={h.laeuft ? "läuft" : "nicht erreichbar"}
          />
          <Klappzeile
            punkt={gekoppelt ? GUT : RUHE}
            name="Steuerbox"
            neben={
              gekoppelt && !s.heartbeatOk
                ? "gekoppelt, sendet aber zurzeit kein Lebenszeichen"
                : `letzter Kontakt: ${zeit(s.letzterKontakt)}`
            }
            wert={gekoppelt ? "gekoppelt" : "nicht gekoppelt"}
          />
        </div>
      </Karte>
      <Karte
        titel="Bezug überwachen (§ 14a)"
        zusatz={k.lpc.enabled ? undefined : "aus"}
        rechts={<Schalter an={k.lpc.enabled} label="Bezug überwachen" onChange={(enabled) => lpc({ enabled })} />}
        info={
          <>
            <p>
              FLUX vergleicht den Bezug der steuerbaren Geräte mit der Vorgabe und protokolliert, wenn er zu hoch ist.
              Es schaltet nichts ab.
            </p>
            <p>
              Der garantierte Mindestbezug beträgt 4,2 kW für ein Gerät. Bei mehreren Geräten rechnet der Netzbetreiber
              mit einem Gleichzeitigkeitsfaktor: 4,2 kW + (Anzahl − 1) × Faktor × 4,2 kW. Er sinkt von 0,8 bei zwei
              Geräten auf 0,45 ab neun Geräten. Der Netzbetreiber kann abweichen, maßgeblich ist immer die empfangene
              Vorgabe.
            </p>
          </>
        }
      >
        <Kennzahlen>
          <Kennzahl
            label="Bezug dieser Geräte"
            wert={w(ls.summeW)}
            neben={ls.limitAktiv ? `${ls.auslastungProzent} % der Vorgabe` : undefined}
          />
          {ls.anzahlSteuVe > 0 && (
            <Kennzahl
              label="Garantierter Mindestbezug"
              wert={`${nf(ls.berechnetesLimitW / 1000, 2)} kW`}
              neben={
                ls.abweichungBerechnetW != null
                  ? `Vorgabe weicht um ${ls.abweichungBerechnetW > 0 ? "+" : ""}${w(ls.abweichungBerechnetW)} ab`
                  : `${ls.anzahlSteuVe} ${ls.anzahlSteuVe === 1 ? "Gerät" : "Geräte"}${ls.mindestAusAnlage ? ", bei der Steuerbox eingetragen" : ""}`
              }
            />
          )}
        </Kennzahlen>
        {ls.limitAktiv && ls.status !== "ok" && (
          <Hinweisbox art={ls.status === "ueberschreitung" ? "fehler" : "hinweis"}>
            {ls.status === "ueberschreitung"
              ? "Der Bezug liegt über der Vorgabe."
              : "Der Bezug ist nahe an der Vorgabe."}
          </Hinweisbox>
        )}
        <h4 className="ui-zwischentitel">Steuerbare Geräte</h4>
        {ls.ausAnlage ? (
          <>
            {ls.einzel.map((x) => (
              <Klappzeile
                key={x.id}
                name={x.name}
                neben={x.gemessen === false ? "zurzeit ohne Messwert" : undefined}
                wert={x.gemessen === false ? "–" : w(x.leistungW)}
              />
            ))}
            <p className="ui-neben ui-abstand">
              Diese Geräte sind unter <a href="#/anlage">Gebäude & Anlagen</a> bei der Steuerbox angekreuzt. Dort
              änderst du die Auswahl und die zugesicherte Mindestleistung.
            </p>
            {d.nurHier.map((x) => (
              <Hinweisbox key={x.id}>
                „{x.name}“ war nur hier eingetragen und zählt nicht mehr mit.{" "}
                <span className="ui-reihe ui-abstand">
                  {x.teil && (
                    <button
                      type="button"
                      className="ui-btn"
                      disabled={busy}
                      onClick={() =>
                        anlageAendern((a) => {
                          const b = a.teile.find((t) => t.art === "steuerbox" && t.status === "betrieb");
                          return b ? aendere(a, b.id, { ziele: [...b.ziele, { zu: x.teil! }] }) : a;
                        }, `„${x.name}“ ist jetzt bei der Steuerbox angekreuzt.`)
                      }
                    >
                      Bei der Steuerbox ankreuzen
                    </button>
                  )}
                  <button
                    type="button"
                    className="ui-btn"
                    disabled={busy}
                    onClick={() => lpc({ steuve: k.lpc.steuve.filter((y) => y.id !== x.id) })}
                  >
                    Eintrag entfernen
                  </button>
                </span>
              </Hinweisbox>
            ))}
          </>
        ) : (
          <>
            <p className="ui-neben" style={{ marginBottom: 6 }}>
              {d.box ? (
                <>
                  Kreuze die Geräte unter <a href="#/anlage">Gebäude & Anlagen</a> bei der Steuerbox an, dann stehen sie
                  auch hier.
                </>
              ) : (
                <>
                  Trage die Steuerbox unter <a href="#/anlage">Gebäude & Anlagen</a> ein und kreuze dort die Geräte an,
                  dann stehen sie auch hier.
                </>
              )}{" "}
              Bis dahin gilt diese Liste.
            </p>
            {k.lpc.steuve.length === 0 && (
              <div className="ui-neben">
                Noch kein Gerät eingetragen. Gemeint sind Geräte, die beim Netzbetreiber angemeldet sind, zum Beispiel
                Wallbox und Wärmepumpe.
              </div>
            )}
            {k.lpc.steuve.map((x, i) => {
              const ed = (p: Partial<typeof x>) =>
                lpc({ steuve: k.lpc.steuve.map((y, j) => (j === i ? { ...y, ...p } : y)) });
              const e = ls.einzel.find((y) => y.id === x.id);
              return (
                <Klappzeile
                  key={x.id}
                  auf={x.id === neu}
                  name={x.name || "ohne Namen"}
                  neben={quellen.find(([q]) => q === x.sourceId)?.[1] ?? <span className="rg-fehlt">Quelle fehlt</span>}
                  wert={e ? w(e.leistungW) : undefined}
                >
                  <Formular>
                    <TextFeld label="Name" wert={x.name} onChange={(name) => ed({ name })} />
                    <WahlFeld
                      label="Leistung aus Quelle"
                      wert={x.sourceId}
                      optionen={[
                        ...(quellen.some(([q]) => q === x.sourceId)
                          ? []
                          : [[x.sourceId, "bitte wählen"] as [string, string]]),
                        ...quellen,
                      ]}
                      onChange={(sourceId) => ed({ sourceId })}
                    />
                  </Formular>
                  <button
                    type="button"
                    className="ui-btn gefahr"
                    style={{ marginTop: 10 }}
                    onClick={() => lpc({ steuve: k.lpc.steuve.filter((_, j) => j !== i) })}
                  >
                    Gerät entfernen
                  </button>
                </Klappzeile>
              );
            })}
            <div className="ui-reihe" style={{ marginTop: 8, alignItems: "end" }}>
              <button
                type="button"
                className="ui-btn"
                onClick={() => {
                  const id = `steuve_${Date.now().toString(36)}`;
                  setNeu(id);
                  lpc({ steuve: [...k.lpc.steuve, { id, name: "", sourceId: "" }] });
                }}
              >
                Gerät hinzufügen
              </button>
            </div>
          </>
        )}
        <div style={{ maxWidth: 260, marginTop: 10 }}>
          <Formular>
            <ZahlFeld
              breit
              label="Warnen ab"
              einheit="% der Vorgabe"
              min={50}
              max={100}
              wert={k.lpc.warnschwelleProzent}
              onChange={(v) => {
                if (v !== "") lpc({ warnschwelleProzent: v });
              }}
            />
          </Formular>
        </div>
        <details className="qu-mehr">
          <summary>Protokoll der Überwachung</summary>
          <Protokoll
            leer="Noch keine Einträge."
            l={d.lpcLog.map((e) => ({
              ts: e.ts,
              text: e.text,
              punkt: e.summeW > e.limitW ? SCHLECHT : GUT,
              neben: `${w(e.summeW)} von ${w(e.limitW)}`,
            }))}
          />
        </details>
      </Karte>
      <Karte
        titel="Einspeisung begrenzen (§ 9)"
        zusatz={!k.lpp.enabled ? "aus" : k.lpp.scharf ? undefined : "Probelauf"}
        rechts={<Schalter an={k.lpp.enabled} label="Einspeisung begrenzen" onChange={(enabled) => lpp({ enabled })} />}
        info={
          <>
            <p>
              Begrenzt wird die Einspeisung am Hausanschluss, Eigenverbrauch bleibt erlaubt. FLUX drosselt nur so weit
              wie nötig und beginnt beim obersten Wechselrichter der Liste. Sinkt die Einspeisung, gibt es sie in
              umgekehrter Reihenfolge wieder frei.
            </p>
            <p>Im Probelauf berechnet und protokolliert FLUX die Werte, sendet sie aber nicht.</p>
          </>
        }
      >
        <Haken
          an={k.lpp.scharf}
          label={
            <>
              Wechselrichter wirklich steuern
              <span className="ui-neben" style={{ display: "block" }}>
                Ausgeschaltet läuft alles nur als Probelauf.
              </span>
            </>
          }
          onChange={(scharf) => {
            if (
              !scharf ||
              window.confirm(
                "FLUX schreibt dann bei einer Vorgabe Grenzwerte in deine Wechselrichter. Hast du den Probelauf im Protokoll geprüft?",
              )
            ) {
              lpp({ scharf });
            }
          }}
        />
        {d.regel.limitAktiv && (
          <Hinweisbox>
            Zurzeit gelten höchstens {w(d.regel.limitW)} Einspeisung. Rechts steht, worauf jeder Wechselrichter{" "}
            {echt ? "gestellt ist" : "gestellt würde"}.
          </Hinweisbox>
        )}
        <h4 className="ui-zwischentitel">Wechselrichter in der Reihenfolge der Drosselung</h4>
        {k.lpp.inverter.length === 0 && <div className="ui-neben">Noch kein Wechselrichter eingetragen.</div>}
        {ohneNenn.length > 0 && (
          <Hinweisbox>
            Die Nennleistung von {ohneNenn.length === 1 ? "einem Wechselrichter" : `${ohneNenn.length} Wechselrichtern`}{" "}
            steht bisher nur hier.{" "}
            <button
              type="button"
              className="ui-btn"
              disabled={busy || !!entwurf}
              onClick={() =>
                anlageAendern(
                  (a) =>
                    ohneNenn.reduce((n, x) => {
                      const t = n.teile.find((y) => y.id === d.wrAnlage[x.id].teil);
                      return t
                        ? aendere(n, t.id, {
                            werte: { ...t.werte, [t.art === "pv" ? "wrleistung" : "leistung"]: x.nennleistungW / 1000 },
                          })
                        : n;
                    }, a),
                  "Nennleistungen in Gebäude & Anlagen übernommen.",
                )
              }
            >
              In Gebäude & Anlagen übernehmen
            </button>
          </Hinweisbox>
        )}
        {fehltHier.length > 0 && (
          <Hinweisbox>
            {fehltHier.map((x) => `„${x.name}“`).join(", ")} {fehltHier.length === 1 ? "ist" : "sind"} bei der Steuerbox
            angekreuzt, {fehltHier.length === 1 ? "steht" : "stehen"} aber nicht in dieser Liste. FLUX kann{" "}
            {fehltHier.length === 1 ? "die Anlage" : "sie"} deshalb nicht drosseln.
          </Hinweisbox>
        )}
        <LppWechselrichter
          anlage={d.wrAnlage}
          l={k.lpp.inverter}
          onChange={(inverter) => lpp({ inverter })}
          soll={d.regel.limitAktiv ? d.regel.sollProzent : undefined}
          neu={neu}
          testen={teste}
          testbar={!entwurf && !busy}
        />
        <div className="ui-reihe" style={{ marginTop: 8 }}>
          <button type="button" className="ui-btn" disabled={busy} onClick={erkennen}>
            Aus Quellen übernehmen
          </button>
          <select
            className="ui-auswahl"
            aria-label="Wechselrichter von Hand hinzufügen"
            value=""
            onChange={(e) => {
              if (!e.target.value) return;
              const x = neuerWechselrichter(e.target.value as Wechselrichter["typ"]);
              setNeu(x.id);
              lpp({ inverter: [...k.lpp.inverter, x] });
            }}
          >
            <option value="">Von Hand hinzufügen …</option>
            <option value="growatt">Growatt</option>
            <option value="opendtu">Hoymiles über OpenDTU</option>
          </select>
        </div>
        <details className="qu-mehr">
          <summary>Regelung</summary>
          <Formular>
            <ZahlFeld
              label="Abstand zur Grenze"
              einheit="W"
              min={0}
              wert={k.lpp.reserveW}
              onChange={(v) => {
                if (v !== "") lpp({ reserveW: v });
              }}
            />
            <ZahlFeld
              label="Nachregeln alle"
              einheit="s"
              min={2}
              wert={k.lpp.regelIntervalSek}
              onChange={(v) => {
                if (v !== "") lpp({ regelIntervalSek: v });
              }}
            />
            <WahlFeld
              label="Grenzwert im Wechselrichter"
              wert={k.lpp.persistent ? 1 : 0}
              optionen={[
                [0, "vorübergehend, schont den Speicher"],
                [1, "dauerhaft, bleibt nach Neustart"],
              ]}
              onChange={(v) => lpp({ persistent: v === 1 })}
            />
          </Formular>
        </details>
        <details className="qu-mehr">
          <summary>Protokoll der Drosselung</summary>
          <Protokoll
            leer="Noch keine Einträge."
            l={d.lppLog.map((e) => ({
              ts: e.ts,
              text: e.text,
              punkt: e.fehler ? SCHLECHT : e.scharf ? WARN : RUHE,
              neben: e.fehler ?? (e.scharf ? "gesendet" : "Probelauf"),
            }))}
          />
        </details>
      </Karte>
      <Karte
        titel="Verbindung zur Steuerbox"
        rechts={<Schalter an={k.ee.enabled} label="Empfang in FLUX" onChange={(enabled) => ee({ enabled })} />}
      >
        <Formular>
          <GeheimFeld
            label="SKI der Steuerbox"
            wert={k.ee.steuerboxSki}
            hinweis="Kennung, nennt der Messstellenbetreiber"
            onChange={(steuerboxSki) => ee({ steuerboxSki })}
          />
          <GeheimFeld
            label="Eigene SKI"
            wert={k.ee.eigenerSki}
            hinweis="für die Anmeldung beim Netzbetreiber"
            onChange={(eigenerSki) => ee({ eigenerSki })}
          />
        </Formular>
        {h.laeuft && h.ownSki && h.ownSki !== k.ee.eigenerSki && (
          <Hinweisbox>
            Der EEBUS-Dienst verwendet eine andere eigene Kennung.{" "}
            <button type="button" className="ui-btn" onClick={() => ee({ eigenerSki: h.ownSki! })}>
              Vom Dienst übernehmen
            </button>
          </Hinweisbox>
        )}
        {h.laeuft && d.ee.steuerboxSki && h.remoteSki !== d.ee.steuerboxSki && (
          <Hinweisbox>
            Der EEBUS-Dienst kennt diese Steuerbox noch nicht.{" "}
            <button
              type="button"
              className="ui-btn"
              disabled={busy || !!entwurf}
              onClick={() =>
                sofort(
                  "api/eebus/sidecar/config",
                  { remoteSki: d.ee.steuerboxSki },
                  "Kennung an den EEBUS-Dienst übertragen.",
                )
              }
            >
              Jetzt übertragen
            </button>
          </Hinweisbox>
        )}
        <h4 className="ui-zwischentitel">Wenn die Verbindung ausfällt</h4>
        <p className="ui-neben">
          Diese Grenzen gibt normalerweise die Steuerbox vor. FLUX speichert sie und meldet den Ausfall, wendet sie aber
          noch nicht selbst an.
        </p>
        <Formular>
          {ausfall("Bezug", "lpcFailsafe")}
          {ausfall("Einspeisung", "lppFailsafe")}
        </Formular>
      </Karte>
      <Karte
        titel="Ereignisse"
        rechts={
          d.log.length > 0 ? (
            <button
              type="button"
              className="ui-btn"
              disabled={busy}
              onClick={() => {
                if (window.confirm("Alle Ereignisse aus dem Protokoll löschen?")) {
                  sofort("api/eebus/log/clear", {}, "Protokoll geleert.");
                }
              }}
            >
              Leeren
            </button>
          ) : undefined
        }
      >
        <Protokoll
          leer="Noch keine Ereignisse."
          l={d.log.map((e) => ({
            ts: e.ts,
            text: e.text,
            punkt: e.art === "failsafe" ? SCHLECHT : e.art === "limit" ? WARN : RUHE,
            neben: e.useCase === "lpc" ? "Bezug" : e.useCase === "lpp" ? "Einspeisung" : undefined,
          }))}
        />
      </Karte>
      <details className="ui-karte ui-klapp">
        <summary>Ohne Steuerbox testen</summary>
        <p className="ui-neben">
          Spielt Befehle ein, als kämen sie von der Steuerbox.{" "}
          {echt
            ? "Achtung: Die Drosselung ist scharf, ein Test für die Einspeisung wirkt auf deine Wechselrichter."
            : "Die Wechselrichter werden dabei nicht verändert."}
        </p>
        <Formular eng>
          <WahlFeld
            label="Vorgabe für"
            wert={sim.useCase}
            optionen={[
              ["lpc", "Bezug"],
              ["lpp", "Einspeisung"],
            ]}
            onChange={(useCase) => setSim({ ...sim, useCase })}
          />
          <ZahlFeld
            label="Höchstens"
            einheit="W"
            min={0}
            wert={sim.wert}
            onChange={(v) => {
              if (v !== "") setSim({ ...sim, wert: v });
            }}
          />
          <ZahlFeld
            label="Dauer"
            einheit="min"
            min={1}
            wert={sim.dauerSek / 60}
            onChange={(v) => {
              if (v !== "") setSim({ ...sim, dauerSek: Math.round(v * 60) });
            }}
          />
        </Formular>
        <div className="ui-reihe" style={{ marginTop: 10 }}>
          {(
            [
              ["limit", "Vorgabe setzen", "Vorgabe gesetzt."],
              ["release", "Vorgabe aufheben", "Vorgabe aufgehoben."],
              ["connect", "Verbinden", "Verbindung simuliert."],
              ["heartbeat", "Lebenszeichen", "Lebenszeichen simuliert."],
              ["disconnect", "Trennen", "Trennung simuliert."],
              ["failsafe", "Ausfallwerte setzen", "Werte für den Ausfall gesetzt."],
            ] as const
          ).map(([kind, l, t]) => (
            <button key={kind} type="button" className="ui-btn" disabled={busy} onClick={() => simuliere(kind, t)}>
              {l}
            </button>
          ))}
        </div>
        <div className="ui-neben" style={{ marginTop: 8 }}>
          „Ausfallwerte setzen“ überschreibt die oben eingetragenen Grenzen.
        </div>
      </details>
      <SpeicherLeiste
        offen={!!entwurf}
        busy={busy}
        onSpeichern={speichern}
        onVerwerfen={() => {
          setEntwurf(null);
          setNeu("");
        }}
      />
      <Meldung m={m} onZu={zu} />
    </Seite>
  );
}
