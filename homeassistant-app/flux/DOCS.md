# FLUX

## Einrichten

1. Starte die App und schalte „In der Seitenleiste anzeigen“ ein.
2. Öffne FLUX. Ein Assistent fragt, was es im Haus gibt, und führt durch Standort, Stromzähler, PV-Anlage, Heizung und Tarif.
3. Öffne in FLUX *Einstellungen, Home Assistant*:
   - **Geräte aus Home Assistant nutzen:** *Prüfen und verbinden* wählen, danach *Aus dem Energie-Dashboard
     übernehmen*. Auch vergangene Werte kommen auf Wunsch mit. Adresse und Token sind nicht nötig.
   - **Werte an Home Assistant senden:** Dafür braucht Home Assistant den „Mosquitto broker“ und die Integration
     „MQTT“. Läuft beides, genügt *Prüfen und verbinden*.

Geräte, die FLUX im Heimnetz selbst erreicht, bindest du besser direkt an. Dann hängt die Regelung nicht an Home
Assistant. Für den Netzzähler gilt das besonders.

## Zugang

In der Seitenleiste sehen nur Administratoren von Home Assistant FLUX, ein eigenes Passwort ist dort nicht nötig.

FLUX ist außerdem im Heimnetz direkt erreichbar, zum Beispiel unter `http://homeassistant.local:3000`. Dieser Weg
ist gesperrt, bis du FLUX in der Seitenleiste öffnest und unter *Einstellungen, Nutzer & Zugriff* ein Passwort festlegst.

## Konfiguration

| Einstellung | Bedeutung |
| --- | --- |
| Port der Oberfläche | Direkter Zugang im Heimnetz, ab Werk 3000. Startet FLUX nicht, ist der Port womöglich belegt. |
| Eigener MQTT-Broker | Nur für Geräte, die ihre Werte ohne Anmeldung direkt an FLUX senden. Klimaanlagen, Lüftung oder HeishaMon verwenden besser den Mosquitto broker, das wählst du in FLUX bei der Quelle. |
| Port des eigenen MQTT-Brokers | Ab Werk 1885. Diesen Port trägst du im jeweiligen Gerät ein. 1883, 1884, 8883 und 8884 gehören dem Mosquitto broker. |

## Sicherung und Updates

FLUX ist in den Sicherungen von Home Assistant enthalten. Es steht währenddessen kurz still, in dieser Zeit regelt
es keine Speicher. Neue Versionen erscheinen unter *Einstellungen, Apps*. Sichere vor einem Update, dann kannst du
zur alten Version zurück.

## Umzug von einer anderen Installation

Sichere dort unter *Import / Export* die Einstellungen und die Messdaten und spiele beides hier ein. Schalte die alte
Installation danach ab, damit nicht zwei FLUX dieselben Geräte regeln.

## Grenzen

- Der EEBUS-Dienst für die Steuerbox des Netzbetreibers ist nicht enthalten.
- Herunterladen von Dateien klappt in der App fürs Handy womöglich nicht. Öffne FLUX dafür im Browser.

## Hilfe

Handbuch, Fehler melden und Quelltext: <https://github.com/OFFIS-ESC/flux>. FLUX steht unter der MIT-Lizenz.
