// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import { useCallback, useEffect, useMemo, useState } from "react";
import { nf } from "./chartUtils";
import { ChartDownloadButton } from "./ChartDownloadButton";
import { evalTempFormel } from "./tempFormel";
import { Blaettern, Hinweisbox, Karte, Kennzahl, Kennzahlen, Legende, Punkt, Seite, Umschalter, Weblinks, useAusblenden } from "./ui/Bausteine";
import { ZeitDiagramm, type ZeitLinie } from "./ui/Diagramm";
import { WAERME_FARBEN } from "./ui/farben";
import { useZeitraum } from "./ui/zeitraum";
import { Nur } from "./rechte";

// Kennzahlen der Warmwassererzeugung und Temperaturverlauf des Speichers.
interface WwKpi {
  kalendertage: number; tageGesamt: number;
  erzeuger: Array<{ art: string; label: string; tage: number; anteil: number; stromKwh: number; waermeKwh: number | null; stunden: number; auchHeizung: boolean; kosten?: number | null; preisCt?: number | null }>;
  speicherWaerme?: { kwh: number | null; tankUp: number | null; tankDown: number | null; formel: string | null; speicher: { da: boolean; liter: number | null; bezugC: number; herkunft: "eigene" | "volumen" | "alt" | "fehlt" } };
}
const FARBEN = WAERME_FARBEN;

type Spanne = "tag" | "1" | "2" | "4" | "7";
const SPANNEN: Array<{ v: Spanne; l: string }> = [{ v: "tag", l: "Tag" }, { v: "1", l: "24 h" }, { v: "2", l: "2 Tage" }, { v: "4", l: "4 Tage" }, { v: "7", l: "Woche" }];
const TEMP_FARBEN: Record<string, string> = { tankUp: "#d9534f", tankDown: "#3f6fb5" };

function lokal(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
const ms = (s: string) => new Date(s.replace(" ", "T")).getTime();

function Verlauf({ formel }: { formel: string | null }) {
  const [spanne, setSpanne] = useState<Spanne>("tag");
  const [offset, setOffset] = useState(0);
  const [d, setD] = useState<{ series: Array<{ key: string; label: string; points: Array<{ t: string; v: number }> }>; aktivitaet: Record<string, Array<{ von: string; bis: string }>> | null; erzeuger: Array<{ id: string; label: string }>; da: boolean } | null>(null);
  const [aus, toggle] = useAusblenden();

  const { von, bis } = useMemo(() => {
    const jetzt = new Date();
    if (spanne === "tag") {
      const a = new Date(jetzt); a.setHours(0, 0, 0, 0); a.setDate(a.getDate() + offset);
      const z = new Date(a); z.setDate(z.getDate() + 1); return { von: a, bis: z };
    }
    const t = Number(spanne) * 86400000, z = new Date(jetzt.getTime() + offset * t);
    return { von: new Date(z.getTime() - t), bis: z };
  }, [spanne, offset]);

  useEffect(() => {
    let ab = false; setD(null);
    fetch(`api/warmwasser/verlauf?von=${encodeURIComponent(lokal(von))}&bis=${encodeURIComponent(lokal(bis))}`).then((r) => r.json())
      .then((j) => { if (!ab) setD({ series: j.series ?? [], aktivitaet: j.aktivitaet ?? null, erzeuger: j.erzeuger ?? [], da: j.configured !== false }); })
      .catch(() => { if (!ab) setD({ series: [], aktivitaet: null, erzeuger: [], da: true }); });
    return () => { ab = true; };
  }, [von, bis]);

  const linien: ZeitLinie[] = useMemo(() => (d?.series ?? []).map((s) => ({
    id: s.key, label: s.label, farbe: TEMP_FARBEN[s.key] ?? "#4a5c65",
    punkte: s.points.map((p) => [ms(p.t), p.v] as [number, number]).sort((a, b) => a[0] - b[0]),
  })), [d]);
  const ERZEUGER = (d?.erzeuger ?? []).map((e) => ({ ...e, farbe: FARBEN[e.id] ?? FARBEN.sonstig }));
  const baender = ERZEUGER.flatMap((e) => (d?.aktivitaet?.[e.id] ?? []).map((i) => ({ id: e.id, label: e.label, farbe: e.farbe, von: ms(i.von), bis: ms(i.bis) })));
  const mitAktiv = ERZEUGER.filter((e) => baender.some((b) => b.id === e.id));
  const leer = linien.every((l) => l.punkte.length === 0);
  // Gespeicherte Wärme immer aus beiden Temperaturen, auch wenn eine Linie ausgeblendet ist.
  const waerme = (t: number) => {
    const w = (key: string) => { const p = linien.find((l) => l.id === key)?.punkte; if (!p?.length) return null; return p.reduce((a, q) => (Math.abs(q[0] - t) < Math.abs(a[0] - t) ? q : a))[1]; };
    const oben = w("tankUp"), unten = w("tankDown"), T_o = oben ?? unten, T_u = unten ?? oben;
    const e = formel && T_o != null && T_u != null ? evalTempFormel(formel, { T_u, T_o }) : null;
    return e == null ? [] : [{ label: "Gespeicherte Wärme", wert: `${nf(e, 1)} kWh` }];
  };
  const tagText = (x: Date) => x.toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "short" });
  const text = spanne === "tag" ? tagText(von) : `${von.getDate()}.${von.getMonth() + 1}. bis ${bis.getDate()}.${bis.getMonth() + 1}.`;

  return (
    <Karte titel="Speichertemperatur" zusatz="in °C" rechts={<>
      <span className="ui-zeitraum">
        <Umschalter label="Zeitspanne" optionen={SPANNEN} wert={spanne} onChange={(s) => { setSpanne(s); setOffset(0); }} />
        <Blaettern text={text} zurueckText="Früher" vorText="Später" zurueck={() => setOffset(offset - 1)} vor={offset < 0 ? () => setOffset(offset + 1) : undefined} />
      </span>
      <ChartDownloadButton dateiname="warmwasser-verlauf" />
    </>}
      info={<p>Temperaturen oben und unten im Speicher. Farbig hinterlegt sind die Zeiten, in denen ein Erzeuger lief, erkannt an seiner Leistungsaufnahme. So siehst du, wer einen Anstieg verursacht hat.</p>}>
      {!d ? <div className="ui-leer">Daten werden geladen …</div>
        : !d.da ? <div className="ui-leer">Es ist keine Quelle mit der Rolle „Warmwasserspeicher“ aktiv.</div>
        : leer ? <div className="ui-leer">Für diesen Zeitraum sind keine Temperaturen aufgezeichnet.</div> : (
          <>
            <ZeitDiagramm beschreibung="Temperaturen oben und unten im Warmwasserspeicher" einheit="°C" von={von.getTime()} bis={Math.min(bis.getTime(), Math.max(Date.now(), von.getTime() + 3600000))}
              linien={linien.filter((l) => !aus.has(l.id))} baender={baender.filter((b) => !aus.has(b.id))} extra={waerme} />
            <Legende aus={aus} onToggle={toggle} eintraege={[
              ...linien.map((l) => ({ id: l.id, label: l.label, farbe: l.farbe, linie: "" })),
              ...mitAktiv.map((e) => ({ id: e.id, label: `${e.label} aktiv`, farbe: e.farbe }))]} />
            {ERZEUGER.length > 0 && mitAktiv.length === 0 && <p className="ui-neben">In diesem Zeitraum lief kein Erzeuger für Warmwasser.</p>}
          </>
        )}
    </Karte>
  );
}

export function WarmwasserPage() {
  const z = useZeitraum(["tag", "monat", "jahr", "frei"], "monat");
  const [kpi, setKpi] = useState<WwKpi | null>(null);
  const [laden, setLaden] = useState(true);
  const [edit, setEdit] = useState(false);
  const [text, setText] = useState("");
  const [fehler, setFehler] = useState<string | null>(null);
  const [formel, setFormel] = useState<{ formel: string | null; eigene: string | null }>({ formel: null, eigene: null });

  const lade = useCallback(() => fetch(`api/warmwasser/kpi?von=${z.von}&bis=${z.bis}`).then((r) => (r.ok ? r.json() : null)), [z.von, z.bis]);
  useEffect(() => {
    let ab = false; setLaden(true);
    lade().then((d) => { if (!ab) setKpi(d); }).catch(() => { if (!ab) setKpi(null); }).finally(() => { if (!ab) setLaden(false); });
    return () => { ab = true; };
  }, [lade]);
  const ladeFormel = useCallback(() => fetch("api/warmwasser/waermeformel").then((r) => (r.ok ? r.json() : null)).then((d) => { if (d) setFormel({ formel: d.formel ?? null, eigene: d.eigene ?? null }); }).catch(() => {}), []);
  useEffect(() => { void ladeFormel(); }, [ladeFormel]);

  const speichern = async () => {
    setFehler(null);
    try {
      const r = await fetch("api/warmwasser/waermeformel", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ formel: text }) });
      const d = await r.json().catch(() => null);
      if (!r.ok || !d?.ok) { setFehler(d?.error ?? "Die Formel ist ungültig."); return; }
      setEdit(false); await ladeFormel();
      const k = await lade(); if (k) setKpi(k);
    } catch { setFehler("Speichern hat nicht funktioniert."); }
  };

  const sw = kpi?.speicherWaerme;
  const grad = (v: number | null | undefined) => (v == null ? "–" : nf(v, 1));
  const zeilen = kpi?.erzeuger ?? [], mitWaerme = zeilen.some((r) => r.waermeKwh != null), mitKosten = zeilen.some((r) => r.preisCt != null), sp = sw?.speicher, zwei = sw?.tankDown != null;

  return (
    <Seite titel="Warmwasser" info={<>
      <p>Oben stehen die aktuellen Werte des Speichers, darunter der Temperaturverlauf und die Auswertung, welcher Erzeuger an wie vielen Tagen Warmwasser bereitet hat.</p>
      <p>Die gespeicherte Wärme ist eine Näherung gegenüber {sp?.bezugC ?? 20} °C. Sie folgt aus dem Inhalt des Speichers und seinen Temperaturen. Bei zwei Fühlern nimmt FLUX dazwischen einen gleichmäßigen Anstieg an.</p>
    </>}>
      <Kennzahlen>
        <Kennzahl label={zwei ? "Temperatur oben" : "Temperatur"} wert={grad(sw?.tankUp)} einheit="°C" />
        {zwei && <Kennzahl label="Temperatur unten" wert={grad(sw?.tankDown)} einheit="°C" />}
        <Kennzahl label="Gespeicherte Wärme" wert={grad(sw?.kwh)} einheit="kWh" neben={sp?.herkunft === "eigene" ? "eigene Formel" : `gegenüber ${sp?.bezugC ?? 20} °C`} />
        <Kennzahl label="Tage mit Erzeugung" wert={kpi ? String(kpi.tageGesamt) : "…"} neben={kpi ? `von ${kpi.kalendertage} im gewählten Zeitraum` : undefined} />
      </Kennzahlen>
      {sp?.da && sp.herkunft === "fehlt" && <Hinweisbox>Für die gespeicherte Wärme fehlt der Inhalt des Speichers. Trage ihn unter <a href="#/quellen">Quellen</a> beim Warmwasserspeicher ein.</Hinweisbox>}
      <Verlauf formel={formel.formel} />
      <Karte titel="Erzeugung" rechts={z.wahl}
        info={<><p>An einem Tag können mehrere Erzeuger beteiligt sein, deshalb ergeben die Anteile zusammen nicht 100 %. Strom ist, was das Gerät selbst braucht, bei der Solarthermie also nur die Pumpe und bei Gas oder Öl nur Brenner und Pumpe. Die gelieferte Wärme kennt FLUX nur mit einem Wärmezähler oder von der Wärmepumpe.</p><p>Die Laufzeit zählt FLUX bei Geräten ohne eigene Rückmeldung in ganzen Viertelstunden.</p></>}>
        {kpi && !zeilen.length ? <div className="ui-leer">Noch kein Erzeuger eingetragen. Wähle unter <a href="#/quellen">Quellen</a> beim Gerät im Abschnitt „Warmwasser“ aus, was es ist.</div> : !kpi ? <div className="ui-leer">{laden ? "Kennzahlen werden berechnet …" : "Für diesen Zeitraum liegen keine Werte vor."}</div> : (
          <div className="ui-tabrahmen" style={{ opacity: laden ? 0.55 : 1 }}>
            <table className="ui-tab">
              <thead><tr><th scope="col">Erzeuger</th><th scope="col">Tage</th><th scope="col">Anteil der Tage</th><th scope="col">Laufzeit</th><th scope="col">Strom</th>{mitWaerme && <th scope="col">Wärme</th>}{mitKosten && <><th scope="col">Kosten Warmwasser</th><th scope="col">je kWh Wärme</th></>}</tr></thead>
              <tbody>{zeilen.map((r) => <tr key={r.art}><th scope="row"><Punkt farbe={FARBEN[r.art] ?? FARBEN.sonstig} />{r.label}{r.auchHeizung ? "*" : ""}</th><td>{r.tage}</td><td>{nf(r.anteil, 0)} %</td><td>{nf(r.stunden, r.stunden < 10 ? 1 : 0)} h</td><td>{nf(r.stromKwh, 1)} kWh</td>{mitWaerme && <td>{r.waermeKwh != null ? `${nf(r.waermeKwh, 1)} kWh` : "–"}</td>}{mitKosten && <><td>{r.kosten != null ? `${nf(r.kosten, 2)} €` : "–"}</td><td>{r.preisCt != null ? `${nf(r.preisCt, 1)} ct` : "–"}</td></>}</tr>)}</tbody>
            </table>
            {zeilen.some((r) => r.auchHeizung) && <p className="ui-neben">* heizt auch das Haus. Die Werte enthalten beides.</p>}
          </div>
        )}
      </Karte>
      <Nur ab="verwalten"><details className="ui-karte ui-klapp" open={edit} onToggle={(e) => { const o = e.currentTarget.open; if (o && !edit) { setText(formel.eigene ?? ""); setFehler(null); } setEdit(o); }}>
        <summary>Eigene Formel für die gespeicherte Wärme</summary>
        <p className="ui-neben" style={{ marginBottom: 6 }}>{sp?.herkunft === "alt" ? "Bisher rechnet FLUX mit 289 Litern. Einfacher als eine eigene Formel ist es, unter Quellen den Inhalt deines Speichers einzutragen." : "Normalerweise nicht nötig, FLUX rechnet mit dem Inhalt des Speichers. Ein leeres Feld schaltet die eigene Formel ab."}</p>
        <p className="ui-neben" style={{ marginBottom: 6 }}>T_u ist die untere, T_o die obere Temperatur in °C. Ergebnis in kWh.</p>
        <input className="ui-textfeld" type="text" aria-label="Formel" value={text} placeholder="leer: aus dem Inhalt berechnet" spellCheck={false} onChange={(e) => setText(e.target.value)} />
        {fehler && <p className="ui-fehler" role="alert">{fehler}</p>}
        <div className="ui-reihe" style={{ marginTop: 8 }}>
          <button type="button" className="ui-btn" onClick={speichern}>Speichern</button>
        </div>
      </details></Nur>
      <Weblinks roles="waterTank,heater" titel="Weboberflächen der Warmwassererzeuger" />
    </Seite>
  );
}
