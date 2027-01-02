# FLUX erweitern

Schritt für Schritt für die häufigsten Erweiterungen. Den Aufbau erklärt [ARCHITEKTUR.md](ARCHITEKTUR.md).

Nach jeder Änderung:

```bash
cd web && npx tsc --noEmit -p . && npm run build
cd ../server && npx tsc --noEmit -p . && npm run doku && npm test
```

Die Tests finden vieles, was man leicht vergisst: fehlende Beschreibungen, nicht dokumentierte Schnittstellen, Tabellen ohne Sicherung. Am einfachsten ausprobieren lässt sich alles im Beispielhaus (`FLUX_DEMO=1`).

## Kommentare und Namen

- Jede Datei sagt direkt nach den Lizenzzeilen, wofür sie da ist.
- Jede exportierte Funktion hat eine Zeile Erklärung. Sie nennt, was der Name nicht sagt: Einheit, Vorzeichen, Zeitraum, wann `null` herauskommt, was sie nebenbei verändert.
- Kommentare begründen, warum etwas so ist. Was der Code tut, steht im Code.
- Namen und Kommentare sind deutsch. Begriffe erklärt das [Glossar](GLOSSAR.md).
- Namen sagen, was gemeint ist: `bezugszaehler` statt `zu`. Ein einzelner Buchstabe genügt nur in Ausdrücken, die auf einen Blick zu sehen sind, etwa `quellen.filter((q) => q.enabled)`. Zähler (`i`), Koordinaten (`x`, `y`) und die Abkürzungen aus dem Glossar dürfen bleiben. Ein Test achtet darauf.

## Ein Gerät ohne neuen Code anbinden

Oft reicht das: Liefert das Gerät JSON über HTTP oder MQTT, legt man unter „Quellen“ eine Quelle an und trägt zu jedem Messwert den Pfad ein. Gleiches gilt für alles, was Home Assistant kennt. Eigener Code lohnt sich erst bei eigenem Protokoll, eigener Steuerung oder wenn viele Nutzer dasselbe Gerät haben.

## Ein Gerät mit eigener Anbindung

Für Geräte, die messen und sich schalten lassen, gibt es Gerätebausteine: ein Ordner, zwei Einträge, der Rest entsteht von selbst. Das beschreibt [Neues Gerät in 30 Minuten](NEUES_GERAET.md).

Wärmepumpe, Speicher, Zähler und Wallbox sind anders gebaut, weil an ihnen eigene Seiten und Berechnungen hängen. Für solche Geräte:

1. **Datei anlegen**, etwa `meingeraet.ts` in `server/src/geraete`: eine Funktion, die liest und bei Fehlern `{ ok: false, error }` liefert, dazu `set…State` und `get…State` für den letzten Stand.
2. **Rolle ergänzen:** `SourceRole` und die Felder für Adresse und Zugang in `SourceConfig` (`server/src/quellen/sources.ts`).
3. **Lesen:** ein Abschnitt in `leseGeraet()` (`server/src/quellen/fetcher.ts`). `values` füllen, was in die Strombilanz gehört, `display`, was angezeigt oder ausgewertet wird. Scheitert das Lesen, einen Fehler werfen. Um Wiederholung und Störungsmeldung kümmert sich der Takt.
4. **Eingaben beschreiben:** ein Eintrag in `ROLLEN` (`web/src/quellen/quellenModell.ts`). Das Formular entsteht daraus.
5. **Schalten**, falls das Gerät das kann: eine Route, siehe unten, und die Rechte dazu.
6. **Zuordnung:** Welche Bausteine im Anlagenmodell kann das Gerät messen? `web/src/anlage/messstellen.ts`.
7. **Test** mit nachgestelltem Gerät, Vorbild `server/test/geraete.test.ts`.

Hat ein Wert eine neue Bedeutung, kommt sie als `Zweck` in `server/src/quellen/sources.ts` und in die Auswahl `zweckeFuer()` (`web/src/quellen/quellenModell.ts`). Auswertungen lesen sie mit `mitZweck()` oder `zahlMit()`.

## Eine Schnittstelle

1. Route in der passenden Datei unter `server/src/routen` anlegen. Eine neue Datei dort in `server/src/index.ts` einbinden.
2. Beschreiben: lesende in `web/src/hilfe/apiLesen.ts`, ändernde in `web/src/hilfe/apiAendern.ts`.
3. Zugriff: Ohne weiteren Eintrag dürfen nur Verwalter. Für „Ansehen“ kommt sie in `LESEN`, für „Bedienen“ in `BEDIENEN` (`server/src/nutzer/rechte.ts`). Vorher prüfen, dass die Antwort keine Zugangsdaten, Adressen oder persönlichen Angaben enthält.
4. Antworten sind JSON mit `ok`. Bei Fehlern `{ ok: false, error }` mit einem Satz, der dem Nutzer hilft.

Daten von außen nie ungeprüft speichern. Muster sind `lesAnlage()` in `server/src/gemeinsam/anlage/modell.ts` und `liesPlan()` in `server/src/gemeinsam/anlage/grundriss.ts`: Unbekanntes fällt weg, Zahlen haben Grenzen.

## Eine Seite

1. `MeinePage.tsx` im passenden Ordner unter `web/src` anlegen, etwa `web/src/strom`. Aufbau mit `Seite` und `Karte` aus `web/src/ui/Bausteine.tsx`, Eingaben aus `web/src/ui/Formular.tsx`, Diagramme aus `web/src/ui/Diagramm.tsx`.
2. Adresse in `web/src/App.tsx` eintragen.
3. Menüpunkt in `buildItems()` (`web/src/rahmen/Menu.tsx`).
4. Gibt es die Seite nur mit bestimmten Geräten? Dann in `SEITEN` (`web/src/rahmen/ausstattung.ts`).
5. Braucht sie mehr als „Ansehen“? Dann in `SEITEN` (`web/src/rahmen/rechte.tsx`).
6. In heller und dunkler Ansicht und am Handy ansehen.

## Eine Bedingung oder Aktion für Regeln

1. Art und Felder in `server/src/types.ts` (`RuleCondition` oder `RuleAction`).
2. Auswerten in `evalConditionInstant()` oder ausführen in `runSingleAction()` (`server/src/regeln/rules.ts`). Braucht sie einen neuen Messwert, kommt er in `RuleMetrics` und wird in `server/src/poller/regelwerk.ts` gefüllt.
3. Beschreibung in `BEDINGUNGEN` oder `AKTIONEN` (`web/src/regeln/regelModell.ts`): Bezeichnung, Eingaben und der Satz, der zugeklappt erscheint.
4. Gibt es sie nur mit bestimmten Geräten? Dann in `regelOhne()` in derselben Datei.
5. Test in `server/test/regeln.test.ts`, auch für den Fall, dass der Messwert fehlt. Ohne Wert darf keine Regel auslösen.

## Ein Baustein im Anlagenmodell

1. Art in `Art` und Eintrag in `ARTEN` (`server/src/gemeinsam/anlage/modell.ts`): Bezeichnung, Fragen, erlaubte Ziele.
2. Kachel in `KACHELN`, damit man ihn ankreuzen kann. Passt etwas technisch nicht zusammen, sagt das `pruefe()`.
3. Zeichnung in `web/src/anlage/schema.ts` und Zustand in `server/src/anlage/live.ts` prüfen. Meist ist dort nichts zu tun.
4. Soll FLUX ihn aus Quellen vorschlagen? `server/src/anlage/ableiten.ts`.

Eine neue Frage zu einem vorhandenen Baustein ist nur ein weiteres Feld im selben Katalog. Nie eine stille Vorgabe setzen: Was nicht beantwortet ist, bleibt leer.

## Eine Tabelle oder Spalte

1. Anlegen in `server/src/db/verbindung.ts`, mit Kommentar zu Einheit und Bedeutung. Für vorhandene Installationen Spalten per `ALTER TABLE` nachrüsten.
2. Zugriff als Funktion in `server/src/db/` und über `server/src/db.ts` nach außen geben.
3. Zweck in `TABELLEN` (`server/doku/erzeuge.ts`) eintragen.
4. Messwerte in die Sicherung aufnehmen (`server/src/betrieb/dataexport.ts`).

Kleine Einstellungen brauchen keine Tabelle. Dafür gibt es `setSettingRaw()` mit einem Schlüssel.
