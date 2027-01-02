# FLUX – Home Energy Intelligence: Funktionsübersicht

Diese Liste beschreibt den Funktionsumfang von FLUX. Sie spiegelt den Stand der
Software wider; wie ausgereift oder hardware-getestet ein einzelnes Feature in
einer konkreten Installation ist, kann davon abweichen. Insbesondere reale
Steuereingriffe (§9-Wechselrichteransteuerung, EEBUS-Steuerbox-Kopplung) sind mit
Dry-Run- und Testfunktionen versehen und sollten vor dem Scharfschalten an echter
Hardware verifiziert werden.

## Unterstützte Geräte & Hardware

- Netz-Smartmeter: Hichi/Tasmota (SML), Shelly Pro 3EM
- PV-Wechselrichter: Growatt (MOD, MIC), Hoymiles über OpenDTU, EPEver-Laderegler
- AC-Speicher: Marstek Venus (C/D/E), Anker Solix, Zendure SolarFlow
- DC-Speicher: EPEver-basierte DIY-Speicher (24 V/12 V), Soyosource-Einspeiseregler
- Batterie-Ladegeräte (AC-Lader) als steuerbare Ladequellen
- Wärmepumpe: Panasonic Aquarea über HeishaMon
- Wallbox/E-Auto: über evcc (vollständige Rolle mit eigener Seite, Live-Steuerung
  und Ladehistorie – siehe unten)
- Schaltbare Verbraucher: Shelly (diverse Serien), Tasmota
- Klimaanlagen: Mitsubishi über mitsubishi2MQTT (Zustand + Steuerung per MQTT)
- Lüftungsanlage: Vallox über valloxesp (Zustand + Steuerung per MQTT)
- 3D-Drucker: Prusa über PrusaLink (Druckauftrag, Telemetrie, Steckdosen-Schalter)
- Luftsensor: Feinstaub (PM2.5/PM10), Temperatur, Luftdruck über lokale HTTP-API
- Kameras: SecuritySpy (Live-Bilder, Aufnahmen, Bewegungs-/KI-Ereignisse)
- Zugangskontrolle: Wiegand-RFID/PIN-Reader über MQTT (Whitelist, Aktionen, Feedback)
- Sensorik: Warmwasserspeicher-Temperaturen (Shelly Uni), Wasserzähler
- Philips Hue: Bridge als eine Quelle, die alle Leuchten und Sensoren
  (Bewegungsmelder, Temperatur, Lichtstärke, Batterie) automatisch als
  Untergeräte einliest und synchron hält
- Homematic: CCU3 (XML-API-Addon) und HCU1 (lokale Homematic-IP-API) – Geräte,
  Kanäle, Alarmzonen und Sirene
- §42c-Sharing-Partner (Nachbar-Einspeisung/-bezug)

## Kommunikationswege & Protokolle

- HTTP/REST-Polling (Shelly, Growatt, OpenDTU, EPEver, Tasmota, evcc, HeishaMon,
  PrusaLink, Luftsensor)
- MQTT (Publish und Subscribe, u. a. für §42c-Zähler, externe HEMS, Klimaanlage,
  Lüftung, Zugangskontrolle)
- Nutzer mit eigenem Passwort und drei Stufen (Ansehen, Bedienen, Verwalten), dazu einzeln Kameras, Türschloss mit Alarmanlage und Fahrzeugstandort. Verlauf der Schaltvorgänge mit Namen. Schnittstelle: `POST /api/auth/nutzer`, `POST/DELETE /api/auth/nutzer/:id`, `GET /api/auth/verlauf`
- Anmeldung am MQTT-Broker mit eigenen Zugängen je Gerät, in zwei Stufen (nur RFID-Leser oder alle Geräte). Karten und PINs empfängt dann nur FLUX. Schnittstelle: `GET/POST /api/mqtt/schutz`, `POST /api/mqtt/schutz/zugang`, `POST …/zugang/:id/passwort`, `DELETE …/zugang/:id`
- Eingebauter MQTT-Broker (Aedes, Port 1883, lokal) – startet mit FLUX; Topics
  sind auf der Statusseite einsehbar
- Modbus/TCP (u. a. Marstek, Anker Solix)
- UDP (Marstek-JSON-RPC, Shelly-Discovery)
- EEBUS/SHIP/SPINE über Go-Sidecar
- Philips Hue CLIP-v2-API (lokale HTTPS-Anbindung an die Bridge)
- Homematic-IP lokale API (HCU1) und XML-API (CCU3)
- Automatische Geräteerkennung im Netzwerk (Shelly-Broadcast)

## Speicher-Unterstützung

- Gleichzeitige Verwaltung von DC- und AC-Speichern
- Multi-Speicher-Balancer mit CT002/CT003-Emulation (mehrere AC-Speicher an einem
  virtuellen Zähler)
- Parallele Entladung (gewichtsproportional) und alternierende Entladung
  (nacheinander nach Ladestand, zur Verlustminimierung)
- Selbstlernende Lade-/Entladegrenzen mit Sättigungserkennung
- Konfigurierbarer Netz-Zielwert (z. B. leichte Einspeisung statt Nulleinspeisung)
- SoC-Anzeige und -Berücksichtigung je Speicher
- Schutz gegen AC-Laden, Fadeout/Slew-Rate-Begrenzung für schwache Geräte

## Wärmepumpe

- Elektrische und thermische Leistungserfassung
- Wärmemengen-Integration, getrennt nach Betriebsmodus (Heizen/Warmwasser/Kühlen)
- COP-/Effizienz-Kennzahlen
- Erkennung von Kompressorbetrieb und Abtauphasen
- Entkoppelte, rausch-robuste Erfassung der Leistungsaufnahme
- Datensparsame Speicherung mit Änderungserkennung
- Animierte Energiefluss-Seite: Live-Schema vom Kältekreis der Außeneinheit
  (Lüfter, Kompressor mit Hz/Strom, Heißgas, Hoch-/Niederdruck, Verdampfer-,
  Außenrohr-, Flüssigkeitstemperatur) über den Wärmetauscher und den Wasserkreis
  (Vorlauf/Rücklauf, Durchfluss, Spreizung) per 3-Wege-Ventil ins Haus oder in
  den Warmwasserspeicher (mit innenliegendem Wärmetauscher, seitliche Anschlüsse);
  fließende Animation, COP, Leistungen in Watt. Die Raumtemperatur ist das Mittel
  aller Fühler, die als Raum eingetragen sind. Werte live aus HeishaMon (REST + MQTT),
  Aktualisierung alle 5 s

## Warmwasser

- Speichertemperatur oben/unten (Schichtung)
- Berechnung der gespeicherten Wärmemenge
- Berechnung für jeden Speicher aus Inhalt und Fühlerhöhen, ein Fühler genügt
- Erzeuger frei wählbar: Wärmepumpe, Heizstab, Solarthermie, Gas, Öl, Fernwärme, andere, mit Tagen, Laufzeit, Strom
  und gemessener Wärme aus einem Wärmemengenzähler
- Solarthermie ohne Wärmemengenzähler: Wärme geschätzt aus der Erwärmung des Speichers bei laufender Solarpumpe
- Warmwasser-Betriebserkennung der Wärmepumpe
- Gas-, Öl- und Pelletkessel ohne eigene Strommessung: Tage, Laufzeit, Wärme und Kosten aus dem Brennstoffzähler, sobald er Warmwasserbetrieb meldet
- Mit Brennstoffzähler auch Kosten und Preis je kWh Wärme

## Gebäude und Heizlast

- Gebäudehülle: Aufbauten mit U-Werten (Vorlagen nach Baualter oder eigene) und Außenflächen je Raum mit Fenstern und Türen
- U-Wert aus dem Schichtaufbau nach DIN EN ISO 6946, mit Materialliste und Holzanteil
- Bauplan als Foto, Scan oder PDF hinterlegen und die Räume darüber nachzeichnen
- Räume aus Home Assistant, Homematic und Hue den eigenen Räumen zuordnen, auch bei anderen Namen
- Heizkörperleistung aus Bauart, Typ und Maßen schätzen, Energieausweis Schritt für Schritt abtippen
- Grundriss je Geschoss zeichnen: Außenwände mit Himmelsrichtung, Böden, Decken und Dach ergeben sich daraus
- Heizlast je Raum und für das ganze Haus, aufgeteilt nach Wänden, Fenstern, Dach, Boden, Wärmebrücken und Lüftung
- Normaußentemperatur mit Verweis auf die Klimakarte des Bundesverbands Wärmepumpe, Raumtemperatur auf Wunsch von den Thermostaten
- Nötige Vorlauftemperatur und Mindestdurchfluss je Raum aus Fußbodenheizung und Heizkörpern, auch für das ganze Haus
- Vergleich mit gemessenen Werten: Verlustwert des Hauses, Vorlauf und Durchfluss der Wärmepumpe, Raumtemperaturen der kältesten Tage
- Wärmebilanz der kältesten Tage: Anteil von Heizung, Haushaltsstrom, Menschen und Sonne, die Sonne nach Richtung, g-Wert und Verschattung der Fenster

## Brennstoffe und Wärmebilanz

- Quellenrolle „Brennstoffzähler“ für Erdgas, Flüssiggas, Heizöl, Pellets, Scheitholz, Hackschnitzel und Fernwärme
- Vier Messwege: Zähler, Füllstand, Laufzeit des Kessels, Ablesung von Hand (nach Außentemperatur auf Tage verteilt)
- Gas- und Fernwärmeverträge je Zeitraum mit Brennwert, Zustandszahl, Grund- und Leistungspreis,
  Sofort- und Neukundenbonus
- Lieferungen mit Durchschnittspreis des Lagers, Vorrat und Reichweite
- Wärmebilanz je Tag, Monat, Jahr und Heizsaison: Wärme, Kosten, Preis je kWh Wärme und CO₂ aller Erzeuger;
  eigener Strom zählt mit der entgangenen Einspeisevergütung
- Rückblick mit Herkunft der Wärme, Energiekosten und CO₂ insgesamt
- Kachel, eigener Knoten in der Gesamtansicht, zweiter Erzeuger in der Liveansicht der Wärmepumpe
- Liveansicht der Heizung auch für Häuser ohne Wärmepumpe: alle Erzeuger, Heizung und Warmwasserspeicher
- Animiertes Schema für Gasheizungen: Flamme, Wärmetauscher, Kondensat, Speicher und Räume, dazu Brennwertnutzung. Neben einer Wärmepumpe per Umschalter
- Regelgrößen Wärmepreis Wärmepumpe, Wärmepreis Brennstoff und Preisvorteil, für den Wechsel zwischen beiden
- Sensoren für Home Assistant (Leistung, Kosten, Vorrat, Gaszähler)

## EEBUS-Fähigkeit (§14a / §9)

- §14a-Bezugsüberwachung (LPC): empfangenes Limit gegen realen SteuVE-Bezug
- Berechnung der erwarteten §14a-Mindestleistung (BNetzA-Formel mit
  Gleichzeitigkeitsfaktor) zum Abgleich mit dem empfangenen Limit
- §9-Einspeisebegrenzung (LPP): reale Ansteuerung mehrerer Wechselrichter mit
  Prioritätsreihenfolge (Growatt, OpenDTU/Hoymiles)
- Automatische Erkennung steuerbarer Wechselrichter aus den Quellen
- Probelauf und scharfer Betrieb mit Rückfrage, Testfunktionen
- Heartbeat-Überwachung mit Anzeige bei Ausfall (Failsafe-Werte werden
  gespeichert, aber noch nicht selbst angewendet)
- Push-Benachrichtigung bei Netzeingriff (ein/aus)
- Go-Sidecar für echte Steuerbox-Kopplung, Simulator-Unterstützung zum Testen
- Persistente Ansteuerungs- und Ereignisprotokolle

## Visualisierung & Analyse

- Helle und dunkle Ansicht, je Gerät wählbar oder automatisch

- Anlagen-Übersichtsdiagramm mit Live-Energieflüssen
- Stromerzeugung, Stromverbrauch, Wasserverbrauch je eigene Ansicht
- Tagesverläufe, Monats- und Jahresstatistiken
- Verbraucher nach Raum oder Verbrauch, mit Verlauf je Gerät und Raum (Tag, Monat, Jahr)
- Autarkie- und Eigenverbrauchsquote
- Konfigurierbare Diagrammfarben, anpassbare Schriftgrößen für Gesamtansicht
  und Menü (Desktop/Mobil)
- Statusseite mit drei Ansichten: Quellen (Ampel, Störungen, Schalter), Haus
  (Alarm, Schloss, Rollläden, Raumklima, Licht, Klima, Lüftung) und MQTT
- Drag-and-drop-anpassbare Kacheln
- Größe der Bedienelemente je Gerät wählbar: Klein, Mittel oder Groß
- Am Handy untere Leiste mit Übersicht, Strom, Wärme, Wasser, Mobilität,
  Sicherheit und Menü; die Einträge folgen der eigenen Menüstruktur
- Diagramme der neu gestalteten Seiten (Stromverbrauch, Stromerzeugung,
  Speicher, Verbraucher, Börsenstrompreis, Energy Sharing, Wärmepumpe,
  Warmwasser, Wasserverbrauch, Elektroauto, Wetter, Rückblick, Smart Meter Gateway) passen sich der Bildschirmbreite an, die Schrift bleibt lesbar

## Menüstruktur (frei anpassbar)

- Gliederung nach Bereichen: Strom (Stromschema, Stromverbrauch, Verbraucher, Stromerzeugung, Börsenstrompreis,
  Energy Sharing, Smart Meter Gateway, Speicher, Stromtarif, Netzsteuerung, Rückblick), Wärme (Wärmeschema, Liveansicht,
  Wärmepumpe, Wärmebilanz, Heizlast, Warmwasser, Brennstofftarif), Mobilität (Elektroauto, Spritpreise, Ladeplaner, Ladeorte), Wasser
  (Wasserverbrauch, Wassertarif) und Sicherheit (Zugangskontrolle, Kameras, Urlaubsmodus)
- Es erscheinen nur Seiten, für die es im Haus etwas gibt
- Voll dynamischer Menü-Editor (unter Visualisierung): eigene Gruppen anlegen,
  umbenennen und löschen; Seiten und ganze Gruppen frei zwischen Gruppen und
  Ebenen verschieben, auch auf die oberste Ebene; beliebige
  Verschachtelungstiefe
- Einzelne Einträge aus-/einblenden (per Direktlink weiter erreichbar)
- Seiten-Beschriftungen programmseitig (Updates greifen automatisch), Gruppennamen
  frei wählbar; Struktur serverseitig persistiert (geräteübergreifend) und in
  Import/Export enthalten

## Kosten, Tarife & Prognosen

- Dynamischer Börsenstromtarif (Spotpreise) und Fixtarif
- Vollständige Strompreiskalkulation (Beschaffung, Netzentgelt, Steuern, Umlagen,
  Grundgebühr)
- §14a-Netzentgeltreduzierung (Modul 1 und Modul 3 mit Hoch-/Niedriglast-Zeitfenstern)
- Einspeisevergütung und Tageskostenberechnung
- PV-Ertragsprognose auf der Seite Stromerzeugung (forecast.solar), Modulstränge je PV-Anlage unter Gebäude & Anlagen, Rest-PV-Ertrag des Tages
- Börsenpreis-Statistiken je Jahr, mit Kalender der negativen Stunden und Jahresvergleich

## Automatisierung & Benachrichtigung

- Regelsystem mit Auslösern; jede Regel steht als lesbarer Satz in der Liste
- Hinweis bei fehlenden Angaben und bei Aktionen, die nie ausgeführt würden
- Zeitfenster auch über Mitternacht
- Verschachtelte Bedingungslogik: Untergruppen erlauben Ausdrücke wie "(A oder B) und C" (Spotpreis, Schwellwerte, Zeitfenster, Gerätezustand)
- Schaltaktionen mit Erkennung externer Rückschaltung
- Hue-Zustände als Regel-Bedingung (Licht an/aus, Bewegung erkannt) und
  Hue-Leuchten als Schaltaktion
- Gerätezustände als Bedingung: Klimaanlage, Lüftung, Luftsensor, Homematic,
  3D-Drucker (Druckfortschritt, Restzeit, druckt), Elektroauto (Ladestand,
  Verbindung, Ladeaktivität, Lademodus)
- Geräte als Schaltaktion: Shelly/Tasmota, Hue, Homematic, Klima, Lüftung,
  Alarm-Modus, Elektroauto (Lademodus/Ladelimit setzen)
- Push-Nachrichten (ntfy) je Nutzer: Jeder wählt im eigenen Profil ganze Kanäle oder einzelne Meldungen.
  Kanäle lassen sich umbenennen, selbst anlegen und für Verwalter vorbehalten
- Weitere Empfänger ohne Nutzer, zum Beispiel ein Tablet im Flur
- Push-Nachricht bei falscher PIN, unbekannter oder gerade nicht gültiger Karte
- Protokoll der letzten 100 gesendeten Push-Nachrichten, dazu nicht zugestellte mit Grund
  (`GET /api/notify/log`)
- Anti-Spam-Entprellung

## Anomalie-Erkennung

- Eigenständiges Überwachungs-Subsystem mit kategorienbasierten Detektoren
  (kein Anlegen pro Gerät nötig)
- Detektoren: Ausfall von Geräten, schwacher PV-Strang, Netzbezug trotz vollem Speicher,
  Verbrauchs-Baseline (lernt üblichen Tagesverbrauch je Verbraucher),
  Urlaubs-Überwachung
- Urlaubsmodus mit eigener Seite und Kachel, planbar auf die Minute, Wasser ab dem ersten Liter, als Bedingung in Regeln nutzbar. Schnittstelle: `GET/POST /api/urlaub`, `POST /api/urlaub/schalten`, `POST /api/urlaub/regel-abloesen`. Erkennt Abwesenheits-Auffälligkeiten
  über ausgewählte Verbraucher, Wasserabgabe sowie Hue-Leuchten und
  -Bewegungsmelder (präzise Anwesenheitserkennung)
- Transparenz: einsehbarer gelernter Normalzustand je Gerät mit Verlaufsgrafik
- Nachvollziehbare, zum Auslösezeitpunkt eingefrorene Begründung je Anomalie
- Dreistufiges Feedback (richtig / richtig aber unwichtig / Fehlalarm) mit
  Persistenz
- Regelbasierte Verbesserungsvorschläge aus dem Feedback (Ein-Klick-Übernahme),
  transparent statt Black-Box
- Lebenszyklus mit Quittieren, Unterdrückung andauernder Anomalien und Hysterese

## Home Assistant

- Automatische Anmeldung über MQTT (Discovery) mit einem Gerät für das Haus und je einem für PV-Anlagen,
  Speicher, Verbraucher, Wärmepumpe, Wallbox, Warmwasserspeicher, Lüftung, Klima und Sensoren
- Zählerstände für das Energie-Dashboard (Netz, PV, Speicher, Verbraucher, Wasser), gegen Aussetzer abgesichert
- Strompreis, Einspeisevergütung, Börsenpreise für heute und morgen, PV-Prognose, Kosten, Autarkie, CO₂,
  Störungen, Vorgaben des Netzbetreibers, Version
- Geräte einzeln abwählbar. Nicht verfügbar bei Ausfall von FLUX oder der Quelle
- Bedienen aus Home Assistant, jede Funktion einzeln freizugeben: Speicherregelung, Wärmepumpe (HeishaMon), Wallbox (evcc), Klimaanlagen, Lüftung, schaltbare Quellen, Regeln. Türschlösser und Alarmanlage sind ausgeschlossen, gespeicherte MQTT-Nachrichten werden ignoriert
- Nie gesendet: Daten von Nachbarn (§ 42c), Kameras, Zugang, Alarmanlage
- Als App in Home Assistant OS installierbar, mit Seitenleiste, automatischer Anmeldung bei Home Assistant und Mosquitto, Sicherung und Updates über Home Assistant
- Umgekehrt: Sensoren aus Home Assistant als Quellen (Anbindung `homeassistant`, WebSocket mit Zugriffstoken), mit Vorschlägen je Gerät, Umrechnung der Einheiten und einfachen Rechnungen (`sensor.a - sensor.b`, `climate.bad#current_temperature`)
- Schalter, Licht, Lüfter und Hilfsschalter aus Home Assistant als Schaltziel einer Quelle. Schlösser, Alarmanlagen und Tore sind ausgeschlossen
- Fehlende Werte gelten als Ausfall, nie als 0. Für die Speicherregelung zählt nur ein höchstens 30 Sekunden alter Messwert
- Schnittstelle dafür: `GET/POST /api/homeassistant/eingang`, `POST /api/homeassistant/eingang/pruefen`, `GET /api/homeassistant/entitaeten`
- Schnittstelle: `GET/POST /api/homeassistant`, `POST /api/homeassistant/pruefen`, `POST /api/homeassistant/entfernen`

## Störungen

- Alles, was nicht klappt, an einer Stelle: auf der Gesamtansicht, unter *Status* und als Zahl im Menü,
  jeweils mit Folge, Rat und technischer Meldung
- Erkannt werden unter anderem fehlgeschlagene Regel-Aktionen, Quellen ohne Werte, die angehaltene
  Speicherregelung, ausgefallene Fahrplan-Schaltpunkte der Wärmepumpe, nicht angenommene Begrenzungen am
  Wechselrichter, fehlende Börsenpreise, Wetter-, PV- und CO₂-Daten, nicht zugestellte Push-Nachrichten,
  knapper Speicherplatz, eine nicht beschreibbare Datenbank und Abstürze
- Verschwindet von selbst nach der Behebung. Einmalige Vorfälle lassen sich abhaken, einzelne Störungen
  stummschalten
- Optional als Push-Nachricht, gesammelt und höchstens alle sechs Stunden je Störung
- Hinweis bei abgerissener Verbindung, damit alte Werte nicht für aktuelle gehalten werden
- Schnittstelle: `GET /api/stoerungen`, `POST /api/stoerungen/erledigt`, `POST /api/stoerungen/stumm`

## Smart-Home-Steuerung (Philips Hue)

- Bridge als eine Quelle mit automatisch gepflegter Untergeräte-Liste
- Anzeige aller Leuchten und Sensoren nach Räumen auf der Statusseite
- Direktes Schalten der Leuchten (an/aus, Helligkeit, Farbe) über die Bridge
- Nutzung in Automatisierungsregeln (Bedingung und Aktion) und in der
  Anomalie-/Abwesenheitserkennung

## Smart-Home-Steuerung (Homematic IP)

- Jeder Messwert bekommt seine Bedeutung ausdrücklich zugewiesen, Bezeichnungen sind frei wählbar. Aus Home Assistant kommen Vorschläge, die du vor dem Anlegen siehst und ändern kannst
- Homematic-Zentrale (CCU3 über XML-API oder HCU über lokale API) als eine
  Quelle mit automatisch eingelesenen Geräten und Kanälen
- Anzeige aller Geräte (Schalter, Kontakte, Bewegungsmelder, Temperatur,
  Feuchte) auf der Statusseite
- Schalten von Aktoren, Rollläden (Hoch/Runter/Stopp/Position) und
  Funktionsgruppen (z. B. etagenweise Rollladen-Bedienung)
- Alarm-/Sicherheitssystem: Modi (unscharf/Anwesenheit/Vollschutz) anzeigen und
  setzen, Sirene auslösen (mit Sicherheitsabfrage), Automatisierungen anzeigen
- Nutzung in Automatisierungsregeln (Zustände als Bedingung, Schalten/Rollladen/
  Alarm als Aktion)
- Generisches Hub-Konzept: CCU3 und HCU als austauschbare Backends

## Weitere Geräteintegrationen

- Klimaanlage (Mitsubishi): Zustand (Modus, Ziel-/Raumtemperatur, Lüfter,
  Lamellen) über MQTT lesen und steuern; auf Statusseite, in Regeln und als Kachel
- Lüftungsanlage (Vallox): An/Aus und Lüfterstufe über MQTT lesen und steuern;
  auf Statusseite, in Regeln und als Kachel
- 3D-Drucker (Prusa): Druckauftrag (Fortschritt, Restzeit), Telemetrie
  (Temperaturen, Achsen, Flow, Speed), Ein/Aus über verlinkte Steckdose; als Kachel
- Luftsensor: PM2.5, PM10, Temperatur, Luftdruck auf Statusseite und als Kachel;
  Tagesverlauf-Diagramm auf der Wetterseite; nutzbar in Regel-Bedingungen
- Wetter-Dashboard: DWD-Vorhersage (über Bright Sky) für den Standort des Hauses,
  je Tag Symbol, Regen, Sonnenstunden und Temperatur, aufklappbar mit allen Stunden

## Elektroauto (evcc)

- Eigene Quellenrolle "Elektroauto (evcc)" mit eigener Menüseite
- Live-Status: Lademodus (Aus/PV/Min+PV/Schnell) anzeigen und umschalten,
  Fahrzeug-Ladestand, Verbindungs-/Ladezustand, Ladeleistung, Phasenzahl
- Übersichts-Kachel fürs Elektroauto: Ladestand, Ladeleistung, Restladezeit bis Ziel
- Lademodi Aus/Smart/Schnell (neue evcc-API) plus "Dauerhaft laden" (off/on/once)
- Ladelimit (Ziel-SoC), Ladestrom-Grenzen (min/max Ampere) mit kW-Anzeige,
  Phasen-Umschaltung (auto/1-/3-phasig; bei Wallboxen mit Handschalter: anliegende Phasen melden), prognostizierte Restdauer
- Aktuelle Ladesitzung: geladene kWh, Dauer, Restzeit
- Ladehistorie über evccs /api/sessions (inkl. Sonnenanteil je Sitzung):
  - Umschaltbar Monat / Jahr / Gesamt
  - Gestapeltes Balkendiagramm Sonne vs. Netz (pro Tag/Monat/Jahr)
  - Monatsansicht: Detailtabelle aller Ladevorgänge (Beginn, kWh, Sonne, Kosten,
    Dauer, Ø Leistung) mit Summenzeile
  - Jahresansicht: Spinnendiagramm des Sonnenanteils je Monat
  - Diagramm-Download als JPG

## Energie-Rückblick ("Wrapped")

- Eigene Seite mit Umschalter Jahr/Monat
- Kennzahlen, besondere Tage und Monate, Aufteilung des Verbrauchs mit Anteil des
  eigenen Stroms je Bereich, Energie- und CO₂-Bilanz
- Diagramm mit Erzeugung, Verbrauch und Autarkie; Klick auf einen Monat zeigt die Tage
- Eigene Quellenrolle "ENTSO-E REST API" für den CO₂-Netzintensitäts-Token
- CO₂-Bilanz mit echtem Netzmix über ENTSO-E: laufende Aufzeichnung der
  Netz-CO₂-Intensität (g/kWh) und viertelstündliche Verrechnung mit dem Netzbezug;
  Vergangenheit aus ENTSO-E-Historie nachladbar (bis 1 Jahr); im Export/Import und
  bei der DB-Übernahme berücksichtigt

## Wärmepumpe (HeishaMon)

- Anbindung wählbar: REST-API (manuelle JSON-Pfade) oder HeishaMon
  (eingebauter Katalog aller Panasonic-Aquarea-Datenpunkte mit Einheit/Erklärung,
  keine JSON-Pfade nötig – nur noch auswählen)
- Feste Aufzeichnung der KPI-relevanten Kern-Datenpunkte (Heizleistung,
  Betriebsmodus, Vor-/Rücklauf, Warmwasser, Kompressor, Volumenstrom, Abtauung)
- Zusätzliche Datenpunkte frei zur Persistierung auswählbar (Quellenkonfig),
  erscheinen als zuschaltbare Reihe im Messwert-Verlauf

## Elektroauto-Standort (Hyundai/Kia/Genesis, Pleos / EU Data Act)

- Eigene Quellenrolle: Fahrzeugdaten über die Pleos Vehicle Data API (Standort,
  SoC, Reichweite, Kilometerstand, Lade-/Steckerstatus); Zugangsdaten (Marke,
  Client-ID/Secret, Refresh-Token, VIN) in der Quellenkonfig
- Erinnerung vor Ablauf des 180-Tage-Refresh-Tokens ("Gültig bis")
- Kartenansicht (Leaflet/OSM) auf der Elektroauto-Seite: aktueller Standort als
  hervorgehobene Stecknadel; bei aktivierter Persistierung der Positionsverlauf
  eines Tages als verbundene Chronologie (frühere Standorte dezent)
- Abruf alle 5 Minuten

## Wärmepumpen-Steuerung (HeishaMon, Cloud-Ersatz)

- Schreibsteuerung über HeishaMon (SET-Befehle), optional freischaltbar; voll
  rückwärtskompatibel zum reinen Lesebetrieb (Parallelbetrieb zur Panasonic-Cloud)
- Grundbetrieb-Panel: Ein/Aus, Modus, Warmwasser, Leisemodus, Zonen
- Einstellungsprofile sichern/wiederherstellen (inkl. Heizkurve)
- Anbindung wahlweise HeishaMon REST-JSON oder HeishaMon MQTT (Topic-Base)
- Ist-Werte aller steuerbaren Parameter neben den Bedienelementen (aktueller Modus
  hervorgehoben, Zahlenwerte mit "aktuell"-Anzeige), gelesen ohne Persistierung
- Warmwasser-Boost: einmaliger Extra-Zyklus mit Zieltemperatur, danach automatisch
  zurück in den vorherigen Modus (auch als Automatisierungs-Aktion)
- Grafischer Heizkurven-Editor (ziehbare Punkte, auch per Finger, Live-Außentemperatur)
- Wochen-Fahrplan, den FLUX selbst abfährt (zeitgesteuerte SET-Befehle, Catch-up,
  Wochenbild der Laufzeiten, heutiger Tag hervorgehoben)
- Empfehlung: nötige Laufzeit aus der Temperaturprognose; Zeitfenster für heute und
  morgen nach Außentemperatur, PV-Ertrag, Strompreis, CO₂ oder gewichtet; Übernahme
  in den Wochenfahrplan per Knopf oder abends automatisch
- Option "WW→Heizen-Übergang per HeishaMon-Rule": FLUX überlässt die
  Kompressor-Takt-Vermeidung einer nativen HeishaMon-Rule und steuert ihr nicht
  entgegen (FLUX sendet grundsätzlich keine automatischen Soll-Ist-Korrekturen)
- WP-Grundfunktionen (Ein/Aus, Modus, Leise, WW-Temp) als Automatisierungs-Aktionen
- Experten-/Serviceparameter, Not-Aus (sicherer Normalzustand), Schreibprotokoll,
  Erreichbarkeits-Warnung
- COP-Scatterplot (COP über Außentemperatur, getrennt Heizen/Warmwasser, mit
  Regression, R² und RMSE) im Kennzahlen-Block

## Gebäude & Anlagen (Einstellungen)

- Gebäudetechnik erfassen, bevor Quellen angelegt werden: Wärmepumpen (Monoblock und Split-Bauarten), Kessel, Fernwärme,
  Solarthermie, Öfen, BHKW, Heizstäbe, Durchlauferhitzer, Warmwasser-, Puffer- und Kombispeicher, Heizkreise,
  Klima, Lüftung (KWL), PV, Batterie, Wallbox, Smart Meter Gateway, Steuerbox (EEBUS oder Schaltkontakte)
- Verbindungen, Anschlüsse am Speicher und Rangfolge der Erzeuger, mit Prüfung auf Widersprüche
- Schema für Wärme und Strom, das aus den Angaben entsteht, als eigene Seiten mit Livewerten und Flussrichtung, am Handy untereinander
- Bei bestehenden Installationen ein Entwurf aus den Quellen zum Bestätigen
- Messwerte je Gerät: was gemessen, geschätzt oder offen ist, wofür FLUX den Wert braucht und woher er kommt
- Auswertungen rechnen mit der bestätigten Anlage: wer Heizung und Warmwasser versorgt, welcher Speicher geladen wird
- Mehrere Wärmepumpen und Speicher, jedes Gerät für sich und alle Wärmepumpen zusammen
- Haus und Räume mit Geschoss, Größe, Außenflächen und Heizflächen (Fußbodenheizung, Heizkörper mit Typ und Maßen)
- PV-Anlagen mit Modulsträngen für die Ertragsprognose
- Vorschläge für Quellen ohne Gerät, auch für abgeschaltete, mit allen zugehörigen Quellen
- Wasserzähler in der Abfrage und im Wärmeschema
- Räume aus der Raumliste, Homematic, Hue und Home Assistant übernehmen, mit Thermostaten, Fühlern und Stellventilen
- Temperatur, Sollwert und Ventilöffnung je Raum im Wärmeschema und in den Liveansichten von Wärmepumpe und Gasheizung
- Liveansicht passend zur Anlage: Wärmepumpe als Monoblock, Split, Hydrosplit, mit Sole, Grundwasser oder kalter Nahwärme, Gas- und Ölkessel, Kombitherme, Pellets, Scheitholz, Hackschnitzel, Fernwärme, BHKW
- Häuser ohne Zentralheizung: Infrarot, Nachtspeicher, elektrische Fußbodenheizung, Klimaanlage, Ofen
- Jeder Wärmeerzeuger kombinierbar mit Klimaanlage, Ofen, Direktheizung, Durchlauferhitzer, Speicher, Solarthermie, Heizstab, Puffer, Heizflächen und Räumen, Solarthermie auch zur Heizungsunterstützung, zum Ausprobieren im Einrichtungsassistenten
- Einzelne Werte aus Home Assistant als Ergänzung zu Geräten mit eigener Anbindung (HeishaMon, HTTP, MQTT)
- Zuordnen vom Gerät aus, auch direkt aus Home Assistant. Neue Quellen bringen Rolle und Gerätetyp mit

## Quellen und Senken (Einstellungen)

- Seite „Quellen“: nach den Geräten der Anlage gegliedert, mit Suche; je Rolle nur die nötigen Eingaben
- Änderungen gelten erst nach „Speichern“, mit Rückfrage beim Verlassen der Seite
  und bei zwischenzeitlicher Änderung an anderer Stelle
- Passwörter, Token und Schlüssel sind verdeckt und lassen sich einblenden
- Zuordnungen ohne Ziehen, auch am Handy

## Externer Zugriff / Integrationen

- HTTP-Trigger: beliebige Automatisierungsregel per GET/POST /api/trigger auslösen
  (optional per Token), z.B. für Taster (ESP32), Shortcuts, Node-RED
- MQTT-Trigger: Regeln per Nachricht an `flux/regel/start` starten oder beenden, mit Antwort an das Gerät; der Zugang
  am Broker ersetzt das Token
- Externes-HEMS-Senke: Publish ausgewählter Größen per MQTT an externen ODER
  FLUX-internen Broker; optional Home-Assistant-MQTT-Discovery (Auto-Sensoren);
  Warmwassertemperatur als Größe verfügbar
- ESP32-C3-Referenzfirmware (0.42" OLED): zeigt Warmwassertemperatur, Taster löst
  WW-Boost-Regel aus, OTA-Updates (Arduino IDE + Web-Updater)

## Spritpreise (MTS-K)

- Eigene Quellenrolle "Spritpreise (MTS-K / Tankerkönig)": aktuelle Preise
  (Super E5, E10, Diesel) mehrerer Tankstellen per Tankerkönig-API (amtliche
  MTS-K-Daten, CC BY 4.0); API-Key und mehrere Tankstellen-UUIDs in der Quellenkonfig
- Live-Kachel und eigene Seite "Spritpreise" (je Tankstelle ein Block mit Name)
- Optionale lokale Persistierung für Tages-/Wochen-/Monatsverlauf (Chart) mit
  tiefstem, mittlerem und höchstem Preis und der meist günstigsten Stunde
- In Automatisierungsregeln nutzbar (Bedingung "Spritpreis unter/über Schwelle",
  z. B. Push bei Unterschreitung eines Zielpreises)

## Ladeplaner (Mobilität)

- Geladene Stopps erscheinen mit Menge und Kosten bei den Ladevorgängen auf der Seite "Elektroauto", weitere
  lassen sich dort von Hand eintragen
- Eigene Seite "Ladeplaner" unter Mobilität: plant das günstigste
  Schnellladen des E-Autos über mehrere Tage
- Eingaben: Ladebedarfe (je Termin in kWh oder km), Anbieter/Tarife (regulärer
  und befristeter kWh-Preis), Abo-Tarife (Grundgebühr gegen günstigeren Preis,
  Mindestlaufzeit, Buchungsfenster), Aktionen (Rabatt je Vorgang, Cashback je
  kWh, gestaffelter Startbonus), Guthaben und Gutscheine (Pool/je-Vorgang,
  Auto-Verrechnung, Gültigkeit)
- Guthaben nach Erwerbsart: „vorhanden" (bereits im Besitz, auch vergünstigt
  gekauft) ist ein wiederverwendbarer Vermögenswert mit realem Preis je Einheit
  (bezahlter Preis / Gesamtwert). Der Solver setzt es nur ein, wenn Laden sonst
  teurer wäre als dieser Preis; andernfalls bleibt es für künftige Szenarien
  erhalten. Nur der tatsächlich eingesetzte Anteil zählt mit seinem Preis zu den
  Gesamtkosten (der Solver minimiert so echtes Geld). „kaufbar" (z. B. über
  Corporate Benefits): der Planer entscheidet anhand des Kaufpreises, ob sich der
  Kauf überhaupt lohnt – der Kaufpreis fließt dann als echte Ausgabe in die Kosten ein
- Guthaben mit Gültigkeits-/Ablaufdatum (gültig von/bis); verfallendes
  Restguthaben wird im Ergebnis ausgewiesen
- Bereits getätigte Ladevorgänge festhaltbar; nur der Restbedarf wird weitergeplant.
  Bestätigte externe Ladevorgänge erscheinen zusätzlich in der Ladehistorie der
  Elektroauto-Seite (eigene Farbe „Unterwegs", ohne Sonne/Netz-Aufteilung)
- Ort zu jedem Ladevorgang, als Text und als Punkt auf der Karte (Suche, Antippen, Standort des Autos, über https auch
  Standort des Handys), mit Sternen für Ladeerlebnis und Umgebung und einer Notiz
- Eigene Seite "Ladeorte": alle bewerteten Orte als Stecknadeln auf der Karte und als Liste, mit Filter nach Anbieter
  und Sternen. Sichtbar nur mit dem Recht auf den Standort
- Am Handy getrennte Ansichten „Plan“ und „Angaben“, am Desktop nebeneinander;
  fällige Ladestopps lassen sich im Plan als geladen eintragen
- Optimierung als gemischt-ganzzahliges Modell (MILP) im FLUX-Backend mit dem
  bereits vorhandenen HiGHS-Solver (nicht im Browser eingebettet)
- Ergebnis: kostenminimaler Plan (wann/wo/womit laden), Abo-Empfehlung, Ersparnis,
  Ø-Preis, Umgang mit verfallendem Restguthaben; mehrere Szenarien vergleichbar
- Einstellungen werden serverseitig in FLUX persistiert (geräteübergreifend) und
  sind in Import/Export enthalten

## Zugangskontrolle

- RFID/PIN-Reader (Wiegand) über MQTT als eigene Quellenrolle
- Whitelist gültiger Tags/PINs mit Gültigkeitszeiten (Wochentage, Tageszeit-
  Fenster, Ablaufdatum)
- Frei zuordenbare Aktionen je Tag/PIN (Regel auslösen, Aktor schalten,
  Alarm-Modus, Nachricht) – dieselben Aktionstypen wie in Regeln
- Änderungen werden erst mit „Speichern“ wirksam; PINs sind verdeckt, bis man sie
  einblendet
- Automatisches LED/Buzzer-Feedback an den Reader (ok/denied)
- Protokoll aller Ereignisse mit Ergebnis; Übernahme gelesener Werte in die
  Whitelist per Klick

## Datenpersistierung (je Gerät wählbar)

- Für Geräte-Quellen (Luftsensor, Lüftung, Drucker, Klimaanlage, Homematic, Hue)
  einzeln wählbar, welche Datenpunkte mit Zeitstempel aufgezeichnet werden
- Optionale hochaufgelöste Energiemessung je Gerät (entkoppelt, wie bei der
  Wärmepumpe)
- Generische device_data/device_power-Struktur; die Wärmepumpe nutzt denselben
  Mechanismus
- Auswahl als Obermenge aus aktuell eingehenden und bereits gespeicherten
  Datenpunkten

## Schnellstart-Kacheln (Übersichtsseite)

- Frei konfigurierbare Kacheln auf der Übersicht: Automatisierungsregeln,
  Schalter (Shelly/Tasmota, auch Gen1), Hue-Leuchten, Homematic-Geräte/-Gruppen,
  Alarm-Modus, Klimaanlage, Lüftung, 3D-Drucker, Luftsensor
- Szenen-Kacheln: mehrere Aktionen als Sammelaktion mit einem Klick
- Ordner zum Bündeln von Kacheln, per „Eintauchen" navigierbar
- Drag-and-drop-Anordnung, serverseitig gespeichert

## Energy Sharing (§42c)

- Erfassung und Bilanzierung von geteilter Energie mit Sharing-Partnern
- Dynamischer und statischer Sharing-Modus
- Wirtschaftlichkeitsanalyse gegenüber klassischer Einspeisung, Speicherverluste mit
  gemessenem Wirkungsgrad berücksichtigt
- Auswertungen bleiben erhalten, wenn ein Abnehmer deaktiviert wird
- Bereitstellung von Daten an externe HEMS (extHems) per MQTT

## Datenverwaltung & Betrieb

- Lokale SQLite-Datenbank, datensparsame Speicherung (Änderungserkennung,
  Ringpuffer)
- Automatische DB-Migration aus Vorversionen
- Vollständiger Konfigurations-Export/-Import
- Datenexport für externe Auswertung
- Automatische Start-/Update-Skripte (inkl. Sidecar-Start und SKI-Übernahme)
- Läuft lokal, ohne Cloud-Zwang

## Zugriff, Bereitstellung & Updates

- Zugriffsschutz mit Passwort je Nutzer, Anmeldung je Gerät, Übersicht und Abmeldung einzelner Geräte
- Profil je Nutzer mit Nachrichten, Kacheln, Darstellung, Passwort und Geräten, Verwalter bearbeiten auch die der anderen
- Eigene Schlüssel für Taster und Programme mit drei Rechten: Regeln auslösen, Messwerte lesen, alles
- Hinweis auf neue Versionen (abschaltbar), auf Wunsch als Nachricht aufs Handy
- Auf Wunsch nachts von selbst, nur mit gültiger Signatur
- Einspielen per Knopf mit Prüfsumme, Datensicherung und selbsttätiger Rückkehr zur alten Version
- Autostart nach Rechnerneustart und Absturz (macOS, Linux)
- Betrieb direkt mit Node.js oder als Container (Intel/AMD und ARM, z. B. Raspberry Pi)

## Dokumentation & Hilfestellungen

- README mit Installation, dazu ein ausführliches Handbuch
- Kontextbezogene Hilfeseiten in der Oberfläche
- Vollständige API-Dokumentation (alle Endpunkte)
- Schritt-für-Schritt-Anleitung für EEBUS-Simulatortests
- Open Source unter MIT-Lizenz, mit Drittanbieter-Lizenzübersicht und
  transparentem KI-/Haftungshinweis
