## 757

**MQTT-Broker absichern**

- **Wichtig, wenn du einen RFID-Leser nutzt:** Bisher konnte jeder im Heimnetz Karten und PINs mitlesen und selbst
  senden. Unter *Einstellungen, Zugriffsschutz* lässt sich das jetzt abstellen. Eingeschaltet wird der Schutz von Hand,
  damit nach dem Update nichts ausfällt.
- Geräte bekommen eigene Zugänge mit Benutzer und Passwort. FLUX zeigt, welches Gerät sich schon anmeldet.
- Zwei Stufen: nur den RFID-Leser schützen, oder die Anmeldung für alle Geräte verlangen.
- Wird ein Gerät abgewiesen, meldet FLUX das als Störung.
- PINs stehen nicht mehr im Protokoll und nicht in der MQTT-Übersicht unter *Status*.

## 756

**FLUX als App für Home Assistant**

- FLUX lässt sich jetzt als App in Home Assistant installieren, mit eigener Seite in der Seitenleiste. In Home
  Assistant dafür dieses Repository eintragen: `https://github.com/OFFIS-ESC/flux#home-assistant`
- Zu Home Assistant und zum „Mosquitto broker“ meldet sich FLUX dort selbst an, ohne Token und Passwort.
- In der Seitenleiste genügt die Anmeldung bei Home Assistant, nur Administratoren kommen hinein. Der direkte Zugang
  im Heimnetz ist weiter durch das Passwort von FLUX geschützt.
- FLUX ist in den Sicherungen von Home Assistant enthalten und wird dort aktualisiert.
- Für andere Installationen ändert sich nichts. Neu ist nur, dass FLUX auch unter einem Unterpfad läuft, etwa hinter
  einem Reverse-Proxy.

## 755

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

## 754

**Geräte aus Home Assistant nutzen**

- Sensoren aus Home Assistant können jetzt Quellen in FLUX sein: Zähler, PV, Speicher, Verbraucher,
  Temperaturen. FLUX schlägt für jedes Gerät Rolle und Werte vor und rechnet Einheiten selbst um.
- Schalter, Licht und Lüfter aus Home Assistant lassen sich über Regeln und Kacheln schalten. Schlösser,
  Alarmanlagen und Tore bleiben ausgenommen.
- Fehlt ein Messwert, gilt die Quelle als ausgefallen, FLUX rechnet nicht mit 0 weiter. Bleibt ein Netzzähler
  länger als 30 Sekunden stehen, regelt FLUX danach keine Speicher mehr.
- Einzurichten unter *Einstellungen, Home Assistant* mit Adresse und Zugriffstoken. Dort stehen jetzt beide
  Richtungen getrennt.

## 753

**Home Assistant**

- Neu unter *Einstellungen, Home Assistant*: FLUX meldet sich dort selbst als Gerät an. Dazu kommt je
  PV-Anlage, Speicher, Verbraucher, Wärmepumpe und Wallbox ein eigenes Gerät. Nötig sind nur Adresse und
  Zugang des MQTT-Brokers.
- Mit echten Zählerständen für das Energie-Dashboard, dazu Preise samt Börsenpreisen für morgen, PV-Prognose,
  Kosten, Autarkie, Störungen und verfügbare Updates.
- Fällt FLUX oder eine Quelle aus, zeigt Home Assistant das an, statt alte Werte stehen zu lassen. Aussetzer
  eines Zählers verfälschen die Statistik dort nicht.
- Bedienen lässt sich FLUX darüber noch nicht.

## 752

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

## 751

**Signierte Updates**

- FLUX kann jetzt prüfen, ob ein Update-Paket wirklich vom FLUX-Projekt stammt. Veränderte oder falsch
  signierte Pakete werden abgelehnt. Aktiv wird das, sobald der Schlüssel des Projekts hinterlegt ist.
- Selbst gebaute Pakete ohne Signatur lassen sich weiter von Hand einspielen, dann mit einer Rückfrage.

**Unter der Haube**

- Die drei größten Dateien des Servers sind nach Themen aufgeteilt. Am Verhalten ändert sich nichts.
  Eine Übersicht steht in `CONTRIBUTING.md`.

Neu seit v748 sind außerdem die Demo (`bash demo.sh`), der Assistent für die erste Einrichtung und
behobene Fehler bei Kosten, Regeln und Netzsteuerung, siehe v749 und v750.

## 750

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

## 749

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

## 748

**Behoben**

- Status: Senken, die Daten per MQTT senden, zeigen jetzt die gesendeten Werte statt einer
  Zählerleistung, dazu Topic, letzte Sendezeit und ob die Verbindung zum MQTT-Broker steht.
- Eine Senke, die von „Stromzähler nachbilden“ auf „Daten per MQTT“ umgestellt wurde, meldet sich
  bei Speichern nicht mehr als Zähler.

