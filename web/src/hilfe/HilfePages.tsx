// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Hilfe: nur, was nicht schon auf den Seiten selbst steht. Jedes Thema lässt
// sich aufklappen und führt mit einem Verweis zur passenden Seite.

import type { ReactNode } from "react";
import { Karte, Seite } from "../ui/Bausteine";

function Thema({ titel, seite, children }: { titel: string; seite?: [string, string]; children: ReactNode }) {
  return (
    <details className="ui-karte ui-klapp">
      <summary>{titel}</summary>
      <div className="hi-text">
        {children}
        {seite && (
          <a className="ui-btn" href={`#/${seite[0]}`}>
            {seite[1]} öffnen
          </a>
        )}
      </div>
    </details>
  );
}

const Extern = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noopener noreferrer">
    {children}
  </a>
);

// Hilfe zum Gesamtkonzept.
export function HilfeKonzeptPage() {
  return (
    <Seite titel="Gesamtkonzept">
      <Karte titel="Worum es geht">
        <div className="hi-text">
          <p>
            FLUX zeigt, woher die Energie in deinem Haus kommt, wohin sie fließt und was das kostet oder einbringt. Auf
            dieser Grundlage kann es Geräte steuern.
          </p>
          <p>
            <strong>Quellen</strong> liefern Messwerte, zum Beispiel Netzzähler, Wechselrichter, Speicher oder
            Steckdosen. Ihre <strong>Rolle</strong> bestimmt, wie die Werte in die Bilanz eingehen.
          </p>
          <p>
            <strong>Senken</strong> geben Werte nach außen weiter, etwa an einen Speicher, der danach regelt.
          </p>
          <p>
            <strong>Regeln</strong> verbinden Bedingungen mit Aktionen, zum Beispiel: Heizstab ein, wenn genug
            PV-Überschuss da ist.
          </p>
        </div>
      </Karte>
      <Karte titel="Die ersten Schritte">
        <div className="hi-text">
          <ol>
            <li>
              Trage unter <a href="#/anlage">Gebäude & Anlagen</a> Haus, Standort und Räume ein und kreuze in den
              Bereichen „Wärme & Wasser“ und „Strom & E-Mobilität“ an, was es in deinem Haus gibt. Am Anfang bringen
              dich die <a href="#/einrichtung">Ersten Schritte</a> in wenigen Minuten ans Ziel.
            </li>
            <li>
              Klappe dort den Netzanschluss auf und lege seine Quelle an. Er liefert Leistung, Bezug und Einspeisung.
            </li>
            <li>
              Mach es bei PV-Anlagen, Speicher und Verbrauchern genauso. Prüfe auf der Seite{" "}
              <a href="#/status">Status</a>, ob alle antworten.
            </li>
            <li>
              Trage unter <a href="#/energiekosten">Stromtarif & Zähler</a> deine Preise ein.
            </li>
            <li>
              Ergänze bei jeder PV-Anlage unter <a href="#/anlage">Gebäude & Anlagen</a> die Modulstränge für die
              Ertragsprognose.
            </li>
            <li>
              Richte bei Bedarf <a href="#/automatisierung">Regeln</a> und{" "}
              <a href="#/benachrichtigungen">Benachrichtigungen</a> ein.
            </li>
            <li>
              Sichere die Einstellungen unter <a href="#/importexport">Import / Export</a>.
            </li>
          </ol>
        </div>
      </Karte>
      <Thema titel="Wie FLUX rechnet">
        <p>
          Alle Energiemengen werden je Viertelstunde gespeichert, so wie im Strommarkt. Daraus entstehen Tages-, Monats-
          und Jahreswerte.
        </p>
        <p>
          Der <strong>Eigenverbrauch</strong> ist der Strom aus PV und Speicher, den du selbst nutzt. Die{" "}
          <strong>Autarkie</strong> ist sein Anteil am gesamten Verbrauch.
        </p>
        <p>
          Die <strong>Einsparung</strong> sind die vermiedenen Bezugskosten abzüglich der Einspeisevergütung, die dir
          dafür entgangen ist.
        </p>
        <p>Bereits gespeicherte Tage ändern sich nicht, wenn du später einen Preis änderst.</p>
      </Thema>
      <Thema titel="Einspeisevergütung nach EEG" seite={["energiekosten", "Stromtarif & Zähler"]}>
        <p>
          Für Anlagen, die vor dem 25. Februar 2025 in Betrieb gingen, rechnet FLUX mit einer festen Vergütung. Für
          neuere Anlagen über 2 kWp entfällt sie, solange der Börsenpreis negativ ist.
        </p>
      </Thema>
      <Thema titel="Steuerbare Geräte nach § 14a EnWG" seite={["energiekosten", "Stromtarif & Zähler"]}>
        <p>
          Der Netzbetreiber darf Wärmepumpe, Wallbox oder Speicher bei einem Engpass drosseln. Dafür sinkt dein
          Netzentgelt.
        </p>
        <p>
          <strong>Modul 1</strong> ist ein fester Betrag im Jahr. <strong>Modul 3</strong> kommt auf Wunsch hinzu und
          macht das Netzentgelt zeitabhängig: nachts meist niedrig, am frühen Abend hoch.
        </p>
        <p>
          Zeitfenster und Preise legt jeder Netzbetreiber fest. Voreingestellt sind die Werte der EWE NETZ GmbH für 2026
          (
          <Extern href="https://www.ewe-netz.de/-/media/ewe-netz/downloads/2026_02_24_ewe_netz_nne_strom_2026.pdf">
            Preisblatt
          </Extern>
          ). Trage in einem anderen Netzgebiet die dortigen Werte ein.
        </p>
      </Thema>
      <Thema titel="Energy Sharing nach § 42c EnWG" seite={["energysharing", "Energy Sharing"]}>
        <p>
          Du kannst Überschussstrom an Haushalte in der Umgebung liefern, statt ihn nur einzuspeisen. FLUX verteilt den
          Überschuss je Viertelstunde auf die Abnehmer und zeigt, was das gegenüber der Einspeisevergütung bringt.
        </p>
      </Thema>
      <Thema titel="Simulation">
        <p>
          Geräte, die es noch nicht gibt, lassen sich mit Lastprofilen nachbilden. So siehst du vorab, was ein weiterer
          Abnehmer oder ein anderer Haushalt bedeuten würde.
        </p>
        <p>Dafür legst du eine Quelle mit einer simulierten Rolle an, zum Beispiel „Netzanschluss, simuliert“.</p>
      </Thema>
    </Seite>
  );
}

// Hilfe zum Einrichten.
export function HilfeKonfigurationPage() {
  return (
    <Seite
      titel="Konfiguration"
      info={<p>Hier steht, was du zum Einrichten wissen musst und nicht direkt auf den Seiten findest.</p>}
    >
      <Thema titel="Anlage erfassen" seite={["anlage", "Gebäude & Anlagen"]}>
        <p>
          Hier beschreibst du, was im Haus steht und wie es verbunden ist, unabhängig davon, was gemessen wird. Du
          kreuzt zuerst an, was es gibt, und sagst dann, wohin jedes Gerät liefert. Das Schema daneben entsteht aus
          deinen Angaben.
        </p>
        <p>
          „Weiß ich nicht“ ist immer eine gültige Antwort. Was offen ist, sammelt FLUX in einer Liste. Mit dem Zustand
          „Geplant“ trägst du Geräte ein, die es noch nicht gibt.
        </p>
        <p>
          Hast du schon Quellen, leitet FLUX daraus einen Entwurf ab. Prüfe und bestätige ihn. Danach rechnen die
          Auswertungen mit dieser Anlage, zum Beispiel, welches Gerät Warmwasser erzeugt. Die Regelung arbeitet weiter
          mit den Quellen.
        </p>
      </Thema>
      <Thema titel="Messwerte einem Gerät zuordnen" seite={["anlage", "Gebäude & Anlagen"]}>
        <p>
          Klappe ein Gerät auf. Zu jedem Wert steht, woher er kommt und wofür FLUX ihn braucht. Mit „Zuordnen“ wählst du
          einen vorhandenen Wert, einen eigenen Stromzähler oder einen Wert aus Home Assistant, ioBroker oder openHAB.
          FLUX nimmt nie von selbst an, was ein Wert bedeutet.
        </p>
        <p>
          Hat ein Gerät noch keine Quelle, legst du sie dort an. Rolle und Gerätetyp sind dann schon richtig
          eingetragen, du ergänzt nur Adresse und Zugang.
        </p>
      </Thema>
      <Thema titel="Quellen anlegen" seite={["quellen", "Quellen"]}>
        <p>
          Du legst fest, wie FLUX die Daten holt (Anbindung), wofür die Werte zählen (Rolle) und welche Messwerte
          gelesen werden.
        </p>
        <p>
          Bei <strong>REST</strong> gibst du eine Adresse an, die JSON liefert, bei <strong>MQTT</strong> Broker und
          Topic. Je Messwert nennst du den Pfad im JSON. Liefert ein Topic nur eine Zahl, heißt der Pfad{" "}
          <code>value</code>. Mit dem Test siehst du sofort, was ankommt.
        </p>
        <p>Viele Geräte kennt FLUX bereits. Bei ihnen reichen die Zugangsdaten.</p>
      </Thema>
      <Thema titel="Netzzähler auf mehrere Geräte verteilen" seite={["quellen", "Quellen"]}>
        <p>
          FLUX braucht vom Netzanschluss Leistung, Bezug und Einspeisung. Sie dürfen aus verschiedenen Quellen kommen,
          etwa Zählerstände vom Stromzähler und die Leistung von einem schnelleren Messgerät. Jeder dieser Werte darf
          nur aus einer Quelle kommen.
        </p>
      </Thema>
      <Thema titel="Zwei Quellen für ein Gerät" seite={["quellen", "Quellen"]}>
        <p>
          Kommen die Betriebsdaten einer Wärmepumpe über HeishaMon und ihre Leistung von einem Shelly, legst du beide
          als Quelle an. Bei der Wärmepumpe wählst du den Shelly als separate Leistungsquelle. FLUX zählt den Strom dann
          nur einmal.
        </p>
      </Thema>
      <Thema titel="Zugang zu Philips Hue und Homematic" seite={["quellen", "Quellen"]}>
        <p>
          <strong>Hue:</strong> Drücke den Knopf auf der Bridge und führe innerhalb von 30 Sekunden diesen Befehl aus.
          Der Wert <code>username</code> in der Antwort ist der Schlüssel für FLUX.
        </p>
        <pre>{`curl -k -X POST https://BRIDGE-IP/api -H "Content-Type: application/json" -d '{"devicetype":"flux#mac"}'`}</pre>
        <p>
          <strong>Homematic CCU3:</strong> Installiere auf der Zentrale das kostenlose{" "}
          <Extern href="https://github.com/jens-maus/XML-API">XML-API-Addon</Extern> unter „Systemsteuerung,
          Zusatzsoftware“.
        </p>
        <p>
          <strong>Homematic HCU:</strong> Du brauchst IP, SGTIN und ein Auth-Token. Drücke den Knopf auf der HCU und
          erzeuge das Token innerhalb von 5 Minuten, zum Beispiel mit <code>hmip_generate_auth_token</code>.
        </p>
      </Thema>
      <Thema titel="Zugang zu Spritpreisen und CO₂-Daten" seite={["quellen", "Quellen"]}>
        <p>
          <strong>Spritpreise:</strong> Der kostenlose Schlüssel kommt von{" "}
          <Extern href="https://creativecommons.tankerkoenig.de">Tankerkönig</Extern>. Dazu trägst du die Kennungen
          deiner Tankstellen ein, eine je Zeile. Die Daten stammen von der Markttransparenzstelle für Kraftstoffe (CC BY
          4.0).
        </p>
        <p>
          <strong>CO₂:</strong> Für den Strommix brauchst du ein kostenloses Token der{" "}
          <Extern href="https://transparency.entsoe.eu">ENTSO-E Transparency Platform</Extern>.
        </p>
      </Thema>
      <Thema titel="Shelly und Tasmota schalten" seite={["quellen", "Quellen"]}>
        <p>
          Markiere die Quelle als schaltbar, dann steht sie auf der Statusseite, in Regeln und als Kachel bereit. FLUX
          leitet die Schaltadresse aus der Abfrageadresse ab und erkennt Tasmota an <code>/cm?cmnd=</code>. Alles andere
          behandelt es als Shelly, ältere Geräte eingeschlossen.
        </p>
      </Thema>
      <Thema titel="Speicher anbinden und steuern" seite={["quellen", "Quellen"]}>
        <ul>
          <li>
            <strong>UDP:</strong> Marstek Venus C, D und E. Alle Werte und die Betriebsart.
          </li>
          <li>
            <strong>Modbus TCP:</strong> Marstek Venus A, D und E sowie Anker Solix. Laden und Entladen mit Leistung und
            Ladeziel, dazu die Notstromfunktion.
          </li>
          <li>
            <strong>MQTT für Zendure SolarFlow:</strong> Messwerte, mit App-Key und Seriennummer auch Steuerung. Der
            Speicher muss am selben Broker hängen.
          </li>
          <li>
            <strong>REST oder MQTT allgemein:</strong> jeder andere Speicher, nur zum Messen.
          </li>
        </ul>
        <p>Die Modbus-Adressen sind nicht offiziell bestätigt. Teste das Steuern zuerst mit kleiner Leistung.</p>
        <p>
          Ein DC-Speicher hat keine eigene Messung. Seine Werte kommen aus den verknüpften Quellen für PV und Entladung
          und zählen nicht doppelt.
        </p>
      </Thema>
      <Thema titel="Einen Speicher über FLUX regeln" seite={["senken", "Senken"]}>
        <p>
          Viele Speicher regeln nach einem Stromzähler. FLUX kann einen solchen Zähler nachbilden und dem Speicher den
          Wert melden, den er ausgleichen soll.
        </p>
        <p>
          <strong>Als Shelly (einfach):</strong> Marstek-Speicher finden ihn über eine Suche im Heimnetz (UDP-Port 1010
          oder 2220). Hängt schon ein echter Shelly am selben Speicher, wähle hier den anderen Typ, also Pro EM-50 statt
          Pro 3EM oder umgekehrt. Sonst antworten beide.
        </p>
        <p>
          <strong>Als Marstek CT002 oder CT003:</strong> geeignet für mehrere Speicher. Dieser Zähler muss einmal bei
          Marstek angemeldet werden, das übernimmt FLUX. Danach erscheint er in der Marstek-App als offline, das ist
          normal. FLUX antwortet dem Speicher im Heimnetz auf UDP-Port 12345. Das Verfahren ist nicht offiziell
          dokumentiert und kann sich ändern.
        </p>
      </Thema>
      <Thema titel="Mehrere Speicher gemeinsam regeln" seite={["senken", "Senken"]}>
        <p>
          FLUX teilt die Leistung nach den eingestellten Gewichten auf. Ist ein Speicher voll, leer oder an seiner
          Grenze, übernehmen die anderen den Rest.
        </p>
        <p>
          Pendeln die Speicher um null, vergrößere den Ruhebereich oder verkleinere den höchsten Schritt. Fehlt die
          Netzmessung, fährt FLUX die Speicher auf 0 W.
        </p>
      </Thema>
      <Thema titel="Formeln für den Sollwert" seite={["senken", "Senken"]}>
        <p>
          Erlaubt sind Grundrechenarten, Klammern und <code>min</code>, <code>max</code>, <code>abs</code>,{" "}
          <code>clamp</code> und <code>round</code>. Als Werte stehen die Kennung jeder Quelle, <code>haus</code>,{" "}
          <code>abnehmer42c</code> und je Senke <code>&lt;id&gt;_leistung</code> und <code>&lt;id&gt;_max</code> bereit.
        </p>
        <p>Beispiel: Der zweite Speicher hilft erst, wenn der erste an seiner Grenze ist.</p>
        <pre>max(0, hichi + speicher1_leistung - speicher1_max)</pre>
      </Thema>
      <Thema titel="Werte an ein anderes System geben" seite={["senken", "Senken"]}>
        <p>
          Unter <a href="#/senken">Senken</a> steht „Andere Systeme“ mit Home Assistant, ioBroker und openHAB. Dort legt
          FLUX alle Geräte samt Zählerständen selbst an. Einzelne Funktionen von FLUX lassen sich dort auch zum Bedienen
          freigeben.
        </p>
        <p>
          Umgekehrt holt FLUX Messwerte und Schalter von dort. Das richtest du unter <a href="#/quellen">Quellen</a>{" "}
          ein, ebenfalls bei „Andere Systeme“.
        </p>
        <p>
          Eine Senke für ein externes HEMS sendet ausgewählte Werte per MQTT, sobald sie sich ändern. Als Ziel eignet
          sich auch der eingebaute Broker von FLUX. Home Assistant kann die Werte selbst erkennen, wenn du
          MQTT-Discovery einschaltest.
        </p>
      </Thema>
      <Thema titel="Ertragsprognose" seite={["stromerzeugung", "Stromerzeugung"]}>
        <p>
          Die Vorhersage kommt stündlich vom kostenlosen Dienst{" "}
          <Extern href="https://forecast.solar">forecast.solar</Extern>. Nötig sind der Standort und je Modulfeld
          Leistung, Ausrichtung und Neigung, einzutragen unter <a href="#/anlage">Gebäude & Anlagen</a>. Eine geplante
          oder stillgelegte Anlage zählt nicht mit.
        </p>
        <p>
          Auf Wunsch gleicht FLUX die Prognose laufend mit der gemessenen Erzeugung ab, höchstens um −70 % bis +300 %.
          Der angepasste Wert gilt für den Rest des Tages.
        </p>
      </Thema>
      <Thema titel="Regeln verstehen" seite={["automatisierung", "Automatisierung"]}>
        <p>
          Nur <strong>scharfe</strong> Regeln starten von selbst. Alle anderen kannst du von Hand ausführen.
        </p>
        <p>
          FLUX tut nur, was du einträgst. Soll ein Gerät am Ende wieder ausgehen, füge das unter „Am Ende“ als Aktion
          hinzu.
        </p>
        <p>
          Eine Regel ohne Bedingung für das Ende läuft einmal ab. Sie startet erst wieder, wenn ihre Bedingung
          zwischendurch nicht erfüllt war.
        </p>
        <p>
          Für eine feste Laufzeit nimmst du unter „Endet, wenn“ die Bedingung „Regel läuft seit“. Sie stimmt auch nach
          einem Neustart.
        </p>
      </Thema>
      <Thema titel="Regeln von außen starten" seite={["automatisierung", "Automatisierung"]}>
        <p>
          Ein Taster, ein iOS-Kurzbefehl oder Node-RED startet eine Regel mit dem Aufruf{" "}
          <code>/api/trigger?name=&lt;Regelname&gt;</code>. Adresse und optionales Token stehen auf der Seite
          Automatisierung.
        </p>
        <p>
          Über MQTT geht es auch: Ein Gerät sendet an <code>flux/regel/start</code> zum Beispiel{" "}
          <code>{'{"regel": "Aufheizen", "start": true, "antwort": "taster/antwort"}'}</code>. Mit eigenem Zugang am
          Broker genügt das. Ohne Zugang gehört das Token als <code>token</code> in die Nachricht, sofern eines gesetzt
          ist. Die Antwort kommt an das genannte Thema, das auf <code>/antwort</code> enden muss.
        </p>
      </Thema>
      <Thema titel="Wärmepumpe steuern" seite={["wp-steuerung", "Steuerung"]}>
        <p>
          FLUX steuert Panasonic-Wärmepumpen über HeishaMon. Die Freigabe schaltest du bei der Quelle ein. Trenne vorher
          das Cloud-Modul des Herstellers (zum Beispiel CZ-TAW1), damit sich die Befehle nicht überlagern.
        </p>
        <p>
          Solange der Fahrplan in FLUX aktiv ist, bleibt das Zeitprogramm der Wärmepumpe aus. Nach einem Neustart stellt
          FLUX den gültigen Zustand wieder her.
        </p>
        <p>
          Taktet der Kompressor beim Wechsel von Warmwasser auf Heizen und fängt eine Regel in HeishaMon das ab, wähle
          bei der Quelle die passende Option. FLUX steuert dann nicht dagegen.
        </p>
      </Thema>
      <Thema titel="Netzsteuerung mit Steuerbox" seite={["eebus", "Netzsteuerung"]}>
        <p>
          Die Verbindung zur Steuerbox übernimmt ein eigener EEBUS-Dienst, der zusammen mit FLUX startet. Beim ersten
          Start erzeugt er die eigene SKI. Du meldest sie beim Netzbetreiber an und trägst die SKI der Steuerbox ein.
        </p>
        <p>
          Die Einspeisung kann FLUX über Growatt (Stick mit OpenInverterGateway) und Hoymiles (OpenDTU) begrenzen. Prüfe
          zuerst im Probelauf, was es senden würde. Den Bezug überwacht FLUX nur.
        </p>
        <p>
          Welche Geräte die Steuerbox begrenzt, kreuzt du unter <a href="#/anlage">Gebäude & Anlagen</a> bei der
          Steuerbox an. Dort stehen auch die zugesicherte Mindestleistung und die Leistung der Wechselrichter. Nur die
          Reihenfolge der Drosselung legst du bei der Netzsteuerung fest.
        </p>
        <p>
          Fällt die Verbindung aus, meldet FLUX das. Die eingetragenen Ausfallgrenzen wendet es noch nicht selbst an.
        </p>
        <p>
          Wie du alles mit einer virtuellen Steuerbox testest, steht in{" "}
          <code>eebus-sidecar/TESTEN-MIT-SIMULATOR.md</code>.
        </p>
      </Thema>
      <Thema titel="Eingebaute Lastprofile" seite={["lastprofile", "Lastprofile"]}>
        <ul>
          <li>
            <strong>H25:</strong> Haushalt
          </li>
          <li>
            <strong>G25:</strong> Gewerbe
          </li>
          <li>
            <strong>L25:</strong> Landwirtschaft
          </li>
          <li>
            <strong>P25:</strong> Haushalt mit PV-Anlage
          </li>
          <li>
            <strong>S25:</strong> Haushalt mit PV-Anlage und Speicher
          </li>
        </ul>
        <p>
          Es sind die{" "}
          <Extern href="https://www.bdew.de/energie/standardlastprofile-strom/">Standardlastprofile des BDEW</Extern> ab
          2025, unterschieden nach Monat und Werktag, Samstag oder Sonn- und Feiertag.
        </p>
      </Thema>
      <Thema titel="Saugroboter einrichten" seite={["saugroboter", "Saugroboter"]}>
        <p>
          Lege unter „Quellen“ je Roboter eine Quelle mit der Rolle „Saugroboter“ an. Die Roboter dürfen von
          verschiedenen Herstellern sein, sie erscheinen alle auf einer Seite mit einem Wochenplan.
        </p>
        <p>
          <strong>Mova und Dreame:</strong> Trage E-Mail und Passwort der App ein, drücke „Roboter suchen“ und wähle ihn
          aus. Wer sich in der App mit Apple oder Google anmeldet, legt dort zuerst ein Passwort fest.
        </p>
        <p>
          <strong>Valetudo:</strong> Läuft auf dem Roboter die freie Software{" "}
          <Extern href="https://valetudo.cloud">Valetudo</Extern>, wählst du sie als Anbindung und trägst die Adresse
          des Roboters ein. FLUX spricht dann im Heimnetz direkt mit ihm, ohne Cloud. Was ein Modell nicht kann, etwa
          wischen, bietet FLUX nicht an. Teile die Karte vorher in Valetudo in Räume auf.
        </p>
        <p>
          Danach legst du auf der Seite „Saugroboter“ unter „Karte“ die Karte des Roboters auf deinen Grundriss. FLUX
          schlägt Lage und Räume vor, mit „Speichern“ gelten sie. Der Roboter behält seine eigene Karte, FLUX übersetzt
          nur.
        </p>
        <p>
          Führt FLUX den Wochenplan, lösche die Zeitpläne in der App des Herstellers oder in Valetudo. Bei Mova und
          Dreame schaltet FLUX CleanGenius und die Einstellungen je Raum beim Start einer Reinigung aus, weil sie die
          gewählte Art überstimmen.
        </p>
        <p>
          Für einen Taster: Lege einen Auftrag an, dann eine Regel mit dem Taster als Bedingung und „Saugroboter,
          Auftrag starten“ als Aktion.
        </p>
      </Thema>
      <Thema titel="Urlaubsmodus" seite={["urlaub", "Urlaubsmodus"]}>
        <p>
          Während einer Reise meldet FLUX Wasser, Licht und Bewegung sofort und Geräte, die länger als eingestellt Strom
          ziehen. Beginn und Ende können eine Uhrzeit haben. Während des Urlaubsmodus spielt FLUX keine Updates ein.
        </p>
        <p>
          Soll im Urlaub etwas geschehen, zum Beispiel weniger Warmwasser, lege eine{" "}
          <a href="#/automatisierung">Regel</a> mit der Bedingung „Urlaubsmodus“ an.
        </p>
      </Thema>
      <Thema titel="Ladeplaner" seite={["ladeplaner", "Ladeplaner"]}>
        <p>
          Der Planer sucht aus Bedarf, Tarifen, Abos, Aktionen und Guthaben die günstigste Kombination für öffentliches
          Laden.
        </p>
        <p>
          <strong>Vorhandenes</strong> Guthaben setzt er nur ein, wenn Laden sonst teurer wäre als der Preis, den du
          dafür bezahlt hast. Bei Guthaben, das du <strong>noch kaufen</strong> müsstest, prüft er, ob sich der Kauf
          lohnt.
        </p>
      </Thema>
      <Thema titel="Ladeorte bewerten" seite={["ladeorte", "Ladeorte"]}>
        <p>
          Zu jedem Ladevorgang unterwegs kannst du den Ort angeben und mit Sternen bewerten, getrennt nach Ladeerlebnis
          und Umgebung. Das geht im Ladeplaner unter „Schon geladen“ und auf der Seite Elektroauto.
        </p>
        <p>
          Den Punkt auf der Karte findest du über die Suche, durch Antippen oder über den Standort des Autos.{" "}
          <strong>Mein Standort</strong> geht nur, wenn du FLUX über https öffnest, sonst gibt der Browser ihn nicht
          frei.
        </p>
      </Thema>
      <Thema titel="Menü und Gesamtansicht anpassen" seite={["visualisierung", "Visualisierung"]}>
        <p>
          Menü, Farben und Schriftgrößen gelten auf allen Geräten, die Größe der Bedienelemente nur auf dem jeweiligen
          Gerät. Ausgeblendete Seiten fehlen auch in der unteren Leiste am Handy.
        </p>
        <p>
          Im Menü stehen nur Seiten, für die es im Haus etwas gibt. Schaltest du eine Seite trotzdem ein, bleibt sie
          stehen, bis du sie wieder ausschaltest.
        </p>
        <p>
          Kacheln auf der Gesamtansicht legst du dort über „Anpassen“ an. Eine Szene führt mehrere Aktionen auf einmal
          aus, in Ordnern fasst du Kacheln zusammen.
        </p>
        <p>
          Jeder Nutzer hat eigene Kacheln. Wer noch nichts geändert hat, sieht die Vorlage für alle. Mit der ersten
          Änderung entsteht eine eigene Kopie, „Zurück zur Vorlage“ verwirft sie wieder. Verwalter können beim Anpassen
          oben umschalten und die Vorlage oder die Kacheln anderer bearbeiten.
        </p>
        <p>
          Jede Kachel und jeder Ordner steht links oder rechts von den Stromflüssen. Am Handy wischst du zur linken oder
          rechten Seite, ein Tipp auf „Übersicht“ führt zurück in die Mitte. Am Rechner stehen die Kacheln neben der
          Grafik, in schmalen Fenstern darunter. Unter „Anpassen“ bringt der Pfeil eine Kachel auf die andere Seite.
        </p>
      </Thema>
    </Seite>
  );
}

// Hilfe zu den Auswertungen.
export function HilfeAuswertungPage() {
  return (
    <Seite titel="Auswertung" info={<p>Hier steht, wie die Zahlen auf den Auswertungsseiten zustande kommen.</p>}>
      <Thema titel="Status und Störungen" seite={["status", "Status"]}>
        <p>
          Klappt etwas nicht, steht es auf der Gesamtansicht und als Zahl im Menü neben „Status“. Dort liest du, was die
          Störung bedeutet und was hilft. Zum Beispiel: Eine Regel konnte ein Gerät nicht schalten, eine Quelle liefert
          keine Werte oder die Speicherregelung ist angehalten.
        </p>
        <p>
          Dauert eine Störung an, verschwindet sie von selbst, sobald alles wieder läuft. Einmalige Vorfälle bleiben
          stehen, bis sie beim nächsten Mal gelingen, du sie abhakst oder eine Woche vergangen ist. Mit „Nicht mehr
          melden“ schaltest du eine Störung dauerhaft stumm. Eine Nachricht aufs Handy stellst du unter{" "}
          <a href="#/benachrichtigungen">Benachrichtigungen</a> ein.
        </p>
        <p>
          Eine Quelle gilt in der Liste darunter als gestört, wenn sie viermal so lange wie ihr Abfrageintervall keinen
          Wert geliefert hat. Quellen, die nur einer anderen zuarbeiten, stehen nicht einzeln in der Liste. Ihre Werte
          findest du bei der Hauptquelle.
        </p>
      </Thema>
      <Thema titel="Verbraucher" seite={["verbraucher", "Verbraucher"]}>
        <p>
          Tippe auf einen Raum oder ein Gerät, um den Verlauf zu sehen. Mit einem Tipp auf einen Balken kommst du vom
          Jahr in den Monat und weiter in den Tag.
        </p>
      </Thema>
      <Thema titel="Stromabrechnung" seite={["stromverbrauch", "Stromverbrauch"]}>
        <p>
          Die Abrechnung lässt sich für jeden Zeitraum erstellen. Grundgebühr, Messstelle und Boni sind tageweise
          enthalten. Wechselt in der Zeit der Tarif, wird jeder Abschnitt getrennt ausgewiesen.
        </p>
      </Thema>
      <Thema titel="Tarifvergleich" seite={["stromverbrauch", "Stromverbrauch"]}>
        <p>
          FLUX berechnet deinen tatsächlichen Netzbezug mit festem und dynamischem Tarif, jeweils mit und ohne Modul 3.
          Die Variante mit Lastverschiebung nimmt an, dass das E-Auto den Netzstrom vollständig in der Niedriglastzeit
          geladen hätte. Sie zeigt also, was höchstens möglich wäre.
        </p>
      </Thema>
      <Thema titel="Stromerzeugung" seite={["stromerzeugung", "Stromerzeugung"]}>
        <p>
          Der Ertrag je Anlage entsteht aus der gemessenen Leistung. Quellen, die nur einen Zählerstand liefern, fehlen
          deshalb auf dieser Seite.
        </p>
      </Thema>
      <Thema titel="Börsenstrompreis" seite={["boersenstrompreis", "Börsenstrompreis"]}>
        <p>
          Die Preise des Day-Ahead-Markts für Deutschland und Luxemburg kommen von{" "}
          <Extern href="https://www.energy-charts.info">Energy-Charts</Extern> (Fraunhofer ISE). Die Preise für morgen
          liegen meist am Nachmittag vor.
        </p>
        <p>
          Bis September 2025 gab es Stundenpreise, seither Preise je Viertelstunde. Für den Jahresvergleich gilt ein
          Stundenpreis für alle vier Viertelstunden.
        </p>
        <p>
          Dein Preis bei einem Börsentarif besteht aus dem Börsenpreis, dem Aufschlag des Anbieters, Netzentgelt,
          Abgaben und Umlagen und der Umsatzsteuer.
        </p>
      </Thema>
      <Thema titel="Wärmepumpe" seite={["wp-monitoring", "Auswertung"]}>
        <p>
          Die <strong>Arbeitszahl</strong> (COP) ist die abgegebene Wärme geteilt durch den verbrauchten Strom. Strom
          und Betriebsart werden laufend gemessen, daher sind Heizen, Warmwasser und Kühlen getrennt.
        </p>
        <p>
          In den Streudiagrammen sagt <strong>R²</strong>, wie stark ein Wert von der Temperatur abhängt. Die{" "}
          <strong>mittlere Abweichung</strong> sagt, wie dicht die Punkte an der Linie liegen.
        </p>
      </Thema>
      <Thema titel="Energie im Warmwasserspeicher" seite={["warmwasser", "Warmwasser"]}>
        <p>
          FLUX schätzt die Energie, ohne andere Angabe gegenüber 20 °C, aus den Temperaturen oben und unten und nimmt
          dazwischen einen gleichmäßigen Verlauf an. Dafür braucht es den Inhalt des Speichers, einzutragen unter{" "}
          <a href="#/anlage">Gebäude & Anlagen</a> beim Speicher. Mit den Einbauhöhen der Fühler wird es genauer, mit
          nur einem Fühler gilt dessen Temperatur für den ganzen Speicher.
        </p>
        <p>
          Dort steht auch, wie hoch der Heizstab eingebaut ist. Er erwärmt nur das Wasser über sich, in der Mitte
          eingebaut also etwa die Hälfte. Einen eigenen Anschluss am Speicher braucht er nicht.
        </p>
        <p>Welche Geräte Warmwasser erzeugen, wählst du bei der jeweiligen Quelle im Abschnitt „Warmwasser“.</p>
        <p>
          Bei der Solarthermie schätzt FLUX die gewonnene Wärme, wenn es keinen Wärmemengenzähler gibt. Läuft die
          Solarpumpe, stammt der Zuwachs der gespeicherten Wärme von der Sonne, dazu kommt der Wärmeverlust des
          Speichers. Wird gleichzeitig gezapft oder heizt ein anderes Gerät mit, gilt der Mittelwert der Viertelstunden
          davor und danach. Je genauer Inhalt und Fühlerhöhen eingetragen sind, desto besser passt die Schätzung.
        </p>
      </Thema>
      <Thema titel="Gas, Öl, Pellets und Fernwärme" seite={["quellen", "Quellen"]}>
        <p>
          Lege eine Quelle mit der Rolle „Brennstoffzähler“ an und wähle Art und Messung: einen Zähler, einen Füllstand,
          die Laufzeit des Kessels oder Ablesungen von Hand. Preise, Lieferungen und Ablesungen stehen auf der Seite{" "}
          <a href="#/brennstofftarif">Brennstofftarif & Zähler</a>.
        </p>
        <p>
          Bei Gas rechnen Brennwert und Zustandszahl der Rechnung Kubikmeter in Kilowattstunden um. Sofort- und
          Neukundenbonus zählen wie beim Strom anteilig im ersten Jahr. Bei Öl, Pellets und Flüssiggas gilt der
          Durchschnittspreis dessen, was im Lager ist.
        </p>
        <p>
          Ohne Wärmezähler am Kessel schätzt FLUX die Wärme aus dem Nutzungsgrad. Die Vorgabe ist ein üblicher Wert,
          trage möglichst den deines Kessels ein.
        </p>
      </Thema>
      <Thema titel="Wärmebilanz" seite={["waermebilanz", "Wärmebilanz"]}>
        <p>
          Verglichen werden Wärme, Euro und CO₂. Eine Kilowattstunde Gas und eine Kilowattstunde Strom sind nicht
          dasselbe, deshalb zählt immer die gelieferte Wärme.
        </p>
        <p>
          Netzstrom der Wärmepumpe kostet den Preis seiner Viertelstunde, eigener Strom die entgangene
          Einspeisevergütung. Grundpreis und Wartung stehen getrennt, weil sie auch ohne Verbrauch anfallen.
        </p>
        <p>
          Schraffierte Balken sind geschätzt. In Regeln gibt es dazu die Größen „Wärmepreis Wärmepumpe“, „Wärmepreis
          Brennstoff“ und „Preisvorteil Wärmepumpe“.
        </p>
      </Thema>
      <Thema titel="Heizlast" seite={["heizlast", "Heizlast"]}>
        <p>
          Die Heizlast sagt, wie viel Wärme ein Raum am kältesten Tag braucht. FLUX rechnet sie aus Außenflächen,
          U-Werten und Lüftung. Lege dafür unter <a href="#/anlage">Gebäude & Anlagen</a> beim Haus die Aufbauten an und
          trage bei jedem Raum die Außenflächen ein. Schneller geht es mit dem Grundriss: Lade deinen Bauplan als Foto
          oder PDF, setze den Maßstab und ziehe die Räume darüber auf. Daraus ermittelt FLUX Wände mit Himmelsrichtung,
          Böden, Decken und Dach.
        </p>
        <p>
          Ist der Grundriss gezeichnet, zeigt FLUX das Haus dort auch als <strong>3D-Modell</strong> zum Drehen, als
          ganzes Haus oder Geschoss für Geschoss. Gewechselt wird oben im Grundriss. Fehlt etwas, steht es unter dem
          Bild, zum Beispiel Dachform oder Raumhöhe. Wo das Dach in ein Geschoss reicht, schneidet das Modell die
          Außenwände daran ab. Die gekürzten Flächen gehen in die Heizlast ein.
        </p>
        <p>
          Mit Energieausweis oder Wärmeschutznachweis tippst du die Werte beim Haus der Reihe nach ab. Kennst du die
          U-Werte nicht, übernimm die Vorlagen zum Baualter oder trage die Schichten des Bauteils ein. Die
          Normaußentemperatur schlägst du einmal auf der{" "}
          <Extern href="https://www.waermepumpe.de/werkzeuge/klimakarte/">
            Klimakarte des Bundesverbands Wärmepumpe
          </Extern>{" "}
          nach und trägst sie beim Haus ein. Fehlt sie, rechnet FLUX mit −12 °C und weist darauf hin.
        </p>
        <p>
          Sind bei den Räumen auch die Heizflächen eingetragen, zeigt die Seite die nötige Vorlauftemperatur und die
          Wassermenge dabei. Beides ist berechnet, nicht gemessen. Klappst du einen Raum auf, steht dort der Rechenweg
          mit seinen Zahlen. Bei der Fußbodenheizung zählen belegte Fläche, Verlegeabstand und Bodenbelag, bei
          Heizkörpern die Normwärmeleistung. Fehlt das Datenblatt, schlägt FLUX sie aus Bauart, Typ und Maßen vor.
        </p>
        <p>
          Ohne eigene Angabe gelten die Normwerte 20 °C und im Bad 24 °C. Willst du es überall gleich warm, trage die
          Raumtemperatur beim Haus ein. Oder wähle dort „Raumtemperatur von den Thermostaten“, dann zählen deren
          Sollwerte der letzten 14 Tage. Mit zugeordneten Thermostaten zeigt FLUX außerdem, wie warm die Räume an den
          kältesten Tagen wirklich waren. Dafür muss ihre Temperatur bei der <a href="#/quellen">Quelle</a> zum
          Aufzeichnen ausgewählt sein.
        </p>
        <p>
          Die Heizung liefert weniger, als das Haus verliert, denn Menschen, Geräte und Sonne heizen mit. Wie viel sie
          beitragen, steht unter „Was das Haus warm hält“. Für die Sonne braucht FLUX Fenster mit Himmelsrichtung,
          hilfreich sind auch g-Wert und Verschattung.
        </p>
        <p>
          Mit gezeichnetem Grundriss zählt auch die Wärme zwischen unterschiedlich warmen Räumen. Ein warmes Bad braucht
          dann mehr, seine Nachbarn weniger. Für das ganze Haus ändert sich nichts.
        </p>
        <p>
          Das Ergebnis ist eine Schätzung. Für die Auslegung einer Heizung oder einen Förderantrag brauchst du eine
          Berechnung nach DIN EN 12831. Ob das Rohrnetz die Wärme liefern kann, prüft eine Fachkraft.
          Leitungsquerschnitte und Druckverluste kennt FLUX nicht.
        </p>
      </Thema>
      <Thema titel="Speicher" seite={["marstek", "Speicher"]}>
        <p>
          Verluste sind der Unterschied zwischen geladener und entladener Energie. An einzelnen Tagen täuscht der Wert,
          weil am Abend mehr oder weniger im Speicher ist als am Morgen. Aussagekräftig ist der Monat.
        </p>
      </Thema>
      <Thema titel="Energy Sharing" seite={["energysharing", "Energy Sharing"]}>
        <p>
          Bei der Verteilung <strong>nach Verbrauch</strong> bekommt jeder Abnehmer so viel, wie sein Verbrauch in der
          Viertelstunde ausmacht. Bei <strong>festen Anteilen</strong> bleibt der Schlüssel immer gleich.
        </p>
      </Thema>
      <Thema titel="Zähler getauscht" seite={["energiekosten", "Stromtarif & Zähler"]}>
        <p>
          Strom-, Gas- und Wasserzähler werden alle paar Jahre getauscht, der neue beginnt meist bei 0. Trage den Tausch
          auf der Tarifseite ein: Stromzähler unter „Stromtarif & Zähler“, Wasser- und Gaszähler auf ihren Tarifseiten.
          Du brauchst Stichtag, Endstand des alten und Anfangsstand des neuen Zählers.
        </p>
        <p>
          Kreuze dabei an, welche Quellen den Zähler ablesen, zum Beispiel ein Hichi-Lesekopf. Nur bei ihnen springt der
          Stand, FLUX rechnet das heraus. Ein Shelly Pro 3EM misst selbst, für ihn ändert sich nichts.
        </p>
        <p>
          Am besten geschieht das am Tag des Tauschs. Springt der Stand ohne Eintrag, wertet FLUX das nicht als
          Verbrauch und meldet eine Störung. Was zwischen der letzten Messung und dem Tausch verbraucht wurde, fehlt
          dann.
        </p>
      </Thema>
      <Thema titel="Wasser" seite={["wasserverbrauch", "Wasserverbrauch"]}>
        <p>
          Der Verbrauch ist die Differenz der Zählerstände. Unplausible Sprünge, etwa nach einem Zählerwechsel, lässt
          FLUX weg. In den Kosten ist der Grundpreis anteilig enthalten.
        </p>
      </Thema>
      <Thema titel="CO₂-Bilanz" seite={["rueckblick", "Rückblick"]}>
        <p>
          FLUX verrechnet deinen Netzbezug laufend mit dem CO₂-Gehalt des deutschen Strommix. Dafür muss die Quelle
          ENTSO-E eingerichtet sein.
        </p>
      </Thema>
    </Seite>
  );
}
