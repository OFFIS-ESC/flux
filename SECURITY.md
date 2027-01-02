# Sicherheit

## Sicherheitslücke melden

Bitte melde Sicherheitslücken nicht als öffentliches Issue. Schreibe stattdessen an
[sven.rosinger@offis.de](mailto:sven.rosinger@offis.de) mit einer kurzen Beschreibung,
der FLUX-Version und möglichst einem Weg, das Problem nachzustellen.

Korrekturen erscheinen in der jeweils neuesten Version. Ältere Versionen werden nicht gepflegt.

## Sicher betreiben

- FLUX ist für das eigene Heimnetz gedacht. Mache es nicht direkt aus dem Internet
  erreichbar. Für unterwegs eignet sich ein VPN.
- Ändere das Startpasswort `flux` gleich nach der Installation. Bis dahin ist zwar alles andere gesperrt, aber jeder im
  Heimnetz könnte das eigene Passwort festlegen. Ältere Installationen ohne Passwort bleiben offen, bis du unter
  *Einstellungen, Nutzer & Zugriff* eines festlegst.
- Gib jedem ein eigenes Passwort und nur die Stufe, die er braucht. Was eine Stufe darf, steht in
  `server/src/nutzer/rechte.ts` als Positivliste, alles andere dürfen nur Verwalter.
- Neue Versionen lassen sich nur mit gesetztem Passwort in der Oberfläche einspielen. Nimm Pakete nur
  von der Seite des Projekts. Sie werden bei der Veröffentlichung signiert, sobald der Schlüssel des
  Projekts hinterlegt ist (`server/src/signaturSchluessel.ts`). FLUX lehnt dann veränderte Pakete ab.
- Die Verbindung zum Browser ist nicht verschlüsselt (HTTP).
- Der eingebaute MQTT-Broker (Port 1883) nimmt ab Werk Verbindungen ohne Anmeldung an. Schütze ihn unter
  *Nutzer & Zugriff*, vor allem mit einem RFID-Leser. Auch diese Verbindung ist nicht verschlüsselt.
- Die Datenbank und gesicherte Einstellungen enthalten Zugangsdaten angebundener Geräte
  im Klartext. Gib sie nicht weiter.

*English: please report vulnerabilities by e-mail to the address above, not as a public issue.*
