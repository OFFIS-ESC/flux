# Sicherheit

## Sicherheitslücke melden

Bitte melde Sicherheitslücken nicht als öffentliches Issue. Schreibe stattdessen an
[sven.rosinger@offis.de](mailto:sven.rosinger@offis.de) mit einer kurzen Beschreibung,
der FLUX-Version und möglichst einem Weg, das Problem nachzustellen.

Korrekturen erscheinen in der jeweils neuesten Version. Ältere Versionen werden nicht gepflegt.

## Sicher betreiben

- FLUX ist für das eigene Heimnetz gedacht. Mache es nicht direkt aus dem Internet
  erreichbar. Für unterwegs eignet sich ein VPN.
- Lege unter *Einstellungen, Zugriffsschutz* ein Passwort fest. Ohne Passwort kann jedes
  Gerät im Heimnetz FLUX bedienen.
- Gib jedem ein eigenes Passwort und nur die Stufe, die er braucht. Was eine Stufe darf, steht in
  `server/src/rechte.ts` als Positivliste, alles andere dürfen nur Verwalter.
- Neue Versionen lassen sich nur mit gesetztem Passwort in der Oberfläche einspielen. Nimm Pakete nur
  von der Seite des Projekts. Sie werden bei der Veröffentlichung signiert, sobald der Schlüssel des
  Projekts hinterlegt ist (`server/src/signaturSchluessel.ts`). FLUX lehnt dann veränderte Pakete ab.
- Die Verbindung zum Browser ist nicht verschlüsselt (HTTP).
- Der eingebaute MQTT-Broker (Port 1883) nimmt ab Werk Verbindungen ohne Anmeldung an. Schütze ihn unter
  *Zugriffsschutz*, vor allem mit einem RFID-Leser. Auch diese Verbindung ist nicht verschlüsselt.
- Die Datenbank und gesicherte Einstellungen enthalten Zugangsdaten angebundener Geräte
  im Klartext. Gib sie nicht weiter.

*English: please report vulnerabilities by e-mail to the address above, not as a public issue.*
