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

## 768

- Die *Wärmebilanz* erscheint jetzt auch ohne Brennstoffzähler, sobald es einen Wärmeerzeuger gibt, etwa eine Wärmepumpe.
  Der Rückblick zeigt „Woher kam die Wärme“ ab zwei Erzeugern.
- Gas- und Fernwärmevertrag kennen Anbieter, Sofort- und Neukundenbonus. Boni zählen wie beim Strom anteilig im ersten Jahr.
- Häuser ohne Wärmepumpe haben eine eigene Liveansicht mit allen Erzeugern, Heizung und Warmwasser. Seiten, die eine
  Wärmepumpe brauchen, erscheinen dort nicht mehr im Menü.
- Die Kurzfassung der Liveansicht am Handy zeigt den zweiten Wärmeerzeuger, mehrere Kessel stehen alle in der Liste.
- Bei Gas-, Öl- und Fernwärmegeräten steht in den Quellen, welcher Brennstoffzähler dazugehört.
- Gaszähler aus Home Assistant werden als Brennstoffzähler vorgeschlagen. Das Beispielhaus hat einen Pelletofen.

## 767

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

## 766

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

## 765

- Die untere Leiste am Handy folgt jetzt dem eigenen Menü. In einen Bereich verschobene Seiten erscheinen auch dort,
  herausgenommene nicht mehr. Umbenannte Bereiche tragen ihren neuen Namen.

## 764

- Auf MQTT-Anmeldung umgestellte Geräte stehen unter *Gesehene Geräte* nicht mehr zusätzlich als „ohne Anmeldung“.
- Reißt die Verbindung eines angemeldeten Geräts ab, gilt seine letzte Nachricht nicht mehr als fremd. Beim RFID-Leser
  konnte das eine falsche Störung auslösen.

## 763

- Diagramme lassen sich auch auf dem Handy sichern: Das Bild erscheint in einem Fenster und lässt sich durch langes
  Drücken sichern oder teilen.
- Elektroauto: Ladevorgänge unterwegs übernehmen Menge und Kosten aus dem Ladeplaner, mit Tarif, Rabatt, Guthaben und
  Cashback. Bisher fehlten die Kosten, wenn kein eigener Preis eingetragen war, und zwei gleiche Stopps an einem Tag
  zählten nur einmal.
- Weitere Ladevorgänge unterwegs lassen sich auf derselben Seite von Hand eintragen, ändern und löschen.
- *Autarkie und Sonneneinstrahlung* nennt jetzt auch die Ladestunden ohne Sonne und weist darauf hin, wenn evcc
  deutlich mehr geladen hat, als FLUX aufgezeichnet hat.

