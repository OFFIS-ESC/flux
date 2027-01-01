// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Verbraucher“: gemessene Einzelgeräte und ihr Anteil am Stromverbrauch.

import { Fragment, useEffect, useMemo, useState } from "react";
import { DateNav } from "./DateNav";
import { MonthNav, monatText } from "./MonthNav";
import { ChartDownloadButton } from "./ChartDownloadButton";
import { slotTimeRange } from "./ChartHoverLayer";
import { nf } from "./chartUtils";
import { effectiveIcon } from "./iconDefaults";
import type { ConsumerEntry, FullState } from "./types";
import { Blaettern, Karte, Kennzahl, Kennzahlen, Legende, Seite, Umschalter, useAusblenden } from "./ui/Bausteine";
import { BalkenDiagramm, type BalkenReihe } from "./ui/Diagramm";
import { isoLokal } from "./ui/zeitraum";

interface TagSerie {
  id: string;
  label: string;
  room: string;
  icon: string | null;
  deviceType: string | null;
  role: string | null;
  values: number[];
  summe: number;
  disabled?: boolean;
}

interface Geraet {
  id: string;
  label: string;
  raum: string;
  icon: string;
  leistung: number;
  kwh: number;
  ein: number | null;
  beidseitig: boolean;
  aus: boolean;
  links: Array<{ url: string; label: string }>;
}

const OHNE = "Ohne Raum";
const FARBEN = ["#3f6fb5", "#d9822b", "#4d9a68", "#b5475a", "#7d62a8", "#2f93a3", "#b99a1e", "#8a5a3c"];
const UEBRIGE = "#a9b4ae";
const EINSPEISUNG = "#d9822b";
const STUNDEN = [0, 4, 8, 12, 16, 20].map((h) => ({ i: h * 4, l: `${h}:00` }));
const watt = (v: number) => `${nf(v, 0)} W`;

// Gestapelter Tagesverlauf: die größten acht einzeln, alles Weitere als „Übrige“.
function Stapel({
  teile,
  name,
}: {
  teile: Array<{ id: string; label: string; werte: number[]; summe: number }>;
  name: string;
}) {
  const [einheit, setEinheit] = useState<"W" | "kWh">("W");
  const [aus, toggle] = useAusblenden();
  const mal = einheit === "W" ? 4000 : 1;
  const sort = teile.filter((t) => t.summe > 0).sort((a, b) => b.summe - a.summe);
  const top = sort.length > 9 ? sort.slice(0, 8) : sort;
  const rest = sort.slice(top.length);
  const reihen: Array<BalkenReihe & { summe: number }> = top.map((t, i) => ({
    id: t.id,
    label: t.label,
    farbe: FARBEN[i % FARBEN.length],
    werte: t.werte.map((v) => v * mal),
    summe: t.summe,
  }));

  if (top.length === 9) reihen[8].farbe = UEBRIGE;
  if (rest.length) {
    reihen.push({
      id: "_rest",
      label: `${rest.length} weitere`,
      farbe: UEBRIGE,
      summe: rest.reduce((a, t) => a + t.summe, 0),
      werte: Array.from({ length: 96 }, (_, i) => rest.reduce((a, t) => a + (t.werte[i] ?? 0), 0) * mal),
    });
  }

  if (reihen.length === 0) return <div className="ui-leer">Für diesen Tag sind keine Verläufe aufgezeichnet.</div>;
  return (
    <>
      <div className="ui-reihe" style={{ justifyContent: "flex-end", marginBottom: 6 }}>
        <Umschalter
          label="Einheit"
          optionen={[
            { v: "W", l: "W" },
            { v: "kWh", l: "kWh" },
          ]}
          wert={einheit}
          onChange={setEinheit}
        />
      </div>
      <BalkenDiagramm
        beschreibung={`Tagesverlauf ${name}`}
        anzahl={96}
        xTicks={STUNDEN}
        titel={(i) => `${slotTimeRange(i)} Uhr`}
        einheit={einheit}
        nk={einheit === "W" ? 0 : 3}
        summe
        balken={reihen.filter((r) => !aus.has(r.id))}
      />
      <Legende
        aus={aus}
        onToggle={toggle}
        eintraege={reihen.map((r) => ({ id: r.id, label: r.label, farbe: r.farbe, wert: `${nf(r.summe, 1)} kWh` }))}
      />
    </>
  );
}

// Einzelnes Gerät: Tag, Monat oder Jahr. Speicher laden nach oben, speisen nach unten ein.
function GeraetDetail({ g, tag, farbe }: { g: Geraet; tag: string; farbe: string }) {
  const [gran, setGran] = useState<"tag" | "monat" | "jahr">("tag");
  const [date, setDate] = useState(tag);
  const [ym, setYm] = useState(tag.slice(0, 7));
  const [jahr, setJahr] = useState(Number(tag.slice(0, 4)));
  const [d, setD] = useState<{
    key: string;
    auf: number[];
    ab: number[] | null;
    namen: string[];
    summe: number;
    ein: number;
  } | null>(null);

  const key = gran === "tag" ? date : gran === "monat" ? ym : String(jahr);
  useEffect(() => {
    setDate(tag);
    setYm(tag.slice(0, 7));
    setJahr(Number(tag.slice(0, 4)));
  }, [tag]);

  useEffect(() => {
    let ab = false;
    const id = encodeURIComponent(g.id);
    const leer = { key, auf: [], ab: null, namen: [], summe: 0, ein: 0 };
    const url =
      gran === "tag"
        ? `api/consumer/${id}/day?date=${date}`
        : `api/consumer/${id}/range?gran=${gran}&date=${gran === "monat" ? `${ym}-01` : `${jahr}-01-01`}`;

    fetch(url)
      .then((r) => (r.ok ? r.json() : null))
      .then((x) => {
        if (ab) return;
        if (!x) {
          setD(leer);
        } else if (gran === "tag") {
          setD({
            key,
            auf: x.values ?? [],
            ab: x.bidirectional ? (x.feedinValues ?? []) : null,
            namen: [],
            summe: x.summe ?? 0,
            ein: x.feedinSumme ?? 0,
          });
        } else {
          const b: Array<{ label: string; kwh: number; feedin?: number }> = x.buckets ?? [];
          setD({
            key,
            auf: b.map((k) => k.kwh),
            ab: x.bidirectional ? b.map((k) => k.feedin ?? 0) : null,
            namen: b.map((k) => k.label),
            summe: x.summe ?? 0,
            ein: x.feedinSumme ?? 0,
          });
        }
      })
      .catch(() => {
        if (!ab) setD(leer);
      });

    return () => {
      ab = true;
    };
  }, [g.id, gran, key]);

  const da = d?.key === key ? d : null;
  const tags = gran === "tag";
  const mal = tags ? 4000 : 1;
  const dieses = new Date().getFullYear();
  const leer = da && da.summe <= 0 && da.ein <= 0;
  return (
    <div className="ui-detail">
      <div className="ui-zeitraum">
        <Umschalter
          label="Zeitraum"
          optionen={[
            { v: "tag", l: "Tag" },
            { v: "monat", l: "Monat" },
            { v: "jahr", l: "Jahr" },
          ]}
          wert={gran}
          onChange={setGran}
        />
        {tags && <DateNav value={date} onChange={setDate} />}
        {gran === "monat" && <MonthNav value={ym} onChange={setYm} />}
        {gran === "jahr" && (
          <Blaettern
            text={String(jahr)}
            zurueck={() => setJahr(jahr - 1)}
            vor={jahr < dieses ? () => setJahr(jahr + 1) : undefined}
            zurueckText="Vorheriges Jahr"
            vorText="Nächstes Jahr"
          />
        )}
      </div>
      {!da ? (
        <div className="ui-leer">Daten werden geladen …</div>
      ) : leer ? (
        <div className="ui-leer">Für diesen Zeitraum ist nichts aufgezeichnet.</div>
      ) : (
        <>
          <p style={{ margin: "8px 0 4px" }}>
            <b>{nf(da.summe, 2)} kWh</b> {da.ab ? "geladen" : "verbraucht"}
            {da.ab && (
              <>
                , <b>{nf(da.ein, 2)} kWh</b> eingespeist
              </>
            )}{" "}
            <span className="ui-neben">{tags ? "Verlauf in W" : "in kWh"}</span>
          </p>
          <BalkenDiagramm
            faktor={0.8}
            beschreibung={`${g.label}, ${key}`}
            anzahl={da.auf.length}
            xMitte={!tags}
            einheit={tags ? "W" : "kWh"}
            nk={tags ? 0 : 2}
            xTicks={
              tags
                ? STUNDEN
                : da.namen
                    .map((l, i) => ({ i, l: gran === "monat" ? `${l}.` : l }))
                    .filter((_, i) => (gran === "monat" ? i % 7 === 0 : i % 2 === 0))
            }
            titel={(i) =>
              tags
                ? `${slotTimeRange(i)} Uhr`
                : gran === "monat"
                  ? `${da.namen[i]}. ${monatText(ym)}`
                  : `${da.namen[i]} ${jahr}`
            }
            onWahl={
              tags
                ? undefined
                : (i) => {
                    if (gran === "monat") {
                      setDate(`${ym}-${String(i + 1).padStart(2, "0")}`);
                      setGran("tag");
                    } else {
                      setYm(`${jahr}-${String(i + 1).padStart(2, "0")}`);
                      setGran("monat");
                    }
                  }
            }
            balken={[{ id: "a", label: da.ab ? "Laden" : "Verbrauch", farbe, werte: da.auf.map((v) => v * mal) }]}
            unten={
              da.ab ? [{ id: "e", label: "Einspeisung", farbe: EINSPEISUNG, werte: da.ab.map((v) => v * mal) }] : []
            }
          />
          {da.ab && (
            <Legende
              eintraege={[
                { id: "a", label: "Laden", farbe },
                { id: "e", label: "Einspeisung", farbe: EINSPEISUNG },
              ]}
            />
          )}
          {!tags && (
            <p className="ui-neben">Ein Klick auf einen Balken zeigt {gran === "monat" ? "den Tag" : "den Monat"}.</p>
          )}
        </>
      )}
      {g.links.length > 0 && (
        <div className="ui-weblinks">
          {g.links.map((l, i) => (
            <a key={i} href={l.url} target="_blank" rel="noreferrer">
              {l.label || l.url}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

export function VerbraucherPage({ state }: { state: FullState }) {
  const live = state.live.consumers ?? [];
  const heute = isoLokal();
  const [date, setDate] = useState(heute);
  const [ordnung, setOrdnung] = useState<"raum" | "verbrauch">("raum");
  const [offen, setOffen] = useState<string | null>(null);
  const [alle, setAlle] = useState(false);
  const [tag, setTag] = useState<{ date: string; series: TagSerie[] } | null>(null);
  const istHeute = date === heute;

  useEffect(() => {
    let ab = false;
    const lade = () =>
      fetch(`api/consumers/day?date=${date}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!ab) setTag({ date, series: d?.series ?? [] });
        })
        .catch(() => {
          if (!ab) setTag((p) => (p?.date === date ? p : { date, series: [] }));
        });

    lade();
    const t = istHeute ? setInterval(lade, 120000) : null; // Verlauf des laufenden Tages nachführen
    return () => {
      ab = true;
      if (t) clearInterval(t);
    };
  }, [date, istHeute]);

  const series = tag?.date === date ? tag.series : null;

  const ausLive = (
    c: ConsumerEntry | undefined,
    x: Omit<Geraet, "icon" | "links" | "beidseitig">,
    ic: string | null,
    dt: string | null | undefined,
    rolle: string | null | undefined,
  ): Geraet => ({
    ...x,
    beidseitig: !!c?.bidirectional,
    links: (c?.extraLinks ?? []).filter((l) => l.url),
    icon: effectiveIcon({ icon: ic ?? c?.icon, deviceType: dt ?? c?.deviceType, role: rolle ?? c?.role ?? "consumer" }),
  });

  // Heute gelten die Live-Werte, für vergangene Tage die gespeicherten Summen.
  // Deren Tagesliste enthält bei Speichern nur das Laden (ein = null).
  const geraete: Geraet[] = istHeute
    ? live.map((c) =>
        ausLive(
          c,
          {
            id: c.id,
            label: c.label,
            raum: c.room?.trim() || OHNE,
            leistung: c.power,
            kwh: c.energyDay ?? 0,
            ein: c.energyDayFeedin ?? 0,
            aus: !!c.disabled,
          },
          null,
          null,
          null,
        ),
      )
    : (series ?? []).map((s) =>
        ausLive(
          live.find((c) => c.id === s.id),
          { id: s.id, label: s.label, raum: s.room || OHNE, leistung: 0, kwh: s.summe, ein: null, aus: !!s.disabled },
          s.icon,
          s.deviceType,
          s.role,
        ),
      );

  const ruht = (g: Geraet) => g.kwh + (g.ein ?? 0) <= 0 && !(istHeute && Math.abs(g.leistung) >= 1);
  const versteckt = geraete.filter(ruht).length;
  const liste = alle ? geraete : geraete.filter((g) => !ruht(g));
  const sum = (l: Geraet[], f: (g: Geraet) => number) => l.reduce((a, g) => a + f(g), 0);
  const plus = (g: Geraet) => Math.max(0, g.leistung);
  const gesamt = sum(geraete, (g) => g.kwh);
  const jetzt = sum(geraete, plus);
  const groesster = [...geraete].sort((a, b) => b.kwh - a.kwh)[0];
  const raeume = useMemo(() => {
    const m = new Map<string, Geraet[]>();
    for (const g of liste) m.set(g.raum, [...(m.get(g.raum) ?? []), g]);
    return [...m.entries()].sort(([a], [b]) => (a === OHNE ? 1 : b === OHNE ? -1 : a.localeCompare(b, "de")));
  }, [liste]);

  // Diagramm der Seite: ein Teil je Raum bzw. je Gerät.
  const teile = useMemo(() => {
    const s = (series ?? []).filter((x) => x.summe > 0);
    if (ordnung === "verbrauch") return s.map((x) => ({ id: x.id, label: x.label, werte: x.values, summe: x.summe }));
    const m = new Map<string, { id: string; label: string; werte: number[]; summe: number }>();
    for (const x of s) {
      const r = x.room || OHNE;
      const t = m.get(r) ?? { id: r, label: r, werte: new Array(96).fill(0), summe: 0 };
      t.werte = t.werte.map((v, i) => v + (x.values[i] ?? 0));
      t.summe += x.summe;
      m.set(r, t);
    }

    return [...m.values()];
  }, [series, ordnung]);

  const zeile = (g: Geraet) => {
    const auf = offen === g.id;
    return (
      <Fragment key={g.id}>
        <button
          type="button"
          className={`ui-zeile${ruht(g) ? " ruht" : ""}`}
          aria-expanded={auf}
          onClick={() => setOffen(auf ? null : g.id)}
        >
          <span className="ui-zeile-icon" aria-hidden="true">
            {g.icon}
          </span>
          <span className="ui-zeile-name">
            {g.label}
            {g.aus && <span className="ui-neben"> deaktiviert</span>}
          </span>
          {istHeute && (
            <span className="ui-zeile-w">
              {(g.beidseitig ? Math.abs(g.leistung) >= 1 : g.leistung >= 1)
                ? `${g.beidseitig && g.leistung > 0 ? "+" : ""}${watt(g.leistung)}`
                : "–"}
            </span>
          )}
          <span className="ui-zeile-kwh">
            {g.beidseitig && g.ein != null
              ? g.kwh + g.ein > 0
                ? `${nf(g.kwh, 2)} / ${nf(g.ein, 2)}`
                : "–"
              : g.kwh > 0
                ? nf(g.kwh, 2)
                : "–"}
          </span>
        </button>
        {auf && <GeraetDetail g={g} tag={date} farbe={state.settings.vizColorVerbrauchGesamt} />}
      </Fragment>
    );
  };

  return (
    <Seite
      titel="Verbraucher"
      aktionen={<DateNav value={date} onChange={setDate} />}
      info={
        <>
          <p>
            Alle Geräte mit ihrem Verbrauch am gewählten Tag, heute auch mit der aktuellen Leistung. Tippe auf ein Gerät
            oder einen Raum, um den Verlauf zu sehen.
          </p>
          <p>
            Der Verbrauch wird aus der gemessenen Leistung berechnet, weil die meisten Geräte keinen eigenen Zähler
            haben. Bei Speichern steht heute links die geladene und rechts die eingespeiste Energie, an früheren Tagen
            nur die geladene. Beides zeigt der Verlauf des Geräts.
          </p>
        </>
      }
    >
      {live.length === 0 ? (
        <Karte>
          <div className="ui-leer">Es sind keine Verbraucher eingerichtet.</div>
        </Karte>
      ) : (
        <>
          <Kennzahlen>
            <Kennzahl
              label={istHeute ? "Heute bisher" : "Tagesverbrauch"}
              wert={istHeute || series ? nf(gesamt, 2) : "…"}
              einheit="kWh"
              neben="Summe der erfassten Geräte"
            />
            {istHeute ? (
              <Kennzahl label="Jetzt" wert={nf(jetzt, 0)} einheit="W" />
            ) : (
              <Kennzahl
                label="Räume"
                wert={String(new Set(geraete.filter((g) => g.kwh > 0).map((g) => g.raum)).size)}
                neben="mit Verbrauch"
              />
            )}
            <Kennzahl
              label="Größter Verbraucher"
              wert={groesster && groesster.kwh > 0 ? nf(groesster.kwh, 2) : "–"}
              einheit="kWh"
              neben={groesster && groesster.kwh > 0 ? groesster.label : undefined}
            />
            <Kennzahl
              label="Geräte"
              wert={String(geraete.length - versteckt)}
              neben={`von ${geraete.length} mit Verbrauch`}
            />
          </Kennzahlen>
          <Karte
            titel="Tagesverlauf"
            zusatz={ordnung === "raum" ? "nach Raum" : "nach Gerät"}
            rechts={<ChartDownloadButton dateiname="verbraucher-tagesverlauf" />}
          >
            {!series ? (
              <div className="ui-leer">Daten werden geladen …</div>
            ) : (
              <Stapel key={ordnung} teile={teile} name={`aller Verbraucher am ${date}`} />
            )}
          </Karte>
          <Karte
            titel="Geräte"
            rechts={
              <Umschalter
                label="Sortierung"
                optionen={[
                  { v: "raum", l: "Nach Raum" },
                  { v: "verbrauch", l: "Nach Verbrauch" },
                ]}
                wert={ordnung}
                onChange={setOrdnung}
              />
            }
          >
            <div className="ui-zeile ui-zeile-kopf">
              <span className="ui-zeile-name">{ordnung === "raum" ? "Raum und Gerät" : "Gerät"}</span>
              {istHeute && <span className="ui-zeile-w">Jetzt</span>}
              <span className="ui-zeile-kwh">kWh</span>
            </div>
            {ordnung === "verbrauch"
              ? [...liste].sort((a, b) => b.kwh - a.kwh).map(zeile)
              : raeume.map(([raum, l]) => {
                  const k = `raum:${raum}`;
                  const auf = offen === k;
                  return (
                    <Fragment key={raum}>
                      <button
                        type="button"
                        className="ui-zeile ui-zeile-gruppe"
                        aria-expanded={auf}
                        onClick={() => setOffen(auf ? null : k)}
                      >
                        <span className="ui-zeile-name">{raum}</span>
                        {istHeute && <span className="ui-zeile-w">{sum(l, plus) >= 1 ? watt(sum(l, plus)) : "–"}</span>}
                        <span className="ui-zeile-kwh">
                          {sum(l, (g) => g.kwh) > 0
                            ? nf(
                                sum(l, (g) => g.kwh),
                                2,
                              )
                            : "–"}
                        </span>
                      </button>
                      {auf && (
                        <div className="ui-detail">
                          {series ? (
                            <Stapel
                              teile={series
                                .filter((s) => (s.room || OHNE) === raum)
                                .map((s) => ({ id: s.id, label: s.label, werte: s.values, summe: s.summe }))}
                              name={raum}
                            />
                          ) : (
                            <div className="ui-leer">Daten werden geladen …</div>
                          )}
                        </div>
                      )}
                      {l.map(zeile)}
                    </Fragment>
                  );
                })}
            <div className="ui-zeile ui-zeile-summe">
              <span className="ui-zeile-name">Zusammen</span>
              {istHeute && <span className="ui-zeile-w">{watt(jetzt)}</span>}
              <span className="ui-zeile-kwh">{nf(gesamt, 2)}</span>
            </div>
            {(versteckt > 0 || alle) && (
              <button type="button" className="ui-btn" style={{ marginTop: 10 }} onClick={() => setAlle(!alle)}>
                {alle ? "Geräte ohne Verbrauch ausblenden" : `${versteckt} Geräte ohne Verbrauch anzeigen`}
              </button>
            )}
          </Karte>
        </>
      )}
    </Seite>
  );
}
