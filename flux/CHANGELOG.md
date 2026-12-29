## 813

- Grundriss: Bauplan als Hintergrund. Foto, Scan oder PDF laden, eine bekannte Strecke antippen und die Räume darüber aufziehen. Neue Räume lassen sich direkt im Plan anlegen, der Plan lässt sich vergrößern
- Räume: Die Raumlisten aus Home Assistant, Homematic und Hue ordnest du den Räumen in FLUX zu, auch wenn sie dort anders heißen. Thermostate kommen mit, aus Home Assistant auch die Etage
- Heizkörper: Ohne Datenblatt schlägt FLUX die Leistung aus Bauart, Typ und Maßen vor
- Energieausweis: Werte aus Ausweis, Wärmeschutznachweis und Blower-Door-Test der Reihe nach abtippen. Die Heizlast vergleicht den Wert H′T mit der eigenen Rechnung
- Aufbauten: 60 statt 21 Materialien, nach Gruppen sortiert und mit Wärmeleitfähigkeit in der Auswahl
- Gebäude & Anlagen: In den Schritten stehen die Eingaben oben, das Schema darunter. Am Handy erscheint es erst auf Wunsch, „Zurück“ und „Weiter“ bleiben immer sichtbar. Geräte und die Abschnitte eines Raums sind zugeklappt und zeigen, was eingetragen ist

## 812

- Heizlast: Mit gezeichnetem Grundriss zählt jetzt auch die Wärme zwischen unterschiedlich warmen Räumen. Ein warmes Bad braucht dadurch mehr Wärme und einen höheren Vorlauf, seine Nachbarn etwas weniger. Aufgeklappt zeigt jeder Raum, wie viel er abgibt oder bekommt. Die Heizlast des Hauses bleibt gleich, ohne Grundriss ändert sich nichts
- Heizlast: Die Erklärung trennt klar zwischen Heizlast und Rohrnetz. Leitungsquerschnitte und Druckverluste bildet FLUX nicht ab

## 811

- Gesamtansicht: Ohne Energy Sharing schließen die Pfeile rechts so eng an das Kreuz an wie links, Haus, Strommast und Speicher sitzen mittig dazu. Mit Energy Sharing erscheinen die orangen Pfeile wie bisher
- Gesamtansicht: Die Rest-Prognose steht jetzt beim Tagesertrag der PV. Ohne Warmwasserspeicher rückt die Uhrzeit an den rechten Rand
- Wärmepumpe Auswertung: Kompressorfrequenz im Betrieb mit kleinstem, größtem und mittlerem Wert für den gewählten Zeitraum. Vergangene Tage trägt FLUX aus den aufgezeichneten Messwerten nach
- Wärmepumpe Auswertung: Außentemperatur im Mittel und im Betrieb stehen in einer Zeile

## 810

- Nach einem Update lädt sich eine offene Seite auf jedem Gerät selbst neu, auch auf dem Handy nach dem Ruhezustand und ohne Verwalterrechte. Bisher konnte die alte Oberfläche stehen bleiben. Angefangene Eingaben gehen dabei nicht verloren

## 809

- Heizlast: Jeder Raum zeigt unter „Reichen die Heizflächen?“ den ganzen Rechenweg mit seinen Zahlen: Fläche, Bodenbelag und Verlegeabstand, daraus die Wärmeabgabe, dann Vorlauf, Rücklauf und Wassermenge
- Heizlast: Dazu steht, wie viel Wärme die Heizfläche beim tatsächlichen Vorlauf abgibt und welchen Teil des Bedarfs das deckt

## 808

- Heizlast: Vorlauf, Rücklauf und Wassermenge eines Raums gehören jetzt zum selben Rechenfall. Bisher galt die Wassermenge für den Vorlauf des anspruchsvollsten Raums und deshalb mit anderer Spreizung
- Heizlast: Der Rechenweg steht in vier Schritten in der Erklärung, im Handbuch mit Zahlenbeispiel

## 807

- Heizlast: „Reichen die Heizflächen?“ beginnt mit der Antwort in Worten und stellt je Raum den Wärmebedarf dem gegenüber, was die Heizfläche beim Vorlauf der Heizung abgibt
- Heizlast: Gerechnet wird mit der gemessenen Spreizung der Wärmepumpe statt mit festen 5 K. Diese gelten nur noch, solange Messwerte fehlen
- Heizlast: „Deine Heizung“ zeigt den tatsächlichen Vorlauf ohne Umrechnung

## 806

- Heizlast: Der gemessene Verlustwert und die Heizgrenze kommen jetzt von jeder Heizung mit Messwerten, auch Gas, Öl, Pellets, Holz, Fernwärme und elektrischer Direktheizung. Mehrere Heizungen werden addiert
- Heizlast: Bei Ablesungen von Hand zählen die Zeiträume dazwischen
- Heizlast: „Womit gerechnet wird“ nennt die Herkunft der Heizwärme und Geräte, die ohne Messwerte mitheizen
- Kälteste Tage und Wärmebilanz funktionieren auch ohne eigenen Außenfühler, dann mit den Wetterdaten

## 805

- Netzsteuerung: Steuerbare Geräte und zugesicherte Mindestleistung kommen aus Gebäude & Anlagen, dort sind sie bei der Steuerbox angekreuzt
- Netzsteuerung: Name und Nennleistung der Wechselrichter stehen bei der PV-Anlage. Vorhandene Werte lassen sich mit einem Klick übernehmen
- Netzsteuerung: Hinweis, wenn eine bei der Steuerbox angekreuzte PV-Anlage nicht gedrosselt werden kann
- Erklärungen und ausgeklappte Bereiche nutzen auf allen Seiten die volle Breite

## 804

- Liveansicht der Wärmepumpe: Sonne durch Fenster kommt aus den eingetragenen Fenstern statt aus angenommenen 5 m²
- Wärmeverlust, Heizgrenze und Raumtemperatur stammen in Liveansicht, Heizlast und Steuerempfehlung aus derselben Rechnung. Der Wärmeverlust folgt jetzt dem Unterschied zwischen innen und außen, was davon die Heizung deckt, steht daneben
- Zeitkonstante ohne Messung aus Bauweise und Fläche des Hauses statt pauschal 48 Stunden
- Steuerempfehlung: Fehlen Messwerte, kommt der Wärmebedarf aus der Gebäudehülle
- Fensterflächen beim Haus zählen für die Sonne, solange bei den Räumen keine Außenflächen stehen

