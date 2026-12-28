## 796

- Gebäudehülle erfassen: Unter „Gebäude & Anlagen“ legst du beim Haus Aufbauten für Wand, Fenster, Dach und Boden mit U-Wert an. FLUX schlägt übliche Werte zum Baualter vor, übernommen werden sie erst auf Klick
- Räume haben jetzt Außenflächen: Himmelsrichtungen antippen, Fenster und Türen an ihre Wand setzen, Boden und Dach ergänzen. Eine Übersicht zeigt die Flächen je Himmelsrichtung
- Neue Seite „Heizlast“ unter Wärme: Wärmebedarf jedes Raums am kältesten Tag, aufgeteilt nach Wänden, Fenstern, Boden, Dach und Lüftung, dazu der Vergleich mit dem gemessenen Verlustwert des Hauses
- Die Außentemperatur dafür schätzt FLUX aus 20 Jahren Wetterdaten am Standort (Open-Meteo), ein eigener Wert geht vor

## 795

- Die technischen Daten der PV-Anlagen stehen jetzt unter „Gebäude & Anlagen“: Modulstränge mit Anzahl, Leistung, Ausrichtung und Neigung direkt bei der Anlage. Vorhandene Daten und gespeicherte Prognosen bleiben erhalten
- Die PV-Ertragsprognose steht auf der Seite „Stromerzeugung“, der Menüpunkt „PV-Anlagendaten“ entfällt
- Geplante und stillgelegte PV-Anlagen zählen nicht in der Prognose, ihre Daten bleiben gespeichert. So lässt sich eine Anlage im Winter ruhen lassen
- Nach einer Änderung an den Modulsträngen ruft FLUX die Prognose von selbst neu ab

## 794

- Urlaubsmodus: Wasser, Licht und Bewegung werden sofort gemeldet, Wasser schon ab dem ersten gezählten Liter. Die eingestellte Wartezeit gilt nur noch für Geräte
- Urlaubsmodus: Beginn und Ende auf Wunsch mit Uhrzeit
- „Anlage“ heißt jetzt „Gebäude & Anlagen“ und beginnt mit Haus und Räumen. Dort steht auch der Standort, nicht mehr bei den PV-Anlagen
- Räume: Geschoss, Nutzung, Größe, Raumhöhe, Regelung und Heizflächen, zum Beispiel Fußbodenheizung mit Rohrschleifen und Rohrlänge oder Heizkörper mit Typ und Maßen
- Welches Gerät zuerst liefert, wird direkt beim Speicher und bei der Verteilung gefragt, der eigene Schritt „Rangfolge“ entfällt
- Einrichtungsassistent mit den Schritten Haus und Räume
- „Verbindungen“ heißen wieder „Quellen“
- „Über FLUX“ sucht beim Öffnen von selbst nach einer neuen Version
- Entfernt: Erzeugerprofile samt Schnittstelle `/api/genprofiles`. Ein simulierter Netzanschluss folgt nur noch dem Lastprofil

## 793

- Einrichtungsassistent: Neuer Schritt „Liveansicht“ zeigt vorab, wie das Bild der eigenen Heizung aussehen wird. Andere Kombinationen lassen sich dort ausprobieren. Die Vorführung in der Liveansicht entfällt dafür
- Liveansicht: Solarthermie mit Heizungsunterstützung über einen Kombispeicher
- Liveansicht: Passen nicht alle Räume ins Bild, bleiben zuerst Räume ohne Temperatur weg. Kacheln gibt es darunter nur noch für Räume, die nicht im Bild stehen
- Regeln: Neue Bedingung „Urlaubsmodus“. Eine Regel, die bisher nur als Merker für den Urlaub diente, lässt sich auf der Seite Urlaubsmodus ablösen, abhängige Regeln werden dabei umgestellt
- Behoben: Der Rücklauf vom Warmwasserspeicher endete am Rand des Speichers statt am Wärmetauscher
- Behoben: Gelöschte PV-Anlagen zählten für heute und morgen weiter in der Ertragsprognose, im Verlauf und in der Prognose für Fahrpläne

## 792

- Liveansicht: Für Anlagen, zu denen es noch kein passendes Detailbild gibt, etwa mehrere Wärmepumpen oder zwei Pufferspeicher, erscheint das Wärmeschema mit einem Hinweis und dem Grund
- Liveansicht: Eine Warmwasser-Wärmepumpe erscheint am Speicher, eine Wärmepumpe neben einem Kessel als zweiter Erzeuger
- Wärmeschema: Außenluft, Erdwärme, Grundwasser, Abluft oder kalte Nahwärme führen zur Wärmepumpe, Außenluft auch zur Klimaanlage. Beim Kühlen läuft die Bewegung andersherum
- Behoben: Der Wasserzähler im Wärmeschema zeigte immer „heute 0 l“
- Behoben: Im Stromschema fehlte die Marke § 9, wenn die Steuerbox nur einen Teil der PV-Anlagen begrenzt. Diese stehen jetzt in einem eigenen Kästchen
- § 9 und § 14a erscheinen nur, wenn die Steuerbox laut Anlage Einspeisung oder Bezug begrenzt
- PV-Anlagen haben in Prognose und Stromerzeugung dieselben Farben

## 791

- Liveansicht zeigt auch Klimaanlage, Ofen, elektrische Direktheizung und Durchlauferhitzer, mit Betrieb und Leistung, zusätzlich zu jeder Zentralheizung. Mehrere Klimaanlagen stehen zusammen in einem Bild
- Ein Durchlauferhitzer sitzt ohne Warmwasserspeicher an der Zapfstelle, sonst als weiteres Gerät im Haus
- Häuser ohne Heizwasser haben jetzt ein eigenes Bild, etwa mit Infrarotheizung, Nachtspeicher, elektrischer Fußbodenheizung, Klimaanlage oder Ofen
- Die vier Geräte und „Keine Zentralheizung“ sind neue Bausteine der Vorführung

## 790

- Liveansicht im gleichen Stil für alle Heizungen: Gas, Flüssiggas, Öl, Pellets, Scheitholz, Hackschnitzel, Fernwärme und BHKW, wie bei der Wärmepumpe mit dem ganzen Haus
- Speicher, Kombitherme, Solarthermie, Heizstab, Puffer, Fußbodenheizung oder Heizkörper und Räume lassen sich mit jedem Wärmeerzeuger kombinieren. Gezeichnet wird, was unter „Anlage“ steht
- Das Detailbild gibt es für jeden Kessel und Fernwärmeanschluss, dem Vorlauf, Rücklauf oder Modulation zugeordnet ist, bisher nur bei Gas
- Vorführung mit Baukasten: Wärmeerzeuger und Haus frei zusammenstellen. Den ganzen Tag im Zeitraffer gibt es weiterhin für die Gasheizung

## 789

- Liveansicht der Wärmepumpe richtet sich nach deiner Anlage: eigene Bilder für Monoblock, Monoblock innen, Split, Hydrosplit und Wärmepumpen mit Erdreich, Grundwasser oder kalter Nahwärme
- Solarthermie, Heizstab und Warmwasserspeicher erscheinen nur, wenn es sie gibt. Wärmetauscher stehen auf der eingetragenen Höhe, ein einzelner nimmt den ganzen Speicher ein
- Räume stehen mit ihren Namen und Temperaturen im Haus, bei Einzelraumregelung mit Stellventil. Dazu kommen Fußbodenheizung oder Heizkörper und ein Puffer im Rücklauf, im Vorlauf oder als Trennung
- Die Liveansicht gibt es jetzt auch ohne HeishaMon, sobald der Wärmepumpe Vorlauf, Rücklauf, Verdichter oder Heizleistung zugeordnet ist, etwa aus Home Assistant
- Neue Messwerte „Sole vom Erdreich“ und „Sole zum Erdreich“
- Vorführung mit Auswahl der Bauart

## 788

- Anlage: Neuer Schritt „Räume“. Zur Wahl stehen deine Raumliste und die Räume aus Homematic, Hue und Home Assistant, Thermostate und Fühler kommen gleich mit
- Liveansicht der Wärmepumpe zeigt jetzt auch die Räume mit Temperatur, Sollwert und Ventilöffnung, wie schon die Gasheizung. Im Wärmeschema stehen sie ebenso
- Fühler von Hue-Bewegungsmeldern, Klimaanlagen und Luftsensoren im Haus lassen sich Räumen zuordnen
- Stellventile am Verteiler einer Fußbodenheizung zählen zum Raum, dem sie in der Zentrale zugeordnet sind
- Größe und helle oder dunkle Ansicht stehen nur noch unter „Visualisierung“, erreichbar für alle Nutzer
- Behoben: Bei Homematic IP mit HCU wurden gleiche Thermostate aus verschiedenen Räumen zu einem Raum zusammengefasst, mit gemittelter Temperatur

## 787

- Menü am Rechner kompakter: schmaler, engere Zeilen, die Auswahl für Größe und Ansicht ist eingeklappt
- Menü: Auswertung, Tagesverlauf, Steuerung und Fahrplan stehen in der Gruppe „Wärmepumpe“. Am Handy bleibt alles flach, die Gruppe ist dort nur eine Zwischenüberschrift
- Wärmeschema und Stromschema: Ein Tipp auf ein Gerät zeigt alle Seiten, die es dafür gibt, und öffnet sie gleich für dieses Gerät
- Liveansicht erscheint nur noch für Wärmepumpen mit HeishaMon und Gasheizungen mit passenden Messwerten. Sonst zeigt das Wärmeschema die Anlage
- Abgeschaltete Geräte, die laut bestätigter Anlage in Betrieb sind, behalten ihre Seiten im Menü
- Behoben: Eine Warmwasser-Wärmepumpe an einer Messsteckdose blendete eine leere Auswertung ein

