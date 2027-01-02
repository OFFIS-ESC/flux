// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Speicher“: Livewerte und Steuerung der AC-Speicher, DC-Speicher am Wechselrichter,
// Wirkungsgrad und Verluste.

import { befehl } from "../rahmen/server";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { BalancerLog } from "./BalancerLog";
import { ChartDownloadButton } from "../ui/ChartDownloadButton";
import { zahlText } from "../ui/chartUtils";
import { monatText } from "../ui/MonthNav";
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
} from "../ui/Bausteine";
import { BalkenDiagramm } from "../ui/Diagramm";
import { VonBis, isoLokal } from "../ui/zeitraum";
import { darf, Nur, Sperre } from "../rahmen/rechte";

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

const zahl = (v: number | null | undefined, nk = 0) => (v == null || !isFinite(v) ? "–" : zahlText(v, nk));
const NACHKOMMASTELLEN: Record<string, number> = { kWh: 2, V: 1, A: 1, "°C": 1, "%": 0, W: 0 };

function wertText(v: Wert, einheit?: string): string {
  if (typeof v === "boolean") return v ? "ja" : "nein";
  if (typeof v !== "number") return `${v} ${einheit ?? ""}`.trim();
  return `${zahl(v, NACHKOMMASTELLEN[einheit ?? ""] ?? (Number.isInteger(v) ? 0 : 3))} ${einheit ?? ""}`.trim();
}

function Akku({ soc }: { soc: number }) {
  return (
    <>
      <div className="ui-akku-zeile">
        <span className="ui-akku-wert">
          {zahlText(soc, 0)} <span className="ui-kennzahl-einheit">%</span>
        </span>
        <span className="ui-neben">Ladezustand</span>
      </div>
      <div className="ui-akku">
        <div style={{ width: `${Math.max(0, Math.min(100, soc))}%` }} />
      </div>
    </>
  );
}

// Ladestand und Zellspannungen je Batteriemodul.
function Modultabelle({ module }: { module: NonNullable<Speicher["modules"]> }) {
  return (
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
          {module.map((modul) => (
            <tr key={modul.index}>
              <th scope="row">{modul.index}</th>
              <td>{modul.soc != null ? `${zahlText(modul.soc, 1)} %` : "–"}</td>
              <td>{modul.cellMinV != null ? `${zahlText(modul.cellMinV, 3)} V` : "–"}</td>
              <td>{modul.cellMaxV != null ? `${zahlText(modul.cellMaxV, 3)} V` : "–"}</td>
              <td className={modul.imbalanceV != null && modul.imbalanceV >= 0.05 ? "ui-schlecht" : ""}>
                {modul.imbalanceV != null ? `${zahlText(modul.imbalanceV * 1000, 0)} mV` : "–"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Bedienung eines Speichers, je nach Anbindung.
function SpeicherSteuerung({
  speicher,
  busy,
  power,
  setPower,
  ziel,
  setZiel,
  sende,
  udpDauer,
  setUdpDauer,
}: {
  speicher: Speicher;
  busy: string | null;
  power: Record<string, number>;
  setPower: React.Dispatch<React.SetStateAction<Record<string, number>>>;
  ziel: Record<string, number>;
  setZiel: React.Dispatch<React.SetStateAction<Record<string, number>>>;
  sende: (id: string, pfad: string, body: Record<string, unknown>, gut: string) => Promise<void>;
  udpDauer: number;
  setUdpDauer: React.Dispatch<React.SetStateAction<number>>;
}) {
  const id = speicher.sourceId;
  const beschaeftigt = busy === id;
  const leistungswert = power[id] ?? (speicher.control === "zendure" ? 300 : 800);
  const leistung = (
    <Zahlwahl
      label="Leistung"
      wert={leistungswert}
      einheit="W"
      min={0}
      max={5000}
      schritt={100}
      onChange={(v) => setPower((x) => ({ ...x, [id]: v }))}
    />
  );

  if (speicher.control === "modbus") {
    const zielLadestand = ziel[id] ?? speicher.chargeToSoc ?? 90;
    const NAMEN = { none: "Automatik", charge: "Laden", discharge: "Entladen" } as const;
    type M = keyof typeof NAMEN;
    const akt: M | undefined =
      speicher.forceMode == null
        ? undefined
        : speicher.forceMode === 1
          ? "charge"
          : speicher.forceMode === 2
            ? "discharge"
            : "none";

    return (
      <>
        {leistung}
        <Zahlwahl
          label="Ziel beim Laden"
          wert={zielLadestand}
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
          disabled={beschaeftigt}
          wert={akt}
          optionen={(Object.keys(NAMEN) as M[]).map((v) => ({ v, l: NAMEN[v] }))}
          onChange={(mode) =>
            sende(
              id,
              "api/acspeicher/modbus/force",
              {
                sourceId: id,
                mode,
                ...(mode !== "none" ? { powerW: leistungswert } : {}),
                ...(mode === "charge" ? { toSoc: zielLadestand } : {}),
              },
              mode === "none"
                ? "Automatik ist aktiv."
                : mode === "charge"
                  ? `Laden mit ${leistungswert} W bis ${zielLadestand} % gesetzt.`
                  : `Entladen mit ${leistungswert} W gesetzt.`,
            )
          }
        />
        <div className="ui-zwischen">Notstromfunktion (Backup)</div>
        <Umschalter
          breit
          label="Notstromfunktion"
          disabled={beschaeftigt}
          wert={speicher.backup == null ? undefined : speicher.backup ? "an" : "aus"}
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

  if (speicher.control === "zendure") {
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
          ).map(([mode, beschriftung]) => (
            <button
              key={mode}
              type="button"
              className="ui-btn"
              disabled={beschaeftigt}
              onClick={() =>
                sende(
                  id,
                  "api/acspeicher/zendure/mode",
                  { sourceId: id, mode, ...(mode !== "idle" ? { powerW: leistungswert } : {}) },
                  `${beschriftung} gesetzt.`,
                )
              }
            >
              {beschriftung}
            </button>
          ))}
        </div>
      </>
    );
  }

  if (speicher.control === "udp") {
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
          disabled={beschaeftigt}
          wert={speicher.mode ?? undefined}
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
          <Zahlwahl label="Dauer" wert={udpDauer} einheit="min" min={0} max={1440} schritt={5} onChange={setUdpDauer} />
        </div>
        <div className="ui-reihe" style={{ marginTop: 10 }}>
          <button
            type="button"
            className="ui-btn"
            disabled={beschaeftigt}
            onClick={() => modus("Passive", -leistungswert)}
          >
            Laden starten
          </button>
          <button
            type="button"
            className="ui-btn"
            disabled={beschaeftigt}
            onClick={() => modus("Passive", leistungswert)}
          >
            Entladen starten
          </button>
        </div>
      </>
    );
  }

  return null;
}

// Karte eines AC-Speichers mit Messwerten, Bedienung und Modulen.
function AcSpeicher({
  speicher,
  i,
  steuerung,
  kopf,
  hoch,
  schalter,
  meldung,
}: {
  speicher: Speicher;
  i: number;
  steuerung: (speicher: Speicher) => ReactNode;
  kopf: (kz: string | undefined, label: string) => string;
  hoch: (art: "ac" | "dc", i: number, label: string) => false | React.JSX.Element;
  schalter: (id: string, label: string, quelle: string, kanal: number, zustand: boolean | null) => React.JSX.Element;
  meldung: (id: string) => React.JSX.Element;
}) {
  const felder =
    speicher.connection === "udp"
      ? [
          {
            label: "Batterieleistung",
            value:
              speicher.batPowerW == null
                ? "–"
                : `${zahl(Math.abs(speicher.batPowerW))} W, ${speicher.batPowerW > 5 ? "lädt" : speicher.batPowerW < -5 ? "entlädt" : "Ruhe"}`,
          },
          { label: "Netzleistung", value: speicher.ongridPowerW ?? NaN, unit: "W" as string | undefined },
          { label: "PV-Leistung", value: speicher.pvPowerW ?? NaN, unit: "W" },
          { label: "Temperatur", value: speicher.tempC ?? NaN, unit: "°C" },
          { label: "Betriebsmodus", value: speicher.mode ?? "–" },
        ]
      : (speicher.fields ?? []);

  const soc = speicher.connection === "udp" ? speicher.soc : speicher.values?.soc;
  const inhalt = steuerung(speicher);
  return (
    <Karte
      titel={kopf(speicher.kuerzel, speicher.label)}
      rechts={
        <>
          <span className={`ui-marke${speicher.online === false ? "" : " an"}`}>
            {speicher.online === false ? "nicht erreichbar" : "erreichbar"}
          </span>
          {hoch("ac", i, speicher.label)}
        </>
      }
    >
      <div className="ui-spalten">
        <div>
          {speicher.online === false ? (
            <p className="ui-fehler">Der Speicher antwortet nicht{speicher.error ? ` (${speicher.error})` : ""}.</p>
          ) : (
            <>
              {soc != null && <Akku soc={soc} />}
              <Werteliste
                zeilen={felder.filter((f) => !("soc" in f && f.soc)).map((f) => [f.label, wertText(f.value, f.unit)])}
              />
            </>
          )}
          {speicher.device && (
            <p className="ui-neben" style={{ marginTop: 8 }}>
              {speicher.device.model ?? "Modell unbekannt"}, Firmware {speicher.device.firmware ?? "unbekannt"}, IP{" "}
              {speicher.device.ip ?? "unbekannt"}
            </p>
          )}
        </div>
        <Sperre ab="bedienen">
          {speicher.switchable &&
            schalter(
              speicher.sourceId,
              "Ausgang",
              speicher.switchSourceId ?? speicher.sourceId,
              speicher.switchChannel ?? 0,
              speicher.switchState ?? null,
            )}
          {inhalt}
          {speicher.control === "none" && !speicher.switchable && (
            <p className="ui-neben">Über {speicher.connection.toUpperCase()} nur zum Ablesen angebunden.</p>
          )}
          {meldung(speicher.sourceId)}
        </Sperre>
      </div>
      {speicher.modules && speicher.modules.length > 0 && (
        <>
          <h4 className="ui-zwischentitel">Batteriemodule</h4>
          <Modultabelle module={speicher.modules} />
        </>
      )}
      {speicher.raw && speicher.raw.length > 0 && (
        <details className="ui-klapp" style={{ marginTop: 10 }}>
          <summary>Alle ausgelesenen Werte</summary>
          <Werteliste zweispaltig zeilen={speicher.raw.map((f) => [f.label, wertText(f.value, f.unit)])} />
        </details>
      )}
    </Karte>
  );
}

// Karte eines DC-Speichers mit den Werten der verknüpften Quellen.
function DcSpeicherKarte({
  speicher,
  i,
  kopf,
  hoch,
  schalter,
  meldung,
}: {
  speicher: DcSpeicher;
  i: number;
  kopf: (kz: string | undefined, label: string) => string;
  hoch: (art: "ac" | "dc", i: number, label: string) => false | React.JSX.Element;
  schalter: (id: string, label: string, quelle: string, kanal: number, zustand: boolean | null) => React.JSX.Element;
  meldung: (id: string) => React.JSX.Element;
}) {
  return (
    <Karte
      titel={kopf(speicher.kuerzel, speicher.label)}
      rechts={
        <>
          <span className={`ui-marke${speicher.online ? " an" : ""}`}>
            {speicher.online ? "Daten aktuell" : "keine Daten"}
          </span>
          {hoch("dc", i, speicher.label)}
        </>
      }
    >
      {!speicher.online && <p className="ui-fehler">Die verknüpften Quellen liefern keine aktuellen Werte.</p>}
      <div className="ui-spalten">
        <div>
          {speicher.soc != null && <Akku soc={speicher.soc} />}
          <Werteliste
            zeilen={[
              [
                <>Ladeleistung{speicher.linkedPv && <div className="ui-neben">{speicher.linkedPv.label}</div>}</>,
                `${zahl(speicher.ladeW)} W`,
              ],
              [
                <>
                  Entladeleistung
                  {speicher.linkedBatteryOut && <div className="ui-neben">{speicher.linkedBatteryOut.label}</div>}
                </>,
                `${zahl(speicher.entladeW == null ? null : Math.abs(speicher.entladeW))} W`,
              ],
            ]}
          />
        </div>
        <div>
          {speicher.switches.map((s) => schalter(speicher.id, s.label, s.id, s.channel, s.state ?? null))}
          {meldung(speicher.id)}
        </div>
      </div>
      {speicher.fields.length > 0 && (
        <details className="ui-klapp" style={{ marginTop: 10 }}>
          <summary>Messwerte der verknüpften Quellen</summary>
          <Werteliste
            zweispaltig
            zeilen={speicher.fields.map((f) => [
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
  );
}

export function AcSpeicherPage() {
  const [list, setList] = useState<Speicher[] | null>(null);
  const [dcSpeicher, setDcSpeicher] = useState<DcSpeicher[]>([]);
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
      .then((daten) => {
        const speicherliste: Speicher[] = daten.speicher ?? [];
        // Bekannten Steuerungsstand behalten, bis die eigene Abfrage ihn erneuert.
        setList((prev) =>
          speicherliste.map((speicher) => {
            const alt = prev?.find((x) => x.sourceId === speicher.sourceId);
            return alt
              ? {
                  ...speicher,
                  mode: speicher.mode ?? alt.mode,
                  forceMode: speicher.forceMode ?? alt.forceMode,
                  chargeToSoc: speicher.chargeToSoc ?? alt.chargeToSoc,
                  backup: speicher.backup ?? alt.backup,
                }
              : speicher;
          }),
        );

        for (const speicher of speicherliste) {
          if (speicher.control !== "modbus" || !speicher.sourceId) continue;
          fetch(`api/acspeicher/modbus/control-status?sourceId=${encodeURIComponent(speicher.sourceId)}`)
            .then((r) => r.json())
            .then((steuerung) => {
              if (steuerung?.ok) {
                setList((prev) =>
                  (prev ?? []).map((x) =>
                    x.sourceId === speicher.sourceId
                      ? {
                          ...x,
                          mode: steuerung.mode,
                          forceMode: steuerung.forceMode,
                          chargeToSoc: steuerung.chargeToSoc,
                          backup: steuerung.backup,
                        }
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
      .then((d) => setDcSpeicher(d.speicher ?? []))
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
      const antwort = await fetch(pfad, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const ergebnis = await antwort.json().catch(() => ({ ok: antwort.ok }));
      setMsg((m) => ({
        ...m,
        [id]: ergebnis.ok
          ? { ok: true, text: gut }
          : { ok: false, text: ergebnis.error ?? "Der Befehl wurde nicht angenommen." },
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
      const n = tausche(dcSpeicher, "DC");
      setDcSpeicher(n);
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

  const schalter = (id: string, label: string, quelle: string, kanal: number, zustand: boolean | null) => (
    <div key={`${quelle}:${kanal}`} className="ui-schritt">
      <div className="ui-schritt-text">
        <div>{label}</div>
        {zustand == null && <div className="ui-neben">Zustand unbekannt</div>}
      </div>
      <Umschalter
        label={label}
        disabled={busy === id}
        optionen={[
          { v: "aus", l: "Aus" },
          { v: "ein", l: "Ein" },
        ]}
        wert={zustand == null ? undefined : zustand ? "ein" : "aus"}
        onChange={(v) => schalte(id, quelle, kanal, v === "ein")}
      />
    </div>
  );

  const steuerung = (speicher: Speicher): ReactNode => (
    <SpeicherSteuerung
      speicher={speicher}
      busy={busy}
      power={power}
      setPower={setPower}
      ziel={ziel}
      setZiel={setZiel}
      sende={sende}
      udpDauer={udpDauer}
      setUdpDauer={setUdpDauer}
    />
  );

  const mehrere = (list?.length ?? 0) > 1 || dcSpeicher.length > 1;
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
        list.length + dcSpeicher.length === 0 && (
          <Karte>
            <div className="ui-leer">
              Es ist kein Speicher aktiv. Lege unter Einstellungen, Quellen eine neue mit der Rolle „AC-Speicher“ oder
              „DC-Speicher“ an.
            </div>
          </Karte>
        )
      )}

      {(list ?? []).map((speicher, i) => (
        <AcSpeicher
          key={speicher.sourceId}
          speicher={speicher}
          i={i}
          steuerung={steuerung}
          kopf={kopf}
          hoch={hoch}
          schalter={schalter}
          meldung={meldung}
        />
      ))}

      {dcSpeicher.map((speicher, i) => (
        <DcSpeicherKarte
          key={speicher.id}
          speicher={speicher}
          i={i}
          kopf={kopf}
          hoch={hoch}
          schalter={schalter}
          meldung={meldung}
        />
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
        weitere={dcSpeicher.flatMap((s) => s.links.map((l) => ({ ...l, geraet: s.label })))}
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

    let abgebrochen = false;
    setFehler(null);
    setData(null);
    fetch(`api/speicherverluste?von=${von}&bis=${bis}&granularitaet=${gran}`)
      .then((r) => r.json())
      .then((j) => {
        if (abgebrochen) return;
        if (j.error) {
          setFehler(j.error);
          setData([]);
        } else {
          setData(j.speicher ?? []);
        }
      })
      .catch(() => {
        if (!abgebrochen) {
          setFehler("Die Auswertung konnte nicht geladen werden.");
          setData([]);
        }
      });

    return () => {
      abgebrochen = true;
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
      {data?.map((speicher) => {
        const reihen = speicher.reihen.filter((x) => x.ladung > 0 || x.entladung > 0);
        const geladen = reihen.reduce((a, x) => a + x.ladung, 0);
        const entladen = reihen.reduce((a, x) => a + x.entladung, 0);
        const wirkungsgrad = geladen > 0 ? (entladen / geladen) * 100 : null;
        const jede = Math.max(1, Math.ceil(reihen.length / 5));
        return (
          <div key={speicher.id}>
            <h4 className="ui-zwischentitel">
              {speicher.label} <span className="ui-neben">{speicher.typ}</span>
            </h4>
            {!speicher.evaluable ? (
              <p className="ui-neben">{speicher.hinweis}</p>
            ) : !speicher.hatDaten || reihen.length === 0 ? (
              <p className="ui-neben">Für diesen Zeitraum liegen keine Lade- und Entladedaten vor.</p>
            ) : (
              <>
                <Kennzahlen>
                  <Kennzahl
                    label="Wirkungsgrad"
                    wert={wirkungsgrad == null ? "–" : zahlText(wirkungsgrad, 1)}
                    einheit="%"
                  />
                  <Kennzahl
                    label="Verlust"
                    wert={wirkungsgrad == null ? "–" : zahlText(geladen - entladen, 1)}
                    einheit="kWh"
                  />
                  <Kennzahl label="Geladen" wert={zahlText(geladen, 1)} einheit="kWh" />
                  <Kennzahl label="Entladen" wert={zahlText(entladen, 1)} einheit="kWh" />
                </Kennzahlen>
                <div style={{ marginTop: 10 }}>
                  <BalkenDiagramm
                    faktor={0.8}
                    nebeneinander
                    beschreibung={`Geladene und entladene Energie, ${speicher.label}`}
                    anzahl={reihen.length}
                    xMitte
                    einheit="kWh"
                    nachkommastellen={2}
                    xTicks={reihen
                      .map((x, i) => ({
                        i,
                        l:
                          x.periode.length === 7
                            ? `${Number(x.periode.slice(5))}/${x.periode.slice(2, 4)}`
                            : `${Number(x.periode.slice(8))}.${Number(x.periode.slice(5, 7))}.`,
                      }))
                      .filter((_, i) => i % jede === 0)}
                    titel={(i) => name(reihen[i].periode)}
                    extra={(i) =>
                      reihen[i].wirkungsgradProzent == null
                        ? []
                        : [{ label: "Wirkungsgrad", wert: `${zahlText(reihen[i].wirkungsgradProzent!, 0)} %` }]
                    }
                    balken={[
                      { id: "l", label: "Geladen", farbe: LADEN, werte: reihen.map((x) => x.ladung) },
                      { id: "e", label: "Entladen", farbe: ENTLADEN, werte: reihen.map((x) => x.entladung) },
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
                        {reihen.map((x) => (
                          <tr key={x.periode}>
                            <th scope="row">{name(x.periode)}</th>
                            <td>{zahlText(x.ladung, 2)} kWh</td>
                            <td>{zahlText(x.entladung, 2)} kWh</td>
                            <td>{x.wirkungsgradProzent == null ? "–" : `${zahlText(x.wirkungsgradProzent, 1)} %`}</td>
                            <td>{x.verlustProzent == null ? "–" : `${zahlText(x.verlustProzent, 1)} %`}</td>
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
