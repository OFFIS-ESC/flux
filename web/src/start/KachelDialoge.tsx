// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Dialoge der Übersicht: Kachel hinzufügen und Szenen bearbeiten.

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
import type { GeraeteStand } from "../haus/geraeteStand";
import { useState } from "react";
import { buildItems } from "../rahmen/Menu";
import { darfSeite } from "../rahmen/rechte";
import { Dialog } from "./KachelTeile";
import type { OverviewTile, RunningRule, SceneAction, SwitchableSrc } from "./kachelTypen";
import { Umschalter, Symbol } from "../ui/Bausteine";
import { Formular, TextFeld, WahlFeld } from "../ui/Formular";

// Liste aller FLUX-Seiten (route + Label) für die Link-Kachel-Auswahl. Nutzt den
// zentralen Menü-Aufbau im "alle"-Modus, damit auch geräteabhängige Seiten dabei
// sind – so ist die Auswahl automatisch vollständig, wenn neue Seiten hinzukommen.
function menuSeitenListe(): Array<{ route: string; label: string }> {
  const out: Array<{ route: string; label: string }> = [{ route: "", label: "Übersicht" }];
  // Baum rekursiv durchlaufen: jedes Blatt (= Seite) mit vorangestelltem
  // Gruppenpfad aufnehmen, damit auch tief verschachtelte Seiten auswählbar sind.
  const walk = (nodes: Array<{ id: string; label: string; children?: any[] }>, pfad: string) => {
    for (const n of nodes) {
      if (n.children && n.children.length) {
        walk(n.children, pfad ? `${pfad}: ${n.label}` : n.label);
      } else if (n.id && darfSeite(n.id)) {
        out.push({ route: n.id, label: pfad ? `${pfad}: ${n.label}` : n.label });
      }
    }
  };

  walk(buildItems(null), "");
  return out;
}

type Wahl = Array<[string, string]>;

interface Geraete {
  switchables: SwitchableSrc[];
  hueDevs: HueGeraet[];
  ccuDevs: HomematicWert[];
  alarmQuellen: Array<{ id: string; modus: string }>;
}

const mitRaum = (d: { room?: string; name: string }) => `${d.room ? `${d.room}: ` : ""}${d.name}`;
const quellen = (l: Array<{ sourceId: string; label?: string }>): Wahl => l.map((d) => [d.sourceId, d.label ?? ""]);

// Dialog zum Hinzufügen einer Kachel. Typen erscheinen nur, wenn passende Ziele
// existieren (z. B. Hue nur bei vorhandenen Hue-Leuchten).
export function KachelHinzufuegen({
  rules,
  switchables,
  hueDevs,
  ccuDevs,
  alarmQuellen,
  klimaDevs,
  geraete,
  valloxDevs,
  prusaDevs,
  airDevs,
  evccDevs,
  fuelDevs,
  brennstoff,
  auftraege,
  wps,
  onAdd,
  onClose,
}: Geraete & {
  rules: RunningRule[];
  klimaDevs: Klimaanlage[];
  geraete: GeraeteStand[];
  valloxDevs: Lueftung[];
  prusaDevs: DruckerStand[];
  airDevs: Luftsensor[];
  evccDevs: Wallbox[];
  fuelDevs: Tankstelle[];
  brennstoff: Array<{ id: string; label: string }>;
  auftraege: Array<{ id: string; name: string }>;
  wps: Array<{ id: string; label: string }>;
  onAdd: (t: OverviewTile) => void;
  onClose: () => void;
}) {
  const hueLampen = hueDevs.filter((d) => d.kind === "light");
  const hmSchaltbar = ccuDevs.filter((d) => d.schaltbar);
  // Sensor-Geräte (Temperatur/Feuchte) einmalig je Gerät für die Kachelauswahl.
  const proGeraet = new Map<string, HomematicWert>();
  for (const d of ccuDevs) {
    if (d.datapoint !== "actualTemperature" && d.datapoint !== "humidity") continue;
    const devId = String(d.id).split(":")[0];
    // Den actualTemperature-Datenpunkt bevorzugen (stabile iseId für die Kachel).
    if (!proGeraet.has(devId) || d.datapoint === "actualTemperature") proGeraet.set(devId, d);
  }

  const hmSensoren = [...proGeraet.values()];

  // Je Typ: Bezeichnung, Beschriftung der Auswahl und mögliche Ziele.
  const ziele: Record<string, { l: string; feld: string; wahl: Wahl }> = {
    rule: { l: "Automatisierungsregel", feld: "Regel", wahl: rules.map((r) => [r.id, r.name]) },
    shelly: { l: "Schalter (Shelly, Tasmota)", feld: "Schalter", wahl: switchables.map((s) => [s.id, s.label]) },
    hue: { l: "Leuchte", feld: "Leuchte", wahl: hueLampen.map((d) => [d.serviceId, mitRaum(d)]) },
    hmGroup: {
      l: "Schalter, Rollladen oder Sensor im Haus",
      feld: "Gerät oder Gruppe",
      wahl: [
        ...hmSchaltbar.map((d): [string, string] => [d.id, `${d.istGruppe ? "Gruppe: " : ""}${mitRaum(d)}`]),
        ...hmSensoren.map((d): [string, string] => [d.id, `Sensor: ${d.room || d.name}`]),
      ],
    },
    alarm: {
      l: "Homematic Alarmanlage",
      feld: "Alarmanlage",
      wahl: alarmQuellen.map((a) => [a.id, `Alarmanlage (${a.modus})`]),
    },
    klima: { l: "Klimaanlage", feld: "Klimaanlage", wahl: quellen(klimaDevs) },
    geraet: {
      l: "Weiteres Gerät",
      feld: "Gerät",
      wahl: geraete.map((g): [string, string] => [g.sourceId, g.label]),
    },
    vallox: { l: "Lüftungsanlage", feld: "Lüftungsanlage", wahl: quellen(valloxDevs) },
    prusa: { l: "3D-Drucker (Prusa)", feld: "3D-Drucker", wahl: quellen(prusaDevs) },
    sauger: {
      l: "Saugroboter (Reinigungsauftrag)",
      feld: "Auftrag",
      wahl: auftraege.map((a): [string, string] => [a.id, a.name]),
    },
    evcc: { l: "Elektroauto", feld: "Elektroauto", wahl: quellen(evccDevs) },
    fuel: { l: "Spritpreis (Tankstelle)", feld: "Tankstelle", wahl: quellen(fuelDevs) },
    brennstoff: {
      l: "Brennstoff (Gas, Öl, Pellets, Fernwärme)",
      feld: "Zähler",
      wahl: brennstoff.map((b): [string, string] => [b.id, b.label]),
    },
    airSensor: { l: "Luftsensor", feld: "Luftsensor", wahl: quellen(airDevs) },
    wp: {
      l: "Wärmepumpe (Zustand)",
      feld: "Wärmepumpe",
      wahl: wps.length > 1 ? wps.map((w): [string, string] => [w.id, w.label]) : [],
    },
  };

  const typen: Wahl = Object.entries(ziele)
    .filter(([, z]) => z.wahl.length > 0)
    .map(([v, z]) => [v, z.l]);
  if (wps.length === 1) typen.push(["wp", "Wärmepumpe (Zustand)"]);
  typen.push(["urlaub", "Urlaubsmodus"], ["scene", "Szene (mehrere Aktionen)"], ["link", "Link (Seite oder Adresse)"]);

  const [typ, setTyp] = useState<string>(typen[0][0]);
  const [ziel, setZiel] = useState("");
  const [sceneName, setSceneName] = useState("Neue Szene");
  const [linkZielart, setLinkZielart] = useState<"route" | "url">("route");
  const [linkRoute, setLinkRoute] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [linkLabel, setLinkLabel] = useState("");
  const [fuelSorte, setFuelSorte] = useState<"e5" | "e10" | "diesel">("e10");
  const menuSeiten = menuSeitenListe();

  function add() {
    const id = `tile_${typ}_${Date.now()}`;
    if (typ === "wp" || typ === "urlaub") {
      onAdd({ id, typ, ...(ziel ? { sourceId: ziel } : {}) });
    } else if (typ === "scene") {
      onAdd({ id, typ, name: sceneName.slice(0, 60), actions: [] });
    } else if (typ === "link") {
      if (linkZielart === "url") {
        if (linkUrl.trim()) onAdd({ id, typ, linkUrl: linkUrl.trim(), linkLabel: linkLabel.trim() || linkUrl.trim() });
      } else {
        onAdd({
          id,
          typ,
          linkRoute,
          linkLabel: linkLabel.trim() || menuSeiten.find((s) => s.route === linkRoute)?.label || "Seite",
        });
      }
    } else if (!ziel) {
      return;
    } else if (typ === "rule") {
      onAdd({ id, typ, ruleId: ziel });
    } else if (typ === "hue") {
      onAdd({ id, typ, sourceId: hueLampen.find((x) => x.serviceId === ziel)?.sourceId, serviceId: ziel });
    } else if (typ === "hmGroup") {
      onAdd({
        id,
        typ,
        sourceId: (hmSchaltbar.find((x) => x.id === ziel) || hmSensoren.find((x) => x.id === ziel))?.sourceId,
        iseId: ziel,
      });
    } else if (typ === "sauger") {
      onAdd({ id, typ, auftrag: ziel });
    } else if (typ === "fuel") {
      onAdd({ id, typ, sourceId: ziel, fuelSorte });
    } else {
      onAdd({ id, typ: typ as OverviewTile["typ"], sourceId: ziel });
    }
  }

  const zielart = ziele[typ];
  const gueltig = zielart
    ? !!ziel
    : typ === "link"
      ? linkZielart === "url"
        ? linkUrl.trim() !== ""
        : linkRoute !== "" || linkLabel.trim() !== ""
      : true;

  return (
    <Dialog
      titel="Kachel hinzufügen"
      onZu={onClose}
      fuss={
        <>
          <button type="button" className="ui-btn" onClick={onClose}>
            Abbrechen
          </button>
          <button type="button" className="ui-btn haupt" onClick={add} disabled={!gueltig}>
            Hinzufügen
          </button>
        </>
      }
    >
      <Formular>
        <WahlFeld
          label="Art der Kachel"
          breit
          wert={typ}
          onChange={(v) => {
            setTyp(v);
            setZiel("");
          }}
          optionen={typen}
        />
        {zielart && (
          <WahlFeld
            label={zielart.feld}
            breit
            wert={ziel}
            onChange={setZiel}
            optionen={[["", "Bitte wählen"], ...zielart.wahl]}
          />
        )}
        {typ === "fuel" && (
          <WahlFeld
            label="Spritsorte"
            breit
            wert={fuelSorte}
            onChange={setFuelSorte}
            optionen={[
              ["e5", "Super E5"],
              ["e10", "Super E10"],
              ["diesel", "Diesel"],
            ]}
          />
        )}
        {typ === "scene" && (
          <TextFeld
            label="Name der Szene"
            breit
            wert={sceneName}
            onChange={setSceneName}
            hinweis="Die Aktionen legst du danach über das Stiftsymbol der Kachel fest."
          />
        )}
        {typ === "link" && (
          <>
            <WahlFeld
              label="Ziel"
              breit
              wert={linkZielart}
              onChange={setLinkZielart}
              optionen={[
                ["route", "Seite in FLUX"],
                ["url", "Adresse im Internet oder Heimnetz"],
              ]}
            />
            {linkZielart === "route" ? (
              <WahlFeld
                label="Seite"
                breit
                wert={linkRoute}
                onChange={setLinkRoute}
                optionen={[
                  ["", "Bitte wählen"],
                  ...menuSeiten.filter((s) => s.route !== "").map((s): [string, string] => [s.route, s.label]),
                ]}
              />
            ) : (
              <TextFeld label="Adresse" breit wert={linkUrl} platzhalter="https://…" onChange={setLinkUrl} />
            )}
            <TextFeld
              label="Beschriftung (freiwillig)"
              breit
              wert={linkLabel}
              platzhalter="Name der Kachel"
              onChange={setLinkLabel}
            />
          </>
        )}
      </Formular>
      {typ === "urlaub" && (
        <p className="ui-neben">
          Schaltet den Urlaubsmodus ein und aus. Beim Einschalten fragt die Kachel nach dem letzten Tag.
        </p>
      )}
      {typ === "wp" && (
        <p className="ui-neben">
          Zeigt Betriebsart, Wärmeleistung, Stromaufnahme sowie Vor- und Rücklauftemperatur. Geschaltet wird damit
          nichts.
        </p>
      )}
    </Dialog>
  );
}

// Editor zum Zusammenstellen der Aktionen einer Szene.
export function SzenenEditor({
  tile,
  switchables,
  hueDevs,
  ccuDevs,
  alarmQuellen,
  onSave,
  onClose,
}: Geraete & {
  tile: OverviewTile;
  onSave: (actions: SceneAction[], name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(tile.name || "Szene");
  const [actions, setActions] = useState<SceneAction[]>(tile.actions ?? []);
  const hueLampen = hueDevs.filter((d) => d.kind === "light");
  const hmSchaltbar = ccuDevs.filter((d) => d.schaltbar);
  const arten: Wahl = [];
  if (switchables.length) arten.push(["shelly", "Schalter"]);
  if (hueLampen.length) arten.push(["hue", "Leuchte"]);
  if (hmSchaltbar.length) arten.push(["hmGroup", "Homematic"]);
  if (alarmQuellen.length) arten.push(["alarm", "Alarmanlage"]);
  // Neue Aktion
  const [art, setArt] = useState(arten[0]?.[0] ?? "shelly");
  const [ziel, setZiel] = useState("");
  const rollladen = art === "hmGroup" && hmSchaltbar.find((x) => x.id === ziel)?.kind === "shutter";
  const zustaende: Wahl =
    art === "alarm"
      ? [
          ["unscharf", "Unscharf"],
          ["anwesenheit", "Anwesenheit"],
          ["vollschutz", "Vollschutz"],
        ]
      : rollladen
        ? [
            ["up", "Hoch"],
            ["stop", "Stopp"],
            ["down", "Runter"],
          ]
        : [
            ["on", "Ein"],
            ["off", "Aus"],
          ];

  const [gewaehlt, setZustand] = useState("on");
  // Passt der gewählte Zustand nicht zur Art, gilt der erste mögliche.
  const zustand = zustaende.some(([v]) => v === gewaehlt) ? gewaehlt : zustaende[0][0];
  const ziele: Wahl =
    art === "shelly"
      ? switchables.map((s) => [s.id, s.label])
      : art === "hue"
        ? hueLampen.map((d) => [d.serviceId, mitRaum(d)])
        : art === "hmGroup"
          ? hmSchaltbar.map((d) => [d.id, `${d.istGruppe ? "Gruppe: " : ""}${d.name}`])
          : [];

  function hinzufuegen() {
    if (art !== "alarm" && !ziel) return;
    const aktion: SceneAction =
      art === "shelly"
        ? { art, sourceId: ziel, on: zustand === "on" }
        : art === "hue"
          ? {
              art,
              sourceId: hueLampen.find((x) => x.serviceId === ziel)?.sourceId,
              serviceId: ziel,
              on: zustand === "on",
            }
          : art === "hmGroup"
            ? {
                art,
                sourceId: hmSchaltbar.find((x) => x.id === ziel)?.sourceId,
                iseId: ziel,
                ...(rollladen ? { shutter: zustand as SceneAction["shutter"] } : { on: zustand === "on" }),
              }
            : { art: "alarm", sourceId: alarmQuellen[0]?.id, alarmModus: zustand };

    setActions([...actions, aktion]);
    setZiel("");
  }

  const wer = (a: SceneAction) => {
    if (a.art === "shelly") return switchables.find((x) => x.id === a.sourceId)?.label ?? a.sourceId;
    if (a.art === "hue") return hueLampen.find((x) => x.serviceId === a.serviceId)?.name ?? "Leuchte";
    if (a.art === "hmGroup") return hmSchaltbar.find((x) => x.id === a.iseId)?.name ?? "Homematic";
    return "Alarmanlage";
  };

  const was = (a: SceneAction) => {
    if (a.art === "alarm") return a.alarmModus;
    if (a.shutter) return { up: "hoch", down: "runter", stop: "stopp" }[a.shutter];
    if (a.on) return "ein";
    return "aus";
  };

  return (
    <Dialog
      titel="Szene bearbeiten"
      onZu={onClose}
      fuss={
        <>
          <button type="button" className="ui-btn" onClick={onClose}>
            Abbrechen
          </button>
          <button type="button" className="ui-btn haupt" onClick={() => onSave(actions, name.slice(0, 60))}>
            Speichern
          </button>
        </>
      }
    >
      <TextFeld label="Name" wert={name} onChange={setName} />
      <h4>Aktionen</h4>
      {actions.length === 0 && <p className="ui-neben">Noch keine Aktionen.</p>}
      {actions.length > 0 && (
        <ul className="kt-aktionen">
          {actions.map((aktion, i) => (
            <li key={i}>
              <span>{wer(aktion)}</span>
              <b>{was(aktion)}</b>
              <button
                type="button"
                className="ui-iconbtn ui-iconbtn-klein"
                aria-label={`Aktion ${wer(aktion)} entfernen`}
                onClick={() => setActions(actions.filter((_, n) => n !== i))}
              >
                <Symbol name="schliessen" groesse={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {arten.length > 0 && (
        <>
          <h4>Neue Aktion</h4>
          <Formular>
            <WahlFeld
              label="Art"
              breit
              wert={art}
              onChange={(v) => {
                setArt(v);
                setZiel("");
              }}
              optionen={arten}
            />
            {art !== "alarm" && (
              <WahlFeld
                label="Gerät"
                breit
                wert={ziel}
                onChange={setZiel}
                optionen={[["", "Bitte wählen"], ...ziele]}
              />
            )}
          </Formular>
          <div className="kt-neu">
            <Umschalter
              label="Zustand"
              wert={zustand}
              onChange={setZustand}
              optionen={zustaende.map(([v, l]) => ({ v, l }))}
            />
            <button type="button" className="ui-btn" disabled={art !== "alarm" && !ziel} onClick={hinzufuegen}>
              <Symbol name="plus" groesse={16} />
              Aktion
            </button>
          </div>
        </>
      )}
    </Dialog>
  );
}
