# Vorlage der App für Home Assistant

Diesen Ordner liest Home Assistant nicht direkt. Beim Veröffentlichen einer Version legt GitHub ihn mit der passenden
Versionsnummer im Zweig `home-assistant` ab, und zwar erst, wenn das Abbild fertig ist. So bietet Home Assistant nie
eine Version an, die es noch nicht laden kann.

In Home Assistant eingetragen wird deshalb: `https://github.com/OFFIS-ESC/flux#home-assistant`

Was FLUX in der App anders macht, steht in `server/src/homeassistant/app.ts` und `server/src/betrieb/appOptionen.ts`.
