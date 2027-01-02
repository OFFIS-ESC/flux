// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Beschreibung aller Adressen unter /api, die etwas ändern oder auslösen, für die Seite „API-Endpunkte“ und docs/API.md.
// Neue Adressen kommen hier dazu, das prüft server/test/hilfe.test.ts.

export type AenderndeAdresse = { method: "GET" | "POST" | "PUT" | "DELETE"; path: string; desc: string };

export const AENDERNDE_ADRESSEN: Array<{ titel: string; adressen: AenderndeAdresse[] }> = [
  {
    titel: "Quellen, Senken & Konfiguration",
    adressen: [
      {
        method: "POST",
        path: "/api/heishamon/control",
        desc: "SET-Befehle an die HeishaMon-Wärmepumpe senden (nur bei freigeschalteter Steuerung).",
      },
      {
        method: "POST",
        path: "/api/waermepumpe/kpi/backfill",
        desc: "Fehlende WP-KPI-Tagessätze vorberechnen (Beschleunigung langer Auswertungen).",
      },
      {
        method: "POST",
        path: "/api/heishamon/safe",
        desc: "Not-Aus: WP auf sicheren Normalzustand setzen, Fahrplan deaktivieren.",
      },
      {
        method: "POST",
        path: "/api/history/rebuild",
        desc: "Tagesbilanz aus Viertelstundenwerten neu aufbauen (Body: date? YYYY-MM-DD; ohne date alle Tage). Für Korrekturen nach gestörtem Tageswechsel.",
      },
      {
        method: "POST",
        path: "/api/anlage/bauplan/:geschoss",
        desc: "Bauplan speichern: „daten“ mit einem JPEG-, PNG- oder WebP-Bild in Base64, höchstens 12 MB.",
      },
      {
        method: "POST",
        path: "/api/anlage/bauplan/:geschoss/entfernen",
        desc: "Bauplan eines Geschosses entfernen.",
      },
      { method: "POST", path: "/api/anlage", desc: "Anlagenmodell speichern (als Ganzes)." },
      {
        method: "POST",
        path: "/api/sources",
        desc: "Quellenliste speichern (anlegen/ändern/löschen über die komplette Liste).",
      },
      {
        method: "POST",
        path: "/api/sources/werte",
        desc: "Alle Zahlen einer Adresse lesen, die JSON liefert (url), um den passenden Messwert auszuwählen.",
      },
      { method: "POST", path: "/api/sources/test", desc: "Eine Quelle testweise abfragen (Verbindungsprüfung)." },
      {
        method: "POST",
        path: "/api/switch/test",
        desc: "Einen schaltbaren Verbraucher testweise ein-/ausschalten.",
      },
      {
        method: "POST",
        path: "/api/hue/switch",
        desc: "Eine Hue-Leuchte schalten (sourceId, serviceId, on, optional brightness).",
      },
      {
        method: "POST",
        path: "/api/ccu/switch",
        desc: 'Einen Homematic-CCU-Datenpunkt schalten (sourceId, iseId, wert). Für HmIP-DLD-Türschlösser: wert = "LOCKED" / "UNLOCKED" / "OPEN".',
      },
      {
        method: "POST",
        path: "/api/ccu/alarm",
        desc: "Homematic Alarm-Modus setzen (unscharf/anwesenheit/vollschutz).",
      },
      {
        method: "POST",
        path: "/api/ccu/sirene",
        desc: "Homematic Sirene auslösen/stoppen (sicherheitskritisch).",
      },
      {
        method: "POST",
        path: "/api/klima/set",
        desc: "Mitsubishi-Klimaanlage steuern (feld: power/mode/temp/fan/vane/wideVane).",
      },
      {
        method: "POST",
        path: "/api/bausteine/schalten",
        desc: "Befehl an ein Gerät aus geraete/bausteine (sourceId, befehl, wert).",
      },
      { method: "POST", path: "/api/vallox/set", desc: "Vallox-Lüftung steuern (feld: power/speed)." },
      {
        method: "POST",
        path: "/api/access/entries",
        desc: "Zugangskontrolle: gültige Tags/PINs samt Aktionen speichern.",
      },
      {
        method: "POST",
        path: "/api/evcc/mode",
        desc: "Elektroauto (evcc): Lademodus setzen (off/pv/minpv/now).",
      },
      {
        method: "POST",
        path: "/api/evcc/limitsoc",
        desc: "Elektroauto (evcc): Ladelimit (Ziel-SoC in %) setzen.",
      },
      {
        method: "POST",
        path: "/api/evcc/mincurrent",
        desc: "Elektroauto (evcc): minimalen Ladestrom (A) setzen.",
      },
      {
        method: "POST",
        path: "/api/evcc/maxcurrent",
        desc: "Elektroauto (evcc): maximalen Ladestrom (A) setzen.",
      },
      {
        method: "POST",
        path: "/api/evcc/phases",
        desc: "Elektroauto (evcc): Phasen setzen (0=auto/1/3). Kann die Wallbox nicht umschalten, meldet das nur die anliegenden Phasen (1/3).",
      },
      {
        method: "POST",
        path: "/api/evcc/alwayscharge",
        desc: "Elektroauto (evcc): Dauerhaft laden setzen (off/on/once, neue evcc-API).",
      },
      {
        method: "POST",
        path: "/api/smgw/test",
        desc: "Smart Meter Gateway: Verbindung testen / sofort über die HAN-Schnittstelle abrufen (Body: sourceId). Liefert den vollständig gelesenen Zustand zurück.",
      },
      {
        method: "POST",
        path: "/api/co2/config",
        desc: "CO₂: ENTSO-E-Security-Token für die Netzintensität speichern.",
      },
      {
        method: "POST",
        path: "/api/co2/backfill",
        desc: "CO₂: Vergangenheit aus ENTSO-E-Historie nachladen (tage=30/90/365).",
      },
      { method: "POST", path: "/api/sinks", desc: "Senken (emulierte Zähler) speichern." },
      {
        method: "POST",
        path: "/api/exthems/formel/check",
        desc: "Formel-Größe fürs externe HEMS gegen erlaubte Variablen prüfen.",
      },
      {
        method: "POST",
        path: "/api/exthems/beschreibung",
        desc: "Verständliche Schnittstellenbeschreibung für eine extHems-Senke erzeugen.",
      },
      {
        method: "POST",
        path: "/api/eebus/config",
        desc: "EEBUS-Anbindung konfigurieren (aktivieren, SKI, Failsafe-Werte).",
      },
      {
        method: "POST",
        path: "/api/eebus/simulate",
        desc: "Steuerbefehl simulieren (Test ohne echte Steuerbox).",
      },
      { method: "POST", path: "/api/eebus/log/clear", desc: "EEBUS-Ereignisprotokoll leeren." },
      {
        method: "POST",
        path: "/api/eebus/ingest",
        desc: "Empfangsschnittstelle für den EEBUS-Sidecar (meldet Limits/Heartbeat/Verbindung).",
      },
      {
        method: "POST",
        path: "/api/eebus/sidecar/config",
        desc: "Steuerbox-SKI an den EEBUS-Sidecar weiterreichen.",
      },
      {
        method: "POST",
        path: "/api/lppcontrol/config",
        desc: "§9-Umsetzung konfigurieren (Wechselrichter-Liste in Drosselreihenfolge, Dry-Run/Scharf, Limit-Typ).",
      },
      {
        method: "POST",
        path: "/api/lppcontrol/test",
        desc: "Test-Schreibvorgang für einen Wechselrichter (invId + prozent, respektiert Dry-Run).",
      },
      {
        method: "POST",
        path: "/api/lpcmonitor/config",
        desc: "§14a-Überwachung konfigurieren (SteuVE-Liste, Warnschwelle, aktiv).",
      },
      {
        method: "POST",
        path: "/api/sauger/reinigen",
        desc: "Reinigung starten: „auftrag“ mit einer Kennung oder „raeume“ und „art“ (saugen, wischen, beides, nacheinander), freiwillig saug 0 bis 3, wasser 1 bis 3, mal 1 bis 3. Mit „warten“ fährt ein beschäftigter Roboter danach.",
      },
      {
        method: "POST",
        path: "/api/sauger/befehl",
        desc: "Einen Roboter steuern (id, befehl): pause, start, stopp, basis, orten, absaugen, waschen, quittieren oder einen Verschleißzähler zurücksetzen.",
      },
      {
        method: "POST",
        path: "/api/sauger/plan",
        desc: "Aufträge, Wochenplan und die Einstellung für den Urlaub speichern (auftraege, plan, imUrlaub).",
      },
      {
        method: "POST",
        path: "/api/sauger/:id/zuordnung",
        desc: "Lage der Karte und Räume je Abschnitt speichern.",
      },
      {
        method: "POST",
        path: "/api/sauger/:id/vorschlag",
        desc: "Räume zu einer von Hand eingestellten Lage vorschlagen.",
      },
      {
        method: "POST",
        path: "/api/sauger/:id/zonen",
        desc: "Sperrzonen, Wischverbote, virtuelle Wände und Teppiche an den Roboter übertragen.",
      },
      { method: "POST", path: "/api/sauger/suchen", desc: "Roboter in einem Konto von Dreame oder Mova suchen." },
      { method: "POST", path: "/api/sauger/aktualisieren", desc: "Alle Roboter sofort abfragen." },
      {
        method: "POST",
        path: "/api/urlaub/schalten",
        desc: "Urlaubsmodus schalten (an, freiwillig start und ende als JJJJ-MM-TT, beide einschließlich, oder als JJJJ-MM-TTThh:mm).",
      },
      {
        method: "POST",
        path: "/api/urlaub/regel-abloesen",
        desc: "Löscht die Regel, die nur als Merker für den Urlaub diente, und stellt abhängige Regeln auf die Bedingung „Urlaubsmodus“ um.",
      },
      {
        method: "POST",
        path: "/api/urlaub",
        desc: "Einstellungen des Urlaubsmodus (verbraucher, hue, wasser, schwelleWatt, bestaetigungMin, regel).",
      },
      {
        method: "POST",
        path: "/api/access/entsperren",
        desc: "Sperre des Tastenfelds nach falschen Eingaben aufheben (sourceId).",
      },
      {
        method: "POST",
        path: "/api/anomalie/config",
        desc: "Anomalie-Erkennung konfigurieren (Detektoren an/aus, Empfindlichkeit, Ignorier-Liste).",
      },
      {
        method: "POST",
        path: "/api/anomalie/quittieren",
        desc: "Eine aktive Auffälligkeit quittieren (per id); sie wird bis zur Auflösung unterdrückt.",
      },
      {
        method: "POST",
        path: "/api/anomalie/feedback",
        desc: "Eine Auffälligkeit bewerten (richtig|unwichtig|fehlalarm); quittiert zugleich. Auch für beendete möglich.",
      },
      {
        method: "POST",
        path: "/api/anomalie/vorschlag",
        desc: "Einen aus dem Feedback abgeleiteten Verbesserungsvorschlag per Ein-Klick übernehmen.",
      },
      { method: "POST", path: "/api/sinks/formula/check", desc: "Senken-Formel auf Gültigkeit prüfen." },
      { method: "POST", path: "/api/sinks/register-ct", desc: "Einen CT-Zähler bei der Emulation registrieren." },
      {
        method: "POST",
        path: "/api/sinks/ctfade",
        desc: "Fadeout (kontrolliertes Herunterfahren) einer CT-Senke schalten.",
      },
      { method: "POST", path: "/api/sinks/ctnoac", desc: "Modus 'kein AC-Laden' einer CT-Senke schalten." },
      {
        method: "POST",
        path: "/api/sinks/ctnoacdischarge",
        desc: "Modus 'kein AC-Entladen' einer CT-Senke schalten.",
      },
      { method: "POST", path: "/api/speicher/reorder", desc: "Reihenfolge der Speicher ändern." },
      { method: "POST", path: "/api/rooms", desc: "Räume speichern." },
      {
        method: "POST",
        path: "/api/menu",
        desc: "Menüstruktur speichern (frei verschachtelte Gruppen, Reihenfolge, eigene Gruppennamen, Sichtbarkeit).",
      },
      { method: "POST", path: "/api/menu/expanded", desc: "Auf-/Zuklapp-Zustand der Menügruppen speichern." },
      {
        method: "POST",
        path: "/api/ladeplaner/config",
        desc: "Ladeplaner: Szenarien speichern (geräteübergreifend).",
      },
      {
        method: "POST",
        path: "/api/ladeplaner/unterwegs",
        desc: "Ladevorgang unterwegs eintragen oder mit id ändern: datum, anbieter, kwh, kosten und ort.",
      },
      {
        method: "DELETE",
        path: "/api/ladeplaner/unterwegs/:id",
        desc: "Von Hand eingetragenen Ladevorgang löschen.",
      },
      {
        method: "POST",
        path: "/api/ladeplaner/solve",
        desc: "Ladeplaner: Optimalplan für eine Szenario-Konfiguration berechnen (MILP via HiGHS).",
      },
      {
        method: "POST",
        path: "/api/notify/kanaele",
        desc: "Kanäle umbenennen, eigene anlegen und Meldungen verschieben (eigene, namen, nurVerwalter, wohin).",
      },
      {
        method: "POST",
        path: "/api/notify/zuordnen",
        desc: "Einen Empfänger samt Auswahl einem Nutzer übergeben (kanal, nutzer, trotzdem).",
      },
      {
        method: "POST",
        path: "/api/profil/nachrichten",
        desc: "Eigenen Empfang und gewählte Meldungen speichern (empfang, kanaele, ausnahmen). Verwalter mit fuer auch für andere.",
      },
      {
        method: "POST",
        path: "/api/profil/nachrichten/test",
        desc: "Testnachricht an die eigene Empfangsadresse.",
      },
      { method: "POST", path: "/api/notify/channels", desc: "Empfänger ohne Nutzer speichern." },
      { method: "POST", path: "/api/notify/routing", desc: "Meldungen der Empfänger ohne Nutzer speichern." },
      { method: "DELETE", path: "/api/menu", desc: "Menüstruktur auf Standard zurücksetzen." },
      {
        method: "POST",
        path: "/api/tileorder",
        desc: "Reihenfolge eines Kachel-Bereichs speichern (bereich + ids).",
      },
      {
        method: "DELETE",
        path: "/api/tileorder",
        desc: "Kachel-Reihenfolge zurücksetzen (optional ?bereich=…, sonst alle).",
      },
    ],
  },
  {
    titel: "Kosten, Tarife & Perioden",
    adressen: [
      { method: "POST", path: "/api/setCosts", desc: "Kosten-/Tarifeinstellungen speichern." },
      { method: "POST", path: "/api/energySettings", desc: "Energiebezogene Einstellungen speichern." },
      { method: "POST", path: "/api/perioden/stromtarif", desc: "Stromtarif-Perioden speichern." },
      { method: "POST", path: "/api/perioden/wasser", desc: "Wassertarif-Perioden speichern." },
      { method: "POST", path: "/api/perioden/gas", desc: "Gasvertrag je Zeitraum speichern." },
      { method: "POST", path: "/api/perioden/fernwaerme", desc: "Fernwärmevertrag je Zeitraum speichern." },
      {
        method: "POST",
        path: "/api/zaehler",
        desc: "Zähler anlegen oder ändern: zaehler mit stelle, nummer, betreiber, einbau, ausbau, anfang, ende, notiz, quellen (Kennungen der Quellen, die ihn ablesen).",
      },
      {
        method: "POST",
        path: "/api/zaehler/wechsel",
        desc: "Zählerwechsel eintragen: stelle, tag, ende und anfang je Zählwerk, dazu nummer und betreiber des neuen Zählers, quellen wie oben.",
      },
      { method: "POST", path: "/api/zaehler/loeschen", desc: "Zähler aus der Liste löschen: id." },
      {
        method: "POST",
        path: "/api/zaehler/stelle",
        desc: "Weiteren Zähler anlegen: name, art (strom, wasser, gas, waerme, sonstiges).",
      },
      {
        method: "POST",
        path: "/api/zaehler/stelle/loeschen",
        desc: "Weiteren Zähler samt Einträgen löschen: id.",
      },
      { method: "POST", path: "/api/brennstoff/ablesung", desc: "Ablesung eintragen: source, tag, stand." },
      { method: "POST", path: "/api/brennstoff/ablesung/loeschen", desc: "Ablesung löschen: source, tag." },
      {
        method: "POST",
        path: "/api/brennstoff/lieferung",
        desc: "Lieferung eintragen: art, tag, menge, betrag.",
      },
      { method: "POST", path: "/api/brennstoff/lieferung/loeschen", desc: "Lieferung löschen: id." },
      { method: "POST", path: "/api/perioden/modul1", desc: "§14a-Modul-1-Perioden speichern." },
      { method: "POST", path: "/api/perioden/modul3", desc: "§14a-Modul-3-Perioden speichern." },
    ],
  },
  {
    titel: "PV-Anlagen & Prognose",
    adressen: [
      {
        method: "POST",
        path: "/api/pvanlagen",
        desc: "PV-Anlagen der Prognose speichern (als ganze Liste). Die Oberfläche ändert sie über /api/anlage.",
      },
      { method: "POST", path: "/api/pvanlagen/standort", desc: "Gemeinsamen Standort speichern." },
      {
        method: "POST",
        path: "/api/pvanlagen/prognose/skalierung/einstellung",
        desc: "Prognose-Skalierung ein-/ausschalten.",
      },
    ],
  },
  {
    titel: "Speicher-Steuerung",
    adressen: [
      { method: "POST", path: "/api/marstek/mode", desc: "Betriebsmodus eines Marstek-Speichers setzen." },
      {
        method: "POST",
        path: "/api/acspeicher/zendure/mode",
        desc: "Betriebsmodus eines Zendure-Speichers setzen.",
      },
      { method: "POST", path: "/api/acspeicher/modbus/force", desc: "Modbus-Steuerwert erzwingen (Diagnose)." },
      { method: "POST", path: "/api/acspeicher/modbus/backup", desc: "Modbus-Registerabbild sichern." },
    ],
  },
  {
    titel: "Automatisierung & Benachrichtigung",
    adressen: [
      { method: "POST", path: "/api/rules", desc: "Automatisierungsregeln speichern." },
      { method: "POST", path: "/api/rule-groups", desc: "Regelgruppen speichern." },
      { method: "POST", path: "/api/rules/<id>/trigger", desc: "Eine Regel manuell auslösen." },
      { method: "POST", path: "/api/rules/trigger-daily-test", desc: "Täglichen Auslöser testweise anstoßen." },
      {
        method: "POST",
        path: "/api/notify",
        desc: "Benachrichtigungseinstellungen speichern (inkl. thematischer Schalter).",
      },
      { method: "POST", path: "/api/notify/test", desc: "Test-Benachrichtigung senden." },
      {
        method: "POST",
        path: "/api/overviewtiles",
        desc: "Eigene Kacheln speichern (Typ und Ziel je Kachel). Verwalter geben mit fuer einen Nutzer oder die Vorlage an.",
      },
      {
        method: "POST",
        path: "/api/kacheln/zuruecksetzen",
        desc: "Eigene Kacheln verwerfen, danach gilt wieder die Vorlage.",
      },
      {
        method: "POST",
        path: "/api/kacheln/uebernehmen",
        desc: "Kacheln von einem Nutzer (von) für einen anderen oder die Vorlage (fuer) übernehmen, nur für Verwalter.",
      },
      {
        method: "POST",
        path: "/api/tilefolders",
        desc: "Kachel-Ordner der Übersicht speichern (Bündelung/Reihenfolge).",
      },
    ],
  },
  {
    titel: "Profile & Wärmepumpe",
    adressen: [
      { method: "POST", path: "/api/profiles", desc: "Lastprofil hochladen/speichern." },
      { method: "DELETE", path: "/api/profiles/<name>", desc: "Lastprofil löschen." },
      { method: "POST", path: "/api/waermepumpe/prefs", desc: "Wärmepumpen-Einstellungen speichern." },
    ],
  },
  {
    titel: "Daten, Import/Export & Wartung",
    adressen: [
      { method: "POST", path: "/api/data/import", desc: "Daten importieren." },
      {
        method: "POST",
        path: "/api/data/import/inspect",
        desc: "Import-Datei vorab prüfen (ohne zu schreiben).",
      },
      { method: "POST", path: "/api/data/delete", desc: "Datenbereich löschen." },
      {
        method: "POST",
        path: "/api/data/sql",
        desc: "SQL-Abfrage ausführen (Datenverwaltung). Verändernde Anweisungen brauchen zusätzlich bestaetigt: true.",
      },
      { method: "POST", path: "/api/deleteMonth", desc: "Einen Monat an Daten löschen." },
      { method: "POST", path: "/api/settings/export", desc: "Einstellungen exportieren." },
      { method: "POST", path: "/api/settings/import", desc: "Einstellungen importieren." },
      { method: "POST", path: "/api/settings/import/inspect", desc: "Einstellungs-Import vorab prüfen." },
      { method: "POST", path: "/api/spotpreise/reload", desc: "Spotpreise neu laden." },
      { method: "POST", path: "/api/sharing/config", desc: "Energy-Sharing-Konfiguration speichern." },
      { method: "POST", path: "/api/abnehmer", desc: "§42c-Abnehmer speichern." },
      { method: "POST", path: "/api/newDay", desc: "Tageswechsel manuell auslösen (Wartung)." },
      { method: "POST", path: "/api/resetTagesstatistiken", desc: "Tagesstatistiken zurücksetzen." },
      { method: "POST", path: "/api/resetDrosselungen", desc: "Drosselungs-Tracking zurücksetzen." },
      { method: "POST", path: "/api/logs/level", desc: "Log-Level setzen." },
      { method: "DELETE", path: "/api/logs", desc: "Protokoll löschen." },
      {
        method: "POST",
        path: "/api/auth/anmelden",
        desc: "Anmelden (passwort, ab dem zweiten Nutzer auch name). Mit bleiben: false endet die Anmeldung mit dem Browser, spätestens nach 12 Stunden ohne Nutzung.",
      },
      { method: "POST", path: "/api/auth/abmelden", desc: "Dieses Gerät abmelden." },
      { method: "POST", path: "/api/auth/passwort", desc: "Eigenes Passwort festlegen oder ändern." },
      {
        method: "POST",
        path: "/api/auth/aus",
        desc: "Zugriffsschutz ausschalten. Nur für angemeldete Verwalter.",
      },
      { method: "DELETE", path: "/api/auth/sitzung/:id", desc: "Ein angemeldetes Gerät abmelden." },
      {
        method: "POST",
        path: "/api/auth/schluessel",
        desc: "Schlüssel für einen Taster oder ein Programm anlegen. Die Antwort enthält ihn einmalig. Nur für angemeldete Verwalter.",
      },
      { method: "DELETE", path: "/api/auth/schluessel/:id", desc: "Schlüssel löschen." },
      { method: "POST", path: "/api/update/suchen", desc: "Sofort nach einer neuen Version sehen." },
      { method: "POST", path: "/api/update/installieren", desc: "Neueste Version laden, prüfen und einspielen." },
      { method: "POST", path: "/api/update/paket", desc: "Eine ZIP-Datei von Hand einspielen." },
      {
        method: "POST",
        path: "/api/update/einstellung",
        desc: "Suche nach Updates und nächtliches Einspielen einstellen.",
      },
      {
        method: "POST",
        path: "/api/update/gesehen",
        desc: "Hinweis auf eine neue Version oder das Ergebnis eines Updates ausblenden.",
      },
      {
        method: "POST",
        path: "/api/auth/nutzer",
        desc: "Nutzer anlegen (name, stufe: ansehen, bedienen, verwalten, extras: kameras, zugang, standort, passwort). Mit wechsel: true muss er beim ersten Anmelden ein eigenes Passwort festlegen. Nur für angemeldete Verwalter.",
      },
      { method: "POST", path: "/api/auth/nutzer/:id", desc: "Nutzer ändern, nur die angegebenen Felder." },
      { method: "DELETE", path: "/api/auth/nutzer/:id", desc: "Nutzer löschen und abmelden." },
      { method: "POST", path: "/api/mqtt/schutz", desc: "Stufe einstellen (stufe: aus, zugang, alle)." },
      {
        method: "POST",
        path: "/api/mqtt/schutz/zugang",
        desc: "Zugang für ein Gerät anlegen (name, leser). Die Antwort enthält einmalig das Passwort.",
      },
      {
        method: "POST",
        path: "/api/mqtt/schutz/zugang/:id/passwort",
        desc: "Neues Passwort für einen Zugang erzeugen.",
      },
      { method: "DELETE", path: "/api/mqtt/schutz/zugang/:id", desc: "Zugang löschen und das Gerät trennen." },
      {
        method: "POST",
        path: "/api/homeassistant",
        desc: "Verbindung einstellen (an, adresse, benutzer, passwort, praefix, ohne, bedienung). bedienung enthält die Kennungen der freigegebenen Funktionen.",
      },
      {
        method: "POST",
        path: "/api/homeassistant/pruefen",
        desc: "Zugang zum MQTT-Broker testen, ohne zu speichern.",
      },
      {
        method: "POST",
        path: "/api/homeassistant/entfernen",
        desc: "Alle Geräte von FLUX aus Home Assistant entfernen und die Verbindung beenden.",
      },
      {
        method: "POST",
        path: "/api/homeassistant/eingang",
        desc: "Verbindung für Geräte aus Home Assistant einstellen (an, adresse, token).",
      },
      {
        method: "POST",
        path: "/api/homeassistant/energie/uebernehmen",
        desc: "Einträge aus dem Energie-Dashboard als Quellen anlegen (schluessel als Liste, vergangenheit).",
      },
      {
        method: "POST",
        path: "/api/systeme/:art",
        desc: "iobroker oder openhab einstellen (adresse, benutzer, passwort, token, lesen, senden, ohne, bedienung).",
      },
      {
        method: "POST",
        path: "/api/systeme/:art/pruefen",
        desc: "Zugang testen, ohne ihn zu speichern. Mit richtung: senden auch, ob FLUX dort etwas anlegen darf.",
      },
      {
        method: "POST",
        path: "/api/systeme/:art/entfernen",
        desc: "Alles löschen, was FLUX in iobroker oder openhab angelegt hat, und nicht mehr senden.",
      },
      {
        method: "POST",
        path: "/api/systeme/:art/haus",
        desc: "Auswahl speichern (geraete als Liste von Kennungen). Nur diese liest und schaltet FLUX.",
      },
      {
        method: "POST",
        path: "/api/homeassistant/historie",
        desc: "Vergangene Werte aus Home Assistant übernehmen. Füllt nur die Zeit vor der eigenen Aufzeichnung.",
      },
      {
        method: "POST",
        path: "/api/homeassistant/historie/entfernen",
        desc: "Aus Home Assistant übernommene vergangene Werte wieder entfernen.",
      },
      {
        method: "POST",
        path: "/api/homeassistant/eingang/pruefen",
        desc: "Adresse und Token testen, ohne zu speichern.",
      },
      { method: "POST", path: "/api/stoerungen/erledigt", desc: "Einmaligen Vorfall abhaken (id)." },
      {
        method: "POST",
        path: "/api/stoerungen/stumm",
        desc: "Störung stummschalten oder wieder melden (id, an).",
      },
      {
        method: "POST",
        path: "/api/logs/oberflaeche",
        desc: "Programmfehler der Oberfläche protokollieren (seite, text). Nutzt die Oberfläche selbst.",
      },
    ],
  },
  {
    titel: "Regeln von außen, Fahrplan & Aufzeichnung",
    adressen: [
      {
        method: "GET",
        path: "/api/trigger?name=<Regelname>",
        desc: "Regel starten. Funktioniert auch als POST und über MQTT mit einer Nachricht an flux/regel/start. Ein optionales Token legst du auf der Seite Automatisierung fest.",
      },
      { method: "POST", path: "/api/trigger", desc: "Regel starten." },
      { method: "POST", path: "/api/trigger/token", desc: "Token für den Start von außen setzen." },
      { method: "POST", path: "/api/heishamon/schedule", desc: "Wochenfahrplan der Wärmepumpe speichern." },
      { method: "POST", path: "/api/heishamon/schedule/active", desc: "Wochenfahrplan ein- oder ausschalten." },
      { method: "POST", path: "/api/heishamon/wwboost", desc: "Warmwasser einmalig aufheizen." },
      { method: "POST", path: "/api/heishamon/wwboost/stop", desc: "Einmaliges Aufheizen beenden." },
      {
        method: "POST",
        path: "/api/heishamon/profiles",
        desc: "Einstellungen der Wärmepumpe als Profil sichern.",
      },
      { method: "POST", path: "/api/heishamon/profiles/<id>/restore", desc: "Profil an die Wärmepumpe senden." },
      { method: "DELETE", path: "/api/heishamon/profiles/<id>", desc: "Profil löschen." },
      { method: "POST", path: "/api/wp/autofahrplan", desc: "Täglich übernommenen Fahrplan einstellen." },
      { method: "POST", path: "/api/wp/optgewichte", desc: "Gewichte der Empfehlung speichern." },
      { method: "POST", path: "/api/wp/steuerempfehlung/params", desc: "Annahmen der Empfehlung speichern." },
      {
        method: "POST",
        path: "/api/wp/fahrplanopt",
        desc: "Fahrplan mit eigenen Vorgaben berechnen, ohne ihn zu speichern.",
      },
      { method: "POST", path: "/api/balancer/log/start", desc: "Aufzeichnung der Speicherregelung starten." },
      { method: "POST", path: "/api/balancer/log/stop", desc: "Aufzeichnung beenden." },
      { method: "POST", path: "/api/balancer/log/clear", desc: "Aufzeichnung leeren." },
    ],
  },
];
