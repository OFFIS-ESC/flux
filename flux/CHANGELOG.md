## 828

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

## 827

- 3D-Modell: Krüppelwalmdach als neue Dachform, mit einstellbarer Höhe des kleinen Walms am Giebel
- 3D-Modell: Den Kniestock gibst du jetzt auch ohne gezeichnetes Dachgeschoss an. Ein negativer Wert lässt das Dach bis in das Geschoss darunter reichen. Wände und Decken enden dann an der Dachfläche, Anbauten daneben behalten ihre Höhe
- Heizlast: Wo das Dach Außenwände abschneidet, zählt nur die Wandfläche unter der Schräge. 3D-Modell, Gebäudehülle und Heizlast verwenden dieselben Flächen. Fehlen Angaben zum Dach, kürzt FLUX keine Wand

## 826

- Erste Schritte, Vorschau der Heizung: Sie startet mit der Heizung, die du gerade angelegt hast. Bisher erschien eine Wärmepumpe, solange unter „Gebäude & Anlagen“ noch keine Heizung stand
- Die Auswahlfelder der Vorschau überlappen bei mittlerer Fensterbreite nicht mehr
- Gebäude & Anlagen: Auf der Gerätekachel „Warmwasserspeicher“ liegt das Minuszeichen nicht mehr über dem Text
- Quelle „Zentrale“: Bei der Home Control Unit zeigt das Feld „Port“ den Wert, den FLUX tatsächlich verwendet, also 6969 statt 80

## 825

- Saugroboter mit Valetudo (neu): FLUX bindet Roboter mit der freien Software Valetudo direkt im Heimnetz an, gleich welcher Marke. In der Quelle „Saugroboter“ wählst du dafür „Valetudo“ und trägst die Adresse ein
- Saugroboter: Geräte verschiedener Hersteller teilen sich eine Seite mit Karten, Aufträgen, Wochenplan, Kacheln und Statistik. Ein Auftrag kann Räume mehrerer Roboter enthalten, jeder bekommt seinen Teil. FLUX bietet nur an, was die Roboter können
- Eigene Kacheln je Nutzer: Jeder stellt sich die Gesamtansicht über „Anpassen“ selbst zusammen, auch wer nur ansehen darf. Die bisherigen Kacheln bleiben als Vorlage für alle, die nichts ändern
- Nutzer: Verwalter richten Kacheln auch für andere ein, übernehmen sie von jemandem oder ändern die Vorlage. Die Liste zeigt, wer eigene Kacheln hat und wann jemand zuletzt angemeldet war
- Welche Menügruppen offen sind, merkt sich FLUX je Nutzer
- Export und Import: Die Kacheln enthalten jetzt auch die eigenen der Nutzer, zugeordnet nach Namen
- Kacheln mit Links nehmen keine Adressen mehr an, die Programmcode ausführen

## 824

- Home Assistant hat keine eigene Seite mehr. Die Verbindung steht jetzt bei „Quellen“ und „Senken“ unter „Andere Systeme“: unter Quellen holst du Werte von dort, unter Senken schickst du Werte hin. Alle Einstellungen und Quellen bleiben erhalten
- Neu: ioBroker und openHAB, mit denselben Schritten wie Home Assistant. FLUX schlägt Geräte und die Bedeutung ihrer Werte vor, übernimmt Licht, Rollläden, Kontakte und Raumklima, schaltet, was du auswählst, und sendet seine eigenen Werte dorthin. Einzelne Funktionen lassen sich von dort bedienen, wenn du sie freigibst
- Gebäude & Anlagen: Fehlende Messwerte lassen sich auch aus ioBroker und openHAB ergänzen
- Fehler in verständlichen Sätzen: was los ist und was hilft. Die technische Meldung steht getrennt darunter zum Aufklappen. Das gilt für Quellen, Statusseite, Störungen und die Ersten Schritte
- Quellen: Liefert eine Quelle nichts, ist sie in der Liste rot markiert, und der Grund steht beim Aufklappen gleich oben
- „Verbindung testen“ nennt Messwerte, zu denen das Gerät nichts geliefert hat, etwa bei einem Tippfehler im JSON-Pfad

## 823

- 3D-Ansicht: Ein einzelnes Geschoss erscheint in voller Höhe statt auf 1,2 m abgeschnitten, ohne die Geschosse darunter. Alle Fenster und Türen stehen dort wie am ganzen Haus, auch auf der Innenseite der Wände. Bisher fehlten höher sitzende Fenster, zum Beispiel in der Küche
- Gebäude & Anlagen: Grundriss und 3D-Ansicht teilen sich einen Platz und lassen sich oben umschalten. Der eigene Abschnitt am Ende der Seite entfällt
- Zähler stehen jetzt auf den Tarifseiten: „Stromtarif & Zähler“, „Wassertarif & Zähler“ und „Brennstofftarif & Zähler“. Die Seite „Zähler“ entfällt
- Zähler: Verwaltet wird der Zähler am Hausanschluss selbst, einmal je Art, statt ein Eintrag je Quelle. Beim Eintragen kreuzt du an, welche Quellen ihn ablesen. Nur bei ihnen rechnet FLUX den Tausch heraus, ein Gerät mit eigener Messung bleibt unberührt. Frühere Einträge ziehen mit um
- Elektroauto-Kachel: Kennt evcc den Ladestand nicht, zeigt sie wie die Seite „Elektroauto“ den Wert des Fahrzeugs statt 0 %. Dazu kommen Ladeziel, „Fertig in“ und „Fertig um“, ohne Ladung die Reichweite

## 822

- Saugroboter von Dreame und Mova (neu): Quelle „Saugroboter (Dreame/Mova)“ je Gerät, mehrere Roboter an einem Konto. Im Menü erscheint dann die Seite „Saugroboter“
- Saugroboter: Räume im Grundriss antippen, Saugen, Wischen oder beides wählen, starten. Liegen die Räume in zwei Geschossen, teilt FLUX sie auf die Roboter auf
- Saugroboter: FLUX legt die Karte jedes Roboters auf den Grundriss und schlägt vor, welcher Abschnitt welcher Raum ist. Sperrzonen, Wischverbote, virtuelle Wände und Teppiche stehen im Grundriss und lassen sich dort ändern
- Saugroboter: Wochenplan, den FLUX selbst führt. Termine am Rechner ziehen, am Handy antippen, einzelne Tage aussetzen
- Saugroboter: Reinigungsaufträge als Kachel auf der Gesamtansicht und als Aktion in Automatisierungsregeln, zum Beispiel für einen Taster
- Saugroboter: Statistik mit gesaugter und gewischter Fläche, Fahrten, Räumen und Verschleiß
- Demo: Das Beispielhaus hat jetzt Räume, einen Grundriss und zwei Saugroboter

## 821

- Gesamtansicht am Handy: Zuerst erscheinen nur die Stromflüsse. Die Kacheln stehen auf einer linken und einer rechten Seite, zu denen du wischst. Punkte unten zeigen, wo du bist, „Übersicht“ führt zurück in die Mitte
- Gesamtansicht am Rechner: Ist genug Platz, stehen die Kacheln links und rechts neben der Grafik, sonst wie bisher darunter
- Kacheln und Ordner lassen sich unter „Anpassen“ der linken oder rechten Seite zuordnen, mit dem Pfeil oder durch Ziehen. Anfangs steht die erste Hälfte links und die zweite rechts

## 820

- Gebäude & Anlagen: Neues 3D-Modell des Hauses, frei drehbar, mit Nordpfeil und Schnitt durch jedes Geschoss. Es entsteht aus Grundriss, Raumhöhen, Fenstern und Dach. Fehlende oder angenommene Angaben stehen unter dem Bild, mit dem Weg zur passenden Eingabe
- Gebäude & Anlagen: Dachform, Neigung, Richtung, Kniestock und Dachüberstand lassen sich eintragen. Stehen Dachflächen bei den Räumen, leitet FLUX Form und Neigung daraus ab
- Homematic IP: Die Alarmanlage lässt sich wieder scharf schalten. Neuere Zentralen kennen andere Zonen und lehnten den Befehl mit „UNKNOWN_GROUP“ ab
- Homematic IP: Verhindert ein offenes Fenster oder ein gestörtes Gerät das Scharfschalten, nennt FLUX es beim Namen. Bisher hätte es ausgesehen, als sei die Anlage scharf
- Import / Export: Die Messreihen der Geräte lassen sich nach Quelle und Messwert aufschlüsseln, mit Datensätzen je Tag
- Wärmepumpe: Sind zusätzliche Messwerte zum Aufzeichnen ausgewählt, speicherte FLUX alle Werte bei jeder Abfrage. Jetzt geschieht das wieder nur, wenn sich etwas ändert, sonst alle fünf Minuten

## 819

- Gebäude & Anlagen: Die Seite ist in drei Bereiche geteilt: „Gebäude“, „Wärme & Wasser“ mit dem Wärmeschema und „Strom & E-Mobilität“ mit dem Stromschema. Jeder hat eine eigene Übersicht und höchstens sechs Schritte. Aus dem Schritt „Strom“ sind Netz und Zähler, Stromerzeugung, Batteriespeicher und E-Mobilität geworden
- Gebäude & Anlagen: „Erzeuger“ heißt „Wärmeerzeuger“. „Speicher“ heißt „Warmwasserspeicher“, mit Puffer oder Kombispeicher „Wärmespeicher“, und auf der Stromseite „Batteriespeicher“
- Warmwasserspeicher: Volumen, Höhe der Fühler und Einbauhöhe des Heizstabs stehen mit einer Zeichnung beim Speicher, in cm oder Prozent. FLUX zeigt, wie viel Wasser der Heizstab erwärmt. Bisher standen die Maße nur bei der Quelle, beide Stellen zeigen jetzt denselben Stand
- Heizstab: Schema und Liveansicht zeigen ihn auf seiner Einbauhöhe. Einen eigenen Anschluss am Speicher braucht er nicht
- Zähler (neu unter Einstellungen): Strom-, Gas- und Wasserzähler mit Nummer, Messstellenbetreiber, Einbau und Ausbau. Nach einem Zählerwechsel trägst du Stichtag, Endstand und Anfangsstand ein, FLUX zählt ohne Lücke weiter. Springt der Stand am Netzanschluss ohne Eintrag, zählt das nicht als Verbrauch und FLUX meldet es
- Elektroauto: Alle Ladevorgänge stehen in einer Tabelle mit gemeinsamer Summe. Zu Hause und unterwegs lassen sich einzeln abwählen und haben eigene Summen
- Erste Schritte: Die Gerätefrage entfällt, vom Haus fragt FLUX dort nur noch das Nötigste. Geräte kreuzt du unter „Gebäude & Anlagen“ an

