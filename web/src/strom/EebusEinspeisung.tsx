// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Netzsteuerung: Einspeisung der Wechselrichter begrenzen (§ 9 EEG).
import { aendere, type Anlage } from "../../../server/src/gemeinsam/anlage/modell";
import { Hinweisbox, Karte, Schalter } from "../ui/Bausteine";
import { Formular, Haken, WahlFeld, ZahlFeld } from "../ui/Formular";
import { watt, SCHLECHT, Protokoll } from "./EebusBezug";
import { LppWechselrichter, neuerWechselrichter, type Wechselrichter } from "./LppWechselrichter";
import type { Entwurf, Daten, LppKonfig } from "./eebusTypen";

export const RUHE = "#a9b6ae";

export const WARN = "#c77f14";

// Karte „Einspeisung begrenzen (§ 9)“.
export function EinspeisungBegrenzen({
  konfig,
  lpp,
  daten,
  echt,
  ohneNenn,
  busy,
  entwurf,
  anlageAendern,
  fehltHier,
  neu,
  teste,
  erkennen,
  setNeu,
}: {
  konfig: Entwurf;
  lpp: (p: Partial<LppKonfig>) => void;
  daten: Daten;
  echt: boolean;
  ohneNenn: Wechselrichter[];
  busy: boolean;
  entwurf: Entwurf | null;
  anlageAendern: (umbau: (a: Anlage) => Anlage, text: string) => Promise<void>;
  fehltHier: { id: string; name: string; inListe: boolean }[];
  neu: string;
  teste: (eingabe: Wechselrichter, prozent: number) => void;
  erkennen: () => Promise<void>;
  setNeu: React.Dispatch<React.SetStateAction<string>>;
}) {
  return (
    <Karte
      titel="Einspeisung begrenzen (§ 9)"
      zusatz={!konfig.lpp.enabled ? "aus" : konfig.lpp.scharf ? undefined : "Probelauf"}
      rechts={
        <Schalter aktiv={konfig.lpp.enabled} label="Einspeisung begrenzen" onChange={(enabled) => lpp({ enabled })} />
      }
      info={
        <>
          <p>
            Begrenzt wird die Einspeisung am Hausanschluss, Eigenverbrauch bleibt erlaubt. FLUX drosselt nur so weit wie
            nötig und beginnt beim obersten Wechselrichter der Liste. Sinkt die Einspeisung, gibt es sie in umgekehrter
            Reihenfolge wieder frei.
          </p>
          <p>Im Probelauf berechnet und protokolliert FLUX die Werte, sendet sie aber nicht.</p>
        </>
      }
    >
      <Haken
        aktiv={konfig.lpp.scharf}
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
      {daten.regel.limitAktiv && (
        <Hinweisbox>
          Zurzeit gelten höchstens {watt(daten.regel.limitW)} Einspeisung. Rechts steht, worauf jeder Wechselrichter{" "}
          {echt ? "gestellt ist" : "gestellt würde"}.
        </Hinweisbox>
      )}
      <h4 className="ui-zwischentitel">Wechselrichter in der Reihenfolge der Drosselung</h4>
      {konfig.lpp.inverter.length === 0 && <div className="ui-neben">Noch kein Wechselrichter eingetragen.</div>}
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
                    const t = n.teile.find((y) => y.id === daten.wrAnlage[x.id].teil);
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
        anlage={daten.wrAnlage}
        liste={konfig.lpp.inverter}
        onChange={(inverter) => lpp({ inverter })}
        soll={daten.regel.limitAktiv ? daten.regel.sollProzent : undefined}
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
            lpp({ inverter: [...konfig.lpp.inverter, x] });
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
            wert={konfig.lpp.reserveW}
            onChange={(v) => {
              if (v !== "") lpp({ reserveW: v });
            }}
          />
          <ZahlFeld
            label="Nachregeln alle"
            einheit="s"
            min={2}
            wert={konfig.lpp.regelIntervalSek}
            onChange={(v) => {
              if (v !== "") lpp({ regelIntervalSek: v });
            }}
          />
          <WahlFeld
            label="Grenzwert im Wechselrichter"
            wert={konfig.lpp.persistent ? 1 : 0}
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
          eintraege={daten.lppLog.map((e) => ({
            ts: e.ts,
            text: e.text,
            punkt: e.fehler ? SCHLECHT : e.scharf ? WARN : RUHE,
            neben: e.fehler ?? (e.scharf ? "gesendet" : "Probelauf"),
          }))}
        />
      </details>
    </Karte>
  );
}
