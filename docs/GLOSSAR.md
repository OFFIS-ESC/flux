# Glossar

Namen und Kommentare im Code sind deutsch. Hier steht, was die Begriffe in FLUX bedeuten. Fehlt dir einer, ergänze ihn gern.

*The code base uses German names. This page explains the terms, the English equivalent is given in italics.*

## Grundbegriffe

| Begriff | Bedeutung |
|---|---|
| Quelle *(source)* | Ein Gerät oder Dienst, den FLUX abfragt, zum Beispiel ein Stromzähler. Angelegt unter „Quellen“, im Code `SourceConfig` |
| Senke *(sink)* | Die Gegenrichtung: ein Ziel, dem FLUX Werte bereitstellt, zum Beispiel ein Batteriespeicher, der einen Zähler erwartet |
| Rolle *(role)* | Was eine Quelle für die Energiebilanz bedeutet, etwa `grid`, `pv`, `acBattery` oder `consumer` |
| Größe *(metric)* | Was ein Feld misst, etwa `power` oder `energyTotal` |
| Zweck *(purpose)* | Genauere Bedeutung eines Felds, etwa `vorlauf`. Auswertungen fragen danach und nie nach dem Namen |
| Gerätebaustein | Gerät mit eigenem Ordner unter `server/src/geraete/bausteine`, das FLUX allein aus seiner Beschreibung anzeigt und bedient. Nicht zu verwechseln mit den Bausteinen im Anlagenmodell |
| Zentrale *(hub)* | Gerät oder System, das viele andere verwaltet: CCU3, Home Control Unit, Home Assistant, ioBroker, openHAB |
| Untergeordnete Quelle | Quelle, die nur für eine andere misst und in der Bilanz nicht noch einmal zählt (`subordinateOf`) |
| Regel *(rule)* | Automatisierung aus Bedingungen und Aktionen |
| Störung *(fault)* | Problem mit Folge und Rat, sichtbar in der Oberfläche |
| Takt *(poll loop)* | Die Schleife, die jede Quelle in ihrem eigenen Abstand abfragt |
| Anlagenmodell | Beschreibung von Haus, Räumen und Geräten, unabhängig davon, was gemessen wird |
| Baustein | Ein Teil im Anlagenmodell, zum Beispiel ein Kessel. Im Code `Teil` |
| Beispielhaus | Das erfundene Haus der Demo (`FLUX_DEMO=1`) |

## Messen und Rechnen

| Begriff | Bedeutung |
|---|---|
| Bezug *(import)* | Strom aus dem Netz. Am Netzanschluss positiv |
| Einspeisung *(export)* | Strom ins Netz. Am Netzanschluss negativ |
| Viertelstunde | Kleinster gespeicherter Zeitraum für Energie. Sie trägt den Zeitpunkt ihres **Endes** |
| Anker | Zählerstand zu Beginn eines Tages oder einer Viertelstunde. Aktueller Stand minus Anker ergibt die Energie |
| Zählerstand *(meter reading)* | Fortlaufende Energie in kWh, im Unterschied zur momentanen Leistung in W |
| Autarkie *(self-sufficiency)* | Anteil des Verbrauchs, der nicht aus dem Netz kommt |
| Eigenverbrauch *(self-consumption)* | Selbst erzeugter Strom, der im Haus bleibt |
| Ladestand *(SoC)* | Füllung einer Batterie in Prozent |

## Batteriespeicher

| Begriff | Bedeutung |
|---|---|
| AC-Speicher, DC-Speicher | Am Hausnetz angeschlossen oder auf der Gleichstromseite der PV |
| CT | Stromwandler am Netzanschluss *(current transformer)*. FLUX ahmt einen nach und lenkt damit Speicher, die sich an ihm ausrichten |
| Balancer | Teilt die Leistung auf mehrere AC-Speicher auf (`ctBalancer.ts`) |
| Ausfaden | AC-Speicher schrittweise auf 0 W fahren und dort halten |

## Netz und Recht

Die Erklärungen sind vereinfacht. Maßgeblich ist der verlinkte Gesetzestext.

| Begriff | Bedeutung |
|---|---|
| [§ 14a EnWG](https://www.gesetze-im-internet.de/enwg_2005/__14a.html) | Der Netzbetreiber darf steuerbare Geräte wie Wärmepumpe, Wallbox und Speicher bei Engpässen begrenzen. Dafür sinkt das Netzentgelt |
| Modul 1, Modul 3 | Zwei Wege zum niedrigeren Netzentgelt nach § 14a: pauschal oder je nach Tageszeit |
| [§ 9 EEG](https://www.gesetze-im-internet.de/eeg_2014/__9.html) | Technische Vorgaben für Erzeugungsanlagen. In FLUX geht es um die Begrenzung der Einspeisung |
| [§ 42c EnWG](https://www.gesetze-im-internet.de/enwg_2005/__42c.html), Energy Sharing | Strom aus erneuerbaren Energien über das öffentliche Netz mit anderen teilen |
| Abnehmer | Haushalt, der über Energy Sharing Strom bekommt |
| Steuerbox | Gerät am Zählerplatz, das Vorgaben des Netzbetreibers weitergibt |
| EEBUS | Protokoll, über das die Steuerbox mit FLUX spricht |
| LPC, LPP | Begrenzung von Bezug und Erzeugung in EEBUS *(Limitation of Power Consumption / Production)* |
| SKI | Kennung eines EEBUS-Geräts. Gehört nicht in Code, Tests oder Bilder |
| SMGW | Smart Meter Gateway, die Kommunikationseinheit des intelligenten Messsystems |
| HAN | Schnittstelle des Gateways ins Heimnetz *(Home Area Network)* |

## Wärme

| Begriff | Bedeutung |
|---|---|
| Heizlast *(heat load)* | Leistung, die das Haus am kältesten Tag braucht |
| Verlustwert | Wie viel mehr Wärme das Haus je Grad kälterer Außenluft braucht, in W/K |
| Heizgrenze | Außentemperatur, ab der nicht mehr geheizt werden muss |
| Zeitkonstante | Wie langsam das Haus auskühlt, in Stunden |
| Vorlauf, Rücklauf *(flow, return)* | Wasser zur Heizfläche und zurück |
| Spreizung | Temperaturunterschied zwischen Vorlauf und Rücklauf |
| COP, Arbeitszahl | Abgegebene Wärme geteilt durch aufgenommenen Strom |
| Abtauung *(defrost)* | Die Wärmepumpe befreit ihren Verdampfer von Eis |
| Heizstab | Elektrische Zusatzheizung |

## Abkürzungen im Code

Neue Namen bitte ausschreiben. Diese Abkürzungen kommen häufig vor und dürfen bleiben:

| Kürzel | Bedeutung |
|---|---|
| `wp` | Wärmepumpe |
| `ww` | Warmwasser |
| `vs` | Viertelstunde |
| `ha` | Home Assistant |
| `soc` | Ladestand |
| `pv` | Photovoltaik |
