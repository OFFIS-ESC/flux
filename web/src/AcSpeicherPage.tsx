// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Speicher“: Livewerte und Steuerung der AC-Speicher, DC-Speicher am Wechselrichter,
// Wirkungsgrad und Verluste.

import { befehl } from "./wpSteuerung";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { BalancerLog } from "./BalancerLog";
import { ChartDownloadButton } from "./ChartDownloadButton";
import { nf } from "./chartUtils";
import { monatText } from "./MonthNav";
import {
  Karte,
  Kennzahl,
  Kennzahlen,
  Legende,
  Seite,
  Symbol,
  Umschalter,
  Weblinks,
  Werteliste,
  Zahlwahl,
} from "./ui/Bausteine";
import { BalkenDiagramm } from "./ui/Diagramm";
import { VonBis, isoLokal } from "./ui/zeitraum";
import { darf, Nur, Sperre } from "./rechte";

type Wert = number | string | boolean;

interface Speicher {
  values?: { soc?: number };
  sourceId: string;
  kuerzel?: string;
  label: string;
  connection: "udp" | "modbus" | "rest" | "mqtt";
  control?: "udp" | "modbus" | "zendure" | "none";
  online?: boolean;
  error?: string;
  switchable?: boolean;
  switchSourceId?: string;
  switchChannel?: number;
  switchState?: boolean | null;
  soc?: number | null;
  batPowerW?: number | null;
  ongridPowerW?: number | null;
  pvPowerW?: number | null;
  tempC?: number | null;
  device?: { model: string | null; firmware: number | null; ip: string | null };
  raw?: Array<{ key: string; label: string; value: any; unit?: string }>;
  fields?: Array<{ label: string; value: Wert; unit?: string }>;
  mode?: string | null;
  forceMode?: number | null;
  chargeToSoc?: number | null;
  backup?: number | null;
  modules?: Array<{
    index: number;
    soc: number | null;
    cellMinV: number | null;
    cellMaxV: number | null;
    imbalanceV: number | null;
  }>;
}

// DC-Speicher: Werte ergeben sich aus verlinkten Quellen (PV und Batterie-Einspeisung).
interface DcSpeicher {
  id: string;
  kuerzel?: string;
  label: string;
  linkedPv: { label: string } | null;
  linkedBatteryOut: { label: string } | null;
  online: boolean;
  ladeW: number | null;
  entladeW: number | null;
  soc: number | null;
  fields: Array<{ label: string; value: Wert; unit?: string; from?: string }>;
  switches: Array<{ id: string; label: string; channel: number; state: boolean | null }>;
  links: Array<{ url: string; label: string }>;
}

const zahl = (v: number | null | undefined, nk = 0) => (v == null || !isFinite(v) ? "–" : nf(v, nk));
const NK: Record<string, number> = { kWh: 2, V: 1, A: 1, "°C": 1, "%": 0, W: 0 };

function wertText(v: Wert, einheit?: string): string {
  if (typeof v === "boolean") return v ? "ja" : "nein";
  if (typeof v !== "number") return `${v} ${einheit ?? ""}`.trim();
  return `${zahl(v, NK[einheit ?? ""] ?? (Number.isInteger(v) ? 0 : 3))} ${einheit ?? ""}`.trim();
}

function Akku({ soc }: { soc: number }) {
  return (
    <>
      <div className="ui-akku-zeile">
        <span className="ui-akku-wert">
          {nf(soc, 0)} <span className="ui-kennzahl-einheit">%</span>
        </span>
        <span className="ui-neben">Ladezustand</span>
      </div>
      <div className="ui-akku">
        <div style={{ width: `${Math.max(0, Math.min(100, soc))}%` }} />
      </div>
    </>
  );
}

export function AcSpeicherPage() {
  const [list, setList] = useState<Speicher[] | null>(null);
  const [dc, setDc] = useState<DcSpeicher[]>([]);
  const [msg, setMsg] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [power, setPower] = useState<Record<string, number>>({});
  const [ziel, setZiel] = useState<Record<string, number>>({});
  const [udpDauer, setUdpDauer] = useState(60); // Minuten
  const [ordnen, setOrdnen] = useState(false);

  const load = useCallback(() => {
    // AC und DC getrennt abrufen, damit ein langsamer Abruf die Seite nicht aufhält.
    fetch("api/acspeicher/status")
      .then((r) => r.json())
      .then((ac) => {
        const sp: Speicher[] = ac.speicher ?? [];
        // Bekannten Steuerungsstand behalten, bis die eigene Abfrage ihn erneuert.
        setList((prev) =>
          sp.map((s) => {
            const alt = prev?.find((x) => x.sourceId === s.sourceId);
            return alt
              ? {
                  ...s,
                  mode: s.mode ?? alt.mode,
                  forceMode: s.forceMode ?? alt.forceMode,
                  chargeToSoc: s.chargeToSoc ?? alt.chargeToSoc,
                  backup: s.backup ?? alt.backup,
                }
              : s;
          }),
        );

        for (const s of sp) {
          if (s.control !== "modbus" || !s.sourceId) continue;
          fetch(`api/acspeicher/modbus/control-status?sourceId=${encodeURIComponent(s.sourceId)}`)
            .then((r) => r.json())
            .then((c) => {
              if (c?.ok) {
                setList((prev) =>
                  (prev ?? []).map((x) =>
                    x.sourceId === s.sourceId
                      ? { ...x, mode: c.mode, forceMode: c.forceMode, chargeToSoc: c.chargeToSoc, backup: c.backup }
                      : x,
                  ),
                );
              }
            })
            .catch(() => {});
        }
      })
      .catch(() => setList((p) => p ?? []));

    fetch("api/dcspeicher/status")
      .then((r) => r.json())
      .then((d) => setDc(d.speicher ?? []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [load]);

  // Befehl senden, Ergebnis am jeweiligen Speicher anzeigen.
  const sende = async (id: string, pfad: string, body: Record<string, unknown>, gut: string) => {
    setBusy(id);
    setMsg((m) => {
      const n = { ...m };
      delete n[id];
      return n;
    });

    try {
      const r = await fetch(pfad, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const j = await r.json().catch(() => ({ ok: r.ok }));
      setMsg((m) => ({
        ...m,
        [id]: j.ok ? { ok: true, text: gut } : { ok: false, text: j.error ?? "Der Befehl wurde nicht angenommen." },
      }));
    } catch {
      setMsg((m) => ({ ...m, [id]: { ok: false, text: "Der Befehl konnte nicht übertragen werden." } }));
    } finally {
      setBusy(null);
      setTimeout(load, 1000);
    }
  };

  const schalte = (id: string, quelle: string, channel: number, on: boolean) =>
    sende(id, "api/switch/test", { sourceId: quelle, channel, on }, on ? "Eingeschaltet." : "Ausgeschaltet.");

  // Reihenfolge bestimmt die Kürzel (AC1, AC2 …) und die Anzeige auf der Übersicht.
  const verschiebe = (art: "ac" | "dc", i: number) => {
    const tausche = <T extends { kuerzel?: string }>(a: T[], kz: string) => {
      const n = [...a];
      [n[i - 1], n[i]] = [n[i], n[i - 1]];
      return n.map((x, k) => ({ ...x, kuerzel: `${kz}${k + 1}` }));
    };

    let body;
    if (art === "ac") {
      const n = tausche(list ?? [], "AC");
      setList(n);
      body = { acOrder: n.map((x) => x.sourceId) };
    } else {
      const n = tausche(dc, "DC");
      setDc(n);
      body = { dcOrder: n.map((x) => x.id) };
    }

    void befehl("api/speicher/reorder", body, "Reihenfolge nicht gespeichert");
  };

  const hoch = (art: "ac" | "dc", i: number, label: string) =>
    ordnen &&
    darf("verwalten") &&
    i > 0 && (
      <button
        type="button"
        className="ui-btn ui-btn-quad"
        aria-label={`${label} nach vorn`}
        title="Nach vorn"
        onClick={() => verschiebe(art, i)}
      >
        <Symbol name="hoch" />
      </button>
    );

  const meldung = (id: string) =>
    msg[id] && (
      <p role="status" className={msg[id].ok ? "ui-gut" : "ui-fehler"} style={{ marginTop: 8 }}>
        {msg[id].text}
      </p>
    );

  const schalter = (id: string, label: string, quelle: string, ch: number, st: boolean | null) => (
    <div key={`${quelle}:${ch}`} className="ui-schritt">
      <div className="ui-schritt-text">
        <div>{label}</div>
        {st == null && <div className="ui-neben">Zustand unbekannt</div>}
      </div>
      <Umschalter
        label={label}
        disabled={busy === id}
        optionen={[
          { v: "aus", l: "Aus" },
          { v: "ein", l: "Ein" },
        ]}
        wert={st == null ? undefined : st ? "ein" : "aus"}
        onChange={(v) => schalte(id, quelle, ch, v === "ein")}
      />
    </div>
  );

  const steuerung = (sp: Speicher): ReactNode => {
    const id = sp.sourceId;
    const zu = busy === id;
    const p = power[id] ?? (sp.control === "zendure" ? 300 : 800);
    const leistung = (
      <Zahlwahl
        label="Leistung"
        wert={p}
        einheit="W"
        min={0}
        max={5000}
        schritt={100}
        onChange={(v) => setPower((x) => ({ ...x, [id]: v }))}
      />
    );

    if (sp.control === "modbus") {
      const z = ziel[id] ?? sp.chargeToSoc ?? 90;
      const NAMEN = { none: "Automatik", charge: "Laden", discharge: "Entladen" } as const;
      type M = keyof typeof NAMEN;
      const akt: M | undefined =
        sp.forceMode == null ? undefined : sp.forceMode === 1 ? "charge" : sp.forceMode === 2 ? "discharge" : "none";

      return (
        <>
          {leistung}
          <Zahlwahl
            label="Ziel beim Laden"
            wert={z}
            einheit="%"
            min={0}
            max={100}
            schritt={5}
            onChange={(v) => setZiel((x) => ({ ...x, [id]: v }))}
          />
          <div className="ui-zwischen">Betrieb{akt == null && " (aktueller Stand nicht bekannt)"}</div>
          <Umschalter
            breit
            label="Betrieb"
            disabled={zu}
            wert={akt}
            optionen={(Object.keys(NAMEN) as M[]).map((v) => ({ v, l: NAMEN[v] }))}
            onChange={(mode) =>
              sende(
                id,
                "api/acspeicher/modbus/force",
                {
                  sourceId: id,
                  mode,
                  ...(mode !== "none" ? { powerW: p } : {}),
                  ...(mode === "charge" ? { toSoc: z } : {}),
                },
                mode === "none"
                  ? "Automatik ist aktiv."
                  : mode === "charge"
                    ? `Laden mit ${p} W bis ${z} % gesetzt.`
                    : `Entladen mit ${p} W gesetzt.`,
              )
            }
          />
          <div className="ui-zwischen">Notstromfunktion (Backup)</div>
          <Umschalter
            breit
            label="Notstromfunktion"
            disabled={zu}
            wert={sp.backup == null ? undefined : sp.backup ? "an" : "aus"}
            optionen={[
              { v: "aus", l: "Aus" },
              { v: "an", l: "An" },
            ]}
            onChange={(v) =>
              sende(id, "api/acspeicher/modbus/backup", { sourceId: id, on: v === "an" }, `Notstromfunktion ist ${v}.`)
            }
          />
        </>
      );
    }

    if (sp.control === "zendure") {
      return (
        <>
          {leistung}
          <div className="ui-reihe" style={{ marginTop: 10 }}>
            {(
              [
                ["charge", "Laden"],
                ["discharge", "Entladen"],
                ["idle", "Ruhe"],
              ] as const
            ).map(([mode, l]) => (
              <button
                key={mode}
                type="button"
                className="ui-btn"
                disabled={zu}
                onClick={() =>
                  sende(
                    id,
                    "api/acspeicher/zendure/mode",
                    { sourceId: id, mode, ...(mode !== "idle" ? { powerW: p } : {}) },
                    `${l} gesetzt.`,
                  )
                }
              >
                {l}
              </button>
            ))}
          </div>
        </>
      );
    }

    if (sp.control === "udp") {
      const modus = (mode: string, w?: number) =>
        sende(
          id,
          "api/marstek/mode",
          { mode, ...(w != null ? { power: w, durationS: udpDauer * 60 } : {}) },
          w == null
            ? `Modus ${mode} gesetzt.`
            : `${w < 0 ? "Laden" : "Entladen"} mit ${Math.abs(w)} W für ${udpDauer} Minuten gesetzt.`,
        );

      return (
        <>
          <div className="ui-zwischen" style={{ marginTop: 0 }}>
            Modus
          </div>
          <Umschalter
            breit
            label="Modus"
            disabled={zu}
            wert={sp.mode ?? undefined}
            optionen={[
              { v: "Auto", l: "Auto" },
              { v: "AI", l: "AI" },
              { v: "Manual", l: "Manuell" },
            ]}
            onChange={(m) =>
              m === "Manual"
                ? sende(id, "api/marstek/mode", { mode: m, power: 0 }, "Modus Manuell mit 0 W gesetzt.")
                : modus(m)
            }
          />
          <div style={{ marginTop: 10 }}>
            {leistung}
            <Zahlwahl
              label="Dauer"
              wert={udpDauer}
              einheit="min"
              min={0}
              max={1440}
              schritt={5}
              onChange={setUdpDauer}
            />
          </div>
          <div className="ui-reihe" style={{ marginTop: 10 }}>
            <button type="button" className="ui-btn" disabled={zu} onClick={() => modus("Passive", -p)}>
              Laden starten
            </button>
            <button type="button" className="ui-btn" disabled={zu} onClick={() => modus("Passive", p)}>
              Entladen starten
            </button>
          </div>
        </>
      );
    }

    return null;
  };

  const mehrere = (list?.length ?? 0) > 1 || dc.length > 1;
  const kopf = (kz: string | undefined, label: string) => (kz ? `${kz}: ${label}` : label);

  return (
    <Seite
      titel="Speicher"
      info={
        <>
          <p>
            Messwerte und Steuerung der Batteriespeicher. Laden und Entladen gilt, bis du wieder Automatik wählst. Dann
            regelt FLUX beziehungsweise der Speicher selbst.
          </p>
          <p>Die Reihenfolge bestimmt die Kürzel AC1, AC2 und so weiter, auch auf der Gesamtansicht.</p>
        </>
      }
    >
      {!list ? (
        <Karte>
          <div className="ui-leer">Daten werden geladen …</div>
        </Karte>
      ) : (
        list.length + dc.length === 0 && (
          <Karte>
            <div className="ui-leer">
              Es ist kein Speicher aktiv. Lege unter Einstellungen, Quellen eine neue mit der Rolle „AC-Speicher“ oder
              „DC-Speicher“ an.
            </div>
          </Karte>
        )
      )}

      {(list ?? []).map((sp, i) => {
        const felder =
          sp.connection === "udp"
            ? [
                {
                  label: "Batterieleistung",
                  value:
                    sp.batPowerW == null
                      ? "–"
                      : `${zahl(Math.abs(sp.batPowerW))} W, ${sp.batPowerW > 5 ? "lädt" : sp.batPowerW < -5 ? "entlädt" : "Ruhe"}`,
                },
                { label: "Netzleistung", value: sp.ongridPowerW ?? NaN, unit: "W" as string | undefined },
                { label: "PV-Leistung", value: sp.pvPowerW ?? NaN, unit: "W" },
                { label: "Temperatur", value: sp.tempC ?? NaN, unit: "°C" },
                { label: "Betriebsmodus", value: sp.mode ?? "–" },
              ]
            : (sp.fields ?? []);

        const soc = sp.connection === "udp" ? sp.soc : sp.values?.soc;
        const st = steuerung(sp);
        return (
          <Karte
            key={sp.sourceId}
            titel={kopf(sp.kuerzel, sp.label)}
            rechts={
              <>
                <span className={`ui-marke${sp.online === false ? "" : " an"}`}>
                  {sp.online === false ? "nicht erreichbar" : "erreichbar"}
                </span>
                {hoch("ac", i, sp.label)}
              </>
            }
          >
            <div className="ui-spalten">
              <div>
                {sp.online === false ? (
                  <p className="ui-fehler">Der Speicher antwortet nicht{sp.error ? ` (${sp.error})` : ""}.</p>
                ) : (
                  <>
                    {soc != null && <Akku soc={soc} />}
                    <Werteliste
                      zeilen={felder
                        .filter((f) => !("soc" in f && f.soc))
                        .map((f) => [f.label, wertText(f.value, f.unit)])}
                    />
                  </>
                )}
                {sp.device && (
                  <p className="ui-neben" style={{ marginTop: 8 }}>
                    {sp.device.model ?? "Modell unbekannt"}, Firmware {sp.device.firmware ?? "unbekannt"}, IP{" "}
                    {sp.device.ip ?? "unbekannt"}
                  </p>
                )}
              </div>
              <Sperre ab="bedienen">
                {sp.switchable &&
                  schalter(
                    sp.sourceId,
                    "Ausgang",
                    sp.switchSourceId ?? sp.sourceId,
                    sp.switchChannel ?? 0,
                    sp.switchState ?? null,
                  )}
                {st}
                {sp.control === "none" && !sp.switchable && (
                  <p className="ui-neben">Über {sp.connection.toUpperCase()} nur zum Ablesen angebunden.</p>
                )}
                {meldung(sp.sourceId)}
              </Sperre>
            </div>
            {sp.modules && sp.modules.length > 0 && (
              <>
                <h4 className="ui-zwischentitel">Batteriemodule</h4>
                <div className="ui-tabrahmen">
                  <table className="ui-tab">
                    <thead>
                      <tr>
                        <th scope="col">Modul</th>
                        <th scope="col">Ladestand</th>
                        <th scope="col">Zelle min.</th>
                        <th scope="col">Zelle max.</th>
                        <th scope="col">Abstand</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sp.modules.map((m) => (
                        <tr key={m.index}>
                          <th scope="row">{m.index}</th>
                          <td>{m.soc != null ? `${nf(m.soc, 1)} %` : "–"}</td>
                          <td>{m.cellMinV != null ? `${nf(m.cellMinV, 3)} V` : "–"}</td>
                          <td>{m.cellMaxV != null ? `${nf(m.cellMaxV, 3)} V` : "–"}</td>
                          <td className={m.imbalanceV != null && m.imbalanceV >= 0.05 ? "ui-schlecht" : ""}>
                            {m.imbalanceV != null ? `${nf(m.imbalanceV * 1000, 0)} mV` : "–"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
            {sp.raw && sp.raw.length > 0 && (
              <details className="ui-klapp" style={{ marginTop: 10 }}>
                <summary>Alle ausgelesenen Werte</summary>
                <Werteliste zweispaltig zeilen={sp.raw.map((f) => [f.label, wertText(f.value, f.unit)])} />
              </details>
            )}
          </Karte>
        );
      })}

      {dc.map((sp, i) => (
        <Karte
          key={sp.id}
          titel={kopf(sp.kuerzel, sp.label)}
          rechts={
            <>
              <span className={`ui-marke${sp.online ? " an" : ""}`}>{sp.online ? "Daten aktuell" : "keine Daten"}</span>
              {hoch("dc", i, sp.label)}
            </>
          }
        >
          {!sp.online && <p className="ui-fehler">Die verknüpften Quellen liefern keine aktuellen Werte.</p>}
          <div className="ui-spalten">
            <div>
              {sp.soc != null && <Akku soc={sp.soc} />}
              <Werteliste
                zeilen={[
                  [
                    <>Ladeleistung{sp.linkedPv && <div className="ui-neben">{sp.linkedPv.label}</div>}</>,
                    `${zahl(sp.ladeW)} W`,
                  ],
                  [
                    <>
                      Entladeleistung
                      {sp.linkedBatteryOut && <div className="ui-neben">{sp.linkedBatteryOut.label}</div>}
                    </>,
                    `${zahl(sp.entladeW == null ? null : Math.abs(sp.entladeW))} W`,
                  ],
                ]}
              />
            </div>
            <div>
              {sp.switches.map((s) => schalter(sp.id, s.label, s.id, s.channel, s.state ?? null))}
              {meldung(sp.id)}
            </div>
          </div>
          {sp.fields.length > 0 && (
            <details className="ui-klapp" style={{ marginTop: 10 }}>
              <summary>Messwerte der verknüpften Quellen</summary>
              <Werteliste
                zweispaltig
                zeilen={sp.fields.map((f) => [
                  <>
                    {f.label}
                    {f.from && <div className="ui-neben">{f.from}</div>}
                  </>,
                  wertText(f.value, f.unit),
                ])}
              />
            </details>
          )}
        </Karte>
      ))}

      {mehrere && (
        <div>
          <button type="button" className="ui-btn" aria-pressed={ordnen} onClick={() => setOrdnen(!ordnen)}>
            {ordnen ? "Reihenfolge fertig" : "Reihenfolge ändern"}
          </button>
        </div>
      )}
      <SpeicherVerluste />
      <Nur ab="verwalten">
        <BalancerLog />
      </Nur>
      <Weblinks
        roles="acBattery"
        titel="Weboberflächen der Speicher"
        weitere={dc.flatMap((s) => s.links.map((l) => ({ ...l, geraet: s.label })))}
      />
    </Seite>
  );
}

// Wirkungsgrad je Speicher: geladene gegen entladene Energie im Zeitraum.
interface VerlustReihe {
  periode: string;
  ladung: number;
  entladung: number;
  wirkungsgradProzent: number | null;
  verlustProzent: number | null;
}

interface VerlustSpeicher {
  id: string;
  label: string;
  typ: string;
  evaluable: boolean;
  hatDaten: boolean;
  hinweis: string | null;
  reihen: VerlustReihe[];
}

const LADEN = "#5b8db8",
  ENTLADEN = "#1f6b3b";

function SpeicherVerluste() {
  const heute = isoLokal();
  const [von, setVon] = useState(`${heute.slice(0, 7)}-01`);
  const [bis, setBis] = useState(heute);
  const [gran, setGran] = useState<"tag" | "monat">("tag");
  const [data, setData] = useState<VerlustSpeicher[] | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  useEffect(() => {
    if (von > bis) {
      setFehler("Der Beginn liegt nach dem Ende.");
      setData([]);
      return;
    }

    let ab = false;
    setFehler(null);
    setData(null);
    fetch(`api/speicherverluste?von=${von}&bis=${bis}&granularitaet=${gran}`)
      .then((r) => r.json())
      .then((j) => {
        if (ab) return;
        if (j.error) {
          setFehler(j.error);
          setData([]);
        } else {
          setData(j.speicher ?? []);
        }
      })
      .catch(() => {
        if (!ab) {
          setFehler("Die Auswertung konnte nicht geladen werden.");
          setData([]);
        }
      });

    return () => {
      ab = true;
    };
  }, [von, bis, gran]);

  const name = (p: string) => (p.length === 7 ? monatText(p) : p.split("-").reverse().join("."));

  return (
    <Karte
      titel="Wirkungsgrad und Verluste"
      rechts={
        <span className="ui-zeitraum">
          <Umschalter
            label="Auflösung"
            optionen={[
              { v: "tag", l: "je Tag" },
              { v: "monat", l: "je Monat" },
            ]}
            wert={gran}
            onChange={setGran}
          />
          <VonBis von={von} bis={bis} onVon={setVon} onBis={setBis} />
        </span>
      }
      info={
        <>
          <p>
            Der Wirkungsgrad ist der Anteil der geladenen Energie, den der Speicher wieder abgibt. Der Rest ist Verlust.
            Grundlage sind die viertelstündlich erfassten Energiemengen, die aus der Leistung berechnet werden.
          </p>
          <p>
            Über kurze Zeiträume ist der Wert ungenau, weil am Anfang und Ende unterschiedlich viel Energie im Speicher
            steckt. Einzelne Tage können deshalb auch über 100 % liegen.
          </p>
        </>
      }
    >
      {fehler && <p className="ui-fehler">{fehler}</p>}
      {!data && <div className="ui-leer">Auswertung wird geladen …</div>}
      {data?.map((sp) => {
        const r = sp.reihen.filter((x) => x.ladung > 0 || x.entladung > 0);
        const l = r.reduce((a, x) => a + x.ladung, 0);
        const e = r.reduce((a, x) => a + x.entladung, 0);
        const wg = l > 0 ? (e / l) * 100 : null;
        const jede = Math.max(1, Math.ceil(r.length / 5));
        return (
          <div key={sp.id}>
            <h4 className="ui-zwischentitel">
              {sp.label} <span className="ui-neben">{sp.typ}</span>
            </h4>
            {!sp.evaluable ? (
              <p className="ui-neben">{sp.hinweis}</p>
            ) : !sp.hatDaten || r.length === 0 ? (
              <p className="ui-neben">Für diesen Zeitraum liegen keine Lade- und Entladedaten vor.</p>
            ) : (
              <>
                <Kennzahlen>
                  <Kennzahl label="Wirkungsgrad" wert={wg == null ? "–" : nf(wg, 1)} einheit="%" />
                  <Kennzahl label="Verlust" wert={wg == null ? "–" : nf(l - e, 1)} einheit="kWh" />
                  <Kennzahl label="Geladen" wert={nf(l, 1)} einheit="kWh" />
                  <Kennzahl label="Entladen" wert={nf(e, 1)} einheit="kWh" />
                </Kennzahlen>
                <div style={{ marginTop: 10 }}>
                  <BalkenDiagramm
                    faktor={0.8}
                    nebeneinander
                    beschreibung={`Geladene und entladene Energie, ${sp.label}`}
                    anzahl={r.length}
                    xMitte
                    einheit="kWh"
                    nk={2}
                    xTicks={r
                      .map((x, i) => ({
                        i,
                        l:
                          x.periode.length === 7
                            ? `${Number(x.periode.slice(5))}/${x.periode.slice(2, 4)}`
                            : `${Number(x.periode.slice(8))}.${Number(x.periode.slice(5, 7))}.`,
                      }))
                      .filter((_, i) => i % jede === 0)}
                    titel={(i) => name(r[i].periode)}
                    extra={(i) =>
                      r[i].wirkungsgradProzent == null
                        ? []
                        : [{ label: "Wirkungsgrad", wert: `${nf(r[i].wirkungsgradProzent!, 0)} %` }]
                    }
                    balken={[
                      { id: "l", label: "Geladen", farbe: LADEN, werte: r.map((x) => x.ladung) },
                      { id: "e", label: "Entladen", farbe: ENTLADEN, werte: r.map((x) => x.entladung) },
                    ]}
                  />
                </div>
                <div className="ui-reihe">
                  <Legende
                    eintraege={[
                      { id: "l", label: "Geladen", farbe: LADEN },
                      { id: "e", label: "Entladen", farbe: ENTLADEN },
                    ]}
                  />
                  <ChartDownloadButton dateiname="speicher-wirkungsgrad" />
                </div>
                <details className="ui-klapp">
                  <summary>Werte als Tabelle</summary>
                  <div className="ui-tabrahmen">
                    <table className="ui-tab">
                      <thead>
                        <tr>
                          <th scope="col">{gran === "tag" ? "Tag" : "Monat"}</th>
                          <th scope="col">Geladen</th>
                          <th scope="col">Entladen</th>
                          <th scope="col">Wirkungsgrad</th>
                          <th scope="col">Verlust</th>
                        </tr>
                      </thead>
                      <tbody>
                        {r.map((x) => (
                          <tr key={x.periode}>
                            <th scope="row">{name(x.periode)}</th>
                            <td>{nf(x.ladung, 2)} kWh</td>
                            <td>{nf(x.entladung, 2)} kWh</td>
                            <td>{x.wirkungsgradProzent == null ? "–" : `${nf(x.wirkungsgradProzent, 1)} %`}</td>
                            <td>{x.verlustProzent == null ? "–" : `${nf(x.verlustProzent, 1)} %`}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              </>
            )}
          </div>
        );
      })}
      {data && data.length === 0 && !fehler && <p className="ui-neben">Es ist kein Speicher eingerichtet.</p>}
    </Karte>
  );
}
