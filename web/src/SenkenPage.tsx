// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Senken“: Geräte und Dienste, die Werte oder Befehle von FLUX bekommen.

import { useCallback, useEffect, useRef, useState } from "react";
import { nf } from "./chartUtils";
import { ExtHemsConfig, type ExtHemsSink } from "./ExtHemsConfig";
import { SystemSenken } from "./systeme/SystemSenken";
import { SenkenVerbund } from "./SenkenVerbund";
import {
  Hinweisbox,
  Karte,
  Kennzahl,
  Kennzahlen,
  Klappzeile,
  Meldung,
  Schalter,
  Seite,
  type Rueckmeldung,
} from "./ui/Bausteine";
import { SpeicherLeiste } from "./ui/entwurf";
import { Formular, GeheimFeld, Haken, LangFeld, TextFeld, WahlFeld, ZahlFeld } from "./ui/Formular";
import { sende } from "./wpSteuerung";

type Zaehler = "pro3em" | "proem50" | "emg3" | "ct002" | "ct003";

export interface Senke extends ExtHemsSink {
  sinkRole?: "meter" | "extHems";
  baseSourceId: string;
  baseFactor: number;
  offsets: Array<{ sourceId: string; factor: number; onlyPositive: boolean }>;
  include42c: boolean;
  maxPowerW: number;
  maxPower42cW?: number;
  enabled: boolean;
  useDiscovery: boolean;
  emulatedMeter?: Zaehler;
  ctMac?: string;
  targetOffsetW?: number;
  ctWeights?: Array<{ ip: string; weight: number }>;
  ctDeadbandW?: number;
  ctMaxStepW?: number;
  ctBalanceStepW?: number;
  ctBalanceToleranceW?: number;
  ctInFlightToleranz?: number;
  ctInFlightMaxWarten?: number;
  ctFadeout?: boolean;
  ctNoAcCharge?: boolean;
  ctNoAcDischarge?: boolean;
  ctAlternierendeEntladung?: boolean;
  ctFadeStepW?: number;
  formula?: string;
}

export interface Verbund {
  active: boolean;
  fadeout: boolean;
  gridReading: number;
  gesamtIst: number;
  gesamtZiel: number;
  aktiverIp: string | null;
  consumers: Array<{
    ip: string;
    phase: string;
    reportedPower: number;
    targetShare: number;
    reading: number;
    ageMs: number;
    capChargeW: number | null;
    capDischargeW: number | null;
    aktiv: boolean;
  }>;
}

interface Daten {
  sinks: Senke[];
  status: Array<{ id: string; outputPowerW: number; eigenBezugW: number; abnehmerBezugW: number }>;
  netzQuellen: Array<{ id: string; label: string; enabled: boolean }>;
  alleQuellen: Array<{ id: string; label: string; enabled: boolean }>;
  formulaVariables: Array<{ name: string; desc: string }>;
  ctBalancer: Verbund | null;
}

const ZAEHLER: Array<[Zaehler, string]> = [
  ["pro3em", "Shelly Pro 3EM (dreiphasig)"],
  ["proem50", "Shelly Pro EM-50 (einphasig)"],
  ["emg3", "Shelly EM Gen3 (einphasig)"],
  ["ct002", "Marstek CT002 (dreiphasig)"],
  ["ct003", "Marstek CT003 (einphasig)"],
];

const istCt = (s: Senke) => s.emulatedMeter === "ct002" || s.emulatedMeter === "ct003";
const w = (v: number) => `${nf(v, 0)} W`;
// Diese drei Zustände schalten Regeln und Schalter sofort im Server. Beim
// Speichern gilt deshalb immer der aktuelle Stand, nicht der des Entwurfs.
const SOFORT = ["ctFadeout", "ctNoAcCharge", "ctNoAcDischarge"] as const;

function Anmeldung({ s, onMac }: { s: Senke; onMac: (mac?: string) => void }) {
  const [mail, setMail] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [m, setM] = useState<{ ok: boolean; text: string } | null>(null);
  const los = async () => {
    setBusy(true);
    setM(null);
    const r = (await sende("api/sinks/register-ct", {
      mailbox: mail.trim(),
      password: pw,
      deviceType: s.emulatedMeter,
      sinkId: s.id,
    })) as any;

    setM({
      ok: !!r.ok,
      text: r.message || r.error || (r.ok ? "Der Zähler ist angemeldet." : "Die Anmeldung ist fehlgeschlagen."),
    });
    if (r.ok) {
      setMail("");
      setPw("");
      onMac(r.ctMac);
    }

    setBusy(false);
  };

  return (
    <details className="qu-mehr">
      <summary>Zähler bei Marstek anmelden (einmalig)</summary>
      <p className="ui-neben">
        Erst nach der Anmeldung bietet die Marstek-App den Zähler zur Auswahl an. Die Zugangsdaten werden nur für diesen
        Vorgang verwendet und nicht gespeichert. Ist der Zähler schon angemeldet, genügt es, unten seine MAC-Adresse
        einzutragen.
      </p>
      <Formular>
        <TextFeld label="E-Mail bei Marstek" wert={mail} onChange={setMail} />
        <GeheimFeld label="Passwort bei Marstek" wert={pw} onChange={setPw} />
      </Formular>
      <button
        type="button"
        className="ui-btn"
        style={{ marginTop: 8 }}
        disabled={busy || !mail.trim() || !pw}
        onClick={los}
      >
        {busy ? "Wird angemeldet …" : "Anmelden"}
      </button>
      {m && <Hinweisbox art={m.ok ? "hinweis" : "fehler"}>{m.text}</Hinweisbox>}
    </details>
  );
}

function Formel({
  s,
  set,
  variablen,
}: {
  s: Senke;
  set: (p: Partial<Senke>) => void;
  variablen: Daten["formulaVariables"];
}) {
  const [c, setC] = useState<any>(null);
  const f = s.formula?.trim() ?? "";
  useEffect(() => {
    setC(null);
    if (!f) return;
    const pruefe = () => sende("api/sinks/formula/check", { formula: f, baseSourceId: s.baseSourceId }).then(setC);
    const a = setTimeout(pruefe, 500);
    const t = setInterval(pruefe, 3000);
    return () => {
      clearTimeout(a);
      clearInterval(t);
    };
  }, [f, s.baseSourceId]);

  return (
    <>
      <h4 className="ui-zwischentitel">Formel</h4>
      <p className="ui-neben">
        Eine Formel ersetzt die Berechnung aus Hauszähler, Abnehmern und weiteren Quellen. Beispiel für einen zweiten
        Speicher, der erst einspringt, wenn der erste ausgelastet ist:{" "}
        <code>max(0, hichi + speicher1_leistung - speicher1_max)</code>
      </p>
      <LangFeld
        label="Formel für die Leistung in W"
        zeilen={2}
        wert={s.formula ?? ""}
        platzhalter="max(0, haus * 0.5)"
        onChange={(formula) => set({ formula })}
      />
      {f &&
        c &&
        (c.ok ? (
          <div className="ui-neben">
            <span className="ui-gut">Gültig</span>, ergibt gerade {w(c.value)}
            {Object.keys(c.usedVars ?? {}).length > 0 &&
              ` (${Object.entries(c.usedVars)
                .map(([k, v]) => `${k} = ${v}`)
                .join(", ")})`}
          </div>
        ) : (
          <Hinweisbox art="fehler">{c.error}</Hinweisbox>
        ))}
      <details className="qu-mehr">
        <summary>Rechenzeichen und Variablen</summary>
        <p>Erlaubt sind + − * / %, Klammern sowie min, max, abs, round und clamp(x, unten, oben).</p>
        <ul className="ui-punkte">
          {variablen.map((v) => (
            <li key={v.name}>
              <code>{v.name}</code>: {v.desc}
            </li>
          ))}
        </ul>
      </details>
    </>
  );
}

export function SenkenPage() {
  const [d, setD] = useState<Daten | null>(null);
  const [fehler, setFehler] = useState(false);
  const [entwurf, setEntwurf] = useState<Senke[] | null>(null);
  const [neu, setNeu] = useState("");
  const [busy, setBusy] = useState(false);
  const [m, setM] = useState<Rueckmeldung | null>(null);
  const zu = useCallback(() => setM(null), []);
  const basis = useRef<Senke[] | null>(null);
  const lade = useCallback(async () => {
    try {
      const r = await fetch("api/sinks");
      const j = await r.json();
      if (!r.ok || !Array.isArray(j.sinks)) throw new Error();
      setD(j);
      basis.current = j.sinks;
      setFehler(false);
    } catch {
      setFehler(true);
    }
  }, []);

  useEffect(() => {
    lade();
    const t = setInterval(lade, 2000);
    return () => clearInterval(t);
  }, [lade]);

  const l = entwurf ?? d?.sinks ?? [];
  const setze = (id: string, p: Partial<Senke>) =>
    setEntwurf((e) => (e ?? basis.current ?? []).map((s) => (s.id === id ? { ...s, ...p } : s)));

  const speichern = async () => {
    if (!entwurf) return;
    setBusy(true);
    const live = basis.current ?? [];
    const r = (await sende("api/sinks", {
      sinks: entwurf.map((s) => {
        const x = live.find((y) => y.id === s.id);
        return x ? { ...s, ...Object.fromEntries(SOFORT.map((k) => [k, x[k]])) } : s;
      }),
    })) as any;

    if (r.ok) {
      if (Array.isArray(r.sinks)) {
        basis.current = r.sinks;
        setD((x) => x && { ...x, sinks: r.sinks });
      }
      setEntwurf(null);
      setNeu("");
    }

    setM(r.ok ? { ok: true, text: "Senken gespeichert." } : { ok: false, text: `Nicht gespeichert: ${r.error}` });
    setBusy(false);
  };

  const sofort = async (pfad: string, on: boolean, text: string) => {
    setBusy(true);
    const r = await sende(`api/sinks/${pfad}`, { on });
    setM(
      r.ok
        ? { ok: true, text: `${text} ${on ? "eingeschaltet" : "ausgeschaltet"}.` }
        : { ok: false, text: `Nicht geschaltet: ${r.error ?? "keine aktive Senke für Marstek-Speicher"}` },
    );

    await lade();
    setBusy(false);
  };

  const anlegen = () => {
    const id = `sink_${Date.now()}`;
    const q = d?.netzQuellen ?? [];
    setNeu(id);
    setEntwurf([
      ...l,
      {
        id,
        name: "Neue Senke",
        baseSourceId: (q.find((x) => x.enabled) ?? q[0])?.id ?? "",
        baseFactor: 1,
        offsets: [],
        include42c: true,
        maxPowerW: 0,
        maxPower42cW: 0,
        enabled: false,
        useDiscovery: true,
        formula: "",
      },
    ]);
  };

  const optionen = (q: Daten["netzQuellen"], akt: string): Array<[string, string]> => [
    ...(q.some((x) => x.id === akt) ? [] : [[akt, akt ? "gelöschte Quelle" : "keine Quelle"] as [string, string]]),
    ...q.map((x) => [x.id, x.enabled ? x.label : `${x.label} (nicht aktiv)`] as [string, string]),
  ];
  const verbund = l.find((s) => s.enabled && istCt(s) && (s.sinkRole ?? "meter") === "meter");

  const zaehler = (s: Senke) => {
    const set = (p: Partial<Senke>) => setze(s.id, p);
    const live = d?.status.find((x) => x.id === s.id);
    const sv = d?.sinks.find((x) => x.id === s.id);
    const zahl = (f: "maxPowerW" | "maxPower42cW" | "targetOffsetW" | "ctFadeStepW") => (v: number | "") => {
      if (v !== "") set({ [f]: v });
    };

    return (
      <>
        {live && (
          <Kennzahlen>
            <Kennzahl label="Vorgabe an den Speicher" wert={w(live.outputPowerW)} />
            <Kennzahl label="davon Haus" wert={w(live.eigenBezugW)} />
            <Kennzahl label="davon Abnehmer und weitere" wert={w(live.abnehmerBezugW)} />
          </Kennzahlen>
        )}
        <h4 className="ui-zwischentitel">Vorgabe</h4>
        <Formular>
          <WahlFeld
            label="Hauszähler"
            wert={s.baseSourceId}
            optionen={optionen(d?.netzQuellen ?? [], s.baseSourceId)}
            onChange={(baseSourceId) => set({ baseSourceId })}
          />
          <ZahlFeld
            label="Anteil am Hausverbrauch"
            wert={s.baseFactor}
            hinweis="1 = ganz, 0,5 = halb"
            onChange={(v) => {
              if (v !== "") set({ baseFactor: v });
            }}
          />
          <ZahlFeld
            label="Höchste Leistung"
            einheit="W"
            min={0}
            wert={s.maxPowerW}
            hinweis="0 = keine Grenze"
            onChange={zahl("maxPowerW")}
          />
          {s.include42c && (
            <ZahlFeld
              label="Höchstens für Abnehmer"
              einheit="W"
              min={0}
              wert={s.maxPower42cW ?? 0}
              hinweis="über den Hausverbrauch hinaus, 0 = keine Grenze"
              onChange={zahl("maxPower42cW")}
            />
          )}
        </Formular>
        <Haken
          an={s.include42c}
          label="Bedarf der Abnehmer im Energy Sharing (§ 42c) mitversorgen"
          onChange={(include42c) => set({ include42c })}
        />
        <details className="qu-mehr" open={s.offsets?.length > 0 || !!s.formula?.trim() || undefined}>
          <summary>Weitere Quellen und Formel</summary>
          {(s.offsets ?? []).map((o, i) => {
            const ed = (p: Partial<typeof o>) =>
              set({ offsets: s.offsets.map((x, k) => (k === i ? { ...x, ...p } : x)) });

            return (
              <div key={i} className="lp-teil">
                <Formular>
                  <WahlFeld
                    label="Quelle"
                    wert={o.sourceId}
                    optionen={optionen(d?.alleQuellen ?? [], o.sourceId)}
                    onChange={(sourceId) => ed({ sourceId })}
                  />
                  <ZahlFeld
                    label="Faktor"
                    wert={o.factor}
                    onChange={(v) => {
                      if (v !== "") ed({ factor: v });
                    }}
                  />
                </Formular>
                <div className="ui-reihe">
                  <Haken
                    an={o.onlyPositive}
                    label="nur Bezug zählen"
                    onChange={(onlyPositive) => ed({ onlyPositive })}
                  />
                  <button
                    type="button"
                    className="ui-btn"
                    onClick={() => set({ offsets: s.offsets.filter((_, k) => k !== i) })}
                  >
                    Entfernen
                  </button>
                </div>
              </div>
            );
          })}
          <button
            type="button"
            className="ui-btn"
            style={{ marginTop: 8 }}
            onClick={() =>
              set({
                offsets: [
                  ...(s.offsets ?? []),
                  { sourceId: d?.alleQuellen[0]?.id ?? "", factor: 1, onlyPositive: true },
                ],
              })
            }
          >
            Quelle hinzufügen
          </button>
          <Formel s={s} set={set} variablen={d?.formulaVariables ?? []} />
        </details>
        <h4 className="ui-zwischentitel">Nachgebildeter Zähler</h4>
        <Formular>
          <WahlFeld
            label="Gerät"
            wert={s.emulatedMeter ?? "pro3em"}
            optionen={ZAEHLER}
            onChange={(emulatedMeter) => set({ emulatedMeter })}
          />
          {istCt(s) && (
            <>
              <ZahlFeld
                label="Zielwert am Netz"
                einheit="W"
                wert={s.targetOffsetW ?? 0}
                hinweis="negativ = leicht einspeisen"
                onChange={zahl("targetOffsetW")}
              />
              <TextFeld
                label="MAC-Adresse des Zählers"
                wert={s.ctMac ?? ""}
                platzhalter="020000000001"
                onChange={(ctMac) => set({ ctMac })}
              />
            </>
          )}
        </Formular>
        {!istCt(s) ? (
          <Haken
            an={s.useDiscovery}
            label={
              <>
                Vom Speicher im Netz finden lassen
                <span className="ui-neben" style={{ display: "block" }}>
                  Wähle in der App des Speichers denselben Zählertyp. Mehrere Senken müssen unterschiedliche Typen
                  nachbilden, ebenso ein echter Shelly am selben Speicher.
                </span>
              </>
            }
            onChange={(useDiscovery) => set({ useDiscovery })}
          />
        ) : (
          <>
            <Haken
              an={s.ctAlternierendeEntladung === true}
              label={
                <>
                  Speicher nacheinander entladen
                  <span className="ui-neben" style={{ display: "block" }}>
                    Zuerst entlädt der vollste Speicher bis zur nächsten Stufe (75, 50, 25, 12 %), dann der nächste. Das
                    senkt Verluste bei kleiner Leistung. Reicht er nicht aus, helfen die anderen mit.
                  </span>
                </>
              }
              onChange={(ctAlternierendeEntladung) => set({ ctAlternierendeEntladung })}
            />
            <Anmeldung
              s={s}
              onMac={(mac) => {
                if (mac && entwurf) set({ ctMac: mac });
                lade();
              }}
            />
            {sv?.enabled && (
              <>
                <h4 className="ui-zwischentitel">Sofort schalten</h4>
                {(
                  [
                    [
                      "ctFadeout",
                      "ctfade",
                      "Speicher auf 0 W fahren",
                      "Schrittweise, und dort halten. Für den Wechsel auf DC-Speicher.",
                    ],
                    ["ctNoAcCharge", "ctnoac", "Laden sperren", "Entladen bleibt möglich."],
                    ["ctNoAcDischarge", "ctnoacdischarge", "Entladen sperren", "Laden bleibt möglich."],
                  ] as const
                ).map(([f, pfad, l1, l2]) => (
                  <Klappzeile
                    key={f}
                    name={l1}
                    neben={l2}
                    rechts={
                      <Schalter
                        an={sv[f] === true}
                        label={l1}
                        disabled={busy}
                        onChange={(on) => sofort(pfad, on, l1)}
                      />
                    }
                  />
                ))}
                <Formular>
                  <ZahlFeld
                    label="Schritt beim Herunterfahren"
                    einheit="W"
                    min={0}
                    wert={s.ctFadeStepW ?? 0}
                    hinweis="je Abfrage, 0 = 150 W"
                    onChange={zahl("ctFadeStepW")}
                  />
                </Formular>
              </>
            )}
          </>
        )}
      </>
    );
  };

  return (
    <Seite
      titel="Senken"
      aktionen={
        <button type="button" className="ui-btn haupt" disabled={!d} onClick={anlegen}>
          Neue Senke
        </button>
      }
      info={
        <>
          <p>
            Eine Senke gibt Werte von FLUX nach außen. Als nachgebildeter Stromzähler sagt sie einem Batteriespeicher,
            wie viel er liefern soll: Der Speicher regelt den gemeldeten Wert auf 0 W.
          </p>
          <p>
            Teilen sich zwei Speicher das Haus, bekommt jeder eine Senke mit dem Anteil 0,5. Alternativ stellt eine
            Senke Werte per MQTT für ein anderes Energiemanagement bereit.
          </p>
        </>
      }
    >
      {fehler && <Hinweisbox art="fehler">FLUX antwortet gerade nicht. Die Seite versucht es weiter.</Hinweisbox>}
      <Karte>
        {!d ? (
          <div className="ui-leer">Senken werden geladen …</div>
        ) : l.length === 0 ? (
          <div className="ui-leer">Es ist noch keine Senke angelegt.</div>
        ) : (
          l.map((s) => {
            const ext = s.sinkRole === "extHems";
            const live = d.status.find((x) => x.id === s.id);
            return (
              <Klappzeile
                key={s.id}
                auf={s.id === neu ? "hin" : l.length === 1}
                ruht={!s.enabled}
                name={s.name || "ohne Namen"}
                neben={`${ext ? "Daten per MQTT" : ZAEHLER.find(([v]) => v === (s.emulatedMeter ?? "pro3em"))?.[1]}${s.enabled ? "" : ", nicht aktiv"}`}
                wert={!ext && live && s.enabled ? w(live.outputPowerW) : undefined}
                rechts={
                  <Schalter an={s.enabled} label={`${s.name} aktiv`} onChange={(enabled) => setze(s.id, { enabled })} />
                }
              >
                <Formular>
                  <TextFeld label="Bezeichnung" breit wert={s.name} onChange={(name) => setze(s.id, { name })} />
                  <WahlFeld
                    label="Aufgabe"
                    wert={s.sinkRole ?? "meter"}
                    optionen={[
                      ["meter", "Stromzähler nachbilden"],
                      ["extHems", "Daten per MQTT bereitstellen"],
                    ]}
                    onChange={(sinkRole) => setze(s.id, { sinkRole })}
                  />
                </Formular>
                {ext ? <ExtHemsConfig sink={s} onChange={(p) => setze(s.id, p)} /> : zaehler(s)}
                <button
                  type="button"
                  className="ui-btn gefahr"
                  style={{ marginTop: 14 }}
                  onClick={() => {
                    if (window.confirm(`Senke „${s.name}“ löschen?`)) setEntwurf(l.filter((x) => x.id !== s.id));
                  }}
                >
                  Senke löschen
                </button>
              </Klappzeile>
            );
          })
        )}
      </Karte>
      {d?.ctBalancer?.active && verbund && (
        <SenkenVerbund v={d.ctBalancer} s={verbund} set={(p) => setze(verbund.id, p)} />
      )}
      <SystemSenken melde={setM} />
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
