// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import { GeheimFeld, Haken, LangFeld, TextFeld, WahlFeld } from "./ui/Formular";

// Adresse und Anmeldung an einem externen MQTT-Broker (Quellen und externes HEMS).
// Wird innerhalb eines <Formular> verwendet.
export interface MqttFelder { mqttUrl?: string; mqttAuthType?: "none" | "userpass" | "clientcert"; mqttUsername?: string; mqttPassword?: string; mqttClientCert?: string; mqttClientKey?: string; mqttCaCert?: string; mqttRejectUnauthorized?: boolean }
export function MqttZugang({ s, set, caImmer = false }: { s: MqttFelder; set: (p: MqttFelder) => void; caImmer?: boolean }) {
  const art = s.mqttAuthType ?? "none";
  return (
    <>
      <TextFeld label="Broker-Adresse" wert={s.mqttUrl ?? ""} platzhalter="mqtt://192.168.1.110:1883" hinweis="verschlüsselt mit mqtts://" onChange={(mqttUrl) => set({ mqttUrl })} />
      <WahlFeld label="Anmeldung" wert={art} optionen={[["none", "keine"], ["userpass", "Benutzer und Passwort"], ["clientcert", "TLS-Zertifikat"]]} onChange={(mqttAuthType) => set({ mqttAuthType })} />
      {art === "userpass" && <><TextFeld label="Benutzername" wert={s.mqttUsername ?? ""} onChange={(mqttUsername) => set({ mqttUsername })} /><GeheimFeld label="Passwort" wert={s.mqttPassword ?? ""} onChange={(mqttPassword) => set({ mqttPassword })} /></>}
      {art === "clientcert" && <><LangFeld label="Client-Zertifikat (PEM)" wert={s.mqttClientCert ?? ""} platzhalter="-----BEGIN CERTIFICATE-----" onChange={(mqttClientCert) => set({ mqttClientCert })} /><LangFeld label="Privater Schlüssel (PEM)" wert={s.mqttClientKey ?? ""} platzhalter="-----BEGIN PRIVATE KEY-----" onChange={(mqttClientKey) => set({ mqttClientKey })} /></>}
      {(caImmer || art !== "none") && <><LangFeld label="CA-Zertifikat (PEM)" zeilen={2} wert={s.mqttCaCert ?? ""} platzhalter="nur bei selbst signiertem Broker nötig" onChange={(mqttCaCert) => set({ mqttCaCert })} />
        <div className="ui-feld breit"><Haken an={s.mqttRejectUnauthorized !== false} label="Zertifikat des Brokers prüfen" onChange={(mqttRejectUnauthorized) => set({ mqttRejectUnauthorized })} /></div></>}
    </>
  );
}
