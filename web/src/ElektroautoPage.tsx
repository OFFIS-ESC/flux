// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import { useEffect, useState, useMemo } from "react";
import { ChartDownloadButton } from "./ChartDownloadButton";
import { MonthNav, monatText } from "./MonthNav";
import { FahrzeugKarte } from "./FahrzeugKarte";
import { nf } from "./chartUtils";
import { Blaettern, Karte, Legende, Schrittwahl, Seite, Umschalter, Werteliste, useAusblenden } from "./ui/Bausteine";
import { BalkenDiagramm } from "./ui/Diagramm";
import { dfarbe } from "./ui/design";
import { LADE_FARBEN } from "./ui/farben";
import { Sperre } from "./rechte";

interface EvccSession {
  created: string; finished: string; loadpoint: string; vehicle: string;
  chargedEnergy: number; chargeDurationS?: number; solarPercentage?: number;
  price?: number; avgPowerW?: number;
}

// Im Ladeplaner bestätigter externer Ladevorgang (unterwegs), aus den „done"-
// Einträgen aller Szenarien. Ohne Sonne/Netz-Differenzierung.
interface ExternSession { created: string; kwh: number; price: number | null; provider: string; }

// Externe Ladevorgänge aus der Ladeplaner-Konfiguration (alle Szenarien) ziehen,
// Datum vom jeweiligen Bedarf, Anbietername aus dem Szenario, dedupliziert.
function externAusBook(book: any): ExternSession[] {
  const out: ExternSession[] = [];
  const gesehen = new Set<string>();
  const list: any[] = Array.isArray(book?.list) ? book.list : [];
  for (const z of list) {
    const st = z?.st; if (!st) continue;
    const provName = new Map<string, string>();
    for (const p of (st.providers || [])) provName.set(p.id, p.name || p.id);
    for (const d of (st.demands || [])) {
      const datum = d?.date; if (!datum) continue;
      for (const dn of (d.done || [])) {
        const kwh = +dn.kwh; if (!(kwh > 0)) continue;
        const name = provName.get(dn.provider) || dn.provider || "extern";
        const preisProKwh = dn.price === "" || dn.price == null ? null : +dn.price;
        const kosten = preisProKwh != null ? preisProKwh * kwh : (dn.amt === "" || dn.amt == null ? null : +dn.amt);
        const key = `${datum}|${dn.provider}|${kwh.toFixed(2)}`;
        if (gesehen.has(key)) continue;
        gesehen.add(key);
        out.push({ created: datum, kwh, price: kosten, provider: name });
      }
    }
  }
  return out;
}

interface EvccDev {
  sourceId: string; label: string; ok: boolean; error?: string;
  title?: string; mode?: string; connected?: boolean; charging?: boolean;
  chargePower?: number; chargedEnergy?: number; sessionEnergy?: number;
  vehicleSoc?: number; vehicleRange?: number; vehicleTitle?: string;
  limitSoc?: number; phasesActive?: number; chargeDuration?: number;
  chargeRemainingDuration?: number;
  phasesConfigured?: number; minCurrent?: number; maxCurrent?: number;
  alwaysCharge?: string; neueModusApi?: boolean; phasesEnabled?: number; phasen1p3p?: boolean;
}

const MODI: Array<{ v: string; l: string }> = [
  { v: "off", l: "Aus" },
  { v: "smart", l: "Smart" },
  { v: "now", l: "Schnell" },
];

// --- Ladehistorie: Barchart (Sonne/Netz), Detailtabelle, Spinnendiagramm ---
function LadehistorieBlock() {
  const [sessions, setSessions] = useState<EvccSession[]>([]);
  const [extern, setExtern] = useState<ExternSession[]>([]);
  const [laden, setLaden] = useState(true);
  const [fehler, setFehler] = useState<string | null>(null);
  const [ebene, setEbene] = useState<"monat" | "jahr" | "gesamt">("monat");
  const [jahr, setJahr] = useState<number>(new Date().getFullYear());
  const [monat, setMonat] = useState<number>(new Date().getMonth()); // 0-basiert
  const [aus, toggle] = useAusblenden();

  useEffect(() => {
    fetch("api/evcc/sessions").then((r) => r.json()).then((j) => {
      if (j.ok) setSessions(j.sessions ?? []);
      else setFehler(j.error ?? "Historie nicht verfügbar");
      setLaden(false);
    }).catch(() => { setFehler("Historie nicht verfügbar"); setLaden(false); });
    // Externe (unterwegs bestätigte) Ladevorgänge aus dem Ladeplaner.
    fetch("api/ladeplaner/config").then((r) => r.json()).then((j) => {
      if (j?.book) setExtern(externAusBook(j.book));
    }).catch(() => { /* Ladeplaner optional */ });
  }, []);

  // Verfügbare Jahre aus den Daten (evcc + extern).
  const jahre = useMemo(() => {
    const set = new Set<number>();
    for (const s of sessions) { const d = new Date(s.created); if (!isNaN(d.getTime())) set.add(d.getFullYear()); }
    for (const e of extern) { const d = new Date(e.created); if (!isNaN(d.getTime())) set.add(d.getFullYear()); }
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
          arr[idx].sonne += sonneKwh(s); arr[idx].netz += netzKwh(s);
        }
      }
      for (const e of extern) {
        const d = new Date(e.created);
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
        if (d.getFullYear() === jahr) { arr[d.getMonth()].sonne += sonneKwh(s); arr[d.getMonth()].netz += netzKwh(s); }
      }
      for (const e of extern) { const d = new Date(e.created); if (d.getFullYear() === jahr) arr[d.getMonth()].extern += e.kwh; }
      return arr;
    }
    // Gesamt: ein Balken je Jahr.
    const proJahr = new Map<number, { sonne: number; netz: number; extern: number }>();
    const hol = (y: number) => { if (!proJahr.has(y)) proJahr.set(y, { sonne: 0, netz: 0, extern: 0 }); return proJahr.get(y)!; };
    for (const s of sessions) { const d = new Date(s.created); const e = hol(d.getFullYear()); e.sonne += sonneKwh(s); e.netz += netzKwh(s); }
    for (const x of extern) { const d = new Date(x.created); hol(d.getFullYear()).extern += x.kwh; }
    return [...proJahr.keys()].sort().map((y) => ({ label: String(y), sonne: proJahr.get(y)!.sonne, netz: proJahr.get(y)!.netz, extern: proJahr.get(y)!.extern }));
  }, [sessions, extern, ebene, jahr, monat]);

  // Einzelsitzungen des gewählten Monats (evcc + extern, für die Tabelle).
  const monatsSessions = useMemo(() => {
    return sessions.filter((s) => { const d = new Date(s.created); return d.getFullYear() === jahr && d.getMonth() === monat; })
      .sort((a, b) => a.created.localeCompare(b.created));
  }, [sessions, jahr, monat]);
  const monatsExtern = useMemo(() => {
    return extern.filter((e) => { const d = new Date(e.created); return d.getFullYear() === jahr && d.getMonth() === monat; })
      .sort((a, b) => a.created.localeCompare(b.created));
  }, [extern, jahr, monat]);

  // Summen für die Tabelle (evcc + extern gemeinsam; Sonnenanteil auf die
  // Gesamtmenge bezogen, da externe Vorgänge keine Sonne/Netz-Angabe haben).
  const summe = useMemo(() => {
    let kwh = 0, sonne = 0, kosten = 0, dauer = 0;
    for (const s of monatsSessions) { kwh += s.chargedEnergy; sonne += sonneKwh(s); kosten += s.price ?? 0; dauer += s.chargeDurationS ?? 0; }
    for (const e of monatsExtern) { kwh += e.kwh; kosten += e.price ?? 0; }
    return { kwh, sonne, kosten, dauer, sonneAnteil: kwh > 0 ? (sonne / kwh) * 100 : 0, anzahl: monatsSessions.length + monatsExtern.length };
  }, [monatsSessions, monatsExtern]);

  const fmtDauer = (s?: number) => { if (!s || s <= 0) return "–"; const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return h > 0 ? `${h}:${String(m).padStart(2, "0")} h` : `${m} min`; };
  const fmtZeit = (iso: string) => { try { return new Date(iso).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }); } catch { return iso; } };

  if (laden) return <Karte titel="Ladevorgänge"><div className="ui-leer">Daten werden geladen …</div></Karte>;
  if (fehler) return <Karte titel="Ladevorgänge"><div className="ui-leer">{fehler}</div></Karte>;
  if (sessions.length === 0 && extern.length === 0) return <Karte titel="Ladevorgänge"><div className="ui-leer">Noch keine Ladevorgänge aufgezeichnet.</div></Karte>;

  const ym = `${jahr}-${String(monat + 1).padStart(2, "0")}`;
  const setYm = (v: string) => { const [y, m] = v.split("-").map(Number); setJahr(y); setMonat(m - 1); };
  const diesesJahr = new Date().getFullYear();
  const reihen = [
    { id: "netz", label: "Netz", farbe: LADE_FARBEN.netz as string, werte: balken.map((b) => b.netz) },
    { id: "sonne", label: "Sonne", farbe: LADE_FARBEN.sonne as string, werte: balken.map((b) => b.sonne) },
    ...(extern.length > 0 ? [{ id: "extern", label: "Unterwegs", farbe: LADE_FARBEN.unterwegs as string, werte: balken.map((b) => b.extern) }] : []),
  ];
  const xTicks = ebene === "monat" ? [1, 8, 15, 22, 29].filter((d) => d <= balken.length).map((d) => ({ i: d - 1, l: `${d}.` })) : balken.map((b, i) => ({ i, l: b.label })).filter((_, i) => ebene !== "jahr" || i % 2 === 0);
  const zeitraumText = ebene === "monat" ? monatText(ym) : ebene === "jahr" ? String(jahr) : "alle Jahre";

  return (
    <Karte titel="Ladevorgänge" zusatz="in kWh" rechts={<>
      <Umschalter label="Zeitraum" optionen={[{ v: "monat", l: "Monat" }, { v: "jahr", l: "Jahr" }, { v: "gesamt", l: "Gesamt" }]} wert={ebene} onChange={setEbene} />
      {ebene === "monat" && <MonthNav value={ym} onChange={setYm} />}
      {ebene === "jahr" && <Blaettern text={String(jahr)} zurueckText="Vorheriges Jahr" vorText="Nächstes Jahr" zurueck={() => setJahr(jahr - 1)} vor={jahr < diesesJahr ? () => setJahr(jahr + 1) : undefined} />}
      <ChartDownloadButton dateiname="ladehistorie" />
    </>}>
      <BalkenDiagramm beschreibung={`Geladene Energie, ${zeitraumText}`} anzahl={balken.length} xMitte xTicks={xTicks} einheit="kWh" nk={1} summe
        titel={(i) => ebene === "monat" ? `${i + 1}. ${monatText(ym)}` : ebene === "jahr" ? `${balken[i]?.label} ${jahr}` : balken[i]?.label ?? ""}
        balken={reihen.filter((r) => !aus.has(r.id))} />
      <Legende aus={aus} onToggle={toggle} eintraege={reihen.map((r) => ({ id: r.id, label: r.label, farbe: r.farbe, wert: `${nf(r.werte.reduce((x, y) => x + y, 0), 0)} kWh` }))} />

      {/* Jahr und Gesamt: Sonnenanteil je Monat als Netzdiagramm */}
      {ebene === "jahr" && <SpinneSonnenanteil sessions={sessions} jahre={[jahr]} />}
      {ebene === "gesamt" && jahre.length > 0 && <SpinneSonnenanteil sessions={sessions} jahre={[...jahre].sort((a, b) => a - b)} />}

      {/* Monat: alle einzelnen Ladevorgänge */}
      {ebene === "monat" && (monatsSessions.length + monatsExtern.length === 0
        ? <p className="ui-neben">Keine Ladevorgänge in diesem Monat.</p>
        : (
          <div className="ui-tabrahmen" style={{ marginTop: 10 }}>
            <table className="ui-tab">
              <thead><tr><th scope="col">Beginn</th><th scope="col">Geladen</th><th scope="col">Sonne</th><th scope="col">Kosten</th><th scope="col">Dauer</th><th scope="col">Leistung im Mittel</th></tr></thead>
              <tbody>
                {monatsSessions.map((s, i) => (
                  <tr key={"e" + i}>
                    <th scope="row">{fmtZeit(s.created)}</th><td>{nf(s.chargedEnergy, 1)} kWh</td><td>{s.solarPercentage != null ? `${Math.round(s.solarPercentage)} %` : "–"}</td>
                    <td>{s.price != null ? `${nf(s.price, 2)} €` : "–"}</td><td>{fmtDauer(s.chargeDurationS)}</td><td>{s.avgPowerW != null ? `${nf(s.avgPowerW / 1000, 1)} kW` : "–"}</td>
                  </tr>
                ))}
                {monatsExtern.map((e, i) => (
                  <tr key={"x" + i}>
                    <th scope="row"><span className="ui-punkt" style={{ background: LADE_FARBEN.unterwegs }} />{new Date(e.created).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "2-digit" })}, {e.provider}</th><td>{nf(e.kwh, 1)} kWh</td><td>unterwegs</td>
                    <td>{e.price != null ? `${nf(e.price, 2)} €` : "–"}</td><td>–</td><td>–</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><th scope="row">{summe.anzahl} Ladevorgänge</th><td>{nf(summe.kwh, 1)} kWh</td><td>{Math.round(summe.sonneAnteil)} %</td><td>{summe.kosten > 0 ? `${nf(summe.kosten, 2)} €` : "–"}</td><td>{fmtDauer(summe.dauer)}</td><td></td></tr></tfoot>
            </table>
          </div>
        ))}
    </Karte>
  );
}

// Spinnendiagramm: Sonnenanteil je Monat. Ein oder mehrere Jahre (je Farbe).
function SpinneSonnenanteil({ sessions, jahre }: { sessions: EvccSession[]; jahre: number[] }) {
  const namen = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
  const farben = ["#e8a13a", "#5a7fa5", "#5aa469", "#d9534f", "#8e6fb0", "#4aa6b8", "#c9803a", "#7a8a3a"];
  const [ausgeblendet, setAusgeblendet] = useState<Set<number>>(new Set());
  const [hover, setHover] = useState<{ x: number; y: number; monat: number; eintraege: Array<{ jahr: number; wert: number; farbe: string }> } | null>(null);
  const proJahr = useMemo(() => {
    return jahre.map((jahr) => {
      const sonne = new Array(12).fill(0); const gesamt = new Array(12).fill(0);
      for (const s of sessions) {
        const d = new Date(s.created);
        if (d.getFullYear() !== jahr) continue;
        const m = d.getMonth();
        sonne[m] += s.chargedEnergy * ((s.solarPercentage ?? 0) / 100);
        gesamt[m] += s.chargedEnergy;
      }
      return { jahr, werte: namen.map((_, m) => gesamt[m] > 0 ? (sonne[m] / gesamt[m]) * 100 : 0) };
    });
  }, [sessions, jahre]);

  const size = 300, cx = size / 2, cy = size / 2, r = size / 2 - 40;
  const punkt = (m: number, val: number) => {
    const winkel = (m / 12) * 2 * Math.PI - Math.PI / 2;
    const rad = (val / 100) * r;
    return { x: cx + rad * Math.cos(winkel), y: cy + rad * Math.sin(winkel) };
  };
  const achsePunkt = (m: number, faktor = 1) => {
    const winkel = (m / 12) * 2 * Math.PI - Math.PI / 2;
    return { x: cx + r * faktor * Math.cos(winkel), y: cy + r * faktor * Math.sin(winkel) };
  };
  const mehrere = proJahr.length > 1;

  return (
    <div className="ev-spinne-wrap">
      <h4 className="ui-zwischentitel">Sonnenanteil je Monat{mehrere ? "" : ` ${jahre[0]}`}</h4>
      {mehrere && (
        <Legende aus={new Set([...ausgeblendet].map(String))}
          onToggle={(id) => setAusgeblendet((prev) => { const n = new Set(prev), j = Number(id); n.has(j) ? n.delete(j) : n.add(j); return n; })}
          eintraege={proJahr.map((pj, i) => ({ id: String(pj.jahr), label: String(pj.jahr), farbe: farben[i % farben.length] }))} />
      )}
      <div style={{ position: "relative" }}>
        <svg viewBox={`0 0 ${size} ${size}`} className="ev-spinne" preserveAspectRatio="xMidYMid meet"
          onMouseLeave={() => setHover(null)}>
          {[0.25, 0.5, 0.75, 1].map((f) => (
            <circle key={f} cx={cx} cy={cy} r={r * f} fill="none" stroke="var(--c-raster)" />
          ))}
          {namen.map((n, m) => {
            const a = achsePunkt(m); const l = achsePunkt(m, 1.12);
            // unsichtbare Hover-Fläche entlang der Achse für den Tooltip
            const eintraege = proJahr
              .filter((pj) => !ausgeblendet.has(pj.jahr))
              .map((pj, idx) => ({ jahr: pj.jahr, wert: pj.werte[m], farbe: farben[proJahr.indexOf(pj) % farben.length] }));
            return (
              <g key={m} onMouseEnter={() => setHover({ x: l.x, y: l.y, monat: m, eintraege })}>
                <line x1={cx} y1={cy} x2={a.x} y2={a.y} stroke="var(--c-raster)" />
                <line x1={cx} y1={cy} x2={a.x} y2={a.y} stroke="transparent" strokeWidth="16" />
                <text x={l.x} y={l.y} textAnchor="middle" dominantBaseline="middle" fontSize="12" fill="var(--c-neben)">{n}</text>
              </g>
            );
          })}
          {proJahr.map((pj, i) => {
            if (ausgeblendet.has(pj.jahr)) return null;
            const farbe = farben[i % farben.length];
            const polygon = pj.werte.map((v, m) => { const p = punkt(m, v); return `${p.x.toFixed(1)},${p.y.toFixed(1)}`; }).join(" ");
            return (
              <g key={pj.jahr}>
                <polygon points={polygon} fill={mehrere ? "none" : "rgba(232,161,58,0.25)"} stroke={dfarbe(farbe)} strokeWidth="1.6" />
                {pj.werte.map((v, m) => { const p = punkt(m, v); return v > 0 ? <circle key={m} cx={p.x} cy={p.y} r={2.5} fill={dfarbe(farbe)} /> : null; })}
              </g>
            );
          })}
          <text x={cx} y={cy - r - 24} textAnchor="middle" fontSize="11" fill="var(--c-neben)">100 %</text>
        </svg>
        {hover && hover.eintraege.length > 0 && (
          <div className="ww-tooltip" style={{ left: `${(hover.x / size) * 100}%`, top: `${(hover.y / size) * 100}%` }}>
            <div className="ww-tooltip-t">{["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"][hover.monat]}</div>
            {hover.eintraege.map((e) => (
              <div key={e.jahr} className="ww-tooltip-row"><span className="ev-legend-dot" style={{ background: dfarbe(e.farbe) }} />{mehrere ? `${e.jahr}: ` : "Sonnenanteil: "}<b>{e.wert > 0 ? `${Math.round(e.wert)} %` : "–"}</b></div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

interface FahrzeugKurz { soc?: number | null; rangeKm?: number | null; ok: boolean }

export function ElektroautoPage() {
  const [devs, setDevs] = useState<EvccDev[]>([]);
  const [fahrzeuge, setFahrzeuge] = useState<FahrzeugKurz[]>([]);
  const [laden, setLaden] = useState(true);
  const [fehler, setFehler] = useState<string | null>(null);

  const load = () => {
    fetch("api/evcc/devices").then((r) => r.json()).then((j) => {
      if (j.ok) setDevs(j.devices ?? []);
      setLaden(false);
    }).catch(() => setLaden(false));
  };
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, []);
  // Ist das Auto nicht angeschlossen, kennt evcc keinen Ladestand. Dann hilft
  // der Wert aus der Fahrzeug-Schnittstelle, sofern eine eingerichtet ist.
  useEffect(() => {
    const l = () => fetch("api/vehicle/devices").then((r) => r.json()).then((j) => { if (j.ok) setFahrzeuge(j.devices ?? []); }).catch(() => {});
    l(); const t = setInterval(l, 60000); return () => clearInterval(t);
  }, []);

  const sende = (pfad: string, body: Record<string, unknown>, sofort?: Partial<EvccDev>) => {
    setFehler(null);
    if (sofort) setDevs((ds) => ds.map((d) => d.sourceId === body.sourceId ? { ...d, ...sofort } : d));
    fetch(`api/evcc/${pfad}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then((r) => r.json().catch(() => ({ ok: r.ok })))
      .then((j) => { if (j?.ok === false) setFehler(j.error ?? "evcc hat die Änderung nicht angenommen."); })
      .catch(() => setFehler("Die Änderung konnte nicht übertragen werden."))
      .finally(() => setTimeout(load, 1500));
  };
  // Leistung (kW) aus Ampere und Phasen: A × 230 V × Phasenzahl.
  const kwVon = (ampere: number, phasen: number) => (ampere * 230 * (phasen === 1 ? 1 : 3)) / 1000;

  const fmtDauer = (s?: number) => {
    if (s == null || s <= 0) return null;
    const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
    return h > 0 ? `${h} h ${m} min` : `${m} min`;
  };

  return (
    <Seite titel="Elektroauto" info={<>
      <p>Ladestand und Steuerung der Wallbox über evcc. Smart lädt mit Überschuss oder günstigem Strom, Schnell mit voller Leistung.</p>
      <p>Ladelimit und Ströme werden kurz nach dem letzten Antippen übertragen. Der Mindeststrom kann technisch nicht unter 6 A liegen.</p>
    </>}>
      {laden && <Karte><div className="ui-leer">Daten werden geladen …</div></Karte>}
      {!laden && devs.length === 0 && <Karte><div className="ui-leer">Es ist keine evcc-Quelle eingerichtet.</div></Karte>}
      {fehler && <div className="ui-info ui-fehler" role="alert">{fehler}</div>}

      {devs.map((d) => {
        const fz = devs.length === 1 && fahrzeuge.length === 1 && fahrzeuge[0].ok ? fahrzeuge[0] : null;
        const vomAuto = !(d.vehicleSoc != null && d.vehicleSoc > 0) && fz?.soc != null;
        const soc = vomAuto ? fz!.soc! : d.vehicleSoc;
        const reichweite = vomAuto ? fz!.rangeKm : d.vehicleRange;
        // Phasenzahl für die kW-Angabe: eingestellt (1/3), sonst aktiv, sonst 3.
        // Kann die Wallbox nicht selbst umschalten, kennt evcc nur die gemeldete Stellung des Schalters.
        const gemeldet = d.phasesConfigured || d.phasesEnabled;
        const ph = gemeldet === 1 && (!d.phasen1p3p || d.phasesConfigured) ? 1 : gemeldet === 3 && (!d.phasen1p3p || d.phasesConfigured) ? 3 : (d.phasesActive || 3);
        const minA = Math.max(6, d.minCurrent ?? 6), maxA = d.maxCurrent ?? 16;
        const rest = d.charging ? fmtDauer(d.chargeRemainingDuration) : null;
        const modus = d.mode === "pv" || d.mode === "minpv" ? "smart" : d.mode;
        return (
          <div key={d.sourceId} className="ui-spalten">
            <Karte titel={d.vehicleTitle || d.title || d.label} zusatz={d.vehicleTitle && d.title ? d.title : undefined}
              rechts={d.ok && <span className={`ui-marke${d.connected ? " an" : ""}`}>{d.connected ? (d.charging ? "lädt" : "verbunden") : "nicht verbunden"}</span>}>
              {!d.ok ? <p className="ui-fehler">{d.error ?? "evcc ist nicht erreichbar."}</p> : (
                <>
                  {soc != null && (
                    <>
                      <div className="ui-akku-zeile"><span className="ui-akku-wert">{nf(soc, 0)} <span className="ui-kennzahl-einheit">%</span></span>{reichweite != null && <b>{nf(reichweite, 0)} km Reichweite</b>}</div>
                      <div className="ui-akku"><div style={{ width: `${Math.min(100, soc)}%` }} />{d.limitSoc != null && d.limitSoc > 0 && d.limitSoc < 100 && <i style={{ left: `${d.limitSoc}%` }} title={`Ladelimit ${d.limitSoc} %`} />}</div>
                      {vomAuto && <p className="ui-neben">Vom Fahrzeug gemeldet, weil es nicht angeschlossen ist.</p>}
                    </>
                  )}
                  <Werteliste zeilen={[
                    ["Ladeleistung", `${nf((d.chargePower ?? 0) / 1000, 1)} kW`],
                    d.chargedEnergy != null && d.chargedEnergy > 0 && ["Aktuelle Ladung", `${nf(d.chargedEnergy / 1000, 1)} kWh${fmtDauer(d.chargeDuration) ? ` in ${fmtDauer(d.chargeDuration)}` : ""}`],
                    rest != null && ["Voraussichtlich fertig", `in ${rest}, etwa ${new Date(Date.now() + (d.chargeRemainingDuration ?? 0) * 1000).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })} Uhr`],
                  ]} />
                </>
              )}
            </Karte>
            {d.ok && (
              <Karte titel="Laden"><Sperre ab="bedienen">
                <div className="ui-zwischen" style={{ marginTop: 0 }}>Modus</div>
                <Umschalter breit label="Lademodus" optionen={MODI} wert={modus} onChange={(mode) => sende("mode", { sourceId: d.sourceId, mode }, { mode })} />
                {/* Nur mit neuer evcc-Schnittstelle: im Smart-Modus ohne Überschuss nicht pausieren. */}
                {d.neueModusApi && (
                  <>
                    <div className="ui-zwischen">Dauerhaft laden</div>
                    <Umschalter breit label="Dauerhaft laden" optionen={[{ v: "off", l: "Aus" }, { v: "on", l: "An" }, { v: "once", l: "Einmalig" }]} wert={d.alwaysCharge ?? "off"}
                      onChange={(wert) => sende("alwayscharge", { sourceId: d.sourceId, wert }, { alwaysCharge: wert })} />
                  </>
                )}
                {!d.phasen1p3p && (
                  <>
                    <div className="ui-zwischen">Phasen, Stellung des Schalters</div>
                    <Umschalter breit label="Phasen, Stellung des Schalters" optionen={[{ v: 1, l: "1-phasig" }, { v: 3, l: "3-phasig" }]} wert={ph}
                      onChange={(phasen) => sende("phases", { sourceId: d.sourceId, phasen }, { phasesConfigured: phasen })} />
                    <p className="ui-neben" style={{ marginTop: 6 }}>Deine Wallbox schaltet die Phasen nicht selbst um. Stelle hier ein, was tatsächlich anliegt, damit evcc Strom und Leistung richtig berechnet.</p>
                  </>
                )}
                {d.phasen1p3p && (
                  <>
                    <div className="ui-zwischen">Phasen</div>
                    <Umschalter breit label="Phasen" optionen={[{ v: 0, l: "Automatisch" }, { v: 1, l: "1-phasig" }, { v: 3, l: "3-phasig" }]} wert={d.phasesConfigured ?? 0}
                      onChange={(phasen) => sende("phases", { sourceId: d.sourceId, phasen }, { phasesConfigured: phasen })} />
                  </>
                )}
                <div style={{ marginTop: 12 }}>
                  <Schrittwahl label="Ladelimit" wert={d.limitSoc ?? 80} einheit="%" min={0} max={100} schritt={5} onSenden={(soc) => sende("limitsoc", { sourceId: d.sourceId, soc })} />
                  <Schrittwahl label="Mindeststrom" wert={minA} einheit="A" min={6} max={maxA} neben={(a) => `etwa ${nf(kwVon(a, ph), 1)} kW`} onSenden={(ampere) => sende("mincurrent", { sourceId: d.sourceId, ampere })} />
                  <Schrittwahl label="Höchststrom" wert={maxA} einheit="A" min={minA} max={32} neben={(a) => `etwa ${nf(kwVon(a, ph), 1)} kW`} onSenden={(ampere) => sende("maxcurrent", { sourceId: d.sourceId, ampere })} />
                </div>
              </Sperre></Karte>
            )}
          </div>
        );
      })}

      {devs.some((d) => d.ok) && <LadehistorieBlock />}
      {/* Fahrzeugdaten und Standort (Hyundai/Kia/Genesis), falls eingerichtet */}
      <FahrzeugKarte />
    </Seite>
  );
}
