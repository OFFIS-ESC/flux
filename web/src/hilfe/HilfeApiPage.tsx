// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Übersicht der API-Endpunkte. Lesende sind anklickbar, ändernde nur aufgeführt,
// damit kein versehentlicher Aufruf etwas verändert.

import { createContext, useContext, useState } from "react";
import { Hinweisbox, Seite, Umschalter } from "../ui/Bausteine";
import { TextFeld } from "../ui/Formular";

type Ep = {
  path: string; // relativer Pfad, z.B. "/api/state"
  desc: string; // Erklärung
  params?: string; // optionale Query-Parameter (Anzeige)
  sample?: string; // aufrufbarer Beispielpfad (falls Parameter nötig)
};

function heute(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function monat(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function jahr(): string {
  return String(new Date().getFullYear());
}

type WriteEp = { method: "GET" | "POST" | "PUT" | "DELETE"; path: string; desc: string };
const Filter = createContext<{ art: "lesen" | "aendern"; suche: string }>({ art: "lesen", suche: "" });
const passt = (suche: string, ...t: string[]) => t.join(" ").toLowerCase().includes(suche);

function ApiGroup({ title, note, eps }: { title: string; note?: string; eps: Ep[] }) {
  const { art, suche } = useContext(Filter);
  const treffer = eps.filter((e) => passt(suche, title, e.path, e.desc));
  if (art !== "lesen" || !treffer.length) return null;
  return (
    <details className="ui-karte ui-klapp" key={String(!!suche)} open={!!suche}>
      <summary>{title}</summary>
      {note && <p className="ui-neben">{note}</p>}
      {treffer.map((e) => (
        <div key={e.path} className="ap-zeile">
          <a href={e.sample ?? e.path} target="_blank" rel="noopener noreferrer">
            <code>{e.path}</code>
          </a>
          {e.params && <code className="ui-neben">?{e.params}</code>}
          <div className="ui-neben">{e.desc}</div>
        </div>
      ))}
    </details>
  );
}

function WriteGroup({ title, eps }: { title: string; eps: WriteEp[] }) {
  const { art, suche } = useContext(Filter);
  const treffer = eps.filter((e) => passt(suche, title, e.path, e.desc));
  if (art !== "aendern" || !treffer.length) return null;
  return (
    <details className="ui-karte ui-klapp" key={String(!!suche)} open={!!suche}>
      <summary>{title}</summary>
      {treffer.map((e) => (
        <div key={e.method + e.path} className="ap-zeile">
          <code>
            <strong>{e.method}</strong> {e.path}
          </code>
          <div className="ui-neben">{e.desc}</div>
        </div>
      ))}
    </details>
  );
}

export function HilfeApiPage() {
  const tag = heute();
  const monatstext = monat();
  const jahrtext = jahr();
  const [art, setArt] = useState<"lesen" | "aendern">("lesen");
  const [text, setText] = useState("");
  return (
    <Seite
      titel="API-Endpunkte"
      info={
        <p>
          Über diese Adressen können andere Programme Werte aus FLUX lesen oder etwas auslösen. Die Antworten sind JSON.
          Ein Klick auf einen lesenden Endpunkt öffnet ihn in einem neuen Tab, Parameter kannst du dort in der
          Adresszeile ändern.
        </p>
      }
    >
      <Umschalter
        label="Art"
        optionen={[
          { v: "lesen", l: "Lesen" },
          { v: "aendern", l: "Ändern" },
        ]}
        wert={art}
        onChange={setArt}
      />
      <TextFeld label="Suche" wert={text} platzhalter="zum Beispiel pv oder speicher" onChange={setText} />
      {art === "aendern" && (
        <Hinweisbox>
          Diese Aufrufe speichern, schalten oder löschen etwas. Ohne Passwort kann das jedes Gerät im Heimnetz. Mit
          eingeschaltetem Zugriffsschutz brauchen Programme dafür einen Schlüssel mit dem Recht „Lesen und schalten“
          oder „Alles, auch Einstellungen ändern“.
        </Hinweisbox>
      )}
      <Filter.Provider value={{ art, suche: text.trim().toLowerCase() }}>
        <ApiGroup
          title="Live-Zustand & System"
          note="Der aktuelle Zustand der Anlage und allgemeine Systeminformationen."
          eps={[
            {
              path: "/api/state",
              desc: "Kompletter aktueller Zustand: Live-Werte, Tageswerte, alle Speicher und Verbraucher. Speist die Gesamtübersicht.",
            },
            { path: "/api/version", desc: "Aktuelle Programmversion." },
            {
              path: "/api/health",
              desc: "Antwortet, solange FLUX läuft. Für Überwachungsprogramme, auch ohne Anmeldung.",
            },
            {
              path: "/api/update",
              desc: "Installierte und neueste veröffentlichte Version, dazu der Stand eines laufenden Updates.",
            },
            {
              path: "/api/diag",
              desc: "Diagnose- und Debug-Informationen zum internen Systemzustand (Anker, Akkumulatoren, Zählerstände).",
            },
            {
              path: "/api/homeassistant",
              desc: "Verbindung zu Home Assistant und die Geräte, die gesendet werden. Das Passwort ist nicht enthalten.",
            },
            {
              path: "/api/homeassistant/eingang",
              desc: "Verbindung, über die FLUX Geräte aus Home Assistant liest. Das Token ist nicht enthalten.",
            },
            {
              path: "/api/homeassistant/energie",
              desc: "Was sich aus dem Energie-Dashboard von Home Assistant übernehmen lässt, mit Hinweis oder Hinderungsgrund je Eintrag.",
            },
            { path: "/api/homeassistant/historie", desc: "Stand der Übernahme vergangener Werte aus Home Assistant." },
            {
              path: "/api/systeme",
              desc: "Stand aller anderen Systeme: Home Assistant, ioBroker und openHAB, je Richtung mit erklärtem Fehler.",
            },
            {
              path: "/api/systeme/:art",
              desc: "Zugang, gelesene Werte und gesendete Geräte von iobroker oder openhab. Passwort und Token sind nicht enthalten.",
            },
            {
              path: "/api/systeme/:art/entitaeten",
              desc: "Werte aus homeassistant, iobroker oder openhab und die daraus vorgeschlagenen Quellen.",
            },
            {
              path: "/api/systeme/:art/haus",
              desc: "Licht, Rollläden, Kontakte und Raumklima dort, mit der Auswahl für FLUX.",
            },
            {
              path: "/api/zaehler",
              desc: "Strom-, Gas- und Wasserzähler mit Nummer, Messstellenbetreiber, Ein- und Ausbau, Ständen beim Tausch und den Quellen, die sie ablesen.",
            },
            {
              path: "/api/stoerungen",
              desc: "Was gerade nicht klappt: Titel, Folge, Rat, technische Meldung und Beginn. Leere Liste heißt, es ist nichts bekannt.",
            },
            { path: "/api/logs", desc: "Protokolleinträge (Meldungen, Warnungen, Fehler) des Systems." },
            {
              path: "/api/stream",
              desc: "Fortlaufender Ereignisstrom (Server-Sent Events). Liefert keine einmalige Antwort, sondern kontinuierliche Aktualisierungen, im Browser als Dauerverbindung sichtbar.",
            },
          ]}
        />

        <ApiGroup
          title="Verbrauch & Räume"
          note="Tagesverbräuche einzelner Geräte, Räume und der Gesamtanlage."
          eps={[
            {
              path: "/api/consumers/day",
              params: "date=YYYY-MM-DD",
              sample: `/api/consumers/day?date=${tag}`,
              desc: "Tagesverbräuche aller Verbraucher und Speicher (inkl. deaktivierter). Ohne date der heutige Tag.",
            },
            {
              path: "/api/consumer/<id>/day",
              params: "date=YYYY-MM-DD",
              desc: "Viertelstunden-Tagesverlauf eines einzelnen Verbrauchers (id einsetzen).",
            },
            {
              path: "/api/consumer/<id>/range",
              params: "gran=monat|jahr&date=YYYY-MM-DD",
              desc: "Aggregierter Verbrauch eines Geräts über Monat (Tagesbalken) oder Jahr (Monatsbalken), inkl. Summe; bei Speichern getrennt Bezug/Einspeisung.",
            },
            {
              path: "/api/room/day",
              params: "room=<name>&date=YYYY-MM-DD",
              desc: "Tagesverlauf aller Geräte eines Raums.",
            },
            { path: "/api/rooms", desc: "Liste aller konfigurierten Räume." },
            { path: "/api/switchable", desc: "Schaltbare Verbraucher (für Automatisierung/Steuerung)." },
            { path: "/api/hue/devices", desc: "Alle Untergeräte aller Hue-Bridges (Leuchten/Sensoren mit Zustand)." },
            { path: "/api/ccu/devices", desc: "Alle Untergeräte aller Homematic-CCU-Quellen (Kanäle mit Zustand)." },
          ]}
        />

        <ApiGroup
          title="Erzeugung & PV-Prognose"
          note="PV-Ertrag der Anlagen sowie die Ertragsprognose über forecast.solar."
          eps={[
            {
              path: "/api/pv/day",
              params: "date=YYYY-MM-DD",
              sample: `/api/pv/day?date=${tag}`,
              desc: "PV-Ertrag im Viertelstunden-Tagesverlauf, je Anlage aufgeschlüsselt.",
            },
            {
              path: "/api/pv/month",
              params: "month=YYYY-MM",
              sample: `/api/pv/month?month=${monatstext}`,
              desc: "PV-Ertrag je Tag über den Monat (Tagesbilanz im Monatsverlauf).",
            },
            { path: "/api/pvanlagen", desc: "Konfigurierte PV-Anlagen mit Strings (Leistung, Ausrichtung, Neigung)." },
            {
              path: "/api/pvanlagen/forecast/raw",
              desc: "Diagnose: rohe watts-Zeitstempel von forecast.solar + Server-Zeitinterpretation (Zeitzonen-Prüfung).",
            },
            { path: "/api/pvanlagen/forecast", desc: "Rohprognose direkt von forecast.solar (je Anlage/String)." },
            {
              path: "/api/pvanlagen/prognose",
              desc: "Aufbereitete Ertragsprognose: heute, morgen und Rest des heutigen Tages.",
            },
            { path: "/api/pvanlagen/prognose/historie", desc: "Gespeicherte, zurückliegende Prognosen." },
            {
              path: "/api/pvanlagen/prognose/verlauf",
              params: "date=YYYY-MM-DD",
              desc: "Prognostizierter Ertragsverlauf eines Tages (Slots).",
            },
            {
              path: "/api/pvanlagen/prognose/skalierung",
              desc: "Aktueller Skalierungsfaktor (Anpassung der Prognose an die reale Produktion).",
            },
            {
              path: "/api/pvanlagen/prognose/skalierung/einstellung",
              desc: "Ob die Skalierung aktiv ist (Ein-/Aus-Einstellung).",
            },
            {
              path: "/api/pvanlagen/standort",
              desc: "Standort des Hauses (Breiten-/Längengrad), für Wetter, Prognose und Heizlast.",
            },
          ]}
        />

        <ApiGroup
          title="Speicher"
          note="Status und Auswertung der AC- und DC-Speicher."
          eps={[
            {
              path: "/api/acspeicher/status",
              desc: "Status aller AC-Speicher inkl. Marstek-Batteriemodul-Status (Ladestand, Zellspannungen).",
            },
            { path: "/api/dcspeicher/status", desc: "Status der DC-Speicher." },
            { path: "/api/marstek/status", desc: "Marstek-spezifischer Detailstatus." },
            { path: "/api/acspeicher/modbus-list", desc: "Liste der per Modbus angebundenen AC-Speicher." },
            {
              path: "/api/acspeicher/modbus/control-status",
              desc: "Steuerungsstatus (Lade-/Entlademodus) der Modbus-Speicher.",
            },
            {
              path: "/api/speicherverluste",
              params: "von=YYYY-MM-DD&bis=YYYY-MM-DD&granularitaet=monat|tag",
              sample: `/api/speicherverluste?von=${jahrtext}-01-01&bis=${tag}&granularitaet=monat`,
              desc: "Wirkungsgrad und Speicherverluste je Speicher über einen Zeitraum (erst AC-, dann DC-Speicher).",
            },
          ]}
        />

        <ApiGroup
          title="Netz, Kosten & Börse"
          note="Tagesbilanzen, Stromabrechnung und Börsenstrompreise."
          eps={[
            {
              path: "/api/history/all",
              desc: "Komplette Tages-History inkl. laufendem Tag: Verbrauch, Eigenverbrauch, Netzbezug, Einspeisung, Autarkie und Kosten.",
            },
            {
              path: "/api/abrechnung",
              params: "von=YYYY-MM-DD&bis=YYYY-MM-DD",
              sample: `/api/abrechnung?von=${monatstext}-01&bis=${tag}`,
              desc: "Stromabrechnung (Bezugskosten, Vergütung, Fixkostenanteile) für einen Zeitraum.",
            },
            {
              path: "/api/tarifvergleich",
              params: "von=YYYY-MM-DD&bis=YYYY-MM-DD",
              sample: `/api/tarifvergleich?von=${monatstext}-01&bis=${tag}`,
              desc: "Vergleich Fixtarif gegen dynamischen Tarif über den Zeitraum.",
            },
            {
              path: "/api/spotpreise",
              params: "date=YYYY-MM-DD",
              sample: `/api/spotpreise?date=${tag}`,
              desc: "Day-Ahead-Spotpreise eines Tages (Viertelstunden).",
            },
            { path: "/api/spotpreise/latest", desc: "Der zuletzt bekannte Spotpreis-Tag." },
            { path: "/api/spotpreise/dates", desc: "Alle Tage, für die Spotpreise vorliegen." },
            {
              path: "/api/boerse/statistik",
              params: "jahr=YYYY",
              sample: `/api/boerse/statistik?jahr=${jahrtext}`,
              desc: "Börsenpreis-Statistik: Durchschnitt (netto/brutto), Spread, negative Preise, Verteilungen.",
            },
          ]}
        />

        <ApiGroup
          title="Wärmepumpe & Wasser"
          eps={[
            {
              path: "/api/waermepumpe/day",
              params: "date=YYYY-MM-DD",
              sample: `/api/waermepumpe/day?date=${tag}`,
              desc: "Tagesverlauf der Wärmepumpen-Messreihen. Mit geraet=ID eine bestimmte Wärmepumpe, sonst das Hauptgerät.",
            },
            {
              path: "/api/waermepumpe/kpi",
              params: "von=YYYY-MM-DD&bis=YYYY-MM-DD",
              sample: `/api/waermepumpe/kpi?von=${monatstext}-01&bis=${tag}`,
              desc: "Kennzahlen der Wärmepumpe über den Zeitraum: Kompressor-Laufzeit, Kompressorfrequenz im Betrieb (kleinster, größter und mittlerer Wert), Heiz-/WW-/Kühl-Anteile, Energiebedarf (gesamt/Standby/je Betriebsart), Wärme (gesamt/Heizen/Warmwasser) und Kälte, COP, Takte, Abtauungen, PV-Abdeckung. Mit geraet=ID nur eine Wärmepumpe, sonst alle zusammen.",
            },
            {
              path: "/api/waermepumpe/kpi/scatter",
              params: "von=YYYY-MM-DD&bis=YYYY-MM-DD",
              desc: "Scatter-Daten je Tag: COP vs. mittlere Außentemperatur, getrennt für Heizen und Warmwasser (für den COP-Scatterplot mit Regression). Mit geraet=ID nur eine Wärmepumpe, sonst alle zusammen.",
            },
            {
              path: "/api/waermepumpe/kpi/monat",
              params: "month=YYYY-MM",
              sample: `/api/waermepumpe/kpi/monat?month=${monatstext}`,
              desc: "Wärmepumpen-Kennzahlen je Tag über einen Monat (Energie/Wärme je Betriebsart, Takte, Abtauungen, Kompressor-Laufzeit, PV-Deckung), für die Monats-Diagramme der Kennzahlen-Auswertung. Mit geraet=ID nur eine Wärmepumpe, sonst alle zusammen.",
            },
            {
              path: "/api/waermepumpe/geraete",
              desc: "Alle Wärmepumpen mit ID und Name, das Hauptgerät zuerst. „steuerbar“ ist die, für die Fahrplan und Steuerung gelten.",
            },
            {
              path: "/api/warmwasser/speicher",
              desc: "Alle Speicher mit Temperaturfühlern, mit ID und Name. „warmwasser“ ist bei einem Puffer für die Heizung falsch.",
            },
            { path: "/api/waermepumpe/prefs", desc: "Einstellungen/Präferenzen der Wärmepumpen-Auswertung." },
            {
              path: "/api/warmwasser/kpi",
              params: "von=YYYY-MM-DD&bis=YYYY-MM-DD",
              sample: `/api/warmwasser/kpi?von=${monatstext}-01&bis=${tag}`,
              desc: "Warmwasser-Kennzahlen über den Zeitraum: je vorhandenem Erzeuger Tage, Anteil, Laufzeit, Strom und, falls gemessen, Wärme (erzeuger), dazu die aktuell gespeicherte thermische Energie (speicherWaerme). Mit speicher=ID ein bestimmter Speicher.",
            },
            {
              path: "/api/warmwasser/waermeformel",
              desc: "Formel für die gespeicherte Wärme, berechnet aus Inhalt und Fühlerhöhen des Speichers. Mit speicher=ID ein bestimmter Speicher.",
            },
            {
              path: "/api/warmwasser/verlauf",
              params: "von=YYYY-MM-DD&bis=YYYY-MM-DD",
              sample: `/api/warmwasser/verlauf?von=${monatstext}-01&bis=${tag}`,
              desc: "Temperaturverlauf des Warmwasserspeichers (oben/unten) samt Aktivitätsintervallen der vorhandenen Erzeuger für die farbigen Overlays. Mit speicher=ID ein bestimmter Speicher.",
            },
            {
              path: "/api/waerme/bilanz",
              params: "von=YYYY-MM-DD&bis=YYYY-MM-DD&raster=tag|monat",
              sample: `/api/waerme/bilanz?von=${monatstext}-01&bis=${tag}`,
              desc: "Wärmebilanz: je Erzeuger Einsatz, Wärme, Kosten, Preis je kWh Wärme und CO₂, dazu der Verlauf je Tag oder Monat.",
            },
            {
              path: "/api/waerme/live",
              desc: "Wärmeerzeuger, Speicher und Temperaturen gerade jetzt, auch ohne Wärmepumpe. Dazu die Räume mit Thermostat. Je Kessel steht unter bau die Bauart aus der bestätigten Anlage, unter haus die eines Hauses ohne Heizwasser. extras nennt darin Klimaanlage, Ofen, Direktheizung und Durchlauferhitzer mit ihrem Stand. gebaeude enthält Wärmeverlust, Heizbedarf, gespeicherte Wärme, Zeitkonstante und Sonne durch die Fenster.",
            },
            {
              path: "/api/waerme/energiekosten",
              params: "von=YYYY-MM-DD&bis=YYYY-MM-DD",
              sample: `/api/waerme/energiekosten?von=${monatstext}-01&bis=${tag}`,
              desc: "Kosten für Strom und Brennstoffe über den Zeitraum, dazu das verursachte CO₂.",
            },
            { path: "/api/brennstoff", desc: "Brennstoffzähler mit Preisen, Vorrat, Lieferungen und Ablesungen." },
            {
              path: "/api/brennstoff/tag",
              params: "source=<Quelle>&date=YYYY-MM-DD",
              desc: "Verbrauch eines Brennstoffzählers im Tagesverlauf.",
            },
            {
              path: "/api/wasser/tag",
              params: "date=YYYY-MM-DD",
              sample: `/api/wasser/tag?date=${tag}`,
              desc: "Wasserverbrauch im Tagesverlauf.",
            },
            {
              path: "/api/wasser/monat",
              params: "month=YYYY-MM",
              sample: `/api/wasser/monat?month=${monatstext}`,
              desc: "Wasserverbrauch je Tag über den Monat.",
            },
            { path: "/api/wasser/stand", desc: "Aktueller Zählerstand des Wasserzählers." },
          ]}
        />

        <ApiGroup
          title="Energy Sharing"
          note="Gemeinschaftliche Energienutzung nach §42c."
          eps={[
            {
              path: "/api/sharing",
              desc: "Aktuelle Energy-Sharing-Daten: Überschuss und Verteilung auf die Abnehmer.",
            },
            {
              path: "/api/sharing/analysis",
              params: "jahr=YYYY",
              sample: `/api/sharing/analysis?jahr=${jahrtext}`,
              desc: "Jahresauswertung des Energy Sharings.",
            },
            { path: "/api/abnehmer", desc: "Konfigurierte §42c-Abnehmer." },
          ]}
        />

        <ApiGroup
          title="Geräte-Integrationen"
          note="Smart-Home- und Geräte-Anbindungen: Zustände lesen (Schalten siehe Schreib-Endpunkte)."
          eps={[
            {
              path: "/api/klima/devices",
              desc: "Mitsubishi-Klimaanlagen mit Zustand (power/mode/temp/room/fan/vane).",
            },
            {
              path: "/api/bausteine",
              desc: "Geräte aus geraete/bausteine mit letztem Stand und den Werten ihrer Messpunkte.",
            },
            { path: "/api/vallox/devices", desc: "Vallox-Lüftungsanlagen mit Zustand (an/aus, Stufe, Temperaturen)." },
            {
              path: "/api/sauger",
              desc: "Saugroboter mit Zustand, dazu Räume des Hauses, Aufträge, Wochenplan und wann jeder Raum zuletzt gereinigt wurde.",
            },
            {
              path: "/api/sauger/:id/karte",
              desc: "Karte eines Roboters in Millimetern: Abschnitte, Sperrzonen, Teppiche, Station, Ort und Weg.",
            },
            {
              path: "/api/sauger/:id/lage",
              params: "geschoss=eg",
              desc: "Sucht, wie die Karte auf den Grundriss passt, und schlägt Räume vor. Gespeichert wird nichts.",
            },
            {
              path: "/api/sauger/verlauf",
              params: "von=JJJJ-MM-TT&bis=JJJJ-MM-TT",
              desc: "Einzelne Fahrten mit Fläche, Dauer, Art und Räumen.",
            },
            {
              path: "/api/prusa/devices",
              desc: "Prusa-3D-Drucker mit Druckauftrag, Telemetrie und verlinktem Schalter.",
            },
            { path: "/api/air/devices", desc: "Luftsensoren mit Messwerten (PM2.5, PM10, Temperatur, Luftdruck)." },
            {
              path: "/api/air/verlauf",
              params: "von&bis&sourceId",
              sample: "/api/air/verlauf?von=2026-09-01T00:00:00&bis=2026-09-02T00:00:00",
              desc: "Luftsensor-Tagesverlauf (persistierte Messwerte) für den Zeitbereich.",
            },
            {
              path: "/api/wetter",
              params: "tage=N",
              sample: "/api/wetter?tage=7",
              desc: "Wettervorhersage (DWD/Bright Sky) für den Standort des Hauses, stündlich + Tage.",
            },
            { path: "/api/securityspy/cameras", desc: "SecuritySpy-Kameraliste (Nummer, Name, Bewegungsstatus)." },
            {
              path: "/api/securityspy/recordings",
              params: "cam=N&tage=T",
              sample: "/api/securityspy/recordings?tage=14",
              desc: "Aufnahmenliste (optional nach Kamera/Alter gefiltert).",
            },
            {
              path: "/api/securityspy/image",
              params: "sourceId&cam=N",
              sample: "/api/securityspy/image?sourceId=cam1&cam=2",
              desc: "Aktuelles Standbild einer Kamera (Proxy).",
            },
            {
              path: "/api/securityspy/stream",
              params: "sourceId&cam=N",
              sample: "/api/securityspy/stream?sourceId=cam1&cam=2",
              desc: "Live-MJPEG-Stream einer Kamera (Proxy).",
            },
            {
              path: "/api/securityspy/recording",
              params: "sourceId&href",
              sample: "/api/securityspy/recording?sourceId=cam1&href=...",
              desc: "Eine Aufnahme abspielen/herunterladen (Proxy mit Spulen).",
            },
            {
              path: "/api/source/datapoints",
              params: "sourceId",
              sample: "/api/source/datapoints?sourceId=air1",
              desc: "Verfügbare Datenpunkte einer Quelle (für die Persistierungs-Auswahl).",
            },
            { path: "/api/mqtt/status", desc: "Status des eingebauten MQTT-Brokers (Port 1883)." },
            { path: "/api/mqtt/topics", desc: "Empfangene MQTT-Topics mit Nachrichtenzahl und Zeitpunkt." },
            {
              path: "/api/auth/status",
              desc: "Ob eine Anmeldung nötig ist und wer angemeldet ist. Auch ohne Anmeldung erreichbar.",
            },
            {
              path: "/api/auth/uebersicht",
              desc: "Angemeldete Geräte, dazu für Verwalter Nutzer und Schlüssel. Passwörter und Schlüssel selbst sind nicht enthalten.",
            },
            {
              path: "/api/auth/verlauf",
              desc: "Die letzten 100 Schaltvorgänge mit Namen. Nur für angemeldete Verwalter.",
            },
            {
              path: "/api/mqtt/schutz",
              desc: "Anmeldung am MQTT-Broker: Stufe, Zugänge ohne Passwörter und gesehene Geräte. Nur mit Anmeldung, nicht mit einem Zugangsschlüssel.",
            },
            {
              path: "/api/access/log",
              params: "limit=N",
              sample: "/api/access/log?limit=200",
              desc: "Zugangskontrolle: Protokoll empfangener Karten/PINs mit Ergebnis.",
            },
            { path: "/api/access/status", desc: "Zugangskontrolle: Online-Status der Reader und letztes Ereignis." },
            { path: "/api/access/entries", desc: "Zugangskontrolle: konfigurierte gültige Tags/PINs (Whitelist)." },
            {
              path: "/api/evcc/devices",
              desc: "Elektroauto (evcc): Live-Status je Ladepunkt (Modus, Ladestand, Verbindung, Leistung, Limit).",
            },
            {
              path: "/api/evcc/sessions",
              params: "sourceId",
              sample: "/api/evcc/sessions?sourceId=...",
              desc: "Elektroauto: alle Ladevorgänge (Beginn, kWh, Sonnenanteil, Kosten, Dauer).",
            },
            {
              path: "/api/smgw",
              desc: "Smart Meter Gateway (HAN-Schnittstelle): zuletzt gelesener Zustand aller SMGW-Quellen (Zähler, OBIS-Messwerte, Gateway-Infos, erkannte TAFs) und der TAF-Referenzkatalog.",
            },
            {
              path: "/api/rueckblick",
              params: "ebene&jahr&monat",
              sample: "/api/rueckblick?ebene=jahr&jahr=2026",
              desc: "Energie-Rückblick: aggregierte Kennzahlen und Highlights je Jahr/Monat.",
            },
            {
              path: "/api/vehicle/devices",
              desc: "Fahrzeugdaten Hyundai/Kia/Genesis (Pleos): Standort, SoC, Reichweite, km-Stand, Status.",
            },
            {
              path: "/api/vehicle/track",
              params: "sourceId&tag",
              desc: "Fahrzeug-Positionsverlauf eines Tages (bei aktivierter Persistierung).",
            },
            { path: "/api/heishamon/wwboost", desc: "Stand des einmaligen Aufheizens von Warmwasser." },
            {
              path: "/api/wp/steuerempfehlung",
              desc: "Steuerungsempfehlung: optimale WP-Laufzeitfenster (temperatur-, PV- und strompreis-optimal) für heute/morgen aus Prognosedaten, mit nötiger Laufzeit aus der Regression.",
            },
            {
              path: "/api/wp/fahrplanopt",
              params: "wKosten,wCo2,wEff,norm,tarif,maxBloecke",
              desc: "Multikriterielle Fahrplanoptimierung (MILP/HiGHS): gewichtete Kombination aus Kosten, CO2 und Effizienz; liefert je Tag den optimierten Plan + Kennzahlen.",
            },
            {
              path: "/api/wp/steuerempfehlung/params",
              desc: "Berechnungsparameter der Steuerungsempfehlung lesen (GET) bzw. setzen (POST): Regressionsgerade, Warmwasser-Sockel, Leistungsgrenze, Überlapp.",
            },
            {
              path: "/api/heishamon/schedule",
              desc: "Wochen-Fahrplan der WP: lesen (GET), speichern (POST), aktiv schalten (POST .../active). FLUX fährt ihn selbst ab.",
            },
            {
              path: "/api/heishamon/profiles",
              desc: "WP-Einstellungsprofile: Liste (GET), sichern (POST), wiederherstellen (POST .../restore), löschen (DELETE).",
            },
            { path: "/api/heishamon/control", desc: "HeishaMon-Schreibsteuerung: Befehlskatalog + ob freigeschaltet." },
            {
              path: "/api/heishamon/control/log",
              params: "limit",
              desc: "Schreibprotokoll der gesendeten SET-Befehle.",
            },
            {
              path: "/api/heishamon/catalog",
              desc: "Katalog aller HeishaMon-Datenpunkte (Name, Label, Einheit, Beschreibung) + Defaults.",
            },
            {
              path: "/api/fuel/devices",
              desc: "Spritpreise: aktuelle Preise (E5/E10/Diesel) aller Tankstellen-Quellen.",
            },
            {
              path: "/api/fuel/history",
              params: "sourceId&tage",
              desc: "Spritpreis-Verlauf einer Quelle (nur bei aktivierter Persistierung).",
            },
            { path: "/api/co2/config", desc: "CO₂: ob ENTSO-E-Token gesetzt ist und aktuelle Netzintensität (g/kWh)." },
            {
              path: "/api/co2/bilanz",
              params: "ebene&jahr&monat",
              desc: "CO₂-Bilanz (aufgezeichnete Netzintensität × Netzbezug) für den Zeitraum.",
            },
          ]}
        />

        <ApiGroup
          title="Konfiguration & Quellen"
          note="Konfigurierte Geräte, Regeln und Programmstruktur (nur lesend)."
          eps={[
            {
              path: "/api/anlage/fuehler",
              desc: "Thermostate und Fühler, die sich Räumen zuordnen lassen. „raeume“ enthält Vorschläge aus Raumliste und Zentralen mit aktuellen Werten, „extern“ die Räume anderer Systeme unter ihrem dortigen Namen.",
            },
            {
              path: "/api/anlage/bauplan/:geschoss",
              desc: "Bauplan eines Geschosses als Bild (keller, eg, og1 bis og3, dach).",
            },
            {
              path: "/api/anlage/live",
              desc: "Bestätigte Anlage mit dem aktuellen Zustand jedes Geräts, für die Schemata. „an“ ist null, wenn FLUX es nicht weiß.",
            },
            {
              path: "/api/anlage/heizlast",
              desc: "Heizlast je Raum aus der Gebäudehülle: Verlustwert, Leistung am kältesten Tag, fehlende Angaben, nötige Vorlauftemperatur und Durchfluss je Raum („flaechen“), gemessener Vorlauf der Wärmepumpe („vorlauf“), dazu die verwendete Außentemperatur und der gemessene Verlustwert aus der Heizwärme aller Erzeuger („waerme“ nennt sie). „sollAus“ sagt, woher die Raumtemperatur kommt: raum, thermostat, haus oder norm.",
            },
            {
              path: "/api/anlage/kalte-tage",
              desc: "Gemessene Raumtemperaturen an den kältesten Tagen der letzten 180 Tage, dazu die Wärmebilanz dieser Tage („bilanz“) mit dem Beitrag der Sonne.",
            },
            {
              path: "/api/anlage/ansicht",
              desc: "Aufbau des Detailbilds der Liveansicht für die eingetragene Anlage, für die Vorschau in den Ersten Schritten.",
            },
            {
              path: "/api/anlage",
              desc: "Anlagenmodell: Geräte im Haus, ihre Verbindungen und offene Angaben. Ohne gespeichertes Modell der Entwurf aus den Quellen.",
            },
            {
              path: "/api/sources",
              desc: "Alle konfigurierten Quellen (Zähler, Wechselrichter, Speicher, Verbraucher).",
            },
            {
              path: "/api/source/fuehler",
              params: "sourceId=<id>",
              desc: "Temperatur- und Feuchtefühler einer Zentrale mit dem Vorschlag, ob sie innen oder außen hängen.",
            },
            { path: "/api/source-links", desc: "Verknüpfungen zwischen Quellen (z.B. Leistungsquelle einer Anlage)." },
            {
              path: "/sink/:id/rpc/EM.GetStatus",
              desc: "Nachgebildeter Stromzähler einer Senke, wie ein Shelly Pro 3EM ihn beantwortet. Speicher fragen hier ab.",
            },
            {
              path: "/sink/:id/rpc",
              params: "method=EM.GetStatus",
              desc: "Dasselbe in der zweiten Schreibweise von Shelly.",
            },
            { path: "/api/sinks", desc: "Konfigurierte Senken (emulierte Zähler nach außen)." },
            {
              path: "/api/exthems/groessen",
              desc: "Kuratierte Liste der an externe HEMS bereitstellbaren Größen + erlaubte Formel-Variablen.",
            },
            {
              path: "/api/eebus/state",
              desc: "Aktueller Zustand der EEBUS-Anbindung (Verbindung, Limits §14a/§9, Failsafe, Heartbeat).",
            },
            {
              path: "/api/eebus/log",
              params: "limit",
              sample: "/api/eebus/log?limit=200",
              desc: "Ereignis-Protokoll der empfangenen EEBUS-Steuerbefehle.",
            },
            {
              path: "/api/eebus/sidecar/status",
              desc: "Status des EEBUS-Sidecars (eigener SKI, Verbindung zur Steuerbox).",
            },
            {
              path: "/api/lppcontrol/config",
              desc: "Konfiguration, Regelstatus und Protokoll der §9-Einspeisedrosselung (Live-Regelung mehrerer Wechselrichter). „anlage“ enthält Name und Nennleistung aus Gebäude & Anlagen, „begrenzt“ die bei der Steuerbox angekreuzten PV-Anlagen.",
            },
            {
              path: "/api/lppcontrol/erkennen",
              desc: "Steuerbare Wechselrichter automatisch aus den Quellen erkennen (Growatt/Hoymiles).",
            },
            {
              path: "/api/lpcmonitor/config",
              desc: "§14a-Überwachung: Live-Status (Summenbezug gegen Limit) und Protokoll. „status.einzel“ sind die bei der Steuerbox angekreuzten Geräte, ohne diese Angabe die eigene Liste.",
            },
            {
              path: "/api/urlaub",
              desc: "Urlaubsmodus: Zustand, Zeitraum, Einstellungen und aktuelle Meldungen. „merker“ nennt eine überflüssige Regel, die nur den Urlaub anzeigt.",
            },
            {
              path: "/api/anomalie/status",
              desc: "Anomalie-Erkennung: aktive und quittierte Auffälligkeiten, Detektor-Konfiguration und Verlauf (beendete).",
            },
            { path: "/api/settings/sections", desc: "Verfügbare Einstellungsbereiche." },
            {
              path: "/api/menu",
              desc: "Gespeicherte Menüstruktur (frei verschachtelte Gruppen, Reihenfolge, eigene Gruppennamen, Sichtbarkeit).",
            },
            {
              path: "/api/menu/expanded",
              desc: "Auf-/Zuklapp-Zustand der Menügruppen, je Nutzer und auf allen Geräten gleich.",
            },
            {
              path: "/api/ladeplaner/config",
              desc: "Ladeplaner (Mobilität): gespeicherte Szenarien (Tarife, Abos, Aktionen, Guthaben, Ladebedarfe).",
            },
            {
              path: "/api/ladeplaner/unterwegs",
              desc: "Ladevorgänge unterwegs mit Menge und Kosten: aus dem Ladeplaner und von Hand eingetragen.",
            },
            {
              path: "/api/notify/kanaele",
              desc: "Kanäle mit ihren Meldungen und den Nutzern, die sie gewählt haben. Nur für Verwalter.",
            },
            {
              path: "/api/profil/nachrichten",
              desc: "Empfang und gewählte Meldungen des angemeldeten Nutzers. Verwalter sehen mit fuer=ID auch die der anderen.",
            },
            { path: "/api/notify/channels", desc: "Empfänger ohne Nutzer, zum Beispiel ein Tablet im Flur." },
            { path: "/api/notify/routing", desc: "Welche Meldung an welchen Empfänger ohne Nutzer geht." },
            {
              path: "/api/notify/log",
              desc: "Die letzten 100 gesendeten und 100 nicht gesendeten Push-Nachrichten mit Empfänger und Grund.",
            },
            {
              path: "/api/tileorder",
              desc: "Reihenfolge der Kacheln des angemeldeten Nutzers. Verwalter lesen mit ?fuer=Kennung oder ?fuer=vorlage andere.",
            },
            { path: "/api/rules", desc: "Automatisierungsregeln." },
            { path: "/api/rule-groups", desc: "Gruppen von Automatisierungsregeln." },
            { path: "/api/rules/running", desc: "Aktuell laufende bzw. scharfe Regeln." },
            { path: "/api/rules/log", desc: "Protokoll der ausgelösten Regeln." },
            { path: "/api/push-variables", desc: "Verfügbare Platzhalter/Variablen für Benachrichtigungen." },
          ]}
        />

        <ApiGroup
          title="Lastprofile & Daten"
          note="Referenzprofile und Rohdaten-/Exportfunktionen."
          eps={[
            { path: "/api/profiles", desc: "Verfügbare Lastprofile." },
            {
              path: "/api/profiles/<name>/day",
              params: "date=YYYY-MM-DD&jv=<Jahresverbrauch>",
              desc: "Tagesverlauf eines Lastprofils, skaliert auf einen Jahresverbrauch.",
            },
            { path: "/api/profiles/<name>/download", desc: "Ein Lastprofil als CSV-Datei herunterladen." },
            { path: "/api/profiles-template", desc: "CSV-Vorlage für ein eigenes Lastprofil herunterladen." },
            {
              path: "/api/viertelstunden",
              params: "date=YYYY-MM-DD",
              sample: `/api/viertelstunden?date=${tag}`,
              desc: "Rohe Viertelstundenwerte (Bezug, Einspeisung, Eigenverbrauch) eines Tages.",
            },
            { path: "/api/data/calendar", desc: "Kalenderübersicht der Tage mit gespeicherten Daten." },
            {
              path: "/api/data/day",
              params: "date=YYYY-MM-DD",
              desc: "Alle gespeicherten Rohdaten eines einzelnen Tages.",
            },
            {
              path: "/api/data/export",
              params: "von=YYYY-MM-DD&bis=YYYY-MM-DD",
              desc: "Datenexport der Anlage über einen Zeitraum (alle Zeitreihen-Tabellen inkl. Wärmepumpen-Kennzahlen).",
            },
            {
              path: "/api/data/export/reihen",
              params: "von=YYYY-MM-DD&bis=YYYY-MM-DD",
              desc: "Woher die Messreihen der Geräte kommen: Anzahl der Datensätze je Quelle und Messwert im Zeitraum.",
            },
            {
              path: "/api/data/export/preview",
              params: "von=YYYY-MM-DD&bis=YYYY-MM-DD",
              desc: "Vorschau des Datenexports: Anzahl der Datensätze je Tabelle im Zeitraum, ohne die Daten selbst zu übertragen.",
            },
            { path: "/api/data/sql/schema", desc: "Schema der internen Datenbank (Tabellen/Spalten)." },
          ]}
        />

        <ApiGroup
          title="Perioden & Tarife"
          note="Zeitlich gültige Tarif-/Zählerperioden."
          eps={[
            { path: "/api/perioden/stromtarif", desc: "Stromtarif-Perioden (z.B. bei Anbieter-/Preiswechsel)." },
            { path: "/api/perioden/wasser", desc: "Wassertarif-Perioden." },
            { path: "/api/perioden/gas", desc: "Gasvertrag je Zeitraum." },
            { path: "/api/perioden/fernwaerme", desc: "Fernwärmevertrag je Zeitraum." },
            { path: "/api/perioden/modul1", desc: "§14a-Modul-1-Perioden." },
            { path: "/api/perioden/modul3", desc: "§14a-Modul-3-Perioden (zeitvariables Netzentgelt)." },
          ]}
        />
        <ApiGroup
          title="Wärmepumpe: Fahrplan & Optimierung"
          eps={[
            {
              path: "/api/wp/live",
              desc: "Aktueller Betrieb der Wärmepumpe: Betriebsart, Leistung, Wärme und Temperaturen. Mit geraet=ID eine bestimmte Wärmepumpe, sonst das Hauptgerät. „weitere“ enthält die übrigen.",
            },
            {
              path: "/api/waermepumpe/flow",
              desc: "Momentaufnahme aller Werte für das Bild der Liveansicht, dazu unter bau die Bauart aus der bestätigten Anlage. Mit geraet=ID eine bestimmte Wärmepumpe, sonst das Hauptgerät.",
            },
            { path: "/api/wp/autofahrplan", desc: "Einstellung für den täglich übernommenen Fahrplan." },
            { path: "/api/wp/optgewichte", desc: "Gewichte für Kosten, CO₂ und Effizienz in der Empfehlung." },
            {
              path: "/api/waermepumpe/abkuehlung",
              params: "force=1",
              desc: "Auswertung, wie schnell das Haus auskühlt. Mit force=1 wird neu berechnet.",
            },
            {
              path: "/api/waermepumpe/autarkie-strahlung",
              params: "von=YYYY-MM-DD&bis=YYYY-MM-DD",
              desc: "Stundenwerte für Autarkie und Sonneneinstrahlung.",
            },
          ]}
        />

        <ApiGroup
          title="Wetter, CO₂ & Gesamtansicht"
          eps={[
            {
              path: "/api/wetter/tag",
              params: "tag=YYYY-MM-DD",
              sample: `/api/wetter/tag?tag=${tag}`,
              desc: "Gespeicherte Wetterdaten eines Tages je Stunde.",
            },
            {
              path: "/api/co2/tag",
              params: "date=YYYY-MM-DD",
              sample: `/api/co2/tag?date=${tag}`,
              desc: "CO₂-Werte eines Tages.",
            },
            {
              path: "/api/overviewtiles",
              desc: "Kacheln der Gesamtansicht des angemeldeten Nutzers, ohne eigene die der Vorlage. Verwalter lesen mit ?fuer=Kennung oder ?fuer=vorlage andere.",
            },
            { path: "/api/tilefolders", desc: "Ordner der Gesamtansicht des angemeldeten Nutzers." },
            { path: "/api/notify", desc: "Ältere Grundeinstellungen der Benachrichtigungen." },
            { path: "/api/trigger/token", desc: "Token, mit dem Regeln von außen gestartet werden." },
          ]}
        />

        <ApiGroup
          title="Diagnose"
          note="Rohdaten für die Fehlersuche."
          eps={[
            {
              path: "/api/viertelstunden/debug",
              desc: "Zwischenwerte der laufenden Viertelstunde und warum sie noch fehlt.",
            },
            {
              path: "/api/waermepumpe/kpi/diag",
              params: "tag=YYYY-MM-DD",
              desc: "Rohdaten hinter den Wärmepumpen-Kennzahlen eines Tages. Mit geraet=ID eine bestimmte Wärmepumpe, sonst das Hauptgerät.",
            },
            { path: "/api/ccu/raw", params: "geraet=<Namensteil>", desc: "Rohdaten eines Homematic-Geräts." },
            { path: "/api/evcc/raw", desc: "Rohdaten des Ladepunkts aus evcc." },
            { path: "/api/vehicle/raw", params: "sourceId=<id>", desc: "Zuletzt abgerufene Rohdaten des Fahrzeugs." },
            { path: "/api/balancer/log", desc: "Stand der Aufzeichnung für die Speicherregelung." },
            { path: "/api/balancer/log/csv", desc: "Aufzeichnung der Speicherregelung als CSV-Datei." },
          ]}
        />

        <WriteGroup
          title="Quellen, Senken & Konfiguration"
          eps={[
            {
              method: "POST",
              path: "/api/heishamon/control",
              desc: "SET-Befehle an die HeishaMon-Wärmepumpe senden (nur bei freigeschalteter Steuerung).",
            },
            {
              method: "POST",
              path: "/api/waermepumpe/kpi/backfill",
              desc: "Fehlende WP-KPI-Tagessätze vorberechnen (Beschleunigung langer Auswertungen).",
            },
            {
              method: "POST",
              path: "/api/heishamon/safe",
              desc: "Not-Aus: WP auf sicheren Normalzustand setzen, Fahrplan deaktivieren.",
            },
            {
              method: "POST",
              path: "/api/history/rebuild",
              desc: "Tagesbilanz aus Viertelstundenwerten neu aufbauen (Body: date? YYYY-MM-DD; ohne date alle Tage). Für Korrekturen nach gestörtem Tageswechsel.",
            },
            {
              method: "POST",
              path: "/api/anlage/bauplan/:geschoss",
              desc: "Bauplan speichern: „daten“ mit einem JPEG-, PNG- oder WebP-Bild in Base64, höchstens 12 MB.",
            },
            {
              method: "POST",
              path: "/api/anlage/bauplan/:geschoss/entfernen",
              desc: "Bauplan eines Geschosses entfernen.",
            },
            { method: "POST", path: "/api/anlage", desc: "Anlagenmodell speichern (als Ganzes)." },
            {
              method: "POST",
              path: "/api/sources",
              desc: "Quellenliste speichern (anlegen/ändern/löschen über die komplette Liste).",
            },
            {
              method: "POST",
              path: "/api/sources/werte",
              desc: "Alle Zahlen einer Adresse lesen, die JSON liefert (url), um den passenden Messwert auszuwählen.",
            },
            { method: "POST", path: "/api/sources/test", desc: "Eine Quelle testweise abfragen (Verbindungsprüfung)." },
            {
              method: "POST",
              path: "/api/switch/test",
              desc: "Einen schaltbaren Verbraucher testweise ein-/ausschalten.",
            },
            {
              method: "POST",
              path: "/api/hue/switch",
              desc: "Eine Hue-Leuchte schalten (sourceId, serviceId, on, optional brightness).",
            },
            {
              method: "POST",
              path: "/api/ccu/switch",
              desc: 'Einen Homematic-CCU-Datenpunkt schalten (sourceId, iseId, wert). Für HmIP-DLD-Türschlösser: wert = "LOCKED" / "UNLOCKED" / "OPEN".',
            },
            {
              method: "POST",
              path: "/api/ccu/alarm",
              desc: "Homematic Alarm-Modus setzen (unscharf/anwesenheit/vollschutz).",
            },
            {
              method: "POST",
              path: "/api/ccu/sirene",
              desc: "Homematic Sirene auslösen/stoppen (sicherheitskritisch).",
            },
            {
              method: "POST",
              path: "/api/klima/set",
              desc: "Mitsubishi-Klimaanlage steuern (feld: power/mode/temp/fan/vane/wideVane).",
            },
            {
              method: "POST",
              path: "/api/bausteine/schalten",
              desc: "Befehl an ein Gerät aus geraete/bausteine (sourceId, befehl, wert).",
            },
            { method: "POST", path: "/api/vallox/set", desc: "Vallox-Lüftung steuern (feld: power/speed)." },
            {
              method: "POST",
              path: "/api/access/entries",
              desc: "Zugangskontrolle: gültige Tags/PINs samt Aktionen speichern.",
            },
            {
              method: "POST",
              path: "/api/evcc/mode",
              desc: "Elektroauto (evcc): Lademodus setzen (off/pv/minpv/now).",
            },
            {
              method: "POST",
              path: "/api/evcc/limitsoc",
              desc: "Elektroauto (evcc): Ladelimit (Ziel-SoC in %) setzen.",
            },
            {
              method: "POST",
              path: "/api/evcc/mincurrent",
              desc: "Elektroauto (evcc): minimalen Ladestrom (A) setzen.",
            },
            {
              method: "POST",
              path: "/api/evcc/maxcurrent",
              desc: "Elektroauto (evcc): maximalen Ladestrom (A) setzen.",
            },
            {
              method: "POST",
              path: "/api/evcc/phases",
              desc: "Elektroauto (evcc): Phasen setzen (0=auto/1/3). Kann die Wallbox nicht umschalten, meldet das nur die anliegenden Phasen (1/3).",
            },
            {
              method: "POST",
              path: "/api/evcc/alwayscharge",
              desc: "Elektroauto (evcc): Dauerhaft laden setzen (off/on/once, neue evcc-API).",
            },
            {
              method: "POST",
              path: "/api/smgw/test",
              desc: "Smart Meter Gateway: Verbindung testen / sofort über die HAN-Schnittstelle abrufen (Body: sourceId). Liefert den vollständig gelesenen Zustand zurück.",
            },
            {
              method: "POST",
              path: "/api/co2/config",
              desc: "CO₂: ENTSO-E-Security-Token für die Netzintensität speichern.",
            },
            {
              method: "POST",
              path: "/api/co2/backfill",
              desc: "CO₂: Vergangenheit aus ENTSO-E-Historie nachladen (tage=30/90/365).",
            },
            { method: "POST", path: "/api/sinks", desc: "Senken (emulierte Zähler) speichern." },
            {
              method: "POST",
              path: "/api/exthems/formel/check",
              desc: "Formel-Größe fürs externe HEMS gegen erlaubte Variablen prüfen.",
            },
            {
              method: "POST",
              path: "/api/exthems/beschreibung",
              desc: "Verständliche Schnittstellenbeschreibung für eine extHems-Senke erzeugen.",
            },
            {
              method: "POST",
              path: "/api/eebus/config",
              desc: "EEBUS-Anbindung konfigurieren (aktivieren, SKI, Failsafe-Werte).",
            },
            {
              method: "POST",
              path: "/api/eebus/simulate",
              desc: "Steuerbefehl simulieren (Test ohne echte Steuerbox).",
            },
            { method: "POST", path: "/api/eebus/log/clear", desc: "EEBUS-Ereignisprotokoll leeren." },
            {
              method: "POST",
              path: "/api/eebus/ingest",
              desc: "Empfangsschnittstelle für den EEBUS-Sidecar (meldet Limits/Heartbeat/Verbindung).",
            },
            {
              method: "POST",
              path: "/api/eebus/sidecar/config",
              desc: "Steuerbox-SKI an den EEBUS-Sidecar weiterreichen.",
            },
            {
              method: "POST",
              path: "/api/lppcontrol/config",
              desc: "§9-Umsetzung konfigurieren (Wechselrichter-Liste in Drosselreihenfolge, Dry-Run/Scharf, Limit-Typ).",
            },
            {
              method: "POST",
              path: "/api/lppcontrol/test",
              desc: "Test-Schreibvorgang für einen Wechselrichter (invId + prozent, respektiert Dry-Run).",
            },
            {
              method: "POST",
              path: "/api/lpcmonitor/config",
              desc: "§14a-Überwachung konfigurieren (SteuVE-Liste, Warnschwelle, aktiv).",
            },
            {
              method: "POST",
              path: "/api/sauger/reinigen",
              desc: "Reinigung starten: „auftrag“ mit einer Kennung oder „raeume“ und „art“ (saugen, wischen, beides, nacheinander), freiwillig saug 0 bis 3, wasser 1 bis 3, mal 1 bis 3. Mit „warten“ fährt ein beschäftigter Roboter danach.",
            },
            {
              method: "POST",
              path: "/api/sauger/befehl",
              desc: "Einen Roboter steuern (id, befehl): pause, start, stopp, basis, orten, absaugen, waschen, quittieren oder einen Verschleißzähler zurücksetzen.",
            },
            {
              method: "POST",
              path: "/api/sauger/plan",
              desc: "Aufträge, Wochenplan und die Einstellung für den Urlaub speichern (auftraege, plan, imUrlaub).",
            },
            {
              method: "POST",
              path: "/api/sauger/:id/zuordnung",
              desc: "Lage der Karte und Räume je Abschnitt speichern.",
            },
            {
              method: "POST",
              path: "/api/sauger/:id/vorschlag",
              desc: "Räume zu einer von Hand eingestellten Lage vorschlagen.",
            },
            {
              method: "POST",
              path: "/api/sauger/:id/zonen",
              desc: "Sperrzonen, Wischverbote, virtuelle Wände und Teppiche an den Roboter übertragen.",
            },
            { method: "POST", path: "/api/sauger/suchen", desc: "Roboter in einem Konto von Dreame oder Mova suchen." },
            { method: "POST", path: "/api/sauger/aktualisieren", desc: "Alle Roboter sofort abfragen." },
            {
              method: "POST",
              path: "/api/urlaub/schalten",
              desc: "Urlaubsmodus schalten (an, freiwillig start und ende als JJJJ-MM-TT, beide einschließlich, oder als JJJJ-MM-TTThh:mm).",
            },
            {
              method: "POST",
              path: "/api/urlaub/regel-abloesen",
              desc: "Löscht die Regel, die nur als Merker für den Urlaub diente, und stellt abhängige Regeln auf die Bedingung „Urlaubsmodus“ um.",
            },
            {
              method: "POST",
              path: "/api/urlaub",
              desc: "Einstellungen des Urlaubsmodus (verbraucher, hue, wasser, schwelleWatt, bestaetigungMin, regel).",
            },
            {
              method: "POST",
              path: "/api/access/entsperren",
              desc: "Sperre des Tastenfelds nach falschen Eingaben aufheben (sourceId).",
            },
            {
              method: "POST",
              path: "/api/anomalie/config",
              desc: "Anomalie-Erkennung konfigurieren (Detektoren an/aus, Empfindlichkeit, Ignorier-Liste).",
            },
            {
              method: "POST",
              path: "/api/anomalie/quittieren",
              desc: "Eine aktive Auffälligkeit quittieren (per id); sie wird bis zur Auflösung unterdrückt.",
            },
            {
              method: "POST",
              path: "/api/anomalie/feedback",
              desc: "Eine Auffälligkeit bewerten (richtig|unwichtig|fehlalarm); quittiert zugleich. Auch für beendete möglich.",
            },
            {
              method: "POST",
              path: "/api/anomalie/vorschlag",
              desc: "Einen aus dem Feedback abgeleiteten Verbesserungsvorschlag per Ein-Klick übernehmen.",
            },
            { method: "POST", path: "/api/sinks/formula/check", desc: "Senken-Formel auf Gültigkeit prüfen." },
            { method: "POST", path: "/api/sinks/register-ct", desc: "Einen CT-Zähler bei der Emulation registrieren." },
            {
              method: "POST",
              path: "/api/sinks/ctfade",
              desc: "Fadeout (kontrolliertes Herunterfahren) einer CT-Senke schalten.",
            },
            { method: "POST", path: "/api/sinks/ctnoac", desc: "Modus 'kein AC-Laden' einer CT-Senke schalten." },
            {
              method: "POST",
              path: "/api/sinks/ctnoacdischarge",
              desc: "Modus 'kein AC-Entladen' einer CT-Senke schalten.",
            },
            { method: "POST", path: "/api/speicher/reorder", desc: "Reihenfolge der Speicher ändern." },
            { method: "POST", path: "/api/rooms", desc: "Räume speichern." },
            {
              method: "POST",
              path: "/api/menu",
              desc: "Menüstruktur speichern (frei verschachtelte Gruppen, Reihenfolge, eigene Gruppennamen, Sichtbarkeit).",
            },
            { method: "POST", path: "/api/menu/expanded", desc: "Auf-/Zuklapp-Zustand der Menügruppen speichern." },
            {
              method: "POST",
              path: "/api/ladeplaner/config",
              desc: "Ladeplaner: Szenarien speichern (geräteübergreifend).",
            },
            {
              method: "POST",
              path: "/api/ladeplaner/unterwegs",
              desc: "Ladevorgang unterwegs eintragen oder mit id ändern (datum, anbieter, kwh, kosten).",
            },
            {
              method: "DELETE",
              path: "/api/ladeplaner/unterwegs/:id",
              desc: "Von Hand eingetragenen Ladevorgang löschen.",
            },
            {
              method: "POST",
              path: "/api/ladeplaner/solve",
              desc: "Ladeplaner: Optimalplan für eine Szenario-Konfiguration berechnen (MILP via HiGHS).",
            },
            {
              method: "POST",
              path: "/api/notify/kanaele",
              desc: "Kanäle umbenennen, eigene anlegen und Meldungen verschieben (eigene, namen, nurVerwalter, wohin).",
            },
            {
              method: "POST",
              path: "/api/notify/zuordnen",
              desc: "Einen Empfänger samt Auswahl einem Nutzer übergeben (kanal, nutzer, trotzdem).",
            },
            {
              method: "POST",
              path: "/api/profil/nachrichten",
              desc: "Eigenen Empfang und gewählte Meldungen speichern (empfang, kanaele, ausnahmen). Verwalter mit fuer auch für andere.",
            },
            {
              method: "POST",
              path: "/api/profil/nachrichten/test",
              desc: "Testnachricht an die eigene Empfangsadresse.",
            },
            { method: "POST", path: "/api/notify/channels", desc: "Empfänger ohne Nutzer speichern." },
            { method: "POST", path: "/api/notify/routing", desc: "Meldungen der Empfänger ohne Nutzer speichern." },
            { method: "DELETE", path: "/api/menu", desc: "Menüstruktur auf Standard zurücksetzen." },
            {
              method: "POST",
              path: "/api/tileorder",
              desc: "Reihenfolge eines Kachel-Bereichs speichern (bereich + ids).",
            },
            {
              method: "DELETE",
              path: "/api/tileorder",
              desc: "Kachel-Reihenfolge zurücksetzen (optional ?bereich=…, sonst alle).",
            },
          ]}
        />

        <WriteGroup
          title="Kosten, Tarife & Perioden"
          eps={[
            { method: "POST", path: "/api/setCosts", desc: "Kosten-/Tarifeinstellungen speichern." },
            { method: "POST", path: "/api/energySettings", desc: "Energiebezogene Einstellungen speichern." },
            { method: "POST", path: "/api/perioden/stromtarif", desc: "Stromtarif-Perioden speichern." },
            { method: "POST", path: "/api/perioden/wasser", desc: "Wassertarif-Perioden speichern." },
            { method: "POST", path: "/api/perioden/gas", desc: "Gasvertrag je Zeitraum speichern." },
            { method: "POST", path: "/api/perioden/fernwaerme", desc: "Fernwärmevertrag je Zeitraum speichern." },
            {
              method: "POST",
              path: "/api/zaehler",
              desc: "Zähler anlegen oder ändern: zaehler mit stelle, nummer, betreiber, einbau, ausbau, anfang, ende, notiz, quellen (Kennungen der Quellen, die ihn ablesen).",
            },
            {
              method: "POST",
              path: "/api/zaehler/wechsel",
              desc: "Zählerwechsel eintragen: stelle, tag, ende und anfang je Zählwerk, dazu nummer und betreiber des neuen Zählers, quellen wie oben.",
            },
            { method: "POST", path: "/api/zaehler/loeschen", desc: "Zähler aus der Liste löschen: id." },
            {
              method: "POST",
              path: "/api/zaehler/stelle",
              desc: "Weiteren Zähler anlegen: name, art (strom, wasser, gas, waerme, sonstiges).",
            },
            {
              method: "POST",
              path: "/api/zaehler/stelle/loeschen",
              desc: "Weiteren Zähler samt Einträgen löschen: id.",
            },
            { method: "POST", path: "/api/brennstoff/ablesung", desc: "Ablesung eintragen: source, tag, stand." },
            { method: "POST", path: "/api/brennstoff/ablesung/loeschen", desc: "Ablesung löschen: source, tag." },
            {
              method: "POST",
              path: "/api/brennstoff/lieferung",
              desc: "Lieferung eintragen: art, tag, menge, betrag.",
            },
            { method: "POST", path: "/api/brennstoff/lieferung/loeschen", desc: "Lieferung löschen: id." },
            { method: "POST", path: "/api/perioden/modul1", desc: "§14a-Modul-1-Perioden speichern." },
            { method: "POST", path: "/api/perioden/modul3", desc: "§14a-Modul-3-Perioden speichern." },
          ]}
        />

        <WriteGroup
          title="PV-Anlagen & Prognose"
          eps={[
            {
              method: "POST",
              path: "/api/pvanlagen",
              desc: "PV-Anlagen der Prognose speichern (als ganze Liste). Die Oberfläche ändert sie über /api/anlage.",
            },
            { method: "POST", path: "/api/pvanlagen/standort", desc: "Gemeinsamen Standort speichern." },
            {
              method: "POST",
              path: "/api/pvanlagen/prognose/skalierung/einstellung",
              desc: "Prognose-Skalierung ein-/ausschalten.",
            },
          ]}
        />

        <WriteGroup
          title="Speicher-Steuerung"
          eps={[
            { method: "POST", path: "/api/marstek/mode", desc: "Betriebsmodus eines Marstek-Speichers setzen." },
            {
              method: "POST",
              path: "/api/acspeicher/zendure/mode",
              desc: "Betriebsmodus eines Zendure-Speichers setzen.",
            },
            { method: "POST", path: "/api/acspeicher/modbus/force", desc: "Modbus-Steuerwert erzwingen (Diagnose)." },
            { method: "POST", path: "/api/acspeicher/modbus/backup", desc: "Modbus-Registerabbild sichern." },
          ]}
        />

        <WriteGroup
          title="Automatisierung & Benachrichtigung"
          eps={[
            { method: "POST", path: "/api/rules", desc: "Automatisierungsregeln speichern." },
            { method: "POST", path: "/api/rule-groups", desc: "Regelgruppen speichern." },
            { method: "POST", path: "/api/rules/<id>/trigger", desc: "Eine Regel manuell auslösen." },
            { method: "POST", path: "/api/rules/trigger-daily-test", desc: "Täglichen Auslöser testweise anstoßen." },
            {
              method: "POST",
              path: "/api/notify",
              desc: "Benachrichtigungseinstellungen speichern (inkl. thematischer Schalter).",
            },
            { method: "POST", path: "/api/notify/test", desc: "Test-Benachrichtigung senden." },
            {
              method: "POST",
              path: "/api/overviewtiles",
              desc: "Eigene Kacheln speichern (Typ und Ziel je Kachel). Verwalter geben mit fuer einen Nutzer oder die Vorlage an.",
            },
            {
              method: "POST",
              path: "/api/kacheln/zuruecksetzen",
              desc: "Eigene Kacheln verwerfen, danach gilt wieder die Vorlage.",
            },
            {
              method: "POST",
              path: "/api/kacheln/uebernehmen",
              desc: "Kacheln von einem Nutzer (von) für einen anderen oder die Vorlage (fuer) übernehmen, nur für Verwalter.",
            },
            {
              method: "POST",
              path: "/api/tilefolders",
              desc: "Kachel-Ordner der Übersicht speichern (Bündelung/Reihenfolge).",
            },
          ]}
        />

        <WriteGroup
          title="Profile & Wärmepumpe"
          eps={[
            { method: "POST", path: "/api/profiles", desc: "Lastprofil hochladen/speichern." },
            { method: "DELETE", path: "/api/profiles/<name>", desc: "Lastprofil löschen." },
            { method: "POST", path: "/api/waermepumpe/prefs", desc: "Wärmepumpen-Einstellungen speichern." },
          ]}
        />

        <WriteGroup
          title="Daten, Import/Export & Wartung"
          eps={[
            { method: "POST", path: "/api/data/import", desc: "Daten importieren." },
            {
              method: "POST",
              path: "/api/data/import/inspect",
              desc: "Import-Datei vorab prüfen (ohne zu schreiben).",
            },
            { method: "POST", path: "/api/data/delete", desc: "Datenbereich löschen." },
            {
              method: "POST",
              path: "/api/data/sql",
              desc: "SQL-Abfrage ausführen (Datenverwaltung). Verändernde Anweisungen brauchen zusätzlich bestaetigt: true.",
            },
            { method: "POST", path: "/api/deleteMonth", desc: "Einen Monat an Daten löschen." },
            { method: "POST", path: "/api/settings/export", desc: "Einstellungen exportieren." },
            { method: "POST", path: "/api/settings/import", desc: "Einstellungen importieren." },
            { method: "POST", path: "/api/settings/import/inspect", desc: "Einstellungs-Import vorab prüfen." },
            { method: "POST", path: "/api/spotpreise/reload", desc: "Spotpreise neu laden." },
            { method: "POST", path: "/api/sharing/config", desc: "Energy-Sharing-Konfiguration speichern." },
            { method: "POST", path: "/api/abnehmer", desc: "§42c-Abnehmer speichern." },
            { method: "POST", path: "/api/newDay", desc: "Tageswechsel manuell auslösen (Wartung)." },
            { method: "POST", path: "/api/resetTagesstatistiken", desc: "Tagesstatistiken zurücksetzen." },
            { method: "POST", path: "/api/resetDrosselungen", desc: "Drosselungs-Tracking zurücksetzen." },
            { method: "POST", path: "/api/logs/level", desc: "Log-Level setzen." },
            { method: "DELETE", path: "/api/logs", desc: "Protokoll löschen." },
            {
              method: "POST",
              path: "/api/auth/anmelden",
              desc: "Anmelden (passwort, ab dem zweiten Nutzer auch name). Mit bleiben: false endet die Anmeldung mit dem Browser, spätestens nach 12 Stunden ohne Nutzung.",
            },
            { method: "POST", path: "/api/auth/abmelden", desc: "Dieses Gerät abmelden." },
            { method: "POST", path: "/api/auth/passwort", desc: "Eigenes Passwort festlegen oder ändern." },
            {
              method: "POST",
              path: "/api/auth/aus",
              desc: "Zugriffsschutz ausschalten. Nur für angemeldete Verwalter.",
            },
            { method: "DELETE", path: "/api/auth/sitzung/:id", desc: "Ein angemeldetes Gerät abmelden." },
            {
              method: "POST",
              path: "/api/auth/schluessel",
              desc: "Schlüssel für einen Taster oder ein Programm anlegen. Die Antwort enthält ihn einmalig. Nur für angemeldete Verwalter.",
            },
            { method: "DELETE", path: "/api/auth/schluessel/:id", desc: "Schlüssel löschen." },
            { method: "POST", path: "/api/update/suchen", desc: "Sofort nach einer neuen Version sehen." },
            { method: "POST", path: "/api/update/installieren", desc: "Neueste Version laden, prüfen und einspielen." },
            { method: "POST", path: "/api/update/paket", desc: "Eine ZIP-Datei von Hand einspielen." },
            {
              method: "POST",
              path: "/api/update/einstellung",
              desc: "Suche nach Updates und nächtliches Einspielen einstellen.",
            },
            {
              method: "POST",
              path: "/api/update/gesehen",
              desc: "Hinweis auf eine neue Version oder das Ergebnis eines Updates ausblenden.",
            },
            {
              method: "POST",
              path: "/api/auth/nutzer",
              desc: "Nutzer anlegen (name, stufe: ansehen, bedienen, verwalten, extras: kameras, zugang, standort, passwort). Mit wechsel: true muss er beim ersten Anmelden ein eigenes Passwort festlegen. Nur für angemeldete Verwalter.",
            },
            { method: "POST", path: "/api/auth/nutzer/:id", desc: "Nutzer ändern, nur die angegebenen Felder." },
            { method: "DELETE", path: "/api/auth/nutzer/:id", desc: "Nutzer löschen und abmelden." },
            { method: "POST", path: "/api/mqtt/schutz", desc: "Stufe einstellen (stufe: aus, zugang, alle)." },
            {
              method: "POST",
              path: "/api/mqtt/schutz/zugang",
              desc: "Zugang für ein Gerät anlegen (name, leser). Die Antwort enthält einmalig das Passwort.",
            },
            {
              method: "POST",
              path: "/api/mqtt/schutz/zugang/:id/passwort",
              desc: "Neues Passwort für einen Zugang erzeugen.",
            },
            { method: "DELETE", path: "/api/mqtt/schutz/zugang/:id", desc: "Zugang löschen und das Gerät trennen." },
            {
              method: "POST",
              path: "/api/homeassistant",
              desc: "Verbindung einstellen (an, adresse, benutzer, passwort, praefix, ohne, bedienung). bedienung enthält die Kennungen der freigegebenen Funktionen.",
            },
            {
              method: "POST",
              path: "/api/homeassistant/pruefen",
              desc: "Zugang zum MQTT-Broker testen, ohne zu speichern.",
            },
            {
              method: "POST",
              path: "/api/homeassistant/entfernen",
              desc: "Alle Geräte von FLUX aus Home Assistant entfernen und die Verbindung beenden.",
            },
            {
              method: "POST",
              path: "/api/homeassistant/eingang",
              desc: "Verbindung für Geräte aus Home Assistant einstellen (an, adresse, token).",
            },
            {
              method: "POST",
              path: "/api/homeassistant/energie/uebernehmen",
              desc: "Einträge aus dem Energie-Dashboard als Quellen anlegen (schluessel als Liste, vergangenheit).",
            },
            {
              method: "POST",
              path: "/api/systeme/:art",
              desc: "iobroker oder openhab einstellen (adresse, benutzer, passwort, token, lesen, senden, ohne, bedienung).",
            },
            {
              method: "POST",
              path: "/api/systeme/:art/pruefen",
              desc: "Zugang testen, ohne ihn zu speichern. Mit richtung: senden auch, ob FLUX dort etwas anlegen darf.",
            },
            {
              method: "POST",
              path: "/api/systeme/:art/entfernen",
              desc: "Alles löschen, was FLUX in iobroker oder openhab angelegt hat, und nicht mehr senden.",
            },
            {
              method: "POST",
              path: "/api/systeme/:art/haus",
              desc: "Auswahl speichern (geraete als Liste von Kennungen). Nur diese liest und schaltet FLUX.",
            },
            {
              method: "POST",
              path: "/api/homeassistant/historie",
              desc: "Vergangene Werte aus Home Assistant übernehmen. Füllt nur die Zeit vor der eigenen Aufzeichnung.",
            },
            {
              method: "POST",
              path: "/api/homeassistant/historie/entfernen",
              desc: "Aus Home Assistant übernommene vergangene Werte wieder entfernen.",
            },
            {
              method: "POST",
              path: "/api/homeassistant/eingang/pruefen",
              desc: "Adresse und Token testen, ohne zu speichern.",
            },
            { method: "POST", path: "/api/stoerungen/erledigt", desc: "Einmaligen Vorfall abhaken (id)." },
            {
              method: "POST",
              path: "/api/stoerungen/stumm",
              desc: "Störung stummschalten oder wieder melden (id, an).",
            },
            {
              method: "POST",
              path: "/api/logs/oberflaeche",
              desc: "Programmfehler der Oberfläche protokollieren (seite, text). Nutzt die Oberfläche selbst.",
            },
          ]}
        />

        <WriteGroup
          title="Regeln von außen, Fahrplan & Aufzeichnung"
          eps={[
            {
              method: "GET",
              path: "/api/trigger?name=<Regelname>",
              desc: "Regel starten. Funktioniert auch als POST und über MQTT mit einer Nachricht an flux/regel/start. Ein optionales Token legst du auf der Seite Automatisierung fest.",
            },
            { method: "POST", path: "/api/trigger", desc: "Regel starten." },
            { method: "POST", path: "/api/trigger/token", desc: "Token für den Start von außen setzen." },
            { method: "POST", path: "/api/heishamon/schedule", desc: "Wochenfahrplan der Wärmepumpe speichern." },
            { method: "POST", path: "/api/heishamon/schedule/active", desc: "Wochenfahrplan ein- oder ausschalten." },
            { method: "POST", path: "/api/heishamon/wwboost", desc: "Warmwasser einmalig aufheizen." },
            { method: "POST", path: "/api/heishamon/wwboost/stop", desc: "Einmaliges Aufheizen beenden." },
            {
              method: "POST",
              path: "/api/heishamon/profiles",
              desc: "Einstellungen der Wärmepumpe als Profil sichern.",
            },
            { method: "POST", path: "/api/heishamon/profiles/<id>/restore", desc: "Profil an die Wärmepumpe senden." },
            { method: "DELETE", path: "/api/heishamon/profiles/<id>", desc: "Profil löschen." },
            { method: "POST", path: "/api/wp/autofahrplan", desc: "Täglich übernommenen Fahrplan einstellen." },
            { method: "POST", path: "/api/wp/optgewichte", desc: "Gewichte der Empfehlung speichern." },
            { method: "POST", path: "/api/wp/steuerempfehlung/params", desc: "Annahmen der Empfehlung speichern." },
            {
              method: "POST",
              path: "/api/wp/fahrplanopt",
              desc: "Fahrplan mit eigenen Vorgaben berechnen, ohne ihn zu speichern.",
            },
            { method: "POST", path: "/api/balancer/log/start", desc: "Aufzeichnung der Speicherregelung starten." },
            { method: "POST", path: "/api/balancer/log/stop", desc: "Aufzeichnung beenden." },
            { method: "POST", path: "/api/balancer/log/clear", desc: "Aufzeichnung leeren." },
          ]}
        />
      </Filter.Provider>
    </Seite>
  );
}
