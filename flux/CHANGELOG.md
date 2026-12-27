## 778

- Liveansicht für Gasheizungen: Flamme, Wärmetauscher, Kondensat, Vorlauf und Rücklauf, Speicher und Räume mit Ventilöffnung, dazu Brennwertnutzung und eine Vorführung. Neben einer Wärmepumpe mit HeishaMon per Umschalter
- Brennstoffzähler, die Warmwasserbetrieb melden, erscheinen auf der Seite „Warmwasser“ als Erzeuger. Kleinste Leistung des Brenners und „0 % heißt kleinste Stufe“ einstellbar
- Ventilöffnung aus CCU3 und HCU, aus Home Assistant über einen ausgewählten Sensor
- Übernahme aus dem Energie-Dashboard: Vor dem Anlegen steht bei jedem Wert der Sensor, und er lässt sich ändern
- Die Bedeutung eines Messwerts wird immer ausdrücklich zugeordnet und nie mehr aus Bezeichnungen, Räumen oder der Reihenfolge abgeleitet. Umbenennen ändert an Auswertungen nichts
- Fühler einer Zentrale zählen nur als Raum oder außen, wenn das bei der Quelle eingetragen ist
- Solarthermie wird nicht mehr am Namen erkannt, sondern bei der Quelle gewählt
- Bestehende Quellen: Beim ersten Start trägt FLUX die bisher am Namen erkannten Zuordnungen einmalig ein und sichert den alten Stand. Bitte unter „Quellen“ kurz prüfen

## 777

- Home Assistant: Licht, Rollläden, Schalter, Tür- und Fensterkontakte, Bewegungsmelder, Thermostate, Temperatur und
  Feuchte lassen sich gesammelt übernehmen, egal ob sie dort über Homematic, Hue, Zigbee oder Matter laufen. Sie
  erscheinen auf der Statusseite, als Kacheln, in Regeln und bei der Auskühlung des Hauses. Auszuwählen unter
  *Einstellungen, Home Assistant, Licht, Rollläden und Räume*.
- Gelesen und geschaltet wird nur, was dort ausgewählt ist. Schlösser, Alarmanlagen, Garagen und Tore stehen nicht zur
  Wahl, Thermostate zeigt FLUX nur an.
- Der Urlaubsmodus überwacht jetzt auch Bewegungsmelder von Homematic und aus Home Assistant.

## 776

- Home Assistant: FLUX erkennt Wärmepumpen, Wallboxen und Elektroautos und ordnet ihre Werte selbst zu. Damit
  funktionieren Auswertung, Tagesverlauf und Wärmebilanz auch für Wärmepumpen ohne HeishaMon und die Seite
  *Elektroauto* auch ohne evcc oder Pleos. Gesteuert wird aus Home Assistant heraus nichts.
- Ladevorgänge einer Wallbox aus Home Assistant leitet FLUX aus dem gemessenen Verbrauch ab, mit Sonnenanteil und
  Kosten und auch für übernommene vergangene Werte.
- Im Quellen-Editor haben Wärmepumpe, Wallbox und Auto feste Felder für die Werte aus Home Assistant.
- Der Wärmezähler einer Wärmepumpe wird mit in die Vergangenheit übernommen. Fehlt eine laufende Wärmeleistung,
  kommt die Arbeitszahl aus dem Wärmezähler.
- Elektroautos ohne gemeldeten Standort zeigen keine leere Karte mehr.

## 775

- Home Assistant: FLUX übernimmt auf Wunsch die Zuordnung aus dem Energie-Dashboard und legt Netz, PV, Speicher, Gas,
  Fernwärme, Wasser und Geräte auf einmal als Quellen an. Zu finden im Einrichtungsassistenten beim Stromzähler und
  unter *Einstellungen, Home Assistant*. Geräte, die schon in einem anderen stecken, sind nicht vorgewählt.
- Home Assistant: Vergangene Werte lassen sich übernehmen, so weit die Langzeitstatistik dort zurückreicht. Gefüllt
  wird nur die Zeit vor der eigenen Aufzeichnung. Das Übernommene lässt sich wieder entfernen.
- Geräte aus Home Assistant, die nur einen Zählerstand melden, erscheinen jetzt mit Verbrauch und gemittelter
  Leistung. Netz, PV und Speicher, die nur eine Leistung melden, bekommen einen eigenen Zählerstand.
- Mehrere Bezugszähler, etwa für Hoch- und Niedertarif, ergeben zusammen einen Netzanschluss.
- Behoben: Ohne Einspeisezähler schrieb FLUX keine Viertelstundenwerte und keine Tagesbilanz.

## 774

- FLUX zeigt nur noch, was zum Haus passt. Seiten für Wärmepumpe, Auto, PV, Speicher, Wasser, Energy Sharing und
  Netzsteuerung stehen erst im Menü, wenn das passende Gerät eingerichtet ist. Steuerung und Fahrplan der Wärmepumpe
  brauchen HeishaMon. Der Menü-Editor unter *Visualisierung* nennt den Grund und blendet auf Wunsch jede Seite ein.
- Die Gesamtansicht zeichnet nur vorhandene Teile: ohne PV, Speicher, Warmwasserspeicher oder Abnehmer entfallen deren
  Symbole und Pfeile.
- *Stromverbrauch*, *Rückblick*, *Stromtarif*, *Anomalien* und der Regel-Editor lassen weg, was es im Haus nicht gibt,
  etwa Autarkie ohne PV oder § 14a ohne steuerbares Gerät.
- Wetterdaten speichert FLUX jetzt auch ohne eigene Wetterquelle, sobald der Standort eingetragen ist. Eintragen lässt
  er sich auch auf der Seite *Wetter*.
- Neue Installationen beginnen ohne die Beispiel-Senke „Speicher-Regelung“ und ohne Kachel für den Urlaubsmodus.

## 773

- In Home Assistant zeigt die Karte beim Standort wieder OpenStreetMap statt „Access blocked“.
- Der MQTT-Broker von FLUX stößt nicht mehr mit dem „Mosquitto broker“ von Home Assistant zusammen. Der belegt neben
  1883 auch 1884. FLUX nimmt dort jetzt 1885, auch wenn in der Konfiguration noch 1884 steht. **Geräte, die bisher an
  1884 senden, musst du umstellen.** Ist der Broker von FLUX aus, meldet FLUX keinen belegten Port mehr.
- Klimaanlage, Lüftung, Zugangsleser, HeishaMon und alle MQTT-Quellen können den Broker von Home Assistant verwenden,
  FLUX meldet sich dort selbst an. Andere Broker gehen auch mit Benutzer und Passwort.
- Mit Docker legt `FLUX_MQTT_PORT` den Port des Brokers fest, 0 schaltet ihn aus.
- Heizungen aus Home Assistant: Der Einrichtungsassistent und *Geräte hinzufügen* kennen jetzt Gas-, Öl- und
  Pelletkessel. Der Gaszähler darf auch in kWh zählen. Gibt es keinen, schätzt FLUX den Verbrauch aus Modulation oder
  Brennerzustand. Vorlauf, Rücklauf, Warmwasser und weitere Werte erscheinen in der Liveansicht.
- Im Assistenten lassen sich auch Stromzähler, PV-Anlage und Wärmepumpe aus Home Assistant übernehmen.
- Fällt der Brennstoffzähler einer Quelle aus, zählt nicht mehr versehentlich ein anderer Messwert an seiner Stelle.

## 772

- Vor einem Update sichert FLUX weiterhin die Datenbank, behält aber nur noch die letzte Sicherung. Ältere im Ordner
  `sicherungen` entfernt es beim Start selbst.
- Fünf Videos zu Einrichtung, Strom, Wärme, Energy Sharing und Wasser sind in der README verlinkt.
- Handbuch: Die Zeile für automatische Updates mit Docker braucht `sudo crontab -e`.

## 771

- Push-Nachricht bei falscher PIN, unbekannter Karte oder gerade nicht gültiger Berechtigung. Den Kanal wählst du unter
  *Benachrichtigungen* bei „Falsche PIN oder unbekannte Karte“.
- *Benachrichtigungen* hat ein Protokoll mit den letzten 100 gesendeten Nachrichten. Es zeigt auch, welche nicht
  ankamen und warum, etwa weil einer Push-Aktion kein Kanal zugeordnet ist. Bisher fielen solche Nachrichten still weg.

## 770

- Solarthermie ohne Wärmemengenzähler: FLUX schätzt die gewonnene Wärme daraus, wie sich der Speicher erwärmt, während die
  Solarpumpe läuft. Sie erscheint in Warmwasser, Wärmebilanz und Rückblick, auch rückwirkend, und ist als geschätzt
  gekennzeichnet.
- Das Feld „Eigene Formel für die gespeicherte Wärme“ entfällt. FLUX rechnet mit Inhalt und Fühlerhöhen des Speichers.

## 769

- Der Einrichtungsassistent hat einen eigenen Schritt *Heizung*: Wärmepumpe, Gas, Fernwärme, Öl, Pellets oder Flüssiggas
  wählen, Gerät prüfen oder von Hand ablesen, bei Gas und Fernwärme gleich den Preis eintragen.
- *Verbindung testen* zeigt bei HeishaMon schon vor dem Speichern, ob wirklich eine Wärmepumpe antwortet.

