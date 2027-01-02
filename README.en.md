# FLUX – Home Energy Intelligence

[Deutsch](README.md) · **English**

*This is a short version. The [German README](README.md) and the [manual](docs/HANDBUCH.md) go into more detail.*

**FLUX brings building, heating, electricity and electric car together in one system.** It calculates how much heat your
house needs and compares that with what actually happens. It shows live what heat pump or boiler, solar panels, battery
and wallbox are doing and what it costs. If you want, it controls them by sunshine, electricity price and CO₂.
FLUX runs on your own computer in your home network and is used in the browser, on a desktop or a phone. Your
measurements stay with you.

![Overview with all energy flows](docs/bilder/gesamtansicht.png)

## Before you start

- **The user interface is in German**, and so are the manual and the [videos](https://offis-esc.github.io/flux-videos/).
  There is no English interface yet. If you would use one, [tell us](https://github.com/OFFIS-ESC/flux/issues).
- **Tariffs and grid rules follow German law**, for example feed-in payments (EEG), controllable loads (§ 14a EnWG) and
  energy sharing (§ 42c EnWG). Measuring, heating calculations and automations work anywhere.
- FLUX switches real electrical equipment. Large parts of the code were written with the help of an AI and have not been
  reviewed line by line. It comes without any warranty. Please read [NOTICE.md](NOTICE.md) first (in German).

## What it does

- **Analyse:** generation, consumption, battery, import and export, live and per day, month and year
- **Calculate:** fixed and dynamic electricity tariffs, feed-in payments, energy sharing
- **Control:** zero export with one or more batteries, heat pump, car charging via evcc, rules with conditions
- **Understand the house:** heat balance, heat load per room, required flow temperature
- **Forecast:** solar yield, weather, spot prices and the CO₂ content of grid electricity
- **Keep watch:** unusual consumption, devices that stopped responding, notifications on your phone
- **Connect:** Home Assistant, ioBroker, openHAB, Shelly, Tasmota, Growatt, OpenDTU, Marstek, HeishaMon, Homematic IP,
  Philips Hue, MQTT and many more through freely configurable addresses

## Try the demo

**[Open the demo in your browser](https://offis-esc.github.io/flux/)**, nothing to install. It shows an invented house with
400 days of history, in German. The house exists only in your browser, and reloading the page starts over.

To run the same demo on your own computer:

```bash
docker run --rm -p 3100:3100 -e FLUX_DEMO=1 ghcr.io/offis-esc/flux
```

Then open **http://localhost:3100**. Your changes are gone when you stop it.

## Install

The computer must be in the same network as your devices. FLUX starts empty. Log in with the password **`flux`** and
choose your own right away. An assistant then takes you through house, meters, solar panels, heating and tariff.

**Docker** on a Raspberry Pi (64-bit), Linux server or NAS:

```bash
mkdir flux && cd flux
curl -O https://raw.githubusercontent.com/OFFIS-ESC/flux/main/docker-compose.yml
sudo docker compose up -d
```

Then open `http://ADDRESS-OF-THE-COMPUTER:3000`. On macOS and Windows, Docker uses a network of its own, so controlling
batteries through an emulated meter does not work there.

**Home Assistant OS** on 64-bit hardware: add this address as an app repository and install FLUX from there.

```text
https://github.com/OFFIS-ESC/flux#home-assistant
```

**Without Docker** on macOS or Linux: install [Node.js](https://nodejs.org) 22.13 or later, unpack the ZIP file of the
[latest release](https://github.com/OFFIS-ESC/flux/releases/latest), open a terminal in the folder `hems` and run
`bash einrichten.sh --leer`. FLUX then runs at **http://localhost:3000** and starts with the computer.

FLUX belongs in your home network, not on the open internet. Use a VPN when you are away. To report a vulnerability, see
[SECURITY.md](SECURITY.md).

## Contribute

Code, ideas and bug reports are welcome, in English too. Start with [CONTRIBUTING.en.md](CONTRIBUTING.en.md).

## Licence, funding and citation

FLUX is released under the [MIT licence](LICENSE), copyright © 2026 OFFIS e.V. Licences of the libraries it uses are
listed in [THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md).

FLUX was created at OFFIS – Institute for Information Technology in Oldenburg, Germany, in the research projects TEN.efzn
and ENaQ2. The [German README](README.md#förderhinweis--danksagung) has the full funding acknowledgement.

If you use FLUX in academic work, please cite it:

> Rosinger, S. (2026). *FLUX – Home Energy Intelligence* [Software].
> OFFIS e.V. – Institut für Informatik, Oldenburg. Zenodo.
> https://doi.org/10.5281/zenodo.25649813
