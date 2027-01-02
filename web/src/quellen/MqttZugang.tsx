// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Adresse und Anmeldung an einem externen MQTT-Broker (Quellen und externes HEMS).
// Wird innerhalb eines <Formular> verwendet.

import { useEffect, useState } from "react";
import { HA_BROKER } from "./quellenModell";
import { GeheimFeld, Haken, LangFeld, TextFeld, WahlFeld } from "../ui/Formular";

// Was für ein Broker steht bereit? In Home Assistant ist der von FLUX ab Werk aus, dafür gibt es dort Mosquitto.
export interface BrokerStand {
  an: boolean;
  app: boolean;
  port: number;
}

let stand: BrokerStand | null = null;

// Zustand des eingebauten Brokers, einmal geladen.
export function useBroker(): BrokerStand {
  const [broker, setBroker] = useState(stand);
  useEffect(() => {
    if (!stand) {
      fetch("api/mqtt/status")
        .then((r) => r.json())
        .then((j) => {
          if (j.ok) {
            stand = { an: j.an, app: j.app, port: j.port };
            setBroker(stand);
          }
        })
        .catch(() => {
          /* es bleibt beim üblichen Broker */
        });
    }
  }, []);

  return broker ?? { an: true, app: false, port: 1883 };
}

export const EIGENER_AUS =
  "Der Broker von FLUX ist ausgeschaltet. Einschalten lässt er sich in Home Assistant in der Konfiguration der App.";

const HA_URL = `mqtt://${HA_BROKER}`;

export interface MqttFelder {
  mqttUrl?: string;
  mqttAuthType?: "none" | "userpass" | "clientcert";
  mqttUsername?: string;
  mqttPassword?: string;
  mqttClientCert?: string;
  mqttClientKey?: string;
  mqttCaCert?: string;
  mqttRejectUnauthorized?: boolean;
}

// Eingaben für Adresse, Anmeldung und Verschlüsselung.
export function MqttZugang({
  mqttFelder,
  set,
  caImmer = false,
}: {
  mqttFelder: MqttFelder;
  set: (p: MqttFelder) => void;
  caImmer?: boolean;
}) {
  const art = mqttFelder.mqttAuthType ?? "none";
  const stand = useBroker();
  const ha = mqttFelder.mqttUrl === HA_URL;
  return (
    <>
      {(stand.app || ha) && (
        <WahlFeld
          label="MQTT-Broker"
          wert={ha ? "ha" : "eigen"}
          optionen={[
            ["ha", "Mosquitto von Home Assistant"],
            ["eigen", "anderer Broker"],
          ]}
          hinweis={ha ? "FLUX meldet sich dort selbst an" : undefined}
          onChange={(v) => set(v === "ha" ? { mqttUrl: HA_URL, mqttAuthType: "none" } : { mqttUrl: "" })}
        />
      )}
      {!ha && (
        <>
          <TextFeld
            label="Broker-Adresse"
            wert={mqttFelder.mqttUrl ?? ""}
            platzhalter="mqtt://192.168.1.110:1883"
            hinweis="verschlüsselt mit mqtts://"
            onChange={(mqttUrl) => set({ mqttUrl })}
          />
          <WahlFeld
            label="Anmeldung"
            wert={art}
            optionen={[
              ["none", "keine"],
              ["userpass", "Benutzer und Passwort"],
              ["clientcert", "TLS-Zertifikat"],
            ]}
            onChange={(mqttAuthType) => set({ mqttAuthType })}
          />
          {art === "userpass" && (
            <>
              <TextFeld
                label="Benutzername"
                wert={mqttFelder.mqttUsername ?? ""}
                onChange={(mqttUsername) => set({ mqttUsername })}
              />
              <GeheimFeld
                label="Passwort"
                wert={mqttFelder.mqttPassword ?? ""}
                onChange={(mqttPassword) => set({ mqttPassword })}
              />
            </>
          )}
          {art === "clientcert" && (
            <>
              <LangFeld
                label="Client-Zertifikat (PEM)"
                wert={mqttFelder.mqttClientCert ?? ""}
                platzhalter="-----BEGIN CERTIFICATE-----"
                onChange={(mqttClientCert) => set({ mqttClientCert })}
              />
              <LangFeld
                label="Privater Schlüssel (PEM)"
                wert={mqttFelder.mqttClientKey ?? ""}
                platzhalter="-----BEGIN PRIVATE KEY-----"
                onChange={(mqttClientKey) => set({ mqttClientKey })}
              />
            </>
          )}
          {(caImmer || art !== "none") && (
            <>
              <LangFeld
                label="CA-Zertifikat (PEM)"
                zeilen={2}
                wert={mqttFelder.mqttCaCert ?? ""}
                platzhalter="nur bei selbst signiertem Broker nötig"
                onChange={(mqttCaCert) => set({ mqttCaCert })}
              />
              <div className="ui-feld breit">
                <Haken
                  aktiv={mqttFelder.mqttRejectUnauthorized !== false}
                  label="Zertifikat des Brokers prüfen"
                  onChange={(mqttRejectUnauthorized) => set({ mqttRejectUnauthorized })}
                />
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}
