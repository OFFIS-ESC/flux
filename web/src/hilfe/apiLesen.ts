// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Beschreibung aller lesenden Adressen unter /api, für die Seite „API-Endpunkte“ und docs/API.md.
// Neue Adressen kommen hier dazu, das prüft server/test/hilfe.test.ts.

export type LesendeAdresse = {
  path: string; // relativer Pfad, z.B. "/api/state"
  desc: string; // Erklärung
  params?: string; // optionale Query-Parameter (Anzeige)
  sample?: string; // Beispiel zum Anklicken. {tag}, {monat} und {jahr} stehen für heute
};

export const LESENDE_ADRESSEN: Array<{ titel: string; hinweis?: string; adressen: LesendeAdresse[] }> = [
  {
    titel: "Live-Zustand & System",
    hinweis: "Der aktuelle Zustand der Anlage und allgemeine Systeminformationen.",
    adressen: [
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
    ],
  },
  {
    titel: "Verbrauch & Räume",
    hinweis: "Tagesverbräuche einzelner Geräte, Räume und der Gesamtanlage.",
    adressen: [
      {
        path: "/api/consumers/day",
        params: "date=YYYY-MM-DD",
        sample: "/api/consumers/day?date={tag}",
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
    ],
  },
  {
    titel: "Erzeugung & PV-Prognose",
    hinweis: "PV-Ertrag der Anlagen sowie die Ertragsprognose über forecast.solar.",
    adressen: [
      {
        path: "/api/pv/day",
        params: "date=YYYY-MM-DD",
        sample: "/api/pv/day?date={tag}",
        desc: "PV-Ertrag im Viertelstunden-Tagesverlauf, je Anlage aufgeschlüsselt.",
      },
      {
        path: "/api/pv/month",
        params: "month=YYYY-MM",
        sample: "/api/pv/month?month={monat}",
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
    ],
  },
  {
    titel: "Speicher",
    hinweis: "Status und Auswertung der AC- und DC-Speicher.",
    adressen: [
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
        sample: "/api/speicherverluste?von={jahr}-01-01&bis={tag}&granularitaet=monat",
        desc: "Wirkungsgrad und Speicherverluste je Speicher über einen Zeitraum (erst AC-, dann DC-Speicher).",
      },
    ],
  },
  {
    titel: "Netz, Kosten & Börse",
    hinweis: "Tagesbilanzen, Stromabrechnung und Börsenstrompreise.",
    adressen: [
      {
        path: "/api/history/all",
        desc: "Komplette Tages-History inkl. laufendem Tag: Verbrauch, Eigenverbrauch, Netzbezug, Einspeisung, Autarkie und Kosten.",
      },
      {
        path: "/api/abrechnung",
        params: "von=YYYY-MM-DD&bis=YYYY-MM-DD",
        sample: "/api/abrechnung?von={monat}-01&bis={tag}",
        desc: "Stromabrechnung (Bezugskosten, Vergütung, Fixkostenanteile) für einen Zeitraum.",
      },
      {
        path: "/api/tarifvergleich",
        params: "von=YYYY-MM-DD&bis=YYYY-MM-DD",
        sample: "/api/tarifvergleich?von={monat}-01&bis={tag}",
        desc: "Vergleich Fixtarif gegen dynamischen Tarif über den Zeitraum.",
      },
      {
        path: "/api/spotpreise",
        params: "date=YYYY-MM-DD",
        sample: "/api/spotpreise?date={tag}",
        desc: "Day-Ahead-Spotpreise eines Tages (Viertelstunden).",
      },
      { path: "/api/spotpreise/latest", desc: "Der zuletzt bekannte Spotpreis-Tag." },
      { path: "/api/spotpreise/dates", desc: "Alle Tage, für die Spotpreise vorliegen." },
      {
        path: "/api/boerse/statistik",
        params: "jahr=YYYY",
        sample: "/api/boerse/statistik?jahr={jahr}",
        desc: "Börsenpreis-Statistik: Durchschnitt (netto/brutto), Spread, negative Preise, Verteilungen.",
      },
    ],
  },
  {
    titel: "Wärmepumpe & Wasser",
    adressen: [
      {
        path: "/api/waermepumpe/day",
        params: "date=YYYY-MM-DD",
        sample: "/api/waermepumpe/day?date={tag}",
        desc: "Tagesverlauf der Wärmepumpen-Messreihen. Mit geraet=ID eine bestimmte Wärmepumpe, sonst das Hauptgerät.",
      },
      {
        path: "/api/waermepumpe/kpi",
        params: "von=YYYY-MM-DD&bis=YYYY-MM-DD",
        sample: "/api/waermepumpe/kpi?von={monat}-01&bis={tag}",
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
        sample: "/api/waermepumpe/kpi/monat?month={monat}",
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
        sample: "/api/warmwasser/kpi?von={monat}-01&bis={tag}",
        desc: "Warmwasser-Kennzahlen über den Zeitraum: je vorhandenem Erzeuger Tage, Anteil, Laufzeit, Strom und, falls gemessen, Wärme (erzeuger), dazu die aktuell gespeicherte thermische Energie (speicherWaerme). Mit speicher=ID ein bestimmter Speicher.",
      },
      {
        path: "/api/warmwasser/waermeformel",
        desc: "Formel für die gespeicherte Wärme, berechnet aus Inhalt und Fühlerhöhen des Speichers. Mit speicher=ID ein bestimmter Speicher.",
      },
      {
        path: "/api/warmwasser/verlauf",
        params: "von=YYYY-MM-DD&bis=YYYY-MM-DD",
        sample: "/api/warmwasser/verlauf?von={monat}-01&bis={tag}",
        desc: "Temperaturverlauf des Warmwasserspeichers (oben/unten) samt Aktivitätsintervallen der vorhandenen Erzeuger für die farbigen Overlays. Mit speicher=ID ein bestimmter Speicher.",
      },
      {
        path: "/api/waerme/bilanz",
        params: "von=YYYY-MM-DD&bis=YYYY-MM-DD&raster=tag|monat",
        sample: "/api/waerme/bilanz?von={monat}-01&bis={tag}",
        desc: "Wärmebilanz: je Erzeuger Einsatz, Wärme, Kosten, Preis je kWh Wärme und CO₂, dazu der Verlauf je Tag oder Monat.",
      },
      {
        path: "/api/waerme/live",
        desc: "Wärmeerzeuger, Speicher und Temperaturen gerade jetzt, auch ohne Wärmepumpe. Dazu die Räume mit Thermostat. Je Kessel steht unter bau die Bauart aus der bestätigten Anlage, unter haus die eines Hauses ohne Heizwasser. extras nennt darin Klimaanlage, Ofen, Direktheizung und Durchlauferhitzer mit ihrem Stand. gebaeude enthält Wärmeverlust, Heizbedarf, gespeicherte Wärme, Zeitkonstante und Sonne durch die Fenster.",
      },
      {
        path: "/api/waerme/energiekosten",
        params: "von=YYYY-MM-DD&bis=YYYY-MM-DD",
        sample: "/api/waerme/energiekosten?von={monat}-01&bis={tag}",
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
        sample: "/api/wasser/tag?date={tag}",
        desc: "Wasserverbrauch im Tagesverlauf.",
      },
      {
        path: "/api/wasser/monat",
        params: "month=YYYY-MM",
        sample: "/api/wasser/monat?month={monat}",
        desc: "Wasserverbrauch je Tag über den Monat.",
      },
      { path: "/api/wasser/stand", desc: "Aktueller Zählerstand des Wasserzählers." },
    ],
  },
  {
    titel: "Energy Sharing",
    hinweis: "Gemeinschaftliche Energienutzung nach §42c.",
    adressen: [
      {
        path: "/api/sharing",
        desc: "Aktuelle Energy-Sharing-Daten: Überschuss und Verteilung auf die Abnehmer.",
      },
      {
        path: "/api/sharing/analysis",
        params: "jahr=YYYY",
        sample: "/api/sharing/analysis?jahr={jahr}",
        desc: "Jahresauswertung des Energy Sharings.",
      },
      { path: "/api/abnehmer", desc: "Konfigurierte §42c-Abnehmer." },
    ],
  },
  {
    titel: "Geräte-Integrationen",
    hinweis: "Smart-Home- und Geräte-Anbindungen: Zustände lesen (Schalten siehe Schreib-Endpunkte).",
    adressen: [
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
    ],
  },
  {
    titel: "Konfiguration & Quellen",
    hinweis: "Konfigurierte Geräte, Regeln und Programmstruktur (nur lesend).",
    adressen: [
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
        desc: "Ladevorgänge unterwegs mit Menge und Kosten, aus dem Ladeplaner und von Hand eingetragen.",
      },
      {
        path: "/api/ladeplaner/orte",
        desc: "Bewertete Ladeorte mit Sternen und Besuchen. Braucht das Recht auf den Standort.",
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
    ],
  },
  {
    titel: "Lastprofile & Daten",
    hinweis: "Referenzprofile und Rohdaten-/Exportfunktionen.",
    adressen: [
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
        sample: "/api/viertelstunden?date={tag}",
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
    ],
  },
  {
    titel: "Perioden & Tarife",
    hinweis: "Zeitlich gültige Tarif-/Zählerperioden.",
    adressen: [
      { path: "/api/perioden/stromtarif", desc: "Stromtarif-Perioden (z.B. bei Anbieter-/Preiswechsel)." },
      { path: "/api/perioden/wasser", desc: "Wassertarif-Perioden." },
      { path: "/api/perioden/gas", desc: "Gasvertrag je Zeitraum." },
      { path: "/api/perioden/fernwaerme", desc: "Fernwärmevertrag je Zeitraum." },
      { path: "/api/perioden/modul1", desc: "§14a-Modul-1-Perioden." },
      { path: "/api/perioden/modul3", desc: "§14a-Modul-3-Perioden (zeitvariables Netzentgelt)." },
    ],
  },
  {
    titel: "Wärmepumpe: Fahrplan & Optimierung",
    adressen: [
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
    ],
  },
  {
    titel: "Wetter, CO₂ & Gesamtansicht",
    adressen: [
      {
        path: "/api/wetter/tag",
        params: "tag=YYYY-MM-DD",
        sample: "/api/wetter/tag?tag={tag}",
        desc: "Gespeicherte Wetterdaten eines Tages je Stunde.",
      },
      {
        path: "/api/co2/tag",
        params: "date=YYYY-MM-DD",
        sample: "/api/co2/tag?date={tag}",
        desc: "CO₂-Werte eines Tages.",
      },
      {
        path: "/api/overviewtiles",
        desc: "Kacheln der Gesamtansicht des angemeldeten Nutzers, ohne eigene die der Vorlage. Verwalter lesen mit ?fuer=Kennung oder ?fuer=vorlage andere.",
      },
      { path: "/api/tilefolders", desc: "Ordner der Gesamtansicht des angemeldeten Nutzers." },
      { path: "/api/notify", desc: "Ältere Grundeinstellungen der Benachrichtigungen." },
      { path: "/api/trigger/token", desc: "Token, mit dem Regeln von außen gestartet werden." },
    ],
  },
  {
    titel: "Diagnose",
    hinweis: "Rohdaten für die Fehlersuche.",
    adressen: [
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
    ],
  },
];
