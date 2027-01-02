# Verzeichnis der Quelldateien

<!-- Automatisch erzeugt mit „npm run doku“ im Ordner server. Änderungen gehören in den Quellcode. -->

Wie die Teile zusammenarbeiten, steht in [ARCHITEKTUR.md](ARCHITEKTUR.md).

## Server: Gebäude und Anlagen

`server/src/anlage`, 12 Dateien

| Datei | Aufgabe |
|---|---|
| [ableiten.ts](../server/src/anlage/ableiten.ts) | Entwurf des Anlagenmodells aus vorhandenen Quellen. |
| [heizflaechen.ts](../server/src/anlage/heizflaechen.ts) | Reichen die Heizflächen? Aus Heizlast und Heizflächen folgen je Raum die nötige Vorlauftemperatur und die Wassermenge. |
| [heizlast.ts](../server/src/anlage/heizlast.ts) | Heizlast je Raum aus der Gebäudehülle. Eine Schätzung für Betrieb und Verständnis, kein Nachweis nach DIN EN 12831: Wärme zwischen beheizten Räumen zählt nur mit, wenn der Grundriss gezeichnet ist. Aufheizzuschläge und Sonne bleiben außen vor. |
| [live.ts](../server/src/anlage/live.ts) | Was tun die Geräte der Anlage gerade? Gelesen wird nur, was über die Verbindungen eines Geräts bekannt ist, und zwar nach Rolle, Größe und Bedeutung, nie nach Namen. Was niemand misst, bleibt unbekannt (null) und wird nicht vermutet. |
| [netz.ts](../server/src/anlage/netz.ts) | Was die Netzsteuerung aus Gebäude & Anlagen übernimmt: welche Geräte die Steuerbox begrenzt, die zugesicherte Mindestleistung und die Nennleistung der Wechselrichter. Zugeordnet wird nur über Quellen und Häkchen, die der Nutzer selbst gesetzt hat. |
| [normaussen.ts](../server/src/anlage/normaussen.ts) | Normaußentemperatur für die Heizlast. Sie steht in der DIN/TS 12831-1 je Postleitzahl, die Tabelle darf FLUX nicht mitliefern. Deshalb trägt der Nutzer sie einmal ein. Bis dahin gilt eine Annahme, und die Oberfläche sagt das deutlich. |
| [pvStraenge.ts](../server/src/anlage/pvStraenge.ts) | PV-Anlagen stehen im Anlagenmodell. Ihre Modulstränge braucht die Ertragsprognose, deshalb liegen sie weiter dort (pvanlagen.ts), mit derselben Kennung wie bisher, damit gespeicherte Prognosen dazugehören. |
| [sonne.ts](../server/src/anlage/sonne.ts) | Wie viel Wärme bringt die Sonne durch die Fenster? Aus der Globalstrahlung der Wetterstunden, dem Sonnenstand und der Richtung jedes Fensters. Reine Rechnung, ohne Datenbank und Netz. |
| [speicher.ts](../server/src/anlage/speicher.ts) | Gespeichertes Anlagenmodell. Solange der Nutzer nichts bestätigt hat, gilt der Entwurf aus seinen Quellen. Was Auswertungen aus dem bestätigten Modell lesen, steht in stand.ts. |
| [speicherGeometrie.ts](../server/src/anlage/speicherGeometrie.ts) | Maße des Speichers: Volumen und Höhe der Fühler. Abgefragt werden sie unter „Gebäude & Anlagen“, gerechnet wird mit ihnen bei der Quelle des Speichers (warmwasser.ts). Hat ein Speicher eine solche Quelle, gilt überall deren Stand. |
| [stand.ts](../server/src/anlage/stand.ts) | Das gespeicherte Anlagenmodell und was Auswertungen daraus brauchen. Diese Datei hängt nur an der Datenbank, damit auch die Rechenteile sie lesen können. Gefragt wird das Modell erst, wenn der Nutzer es bestätigt hat. |
| [wpBau.ts](../server/src/anlage/wpBau.ts) | Bauart rund um eine Wärmepumpe, einen Kessel, eine Fernwärmestation oder ein BHKW für das Detailbild, aus der bestätigten Anlage. Was dort nicht steht, bleibt `null`, die Oberfläche zeichnet dann den üblichen Fall. Gegenstück: web/src/waermepumpe/wpBau.ts. |

## Server: Auswertungen

`server/src/auswertung`, 3 Dateien

| Datei | Aufgabe |
|---|---|
| [anomaly.ts](../server/src/auswertung/anomaly.ts) | Anomalie-Erkennung – eigenständiges Subsystem. |
| [rueckblick.ts](../server/src/auswertung/rueckblick.ts) | Jahres-/Monatsrückblick ("Energie-Wrapped"): aggregiert die Tagesbilanzen (history) und die evcc-Ladehistorie zu Kennzahlen und Highlights für einen Zeitraum. |
| [wetter.ts](../server/src/auswertung/wetter.ts) | Wettervorhersage über Bright Sky (freie JSON-API für DWD-MOSMIX-Daten). https://brightsky.dev – kein API-Schlüssel nötig. |

## Server: Betrieb

`server/src/betrieb`, 10 Dateien

| Datei | Aufgabe |
|---|---|
| [appOptionen.ts](../server/src/betrieb/appOptionen.ts) | Einstellungen der App in Home Assistant, dort unter „Konfiguration“. Home Assistant legt sie im Datenordner ab. Außerhalb davon gibt es keine. |
| [dataexport.ts](../server/src/betrieb/dataexport.ts) | Export/Import der gesammelten MESSDATEN über eine Zeitspanne. |
| [einspielen.ts](../server/src/betrieb/einspielen.ts) | Bereitet eine neue Version vor, während die bisherige weiterläuft: laden, prüfen, entpacken, notfalls bauen. Umgeschaltet wird danach vom Starter (starter/starter.mjs), der auch die Daten sichert und bei Problemen zur bisherigen Version zurückkehrt. |
| [entpacken.ts](../server/src/betrieb/entpacken.ts) | Entpackt ein FLUX-Paket (ZIP) in einen leeren Ordner. Bewusst klein: Es kann nur, was diese Pakete brauchen, und bricht bei allem anderen ab, statt zu raten. |
| [fehler.ts](../server/src/betrieb/fehler.ts) | Unerwartete Programmfehler auffangen, festhalten und zeigen. |
| [fehlertexte.ts](../server/src/betrieb/fehlertexte.ts) | Technische Fehlermeldungen verständlich erklären: was los ist, was hilft, und getrennt davon die Meldung im Original für alle, die genauer nachsehen wollen. |
| [importexport.ts](../server/src/betrieb/importexport.ts) | Import/Export der Einstellungsdaten als JSON. |
| [logger.ts](../server/src/betrieb/logger.ts) | Zentrales Logging: schreibt Meldungen mit Zeitstempel in die Datenbank (Tabelle logs) statt auf die Server-Konsole. Auf der Debug-Seite des Frontends können sie gefiltert, sortiert und gelöscht werden. |
| [stoerungen.ts](../server/src/betrieb/stoerungen.ts) | Zentrale Liste der Störungen. Alles, was nicht klappt und nicht von selbst auffällt, wird hier gemeldet: in Alltagssprache, mit der Folge und dem nächsten Schritt. |
| [updates.ts](../server/src/betrieb/updates.ts) | Prüft einmal am Tag, ob auf GitHub eine neuere Version veröffentlicht wurde. FLUX zeigt das an. Eingespielt wird erst auf Knopfdruck (siehe einspielen.ts). |

## Server

`server/src`, 12 Dateien

| Datei | Aufgabe |
|---|---|
| [config.ts](../server/src/config.ts) | Zentrale Konfiguration des Servers (generisch, geräteunabhängig). Geräte/URLs werden NICHT hier gepflegt, sondern als Quellen-Konfiguration (siehe sources.ts / Quellen-Seite) datengetrieben verwaltet. |
| [db.ts](../server/src/db.ts) | Zugang zur Datenbank. Die Teile liegen im Ordner db/. Die Reihenfolge hier ist wichtig: Zuerst müssen die Tabellen da sein, dann läuft die Übernahme aus einer älteren Datenbank. |
| [demo.ts](../server/src/demo.ts) | Demo-Modus (FLUX_DEMO=1): FLUX läuft mit einem erfundenen Beispielhaus, siehe demoHaus.ts. Drei Regeln gelten dabei: 1. Die Datenbank liegt in einem eigenen Wegwerfordner. Vorhandene Daten werden weder gelesen noch verändert. 2. Nichts verlässt den Rechner. |
| [gesund.ts](../server/src/gesund.ts) | Antwortet FLUX noch? Diese Prüfung ruft Docker regelmäßig auf (siehe Dockerfile). Bewusst ohne config.ts, denn die legt im Demo-Modus einen Ordner an. |
| [index.ts](../server/src/index.ts) | Einstiegspunkt des Servers: Zugriffsschutz, API-Routen, Oberfläche und der Start der Dienste. |
| [passwortReset.ts](../server/src/passwortReset.ts) | Notfall: Passwort vergessen. Aufruf auf dem Rechner, auf dem FLUX läuft: npm run passwort-zuruecksetzen Danach gilt für den ersten Verwalter wieder das Startpasswort, bis er ein eigenes festlegt. |
| [poller.ts](../server/src/poller.ts) | Der Poller liest alle Quellen im Takt und rechnet daraus aktuelle Werte, Tageswerte, Viertelstunden und Ausgabewerte. Die Teile liegen im Ordner poller/, hier steht nur, was der Rest von FLUX davon verwendet. |
| [signatur.ts](../server/src/signatur.ts) | Prüft die Unterschrift eines Update-Pakets. Sie steht im Kommentar der ZIP-Datei und gilt für den gesamten übrigen Inhalt samt Versionsnummer. Unterschrieben wird mit signieren.mjs bei der Veröffentlichung. |
| [signaturSchluessel.ts](../server/src/signaturSchluessel.ts) | Öffentliche Schlüssel, mit denen FLUX Update-Pakete prüft (Ed25519, base64). Den passenden geheimen Schlüssel kennt nur die Veröffentlichung auf GitHub. Ist die Liste leer, prüft FLUX nur die Prüfsumme. Einträge legt "node signieren.mjs neu" an. |
| [start.ts](../server/src/start.ts) | Alles, was nach dem Start des Servers regelmäßig läuft: Abrufe, Nachberechnungen und das Verbinden der Regeln. |
| [types.ts](../server/src/types.ts) | Gemeinsame Typen – werden von Backend und (kopiert) Frontend genutzt. |
| [version.ts](../server/src/version.ts) | Bei jeder Auslieferung erhöhen. Steht unter "Live" im Menü und in jedem Paket. |

## Server: Datenbank

`server/src/db`, 21 Dateien

| Datei | Aufgabe |
|---|---|
| [anomalien.ts](../server/src/db/anomalien.ts) | Verlauf und Bewertung von Anomalien. |
| [bauplan.ts](../server/src/db/bauplan.ts) | Baupläne als Hintergrund für den Grundriss, je Geschoss ein Bild. Sie bleiben in der eigenen Datenbank. |
| [brennstoff.ts](../server/src/db/brennstoff.ts) | Brennstoffe: Verbrauch, Ablesungen von Hand und Lieferungen. |
| [co2.ts](../server/src/db/co2.ts) | CO₂-Bilanz. |
| [einstellungen.ts](../server/src/db/einstellungen.ts) | Energieeinstellungen, Benachrichtigungen und Tarifzeiträume. |
| [geraete.ts](../server/src/db/geraete.ts) | Gerätedaten, Zugang, Fahrzeug, Spritpreise und Wochenplan der Wärmepumpe. |
| [importe.ts](../server/src/db/importe.ts) | Vergangene Werte, die aus einem anderen System übernommen wurden. |
| [merker.ts](../server/src/db/merker.ts) | Merker, die einen Neustart überstehen müssen: Zählerstände bei Tagesbeginn, Regelzustände. |
| [prognose.ts](../server/src/db/prognose.ts) | Wetter und PV-Prognose. |
| [protokoll.ts](../server/src/db/protokoll.ts) | Protokoll von FLUX und der Steuerbox. |
| [quellen.ts](../server/src/db/quellen.ts) | Messquellen, Räume, Abnehmer und eigene Profile. |
| [regeln.ts](../server/src/db/regeln.ts) | Automatisierungsregeln und ihr Protokoll. |
| [sauger.ts](../server/src/db/sauger.ts) | Reinigungen der Saugroboter: eine Zeile je Fahrt, Grundlage der Statistik. |
| [senken.ts](../server/src/db/senken.ts) | Ausgabewerte für andere Geräte. |
| [spotpreise.ts](../server/src/db/spotpreise.ts) | Börsenpreise. |
| [tageswerte.ts](../server/src/db/tageswerte.ts) | Tageswerte und Drosselungen. |
| [uebernahme.ts](../server/src/db/uebernahme.ts) | Daten aus einer älteren Datenbank übernehmen. Läuft beim Laden, nachdem alle Tabellen da sind. |
| [verbindung.ts](../server/src/db/verbindung.ts) | Datenbank öffnen, Tabellen anlegen und einzelne Einstellungen lesen und schreiben. Muss als Erstes geladen werden. |
| [viertelstunden.ts](../server/src/db/viertelstunden.ts) | Viertelstundenwerte von Haus, Geräten, PV und Energy Sharing. |
| [waermepumpe.ts](../server/src/db/waermepumpe.ts) | Messwerte und Kennzahlen von Geräten, Wärmepumpe und Warmwasser. |
| [wasser.ts](../server/src/db/wasser.ts) | Wasserzähler. |

## Server: Beispielhaus

`server/src/demo`, 3 Dateien

| Datei | Aufgabe |
|---|---|
| [demoHaus.ts](../server/src/demo/demoHaus.ts) | Beispielhaus für den Demo-Modus: Wetter, Sonne, Verbraucher, Wärmepumpe, Speicher und Elektroauto, vollständig erfunden. Alles hängt nur von der Uhrzeit ab, deshalb passen Verlauf, Livewerte und Vorhersagen zusammen. Keine Datenbank, kein Netzwerk. |
| [demoSauger.ts](../server/src/demo/demoSauger.ts) | Zwei nachgestellte Saugroboter für den Demo-Modus und die Tests: eine Cloud im Kleinen, die Anmeldung, Geräteliste, Werte, Befehle und Karten so beantwortet wie die des Herstellers. Dazu die Räume des Beispielhauses. |
| [demoValetudo.ts](../server/src/demo/demoValetudo.ts) | Nachgestellter Saugroboter mit Valetudo für den Demo-Modus und die Tests. Er beantwortet die Anfragen der Schnittstelle /api/v2/robot und reinigt die Räume eines Geschosses im Beispielhaus. |

## Gemeinsam: Gebäude und Anlagen

`server/src/gemeinsam/anlage`, 4 Dateien

| Datei | Aufgabe |
|---|---|
| [dach.ts](../server/src/gemeinsam/anlage/dach.ts) | Dachgeometrie aus den Angaben zum Haus: Form, Neigung, Höhe und wie hoch das Dach an einem Punkt ist. Wände und Decken werden daran abgeschnitten. Diese Datei liegt gleichlautend in web/src/anlage und server/src/anlage, test/heizlast.test.ts prüft das. |
| [grundriss.ts](../server/src/gemeinsam/anlage/grundriss.ts) | Grundriss: Räume als Vielecke je Geschoss. Daraus folgen Außenwände mit Richtung, Böden, Decken und Dach. Diese Datei liegt gleichlautend in server/src/anlage und web/src/anlage, test/grundriss.test.ts prüft das. Sie importiert nur huelle.ts. |
| [huelle.ts](../server/src/gemeinsam/anlage/huelle.ts) | Gebäudehülle: Aufbauten des Hauses und Außenflächen je Raum. Diese Datei liegt gleichlautend in server/src/anlage und web/src/anlage, test/heizlast.test.ts prüft das. Sie importiert nichts. |
| [modell.ts](../server/src/gemeinsam/anlage/modell.ts) | Anlagenmodell: Was steht im Haus, und wie ist es verbunden? Unabhängig davon, was gemessen wird. |

## server/src/gemeinsam

`server/src/gemeinsam`, 1 Dateien

| Datei | Aufgabe |
|---|---|
| [fehlermeldung.ts](../server/src/gemeinsam/fehlermeldung.ts) | Text eines abgefangenen Fehlers. In JavaScript lässt sich alles werfen, nicht nur ein Error. |

## server/src/gemeinsam/geraete

`server/src/gemeinsam/geraete`, 1 Dateien

| Datei | Aufgabe |
|---|---|
| [zustand.ts](../server/src/gemeinsam/geraete/zustand.ts) | Messwerte und Zustände der Geräte, so wie der Server sie liest und an die Oberfläche weitergibt. Fehlt ein Feld, hat das Gerät den Wert nicht gemeldet. |

## server/src/gemeinsam/ladeplaner

`server/src/gemeinsam/ladeplaner`, 3 Dateien

| Datei | Aufgabe |
|---|---|
| [ladeort.ts](../server/src/gemeinsam/ladeplaner/ladeort.ts) | Orte, an denen unterwegs geladen wurde, mit ihrer Bewertung. Server und Oberfläche nutzen beide diese Datei. |
| [plan.ts](../server/src/gemeinsam/ladeplaner/plan.ts) | Ladeplaner: Aufbau des fertigen Plans. Der Server rechnet ihn aus, die Oberfläche zeigt ihn. Beträge in Euro. |
| [szenario.ts](../server/src/gemeinsam/ladeplaner/szenario.ts) | Ladeplaner: Aufbau eines Szenarios, so wie es gespeichert wird, und die Rechenregeln dazu. Server und Oberfläche lesen beide diese Datei. Die Feldnamen stehen in gespeicherten Daten und bleiben deshalb. |

## Gemeinsam: Saugroboter

`server/src/gemeinsam/sauger`, 1 Dateien

| Datei | Aufgabe |
|---|---|
| [lage.ts](../server/src/gemeinsam/sauger/lage.ts) | Karte des Roboters auf den Grundriss legen. Der Grundriss gilt, die Karte wird gedreht, verschoben und wenn nötig leicht gestreckt. Diese Datei liegt gleichlautend in server/src/sauger und web/src/sauger, test/sauger.test.ts prüft das. |

## Gemeinsam: andere Systeme

`server/src/gemeinsam/systeme`, 1 Dateien

| Datei | Aufgabe |
|---|---|
| [ausdruck.ts](../server/src/gemeinsam/systeme/ausdruck.ts) | Andere Hauszentralen (Home Assistant, ioBroker, openHAB): Namen und die Schreibweise ihrer Werte. |

## Server: Geräte

`server/src/geraete`, 21 Dateien

| Datei | Aufgabe |
|---|---|
| [accesscontrol.ts](../server/src/geraete/accesscontrol.ts) | Zugangskontrolle: Whitelist-Prüfung, Aktions-Auslösung, Feedback. |
| [accessreader.ts](../server/src/geraete/accessreader.ts) | Zugangskontrolle: Wiegand-RFID/PIN-Reader über MQTT. |
| [airsensor.ts](../server/src/geraete/airsensor.ts) | Luftmess-Sensor (Feinstaub PM2.5/PM10, Temperatur, Luftdruck). |
| [ccu.ts](../server/src/geraete/ccu.ts) | Smart-Home-Hub-Anbindung (Homematic CCU3, generisch für spätere Hubs wie HCU). |
| [evcc.ts](../server/src/geraete/evcc.ts) | Elektroauto-Ladung über evcc (https://evcc.io) via REST-API. Liest den Live-Zustand (/api/state) und steuert Lademodus und Ladelimit. Die Ladehistorie (/api/sessions) wird in Schritt 2 ergänzt. |
| [fuel.ts](../server/src/geraete/fuel.ts) | Spritpreise (Super E5, Super E10, Diesel) einer bestimmten Tankstelle über die Tankerkönig-API, die die amtlichen MTS-K-Daten (Markttransparenzstelle für Kraftstoffe) unter CC BY 4.0 bereitstellt. |
| [heishaControl.ts](../server/src/geraete/heishaControl.ts) | Schreibsteuerung für HeishaMon (Panasonic Aquarea). Kapselt alle SET-Befehle mit Wertebereich-Validierung und sendet sie über die HeishaMon-HTTP-Command-API (GET http://&lt;ip>/command?SetTopic=Wert). |
| [heishamon.ts](../server/src/geraete/heishamon.ts) | Katalog der HeishaMon-Datenpunkte (Panasonic Aquarea, H/J/K/L/M-Serie). Namen, Einheiten und Beschreibungen nach der offiziellen MQTT-Topics.md des HeishaMon-Projekts. |
| [hue.ts](../server/src/geraete/hue.ts) | Philips Hue – lokale CLIP-v2-API-Anbindung. |
| [marstek.ts](../server/src/geraete/marstek.ts) | Client für die lokale Marstek-API (Venus C/D/E u.a.). |
| [marstekCloud.ts](../server/src/geraete/marstekCloud.ts) | Marstek-Cloud-Registrierung eines emulierten CT-Geräts (CT002/CT003). |
| [marstekCt.ts](../server/src/geraete/marstekCt.ts) | UDP-Emulation eines Marstek CT002/CT003 Smart Meters. |
| [marstekModbus.ts](../server/src/geraete/marstekModbus.ts) | Marstek Venus – Anbindung per Modbus TCP (Monitoring + Ansteuerung). |
| [mitsubishiac.ts](../server/src/geraete/mitsubishiac.ts) | Mitsubishi-Klimaanlage über mitsubishi2MQTT (MQTT-basiert). |
| [pleos.ts](../server/src/geraete/pleos.ts) | Fahrzeugdaten von Hyundai/Kia/Genesis über die Pleos Vehicle Data API (gemäß EU Data Act, nur Europa). Der Endnutzer erzeugt im Pleos Playground einen "My Vehicle"-API-Key (clientId + clientSecret). |
| [prusa.ts](../server/src/geraete/prusa.ts) | Prusa 3D-Drucker über PrusaLink (lokale HTTP-API). |
| [securityspy.ts](../server/src/geraete/securityspy.ts) | SecuritySpy-Anbindung (Überwachungssoftware von Ben Software). |
| [shellyudp.ts](../server/src/geraete/shellyudp.ts) | UDP-Discovery-Responder für den emulierten Shelly Pro 3EM. |
| [smgw.ts](../server/src/geraete/smgw.ts) | Smart Meter Gateway (SMGW) – lokale HAN-Schnittstelle des Letztverbrauchers. |
| [vallox.ts](../server/src/geraete/vallox.ts) | Vallox-Lüftungsanlage über valloxesp (kotope) – MQTT-basiert. |
| [zendure.ts](../server/src/geraete/zendure.ts) | Steuerung von Zendure-SolarFlow-Speichern über die lokale MQTT-Properties-API. |

## server/src/geraete/bausteine

`server/src/geraete/bausteine`, 5 Dateien

| Datei | Aufgabe |
|---|---|
| [anbindung.ts](../server/src/geraete/bausteine/anbindung.ts) | Was die Anbindung eines Geräts im Server leisten muss: lesen und, wenn es etwas zu schalten gibt, schalten. |
| [anbindungen.ts](../server/src/geraete/bausteine/anbindungen.ts) | Zu jeder Beschreibung die Anbindung. Fehlt eine, meldet das die Typprüfung. |
| [bausteine.ts](../server/src/geraete/bausteine/bausteine.ts) | Lesen und Schalten aller Geräte, die als Baustein gebaut sind. Merkt sich den letzten Stand je Quelle. |
| [beschreibungen.ts](../server/src/geraete/bausteine/beschreibungen.ts) | Alle Geräte, die als Baustein gebaut sind. Ein neues Gerät kommt hier und in anbindungen.ts dazu. |
| [schnittstelle.ts](../server/src/geraete/bausteine/schnittstelle.ts) | Was ein Gerät mitbringen muss, damit FLUX es kennt. Jedes Gerät hat einen eigenen Ordner mit zwei Dateien: beschreibung.ts Name, Eingaben, Messpunkte und Befehle. Reine Angaben, die auch die Oberfläche liest. anbindung.ts Lesen und Schalten. |

## server/src/geraete/bausteine/klima

`server/src/geraete/bausteine/klima`, 2 Dateien

| Datei | Aufgabe |
|---|---|
| [anbindung.ts](../server/src/geraete/bausteine/klima/anbindung.ts) | Klimaanlage von Mitsubishi lesen und steuern. |
| [beschreibung.ts](../server/src/geraete/bausteine/klima/beschreibung.ts) | Klimaanlage von Mitsubishi über mitsubishi2MQTT. |

## server/src/geraete/bausteine/luftsensor

`server/src/geraete/bausteine/luftsensor`, 2 Dateien

| Datei | Aufgabe |
|---|---|
| [anbindung.ts](../server/src/geraete/bausteine/luftsensor/anbindung.ts) | Luftsensor lesen. |
| [beschreibung.ts](../server/src/geraete/bausteine/luftsensor/beschreibung.ts) | Luftsensor für Feinstaub, Temperatur und Luftdruck. |

## server/src/geraete/bausteine/prusa

`server/src/geraete/bausteine/prusa`, 2 Dateien

| Datei | Aufgabe |
|---|---|
| [anbindung.ts](../server/src/geraete/bausteine/prusa/anbindung.ts) | 3D-Drucker von Prusa lesen. |
| [beschreibung.ts](../server/src/geraete/bausteine/prusa/beschreibung.ts) | 3D-Drucker von Prusa über PrusaLink. |

## server/src/geraete/bausteine/sauger

`server/src/geraete/bausteine/sauger`, 2 Dateien

| Datei | Aufgabe |
|---|---|
| [anbindung.ts](../server/src/geraete/bausteine/sauger/anbindung.ts) | Saugroboter lesen, gleich welcher Anbindung. Gefahren wird über Aufträge, siehe server/src/sauger. |
| [beschreibung.ts](../server/src/geraete/bausteine/sauger/beschreibung.ts) | Saugroboter von Mova und Dreame über die Cloud des Herstellers, andere über Valetudo. Hauskarte, Aufträge und Wochenplan liegen in server/src/sauger, sie gehen über Messen und Schalten hinaus. |

## server/src/geraete/bausteine/vallox

`server/src/geraete/bausteine/vallox`, 2 Dateien

| Datei | Aufgabe |
|---|---|
| [anbindung.ts](../server/src/geraete/bausteine/vallox/anbindung.ts) | Lüftungsanlage Vallox lesen und steuern. |
| [beschreibung.ts](../server/src/geraete/bausteine/vallox/beschreibung.ts) | Lüftungsanlage Vallox über valloxesp (MQTT). |

## server/src/geraete/bausteine/wled

`server/src/geraete/bausteine/wled`, 2 Dateien

| Datei | Aufgabe |
|---|---|
| [anbindung.ts](../server/src/geraete/bausteine/wled/anbindung.ts) | LED-Streifen mit WLED lesen und schalten, über dessen JSON-Schnittstelle (https://kno.wled.ge/interfaces/json-api). |
| [beschreibung.ts](../server/src/geraete/bausteine/wled/beschreibung.ts) | Lichtsteuerung WLED für LED-Streifen. |

## Server: Home Assistant

`server/src/homeassistant`, 10 Dateien

| Datei | Aufgabe |
|---|---|
| [app.ts](../server/src/homeassistant/app.ts) | FLUX als App in Home Assistant (früher „Add-on“). Dieses Modul kümmert sich um alles, was dort anders ist als im gewöhnlichen Container: |
| [bedienung.ts](../server/src/homeassistant/bedienung.ts) | Was Home Assistant in FLUX bedienen darf. |
| [eingang.ts](../server/src/homeassistant/eingang.ts) | Sensoren und Schalter aus Home Assistant als Quellen nutzen (WebSocket-Schnittstelle). |
| [energie.ts](../server/src/homeassistant/energie.ts) | Die Zuordnung aus dem Energie-Dashboard von Home Assistant in Quellen übersetzen. |
| [ergaenzung.ts](../server/src/homeassistant/ergaenzung.ts) | Fehlende Größen bei Geräten aus Home Assistant ergänzen. |
| [geraete.ts](../server/src/homeassistant/geraete.ts) | Welche Geräte und Werte Home Assistant von FLUX bekommt. |
| [geraetearten.ts](../server/src/homeassistant/geraetearten.ts) | Wärmepumpe, Wallbox und Auto aus Home Assistant. |
| [hausgeraete.ts](../server/src/homeassistant/hausgeraete.ts) | Licht, Rollläden, Kontakte, Bewegung, Schalter und Raumklima aus Home Assistant. |
| [historie.ts](../server/src/homeassistant/historie.ts) | Vergangene Werte aus Home Assistant übernehmen. |
| [homeassistant.ts](../server/src/homeassistant/homeassistant.ts) | Anbindung an Home Assistant über MQTT. FLUX meldet sich dort selbst an (Discovery): ein Gerät für das Haus, dazu je PV-Anlage, Speicher, Verbraucher und Wärmepumpe eines. Bedienen lässt sich FLUX darüber nur, soweit es einzeln freigegeben ist. |

## Server: Mobilität

`server/src/mobilitaet`, 3 Dateien

| Datei | Aufgabe |
|---|---|
| [ladeplaner.ts](../server/src/mobilitaet/ladeplaner.ts) | Ladeplaner-Backend: loest den Ladeplaner-MILP mit dem bereits in FLUX eingesetzten HiGHS-Solver und haelt die Benutzereinstellungen (Szenarien) in der settings-Tabelle vor. |
| [ladeplanerCore.ts](../server/src/mobilitaet/ladeplanerCore.ts) | Optimierungskern des Ladeplaners (MILP). |
| [ladevorgaenge.ts](../server/src/mobilitaet/ladevorgaenge.ts) | Ladevorgänge zu Hause. evcc führt selbst Buch. Bei einer Wallbox aus Home Assistant leitet FLUX sie aus den Viertelstundenwerten ab, auch für übernommene vergangene Werte. |

## Server: HTTP und MQTT

`server/src/netzwerk`, 6 Dateien

| Datei | Aufgabe |
|---|---|
| [httpClient.ts](../server/src/netzwerk/httpClient.ts) | HTTP-Client für LAN-Geräte (Shelly, OpenDTU, Tasmota, …). |
| [mqttClient.ts](../server/src/netzwerk/mqttClient.ts) | MQTT-Anbindung für Quellen und Senken: Verbindungen bündeln, Topics abonnieren, zuletzt empfangene Werte vorhalten und Nachrichten senden. |
| [mqttExtClient.ts](../server/src/netzwerk/mqttExtClient.ts) | MQTT-Client für EXTERNE Broker. |
| [mqttIntern.ts](../server/src/netzwerk/mqttIntern.ts) | FLUX hängt für manche Senken als Gerät am eigenen MQTT-Broker. Dieser Zugang gilt nur für den laufenden Betrieb und steht nirgends. |
| [mqttZugang.ts](../server/src/netzwerk/mqttZugang.ts) | Anmeldung am eingebauten MQTT-Broker. |
| [mqttbroker.ts](../server/src/netzwerk/mqttbroker.ts) | Eingebauter MQTT-Broker (Aedes), der im FLUX-Serverprozess läuft. |

## Server: Nutzer und Nachrichten

`server/src/nutzer`, 6 Dateien

| Datei | Aufgabe |
|---|---|
| [auth.ts](../server/src/nutzer/auth.ts) | Zugriffsschutz: Nutzer mit eigenem Passwort, Sitzungen je Gerät (Cookie) und Zugangsschlüssel für Programme. Neue Installationen beginnen mit einem Startpasswort, das sofort zu ändern ist. Ältere ohne Passwort bleiben offen, bis jemand eines festlegt. |
| [kacheln.ts](../server/src/nutzer/kacheln.ts) | Kacheln der Gesamtansicht, je Person. Es gibt eine gemeinsame Vorlage. Wer nichts geändert hat, sieht sie. Mit der ersten Änderung entsteht eine eigene Kopie, ab dann wirken Änderungen an der Vorlage für diese Person nicht mehr. |
| [nachrichten.ts](../server/src/nutzer/nachrichten.ts) | Wer bekommt welche Push-Nachricht? Jede Meldung gehört zu einem Kanal, zum Beispiel „Netzsteuerung“. Jeder Nutzer wählt Kanäle aus und kann darin einzelne Meldungen ausnehmen oder dazunehmen. Kommt eine neue Meldung in einen gewählten Kanal, erhält er sie mit. |
| [notify.ts](../server/src/nutzer/notify.ts) | Push-Benachrichtigungen via ntfy (https://ntfy.sh). |
| [passwort.ts](../server/src/nutzer/passwort.ts) | Prüfwerte für Passwörter. Bewusst ohne Datenbank, damit auch passwortReset.ts sie nutzen kann. |
| [rechte.ts](../server/src/nutzer/rechte.ts) | Was darf wer? Drei Stufen, dazu drei Bereiche, die eigens freizugeben sind. |

## Server: Abfrage und Bilanz

`server/src/poller`, 12 Dateien

| Datei | Aufgabe |
|---|---|
| [ladung.ts](../server/src/poller/ladung.ts) | Lädt ein Speicher über das Hausnetz, kommt der Strom aus der Sonne oder aus dem öffentlichen Netz. Der Zähler am Speicher unterscheidet das nicht. Für die Pfeile der Gesamtansicht teilt FLUX die Ladung hier auf. |
| [messwerte.ts](../server/src/poller/messwerte.ts) | Zuletzt gelesene Messwerte je Quelle und ob sie noch frisch sind. |
| [preise.ts](../server/src/poller/preise.ts) | Aktueller Strompreis. |
| [pruefung.ts](../server/src/poller/pruefung.ts) | Alle 30 Sekunden nachsehen, ob Quellen liefern und die Umgebung von FLUX in Ordnung ist. Auffälligkeiten gehen in die Störungsliste und verschwinden dort von selbst. |
| [regelwerk.ts](../server/src/poller/regelwerk.ts) | Automatisierungsregeln mit aktuellen Werten versorgen, Drosselungen erkennen. |
| [senken.ts](../server/src/poller/senken.ts) | Ausgabewerte für andere Geräte berechnen und die Regelung der Speicher ansteuern. |
| [tageswerte.ts](../server/src/poller/tageswerte.ts) | Messwerte zu Leistungen und Tageswerten zusammenrechnen, Tageswechsel. |
| [takt.ts](../server/src/poller/takt.ts) | Quellen im Takt abfragen und alles Weitere anstoßen. |
| [uebersicht.ts](../server/src/poller/uebersicht.ts) | Zustand für Oberfläche und Diagnose zusammenstellen. |
| [viertelstunden.ts](../server/src/poller/viertelstunden.ts) | Zählerstände zu Viertelstundenwerten verrechnen. |
| [wasser.ts](../server/src/poller/wasser.ts) | Wasserzähler auswerten. |
| [zustand.ts](../server/src/poller/zustand.ts) | Gemeinsamer Zustand: aktuelle Werte, Tageswerte, Einstellungen, Verbindungen und Ausgabewerte. |

## Server: Quellen und Zuordnung

`server/src/quellen`, 4 Dateien

| Datei | Aufgabe |
|---|---|
| [fetcher.ts](../server/src/quellen/fetcher.ts) | Liest die Werte einer Quelle, gleich welcher Art: REST, MQTT, Modbus, Home Assistant und die Anbindungen mit eigenem Protokoll. Jede Art liefert dieselben Felder (readSource). |
| [sources.ts](../server/src/quellen/sources.ts) | Datengetriebenes Quellen-Modell. |
| [switch.ts](../server/src/quellen/switch.ts) | Schalten von Shelly-Relais-Ausgängen (für Automatisierungsregeln). |
| [zuordnung.ts](../server/src/quellen/zuordnung.ts) | Zuordnung: Welcher Messwert ist was? |

## Server: Regeln und Urlaub

`server/src/regeln`, 5 Dateien

| Datei | Aufgabe |
|---|---|
| [ausloeser.ts](../server/src/regeln/ausloeser.ts) | Regeln von außen starten oder beenden, für Taster, Kurzbefehle und andere Systeme. Es gibt zwei Wege: |
| [formula.ts](../server/src/regeln/formula.ts) | Kleiner, sicherer Ausdrucks-Evaluator für benutzerdefinierte Senken-Formeln. |
| [rules.ts](../server/src/regeln/rules.ts) | Automatisierungsregel-Engine. |
| [urlaub.ts](../server/src/regeln/urlaub.ts) | Urlaubsmodus: von Hand oder nach Plan, mit oder ohne Ende, auf Wunsch zur Uhrzeit. Solange er läuft, meldet die Anomalie-Erkennung, wenn sich zu Hause etwas tut (Detektor „urlaub“ in anomaly.ts, dort liegen auch die Einstellungen). |
| [urlaubMelder.ts](../server/src/regeln/urlaubMelder.ts) | Verbindet Regeln und Urlaubsmodus, ohne dass sich die beiden Module gegenseitig laden müssen. |

## Server: Schnittstellen

`server/src/routen`, 24 Dateien

| Datei | Aufgabe |
|---|---|
| [anlage.ts](../server/src/routen/anlage.ts) | Schnittstelle zum Anlagenmodell. |
| [auswertung.ts](../server/src/routen/auswertung.ts) | Schnittstellen für Verlauf, Viertelstunden, CO₂-Bilanz, Rückblick und Wasser. |
| [daten.ts](../server/src/routen/daten.ts) | Schnittstellen zum Sichern, Einlesen und Ansehen von Einstellungen und Messwerten. |
| [energiemanagement.ts](../server/src/routen/energiemanagement.ts) | Schnittstellen für Vorgaben des Netzbetreibers (§ 14a, § 9), Anomalien und externe Energiemanager. |
| [fahrplan.ts](../server/src/routen/fahrplan.ts) | Schnittstellen und Berechnung für den Fahrplan der Wärmepumpe. |
| [gemeinsam.ts](../server/src/routen/gemeinsam.ts) | Kleine Helfer, die mehrere Schnittstellen brauchen. |
| [geraete.ts](../server/src/routen/geraete.ts) | Schnittstellen für Geräte: Wallbox, Fahrzeug, Lüftung, Klima, MQTT, Smart Meter Gateway und weitere. |
| [oberflaeche.ts](../server/src/routen/oberflaeche.ts) | Schnittstellen für Menü und Kacheln. |
| [photovoltaik.ts](../server/src/routen/photovoltaik.ts) | Schnittstellen für PV-Anlagen, Prognose, Wetter und Ladeplaner. |
| [preise.ts](../server/src/routen/preise.ts) | Schnittstellen für Kosten, Tarife, Börsenpreise und Energy Sharing. |
| [profile.ts](../server/src/routen/profile.ts) | Schnittstellen für Lastprofile. |
| [prognosedaten.ts](../server/src/routen/prognosedaten.ts) | Wetter-, PV- und CO₂-Prognose für den Fahrplan bereithalten und daraus lernen. |
| [quellen.ts](../server/src/routen/quellen.ts) | Schnittstellen für Messquellen, Räume und Schalter. |
| [regeln.ts](../server/src/routen/regeln.ts) | Schnittstellen für Regeln, Benachrichtigungen und externe Auslöser. |
| [sauger.ts](../server/src/routen/sauger.ts) | Schnittstellen der Saugroboter: Zustand, Karte, Reinigung, Aufträge, Wochenplan, Statistik. |
| [senken.ts](../server/src/routen/senken.ts) | Schnittstellen für Ausgabewerte, die andere Geräte abholen (zum Beispiel als nachgebildeter Shelly). |
| [sicherheit.ts](../server/src/routen/sicherheit.ts) | Schnittstellen für Zugang, Homematic-Geräte und Kameras. |
| [speicher.ts](../server/src/routen/speicher.ts) | Schnittstellen für Batteriespeicher. |
| [system.ts](../server/src/routen/system.ts) | Schnittstellen für Zustand, Version, Updates und Protokoll. |
| [systeme.ts](../server/src/routen/systeme.ts) | Schnittstellen zu anderen Hauszentralen: Home Assistant, ioBroker und openHAB. Passwörter und Token werden nie zurückgegeben. |
| [verbrauch.ts](../server/src/routen/verbrauch.ts) | Schnittstellen für den Verbrauch einzelner Geräte und Räume. |
| [waerme.ts](../server/src/routen/waerme.ts) | Schnittstellen für Brennstoffe und Wärmebilanz. |
| [waermepumpe.ts](../server/src/routen/waermepumpe.ts) | Schnittstellen für Wärmepumpe und Warmwasser. |
| [zaehler.ts](../server/src/routen/zaehler.ts) | Schnittstellen zum Verwalten der Strom-, Gas- und Wasserzähler und zum Eintragen eines Zählerwechsels. |

## Server: Saugroboter

`server/src/sauger`, 8 Dateien

| Datei | Aufgabe |
|---|---|
| [antrieb.ts](../server/src/sauger/antrieb.ts) | Was jeder Saugroboter können muss, gleich von welchem Hersteller. Seite, Wochenplan, Karte und Statistik arbeiten nur mit dieser Form. Ein weiterer Hersteller braucht eine Klasse wie in dreame.ts oder valetudo.ts und eine Zeile in sauger.ts. |
| [auftraege.ts](../server/src/sauger/auftraege.ts) | Reinigungsaufträge und Wochenplan der Saugroboter. Aufträge nennen Räume des Hauses. Welcher Roboter fährt, ergibt sich aus der bestätigten Zuordnung seiner Karte, ein Auftrag über zwei Geschosse geht deshalb an zwei Roboter. |
| [cloud.ts](../server/src/sauger/cloud.ts) | Zugang zur Cloud von Dreame und Mova: Anmeldung, Geräteliste, Messwerte, Befehle, Reinigungsverlauf und Kartendateien. Der Roboter hat keine offene Schnittstelle im Heimnetz, deshalb führt der Weg über den Hersteller. |
| [dreame.ts](../server/src/sauger/dreame.ts) | Saugroboter von Dreame und Mova über die Cloud des Herstellers. Nummern und Bedeutung der Werte stehen in protokoll.ts. |
| [karte.ts](../server/src/sauger/karte.ts) | Gespeicherte und laufende Karte eines Saugroboters lesen. Der Roboter zählt in Millimetern, x nach rechts und y nach oben. Aufbau der Dateien nach github.com/Tasshack/dreame-vacuum (MIT, Copyright (c) 2022 Tasshack). |
| [protokoll.ts](../server/src/sauger/protokoll.ts) | Saugroboter von Dreame und Mova: Nummern der Messwerte und Befehle (MIOT, „siid.piid“) und ihre Bedeutung auf Deutsch. |
| [sauger.ts](../server/src/sauger/sauger.ts) | Saugroboter abfragen und steuern: Zustand, Karte, Start einer Reinigung, Warteschlange, Wochenplan und Aufzeichnung der Fahrten. |
| [valetudo.ts](../server/src/sauger/valetudo.ts) | Saugroboter mit Valetudo, der freien Software, die die Cloud des Herstellers ersetzt (valetudo.cloud). FLUX spricht im Heimnetz direkt mit dem Roboter, gleich welcher Marke er ist. Was er kann, nennt er selbst („Capabilities“), danach richtet sich FLUX. |

## Server: Strom

`server/src/strom`, 15 Dateien

| Datei | Aufgabe |
|---|---|
| [boersenstatistik.ts](../server/src/strom/boersenstatistik.ts) | Statistik zum dynamischen Börsenstrompreis, insbesondere zu negativen Preisen. Alle Kennzahlen werden selbstständig aus den gespeicherten Spotpreisen (Tabelle spotpreise, in ct/kWh) berechnet – keine Abfrage externer Seiten. |
| [co2.ts](../server/src/strom/co2.ts) | CO₂-Intensität des deutschen Netzstroms über die ENTSO-E Transparency Platform. Ruft die "Actual generation per production type" (documentType A75) ab und berechnet daraus die momentane CO₂-Intensität (g/kWh) gewichtet nach dem Anteil der Energieträger. |
| [costs.ts](../server/src/strom/costs.ts) | Viertelstundengenaue Berechnung der Bezugskosten und der Einspeisevergütung. Wird on-the-fly aus den gespeicherten Viertelstundenwerten und den Spotpreisen gerechnet – es werden keine Tageskosten mehr persistiert. |
| [ctBalancer.ts](../server/src/strom/ctBalancer.ts) | Multi-Speicher-Balancer für die CT002/CT003-Emulation. |
| [eebus.ts](../server/src/strom/eebus.ts) | EEBUS-Anbindung (Empfang von Steuerbefehlen einer Steuerbox). |
| [emu.ts](../server/src/strom/emu.ts) | Simulator für die repräsentativen BDEW-Standardlastprofile (gültig ab 2025): H25 = Haushalt, G25 = Gewerbe allgemein, L25 = Landwirtschaft, P25, S25 – jeweils aus der BDEW-Tabelle "Repräsentative Profile", normiert auf 1 Mio kWh Jahresverbrauch. |
| [extHems.ts](../server/src/strom/extHems.ts) | Datenbereitstellung für externe HEMS (sinkRole "extHems"). |
| [lpcMonitor.ts](../server/src/strom/lpcMonitor.ts) | §14a-Überwachung (LPC – Limitation of Power Consumption). |
| [lppControl.ts](../server/src/strom/lppControl.ts) | Umsetzung der §9-Einspeisedrosselung (EEBUS-LPP) als Live-Regelung über mehrere Wechselrichter (Growatt-Stick mit OpenInverterGateway und/oder Hoymiles-Mikrowechselrichter über OpenDTU). |
| [periods.ts](../server/src/strom/periods.ts) | Zeitversionierte Kostenperioden. |
| [pvanlagen.ts](../server/src/strom/pvanlagen.ts) | PV-Anlagendaten und Ertragsprognose. |
| [sharing.ts](../server/src/strom/sharing.ts) | Energy-Sharing-Analyse nach §42c. Verteilt die eigene Netzeinspeisung je Viertelstunde auf die Abnehmer (externe Haushalte). Jeder Abnehmer ist einer grid42c-Quelle zugeordnet, aus deren 15-Min-Bezug sich sein Verbrauch ergibt. |
| [speicherWirkungsgrad.ts](../server/src/strom/speicherWirkungsgrad.ts) | Gemessener Gesamtwirkungsgrad (Entladung / Ladung, wechselstromseitig) der AC-Speicher. Grundlage sind dieselben Viertelstundenwerte wie bei der Verlustauswertung auf der Speicher-Seite. |
| [spotprices.ts](../server/src/strom/spotprices.ts) | Abruf der Day-Ahead-Spotpreise (EPEX, Marktzone DE-LU) über die frei nutzbare Energy-Charts-API des Fraunhofer ISE. Die API liefert die EPEX-Preise als JSON; wir rechnen EUR/MWh -> ct/kWh (Faktor 1/10). |
| [zaehler.ts](../server/src/strom/zaehler.ts) | Zähler verwalten und Zählerwechsel überstehen. |

## Server: andere Systeme

`server/src/systeme`, 6 Dateien

| Datei | Aufgabe |
|---|---|
| [abfrage.ts](../server/src/systeme/abfrage.ts) | Hält die Werte von ioBroker oder openHAB aktuell: einmal alles lesen, danach alle paar Sekunden nachfragen. Was die beiden unterscheidet, steht in iobroker.ts und openhab.ts. |
| [ausgang.ts](../server/src/systeme/ausgang.ts) | Werte von FLUX an ioBroker und openHAB senden und freigegebene Befehle von dort annehmen. |
| [iobroker.ts](../server/src/systeme/iobroker.ts) | Werte aus ioBroker lesen und dort schalten, über den Adapter „REST-API“ (iobroker.rest-api, Port 8093). |
| [openhab.ts](../server/src/systeme/openhab.ts) | Items aus openHAB lesen und dort schalten, über die eingebaute REST-Schnittstelle (Port 8080). |
| [zugang.ts](../server/src/systeme/zugang.ts) | Zugangsdaten zu ioBroker und openHAB und ein kleiner HTTP-Zugriff dafür. |
| [zugriff.ts](../server/src/systeme/zugriff.ts) | Gemeinsamer Zugriff auf Werte anderer Hauszentralen, gleich ob Home Assistant, ioBroker oder openHAB. |

## Server: Wärme

`server/src/waerme`, 19 Dateien

| Datei | Aufgabe |
|---|---|
| [abkuehlung.ts](../server/src/waerme/abkuehlung.ts) | Thermische Zeitkonstante τ des Gebäudes aus Abkühlkurven. |
| [brennstoff.ts](../server/src/waerme/brennstoff.ts) | Brennstoffe und Fernwärme: Was wird verbraucht, was kostet es, wie viel ist noch da? Gespeichert wird die gemessene Menge (m³, l, kg, kWh). |
| [fahrplanOpt.ts](../server/src/waerme/fahrplanOpt.ts) | Multikriterielle Fahrplanoptimierung für die Wärmepumpe (Stufe 1). |
| [hauswaerme.ts](../server/src/waerme/hauswaerme.ts) | Heizwärme des ganzen Hauses je Tag, aus allen Erzeugern zusammen: Wärmepumpen, Gas, Öl, Pellets und andere Brennstoffe, Fernwärme, BHKW und elektrische Direktheizung. Daraus ergibt sich der gemessene Verlustwert, siehe hauswerte.ts. |
| [hauswerte.ts](../server/src/waerme/hauswerte.ts) | Kennwerte des Hauses, eine Quelle für alle Seiten: Verlustwert, Heizgrenze, Wärmespeicherung und Sonne durch die Fenster. Grundlage sind Gebäude & Anlagen und die gemessene Heizwärme. Eigene Annahmen auf einzelnen Seiten soll es nicht geben. |
| [raeume.ts](../server/src/waerme/raeume.ts) | Beheizte Räume aus den Thermostaten der Zentralen (Quellen mit der Rolle "ccuHub"). Ob sie von Homematic oder aus Home Assistant kommen, spielt hier keine Rolle mehr. |
| [raumverlauf.ts](../server/src/waerme/raumverlauf.ts) | Wie warm waren die Räume an den kältesten Tagen? Vergleich zur berechneten Heizlast, aus aufgezeichneten Werten. |
| [solarwaerme.ts](../server/src/waerme/solarwaerme.ts) | Wärme der Solarthermie ohne Wärmemengenzähler, geschätzt aus dem Warmwasserspeicher: Läuft die Solarpumpe, stammt der Zuwachs der gespeicherten Wärme von der Sonne. Dazu kommt, was der Speicher in dieser Zeit an den Raum verliert. |
| [steuerempfehlung.ts](../server/src/waerme/steuerempfehlung.ts) | Steuerungsempfehlung für die Wärmepumpe: Aus der Außentemperatur-Prognose wird über eine lineare Regression der Tagesstrombedarf (kWh) und daraus – geteilt durch die elektrische Leistungsgrenze – die nötige Laufzeit abgeleitet. |
| [thermostatSoll.ts](../server/src/waerme/thermostatSoll.ts) | Solltemperaturen der Thermostate für die Heizlast. Gemerkt wird je Raum und Tag der höchste Sollwert, denn nachts und bei offenem Fenster stellen Thermostate herunter. Es zählt der Median der letzten Tage, ein einzelner heißer Abend verschiebt nichts. |
| [verlustwert.ts](../server/src/waerme/verlustwert.ts) | Was sagt die gelieferte Heizwärme über das Haus? Reine Rechnung, ohne Datenbank. |
| [vorlaufMessung.ts](../server/src/waerme/vorlaufMessung.ts) | Welchen Vorlauf liefert die Wärmepumpe wirklich? Manche Modelle halten ihren Sollwert nicht genau, eine Panasonic läuft zum Beispiel rund 1 K darüber. Ausgewertet wird das Heizen im eingeschwungenen Zustand, ohne Warmwasser und Abtauung. |
| [waermebilanz.ts](../server/src/waerme/waermebilanz.ts) | Wärmebilanz: Wer hat wie viel Wärme geliefert, und was hat sie gekostet? Hier kommen Brennstoffe und elektrische Erzeuger zusammen. Verglichen werden nur Wärme, Euro und CO₂, nie Gas-Kilowattstunden mit Strom-Kilowattstunden. |
| [warmwasser.ts](../server/src/waerme/warmwasser.ts) | Warmwasserspeicher und Warmwassererzeuger: Was gibt es in diesem Haus, und wie wird daraus Wärme berechnet? Alle Seiten (Warmwasser, Rückblick, Liveansicht) fragen hier nach. |
| [wpGeraet.ts](../server/src/waerme/wpGeraet.ts) | Welche Wärmepumpe ist gemeint? Auswertungen gibt es für alle. Steuern kann FLUX genau eine, und zwar über HeishaMon: Fahrplan, Warmwasser-Boost, Profile und Regeln gelten für dieses Gerät. |
| [wpScheduler.ts](../server/src/waerme/wpScheduler.ts) | Wochen-Fahrplan-Scheduler für die Wärmepumpe. FLUX fährt den Fahrplan selbst ab: Ein minütlicher Takt prüft, ob der Schaltzeitpunkt eines Eintrags für den heutigen Wochentag gerade erreicht wurde, und sendet dann dessen SET-Aktionen an HeishaMon. |
| [wpkpi.ts](../server/src/waerme/wpkpi.ts) | Wärmepumpen-Kennzahlen (KPI). |
| [wwBoost.ts](../server/src/waerme/wwBoost.ts) | Einmaliger Warmwasser-Boost: startet on-demand einen zusätzlichen Warmwasser-Zyklus mit wählbarer Zieltemperatur und schaltet die Wärmepumpe danach automatisch in den zuvor aktiven Betriebsmodus zurück. |
| [wwkpi.ts](../server/src/waerme/wwkpi.ts) | Kennzahlen der Warmwassererzeugung: an wie vielen Tagen lief welcher Erzeuger, wie viel Strom brauchte er und wie viel Wärme lieferte er. Welche Erzeuger es gibt, steht in warmwasser.ts. |

## Oberfläche

`web/src`, 6 Dateien

| Datei | Aufgabe |
|---|---|
| [App.tsx](../web/src/App.tsx) | Rahmen der Oberfläche: Menü, Kopfzeile, untere Leiste und die Zuordnung von Adresse zu Seite. |
| [clipper-lib.d.ts](../web/src/clipper-lib.d.ts) | Typen für clipper-lib, soweit das 3D-Modell sie braucht. Das Paket bringt selbst keine mit. |
| [dateien.d.ts](../web/src/dateien.d.ts) | Typen für Dateien, die kein TypeScript sind: Stilvorlagen und was per „?url“ nur als Adresse eingebunden wird. |
| [main.tsx](../web/src/main.tsx) | Einstiegspunkt der Oberfläche. |
| [svg.d.ts](../web/src/svg.d.ts) | Typen für eingebundene Bilder. |
| [types.ts](../web/src/types.ts) | Gemeinsame Typen – werden von Backend und (kopiert) Frontend genutzt. |

## Oberfläche: Gebäude und Anlagen

`web/src/anlage`, 26 Dateien

| Datei | Aufgabe |
|---|---|
| [AnlageGrundriss.tsx](../web/src/anlage/AnlageGrundriss.tsx) | Grundriss zeichnen: je Geschoss die Räume als Rechtecke oder Vielecke, auf Wunsch über dem Bauplan als Hintergrund. Daraus entstehen auf Wunsch die Außenflächen der Räume. |
| [AnlageHaus.tsx](../web/src/anlage/AnlageHaus.tsx) | Das Gebäude selbst: Standort, Bauart und Größe. Steht in der Abfrage, auf der Übersicht und in Kurzform in den Ersten Schritten. |
| [AnlageHaus3D.tsx](../web/src/anlage/AnlageHaus3D.tsx) | Karte mit dem 3D-Modell des Hauses. Daneben steht, was dafür noch fehlt oder angenommen ist, mit dem Weg dorthin. Die Angaben zum Dach werden nur für dieses Bild gebraucht und deshalb hier abgefragt. |
| [AnlageHuelle.tsx](../web/src/anlage/AnlageHuelle.tsx) | Gebäudehülle erfassen: Aufbauten für das ganze Haus und Außenflächen je Raum. Gerechnet wird damit auf der Seite „Heizlast“. |
| [AnlageMesswerte.tsx](../web/src/anlage/AnlageMesswerte.tsx) | Quellen und aktuelle Werte für die Seite „Anlage“. |
| [AnlagePage.tsx](../web/src/anlage/AnlagePage.tsx) | Wie ist das Haus gebaut, was steht darin, und wie ist es verbunden? Alles, was fest ist: Gebäude, Räume, Technik. Drei Bereiche, jeder mit eigener Übersicht und wenigen Schritten: das Gebäude, alles mit Wärme und Wasser, alles mit Strom. |
| [AnlagePv.tsx](../web/src/anlage/AnlagePv.tsx) | Technische Daten der PV-Anlagen: Modulstränge mit Größe, Ausrichtung und Neigung. Daraus entsteht die Ertragsprognose. |
| [AnlageRaeume.tsx](../web/src/anlage/AnlageRaeume.tsx) | Welche Räume werden beheizt oder gekühlt? Zur Wahl steht, was FLUX schon kennt: die eigene Raumliste und die Räume der Zentralen mit ihren Thermostaten und Fühlern. |
| [AnlageSpeicher.tsx](../web/src/anlage/AnlageSpeicher.tsx) | Maße des Wärmespeichers: Volumen, Höhe der Fühler und Einbauhöhe des Heizstabs. Daraus folgt, wie viel Wärme im Speicher steckt und welchen Teil des Wassers der Heizstab erwärmt. |
| [AnlageTeile.tsx](../web/src/anlage/AnlageTeile.tsx) | Eingaben zum Anlagenmodell: Ankreuzen, Bilder für den Speicher und das Formular eines Bausteins. |
| [AnlagenSchema.tsx](../web/src/anlage/AnlagenSchema.tsx) | Zeichnet das Bild aus anlage/schema.ts. Ein Haus bekommt hier keine eigene Behandlung. |
| [GrundrissBedienung.tsx](../web/src/anlage/GrundrissBedienung.tsx) | Bedienelemente rund um den Grundriss: Werkzeuge, Arbeitsschritte, Maße des gewählten Raums und die Übernahme in die Heizlast. |
| [GrundrissZeichnung.tsx](../web/src/anlage/GrundrissZeichnung.tsx) | Die Zeichnung eines Geschosses mit Räumen, Wänden, Maßen und Griffen. Bewegungen verarbeitet AnlageGrundriss.tsx. |
| [Haus3D.tsx](../web/src/anlage/Haus3D.tsx) | Zeichnet das Modell aus anlage/modell3d.ts mit three.js. Wird erst geladen, wenn jemand das 3D-Modell öffnet. Ziehen dreht das Haus, zwei Finger oder die Knöpfe zoomen, Pfeiltasten gehen auch. |
| [HausAnsichten.tsx](../web/src/anlage/HausAnsichten.tsx) | Grundriss und 3D-Modell an einer Stelle, oben umschaltbar. Im Schritt „Grundriss“ lässt sich der Plan bearbeiten, in der Übersicht des Gebäudes wird er nur gezeigt. |
| [SchemaPage.tsx](../web/src/anlage/SchemaPage.tsx) | Die ganze Wärme- oder Stromseite des Hauses mit aktuellen Werten, gezeichnet aus dem Anlagenmodell. Zu jedem Gerät die Seiten, die es dafür gibt. Angeboten wird nur, was auch im Menü stehen könnte. |
| [StandortBlock.tsx](../web/src/anlage/StandortBlock.tsx) | Standort des Hauses, wählbar per Karte oder Adresssuche (OpenStreetMap). Grundlage der Ertragsprognose und Ersatz für die Wetterquelle. |
| [anlageStand.tsx](../web/src/anlage/anlageStand.tsx) | Anlagenmodell laden und jede Änderung sofort speichern. |
| [bauplan.ts](../web/src/anlage/bauplan.ts) | Bauplan für den Grundriss einlesen: Foto, Scan oder PDF. Verkleinert wird im Browser, das Bild liegt danach nur auf dem eigenen Server. |
| [fluss.ts](../web/src/anlage/fluss.ts) | Vom Zustand der Geräte zu den Leitungen: Wo fließt gerade etwas, und in welche Richtung? Eine Leitung gilt nur dann als aktiv, wenn das aus Messwerten folgt. |
| [grundrissAktionen.ts](../web/src/anlage/grundrissAktionen.ts) | Was sich auf dem Grundriss tun lässt: Räume ziehen und anlegen, den Bauplan einpassen, Außenflächen übernehmen. |
| [heizkoerper.ts](../web/src/anlage/heizkoerper.ts) | Normwärmeleistung eines Heizkörpers aus seinen Maßen, bei 75/65/20 °C. Ein Richtwert für alle, die kein Datenblatt haben. Diese Datei importiert nichts, test/heizkoerper.test.ts prüft sie. |
| [messstellen.ts](../web/src/anlage/messstellen.ts) | Messstellen: Welche Werte gehören zu einem Gerät der Anlage, wofür braucht FLUX sie, und woher kommen sie? |
| [modell3d.ts](../web/src/anlage/modell3d.ts) | Aus Grundriss, Raumhöhen, Fenstern und Dachangaben wird ein räumliches Modell des Hauses. Hier entsteht nur die Geometrie, gezeichnet wird sie in Haus3D.tsx. Was fehlt oder angenommen ist, steht in `hinweise`, damit niemand eine Annahme für eine Messung hält. |
| [schema.ts](../web/src/anlage/schema.ts) | Vom Anlagenmodell zum Bild: Spalten, Reihenfolge und Leitungswege nach festen Regeln, für jedes Haus dieselben. Hier wird nur gerechnet, gezeichnet wird in AnlagenSchema.tsx. |
| [schrittstand.ts](../web/src/anlage/schrittstand.ts) | Was fehlt in den Schritten Haus, Räume und Grundriss noch? „Weiß ich nicht“ gilt als beantwortet. |

## Oberfläche: Auswertungen

`web/src/auswertung`, 5 Dateien

| Datei | Aufgabe |
|---|---|
| [AnomaliePage.tsx](../web/src/auswertung/AnomaliePage.tsx) | Seite „Anomalien“: welche Auffälligkeiten geprüft werden, mit welchen Schwellen, und was zuletzt gefunden wurde. |
| [HistorischesWetter.tsx](../web/src/auswertung/HistorischesWetter.tsx) | Aufgezeichnetes Wetter eines Tages. |
| [RueckblickPage.tsx](../web/src/auswertung/RueckblickPage.tsx) | Seite „Rückblick“: Energiebilanz und besondere Werte eines Monats oder Jahres. |
| [RueckblickWaerme.tsx](../web/src/auswertung/RueckblickWaerme.tsx) | Rückblick mit Brennstoffen: Woher kam die Wärme, und was hat Energie insgesamt gekostet? Die Herkunft der Wärme erscheint bei mehreren Erzeugern, die Gesamtkosten nur mit Brennstoffzähler. Sonst stünden dort die Stromkosten. |
| [WetterPage.tsx](../web/src/auswertung/WetterPage.tsx) | Seite „Wetter“: aktuelles Wetter, Vorhersage und aufgezeichnete Tage. |

## Oberfläche: Betrieb

`web/src/betrieb`, 9 Dateien

| Datei | Aufgabe |
|---|---|
| [DatenverwaltungPage.tsx](../web/src/betrieb/DatenverwaltungPage.tsx) | Gespeicherte Messdaten ansehen und löschen. Ein Tag gilt als vollständig, wenn alle Viertelstunden vorliegen (92 bei der Umstellung auf Sommerzeit, sonst 96). |
| [DebugPage.tsx](../web/src/betrieb/DebugPage.tsx) | Meldungen des Servers. Gespeichert werden höchstens 5000 ab einer Mindeststufe. |
| [EinrichtungPage.tsx](../web/src/betrieb/EinrichtungPage.tsx) | Erste Schritte: nur die Angaben, ohne die FLUX nichts anzeigen kann. Wie das Haus genau gebaut ist und wie alles zusammenhängt, fragt „Gebäude & Anlagen“. Alles wird sofort gespeichert und lässt sich später auf den eigenen Seiten ändern. |
| [ImportExportPage.tsx](../web/src/betrieb/ImportExportPage.tsx) | Einstellungen und Messdaten als Datei sichern und wieder einspielen. |
| [StatusPage.tsx](../web/src/betrieb/StatusPage.tsx) | Seite „Status“: Dienste, Quellen ohne Werte, Senken und MQTT-Topics. |
| [Stoerungen.tsx](../web/src/betrieb/Stoerungen.tsx) | Anzeige von Störungen: kurze Meldung auf der Gesamtansicht, Einzelheiten auf der Statusseite. |
| [UpdateKarte.tsx](../web/src/betrieb/UpdateKarte.tsx) | Hinweis auf eine neue Version und die Karte „Version und Updates“. |
| [VisualisierungPage.tsx](../web/src/betrieb/VisualisierungPage.tsx) | Seite „Visualisierung“: helle oder dunkle Ansicht, Größe der Bedienelemente, Farben und Menü. |
| [einrichtungStart.tsx](../web/src/betrieb/einrichtungStart.tsx) | Übergabe zwischen den Ersten Schritten und anderen Seiten: welche Ansicht beim Öffnen erscheint. |

## Oberfläche: Haustechnik

`web/src/haus`, 5 Dateien

| Datei | Aufgabe |
|---|---|
| [KameraPage.tsx](../web/src/haus/KameraPage.tsx) | Seite „Kameras“: Livebilder der Kameras. |
| [LuftsensorChart.tsx](../web/src/haus/LuftsensorChart.tsx) | Diagramm: Verlauf der Werte des Luftsensors. |
| [StatusHaus.tsx](../web/src/haus/StatusHaus.tsx) | Bedienung der Haustechnik: Homematic (Alarm, Schloss, Rollläden, Raumklima), Hue-Leuchten, Klimageräte und Lüftung. |
| [ZugangskontrollePage.tsx](../web/src/haus/ZugangskontrollePage.tsx) | Seite „Zugangskontrolle“: Codes und Karten, und was sie auslösen. |
| [geraeteStand.ts](../web/src/haus/geraeteStand.ts) | Stand und Bedienung der Geräte aus server/src/geraete/bausteine. Kacheln, Statusseite und Regeln bauen darauf auf. |

## Oberfläche: Hilfe

`web/src/hilfe`, 5 Dateien

| Datei | Aufgabe |
|---|---|
| [HilfeApiPage.tsx](../web/src/hilfe/HilfeApiPage.tsx) | Übersicht der API-Endpunkte. Lesende sind anklickbar, ändernde nur aufgeführt, damit kein versehentlicher Aufruf etwas verändert. |
| [HilfePages.tsx](../web/src/hilfe/HilfePages.tsx) | Hilfe: nur, was nicht schon auf den Seiten selbst steht. Jedes Thema lässt sich aufklappen und führt mit einem Verweis zur passenden Seite. |
| [HilfeUeberPage.tsx](../web/src/hilfe/HilfeUeberPage.tsx) | "Über FLUX" – Autoren, Lizenz, Förderhinweise/Danksagung und Zitierung. Die Förderlogos liegen als Assets unter web/public/foerderung/ und werden unter /foerderung/&lt;datei>.png ausgeliefert. |
| [apiAendern.ts](../web/src/hilfe/apiAendern.ts) | Beschreibung aller Adressen unter /api, die etwas ändern oder auslösen, für die Seite „API-Endpunkte“ und docs/API.md. Neue Adressen kommen hier dazu, das prüft server/test/hilfe.test.ts. |
| [apiLesen.ts](../web/src/hilfe/apiLesen.ts) | Beschreibung aller lesenden Adressen unter /api, für die Seite „API-Endpunkte“ und docs/API.md. Neue Adressen kommen hier dazu, das prüft server/test/hilfe.test.ts. |

## Oberfläche: Mobilität

`web/src/mobilitaet`, 14 Dateien

| Datei | Aufgabe |
|---|---|
| [ElektroautoPage.tsx](../web/src/mobilitaet/ElektroautoPage.tsx) | Seite „Elektroauto“: Ladezustand und Laden über evcc, Fahrzeug und Ladevorgänge zu Hause und unterwegs. |
| [FahrzeugKarte.tsx](../web/src/mobilitaet/FahrzeugKarte.tsx) | Karte mit Standort und gefahrenen Strecken eines Fahrzeugs. |
| [LadeortFelder.tsx](../web/src/mobilitaet/LadeortFelder.tsx) | Ort und Bewertung eines Ladevorgangs: Name, Punkt auf der Karte, Sterne und Notiz. Alles ist freiwillig. |
| [LadeortePage.tsx](../web/src/mobilitaet/LadeortePage.tsx) | Seite „Ladeorte“ (Mobilität): alle bewerteten Ladeorte als Stecknadeln auf der Karte und als Liste. |
| [LadeplanerAngaben.tsx](../web/src/mobilitaet/LadeplanerAngaben.tsx) | Eingaben eines Szenarios. `edit` ändert das aktive Szenario (mit Rückgängig), Berechnung und Speicherung stößt die Seite selbst an. |
| [LadeplanerBedarfe.tsx](../web/src/mobilitaet/LadeplanerBedarfe.tsx) | Ladebedarfe eines Szenarios: wann wie viel geladen werden soll und was davon schon geladen ist. |
| [LadeplanerPage.tsx](../web/src/mobilitaet/LadeplanerPage.tsx) | Seite „Ladeplaner" (Mobilität): plant das günstigste Schnellladen über mehrere Tage. Eingaben in LadeplanerAngaben, Ergebnis in LadeplanerPlan, Rechnung im Server. Szenarien werden bei jeder Änderung im Server gespeichert. |
| [LadeplanerPlan.tsx](../web/src/mobilitaet/LadeplanerPlan.tsx) | Ergebnis der Optimierung: was zu zahlen ist, wo an welchem Tag geladen wird und was mit Guthaben und Aktionen passiert. |
| [LadeplanerVertraege.tsx](../web/src/mobilitaet/LadeplanerVertraege.tsx) | Was die Preise eines Szenarios bestimmt: Guthaben, Aktionen und Abo-Tarife. |
| [SpritpreisePage.tsx](../web/src/mobilitaet/SpritpreisePage.tsx) | Seite „Spritpreise“: aktuelle Preise der beobachteten Tankstellen und ihr Verlauf. |
| [UnterwegsDialog.tsx](../web/src/mobilitaet/UnterwegsDialog.tsx) | Dialog, um einen Ladevorgang unterwegs von Hand einzutragen, samt Ort und Bewertung. |
| [ladeplanerDaten.ts](../web/src/mobilitaet/ladeplanerDaten.ts) | Datenmodell des Ladeplaners: Beispiel, Umstellung älterer Stände und kleine Rechenhilfen. Die Optimierung selbst läuft im Server (HiGHS). |
| [ladestand.ts](../web/src/mobilitaet/ladestand.ts) | Ladestand des Elektroautos, gleich auf der Seite „Elektroauto“ und in der Kachel. |
| [osm.ts](../web/src/mobilitaet/osm.ts) | Zugriff auf OpenStreetMap: Karte, Stecknadeln und Adresssuche. |

## Oberfläche: Nutzer und Nachrichten

`web/src/nutzer`, 6 Dateien

| Datei | Aufgabe |
|---|---|
| [BenachrichtigungenPage.tsx](../web/src/nutzer/BenachrichtigungenPage.tsx) | Seite „Benachrichtigungen“ für Verwalter: wer was bekommt, die Kanäle, Empfänger ohne Nutzer und die zuletzt verschickten Nachrichten. |
| [MeldungsWahl.tsx](../web/src/nutzer/MeldungsWahl.tsx) | Auswahl, über was jemand benachrichtigt wird: ganze Kanäle mit einem Schalter, einzelne Meldungen zum Aufklappen. |
| [MqttSchutz.tsx](../web/src/nutzer/MqttSchutz.tsx) | Anmeldung der Geräte am eingebauten MQTT-Broker, Teil der Seite „Nutzer & Zugriff“. |
| [NutzerKarte.tsx](../web/src/nutzer/NutzerKarte.tsx) | Nutzer auflisten und anlegen, Teil der Seite „Nutzer & Zugriff“. Geändert wird ein Nutzer in seinem Profil (ProfilPage.tsx). |
| [ProfilPage.tsx](../web/src/nutzer/ProfilPage.tsx) | Seite „Mein Profil“: alles, was zu einer Person gehört. Nachrichten, Kacheln, Darstellung, Passwort und angemeldete Geräte. Verwalter bearbeiten hier auch die Profile der anderen, samt Rechten. |
| [ZugriffPage.tsx](../web/src/nutzer/ZugriffPage.tsx) | Seite „Nutzer & Zugriff“: Anmeldung ein oder aus, Nutzer, angemeldete Geräte, Schlüssel und MQTT-Zugang. Nur für Verwalter. |

## Oberfläche: Quellen und Senken

`web/src/quellen`, 8 Dateien

| Datei | Aufgabe |
|---|---|
| [ExtHemsConfig.tsx](../web/src/quellen/ExtHemsConfig.tsx) | Senke „Daten für ein anderes HEMS": Broker, Topics mit zugeordneten Größen, eigene Formeln und die Beschreibung zum Weitergeben. |
| [MqttZugang.tsx](../web/src/quellen/MqttZugang.tsx) | Adresse und Anmeldung an einem externen MQTT-Broker (Quellen und externes HEMS). Wird innerhalb eines &lt;Formular> verwendet. |
| [QuellenDetail.tsx](../web/src/quellen/QuellenDetail.tsx) | Eine einzelne Quelle bearbeiten. Welche Eingaben erscheinen, beschreibt quellenModell.ts. |
| [QuellenPage.tsx](../web/src/quellen/QuellenPage.tsx) | Seite „Quellen“: Liste der Quellen, Anlegen, Ändern und Löschen. |
| [QuellenTeile.tsx](../web/src/quellen/QuellenTeile.tsx) | Teile des Quellen-Editors: Auswahl der aufzuzeichnenden Messwerte, Felder mit JSON-Pfad, Pumpenkennlinie und der Abrufstatus einzelner Dienste. |
| [SenkenPage.tsx](../web/src/quellen/SenkenPage.tsx) | Seite „Senken“: Geräte und Dienste, die Werte oder Befehle von FLUX bekommen. |
| [SenkenVerbund.tsx](../web/src/quellen/SenkenVerbund.tsx) | Mehrere Speicher am selben nachgebildeten Marstek-Zähler: Livewerte der Aufteilung sowie Gewichte und Dämpfung (Teil der Senke, erst nach Speichern aktiv). |
| [quellenModell.ts](../web/src/quellen/quellenModell.ts) | Datenmodell der Quellen (Spiegel von SourceConfig im Server) und Beschreibung der Rollen. Welche Eingaben eine Rolle braucht, steht hier als Daten; gezeichnet werden sie in QuellenDetail. |

## Oberfläche: Menü, Anmeldung und Datenstrom

`web/src/rahmen`, 13 Dateien

| Datei | Aufgabe |
|---|---|
| [Anmeldung.tsx](../web/src/rahmen/Anmeldung.tsx) | Zeigt die Oberfläche erst, wenn dieses Gerät angemeldet ist. Ist kein Passwort gesetzt, erscheint sie wie gewohnt sofort. Mit dem Startpasswort geht es erst weiter, wenn ein eigenes festgelegt ist. |
| [BottomNav.tsx](../web/src/rahmen/BottomNav.tsx) | Untere Leiste am Handy. Jeder Bereich öffnet die Liste seiner Seiten; gibt es nur eine, geht es direkt dorthin. Welche Seiten das sind, folgt dem Menü des Nutzers (siehe leiste.ts): Verschobenes, Ausgeblendetes und Reihenfolge gelten auch hier. |
| [Menu.tsx](../web/src/rahmen/Menu.tsx) | Seitliches Menü: Aufbau der Einträge, Anpassung durch den Nutzer und Anzeige. |
| [MenuEditor.tsx](../web/src/rahmen/MenuEditor.tsx) | Editor für die Menüstruktur. Gruppen lassen sich anlegen, umbenennen und auflösen, Seiten und Gruppen frei verschieben und ausblenden. Namen der Seiten gibt das Programm vor, gespeichert werden nur eigene Gruppennamen. |
| [ausstattung.ts](../web/src/rahmen/ausstattung.ts) | Was gibt es in diesem Haus? Menü und Seiten zeigen nur, was dazu passt. Es zählen eingeschaltete Quellen und abgeschaltete, deren Gerät laut bestätigter Anlage in Betrieb ist: Ein Speicher, der im Winter ruht, behält seine Seiten. |
| [haus.tsx](../web/src/rahmen/haus.tsx) | Macht die Ausstattung des Hauses (ausstattung.ts) auf allen Seiten verfügbar. |
| [leiste.ts](../web/src/rahmen/leiste.ts) | Bereiche der unteren Leiste am Handy. |
| [neueFassung.ts](../web/src/rahmen/neueFassung.ts) | Nach einem Update zeigt eine offene Seite sonst weiter die alte Oberfläche, vor allem auf dem Handy, das die Seite im Ruhezustand behält. Verglichen wird die Fassung, mit der diese Oberfläche gebaut wurde, mit der des Servers. |
| [rechte.tsx](../web/src/rahmen/rechte.tsx) | Was darf der angemeldete Nutzer? Die Oberfläche blendet danach nur aus oder sperrt. Verbindlich prüft der Server jede Anfrage (server/src/nutzer/rechte.ts). |
| [server.ts](../web/src/rahmen/server.ts) | Anfragen der Oberfläche an den Server, die etwas ändern. Gelesen wird direkt mit fetch. |
| [useLiveState.ts](../web/src/rahmen/useLiveState.ts) | Verbindet sich per Server-Sent Events mit dem Backend und liefert den jeweils aktuellen State live. Reconnectet automatisch. |
| [useRoute.ts](../web/src/rahmen/useRoute.ts) | Minimaler Hash-Router: liest window.location.hash und aktualisiert bei Änderung. Routen sind einfache Strings wie "", "status", "settings". |
| [useVersion.ts](../web/src/rahmen/useVersion.ts) | Lädt die Anwendungsversion einmal vom Server (/api/version) und cached sie modulweit, damit mehrere Aufrufer nicht mehrfach anfragen. |

## Oberfläche: Regeln und Urlaub

`web/src/regeln`, 4 Dateien

| Datei | Aufgabe |
|---|---|
| [AutomatisierungPage.tsx](../web/src/regeln/AutomatisierungPage.tsx) | Seite „Automatisierung“: Regeln anlegen, ordnen, ein- und ausschalten und bearbeiten. |
| [RegelEditor.tsx](../web/src/regeln/RegelEditor.tsx) | Bedingungen und Aktionen bearbeiten. Zugeklappt steht dort jeweils ein Satz, aufgeklappt die zugehörigen Eingaben aus regelModell. |
| [UrlaubPage.tsx](../web/src/regeln/UrlaubPage.tsx) | Urlaubsmodus: Zeitraum, was sich währenddessen ändert, und der Dialog der Kachel. |
| [regelModell.ts](../web/src/regeln/regelModell.ts) | Regeln der Automatisierung (Spiegel des Servermodells) und Beschreibung aller Bedingungen und Aktionen: welche Eingaben sie brauchen und wie sie als Satz lauten. |

## Oberfläche: Saugroboter

`web/src/sauger`, 9 Dateien

| Datei | Aufgabe |
|---|---|
| [Auftraege.tsx](../web/src/sauger/Auftraege.tsx) | Reinigungsaufträge: feste Kombination aus Räumen und Art, zum Starten per Kachel, Regel oder Wochenplan. |
| [GeschossPlan.tsx](../web/src/sauger/GeschossPlan.tsx) | Ein Geschoss des Hauses mit allem, was die Roboter darin kennen: Sperrzonen, Teppiche, Station, Ort und Weg. Räume und Namen kommen aus dem Grundriss, die Angaben der Roboter werden darauf umgerechnet. |
| [KartePflege.tsx](../web/src/sauger/KartePflege.tsx) | Karte eines Roboters auf den Grundriss legen, seine Abschnitte den Räumen zuordnen, Sperrzonen und Teppiche bearbeiten. |
| [RoboterSuche.tsx](../web/src/sauger/RoboterSuche.tsx) | Quelle „Saugroboter“ über die Cloud von Dreame oder Mova: mit den Zugangsdaten nach Robotern suchen und einen davon der Quelle zuweisen. |
| [SaugerPage.tsx](../web/src/sauger/SaugerPage.tsx) | Seite „Saugroboter“: Räume antippen und reinigen, dazu Wochenplan, Aufträge, Statistik und die Karten der Roboter. |
| [Statistik.tsx](../web/src/sauger/Statistik.tsx) | Statistik der Saugroboter: Fläche je Art, Fahrten, Räume, Gesamtwerte und Verschleiß. |
| [Stufen.tsx](../web/src/sauger/Stufen.tsx) | Ablauf, Saugkraft, Wasser und Durchgänge einer Reinigung. |
| [Wochenplan.tsx](../web/src/sauger/Wochenplan.tsx) | Wochenplan der Saugroboter. Am Rechner ein Raster, in dem sich Termine ziehen lassen, am Handy eine Liste je Tag. |
| [daten.ts](../web/src/sauger/daten.ts) | Saugroboter: Daten vom Server und gemeinsame Texte. |

## Oberfläche: Gesamtansicht

`web/src/start`, 14 Dateien

| Datei | Aufgabe |
|---|---|
| [Diagram.tsx](../web/src/start/Diagram.tsx) | Energiefluss der Gesamtansicht: zeichnet Leistungen und Pfeile zwischen Netz, Haus, PV, Speicher, Auto und Wärmepumpe. |
| [KachelDialoge.tsx](../web/src/start/KachelDialoge.tsx) | Dialoge der Übersicht: Kachel hinzufügen und Szenen bearbeiten. |
| [KachelPersonen.tsx](../web/src/start/KachelPersonen.tsx) | Leiste beim Anpassen der Kacheln: wessen Kacheln gerade zu sehen sind, zurück zur Vorlage und Übernehmen von anderen. |
| [KachelTeile.tsx](../web/src/start/KachelTeile.tsx) | Aufbau aller Kacheln der Übersicht: oben Symbol und Bedienelement, darunter Name und Zustand, zuletzt weitere Werte oder Regler. Ist etwas eingeschaltet, füllt sich das Symbol mit der Farbe der Kachel. |
| [RunningRuleTiles.tsx](../web/src/start/RunningRuleTiles.tsx) | Generisches Kachel-System der Übersicht. Eine Kachel hat einen Typ und ein Ziel. Der Typ (rule, shelly, hue, klima, wp, scene, link, …) bestimmt Aussehen und Bedienung, das Ziel nennt die Regel, Quelle oder Seite. |
| [Startseite.tsx](../web/src/start/Startseite.tsx) | Aufteilung der Gesamtansicht. Am Handy drei Seiten zum Wischen, in der Mitte die Stromflüsse. Am Rechner stehen die Kacheln links und rechts daneben, in schmalen Fenstern darunter. Das entscheidet allein die Breite, siehe ui.css (.st). |
| [geraeteStaende.ts](../web/src/start/geraeteStaende.ts) | Holt den Stand aller Geräte, Regeln und Schalter für die Kacheln der Gesamtansicht. |
| [kachelTypen.ts](../web/src/start/kachelTypen.ts) | Was die Kacheln der Gesamtansicht beschreibt: gespeicherte Angaben, Ordner, Regeln und Schalter. |
| [kachelVerwaltung.ts](../web/src/start/kachelVerwaltung.ts) | Kacheln und Ordner der Gesamtansicht: laden, speichern, anlegen, löschen und umsortieren. |
| [kachelZeichner.tsx](../web/src/start/kachelZeichner.tsx) | Kacheln und Ordner der Gesamtansicht zeichnen. |
| [kacheln.tsx](../web/src/start/kacheln.tsx) | So sieht jede Art von Kachel aus: eine Funktion je Gerät, Regel, Szene oder Link. Den Stand der Geräte und die Befehle bekommen sie als `umfeld` aus RunningRuleTiles.tsx. |
| [positions.ts](../web/src/start/positions.ts) | Exakte Overlay-Positionen aus dem ESP32-CSS (Container = 800px breit). top/right in px, relativ zum .container. |
| [schaltbefehle.ts](../web/src/start/schaltbefehle.ts) | Was beim Tippen auf eine Kachel an die Geräte geht. |
| [startseiten.ts](../web/src/start/startseiten.ts) | Auf welcher Seite der Gesamtansicht steht eine Kachel oder ein Ordner, links oder rechts neben den Stromflüssen? Gespeichert ist das bei der Kachel und beim obersten Ordner. Was in einem Ordner liegt, gehört zu dessen Seite. |

## Oberfläche: Strom

`web/src/strom`, 23 Dateien

| Datei | Aufgabe |
|---|---|
| [AcSpeicherPage.tsx](../web/src/strom/AcSpeicherPage.tsx) | Seite „Speicher“: Livewerte und Steuerung der AC-Speicher, DC-Speicher am Wechselrichter, Wirkungsgrad und Verluste. |
| [BalancerLog.tsx](../web/src/strom/BalancerLog.tsx) | Diagnose-Log des Balancers: zeichnet ab Knopfdruck jeden Regelzyklus je AC-Speicher auf. Der CSV-Export dient der Analyse des Regelverhaltens. |
| [BoersenstrompreisPage.tsx](../web/src/strom/BoersenstrompreisPage.tsx) | Seite „Börsenstrompreis“: Preise eines Tages und negative Stunden je Tag und Monat. |
| [EebusBezug.tsx](../web/src/strom/EebusBezug.tsx) | Netzsteuerung: Bezug steuerbarer Geräte überwachen (§ 14a EnWG). |
| [EebusEinspeisung.tsx](../web/src/strom/EebusEinspeisung.tsx) | Netzsteuerung: Einspeisung der Wechselrichter begrenzen (§ 9 EEG). |
| [EebusPage.tsx](../web/src/strom/EebusPage.tsx) | Steuerbox des Netzbetreibers: Empfang über EEBUS, Überwachung des Bezugs nach § 14a EnWG und Drosselung der Einspeisung nach § 9 EEG. Alle Einstellungen der Seite liegen in einem Entwurf und werden je Bereich gespeichert. |
| [EnergySharingPage.tsx](../web/src/strom/EnergySharingPage.tsx) | Seite „Energy Sharing“: geteilter Strom je Viertelstunde und Abnehmer. |
| [LppWechselrichter.tsx](../web/src/strom/LppWechselrichter.tsx) | Wechselrichter für die Drosselung nach § 9, in der Reihenfolge, in der gedrosselt wird. |
| [NetzentgeltChart.tsx](../web/src/strom/NetzentgeltChart.tsx) | Netzentgelt über den Tag. Unterscheiden sich die Quartale, lässt sich wählen. |
| [ProfilSeite.tsx](../web/src/strom/ProfilSeite.tsx) | Lastprofile für simulierte Haushalte. |
| [PvPrognose.tsx](../web/src/strom/PvPrognose.tsx) | Ertragsprognose: Werte für heute und morgen, Verlauf über zwei Tage und die Einstellungen zum Abruf. |
| [SettingsPage.tsx](../web/src/strom/SettingsPage.tsx) | Stromtarif, Einspeisung und Netzentgelte nach § 14a. |
| [Sharing42cConfig.tsx](../web/src/strom/Sharing42cConfig.tsx) | Einstellungen zum Energy Sharing nach § 42c EnWG. |
| [SharingAnalysisBlock.tsx](../web/src/strom/SharingAnalysisBlock.tsx) | Auswertung des Energy Sharings: geteilte Mengen und Erlöse je Tag. |
| [SmgwPage.tsx](../web/src/strom/SmgwPage.tsx) | Alles, was das Smart Meter Gateway an der lokalen HAN-Schnittstelle (BSI TR-03109-1) preisgibt: Geräteangaben, Zähler mit OBIS-Werten, Tarifanwendungsfälle. |
| [SpotChart.tsx](../web/src/strom/SpotChart.tsx) | Börsenpreise laden und als Diagramm zeigen. |
| [StromerzeugungPage.tsx](../web/src/strom/StromerzeugungPage.tsx) | Seite „Stromerzeugung“: Ertrag der PV-Anlagen je Tag und Monat und die Ertragsprognose. |
| [StromverbrauchPage.tsx](../web/src/strom/StromverbrauchPage.tsx) | Seite „Stromverbrauch“: Viertelstundenwerte von Netz, PV und Speicher mit Kosten, je Tag und Monat. |
| [VerbraucherPage.tsx](../web/src/strom/VerbraucherPage.tsx) | Seite „Verbraucher“: gemessene Einzelgeräte und ihr Anteil am Stromverbrauch. |
| [ZaehlerKarten.tsx](../web/src/strom/ZaehlerKarten.tsx) | Zähler auf den Tarifseiten: welcher Strom-, Gas- oder Wasserzähler eingebaut ist, wer ihn betreibt, und der Austausch durch Netzbetreiber oder Versorger. Gemeint ist der Zähler selbst, nicht das Gerät, mit dem FLUX ihn abliest. |
| [eebusTypen.ts](../web/src/strom/eebusTypen.ts) | Was die Seite „Netzsteuerung“ vom Server bekommt und dort speichert. |
| [tarif.ts](../web/src/strom/tarif.ts) | Welcher Lasttarif und welches Netzentgelt gelten zu einer Uhrzeit (§ 14a EnWG, Modul 3)? |
| [tarifBearbeiten.tsx](../web/src/strom/tarifBearbeiten.tsx) | Gemeinsame Bearbeitung von Tarifen, die je Zeitraum gelten (Strom, Wasser, Gas, Fernwärme). Jede Seite lädt und speichert nur ihre eigenen Blöcke. |

## Oberfläche: andere Systeme

`web/src/systeme`, 8 Dateien

| Datei | Aufgabe |
|---|---|
| [HaEntitaet.tsx](../web/src/systeme/HaEntitaet.tsx) | Auswahl von Werten und Geräten aus Home Assistant, ioBroker oder openHAB für den Quellen-Editor. |
| [HaHaus.tsx](../web/src/systeme/HaHaus.tsx) | Licht, Rollläden, Kontakte und Raumklima aus Home Assistant auswählen. Daraus wird eine einzige Quelle. |
| [HaUebernahme.tsx](../web/src/systeme/HaUebernahme.tsx) | Übernahme aus Home Assistant: die Zuordnung des Energie-Dashboards und die vergangenen Werte. |
| [RestZugang.tsx](../web/src/systeme/RestZugang.tsx) | Zugang zu ioBroker oder openHAB. Derselbe für beide Richtungen, auf „Quellen“ und „Senken“. |
| [SystemQuellen.tsx](../web/src/systeme/SystemQuellen.tsx) | Karte „Andere Systeme“ auf der Seite „Quellen“: Home Assistant, ioBroker und openHAB verbinden und Geräte von dort übernehmen. |
| [SystemSenken.tsx](../web/src/systeme/SystemSenken.tsx) | Karte „Andere Systeme“ auf der Seite „Senken“: Werte von FLUX an Home Assistant, ioBroker und openHAB senden und festlegen, was sich von dort bedienen lässt. |
| [gemeinsam.tsx](../web/src/systeme/gemeinsam.tsx) | Andere Hauszentralen: gemeinsame Bausteine für „Quellen“ und „Senken“ und der Stand aller drei. |
| [haPlaetze.ts](../web/src/systeme/haPlaetze.ts) | Welche Werte brauchen Wärmepumpe, Heizkessel, Wallbox und Auto? Jeder Platz trägt seine Bedeutung (`z`) ausdrücklich ins Feld ein. Die Bezeichnung ist nur der Vorschlag für den Namen und darf geändert werden. |

## Oberfläche: gemeinsame Bausteine

`web/src/ui`, 29 Dateien

| Datei | Aufgabe |
|---|---|
| [Bausteine.tsx](../web/src/ui/Bausteine.tsx) | Gemeinsame Bausteine der Oberfläche. Neue und umgestellte Seiten setzen sich ausschließlich hieraus zusammen; Farben und Maße stehen in ui.css. |
| [ChartDownloadButton.tsx](../web/src/ui/ChartDownloadButton.tsx) | Knopf an Diagrammen: speichert das Diagramm als Bild. |
| [ChartHoverLayer.tsx](../web/src/ui/ChartHoverLayer.tsx) | Hinweisfeld und Zeitmarke über Diagrammen mit fester Zeichenfläche. |
| [DateNav.tsx](../web/src/ui/DateNav.tsx) | Datumsauswahl mit Schnell-Navigation (Vortag / Folgetag) für Tagescharts. Der "Folgetag"-Pfeil ist deaktiviert, sobald der nächste Tag über die erlaubte Obergrenze (Default: heute) hinausginge. |
| [Diagramm.tsx](../web/src/ui/Diagramm.tsx) | Diagramm-Grundgerüst. Anders als die älteren Diagramme mit fester Zeichenfläche (die am Handy samt Beschriftung verkleinert werden) misst es die verfügbare Breite und zeichnet genau dafür: Schrift bleibt immer gleich gut lesbar. |
| [Fehlergrenze.tsx](../web/src/ui/Fehlergrenze.tsx) | Fängt Fehler beim Zeichnen einer Seite ab. Ohne sie würde ein Fehler auf einer Seite die gesamte Oberfläche samt Menü leeren. |
| [Fehlerhinweis.tsx](../web/src/ui/Fehlerhinweis.tsx) | Fehler verständlich zeigen: was los ist, was hilft, und die technische Meldung nur auf Wunsch. |
| [FluxLogo.tsx](../web/src/ui/FluxLogo.tsx) | FLUX-Logo ("Home Energy Intelligence") – Produktlogo der Anwendung. Das Bild liegt als Asset im Projekt und wird von Vite gebundlet. Höhe wird per CSS-Klasse gesteuert. |
| [Formular.tsx](../web/src/ui/Formular.tsx) | Eingabefelder mit Beschriftung darüber, für alle Formulare. Sie ordnen sich in &lt;Formular> selbst in Spalten an und brechen am Handy um. |
| [IconPicker.tsx](../web/src/ui/IconPicker.tsx) | Auswahl eines Symbols für Geräte und Kacheln. |
| [KostenZeitraum.tsx](../web/src/ui/KostenZeitraum.tsx) | Auswahl und Ordnung von Zeiträumen, in denen ein Preis oder Tarif gilt. |
| [MessDiagramme.tsx](../web/src/ui/MessDiagramme.tsx) | Mehrere Messreihen, je Einheit ein Diagramm, mit gemeinsamer Zeitmarke. Das Hinweisfeld nennt immer die Werte aller Diagramme. |
| [MonthNav.tsx](../web/src/ui/MonthNav.tsx) | Monatsauswahl mit Schnell-Navigation (Vor-/Folgemonat), analog zu DateNav. Wert ist ein "YYYY-MM"-String. Optional lassen sich Ober-/Untergrenze setzen. |
| [OffisLogo.tsx](../web/src/ui/OffisLogo.tsx) | OFFIS-Logo (Institut für Informatik, Oldenburg). Quelle: Wikimedia Commons, als PD-Textlogo geführt. Eingebettet als data-URI, damit kein separates Asset gebundlet werden muss. Höhe wird per CSS-Klasse gesteuert. |
| [SortableGrid.tsx](../web/src/ui/SortableGrid.tsx) | Wiederverwendbare Drag&Drop-Sortierung für Kachel-Raster. |
| [Sterne.tsx](../web/src/ui/Sterne.tsx) | Bewertung mit Sternen: anzeigen und vergeben. |
| [WetterSymbol.tsx](../web/src/ui/WetterSymbol.tsx) | Wettersymbole als einfache Zeichnungen, damit sie auf jedem Gerät gleich aussehen. |
| [chartDownload.ts](../web/src/ui/chartDownload.ts) | Macht aus einem Chart ein JPG (als data-URL). Übergeben wird das umschließende Element (Karte/Container), das SVG und ggf. HTML-Legende enthält. Das Element wird als Bild gerendert und als JPG gespeichert – so, wie es auf dem Bildschirm aussieht. |
| [chartUtils.ts](../web/src/ui/chartUtils.ts) | Gemeinsame Chart-Hilfen: „schöne" Achsenskalen mit Zwischenlinien sowie Umrechnung von Energie (kWh je Viertelstunde) auf mittlere Leistung (W). |
| [design.ts](../web/src/ui/design.ts) | Helle oder dunkle Ansicht. Wie die Größe je Gerät im Browser gespeichert. |
| [entwurf.tsx](../web/src/ui/entwurf.tsx) | Einstellungsseiten arbeiten mit einem Entwurf: Änderungen gelten erst nach „Speichern". Solange einer offen ist, fragt FLUX vor dem Verlassen nach. |
| [farben.ts](../web/src/ui/farben.ts) | Bedeutungsfarben: Gleiches hat auf allen Seiten dieselbe Farbe. |
| [fontSizes.ts](../web/src/ui/fontSizes.ts) | Wendet die konfigurierten Schriftgrößen als CSS-Variablen an. |
| [geraetewahl.tsx](../web/src/ui/geraetewahl.tsx) | Auswahl von Wärmepumpe oder Speicher. Sie erscheint nur, wenn es mehr als ein Gerät gibt. Die Wahl gilt auf allen Seiten, bis FLUX neu geladen wird. |
| [groesse.ts](../web/src/ui/groesse.ts) | Anzeigegröße der Bedienelemente (klein / mittel / groß). |
| [iconDefaults.ts](../web/src/ui/iconDefaults.ts) | Zentrale Bestimmung des anzuzeigenden Icons einer Quelle/eines Verbrauchers. Ein explizit gesetztes Icon hat immer Vorrang. Ist keines gesetzt, wird ein sinnvoller Default abgeleitet – zuerst nach Gerätetyp (deviceType), dann nach Rolle. |
| [profileLabels.ts](../web/src/ui/profileLabels.ts) | Erweiterte Anzeigenamen der BDEW-Standardlastprofile. Zentral, damit Quellen- und Lastprofil-Seite dieselben Bezeichnungen verwenden. |
| [pvFarben.ts](../web/src/ui/pvFarben.ts) | Eine Farbe je PV-Anlage, auf allen Seiten dieselbe. Sie hängt an der Verbindung. Eine Anlage aus den PV-Anlagendaten bekommt die Farbe der Verbindung, die ihr dort zugeordnet ist. |
| [zeitraum.tsx](../web/src/ui/zeitraum.tsx) | Gemeinsame Zeitraumauswahl für Auswertungen: Heizsaison, Monat, Woche, Tag oder frei. Alle Datumsangaben in Ortszeit (nicht UTC, sonst Vortag kurz nach Mitternacht). |

## Oberfläche: Wärme

`web/src/waerme`, 23 Dateien

| Datei | Aufgabe |
|---|---|
| [AutarkieStrahlung.tsx](../web/src/waerme/AutarkieStrahlung.tsx) | Diagramm: Autarkie je Tag über der Sonneneinstrahlung. |
| [BrennstofftarifPage.tsx](../web/src/waerme/BrennstofftarifPage.tsx) | Preise für Brennstoffe: Verträge für Gas und Fernwärme, Lieferungen für alles, was im Keller lagert. |
| [CopScatter.tsx](../web/src/waerme/CopScatter.tsx) | Diagramm: Arbeitszahl (COP) je Tag über der Außentemperatur. |
| [GasheizungKarten.tsx](../web/src/waerme/GasheizungKarten.tsx) | Liveansicht von Gas- und Ölkesseln: Zeichnung und die Karten zu Brennwertnutzung und Verbleib des Brennstoffs. |
| [GasheizungSchema.tsx](../web/src/waerme/GasheizungSchema.tsx) | Gas- und Ölkessel von innen: Brennstoff und Luft brennen nach unten, das Heizwasser fließt dem Abgas entgegen nach oben. Je kälter der Rücklauf, desto mehr Wasserdampf kondensiert unten im Wärmetauscher. |
| [GasheizungVorfuehrung.tsx](../web/src/waerme/GasheizungVorfuehrung.tsx) | Ein erfundener Wintertag mit Gasheizung im Zeitraffer. Gespeichert wird dabei nichts. |
| [GebaeudeKarte.tsx](../web/src/waerme/GebaeudeKarte.tsx) | Gebäudewerte der Liveansichten: Verlust, Bedarf, Sonne und gespeicherte Wärme. Sie hängen am Haus und gelten für jeden Wärmeerzeuger. |
| [HausExtras.tsx](../web/src/waerme/HausExtras.tsx) | Geräte, die unabhängig vom Heizwasser arbeiten: Klimaanlage, Ofen, elektrische Direktheizung und Durchlauferhitzer. Jedes steht als eigener Baustein im Haus und passt zu jedem Wärmeerzeuger. Wo, sagt plaetze() in wpBau.ts. |
| [HausKarte.tsx](../web/src/waerme/HausKarte.tsx) | Karte „Anlage“ der Liveansichten: das Detailbild, auf schmalen Anzeigen die Kurzfassung und die Räume darunter. |
| [HausVorfuehrung.tsx](../web/src/waerme/HausVorfuehrung.tsx) | Vorschau der Liveansicht in den Ersten Schritten, mit Beispielwerten. Jede Heizung lässt sich frei zusammenstellen. Gespeichert wird nichts. |
| [HeizkurvenEditor.tsx](../web/src/waerme/HeizkurvenEditor.tsx) | Heizkurve der Wärmepumpe ansehen und durch Ziehen der beiden Punkte ändern. |
| [HeizlastPage.tsx](../web/src/waerme/HeizlastPage.tsx) | Heizlast je Raum: Ergebnisse zur Gebäudehülle. Eingegeben wird unter „Gebäude & Anlagen“, gerechnet auf dem Server. |
| [HeizungLive.tsx](../web/src/waerme/HeizungLive.tsx) | Liveansicht für Häuser ohne Wärmepumpe mit HeishaMon, auf Wunsch auch neben ihr: links alle Wärmeerzeuger, rechts Heizung und Warmwasser. Eine Zeichnung für alle Breiten, deshalb schmal und mit großer Schrift. |
| [KesselBild.tsx](../web/src/waerme/KesselBild.tsx) | Linke Hälfte des Detailbilds, wenn keine Wärmepumpe heizt: Gas- oder Ölkessel, Holzkessel, Fernwärmestation oder BHKW. Alle übergeben an denselben Stellen an das Haus: Vorlauf rechts bei y = 232, Rücklauf bei y = 372 (siehe ROHRWEG). |
| [RaumKacheln.tsx](../web/src/waerme/RaumKacheln.tsx) | Temperatur, Sollwert und Ventilöffnung je Raum, in den Liveansichten und im Wärmeschema gleich. |
| [WaermeKnoten.tsx](../web/src/waerme/WaermeKnoten.tsx) | Brennstoffe in der Gesamtansicht. Bewusst ein eigener Knoten unter dem Stromdiagramm und nicht mit dessen Linien verbunden: Gas und Fernwärme fließen nicht durch das Stromnetz des Hauses. |
| [WaermeScatter.tsx](../web/src/waerme/WaermeScatter.tsx) | Diagramm: Heizwärme je Tag über der Außentemperatur. |
| [WaermebilanzPage.tsx](../web/src/waerme/WaermebilanzPage.tsx) | Wärme aus allen Erzeugern: Woher kam sie, was hat sie gekostet, wer ist günstiger? |
| [WaermeschemaLive.tsx](../web/src/waerme/WaermeschemaLive.tsx) | Ersatz für das Detailbild, wenn eine Anlage aus der Reihe fällt: das Wärmeschema mit aktuellen Werten und der Grund dafür. |
| [WarmwasserPage.tsx](../web/src/waerme/WarmwasserPage.tsx) | Kennzahlen der Warmwassererzeugung und Temperaturverlauf des Speichers. |
| [gasheizungDemo.ts](../web/src/waerme/gasheizungDemo.ts) | Beispielhaus mit Gasheizung für die Vorführung, vollständig erfunden: ein Wintertag in Schritten von zwei Minuten. Kessel, Wasser, Räume und Speicher sind einfach nachgerechnet, damit Flamme, Ventile und Temperaturen zusammenpassen. |
| [gasheizungModell.ts](../web/src/waerme/gasheizungModell.ts) | Gas-Brennwertheizung: aus den zugeordneten Messwerten Wirkungsgrad, Kondensat und Wassermenge schätzen. Ohne React, damit die Tests des Servers die Rechnung mitprüfen (server/test/gasheizung.test.ts). |
| [tempFormel.ts](../web/src/waerme/tempFormel.ts) | Minimaler, sicherer Auswerter für die Warmwasser-Wärmeformel im Frontend. Unterstützt Zahlen, die Variablen T_u und T_o, die Operatoren + - * /, unäres Minus und Klammern. Kein eval, keine sonstigen Bezeichner. |

## Oberfläche: Wärmepumpe

`web/src/waermepumpe`, 13 Dateien

| Datei | Aufgabe |
|---|---|
| [SchemaGeraet.tsx](../web/src/waermepumpe/SchemaGeraet.tsx) | Live-Schema: das Gerät mit Wärmequelle, Kältekreis und Verdichter. |
| [SchemaHaus.tsx](../web/src/waermepumpe/SchemaHaus.tsx) | Live-Schema: das Haus mit Wasserkreis, Heizkreis, Warmwasser, Sonne und Räumen. |
| [WpAuswertungPage.tsx](../web/src/waermepumpe/WpAuswertungPage.tsx) | Kennzahlen-Auswertung der Wärmepumpe über einen wählbaren Zeitraum. Die Tageswerte berechnet der Server beim Tagesabschluss; der laufende Tag wird live ergänzt. |
| [WpEmpfehlung.tsx](../web/src/waermepumpe/WpEmpfehlung.tsx) | Empfehlung, wann die Wärmepumpe laufen sollte, mit Prognosen, Gewichtung und der automatischen Übernahme in den Fahrplan. |
| [WpEnergieflussPage.tsx](../web/src/waermepumpe/WpEnergieflussPage.tsx) | Liveansicht der Wärmepumpe. Das Bild steht in WpSchema.tsx und richtet sich nach der Anlage, hier stehen Abruf, Kurzfassung fürs Handy und die Listen darunter. Werte: /api/waermepumpe/flow. |
| [WpFahrplanPage.tsx](../web/src/waermepumpe/WpFahrplanPage.tsx) | Seite „Fahrplan“: Befehle an die Wärmepumpe zu festen Zeiten. |
| [WpKompakt.tsx](../web/src/waermepumpe/WpKompakt.tsx) | Hochkant gezeichnete Kurzfassung für schmale Anzeigen: Luft und Strom oben, Wärmepumpe in der Mitte, Heizung oder Warmwasser unten. Bei Kesseln und Fernwärme stehen oben Brennstoff und Außentemperatur. |
| [WpSchema.tsx](../web/src/waermepumpe/WpSchema.tsx) | Detailbild der Heizung: links die Wärmepumpe mit Wärmequelle und Kältekreis oder ein anderer Erzeuger (KesselBild.tsx), rechts Wasserkreis und Haus, für alle gleich. |
| [WpSteuerungPage.tsx](../web/src/waermepumpe/WpSteuerungPage.tsx) | Seite „Steuerung“: alle Einstellungen der Wärmepumpe über HeishaMon. |
| [WpTagesverlaufPage.tsx](../web/src/waermepumpe/WpTagesverlaufPage.tsx) | Seite „Tagesverlauf“ der Wärmepumpe: Messwerte eines Tages als Diagramme. |
| [schemaLage.tsx](../web/src/waermepumpe/schemaLage.tsx) | Live-Schema der Heizung: Was steht wo, welche Farbe hat es, was bewegt sich? Gezeichnet wird in den Dateien daneben. |
| [wpBau.ts](../web/src/waermepumpe/wpBau.ts) | Wie ist die Wärmepumpe gebaut, und wo steht im Detailbild was? Die Angaben kommen aus der bestätigten Anlage (server/src/anlage/wpBau.ts). Ohne sie gilt der Monoblock im Freien. |
| [wpSteuerung.ts](../web/src/waermepumpe/wpSteuerung.ts) | Gemeinsame Daten und Texte der Wärmepumpen-Steuerung über HeishaMon. |

## Oberfläche: Wasser

`web/src/wasser`, 2 Dateien

| Datei | Aufgabe |
|---|---|
| [WassertarifPage.tsx](../web/src/wasser/WassertarifPage.tsx) | Seite „Wassertarif“: Preise für Trinkwasser und Abwasser je Zeitraum. |
| [WasserverbrauchPage.tsx](../web/src/wasser/WasserverbrauchPage.tsx) | Seite „Wasserverbrauch“: Tagesverlauf, Tagesmengen und Kosten. |
