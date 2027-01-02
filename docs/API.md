# Schnittstellen (API)

<!-- Automatisch erzeugt mit „npm run doku“ im Ordner server. Änderungen gehören in den Quellcode. -->

Alle Antworten sind JSON, außer wo es anders dabeisteht. Mit eingeschaltetem Zugriffsschutz braucht jede Anfrage eine Anmeldung oder einen Schlüssel, siehe Handbuch. Für Regeln, die von außen ausgelöst werden, gibt es eine Anleitung unter Einstellungen, Automatisierung.

Neue Adressen gehören in `web/src/hilfe/apiLesen.ts` oder `web/src/hilfe/apiAendern.ts`, von dort kommen diese Tabellen.

## Live-Zustand & System

| Adresse | Zweck |
|---|---|
| `GET /api/state` | Kompletter aktueller Zustand: Live-Werte, Tageswerte, alle Speicher und Verbraucher. Speist die Gesamtübersicht. |
| `GET /api/version` | Aktuelle Programmversion. |
| `GET /api/health` | Antwortet, solange FLUX läuft. Für Überwachungsprogramme, auch ohne Anmeldung. |
| `GET /api/update` | Installierte und neueste veröffentlichte Version, dazu der Stand eines laufenden Updates. |
| `GET /api/diag` | Diagnose- und Debug-Informationen zum internen Systemzustand (Anker, Akkumulatoren, Zählerstände). |
| `GET /api/homeassistant` | Verbindung zu Home Assistant und die Geräte, die gesendet werden. Das Passwort ist nicht enthalten. |
| `GET /api/homeassistant/eingang` | Verbindung, über die FLUX Geräte aus Home Assistant liest. Das Token ist nicht enthalten. |
| `GET /api/homeassistant/energie` | Was sich aus dem Energie-Dashboard von Home Assistant übernehmen lässt, mit Hinweis oder Hinderungsgrund je Eintrag. |
| `GET /api/homeassistant/historie` | Stand der Übernahme vergangener Werte aus Home Assistant. |
| `GET /api/systeme` | Stand aller anderen Systeme: Home Assistant, ioBroker und openHAB, je Richtung mit erklärtem Fehler. |
| `GET /api/systeme/:art` | Zugang, gelesene Werte und gesendete Geräte von iobroker oder openhab. Passwort und Token sind nicht enthalten. |
| `GET /api/systeme/:art/entitaeten` | Werte aus homeassistant, iobroker oder openhab und die daraus vorgeschlagenen Quellen. |
| `GET /api/systeme/:art/haus` | Licht, Rollläden, Kontakte und Raumklima dort, mit der Auswahl für FLUX. |
| `GET /api/zaehler` | Strom-, Gas- und Wasserzähler mit Nummer, Messstellenbetreiber, Ein- und Ausbau, Ständen beim Tausch und den Quellen, die sie ablesen. |
| `GET /api/stoerungen` | Was gerade nicht klappt: Titel, Folge, Rat, technische Meldung und Beginn. Leere Liste heißt, es ist nichts bekannt. |
| `GET /api/logs` | Protokolleinträge (Meldungen, Warnungen, Fehler) des Systems. |
| `GET /api/stream` | Fortlaufender Ereignisstrom (Server-Sent Events). Liefert keine einmalige Antwort, sondern kontinuierliche Aktualisierungen, im Browser als Dauerverbindung sichtbar. |

## Verbrauch & Räume

| Adresse | Zweck |
|---|---|
| `GET /api/consumers/day` | Tagesverbräuche aller Verbraucher und Speicher (inkl. deaktivierter). Ohne date der heutige Tag. Parameter: `date=YYYY-MM-DD` |
| `GET /api/consumer/<id>/day` | Viertelstunden-Tagesverlauf eines einzelnen Verbrauchers (id einsetzen). Parameter: `date=YYYY-MM-DD` |
| `GET /api/consumer/<id>/range` | Aggregierter Verbrauch eines Geräts über Monat (Tagesbalken) oder Jahr (Monatsbalken), inkl. Summe; bei Speichern getrennt Bezug/Einspeisung. Parameter: `gran=monat\|jahr&date=YYYY-MM-DD` |
| `GET /api/room/day` | Tagesverlauf aller Geräte eines Raums. Parameter: `room=&lt;name>&date=YYYY-MM-DD` |
| `GET /api/rooms` | Liste aller konfigurierten Räume. |
| `GET /api/switchable` | Schaltbare Verbraucher (für Automatisierung/Steuerung). |
| `GET /api/hue/devices` | Alle Untergeräte aller Hue-Bridges (Leuchten/Sensoren mit Zustand). |
| `GET /api/ccu/devices` | Alle Untergeräte aller Homematic-CCU-Quellen (Kanäle mit Zustand). |

## Erzeugung & PV-Prognose

| Adresse | Zweck |
|---|---|
| `GET /api/pv/day` | PV-Ertrag im Viertelstunden-Tagesverlauf, je Anlage aufgeschlüsselt. Parameter: `date=YYYY-MM-DD` |
| `GET /api/pv/month` | PV-Ertrag je Tag über den Monat (Tagesbilanz im Monatsverlauf). Parameter: `month=YYYY-MM` |
| `GET /api/pvanlagen` | Konfigurierte PV-Anlagen mit Strings (Leistung, Ausrichtung, Neigung). |
| `GET /api/pvanlagen/forecast/raw` | Diagnose: rohe watts-Zeitstempel von forecast.solar + Server-Zeitinterpretation (Zeitzonen-Prüfung). |
| `GET /api/pvanlagen/forecast` | Rohprognose direkt von forecast.solar (je Anlage/String). |
| `GET /api/pvanlagen/prognose` | Aufbereitete Ertragsprognose: heute, morgen und Rest des heutigen Tages. |
| `GET /api/pvanlagen/prognose/historie` | Gespeicherte, zurückliegende Prognosen. |
| `GET /api/pvanlagen/prognose/verlauf` | Prognostizierter Ertragsverlauf eines Tages (Slots). Parameter: `date=YYYY-MM-DD` |
| `GET /api/pvanlagen/prognose/skalierung` | Aktueller Skalierungsfaktor (Anpassung der Prognose an die reale Produktion). |
| `GET /api/pvanlagen/prognose/skalierung/einstellung` | Ob die Skalierung aktiv ist (Ein-/Aus-Einstellung). |
| `GET /api/pvanlagen/standort` | Standort des Hauses (Breiten-/Längengrad), für Wetter, Prognose und Heizlast. |

## Speicher

| Adresse | Zweck |
|---|---|
| `GET /api/acspeicher/status` | Status aller AC-Speicher inkl. Marstek-Batteriemodul-Status (Ladestand, Zellspannungen). |
| `GET /api/dcspeicher/status` | Status der DC-Speicher. |
| `GET /api/marstek/status` | Marstek-spezifischer Detailstatus. |
| `GET /api/acspeicher/modbus-list` | Liste der per Modbus angebundenen AC-Speicher. |
| `GET /api/acspeicher/modbus/control-status` | Steuerungsstatus (Lade-/Entlademodus) der Modbus-Speicher. |
| `GET /api/speicherverluste` | Wirkungsgrad und Speicherverluste je Speicher über einen Zeitraum (erst AC-, dann DC-Speicher). Parameter: `von=YYYY-MM-DD&bis=YYYY-MM-DD&granularitaet=monat\|tag` |

## Netz, Kosten & Börse

| Adresse | Zweck |
|---|---|
| `GET /api/history/all` | Komplette Tages-History inkl. laufendem Tag: Verbrauch, Eigenverbrauch, Netzbezug, Einspeisung, Autarkie und Kosten. |
| `GET /api/abrechnung` | Stromabrechnung (Bezugskosten, Vergütung, Fixkostenanteile) für einen Zeitraum. Parameter: `von=YYYY-MM-DD&bis=YYYY-MM-DD` |
| `GET /api/tarifvergleich` | Vergleich Fixtarif gegen dynamischen Tarif über den Zeitraum. Parameter: `von=YYYY-MM-DD&bis=YYYY-MM-DD` |
| `GET /api/spotpreise` | Day-Ahead-Spotpreise eines Tages (Viertelstunden). Parameter: `date=YYYY-MM-DD` |
| `GET /api/spotpreise/latest` | Der zuletzt bekannte Spotpreis-Tag. |
| `GET /api/spotpreise/dates` | Alle Tage, für die Spotpreise vorliegen. |
| `GET /api/boerse/statistik` | Börsenpreis-Statistik: Durchschnitt (netto/brutto), Spread, negative Preise, Verteilungen. Parameter: `jahr=YYYY` |

## Wärmepumpe & Wasser

| Adresse | Zweck |
|---|---|
| `GET /api/waermepumpe/day` | Tagesverlauf der Wärmepumpen-Messreihen. Mit geraet=ID eine bestimmte Wärmepumpe, sonst das Hauptgerät. Parameter: `date=YYYY-MM-DD` |
| `GET /api/waermepumpe/kpi` | Kennzahlen der Wärmepumpe über den Zeitraum: Kompressor-Laufzeit, Kompressorfrequenz im Betrieb (kleinster, größter und mittlerer Wert), Heiz-/WW-/Kühl-Anteile, Energiebedarf (gesamt/Standby/je Betriebsart), Wärme (gesamt/Heizen/Warmwasser) und Kälte, COP, Takte, Abtauungen, PV-Abdeckung. Mit geraet=ID nur eine Wärmepumpe, sonst alle zusammen. Parameter: `von=YYYY-MM-DD&bis=YYYY-MM-DD` |
| `GET /api/waermepumpe/kpi/scatter` | Scatter-Daten je Tag: COP vs. mittlere Außentemperatur, getrennt für Heizen und Warmwasser (für den COP-Scatterplot mit Regression). Mit geraet=ID nur eine Wärmepumpe, sonst alle zusammen. Parameter: `von=YYYY-MM-DD&bis=YYYY-MM-DD` |
| `GET /api/waermepumpe/kpi/monat` | Wärmepumpen-Kennzahlen je Tag über einen Monat (Energie/Wärme je Betriebsart, Takte, Abtauungen, Kompressor-Laufzeit, PV-Deckung), für die Monats-Diagramme der Kennzahlen-Auswertung. Mit geraet=ID nur eine Wärmepumpe, sonst alle zusammen. Parameter: `month=YYYY-MM` |
| `GET /api/waermepumpe/geraete` | Alle Wärmepumpen mit ID und Name, das Hauptgerät zuerst. „steuerbar“ ist die, für die Fahrplan und Steuerung gelten. |
| `GET /api/warmwasser/speicher` | Alle Speicher mit Temperaturfühlern, mit ID und Name. „warmwasser“ ist bei einem Puffer für die Heizung falsch. |
| `GET /api/waermepumpe/prefs` | Einstellungen/Präferenzen der Wärmepumpen-Auswertung. |
| `GET /api/warmwasser/kpi` | Warmwasser-Kennzahlen über den Zeitraum: je vorhandenem Erzeuger Tage, Anteil, Laufzeit, Strom und, falls gemessen, Wärme (erzeuger), dazu die aktuell gespeicherte thermische Energie (speicherWaerme). Mit speicher=ID ein bestimmter Speicher. Parameter: `von=YYYY-MM-DD&bis=YYYY-MM-DD` |
| `GET /api/warmwasser/waermeformel` | Formel für die gespeicherte Wärme, berechnet aus Inhalt und Fühlerhöhen des Speichers. Mit speicher=ID ein bestimmter Speicher. |
| `GET /api/warmwasser/verlauf` | Temperaturverlauf des Warmwasserspeichers (oben/unten) samt Aktivitätsintervallen der vorhandenen Erzeuger für die farbigen Overlays. Mit speicher=ID ein bestimmter Speicher. Parameter: `von=YYYY-MM-DD&bis=YYYY-MM-DD` |
| `GET /api/waerme/bilanz` | Wärmebilanz: je Erzeuger Einsatz, Wärme, Kosten, Preis je kWh Wärme und CO₂, dazu der Verlauf je Tag oder Monat. Parameter: `von=YYYY-MM-DD&bis=YYYY-MM-DD&raster=tag\|monat` |
| `GET /api/waerme/live` | Wärmeerzeuger, Speicher und Temperaturen gerade jetzt, auch ohne Wärmepumpe. Dazu die Räume mit Thermostat. Je Kessel steht unter bau die Bauart aus der bestätigten Anlage, unter haus die eines Hauses ohne Heizwasser. extras nennt darin Klimaanlage, Ofen, Direktheizung und Durchlauferhitzer mit ihrem Stand. gebaeude enthält Wärmeverlust, Heizbedarf, gespeicherte Wärme, Zeitkonstante und Sonne durch die Fenster. |
| `GET /api/waerme/energiekosten` | Kosten für Strom und Brennstoffe über den Zeitraum, dazu das verursachte CO₂. Parameter: `von=YYYY-MM-DD&bis=YYYY-MM-DD` |
| `GET /api/brennstoff` | Brennstoffzähler mit Preisen, Vorrat, Lieferungen und Ablesungen. |
| `GET /api/brennstoff/tag` | Verbrauch eines Brennstoffzählers im Tagesverlauf. Parameter: `source=&lt;Quelle>&date=YYYY-MM-DD` |
| `GET /api/wasser/tag` | Wasserverbrauch im Tagesverlauf. Parameter: `date=YYYY-MM-DD` |
| `GET /api/wasser/monat` | Wasserverbrauch je Tag über den Monat. Parameter: `month=YYYY-MM` |
| `GET /api/wasser/stand` | Aktueller Zählerstand des Wasserzählers. |

## Energy Sharing

| Adresse | Zweck |
|---|---|
| `GET /api/sharing` | Aktuelle Energy-Sharing-Daten: Überschuss und Verteilung auf die Abnehmer. |
| `GET /api/sharing/analysis` | Jahresauswertung des Energy Sharings. Parameter: `jahr=YYYY` |
| `GET /api/abnehmer` | Konfigurierte §42c-Abnehmer. |

## Geräte-Integrationen

| Adresse | Zweck |
|---|---|
| `GET /api/klima/devices` | Mitsubishi-Klimaanlagen mit Zustand (power/mode/temp/room/fan/vane). |
| `GET /api/bausteine` | Geräte aus geraete/bausteine mit letztem Stand und den Werten ihrer Messpunkte. |
| `GET /api/vallox/devices` | Vallox-Lüftungsanlagen mit Zustand (an/aus, Stufe, Temperaturen). |
| `GET /api/sauger` | Saugroboter mit Zustand, dazu Räume des Hauses, Aufträge, Wochenplan und wann jeder Raum zuletzt gereinigt wurde. |
| `GET /api/sauger/:id/karte` | Karte eines Roboters in Millimetern: Abschnitte, Sperrzonen, Teppiche, Station, Ort und Weg. |
| `GET /api/sauger/:id/lage` | Sucht, wie die Karte auf den Grundriss passt, und schlägt Räume vor. Gespeichert wird nichts. Parameter: `geschoss=eg` |
| `GET /api/sauger/verlauf` | Einzelne Fahrten mit Fläche, Dauer, Art und Räumen. Parameter: `von=JJJJ-MM-TT&bis=JJJJ-MM-TT` |
| `GET /api/prusa/devices` | Prusa-3D-Drucker mit Druckauftrag, Telemetrie und verlinktem Schalter. |
| `GET /api/air/devices` | Luftsensoren mit Messwerten (PM2.5, PM10, Temperatur, Luftdruck). |
| `GET /api/air/verlauf` | Luftsensor-Tagesverlauf (persistierte Messwerte) für den Zeitbereich. Parameter: `von&bis&sourceId` |
| `GET /api/wetter` | Wettervorhersage (DWD/Bright Sky) für den Standort des Hauses, stündlich + Tage. Parameter: `tage=N` |
| `GET /api/securityspy/cameras` | SecuritySpy-Kameraliste (Nummer, Name, Bewegungsstatus). |
| `GET /api/securityspy/recordings` | Aufnahmenliste (optional nach Kamera/Alter gefiltert). Parameter: `cam=N&tage=T` |
| `GET /api/securityspy/image` | Aktuelles Standbild einer Kamera (Proxy). Parameter: `sourceId&cam=N` |
| `GET /api/securityspy/stream` | Live-MJPEG-Stream einer Kamera (Proxy). Parameter: `sourceId&cam=N` |
| `GET /api/securityspy/recording` | Eine Aufnahme abspielen/herunterladen (Proxy mit Spulen). Parameter: `sourceId&href` |
| `GET /api/source/datapoints` | Verfügbare Datenpunkte einer Quelle (für die Persistierungs-Auswahl). Parameter: `sourceId` |
| `GET /api/mqtt/status` | Status des eingebauten MQTT-Brokers (Port 1883). |
| `GET /api/mqtt/topics` | Empfangene MQTT-Topics mit Nachrichtenzahl und Zeitpunkt. |
| `GET /api/auth/status` | Ob eine Anmeldung nötig ist und wer angemeldet ist. Auch ohne Anmeldung erreichbar. |
| `GET /api/auth/uebersicht` | Angemeldete Geräte, dazu für Verwalter Nutzer und Schlüssel. Passwörter und Schlüssel selbst sind nicht enthalten. |
| `GET /api/auth/verlauf` | Die letzten 100 Schaltvorgänge mit Namen. Nur für angemeldete Verwalter. |
| `GET /api/mqtt/schutz` | Anmeldung am MQTT-Broker: Stufe, Zugänge ohne Passwörter und gesehene Geräte. Nur mit Anmeldung, nicht mit einem Zugangsschlüssel. |
| `GET /api/access/log` | Zugangskontrolle: Protokoll empfangener Karten/PINs mit Ergebnis. Parameter: `limit=N` |
| `GET /api/access/status` | Zugangskontrolle: Online-Status der Reader und letztes Ereignis. |
| `GET /api/access/entries` | Zugangskontrolle: konfigurierte gültige Tags/PINs (Whitelist). |
| `GET /api/evcc/devices` | Elektroauto (evcc): Live-Status je Ladepunkt (Modus, Ladestand, Verbindung, Leistung, Limit). |
| `GET /api/evcc/sessions` | Elektroauto: alle Ladevorgänge (Beginn, kWh, Sonnenanteil, Kosten, Dauer). Parameter: `sourceId` |
| `GET /api/smgw` | Smart Meter Gateway (HAN-Schnittstelle): zuletzt gelesener Zustand aller SMGW-Quellen (Zähler, OBIS-Messwerte, Gateway-Infos, erkannte TAFs) und der TAF-Referenzkatalog. |
| `GET /api/rueckblick` | Energie-Rückblick: aggregierte Kennzahlen und Highlights je Jahr/Monat. Parameter: `ebene&jahr&monat` |
| `GET /api/vehicle/devices` | Fahrzeugdaten Hyundai/Kia/Genesis (Pleos): Standort, SoC, Reichweite, km-Stand, Status. |
| `GET /api/vehicle/track` | Fahrzeug-Positionsverlauf eines Tages (bei aktivierter Persistierung). Parameter: `sourceId&tag` |
| `GET /api/heishamon/wwboost` | Stand des einmaligen Aufheizens von Warmwasser. |
| `GET /api/wp/steuerempfehlung` | Steuerungsempfehlung: optimale WP-Laufzeitfenster (temperatur-, PV- und strompreis-optimal) für heute/morgen aus Prognosedaten, mit nötiger Laufzeit aus der Regression. |
| `GET /api/wp/fahrplanopt` | Multikriterielle Fahrplanoptimierung (MILP/HiGHS): gewichtete Kombination aus Kosten, CO2 und Effizienz; liefert je Tag den optimierten Plan + Kennzahlen. Parameter: `wKosten,wCo2,wEff,norm,tarif,maxBloecke` |
| `GET /api/wp/steuerempfehlung/params` | Berechnungsparameter der Steuerungsempfehlung lesen (GET) bzw. setzen (POST): Regressionsgerade, Warmwasser-Sockel, Leistungsgrenze, Überlapp. |
| `GET /api/heishamon/schedule` | Wochen-Fahrplan der WP: lesen (GET), speichern (POST), aktiv schalten (POST .../active). FLUX fährt ihn selbst ab. |
| `GET /api/heishamon/profiles` | WP-Einstellungsprofile: Liste (GET), sichern (POST), wiederherstellen (POST .../restore), löschen (DELETE). |
| `GET /api/heishamon/control` | HeishaMon-Schreibsteuerung: Befehlskatalog + ob freigeschaltet. |
| `GET /api/heishamon/control/log` | Schreibprotokoll der gesendeten SET-Befehle. Parameter: `limit` |
| `GET /api/heishamon/catalog` | Katalog aller HeishaMon-Datenpunkte (Name, Label, Einheit, Beschreibung) + Defaults. |
| `GET /api/fuel/devices` | Spritpreise: aktuelle Preise (E5/E10/Diesel) aller Tankstellen-Quellen. |
| `GET /api/fuel/history` | Spritpreis-Verlauf einer Quelle (nur bei aktivierter Persistierung). Parameter: `sourceId&tage` |
| `GET /api/co2/config` | CO₂: ob ENTSO-E-Token gesetzt ist und aktuelle Netzintensität (g/kWh). |
| `GET /api/co2/bilanz` | CO₂-Bilanz (aufgezeichnete Netzintensität × Netzbezug) für den Zeitraum. Parameter: `ebene&jahr&monat` |

## Konfiguration & Quellen

| Adresse | Zweck |
|---|---|
| `GET /api/anlage/fuehler` | Thermostate und Fühler, die sich Räumen zuordnen lassen. „raeume“ enthält Vorschläge aus Raumliste und Zentralen mit aktuellen Werten, „extern“ die Räume anderer Systeme unter ihrem dortigen Namen. |
| `GET /api/anlage/bauplan/:geschoss` | Bauplan eines Geschosses als Bild (keller, eg, og1 bis og3, dach). |
| `GET /api/anlage/live` | Bestätigte Anlage mit dem aktuellen Zustand jedes Geräts, für die Schemata. „an“ ist null, wenn FLUX es nicht weiß. |
| `GET /api/anlage/heizlast` | Heizlast je Raum aus der Gebäudehülle: Verlustwert, Leistung am kältesten Tag, fehlende Angaben, nötige Vorlauftemperatur und Durchfluss je Raum („flaechen“), gemessener Vorlauf der Wärmepumpe („vorlauf“), dazu die verwendete Außentemperatur und der gemessene Verlustwert aus der Heizwärme aller Erzeuger („waerme“ nennt sie). „sollAus“ sagt, woher die Raumtemperatur kommt: raum, thermostat, haus oder norm. |
| `GET /api/anlage/kalte-tage` | Gemessene Raumtemperaturen an den kältesten Tagen der letzten 180 Tage, dazu die Wärmebilanz dieser Tage („bilanz“) mit dem Beitrag der Sonne. |
| `GET /api/anlage/ansicht` | Aufbau des Detailbilds der Liveansicht für die eingetragene Anlage, für die Vorschau in den Ersten Schritten. |
| `GET /api/anlage` | Anlagenmodell: Geräte im Haus, ihre Verbindungen und offene Angaben. Ohne gespeichertes Modell der Entwurf aus den Quellen. |
| `GET /api/sources` | Alle konfigurierten Quellen (Zähler, Wechselrichter, Speicher, Verbraucher). |
| `GET /api/source/fuehler` | Temperatur- und Feuchtefühler einer Zentrale mit dem Vorschlag, ob sie innen oder außen hängen. Parameter: `sourceId=&lt;id>` |
| `GET /api/source-links` | Verknüpfungen zwischen Quellen (z.B. Leistungsquelle einer Anlage). |
| `GET /sink/:id/rpc/EM.GetStatus` | Nachgebildeter Stromzähler einer Senke, wie ein Shelly Pro 3EM ihn beantwortet. Speicher fragen hier ab. |
| `GET /sink/:id/rpc` | Dasselbe in der zweiten Schreibweise von Shelly. Parameter: `method=EM.GetStatus` |
| `GET /api/sinks` | Konfigurierte Senken (emulierte Zähler nach außen). |
| `GET /api/exthems/groessen` | Kuratierte Liste der an externe HEMS bereitstellbaren Größen + erlaubte Formel-Variablen. |
| `GET /api/eebus/state` | Aktueller Zustand der EEBUS-Anbindung (Verbindung, Limits §14a/§9, Failsafe, Heartbeat). |
| `GET /api/eebus/log` | Ereignis-Protokoll der empfangenen EEBUS-Steuerbefehle. Parameter: `limit` |
| `GET /api/eebus/sidecar/status` | Status des EEBUS-Sidecars (eigener SKI, Verbindung zur Steuerbox). |
| `GET /api/lppcontrol/config` | Konfiguration, Regelstatus und Protokoll der §9-Einspeisedrosselung (Live-Regelung mehrerer Wechselrichter). „anlage“ enthält Name und Nennleistung aus Gebäude & Anlagen, „begrenzt“ die bei der Steuerbox angekreuzten PV-Anlagen. |
| `GET /api/lppcontrol/erkennen` | Steuerbare Wechselrichter automatisch aus den Quellen erkennen (Growatt/Hoymiles). |
| `GET /api/lpcmonitor/config` | §14a-Überwachung: Live-Status (Summenbezug gegen Limit) und Protokoll. „status.einzel“ sind die bei der Steuerbox angekreuzten Geräte, ohne diese Angabe die eigene Liste. |
| `GET /api/urlaub` | Urlaubsmodus: Zustand, Zeitraum, Einstellungen und aktuelle Meldungen. „merker“ nennt eine überflüssige Regel, die nur den Urlaub anzeigt. |
| `GET /api/anomalie/status` | Anomalie-Erkennung: aktive und quittierte Auffälligkeiten, Detektor-Konfiguration und Verlauf (beendete). |
| `GET /api/settings/sections` | Verfügbare Einstellungsbereiche. |
| `GET /api/menu` | Gespeicherte Menüstruktur (frei verschachtelte Gruppen, Reihenfolge, eigene Gruppennamen, Sichtbarkeit). |
| `GET /api/menu/expanded` | Auf-/Zuklapp-Zustand der Menügruppen, je Nutzer und auf allen Geräten gleich. |
| `GET /api/ladeplaner/config` | Ladeplaner (Mobilität): gespeicherte Szenarien (Tarife, Abos, Aktionen, Guthaben, Ladebedarfe). |
| `GET /api/ladeplaner/unterwegs` | Ladevorgänge unterwegs mit Menge und Kosten, aus dem Ladeplaner und von Hand eingetragen. |
| `GET /api/ladeplaner/orte` | Bewertete Ladeorte mit Sternen und Besuchen. Braucht das Recht auf den Standort. |
| `GET /api/notify/kanaele` | Kanäle mit ihren Meldungen und den Nutzern, die sie gewählt haben. Nur für Verwalter. |
| `GET /api/profil/nachrichten` | Empfang und gewählte Meldungen des angemeldeten Nutzers. Verwalter sehen mit fuer=ID auch die der anderen. |
| `GET /api/notify/channels` | Empfänger ohne Nutzer, zum Beispiel ein Tablet im Flur. |
| `GET /api/notify/routing` | Welche Meldung an welchen Empfänger ohne Nutzer geht. |
| `GET /api/notify/log` | Die letzten 100 gesendeten und 100 nicht gesendeten Push-Nachrichten mit Empfänger und Grund. |
| `GET /api/tileorder` | Reihenfolge der Kacheln des angemeldeten Nutzers. Verwalter lesen mit ?fuer=Kennung oder ?fuer=vorlage andere. |
| `GET /api/rules` | Automatisierungsregeln. |
| `GET /api/rule-groups` | Gruppen von Automatisierungsregeln. |
| `GET /api/rules/running` | Aktuell laufende bzw. scharfe Regeln. |
| `GET /api/rules/log` | Protokoll der ausgelösten Regeln. |
| `GET /api/push-variables` | Verfügbare Platzhalter/Variablen für Benachrichtigungen. |

## Lastprofile & Daten

| Adresse | Zweck |
|---|---|
| `GET /api/profiles` | Verfügbare Lastprofile. |
| `GET /api/profiles/<name>/day` | Tagesverlauf eines Lastprofils, skaliert auf einen Jahresverbrauch. Parameter: `date=YYYY-MM-DD&jv=&lt;Jahresverbrauch>` |
| `GET /api/profiles/<name>/download` | Ein Lastprofil als CSV-Datei herunterladen. |
| `GET /api/profiles-template` | CSV-Vorlage für ein eigenes Lastprofil herunterladen. |
| `GET /api/viertelstunden` | Rohe Viertelstundenwerte (Bezug, Einspeisung, Eigenverbrauch) eines Tages. Parameter: `date=YYYY-MM-DD` |
| `GET /api/data/calendar` | Kalenderübersicht der Tage mit gespeicherten Daten. |
| `GET /api/data/day` | Alle gespeicherten Rohdaten eines einzelnen Tages. Parameter: `date=YYYY-MM-DD` |
| `GET /api/data/export` | Datenexport der Anlage über einen Zeitraum (alle Zeitreihen-Tabellen inkl. Wärmepumpen-Kennzahlen). Parameter: `von=YYYY-MM-DD&bis=YYYY-MM-DD` |
| `GET /api/data/export/reihen` | Woher die Messreihen der Geräte kommen: Anzahl der Datensätze je Quelle und Messwert im Zeitraum. Parameter: `von=YYYY-MM-DD&bis=YYYY-MM-DD` |
| `GET /api/data/export/preview` | Vorschau des Datenexports: Anzahl der Datensätze je Tabelle im Zeitraum, ohne die Daten selbst zu übertragen. Parameter: `von=YYYY-MM-DD&bis=YYYY-MM-DD` |
| `GET /api/data/sql/schema` | Schema der internen Datenbank (Tabellen/Spalten). |

## Perioden & Tarife

| Adresse | Zweck |
|---|---|
| `GET /api/perioden/stromtarif` | Stromtarif-Perioden (z.B. bei Anbieter-/Preiswechsel). |
| `GET /api/perioden/wasser` | Wassertarif-Perioden. |
| `GET /api/perioden/gas` | Gasvertrag je Zeitraum. |
| `GET /api/perioden/fernwaerme` | Fernwärmevertrag je Zeitraum. |
| `GET /api/perioden/modul1` | §14a-Modul-1-Perioden. |
| `GET /api/perioden/modul3` | §14a-Modul-3-Perioden (zeitvariables Netzentgelt). |

## Wärmepumpe: Fahrplan & Optimierung

| Adresse | Zweck |
|---|---|
| `GET /api/wp/live` | Aktueller Betrieb der Wärmepumpe: Betriebsart, Leistung, Wärme und Temperaturen. Mit geraet=ID eine bestimmte Wärmepumpe, sonst das Hauptgerät. „weitere“ enthält die übrigen. |
| `GET /api/waermepumpe/flow` | Momentaufnahme aller Werte für das Bild der Liveansicht, dazu unter bau die Bauart aus der bestätigten Anlage. Mit geraet=ID eine bestimmte Wärmepumpe, sonst das Hauptgerät. |
| `GET /api/wp/autofahrplan` | Einstellung für den täglich übernommenen Fahrplan. |
| `GET /api/wp/optgewichte` | Gewichte für Kosten, CO₂ und Effizienz in der Empfehlung. |
| `GET /api/waermepumpe/abkuehlung` | Auswertung, wie schnell das Haus auskühlt. Mit force=1 wird neu berechnet. Parameter: `force=1` |
| `GET /api/waermepumpe/autarkie-strahlung` | Stundenwerte für Autarkie und Sonneneinstrahlung. Parameter: `von=YYYY-MM-DD&bis=YYYY-MM-DD` |

## Wetter, CO₂ & Gesamtansicht

| Adresse | Zweck |
|---|---|
| `GET /api/wetter/tag` | Gespeicherte Wetterdaten eines Tages je Stunde. Parameter: `tag=YYYY-MM-DD` |
| `GET /api/co2/tag` | CO₂-Werte eines Tages. Parameter: `date=YYYY-MM-DD` |
| `GET /api/overviewtiles` | Kacheln der Gesamtansicht des angemeldeten Nutzers, ohne eigene die der Vorlage. Verwalter lesen mit ?fuer=Kennung oder ?fuer=vorlage andere. |
| `GET /api/tilefolders` | Ordner der Gesamtansicht des angemeldeten Nutzers. |
| `GET /api/notify` | Ältere Grundeinstellungen der Benachrichtigungen. |
| `GET /api/trigger/token` | Token, mit dem Regeln von außen gestartet werden. |

## Diagnose

| Adresse | Zweck |
|---|---|
| `GET /api/viertelstunden/debug` | Zwischenwerte der laufenden Viertelstunde und warum sie noch fehlt. |
| `GET /api/waermepumpe/kpi/diag` | Rohdaten hinter den Wärmepumpen-Kennzahlen eines Tages. Mit geraet=ID eine bestimmte Wärmepumpe, sonst das Hauptgerät. Parameter: `tag=YYYY-MM-DD` |
| `GET /api/ccu/raw` | Rohdaten eines Homematic-Geräts. Parameter: `geraet=&lt;Namensteil>` |
| `GET /api/evcc/raw` | Rohdaten des Ladepunkts aus evcc. |
| `GET /api/vehicle/raw` | Zuletzt abgerufene Rohdaten des Fahrzeugs. Parameter: `sourceId=&lt;id>` |
| `GET /api/balancer/log` | Stand der Aufzeichnung für die Speicherregelung. |
| `GET /api/balancer/log/csv` | Aufzeichnung der Speicherregelung als CSV-Datei. |

## Quellen, Senken & Konfiguration

| Adresse | Zweck |
|---|---|
| `POST /api/heishamon/control` | SET-Befehle an die HeishaMon-Wärmepumpe senden (nur bei freigeschalteter Steuerung). |
| `POST /api/waermepumpe/kpi/backfill` | Fehlende WP-KPI-Tagessätze vorberechnen (Beschleunigung langer Auswertungen). |
| `POST /api/heishamon/safe` | Not-Aus: WP auf sicheren Normalzustand setzen, Fahrplan deaktivieren. |
| `POST /api/history/rebuild` | Tagesbilanz aus Viertelstundenwerten neu aufbauen (Body: date? YYYY-MM-DD; ohne date alle Tage). Für Korrekturen nach gestörtem Tageswechsel. |
| `POST /api/anlage/bauplan/:geschoss` | Bauplan speichern: „daten“ mit einem JPEG-, PNG- oder WebP-Bild in Base64, höchstens 12 MB. |
| `POST /api/anlage/bauplan/:geschoss/entfernen` | Bauplan eines Geschosses entfernen. |
| `POST /api/anlage` | Anlagenmodell speichern (als Ganzes). |
| `POST /api/sources` | Quellenliste speichern (anlegen/ändern/löschen über die komplette Liste). |
| `POST /api/sources/werte` | Alle Zahlen einer Adresse lesen, die JSON liefert (url), um den passenden Messwert auszuwählen. |
| `POST /api/sources/test` | Eine Quelle testweise abfragen (Verbindungsprüfung). |
| `POST /api/switch/test` | Einen schaltbaren Verbraucher testweise ein-/ausschalten. |
| `POST /api/hue/switch` | Eine Hue-Leuchte schalten (sourceId, serviceId, on, optional brightness). |
| `POST /api/ccu/switch` | Einen Homematic-CCU-Datenpunkt schalten (sourceId, iseId, wert). Für HmIP-DLD-Türschlösser: wert = "LOCKED" / "UNLOCKED" / "OPEN". |
| `POST /api/ccu/alarm` | Homematic Alarm-Modus setzen (unscharf/anwesenheit/vollschutz). |
| `POST /api/ccu/sirene` | Homematic Sirene auslösen/stoppen (sicherheitskritisch). |
| `POST /api/klima/set` | Mitsubishi-Klimaanlage steuern (feld: power/mode/temp/fan/vane/wideVane). |
| `POST /api/bausteine/schalten` | Befehl an ein Gerät aus geraete/bausteine (sourceId, befehl, wert). |
| `POST /api/vallox/set` | Vallox-Lüftung steuern (feld: power/speed). |
| `POST /api/access/entries` | Zugangskontrolle: gültige Tags/PINs samt Aktionen speichern. |
| `POST /api/evcc/mode` | Elektroauto (evcc): Lademodus setzen (off/pv/minpv/now). |
| `POST /api/evcc/limitsoc` | Elektroauto (evcc): Ladelimit (Ziel-SoC in %) setzen. |
| `POST /api/evcc/mincurrent` | Elektroauto (evcc): minimalen Ladestrom (A) setzen. |
| `POST /api/evcc/maxcurrent` | Elektroauto (evcc): maximalen Ladestrom (A) setzen. |
| `POST /api/evcc/phases` | Elektroauto (evcc): Phasen setzen (0=auto/1/3). Kann die Wallbox nicht umschalten, meldet das nur die anliegenden Phasen (1/3). |
| `POST /api/evcc/alwayscharge` | Elektroauto (evcc): Dauerhaft laden setzen (off/on/once, neue evcc-API). |
| `POST /api/smgw/test` | Smart Meter Gateway: Verbindung testen / sofort über die HAN-Schnittstelle abrufen (Body: sourceId). Liefert den vollständig gelesenen Zustand zurück. |
| `POST /api/co2/config` | CO₂: ENTSO-E-Security-Token für die Netzintensität speichern. |
| `POST /api/co2/backfill` | CO₂: Vergangenheit aus ENTSO-E-Historie nachladen (tage=30/90/365). |
| `POST /api/sinks` | Senken (emulierte Zähler) speichern. |
| `POST /api/exthems/formel/check` | Formel-Größe fürs externe HEMS gegen erlaubte Variablen prüfen. |
| `POST /api/exthems/beschreibung` | Verständliche Schnittstellenbeschreibung für eine extHems-Senke erzeugen. |
| `POST /api/eebus/config` | EEBUS-Anbindung konfigurieren (aktivieren, SKI, Failsafe-Werte). |
| `POST /api/eebus/simulate` | Steuerbefehl simulieren (Test ohne echte Steuerbox). |
| `POST /api/eebus/log/clear` | EEBUS-Ereignisprotokoll leeren. |
| `POST /api/eebus/ingest` | Empfangsschnittstelle für den EEBUS-Sidecar (meldet Limits/Heartbeat/Verbindung). |
| `POST /api/eebus/sidecar/config` | Steuerbox-SKI an den EEBUS-Sidecar weiterreichen. |
| `POST /api/lppcontrol/config` | §9-Umsetzung konfigurieren (Wechselrichter-Liste in Drosselreihenfolge, Dry-Run/Scharf, Limit-Typ). |
| `POST /api/lppcontrol/test` | Test-Schreibvorgang für einen Wechselrichter (invId + prozent, respektiert Dry-Run). |
| `POST /api/lpcmonitor/config` | §14a-Überwachung konfigurieren (SteuVE-Liste, Warnschwelle, aktiv). |
| `POST /api/sauger/reinigen` | Reinigung starten: „auftrag“ mit einer Kennung oder „raeume“ und „art“ (saugen, wischen, beides, nacheinander), freiwillig saug 0 bis 3, wasser 1 bis 3, mal 1 bis 3. Mit „warten“ fährt ein beschäftigter Roboter danach. |
| `POST /api/sauger/befehl` | Einen Roboter steuern (id, befehl): pause, start, stopp, basis, orten, absaugen, waschen, quittieren oder einen Verschleißzähler zurücksetzen. |
| `POST /api/sauger/plan` | Aufträge, Wochenplan und die Einstellung für den Urlaub speichern (auftraege, plan, imUrlaub). |
| `POST /api/sauger/:id/zuordnung` | Lage der Karte und Räume je Abschnitt speichern. |
| `POST /api/sauger/:id/vorschlag` | Räume zu einer von Hand eingestellten Lage vorschlagen. |
| `POST /api/sauger/:id/zonen` | Sperrzonen, Wischverbote, virtuelle Wände und Teppiche an den Roboter übertragen. |
| `POST /api/sauger/suchen` | Roboter in einem Konto von Dreame oder Mova suchen. |
| `POST /api/sauger/aktualisieren` | Alle Roboter sofort abfragen. |
| `POST /api/urlaub/schalten` | Urlaubsmodus schalten (an, freiwillig start und ende als JJJJ-MM-TT, beide einschließlich, oder als JJJJ-MM-TTThh:mm). |
| `POST /api/urlaub/regel-abloesen` | Löscht die Regel, die nur als Merker für den Urlaub diente, und stellt abhängige Regeln auf die Bedingung „Urlaubsmodus“ um. |
| `POST /api/urlaub` | Einstellungen des Urlaubsmodus (verbraucher, hue, wasser, schwelleWatt, bestaetigungMin, regel). |
| `POST /api/access/entsperren` | Sperre des Tastenfelds nach falschen Eingaben aufheben (sourceId). |
| `POST /api/anomalie/config` | Anomalie-Erkennung konfigurieren (Detektoren an/aus, Empfindlichkeit, Ignorier-Liste). |
| `POST /api/anomalie/quittieren` | Eine aktive Auffälligkeit quittieren (per id); sie wird bis zur Auflösung unterdrückt. |
| `POST /api/anomalie/feedback` | Eine Auffälligkeit bewerten (richtig\|unwichtig\|fehlalarm); quittiert zugleich. Auch für beendete möglich. |
| `POST /api/anomalie/vorschlag` | Einen aus dem Feedback abgeleiteten Verbesserungsvorschlag per Ein-Klick übernehmen. |
| `POST /api/sinks/formula/check` | Senken-Formel auf Gültigkeit prüfen. |
| `POST /api/sinks/register-ct` | Einen CT-Zähler bei der Emulation registrieren. |
| `POST /api/sinks/ctfade` | Fadeout (kontrolliertes Herunterfahren) einer CT-Senke schalten. |
| `POST /api/sinks/ctnoac` | Modus 'kein AC-Laden' einer CT-Senke schalten. |
| `POST /api/sinks/ctnoacdischarge` | Modus 'kein AC-Entladen' einer CT-Senke schalten. |
| `POST /api/speicher/reorder` | Reihenfolge der Speicher ändern. |
| `POST /api/rooms` | Räume speichern. |
| `POST /api/menu` | Menüstruktur speichern (frei verschachtelte Gruppen, Reihenfolge, eigene Gruppennamen, Sichtbarkeit). |
| `POST /api/menu/expanded` | Auf-/Zuklapp-Zustand der Menügruppen speichern. |
| `POST /api/ladeplaner/config` | Ladeplaner: Szenarien speichern (geräteübergreifend). |
| `POST /api/ladeplaner/unterwegs` | Ladevorgang unterwegs eintragen oder mit id ändern: datum, anbieter, kwh, kosten und ort. |
| `DELETE /api/ladeplaner/unterwegs/:id` | Von Hand eingetragenen Ladevorgang löschen. |
| `POST /api/ladeplaner/solve` | Ladeplaner: Optimalplan für eine Szenario-Konfiguration berechnen (MILP via HiGHS). |
| `POST /api/notify/kanaele` | Kanäle umbenennen, eigene anlegen und Meldungen verschieben (eigene, namen, nurVerwalter, wohin). |
| `POST /api/notify/zuordnen` | Einen Empfänger samt Auswahl einem Nutzer übergeben (kanal, nutzer, trotzdem). |
| `POST /api/profil/nachrichten` | Eigenen Empfang und gewählte Meldungen speichern (empfang, kanaele, ausnahmen). Verwalter mit fuer auch für andere. |
| `POST /api/profil/nachrichten/test` | Testnachricht an die eigene Empfangsadresse. |
| `POST /api/notify/channels` | Empfänger ohne Nutzer speichern. |
| `POST /api/notify/routing` | Meldungen der Empfänger ohne Nutzer speichern. |
| `DELETE /api/menu` | Menüstruktur auf Standard zurücksetzen. |
| `POST /api/tileorder` | Reihenfolge eines Kachel-Bereichs speichern (bereich + ids). |
| `DELETE /api/tileorder` | Kachel-Reihenfolge zurücksetzen (optional ?bereich=…, sonst alle). |

## Kosten, Tarife & Perioden

| Adresse | Zweck |
|---|---|
| `POST /api/setCosts` | Kosten-/Tarifeinstellungen speichern. |
| `POST /api/energySettings` | Energiebezogene Einstellungen speichern. |
| `POST /api/perioden/stromtarif` | Stromtarif-Perioden speichern. |
| `POST /api/perioden/wasser` | Wassertarif-Perioden speichern. |
| `POST /api/perioden/gas` | Gasvertrag je Zeitraum speichern. |
| `POST /api/perioden/fernwaerme` | Fernwärmevertrag je Zeitraum speichern. |
| `POST /api/zaehler` | Zähler anlegen oder ändern: zaehler mit stelle, nummer, betreiber, einbau, ausbau, anfang, ende, notiz, quellen (Kennungen der Quellen, die ihn ablesen). |
| `POST /api/zaehler/wechsel` | Zählerwechsel eintragen: stelle, tag, ende und anfang je Zählwerk, dazu nummer und betreiber des neuen Zählers, quellen wie oben. |
| `POST /api/zaehler/loeschen` | Zähler aus der Liste löschen: id. |
| `POST /api/zaehler/stelle` | Weiteren Zähler anlegen: name, art (strom, wasser, gas, waerme, sonstiges). |
| `POST /api/zaehler/stelle/loeschen` | Weiteren Zähler samt Einträgen löschen: id. |
| `POST /api/brennstoff/ablesung` | Ablesung eintragen: source, tag, stand. |
| `POST /api/brennstoff/ablesung/loeschen` | Ablesung löschen: source, tag. |
| `POST /api/brennstoff/lieferung` | Lieferung eintragen: art, tag, menge, betrag. |
| `POST /api/brennstoff/lieferung/loeschen` | Lieferung löschen: id. |
| `POST /api/perioden/modul1` | §14a-Modul-1-Perioden speichern. |
| `POST /api/perioden/modul3` | §14a-Modul-3-Perioden speichern. |

## PV-Anlagen & Prognose

| Adresse | Zweck |
|---|---|
| `POST /api/pvanlagen` | PV-Anlagen der Prognose speichern (als ganze Liste). Die Oberfläche ändert sie über /api/anlage. |
| `POST /api/pvanlagen/standort` | Gemeinsamen Standort speichern. |
| `POST /api/pvanlagen/prognose/skalierung/einstellung` | Prognose-Skalierung ein-/ausschalten. |

## Speicher-Steuerung

| Adresse | Zweck |
|---|---|
| `POST /api/marstek/mode` | Betriebsmodus eines Marstek-Speichers setzen. |
| `POST /api/acspeicher/zendure/mode` | Betriebsmodus eines Zendure-Speichers setzen. |
| `POST /api/acspeicher/modbus/force` | Modbus-Steuerwert erzwingen (Diagnose). |
| `POST /api/acspeicher/modbus/backup` | Modbus-Registerabbild sichern. |

## Automatisierung & Benachrichtigung

| Adresse | Zweck |
|---|---|
| `POST /api/rules` | Automatisierungsregeln speichern. |
| `POST /api/rule-groups` | Regelgruppen speichern. |
| `POST /api/rules/<id>/trigger` | Eine Regel manuell auslösen. |
| `POST /api/rules/trigger-daily-test` | Täglichen Auslöser testweise anstoßen. |
| `POST /api/notify` | Benachrichtigungseinstellungen speichern (inkl. thematischer Schalter). |
| `POST /api/notify/test` | Test-Benachrichtigung senden. |
| `POST /api/overviewtiles` | Eigene Kacheln speichern (Typ und Ziel je Kachel). Verwalter geben mit fuer einen Nutzer oder die Vorlage an. |
| `POST /api/kacheln/zuruecksetzen` | Eigene Kacheln verwerfen, danach gilt wieder die Vorlage. |
| `POST /api/kacheln/uebernehmen` | Kacheln von einem Nutzer (von) für einen anderen oder die Vorlage (fuer) übernehmen, nur für Verwalter. |
| `POST /api/tilefolders` | Kachel-Ordner der Übersicht speichern (Bündelung/Reihenfolge). |

## Profile & Wärmepumpe

| Adresse | Zweck |
|---|---|
| `POST /api/profiles` | Lastprofil hochladen/speichern. |
| `DELETE /api/profiles/<name>` | Lastprofil löschen. |
| `POST /api/waermepumpe/prefs` | Wärmepumpen-Einstellungen speichern. |

## Daten, Import/Export & Wartung

| Adresse | Zweck |
|---|---|
| `POST /api/data/import` | Daten importieren. |
| `POST /api/data/import/inspect` | Import-Datei vorab prüfen (ohne zu schreiben). |
| `POST /api/data/delete` | Datenbereich löschen. |
| `POST /api/data/sql` | SQL-Abfrage ausführen (Datenverwaltung). Verändernde Anweisungen brauchen zusätzlich bestaetigt: true. |
| `POST /api/deleteMonth` | Einen Monat an Daten löschen. |
| `POST /api/settings/export` | Einstellungen exportieren. |
| `POST /api/settings/import` | Einstellungen importieren. |
| `POST /api/settings/import/inspect` | Einstellungs-Import vorab prüfen. |
| `POST /api/spotpreise/reload` | Spotpreise neu laden. |
| `POST /api/sharing/config` | Energy-Sharing-Konfiguration speichern. |
| `POST /api/abnehmer` | §42c-Abnehmer speichern. |
| `POST /api/newDay` | Tageswechsel manuell auslösen (Wartung). |
| `POST /api/resetTagesstatistiken` | Tagesstatistiken zurücksetzen. |
| `POST /api/resetDrosselungen` | Drosselungs-Tracking zurücksetzen. |
| `POST /api/logs/level` | Log-Level setzen. |
| `DELETE /api/logs` | Protokoll löschen. |
| `POST /api/auth/anmelden` | Anmelden (passwort, ab dem zweiten Nutzer auch name). Mit bleiben: false endet die Anmeldung mit dem Browser, spätestens nach 12 Stunden ohne Nutzung. |
| `POST /api/auth/abmelden` | Dieses Gerät abmelden. |
| `POST /api/auth/passwort` | Eigenes Passwort festlegen oder ändern. |
| `POST /api/auth/aus` | Zugriffsschutz ausschalten. Nur für angemeldete Verwalter. |
| `DELETE /api/auth/sitzung/:id` | Ein angemeldetes Gerät abmelden. |
| `POST /api/auth/schluessel` | Schlüssel für einen Taster oder ein Programm anlegen. Die Antwort enthält ihn einmalig. Nur für angemeldete Verwalter. |
| `DELETE /api/auth/schluessel/:id` | Schlüssel löschen. |
| `POST /api/update/suchen` | Sofort nach einer neuen Version sehen. |
| `POST /api/update/installieren` | Neueste Version laden, prüfen und einspielen. |
| `POST /api/update/paket` | Eine ZIP-Datei von Hand einspielen. |
| `POST /api/update/einstellung` | Suche nach Updates und nächtliches Einspielen einstellen. |
| `POST /api/update/gesehen` | Hinweis auf eine neue Version oder das Ergebnis eines Updates ausblenden. |
| `POST /api/auth/nutzer` | Nutzer anlegen (name, stufe: ansehen, bedienen, verwalten, extras: kameras, zugang, standort, passwort). Mit wechsel: true muss er beim ersten Anmelden ein eigenes Passwort festlegen. Nur für angemeldete Verwalter. |
| `POST /api/auth/nutzer/:id` | Nutzer ändern, nur die angegebenen Felder. |
| `DELETE /api/auth/nutzer/:id` | Nutzer löschen und abmelden. |
| `POST /api/mqtt/schutz` | Stufe einstellen (stufe: aus, zugang, alle). |
| `POST /api/mqtt/schutz/zugang` | Zugang für ein Gerät anlegen (name, leser). Die Antwort enthält einmalig das Passwort. |
| `POST /api/mqtt/schutz/zugang/:id/passwort` | Neues Passwort für einen Zugang erzeugen. |
| `DELETE /api/mqtt/schutz/zugang/:id` | Zugang löschen und das Gerät trennen. |
| `POST /api/homeassistant` | Verbindung einstellen (an, adresse, benutzer, passwort, praefix, ohne, bedienung). bedienung enthält die Kennungen der freigegebenen Funktionen. |
| `POST /api/homeassistant/pruefen` | Zugang zum MQTT-Broker testen, ohne zu speichern. |
| `POST /api/homeassistant/entfernen` | Alle Geräte von FLUX aus Home Assistant entfernen und die Verbindung beenden. |
| `POST /api/homeassistant/eingang` | Verbindung für Geräte aus Home Assistant einstellen (an, adresse, token). |
| `POST /api/homeassistant/energie/uebernehmen` | Einträge aus dem Energie-Dashboard als Quellen anlegen (schluessel als Liste, vergangenheit). |
| `POST /api/systeme/:art` | iobroker oder openhab einstellen (adresse, benutzer, passwort, token, lesen, senden, ohne, bedienung). |
| `POST /api/systeme/:art/pruefen` | Zugang testen, ohne ihn zu speichern. Mit richtung: senden auch, ob FLUX dort etwas anlegen darf. |
| `POST /api/systeme/:art/entfernen` | Alles löschen, was FLUX in iobroker oder openhab angelegt hat, und nicht mehr senden. |
| `POST /api/systeme/:art/haus` | Auswahl speichern (geraete als Liste von Kennungen). Nur diese liest und schaltet FLUX. |
| `POST /api/homeassistant/historie` | Vergangene Werte aus Home Assistant übernehmen. Füllt nur die Zeit vor der eigenen Aufzeichnung. |
| `POST /api/homeassistant/historie/entfernen` | Aus Home Assistant übernommene vergangene Werte wieder entfernen. |
| `POST /api/homeassistant/eingang/pruefen` | Adresse und Token testen, ohne zu speichern. |
| `POST /api/stoerungen/erledigt` | Einmaligen Vorfall abhaken (id). |
| `POST /api/stoerungen/stumm` | Störung stummschalten oder wieder melden (id, an). |
| `POST /api/logs/oberflaeche` | Programmfehler der Oberfläche protokollieren (seite, text). Nutzt die Oberfläche selbst. |

## Regeln von außen, Fahrplan & Aufzeichnung

| Adresse | Zweck |
|---|---|
| `GET /api/trigger?name=<Regelname>` | Regel starten. Funktioniert auch als POST und über MQTT mit einer Nachricht an flux/regel/start. Ein optionales Token legst du auf der Seite Automatisierung fest. |
| `POST /api/trigger` | Regel starten. |
| `POST /api/trigger/token` | Token für den Start von außen setzen. |
| `POST /api/heishamon/schedule` | Wochenfahrplan der Wärmepumpe speichern. |
| `POST /api/heishamon/schedule/active` | Wochenfahrplan ein- oder ausschalten. |
| `POST /api/heishamon/wwboost` | Warmwasser einmalig aufheizen. |
| `POST /api/heishamon/wwboost/stop` | Einmaliges Aufheizen beenden. |
| `POST /api/heishamon/profiles` | Einstellungen der Wärmepumpe als Profil sichern. |
| `POST /api/heishamon/profiles/<id>/restore` | Profil an die Wärmepumpe senden. |
| `DELETE /api/heishamon/profiles/<id>` | Profil löschen. |
| `POST /api/wp/autofahrplan` | Täglich übernommenen Fahrplan einstellen. |
| `POST /api/wp/optgewichte` | Gewichte der Empfehlung speichern. |
| `POST /api/wp/steuerempfehlung/params` | Annahmen der Empfehlung speichern. |
| `POST /api/wp/fahrplanopt` | Fahrplan mit eigenen Vorgaben berechnen, ohne ihn zu speichern. |
| `POST /api/balancer/log/start` | Aufzeichnung der Speicherregelung starten. |
| `POST /api/balancer/log/stop` | Aufzeichnung beenden. |
| `POST /api/balancer/log/clear` | Aufzeichnung leeren. |
