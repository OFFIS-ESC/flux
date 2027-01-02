// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Technische Fehlermeldungen verständlich erklären: was los ist, was hilft, und getrennt davon die
// Meldung im Original für alle, die genauer nachsehen wollen.

export interface Erklaerung {
  text: string;
  tun?: string;
  technisch?: string;
}

// Woher der Fehler kommt. Alles ist freiwillig, macht die Erklärung aber genauer.
export interface Herkunft {
  url?: string;
  mqttTopic?: string;
  connection?: string;
  role?: string;
}

const wirt = (u?: string): string => {
  try {
    return u ? new URL(/^\w+:\/\//.test(u) ? u : `http://${u}`).host : "";
  } catch {
    return "";
  }
};

// Die erste passende Regel gilt. $ort ist „unter 192.168.1.50“ oder „dort“.
type Regel = [RegExp, string, string?];

const REGELN: Regel[] = [
  // Meldungen anderer Hauszentralen
  [
    /^(.+) gibt es in (.+) nicht$/,
    "„$1“ gibt es in $2 nicht mehr.",
    "Meist wurde das Gerät dort umbenannt oder gelöscht. Wähle den Wert in der Quelle neu aus.",
  ],
  [
    /^(.+) ist in (.+?) (gerade )?nicht verfügbar$/,
    "$2 bekommt von „$1“ gerade selbst keinen Wert.",
    "Prüfe das Gerät in $2. Sobald es dort wieder etwas meldet, liest FLUX von allein weiter.",
  ],
  [
    /^(.+) stammt von diesem FLUX/,
    "„$1“ hat FLUX selbst dorthin geschickt.",
    "Wähle den Wert des eigentlichen Geräts, sonst zählt FLUX ihn doppelt.",
  ],
  [
    /^(.+) liefert keine Zahl, sondern „(.*)“$/,
    "„$1“ meldet „$2“ statt einer Zahl.",
    "Wähle einen anderen Wert, oder stelle das Feld unter „Art“ auf „Text“.",
  ],
  [
    /keine Verbindung zu (Home Assistant|ioBroker|openHAB)/,
    "FLUX ist gerade nicht mit $1 verbunden.",
    "Öffne unter Quellen den Eintrag „$1“. Dort steht, woran es liegt.",
  ],
  [
    /Die Verbindung zu (Home Assistant|ioBroker|openHAB) ist nicht eingerichtet/,
    "FLUX ist noch nicht mit $1 verbunden.",
    "Öffne unter Quellen den Eintrag „$1“ und trage die Adresse ein.",
  ],
  [
    /noch (?:keine|kein) (Entität|Datenpunkt|Item) ausgewählt/,
    "Bei einem Messwert ist noch nichts ausgewählt.",
    "Öffne die Messwerte der Quelle und wähle aus der Liste oder lösche das leere Feld.",
  ],
  // Anmeldung
  [
    /lehnt das Token ab|Invalid access token/,
    "Das Zugriffstoken wird nicht angenommen.",
    "Erzeuge ein neues Token und trage es ein. Achte darauf, es vollständig zu kopieren.",
  ],
  [
    /permissionError/,
    "Der Benutzer darf das nicht.",
    "Gib ihm in ioBroker unter Benutzer die Rechte für Objekte und Zustände, oder verwende einen Administrator.",
  ],
  [
    /User is required|Invalid password or user/,
    "ioBroker verlangt eine Anmeldung.",
    "Trage Benutzer und Passwort aus ioBroker ein.",
  ],
  [
    /HTTP (401|403)|unauthorized|forbidden|not authori[sz]ed|bad user|identifier rejected/i,
    "Die Gegenstelle antwortet, lehnt die Anmeldung aber ab.",
    "Prüfe Benutzer, Passwort oder Token. Nach einer Änderung am Gerät musst du sie auch hier ändern.",
  ],
  // Erreichbarkeit
  [
    /ENOTFOUND|EAI_AGAIN/,
    "Den Namen $wirt kennt dein Netzwerk nicht.",
    "Prüfe die Schreibweise, oder trage die IP-Adresse ein. Sie steht im Router.",
  ],
  [
    /EHOSTUNREACH|EHOSTDOWN|ENETUNREACH|ENETDOWN/,
    "$Ort antwortet niemand, das Gerät ist im Netzwerk nicht zu finden.",
    "Hat es Strom und WLAN? Oft hat der Router ihm eine neue IP-Adresse gegeben. Vergib dort am besten eine feste.",
  ],
  [
    /ECONNREFUSED/,
    "$Ort läuft ein Gerät, aber nicht der erwartete Dienst.",
    "Prüfe den Port in der Adresse und ob der Dienst dort gestartet ist.",
  ],
  [
    /ECONNRESET|EPIPE|socket hang up|other side closed/,
    "Das Gerät hat die Verbindung mittendrin getrennt.",
    "Kommt das einmal vor, ist es harmlos. Passiert es oft, stelle das Abfrageintervall höher.",
  ],
  [
    /keine Nachricht auf dem Topic/,
    "Der Broker ist erreichbar, aber auf diesem Topic kam nichts an.",
    "Prüfe die Schreibweise des Topics, auch Groß- und Kleinschreibung. Manche Geräte senden nur alle paar Minuten, dann versuche es noch einmal.",
  ],
  [
    /timeout|timed out|ETIMEDOUT|aborted|Zeitüberschreitung|keine Antwort vom/i,
    "$Ort kommt keine Antwort.",
    "Prüfe Adresse, Strom und WLAN-Empfang. Antwortet das Gerät nur langsam, erhöhe „Höchstens warten“ unter „Darstellung, Abfrage und Links“.",
  ],
  [
    /seit (\d+) Minuten keine/,
    "Seit $1 Minuten hat das Gerät nichts mehr gesendet.",
    "Prüfe Strom und WLAN des Geräts und ob es noch mit dem Broker verbunden ist.",
  ],
  [
    /noch keine .*MQTT-Nachrichten empfangen/,
    "Die Verbindung zum Broker steht, das Gerät hat aber noch nichts gesendet.",
    "Warte ein paar Minuten. Kommt weiter nichts, prüfe Topic und Broker im Gerät.",
  ],
  [
    /keine MQTT-Verbindung|MQTT.*getrennt/,
    "FLUX ist mit dem MQTT-Broker nicht verbunden.",
    "Prüfe Adresse, Benutzer und Passwort des Brokers und ob er läuft.",
  ],
  [
    /Mosquitto broker von Home Assistant läuft nicht/,
    "Der „Mosquitto broker“ in Home Assistant läuft nicht.",
    "Starte ihn dort unter Einstellungen, Apps.",
  ],
  // Verschlüsselung
  [
    /self.?signed|SELF_SIGNED|unable to verify|UNABLE_TO|CERT_|certificate/i,
    "Das Gerät benutzt ein Zertifikat, dem FLUX nicht traut.",
    "Verwende im Heimnetz die Adresse mit http:// statt https://, wenn das Gerät sie anbietet.",
  ],
  [
    /wrong version number|EPROTO|SSL routines/i,
    "Die Adresse beginnt mit https://, das Gerät spricht aber unverschlüsselt.",
    "Ändere den Anfang der Adresse in http://.",
  ],
  [
    /bad port/,
    "Auf diesem Port bietet kein Gerät Messwerte an.",
    "Prüfe die Zahl nach dem Doppelpunkt in der Adresse.",
  ],
  // Antworten
  [
    /HTTP 404/,
    "Das Gerät antwortet, kennt diesen Pfad aber nicht.",
    "Prüfe, was in der Adresse nach der IP steht. Nach einem Update des Geräts kann sich das geändert haben.",
  ],
  [
    /HTTP 405/,
    "Das Gerät antwortet, lässt diesen Zugriff aber nicht zu.",
    "Prüfe die Adresse. Bei openHAB hilft das, wenn ein Item gleichen Namens in einer Textdatei steht.",
  ],
  [
    /HTTP 429/,
    "Der Dienst begrenzt die Zahl der Abfragen.",
    "FLUX versucht es später erneut. Kommt das öfter, stelle das Abfrageintervall höher.",
  ],
  [
    /HTTP 5\d\d/,
    "Das Gerät antwortet, meldet aber selbst einen Fehler.",
    "Warte kurz. Hilft das nicht, starte das Gerät neu.",
  ],
  [
    /unexpected redirect|redirect/i,
    "Das Gerät leitet auf eine andere Adresse um.",
    "Öffne die Adresse im Browser und trage ein, was danach oben steht.",
  ],
  [
    /Unexpected (token|end)|is not valid JSON|kein JSON|JSON\.parse|in JSON at/i,
    "Das Gerät antwortet, aber nicht mit Messwerten im Format JSON.",
    "Öffne die Adresse im Browser. Erscheint eine normale Webseite, fehlt der Pfad zu den Messwerten, bei Shelly zum Beispiel /rpc/Shelly.GetStatus.",
  ],
  [/non-101|network error/i, "Unter dieser Adresse antwortet etwas anderes als erwartet.", "Prüfe Adresse und Port."],
  // Eingaben
  [
    /Invalid URL|Keine gültige Abfrage-URL|source mit url erwartet/,
    "Die Adresse fehlt oder ist unvollständig.",
    "Sie beginnt mit http://, zum Beispiel http://192.168.1.150/status.",
  ],
  [
    /Broker-URL fehlt|mqttUrl und mqttTopic erwartet/,
    "Broker oder Topic fehlen noch.",
    "Trage beides unter „Verbindung“ ein.",
  ],
  [/Topic fehlt/, "Das Topic fehlt noch.", "Trage es unter „Verbindung“ ein."],
  [
    /Illegal (function|data address|data value)|Modbus exception/i,
    "Das Gerät ist über Modbus erreichbar, kennt die abgefragten Werte aber nicht.",
    "Prüfe, ob das richtige Gerät ausgewählt ist und die Geräte-ID stimmt.",
  ],
  [
    /EACCES|EPERM/,
    "FLUX darf auf diese Adresse nicht zugreifen.",
    "Prüfe die Netzwerkeinstellungen des Rechners, auf dem FLUX läuft.",
  ],
];

// Technische Meldung in einen verständlichen Satz mit einem Rat übersetzen.
export function erklaere(ursprung: unknown, herkunft: Herkunft = {}): Erklaerung {
  const ursache = (ursprung as any)?.cause;
  const grund = ursache?.errors?.[0]?.message || ursache?.message || ursache?.code;
  const kurz = ursprung instanceof Error ? ursprung.message : String(ursprung ?? "");
  const meldung = grund && !kurz.includes(grund) ? `${kurz} (${grund})` : kurz;
  if (!meldung.trim()) return { text: "Ein unbekannter Fehler ist aufgetreten." };
  const ort =
    wirt(herkunft.url) ||
    /\b(\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?)\b/.exec(meldung)?.[1] ||
    /(?:ENOTFOUND|EAI_AGAIN) ([\w.-]+)/.exec(meldung)?.[1] ||
    "";

  for (const [muster, text, tun] of REGELN) {
    const treffer = muster.exec(meldung);
    if (!treffer) continue;
    const setze = (s: string) =>
      s
        .replace(/\$(\d)/g, (_, n) => treffer[Number(n)] ?? "")
        .replace("$Ort", ort ? `Unter ${ort}` : "Vom Gerät")
        .replace("$wirt", ort ? `„${ort}“` : "in der Adresse")
        .replace("Vom Gerät läuft ein Gerät", "Das Gerät ist da")
        .replace("Vom Gerät antwortet niemand, das Gerät", "Das Gerät");

    return { text: setze(text), ...(tun ? { tun: setze(tun) } : {}), technisch: meldung };
  }

  return { text: /[.!?]$/.test(meldung) ? meldung : `${meldung}.` };
}

// Erklärung samt Originalmeldung in einer Zeile, für Protokoll und Störungen.
export const mitTechnik = (u: Erklaerung): string =>
  u.technisch ? `${u.text} Meldung im Original: ${u.technisch}` : u.text;
