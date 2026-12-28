# Smart Meter Gateway (SMGW) – HAN-Schnittstelle in FLUX

FLUX kann die Messwerte eines intelligenten Messsystems (iMSys) lokal über die
**HAN-Schnittstelle des Letztverbrauchers** auslesen. Diese Schnittstelle ist in
der Technischen Richtlinie **BSI TR-03109-1** standardisiert und von jedem in
Deutschland zertifizierten Smart Meter Gateway bereitzustellen.

## Grundlagen

- Das SMGW hat drei Kommunikationsbereiche: WAN (zum Gateway-Administrator),
  LMN (zu den Zählern) und **HAN (Heimnetz des Letztverbrauchers)**.
- An der HAN-Schnittstelle erhält der Letztverbraucher (Rolle **CON**) nach
  erfolgreicher Authentifizierung **ausschließlich lesenden** Zugriff auf seine
  Verbrauchs- und ggf. Einspeisewerte.
- Der Transport ist **TLS-gesichert (HTTPS)**, die Authentifizierung erfolgt per
  **HTTP-Digest** (Benutzer/Passwort) – alternativ per TLS-Client-Zertifikat.
- **Zugangsdaten und HAN-IP vergibt der Messstellenbetreiber (MSB)** = der
  Gateway-Administrator. Sie sind dort schriftlich anzufordern
  („Letztverbraucher-Zugang über die HAN-Schnittstelle"). Der passende
  Tarifanwendungsfall (z. B. TAF7/TAF14) muss vom MSB auf dem Gateway hinterlegt
  sein, damit Daten bereitstehen.
- Die mit **„HAN"** beschriftete Netzwerkbuchse des Gateways wird mit dem
  lokalen Netz verbunden. Die HAN-seitige IP ist je nach Hersteller fest
  (PPC-Default **192.168.1.200**) oder kommt per DHCP.

> Hinweis: Viele Gateways **sperren den Zugang nach mehreren Fehlversuchen**
> kurzzeitig. Das Abruf-Intervall daher nicht zu klein wählen (≥ 60 s).

## Unterstützte Geräteprofile

FLUX unterstützt drei Varianten (Auswahl in der Quellen-Konfiguration):

| Profil | Hersteller/Geräte | Zugriff |
| --- | --- | --- |
| **ppc** (Default) | Power Plus Communications (PPC), EMH CASA, viele MSB | HTML-CGI unter `/cgi-bin/hanservice.cgi`, zustandsbehaftet mit rotierendem CSRF-Token (`<input name="tkn">`) |
| **theben** | Theben CONEXA 3.0 | JSON-M2M unter `/smgw/m2m/`, POST `{"method": ...}` |
| **generic** | beliebig | ein GET-Endpunkt liefert BSI-XML (OBIS) oder JSON |

### Ablauf „ppc"

1. `GET /cgi-bin/hanservice.cgi` → Digest-Login, Session-Cookie, erstes `tkn`.
2. `POST tkn=<token>&action=meterform` → Liste der am Gateway geführten Zähler.
3. je Zähler `POST tkn=<token>&action=showMeterProfile&mid=<id>` → OBIS-Messwerte.

Jede Antwort trägt ein **neues** `tkn`, das im nächsten POST mitgeschickt wird.

### Ablauf „theben"

1. `POST {"method":"user-info"}` → Systemzeit, Geräte-ID, Usage-Point-IDs.
2. je Usage-Point `POST {"method":"readings","database":"origin",
   "usage-point-id":"…","last-reading":"true"}` → Messwerte.

## Konfiguration in FLUX

Unter **Einstellungen → Verbindungen** eine neue Quelle mit der Rolle
**„Smart Meter Gateway (HAN-Schnittstelle)"** anlegen und eintragen:

- **Geräteprofil** (ppc / theben / generic)
- **HAN-IP / Host** und **HTTPS-Port** (Default 443)
- **Benutzername** und **Passwort** (vom MSB)
- optional einen abweichenden **Pfad**
- **TLS-Zertifikat prüfen**: i. d. R. **aus** (SMGW nutzen selbstsignierte Zertifikate)
- **Abruf-Intervall** (≥ 60 s empfohlen)

Mit **„Verbindung testen / jetzt abrufen"** lässt sich der Zugang sofort prüfen
(zuvor speichern).

Die Rolle ist **reine Anzeige/Monitoring** und zählt **nicht** in die
Energiebilanz (keine Doppelzählung mit einem vorhandenen Netzzähler).

## Darstellung

Die Seite **„Smart Meter Gateway"** (erscheint, sobald eine aktive SMGW-Quelle
existiert) zeigt pro Gateway:

- Verbindungsstatus, Gateway-Zeit, Geräte-ID, Firmware (soweit lesbar),
- die abgeleiteten Kernkennwerte (saldierte Leistung, Bezug/Einspeisung gesamt),
- jeden geführten Zähler mit seinen **OBIS-Messwerten** (Kennzahl, Klartext,
  Wert, Zeitstempel),
- die **erkannten/konfigurierten Tarifanwendungsfälle (TAF)** samt Referenz,
- einen Auszug der Rohantwort zur Diagnose.

## API

- `GET /api/smgw` – zuletzt gelesener Zustand aller SMGW-Quellen + TAF-Katalog.
- `POST /api/smgw/test` (Body `{"sourceId":"…"}`) – Live-Abruf/Verbindungstest.

## OBIS-Kennzahlen (Auswahl)

| OBIS | Bedeutung | Einheit |
| --- | --- | --- |
| `1-0:1.8.0` | Wirkenergie Bezug, gesamt | kWh |
| `1-0:2.8.0` | Wirkenergie Einspeisung, gesamt | kWh |
| `1-0:16.7.0` | Momentane Wirkleistung (saldiert) | W |
| `1-0:1.7.0` / `2.7.0` | Momentane Bezugs-/Einspeiseleistung | W |
| `1-0:32.7.0` … | Spannung L1/L2/L3 | V |
| `1-0:31.7.0` … | Strom L1/L2/L3 | A |

## Tarifanwendungsfälle (TAF)

TAFs bestimmen, in welcher Häufigkeit und Auflösung das Messsystem Werte erfasst,
speichert und an wen es sie übermittelt. Für ein HEMS sind vor allem **TAF7**
(Zählerstandsgangmessung, 15-Minuten-Raster) und **TAF14** (hochfrequente
Messwertbereitstellung, bis in den Minuten-/Sekundenbereich) relevant. Welche
TAFs aktiv sind, konfiguriert der Gateway-Administrator (MSB).
