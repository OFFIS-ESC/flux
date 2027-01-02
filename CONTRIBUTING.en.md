# Contributing

[Deutsch](CONTRIBUTING.md) · **English**

*This is a short version. The [German page](CONTRIBUTING.md) covers everything, including how releases are made.*

Bug reports, ideas and code are welcome. Write issues, pull requests and reviews in English or German, whichever you
prefer. Good places to start are the issues labelled
[good first issue](https://github.com/OFFIS-ESC/flux/labels/good%20first%20issue). Leave a short comment when you take one.
For larger changes, please open an issue before you write code. The [code of conduct](CODE_OF_CONDUCT.md) applies to
everyone.

## Run it

You need Node.js 22.13 or later, nothing else:

```bash
git clone https://github.com/OFFIS-ESC/flux.git && cd flux
npm run dev
```

The first run installs all packages. After that, server and interface start with an invented example house. Open the
address shown next to "Local", usually `http://localhost:5173`. Changes to the code appear by themselves, and no real
device is switched.

| Command in the main folder | What it does |
|---|---|
| `npm run dev` | Develop with the example house |
| `npm run test:kurz` | Formatting, types, common mistakes and the tests closest to your changes, usually under a minute |
| `npm test` | All tests, about three minutes |
| `npm run test:browser` | Clicks through the interface in Chrome, about two minutes |
| `npm run demo:browser -- --zeigen` | Builds the demo that runs in the browser without a server |
| `npm run fehlersuche` | Finds common mistakes in the whole code within seconds |
| `npm run format` | Formats the code |
| `npm run doku` | Regenerates the generated documents |

`npm run dev -- --daten FOLDER` uses your own database. Careful: rules and battery control then switch real devices.

## The code is in German

Names, comments and interface texts are German, and we want to keep them that way so the code reads as one piece. You do
not need perfect German to contribute. Choose names as well as you can, a translation tool is fine, and we will help with
the wording in the review. The [glossary](docs/GLOSSAR.md) gives the English term for many of them. These appear often:

| German | English | | German | English |
|---|---|---|---|---|
| Quelle | source, a device FLUX reads | | Wärmepumpe (`wp`) | heat pump |
| Senke | sink, a target FLUX feeds with values | | Warmwasser (`ww`) | hot water |
| Zweck | purpose, what a value means | | Heizlast | heat load |
| Regel | rule, automation | | Vorlauf, Rücklauf | flow, return |
| Bezug, Einspeisung | grid import, grid export | | Speicher, Ladestand | battery, state of charge |
| Viertelstunde (`vs`) | quarter of an hour | | Zählerstand | meter reading |
| Baustein | building block | | Störung | fault |
| Anlage | the house with all its equipment | | Oberfläche | user interface |

## Find your way around

The server is in `server/src` (Node.js, TypeScript, SQLite), the interface in `web/src` (React). Both are sorted by topic,
and a topic has the same folder name on both sides:

| Folder | Topic |
|---|---|
| `strom` | electricity: prices, costs, solar, battery control, meters |
| `waerme`, `waermepumpe` | heating: heat pump, hot water, heat balance |
| `mobilitaet` | electric car and charging |
| `anlage` | building and equipment: floor plan, heat load, 3D model |
| `geraete`, `quellen` | reading and controlling devices |
| `regeln` | automations and holiday mode |
| `nutzer`, `betrieb` | accounts and permissions, updates and backups |
| `gemeinsam` | calculations used by both server and interface |

Every file starts with a sentence about its purpose. [MODULE.md](docs/MODULE.md) lists them all,
[ARCHITEKTUR.md](docs/ARCHITEKTUR.md) explains how data flows through the system.

## Add a device

Often no code is needed: if a device offers JSON over HTTP or MQTT and only needs to be read, add it in the interface
under *Einstellungen, Quellen*.

Otherwise, a device is a folder with two files and two list entries. Copy the LED strip in
`server/src/geraete/bausteine/wled`. `beschreibung.ts` declares inputs, readings and commands, `anbindung.ts` talks to the
device. Form, tile, rules, recording and the link to Home Assistant follow from that.
[NEUES_GERAET.md](docs/NEUES_GERAET.md) walks through it step by step. Locks, alarm systems, garage doors and gates are not
accepted as devices of this kind.

## Before a pull request

```bash
npm run format
npm run test:kurz
```

GitHub runs everything else. The rules that matter most:

- Every source file starts with the two licence lines, then says what it is for. Every exported function gets a line of
  explanation with unit and sign.
- Use exact types instead of `any`, and split long functions into named steps. A test counts both and rejects more.
- What a reading means is stored in its field `zweck`. Never derive it from the name of a device, field or room.
- `npm run fehlersuche` reports unused names, forgotten promises and the like. If a report is wrong, add
  `// oxlint-disable-next-line RULE -- reason` above the line.
- Do not swallow errors. Report them with `stoerung()` and clear them with `behoben()`.
- If you fix a bug, add a test that fails without the fix. Tests use simulated devices, never real ones.
- No passwords, serial numbers or locations in code, tests or pictures.

Contributions are released under the project's MIT licence. Please report vulnerabilities as described in
[SECURITY.md](SECURITY.md), not as an issue.
