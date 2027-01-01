// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Eine einzelne Quelle bearbeiten. Welche Eingaben erscheinen, beschreibt quellenModell.ts.

import { istSystem, SYSTEME, SYSTEMNAME, type SystemArt } from "./systeme/ausdruck";
import { SystemLink } from "./systeme/gemeinsam";
import { alsFehler, Fehlerhinweis, type Erklaerung } from "./ui/Fehlerhinweis";
import { PLAETZE, platzArt, platzIndex, setzePlatz, type Platz } from "./haPlaetze";
import { useState } from "react";
import { IconPicker } from "./IconPicker";
import { effectiveIcon } from "./iconDefaults";
import { EIGENER_AUS, MqttZugang, useBroker } from "./MqttZugang";
import { profileLabel } from "./profileLabels";
import { Hinweisbox } from "./ui/Bausteine";
import { DatumFeld, Feld, Formular, GeheimFeld, Haken, LangFeld, TextFeld, WahlFeld, ZahlFeld } from "./ui/Formular";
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
import { EntitaetFeld } from "./HaEntitaet";
import { RoboterSuche } from "./sauger/RoboterSuche";
import { sende } from "./wpSteuerung";

type Setzen = (p: Partial<Quelle>) => void;

// Eine Eingabe laut Beschreibung im Modell.
function Eingabefeld({ e, s, set }: { e: Eingabe; s: Quelle; set: Setzen }) {
  const w = (s[e.f] ?? e.std) as any;
  const f = { label: e.l, hinweis: e.h };
  const o = (v: unknown) => set({ [e.f]: v });
  if (e.art === "zahl") {
    return (
      <ZahlFeld
        {...f}
        wert={w}
        min={e.min}
        max={e.max}
        platzhalter={e.p}
        onChange={(v) => {
          if (v !== "") {
            o(v);
          } else if (e.std == null) {
            o(undefined);
          }
        }}
      />
    );
  }

  if (e.art === "wahl") return <WahlFeld {...f} wert={w} optionen={e.o ?? []} onChange={o} />;
  if (e.art === "haken") {
    return (
      <div className="ui-feld breit">
        <Haken an={w === true} label={e.l} onChange={o} />
      </div>
    );
  }

  if (e.art === "datum") return <DatumFeld {...f} wert={w} onChange={o} />;
  if (e.art === "geheim") return <GeheimFeld {...f} wert={w ?? ""} platzhalter={e.p} onChange={o} />;
  if (e.art === "lang") return <LangFeld {...f} wert={w ?? ""} platzhalter={e.p} onChange={o} />;
  return <TextFeld {...f} wert={w ?? ""} platzhalter={e.p} onChange={o} />;
}

// Broker für Geräte, die FLUX selbst kennt: eingebaut, Mosquitto von Home Assistant oder ein anderer.
function GeraeteBroker({ s, set }: { s: Quelle; set: Setzen }) {
  const b = useBroker();
  const w = !s.geraeteMqttExtern ? "eigen" : s.geraeteMqttHost === HA_BROKER ? "ha" : "extern";
  return (
    <>
      <Formular>
        <WahlFeld
          label="MQTT-Broker"
          breit
          wert={w}
          optionen={[
            ["eigen", `eingebaut in FLUX, Port ${b.port}`],
            ...(b.app || w === "ha" ? [["ha", "Mosquitto von Home Assistant"] as [string, string]] : []),
            ["extern", "anderer Broker"],
          ]}
          hinweis={w === "ha" ? "FLUX meldet sich dort selbst an" : undefined}
          onChange={(v) =>
            set({
              geraeteMqttExtern: v !== "eigen",
              geraeteMqttHost:
                v === "ha"
                  ? HA_BROKER
                  : v === "extern" && w === "ha"
                    ? ""
                    : s.geraeteMqttHost === HA_BROKER
                      ? undefined
                      : s.geraeteMqttHost,
              ...(v === "ha" ? { geraeteMqttPort: undefined } : {}),
            })
          }
        />
        {w === "extern" && (
          <>
            <TextFeld
              label="Broker-Adresse"
              wert={s.geraeteMqttHost ?? ""}
              platzhalter="192.168.1.110"
              onChange={(geraeteMqttHost) => set({ geraeteMqttHost: geraeteMqttHost.trim() })}
            />
            <ZahlFeld
              label="Broker-Port"
              min={1}
              max={65535}
              wert={s.geraeteMqttPort ?? 1883}
              onChange={(v) => {
                if (v !== "") set({ geraeteMqttPort: v });
              }}
            />
            <TextFeld
              label="Benutzername"
              wert={s.geraeteMqttUser ?? ""}
              hinweis="leer, wenn der Broker keine Anmeldung verlangt"
              onChange={(v) => set({ geraeteMqttUser: v || undefined })}
            />
            <GeheimFeld
              label="Passwort"
              wert={s.geraeteMqttPass ?? ""}
              onChange={(v) => set({ geraeteMqttPass: v || undefined })}
            />
          </>
        )}
      </Formular>
      {w === "eigen" && !b.an && (
        <Hinweisbox>
          {b.app
            ? `${EIGENER_AUS} Einfacher ist „Mosquitto von Home Assistant“.`
            : "Der Broker von FLUX ist mit FLUX_MQTT_PORT ausgeschaltet. Wähle einen anderen."}
        </Hinweisbox>
      )}
      {w === "ha" && (
        <p className="ui-neben">
          Trage im Gerät die Adresse von Home Assistant, Port 1883 und einen Benutzer von Home Assistant ein.
        </p>
      )}
    </>
  );
}

const Titel = ({ children }: { children: string }) => <h4 className="ui-zwischentitel">{children}</h4>;

function Waermepumpe({ s, set }: { s: Quelle; set: Setzen }) {
  const b = useBroker();
  const art = anbindung(s);
  const mqtt = art === "heishamon-mqtt";
  const intern = s.heishaMqttIntern ?? !s.mqttUrl?.trim();
  return (
    <>
      {art !== "rest" && (
        <>
          {mqtt && (
            <>
              <div>
                <Haken
                  an={intern}
                  label={`Eingebauten MQTT-Broker von FLUX verwenden (Port ${b.port})`}
                  onChange={(heishaMqttIntern) => set({ heishaMqttIntern })}
                />
                {intern && !b.an && (
                  <Hinweisbox>
                    {EIGENER_AUS} Einfacher ist es, den Haken zu entfernen und Mosquitto zu wählen.
                  </Hinweisbox>
                )}
              </div>
              <Formular>
                {!intern && <MqttZugang s={s} set={(p) => set({ ...p })} />}
                <TextFeld
                  label="Basis-Topic"
                  wert={s.heishaMqttBase ?? ""}
                  platzhalter="panasonic_heat_pump"
                  onChange={(v) => set({ heishaMqttBase: v.trim() })}
                />
                <TextFeld
                  label="Adresse von HeishaMon"
                  wert={s.url ?? ""}
                  platzhalter="http://192.168.1.164"
                  hinweis="nur zum Steuern nötig"
                  onChange={(url) => set({ url })}
                />
              </Formular>
            </>
          )}
          <Titel>Gelesene Messwerte</Titel>
          <HeishaWerte s={s} set={set} />
          <Titel>Steuerung</Titel>
          <Haken
            an={s.heishaControlEnabled === true}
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
              wert={s.heishaSerie ?? "J"}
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
              wert={s.heishaZonen ?? 1}
              optionen={[
                [1, "1 Zone"],
                [2, "2 Zonen"],
              ]}
              onChange={(heishaZonen) => set({ heishaZonen })}
            />
          </Formular>
          <Haken
            an={s.heishaExternerUebergang === true}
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
          wert={s.wpStandbyW ?? 11}
          onChange={(v) => {
            if (v !== "") set({ wpStandbyW: v });
          }}
        />
      </Formular>
      <details className="qu-mehr">
        <summary>Kennlinie der Heizkreispumpe</summary>
        <Pumpenkennlinie s={s} set={set} />
      </details>
    </>
  );
}

// Angaben zum Warmwasserspeicher. Daraus rechnet FLUX die gespeicherte Wärme.
function Tank({ s, set }: { s: Quelle; set: Setzen }) {
  const z = (f: string) => (s[f] ?? "") as number | "";
  const o = (f: string) => (v: number | "") => set({ [f]: v === "" ? undefined : v });
  const oben = z("fuehlerObenPct");
  const unten = z("fuehlerUntenPct");
  return (
    <>
      <Titel>Speicher</Titel>
      <Formular>
        <ZahlFeld
          label="Inhalt"
          einheit="Liter"
          min={1}
          max={10000}
          wert={z("speicherLiter")}
          hinweis="steht auf dem Typenschild"
          onChange={o("speicherLiter")}
        />
        <ZahlFeld
          label="Wärme zählt ab"
          einheit="°C"
          min={0}
          max={60}
          wert={(s.speicherBezugC ?? 20) as number}
          onChange={o("speicherBezugC")}
        />
        {(s.fields?.length ?? 0) > 1 && (
          <>
            <ZahlFeld
              label="Höhe des oberen Fühlers"
              einheit="%"
              min={0}
              max={100}
              wert={oben}
              hinweis="0 ist der Boden, 100 der Deckel. Leer: beide Fühler zählen gleich"
              onChange={o("fuehlerObenPct")}
            />
            <ZahlFeld
              label="Höhe des unteren Fühlers"
              einheit="%"
              min={0}
              max={100}
              wert={unten}
              onChange={o("fuehlerUntenPct")}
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
function Warmwasser({ s, set, alle }: { s: Quelle; set: Setzen; alle: Quelle[] }) {
  const zaehler = alle.filter((q) => q.role === "brennstoff" && q.bsErzeuger === s.id);
  const art = wwArt(s);
  const a = WW_ARTEN.find(([v]) => v === art);
  const ueberModus = art === "wp" && (!s.wwArt || anbindung(s).startsWith("heishamon"));
  const nurWaerme = s.role !== "consumer";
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
        {a && !ueberModus && !nurWaerme && (
          <ZahlFeld
            label="Läuft ab"
            einheit="W"
            min={1}
            wert={(s.wwAbW ?? "") as number | ""}
            platzhalter={String(a[2])}
            hinweis="im Mittel einer Viertelstunde, über dem Verbrauch im Stillstand"
            onChange={(v) => set({ wwAbW: v === "" ? undefined : v })}
          />
        )}
      </Formular>
      {a && ["gas", "oel", "fernwaerme", "sonstig"].includes(art) && (
        <Haken
          an={s.wwAuchHeizung === true}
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
      {a && !ueberModus && (
        <p className="ui-neben">
          Misst ein Zähler die gelieferte Wärme, lege dafür unter „Messwerte“ ein Feld „Wärmezähler“ in kWh an.
        </p>
      )}
    </details>
  );
}

// Brennstoffzähler: Art, Messung und alles, was für Wärme, Kosten und CO₂ nötig ist.
function Brennstoff({ s, set, alle }: { s: Quelle; set: Setzen; alle: Quelle[] }) {
  const a = bsArt(s);
  const mess = (s.bsMessung as string) ?? "zaehler";
  const z = (f: string) => (s[f] ?? "") as number | "";
  const o = (f: string) => (v: number | "") => set({ [f]: v === "" ? undefined : v });
  const kessel = alle.filter(
    (q) =>
      (q.role === "consumer" && !q.subordinateOf && ["gas", "oel", "fernwaerme", "sonstig"].includes(wwArt(q))) ||
      q.id === s.bsErzeuger,
  );

  const k = alle.find((q) => q.id === s.bsErzeuger);
  const l = s.fields ?? [];
  const hi = l.findIndex((f) => f.zweck === "haupt");
  const feld = l[hi] as SourceField | undefined;
  const e = bsEinheit(s);
  const ausHa = istSystem(s.connection);
  const haupt = (p: Partial<SourceField>): SourceField[] =>
    hi < 0 ? l : l.map((f, i) => (i === hi ? { ...f, ...p } : f));
  const einheit = (v: string) => haupt({ unit: bsArt({ bsArt: v }).e });
  const mitMin = mess === "leistung" ? feld?.unit !== "W" : ["gas", "fluessiggas"].includes(a.v) && mess !== "laufzeit";
  const jaNein = l.flatMap((f, i) => (f.valueType === "bool" && f.jsonPath && i !== hi ? [{ f, i }] : []));
  return (
    <>
      <Titel>Brennstoff</Titel>
      <Formular>
        <WahlFeld
          label="Art"
          wert={a.v}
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
            ["zaehler", `Zähler in ${e}`],
            ...(a.vertrag ? [] : [["fuellstand", `Füllstand in ${a.e}`] as [string, string]]),
            ["hand", a.vertrag ? "Ablesen von Hand" : "Füllstand von Hand ablesen"],
            ["laufzeit", "Laufzeit des Kessels"],
            ...(a.v === "fernwaerme" ? [] : [["leistung", "Leistung des Brenners"] as [string, string]]),
          ]}
          onChange={(v) => {
            const neu = v === "leistung" ? { label: "Brenner", unit: "%" } : { label: "Zählerstand", unit: e };
            set({
              bsMessung: v,
              ...(!["zaehler", "fuellstand", "leistung"].includes(v)
                ? {}
                : hi < 0
                  ? { fields: [{ metric: "info" as const, jsonPath: "", ...neu, zweck: "haupt" as const }, ...l] }
                  : (v === "leistung") !== (mess === "leistung")
                    ? { fields: haupt({ ...neu, jsonPath: "", valueType: "number" }) }
                    : {}),
            });
          }}
        />
        {a.v === "gas" && mess === "zaehler" && (
          <WahlFeld
            label="Der Zähler zählt in"
            wert={e}
            optionen={[
              ["m³", "m³"],
              ["kWh", "kWh"],
            ]}
            hinweis={e === "kWh" ? "üblich bei Zählern in der Heizung" : undefined}
            onChange={(v) => set({ bsEinheit: v === "kWh" ? "kwh" : undefined, fields: haupt({ unit: v }) })}
          />
        )}
        <WahlFeld
          label="Kessel"
          wert={(s.bsErzeuger as string) ?? ""}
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
            wert={z("bsLeistungKw")}
            hinweis={
              mess === "laufzeit"
                ? "Brennstoffleistung im üblichen Betrieb"
                : "gilt bei 100 %, steht auf dem Typenschild als Wärmebelastung"
            }
            onChange={o("bsLeistungKw")}
          />
        )}
        {["gas", "fluessiggas"].includes(a.v) && !["laufzeit", "leistung"].includes(mess) && (
          <ZahlFeld
            label="Größte Leistung des Brenners"
            einheit="kW"
            min={0.1}
            wert={z("bsLeistungKw")}
            platzhalter="20"
            hinweis="für die Flamme in der Liveansicht"
            onChange={o("bsLeistungKw")}
          />
        )}
        {mitMin && (
          <ZahlFeld
            label="Kleinste Leistung des Brenners"
            einheit="kW"
            min={0.1}
            wert={z("bsMinKw")}
            hinweis={
              mess === "leistung"
                ? "steht im Datenblatt. Weniger rechnet FLUX nie, solange der Brenner läuft"
                : "steht im Datenblatt, für die Flamme in der Liveansicht"
            }
            onChange={o("bsMinKw")}
          />
        )}
        {a.kwh != null && (
          <ZahlFeld
            label={`Energie je ${a.e === "l" ? "Liter" : "Kilogramm"}`}
            einheit="kWh"
            min={0.1}
            wert={z("bsKwhJe")}
            platzhalter={String(a.kwh).replace(".", ",")}
            hinweis={
              a.v === "scheitholz"
                ? "trockenes Holz. Rechne Raummeter in Kilogramm um, das Gewicht hängt stark von Holzart und Trocknung ab"
                : a.v === "hackschnitzel"
                  ? "bei etwa 30 % Wasser, trockener ist es mehr"
                  : undefined
            }
            onChange={o("bsKwhJe")}
          />
        )}
        {a.v !== "fernwaerme" && (
          <ZahlFeld
            label="Nutzungsgrad"
            einheit="%"
            min={1}
            max={110}
            wert={z("bsNutzungsgrad")}
            platzhalter={String(a.grad)}
            hinweis="Anteil, der als Wärme ankommt. Mit einem Wärmezähler am Kessel nicht nötig"
            onChange={o("bsNutzungsgrad")}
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
                    ? l.map((f) => {
                        const { zweck, ...rest } = f;
                        return zweck === "wwBetrieb" ? rest : f;
                      })
                    : setzeZweck(l, Number(v), "wwBetrieb"),
              })
            }
          />
        )}
        <ZahlFeld
          label="Anteil für Warmwasser"
          einheit="%"
          min={0}
          max={100}
          wert={z("bsWwAnteil")}
          hinweis="leer: FLUX ermittelt ihn, soweit möglich"
          onChange={o("bsWwAnteil")}
        />
        <ZahlFeld
          label="CO₂"
          einheit="g/kWh"
          min={0}
          wert={z("bsCo2")}
          platzhalter={String(a.co2)}
          hinweis={a.v === "fernwaerme" ? "besser der Wert deines Versorgers" : undefined}
          onChange={o("bsCo2")}
        />
        <ZahlFeld
          label="Wartung und Schornsteinfeger"
          einheit="€ im Jahr"
          min={0}
          wert={z("bsWartungJahr")}
          onChange={o("bsWartungJahr")}
        />
      </Formular>
      {(l.some((f) => f.zweck === "modulation") || (mess === "leistung" && feld?.unit === "%")) && (
        <>
          <div>
            <Haken
              an={s.bsNullIstMin === true}
              onChange={(v) => set({ bsNullIstMin: v || undefined })}
              label="0 % Modulation heißt kleinste Stufe, nicht aus"
            />
          </div>
          {s.bsNullIstMin === true && !l.some((f) => f.zweck === "brenner") && (
            <Hinweisbox>
              Ordne noch einen Wert „Brenner an oder aus“ zu. Sonst erkennt FLUX nicht, ob der Brenner bei 0 % läuft.
            </Hinweisbox>
          )}
        </>
      )}
      {["gas", "fluessiggas"].includes(a.v) && (
        <div>
          <Haken
            an={s.bsBrennwert !== false}
            onChange={(v) => set({ bsBrennwert: v ? undefined : false })}
            label="Brennwertgerät, das Abgas kondensiert (für die Liveansicht)"
          />
        </div>
      )}
      {mitMin && Number(s.bsMinKw) > 0 && Number(s.bsMinKw) >= (Number(s.bsLeistungKw) || 20) && (
        <Hinweisbox>Die kleinste Leistung muss unter der größten liegen.</Hinweisbox>
      )}
      {mess === "laufzeit" && !k && (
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
          Der Messwert mit der Bedeutung „Verbrauch“ muss in {e} ankommen. Liefert das Gerät etwas anderes, etwa
          Impulse, Prozent oder MWh, rechnet der Faktor des Feldes um. Welche Werte Vorlauf, Rücklauf oder Warmwasser
          sind, wählst du {ausHa ? "oben" : "beim Feld unter „Bedeutung“"}. Daraus zeichnet FLUX die Liveansicht.
        </p>
      )}
      {mess === "leistung" && (
        <>
          <p className="ui-neben">
            Der Messwert mit der Bedeutung „Verbrauch“ ist hier die Leistung in W, die Modulation in % oder ein Zustand
            an und aus. FLUX schätzt daraus den Verbrauch. Ordne auch Vorlauf und Rücklauf zu, dann zeichnet FLUX die
            Liveansicht.
          </p>
          {feld?.unit !== "W" && !(Number(s.bsLeistungKw) > 0) && (
            <Hinweisbox>Ohne die Leistung des Brenners kann FLUX keinen Verbrauch berechnen.</Hinweisbox>
          )}
        </>
      )}
    </>
  );
}

// Feste Plätze für Werte aus einem anderen System. Jeder Platz legt die Bedeutung seines Werts fest.
function HaPlaetze({ s, set, plaetze }: { s: Quelle; set: Setzen; plaetze: Platz[] }) {
  const art = s.connection as SystemArt;
  return (
    <>
      <Titel>{`Werte aus ${SYSTEMNAME[art]}`}</Titel>
      <p className="ui-neben">Fülle aus, was dein Gerät liefert. Tippe einen Namen ein und wähle aus der Liste.</p>
      <Formular>
        {plaetze.map((p) => (
          <EntitaetFeld
            key={p.l}
            system={art}
            breit
            label={p.l}
            hinweis={p.tipp}
            wert={s.fields?.[platzIndex(s.fields, p)]?.jsonPath ?? ""}
            onChange={(id, e) => set({ fields: setzePlatz(s.fields ?? [], p, id, e) })}
            passt={(e) => {
              if (p.z === "standort") return e.domaene === "device_tracker";
              if (p.unit) {
                return (
                  [p.unit, ...(p.auch ?? [])].includes(e.einheit) || (p.unit === "Hz" && e.domaene === "binary_sensor")
                );
              }

              if (p.typ === "bool") return /^(on|off)$/.test(e.wert);
              return !e.einheit && e.domaene !== "device_tracker";
            }}
          />
        ))}
      </Formular>
    </>
  );
}

const ANDERE = SYSTEME.map((x) => [x, SYSTEMNAME[x]] as [string, string]);

function Anbindung({ s, set }: { s: Quelle; set: Setzen }) {
  const wp = s.deviceType === "heatpump";
  const art = anbindung(s);
  const ac = s.role === "acBattery";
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
              wert={s.modbusModel ?? "venus-v3"}
              optionen={[
                ["venus-v3", "Marstek Venus A, D, E (Gen 3)"],
                ["venus-e-v12", "Marstek Venus E (Gen 1, 2)"],
                ["anker-m1", "Anker Solix"],
              ]}
              onChange={(modbusModel) => set({ modbusModel })}
            />
          )}
          <TextFeld label="Adresse" wert={s.url} platzhalter="192.168.1.150" onChange={(url) => set({ url })} />
          {art === "udp" ? (
            <ZahlFeld
              label="UDP-Port"
              min={1}
              max={65535}
              wert={s.acUdpPort ?? 30000}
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
                wert={s.modbusPort ?? 502}
                onChange={(v) => {
                  if (v !== "") set({ modbusPort: v });
                }}
              />
              <ZahlFeld
                label="Geräte-ID"
                min={0}
                max={255}
                wert={s.modbusUnitId ?? 1}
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
            wert={s.url}
            platzhalter={art === "heishamon" ? "http://192.168.1.164/json" : "http://192.168.1.150/status"}
            onChange={(url) => set({ url })}
          />
          <WahlFeld
            label="Anmeldung"
            wert={s.authType ?? "none"}
            optionen={[
              ["none", "keine"],
              ["bearer", "Bearer-Token"],
            ]}
            onChange={(authType) => set({ authType })}
          />
          {s.authType === "bearer" && (
            <GeheimFeld label="Token" wert={s.bearerToken ?? ""} onChange={(bearerToken) => set({ bearerToken })} />
          )}
        </>
      )}
      {istSystem(art) && (
        <p className="ui-neben" style={{ gridColumn: "1 / -1", margin: 0 }}>
          FLUX liest die unten gewählten Werte. Die Verbindung steht oben unter „Andere Systeme“,{" "}
          <SystemLink art={art} />.
          {s.role === "grid" &&
            " Für die Regelung von Speichern muss der Zähler mindestens alle 30 Sekunden einen neuen Wert melden. Sicherer ist es, ihn direkt an FLUX anzubinden."}
        </p>
      )}
      {art === "mqtt" && (
        <>
          <TextFeld
            label="Topic"
            wert={s.mqttTopic ?? ""}
            platzhalter="tele/geraet/SENSOR"
            hinweis="Enthält die Nachricht nur eine Zahl, lautet der Pfad „value“."
            onChange={(mqttTopic) => set({ mqttTopic })}
          />
          <MqttZugang s={s} set={(p) => set({ ...p })} />
          {ac && (
            <WahlFeld
              label="Steuerung"
              wert={s.acModel === "zendure" ? "zendure" : ""}
              optionen={[
                ["", "keine, nur Anzeige"],
                ["zendure", "Zendure SolarFlow"],
              ]}
              onChange={(acModel) => set({ acModel })}
            />
          )}
          {ac && s.acModel === "zendure" && (
            <>
              <GeheimFeld
                label="App-Key von Zendure"
                wert={s.zendureAppKey ?? ""}
                onChange={(zendureAppKey) => set({ zendureAppKey })}
              />
              <TextFeld
                label="Seriennummer"
                wert={s.zendureSerial ?? ""}
                onChange={(zendureSerial) => set({ zendureSerial })}
              />
              <ZahlFeld
                label="Höchste Ladeleistung"
                einheit="W"
                min={0}
                wert={s.zendureMaxChargeW ?? 800}
                onChange={(v) => {
                  if (v !== "") set({ zendureMaxChargeW: v });
                }}
              />
              <ZahlFeld
                label="Höchste Entladeleistung"
                einheit="W"
                min={0}
                wert={s.zendureMaxDischargeW ?? 800}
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

export function QuellenDetail({
  s,
  set,
  alle,
  raeume,
  profile,
  geaendert,
  onWeg,
  fehler,
}: {
  fehler?: Erklaerung;
  s: Quelle;
  set: Setzen;
  alle: Quelle[];
  raeume: string[];
  profile: string[];
  geaendert: boolean;
  onWeg: () => void;
}) {
  const [test, setTest] = useState<Testergebnis>();
  const r = rolle(s.role);
  const wp = s.deviceType === "heatpump";
  const frei = freieAnbindung(s);
  const felder = freieFelder(s);
  const dienst = ["entsoe", "fuel", "pleosVehicle", "smgw"].includes(s.role);
  const plaetze = platzArt(s);
  const pruefen = async () => {
    setTest({ ok: false, laeuft: true });
    setTest((await sende("api/sources/test", { source: s })) as Testergebnis);
  };

  const quellen = (f: (q: Quelle) => boolean, leer: string, akt?: string): Array<[string, string]> => {
    const l = alle
      .filter((q) => q.id !== s.id && (q.id === akt || f(q)))
      .map((q) => [q.id, q.label] as [string, string]);
    return [
      ["", leer],
      ...l,
      ...(akt && !l.some(([v]) => v === akt) ? [[akt, "gelöschte Quelle"] as [string, string]] : []),
    ];
  };

  const links = s.extraLinks ?? [];
  const korr = s.powerCorrections ?? [];
  return (
    <>
      {!test && fehler && <Fehlerhinweis f={fehler} />}
      <Formular>
        <TextFeld label="Bezeichnung" breit wert={s.label} onChange={(label) => set({ label })} />
        <Feld label="Rolle">
          <select
            className="ui-eingabe"
            value={s.role}
            onChange={(e) => {
              set(rolleWechseln(s, e.target.value));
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
            {!ROLLEN.some((x) => x.v === s.role) && <option value={s.role}>{s.role}</option>}
          </select>
        </Feld>
        {s.role === "consumer" && (
          <WahlFeld
            label="Gerätetyp"
            wert={s.deviceType ?? "generic"}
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
        {r.raum && <RaumFeld wert={s.room} raeume={raeume} onChange={(room) => set({ room })} />}
        {s.role === "pv" && (
          <>
            <WahlFeld
              label="Speist ein"
              wert={s.pvTarget ?? "ac"}
              optionen={[
                ["ac", "ins Hausnetz (AC)"],
                ["dc", "in die Batterie (DC)"],
              ]}
              onChange={(pvTarget) => set({ pvTarget })}
            />
            <WahlFeld
              label="Energie aus"
              wert={s.energySource ?? "counter"}
              optionen={[
                ["counter", "Zählerstand (genau)"],
                ["integrated", "Leistung (gleichmäßiger)"],
              ]}
              hinweis="Leistung eignet sich, wenn der Zähler nur grob auflöst, etwa in 0,1 kWh."
              onChange={(energySource) => set({ energySource })}
            />
          </>
        )}
        {istEmu(s.role) && (
          <>
            <WahlFeld
              label="Lastprofil"
              wert={s.emuProfile ?? "H25"}
              optionen={[...new Set([...profile, s.emuProfile ?? "H25"])].map(
                (p) => [p, profileLabel(p)] as [string, string],
              )}
              onChange={(emuProfile) => set({ emuProfile })}
            />
            <ZahlFeld
              label="Jahresverbrauch"
              einheit="kWh"
              min={0}
              wert={s.jahresverbrauch ?? 3500}
              onChange={(v) => {
                if (v !== "") set({ jahresverbrauch: v });
              }}
            />
          </>
        )}
      </Formular>
      {r.info && <p className="ui-neben">{r.info}</p>}
      {s.role === "acBattery" && felder && (
        <p className="ui-neben">
          Eine negative Leistung bedeutet Einspeisung ins Haus, eine positive das Laden aus dem Netz.
        </p>
      )}

      {(frei || r.felder || r.mqtt) && <Titel>Verbindung</Titel>}
      {frei && <Anbindung s={s} set={set} />}
      {["evcc", "pleosVehicle"].includes(s.role) && (
        <Formular>
          <WahlFeld
            label="Anbindung"
            wert={istSystem(s.connection) ? s.connection : ""}
            optionen={[["", s.role === "evcc" ? "evcc" : "Pleos (Hyundai, Kia, Genesis)"], ...ANDERE]}
            onChange={(v) => {
              set({
                connection: istSystem(v) ? v : undefined,
                fields: [],
                ...(v && s.role === "pleosVehicle" ? { intervalSec: 60 } : {}),
              });

              setTest(undefined);
            }}
          />
        </Formular>
      )}
      {r.felder && (
        <Formular>
          {r.felder(s).map((e) => (
            <Eingabefeld key={e.f} e={e} s={s} set={set} />
          ))}
        </Formular>
      )}
      {s.role === "sauger" && <RoboterSuche s={s} set={set} alle={alle} />}
      {plaetze && <HaPlaetze s={s} set={set} plaetze={PLAETZE[plaetze]} />}
      {r.mqtt && <GeraeteBroker s={s} set={set} />}
      {(felder || r.test) && (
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
      {test && !test.ok && !test.laeuft && <Fehlerhinweis f={alsFehler(test)} />}
      {test?.ok && (test.fehlend?.length ?? 0) > 0 && (
        <Hinweisbox art="fehler">
          Das Gerät antwortet, aber zu {test.fehlend!.length === 1 ? "diesem Messwert" : "diesen Messwerten"} war nichts
          dabei: <b>{test.fehlend!.join(", ")}</b>.{" "}
          {istSystem(s.connection)
            ? "Wähle den Wert neu aus."
            : "Prüfe unten den JSON-Pfad, auch Groß- und Kleinschreibung."}
        </Hinweisbox>
      )}
      {dienst && <Dienststatus s={s} geaendert={geaendert} />}

      {s.role === "dcBattery" && (
        <>
          <Titel>Verknüpfte Quellen</Titel>
          <Formular>
            <WahlFeld
              label="Ladung aus PV"
              wert={s.dcLinkedPv ?? ""}
              optionen={quellen((q) => q.role === "pv", "keine", s.dcLinkedPv)}
              onChange={(v) => set({ dcLinkedPv: v || undefined })}
            />
            <WahlFeld
              label="Entladung"
              wert={s.dcLinkedBatteryOut ?? ""}
              optionen={quellen((q) => q.role === "batteryOut", "keine", s.dcLinkedBatteryOut)}
              onChange={(v) => set({ dcLinkedBatteryOut: v || undefined })}
            />
            <WahlFeld
              label="AC-Ladegerät"
              wert={s.dcLinkedCharger ?? ""}
              optionen={quellen((q) => q.role === "batteryIn", "keines", s.dcLinkedCharger)}
              onChange={(v) => set({ dcLinkedCharger: v || undefined })}
            />
          </Formular>
        </>
      )}
      {s.role === "brennstoff" && <Brennstoff s={s} set={set} alle={alle} />}
      {s.role === "waterTank" && <Tank s={s} set={set} />}
      {wp && <Waermepumpe s={s} set={set} />}
      {s.role === "ccuHub" && <FuehlerOrte s={s} set={set} />}
      {felder && (
        <>
          <Titel>{plaetze ? "Alle Messwerte" : "Messwerte"}</Titel>
          <Felder s={s} set={set} test={test} />
        </>
      )}

      {!istSystem(s.connection) && (s.haZusatz?.length ?? 0) > 0 && (
        <>
          <Titel>Ergänzt aus anderen Systemen</Titel>
          <p className="ui-neben">
            Diese Werte liefert nicht das Gerät selbst. Zugeordnet werden sie unter{" "}
            <a href="#/anlage">Gebäude & Anlagen</a>.
          </p>
          {s.haZusatz!.map((x, i) => (
            <div key={x.jsonPath + i} className="ui-wahlzeile">
              <div>
                <b>{x.label}</b>
                <div className="ui-neben">
                  {SYSTEMNAME[x.system ?? "homeassistant"]}, {x.jsonPath}
                </div>
              </div>
              <button
                type="button"
                className="ui-btn"
                onClick={() => set({ haZusatz: s.haZusatz!.filter((_, k) => k !== i) })}
              >
                Entfernen
              </button>
            </div>
          ))}
        </>
      )}

      {(s.role === "consumer" || (s.fields ?? []).some((x) => x.metric === "heatTotal")) &&
        s.deviceType !== "car" &&
        !s.subordinateOf && <Warmwasser s={s} set={set} alle={alle} />}

      {(r.aufzeichnen || wp || s.role === "ccuHub" || s.role === "pleosVehicle") && (
        <details className="qu-mehr">
          <summary>
            Aufzeichnen{(s.persistLabels ?? []).length > 0 ? ` (${s.persistLabels!.length} gewählt)` : ""}
          </summary>
          <Aufzeichnung
            key={s.role}
            s={s}
            set={set}
            leistung={!!r.aufzeichnen && (!!r.leistungImmer || !!s.powerSourceId)}
          />
        </details>
      )}

      {(darfVerknuepfen(s) || (s.role === "consumer" && felder)) && (
        <details className="qu-mehr" open={!!s.powerSourceId || !!s.subordinateOf || korr.length > 0 || undefined}>
          <summary>Leistung aus anderen Quellen</summary>
          {s.subordinateOf ? (
            <p>
              Diese Quelle liefert die Leistung für „
              {alle.find((q) => q.id === s.subordinateOf)?.label ?? s.subordinateOf}“ und zählt deshalb nicht als
              eigenes Gerät.
            </p>
          ) : (
            darfVerknuepfen(s) && (
              <>
                <Formular>
                  <WahlFeld
                    label="Leistung kommt von"
                    breit
                    wert={s.powerSourceId ?? ""}
                    optionen={quellen((q) => !q.powerSourceId, "dieser Quelle selbst", s.powerSourceId)}
                    onChange={(v) => set({ powerSourceId: v || undefined })}
                  />
                </Formular>
                <p className="ui-neben">
                  Für Geräte, deren Verbrauch ein eigener Zähler misst, etwa eine Wärmepumpe mit Shelly. Der Zähler
                  zählt dann nicht mehr als eigenes Gerät.
                </p>
              </>
            )
          )}
          {s.role === "consumer" && felder && (
            <>
              <Titel>Andere Verbraucher abziehen oder dazurechnen</Titel>
              {korr.map((k, i) => {
                const ed = (p: Partial<typeof k>) =>
                  set({ powerCorrections: korr.map((x, j) => (j === i ? { ...x, ...p } : x)) });

                return (
                  <div key={i} className="ui-reihe qu-zeile">
                    <select
                      className="ui-auswahl"
                      aria-label="Rechenart"
                      value={k.sign}
                      onChange={(e) => ed({ sign: e.target.value as "+" | "-" })}
                    >
                      <option value="+">plus</option>
                      <option value="-">minus</option>
                    </select>
                    <select
                      className="ui-auswahl"
                      style={{ flex: "1 1 160px" }}
                      aria-label="Quelle"
                      value={k.sourceId}
                      onChange={(e) => ed({ sourceId: e.target.value })}
                    >
                      {quellen(() => true, "Quelle wählen", k.sourceId).map(([v, l]) => (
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
      )}

      {!r.geraet && !istEmu(s.role) && istSystem(s.connection) ? (
        <Formular>
          <EntitaetFeld
            system={s.connection}
            label="Schalter"
            breit
            wert={s.haSchalter ?? ""}
            schalter
            hinweis="leer lassen, wenn FLUX nicht schalten soll"
            onChange={(haSchalter) => set({ haSchalter: haSchalter || undefined, switchable: !!haSchalter })}
          />
        </Formular>
      ) : (
        !r.geraet &&
        !istEmu(s.role) && (
          <Haken
            an={!!s.switchable}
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

      <details className="qu-mehr">
        <summary>Darstellung, Abfrage und Links</summary>
        <div className="ui-zwischen">Symbol</div>
        <IconPicker
          value={s.icon ?? ""}
          onChange={(icon) => set({ icon })}
          defaultIcon={effectiveIcon({ role: s.role, deviceType: s.deviceType })}
        />
        {hatIntervall(s) && (
          <div style={{ marginTop: 10 }}>
            <Formular eng>
              <ZahlFeld
                label="Abfrage alle"
                einheit="s"
                min={2}
                wert={s.intervalSec}
                onChange={(v) => {
                  if (v !== "") set({ intervalSec: v });
                }}
              />
              {!istEmu(s.role) && (
                <ZahlFeld
                  label="Höchstens warten"
                  einheit="ms"
                  min={200}
                  wert={s.timeoutMs}
                  onChange={(v) => {
                    if (v !== "") set({ timeoutMs: v });
                  }}
                />
              )}
            </Formular>
          </div>
        )}
        <div className="ui-zwischen">Links, zum Beispiel zur Oberfläche des Geräts</div>
        {links.map((x, i) => {
          const ed = (p: Partial<typeof x>) => set({ extraLinks: links.map((y, j) => (j === i ? { ...y, ...p } : y)) });
          return (
            <div key={i} className="ui-reihe qu-zeile">
              <input
                className="ui-eingabe"
                aria-label="Bezeichnung des Links"
                placeholder="Bezeichnung"
                value={x.label}
                onChange={(e) => ed({ label: e.target.value })}
              />
              <input
                className="ui-eingabe"
                style={{ flex: "2 1 180px" }}
                aria-label="Adresse des Links"
                placeholder="http://192.168.1.150"
                inputMode="url"
                value={x.url}
                onChange={(e) => ed({ url: e.target.value })}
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
        <button
          type="button"
          className="ui-btn"
          onClick={() => set({ extraLinks: [...links, { url: "", label: "" }] })}
        >
          Link hinzufügen
        </button>
        <p className="ui-neben">
          Kennung dieser Quelle in Meldungen: <code style={{ userSelect: "all" }}>{s.id}</code>
        </p>
      </details>
      <button type="button" className="ui-btn gefahr" style={{ marginTop: 14 }} onClick={onWeg}>
        Quelle löschen
      </button>
    </>
  );
}
