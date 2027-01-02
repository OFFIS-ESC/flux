// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// So sieht jede Art von Kachel aus: eine Funktion je Gerät, Regel, Szene oder Link.
// Den Stand der Geräte und die Befehle bekommen sie als `umfeld` aus RunningRuleTiles.tsx.
import type {
  DruckerStand,
  HomematicWert,
  HueGeraet,
  Klimaanlage,
  Lueftung,
  Luftsensor,
  Tankstelle,
  Wallbox,
  WpLive,
} from "../../../server/src/gemeinsam/geraete/zustand";
import { beschreibungZu } from "../../../server/src/geraete/bausteine/beschreibungen";
import { hauptschalter, punktText, type GeraeteStand } from "../haus/geraeteStand";
import { ladestand, type FahrzeugKurz } from "../mobilitaet/ladestand";
import { darf } from "../rahmen/rechte";
import { befehl } from "../rahmen/server";
import { darfUrlaub, urlaubText, type Urlaub } from "../regeln/UrlaubPage";
import { ARTFARBE, ARTNAME, aktiv, type Stand as SaugerStand } from "../sauger/daten";
import type { BrennstoffLive } from "../types";
import { Regler, Schalter, Schrittwahl, Symbol, type SymbolName } from "../ui/Bausteine";
import { zahlText } from "../ui/chartUtils";
import { WAERME_FARBEN, WP_FARBEN } from "../ui/farben";
import { Kachel, KachelBalken, KachelKnopf, KachelWahl, KachelWert, KachelWerte } from "./KachelTeile";
import type { RunningRule, SwitchableSrc, SceneAction, OverviewTile } from "./kachelTypen";

export type Teile = Omit<Parameters<typeof Kachel>[0], "children"> & { inhalt?: React.ReactNode };

type Bau = (teile: Teile) => React.JSX.Element; // zeichnet eine Kachel, beim Sortieren mit Werkzeug

type Fehler = (text: string) => React.JSX.Element; // Kachel, deren Gerät es nicht mehr gibt

// RGB(hex) -> CIE xy für Hue-Farbwahl (vereinfacht).
function hexToXy(hex: string): { x: number; y: number } {
  const rotAnteil = parseInt(hex.slice(1, 3), 16) / 255;
  const gruenAnteil = parseInt(hex.slice(3, 5), 16) / 255;
  const blauAnteil = parseInt(hex.slice(5, 7), 16) / 255;
  const inv = (c: number) => (c > 0.04045 ? Math.pow((c + 0.055) / 1.055, 2.4) : c / 12.92);
  const rot = inv(rotAnteil);
  const gruen = inv(gruenAnteil);
  const blau = inv(blauAnteil);
  const X = rot * 0.664511 + gruen * 0.154324 + blau * 0.162028;
  const Y = rot * 0.283881 + gruen * 0.668433 + blau * 0.047685;
  const Z = rot * 0.000088 + gruen * 0.07231 + blau * 0.986039;
  const summe = X + Y + Z;
  if (summe <= 0) return { x: 0.3127, y: 0.329 };
  return { x: +(X / summe).toFixed(4), y: +(Y / summe).toFixed(4) };
}

// CIE xy -> RGB(hex) für die Anzeige der aktuellen Lampenfarbe im Farbwähler.
function xyToHex(x: number, y: number): string {
  if (y <= 0) return "#ffffff";
  const z = 1 - x - y;
  const Y = 1;
  const X = (Y / y) * x;
  const Z = (Y / y) * z;
  let rot = X * 1.656492 - Y * 0.354851 - Z * 0.255038;
  let gruen = -X * 0.707196 + Y * 1.655397 + Z * 0.036152;
  let blau = X * 0.051713 - Y * 0.121364 + Z * 1.01153;
  const gamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
  rot = gamma(rot);
  gruen = gamma(gruen);
  blau = gamma(blau);
  const groesster = Math.max(rot, gruen, blau, 1);
  rot /= groesster;
  gruen /= groesster;
  blau /= groesster;
  const hexadezimal = (c: number) =>
    Math.max(0, Math.min(255, Math.round(c * 255)))
      .toString(16)
      .padStart(2, "0");
  return `#${hexadezimal(rot)}${hexadezimal(gruen)}${hexadezimal(blau)}`;
}

// Uhrzeit aus Millisekunden.
const fmtTime = (ms: number | null) => {
  if (ms == null) return null;
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

// Dauer aus Minuten, ab einer Stunde als h:mm.
const dauer = (min: number) =>
  min >= 60 ? `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")} h` : `${min} min`;

// Was die Kacheln brauchen: Stand aller Geräte und die Befehle dazu.
export interface KachelUmfeld {
  urlaub: Urlaub | null;
  rules: Map<string, RunningRule>;
  switchStates: Map<string, boolean | null>;
  hueDevs: HueGeraet[];
  ccuDevs: HomematicWert[];
  klimaDevs: Klimaanlage[];
  valloxDevs: Lueftung[];
  evccDevs: Wallbox[];
  prusaDevs: DruckerStand[];
  geraete: GeraeteStand[];
  sauger: SaugerStand | null;
  triggerRule: (id: string, start: boolean) => void;
  switchables: SwitchableSrc[];
  schalteShelly: (sourceId: string, on: boolean, channel?: number) => void;
  schalteHue: (sourceId: string, serviceId: string, on: boolean) => void;
  dimmeHue: (sourceId: string, serviceId: string, brightness: number) => void;
  faerbeHue: (sourceId: string, serviceId: string, colorX: number, colorY: number) => void;
  schalteHm: (sourceId: string, iseId: string, wert: boolean | number | string) => void;
  alarmQuellen: { id: string; modus: string }[];
  setzeAlarm: (sourceId: string, modus: string) => void;
  setUrlaubDialog: React.Dispatch<React.SetStateAction<boolean>>;
  schicke: (pfad: string, body: unknown, was: string, ms?: number) => undefined;
  fuehreSzeneAus: (actions: SceneAction[]) => void;
  setMehrOffen: React.Dispatch<React.SetStateAction<string | null>>;
  setzeKlima: (sourceId: string, feld: string, wert: unknown) => void;
  setzeVallox: (sourceId: string, feld: string, wert: unknown) => void;
  fahrzeuge: FahrzeugKurz[];
  fuelDevs: Tankstelle[];
  brennstoff: BrennstoffLive[];
  airDevs: Luftsensor[];
  wpLive: WpLive | null;
}

// Ist das Gerät einer Kachel gerade eingeschaltet bzw. läuft es? (für die Ordner)
export function kachelAn(kachel: OverviewTile, umfeld: KachelUmfeld): boolean {
  const { urlaub, rules, switchStates, hueDevs, ccuDevs, klimaDevs, valloxDevs, evccDevs, prusaDevs } = umfeld;

  if (kachel.typ === "urlaub") return urlaub?.zustand === "laeuft";
  if (kachel.typ === "rule") return rules.get(kachel.ruleId ?? "")?.startedAt != null;
  if (kachel.typ === "shelly") return switchStates.get(kachel.sourceId ?? "") === true;
  if (kachel.typ === "hue") return hueDevs.find((x) => x.serviceId === kachel.serviceId)?.on === true;
  if (kachel.typ === "hmGroup") return ccuDevs.find((x) => x.id === kachel.iseId)?.wert === true;
  if (kachel.typ === "klima") return klimaDevs.find((x) => x.sourceId === kachel.sourceId)?.power === true;
  if (kachel.typ === "geraet") return geraetZu(kachel, umfeld)?.haupt?.an === true;
  if (kachel.typ === "vallox") return valloxDevs.find((x) => x.sourceId === kachel.sourceId)?.on === true;
  if (kachel.typ === "evcc") return evccDevs.find((x) => x.sourceId === kachel.sourceId)?.charging === true;
  if (kachel.typ === "sauger") return saugerLage(kachel, umfeld).laeuft.length > 0;
  if (kachel.typ === "prusa") return prusaDevs.find((x) => x.sourceId === kachel.sourceId)?.jobAktiv === true;
  return false;
}

// Gerät einer allgemeinen Kachel samt Beschreibung und Hauptschalter.
function geraetZu(kachel: OverviewTile, umfeld: KachelUmfeld) {
  const { geraete } = umfeld;

  const geraet = geraete.find((g) => g.sourceId === kachel.sourceId);
  const beschreibung = beschreibungZu(geraet?.rolle);
  return geraet && beschreibung ? { geraet, beschreibung, haupt: hauptschalter(geraet) } : null;
}

// Auftrag einer Saugroboter-Kachel und die Roboter, die ihn gerade ausführen.
function saugerLage(kachel: OverviewTile, umfeld: KachelUmfeld) {
  const { sauger } = umfeld;
  const auftrag = sauger?.auftraege.find((x) => x.id === kachel.auftrag);
  const robos = auftrag ? sauger!.sauger.filter((r) => r.erreicht.some((x) => auftrag.raeume.includes(x))) : [];
  return {
    a: auftrag,
    robos,
    laeuft: robos.filter((r) => aktiv(r) && r.auftrag === auftrag!.name),
    wartet: robos.some((r) => r.wartet.includes(auftrag!.name)),
  };
}

// Symbol für die Art einer Kachel, als kleine Vorschau auf den Ordnern.
export function artSymbol(kachel: OverviewTile, umfeld: KachelUmfeld): SymbolName {
  const { ccuDevs } = umfeld;

  if (kachel.typ === "hmGroup") {
    const d = ccuDevs.find((x) => x.id === kachel.iseId);
    if (d?.kind === "shutter") return "rollladen";
    if (d?.kind === "lock") return "schloss";
    if (["temperature", "humidity", "climate", "valve"].includes(d?.kind ?? "")) return "waerme";
    return "stecker";
  }

  if (kachel.typ === "link") return kachel.linkUrl ? "verweis" : "seite";
  if (kachel.typ === "geraet") return geraetZu(kachel, umfeld)?.beschreibung.symbol ?? "stecker";
  return (
    {
      rule: "regel",
      shelly: "stecker",
      hue: "lampe",
      alarm: "schild",
      scene: "szene",
      klima: "flocke",
      vallox: "luefter",
      prusa: "drucker",
      sauger: "sauger",
      airSensor: "luft",
      evcc: "auto",
      fuel: "zapfsaeule",
      wp: "waerme",
      brennstoff: "waerme",
      urlaub: "koffer",
    } as const
  )[kachel.typ];
}

// Kachel mit Link auf eine Seite von FLUX oder eine fremde Adresse.
function kachelLink(kachel: OverviewTile, bau: Bau, umfeld: KachelUmfeld) {
  const extern = !!kachel.linkUrl;
  const name = kachel.linkLabel || kachel.name || (extern ? "Link" : "Seite");
  const host = (() => {
    try {
      return new URL(kachel.linkUrl ?? "").hostname.replace(/^www\./, "");
    } catch {
      return "Externer Link";
    }
  })();

  return bau({
    symbol: extern ? "verweis" : "seite",
    zeichen: kachel.linkIcon,
    farbe: "#5a7fa5",
    name,
    neben: extern ? host : "Seite öffnen",
    rechts: (
      <span className="kt-pfeil">
        <Symbol name="rechts" groesse={18} />
      </span>
    ),
    ziel: { href: extern ? kachel.linkUrl : `#/${kachel.linkRoute ?? ""}`, extern, label: `${name} öffnen` },
  });
}

// Kachel zum Starten und Beenden einer Regel.
function kachelRegel(kachel: OverviewTile, fehler: Fehler, bau: Bau, umfeld: KachelUmfeld) {
  const { rules, triggerRule } = umfeld;

  const laufendeRegel = rules.get(kachel.ruleId!);
  if (!laufendeRegel) return fehler("Regel entfernt");
  const laeuft = laufendeRegel.startedAt != null;
  return bau({
    symbol: "regel",
    farbe: "#4b7d12",
    an: laeuft,
    name: kachel.name || laufendeRegel.name,
    neben: laeuft
      ? `läuft seit ${fmtTime(laufendeRegel.startedAt)} Uhr`
      : laufendeRegel.enabled
        ? "bereit"
        : "startet nur von Hand",
    rechts: (
      <KachelKnopf
        symbol={laeuft ? "stopp" : "spielen"}
        label={`${kachel.name || laufendeRegel.name} ${laeuft ? "stoppen" : "starten"}`}
        aktiv={laeuft}
        onClick={() => triggerRule(laufendeRegel.id, !laeuft)}
      />
    ),
  });
}

// Kachel für ein schaltbares Gerät.
function kachelSchalter(kachel: OverviewTile, bau: Bau, umfeld: KachelUmfeld) {
  const { switchStates, switchables, schalteShelly } = umfeld;

  const zustand = switchStates.get(kachel.sourceId!) ?? null;
  const name = kachel.name || switchables.find((s) => s.id === kachel.sourceId)?.label || "Schalter";
  return bau({
    symbol: "stecker",
    farbe: "#b27400",
    an: zustand === true,
    name,
    neben: zustand == null ? "Zustand unbekannt" : zustand ? "Ein" : "Aus",
    rechts: (
      <Schalter aktiv={zustand} label={name} onChange={(v) => schalteShelly(kachel.sourceId!, v, kachel.channel)} />
    ),
  });
}

// Kachel für eine Leuchte, mit Helligkeit und Farbe.
function kachelLeuchte(kachel: OverviewTile, bau: Bau, umfeld: KachelUmfeld) {
  const { hueDevs, schalteHue, dimmeHue, faerbeHue } = umfeld;

  const leuchte = hueDevs.find((x) => x.serviceId === kachel.serviceId);
  const aktiv = leuchte?.on === true;
  const name = kachel.name || leuchte?.name || "Leuchte";
  const hell = Math.round(leuchte?.brightness ?? 100);
  return bau({
    symbol: "lampe",
    farbe: "#c98a00",
    an: aktiv,
    name,
    neben: leuchte ? (aktiv ? "Ein" : "Aus") : "Zustand unbekannt",
    rechts: (
      <Schalter
        aktiv={leuchte ? aktiv : null}
        label={name}
        onChange={(v) => schalteHue(kachel.sourceId!, kachel.serviceId!, v)}
      />
    ),
    inhalt: aktiv && (leuchte?.hatDimmen || leuchte?.hatFarbe) && (
      <div className="kt-licht">
        {leuchte?.hatDimmen && (
          <Regler
            label="Helligkeit"
            wert={hell}
            min={1}
            onSenden={(v) => dimmeHue(kachel.sourceId!, kachel.serviceId!, v)}
          />
        )}
        {leuchte?.hatFarbe && (
          <input
            type="color"
            className="kt-farbe"
            title="Lichtfarbe"
            aria-label={`Lichtfarbe ${name}`}
            value={
              leuchte?.colorX != null && leuchte?.colorY != null ? xyToHex(leuchte.colorX, leuchte.colorY) : "#ffffff"
            }
            onChange={(e) => {
              const { x, y } = hexToXy(e.target.value);
              faerbeHue(kachel.sourceId!, kachel.serviceId!, x, y);
            }}
          />
        )}
      </div>
    ),
  });
}

// Kachel für ein Gerät der Zentrale: Schloss, Messwert, Rollladen oder Schalter.
function kachelZentrale(kachel: OverviewTile, bau: Bau, umfeld: KachelUmfeld) {
  const { ccuDevs, schalteHm } = umfeld;

  const zentralgeraet = ccuDevs.find((x) => x.id === kachel.iseId);
  const senden = (w: boolean | number | string) => schalteHm(kachel.sourceId!, kachel.iseId!, w);
  // Türschloss: Zustand und Verriegeln/Entriegeln/Öffnen statt Ein/Aus.
  if (zentralgeraet?.kind === "lock" || zentralgeraet?.datapoint === "lockState") {
    const zustandstext = typeof zentralgeraet?.wert === "string" ? zentralgeraet.wert.toUpperCase() : "NONE";
    const texte: Record<string, string> = {
      LOCKED: "verriegelt",
      UNLOCKED: "entriegelt",
      OPEN: "offen",
      JAMMED: "klemmt",
    };

    const wenn = (ziel: string) => () => {
      if (zustandstext !== ziel) senden(ziel);
    };

    return bau({
      symbol: zustandstext === "LOCKED" ? "schloss" : zustandstext === "OPEN" ? "tuer" : "schlossauf",
      farbe: zustandstext === "JAMMED" ? "#b3261e" : "#1a7fb5",
      an: zustandstext !== "LOCKED" && zustandstext !== "NONE",
      name: kachel.name || zentralgeraet?.name || "Türschloss",
      neben:
        zustandstext === "JAMMED" ? (
          <span className="ui-schlecht">klemmt, bitte prüfen</span>
        ) : (
          (texte[zustandstext] ?? "Zustand unbekannt")
        ),
      inhalt: (
        <KachelWahl
          label="Türschloss"
          knoepfe={[
            { symbol: "schloss", label: "Verriegeln", aktiv: zustandstext === "LOCKED", onClick: wenn("LOCKED") },
            {
              symbol: "schlossauf",
              label: "Entriegeln",
              aktiv: zustandstext === "UNLOCKED",
              onClick: wenn("UNLOCKED"),
            },
            {
              symbol: "tuer",
              label: "Öffnen",
              aktiv: zustandstext === "OPEN",
              onClick: () => {
                if (
                  window.confirm(
                    "Türschloss wirklich ÖFFNEN? Der Riegel wird vollständig zurückgezogen und die Tür entriegelt sich – nicht nur entriegeln.",
                  )
                ) {
                  senden("OPEN");
                }
              },
            },
          ]}
        />
      ),
    });
  }

  const istRollladen = zentralgeraet?.kind === "shutter";
  // Sensor-Gerät (Temperatur/Feuchte)? Dann Messwerte statt Schalter zeigen.
  if (
    zentralgeraet &&
    !istRollladen &&
    (["temperature", "humidity"].includes(zentralgeraet.kind) ||
      ["actualTemperature", "humidity", "setPointTemperature", "valvePosition"].includes(zentralgeraet.datapoint))
  ) {
    // Alle Datenpunkte desselben Geräts sammeln (gleiche deviceId = id vor ":").
    const devId = String(kachel.iseId).split(":")[0];
    const val = (dp: string) => ccuDevs.find((p) => String(p.id).split(":")[0] === devId && p.datapoint === dp)?.wert;
    const temp = val("actualTemperature");
    const feuchte = val("humidity");
    return bau({
      symbol: "waerme",
      farbe: "#d9622b",
      name: zentralgeraet.room || kachel.name || "Sensor",
      neben: feuchte != null ? `${feuchte} % Luftfeuchte` : "Temperatur",
      rechts:
        temp != null ? (
          <KachelWert wert={typeof temp === "number" ? zahlText(temp, 1) : temp} einheit="°C" />
        ) : undefined,
    });
  }

  const name = kachel.name || zentralgeraet?.name || "Homematic";
  if (istRollladen) {
    const pos = typeof zentralgeraet?.wert === "number" ? zentralgeraet.wert : null; // 0 = offen, 100 = geschlossen
    return bau({
      symbol: "rollladen",
      farbe: "#5a7fa5",
      name,
      neben:
        pos == null ? "Stellung unbekannt" : pos <= 0 ? "offen" : pos >= 100 ? "geschlossen" : "teilweise geschlossen",
      rechts: pos != null && pos > 0 && pos < 100 ? <KachelWert wert={pos} einheit="%" /> : undefined,
      inhalt: (
        <KachelWahl
          label={name}
          knoepfe={[
            { symbol: "hoch", label: "Hochfahren", onClick: () => senden(0) },
            { symbol: "stopp", label: "Anhalten", onClick: () => senden("stop") },
            { symbol: "runter", label: "Herunterfahren", onClick: () => senden(100) },
          ]}
        />
      ),
    });
  }

  const aktiv = zentralgeraet?.wert === true;
  return bau({
    symbol: "stecker",
    farbe: "#b27400",
    an: aktiv,
    name,
    neben: zentralgeraet ? (aktiv ? "Ein" : "Aus") : "Zustand unbekannt",
    rechts: <Schalter aktiv={zentralgeraet ? aktiv : null} label={name} onChange={(v) => senden(v)} />,
  });
}

// Kachel der Alarmanlage.
function kachelAlarmanlage(kachel: OverviewTile, bau: Bau, umfeld: KachelUmfeld) {
  const { alarmQuellen, setzeAlarm } = umfeld;

  const modus = alarmQuellen.find((x) => x.id === kachel.sourceId)?.modus ?? "?";
  const texte: Record<string, string> = {
    vollschutz: "Vollschutz",
    anwesenheit: "Anwesenheit",
    unscharf: "unscharf",
  };

  return bau({
    symbol: "schild",
    farbe: "#b3261e",
    an: modus === "vollschutz" || modus === "anwesenheit",
    name: kachel.name || "Alarmanlage",
    neben: texte[modus] ?? "Zustand unbekannt",
    inhalt: (
      <KachelWahl
        label="Alarmanlage"
        knoepfe={[
          {
            symbol: "schlossauf",
            label: "Unscharf",
            aktiv: modus === "unscharf",
            onClick: () => setzeAlarm(kachel.sourceId!, "unscharf"),
          },
          {
            symbol: "haus",
            label: "Anwesenheit",
            aktiv: modus === "anwesenheit",
            onClick: () => setzeAlarm(kachel.sourceId!, "anwesenheit"),
          },
          {
            symbol: "schild",
            label: "Vollschutz",
            aktiv: modus === "vollschutz",
            onClick: () => setzeAlarm(kachel.sourceId!, "vollschutz"),
          },
        ]}
      />
    ),
  });
}

// Kachel für den Urlaubsmodus.
function kachelUrlaub(bau: Bau, kachel: OverviewTile, umfeld: KachelUmfeld) {
  const { urlaub, setUrlaubDialog, schicke } = umfeld;

  const aktiv = urlaub != null && urlaub.zustand !== "aus";
  const meldungszahl = urlaub?.meldungen.length ?? 0;
  return bau({
    symbol: "koffer",
    farbe: "#17806c",
    an: urlaub?.zustand === "laeuft",
    name: kachel.name || "Urlaubsmodus",
    neben: urlaub ? urlaubText(urlaub) : "Zustand unbekannt",
    rechts: (
      <>
        {aktiv && darfUrlaub() && (
          <KachelKnopf symbol="einstellen" label="Zeitraum ändern" onClick={() => setUrlaubDialog(true)} />
        )}
        <Schalter
          aktiv={urlaub ? aktiv : null}
          disabled={!urlaub || !darfUrlaub()}
          label="Urlaubsmodus"
          onChange={(v) =>
            v ? setUrlaubDialog(true) : schicke("api/urlaub/schalten", { an: false }, "Urlaubsmodus", 0)
          }
        />
      </>
    ),
    inhalt: meldungszahl > 0 && (
      <a className="ui-schlecht" href="#/urlaub">
        {meldungszahl === 1 ? urlaub!.meldungen[0].name : `${meldungszahl} Meldungen`}
      </a>
    ),
  });
}

// Kachel für eine Szene, die mehrere Geräte schaltet.
function kachelSzene(kachel: OverviewTile, bau: Bau, umfeld: KachelUmfeld) {
  const { fuehreSzeneAus } = umfeld;

  const aktionszahl = kachel.actions?.length ?? 0;
  return bau({
    symbol: "szene",
    farbe: "#7a5cc4",
    name: kachel.name || "Szene",
    neben: aktionszahl === 0 ? "noch ohne Aktionen" : `${aktionszahl} ${aktionszahl === 1 ? "Aktion" : "Aktionen"}`,
    rechts: (
      <KachelKnopf
        symbol="spielen"
        label={`${kachel.name || "Szene"} ausführen`}
        onClick={() => fuehreSzeneAus(kachel.actions ?? [])}
      />
    ),
  });
}

// Kachel einer Klimaanlage.
function kachelKlima(kachel: OverviewTile, bau: Bau, umfeld: KachelUmfeld) {
  const { klimaDevs, setMehrOffen, setzeKlima } = umfeld;

  const klimaanlage = klimaDevs.find((x) => x.sourceId === kachel.sourceId);
  const aktiv = klimaanlage?.power === true;
  const name = kachel.name || klimaanlage?.label || "Klimaanlage";
  const modus = String(klimaanlage?.mode ?? "").toUpperCase();
  const raum = klimaanlage?.roomTemp != null ? `Raum ${zahlText(klimaanlage.roomTemp, 1)} °C` : null;
  return bau({
    symbol: modus === "HEAT" ? "flamme" : "flocke",
    farbe: modus === "HEAT" ? "#d9622b" : "#1a8fc4",
    an: aktiv,
    name,
    neben: [
      aktiv ? (KLIMA_MODUS.find(([v]) => v === modus)?.[1] ?? "Ein") : klimaanlage ? "Aus" : "Zustand unbekannt",
      raum,
    ]
      .filter(Boolean)
      .join(", "),
    rechts: (
      <>
        {aktiv && (
          <KachelKnopf symbol="einstellen" label="Weitere Einstellungen" onClick={() => setMehrOffen(kachel.id)} />
        )}
        <Schalter
          aktiv={klimaanlage ? aktiv : null}
          label={name}
          onChange={(v) => setzeKlima(kachel.sourceId!, "power", v)}
        />
      </>
    ),
    inhalt: aktiv && klimaanlage?.temp != null && (
      <Schrittwahl
        label="Ziel"
        wert={Math.round(klimaanlage.temp)}
        einheit="°C"
        min={16}
        max={31}
        onSenden={(v) => setzeKlima(kachel.sourceId!, "temp", v)}
      />
    ),
  });
}

// Kachel eines Geräts, allein aus seiner Beschreibung: Schalter, Zahlen zum Einstellen, sonst die ersten Messwerte.
function kachelGeraet(kachel: OverviewTile, fehler: Fehler, bau: Bau, umfeld: KachelUmfeld) {
  const { schicke } = umfeld;

  const gefunden = geraetZu(kachel, umfeld);
  if (!gefunden) return fehler("Gerät nicht gefunden");
  const { geraet, beschreibung, haupt } = gefunden;
  const name = kachel.name || geraet.label;
  const setze = (befehl: string, wert: boolean | number | string) =>
    schicke("api/bausteine/schalten", { sourceId: geraet.sourceId, befehl, wert }, `„${name}“`, 1500);
  const werte = Object.entries(beschreibung.messpunkte)
    .map(([k, punkt]) => punktText(punkt, geraet.werte[k]))
    .filter((x) => x != null);
  const einstellbar = Object.entries(beschreibung.befehle ?? {}).filter(([, x]) => x.art !== "schalter");
  return bau({
    symbol: beschreibung.symbol,
    farbe: "#17806c",
    an: haupt?.an === true,
    name,
    neben: !geraet.ok ? "nicht erreichbar" : haupt ? (haupt.an ? "Ein" : "Aus") : werte.slice(0, 2).join(", "),
    rechts: haupt && <Schalter aktiv={haupt.an} label={name} onChange={(v) => setze(haupt.befehl, v)} />,
    inhalt:
      haupt?.an === true &&
      einstellbar.map(([schluessel, x]) => {
        const wert = geraet.werte[x.punkt];
        if (x.art === "auswahl") {
          return (
            <label key={schluessel} className="ui-schritt-text">
              {x.name}
              <select
                className="ui-auswahl"
                value={typeof wert === "string" ? wert : ""}
                onChange={(e) => setze(schluessel, e.target.value)}
              >
                {(x.optionen ?? []).map(([option, text]) => (
                  <option key={option} value={option}>
                    {text}
                  </option>
                ))}
              </select>
            </label>
          );
        }
        return (
          typeof wert === "number" && (
            <Schrittwahl
              key={schluessel}
              label={x.name}
              wert={wert}
              einheit={x.einheit ?? ""}
              min={x.min ?? 0}
              max={x.max ?? 100}
              schritt={x.schritt}
              onSenden={(v) => setze(schluessel, v)}
            />
          )
        );
      }),
  });
}

// Kachel der Lüftungsanlage.
function kachelLueftung(kachel: OverviewTile, bau: Bau, umfeld: KachelUmfeld) {
  const { valloxDevs, setzeVallox } = umfeld;

  const lueftung = valloxDevs.find((x) => x.sourceId === kachel.sourceId);
  const aktiv = lueftung?.on === true;
  const name = kachel.name || lueftung?.label || "Lüftung";
  return bau({
    symbol: "luefter",
    farbe: "#17806c",
    an: aktiv,
    name,
    neben: lueftung ? (aktiv ? "Ein" : "Aus") : "Zustand unbekannt",
    rechts: (
      <Schalter
        aktiv={lueftung ? aktiv : null}
        label={name}
        onChange={(v) => setzeVallox(kachel.sourceId!, "power", v)}
      />
    ),
    inhalt: aktiv && lueftung?.speed != null && (
      <Schrittwahl
        label="Stufe"
        wert={lueftung.speed}
        einheit=""
        min={1}
        max={8}
        onSenden={(v) => setzeVallox(kachel.sourceId!, "speed", v)}
      />
    ),
  });
}

// Kachel der Wallbox.
function kachelWallbox(kachel: OverviewTile, bau: Bau, umfeld: KachelUmfeld) {
  const { evccDevs, fahrzeuge } = umfeld;

  const wallbox = evccDevs.find((x) => x.sourceId === kachel.sourceId);
  const laedt = wallbox?.charging === true;
  const stand = ladestand(wallbox, evccDevs.length, fahrzeuge);
  const soc = stand.soc != null ? Math.round(stand.soc) : null;
  const limit = stand.ziel;
  const kw =
    wallbox?.chargePower != null && wallbox.chargePower > 0 ? `${zahlText(wallbox.chargePower / 1000, 1)} kW` : null;
  const restzeit = wallbox?.chargeRemainingDuration ?? 0;
  const sek = laedt && restzeit > 0 ? restzeit : null;
  const zeilen: Array<[string, string]> = [];
  if (limit != null) zeilen.push(["Ziel", `${zahlText(limit, 0)} %`]);
  if (sek != null) {
    const ende = new Date(Date.now() + sek * 1000);
    const morgen = ende.getDate() !== new Date().getDate();
    zeilen.push(
      ["Fertig in", dauer(Math.max(1, Math.round(sek / 60)))],
      [
        "Fertig um",
        `${morgen ? `${ende.toLocaleDateString("de-DE", { weekday: "short" })} ` : ""}${ende.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}`,
      ],
    );
  } else if (stand.reichweite != null && stand.reichweite > 0) {
    zeilen.push(["Reichweite", `${zahlText(stand.reichweite, 0)} km`]);
  }

  return bau({
    symbol: "auto",
    farbe: "#2b8a3e",
    an: laedt,
    name: kachel.name || wallbox?.label || "Elektroauto",
    neben: !wallbox?.connected
      ? "nicht angesteckt"
      : laedt
        ? ["lädt", kw && `mit ${kw}`].filter(Boolean).join(" ")
        : "angesteckt, lädt nicht",
    rechts: soc != null ? <KachelWert wert={soc} einheit="%" /> : undefined,
    inhalt: (soc != null || zeilen.length > 0) && (
      <>
        {soc != null && (
          <KachelBalken
            wert={soc}
            marke={limit != null && limit < 100 ? limit : null}
            label={`Ladestand ${soc} %${limit != null ? `, Ziel ${limit} %` : ""}`}
          />
        )}
        {zeilen.length > 0 && <KachelWerte zeilen={zeilen} />}
      </>
    ),
  });
}

// Kachel mit Spritpreisen.
function kachelSprit(kachel: OverviewTile, bau: Bau, umfeld: KachelUmfeld) {
  const { fuelDevs } = umfeld;

  const tankstelle = fuelDevs.find((x) => x.sourceId === kachel.sourceId);
  const sorte = kachel.fuelSorte ?? "e10";
  const preis = tankstelle?.[sorte];
  const cent = preis != null ? zahlText(preis, 3) : null;
  return bau({
    symbol: "zapfsaeule",
    farbe: "#8e6fb0",
    name: kachel.name || tankstelle?.label || "Tankstelle",
    neben: `${{ e5: "Super E5", e10: "Super E10", diesel: "Diesel" }[sorte]}${tankstelle?.status === "closed" ? ", geschlossen" : ""}`,
    rechts: (
      <KachelWert
        wert={
          cent ? (
            <>
              {cent.slice(0, -1)}
              <sup>{cent.slice(-1)}</sup>
            </>
          ) : (
            "–"
          )
        }
        einheit="€"
      />
    ),
  });
}

// Kachel eines Brennstoffzählers.
function kachelBrennstoff(kachel: OverviewTile, fehler: Fehler, bau: Bau, umfeld: KachelUmfeld) {
  const { brennstoff } = umfeld;

  const live = brennstoff.find((x) => x.id === kachel.sourceId);
  if (!live) return fehler("Kein Brennstoffzähler");
  const zeilen: Array<[string, string]> = [];
  if (live.heuteKosten != null) zeilen.push(["Kosten heute", `${zahlText(live.heuteKosten, 2)} €`]);
  if (live.vorrat != null) zeilen.push(["Vorrat", `${zahlText(live.vorrat, 0)} ${live.einheit}`]);
  if (live.reichweiteTage != null) {
    zeilen.push(["reicht noch", `${live.reichweiteTage} ${live.reichweiteTage === 1 ? "Tag" : "Tage"}`]);
  }

  return bau({
    symbol: "flamme",
    farbe: WAERME_FARBEN[live.art] ?? WAERME_FARBEN.sonstig,
    an: (live.kw ?? 0) > 0,
    name: kachel.name || live.label,
    neben:
      live.kw != null
        ? live.kw > 0
          ? `läuft mit ${zahlText(live.kw, 1)} kW`
          : "aus"
        : live.heuteMenge != null
          ? "heute"
          : undefined,
    rechts:
      live.heuteMenge != null ? <KachelWert wert={zahlText(live.heuteMenge, 1)} einheit={live.einheit} /> : undefined,
    inhalt: zeilen.length > 0 && <KachelWerte zeilen={zeilen} />,
  });
}

// Kachel für einen Reinigungsauftrag.
function kachelSauger(kachel: OverviewTile, fehler: Fehler, bau: Bau, umfeld: KachelUmfeld) {
  const { schicke } = umfeld;

  const { a: auftrag, laeuft, wartet, robos } = saugerLage(kachel, umfeld);
  if (!auftrag) return fehler("Kein Reinigungsauftrag");
  const alle = (befehlName: string) =>
    laeuft.forEach((x) => schicke("api/sauger/befehl", { id: x.id, befehl: befehlName }, x.label));
  const pausiert = laeuft.length > 0 && laeuft.every((x) => x.lage === "pausiert");
  const stoerung = robos.find((x) => x.fehler);
  const quadratmeter = laeuft.reduce((n, x) => n + (x.m2 ?? 0), 0);
  return bau({
    symbol: "sauger",
    farbe: ARTFARBE[auftrag.art],
    an: laeuft.length > 0,
    name: kachel.name || auftrag.name,
    neben: laeuft.length
      ? `${pausiert ? "Pausiert" : laeuft[0].text}${quadratmeter ? `, ${zahlText(quadratmeter, 0)} m²` : ""}`
      : wartet
        ? "startet danach"
        : stoerung
          ? stoerung.fehler!
          : ARTNAME[auftrag.art],
    rechts: !darf("bedienen") ? undefined : laeuft.length ? (
      <span className="kt-paar">
        <KachelKnopf
          symbol={pausiert ? "spielen" : "pause"}
          label={pausiert ? "Weiter" : "Pause"}
          onClick={() => alle(pausiert ? "start" : "pause")}
        />
        <KachelKnopf symbol="haus" label="Abbrechen und zur Station" onClick={() => alle("basis")} />
      </span>
    ) : (
      <KachelKnopf
        symbol="spielen"
        label={`${auftrag.name} starten`}
        onClick={() => schicke("api/sauger/reinigen", { auftrag: auftrag.id, warten: true }, `„${auftrag.name}“`, 3000)}
      />
    ),
  });
}

// Kachel des 3D-Druckers.
function kachelDrucker(kachel: OverviewTile, bau: Bau, umfeld: KachelUmfeld) {
  const { prusaDevs, schalteShelly } = umfeld;

  const drucker = prusaDevs.find((x) => x.sourceId === kachel.sourceId);
  const druckt = drucker?.jobAktiv === true;
  const steckdose = drucker?.switchSourceId;
  const prozent = drucker?.jobFortschritt != null ? Math.round(drucker.jobFortschritt) : null;
  const rest = drucker?.jobRestzeitSek != null ? `noch ${dauer(Math.round(drucker.jobRestzeitSek / 60))}` : null;
  const name = kachel.name || drucker?.label || "3D-Drucker";
  return bau({
    symbol: "drucker",
    farbe: "#c2600a",
    an: druckt,
    name,
    neben: druckt
      ? [prozent != null ? `${prozent} %` : null, rest].filter(Boolean).join(", ") || "druckt"
      : drucker?.state || (drucker?.switchState === true ? "Ein" : "Aus"),
    rechts: steckdose ? (
      <Schalter
        aktiv={drucker?.switchState ?? null}
        label={`Steckdose ${name}`}
        onChange={(v) => schalteShelly(steckdose, v)}
      />
    ) : undefined,
    inhalt: druckt && prozent != null && <KachelBalken wert={prozent} label={`Fortschritt ${prozent} %`} />,
  });
}

// Kachel des Luftsensors.
function kachelLuft(kachel: OverviewTile, bau: Bau, umfeld: KachelUmfeld) {
  const { airDevs } = umfeld;

  const luftsensor = airDevs.find((x) => x.sourceId === kachel.sourceId);
  const zeilen: Array<[string, string]> = [];
  if (luftsensor?.pm25 != null) zeilen.push(["PM2,5", `${zahlText(luftsensor.pm25, 1)} µg/m³`]);
  if (luftsensor?.pm10 != null) zeilen.push(["PM10", `${zahlText(luftsensor.pm10, 1)} µg/m³`]);
  return bau({
    symbol: "luft",
    farbe: "#4a7f9c",
    name: kachel.name || luftsensor?.label || "Luftsensor",
    neben: zeilen.length ? "Feinstaub" : luftsensor ? undefined : "keine Daten",
    rechts:
      luftsensor?.temperature != null ? (
        <KachelWert wert={zahlText(luftsensor.temperature, 1)} einheit="°C" />
      ) : undefined,
    inhalt: zeilen.length > 0 && <KachelWerte zeilen={zeilen} />,
  });
}

// Kachel der Wärmepumpe.
function kachelWaermepumpe(kachel: OverviewTile, fehler: Fehler, bau: Bau, umfeld: KachelUmfeld) {
  const { wpLive } = umfeld;

  if (!wpLive?.vorhanden) return fehler("Keine Wärmepumpe");
  const alle = [wpLive, ...(wpLive.weitere ?? [])];
  const waermepumpe = kachel.sourceId ? alle.find((wp) => wp.id === kachel.sourceId) : wpLive;
  if (!waermepumpe) return fehler("Keine Wärmepumpe");
  const arten: Record<string, { symbol: SymbolName; l: string; farbe: string }> = {
    heizen: { symbol: "flamme", l: "Heizbetrieb", farbe: WP_FARBEN.heizen },
    warmwasser: { symbol: "tropfen", l: "Warmwasser", farbe: WP_FARBEN.warmwasserText },
    enteisung: { symbol: "flocke", l: "Enteisung", farbe: "#4aa0c8" },
    kuehlen: { symbol: "flocke", l: "Kühlen", farbe: "#1a8fc4" },
    aus: { symbol: "pause", l: "Bereitschaft", farbe: "#5c6f78" },
  };

  const betriebsart = arten[waermepumpe.modus] ?? arten.aus;
  const grad = (v: number | null) => (v != null ? zahlText(v, 1) : "–");
  return bau({
    symbol: betriebsart.symbol,
    farbe: betriebsart.farbe,
    an: waermepumpe.laeuft === true,
    name: kachel.name || waermepumpe.label || "Wärmepumpe",
    neben: waermepumpe.aktuell === false ? "keine aktuellen Daten" : betriebsart.l,
    rechts:
      waermepumpe.aktuell !== false && waermepumpe.waermeW != null ? (
        <KachelWert wert={zahlText(waermepumpe.waermeW / 1000, 1)} einheit="kW" />
      ) : undefined,
    inhalt: waermepumpe.aktuell !== false && (
      <KachelWerte
        zeilen={[
          ["Strom", waermepumpe.elektrischW != null ? `${zahlText(Math.round(waermepumpe.elektrischW))} W` : "–"],
          ["Vorlauf", `${grad(waermepumpe.vorlaufC)} °C`],
          ["Rücklauf", `${grad(waermepumpe.ruecklaufC)} °C`],
        ]}
      />
    ),
  });
}

// Eine Kachel als Node bauen (je nach Typ).
// Die passende Zeichnung zur Art einer Kachel.
export function zeichneKachel(kachel: OverviewTile, fehler: Fehler, bau: Bau, umfeld: KachelUmfeld) {
  if (kachel.typ === "link") {
    return kachelLink(kachel, bau, umfeld);
  }

  if (kachel.typ === "rule" && kachel.ruleId) {
    return kachelRegel(kachel, fehler, bau, umfeld);
  }

  if (kachel.typ === "shelly" && kachel.sourceId) {
    return kachelSchalter(kachel, bau, umfeld);
  }

  if (kachel.typ === "hue" && kachel.sourceId && kachel.serviceId) {
    return kachelLeuchte(kachel, bau, umfeld);
  }

  if (kachel.typ === "hmGroup" && kachel.sourceId && kachel.iseId) {
    return kachelZentrale(kachel, bau, umfeld);
  }

  if (kachel.typ === "alarm" && kachel.sourceId) {
    return kachelAlarmanlage(kachel, bau, umfeld);
  }

  if (kachel.typ === "urlaub") {
    return kachelUrlaub(bau, kachel, umfeld);
  }

  if (kachel.typ === "scene") {
    return kachelSzene(kachel, bau, umfeld);
  }

  if (kachel.typ === "klima" && kachel.sourceId) {
    return kachelKlima(kachel, bau, umfeld);
  }

  if (kachel.typ === "geraet" && kachel.sourceId) {
    return kachelGeraet(kachel, fehler, bau, umfeld);
  }

  if (kachel.typ === "vallox" && kachel.sourceId) {
    return kachelLueftung(kachel, bau, umfeld);
  }

  if (kachel.typ === "evcc" && kachel.sourceId) {
    return kachelWallbox(kachel, bau, umfeld);
  }

  if (kachel.typ === "fuel" && kachel.sourceId) {
    return kachelSprit(kachel, bau, umfeld);
  }

  if (kachel.typ === "brennstoff" && kachel.sourceId) {
    return kachelBrennstoff(kachel, fehler, bau, umfeld);
  }

  if (kachel.typ === "sauger") {
    // Reinigungsauftrag: ein Tipp startet ihn, während der Fahrt lassen sich die beteiligten Roboter anhalten oder
    // zurückschicken.
    return kachelSauger(kachel, fehler, bau, umfeld);
  }

  if (kachel.typ === "prusa" && kachel.sourceId) {
    return kachelDrucker(kachel, bau, umfeld);
  }

  if (kachel.typ === "airSensor" && kachel.sourceId) {
    return kachelLuft(kachel, bau, umfeld);
  }

  if (kachel.typ === "wp") {
    return kachelWaermepumpe(kachel, fehler, bau, umfeld);
  }

  return fehler("Unbekannte Kachel");
}

export const KLIMA_MODUS: Array<[string, string]> = [
  ["AUTO", "Automatik"],
  ["HEAT", "Heizen"],
  ["COOL", "Kühlen"],
  ["DRY", "Trocknen"],
  ["FAN_ONLY", "Lüften"],
];
