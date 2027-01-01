// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Teile des Quellen-Editors: Auswahl der aufzuzeichnenden Messwerte, Felder mit
// JSON-Pfad, Pumpenkennlinie und der Abrufstatus einzelner Dienste.

import { istSystem, rechnung, WERTNAME, type SystemArt } from "./systeme/ausdruck";
import { useEffect, useMemo, useState } from "react";
import { nf } from "./chartUtils";
import { Hinweisbox, Klappzeile, Werteliste } from "./ui/Bausteine";
import { Formular, Haken, TextFeld, WahlFeld, ZahlFeld } from "./ui/Formular";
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
import { EntitaetFeld, type Entitaet } from "./HaEntitaet";
import { sende } from "./wpSteuerung";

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
  const q = suche.trim().toLowerCase();
  const an = (p: Punktwahl) => !!p.fest || gewaehlt.includes(p.id);
  const sicht = alle.filter((p) => (!q || `${p.l} ${p.h ?? ""} ${p.id}`.toLowerCase().includes(q)) && (!nur || an(p)));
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
          <Haken an={nur} label="nur gewählte" onChange={setNur} />
        </div>
      )}
      <div className="qu-auswahl">
        {gruppen.map((g) => (
          <div key={g}>
            {g && <div className="ui-zwischen">{g}</div>}
            <div className="qu-auswahl-gruppe">
              {sicht
                .filter((p) => (p.gruppe ?? "") === g)
                .map((p) => (
                  <Haken
                    key={p.id}
                    an={an(p)}
                    disabled={p.fest}
                    onChange={(v) => onChange(v ? [...gewaehlt, p.id] : gewaehlt.filter((x) => x !== p.id))}
                    label={
                      <>
                        {p.l}
                        {(p.h || p.fest) && (
                          <span className="ui-neben" style={{ display: "block" }}>
                            {[p.h, p.fest && "immer dabei"].filter(Boolean).join(", ")}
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
  s,
  set,
  leistung,
}: {
  s: Quelle;
  set: (p: Partial<Quelle>) => void;
  leistung: boolean;
}) {
  const [liste, setListe] = useState<Punktwahl[] | null>(s.role === "pleosVehicle" ? AUTO : null);
  useEffect(() => {
    if (s.role === "pleosVehicle") return;
    const url = s.role === "ccuHub" ? "api/ccu/devices" : `api/source/datapoints?sourceId=${encodeURIComponent(s.id)}`;
    let ab = false;
    fetch(url)
      .then((r) => r.json())
      .then((j) => {
        if (!ab) {
          setListe(
            s.role === "ccuHub"
              ? (j.devices ?? [])
                  .filter((d: any) => d.sourceId === s.id && HCU[d.kind])
                  .sort((a: any, b: any) => Object.keys(HCU).indexOf(a.kind) - Object.keys(HCU).indexOf(b.kind))
                  .map((d: any) => ({
                    id: d.id,
                    l: `${d.name}${d.einheit ? ` in ${d.einheit}` : ""}`,
                    h: [d.room, d.datapoint].filter(Boolean).join(", "),
                    gruppe: HCU[d.kind],
                  }))
              : (j.labels ?? []).map((l: string) => ({ id: l, l })),
          );
        }
      })
      .catch(() => {
        if (!ab) setListe([]);
      });

    return () => {
      ab = true;
    };
  }, [s.id, s.role]);

  return (
    <>
      <p className="ui-neben">Gewählte Messwerte werden mit Zeitstempel gespeichert und stehen als Verlauf bereit.</p>
      {s.role === "pleosVehicle" && (
        <Haken
          an={s.pleosPersistPos === true}
          label="Standorte, für die Karte mit den Fahrten"
          onChange={(pleosPersistPos) => set({ pleosPersistPos })}
        />
      )}
      <MesswertAuswahl
        liste={liste}
        gewaehlt={s.persistLabels ?? []}
        onChange={(persistLabels) => set({ persistLabels })}
        leer="Noch keine Messwerte empfangen. Speichere die Quelle, kurz danach erscheint die Auswahl."
      />
      {leistung && (
        <Haken
          an={!!s.persistPower}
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
export function FuehlerOrte({ s, set }: { s: Quelle; set: (p: Partial<Quelle>) => void }) {
  const [l, setL] = useState<Fuehler[] | null>(null);
  const [regler, setRegler] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => {
    let ab = false;
    fetch(`api/source/fuehler?sourceId=${encodeURIComponent(s.id)}`)
      .then((r) => r.json())
      .then((j) => {
        if (!ab) {
          setL(Array.isArray(j.fuehler) ? j.fuehler : []);
          setRegler(j.regler ?? []);
        }
      })
      .catch(() => {
        if (!ab) setL([]);
      });

    return () => {
      ab = true;
    };
  }, [s.id]);

  const orte = s.sensorOrt ?? {};
  const zeilen = new Map<string, Fuehler[]>();
  for (const f of l ?? []) {
    const k = `${f.raum ?? ""}|${f.name}`;
    zeilen.set(k, [...(zeilen.get(k) ?? []), f]);
  }

  const setze = (x: Array<[string, string]>) => {
    const n = { ...orte };
    for (const [id, o] of x) {
      if (o === "innen" || o === "aussen") {
        n[id] = o;
      } else {
        delete n[id];
      }
    }

    set({ sensorOrt: n });
  };

  const offen = (l ?? []).filter((f) => !orte[f.id]);
  const klimas = istSystem(s.hubTyp) ? regler : [];
  return (
    <>
      <details className="qu-mehr" open={offen.length > 0 || undefined}>
        <summary>
          Fühler innen und außen{l?.length ? (offen.length ? ` (${offen.length} offen)` : ` (${l.length})`) : ""}
        </summary>
        <p className="ui-neben">
          Aus den Räumen bildet FLUX die mittlere Raumtemperatur und erkennt, wie schnell das Haus auskühlt. Ein Fühler
          ohne Angabe zählt nirgends mit.
        </p>
        {!l ? (
          <p className="ui-neben">Fühler werden geladen …</p>
        ) : !l.length ? (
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
              .map(([k, x]) => {
                const o = x.map((f) => orte[f.id] ?? "");
                const wert = o.every((y) => y === o[0]) ? o[0] : "";
                return (
                  <label key={k} className="ui-wahlzeile ha-zeile">
                    <div>
                      <b>{x[0].name}</b>
                      <div className="ui-neben">
                        {[
                          x[0].raum,
                          ...x.map((f) =>
                            typeof f.wert === "number"
                              ? `${nf(f.wert, f.art === "humidity" ? 0 : 1)} ${f.art === "humidity" ? "%" : "°C"}`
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
                      onChange={(e) => setze(x.map((f) => [f.id, e.target.value]))}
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
            {klimas.map(({ id: k, name }) => (
              <EntitaetFeld
                key={k}
                system={s.hubTyp as SystemArt}
                breit
                label={name}
                wert={s.haVentile?.[k] ?? ""}
                hinweis="Sensor in %, leer lassen, wenn es keinen gibt"
                passt={(e) => e.einheit === "%"}
                onChange={(id) => {
                  const n = { ...(s.haVentile ?? {}) };
                  if (id.trim()) {
                    n[k] = id.trim();
                  } else {
                    delete n[k];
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
export function HeishaWerte({ s, set }: { s: Quelle; set: (p: Partial<Quelle>) => void }) {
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
      gewaehlt={s.heishaNames ?? []}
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
export function Felder({ s, set, test }: { s: Quelle; set: (p: Partial<Quelle>) => void; test?: Testergebnis }) {
  const [neu, setNeu] = useState(-1);
  const [gefunden, setGefunden] = useState<Fund[] | null>(null);
  const [suche, setSuche] = useState("");
  const ladbar =
    /^https?:\/\//i.test(s.url ?? "") &&
    (s.connection ?? "rest") === "rest" &&
    s.wpAnbindung !== "heishamon" &&
    s.authType !== "bearer";

  useEffect(() => {
    setGefunden(null);
    setSuche("");
  }, [s.url, s.connection]);

  const lade = async () => {
    setSuche("laeuft");
    const r = (await sende("api/sources/werte", { url: s.url })) as any;
    setGefunden(r.ok ? r.werte : null);
    setSuche(
      r.ok
        ? r.werte.length
          ? ""
          : "Das Gerät antwortet, liefert aber keine Zahlen."
        : [r.error, r.tun].filter(Boolean).join(" "),
    );
  };

  const zwecke = zweckeFuer(s);
  const fehlt = zuordnungFehlt(s);
  const l = s.fields ?? [];
  const ed = (i: number, p: Partial<SourceField>) => set({ fields: l.map((f, k) => (k === i ? { ...f, ...p } : f)) });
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
      {l.length === 0 && <div className="ui-neben">Noch keine Felder angelegt.</div>}
      {l.map((f, i) => {
        const t = test?.ok ? test.display?.find((d) => d.label === f.label) : undefined;
        const name = GROESSEN.find(([v]) => v === f.metric)?.[1] ?? f.metric;
        return (
          <Klappzeile
            key={`${l.length}-${i}`}
            auf={i === neu}
            name={f.label || name}
            neben={
              <>
                {[zwecke.find(([z]) => z === f.zweck)?.[1] ?? (f.label && f.label !== name ? name : "")]
                  .filter((x) => x && x !== f.label)
                  .map((x) => `${x}, `)}
                <code>
                  {f.jsonPath || (istSystem(s.connection) ? `${WERTNAME[s.connection]} fehlt` : "Pfad fehlt")}
                </code>
              </>
            }
            wert={
              test?.ok && test.fehlend?.includes(f.label || f.jsonPath)
                ? "nicht gefunden"
                : t
                  ? `${typeof t.value === "number" ? nf(t.value, 2) : String(t.value)} ${t.unit ?? ""}`
                  : f.unit || undefined
            }
          >
            <Formular>
              <WahlFeld
                label="Messgröße"
                wert={f.metric}
                optionen={GROESSEN}
                onChange={(metric) => ed(i, { metric })}
              />
              <TextFeld
                label="Bezeichnung"
                wert={f.label}
                hinweis="frei wählbar"
                onChange={(label) =>
                  set({
                    fields: l.map((x, k) => (k === i ? { ...x, label } : x)),
                    ...(s.persistLabels?.includes(f.label)
                      ? { persistLabels: s.persistLabels.map((x) => (x === f.label ? label : x)) }
                      : {}),
                  })
                }
              />
              {zwecke.length > 0 && !["power", "energyTotal", "energyReturnTotal", "heatTotal"].includes(f.metric) && (
                <WahlFeld
                  label="Bedeutung"
                  wert={zwecke.some(([z]) => z === f.zweck) ? f.zweck! : ""}
                  optionen={[["", "keine, nur Anzeige"], ...zwecke]}
                  hinweis="danach richtet sich die Auswertung"
                  onChange={(z) => set({ fields: setzeZweck(l, i, z as Zweck | "") })}
                />
              )}
              {istSystem(s.connection) ? (
                <EntitaetFeld
                  system={s.connection}
                  label={WERTNAME[s.connection]}
                  breit
                  wert={f.jsonPath}
                  hinweis={`auch als Rechnung: ${rechnung(s.connection, ...RECHNUNG[s.connection])}`}
                  onChange={(jsonPath, e) => {
                    const h = brennstoffFeld(s, i, e);
                    set({
                      ...h.quelle,
                      fields: l.map((x, k) =>
                        k === i
                          ? {
                              ...x,
                              jsonPath,
                              ...(e
                                ? {
                                    unit: h.einheit ?? e.einheit,
                                    label: x.label || e.name,
                                    ...(/^(on|off)$/.test(e.wert)
                                      ? { valueType: "bool" as const }
                                      : x.valueType === "bool"
                                        ? { valueType: "number" as const }
                                        : {}),
                                  }
                                : {}),
                            }
                          : x,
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
                      wert={gefunden.some((w) => w.pfad === f.jsonPath) ? f.jsonPath : ""}
                      optionen={[
                        ["", "bitte auswählen"],
                        ...gefunden.map((w): [string, string] => [w.pfad, `${w.pfad}: ${nf(w.wert, 1)}`]),
                      ]}
                      onChange={(jsonPath) => {
                        if (jsonPath) ed(i, { jsonPath });
                      }}
                    />
                  )}
                  <TextFeld
                    label="JSON-Pfad"
                    breit
                    wert={f.jsonPath}
                    platzhalter="total.Power.v"
                    onChange={(jsonPath) => ed(i, { jsonPath })}
                  />
                </>
              )}
              <TextFeld label="Einheit" wert={f.unit} onChange={(unit) => ed(i, { unit })} />
              <ZahlFeld
                label="Faktor"
                wert={f.scale}
                platzhalter="1"
                onChange={(v) => ed(i, { scale: v === "" ? undefined : v })}
              />
              <WahlFeld
                label="Art"
                wert={f.valueType ?? "number"}
                optionen={[
                  ["number", "Zahl"],
                  ["bool", "Ja oder Nein"],
                  ["string", "Text"],
                ]}
                onChange={(valueType) => ed(i, { valueType })}
              />
            </Formular>
            <button
              type="button"
              className="ui-btn gefahr"
              style={{ marginTop: 10 }}
              onClick={() => {
                setNeu(-1);
                set({ fields: l.filter((_, k) => k !== i) });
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
          setNeu(l.length);
          set({ fields: [...l, leeresFeld()] });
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
export function Pumpenkennlinie({ s, set }: { s: Quelle; set: (p: Partial<Quelle>) => void }) {
  const eigen = !!s.wpPumpeKennlinie?.length;
  const k = eigen ? s.wpPumpeKennlinie! : PUMPE;
  const ed = (v: typeof PUMPE) => set({ wpPumpeKennlinie: v });
  return (
    <>
      <p className="ui-neben">
        Aus dem gemessenen Durchfluss berechnet FLUX den Strombedarf der Heizkreispumpe.
        {!eigen && " Zurzeit gelten die Standardwerte."}
      </p>
      <div className="qu-kennlinie">
        {k.map((r, i) => (
          <div key={`${k.length}-${i}`} className="ui-reihe" style={{ flexWrap: "nowrap", alignItems: "end" }}>
            <ZahlFeld
              label="Durchfluss"
              einheit="l/min"
              min={0}
              wert={r.lMin}
              onChange={(v) => {
                if (v !== "") ed(k.map((x, j) => (j === i ? { ...x, lMin: v } : x)));
              }}
            />
            <ZahlFeld
              label="Leistung"
              einheit="W"
              min={0}
              wert={r.watt}
              onChange={(v) => {
                if (v !== "") ed(k.map((x, j) => (j === i ? { ...x, watt: v } : x)));
              }}
            />
            <button
              type="button"
              className="ui-btn"
              aria-label={`Stützpunkt ${i + 1} entfernen`}
              disabled={k.length < 2}
              onClick={() => ed(k.filter((_, j) => j !== i))}
            >
              Entfernen
            </button>
          </div>
        ))}
      </div>
      <div className="ui-reihe" style={{ marginTop: 8 }}>
        <button type="button" className="ui-btn" onClick={() => ed([...k, { ...k[k.length - 1] }])}>
          Neuer Stützpunkt
        </button>
        {eigen && (
          <button type="button" className="ui-btn" onClick={() => ed([])}>
            Standardwerte verwenden
          </button>
        )}
      </div>
    </>
  );
}

// ---- Abrufstatus der Dienste (gilt für den gespeicherten Stand) ------------
export function Dienststatus({ s, geaendert }: { s: Quelle; geaendert: boolean }) {
  const [info, setInfo] = useState<any>(null);
  const [n, setN] = useState(0);
  const [busy, setBusy] = useState(false);
  const [m, setM] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    const url = { entsoe: "api/co2/config", fuel: "api/fuel/devices", pleosVehicle: "api/vehicle/devices" }[s.role];
    if (!url) return;
    const lade = () =>
      fetch(url)
        .then((r) => r.json())
        .then((j) =>
          setInfo(
            s.role === "entsoe"
              ? j
              : (j.devices ?? []).filter((d: any) => d.sourceId === s.id || d.sourceId.startsWith(`${s.id}::`)),
          ),
        )
        .catch(() => {});

    lade();
    const t = setInterval(lade, 30000);
    return () => clearInterval(t);
  }, [s.id, s.role, n]);

  const lauf = async (pfad: string, body: unknown, text: (j: any) => string) => {
    setBusy(true);
    setM(null);
    const j = (await sende(pfad, body)) as any;
    setM(j.ok ? { ok: true, text: text(j) } : { ok: false, text: j.error });
    setBusy(false);
    setN((x) => x + 1);
  };

  const melde = m && <Hinweisbox art={m.ok ? "hinweis" : "fehler"}>{m.text}</Hinweisbox>;
  if (s.role === "smgw") {
    return (
      <>
        <button
          type="button"
          className="ui-btn"
          disabled={busy || geaendert}
          onClick={() =>
            lauf(
              "api/smgw/test",
              { sourceId: s.id },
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

  if (s.role === "entsoe") {
    return !s.entsoeToken?.trim() ? null : (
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
          ].map(([t, l]) => (
            <button
              key={t}
              type="button"
              className="ui-btn"
              disabled={busy || geaendert}
              onClick={() =>
                lauf("api/co2/backfill", { tage: t }, (j) => `${j.geschriebeneViertelstunden} Viertelstunden geladen.`)
              }
            >
              {l}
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
      {info.map((d: any) => (
        <div key={d.sourceId}>
          {!d.ok && (
            <Hinweisbox art="fehler">
              {d.stationName ?? "Abruf"}: {d.error ?? "noch keine Daten"}
            </Hinweisbox>
          )}
          <Werteliste
            zeilen={[
              ["Letzter Abruf", vor(d.ts)],
              d.stationName && ["Tankstelle", d.stationName],
              d.e5 != null && ["Super E5", `${nf(d.e5, 3)} €`],
              d.e10 != null && ["Super E10", `${nf(d.e10, 3)} €`],
              d.diesel != null && ["Diesel", `${nf(d.diesel, 3)} €`],
              d.soc != null && ["Ladestand", `${nf(d.soc, 0)} %`],
              d.rangeKm != null && ["Reichweite", `${nf(d.rangeKm, 0)} km`],
              d.odometerKm != null && ["Kilometerstand", `${nf(d.odometerKm, 0)} km`],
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
  const o = useMemo(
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
      optionen={o}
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
