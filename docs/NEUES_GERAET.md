# Neues Gerät in 30 Minuten

Kennt FLUX dein Gerät noch nicht, baust du es als Gerätebaustein: ein Ordner mit zwei Dateien und zwei Einträge in Listen. Formular, Kachel, Statusanzeige, Regeln, Aufzeichnung und die Weitergabe an Home Assistant, ioBroker und openHAB entstehen daraus von selbst.

Diese Anleitung führt am LED-Streifen mit WLED entlang. Er steht fertig in [server/src/geraete/bausteine/wled](../server/src/geraete/bausteine/wled/beschreibung.ts).

## Passt das zu deinem Gerät?

- **Oft geht es ganz ohne Code.** Liefert das Gerät JSON über HTTP oder MQTT und soll nur gemessen werden, genügt eine Quelle unter „Einstellungen, Quellen“.
- **Ein Gerätebaustein passt**, wenn es etwas zu schalten gibt, das Gerät ein eigenes Protokoll spricht oder viele dasselbe Gerät haben.
- **Nicht so bauen:** Schlösser, Alarmanlagen, Garagen und Tore. Jeder Nutzer mit der Stufe „Bedienen“ darf Gerätebausteine schalten, auch über Regeln.
- **Mehr als Messen und Schalten**, etwa Strombilanz eines Speichers oder Heizlast, steht in [Erweitern](ERWEITERN.md).

## 1. Starten

```bash
npm run dev
```

Es läuft das Beispielhaus. Die Seite übernimmt deine Änderungen von selbst.

## 2. Beschreibung

Lege `server/src/geraete/bausteine/meingeraet/beschreibung.ts` an, am einfachsten als Kopie vom LED-Streifen:

```ts
export default beschreibe({
  rolle: "wled",
  name: "LED-Streifen (WLED)",
  kurz: "LED-Streifen",
  symbol: "lampe",
  info: "Liest und schaltet LED-Streifen mit WLED über das Heimnetz.",
  eingaben: () => [{ art: "text", f: "wledAdresse", l: "Adresse", p: "192.168.1.70" }],
  messpunkte: {
    an: { name: "Licht", zeige: (an) => (an ? "an" : "aus"), regel: true },
    helligkeit: { name: "Helligkeit", einheit: "%", regel: true },
  },
  befehle: {
    an: { name: "Licht", art: "schalter", punkt: "an" },
    helligkeit: { name: "Helligkeit", art: "zahl", punkt: "helligkeit", einheit: "%", min: 1, max: 100, schritt: 5 },
  },
});
```

- `rolle` und die Namen der Messpunkte stehen später in gespeicherten Daten. Überlege sie gut, nachträglich ändern geht nicht.
- `eingaben` bildet das Formular. Die Namen in `f` beginnen mit dem Gerät, damit sie sich nicht mit anderen überschneiden. Passwörter bekommen `art: "geheim"`.
- `regel: true` bietet einen Messpunkt als Bedingung an.
- `punkt` verbindet einen Befehl mit dem Messpunkt, der seinen Zustand zeigt.
- Zahlenbefehle brauchen `min` und `max`. FLUX schickt nie etwas außerhalb dieser Grenzen.
- Feste Möglichkeiten wie eine Betriebsart bekommen `art: "auswahl"` und `optionen: [["HEAT", "Heizen"], ["COOL", "Kühlen"]]`. Links steht, was das Gerät versteht, rechts die Bezeichnung. Ein Beispiel ist die [Klimaanlage](../server/src/geraete/bausteine/klima/beschreibung.ts).
- `eigeneBedienung: true` setzen nur Geräte, die schon eigene Kacheln und Regeln haben.

Alle Angaben erklärt [schnittstelle.ts](../server/src/geraete/bausteine/schnittstelle.ts).

## 3. Anbindung

Daneben kommt `anbindung.ts`:

```ts
const anbindung: Anbindung = {
  async lies(geraet) {
    const licht = await httpGetJson(adresse(geraet, "state"), { noCache: true });
    return { an: licht.on, helligkeit: Math.round((licht.bri / 255) * 100) };
  },
  async schalte(geraet, befehl, wert) {
    // Befehl an das Gerät schicken
  },
};
```

- `lies` liefert Werte zu den Messpunkten. Was das Gerät nicht kennt, bleibt weg. Nie einen Wert erfinden.
- Antwortet das Gerät nicht, einen Fehler werfen. Wiederholung und Störungsmeldung übernimmt FLUX.
- `geraet.text("…")` und `geraet.zahl("…")` lesen die Eingaben, leere bekommen die Vorgabe aus der Beschreibung.
- `noCache: true` ist nötig, sobald das Gerät schaltet. Sonst zeigt FLUX nach dem Schalten kurz den alten Stand.
- Ein Gerät ohne Befehle braucht kein `schalte`.

## 4. Eintragen

Je eine Zeile für den Import und den Eintrag in

- `server/src/geraete/bausteine/beschreibungen.ts`
- `server/src/geraete/bausteine/anbindungen.ts`

Vergisst du die zweite Datei, meldet das die Typprüfung.

## 5. Test

Ergänze `server/test/bausteine.test.ts`. Der Test zum LED-Streifen zeigt, wie man ein Gerät nachstellt: lesen, schalten, Grenzen, Ausfall. Ob deine Beschreibung in sich stimmt, prüft der erste Test dort schon mit.

```bash
npm run format
npm run doku
npm run test:kurz
```

## 6. Ausprobieren

Im Beispielhaus lassen sich Formular und Auswahl ansehen. Geräte spricht es nicht an. Mit echter Hardware geht es so:

```bash
npm run dev -- --daten ../flux-versuch
```

Das legt eine eigene, leere Datenbank an. Nimm nicht die Daten deiner laufenden Installation.

Hast du kein Gerät zum Testen, setze `ungeprueft: true` in die Beschreibung. FLUX sagt das beim Anlegen dazu. Wer es an echter Hardware geprüft hat, entfernt die Zeile und nennt im Pull Request Modell und Firmware.
