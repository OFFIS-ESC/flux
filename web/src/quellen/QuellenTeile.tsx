// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Teile des Quellen-Editors: Auswahl der aufzuzeichnenden Messwerte, Felder mit
// JSON-Pfad, Pumpenkennlinie und der Abrufstatus einzelner Dienste.

import { istSystem, rechnung, WERTNAME, type SystemArt } from "../../../server/src/gemeinsam/systeme/ausdruck";
import { useEffect, useMemo, useState } from "react";
import { zahlText } from "../ui/chartUtils";
import { Hinweisbox, Klappzeile, Werteliste } from "../ui/Bausteine";
import { Formular, Haken, TextFeld, WahlFeld, ZahlFeld } from "../ui/Formular";
import {
  GROESSEN,
  bsArt,
  leeresFeld,
  setzeZweck,
  zuordnungFehlt,
  zweckeFuer,
  type Quelle,
  type SourceField,
  type Zweck,
} from "./quellenModell";
import { EntitaetFeld, type Entitaet } from "../systeme/HaEntitaet";
import { sende } from "../rahmen/server";

const vor = (ms?: number | null) => {
  if (!ms) return "noch nie";
  const m = Math.round((Date.now() - ms) / 60000);
  return m < 1 ? "gerade eben" : m < 60 ? `vor ${m} min` : `vor ${Math.round(m / 60)} h`;
};

// ---- Auswahl aus einer langen Liste, mit Suche -----------------------------
export interface Punktwahl {
  id: string;
  l: string;
  h?: string;
  gruppe?: string;
  fest?: boolean;
}

// Messwerte zum Aufzeichnen ankreuzen.
export function MesswertAuswahl({
  liste,
  gewaehlt,
  onChange,
  leer,
}: {
  liste: Punktwahl[] | null;
  gewaehlt: string[];
  onChange: (l: string[]) => void;
  leer: string;
}) {
  const [suche, setSuche] = useState("");
  const [nur, setNur] = useState(false);
  if (!liste) return <div className="ui-leer">Messwerte werden geladen …</div>;
  // Gewählte Werte, die gerade nicht geliefert werden, bleiben sichtbar.
  const fremd = gewaehlt
    .filter((g) => !liste.some((p) => p.id === g))
    .map((g) => ({ id: g, l: g, h: "wird zurzeit nicht geliefert" }));
  const alle: Punktwahl[] = [...liste, ...fremd];
  if (!alle.length) return <div className="ui-neben">{leer}</div>;
  const suchtext = suche.trim().toLowerCase();
  const istGewaehlt = (p: Punktwahl) => !!p.fest || gewaehlt.includes(p.id);
  const sicht = alle.filter(
    (p) => (!suchtext || `${p.l} ${p.h ?? ""} ${p.id}`.toLowerCase().includes(suchtext)) && (!nur || istGewaehlt(p)),
  );
  const gruppen = [...new Set(sicht.map((p) => p.gruppe ?? ""))];
  return (
    <>
      {alle.length > 12 && (
        <div className="ui-reihe" style={{ marginBottom: 6 }}>
          <input
            type="search"
            className="ui-eingabe"
            style={{ flex: "1 1 180px" }}
            aria-label="Messwert suchen"
            placeholder="Suchen"
            value={suche}
            onChange={(e) => setSuche(e.target.value)}
          />
          <Haken aktiv={nur} label="nur gewählte" onChange={setNur} />
        </div>
      )}
      <div className="qu-auswahl">
        {gruppen.map((gruppe) => (
          <div key={gruppe}>
            {gruppe && <div className="ui-zwischen">{gruppe}</div>}
            <div className="qu-auswahl-gruppe">
              {sicht
                .filter((p) => (p.gruppe ?? "") === gruppe)
                .map((punktwahl) => (
                  <Haken
                    key={punktwahl.id}
                    aktiv={istGewaehlt(punktwahl)}
                    disabled={punktwahl.fest}
                    onChange={(v) =>
                      onChange(v ? [...gewaehlt, punktwahl.id] : gewaehlt.filter((x) => x !== punktwahl.id))
                    }
                    label={
                      <>
                        {punktwahl.l}
                        {(punktwahl.h || punktwahl.fest) && (
                          <span className="ui-neben" style={{ display: "block" }}>
                            {[punktwahl.h, punktwahl.fest && "immer dabei"].filter(Boolean).join(", ")}
                          </span>
                        )}
                      </>
                    }
                  />
                ))}
            </div>
          </div>
        ))}
        {sicht.length === 0 && <div className="ui-neben">Kein Treffer.</div>}
      </div>
    </>
  );
}

const HCU: Record<string, string> = {
  temperature: "Temperaturen",
  humidity: "Luftfeuchte",
  contact: "Türen und Fenster",
  motion: "Bewegung",
  shutter: "Rollläden",
  dimmer: "Dimmer",
  switch: "Schalter",
  climate: "Heizung",
  valve: "Heizkörperventile",
};

const AUTO: Punktwahl[] = [
  ["Ladestand", "Ladestand in %"],
  ["Reichweite", "Reichweite"],
  ["Kilometerstand", "Kilometerstand"],
  ["Ladeziel", "Ladeziel"],
  ["Ladezeit", "Ladezeit bis voll"],
  ["Innentemperatur", "Innentemperatur"],
  ["12-V-Batterie", "12-V-Batterie"],
].map(([id, l]) => ({ id, l }));

// Welche Werte dieser Quelle dauerhaft gespeichert werden.
export function Aufzeichnung({
  quelle,
  set,
  leistung,
}: {
  quelle: Quelle;
  set: (p: Partial<Quelle>) => void;
  leistung: boolean;
}) {
  const [liste, setListe] = useState<Punktwahl[] | null>(quelle.role === "pleosVehicle" ? AUTO : null);
  useEffect(() => {
    if (quelle.role === "pleosVehicle") return;
    const url =
      quelle.role === "ccuHub" ? "api/ccu/devices" : `api/source/datapoints?sourceId=${encodeURIComponent(quelle.id)}`;
    let abgebrochen = false;
    fetch(url)
      .then((r) => r.json())
      .then((daten) => {
        if (!abgebrochen) {
          setListe(
            quelle.role === "ccuHub"
              ? (daten.devices ?? [])
                  .filter((d: any) => d.sourceId === quelle.id && HCU[d.kind])
                  .sort((a: any, b: any) => Object.keys(HCU).indexOf(a.kind) - Object.keys(HCU).indexOf(b.kind))
                  .map((d: any) => ({
                    id: d.id,
                    l: `${d.name}${d.einheit ? ` in ${d.einheit}` : ""}`,
                    h: [d.room, d.datapoint].filter(Boolean).join(", "),
                    gruppe: HCU[d.kind],
                  }))
              : (daten.labels ?? []).map((l: string) => ({ id: l, l })),
          );
        }
      })
      .catch(() => {
        if (!abgebrochen) setListe([]);
      });

    return () => {
      abgebrochen = true;
    };
  }, [quelle.id, quelle.role]);

  return (
    <>
      <p className="ui-neben">Gewählte Messwerte werden mit Zeitstempel gespeichert und stehen als Verlauf bereit.</p>
      {quelle.role === "pleosVehicle" && (
        <Haken
          aktiv={quelle.pleosPersistPos === true}
          label="Standorte, für die Karte mit den Fahrten"
          onChange={(pleosPersistPos) => set({ pleosPersistPos })}
        />
      )}
      <MesswertAuswahl
        liste={liste}
        gewaehlt={quelle.persistLabels ?? []}
        onChange={(persistLabels) => set({ persistLabels })}
        leer="Noch keine Messwerte empfangen. Speichere die Quelle, kurz danach erscheint die Auswahl."
      />
      {leistung && (
        <Haken
          aktiv={!!quelle.persistPower}
          label="Elektrische Leistung der verknüpften Quelle fein aufgelöst aufzeichnen"
          onChange={(persistPower) => set({ persistPower })}
        />
      )}
    </>
  );
}

// Fühler einer Zentrale: Was als Raum zählt und was draußen hängt, legt der Nutzer fest.
interface Fuehler {
  id: string;
  name: string;
  raum: string | null;
  art: string;
  wert: unknown;
  vorschlag: "innen" | "aussen";
}

// Fühler einer Zentrale als innen oder außen einteilen.
export function FuehlerOrte({ quelle, set }: { quelle: Quelle; set: (p: Partial<Quelle>) => void }) {
  const [fuehlerliste, setFuehlerliste] = useState<Fuehler[] | null>(null);
  const [regler, setRegler] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => {
    let abgebrochen = false;
    fetch(`api/source/fuehler?sourceId=${encodeURIComponent(quelle.id)}`)
      .then((r) => r.json())
      .then((j) => {
        if (!abgebrochen) {
          setFuehlerliste(Array.isArray(j.fuehler) ? j.fuehler : []);
          setRegler(j.regler ?? []);
        }
      })
      .catch(() => {
        if (!abgebrochen) setFuehlerliste([]);
      });

    return () => {
      abgebrochen = true;
    };
  }, [quelle.id]);

  const orte = quelle.sensorOrt ?? {};
  const zeilen = new Map<string, Fuehler[]>();
  for (const f of fuehlerliste ?? []) {
    const k = `${f.raum ?? ""}|${f.name}`;
    zeilen.set(k, [...(zeilen.get(k) ?? []), f]);
  }

  const setze = (paare: Array<[string, string]>) => {
    const neu = { ...orte };
    for (const [id, o] of paare) {
      if (o === "innen" || o === "aussen") {
        neu[id] = o;
      } else {
        delete neu[id];
      }
    }

    set({ sensorOrt: neu });
  };

  const offen = (fuehlerliste ?? []).filter((f) => !orte[f.id]);
  const klimas = istSystem(quelle.hubTyp) ? regler : [];
  return (
    <>
      <details className="qu-mehr" open={offen.length > 0 || undefined}>
        <summary>
          Fühler innen und außen
          {fuehlerliste?.length ? (offen.length ? ` (${offen.length} offen)` : ` (${fuehlerliste.length})`) : ""}
        </summary>
        <p className="ui-neben">
          Aus den Räumen bildet FLUX die mittlere Raumtemperatur und erkennt, wie schnell das Haus auskühlt. Ein Fühler
          ohne Angabe zählt nirgends mit.
        </p>
        {!fuehlerliste ? (
          <p className="ui-neben">Fühler werden geladen …</p>
        ) : !fuehlerliste.length ? (
          <p className="ui-neben">Die Fühler erscheinen hier, sobald die Quelle gespeichert ist und Werte liefert.</p>
        ) : (
          <>
            {offen.length > 0 && (
              <button type="button" className="ui-btn" onClick={() => setze(offen.map((f) => [f.id, f.vorschlag]))}>
                Offene nach Namen vorschlagen
              </button>
            )}
            {[...zeilen]
              .sort((a, b) => a[0].localeCompare(b[0], "de"))
              .map(([zentralenId, fuehler]) => {
                const ortswerte = fuehler.map((f) => orte[f.id] ?? "");
                const wert = ortswerte.every((y) => y === ortswerte[0]) ? ortswerte[0] : "";
                return (
                  <label key={zentralenId} className="ui-wahlzeile ha-zeile">
                    <div>
                      <b>{fuehler[0].name}</b>
                      <div className="ui-neben">
                        {[
                          fuehler[0].raum,
                          ...fuehler.map((f) =>
                            typeof f.wert === "number"
                              ? `${zahlText(f.wert, f.art === "humidity" ? 0 : 1)} ${f.art === "humidity" ? "%" : "°C"}`
                              : null,
                          ),
                        ]
                          .filter(Boolean)
                          .join(", ")}
                      </div>
                    </div>
                    <select
                      className="ui-auswahl"
                      value={wert}
                      onChange={(e) => setze(fuehler.map((f) => [f.id, e.target.value]))}
                    >
                      <option value="">keine Angabe</option>
                      <option value="innen">Raum</option>
                      <option value="aussen">außen</option>
                    </select>
                  </label>
                );
              })}
          </>
        )}
      </details>
      {klimas.length > 0 && (
        <details className="qu-mehr">
          <summary>Ventile der Heizkörper</summary>
          <p className="ui-neben">
            Meldet dein Thermostat, wie weit das Ventil offen ist, wähle den Sensor dazu. Die Öffnung erscheint in der
            Liveansicht der Gasheizung und unter Status.
          </p>
          <Formular>
            {klimas.map(({ id: klimaanlage, name }) => (
              <EntitaetFeld
                key={klimaanlage}
                system={quelle.hubTyp as SystemArt}
                breit
                label={name}
                wert={quelle.haVentile?.[klimaanlage] ?? ""}
                hinweis="Sensor in %, leer lassen, wenn es keinen gibt"
                passt={(e) => e.einheit === "%"}
                onChange={(id) => {
                  const n = { ...(quelle.haVentile ?? {}) };
                  if (id.trim()) {
                    n[klimaanlage] = id.trim();
                  } else {
                    delete n[klimaanlage];
                  }

                  set({ haVentile: n });
                }}
              />
            ))}
          </Formular>
        </details>
      )}
    </>
  );
}

// Zusätzliche Datenpunkte von HeishaMon auswählen.
export function HeishaWerte({ quelle, set }: { quelle: Quelle; set: (p: Partial<Quelle>) => void }) {
  const [liste, setListe] = useState<Punktwahl[] | null>(null);
  useEffect(() => {
    fetch("api/heishamon/catalog")
      .then((r) => r.json())
      .then((j) =>
        setListe(
          (j.catalog ?? []).map((p: any) => ({
            id: p.name,
            l: `${p.label}${p.unit ? ` in ${p.unit}` : ""}`,
            h: p.beschreibung,
            fest: (j.defaults ?? []).includes(p.name),
          })),
        ),
      )
      .catch(() => setListe([]));
  }, []);

  return (
    <MesswertAuswahl
      liste={liste}
      gewaehlt={quelle.heishaNames ?? []}
      onChange={(heishaNames) => set({ heishaNames })}
      leer="Die Liste der Messwerte konnte nicht geladen werden."
    />
  );
}

// ---- Felder mit JSON-Pfad --------------------------------------------------
// Beispiel für eine Rechnung im Hinweistext.
const RECHNUNG: Record<SystemArt, [string, "+" | "-", string]> = {
  homeassistant: ["sensor.a", "-", "sensor.b"],
  iobroker: ["geraet.0.a", "-", "geraet.0.b"],
  openhab: ["Item_A", "-", "Item_B"],
};

export interface Testergebnis {
  ok: boolean;
  error?: string;
  tun?: string;
  technisch?: string;
  fehlend?: string[];
  display?: Array<{ label: string; value: unknown; unit?: string }>;
  laeuft?: boolean;
}

// Der Zähler eines Brennstoffs behält seine Einheit, FLUX rechnet Liter und m³ selbst um. Gas gibt es auch in kWh.
function brennstoffFeld(s: Quelle, i: number, e?: Entitaet): { quelle: Partial<Quelle>; einheit?: string } {
  if (s.role !== "brennstoff" || s.fields?.[i]?.zweck !== "haupt" || !e || s.bsMessung === "leistung") {
    return { quelle: {} };
  }
  const a = bsArt(s);
  if (a.v !== "gas") return { quelle: {}, einheit: a.e };
  const kwh = e.einheit === "kWh";
  return { quelle: { bsEinheit: kwh ? "kwh" : undefined }, einheit: kwh ? "kWh" : "m³" };
}

interface Fund {
  pfad: string;
  wert: number;
}

// Messwerte einer Quelle mit Pfad, Einheit und Bedeutung.
export function Felder({
  quelle,
  set,
  test,
}: {
  quelle: Quelle;
  set: (p: Partial<Quelle>) => void;
  test?: Testergebnis;
}) {
  const [neu, setNeu] = useState(-1);
  const [gefunden, setGefunden] = useState<Fund[] | null>(null);
  const [suche, setSuche] = useState("");
  const ladbar =
    /^https?:\/\//i.test(quelle.url ?? "") &&
    (quelle.connection ?? "rest") === "rest" &&
    quelle.wpAnbindung !== "heishamon" &&
    quelle.authType !== "bearer";

  useEffect(() => {
    setGefunden(null);
    setSuche("");
  }, [quelle.url, quelle.connection]);

  const lade = async () => {
    setSuche("laeuft");
    const ergebnis = (await sende("api/sources/werte", { url: quelle.url })) as any;
    setGefunden(ergebnis.ok ? ergebnis.werte : null);
    setSuche(
      ergebnis.ok
        ? ergebnis.werte.length
          ? ""
          : "Das Gerät antwortet, liefert aber keine Zahlen."
        : [ergebnis.error, ergebnis.tun].filter(Boolean).join(" "),
    );
  };

  const zwecke = zweckeFuer(quelle);
  const fehlt = zuordnungFehlt(quelle);
  const felder = quelle.fields ?? [];
  const bearbeite = (i: number, p: Partial<SourceField>) =>
    set({ fields: felder.map((f, k) => (k === i ? { ...f, ...p } : f)) });
  return (
    <>
      {fehlt && <Hinweisbox>{fehlt}</Hinweisbox>}
      {ladbar && (
        <div className="ui-reihe">
          <button type="button" className="ui-btn" disabled={suche === "laeuft"} onClick={lade}>
            {suche === "laeuft" ? "Wird abgefragt …" : gefunden ? "Werte neu laden" : "Werte vom Gerät laden"}
          </button>
          <span className="ui-neben">
            {gefunden
              ? `${gefunden.length} Werte gefunden, wähle sie in den Feldern aus`
              : "dann musst du keine Pfade eintippen"}
          </span>
        </div>
      )}
      {suche && suche !== "laeuft" && <Hinweisbox art="fehler">{suche}</Hinweisbox>}
      {felder.length === 0 && <div className="ui-neben">Noch keine Felder angelegt.</div>}
      {felder.map((feld, i) => {
        const testwert = test?.ok ? test.display?.find((d) => d.label === feld.label) : undefined;
        const name = GROESSEN.find(([v]) => v === feld.metric)?.[1] ?? feld.metric;
        return (
          <Klappzeile
            key={`${felder.length}-${i}`}
            auf={i === neu}
            name={feld.label || name}
            neben={
              <>
                {[zwecke.find(([z]) => z === feld.zweck)?.[1] ?? (feld.label && feld.label !== name ? name : "")]
                  .filter((x) => x && x !== feld.label)
                  .map((x) => `${x}, `)}
                <code>
                  {feld.jsonPath ||
                    (istSystem(quelle.connection) ? `${WERTNAME[quelle.connection]} fehlt` : "Pfad fehlt")}
                </code>
              </>
            }
            wert={
              test?.ok && test.fehlend?.includes(feld.label || feld.jsonPath)
                ? "nicht gefunden"
                : testwert
                  ? `${typeof testwert.value === "number" ? zahlText(testwert.value, 2) : String(testwert.value)} ${testwert.unit ?? ""}`
                  : feld.unit || undefined
            }
          >
            <Formular>
              <WahlFeld
                label="Messgröße"
                wert={feld.metric}
                optionen={GROESSEN}
                onChange={(metric) => bearbeite(i, { metric })}
              />
              <TextFeld
                label="Bezeichnung"
                wert={feld.label}
                hinweis="frei wählbar"
                onChange={(label) =>
                  set({
                    fields: felder.map((x, k) => (k === i ? { ...x, label } : x)),
                    ...(quelle.persistLabels?.includes(feld.label)
                      ? { persistLabels: quelle.persistLabels.map((x) => (x === feld.label ? label : x)) }
                      : {}),
                  })
                }
              />
              {zwecke.length > 0 &&
                !["power", "energyTotal", "energyReturnTotal", "heatTotal"].includes(feld.metric) && (
                  <WahlFeld
                    label="Bedeutung"
                    wert={zwecke.some(([z]) => z === feld.zweck) ? feld.zweck! : ""}
                    optionen={[["", "keine, nur Anzeige"], ...zwecke]}
                    hinweis="danach richtet sich die Auswertung"
                    onChange={(z) => set({ fields: setzeZweck(felder, i, z as Zweck | "") })}
                  />
                )}
              {istSystem(quelle.connection) ? (
                <EntitaetFeld
                  system={quelle.connection}
                  label={WERTNAME[quelle.connection]}
                  breit
                  wert={feld.jsonPath}
                  hinweis={`auch als Rechnung: ${rechnung(quelle.connection, ...RECHNUNG[quelle.connection])}`}
                  onChange={(jsonPath, entitaet) => {
                    const aenderung = brennstoffFeld(quelle, i, entitaet);
                    set({
                      ...aenderung.quelle,
                      fields: felder.map((zeile, zeilennummer) =>
                        zeilennummer === i
                          ? {
                              ...zeile,
                              jsonPath,
                              ...(entitaet
                                ? {
                                    unit: aenderung.einheit ?? entitaet.einheit,
                                    label: zeile.label || entitaet.name,
                                    ...(/^(on|off)$/.test(entitaet.wert)
                                      ? { valueType: "bool" as const }
                                      : zeile.valueType === "bool"
                                        ? { valueType: "number" as const }
                                        : {}),
                                  }
                                : {}),
                            }
                          : zeile,
                      ),
                    });
                  }}
                />
              ) : (
                <>
                  {!!gefunden?.length && (
                    <WahlFeld
                      label="Wert vom Gerät"
                      breit
                      wert={gefunden.some((w) => w.pfad === feld.jsonPath) ? feld.jsonPath : ""}
                      optionen={[
                        ["", "bitte auswählen"],
                        ...gefunden.map((w): [string, string] => [w.pfad, `${w.pfad}: ${zahlText(w.wert, 1)}`]),
                      ]}
                      onChange={(jsonPath) => {
                        if (jsonPath) bearbeite(i, { jsonPath });
                      }}
                    />
                  )}
                  <TextFeld
                    label="JSON-Pfad"
                    breit
                    wert={feld.jsonPath}
                    platzhalter="total.Power.v"
                    onChange={(jsonPath) => bearbeite(i, { jsonPath })}
                  />
                </>
              )}
              <TextFeld label="Einheit" wert={feld.unit} onChange={(unit) => bearbeite(i, { unit })} />
              <ZahlFeld
                label="Faktor"
                wert={feld.scale}
                platzhalter="1"
                onChange={(v) => bearbeite(i, { scale: v === "" ? undefined : v })}
              />
              <WahlFeld
                label="Art"
                wert={feld.valueType ?? "number"}
                optionen={[
                  ["number", "Zahl"],
                  ["bool", "Ja oder Nein"],
                  ["string", "Text"],
                ]}
                onChange={(valueType) => bearbeite(i, { valueType })}
              />
            </Formular>
            <button
              type="button"
              className="ui-btn gefahr"
              style={{ marginTop: 10 }}
              onClick={() => {
                setNeu(-1);
                set({ fields: felder.filter((_, k) => k !== i) });
              }}
            >
              Feld löschen
            </button>
          </Klappzeile>
        );
      })}
      <button
        type="button"
        className="ui-btn"
        style={{ marginTop: 8 }}
        onClick={() => {
          setNeu(felder.length);
          set({ fields: [...felder, leeresFeld()] });
        }}
      >
        Neues Feld
      </button>
    </>
  );
}

// ---- Heizkreispumpe: muss mit DEFAULT_PUMPE_KENNLINIE im Server übereinstimmen
const PUMPE = [
  [6.2, 9.5],
  [10.1, 19.5],
  [13.3, 35.5],
  [16.5, 57.5],
  [20, 87],
  [22.8, 121],
  [24, 134],
].map(([lMin, watt]) => ({ lMin, watt }));

// Leistung der Umwälzpumpe je Volumenstrom.
export function Pumpenkennlinie({ quelle, set }: { quelle: Quelle; set: (p: Partial<Quelle>) => void }) {
  const eigen = !!quelle.wpPumpeKennlinie?.length;
  const kennlinie = eigen ? quelle.wpPumpeKennlinie! : PUMPE;
  const bearbeite = (v: typeof PUMPE) => set({ wpPumpeKennlinie: v });
  return (
    <>
      <p className="ui-neben">
        Aus dem gemessenen Durchfluss berechnet FLUX den Strombedarf der Heizkreispumpe.
        {!eigen && " Zurzeit gelten die Standardwerte."}
      </p>
      <div className="qu-kennlinie">
        {kennlinie.map((punkt, i) => (
          <div key={`${kennlinie.length}-${i}`} className="ui-reihe" style={{ flexWrap: "nowrap", alignItems: "end" }}>
            <ZahlFeld
              label="Durchfluss"
              einheit="l/min"
              min={0}
              wert={punkt.lMin}
              onChange={(v) => {
                if (v !== "") bearbeite(kennlinie.map((x, j) => (j === i ? { ...x, lMin: v } : x)));
              }}
            />
            <ZahlFeld
              label="Leistung"
              einheit="W"
              min={0}
              wert={punkt.watt}
              onChange={(v) => {
                if (v !== "") bearbeite(kennlinie.map((x, j) => (j === i ? { ...x, watt: v } : x)));
              }}
            />
            <button
              type="button"
              className="ui-btn"
              aria-label={`Stützpunkt ${i + 1} entfernen`}
              disabled={kennlinie.length < 2}
              onClick={() => bearbeite(kennlinie.filter((_, j) => j !== i))}
            >
              Entfernen
            </button>
          </div>
        ))}
      </div>
      <div className="ui-reihe" style={{ marginTop: 8 }}>
        <button
          type="button"
          className="ui-btn"
          onClick={() => bearbeite([...kennlinie, { ...kennlinie[kennlinie.length - 1] }])}
        >
          Neuer Stützpunkt
        </button>
        {eigen && (
          <button type="button" className="ui-btn" onClick={() => bearbeite([])}>
            Standardwerte verwenden
          </button>
        )}
      </div>
    </>
  );
}

// ---- Abrufstatus der Dienste (gilt für den gespeicherten Stand) ------------
export function Dienststatus({ quelle, geaendert }: { quelle: Quelle; geaendert: boolean }) {
  const [info, setInfo] = useState<any>(null);
  const [auffrischung, setAuffrischung] = useState(0);
  const [busy, setBusy] = useState(false);
  const [rueckmeldung, setRueckmeldung] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    const url = { entsoe: "api/co2/config", fuel: "api/fuel/devices", pleosVehicle: "api/vehicle/devices" }[
      quelle.role
    ];
    if (!url) return;
    const lade = () =>
      fetch(url)
        .then((r) => r.json())
        .then((j) =>
          setInfo(
            quelle.role === "entsoe"
              ? j
              : (j.devices ?? []).filter(
                  (d: any) => d.sourceId === quelle.id || d.sourceId.startsWith(`${quelle.id}::`),
                ),
          ),
        )
        .catch(() => {});

    lade();
    const wecker = setInterval(lade, 30000);
    return () => clearInterval(wecker);
  }, [quelle.id, quelle.role, auffrischung]);

  const lauf = async (pfad: string, body: unknown, text: (j: any) => string) => {
    setBusy(true);
    setRueckmeldung(null);
    const j = (await sende(pfad, body)) as any;
    setRueckmeldung(j.ok ? { ok: true, text: text(j) } : { ok: false, text: j.error });
    setBusy(false);
    setAuffrischung((x) => x + 1);
  };

  const melde = rueckmeldung && (
    <Hinweisbox art={rueckmeldung.ok ? "hinweis" : "fehler"}>{rueckmeldung.text}</Hinweisbox>
  );
  if (quelle.role === "smgw") {
    return (
      <>
        <button
          type="button"
          className="ui-btn"
          disabled={busy || geaendert}
          onClick={() =>
            lauf(
              "api/smgw/test",
              { sourceId: quelle.id },
              (j) =>
                `Verbindung steht. ${(j.state?.meters ?? []).length} Zähler mit ${(j.state?.meters ?? []).reduce((a: number, z: any) => a + (z.readings?.length ?? 0), 0)} Messwerten.`,
            )
          }
        >
          {busy ? "Wird abgerufen …" : "Jetzt abrufen"}
        </button>
        {geaendert && <span className="ui-neben"> erst speichern, dann abrufen</span>}
        {melde}
      </>
    );
  }

  if (quelle.role === "entsoe") {
    return !quelle.entsoeToken?.trim() ? null : (
      <>
        <Werteliste
          zeilen={[
            [
              "Aktuelle CO₂-Intensität",
              info?.aktuelleIntensitaet != null ? `${info.aktuelleIntensitaet} g/kWh` : "unbekannt",
            ],
            ["Letzter Abruf", vor(info?.stand)],
            [
              "Gespeicherte Tage",
              info?.daten?.punkte
                ? `${info.daten.tage}, seit ${new Date(`${info.daten.von}`.slice(0, 10) + "T12:00:00").toLocaleDateString("de-DE")}`
                : "noch keine",
            ],
          ]}
        />
        <p className="ui-neben">
          Vergangene Werte nachladen. Gefüllt werden nur Zeiten, für die FLUX den Netzbezug gespeichert hat.
        </p>
        <div className="ui-reihe">
          {[
            [30, "30 Tage"],
            [90, "90 Tage"],
            [365, "1 Jahr"],
          ].map(([tage, beschriftung]) => (
            <button
              key={tage}
              type="button"
              className="ui-btn"
              disabled={busy || geaendert}
              onClick={() =>
                lauf(
                  "api/co2/backfill",
                  { tage: tage },
                  (j) => `${j.geschriebeneViertelstunden} Viertelstunden geladen.`,
                )
              }
            >
              {beschriftung}
            </button>
          ))}
          {busy && <span className="ui-neben">wird geladen, ein Jahr dauert etwas</span>}
        </div>
        {melde}
      </>
    );
  }

  if (!Array.isArray(info)) return null;
  return (
    <>
      {info.map((eintrag: any) => (
        <div key={eintrag.sourceId}>
          {!eintrag.ok && (
            <Hinweisbox art="fehler">
              {eintrag.stationName ?? "Abruf"}: {eintrag.error ?? "noch keine Daten"}
            </Hinweisbox>
          )}
          <Werteliste
            zeilen={[
              ["Letzter Abruf", vor(eintrag.ts)],
              eintrag.stationName && ["Tankstelle", eintrag.stationName],
              eintrag.e5 != null && ["Super E5", `${zahlText(eintrag.e5, 3)} €`],
              eintrag.e10 != null && ["Super E10", `${zahlText(eintrag.e10, 3)} €`],
              eintrag.diesel != null && ["Diesel", `${zahlText(eintrag.diesel, 3)} €`],
              eintrag.soc != null && ["Ladestand", `${zahlText(eintrag.soc, 0)} %`],
              eintrag.rangeKm != null && ["Reichweite", `${zahlText(eintrag.rangeKm, 0)} km`],
              eintrag.odometerKm != null && ["Kilometerstand", `${zahlText(eintrag.odometerKm, 0)} km`],
            ]}
          />
        </div>
      ))}
    </>
  );
}

// Raum wählen oder neu anlegen, ohne Eingabefenster des Browsers.
export function RaumFeld({
  wert,
  raeume,
  onChange,
}: {
  wert?: string;
  raeume: string[];
  onChange: (r: string | undefined) => void;
}) {
  const [neu, setNeu] = useState(false);
  const raumoptionen = useMemo(
    () =>
      [
        ["", "ohne Raum"],
        ...[...new Set([...raeume, ...(wert ? [wert] : [])])]
          .sort((a, b) => a.localeCompare(b, "de"))
          .map((r) => [r, r]),
        ["__neu__", "Neuer Raum …"],
      ] as Array<[string, string]>,
    [raeume, wert],
  );

  return neu ? (
    <TextFeld label="Name des neuen Raums" wert={wert ?? ""} onChange={(v) => onChange(v || undefined)} />
  ) : (
    <WahlFeld
      label="Raum"
      wert={wert ?? ""}
      optionen={raumoptionen}
      onChange={(v) => {
        if (v === "__neu__") {
          setNeu(true);
          onChange(undefined);
        } else {
          onChange(v || undefined);
        }
      }}
    />
  );
}
