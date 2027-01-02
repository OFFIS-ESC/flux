// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Netzsteuerung: Bezug steuerbarer Geräte überwachen (§ 14a EnWG).
import { useState } from "react";
import { aendere, type Anlage } from "../../../server/src/gemeinsam/anlage/modell";
import { Hinweisbox, Karte, Kennzahl, Kennzahlen, Klappzeile, Schalter } from "../ui/Bausteine";
import { Formular, TextFeld, WahlFeld, ZahlFeld } from "../ui/Formular";
import { zahlText } from "../ui/chartUtils";
import type { LpcKonfig, Entwurf, LpcStatus, Daten } from "./eebusTypen";

// Leistung in ganzen Watt.
export const watt = (v: number) => `${zahlText(v, 0)} W`;

// Datum und Uhrzeit aus ISO-Text, „noch nie“ ohne Wert.
export const zeit = (s: string | null) =>
  s
    ? new Date(s).toLocaleString("de-DE", {
        day: "numeric",
        month: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "noch nie";

export const GUT = "#3d9142";

export const SCHLECHT = "#c62f26";

// Liste von Ereignissen, zunächst die neuesten acht.
export function Protokoll({
  eintraege,
  leer,
}: {
  eintraege: Array<{ ts: string; text: string; punkt: string; neben?: string }>;
  leer: string;
}) {
  const [sichtbar, setSichtbar] = useState(8);
  return (
    <>
      {eintraege.length === 0 ? (
        <div className="ui-neben">{leer}</div>
      ) : (
        eintraege
          .slice(0, sichtbar)
          .map((e, i) => (
            <Klappzeile
              key={`${e.ts}${i}`}
              punkt={e.punkt}
              name={e.text}
              neben={`${zeit(e.ts)}${e.neben ? `, ${e.neben}` : ""}`}
            />
          ))
      )}
      {eintraege.length > sichtbar && (
        <button type="button" className="ui-btn" style={{ marginTop: 10 }} onClick={() => setSichtbar(sichtbar + 40)}>
          Ältere anzeigen
        </button>
      )}
    </>
  );
}

// Ein steuerbarer Verbraucher mit Quelle und Anschlussleistung.
function SteuerbarerVerbraucher({
  verbraucher,
  i,
  lpc,
  konfig,
  lpcStatus,
  neu,
  quellen,
}: {
  verbraucher: { id: string; name: string; sourceId: string };
  i: number;
  lpc: (p: Partial<LpcKonfig>) => void;
  konfig: Entwurf;
  lpcStatus: LpcStatus;
  neu: string;
  quellen: [string, string][];
}) {
  const bearbeite = (p: Partial<typeof verbraucher>) =>
    lpc({ steuve: konfig.lpc.steuve.map((y, j) => (j === i ? { ...y, ...p } : y)) });
  const einzelwert = lpcStatus.einzel.find((y) => y.id === verbraucher.id);
  return (
    <Klappzeile
      auf={verbraucher.id === neu}
      name={verbraucher.name || "ohne Namen"}
      neben={quellen.find(([q]) => q === verbraucher.sourceId)?.[1] ?? <span className="rg-fehlt">Quelle fehlt</span>}
      wert={einzelwert ? watt(einzelwert.leistungW) : undefined}
    >
      <Formular>
        <TextFeld label="Name" wert={verbraucher.name} onChange={(name) => bearbeite({ name })} />
        <WahlFeld
          label="Leistung aus Quelle"
          wert={verbraucher.sourceId}
          optionen={[
            ...(quellen.some(([q]) => q === verbraucher.sourceId)
              ? []
              : [[verbraucher.sourceId, "bitte wählen"] as [string, string]]),
            ...quellen,
          ]}
          onChange={(sourceId) => bearbeite({ sourceId })}
        />
      </Formular>
      <button
        type="button"
        className="ui-btn gefahr"
        style={{ marginTop: 10 }}
        onClick={() => lpc({ steuve: konfig.lpc.steuve.filter((_, j) => j !== i) })}
      >
        Gerät entfernen
      </button>
    </Klappzeile>
  );
}

// Karte „Bezug überwachen (§ 14a)“.
export function BezugUeberwachen({
  konfig,
  lpc,
  lpcStatus,
  daten,
  busy,
  anlageAendern,
  neu,
  quellen,
  setNeu,
}: {
  konfig: Entwurf;
  lpc: (p: Partial<LpcKonfig>) => void;
  lpcStatus: LpcStatus;
  daten: Daten;
  busy: boolean;
  anlageAendern: (umbau: (a: Anlage) => Anlage, text: string) => Promise<void>;
  neu: string;
  quellen: [string, string][];
  setNeu: React.Dispatch<React.SetStateAction<string>>;
}) {
  return (
    <Karte
      titel="Bezug überwachen (§ 14a)"
      zusatz={konfig.lpc.enabled ? undefined : "aus"}
      rechts={<Schalter aktiv={konfig.lpc.enabled} label="Bezug überwachen" onChange={(enabled) => lpc({ enabled })} />}
      info={
        <>
          <p>
            FLUX vergleicht den Bezug der steuerbaren Geräte mit der Vorgabe und protokolliert, wenn er zu hoch ist. Es
            schaltet nichts ab.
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
          wert={watt(lpcStatus.summeW)}
          neben={lpcStatus.limitAktiv ? `${lpcStatus.auslastungProzent} % der Vorgabe` : undefined}
        />
        {lpcStatus.anzahlSteuVe > 0 && (
          <Kennzahl
            label="Garantierter Mindestbezug"
            wert={`${zahlText(lpcStatus.berechnetesLimitW / 1000, 2)} kW`}
            neben={
              lpcStatus.abweichungBerechnetW != null
                ? `Vorgabe weicht um ${lpcStatus.abweichungBerechnetW > 0 ? "+" : ""}${watt(lpcStatus.abweichungBerechnetW)} ab`
                : `${lpcStatus.anzahlSteuVe} ${lpcStatus.anzahlSteuVe === 1 ? "Gerät" : "Geräte"}${lpcStatus.mindestAusAnlage ? ", bei der Steuerbox eingetragen" : ""}`
            }
          />
        )}
      </Kennzahlen>
      {lpcStatus.limitAktiv && lpcStatus.status !== "ok" && (
        <Hinweisbox art={lpcStatus.status === "ueberschreitung" ? "fehler" : "hinweis"}>
          {lpcStatus.status === "ueberschreitung"
            ? "Der Bezug liegt über der Vorgabe."
            : "Der Bezug ist nahe an der Vorgabe."}
        </Hinweisbox>
      )}
      <h4 className="ui-zwischentitel">Steuerbare Geräte</h4>
      {lpcStatus.ausAnlage ? (
        <>
          {lpcStatus.einzel.map((x) => (
            <Klappzeile
              key={x.id}
              name={x.name}
              neben={x.gemessen === false ? "zurzeit ohne Messwert" : undefined}
              wert={x.gemessen === false ? "–" : watt(x.leistungW)}
            />
          ))}
          <p className="ui-neben ui-abstand">
            Diese Geräte sind unter <a href="#/anlage">Gebäude & Anlagen</a> bei der Steuerbox angekreuzt. Dort änderst
            du die Auswahl und die zugesicherte Mindestleistung.
          </p>
          {daten.nurHier.map((verbraucher) => (
            <Hinweisbox key={verbraucher.id}>
              „{verbraucher.name}“ war nur hier eingetragen und zählt nicht mehr mit.{" "}
              <span className="ui-reihe ui-abstand">
                {verbraucher.teil && (
                  <button
                    type="button"
                    className="ui-btn"
                    disabled={busy}
                    onClick={() =>
                      anlageAendern((a) => {
                        const b = a.teile.find((t) => t.art === "steuerbox" && t.status === "betrieb");
                        return b ? aendere(a, b.id, { ziele: [...b.ziele, { zu: verbraucher.teil! }] }) : a;
                      }, `„${verbraucher.name}“ ist jetzt bei der Steuerbox angekreuzt.`)
                    }
                  >
                    Bei der Steuerbox ankreuzen
                  </button>
                )}
                <button
                  type="button"
                  className="ui-btn"
                  disabled={busy}
                  onClick={() => lpc({ steuve: konfig.lpc.steuve.filter((y) => y.id !== verbraucher.id) })}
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
            {daten.box ? (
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
          {konfig.lpc.steuve.length === 0 && (
            <div className="ui-neben">
              Noch kein Gerät eingetragen. Gemeint sind Geräte, die beim Netzbetreiber angemeldet sind, zum Beispiel
              Wallbox und Wärmepumpe.
            </div>
          )}
          {konfig.lpc.steuve.map((verbraucher, i) => (
            <SteuerbarerVerbraucher
              key={verbraucher.id}
              verbraucher={verbraucher}
              i={i}
              lpc={lpc}
              konfig={konfig}
              lpcStatus={lpcStatus}
              neu={neu}
              quellen={quellen}
            />
          ))}
          <div className="ui-reihe" style={{ marginTop: 8, alignItems: "end" }}>
            <button
              type="button"
              className="ui-btn"
              onClick={() => {
                const id = `steuve_${Date.now().toString(36)}`;
                setNeu(id);
                lpc({ steuve: [...konfig.lpc.steuve, { id, name: "", sourceId: "" }] });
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
            wert={konfig.lpc.warnschwelleProzent}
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
          eintraege={daten.lpcLog.map((e) => ({
            ts: e.ts,
            text: e.text,
            punkt: e.summeW > e.limitW ? SCHLECHT : GUT,
            neben: `${watt(e.summeW)} von ${watt(e.limitW)}`,
          }))}
        />
      </details>
    </Karte>
  );
}
