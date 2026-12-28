## 800

- Heizlast: Neue Karte „Was das Haus warm hält“. Sie zeigt für die kältesten Tage, wie viel Heizung, Haushaltsstrom, Menschen und Sonne zum berechneten Wärmeverlust beitragen
- Der gemessene Verlustwert des Hauses stützt sich auf Tage unter 8 °C. Milde Tage haben ihn bisher zu klein gemacht
- Der Vorlaufbedarf „nach Messung“ berücksichtigt, dass Menschen, Geräte und Sonne mitheizen
- Durchflüsse sind als berechnete Mindestmenge gekennzeichnet, daneben steht der gemessene Durchfluss. Sind die Räume gleich warm, rät FLUX nicht mehr zum Abgleich
- Die eingetragene Luftmenge der Lüftungsanlage geht in die Heizlast ein
- Menü bearbeiten: Seiten, die nur auf deinen Wunsch im Menü stehen, sind gekennzeichnet

## 799

- Heizlast: Der Vorlaufbedarf wird mit dem verglichen, was die Wärmepumpe wirklich liefert. FLUX misst dafür Vorlauf, Spreizung und Abweichung vom Sollwert beim Heizen der letzten 14 Tage. Der Vergleich gelingt damit auch bei Wärmepumpen ohne auslesbare Heizkurve

## 798

- Heizlast: Gemessene Raumtemperaturen an den kältesten Tagen neben der Rechnung. FLUX nennt Räume, die zu kühl oder deutlich zu warm waren
- Vorlauftemperatur auch für das ganze Haus: Verteilt sich die Wärme zwischen den Räumen, etwa durch eine Lüftungsanlage, zählt die Summe aller Heizflächen statt des anspruchsvollsten Raums
- Raumtemperatur für die Heizlast lässt sich beim Haus für alle Räume festlegen, zum Beispiel 20 °C auch in den Bädern

## 797

- Heizlast: FLUX zeigt für jeden Raum, welche Vorlauftemperatur seine Fußbodenheizung oder seine Heizkörper am kältesten Tag brauchen und welcher Raum den Vorlauf bestimmt
- Durchfluss je Raum und je Rohrschleife als Anhaltspunkt für die Durchflussregler am Verteiler
- Nötige Vorlauftemperatur bei verschiedenen Außentemperaturen, auch nach dem gemessenen Verlustwert, neben der eingestellten Heizkurve der Wärmepumpe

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

