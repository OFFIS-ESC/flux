// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Eine einzelne Quelle bearbeiten. Welche Eingaben erscheinen, beschreibt quellenModell.ts.

import { istSystem, SYSTEME, SYSTEMNAME, type SystemArt } from "../../../server/src/gemeinsam/systeme/ausdruck";
import { SystemLink } from "../systeme/gemeinsam";
import { alsFehler, Fehlerhinweis, type Erklaerung } from "../ui/Fehlerhinweis";
import { PLAETZE, platzArt, platzIndex, setzePlatz, type Platz } from "../systeme/haPlaetze";
import { useState } from "react";
import { IconPicker } from "../ui/IconPicker";
import { effectiveIcon } from "../ui/iconDefaults";
import { EIGENER_AUS, MqttZugang, useBroker } from "./MqttZugang";
import { profileLabel } from "../ui/profileLabels";
import { Hinweisbox } from "../ui/Bausteine";
import { DatumFeld, Feld, Formular, GeheimFeld, Haken, LangFeld, TextFeld, WahlFeld, ZahlFeld } from "../ui/Formular";
import {
  Aufzeichnung,
  Dienststatus,
  Felder,
  FuehlerOrte,
  HeishaWerte,
  Pumpenkennlinie,
  RaumFeld,
  type Testergebnis,
} from "./QuellenTeile";
import {
  GRUPPEN,
  ROLLEN,
  anbindung,
  darfVerknuepfen,
  freieAnbindung,
  freieFelder,
  BS_ARTEN,
  HA_BROKER,
  WW_ARTEN,
  bsArt,
  bsEinheit,
  hatIntervall,
  istEmu,
  rolle,
  rolleWechseln,
  setzeZweck,
  wwArt,
  type Eingabe,
  type Quelle,
  type SourceField,
} from "./quellenModell";
import { EntitaetFeld } from "../systeme/HaEntitaet";
import { RoboterSuche } from "../sauger/RoboterSuche";
import { sende } from "../rahmen/server";

type Setzen = (p: Partial<Quelle>) => void;

// Eine Eingabe laut Beschreibung im Modell.
function Eingabefeld({ eingabe, quelle, set }: { eingabe: Eingabe; quelle: Quelle; set: Setzen }) {
  const wert = (quelle[eingabe.f] ?? eingabe.std) as any;
  const feldangaben = { label: eingabe.l, hinweis: eingabe.h };
  const setze = (v: unknown) => set({ [eingabe.f]: v });
  if (eingabe.art === "zahl") {
    return (
      <ZahlFeld
        {...feldangaben}
        wert={wert}
        min={eingabe.min}
        max={eingabe.max}
        platzhalter={eingabe.p}
        onChange={(v) => {
          if (v !== "") {
            setze(v);
          } else if (eingabe.std == null) {
            setze(undefined);
          }
        }}
      />
    );
  }

  if (eingabe.art === "wahl")
    return <WahlFeld {...feldangaben} wert={wert} optionen={eingabe.o ?? []} onChange={setze} />;
  if (eingabe.art === "haken") {
    return (
      <div className="ui-feld breit">
        <Haken aktiv={wert === true} label={eingabe.l} onChange={setze} />
      </div>
    );
  }

  if (eingabe.art === "datum") return <DatumFeld {...feldangaben} wert={wert} onChange={setze} />;
  if (eingabe.art === "geheim")
    return <GeheimFeld {...feldangaben} wert={wert ?? ""} platzhalter={eingabe.p} onChange={setze} />;
  if (eingabe.art === "lang")
    return <LangFeld {...feldangaben} wert={wert ?? ""} platzhalter={eingabe.p} onChange={setze} />;
  return <TextFeld {...feldangaben} wert={wert ?? ""} platzhalter={eingabe.p} onChange={setze} />;
}

// Broker für Geräte, die FLUX selbst kennt: eingebaut, Mosquitto von Home Assistant oder ein anderer.
function GeraeteBroker({ quelle, set }: { quelle: Quelle; set: Setzen }) {
  const stand = useBroker();
  const brokerwahl = !quelle.geraeteMqttExtern ? "eigen" : quelle.geraeteMqttHost === HA_BROKER ? "ha" : "extern";
  return (
    <>
      <Formular>
        <WahlFeld
          label="MQTT-Broker"
          breit
          wert={brokerwahl}
          optionen={[
            ["eigen", `eingebaut in FLUX, Port ${stand.port}`],
            ...(stand.app || brokerwahl === "ha" ? [["ha", "Mosquitto von Home Assistant"] as [string, string]] : []),
            ["extern", "anderer Broker"],
          ]}
          hinweis={brokerwahl === "ha" ? "FLUX meldet sich dort selbst an" : undefined}
          onChange={(auswahlwert) =>
            set({
              geraeteMqttExtern: auswahlwert !== "eigen",
              geraeteMqttHost:
                auswahlwert === "ha"
                  ? HA_BROKER
                  : auswahlwert === "extern" && brokerwahl === "ha"
                    ? ""
                    : quelle.geraeteMqttHost === HA_BROKER
                      ? undefined
                      : quelle.geraeteMqttHost,
              ...(auswahlwert === "ha" ? { geraeteMqttPort: undefined } : {}),
            })
          }
        />
        {brokerwahl === "extern" && (
          <>
            <TextFeld
              label="Broker-Adresse"
              wert={quelle.geraeteMqttHost ?? ""}
              platzhalter="192.168.1.110"
              onChange={(geraeteMqttHost) => set({ geraeteMqttHost: geraeteMqttHost.trim() })}
            />
            <ZahlFeld
              label="Broker-Port"
              min={1}
              max={65535}
              wert={quelle.geraeteMqttPort ?? 1883}
              onChange={(v) => {
                if (v !== "") set({ geraeteMqttPort: v });
              }}
            />
            <TextFeld
              label="Benutzername"
              wert={quelle.geraeteMqttUser ?? ""}
              hinweis="leer, wenn der Broker keine Anmeldung verlangt"
              onChange={(v) => set({ geraeteMqttUser: v || undefined })}
            />
            <GeheimFeld
              label="Passwort"
              wert={quelle.geraeteMqttPass ?? ""}
              onChange={(v) => set({ geraeteMqttPass: v || undefined })}
            />
          </>
        )}
      </Formular>
      {brokerwahl === "eigen" && !stand.an && (
        <Hinweisbox>
          {stand.app
            ? `${EIGENER_AUS} Einfacher ist „Mosquitto von Home Assistant“.`
            : "Der Broker von FLUX ist mit FLUX_MQTT_PORT ausgeschaltet. Wähle einen anderen."}
        </Hinweisbox>
      )}
      {brokerwahl === "ha" && (
        <p className="ui-neben">
          Trage im Gerät die Adresse von Home Assistant, Port 1883 und einen Benutzer von Home Assistant ein.
        </p>
      )}
    </>
  );
}

const Titel = ({ children }: { children: string }) => <h4 className="ui-zwischentitel">{children}</h4>;

function Waermepumpe({ quelle, set }: { quelle: Quelle; set: Setzen }) {
  const stand = useBroker();
  const art = anbindung(quelle);
  const mqtt = art === "heishamon-mqtt";
  const intern = quelle.heishaMqttIntern ?? !quelle.mqttUrl?.trim();
  return (
    <>
      {art !== "rest" && (
        <>
          {mqtt && (
            <>
              <div>
                <Haken
                  aktiv={intern}
                  label={`Eingebauten MQTT-Broker von FLUX verwenden (Port ${stand.port})`}
                  onChange={(heishaMqttIntern) => set({ heishaMqttIntern })}
                />
                {intern && !stand.an && (
                  <Hinweisbox>
                    {EIGENER_AUS} Einfacher ist es, den Haken zu entfernen und Mosquitto zu wählen.
                  </Hinweisbox>
                )}
              </div>
              <Formular>
                {!intern && <MqttZugang mqttFelder={quelle} set={(p) => set({ ...p })} />}
                <TextFeld
                  label="Basis-Topic"
                  wert={quelle.heishaMqttBase ?? ""}
                  platzhalter="panasonic_heat_pump"
                  onChange={(v) => set({ heishaMqttBase: v.trim() })}
                />
                <TextFeld
                  label="Adresse von HeishaMon"
                  wert={quelle.url ?? ""}
                  platzhalter="http://192.168.1.164"
                  hinweis="nur zum Steuern nötig"
                  onChange={(url) => set({ url })}
                />
              </Formular>
            </>
          )}
          <Titel>Gelesene Messwerte</Titel>
          <HeishaWerte quelle={quelle} set={set} />
          <Titel>Steuerung</Titel>
          <Haken
            aktiv={quelle.heishaControlEnabled === true}
            label="FLUX darf die Wärmepumpe steuern"
            onChange={(heishaControlEnabled) => set({ heishaControlEnabled })}
          />
          <Hinweisbox>
            Nur einschalten, wenn das Cloud-Modul von Panasonic (CZ-TAW1) abgeklemmt ist und HeishaMon nicht im Modus
            „Listen Only“ läuft. Sonst bleiben Befehle wirkungslos.
          </Hinweisbox>
          <Formular>
            <WahlFeld
              label="Baureihe"
              wert={quelle.heishaSerie ?? "J"}
              optionen={[
                ["J", "J"],
                ["K/L", "K oder L"],
                ["M", "M"],
                ["H", "H"],
              ]}
              onChange={(heishaSerie) => set({ heishaSerie })}
            />
            <WahlFeld
              label="Heizzonen"
              wert={quelle.heishaZonen ?? 1}
              optionen={[
                [1, "1 Zone"],
                [2, "2 Zonen"],
              ]}
              onChange={(heishaZonen) => set({ heishaZonen })}
            />
          </Formular>
          <Haken
            aktiv={quelle.heishaExternerUebergang === true}
            label={
              <>
                Übergang von Warmwasser zu Heizen macht eine Regel in HeishaMon
                <span className="ui-neben" style={{ display: "block" }}>
                  FLUX beendet dann nur die Warmwasserladung und überlässt Modus und Vorlauf der Regel.
                </span>
              </>
            }
            onChange={(heishaExternerUebergang) => set({ heishaExternerUebergang })}
          />
        </>
      )}
      <Titel>Verbrauchsmodell</Titel>
      <Formular>
        <ZahlFeld
          label="Leistung im Stillstand"
          einheit="W"
          min={0}
          wert={quelle.wpStandbyW ?? 11}
          onChange={(v) => {
            if (v !== "") set({ wpStandbyW: v });
          }}
        />
      </Formular>
      <details className="qu-mehr">
        <summary>Kennlinie der Heizkreispumpe</summary>
        <Pumpenkennlinie quelle={quelle} set={set} />
      </details>
    </>
  );
}

// Angaben zum Warmwasserspeicher. Daraus rechnet FLUX die gespeicherte Wärme.
function Tank({ quelle, set }: { quelle: Quelle; set: Setzen }) {
  const zahlwert = (f: string) => (quelle[f] ?? "") as number | "";
  const setzeZahl = (f: string) => (v: number | "") => set({ [f]: v === "" ? undefined : v });
  const oben = zahlwert("fuehlerObenPct");
  const unten = zahlwert("fuehlerUntenPct");
  return (
    <>
      <Titel>Speicher</Titel>
      <Formular>
        <ZahlFeld
          label="Inhalt"
          einheit="Liter"
          min={1}
          max={10000}
          wert={zahlwert("speicherLiter")}
          hinweis="steht auf dem Typenschild"
          onChange={setzeZahl("speicherLiter")}
        />
        <ZahlFeld
          label="Wärme zählt ab"
          einheit="°C"
          min={0}
          max={60}
          wert={(quelle.speicherBezugC ?? 20) as number}
          onChange={setzeZahl("speicherBezugC")}
        />
        {(quelle.fields?.length ?? 0) > 1 && (
          <>
            <ZahlFeld
              label="Höhe des oberen Fühlers"
              einheit="%"
              min={0}
              max={100}
              wert={oben}
              hinweis="0 ist der Boden, 100 der Deckel. Leer: beide Fühler zählen gleich"
              onChange={setzeZahl("fuehlerObenPct")}
            />
            <ZahlFeld
              label="Höhe des unteren Fühlers"
              einheit="%"
              min={0}
              max={100}
              wert={unten}
              onChange={setzeZahl("fuehlerUntenPct")}
            />
          </>
        )}
      </Formular>
      {oben !== "" && unten !== "" && oben <= unten && (
        <Hinweisbox>Der obere Fühler muss höher sitzen als der untere. So zählen beide gleich.</Hinweisbox>
      )}
      <p className="ui-neben">
        Dieselben Angaben stehen mit einer Zeichnung unter <a href="#/anlage">Gebäude & Anlagen</a> beim Speicher, dort
        auch die Einbauhöhe des Heizstabs.
      </p>
    </>
  );
}

// Erzeugt dieses Gerät Warmwasser?
function Warmwasser({ quelle, set, alle }: { quelle: Quelle; set: Setzen; alle: Quelle[] }) {
  const zaehler = alle.filter((q) => q.role === "brennstoff" && q.bsErzeuger === quelle.id);
  const art = wwArt(quelle);
  const warmwasserart = WW_ARTEN.find(([v]) => v === art);
  const ueberModus = art === "wp" && (!quelle.wwArt || anbindung(quelle).startsWith("heishamon"));
  const nurWaerme = quelle.role !== "consumer";
  return (
    <details className="qu-mehr" open={art !== "nein" || undefined}>
      <summary>Warmwasser</summary>
      <Formular>
        <WahlFeld
          label="Erzeugt Warmwasser"
          wert={art}
          optionen={[["nein", "nein"], ...WW_ARTEN.map(([v, l]) => [v, l] as [string, string])]}
          onChange={(v) => set({ wwArt: v, wwAbW: undefined })}
        />
        {warmwasserart && !ueberModus && !nurWaerme && (
          <ZahlFeld
            label="Läuft ab"
            einheit="W"
            min={1}
            wert={(quelle.wwAbW ?? "") as number | ""}
            platzhalter={String(warmwasserart[2])}
            hinweis="im Mittel einer Viertelstunde, über dem Verbrauch im Stillstand"
            onChange={(v) => set({ wwAbW: v === "" ? undefined : v })}
          />
        )}
      </Formular>
      {warmwasserart && ["gas", "oel", "fernwaerme", "sonstig"].includes(art) && (
        <Haken
          aktiv={quelle.wwAuchHeizung === true}
          label="Heizt auch das Haus"
          onChange={(wwAuchHeizung) => set({ wwAuchHeizung })}
        />
      )}
      {["gas", "oel", "fernwaerme"].includes(art) && (
        <p className="ui-neben">
          {zaehler.length ? (
            <>
              Verbrauch und Kosten kommen von: {zaehler.map((q) => q.label).join(", ")}. Preise stehen im{" "}
              <a href="#/brennstofftarif">Brennstofftarif & Zähler</a>.
            </>
          ) : (
            "Für Verbrauch und Kosten lege eine Quelle mit der Rolle „Brennstoffzähler“ an und wähle dort dieses Gerät als Kessel."
          )}
        </p>
      )}
      {ueberModus && (
        <p className="ui-neben">Wann die Wärmepumpe Warmwasser macht, erkennt FLUX an ihrer Betriebsart.</p>
      )}
      {warmwasserart && !ueberModus && (
        <p className="ui-neben">
          Misst ein Zähler die gelieferte Wärme, lege dafür unter „Messwerte“ ein Feld „Wärmezähler“ in kWh an.
        </p>
      )}
    </details>
  );
}

// Brennstoffzähler: Art, Messung und alles, was für Wärme, Kosten und CO₂ nötig ist.
function Brennstoff({ quelle, set, alle }: { quelle: Quelle; set: Setzen; alle: Quelle[] }) {
  const brennstoffart = bsArt(quelle);
  const mess = (quelle.bsMessung as string) ?? "zaehler";
  const zahlwert = (f: string) => (quelle[f] ?? "") as number | "";
  const setzeZahl = (f: string) => (v: number | "") => set({ [f]: v === "" ? undefined : v });
  const kessel = alle.filter(
    (q) =>
      (q.role === "consumer" && !q.subordinateOf && ["gas", "oel", "fernwaerme", "sonstig"].includes(wwArt(q))) ||
      q.id === quelle.bsErzeuger,
  );

  const verbundenerKessel = alle.find((q) => q.id === quelle.bsErzeuger);
  const felder = quelle.fields ?? [];
  const hauptIndex = felder.findIndex((f) => f.zweck === "haupt");
  const feld = felder[hauptIndex] as SourceField | undefined;
  const messeinheit = bsEinheit(quelle);
  const ausHa = istSystem(quelle.connection);
  const haupt = (p: Partial<SourceField>): SourceField[] =>
    hauptIndex < 0 ? felder : felder.map((f, i) => (i === hauptIndex ? { ...f, ...p } : f));
  const einheit = (v: string) => haupt({ unit: bsArt({ bsArt: v }).e });
  const mitMin =
    mess === "leistung" ? feld?.unit !== "W" : ["gas", "fluessiggas"].includes(brennstoffart.v) && mess !== "laufzeit";
  const jaNein = felder.flatMap((f, i) => (f.valueType === "bool" && f.jsonPath && i !== hauptIndex ? [{ f, i }] : []));
  return (
    <>
      <Titel>Brennstoff</Titel>
      <Formular>
        <WahlFeld
          label="Art"
          wert={brennstoffart.v}
          optionen={BS_ARTEN.map((x) => [x.v, x.l] as [string, string])}
          onChange={(v) =>
            set({
              bsArt: v,
              bsEinheit: undefined,
              bsKwhJe: undefined,
              bsNutzungsgrad: undefined,
              bsCo2: undefined,
              fields: einheit(v),
              ...(bsArt({ bsArt: v }).vertrag && mess === "fuellstand" ? { bsMessung: "zaehler" } : {}),
            })
          }
        />
        <WahlFeld
          label="Verbrauch kommt von"
          wert={mess}
          optionen={[
            ["zaehler", `Zähler in ${messeinheit}`],
            ...(brennstoffart.vertrag ? [] : [["fuellstand", `Füllstand in ${brennstoffart.e}`] as [string, string]]),
            ["hand", brennstoffart.vertrag ? "Ablesen von Hand" : "Füllstand von Hand ablesen"],
            ["laufzeit", "Laufzeit des Kessels"],
            ...(brennstoffart.v === "fernwaerme" ? [] : [["leistung", "Leistung des Brenners"] as [string, string]]),
          ]}
          onChange={(auswahlwert) => {
            const neu =
              auswahlwert === "leistung"
                ? { label: "Brenner", unit: "%" }
                : { label: "Zählerstand", unit: messeinheit };
            set({
              bsMessung: auswahlwert,
              ...(!["zaehler", "fuellstand", "leistung"].includes(auswahlwert)
                ? {}
                : hauptIndex < 0
                  ? { fields: [{ metric: "info" as const, jsonPath: "", ...neu, zweck: "haupt" as const }, ...felder] }
                  : (auswahlwert === "leistung") !== (mess === "leistung")
                    ? { fields: haupt({ ...neu, jsonPath: "", valueType: "number" }) }
                    : {}),
            });
          }}
        />
        {brennstoffart.v === "gas" && mess === "zaehler" && (
          <WahlFeld
            label="Der Zähler zählt in"
            wert={messeinheit}
            optionen={[
              ["m³", "m³"],
              ["kWh", "kWh"],
            ]}
            hinweis={messeinheit === "kWh" ? "üblich bei Zählern in der Heizung" : undefined}
            onChange={(v) => set({ bsEinheit: v === "kWh" ? "kwh" : undefined, fields: haupt({ unit: v }) })}
          />
        )}
        <WahlFeld
          label="Kessel"
          wert={(quelle.bsErzeuger as string) ?? ""}
          optionen={[["", "keiner"], ...kessel.map((q) => [q.id, q.label] as [string, string])]}
          hinweis={
            kessel.length
              ? "liefert Laufzeit, Betriebsart und Wärmezähler"
              : "Erscheint hier, wenn bei einem Verbraucher unter „Warmwasser“ Gas, Öl oder Fernwärme gewählt ist"
          }
          onChange={(v) => set({ bsErzeuger: v || undefined })}
        />
        {(mess === "laufzeit" || (mess === "leistung" && feld?.unit !== "W")) && (
          <ZahlFeld
            label={mess === "laufzeit" ? "Leistung des Brenners" : "Größte Leistung des Brenners"}
            einheit="kW"
            min={0.1}
            wert={zahlwert("bsLeistungKw")}
            hinweis={
              mess === "laufzeit"
                ? "Brennstoffleistung im üblichen Betrieb"
                : "gilt bei 100 %, steht auf dem Typenschild als Wärmebelastung"
            }
            onChange={setzeZahl("bsLeistungKw")}
          />
        )}
        {["gas", "fluessiggas"].includes(brennstoffart.v) && !["laufzeit", "leistung"].includes(mess) && (
          <ZahlFeld
            label="Größte Leistung des Brenners"
            einheit="kW"
            min={0.1}
            wert={zahlwert("bsLeistungKw")}
            platzhalter="20"
            hinweis="für die Flamme in der Liveansicht"
            onChange={setzeZahl("bsLeistungKw")}
          />
        )}
        {mitMin && (
          <ZahlFeld
            label="Kleinste Leistung des Brenners"
            einheit="kW"
            min={0.1}
            wert={zahlwert("bsMinKw")}
            hinweis={
              mess === "leistung"
                ? "steht im Datenblatt. Weniger rechnet FLUX nie, solange der Brenner läuft"
                : "steht im Datenblatt, für die Flamme in der Liveansicht"
            }
            onChange={setzeZahl("bsMinKw")}
          />
        )}
        {brennstoffart.kwh != null && (
          <ZahlFeld
            label={`Energie je ${brennstoffart.e === "l" ? "Liter" : "Kilogramm"}`}
            einheit="kWh"
            min={0.1}
            wert={zahlwert("bsKwhJe")}
            platzhalter={String(brennstoffart.kwh).replace(".", ",")}
            hinweis={
              brennstoffart.v === "scheitholz"
                ? "trockenes Holz. Rechne Raummeter in Kilogramm um, das Gewicht hängt stark von Holzart und Trocknung ab"
                : brennstoffart.v === "hackschnitzel"
                  ? "bei etwa 30 % Wasser, trockener ist es mehr"
                  : undefined
            }
            onChange={setzeZahl("bsKwhJe")}
          />
        )}
        {brennstoffart.v !== "fernwaerme" && (
          <ZahlFeld
            label="Nutzungsgrad"
            einheit="%"
            min={1}
            max={110}
            wert={zahlwert("bsNutzungsgrad")}
            platzhalter={String(brennstoffart.grad)}
            hinweis="Anteil, der als Wärme ankommt. Mit einem Wärmezähler am Kessel nicht nötig"
            onChange={setzeZahl("bsNutzungsgrad")}
          />
        )}
        {jaNein.length > 0 && (
          <WahlFeld
            label="Warmwasserbetrieb meldet"
            wert={String(jaNein.find(({ f }) => f.zweck === "wwBetrieb")?.i ?? "")}
            optionen={[
              ["", "kein Messwert"],
              ...jaNein.map(({ f, i }) => [String(i), f.label || f.jsonPath] as [string, string]),
            ]}
            hinweis="trennt Heizung und Warmwasser"
            onChange={(v) =>
              set({
                fields:
                  v === ""
                    ? felder.map((f) => {
                        const { zweck, ...rest } = f;
                        return zweck === "wwBetrieb" ? rest : f;
                      })
                    : setzeZweck(felder, Number(v), "wwBetrieb"),
              })
            }
          />
        )}
        <ZahlFeld
          label="Anteil für Warmwasser"
          einheit="%"
          min={0}
          max={100}
          wert={zahlwert("bsWwAnteil")}
          hinweis="leer: FLUX ermittelt ihn, soweit möglich"
          onChange={setzeZahl("bsWwAnteil")}
        />
        <ZahlFeld
          label="CO₂"
          einheit="g/kWh"
          min={0}
          wert={zahlwert("bsCo2")}
          platzhalter={String(brennstoffart.co2)}
          hinweis={brennstoffart.v === "fernwaerme" ? "besser der Wert deines Versorgers" : undefined}
          onChange={setzeZahl("bsCo2")}
        />
        <ZahlFeld
          label="Wartung und Schornsteinfeger"
          einheit="€ im Jahr"
          min={0}
          wert={zahlwert("bsWartungJahr")}
          onChange={setzeZahl("bsWartungJahr")}
        />
      </Formular>
      {(felder.some((f) => f.zweck === "modulation") || (mess === "leistung" && feld?.unit === "%")) && (
        <>
          <div>
            <Haken
              aktiv={quelle.bsNullIstMin === true}
              onChange={(v) => set({ bsNullIstMin: v || undefined })}
              label="0 % Modulation heißt kleinste Stufe, nicht aus"
            />
          </div>
          {quelle.bsNullIstMin === true && !felder.some((f) => f.zweck === "brenner") && (
            <Hinweisbox>
              Ordne noch einen Wert „Brenner an oder aus“ zu. Sonst erkennt FLUX nicht, ob der Brenner bei 0 % läuft.
            </Hinweisbox>
          )}
        </>
      )}
      {["gas", "fluessiggas"].includes(brennstoffart.v) && (
        <div>
          <Haken
            aktiv={quelle.bsBrennwert !== false}
            onChange={(v) => set({ bsBrennwert: v ? undefined : false })}
            label="Brennwertgerät, das Abgas kondensiert (für die Liveansicht)"
          />
        </div>
      )}
      {mitMin && Number(quelle.bsMinKw) > 0 && Number(quelle.bsMinKw) >= (Number(quelle.bsLeistungKw) || 20) && (
        <Hinweisbox>Die kleinste Leistung muss unter der größten liegen.</Hinweisbox>
      )}
      {mess === "laufzeit" && !verbundenerKessel && (
        <Hinweisbox>
          Wähle den Kessel. FLUX rechnet mit den Zeiten, in denen er Strom für Brenner und Pumpe braucht.
        </Hinweisbox>
      )}
      {mess === "hand" && (
        <p className="ui-neben">
          Die abgelesenen Stände trägst du auf der Seite <a href="#/brennstofftarif">Brennstofftarif & Zähler</a> ein.
        </p>
      )}
      {["zaehler", "fuellstand"].includes(mess) && feld && (
        <p className="ui-neben">
          Der Messwert mit der Bedeutung „Verbrauch“ muss in {messeinheit} ankommen. Liefert das Gerät etwas anderes,
          etwa Impulse, Prozent oder MWh, rechnet der Faktor des Feldes um. Welche Werte Vorlauf, Rücklauf oder
          Warmwasser sind, wählst du {ausHa ? "oben" : "beim Feld unter „Bedeutung“"}. Daraus zeichnet FLUX die
          Liveansicht.
        </p>
      )}
      {mess === "leistung" && (
        <>
          <p className="ui-neben">
            Der Messwert mit der Bedeutung „Verbrauch“ ist hier die Leistung in W, die Modulation in % oder ein Zustand
            an und aus. FLUX schätzt daraus den Verbrauch. Ordne auch Vorlauf und Rücklauf zu, dann zeichnet FLUX die
            Liveansicht.
          </p>
          {feld?.unit !== "W" && !(Number(quelle.bsLeistungKw) > 0) && (
            <Hinweisbox>Ohne die Leistung des Brenners kann FLUX keinen Verbrauch berechnen.</Hinweisbox>
          )}
        </>
      )}
    </>
  );
}

// Feste Plätze für Werte aus einem anderen System. Jeder Platz legt die Bedeutung seines Werts fest.
function HaPlaetze({ quelle, set, plaetze }: { quelle: Quelle; set: Setzen; plaetze: Platz[] }) {
  const art = quelle.connection as SystemArt;
  return (
    <>
      <Titel>{`Werte aus ${SYSTEMNAME[art]}`}</Titel>
      <p className="ui-neben">Fülle aus, was dein Gerät liefert. Tippe einen Namen ein und wähle aus der Liste.</p>
      <Formular>
        {plaetze.map((platz) => (
          <EntitaetFeld
            key={platz.l}
            system={art}
            breit
            label={platz.l}
            hinweis={platz.tipp}
            wert={quelle.fields?.[platzIndex(quelle.fields, platz)]?.jsonPath ?? ""}
            onChange={(id, e) => set({ fields: setzePlatz(quelle.fields ?? [], platz, id, e) })}
            passt={(entitaet) => {
              if (platz.z === "standort") return entitaet.domaene === "device_tracker";
              if (platz.unit) {
                return (
                  [platz.unit, ...(platz.auch ?? [])].includes(entitaet.einheit) ||
                  (platz.unit === "Hz" && entitaet.domaene === "binary_sensor")
                );
              }

              if (platz.typ === "bool") return /^(on|off)$/.test(entitaet.wert);
              return !entitaet.einheit && entitaet.domaene !== "device_tracker";
            }}
          />
        ))}
      </Formular>
    </>
  );
}

const ANDERE = SYSTEME.map((x) => [x, SYSTEMNAME[x]] as [string, string]);

function Anbindung({ quelle, set }: { quelle: Quelle; set: Setzen }) {
  const wp = quelle.deviceType === "heatpump";
  const art = anbindung(quelle);
  const acSpeicher = quelle.role === "acBattery";
  const optionen: Array<[string, string]> = wp
    ? [
        ["rest", "HTTP, eigene Felder"],
        ["heishamon", "HeishaMon über HTTP"],
        ["heishamon-mqtt", "HeishaMon über MQTT"],
        ...ANDERE,
      ]
    : [["rest", "HTTP (JSON)"], ["mqtt", "MQTT"], ...ANDERE, ["udp", "Marstek über UDP"], ["modbus", "Modbus TCP"]];

  return (
    <Formular>
      <WahlFeld
        label="Anbindung"
        wert={art}
        optionen={optionen}
        onChange={(v) =>
          set(
            istSystem(v)
              ? { connection: v, haSchalter: undefined, ...(wp ? { wpAnbindung: "rest" as const } : {}) }
              : wp
                ? { wpAnbindung: v as Quelle["wpAnbindung"], connection: v === "heishamon-mqtt" ? "mqtt" : "rest" }
                : { connection: v as Quelle["connection"] },
          )
        }
      />
      {(art === "udp" || art === "modbus") && (
        <>
          {art === "modbus" && (
            <WahlFeld
              label="Gerät"
              wert={quelle.modbusModel ?? "venus-v3"}
              optionen={[
                ["venus-v3", "Marstek Venus A, D, E (Gen 3)"],
                ["venus-e-v12", "Marstek Venus E (Gen 1, 2)"],
                ["anker-m1", "Anker Solix"],
              ]}
              onChange={(modbusModel) => set({ modbusModel })}
            />
          )}
          <TextFeld label="Adresse" wert={quelle.url} platzhalter="192.168.1.150" onChange={(url) => set({ url })} />
          {art === "udp" ? (
            <ZahlFeld
              label="UDP-Port"
              min={1}
              max={65535}
              wert={quelle.acUdpPort ?? 30000}
              onChange={(v) => {
                if (v !== "") set({ acUdpPort: v });
              }}
            />
          ) : (
            <>
              <ZahlFeld
                label="Modbus-Port"
                min={1}
                max={65535}
                wert={quelle.modbusPort ?? 502}
                onChange={(v) => {
                  if (v !== "") set({ modbusPort: v });
                }}
              />
              <ZahlFeld
                label="Geräte-ID"
                min={0}
                max={255}
                wert={quelle.modbusUnitId ?? 1}
                onChange={(v) => {
                  if (v !== "") set({ modbusUnitId: v });
                }}
              />
            </>
          )}
        </>
      )}
      {(art === "rest" || art === "heishamon") && (
        <>
          <TextFeld
            label="Adresse (URL)"
            breit
            wert={quelle.url}
            platzhalter={art === "heishamon" ? "http://192.168.1.164/json" : "http://192.168.1.150/status"}
            onChange={(url) => set({ url })}
          />
          <WahlFeld
            label="Anmeldung"
            wert={quelle.authType ?? "none"}
            optionen={[
              ["none", "keine"],
              ["bearer", "Bearer-Token"],
            ]}
            onChange={(authType) => set({ authType })}
          />
          {quelle.authType === "bearer" && (
            <GeheimFeld
              label="Token"
              wert={quelle.bearerToken ?? ""}
              onChange={(bearerToken) => set({ bearerToken })}
            />
          )}
        </>
      )}
      {istSystem(art) && (
        <p className="ui-neben" style={{ gridColumn: "1 / -1", margin: 0 }}>
          FLUX liest die unten gewählten Werte. Die Verbindung steht oben unter „Andere Systeme“,{" "}
          <SystemLink art={art} />.
          {quelle.role === "grid" &&
            " Für die Regelung von Speichern muss der Zähler mindestens alle 30 Sekunden einen neuen Wert melden. Sicherer ist es, ihn direkt an FLUX anzubinden."}
        </p>
      )}
      {art === "mqtt" && (
        <>
          <TextFeld
            label="Topic"
            wert={quelle.mqttTopic ?? ""}
            platzhalter="tele/geraet/SENSOR"
            hinweis="Enthält die Nachricht nur eine Zahl, lautet der Pfad „value“."
            onChange={(mqttTopic) => set({ mqttTopic })}
          />
          <MqttZugang mqttFelder={quelle} set={(p) => set({ ...p })} />
          {acSpeicher && (
            <WahlFeld
              label="Steuerung"
              wert={quelle.acModel === "zendure" ? "zendure" : ""}
              optionen={[
                ["", "keine, nur Anzeige"],
                ["zendure", "Zendure SolarFlow"],
              ]}
              onChange={(acModel) => set({ acModel })}
            />
          )}
          {acSpeicher && quelle.acModel === "zendure" && (
            <>
              <GeheimFeld
                label="App-Key von Zendure"
                wert={quelle.zendureAppKey ?? ""}
                onChange={(zendureAppKey) => set({ zendureAppKey })}
              />
              <TextFeld
                label="Seriennummer"
                wert={quelle.zendureSerial ?? ""}
                onChange={(zendureSerial) => set({ zendureSerial })}
              />
              <ZahlFeld
                label="Höchste Ladeleistung"
                einheit="W"
                min={0}
                wert={quelle.zendureMaxChargeW ?? 800}
                onChange={(v) => {
                  if (v !== "") set({ zendureMaxChargeW: v });
                }}
              />
              <ZahlFeld
                label="Höchste Entladeleistung"
                einheit="W"
                min={0}
                wert={quelle.zendureMaxDischargeW ?? 800}
                hinweis="Der Speicher muss mit demselben Broker verbunden sein."
                onChange={(v) => {
                  if (v !== "") set({ zendureMaxDischargeW: v });
                }}
              />
            </>
          )}
        </>
      )}
    </Formular>
  );
}

// Darstellung, Abfrage und Links einer Quelle.
function Darstellung({ quelle, set, links }: { quelle: Quelle; set: Setzen; links: { url: string; label: string }[] }) {
  return (
    <details className="qu-mehr">
      <summary>Darstellung, Abfrage und Links</summary>
      <div className="ui-zwischen">Symbol</div>
      <IconPicker
        value={quelle.icon ?? ""}
        onChange={(icon) => set({ icon })}
        defaultIcon={effectiveIcon({ role: quelle.role, deviceType: quelle.deviceType })}
      />
      {hatIntervall(quelle) && (
        <div style={{ marginTop: 10 }}>
          <Formular eng>
            <ZahlFeld
              label="Abfrage alle"
              einheit="s"
              min={2}
              wert={quelle.intervalSec}
              onChange={(v) => {
                if (v !== "") set({ intervalSec: v });
              }}
            />
            {!istEmu(quelle.role) && (
              <ZahlFeld
                label="Höchstens warten"
                einheit="ms"
                min={200}
                wert={quelle.timeoutMs}
                onChange={(v) => {
                  if (v !== "") set({ timeoutMs: v });
                }}
              />
            )}
          </Formular>
        </div>
      )}
      <div className="ui-zwischen">Links, zum Beispiel zur Oberfläche des Geräts</div>
      {links.map((verweis, i) => {
        const bearbeite = (p: Partial<typeof verweis>) =>
          set({ extraLinks: links.map((y, j) => (j === i ? { ...y, ...p } : y)) });
        return (
          <div key={i} className="ui-reihe qu-zeile">
            <input
              className="ui-eingabe"
              aria-label="Bezeichnung des Links"
              placeholder="Bezeichnung"
              value={verweis.label}
              onChange={(e) => bearbeite({ label: e.target.value })}
            />
            <input
              className="ui-eingabe"
              style={{ flex: "2 1 180px" }}
              aria-label="Adresse des Links"
              placeholder="http://192.168.1.150"
              inputMode="url"
              value={verweis.url}
              onChange={(e) => bearbeite({ url: e.target.value })}
            />
            <button
              type="button"
              className="ui-btn"
              onClick={() => set({ extraLinks: links.filter((_, j) => j !== i) })}
            >
              Entfernen
            </button>
          </div>
        );
      })}
      <button type="button" className="ui-btn" onClick={() => set({ extraLinks: [...links, { url: "", label: "" }] })}>
        Link hinzufügen
      </button>
      <p className="ui-neben">
        Kennung dieser Quelle in Meldungen: <code style={{ userSelect: "all" }}>{quelle.id}</code>
      </p>
    </details>
  );
}

// Strommessung durch eine andere Quelle und Abzüge.
function Verknuepfungen({
  quelle,
  korr,
  alle,
  quellen,
  set,
  felder,
}: {
  quelle: Quelle;
  korr: { sourceId: string; sign: "+" | "-" }[];
  alle: Quelle[];
  quellen: (f: (q: Quelle) => boolean, leer: string, akt?: string) => Array<[string, string]>;
  set: Setzen;
  felder: boolean;
}) {
  return (
    <details
      className="qu-mehr"
      open={!!quelle.powerSourceId || !!quelle.subordinateOf || korr.length > 0 || undefined}
    >
      <summary>Leistung aus anderen Quellen</summary>
      {quelle.subordinateOf ? (
        <p>
          Diese Quelle liefert die Leistung für „
          {alle.find((q) => q.id === quelle.subordinateOf)?.label ?? quelle.subordinateOf}“ und zählt deshalb nicht als
          eigenes Gerät.
        </p>
      ) : (
        darfVerknuepfen(quelle) && (
          <>
            <Formular>
              <WahlFeld
                label="Leistung kommt von"
                breit
                wert={quelle.powerSourceId ?? ""}
                optionen={quellen((q) => !q.powerSourceId, "dieser Quelle selbst", quelle.powerSourceId)}
                onChange={(v) => set({ powerSourceId: v || undefined })}
              />
            </Formular>
            <p className="ui-neben">
              Für Geräte, deren Verbrauch ein eigener Zähler misst, etwa eine Wärmepumpe mit Shelly. Der Zähler zählt
              dann nicht mehr als eigenes Gerät.
            </p>
          </>
        )
      )}
      {quelle.role === "consumer" && felder && (
        <>
          <Titel>Andere Verbraucher abziehen oder dazurechnen</Titel>
          {korr.map((korrektur, i) => {
            const bearbeite = (p: Partial<typeof korrektur>) =>
              set({ powerCorrections: korr.map((x, j) => (j === i ? { ...x, ...p } : x)) });

            return (
              <div key={i} className="ui-reihe qu-zeile">
                <select
                  className="ui-auswahl"
                  aria-label="Rechenart"
                  value={korrektur.sign}
                  onChange={(e) => bearbeite({ sign: e.target.value as "+" | "-" })}
                >
                  <option value="+">plus</option>
                  <option value="-">minus</option>
                </select>
                <select
                  className="ui-auswahl"
                  style={{ flex: "1 1 160px" }}
                  aria-label="Quelle"
                  value={korrektur.sourceId}
                  onChange={(e) => bearbeite({ sourceId: e.target.value })}
                >
                  {quellen(() => true, "Quelle wählen", korrektur.sourceId).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="ui-btn"
                  onClick={() => set({ powerCorrections: korr.filter((_, j) => j !== i) })}
                >
                  Entfernen
                </button>
              </div>
            );
          })}
          <button
            type="button"
            className="ui-btn"
            onClick={() => set({ powerCorrections: [...korr, { sourceId: "", sign: "-" }] })}
          >
            Quelle hinzufügen
          </button>
        </>
      )}
    </details>
  );
}

export function QuellenDetail({
  quelle,
  set,
  alle,
  raeume,
  profile,
  geaendert,
  onWeg,
  fehler,
}: {
  fehler?: Erklaerung;
  quelle: Quelle;
  set: Setzen;
  alle: Quelle[];
  raeume: string[];
  profile: string[];
  geaendert: boolean;
  onWeg: () => void;
}) {
  const [test, setTest] = useState<Testergebnis>();
  const rollenangaben = rolle(quelle.role);
  const wp = quelle.deviceType === "heatpump";
  const frei = freieAnbindung(quelle);
  const felder = freieFelder(quelle);
  const dienst = ["entsoe", "fuel", "pleosVehicle", "smgw"].includes(quelle.role);
  const plaetze = platzArt(quelle);
  const pruefen = async () => {
    setTest({ ok: false, laeuft: true });
    setTest((await sende("api/sources/test", { source: quelle })) as Testergebnis);
  };

  const quellen = (f: (q: Quelle) => boolean, leer: string, akt?: string): Array<[string, string]> => {
    const l = alle
      .filter((q) => q.id !== quelle.id && (q.id === akt || f(q)))
      .map((q) => [q.id, q.label] as [string, string]);
    return [
      ["", leer],
      ...l,
      ...(akt && !l.some(([v]) => v === akt) ? [[akt, "gelöschte Quelle"] as [string, string]] : []),
    ];
  };

  const links = quelle.extraLinks ?? [];
  const korr = quelle.powerCorrections ?? [];
  return (
    <>
      {!test && fehler && <Fehlerhinweis erklaerung={fehler} />}
      <Formular>
        <TextFeld label="Bezeichnung" breit wert={quelle.label} onChange={(label) => set({ label })} />
        <Feld label="Rolle">
          <select
            className="ui-eingabe"
            value={quelle.role}
            onChange={(e) => {
              set(rolleWechseln(quelle, e.target.value));
              setTest(undefined);
            }}
          >
            {GRUPPEN.map((g) => (
              <optgroup key={g} label={g}>
                {ROLLEN.filter((x) => x.gruppe === g).map((x) => (
                  <option key={x.v} value={x.v}>
                    {x.l}
                  </option>
                ))}
              </optgroup>
            ))}
            {!ROLLEN.some((x) => x.v === quelle.role) && <option value={quelle.role}>{quelle.role}</option>}
          </select>
        </Feld>
        {quelle.role === "consumer" && (
          <WahlFeld
            label="Gerätetyp"
            wert={quelle.deviceType ?? "generic"}
            optionen={[
              ["generic", "allgemein"],
              ["car", "Elektroauto"],
              ["heater", "Heizstab"],
              ["heatpump", "Wärmepumpe"],
              ["climate", "Klimaanlage"],
            ]}
            onChange={(deviceType) => set({ deviceType })}
          />
        )}
        {rollenangaben.raum && <RaumFeld wert={quelle.room} raeume={raeume} onChange={(room) => set({ room })} />}
        {quelle.role === "pv" && (
          <>
            <WahlFeld
              label="Speist ein"
              wert={quelle.pvTarget ?? "ac"}
              optionen={[
                ["ac", "ins Hausnetz (AC)"],
                ["dc", "in die Batterie (DC)"],
              ]}
              onChange={(pvTarget) => set({ pvTarget })}
            />
            <WahlFeld
              label="Energie aus"
              wert={quelle.energySource ?? "counter"}
              optionen={[
                ["counter", "Zählerstand (genau)"],
                ["integrated", "Leistung (gleichmäßiger)"],
              ]}
              hinweis="Leistung eignet sich, wenn der Zähler nur grob auflöst, etwa in 0,1 kWh."
              onChange={(energySource) => set({ energySource })}
            />
          </>
        )}
        {istEmu(quelle.role) && (
          <>
            <WahlFeld
              label="Lastprofil"
              wert={quelle.emuProfile ?? "H25"}
              optionen={[...new Set([...profile, quelle.emuProfile ?? "H25"])].map(
                (p) => [p, profileLabel(p)] as [string, string],
              )}
              onChange={(emuProfile) => set({ emuProfile })}
            />
            <ZahlFeld
              label="Jahresverbrauch"
              einheit="kWh"
              min={0}
              wert={quelle.jahresverbrauch ?? 3500}
              onChange={(v) => {
                if (v !== "") set({ jahresverbrauch: v });
              }}
            />
          </>
        )}
      </Formular>
      {rollenangaben.info && <p className="ui-neben">{rollenangaben.info}</p>}
      {quelle.role === "acBattery" && felder && (
        <p className="ui-neben">
          Eine negative Leistung bedeutet Einspeisung ins Haus, eine positive das Laden aus dem Netz.
        </p>
      )}

      {(frei || rollenangaben.felder || rollenangaben.mqtt) && <Titel>Verbindung</Titel>}
      {frei && <Anbindung quelle={quelle} set={set} />}
      {["evcc", "pleosVehicle"].includes(quelle.role) && (
        <Formular>
          <WahlFeld
            label="Anbindung"
            wert={istSystem(quelle.connection) ? quelle.connection : ""}
            optionen={[["", quelle.role === "evcc" ? "evcc" : "Pleos (Hyundai, Kia, Genesis)"], ...ANDERE]}
            onChange={(v) => {
              set({
                connection: istSystem(v) ? v : undefined,
                fields: [],
                ...(v && quelle.role === "pleosVehicle" ? { intervalSec: 60 } : {}),
              });

              setTest(undefined);
            }}
          />
        </Formular>
      )}
      {rollenangaben.felder && (
        <Formular>
          {rollenangaben.felder(quelle).map((e) => (
            <Eingabefeld key={e.f} eingabe={e} quelle={quelle} set={set} />
          ))}
        </Formular>
      )}
      {quelle.role === "sauger" && <RoboterSuche quelle={quelle} set={set} alle={alle} />}
      {plaetze && <HaPlaetze quelle={quelle} set={set} plaetze={PLAETZE[plaetze]} />}
      {rollenangaben.mqtt && <GeraeteBroker quelle={quelle} set={set} />}
      {(felder || rollenangaben.test) && (
        <div className="ui-reihe" style={{ marginTop: 10 }}>
          <button type="button" className="ui-btn" disabled={test?.laeuft} onClick={pruefen}>
            {test?.laeuft ? "Wird geprüft …" : "Verbindung testen"}
          </button>
          {test?.ok && (
            <span className="ui-gut">
              Gerät antwortet{felder && test.display ? `, ${test.display.length} Werte gelesen` : ""}
            </span>
          )}
        </div>
      )}
      {test && !test.ok && !test.laeuft && <Fehlerhinweis erklaerung={alsFehler(test)} />}
      {test?.ok && (test.fehlend?.length ?? 0) > 0 && (
        <Hinweisbox art="fehler">
          Das Gerät antwortet, aber zu {test.fehlend!.length === 1 ? "diesem Messwert" : "diesen Messwerten"} war nichts
          dabei: <b>{test.fehlend!.join(", ")}</b>.{" "}
          {istSystem(quelle.connection)
            ? "Wähle den Wert neu aus."
            : "Prüfe unten den JSON-Pfad, auch Groß- und Kleinschreibung."}
        </Hinweisbox>
      )}
      {dienst && <Dienststatus quelle={quelle} geaendert={geaendert} />}

      {quelle.role === "dcBattery" && (
        <>
          <Titel>Verknüpfte Quellen</Titel>
          <Formular>
            <WahlFeld
              label="Ladung aus PV"
              wert={quelle.dcLinkedPv ?? ""}
              optionen={quellen((q) => q.role === "pv", "keine", quelle.dcLinkedPv)}
              onChange={(v) => set({ dcLinkedPv: v || undefined })}
            />
            <WahlFeld
              label="Entladung"
              wert={quelle.dcLinkedBatteryOut ?? ""}
              optionen={quellen((q) => q.role === "batteryOut", "keine", quelle.dcLinkedBatteryOut)}
              onChange={(v) => set({ dcLinkedBatteryOut: v || undefined })}
            />
            <WahlFeld
              label="AC-Ladegerät"
              wert={quelle.dcLinkedCharger ?? ""}
              optionen={quellen((q) => q.role === "batteryIn", "keines", quelle.dcLinkedCharger)}
              onChange={(v) => set({ dcLinkedCharger: v || undefined })}
            />
          </Formular>
        </>
      )}
      {quelle.role === "brennstoff" && <Brennstoff quelle={quelle} set={set} alle={alle} />}
      {quelle.role === "waterTank" && <Tank quelle={quelle} set={set} />}
      {wp && <Waermepumpe quelle={quelle} set={set} />}
      {quelle.role === "ccuHub" && <FuehlerOrte quelle={quelle} set={set} />}
      {felder && (
        <>
          <Titel>{plaetze ? "Alle Messwerte" : "Messwerte"}</Titel>
          <Felder quelle={quelle} set={set} test={test} />
        </>
      )}

      {!istSystem(quelle.connection) && (quelle.haZusatz?.length ?? 0) > 0 && (
        <>
          <Titel>Ergänzt aus anderen Systemen</Titel>
          <p className="ui-neben">
            Diese Werte liefert nicht das Gerät selbst. Zugeordnet werden sie unter{" "}
            <a href="#/anlage">Gebäude & Anlagen</a>.
          </p>
          {quelle.haZusatz!.map((feld, i) => (
            <div key={feld.jsonPath + i} className="ui-wahlzeile">
              <div>
                <b>{feld.label}</b>
                <div className="ui-neben">
                  {SYSTEMNAME[feld.system ?? "homeassistant"]}, {feld.jsonPath}
                </div>
              </div>
              <button
                type="button"
                className="ui-btn"
                onClick={() => set({ haZusatz: quelle.haZusatz!.filter((_, k) => k !== i) })}
              >
                Entfernen
              </button>
            </div>
          ))}
        </>
      )}

      {(quelle.role === "consumer" || (quelle.fields ?? []).some((x) => x.metric === "heatTotal")) &&
        quelle.deviceType !== "car" &&
        !quelle.subordinateOf && <Warmwasser quelle={quelle} set={set} alle={alle} />}

      {(rollenangaben.aufzeichnen || wp || quelle.role === "ccuHub" || quelle.role === "pleosVehicle") && (
        <details className="qu-mehr">
          <summary>
            Aufzeichnen{(quelle.persistLabels ?? []).length > 0 ? ` (${quelle.persistLabels!.length} gewählt)` : ""}
          </summary>
          <Aufzeichnung
            key={quelle.role}
            quelle={quelle}
            set={set}
            leistung={!!rollenangaben.aufzeichnen && (!!rollenangaben.leistungImmer || !!quelle.powerSourceId)}
          />
        </details>
      )}

      {(darfVerknuepfen(quelle) || (quelle.role === "consumer" && felder)) && (
        <Verknuepfungen quelle={quelle} korr={korr} alle={alle} quellen={quellen} set={set} felder={felder} />
      )}

      {!rollenangaben.geraet && !istEmu(quelle.role) && istSystem(quelle.connection) ? (
        <Formular>
          <EntitaetFeld
            system={quelle.connection}
            label="Schalter"
            breit
            wert={quelle.haSchalter ?? ""}
            schalter
            hinweis="leer lassen, wenn FLUX nicht schalten soll"
            onChange={(haSchalter) => set({ haSchalter: haSchalter || undefined, switchable: !!haSchalter })}
          />
        </Formular>
      ) : (
        !rollenangaben.geraet &&
        !istEmu(quelle.role) && (
          <Haken
            aktiv={!!quelle.switchable}
            label={
              <>
                Gerät ist schaltbar
                <span className="ui-neben" style={{ display: "block" }}>
                  Für Shelly mit Schaltausgang, auch ältere Modelle. Reine Messgeräte wie Shelly PM Mini können nicht
                  schalten.
                </span>
              </>
            }
            onChange={(switchable) => set({ switchable })}
          />
        )
      )}

      <Darstellung quelle={quelle} set={set} links={links} />
      <button type="button" className="ui-btn gefahr" style={{ marginTop: 14 }} onClick={onWeg}>
        Quelle löschen
      </button>
    </>
  );
}
