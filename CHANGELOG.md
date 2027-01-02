# Änderungen

Alle spürbaren Änderungen je Version. FLUX zählt Versionen fortlaufend.

## v833

- Ladeorte bewerten (neu): Zu jedem Ladevorgang unterwegs lassen sich Ort, Notiz und Sterne für Ladeerlebnis und Umgebung angeben, im Ladeplaner unter „Schon geladen“ und beim Elektroauto. Den Punkt auf der Karte findest du über die Suche, durch Antippen oder über den Standort des Autos, mit https auch über den des Handys
- Ladeorte (neue Seite unter Mobilität): alle bewerteten Orte als Stecknadeln auf der Karte, mit Filter nach Anbieter und Sternen. Wer den Standort des Autos nicht sehen darf, sieht auch die Ladeorte nicht
- Ladeplaner: „Szenario weitergeben“ lässt die besuchten Orte weg
- Demo im Browser: FLUX lässt sich unter https://offis-esc.github.io/flux/ ohne Installation ausprobieren
- Technik: README und Anleitung zum Mitmachen gibt es als Kurzfassung auf Englisch. React 19, TypeScript 7 und PDF.js 6

## v832

- Heizlast: Auf dem Handy passt die Seite wieder in die Breite. Der Hinweis auf fehlende Angaben ragte über den Rand hinaus
- Quellen: Die Testabfrage von Klimaanlage und Saugroboter zeigt Einheiten und die üblichen Bezeichnungen
- Technik: Klimaanlage und Saugroboter sind Gerätebausteine. Neue Geräte können jetzt auch eine Auswahl anbieten, etwa eine Betriebsart, in Kachel, Regeln und Home Assistant
- Technik: Bei jedem Beitrag prüft GitHub jede Seite und die wichtigsten Abläufe im Browser

## v831

- Geräte mit verknüpfter Strommessung: Ein LED-Streifen mit WLED steht jetzt auch in der Verbraucherliste, wenn eine andere Quelle seinen Strom misst. In v830 fehlte er dort
- Technik: Die größten Seiten und Berechnungen sind in überschaubare Teile gegliedert, darunter Gesamtansicht, Live-Schema, Grundriss, Netzsteuerung, Ladeplaner und Strombilanz

## v830

- LED-Streifen mit WLED (neu): FLUX liest und schaltet sie direkt, mit Kachel, Helligkeit und Regeln. Die Anbindung ist noch nicht an echter Hardware geprüft
- Quellen: Die Testabfrage von Luftsensor und 3D-Drucker zeigt Einheiten und die üblichen Bezeichnungen
- Technik: Neue Geräte brauchen nur noch einen Ordner und zwei Einträge. Die Anleitung „Neues Gerät in 30 Minuten“ führt durch. Luftsensor, Lüftung und 3D-Drucker sind schon umgestellt
- Technik: Der Code ist nach Fachgebieten geordnet, mit ausgeschriebenen Namen und kürzeren Zeilen. `npm run dev` startet alles zum Entwickeln

## v829

- Liveansicht der Heizung: Auch mit Gas, Öl, Fernwärme, BHKW oder ganz ohne zentrale Heizung zeigt das Haus jetzt solare Gewinne, Wärmeverluste und gespeicherte Wärme. Bisher standen sie nur bei der Wärmepumpe
- Darunter steht die Karte „Gebäude“ mit Wärmeverlust, Heizbedarf, Sonne durch Fenster und Zeitkonstante, samt Erklärung. Ohne Wärmepumpe kommt die Zeitkonstante aus der Bauweise

## v828

- Mein Profil (neu): Nachrichten, Kacheln, Darstellung, Passwort und angemeldete Geräte stehen für jeden Nutzer auf einer Seite. Sie öffnet sich unten im Menü über den eigenen Namen. Verwalter bearbeiten dort auch die Profile der anderen, samt Rechten
- Abmelden steht jetzt unten im Menü neben dem Namen. Beim Anmelden lässt sich wählen, ob das Gerät angemeldet bleibt
- Benachrichtigungen: Jeder Nutzer wählt selbst, worüber er informiert wird, ganze Kanäle oder einzelne Meldungen, und richtet sein Handy selbst ein. Kanäle sind jetzt Themen wie „Netzsteuerung“, keine Empfänger mehr. Verwalter können sie umbenennen, eigene anlegen und Meldungen verschieben
- Benachrichtigungen: Deine bisherigen Kanäle stehen unter „Weitere Empfänger“ und bekommen ihre Nachrichten wie bisher. Gehört einer zu einer Person, ordnest du ihn ihr mit einem Tipp zu. Am Handy ändert sich dadurch nichts
- Meldungen zu Zutritt, Türschloss und Alarmanlage bekommt nur, wer dafür freigegeben ist. Ein Eintrag ohne Namen zeigt nicht mehr die PIN
- Nutzer: Ein vom Verwalter vergebenes Passwort muss die Person auf Wunsch beim ersten Anmelden durch ein eigenes ersetzen. Die Seite „Zugriffsschutz“ heißt jetzt „Nutzer & Zugriff“
- Gesamtansicht: Lädt ein Speicher am Hausnetz mit Sonnenstrom, zeigt das der hellgrüne Pfeil. Bisher sah es nach Strom aus dem Netz aus
- Quellen: „Werte vom Gerät laden“ zeigt alle Zahlen, die ein Gerät per HTTP liefert, zur Auswahl. JSON-Pfade musst du nicht mehr eintippen
- Meldungen zu ungewöhnlichem Verbrauch stehen mit Komma, deutschem Datum und in einfachen Worten da. Nachrichten von Regeln tragen den Titel „FLUX: Automatisierung“
- Stromschema: Die Marke „§ 14a“ verdeckt den Gerätenamen nicht mehr. Kleinere Korrekturen bei „Offene Angaben“ und in der Kurzfassung von Regeln
- Technik: Express 5, Aedes 2, jsmodbus 5, der Container läuft mit Node.js 26. Der MQTT-Broker schließt damit bekannte Schwachstellen und beendet FLUX bei einem internen Fehler nicht mehr

## v827

- 3D-Modell: Krüppelwalmdach als neue Dachform, mit einstellbarer Höhe des kleinen Walms am Giebel
- 3D-Modell: Den Kniestock gibst du jetzt auch ohne gezeichnetes Dachgeschoss an. Ein negativer Wert lässt das Dach bis in das Geschoss darunter reichen. Wände und Decken enden dann an der Dachfläche, Anbauten daneben behalten ihre Höhe
- Heizlast: Wo das Dach Außenwände abschneidet, zählt nur die Wandfläche unter der Schräge. 3D-Modell, Gebäudehülle und Heizlast verwenden dieselben Flächen. Fehlen Angaben zum Dach, kürzt FLUX keine Wand

## v826

- Erste Schritte, Vorschau der Heizung: Sie startet mit der Heizung, die du gerade angelegt hast. Bisher erschien eine Wärmepumpe, solange unter „Gebäude & Anlagen“ noch keine Heizung stand
- Die Auswahlfelder der Vorschau überlappen bei mittlerer Fensterbreite nicht mehr
- Gebäude & Anlagen: Auf der Gerätekachel „Warmwasserspeicher“ liegt das Minuszeichen nicht mehr über dem Text
- Quelle „Zentrale“: Bei der Home Control Unit zeigt das Feld „Port“ den Wert, den FLUX tatsächlich verwendet, also 6969 statt 80

## v825

- Saugroboter mit Valetudo (neu): FLUX bindet Roboter mit der freien Software Valetudo direkt im Heimnetz an, gleich welcher Marke. In der Quelle „Saugroboter“ wählst du dafür „Valetudo“ und trägst die Adresse ein
- Saugroboter: Geräte verschiedener Hersteller teilen sich eine Seite mit Karten, Aufträgen, Wochenplan, Kacheln und Statistik. Ein Auftrag kann Räume mehrerer Roboter enthalten, jeder bekommt seinen Teil. FLUX bietet nur an, was die Roboter können
- Eigene Kacheln je Nutzer: Jeder stellt sich die Gesamtansicht über „Anpassen“ selbst zusammen, auch wer nur ansehen darf. Die bisherigen Kacheln bleiben als Vorlage für alle, die nichts ändern
- Nutzer: Verwalter richten Kacheln auch für andere ein, übernehmen sie von jemandem oder ändern die Vorlage. Die Liste zeigt, wer eigene Kacheln hat und wann jemand zuletzt angemeldet war
- Welche Menügruppen offen sind, merkt sich FLUX je Nutzer
- Export und Import: Die Kacheln enthalten jetzt auch die eigenen der Nutzer, zugeordnet nach Namen
- Kacheln mit Links nehmen keine Adressen mehr an, die Programmcode ausführen

## v824

- Home Assistant hat keine eigene Seite mehr. Die Verbindung steht jetzt bei „Quellen“ und „Senken“ unter „Andere Systeme“: unter Quellen holst du Werte von dort, unter Senken schickst du Werte hin. Alle Einstellungen und Quellen bleiben erhalten
- Neu: ioBroker und openHAB, mit denselben Schritten wie Home Assistant. FLUX schlägt Geräte und die Bedeutung ihrer Werte vor, übernimmt Licht, Rollläden, Kontakte und Raumklima, schaltet, was du auswählst, und sendet seine eigenen Werte dorthin. Einzelne Funktionen lassen sich von dort bedienen, wenn du sie freigibst
- Gebäude & Anlagen: Fehlende Messwerte lassen sich auch aus ioBroker und openHAB ergänzen
- Fehler in verständlichen Sätzen: was los ist und was hilft. Die technische Meldung steht getrennt darunter zum Aufklappen. Das gilt für Quellen, Statusseite, Störungen und die Ersten Schritte
- Quellen: Liefert eine Quelle nichts, ist sie in der Liste rot markiert, und der Grund steht beim Aufklappen gleich oben
- „Verbindung testen“ nennt Messwerte, zu denen das Gerät nichts geliefert hat, etwa bei einem Tippfehler im JSON-Pfad

## v823

- 3D-Ansicht: Ein einzelnes Geschoss erscheint in voller Höhe statt auf 1,2 m abgeschnitten, ohne die Geschosse darunter. Alle Fenster und Türen stehen dort wie am ganzen Haus, auch auf der Innenseite der Wände. Bisher fehlten höher sitzende Fenster, zum Beispiel in der Küche
- Gebäude & Anlagen: Grundriss und 3D-Ansicht teilen sich einen Platz und lassen sich oben umschalten. Der eigene Abschnitt am Ende der Seite entfällt
- Zähler stehen jetzt auf den Tarifseiten: „Stromtarif & Zähler“, „Wassertarif & Zähler“ und „Brennstofftarif & Zähler“. Die Seite „Zähler“ entfällt
- Zähler: Verwaltet wird der Zähler am Hausanschluss selbst, einmal je Art, statt ein Eintrag je Quelle. Beim Eintragen kreuzt du an, welche Quellen ihn ablesen. Nur bei ihnen rechnet FLUX den Tausch heraus, ein Gerät mit eigener Messung bleibt unberührt. Frühere Einträge ziehen mit um
- Elektroauto-Kachel: Kennt evcc den Ladestand nicht, zeigt sie wie die Seite „Elektroauto“ den Wert des Fahrzeugs statt 0 %. Dazu kommen Ladeziel, „Fertig in“ und „Fertig um“, ohne Ladung die Reichweite

## v822

- Saugroboter von Dreame und Mova (neu): Quelle „Saugroboter (Dreame/Mova)“ je Gerät, mehrere Roboter an einem Konto. Im Menü erscheint dann die Seite „Saugroboter“
- Saugroboter: Räume im Grundriss antippen, Saugen, Wischen oder beides wählen, starten. Liegen die Räume in zwei Geschossen, teilt FLUX sie auf die Roboter auf
- Saugroboter: FLUX legt die Karte jedes Roboters auf den Grundriss und schlägt vor, welcher Abschnitt welcher Raum ist. Sperrzonen, Wischverbote, virtuelle Wände und Teppiche stehen im Grundriss und lassen sich dort ändern
- Saugroboter: Wochenplan, den FLUX selbst führt. Termine am Rechner ziehen, am Handy antippen, einzelne Tage aussetzen
- Saugroboter: Reinigungsaufträge als Kachel auf der Gesamtansicht und als Aktion in Automatisierungsregeln, zum Beispiel für einen Taster
- Saugroboter: Statistik mit gesaugter und gewischter Fläche, Fahrten, Räumen und Verschleiß
- Demo: Das Beispielhaus hat jetzt Räume, einen Grundriss und zwei Saugroboter

## v821

- Gesamtansicht am Handy: Zuerst erscheinen nur die Stromflüsse. Die Kacheln stehen auf einer linken und einer rechten Seite, zu denen du wischst. Punkte unten zeigen, wo du bist, „Übersicht“ führt zurück in die Mitte
- Gesamtansicht am Rechner: Ist genug Platz, stehen die Kacheln links und rechts neben der Grafik, sonst wie bisher darunter
- Kacheln und Ordner lassen sich unter „Anpassen“ der linken oder rechten Seite zuordnen, mit dem Pfeil oder durch Ziehen. Anfangs steht die erste Hälfte links und die zweite rechts

## v820

- Gebäude & Anlagen: Neues 3D-Modell des Hauses, frei drehbar, mit Nordpfeil und Schnitt durch jedes Geschoss. Es entsteht aus Grundriss, Raumhöhen, Fenstern und Dach. Fehlende oder angenommene Angaben stehen unter dem Bild, mit dem Weg zur passenden Eingabe
- Gebäude & Anlagen: Dachform, Neigung, Richtung, Kniestock und Dachüberstand lassen sich eintragen. Stehen Dachflächen bei den Räumen, leitet FLUX Form und Neigung daraus ab
- Homematic IP: Die Alarmanlage lässt sich wieder scharf schalten. Neuere Zentralen kennen andere Zonen und lehnten den Befehl mit „UNKNOWN_GROUP“ ab
- Homematic IP: Verhindert ein offenes Fenster oder ein gestörtes Gerät das Scharfschalten, nennt FLUX es beim Namen. Bisher hätte es ausgesehen, als sei die Anlage scharf
- Import / Export: Die Messreihen der Geräte lassen sich nach Quelle und Messwert aufschlüsseln, mit Datensätzen je Tag
- Wärmepumpe: Sind zusätzliche Messwerte zum Aufzeichnen ausgewählt, speicherte FLUX alle Werte bei jeder Abfrage. Jetzt geschieht das wieder nur, wenn sich etwas ändert, sonst alle fünf Minuten

## v819

- Gebäude & Anlagen: Die Seite ist in drei Bereiche geteilt: „Gebäude“, „Wärme & Wasser“ mit dem Wärmeschema und „Strom & E-Mobilität“ mit dem Stromschema. Jeder hat eine eigene Übersicht und höchstens sechs Schritte. Aus dem Schritt „Strom“ sind Netz und Zähler, Stromerzeugung, Batteriespeicher und E-Mobilität geworden
- Gebäude & Anlagen: „Erzeuger“ heißt „Wärmeerzeuger“. „Speicher“ heißt „Warmwasserspeicher“, mit Puffer oder Kombispeicher „Wärmespeicher“, und auf der Stromseite „Batteriespeicher“
- Warmwasserspeicher: Volumen, Höhe der Fühler und Einbauhöhe des Heizstabs stehen mit einer Zeichnung beim Speicher, in cm oder Prozent. FLUX zeigt, wie viel Wasser der Heizstab erwärmt. Bisher standen die Maße nur bei der Quelle, beide Stellen zeigen jetzt denselben Stand
- Heizstab: Schema und Liveansicht zeigen ihn auf seiner Einbauhöhe. Einen eigenen Anschluss am Speicher braucht er nicht
- Zähler (neu unter Einstellungen): Strom-, Gas- und Wasserzähler mit Nummer, Messstellenbetreiber, Einbau und Ausbau. Nach einem Zählerwechsel trägst du Stichtag, Endstand und Anfangsstand ein, FLUX zählt ohne Lücke weiter. Springt der Stand am Netzanschluss ohne Eintrag, zählt das nicht als Verbrauch und FLUX meldet es
- Elektroauto: Alle Ladevorgänge stehen in einer Tabelle mit gemeinsamer Summe. Zu Hause und unterwegs lassen sich einzeln abwählen und haben eigene Summen
- Erste Schritte: Die Gerätefrage entfällt, vom Haus fragt FLUX dort nur noch das Nötigste. Geräte kreuzt du unter „Gebäude & Anlagen“ an

## v818

- Dokumentation für Entwickler: Architektur und Datenfluss, Anleitungen zum Erweitern, Verzeichnis aller Quelldateien, Datenbank und Schnittstellen. Die drei Verzeichnisse entstehen aus dem Code, ein Test hält sie aktuell
- Quellcode: Jede Datei und jede öffentliche Funktion ist beschrieben, mit Einheit, Vorzeichen und Sonderfällen
- Datenverwaltung: Der Tag der Umstellung auf Winterzeit galt immer als unvollständig, obwohl nichts fehlte

## v817

- Grundriss: Die Wände sind farbig, schon während des Ziehens. Außenwände sind blau, Wände zwischen beheizten Räumen grau, Wände zu unbeheizten Räumen orange. So fallen Lücken sofort auf
- Grundriss: Rastet ein Raum an einem anderen ein, zeigt eine gestrichelte Linie, woran

## v816

- Grundriss: Räume lassen sich frei drehen, zum Beispiel eine schräg stehende Garage, am runden Pfeil im Plan oder mit einer Gradzahl. Bisher ging es nur in 90-Grad-Schritten. Wandlängen, Ecken und „Teilen“ folgen der schrägen Lage, die Himmelsrichtung der Außenwände stimmt

## v815

- Grundriss: „Geschoss ausrichten“ verschiebt alle Räume eines Geschosses samt Bauplan, auf Wunsch automatisch. Im untersten Geschoss siehst du das darüber gestrichelt
- Grundriss: Liegen zwei Geschosse nicht übereinander, weist FLUX darauf hin. Bisher stand dann ohne Erklärung „Boden (Erdreich)“ statt Keller
- Grundriss: Räume lassen sich direkt im Plan umbenennen

## v814

- Einrichtung heißt jetzt „Erste Schritte“ und fragt nur noch das Nötigste ab, in sieben statt neun Schritten. Räume, Dämmung und Grundriss stehen allein unter „Gebäude & Anlagen“
- Erste Schritte: Am Ende wählst du zwischen Gesamtansicht und „Haus genauer beschreiben“. Der zweite Weg führt direkt zum ersten Schritt, in dem noch etwas fehlt. Die Vorschau der Liveansicht steht beim Schritt Heizung
- Gebäude & Anlagen: Vollständige Schritte tragen einen Haken. Bei Haus, Räumen und Grundriss steht oben, was noch offen ist

## v813

- Grundriss: Bauplan als Hintergrund. Foto, Scan oder PDF laden, eine bekannte Strecke antippen und die Räume darüber aufziehen. Neue Räume lassen sich direkt im Plan anlegen, der Plan lässt sich vergrößern
- Räume: Die Raumlisten aus Home Assistant, Homematic und Hue ordnest du den Räumen in FLUX zu, auch wenn sie dort anders heißen. Thermostate kommen mit, aus Home Assistant auch die Etage
- Heizkörper: Ohne Datenblatt schlägt FLUX die Leistung aus Bauart, Typ und Maßen vor
- Energieausweis: Werte aus Ausweis, Wärmeschutznachweis und Blower-Door-Test der Reihe nach abtippen. Die Heizlast vergleicht den Wert H′T mit der eigenen Rechnung
- Aufbauten: 60 statt 21 Materialien, nach Gruppen sortiert und mit Wärmeleitfähigkeit in der Auswahl
- Gebäude & Anlagen: In den Schritten stehen die Eingaben oben, das Schema darunter. Am Handy erscheint es erst auf Wunsch, „Zurück“ und „Weiter“ bleiben immer sichtbar. Geräte und die Abschnitte eines Raums sind zugeklappt und zeigen, was eingetragen ist

## v812

- Heizlast: Mit gezeichnetem Grundriss zählt jetzt auch die Wärme zwischen unterschiedlich warmen Räumen. Ein warmes Bad braucht dadurch mehr Wärme und einen höheren Vorlauf, seine Nachbarn etwas weniger. Aufgeklappt zeigt jeder Raum, wie viel er abgibt oder bekommt. Die Heizlast des Hauses bleibt gleich, ohne Grundriss ändert sich nichts
- Heizlast: Die Erklärung trennt klar zwischen Heizlast und Rohrnetz. Leitungsquerschnitte und Druckverluste bildet FLUX nicht ab

## v811

- Gesamtansicht: Ohne Energy Sharing schließen die Pfeile rechts so eng an das Kreuz an wie links, Haus, Strommast und Speicher sitzen mittig dazu. Mit Energy Sharing erscheinen die orangen Pfeile wie bisher
- Gesamtansicht: Die Rest-Prognose steht jetzt beim Tagesertrag der PV. Ohne Warmwasserspeicher rückt die Uhrzeit an den rechten Rand
- Wärmepumpe Auswertung: Kompressorfrequenz im Betrieb mit kleinstem, größtem und mittlerem Wert für den gewählten Zeitraum. Vergangene Tage trägt FLUX aus den aufgezeichneten Messwerten nach
- Wärmepumpe Auswertung: Außentemperatur im Mittel und im Betrieb stehen in einer Zeile

## v810

- Nach einem Update lädt sich eine offene Seite auf jedem Gerät selbst neu, auch auf dem Handy nach dem Ruhezustand und ohne Verwalterrechte. Bisher konnte die alte Oberfläche stehen bleiben. Angefangene Eingaben gehen dabei nicht verloren

## v809

- Heizlast: Jeder Raum zeigt unter „Reichen die Heizflächen?“ den ganzen Rechenweg mit seinen Zahlen: Fläche, Bodenbelag und Verlegeabstand, daraus die Wärmeabgabe, dann Vorlauf, Rücklauf und Wassermenge
- Heizlast: Dazu steht, wie viel Wärme die Heizfläche beim tatsächlichen Vorlauf abgibt und welchen Teil des Bedarfs das deckt

## v808

- Heizlast: Vorlauf, Rücklauf und Wassermenge eines Raums gehören jetzt zum selben Rechenfall. Bisher galt die Wassermenge für den Vorlauf des anspruchsvollsten Raums und deshalb mit anderer Spreizung
- Heizlast: Der Rechenweg steht in vier Schritten in der Erklärung, im Handbuch mit Zahlenbeispiel

## v807

- Heizlast: „Reichen die Heizflächen?“ beginnt mit der Antwort in Worten und stellt je Raum den Wärmebedarf dem gegenüber, was die Heizfläche beim Vorlauf der Heizung abgibt
- Heizlast: Gerechnet wird mit der gemessenen Spreizung der Wärmepumpe statt mit festen 5 K. Diese gelten nur noch, solange Messwerte fehlen
- Heizlast: „Deine Heizung“ zeigt den tatsächlichen Vorlauf ohne Umrechnung

## v806

- Heizlast: Der gemessene Verlustwert und die Heizgrenze kommen jetzt von jeder Heizung mit Messwerten, auch Gas, Öl, Pellets, Holz, Fernwärme und elektrischer Direktheizung. Mehrere Heizungen werden addiert
- Heizlast: Bei Ablesungen von Hand zählen die Zeiträume dazwischen
- Heizlast: „Womit gerechnet wird“ nennt die Herkunft der Heizwärme und Geräte, die ohne Messwerte mitheizen
- Kälteste Tage und Wärmebilanz funktionieren auch ohne eigenen Außenfühler, dann mit den Wetterdaten

## v805

- Netzsteuerung: Steuerbare Geräte und zugesicherte Mindestleistung kommen aus Gebäude & Anlagen, dort sind sie bei der Steuerbox angekreuzt
- Netzsteuerung: Name und Nennleistung der Wechselrichter stehen bei der PV-Anlage. Vorhandene Werte lassen sich mit einem Klick übernehmen
- Netzsteuerung: Hinweis, wenn eine bei der Steuerbox angekreuzte PV-Anlage nicht gedrosselt werden kann
- Erklärungen und ausgeklappte Bereiche nutzen auf allen Seiten die volle Breite

## v804

- Liveansicht der Wärmepumpe: Sonne durch Fenster kommt aus den eingetragenen Fenstern statt aus angenommenen 5 m²
- Wärmeverlust, Heizgrenze und Raumtemperatur stammen in Liveansicht, Heizlast und Steuerempfehlung aus derselben Rechnung. Der Wärmeverlust folgt jetzt dem Unterschied zwischen innen und außen, was davon die Heizung deckt, steht daneben
- Zeitkonstante ohne Messung aus Bauweise und Fläche des Hauses statt pauschal 48 Stunden
- Steuerempfehlung: Fehlen Messwerte, kommt der Wärmebedarf aus der Gebäudehülle
- Fensterflächen beim Haus zählen für die Sonne, solange bei den Räumen keine Außenflächen stehen

## v803

- Heizlast: Gerechnet wird mit der Normaußentemperatur. Sie wird einmal auf der Klimakarte des Bundesverbands Wärmepumpe nachgeschlagen und beim Haus eingetragen, fehlt sie, erscheint ein Hinweis
- Die Schätzung aus Wetterdaten von Open-Meteo entfällt. Sie fiel zu mild aus und war kein Normwert
- Schichtaufbau: Hinterlüftete Dächer und Fassaden lassen sich kennzeichnen
- Grundriss: Außenwände an einspringenden Hausecken stimmen jetzt auch bei Innenmaßen
- Grundriss: Namen stehen auch in verwinkelten Räumen innerhalb der Wände, die Schrittleiste bricht bei wenig Platz um

## v802

- Gebäude & Anlagen: Neue Karte „Außentemperatur für die Heizlast“ beim Haus. Sie zeigt den eingetragenen Wert und den aus den Wetterdaten, der Abruf lässt sich dort starten
- Heizlast: Auf Wunsch kommt die Raumtemperatur von den Sollwerten der Thermostate
- Aufbauten: Der U-Wert lässt sich aus den Schichten des Bauteils berechnen
- Neuer Schritt „Grundriss“: Räume je Geschoss zeichnen, FLUX ermittelt daraus Außenwände, Böden, Decken und Dach
- Drehung des Hauses, Verschattung und g-Wert der Fenster. „Was das Haus warm hält“ zeigt damit die Sonne für sich

## v801

- Die Seite „Smart Meter Gateway“ verschwindet aus dem Menü, wenn ihre Quelle abgeschaltet ist
- Handbuch, Hilfe und Funktionsübersicht auf dem aktuellen Stand, mit einer Liste der Dienste, die FLUX im Internet abruft
- API-Endpunkte vollständig beschrieben, auch Anmeldung und Updates
- Störungsmeldungen verweisen auf die Seite „Quellen“ statt auf „Verbindungen“

## v800

- Heizlast: Neue Karte „Was das Haus warm hält“. Sie zeigt für die kältesten Tage, wie viel Heizung, Haushaltsstrom, Menschen und Sonne zum berechneten Wärmeverlust beitragen
- Der gemessene Verlustwert des Hauses stützt sich auf Tage unter 8 °C. Milde Tage haben ihn bisher zu klein gemacht
- Der Vorlaufbedarf „nach Messung“ berücksichtigt, dass Menschen, Geräte und Sonne mitheizen
- Durchflüsse sind als berechnete Mindestmenge gekennzeichnet, daneben steht der gemessene Durchfluss. Sind die Räume gleich warm, rät FLUX nicht mehr zum Abgleich
- Die eingetragene Luftmenge der Lüftungsanlage geht in die Heizlast ein
- Menü bearbeiten: Seiten, die nur auf deinen Wunsch im Menü stehen, sind gekennzeichnet

## v799

- Heizlast: Der Vorlaufbedarf wird mit dem verglichen, was die Wärmepumpe wirklich liefert. FLUX misst dafür Vorlauf, Spreizung und Abweichung vom Sollwert beim Heizen der letzten 14 Tage. Der Vergleich gelingt damit auch bei Wärmepumpen ohne auslesbare Heizkurve

## v798

- Heizlast: Gemessene Raumtemperaturen an den kältesten Tagen neben der Rechnung. FLUX nennt Räume, die zu kühl oder deutlich zu warm waren
- Vorlauftemperatur auch für das ganze Haus: Verteilt sich die Wärme zwischen den Räumen, etwa durch eine Lüftungsanlage, zählt die Summe aller Heizflächen statt des anspruchsvollsten Raums
- Raumtemperatur für die Heizlast lässt sich beim Haus für alle Räume festlegen, zum Beispiel 20 °C auch in den Bädern

## v797

- Heizlast: FLUX zeigt für jeden Raum, welche Vorlauftemperatur seine Fußbodenheizung oder seine Heizkörper am kältesten Tag brauchen und welcher Raum den Vorlauf bestimmt
- Durchfluss je Raum und je Rohrschleife als Anhaltspunkt für die Durchflussregler am Verteiler
- Nötige Vorlauftemperatur bei verschiedenen Außentemperaturen, auch nach dem gemessenen Verlustwert, neben der eingestellten Heizkurve der Wärmepumpe

## v796

- Gebäudehülle erfassen: Unter „Gebäude & Anlagen“ legst du beim Haus Aufbauten für Wand, Fenster, Dach und Boden mit U-Wert an. FLUX schlägt übliche Werte zum Baualter vor, übernommen werden sie erst auf Klick
- Räume haben jetzt Außenflächen: Himmelsrichtungen antippen, Fenster und Türen an ihre Wand setzen, Boden und Dach ergänzen. Eine Übersicht zeigt die Flächen je Himmelsrichtung
- Neue Seite „Heizlast“ unter Wärme: Wärmebedarf jedes Raums am kältesten Tag, aufgeteilt nach Wänden, Fenstern, Boden, Dach und Lüftung, dazu der Vergleich mit dem gemessenen Verlustwert des Hauses
- Die Außentemperatur dafür schätzt FLUX aus 20 Jahren Wetterdaten am Standort (Open-Meteo), ein eigener Wert geht vor

## v795

- Die technischen Daten der PV-Anlagen stehen jetzt unter „Gebäude & Anlagen“: Modulstränge mit Anzahl, Leistung, Ausrichtung und Neigung direkt bei der Anlage. Vorhandene Daten und gespeicherte Prognosen bleiben erhalten
- Die PV-Ertragsprognose steht auf der Seite „Stromerzeugung“, der Menüpunkt „PV-Anlagendaten“ entfällt
- Geplante und stillgelegte PV-Anlagen zählen nicht in der Prognose, ihre Daten bleiben gespeichert. So lässt sich eine Anlage im Winter ruhen lassen
- Nach einer Änderung an den Modulsträngen ruft FLUX die Prognose von selbst neu ab

## v794

- Urlaubsmodus: Wasser, Licht und Bewegung werden sofort gemeldet, Wasser schon ab dem ersten gezählten Liter. Die eingestellte Wartezeit gilt nur noch für Geräte
- Urlaubsmodus: Beginn und Ende auf Wunsch mit Uhrzeit
- „Anlage“ heißt jetzt „Gebäude & Anlagen“ und beginnt mit Haus und Räumen. Dort steht auch der Standort, nicht mehr bei den PV-Anlagen
- Räume: Geschoss, Nutzung, Größe, Raumhöhe, Regelung und Heizflächen, zum Beispiel Fußbodenheizung mit Rohrschleifen und Rohrlänge oder Heizkörper mit Typ und Maßen
- Welches Gerät zuerst liefert, wird direkt beim Speicher und bei der Verteilung gefragt, der eigene Schritt „Rangfolge“ entfällt
- Einrichtungsassistent mit den Schritten Haus und Räume
- „Verbindungen“ heißen wieder „Quellen“
- „Über FLUX“ sucht beim Öffnen von selbst nach einer neuen Version
- Entfernt: Erzeugerprofile samt Schnittstelle `/api/genprofiles`. Ein simulierter Netzanschluss folgt nur noch dem Lastprofil

## v793

- Einrichtungsassistent: Neuer Schritt „Liveansicht“ zeigt vorab, wie das Bild der eigenen Heizung aussehen wird. Andere Kombinationen lassen sich dort ausprobieren. Die Vorführung in der Liveansicht entfällt dafür
- Liveansicht: Solarthermie mit Heizungsunterstützung über einen Kombispeicher
- Liveansicht: Passen nicht alle Räume ins Bild, bleiben zuerst Räume ohne Temperatur weg. Kacheln gibt es darunter nur noch für Räume, die nicht im Bild stehen
- Regeln: Neue Bedingung „Urlaubsmodus“. Eine Regel, die bisher nur als Merker für den Urlaub diente, lässt sich auf der Seite Urlaubsmodus ablösen, abhängige Regeln werden dabei umgestellt
- Behoben: Der Rücklauf vom Warmwasserspeicher endete am Rand des Speichers statt am Wärmetauscher
- Behoben: Gelöschte PV-Anlagen zählten für heute und morgen weiter in der Ertragsprognose, im Verlauf und in der Prognose für Fahrpläne

## v792

- Liveansicht: Für Anlagen, zu denen es noch kein passendes Detailbild gibt, etwa mehrere Wärmepumpen oder zwei Pufferspeicher, erscheint das Wärmeschema mit einem Hinweis und dem Grund
- Liveansicht: Eine Warmwasser-Wärmepumpe erscheint am Speicher, eine Wärmepumpe neben einem Kessel als zweiter Erzeuger
- Wärmeschema: Außenluft, Erdwärme, Grundwasser, Abluft oder kalte Nahwärme führen zur Wärmepumpe, Außenluft auch zur Klimaanlage. Beim Kühlen läuft die Bewegung andersherum
- Behoben: Der Wasserzähler im Wärmeschema zeigte immer „heute 0 l“
- Behoben: Im Stromschema fehlte die Marke § 9, wenn die Steuerbox nur einen Teil der PV-Anlagen begrenzt. Diese stehen jetzt in einem eigenen Kästchen
- § 9 und § 14a erscheinen nur, wenn die Steuerbox laut Anlage Einspeisung oder Bezug begrenzt
- PV-Anlagen haben in Prognose und Stromerzeugung dieselben Farben

## v791

- Liveansicht zeigt auch Klimaanlage, Ofen, elektrische Direktheizung und Durchlauferhitzer, mit Betrieb und Leistung, zusätzlich zu jeder Zentralheizung. Mehrere Klimaanlagen stehen zusammen in einem Bild
- Ein Durchlauferhitzer sitzt ohne Warmwasserspeicher an der Zapfstelle, sonst als weiteres Gerät im Haus
- Häuser ohne Heizwasser haben jetzt ein eigenes Bild, etwa mit Infrarotheizung, Nachtspeicher, elektrischer Fußbodenheizung, Klimaanlage oder Ofen
- Die vier Geräte und „Keine Zentralheizung“ sind neue Bausteine der Vorführung

## v790

- Liveansicht im gleichen Stil für alle Heizungen: Gas, Flüssiggas, Öl, Pellets, Scheitholz, Hackschnitzel, Fernwärme und BHKW, wie bei der Wärmepumpe mit dem ganzen Haus
- Speicher, Kombitherme, Solarthermie, Heizstab, Puffer, Fußbodenheizung oder Heizkörper und Räume lassen sich mit jedem Wärmeerzeuger kombinieren. Gezeichnet wird, was unter „Anlage“ steht
- Das Detailbild gibt es für jeden Kessel und Fernwärmeanschluss, dem Vorlauf, Rücklauf oder Modulation zugeordnet ist, bisher nur bei Gas
- Vorführung mit Baukasten: Wärmeerzeuger und Haus frei zusammenstellen. Den ganzen Tag im Zeitraffer gibt es weiterhin für die Gasheizung

## v789

- Liveansicht der Wärmepumpe richtet sich nach deiner Anlage: eigene Bilder für Monoblock, Monoblock innen, Split, Hydrosplit und Wärmepumpen mit Erdreich, Grundwasser oder kalter Nahwärme
- Solarthermie, Heizstab und Warmwasserspeicher erscheinen nur, wenn es sie gibt. Wärmetauscher stehen auf der eingetragenen Höhe, ein einzelner nimmt den ganzen Speicher ein
- Räume stehen mit ihren Namen und Temperaturen im Haus, bei Einzelraumregelung mit Stellventil. Dazu kommen Fußbodenheizung oder Heizkörper und ein Puffer im Rücklauf, im Vorlauf oder als Trennung
- Die Liveansicht gibt es jetzt auch ohne HeishaMon, sobald der Wärmepumpe Vorlauf, Rücklauf, Verdichter oder Heizleistung zugeordnet ist, etwa aus Home Assistant
- Neue Messwerte „Sole vom Erdreich“ und „Sole zum Erdreich“
- Vorführung mit Auswahl der Bauart

## v788

- Anlage: Neuer Schritt „Räume“. Zur Wahl stehen deine Raumliste und die Räume aus Homematic, Hue und Home Assistant, Thermostate und Fühler kommen gleich mit
- Liveansicht der Wärmepumpe zeigt jetzt auch die Räume mit Temperatur, Sollwert und Ventilöffnung, wie schon die Gasheizung. Im Wärmeschema stehen sie ebenso
- Fühler von Hue-Bewegungsmeldern, Klimaanlagen und Luftsensoren im Haus lassen sich Räumen zuordnen
- Stellventile am Verteiler einer Fußbodenheizung zählen zum Raum, dem sie in der Zentrale zugeordnet sind
- Größe und helle oder dunkle Ansicht stehen nur noch unter „Visualisierung“, erreichbar für alle Nutzer
- Behoben: Bei Homematic IP mit HCU wurden gleiche Thermostate aus verschiedenen Räumen zu einem Raum zusammengefasst, mit gemittelter Temperatur

## v787

- Menü am Rechner kompakter: schmaler, engere Zeilen, die Auswahl für Größe und Ansicht ist eingeklappt
- Menü: Auswertung, Tagesverlauf, Steuerung und Fahrplan stehen in der Gruppe „Wärmepumpe“. Am Handy bleibt alles flach, die Gruppe ist dort nur eine Zwischenüberschrift
- Wärmeschema und Stromschema: Ein Tipp auf ein Gerät zeigt alle Seiten, die es dafür gibt, und öffnet sie gleich für dieses Gerät
- Liveansicht erscheint nur noch für Wärmepumpen mit HeishaMon und Gasheizungen mit passenden Messwerten. Sonst zeigt das Wärmeschema die Anlage
- Abgeschaltete Geräte, die laut bestätigter Anlage in Betrieb sind, behalten ihre Seiten im Menü
- Behoben: Eine Warmwasser-Wärmepumpe an einer Messsteckdose blendete eine leere Auswertung ein

## v786

- Stromschema: Alle Speicher stehen in einer Spalte, egal ob sie an der PV-Anlage oder am Hausnetz hängen
- Stromschema: Smart Meter Gateway, Steuerbox und FLUX stehen als eigene Zeile „Messen und Steuern“ darunter statt zwischen den Stromleitungen
- Stromschema: Zwischenzähler sind kein eigenes Kästchen mehr. Die Geräte dahinter stehen zusammen in einem, mit dem Wert des Zählers
- Anlage: Beim Zwischenzähler (bisher „Weiterer Stromzähler“) kreuzt du direkt an, welche Geräte er zählt
- Lange Gerätenamen mit gleichem Anfang bleiben im Schema unterscheidbar

## v785

- Anlage: Auch abgeschaltete Geräte werden vorgeschlagen, etwa DC-Speicher im Winter. „Übernehmen“ trägt Ladegerät, Einspeisung und die zugehörige PV-Anlage gleich mit ein
- Verbindungen: Ein Gerät mit eigenem Stromzähler steht nur noch einmal in der Liste, der Zähler darunter. Ebenso DC-Speicher mit Ladegerät und Einspeisung
- Verbindungen: Unter „Gehört zu“ lässt sich ein neues Gerät direkt eintragen. Was bewusst nicht zur Anlage gehört, steht in einem eigenen Abschnitt
- Steckdosen, die nur schalten, brauchen kein Gerät mehr und stehen bei der Haustechnik
- Der Wasserzähler hat einen eigenen Schritt in der Abfrage und steht im Wärmeschema vor den Zapfstellen, mit dem Verbrauch von heute
- Die Seite „Smart Meter Gateway“ erscheint auch, wenn FLUX das Gateway gerade nicht abfragt
- Neue Vorgabe für das Menü: Warmwasser steht bei der Wärme, Rückblick, PV-Anlagendaten und Netzsteuerung beim Strom, Anomalien in den Einstellungen. Ein selbst angeordnetes Menü bleibt, wie es ist

## v784

- Mehrere Wärmepumpen und Speicher werden getrennt aufgezeichnet und ausgewertet. Auf den Seiten für Wärmepumpe und Warmwasser wählst du das Gerät, die Auswertung zählt auf Wunsch alle Wärmepumpen zusammen
- Auswertungen rechnen mit der bestätigten Anlage: Sie bestimmt, welches Gerät Heizung oder Warmwasser versorgt und welchen Speicher es lädt. Pufferspeicher zählen nicht mehr als Warmwasser
- Elektrische Direktheizungen und Durchlauferhitzer mit Stromzähler stehen in der Wärmebilanz
- Kachel „Wärmepumpe“ je Gerät
- Fahrplan, Steuerung und Regeln gelten weiter für eine Wärmepumpe mit HeishaMon. Bei mehreren steht dabei, für welche
- Behoben: Bei zwei Wärmepumpen oder zwei Speichern liefen die Messwerte in einer Reihe zusammen

## v783

- Räume bekommen in der Anlage ihre Thermostate und Fühler zugeordnet. Das Wärmeschema zeigt Temperatur, Sollwert und Ventilöffnung
- Scheitholz und Hackschnitzel als Brennstoff, mit Lieferungen, Kosten und CO₂ wie bei Pellets
- Einzelne Werte aus Home Assistant lassen sich auch bei Geräten mit eigener Anbindung ergänzen, etwa bei einer Wärmepumpe mit HeishaMon
- Behoben: Bei einer Wärmepumpe mit HeishaMon ohne eigenen Stromzähler zählte die abgegebene Wärme als Stromverbrauch. Jetzt gilt die Stromaufnahme, die HeishaMon meldet. Dafür die Verbindung der Wärmepumpe einmal öffnen und speichern

## v782

- Neue Seiten „Wärmeschema“ und „Stromschema“: die ganze Anlage mit aktuellen Werten, Bewegung zeigt, wo gerade etwas fließt und in welche Richtung. Sie erscheinen, sobald die Anlage bestätigt ist
- Was niemand misst, bleibt blass. Geschätzte Werte tragen ein „≈“
- Am Handy stehen die Spalten der Schemata untereinander
- Tippen auf ein Gerät zeigt Einzelheiten und führt zur passenden Auswertung

## v781

- Anlage: Jedes Gerät zeigt seine Messwerte mit aktuellem Stand und Herkunft, dazu was fehlt und wofür FLUX es braucht
- Messwerte lassen sich direkt am Gerät zuordnen: aus vorhandenen Werten, einem eigenen Stromzähler oder einem Sensor aus Home Assistant
- Neue Verbindungen entstehen aus dem Gerät heraus, Rolle und Gerätetyp sind dann schon eingetragen
- „Quellen“ heißt jetzt „Verbindungen“ und ist nach den Geräten der Anlage gegliedert. Was keinem Gerät zugeordnet ist, steht getrennt

## v780

- Anlage: Smart Meter Gateway und Steuerbox (EEBUS oder Schaltkontakte) sind eigene Bausteine beim Strom, mit Angabe, welche Geräte der Netzbetreiber begrenzen darf und ob FLUX die Leistung verteilt
- Schema Strom: Messdaten und Steuerbefehle gepunktet, begrenzte Geräte mit der Marke § 14a oder § 9
- Lüftungsanlagen (KWL) mit eigenem Schritt in der Abfrage: Bauart, Wärme- und Feuchterückgewinnung, Luftmenge, Sommer-Bypass, Vor- und Nachheizung, Erdwärmetauscher, Abluft für eine Wärmepumpe

## v779

- Neue Seite „Einstellungen, Anlage“: erfasst, welche Technik im Haus ist und wie sie verbunden ist, mit Schritt-für-Schritt-Abfrage, Prüfung auf Widersprüche und je einem Schema für Wärme und Strom
- Möglich sind auch Mischformen: mehrere Erzeuger an einem Puffer, Solarthermie mit Heizungsunterstützung, Kombispeicher, Frischwasserstation, Ofen mit Wassertasche, Durchlauferhitzer, Monoblock und Split-Bauarten
- Bestehende Installationen: FLUX schlägt einen Entwurf aus den Quellen vor, der erst nach deiner Bestätigung gilt
- Neue Installationen: Der Assistent fragt zuerst, was es im Haus gibt, und überspringt danach, was fehlt. Quellen lassen sich erst danach anlegen
- Die Anlage ist Teil von Import und Export. Auswertungen und Regelung bleiben unverändert

## v778

- Liveansicht für Gasheizungen: Flamme, Wärmetauscher, Kondensat, Vorlauf und Rücklauf, Speicher und Räume mit Ventilöffnung, dazu Brennwertnutzung und eine Vorführung. Neben einer Wärmepumpe mit HeishaMon per Umschalter
- Brennstoffzähler, die Warmwasserbetrieb melden, erscheinen auf der Seite „Warmwasser“ als Erzeuger. Kleinste Leistung des Brenners und „0 % heißt kleinste Stufe“ einstellbar
- Ventilöffnung aus CCU3 und HCU, aus Home Assistant über einen ausgewählten Sensor
- Übernahme aus dem Energie-Dashboard: Vor dem Anlegen steht bei jedem Wert der Sensor, und er lässt sich ändern
- Die Bedeutung eines Messwerts wird immer ausdrücklich zugeordnet und nie mehr aus Bezeichnungen, Räumen oder der Reihenfolge abgeleitet. Umbenennen ändert an Auswertungen nichts
- Fühler einer Zentrale zählen nur als Raum oder außen, wenn das bei der Quelle eingetragen ist
- Solarthermie wird nicht mehr am Namen erkannt, sondern bei der Quelle gewählt
- Bestehende Quellen: Beim ersten Start trägt FLUX die bisher am Namen erkannten Zuordnungen einmalig ein und sichert den alten Stand. Bitte unter „Quellen“ kurz prüfen

## v777

- Home Assistant: Licht, Rollläden, Schalter, Tür- und Fensterkontakte, Bewegungsmelder, Thermostate, Temperatur und
  Feuchte lassen sich gesammelt übernehmen, egal ob sie dort über Homematic, Hue, Zigbee oder Matter laufen. Sie
  erscheinen auf der Statusseite, als Kacheln, in Regeln und bei der Auskühlung des Hauses. Auszuwählen unter
  *Einstellungen, Home Assistant, Licht, Rollläden und Räume*.
- Gelesen und geschaltet wird nur, was dort ausgewählt ist. Schlösser, Alarmanlagen, Garagen und Tore stehen nicht zur
  Wahl, Thermostate zeigt FLUX nur an.
- Der Urlaubsmodus überwacht jetzt auch Bewegungsmelder von Homematic und aus Home Assistant.

## v776

- Home Assistant: FLUX erkennt Wärmepumpen, Wallboxen und Elektroautos und ordnet ihre Werte selbst zu. Damit
  funktionieren Auswertung, Tagesverlauf und Wärmebilanz auch für Wärmepumpen ohne HeishaMon und die Seite
  *Elektroauto* auch ohne evcc oder Pleos. Gesteuert wird aus Home Assistant heraus nichts.
- Ladevorgänge einer Wallbox aus Home Assistant leitet FLUX aus dem gemessenen Verbrauch ab, mit Sonnenanteil und
  Kosten und auch für übernommene vergangene Werte.
- Im Quellen-Editor haben Wärmepumpe, Wallbox und Auto feste Felder für die Werte aus Home Assistant.
- Der Wärmezähler einer Wärmepumpe wird mit in die Vergangenheit übernommen. Fehlt eine laufende Wärmeleistung,
  kommt die Arbeitszahl aus dem Wärmezähler.
- Elektroautos ohne gemeldeten Standort zeigen keine leere Karte mehr.

## v775

- Home Assistant: FLUX übernimmt auf Wunsch die Zuordnung aus dem Energie-Dashboard und legt Netz, PV, Speicher, Gas,
  Fernwärme, Wasser und Geräte auf einmal als Quellen an. Zu finden im Einrichtungsassistenten beim Stromzähler und
  unter *Einstellungen, Home Assistant*. Geräte, die schon in einem anderen stecken, sind nicht vorgewählt.
- Home Assistant: Vergangene Werte lassen sich übernehmen, so weit die Langzeitstatistik dort zurückreicht. Gefüllt
  wird nur die Zeit vor der eigenen Aufzeichnung. Das Übernommene lässt sich wieder entfernen.
- Geräte aus Home Assistant, die nur einen Zählerstand melden, erscheinen jetzt mit Verbrauch und gemittelter
  Leistung. Netz, PV und Speicher, die nur eine Leistung melden, bekommen einen eigenen Zählerstand.
- Mehrere Bezugszähler, etwa für Hoch- und Niedertarif, ergeben zusammen einen Netzanschluss.
- Behoben: Ohne Einspeisezähler schrieb FLUX keine Viertelstundenwerte und keine Tagesbilanz.

## v774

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

## v773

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

## v772

- Vor einem Update sichert FLUX weiterhin die Datenbank, behält aber nur noch die letzte Sicherung. Ältere im Ordner
  `sicherungen` entfernt es beim Start selbst.
- Fünf Videos zu Einrichtung, Strom, Wärme, Energy Sharing und Wasser sind in der README verlinkt.
- Handbuch: Die Zeile für automatische Updates mit Docker braucht `sudo crontab -e`.

## v771

- Push-Nachricht bei falscher PIN, unbekannter Karte oder gerade nicht gültiger Berechtigung. Den Kanal wählst du unter
  *Benachrichtigungen* bei „Falsche PIN oder unbekannte Karte“.
- *Benachrichtigungen* hat ein Protokoll mit den letzten 100 gesendeten Nachrichten. Es zeigt auch, welche nicht
  ankamen und warum, etwa weil einer Push-Aktion kein Kanal zugeordnet ist. Bisher fielen solche Nachrichten still weg.

## v770

- Solarthermie ohne Wärmemengenzähler: FLUX schätzt die gewonnene Wärme daraus, wie sich der Speicher erwärmt, während die
  Solarpumpe läuft. Sie erscheint in Warmwasser, Wärmebilanz und Rückblick, auch rückwirkend, und ist als geschätzt
  gekennzeichnet.
- Das Feld „Eigene Formel für die gespeicherte Wärme“ entfällt. FLUX rechnet mit Inhalt und Fühlerhöhen des Speichers.

## v769

- Der Einrichtungsassistent hat einen eigenen Schritt *Heizung*: Wärmepumpe, Gas, Fernwärme, Öl, Pellets oder Flüssiggas
  wählen, Gerät prüfen oder von Hand ablesen, bei Gas und Fernwärme gleich den Preis eintragen.
- *Verbindung testen* zeigt bei HeishaMon schon vor dem Speichern, ob wirklich eine Wärmepumpe antwortet.

## v768

- Die *Wärmebilanz* erscheint jetzt auch ohne Brennstoffzähler, sobald es einen Wärmeerzeuger gibt, etwa eine Wärmepumpe.
  Der Rückblick zeigt „Woher kam die Wärme“ ab zwei Erzeugern.
- Gas- und Fernwärmevertrag kennen Anbieter, Sofort- und Neukundenbonus. Boni zählen wie beim Strom anteilig im ersten Jahr.
- Häuser ohne Wärmepumpe haben eine eigene Liveansicht mit allen Erzeugern, Heizung und Warmwasser. Seiten, die eine
  Wärmepumpe brauchen, erscheinen dort nicht mehr im Menü.
- Die Kurzfassung der Liveansicht am Handy zeigt den zweiten Wärmeerzeuger, mehrere Kessel stehen alle in der Liste.
- Bei Gas-, Öl- und Fernwärmegeräten steht in den Quellen, welcher Brennstoffzähler dazugehört.
- Gaszähler aus Home Assistant werden als Brennstoffzähler vorgeschlagen. Das Beispielhaus hat einen Pelletofen.

## v767

**Gas, Öl, Pellets und Fernwärme**

- Neue Quellenrolle „Brennstoffzähler“. Der Verbrauch kommt von einem Zähler, einem Füllstand, der Laufzeit des Kessels
  oder aus Ablesungen von Hand.
- Neue Seite *Brennstofftarif*: Gas- und Fernwärmevertrag je Zeitraum, Lieferungen, Ablesungen, Vorrat und Reichweite.
- Neue Seite *Wärmebilanz*: Wer hat wie viel Wärme geliefert, was hat die Kilowattstunde gekostet, wie viel CO₂ ist
  entstanden? Eigener Strom der Wärmepumpe zählt mit der entgangenen Einspeisevergütung.
- Der Rückblick zeigt Herkunft der Wärme, Energiekosten und verursachtes CO₂ insgesamt, Warmwasser zeigt Kosten je Erzeuger.
- Brennstoffe erscheinen in der Gesamtansicht, als Kachel, in der Liveansicht der Wärmepumpe und in Home Assistant.
- Regeln kennen den Wärmepreis beider Erzeuger und den Preisvorteil der Wärmepumpe.
- Ohne Brennstoffzähler ändert sich nichts.

**Regeln per MQTT starten**

- Geräte am Broker starten und beenden Regeln mit einer Nachricht an `flux/regel/start` und bekommen eine Antwort. Mit
  eigenem Zugang am Broker brauchen sie kein Token.

**Korrekturen**

- Liest ein anderes Programm gerade die Datenbank, wartet FLUX kurz, statt eine Störung zu melden.

## v766

**Warmwasser passt sich dem Haus an**

- Beim Warmwasserspeicher trägst du den Inhalt in Litern ein, auf Wunsch auch die Höhe der Fühler. Daraus rechnet FLUX
  die gespeicherte Wärme. Ein einzelner Fühler genügt. Bestehende Anlagen rechnen wie bisher, bis ein Inhalt eingetragen ist.
- Bei jedem Verbraucher lässt sich wählen, ob und wie er Warmwasser erzeugt: Wärmepumpe, Heizstab, Solarthermie, Gas, Öl,
  Fernwärme oder etwas anderes. Die Leistung, ab der er als laufend zählt, ist einstellbar und gilt überall.
- Neu ist die Messgröße „Wärmezähler“. Damit erscheint die gelieferte Wärme, auch die der Solarthermie.
- Tabelle, Verlauf, Liveansicht und Menü zeigen nur noch, was es im Haus gibt. Neu in der Tabelle ist die Laufzeit.

**Korrekturen**

- Fehlt der Messwert des Warmwasserspeichers oder der Batterie, rechneten Regeln mit 0 °C oder 0 %. Eine Bedingung wie
  „unter 45 °C“ galt dann als erfüllt. Jetzt gilt sie ohne Messwert nie.
- Im Verlauf des Warmwassers waren die Laufzeiten von Heizstab und Solarthermie um eine Viertelstunde verschoben.

## v765

- Die untere Leiste am Handy folgt jetzt dem eigenen Menü. In einen Bereich verschobene Seiten erscheinen auch dort,
  herausgenommene nicht mehr. Umbenannte Bereiche tragen ihren neuen Namen.

## v764

- Auf MQTT-Anmeldung umgestellte Geräte stehen unter *Gesehene Geräte* nicht mehr zusätzlich als „ohne Anmeldung“.
- Reißt die Verbindung eines angemeldeten Geräts ab, gilt seine letzte Nachricht nicht mehr als fremd. Beim RFID-Leser
  konnte das eine falsche Störung auslösen.

## v763

- Diagramme lassen sich auch auf dem Handy sichern: Das Bild erscheint in einem Fenster und lässt sich durch langes
  Drücken sichern oder teilen.
- Elektroauto: Ladevorgänge unterwegs übernehmen Menge und Kosten aus dem Ladeplaner, mit Tarif, Rabatt, Guthaben und
  Cashback. Bisher fehlten die Kosten, wenn kein eigener Preis eingetragen war, und zwei gleiche Stopps an einem Tag
  zählten nur einmal.
- Weitere Ladevorgänge unterwegs lassen sich auf derselben Seite von Hand eintragen, ändern und löschen.
- *Autarkie und Sonneneinstrahlung* nennt jetzt auch die Ladestunden ohne Sonne und weist darauf hin, wenn evcc
  deutlich mehr geladen hat, als FLUX aufgezeichnet hat.

## v762

**Updates nachts von selbst**

- Unter *Hilfe, Über FLUX* lässt sich einschalten, dass FLUX neue Versionen nachts selbst einspielt, auf Wunsch zu
  einer anderen Uhrzeit. Vorgabe ist aus.
- Eingespielt werden nur signierte Versionen, während des Urlaubsmodus keine. Eine gescheiterte Version wird nicht noch
  einmal von selbst versucht.

**Regeln**

- Eine Regel, die nach Ablauf ihrer Zeit endet oder von Hand gestoppt wird, schaltet nicht sofort wieder ein, wenn ihre
  Bedingung noch gilt. Sie wartet, bis die Bedingung mindestens zwei Minuten nicht erfüllt war.
- Einmalige Regeln lösen nach einem Neustart von FLUX nicht noch einmal aus.
- Eine von Hand gestartete, nicht scharfe Regel bleibt nach einem Neustart als laufend sichtbar und lässt sich stoppen.
  Das gilt auch für die Regel des Urlaubsmodus.

**Geräte**

- Erreicht der Fahrplan die Wärmepumpe nicht, versucht FLUX es jede Minute wieder, bis zu zwölf Stunden lang oder bis
  ein späterer Schaltpunkt etwas anderes will.
- Lüftung und Klimaanlage zeigen keine alten Werte mehr, wenn das Gerät die Verbindung verloren hat oder lange nichts
  gesendet hat.

## v761

**Urlaubsmodus**

- Eigene Seite unter *Sicherheit* statt versteckt bei den Anomalien.
- Neue Kachel für die Übersicht zum Ein- und Ausschalten, auf Wunsch mit letztem Tag. Danach schaltet er sich selbst
  aus. Er lässt sich auch im Voraus planen.
- Eine Regel deiner Wahl läuft während des Urlaubs mit, zum Beispiel um die Heizung abzusenken.
- Er arbeitet auch bei ausgeschalteter Anomalie-Erkennung. Schalten darf ihn, wer *Bedienen* und
  *Türschloss und Alarmanlage* hat.
- Neue Installationen bekommen die mitgelieferten Regeln „Urlaubsmodus“ und „Wasserverbrauch im Urlaub“ nicht mehr.
  Vorhandene bleiben unverändert.

**Zugangskontrolle**

- Nach fünf falschen Eingaben in Folge nimmt das Tastenfeld fünf Minuten keine PIN an, danach mit jedem weiteren
  Fehlversuch doppelt so lange, höchstens eine Stunde. Karten öffnen weiter. FLUX meldet es sofort als Störung, auch
  aufs Handy.

## v760

**Sichere Voreinstellung**

- Neue Installationen sind sofort geschützt. Das Passwort lautet beim ersten Mal `flux` und muss gleich geändert werden,
  vorher ist alles andere gesperrt. Bestehende Installationen ändern sich nicht.
- Ein zurückgesetztes Passwort öffnet FLUX nicht mehr für alle, sondern gilt wieder als `flux` bis zur Änderung.
- In der App für Home Assistant bleibt der direkte Zugang gesperrt, bis du in der Seitenleiste ein Passwort festlegst.

**Behoben**

- Ein verstummter Zähler an einem externen MQTT-Broker galt weiter als aktuell, und die Speicher regelten auf dem
  eingefrorenen Wert. FLUX hält die Regelung jetzt an und meldet den Ausfall, wie bei anderen Zählern auch.
- Ein geändertes MQTT-Passwort einer Quelle oder Senke wirkte erst nach einem Neustart.
- Am Tastenfeld getippte Kartennummern öffnen nicht mehr. Dort gelten nur noch PINs.
- Der Fahrplan der Wärmepumpe konnte einen Schaltpunkt auslassen, wenn der Minutentakt verrutschte oder der Rechner
  kurz im Ruhezustand war. Er wird jetzt nachgeholt.
- Messwerte einlesen mit „vorhandene behalten“ brach ab, sobald PV-Prognosen enthalten waren.
- Beim Sichern fehlten die Push-Kanäle mit ihrer Zuordnung, der Standort sowie Fahrplan und Profile der Wärmepumpe, bei
  den Messwerten drei Kennzahlen der Wärmepumpe.
- Beim Löschen oder Sichern eines Tages wurde die letzte Viertelstunde des Vortags mitgenommen und die eigene vergessen.
- Smart-Meter-Gateway: Zählerstände mit Dezimalpunkt und in Wh wurden falsch gelesen.
- Tagesübersicht und Auswertung des Energy Sharings laden bei langem Verlauf deutlich schneller.

**Unter der Haube**

- 60 neue Tests. Automatisch geprüft werden jetzt alle Schnittstellen, Datensicherung, Zugangskontrolle, Fahrplan,
  Updates, Kennzahlen, Auffälligkeiten und die Gerätetreiber für Lüftung, Klima, Wallbox, Speicher und Gateway.

## v759

**Behoben**

- Der RFID-Leser wurde fälschlich als Quelle ohne Werte gemeldet („Invalid URL“), obwohl er per MQTT verbunden war.
- FLUX achtet jetzt auf die regelmäßige Meldung des Lesers. Bleibt sie aus, zeigt die Zugangskontrolle nach 90 Sekunden
  „offline“, nach drei Minuten erscheint eine Störung. Bisher blieb ein still ausgefallener Leser auf „online“ stehen.

## v758

**Nutzer und Berechtigungen**

- Mehrere Nutzer mit eigenem Namen und Passwort, unter *Einstellungen, Zugriffsschutz*. Drei Stufen: *Ansehen*,
  *Bedienen* (schalten, Wallbox, Warmwasser, Regeln starten) und *Verwalten* (alles).
- Kameras, Türschloss mit Alarmanlage und der Standort des Autos sind eigens freizugeben.
- *Wer hat was geschaltet?* zeigt die letzten Schaltvorgänge mit Namen.
- Zugangsschlüssel für Programme gibt es jetzt auch mit „Lesen und schalten“, ohne Zugriff auf Einstellungen.
- Wer bisher angemeldet war, bleibt es und ist Verwalter. Solange es nur einen Nutzer gibt, ändert sich beim
  Anmelden nichts.

**Behoben**

- Beim Ändern des Passworts konnte die Bestätigung ausbleiben, obwohl es geändert war.

## v757

**MQTT-Broker absichern**

- **Wichtig, wenn du einen RFID-Leser nutzt:** Bisher konnte jeder im Heimnetz Karten und PINs mitlesen und selbst
  senden. Unter *Einstellungen, Zugriffsschutz* lässt sich das jetzt abstellen. Eingeschaltet wird der Schutz von Hand,
  damit nach dem Update nichts ausfällt.
- Geräte bekommen eigene Zugänge mit Benutzer und Passwort. FLUX zeigt, welches Gerät sich schon anmeldet.
- Zwei Stufen: nur den RFID-Leser schützen, oder die Anmeldung für alle Geräte verlangen.
- Wird ein Gerät abgewiesen, meldet FLUX das als Störung.
- PINs stehen nicht mehr im Protokoll und nicht in der MQTT-Übersicht unter *Status*.

## v756

**FLUX als App für Home Assistant**

- FLUX lässt sich jetzt als App in Home Assistant installieren, mit eigener Seite in der Seitenleiste. In Home
  Assistant dafür dieses Repository eintragen: `https://github.com/OFFIS-ESC/flux#home-assistant`
- Zu Home Assistant und zum „Mosquitto broker“ meldet sich FLUX dort selbst an, ohne Token und Passwort.
- In der Seitenleiste genügt die Anmeldung bei Home Assistant, nur Administratoren kommen hinein. Der direkte Zugang
  im Heimnetz ist weiter durch das Passwort von FLUX geschützt.
- FLUX ist in den Sicherungen von Home Assistant enthalten und wird dort aktualisiert.
- Für andere Installationen ändert sich nichts. Neu ist nur, dass FLUX auch unter einem Unterpfad läuft, etwa hinter
  einem Reverse-Proxy.

## v755

**FLUX aus Home Assistant bedienen**

- Neu unter *Einstellungen, Home Assistant*: Funktionen einzeln freigeben, ab Werk ist alles gesperrt. Zur Wahl
  stehen Speicherregelung, Wärmepumpe, Wallbox (Lademodus, Ladelimit), Klimaanlagen, Lüftung, schaltbare
  Geräte und Regeln.
- Türschlösser und Alarmanlage lassen sich nicht freigeben, auch nicht über eine Regel, die sie schaltet.
- Klappt ein Befehl nicht, erscheint das als Störung in FLUX und in Home Assistant.

**Behoben**

- Nach dem einmaligen Aufheizen von Warmwasser kehrt die Wärmepumpe jetzt zur vorherigen Betriebsart zurück.
  Bisher blieb sie auf „Heizen + Warmwasser“. Auch die vorherige Zieltemperatur wird zuverlässig
  wiederhergestellt, ebenso nach einem Neustart von FLUX während des Aufheizens.
- Gesicherte Profile der Wärmepumpe enthalten jetzt alle Einstellungen. Bisher fehlten die Betriebsart und
  Werte, die nicht als Messwert ausgewählt waren. Ältere Profile am besten neu sichern.
- Derselbe Befehl an die Wärmepumpe kurz nacheinander wird nicht mehr verschluckt.

## v754

**Geräte aus Home Assistant nutzen**

- Sensoren aus Home Assistant können jetzt Quellen in FLUX sein: Zähler, PV, Speicher, Verbraucher,
  Temperaturen. FLUX schlägt für jedes Gerät Rolle und Werte vor und rechnet Einheiten selbst um.
- Schalter, Licht und Lüfter aus Home Assistant lassen sich über Regeln und Kacheln schalten. Schlösser,
  Alarmanlagen und Tore bleiben ausgenommen.
- Fehlt ein Messwert, gilt die Quelle als ausgefallen, FLUX rechnet nicht mit 0 weiter. Bleibt ein Netzzähler
  länger als 30 Sekunden stehen, regelt FLUX danach keine Speicher mehr.
- Einzurichten unter *Einstellungen, Home Assistant* mit Adresse und Zugriffstoken. Dort stehen jetzt beide
  Richtungen getrennt.

## v753

**Home Assistant**

- Neu unter *Einstellungen, Home Assistant*: FLUX meldet sich dort selbst als Gerät an. Dazu kommt je
  PV-Anlage, Speicher, Verbraucher, Wärmepumpe und Wallbox ein eigenes Gerät. Nötig sind nur Adresse und
  Zugang des MQTT-Brokers.
- Mit echten Zählerständen für das Energie-Dashboard, dazu Preise samt Börsenpreisen für morgen, PV-Prognose,
  Kosten, Autarkie, Störungen und verfügbare Updates.
- Fällt FLUX oder eine Quelle aus, zeigt Home Assistant das an, statt alte Werte stehen zu lassen. Aussetzer
  eines Zählers verfälschen die Statistik dort nicht.
- Bedienen lässt sich FLUX darüber noch nicht.

## v752

**Fehler sichtbar machen**

- Neu: Klappt etwas nicht, steht es auf der Gesamtansicht und unter *Status*, mit der Folge und einem
  Rat. Bisher landete vieles davon nur im Protokoll oder nirgends. Auf Wunsch gibt es eine Push-Nachricht.
- Konnte eine Regel ein Gerät nicht schalten, wird das jetzt gemeldet.
- Reißt die Verbindung zu FLUX ab, zeigt die Oberfläche das deutlich an und nennt den Stand der Werte.
- Kacheln melden, wenn ein Befehl nicht ausgeführt wurde.
- Programmfehler der Oberfläche stehen im Protokoll unter *Hilfe, Debugging*.

**Behoben**

- Ein unerwarteter Fehler in einer Schnittstelle konnte FLUX beenden. Jetzt wird er beantwortet und
  protokolliert, FLUX läuft weiter.
- Eine falsch eingestellte Quelle füllte das Protokoll mit immer derselben Warnung.
- Eine volle Platte konnte FLUX schon beim Schreiben ins Protokoll beenden.
- Wetter, Spritpreise, Fahrzeugdaten und CO₂ galten für die Anomalie-Erkennung als ausgefallene Quelle.

## v751

**Signierte Updates**

- FLUX kann jetzt prüfen, ob ein Update-Paket wirklich vom FLUX-Projekt stammt. Veränderte oder falsch
  signierte Pakete werden abgelehnt. Aktiv wird das, sobald der Schlüssel des Projekts hinterlegt ist.
- Selbst gebaute Pakete ohne Signatur lassen sich weiter von Hand einspielen, dann mit einer Rückfrage.

**Unter der Haube**

- Die drei größten Dateien des Servers sind nach Themen aufgeteilt. Am Verhalten ändert sich nichts.
  Eine Übersicht steht in `CONTRIBUTING.md`.

Neu seit v748 sind außerdem die Demo (`bash demo.sh`), der Assistent für die erste Einrichtung und
behobene Fehler bei Kosten, Regeln und Netzsteuerung, siehe v749 und v750.

## v750

Speicherregelung, Regeln, Netzsteuerung und Abrechnung werden jetzt vor jeder Veröffentlichung
automatisch geprüft. Dabei sind einige Fehler aufgefallen und behoben.

Neu seit v748 sind außerdem die Demo mit einem erfundenen Haus (`bash demo.sh`) und der Assistent für die
erste Einrichtung, siehe v749.

**Kosten**

- Festpreis mit § 14a Modul 3: Der Zu- oder Abschlag beim Netzentgelt wurde in den Tageskosten doppelt
  gerechnet. Auch vergangene Tage stimmen jetzt, denn die Kosten werden immer neu berechnet.
- An den Tagen der Zeitumstellung bekommt jede Stunde den richtigen Börsenpreis. Im Herbst zählt die
  doppelte Stunde ganz mit.
- Bei Tagen mit Stundenpreisen, also bis September 2025, passt der Börsenpreis wieder zur Uhrzeit.

**Einspeisung begrenzen (§ 9)**

- Ohne eingetragene Nennleistung hob sich die Drosselung teilweise wieder auf.
- Nach dem Scharfschalten wird der aktuelle Wert sofort gesendet, nicht erst bei der nächsten Änderung.
- Wird die Umsetzung oder die EEBUS-Anbindung ausgeschaltet, bleibt kein Wechselrichter gedrosselt.
- Ein aktives Limit übersteht einen Neustart von FLUX.
- Ohne frische Netzmessung wird die Erzeugung auf den erlaubten Wert begrenzt.
- Wechselrichter ohne aktuellen Messwert werden einbezogen, wenn die anderen nicht reichen.
- Die Einstellung „Nachregeln alle“ wirkt jetzt, mindestens sind es fünf Sekunden.

**Regeln**

- Von mehreren Regeln mit Tageswechsel lief nur die erste, jetzt laufen alle.
- Antwortete ein Gerät langsam, konnte eine einmalige Regel mehrfach schalten.
- Nach einem Neustart warten Regeln, bis Messwerte vorliegen. Vorher galten fehlende Werte kurz als null.

## v749

**Demo**

- FLUX lässt sich mit einem erfundenen Haus ansehen: mit `bash demo.sh` oder per Docker mit
  `FLUX_DEMO=1`. Verlauf, Livewerte und Prognosen passen zusammen, und Schalten wirkt nur auf das
  Beispielhaus. Die Demo nutzt eine eigene Datenbank und stellt keine Verbindung nach außen her.

**Einrichtung**

- Eine neue Installation begrüßt dich mit einem Assistenten für Passwort, Standort, Stromzähler,
  PV-Anlage und Tarif. Er fragt das Gerät ab, schlägt die passenden Werte vor und zeigt sie zur
  Kontrolle an.
- Die Ermäßigungen nach § 14a EnWG sind bei neuen Installationen ausgeschaltet. Vorhandene
  Einstellungen bleiben, wie sie sind.

**Behoben**

- Gespeicherte Wetterwerte waren um den Abstand zur Weltzeit verschoben, im Winter um eine, im
  Sommer um zwei Stunden. Die letzten 14 Tage werden beim nächsten Abruf berichtigt.
- Eine Wetter-Quelle erzeugt keine Fehlermeldungen im Protokoll mehr.

## v748

**Behoben**

- Status: Senken, die Daten per MQTT senden, zeigen jetzt die gesendeten Werte statt einer
  Zählerleistung, dazu Topic, letzte Sendezeit und ob die Verbindung zum MQTT-Broker steht.
- Eine Senke, die von „Stromzähler nachbilden“ auf „Daten per MQTT“ umgestellt wurde, meldet sich
  bei Speichern nicht mehr als Zähler.

## v747

**Neu**

- Elektroauto: Bei Wallboxen, die ihre Phasen nicht selbst umschalten, lässt sich die Stellung des
  Schalters (1- oder 3-phasig) jetzt in FLUX einstellen und wird an evcc gemeldet.

## v746

**Neu**

- Hinweis auf der Übersicht, wenn es eine neue Version gibt, mit den Änderungen. Er lässt sich je
  Version ausblenden. Auf Wunsch kommt zusätzlich eine Nachricht aufs Handy.
- Updates per Knopf: FLUX lädt und prüft das Paket, sichert die Datenbank und startet neu. Läuft die
  neue Version nicht, kehrt FLUX von selbst zur bisherigen samt Daten zurück. Dafür muss ein Passwort
  gesetzt sein.
- ZIP-Dateien neuer Versionen lassen sich in der Oberfläche einspielen.
- `einrichten.sh` richtet FLUX auf Mac und Linux einmalig in `~/FLUX` ein. Danach startet es nach
  jedem Rechnerneustart und nach einem Absturz von selbst.

**Geändert**

- Zu jeder Veröffentlichung gibt es zusätzlich ein fertig gebautes Paket.
- Beim Beenden schließt FLUX die Datenbank ordentlich.

## v745

**Geändert**

- Kacheln der Gesamtansicht im neuen Aussehen: ein Symbol je Art, darunter Name und Zustand, rechts
  der Schalter oder der wichtigste Messwert. Ist etwas eingeschaltet, füllt sich das Symbol farbig.
- Ordner zeigen, was in ihnen steckt und wie viele Geräte darin eingeschaltet sind.
- Helligkeit von Leuchten lässt sich direkt auf der Kachel regeln. Betriebsart, Lüfter und Lamelle
  der Klimaanlage öffnen sich in einem eigenen Fenster.
- Beim Anpassen sind die Bedienelemente ausgeblendet. So wird beim Verschieben nichts geschaltet.
- Fenster zum Hinzufügen von Kacheln und zum Bearbeiten von Szenen neu gestaltet.

**Behoben**

- Zahlen auf den Kacheln haben ein Komma statt eines Punkts.
- Ohne angestecktes Auto zeigte die Kachel 0 % Ladestand. Jetzt steht dort „nicht angesteckt“.
- Die Betriebsart der Klimaanlage war in der Auswahl nicht immer richtig vorbelegt.

## v744

**Behoben**

- Heizkurve: Beim Anfassen eines Punktes wechselte die Skala, und der Wert sprang um mehrere
  Grad. Jetzt bleibt die Skala während des Ziehens stehen.
- Verbraucher: Bei Speichern stand an früheren Tagen immer 0,00 kWh Einspeisung. Dort steht
  jetzt nur noch die geladene Energie, die Einspeisung zeigt der Verlauf des Geräts.
- Hinweistexte zu Speichern und Energy Sharing nennen die Rollen so, wie sie in der Auswahl
  der Quellen stehen.

## v743

**Neu**

- Eigene Seite *Wassertarif* im Bereich Wasser.
- DOI zum Zitieren in der README und unter *Über FLUX*.

**Geändert**

- Das Menü ist nach Bereichen gegliedert: Strom, Wärme, Mobilität, Wasser und Sicherheit.
  Den Sammelpunkt *Details* gibt es nicht mehr. Selbst angelegte Menüs bleiben erhalten.
- Der *Stromtarif* steht jetzt im Bereich Strom.

## v742

Erste Version mit fertigem Paket auf GitHub. Sie enthält alle Neuerungen aus v741:
Zugriffsschutz, dunkle Ansicht, Hinweis auf Updates und Betrieb mit Docker.

**Behoben**

- Fahrplan der Wärmepumpe: Eigener PV-Strom zählt jetzt mit der vollen entgangenen
  Einspeisevergütung. Bisher war sie um den Faktor 100 zu klein. Angezeigte Kosten steigen
  dadurch etwas, empfohlene Zeiten können sich verschieben.

## v741

**Neu**

- Zugriffsschutz mit Passwort, Übersicht angemeldeter Geräte und eigenen Schlüsseln für
  Taster und Programme (*Einstellungen, Zugriffsschutz*). Ohne Passwort ändert sich nichts.
- Dunkle Ansicht, je Gerät wählbar: automatisch, hell oder dunkel.
- Hinweis auf neue Versionen, `update-online.sh` holt sie mit einem Aufruf.
- Betrieb als Container mit Docker.
- Automatische Tests bei jeder Änderung.

**Geändert**

- Neue Installationen starten ohne eingetragene Geräte.
- Beim Update wird erst gebaut und dann umgeschaltet. Die Unterbrechung ist dadurch kurz
  und die Datenbank wird vollständig übernommen.
- Fremde Pakete aktualisiert, bekannte Schwachstellen behoben.

**Behoben**

- Liefert ENTSO-E oder der Wetterdienst gerade nichts, bleiben die zuletzt geladenen
  Prognosewerte erhalten.

## v740

- Oberfläche vollständig überarbeitet: einheitliche Seiten, am Handy bedienbar, untere
  Leiste für die wichtigsten Bereiche, drei Größen je Gerät (v730 bis v740).
- Hilfe gekürzt und neu gegliedert.
- SQL-Anweisungen, die Daten verändern, müssen bestätigt werden.
