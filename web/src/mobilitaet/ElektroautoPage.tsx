// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Elektroauto“: Ladezustand und Laden über evcc, Fahrzeug und Ladevorgänge zu Hause und unterwegs.

import { ladestand, type FahrzeugKurz } from "./ladestand";
import { useEffect, useState, useMemo } from "react";
import { createPortal } from "react-dom";
import { ChartDownloadButton } from "../ui/ChartDownloadButton";
import { MonthNav, monatText } from "../ui/MonthNav";
import { FahrzeugKarte } from "./FahrzeugKarte";
import { zahlText } from "../ui/chartUtils";
import {
  Blaettern,
  Hinweisbox,
  Karte,
  Legende,
  Schrittwahl,
  Seite,
  Umschalter,
  Werteliste,
  useAusblenden,
} from "../ui/Bausteine";
import { BalkenDiagramm } from "../ui/Diagramm";
import { dfarbe } from "../ui/design";
import { LADE_FARBEN } from "../ui/farben";
import { Dialog } from "../start/KachelTeile";
import { DatumFeld, Formular, TextFeld, ZahlFeld } from "../ui/Formular";
import { isoLokal } from "../ui/zeitraum";
import { Nur, Sperre, darf } from "../rahmen/rechte";
import { sende } from "../rahmen/server";

interface EvccSession {
  created: string;
  finished: string;
  loadpoint: string;
  vehicle: string;
  chargedEnergy: number;
  chargeDurationS?: number;
  solarPercentage?: number;
  price?: number;
  avgPowerW?: number;
}

// Ladevorgang unterwegs: im Ladeplaner als geladen eingetragen oder hier von Hand (dann mit id).
interface Unterwegs {
  id?: string;
  datum: string;
  anbieter: string;
  kwh: number;
  kosten: number | null;
  guthaben?: number;
}

interface EvccDev {
  sourceId: string;
  label: string;
  ok: boolean;
  error?: string;
  title?: string;
  mode?: string;
  connected?: boolean;
  charging?: boolean;
  chargePower?: number;
  chargedEnergy?: number;
  sessionEnergy?: number;
  vehicleSoc?: number;
  vehicleRange?: number;
  vehicleTitle?: string;
  limitSoc?: number;
  phasesActive?: number;
  chargeDuration?: number;
  chargeRemainingDuration?: number;
  phasesConfigured?: number;
  minCurrent?: number;
  maxCurrent?: number;
  alwaysCharge?: string;
  neueModusApi?: boolean;
  phasesEnabled?: number;
  phasen1p3p?: boolean;
  nurLesen?: boolean;
  statusBekannt?: boolean;
}

const MODI: Array<{ v: string; l: string }> = [
  { v: "off", l: "Aus" },
  { v: "smart", l: "Smart" },
  { v: "now", l: "Schnell" },
];

// --- Ladehistorie: Barchart (Sonne/Netz), Detailtabelle, Spinnendiagramm ---
function LadehistorieBlock() {
  const [sessions, setSessions] = useState<EvccSession[]>([]);
  const [extern, setExtern] = useState<Unterwegs[]>([]);
  const [laden, setLaden] = useState(true);
  const [fehler, setFehler] = useState<string | null>(null);
  const [ebene, setEbene] = useState<"monat" | "jahr" | "gesamt">("monat");
  const [jahr, setJahr] = useState<number>(new Date().getFullYear());
  const [monat, setMonat] = useState<number>(new Date().getMonth()); // 0-basiert
  const [aus, toggle] = useAusblenden();

  const [form, setForm] = useState<Unterwegs | null>(null);
  const ladeExtern = () =>
    fetch("api/ladeplaner/unterwegs")
      .then((r) => r.json())
      .then((j) => {
        if (j?.ok) setExtern([...j.ladeplaner, ...j.eigene]);
      })
      .catch(() => {
        /* ohne Ladevorgänge unterwegs weiter */
      });

  useEffect(() => {
    fetch("api/evcc/sessions")
      .then((r) => r.json())
      .then((j) => {
        if (j.ok) {
          setSessions(j.sessions ?? []);
        } else {
          setFehler(j.error ?? "Historie nicht verfügbar");
        }

        setLaden(false);
      })
      .catch(() => {
        setFehler("Historie nicht verfügbar");
        setLaden(false);
      });

    void ladeExtern();
  }, []);

  // Verfügbare Jahre aus den Daten (evcc + extern).
  const jahre = useMemo(() => {
    const set = new Set<number>();
    for (const s of sessions) {
      const d = new Date(s.created);
      if (!isNaN(d.getTime())) set.add(d.getFullYear());
    }
    for (const e of extern) {
      const d = new Date(`${e.datum}T12:00`);
      if (!isNaN(d.getTime())) set.add(d.getFullYear());
    }
    return [...set].sort((a, b) => b - a);
  }, [sessions, extern]);

  // Kennzahl-Helfer: Sonne-/Netz-Anteil einer Session in kWh.
  const sonneKwh = (s: EvccSession) => s.chargedEnergy * ((s.solarPercentage ?? 0) / 100);
  const netzKwh = (s: EvccSession) => s.chargedEnergy * (1 - (s.solarPercentage ?? 0) / 100);

  // Balken-Daten je nach Ebene.
  const balken = useMemo(() => {
    if (ebene === "monat") {
      // Ein Balken je Tag des gewählten Monats.
      const tage = new Date(jahr, monat + 1, 0).getDate();
      const arr = Array.from({ length: tage }, (_, i) => ({ label: String(i + 1), sonne: 0, netz: 0, extern: 0 }));
      for (const s of sessions) {
        const d = new Date(s.created);
        if (d.getFullYear() === jahr && d.getMonth() === monat) {
          const idx = d.getDate() - 1;
          arr[idx].sonne += sonneKwh(s);
          arr[idx].netz += netzKwh(s);
        }
      }

      for (const e of extern) {
        const d = new Date(`${e.datum}T12:00`);
        if (d.getFullYear() === jahr && d.getMonth() === monat) arr[d.getDate() - 1].extern += e.kwh;
      }
      return arr;
    }

    if (ebene === "jahr") {
      // Ein Balken je Monat des gewählten Jahres.
      const namen = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
      const arr = namen.map((n) => ({ label: n, sonne: 0, netz: 0, extern: 0 }));
      for (const s of sessions) {
        const d = new Date(s.created);
        if (d.getFullYear() === jahr) {
          arr[d.getMonth()].sonne += sonneKwh(s);
          arr[d.getMonth()].netz += netzKwh(s);
        }
      }

      for (const e of extern) {
        const d = new Date(`${e.datum}T12:00`);
        if (d.getFullYear() === jahr) arr[d.getMonth()].extern += e.kwh;
      }
      return arr;
    }

    // Gesamt: ein Balken je Jahr.
    const proJahr = new Map<number, { sonne: number; netz: number; extern: number }>();
    const hol = (y: number) => {
      if (!proJahr.has(y)) proJahr.set(y, { sonne: 0, netz: 0, extern: 0 });
      return proJahr.get(y)!;
    };
    for (const s of sessions) {
      const d = new Date(s.created);
      const e = hol(d.getFullYear());
      e.sonne += sonneKwh(s);
      e.netz += netzKwh(s);
    }

    for (const x of extern) {
      const d = new Date(`${x.datum}T12:00`);
      hol(d.getFullYear()).extern += x.kwh;
    }
    return [...proJahr.keys()].sort().map((y) => ({
      label: String(y),
      sonne: proJahr.get(y)!.sonne,
      netz: proJahr.get(y)!.netz,
      extern: proJahr.get(y)!.extern,
    }));
  }, [sessions, extern, ebene, jahr, monat]);

  // Alle Ladevorgänge des Zeitraums in einer Liste, nach Zeit. Unterwegs ist nur der Tag bekannt, sie stehen am Ende
  // des Tages.
  const liste = useMemo((): Ladung[] => {
    const passt = (iso: string) => {
      const d = new Date(iso);
      return ebene === "gesamt" || (d.getFullYear() === jahr && (ebene === "jahr" || d.getMonth() === monat));
    };

    return [
      ...sessions
        .filter((s) => passt(s.created))
        .map((s): Ladung => ({
          ort: "zuhause",
          zeit: s.created,
          sort: new Date(s.created).getTime(),
          kwh: s.chargedEnergy,
          sonne: s.solarPercentage,
          kosten: s.price,
          dauer: s.chargeDurationS,
          leistungW: s.avgPowerW,
        })),
      ...extern
        .filter((e) => passt(`${e.datum}T12:00`))
        .map((e): Ladung => ({
          ort: "unterwegs",
          zeit: e.datum,
          sort: new Date(`${e.datum}T23:59:59`).getTime(),
          kwh: e.kwh,
          kosten: e.kosten ?? undefined,
          eintrag: e,
        })),
    ].sort((x, y) => x.sort - y.sort);
  }, [sessions, extern, ebene, jahr, monat]);

  if (laden) {
    return (
      <Karte titel="Ladevorgänge">
        <div className="ui-leer">Daten werden geladen …</div>
      </Karte>
    );
  }

  const monatstext = `${jahr}-${String(monat + 1).padStart(2, "0")}`;
  const setYm = (v: string) => {
    const [y, m] = v.split("-").map(Number);
    setJahr(y);
    setMonat(m - 1);
  };

  const diesesJahr = new Date().getFullYear();
  const reihen = [
    { id: "netz", label: "Netz", farbe: LADE_FARBEN.netz as string, werte: balken.map((b) => b.netz) },
    { id: "sonne", label: "Sonne", farbe: LADE_FARBEN.sonne as string, werte: balken.map((b) => b.sonne) },
    ...(extern.length > 0
      ? [
          {
            id: "extern",
            label: "Unterwegs",
            farbe: LADE_FARBEN.unterwegs as string,
            werte: balken.map((b) => b.extern),
          },
        ]
      : []),
  ];

  const xTicks =
    ebene === "monat"
      ? [1, 8, 15, 22, 29].filter((d) => d <= balken.length).map((d) => ({ i: d - 1, l: `${d}.` }))
      : balken.map((b, i) => ({ i, l: b.label })).filter((_, i) => ebene !== "jahr" || i % 2 === 0);
  const zeitraumText = ebene === "monat" ? monatText(monatstext) : ebene === "jahr" ? String(jahr) : "alle Jahre";

  return (
    <Karte
      titel="Ladevorgänge"
      zusatz="in kWh"
      rechts={
        <>
          <Umschalter
            label="Zeitraum"
            optionen={[
              { v: "monat", l: "Monat" },
              { v: "jahr", l: "Jahr" },
              { v: "gesamt", l: "Gesamt" },
            ]}
            wert={ebene}
            onChange={setEbene}
          />
          {ebene === "monat" && <MonthNav value={monatstext} onChange={setYm} />}
          {ebene === "jahr" && (
            <Blaettern
              text={String(jahr)}
              zurueckText="Vorheriges Jahr"
              vorText="Nächstes Jahr"
              zurueck={() => setJahr(jahr - 1)}
              vor={jahr < diesesJahr ? () => setJahr(jahr + 1) : undefined}
            />
          )}
          <ChartDownloadButton dateiname="ladehistorie" />
        </>
      }
    >
      <BalkenDiagramm
        beschreibung={`Geladene Energie, ${zeitraumText}`}
        anzahl={balken.length}
        xMitte
        xTicks={xTicks}
        einheit="kWh"
        nachkommastellen={1}
        summe
        titel={(i) => {
          if (ebene === "monat") return `${i + 1}. ${monatText(monatstext)}`;
          if (ebene === "jahr") return `${balken[i]?.label} ${jahr}`;
          return balken[i]?.label ?? "";
        }}
        balken={reihen.filter((r) => !aus.has(r.id))}
      />
      <Legende
        aus={aus}
        onToggle={toggle}
        eintraege={reihen.map((r) => ({
          id: r.id,
          label: r.label,
          farbe: r.farbe,
          wert: `${zahlText(
            r.werte.reduce((x, y) => x + y, 0),
            0,
          )} kWh`,
        }))}
      />

      {/* Jahr und Gesamt: Sonnenanteil je Monat als Netzdiagramm */}
      {ebene === "jahr" && <SpinneSonnenanteil sessions={sessions} jahre={[jahr]} />}
      {ebene === "gesamt" && jahre.length > 0 && (
        <SpinneSonnenanteil sessions={sessions} jahre={[...jahre].sort((a, b) => a - b)} />
      )}

      {fehler && <Hinweisbox>Die Ladevorgänge zu Hause fehlen gerade: {fehler}</Hinweisbox>}

      <LadungenTabelle
        key={ebene}
        liste={liste}
        offen={ebene === "monat"}
        zeitraum={zeitraumText}
        bearbeite={setForm}
      />
      <p className="ui-neben zg-link">
        Was du im <a href="#/ladeplaner">Ladeplaner</a> als geladen einträgst, erscheint hier von selbst. Dort änderst
        du es auch.
      </p>
      <Nur ab="verwalten">
        <button
          type="button"
          className="ui-btn"
          onClick={() =>
            setForm({
              datum: ebene !== "monat" || monatstext === isoLokal().slice(0, 7) ? isoLokal() : `${monatstext}-01`,
              anbieter: "",
              kwh: 0,
              kosten: null,
            })
          }
        >
          Ladevorgang eintragen
        </button>
      </Nur>
      {form &&
        createPortal(
          <UnterwegsDialog
            start={form}
            schliesse={() => setForm(null)}
            fertig={(datum) => {
              setForm(null);
              if (datum) setYm(datum.slice(0, 7));
              void ladeExtern();
            }}
          />,
          document.querySelector(".content") ?? document.body,
        )}
    </Karte>
  );
}

const anzahlText = (n: number) => (n === 1 ? "1 Ladevorgang" : `${n} Ladevorgänge`);

const fmtDauer = (s?: number) => {
  if (!s || s <= 0) return "–";
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  return h > 0 ? `${h}:${String(m).padStart(2, "0")} h` : `${m} min`;
};

const fmtZeit = (iso: string) => {
  try {
    return new Date(iso).toLocaleString("de-DE", {
      day: "2-digit",
      month: "2-digit",
      year: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
};

// Ein Ladevorgang, gleich wo. Was unterwegs nicht bekannt ist (Sonne, Dauer, Leistung), bleibt leer.
type Ort = "zuhause" | "unterwegs";

interface Ladung {
  ort: Ort;
  zeit: string;
  sort: number;
  kwh: number;
  sonne?: number;
  kosten?: number;
  dauer?: number;
  leistungW?: number;
  eintrag?: Unterwegs;
}

const ORTE: Array<[Ort, string, string]> = [
  ["zuhause", "Zu Hause", LADE_FARBEN.netz],
  ["unterwegs", "Unterwegs", LADE_FARBEN.unterwegs],
];

// Alle Ladevorgänge in einer Tabelle. Beide Orte lassen sich ausblenden, die Gesamtsumme folgt dem, was zu sehen ist.
function LadungenTabelle({
  liste,
  offen,
  zeitraum,
  bearbeite,
}: {
  liste: Ladung[];
  offen: boolean;
  zeitraum: string;
  bearbeite: (e: Unterwegs) => void;
}) {
  const [aus, toggle] = useAusblenden();
  const [einzeln, setEinzeln] = useState(offen);
  if (!liste.length) return <p className="ui-neben ui-abstand">Keine Ladevorgänge, {zeitraum}.</p>;
  const summe = (ladungen: Ladung[]) => {
    const mitSonne = ladungen.filter((x) => x.sonne != null);
    const sonnenKwh = mitSonne.reduce((s, x) => s + x.kwh, 0);
    return {
      n: ladungen.length,
      kwh: ladungen.reduce((s, x) => s + x.kwh, 0),
      sonne: sonnenKwh > 0 ? mitSonne.reduce((s, x) => s + x.kwh * x.sonne!, 0) / sonnenKwh : null,
      kosten: ladungen.some((x) => x.kosten != null) ? ladungen.reduce((s, x) => s + (x.kosten ?? 0), 0) : null,
      dauer: ladungen.reduce((s, x) => s + (x.dauer ?? 0), 0),
    };
  };

  const vorhandene = ORTE.filter(([o]) => liste.some((x) => x.ort === o));
  const sichtbar = liste.filter((x) => !aus.has(x.ort));
  const zeigt = vorhandene.filter(([o]) => !aus.has(o));
  const euro = (v: number | null | undefined) => (v != null ? `${zahlText(v, 2)} €` : "–");
  const mitHaus = zeigt.some(([o]) => o === "zuhause");
  const fuss = (titel: string, ladungen: Ladung[], farbe?: string, nurOrt?: boolean) => {
    const summen = summe(ladungen);
    return (
      <tr key={titel}>
        <th scope="row">
          {farbe && <span className="ui-punkt" style={{ background: dfarbe(farbe) }} />}
          {titel}
        </th>
        <td className="ea-ort">{anzahlText(summen.n)}</td>
        <td>{zahlText(summen.kwh, 1)} kWh</td>
        {mitHaus && <td>{nurOrt && summen.sonne != null ? `${Math.round(summen.sonne)} %` : ""}</td>}
        <td>{euro(summen.kosten)}</td>
        {mitHaus && (
          <>
            <td>{nurOrt && summen.dauer > 0 ? fmtDauer(summen.dauer) : ""}</td>
            <td></td>
          </>
        )}
      </tr>
    );
  };

  return (
    <div className="ui-abstand">
      <h4 className="ui-zwischentitel">Alle Ladevorgänge, {zeitraum}</h4>
      {vorhandene.length > 1 && (
        <Legende
          aus={aus}
          onToggle={(o) => toggle(o)}
          eintraege={vorhandene.map(([o, l, farbe]) => {
            const s = summe(liste.filter((x) => x.ort === o));
            return { id: o, label: l, farbe, wert: `${zahlText(s.kwh, 1)} kWh` };
          })}
        />
      )}
      {!sichtbar.length ? (
        <p className="ui-neben">Beide Ladeorte sind ausgeblendet.</p>
      ) : (
        <div className="ui-tabrahmen">
          <table className="ui-tab ui-tab-umbruch">
            <thead>
              <tr>
                <th scope="col">Beginn</th>
                <th scope="col" className="ea-ort">
                  Ort
                </th>
                <th scope="col">Geladen</th>
                {mitHaus && <th scope="col">Sonne</th>}
                <th scope="col">Kosten</th>
                {mitHaus && (
                  <>
                    <th scope="col">Dauer</th>
                    <th scope="col">Leistung im Mittel</th>
                  </>
                )}
              </tr>
            </thead>
            {einzeln && (
              <tbody>
                {sichtbar.map((ladung, i) => {
                  const unterwegs = ladung.eintrag;
                  return (
                    <tr key={unterwegs?.id ?? `${ladung.ort}${i}`}>
                      <th scope="row">
                        {unterwegs
                          ? new Date(`${ladung.zeit}T12:00`).toLocaleDateString("de-DE", {
                              day: "2-digit",
                              month: "2-digit",
                              year: "2-digit",
                            })
                          : fmtZeit(ladung.zeit)}
                      </th>
                      <td className="ea-ort">
                        <span
                          className="ui-punkt"
                          style={{ background: dfarbe(ORTE.find(([o]) => o === ladung.ort)![2]) }}
                        />
                        {!unterwegs ? (
                          "Zu Hause"
                        ) : unterwegs.id && darf("verwalten") ? (
                          <button
                            type="button"
                            className="ui-link"
                            aria-label={`${unterwegs.anbieter} bearbeiten`}
                            onClick={() => bearbeite(unterwegs)}
                          >
                            {unterwegs.anbieter}
                          </button>
                        ) : (
                          unterwegs.anbieter
                        )}
                      </td>
                      <td>{zahlText(ladung.kwh, 1)} kWh</td>
                      {mitHaus && <td>{ladung.sonne != null ? `${Math.round(ladung.sonne)} %` : "–"}</td>}
                      <td>
                        {euro(ladung.kosten)}
                        {(unterwegs?.guthaben ?? 0) > 0.005 && (
                          <div className="ui-neben">
                            + {zahlText(unterwegs!.guthaben!, 2)} €<br />
                            Guthaben
                          </div>
                        )}
                      </td>
                      {mitHaus && (
                        <>
                          <td>{fmtDauer(ladung.dauer)}</td>
                          <td>{ladung.leistungW != null ? `${zahlText(ladung.leistungW / 1000, 1)} kW` : "–"}</td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            )}
            <tfoot>
              {zeigt.length > 1 &&
                zeigt.map(([o, l, farbe]) =>
                  fuss(
                    l,
                    liste.filter((x) => x.ort === o),
                    farbe,
                    true,
                  ),
                )}
              {fuss(
                zeigt.length > 1 ? "Gesamt" : zeigt[0][1],
                sichtbar,
                zeigt.length > 1 ? undefined : zeigt[0][2],
                zeigt.length === 1,
              )}
            </tfoot>
          </table>
        </div>
      )}
      {!offen && sichtbar.length > 0 && (
        <button type="button" className="ui-btn ui-abstand" onClick={() => setEinzeln(!einzeln)}>
          {einzeln ? "Nur Summen zeigen" : "Einzelne Ladevorgänge zeigen"}
        </button>
      )}
    </div>
  );
}

// Ladevorgang unterwegs von Hand eintragen, ändern oder löschen.
function UnterwegsDialog({
  start,
  schliesse,
  fertig,
}: {
  start: Unterwegs;
  schliesse: () => void;
  fertig: (datum?: string) => void;
}) {
  const [eingabe, setEingabe] = useState<{ datum: string; anbieter: string; kwh: number | ""; kosten: number | "" }>({
    datum: start.datum,
    anbieter: start.anbieter,
    kwh: start.kwh || "",
    kosten: start.kosten ?? "",
  });

  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState("");
  const tue = async (loeschen: boolean) => {
    if (loeschen && !window.confirm("Diesen Ladevorgang löschen?")) return;
    setBusy(true);
    setFehler("");
    const ergebnis = loeschen
      ? await sende(`api/ladeplaner/unterwegs/${start.id}`, undefined, "DELETE")
      : await sende("api/ladeplaner/unterwegs", {
          ...eingabe,
          kosten: eingabe.kosten === "" ? null : eingabe.kosten,
          id: start.id,
        });
    if (ergebnis.ok) return fertig(loeschen ? undefined : eingabe.datum);
    setFehler(ergebnis.error ?? "Das hat nicht geklappt.");
    setBusy(false);
  };

  return (
    <Dialog
      titel={start.id ? "Ladevorgang ändern" : "Ladevorgang eintragen"}
      onZu={schliesse}
      fuss={
        <>
          {start.id && (
            <button type="button" className="ui-btn gefahr" disabled={busy} onClick={() => void tue(true)}>
              Löschen
            </button>
          )}
          <button
            type="button"
            className="ui-btn haupt"
            disabled={busy || !eingabe.datum || eingabe.kwh === "" || !(eingabe.kwh > 0)}
            onClick={() => void tue(false)}
          >
            Speichern
          </button>
        </>
      }
    >
      <Formular>
        <DatumFeld label="Datum" wert={eingabe.datum} onChange={(datum) => setEingabe({ ...eingabe, datum })} />
        <TextFeld
          label="Anbieter oder Ort"
          wert={eingabe.anbieter}
          onChange={(anbieter) => setEingabe({ ...eingabe, anbieter })}
        />
        <ZahlFeld
          label="Geladen"
          einheit="kWh"
          min={0}
          wert={eingabe.kwh}
          onChange={(kwh) => setEingabe({ ...eingabe, kwh })}
        />
        <ZahlFeld
          label="Kosten insgesamt"
          einheit="€"
          min={0}
          wert={eingabe.kosten}
          hinweis={
            eingabe.kwh !== "" && eingabe.kwh > 0 && eingabe.kosten !== ""
              ? `${zahlText((eingabe.kosten / eingabe.kwh) * 100, 1)} ct je kWh`
              : "leer: unbekannt"
          }
          onChange={(kosten) => setEingabe({ ...eingabe, kosten })}
        />
      </Formular>
      {fehler && <Hinweisbox art="fehler">{fehler}</Hinweisbox>}
    </Dialog>
  );
}

// Spinnendiagramm: Sonnenanteil je Monat. Ein oder mehrere Jahre (je Farbe).
function SpinneSonnenanteil({ sessions, jahre }: { sessions: EvccSession[]; jahre: number[] }) {
  const namen = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
  const farben = ["#e8a13a", "#5a7fa5", "#5aa469", "#d9534f", "#8e6fb0", "#4aa6b8", "#c9803a", "#7a8a3a"];
  const [ausgeblendet, setAusgeblendet] = useState<Set<number>>(new Set());
  const [hover, setHover] = useState<{
    x: number;
    y: number;
    monat: number;
    eintraege: Array<{ jahr: number; wert: number; farbe: string }>;
  } | null>(null);

  const proJahr = useMemo(() => {
    return jahre.map((jahr) => {
      const sonne = new Array(12).fill(0);
      const gesamt = new Array(12).fill(0);
      for (const s of sessions) {
        const d = new Date(s.created);
        if (d.getFullYear() !== jahr) continue;
        const m = d.getMonth();
        sonne[m] += s.chargedEnergy * ((s.solarPercentage ?? 0) / 100);
        gesamt[m] += s.chargedEnergy;
      }

      return { jahr, werte: namen.map((_, m) => (gesamt[m] > 0 ? (sonne[m] / gesamt[m]) * 100 : 0)) };
    });
  }, [sessions, jahre]);

  const size = 300;
  const mitteX = size / 2;
  const mitteY = size / 2;
  const radius = size / 2 - 40;
  const punkt = (m: number, val: number) => {
    const winkel = (m / 12) * 2 * Math.PI - Math.PI / 2;
    const rad = (val / 100) * radius;
    return { x: mitteX + rad * Math.cos(winkel), y: mitteY + rad * Math.sin(winkel) };
  };

  const achsePunkt = (m: number, faktor = 1) => {
    const winkel = (m / 12) * 2 * Math.PI - Math.PI / 2;
    return { x: mitteX + radius * faktor * Math.cos(winkel), y: mitteY + radius * faktor * Math.sin(winkel) };
  };
  const mehrere = proJahr.length > 1;

  return (
    <div className="ev-spinne-wrap">
      <h4 className="ui-zwischentitel">Sonnenanteil je Monat{mehrere ? "" : ` ${jahre[0]}`}</h4>
      {mehrere && (
        <Legende
          aus={new Set([...ausgeblendet].map(String))}
          onToggle={(id) =>
            setAusgeblendet((prev) => {
              const neu = new Set(prev);
              const jahrzahl = Number(id);
              if (neu.has(jahrzahl)) {
                neu.delete(jahrzahl);
              } else {
                neu.add(jahrzahl);
              }

              return neu;
            })
          }
          eintraege={proJahr.map((pj, i) => ({
            id: String(pj.jahr),
            label: String(pj.jahr),
            farbe: farben[i % farben.length],
          }))}
        />
      )}
      <div style={{ position: "relative" }}>
        <svg
          viewBox={`0 0 ${size} ${size}`}
          className="ev-spinne"
          preserveAspectRatio="xMidYMid meet"
          onMouseLeave={() => setHover(null)}
        >
          {[0.25, 0.5, 0.75, 1].map((f) => (
            <circle key={f} cx={mitteX} cy={mitteY} r={radius * f} fill="none" stroke="var(--c-raster)" />
          ))}
          {namen.map((monatsname, monatIndex) => {
            const achsenende = achsePunkt(monatIndex);
            const schriftpunkt = achsePunkt(monatIndex, 1.12);
            // unsichtbare Hover-Fläche entlang der Achse für den Tooltip
            const eintraege = proJahr
              .filter((pj) => !ausgeblendet.has(pj.jahr))
              .map((pj, idx) => ({
                jahr: pj.jahr,
                wert: pj.werte[monatIndex],
                farbe: farben[proJahr.indexOf(pj) % farben.length],
              }));

            return (
              <g
                key={monatIndex}
                onMouseEnter={() => setHover({ x: schriftpunkt.x, y: schriftpunkt.y, monat: monatIndex, eintraege })}
              >
                <line x1={mitteX} y1={mitteY} x2={achsenende.x} y2={achsenende.y} stroke="var(--c-raster)" />
                <line
                  x1={mitteX}
                  y1={mitteY}
                  x2={achsenende.x}
                  y2={achsenende.y}
                  stroke="transparent"
                  strokeWidth="16"
                />
                <text
                  x={schriftpunkt.x}
                  y={schriftpunkt.y}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontSize="12"
                  fill="var(--c-neben)"
                >
                  {monatsname}
                </text>
              </g>
            );
          })}
          {proJahr.map((jahresreihe, i) => {
            if (ausgeblendet.has(jahresreihe.jahr)) return null;
            const farbe = farben[i % farben.length];
            const polygon = jahresreihe.werte
              .map((v, m) => {
                const p = punkt(m, v);
                return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
              })
              .join(" ");

            return (
              <g key={jahresreihe.jahr}>
                <polygon
                  points={polygon}
                  fill={mehrere ? "none" : "rgba(232,161,58,0.25)"}
                  stroke={dfarbe(farbe)}
                  strokeWidth="1.6"
                />
                {jahresreihe.werte.map((v, m) => {
                  const p = punkt(m, v);
                  return v > 0 ? <circle key={m} cx={p.x} cy={p.y} r={2.5} fill={dfarbe(farbe)} /> : null;
                })}
              </g>
            );
          })}
          <text x={mitteX} y={mitteY - radius - 24} textAnchor="middle" fontSize="11" fill="var(--c-neben)">
            100 %
          </text>
        </svg>
        {hover && hover.eintraege.length > 0 && (
          <div className="ww-tooltip" style={{ left: `${(hover.x / size) * 100}%`, top: `${(hover.y / size) * 100}%` }}>
            <div className="ww-tooltip-t">
              {
                [
                  "Januar",
                  "Februar",
                  "März",
                  "April",
                  "Mai",
                  "Juni",
                  "Juli",
                  "August",
                  "September",
                  "Oktober",
                  "November",
                  "Dezember",
                ][hover.monat]
              }
            </div>
            {hover.eintraege.map((e) => (
              <div key={e.jahr} className="ww-tooltip-row">
                <span className="ev-legend-dot" style={{ background: dfarbe(e.farbe) }} />
                {mehrere ? `${e.jahr}: ` : "Sonnenanteil: "}
                <b>{e.wert > 0 ? `${Math.round(e.wert)} %` : "–"}</b>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function ElektroautoPage() {
  const [devs, setDevs] = useState<EvccDev[]>([]);
  const [fahrzeuge, setFahrzeuge] = useState<FahrzeugKurz[]>([]);
  const [laden, setLaden] = useState(true);
  const [fehler, setFehler] = useState<string | null>(null);

  const load = () => {
    fetch("api/evcc/devices")
      .then((r) => r.json())
      .then((j) => {
        if (j.ok) setDevs(j.devices ?? []);
        setLaden(false);
      })
      .catch(() => setLaden(false));
  };

  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, []);

  // Ist das Auto nicht angeschlossen, kennt evcc keinen Ladestand. Dann hilft
  // der Wert aus der Fahrzeug-Schnittstelle, sofern eine eingerichtet ist.
  useEffect(() => {
    const lade = () =>
      fetch("api/vehicle/devices")
        .then((r) => r.json())
        .then((j) => {
          if (j.ok) setFahrzeuge(j.devices ?? []);
        })
        .catch(() => {});

    lade();
    const wecker = setInterval(lade, 60000);
    return () => clearInterval(wecker);
  }, []);

  const sende = (pfad: string, body: Record<string, unknown>, sofort?: Partial<EvccDev>) => {
    setFehler(null);
    if (sofort) setDevs((ds) => ds.map((d) => (d.sourceId === body.sourceId ? { ...d, ...sofort } : d)));
    fetch(`api/evcc/${pfad}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
      .then((r) => r.json().catch(() => ({ ok: r.ok })))
      .then((j) => {
        if (j?.ok === false) setFehler(j.error ?? "evcc hat die Änderung nicht angenommen.");
      })
      .catch(() => setFehler("Die Änderung konnte nicht übertragen werden."))
      .finally(() => setTimeout(load, 1500));
  };

  // Leistung (kW) aus Ampere und Phasen: A × 230 V × Phasenzahl.
  const kwVon = (ampere: number, phasen: number) => (ampere * 230 * (phasen === 1 ? 1 : 3)) / 1000;

  const fmtDauer = (s?: number) => {
    if (s == null || s <= 0) return null;
    const h = Math.floor(s / 3600);
    const m = Math.round((s % 3600) / 60);
    return h > 0 ? `${h} h ${m} min` : `${m} min`;
  };

  return (
    <Seite
      titel="Elektroauto"
      info={
        <>
          <p>
            Ladestand und Steuerung der Wallbox. Steuern lässt sie sich über evcc, aus Home Assistant kommen nur die
            Werte. Bei ihr leitet FLUX die Ladevorgänge aus dem gemessenen Verbrauch ab.
          </p>
          <p> Smart lädt mit Überschuss oder günstigem Strom, Schnell mit voller Leistung.</p>
          <p>
            Ladelimit und Ströme werden kurz nach dem letzten Antippen übertragen. Der Mindeststrom kann technisch nicht
            unter 6 A liegen.
          </p>
        </>
      }
    >
      {laden && (
        <Karte>
          <div className="ui-leer">Daten werden geladen …</div>
        </Karte>
      )}
      {!laden && devs.length === 0 && !fahrzeuge.length && (
        <Karte>
          <div className="ui-leer">Es ist keine Wallbox eingerichtet.</div>
        </Karte>
      )}
      {fehler && (
        <div className="ui-info ui-fehler" role="alert">
          {fehler}
        </div>
      )}

      {devs.map((wallbox) => {
        const { soc, reichweite, vomAuto } = ladestand(wallbox, devs.length, fahrzeuge);
        // Phasenzahl für die kW-Angabe: eingestellt (1/3), sonst aktiv, sonst 3.
        // Kann die Wallbox nicht selbst umschalten, kennt evcc nur die gemeldete Stellung des Schalters.
        const gemeldet = wallbox.phasesConfigured || wallbox.phasesEnabled;
        const phasenzahl =
          gemeldet === 1 && (!wallbox.phasen1p3p || wallbox.phasesConfigured)
            ? 1
            : gemeldet === 3 && (!wallbox.phasen1p3p || wallbox.phasesConfigured)
              ? 3
              : wallbox.phasesActive || 3;

        const minA = Math.max(6, wallbox.minCurrent ?? 6);
        const maxA = wallbox.maxCurrent ?? 16;
        const rest = wallbox.charging ? fmtDauer(wallbox.chargeRemainingDuration) : null;
        const modus = wallbox.mode === "pv" || wallbox.mode === "minpv" ? "smart" : wallbox.mode;
        return (
          <div key={wallbox.sourceId} className="ui-spalten">
            <Karte
              titel={wallbox.vehicleTitle || wallbox.title || wallbox.label}
              zusatz={wallbox.vehicleTitle && wallbox.title ? wallbox.title : undefined}
              rechts={
                wallbox.ok && (
                  <span className={`ui-marke${wallbox.connected ? " an" : ""}`}>
                    {wallbox.connected
                      ? wallbox.charging
                        ? "lädt"
                        : "verbunden"
                      : wallbox.statusBekannt === false
                        ? "lädt nicht"
                        : "nicht verbunden"}
                  </span>
                )
              }
            >
              {!wallbox.ok ? (
                <p className="ui-fehler">
                  {wallbox.error ??
                    (wallbox.nurLesen ? "Home Assistant liefert keine Werte." : "evcc ist nicht erreichbar.")}
                </p>
              ) : (
                <>
                  {soc != null && (
                    <>
                      <div className="ui-akku-zeile">
                        <span className="ui-akku-wert">
                          {zahlText(soc, 0)} <span className="ui-kennzahl-einheit">%</span>
                        </span>
                        {reichweite != null && <b>{zahlText(reichweite, 0)} km Reichweite</b>}
                      </div>
                      <div className="ui-akku">
                        <div style={{ width: `${Math.min(100, soc)}%` }} />
                        {wallbox.limitSoc != null && wallbox.limitSoc > 0 && wallbox.limitSoc < 100 && (
                          <i style={{ left: `${wallbox.limitSoc}%` }} title={`Ladelimit ${wallbox.limitSoc} %`} />
                        )}
                      </div>
                      {vomAuto && (
                        <p className="ui-neben">
                          Vom Fahrzeug gemeldet
                          {wallbox.nurLesen || wallbox.connected ? "" : ", weil es nicht angeschlossen ist"}.
                        </p>
                      )}
                    </>
                  )}
                  <Werteliste
                    zeilen={[
                      ["Ladeleistung", `${zahlText((wallbox.chargePower ?? 0) / 1000, 1)} kW`],
                      wallbox.chargedEnergy != null &&
                        wallbox.chargedEnergy > 0 && [
                          "Aktuelle Ladung",
                          `${zahlText(wallbox.chargedEnergy / 1000, 1)} kWh${fmtDauer(wallbox.chargeDuration) ? ` in ${fmtDauer(wallbox.chargeDuration)}` : ""}`,
                        ],
                      rest != null && [
                        "Voraussichtlich fertig",
                        `in ${rest}, etwa ${new Date(Date.now() + (wallbox.chargeRemainingDuration ?? 0) * 1000).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })} Uhr`,
                      ],
                    ]}
                  />
                </>
              )}
            </Karte>
            {wallbox.ok && !wallbox.nurLesen && (
              <Karte titel="Laden">
                <Sperre ab="bedienen">
                  <div className="ui-zwischen" style={{ marginTop: 0 }}>
                    Modus
                  </div>
                  <Umschalter
                    breit
                    label="Lademodus"
                    optionen={MODI}
                    wert={modus}
                    onChange={(mode) => sende("mode", { sourceId: wallbox.sourceId, mode }, { mode })}
                  />
                  {/* Nur mit neuer evcc-Schnittstelle: im Smart-Modus ohne Überschuss nicht pausieren. */}
                  {wallbox.neueModusApi && (
                    <>
                      <div className="ui-zwischen">Dauerhaft laden</div>
                      <Umschalter
                        breit
                        label="Dauerhaft laden"
                        optionen={[
                          { v: "off", l: "Aus" },
                          { v: "on", l: "An" },
                          { v: "once", l: "Einmalig" },
                        ]}
                        wert={wallbox.alwaysCharge ?? "off"}
                        onChange={(wert) =>
                          sende("alwayscharge", { sourceId: wallbox.sourceId, wert }, { alwaysCharge: wert })
                        }
                      />
                    </>
                  )}
                  {!wallbox.phasen1p3p && (
                    <>
                      <div className="ui-zwischen">Phasen, Stellung des Schalters</div>
                      <Umschalter
                        breit
                        label="Phasen, Stellung des Schalters"
                        optionen={[
                          { v: 1, l: "1-phasig" },
                          { v: 3, l: "3-phasig" },
                        ]}
                        wert={phasenzahl}
                        onChange={(phasen) =>
                          sende("phases", { sourceId: wallbox.sourceId, phasen }, { phasesConfigured: phasen })
                        }
                      />
                      <p className="ui-neben" style={{ marginTop: 6 }}>
                        Deine Wallbox schaltet die Phasen nicht selbst um. Stelle hier ein, was tatsächlich anliegt,
                        damit evcc Strom und Leistung richtig berechnet.
                      </p>
                    </>
                  )}
                  {wallbox.phasen1p3p && (
                    <>
                      <div className="ui-zwischen">Phasen</div>
                      <Umschalter
                        breit
                        label="Phasen"
                        optionen={[
                          { v: 0, l: "Automatisch" },
                          { v: 1, l: "1-phasig" },
                          { v: 3, l: "3-phasig" },
                        ]}
                        wert={wallbox.phasesConfigured ?? 0}
                        onChange={(phasen) =>
                          sende("phases", { sourceId: wallbox.sourceId, phasen }, { phasesConfigured: phasen })
                        }
                      />
                    </>
                  )}
                  <div style={{ marginTop: 12 }}>
                    <Schrittwahl
                      label="Ladelimit"
                      wert={wallbox.limitSoc ?? 80}
                      einheit="%"
                      min={0}
                      max={100}
                      schritt={5}
                      onSenden={(soc) => sende("limitsoc", { sourceId: wallbox.sourceId, soc })}
                    />
                    <Schrittwahl
                      label="Mindeststrom"
                      wert={minA}
                      einheit="A"
                      min={6}
                      max={maxA}
                      neben={(a) => `etwa ${zahlText(kwVon(a, phasenzahl), 1)} kW`}
                      onSenden={(ampere) => sende("mincurrent", { sourceId: wallbox.sourceId, ampere })}
                    />
                    <Schrittwahl
                      label="Höchststrom"
                      wert={maxA}
                      einheit="A"
                      min={minA}
                      max={32}
                      neben={(a) => `etwa ${zahlText(kwVon(a, phasenzahl), 1)} kW`}
                      onSenden={(ampere) => sende("maxcurrent", { sourceId: wallbox.sourceId, ampere })}
                    />
                  </div>
                </Sperre>
              </Karte>
            )}
          </div>
        );
      })}

      {devs.length > 0 && <LadehistorieBlock />}
      {/* Fahrzeugdaten und Standort (Hyundai/Kia/Genesis), falls eingerichtet */}
      <FahrzeugKarte />
    </Seite>
  );
}
