// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Wechselrichter für die Drosselung nach § 9, in der Reihenfolge, in der gedrosselt wird.

import { MqttZugang } from "../quellen/MqttZugang";
import { Klappzeile, Symbol } from "../ui/Bausteine";
import { Formular, TextFeld, WahlFeld, ZahlFeld } from "../ui/Formular";

export interface Wechselrichter {
  id: string;
  name: string;
  typ: "growatt" | "opendtu";
  nennleistungW: number;
  sourceId?: string;
  autoErkannt?: boolean;
  kanal?: "http" | "mqtt";
  httpUrl?: string;
  mqttUrl?: string;
  mqttTopic?: string;
  mqttAuthType?: "none" | "userpass" | "clientcert";
  mqttUsername?: string;
  mqttPassword?: string;
  regProzent?: number;
  regMeterEnable?: number;
  regRate?: number;
  methode?: "prozent" | "absolut";
  opendtuHttpUrl?: string;
  opendtuSerial?: string;
  opendtuKanal?: "http" | "mqtt";
  opendtuMqttUrl?: string;
  opendtuMqttBasetopic?: string;
  opendtuMqttAuthType?: "none" | "userpass" | "clientcert";
  opendtuMqttUsername?: string;
  opendtuMqttPassword?: string;
}

const KANAL: Array<["http" | "mqtt", string]> = [
  ["http", "HTTP"],
  ["mqtt", "MQTT"],
];

// Neuer Eintrag mit üblichen Vorgaben für diese Bauart.
export function neuerWechselrichter(typ: Wechselrichter["typ"]): Wechselrichter {
  const id = `wr_${Date.now().toString(36)}`;
  return typ === "growatt"
    ? {
        id,
        name: "Growatt",
        typ,
        nennleistungW: 0,
        kanal: "http",
        httpUrl: "http://",
        methode: "prozent",
        regProzent: 3,
        regMeterEnable: 122,
        regRate: 123,
      }
    : {
        id,
        name: "Hoymiles",
        typ,
        nennleistungW: 0,
        opendtuKanal: "http",
        opendtuHttpUrl: "http://",
        opendtuSerial: "",
      };
}

export interface WrAnlage {
  teil: string;
  name: string;
  status: "betrieb" | "geplant" | "stillgelegt";
  nennW: number | null;
}

export function LppWechselrichter({
  liste,
  onChange,
  soll,
  neu,
  testen,
  testbar,
  anlage,
}: {
  anlage: Record<string, WrAnlage>;
  liste: Wechselrichter[];
  onChange: (l: Wechselrichter[]) => void;
  soll?: Record<string, number>;
  neu: string;
  testen: (w: Wechselrichter, prozent: number) => void;
  testbar: boolean;
}) {
  const setze = (i: number, p: Partial<Wechselrichter>) =>
    onChange(liste.map((w, k) => (k === i ? { ...w, ...p } : w)));
  const tausch = (i: number, j: number) => {
    const n = [...liste];
    [n[i], n[j]] = [n[j], n[i]];
    onChange(n);
  };

  return (
    <>
      {liste.map((wechselrichter, i) => {
        const set = (p: Partial<Wechselrichter>) => setze(i, p);
        const growatt = wechselrichter.typ === "growatt";
        const kanal = (growatt ? wechselrichter.kanal : wechselrichter.opendtuKanal) ?? "http";
        const ausAnlage = anlage[wechselrichter.id];
        const nenn = ausAnlage?.nennW ?? wechselrichter.nennleistungW;
        const name = ausAnlage?.name ?? wechselrichter.name;
        return (
          <Klappzeile
            key={wechselrichter.id}
            auf={wechselrichter.id === neu && "hin"}
            name={`${i + 1}. ${name}`}
            neben={
              ausAnlage && ausAnlage.status !== "betrieb" ? (
                <span className="rg-fehlt">
                  unter Gebäude & Anlagen {ausAnlage.status === "geplant" ? "erst geplant" : "stillgelegt"}
                </span>
              ) : nenn > 0 ? (
                `${growatt ? "Growatt" : "Hoymiles über OpenDTU"}, ${nenn} W`
              ) : (
                <span className="rg-fehlt">Nennleistung fehlt</span>
              )
            }
            wert={soll ? `${soll[wechselrichter.id] ?? 100} %` : undefined}
          >
            {ausAnlage && (
              <p className="ui-neben" style={{ marginBottom: 8 }}>
                {ausAnlage.nennW != null ? "Name und Nennleistung stehen" : "Der Name steht"} unter{" "}
                <a href="#/anlage">Gebäude & Anlagen</a> bei „{ausAnlage.name}“.
              </p>
            )}
            <Formular>
              {!ausAnlage && <TextFeld label="Name" wert={wechselrichter.name} onChange={(name) => set({ name })} />}
              {ausAnlage?.nennW == null && (
                <ZahlFeld
                  label="Nennleistung"
                  einheit="W"
                  min={0}
                  wert={wechselrichter.nennleistungW || ""}
                  onChange={(v) => set({ nennleistungW: v === "" ? 0 : v })}
                />
              )}
              <WahlFeld
                label="Verbindung"
                wert={kanal}
                optionen={KANAL}
                onChange={(v) => set(growatt ? { kanal: v } : { opendtuKanal: v })}
              />
              {growatt ? (
                <>
                  <WahlFeld
                    label="Verfahren"
                    wert={wechselrichter.methode ?? "prozent"}
                    optionen={[
                      ["prozent", `Prozentwert (Register ${wechselrichter.regProzent ?? 3})`],
                      [
                        "absolut",
                        `über Zähler (Register ${wechselrichter.regMeterEnable ?? 122}, ${wechselrichter.regRate ?? 123})`,
                      ],
                    ]}
                    onChange={(methode) => set({ methode })}
                  />
                  {kanal === "http" ? (
                    <TextFeld
                      label="Adresse des Sticks"
                      wert={wechselrichter.httpUrl ?? ""}
                      platzhalter="http://192.168.1.106"
                      onChange={(httpUrl) => set({ httpUrl })}
                    />
                  ) : (
                    <>
                      <TextFeld
                        label="Topic für Befehle"
                        wert={wechselrichter.mqttTopic ?? ""}
                        onChange={(mqttTopic) => set({ mqttTopic })}
                      />
                      <MqttZugang mqttFelder={wechselrichter} set={(p) => set({ ...p })} />
                    </>
                  )}
                </>
              ) : (
                <>
                  <TextFeld
                    label="Seriennummer"
                    wert={wechselrichter.opendtuSerial ?? ""}
                    onChange={(opendtuSerial) => set({ opendtuSerial })}
                  />
                  {kanal === "http" ? (
                    <TextFeld
                      label="Adresse von OpenDTU"
                      wert={wechselrichter.opendtuHttpUrl ?? ""}
                      platzhalter="http://192.168.1.139"
                      onChange={(opendtuHttpUrl) => set({ opendtuHttpUrl })}
                    />
                  ) : (
                    <>
                      <TextFeld
                        label="Basis-Topic"
                        wert={wechselrichter.opendtuMqttBasetopic ?? ""}
                        platzhalter="solar"
                        onChange={(opendtuMqttBasetopic) => set({ opendtuMqttBasetopic })}
                      />
                      <MqttZugang
                        mqttFelder={{
                          mqttUrl: wechselrichter.opendtuMqttUrl,
                          mqttAuthType: wechselrichter.opendtuMqttAuthType,
                          mqttUsername: wechselrichter.opendtuMqttUsername,
                          mqttPassword: wechselrichter.opendtuMqttPassword,
                        }}
                        set={(p) =>
                          set({
                            ...("mqttUrl" in p && { opendtuMqttUrl: p.mqttUrl }),
                            ...("mqttAuthType" in p && { opendtuMqttAuthType: p.mqttAuthType }),
                            ...("mqttUsername" in p && { opendtuMqttUsername: p.mqttUsername }),
                            ...("mqttPassword" in p && { opendtuMqttPassword: p.mqttPassword }),
                          })
                        }
                      />
                    </>
                  )}
                </>
              )}
            </Formular>
            <div className="ui-reihe" style={{ marginTop: 10 }}>
              <button type="button" className="ui-btn" disabled={!testbar} onClick={() => testen(wechselrichter, 50)}>
                Test mit 50 %
              </button>
              <button type="button" className="ui-btn" disabled={!testbar} onClick={() => testen(wechselrichter, 100)}>
                Test mit 100 %
              </button>
              {!testbar && <span className="ui-neben">erst speichern, dann testen</span>}
            </div>
            <div className="ui-reihe" style={{ marginTop: 8 }}>
              <button
                type="button"
                className="ui-btn ui-btn-quad"
                aria-label={`${name} früher drosseln`}
                disabled={i === 0}
                onClick={() => tausch(i, i - 1)}
              >
                <Symbol name="hoch" groesse={16} />
              </button>
              <button
                type="button"
                className="ui-btn ui-btn-quad"
                aria-label={`${name} später drosseln`}
                disabled={i === liste.length - 1}
                onClick={() => tausch(i, i + 1)}
              >
                <Symbol name="runter" groesse={16} />
              </button>
              <button type="button" className="ui-btn gefahr" onClick={() => onChange(liste.filter((_, k) => k !== i))}>
                Entfernen
              </button>
            </div>
          </Klappzeile>
        );
      })}
    </>
  );
}
