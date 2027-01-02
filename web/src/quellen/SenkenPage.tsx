// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Senken“: Geräte und Dienste, die Werte oder Befehle von FLUX bekommen.

import { useCallback, useEffect, useRef, useState } from "react";
import { zahlText } from "../ui/chartUtils";
import { ExtHemsConfig, type ExtHemsSink } from "./ExtHemsConfig";
import { SystemSenken } from "../systeme/SystemSenken";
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
} from "../ui/Bausteine";
import { SpeicherLeiste } from "../ui/entwurf";
import { Formular, GeheimFeld, Haken, LangFeld, TextFeld, WahlFeld, ZahlFeld } from "../ui/Formular";
import { sende } from "../rahmen/server";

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
const watt = (v: number) => `${zahlText(v, 0)} W`;
// Diese drei Zustände schalten Regeln und Schalter sofort im Server. Beim
// Speichern gilt deshalb immer der aktuelle Stand, nicht der des Entwurfs.
const SOFORT = ["ctFadeout", "ctNoAcCharge", "ctNoAcDischarge"] as const;

function Anmeldung({ senke, onMac }: { senke: Senke; onMac: (mac?: string) => void }) {
  const [mail, setMail] = useState("");
  const [passwort, setPasswort] = useState("");
  const [busy, setBusy] = useState(false);
  const [rueckmeldung, setRueckmeldung] = useState<{ ok: boolean; text: string } | null>(null);
  const los = async () => {
    setBusy(true);
    setRueckmeldung(null);
    const ergebnis = await sende("api/sinks/register-ct", {
      mailbox: mail.trim(),
      password: passwort,
      deviceType: senke.emulatedMeter,
      sinkId: senke.id,
    });

    setRueckmeldung({
      ok: !!ergebnis.ok,
      text:
        ergebnis.message ||
        ergebnis.error ||
        (ergebnis.ok ? "Der Zähler ist angemeldet." : "Die Anmeldung ist fehlgeschlagen."),
    });
    if (ergebnis.ok) {
      setMail("");
      setPasswort("");
      onMac(ergebnis.ctMac);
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
        <GeheimFeld label="Passwort bei Marstek" wert={passwort} onChange={setPasswort} />
      </Formular>
      <button
        type="button"
        className="ui-btn"
        style={{ marginTop: 8 }}
        disabled={busy || !mail.trim() || !passwort}
        onClick={los}
      >
        {busy ? "Wird angemeldet …" : "Anmelden"}
      </button>
      {rueckmeldung && <Hinweisbox art={rueckmeldung.ok ? "hinweis" : "fehler"}>{rueckmeldung.text}</Hinweisbox>}
    </details>
  );
}

function Formel({
  senke,
  set,
  variablen,
}: {
  senke: Senke;
  set: (p: Partial<Senke>) => void;
  variablen: Daten["formulaVariables"];
}) {
  const [pruefung, setPruefung] = useState<any>(null);
  const formel = senke.formula?.trim() ?? "";
  useEffect(() => {
    setPruefung(null);
    if (!formel) return;
    const pruefe = () =>
      sende("api/sinks/formula/check", { formula: formel, baseSourceId: senke.baseSourceId }).then(setPruefung);
    const erstePruefung = setTimeout(pruefe, 500);
    const wecker = setInterval(pruefe, 3000);
    return () => {
      clearTimeout(erstePruefung);
      clearInterval(wecker);
    };
  }, [formel, senke.baseSourceId]);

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
        wert={senke.formula ?? ""}
        platzhalter="max(0, haus * 0.5)"
        onChange={(formula) => set({ formula })}
      />
      {formel &&
        pruefung &&
        (pruefung.ok ? (
          <div className="ui-neben">
            <span className="ui-gut">Gültig</span>, ergibt gerade {watt(pruefung.value)}
            {Object.keys(pruefung.usedVars ?? {}).length > 0 &&
              ` (${Object.entries(pruefung.usedVars)
                .map(([k, v]) => `${k} = ${v}`)
                .join(", ")})`}
          </div>
        ) : (
          <Hinweisbox art="fehler">{pruefung.error}</Hinweisbox>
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

// Einstellungen eines nachgebildeten Zählers und seine aktuellen Werte.
function Zaehler({
  senke,
  setze,
  daten,
  optionen,
  entwurf,
  lade,
  busy,
  sofort,
}: {
  senke: Senke;
  setze: (id: string, p: Partial<Senke>) => void;
  daten: Daten | null;
  optionen: (q: Daten["netzQuellen"], akt: string) => Array<[string, string]>;
  entwurf: Senke[] | null;
  lade: () => Promise<void>;
  busy: boolean;
  sofort: (pfad: string, einschalten: boolean, text: string) => Promise<void>;
}) {
  const set = (p: Partial<Senke>) => setze(senke.id, p);
  const live = daten?.status.find((x) => x.id === senke.id);
  const gespeicherte = daten?.sinks.find((x) => x.id === senke.id);
  const zahl = (f: "maxPowerW" | "maxPower42cW" | "targetOffsetW" | "ctFadeStepW") => (v: number | "") => {
    if (v !== "") set({ [f]: v });
  };

  return (
    <>
      {live && (
        <Kennzahlen>
          <Kennzahl label="Vorgabe an den Speicher" wert={watt(live.outputPowerW)} />
          <Kennzahl label="davon Haus" wert={watt(live.eigenBezugW)} />
          <Kennzahl label="davon Abnehmer und weitere" wert={watt(live.abnehmerBezugW)} />
        </Kennzahlen>
      )}
      <h4 className="ui-zwischentitel">Vorgabe</h4>
      <Formular>
        <WahlFeld
          label="Hauszähler"
          wert={senke.baseSourceId}
          optionen={optionen(daten?.netzQuellen ?? [], senke.baseSourceId)}
          onChange={(baseSourceId) => set({ baseSourceId })}
        />
        <ZahlFeld
          label="Anteil am Hausverbrauch"
          wert={senke.baseFactor}
          hinweis="1 = ganz, 0,5 = halb"
          onChange={(v) => {
            if (v !== "") set({ baseFactor: v });
          }}
        />
        <ZahlFeld
          label="Höchste Leistung"
          einheit="W"
          min={0}
          wert={senke.maxPowerW}
          hinweis="0 = keine Grenze"
          onChange={zahl("maxPowerW")}
        />
        {senke.include42c && (
          <ZahlFeld
            label="Höchstens für Abnehmer"
            einheit="W"
            min={0}
            wert={senke.maxPower42cW ?? 0}
            hinweis="über den Hausverbrauch hinaus, 0 = keine Grenze"
            onChange={zahl("maxPower42cW")}
          />
        )}
      </Formular>
      <Haken
        aktiv={senke.include42c}
        label="Bedarf der Abnehmer im Energy Sharing (§ 42c) mitversorgen"
        onChange={(include42c) => set({ include42c })}
      />
      <details className="qu-mehr" open={senke.offsets?.length > 0 || !!senke.formula?.trim() || undefined}>
        <summary>Weitere Quellen und Formel</summary>
        {(senke.offsets ?? []).map((versatz, i) => {
          const bearbeite = (p: Partial<typeof versatz>) =>
            set({ offsets: senke.offsets.map((x, k) => (k === i ? { ...x, ...p } : x)) });

          return (
            <div key={i} className="lp-teil">
              <Formular>
                <WahlFeld
                  label="Quelle"
                  wert={versatz.sourceId}
                  optionen={optionen(daten?.alleQuellen ?? [], versatz.sourceId)}
                  onChange={(sourceId) => bearbeite({ sourceId })}
                />
                <ZahlFeld
                  label="Faktor"
                  wert={versatz.factor}
                  onChange={(v) => {
                    if (v !== "") bearbeite({ factor: v });
                  }}
                />
              </Formular>
              <div className="ui-reihe">
                <Haken
                  aktiv={versatz.onlyPositive}
                  label="nur Bezug zählen"
                  onChange={(onlyPositive) => bearbeite({ onlyPositive })}
                />
                <button
                  type="button"
                  className="ui-btn"
                  onClick={() => set({ offsets: senke.offsets.filter((_, k) => k !== i) })}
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
                ...(senke.offsets ?? []),
                { sourceId: daten?.alleQuellen[0]?.id ?? "", factor: 1, onlyPositive: true },
              ],
            })
          }
        >
          Quelle hinzufügen
        </button>
        <Formel senke={senke} set={set} variablen={daten?.formulaVariables ?? []} />
      </details>
      <h4 className="ui-zwischentitel">Nachgebildeter Zähler</h4>
      <Formular>
        <WahlFeld
          label="Gerät"
          wert={senke.emulatedMeter ?? "pro3em"}
          optionen={ZAEHLER}
          onChange={(emulatedMeter) => set({ emulatedMeter })}
        />
        {istCt(senke) && (
          <>
            <ZahlFeld
              label="Zielwert am Netz"
              einheit="W"
              wert={senke.targetOffsetW ?? 0}
              hinweis="negativ = leicht einspeisen"
              onChange={zahl("targetOffsetW")}
            />
            <TextFeld
              label="MAC-Adresse des Zählers"
              wert={senke.ctMac ?? ""}
              platzhalter="020000000001"
              onChange={(ctMac) => set({ ctMac })}
            />
          </>
        )}
      </Formular>
      {!istCt(senke) ? (
        <Haken
          aktiv={senke.useDiscovery}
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
            aktiv={senke.ctAlternierendeEntladung === true}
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
            senke={senke}
            onMac={(mac) => {
              if (mac && entwurf) set({ ctMac: mac });
              void lade();
            }}
          />
          {gespeicherte?.enabled && (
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
              ).map(([feldname, pfad, titel, erklaerung]) => (
                <Klappzeile
                  key={feldname}
                  name={titel}
                  neben={erklaerung}
                  rechts={
                    <Schalter
                      aktiv={gespeicherte[feldname] === true}
                      label={titel}
                      disabled={busy}
                      onChange={(on) => sofort(pfad, on, titel)}
                    />
                  }
                />
              ))}
              <Formular>
                <ZahlFeld
                  label="Schritt beim Herunterfahren"
                  einheit="W"
                  min={0}
                  wert={senke.ctFadeStepW ?? 0}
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
}

export function SenkenPage() {
  const [daten, setDaten] = useState<Daten | null>(null);
  const [fehler, setFehler] = useState(false);
  const [entwurf, setEntwurf] = useState<Senke[] | null>(null);
  const [neu, setNeu] = useState("");
  const [busy, setBusy] = useState(false);
  const [meldung, setMeldung] = useState<Rueckmeldung | null>(null);
  const schliesseMeldung = useCallback(() => setMeldung(null), []);
  const basis = useRef<Senke[] | null>(null);
  const lade = useCallback(async () => {
    try {
      const r = await fetch("api/sinks");
      const j = await r.json();
      if (!r.ok || !Array.isArray(j.sinks)) throw new Error();
      setDaten(j);
      basis.current = j.sinks;
      setFehler(false);
    } catch {
      setFehler(true);
    }
  }, []);

  useEffect(() => {
    void lade();
    const t = setInterval(lade, 2000);
    return () => clearInterval(t);
  }, [lade]);

  const senken = entwurf ?? daten?.sinks ?? [];
  const setze = (id: string, p: Partial<Senke>) =>
    setEntwurf((e) => (e ?? basis.current ?? []).map((s) => (s.id === id ? { ...s, ...p } : s)));

  const speichern = async () => {
    if (!entwurf) return;
    setBusy(true);
    const live = basis.current ?? [];
    const ergebnis = await sende("api/sinks", {
      sinks: entwurf.map((s) => {
        const x = live.find((y) => y.id === s.id);
        return x ? { ...s, ...Object.fromEntries(SOFORT.map((k) => [k, x[k]])) } : s;
      }),
    });

    if (ergebnis.ok) {
      if (Array.isArray(ergebnis.sinks)) {
        basis.current = ergebnis.sinks;
        setDaten((x) => x && { ...x, sinks: ergebnis.sinks });
      }
      setEntwurf(null);
      setNeu("");
    }

    setMeldung(
      ergebnis.ok
        ? { ok: true, text: "Senken gespeichert." }
        : { ok: false, text: `Nicht gespeichert: ${ergebnis.error}` },
    );
    setBusy(false);
  };

  const sofort = async (pfad: string, einschalten: boolean, text: string) => {
    setBusy(true);
    const ergebnis = await sende(`api/sinks/${pfad}`, { on: einschalten });
    setMeldung(
      ergebnis.ok
        ? { ok: true, text: `${text} ${einschalten ? "eingeschaltet" : "ausgeschaltet"}.` }
        : { ok: false, text: `Nicht geschaltet: ${ergebnis.error ?? "keine aktive Senke für Marstek-Speicher"}` },
    );

    await lade();
    setBusy(false);
  };

  const anlegen = () => {
    const id = `sink_${Date.now()}`;
    const netzquellen = daten?.netzQuellen ?? [];
    setNeu(id);
    setEntwurf([
      ...senken,
      {
        id,
        name: "Neue Senke",
        baseSourceId: (netzquellen.find((x) => x.enabled) ?? netzquellen[0])?.id ?? "",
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
  const verbund = senken.find((s) => s.enabled && istCt(s) && (s.sinkRole ?? "meter") === "meter");

  const zaehler = (senke: Senke) => (
    <Zaehler
      senke={senke}
      setze={setze}
      daten={daten}
      optionen={optionen}
      entwurf={entwurf}
      lade={lade}
      busy={busy}
      sofort={sofort}
    />
  );

  return (
    <Seite
      titel="Senken"
      aktionen={
        <button type="button" className="ui-btn haupt" disabled={!daten} onClick={anlegen}>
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
        {!daten ? (
          <div className="ui-leer">Senken werden geladen …</div>
        ) : senken.length === 0 ? (
          <div className="ui-leer">Es ist noch keine Senke angelegt.</div>
        ) : (
          senken.map((senke) => {
            const ext = senke.sinkRole === "extHems";
            const live = daten.status.find((x) => x.id === senke.id);
            return (
              <Klappzeile
                key={senke.id}
                auf={senke.id === neu ? "hin" : senken.length === 1}
                ruht={!senke.enabled}
                name={senke.name || "ohne Namen"}
                neben={`${ext ? "Daten per MQTT" : ZAEHLER.find(([v]) => v === (senke.emulatedMeter ?? "pro3em"))?.[1]}${senke.enabled ? "" : ", nicht aktiv"}`}
                wert={!ext && live && senke.enabled ? watt(live.outputPowerW) : undefined}
                rechts={
                  <Schalter
                    aktiv={senke.enabled}
                    label={`${senke.name} aktiv`}
                    onChange={(enabled) => setze(senke.id, { enabled })}
                  />
                }
              >
                <Formular>
                  <TextFeld
                    label="Bezeichnung"
                    breit
                    wert={senke.name}
                    onChange={(name) => setze(senke.id, { name })}
                  />
                  <WahlFeld
                    label="Aufgabe"
                    wert={senke.sinkRole ?? "meter"}
                    optionen={[
                      ["meter", "Stromzähler nachbilden"],
                      ["extHems", "Daten per MQTT bereitstellen"],
                    ]}
                    onChange={(sinkRole) => setze(senke.id, { sinkRole })}
                  />
                </Formular>
                {ext ? <ExtHemsConfig sink={senke} onChange={(p) => setze(senke.id, p)} /> : zaehler(senke)}
                <button
                  type="button"
                  className="ui-btn gefahr"
                  style={{ marginTop: 14 }}
                  onClick={() => {
                    if (window.confirm(`Senke „${senke.name}“ löschen?`))
                      setEntwurf(senken.filter((x) => x.id !== senke.id));
                  }}
                >
                  Senke löschen
                </button>
              </Klappzeile>
            );
          })
        )}
      </Karte>
      {daten?.ctBalancer?.active && verbund && (
        <SenkenVerbund verbund={daten.ctBalancer} senke={verbund} set={(p) => setze(verbund.id, p)} />
      )}
      <SystemSenken melde={setMeldung} />
      <SpeicherLeiste
        offen={!!entwurf}
        busy={busy}
        onSpeichern={speichern}
        onVerwerfen={() => {
          setEntwurf(null);
          setNeu("");
        }}
      />
      <Meldung meldung={meldung} onZu={schliesseMeldung} />
    </Seite>
  );
}
