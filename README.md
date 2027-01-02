<p align="center"><img src="web/src/flux-logo.png" alt="FLUX – Home Energy Intelligence" width="340"></p>

<p align="center">
  <a href="https://github.com/OFFIS-ESC/flux/actions/workflows/veroeffentlichen.yml"><img src="https://github.com/OFFIS-ESC/flux/actions/workflows/veroeffentlichen.yml/badge.svg" alt="Prüfung"></a>
  <a href="https://github.com/OFFIS-ESC/flux/releases/latest"><img src="https://img.shields.io/github/v/release/OFFIS-ESC/flux?label=Version" alt="Version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/Lizenz-MIT-2f6600" alt="Lizenz: MIT"></a>
  <a href="https://doi.org/10.5281/zenodo.25649813"><img src="https://img.shields.io/badge/DOI-10.5281%2Fzenodo.25649813-1a7fb5" alt="DOI 10.5281/zenodo.25649813"></a>
</p>

**FLUX bringt Gebäude, Heizung, Strom und Elektroauto in einem System zusammen.** Es berechnet, wie viel Wärme dein Haus
braucht, und vergleicht das mit der Wirklichkeit. Es zeigt live, was Wärmepumpe oder Kessel, Solaranlage, Speicher und
Wallbox tun und was das kostet. Auf Wunsch steuert es sie nach Sonne, Strompreis und CO₂ und teilt Strom mit den Nachbarn.
FLUX läuft auf einem eigenen Rechner im Heimnetz und wird im Browser bedient, am Rechner wie am Handy.
Deine Messdaten bleiben bei dir. Welche Dienste FLUX für Preise, Wetter und Prognosen abruft, steht im
[Handbuch](docs/HANDBUCH.md#welche-dienste-flux-im-internet-abruft).

*English: FLUX is a self-hosted home energy management system. See the [short version in English](README.en.md).
The user interface is in German.*

<table>
  <tr>
    <td width="50%"><img src="docs/bilder/gesamtansicht.png" alt="Gesamtansicht mit allen Energieflüssen"></td>
    <td width="50%"><img src="docs/bilder/stromerzeugung-dunkel.png" alt="Stromerzeugung in der dunklen Ansicht"></td>
  </tr>
  <tr>
    <td><img src="docs/bilder/waermepumpe.png" alt="Liveansicht der Wärmepumpe"></td>
    <td align="center"><img src="docs/bilder/handy-hell.png" alt="Rückblick am Handy" width="48%"> <img src="docs/bilder/handy-dunkel.png" alt="Stromerzeugung am Handy" width="48%"></td>
  </tr>
</table>

## Videos

<table>
  <tr>
    <td width="33%" valign="top"><a href="https://offis-esc.github.io/flux-videos/#ueberblick"><img src="docs/bilder/video-1.jpg" alt="Video: FLUX in zwei Minuten"></a><br><b>1. FLUX in zwei Minuten</b><br>Der schnelle Überblick, 1:52 min</td>
    <td width="33%" valign="top"><a href="https://offis-esc.github.io/flux-videos/#installation"><img src="docs/bilder/video-2.jpg" alt="Video: Installation"></a><br><b>2. Installation</b><br>Home Assistant, Docker oder Mac, 3:49 min</td>
    <td width="33%" valign="top"><a href="https://offis-esc.github.io/flux-videos/#ersteinrichtung"><img src="docs/bilder/video-3.jpg" alt="Video: Ersteinrichtung"></a><br><b>3. Ersteinrichtung</b><br>Schritt für Schritt am Bungalow, 5:16 min</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><a href="https://offis-esc.github.io/flux-videos/#bungalow"><img src="docs/bilder/video-4.jpg" alt="Video: Der Bungalow wächst mit"></a><br><b>4. Der Bungalow wächst mit</b><br>Solaranlage, Speicher, Wärmepumpe, 3:08 min</td>
    <td width="33%" valign="top"><a href="https://offis-esc.github.io/flux-videos/#viel-technik"><img src="docs/bilder/video-5.jpg" alt="Video: Ein Haus mit viel Technik"></a><br><b>5. Ein Haus mit viel Technik</b><br>Jedes Haus lässt sich abbilden, 3:26 min</td>
    <td width="33%" valign="top"><a href="https://offis-esc.github.io/flux-videos/#heizlast"><img src="docs/bilder/video-6.jpg" alt="Video: Heizlast planen"></a><br><b>6. Heizlast planen</b><br>Passt eine Wärmepumpe? 4:33 min</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><a href="https://offis-esc.github.io/flux-videos/#messung"><img src="docs/bilder/video-7.jpg" alt="Video: Rechnung trifft Wirklichkeit"></a><br><b>7. Rechnung trifft Wirklichkeit</b><br>Stimmt die berechnete Heizlast? 3:18 min</td>
    <td width="33%" valign="top"><a href="https://offis-esc.github.io/flux-videos/#strom"><img src="docs/bilder/video-8.jpg" alt="Video: Strom verstehen und nutzen"></a><br><b>8. Strom verstehen und nutzen</b><br>Herkunft, Kosten, Zeitpunkt, 3:33 min</td>
    <td width="33%" valign="top"><a href="https://offis-esc.github.io/flux-videos/#waerme"><img src="docs/bilder/video-9.jpg" alt="Video: Heizung und Warmwasser im Betrieb"></a><br><b>9. Heizung und Warmwasser im Betrieb</b><br>Sehen, was die Heizung tut, 3:01 min</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><a href="https://offis-esc.github.io/flux-videos/#automatisierungen"><img src="docs/bilder/video-10.jpg" alt="Video: Automatisierungen"></a><br><b>10. Automatisierungen</b><br>Melden, schalten, erkennen, 4:30 min</td>
    <td width="33%" valign="top"><a href="https://offis-esc.github.io/flux-videos/#energy-sharing"><img src="docs/bilder/video-11.jpg" alt="Video: Strom mit den Nachbarn teilen"></a><br><b>11. Strom mit den Nachbarn teilen</b><br>Energy Sharing mit Speicher, 3:07 min</td>
    <td valign="top"></td>
  </tr>
</table>

Alle Videos mit Untertiteln und zum Herunterladen stehen auf der **[Videoseite](https://offis-esc.github.io/flux-videos/)**.

## Was FLUX kann

- **Auswerten:** Erzeugung, Verbrauch, Speicher, Bezug und Einspeisung live, je Tag, Monat und Jahr
- **Rechnen:** feste und dynamische Stromtarife, EEG-Vergütung, § 14a EnWG, Energy Sharing nach § 42c EnWG
- **Steuern:** Nulleinspeisung mit einem oder mehreren Speichern, Wärmepumpe, Wallbox über evcc, Regeln mit Bedingungen
- **Haus verstehen:** Wärmebilanz, Heizlast je Raum, nötige Vorlauftemperatur und was Menschen, Geräte und Sonne beitragen
- **Vorhersagen:** PV-Ertrag, Wetter, Börsenpreise und CO₂ im Strommix
- **Aufpassen:** auffälliger Verbrauch, ausgefallene Geräte, Nachrichten aufs Handy
- **Home Assistant, ioBroker und openHAB:** FLUX nutzt Messwerte und Schalter von dort als Quellen, legt umgekehrt alle Geräte und Zählerstände dort selbst an und lässt sich auf Wunsch von dort bedienen
- **Anbinden:** Shelly, Tasmota, Growatt, OpenDTU, Marstek, HeishaMon, Homematic IP, Philips Hue, MQTT und viele weitere über frei einstellbare Adressen

Die vollständige Liste steht in der [Funktionsübersicht](FEATURES.md).

## Erst einmal ansehen

**[Demo im Browser öffnen](https://offis-esc.github.io/flux/)**, ganz ohne Installation.

Die Demo zeigt FLUX mit einem erfundenen Haus samt Verlauf über 400 Tage: PV, Speicher, Wärmepumpe,
Elektroauto und Energy Sharing. Das Haus entsteht in deinem Browser und bleibt dort. Du kannst alles ausprobieren,
beim Neuladen beginnt es von vorn.

Auf dem eigenen Rechner läuft dieselbe Demo so. Sie fragt keine Geräte ab und berührt keine vorhandenen Daten.

```bash
docker run --rm -p 3100:3100 -e FLUX_DEMO=1 ghcr.io/offis-esc/flux
```

Ohne Docker startest du sie im entpackten Ordner mit `bash demo.sh`. Die Oberfläche erscheint unter
**http://localhost:3100**. Änderungen gehen beim Beenden verloren.

## Installieren

FLUX startet leer. Melde dich beim ersten Mal mit dem Passwort **`flux`** an und lege gleich ein eigenes fest, vorher
geht es nicht weiter. Danach führt dich ein Assistent durch deine Anlage (Haus mit Standort, Räume, Geräte),
Stromzähler, PV-Anlage, Heizung und Tarif. Weitere Geräte trägst du unter *Einstellungen, Quellen* ein. Der Rechner muss im selben Netz sein wie die Geräte.

### Mit Docker (Raspberry Pi, Linux-Server, NAS)

Auf einem Raspberry Pi mit 64-Bit-Betriebssystem oder einem Linux-Rechner genügen diese Befehle im Terminal. Ist Docker
schon da, lass den ersten weg.

```bash
curl -fsSL https://get.docker.com | sh
mkdir flux && cd flux
curl -O https://raw.githubusercontent.com/OFFIS-ESC/flux/main/docker-compose.yml
sudo docker compose up -d
```

Danach öffnest du an einem anderen Gerät `http://ADRESSE-DES-RECHNERS:3000`.

Auf Mac und Windows läuft Docker in einem eigenen Netz. Die Regelung von Speichern über
einen nachgebildeten Stromzähler funktioniert dort nicht. Nimm dann den direkten Weg.

### Als App in Home Assistant

Unter *Einstellungen, Apps, App installieren* oben rechts *Repositorys* öffnen und diese Adresse eintragen:

```text
https://github.com/OFFIS-ESC/flux#home-assistant
```

Danach erscheint dort FLUX. Das geht mit Home Assistant OS auf 64-Bit-Geräten wie Raspberry Pi 4 und 5, Green, Yellow
oder einem PC. Wer Home Assistant als Container betreibt, nimmt den Weg mit Docker. Der EEBUS-Dienst ist nicht enthalten.

### Direkt (Mac, Linux)

1. [Node.js](https://nodejs.org) ab Version 22.13 installieren
2. Die ZIP-Datei der [neuesten Version](https://github.com/OFFIS-ESC/flux/releases/latest) herunterladen und entpacken
3. Im Ordner `hems` im Terminal: `bash einrichten.sh --leer`

Die Oberfläche erscheint unter **http://localhost:3000**. FLUX liegt danach in `~/FLUX` und
startet nach jedem Rechnerneustart von selbst. Läuft schon eine ältere Version, entpacke die neue
daneben und lass `--leer` weg, dann werden die Daten übernommen. Windows, EEBUS und den Start von
Hand beschreibt das [Handbuch](docs/HANDBUCH.md).

## Aktualisieren

FLUX sieht einmal am Tag nach, ob es eine neue Version gibt, und zeigt das auf der Übersicht an.

| Betriebsart | So geht es |
| --- | --- |
| Eingerichtet mit `einrichten.sh` | In FLUX auf *Jetzt einspielen* klicken, oder nachts von selbst |
| Docker | `sudo docker compose pull && sudo docker compose up -d` |
| App in Home Assistant | dort unter *Einstellungen, Apps, FLUX* |
| Von Hand gestartet | `./update-online.sh` |

Einstellungen und Messdaten bleiben erhalten. Beim Einspielen in FLUX werden die Daten vorher
gesichert. Startet die neue Version nicht oder kommen keine Messwerte mehr an, kehrt FLUX von
selbst zur bisherigen zurück. Dafür muss ein Passwort gesetzt sein. Was sich geändert hat, steht
im [Änderungsprotokoll](CHANGELOG.md).

## Sicherheit

FLUX gehört ins Heimnetz und nicht offen ins Internet. Nutze für unterwegs ein VPN. Neue Installationen sind von
Anfang an durch ein Passwort geschützt, bei älteren legst du es unter *Einstellungen, Nutzer & Zugriff* fest. Mehr dazu in
[SECURITY.md](SECURITY.md).

## Mehr

- [Handbuch](docs/HANDBUCH.md): Aufbau, Konfiguration, Betrieb, Datenbank
- [Smart Meter Gateway anbinden](docs/SMGW_INTERFACE.md)
- [EEBUS-Dienst](eebus-sidecar/README.md)
- Für Entwickler: [Architektur](docs/ARCHITEKTUR.md), [Erweitern](docs/ERWEITERN.md), [Quelldateien](docs/MODULE.md), [Datenbank](docs/DATENBANK.md), [Schnittstellen](docs/API.md)
- [Mitmachen](CONTRIBUTING.md), [Fahrplan](docs/FAHRPLAN.md), [Glossar](docs/GLOSSAR.md), [Verhaltenskodex](CODE_OF_CONDUCT.md), [Fehler melden](https://github.com/OFFIS-ESC/flux/issues)

## Mitwirkende

FLUX entsteht bei OFFIS, [alle Beteiligten](https://github.com/OFFIS-ESC/flux/graphs/contributors) stehen auf GitHub.
Wer mitmachen möchte, findet den Einstieg unter [Mitmachen](CONTRIBUTING.md).

## Förderhinweis / Danksagung

**Autor.** Sven Rosinger, OFFIS e.V. – Institut für Informatik, Oldenburg,
Germany · [sven.rosinger@offis.de](mailto:sven.rosinger@offis.de) ·
ORCID [0009-0004-4948-3135](https://orcid.org/0009-0004-4948-3135).

Beiträge (CRediT-Rollen): *Conceptualization · Methodology · Software ·
Investigation · Visualization · Validation*. Beiträge entsprechend der
[CRediT Taxonomy](https://credit.niso.org/).

**Förderung.** Diese Veröffentlichung ist im Rahmen des Forschungsprogramms
„Transformation des Energiesystems Niedersachsen" (TEN.efzn) am
Energie-Forschungszentrum Niedersachsen (efzn) entstanden. Gefördert mit Mitteln
aus zukunft.niedersachsen, dem gemeinsamen Wissenschaftsförderprogramm des
Niedersächsischen Ministeriums für Wissenschaft und Kultur und der
VolkswagenStiftung.

<p>
  <img src="web/public/foerderung/efzn.png" alt="efzn" height="70">
  &nbsp;&nbsp;
  <img src="web/public/foerderung/zukunft-niedersachsen.png" alt="zukunft.niedersachsen" height="70">
</p>

Diese Software wurde im Rahmen des Forschungsprojekts ENaQ2 –
Betriebsoptimierung, -monitoring und Transfer im Energetischen
Nachbarschaftsquartier Helleheide (Förderkennzeichen 03EN311) entwickelt,
gefördert durch das Bundesministerium für Wirtschaft und Energie (BMWE) aufgrund
eines Beschlusses des Deutschen Bundestages.

<p>
  <img src="web/public/foerderung/bmwe.png" alt="Gefördert durch das BMWE aufgrund eines Beschlusses des Deutschen Bundestages" height="140">
</p>

**Zitierung.** Wenn Sie FLUX in einer wissenschaftlichen Arbeit verwenden,
zitieren Sie es bitte wie folgt:

> Rosinger, S. (2026). *FLUX – Home Energy Intelligence* [Software].
> OFFIS e.V. – Institut für Informatik, Oldenburg. Zenodo.
> https://doi.org/10.5281/zenodo.25649813

Diese DOI steht für alle Versionen und führt immer zur neuesten. Für eine bestimmte
Version nutze die DOI, die Zenodo dort unter „Versions“ nennt.

Ein maschinenlesbarer Zitationshinweis liegt in [`CITATION.cff`](./CITATION.cff) bei.

## Lizenz, Haftung und Entstehung

FLUX steht unter der **MIT-Lizenz** – frei nutzbar, veränderbar und
weiterverteilbar, ohne Einschränkung. Der vollständige Lizenztext liegt in der
Datei [`LICENSE`](./LICENSE). Copyright © 2026 OFFIS e.V. (http://www.offis.de).

> **Wichtiger Hinweis (Vibe Coding / KI-generiert, keine Haftung).**
> FLUX ist zu wesentlichen Teilen im Dialog mit einer KI entstanden
> („Vibe Coding"); ein großer Teil des Quelltexts wurde KI-generiert und nicht
> Zeile für Zeile manuell auditiert. Die Software steuert und überwacht reale
> elektrische Anlagen. Sie wird **„wie besehen", ohne jede Gewährleistung** und
> **ohne jegliche Haftung** bereitgestellt; die Nutzung erfolgt vollständig auf
> eigenes Risiko. Die vollständigen Hinweise – auch zur Verantwortung der
> Nutzerin/des Nutzers und zum sicheren Umgang mit realen Steuereingriffen –
> stehen in [`NOTICE.md`](./NOTICE.md). **Bitte vor dem Einsatz lesen.**

FLUX nutzt Open-Source-Bibliotheken unter permissiven Lizenzen (MIT, BSD,
Apache 2.0). Die Übersicht und die Weitergabe der Lizenzhinweise findet sich in
[`THIRD-PARTY-LICENSES.md`](./THIRD-PARTY-LICENSES.md).
