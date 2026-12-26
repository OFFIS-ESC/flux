// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import { useCallback, useEffect, useState } from "react";
import { nf } from "./chartUtils";
import { ZeitraumWahl, datum, endeVon, giltAm, sortiert, type Zeitraum } from "./KostenZeitraum";
import { NetzentgeltChart } from "./NetzentgeltChart";
import type { FullState, LoadWindow } from "./types";
import { Hinweisbox, Karte, Kennzahl, Kennzahlen, Klappzeile, Meldung, Schalter, Seite, Umschalter, type Rueckmeldung } from "./ui/Bausteine";
import { SpeicherLeiste } from "./ui/entwurf";
import { DatumFeld, Formular, Mehrfach, TextFeld, WahlFeld, ZahlFeld } from "./ui/Formular";
import { isoLokal } from "./ui/zeitraum";
import { sende } from "./wpSteuerung";

// Stromtarif, Einspeisung, Netzentgelte nach § 14a und Wasserkosten.
const BLOECKE = ["stromtarif", "modul1", "modul3", "wasser"] as const;
type Block = (typeof BLOECKE)[number];
type Zeiten = Record<Block, Zeitraum[]>;
interface Einspeisung { einspeiseverguetung: number; eegRegelung: "vor2502" | "ab2502" }
interface Entwurf { zeiten: Zeiten; eeg: Einspeisung | null }
const NAME: Record<Block, string> = { stromtarif: "Stromtarif", modul1: "Modul 1", modul3: "Netzentgelte", wasser: "Wasserkosten" };
const BESTANDTEILE: Array<[string, string]> = [["stromsteuer", "Stromsteuer"], ["konzessionsabgabe", "Konzessionsabgabe"], ["aufschlagNetznutzung", "Aufschlag besondere Netznutzung"], ["offshoreUmlage", "Offshore-Netzumlage"], ["kwkgUmlage", "KWKG-Umlage"]];
const rund = (v: number) => Math.round(v * 1e6) / 1e6;
const zuZeit = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const zuMin = (s: string) => { const [h, m] = s.split(":").map(Number); return (h || 0) * 60 + (m || 0); };
const nackt = (l: Zeitraum[]) => sortiert(l).map(({ gueltigAb, werte }) => ({ gueltigAb, werte }));
async function ladeZeiten(): Promise<Zeiten> {
  const l = await Promise.all(BLOECKE.map(async (b) => { const r = await fetch(`/api/perioden/${b}`), j = await r.json(); if (!r.ok || !Array.isArray(j) || !j.length) throw new Error(); return [b, j.map((z: any, i: number) => ({ id: `${b}${i}`, gueltigAb: z.gueltigAb, werte: z.werte }))]; }));
  return Object.fromEntries(l) as Zeiten;
}
// Zeitraum, in dem Modul 3 ohne das nötige Modul 1 eingeschaltet wäre.
const ohneModul1 = (z: Zeiten) => z.modul3.find((m) => m.werte.paragraf14aAktiv && z.modul1.some((e) => { const e1 = endeVon(z.modul1, e), e3 = endeVon(z.modul3, m); return !e.werte.paragraf14aModul1Aktiv && (e3 == null || e.gueltigAb <= e3) && (e1 == null || e1 >= m.gueltigAb); }));
function pruefe(z: Zeiten): string | null {
  for (const b of BLOECKE) {
    if (z[b].some((x) => !/^20\d\d-/.test(x.gueltigAb))) return `${NAME[b]}: Bei einem Zeitraum fehlt ein gültiges Datum.`;
    if (new Set(z[b].map((x) => x.gueltigAb)).size < z[b].length) return `${NAME[b]}: Zwei Zeiträume beginnen am selben Tag.`;
  }
  const m = ohneModul1(z); return m ? `Modul 3 ist ab ${datum(m.gueltigAb)} eingeschaltet, setzt aber durchgehend Modul 1 voraus.` : null;
}

export function SettingsPage({ state }: { state: FullState }) {
  const [stand, setStand] = useState<Zeiten | null>(null);
  const [entwurf, setEntwurf] = useState<Entwurf | null>(null);
  const [wahl, setWahl] = useState<Partial<Record<Block, string>>>({});
  const [fehler, setFehler] = useState(false);
  const [busy, setBusy] = useState(false);
  const [m, setM] = useState<Rueckmeldung | null>(null);
  const zu = useCallback(() => setM(null), []);
  const lade = useCallback(async () => { setFehler(false); try { setStand(await ladeZeiten()); setWahl({}); } catch { setFehler(true); } }, []);
  useEffect(() => { lade(); }, [lade]);
  if (!stand) return <Seite titel="Stromtarif">{fehler ? <Hinweisbox art="fehler">Die Tarifdaten konnten nicht geladen werden. <button type="button" className="ui-btn" onClick={lade}>Erneut versuchen</button></Hinweisbox> : <Karte><div className="ui-leer">Wird geladen …</div></Karte>}</Seite>;

  const zeiten = entwurf?.zeiten ?? stand, st = state.settings, heute = isoLokal();
  const eeg = entwurf?.eeg ?? { einspeiseverguetung: st.einspeiseverguetung, eegRegelung: st.eegRegelung };
  const akt = (b: Block) => zeiten[b].find((z) => z.id === wahl[b]) ?? giltAm(zeiten[b], heute)!;
  const setzeListe = (b: Block, l: Zeitraum[]) => setEntwurf({ zeiten: { ...zeiten, [b]: l }, eeg: entwurf?.eeg ?? null });
  const setze = (b: Block, p: Record<string, any>) => { const a = akt(b); setzeListe(b, zeiten[b].map((z) => (z.id === a.id ? { ...z, werte: { ...z.werte, ...p } } : z))); };
  const setzeEeg = (p: Partial<Einspeisung>) => setEntwurf({ zeiten, eeg: { ...eeg, ...p } });
  const zeitraum = (b: Block) => <ZeitraumWahl liste={zeiten[b]} wahl={akt(b).id} onWahl={(id) => setWahl((w) => ({ ...w, [b]: id }))} onChange={(l) => setzeListe(b, l)} />;
  const zahl = (b: Block, f: string, label: string, einheit: string, extra: { hinweis?: string; faktor?: number } = {}) => { const k = extra.faktor ?? 1; return <ZahlFeld key={f} label={label} einheit={einheit} min={0} hinweis={extra.hinweis} wert={rund((akt(b).werte[f] ?? 0) * k)} onChange={(v) => setze(b, { [f]: rund((v === "" ? 0 : v) / k) })} />; };

  const speichern = async () => {
    if (!entwurf) return; const f = pruefe(entwurf.zeiten); if (f) return setM({ ok: false, text: f });
    setBusy(true); let fehltext: string | undefined;
    try {
      const jetzt = await ladeZeiten();
      if (BLOECKE.some((b) => JSON.stringify(nackt(jetzt[b])) !== JSON.stringify(nackt(stand[b]))) && !window.confirm("Die Tarifdaten wurden inzwischen an anderer Stelle geändert. Mit deinem Stand überschreiben?")) { setBusy(false); return; }
      for (const b of BLOECKE) if (!fehltext && JSON.stringify(nackt(entwurf.zeiten[b])) !== JSON.stringify(nackt(jetzt[b]))) { const r = await sende(`/api/perioden/${b}`, { perioden: nackt(entwurf.zeiten[b]) }); if (!r.ok) fehltext = r.error ?? "unbekannter Fehler"; }
      if (!fehltext && entwurf.eeg) { const r = await sende("/api/energySettings", entwurf.eeg); if (!r.ok) fehltext = r.error ?? "unbekannter Fehler"; }
    } catch { fehltext = "FLUX ist nicht erreichbar."; }
    if (!fehltext) { setStand(entwurf.zeiten); setEntwurf(null); }
    setM(fehltext ? { ok: false, text: `Nicht vollständig gespeichert: ${fehltext}` } : { ok: true, text: "Gespeichert." }); setBusy(false);
  };

  const t = akt("stromtarif"), tw = t.werte, dyn = tw.tarifMode === "dyn", m1 = akt("modul1").werte, n = akt("modul3"), nw = n.werte;
  // Netzentgelt und Umsatzsteuer stehen in einem anderen Bereich mit eigenen Zeiträumen.
  const tEnde = endeVon(zeiten.stromtarif, t), tTag = t.gueltigAb > heute ? t.gueltigAb : tEnde && tEnde < heute ? tEnde : heute;
  const netz = giltAm(zeiten.modul3, tTag)!.werte.netzentgeltStandard ?? 0, ust = giltAm(zeiten.stromtarif, heute)!.werte.umsatzsteuer ?? 19;
  const summe = ((tw.beschaffung ?? 0) + BESTANDTEILE.reduce((s, [f]) => s + (tw[f] ?? 0), 0) + netz) * (1 + (tw.umsatzsteuer ?? 0) / 100);
  const jetztTarif = giltAm(zeiten.stromtarif, heute)!.werte, fenster: LoadWindow[] = nw.lastWindows ?? [], fehlt1 = ohneModul1(zeiten);
  const setzeF = (i: number, p: Partial<LoadWindow>) => setze("modul3", { lastWindows: fenster.map((w, k) => (k === i ? { ...w, ...p } : w)) });
  return (
    <Seite titel="Stromtarif" info={<>
      <p>Aus diesen Angaben berechnet FLUX Bezugskosten, Vergütung und Wirtschaftlichkeit.</p>
      <p>Tarif, Netzentgelte und Wasserpreise gelten je Zeitraum. Einen neuen Tarif kannst du schon vorher eintragen, FLUX rechnet ab dem Stichtag damit.</p></>}>
      <Kennzahlen>
        <Kennzahl label="Strompreis jetzt" wert={nf(state.effektiverStrompreis * 100, 2)} einheit="ct/kWh" neben={jetztTarif.anbieterName || undefined} />
        <Kennzahl label="Einspeisevergütung" wert={nf(st.einspeiseverguetung * 100, 2)} einheit="ct/kWh" />
      </Kennzahlen>
      <Karte titel="Stromtarif">
        {zeitraum("stromtarif")}
        <Umschalter label="Tarifmodell" optionen={[{ v: "fix", l: "Fester Preis" }, { v: "dyn", l: "Börsenpreis" }]} wert={tw.tarifMode} onChange={(tarifMode) => setze("stromtarif", { tarifMode })} />
        <div style={{ marginTop: 10 }}><Formular>
          <TextFeld label="Anbieter" wert={tw.anbieterName ?? ""} platzhalter="Stadtwerke" onChange={(anbieterName) => setze("stromtarif", { anbieterName })} />
          {dyn ? zahl("stromtarif", "beschaffung", "Aufschlag des Anbieters", "ct/kWh", { hinweis: "netto, zusätzlich zum Börsenpreis" }) : zahl("stromtarif", "strompreis", "Arbeitspreis", "ct/kWh", { faktor: 100, hinweis: "brutto, mit allen Abgaben" })}
          {zahl("stromtarif", "grundgebuehrMonat", "Grundgebühr", "€ im Monat")}
          {zahl("stromtarif", "messstelleEuroJahr", "Messstelle extra", "€ im Jahr", { hinweis: "nur, wenn sie getrennt abgerechnet wird" })}
          {zahl("stromtarif", "sofortbonus", "Sofortbonus", "€")}
          {zahl("stromtarif", "neukundenbonus", "Neukundenbonus", "€")}
        </Formular></div>
        <p className="ui-neben ui-abstand">Boni verteilt FLUX auf die ersten 365 Tage ab „Gültig ab“. Legst du im selben Vertrag einen neuen Zeitraum an, trage sie dort nur ein, solange dieses erste Jahr noch läuft.</p>
        <details className="qu-mehr" key={String(dyn)} open={dyn}><summary>Abgaben und Umlagen</summary>
          <Formular>{BESTANDTEILE.map(([f, l]) => zahl("stromtarif", f, l, "ct/kWh"))}{zahl("stromtarif", "umsatzsteuer", "Umsatzsteuer", "%")}</Formular>
          <p className="ui-neben ui-abstand">{dyn ? <>Zusammen mit dem Aufschlag und {nf(netz, 2)} ct Netzentgelt kommen <strong>{nf(summe, 2)} ct/kWh</strong> brutto auf den Börsenpreis.</> : "Beim festen Preis sind sie im Arbeitspreis enthalten. FLUX nutzt sie nur für den Vergleich mit dem Börsenpreis."} Alle Angaben ohne Umsatzsteuer. Den Preisverlauf zeigt die Seite <a href="#/boersenstrompreis">Börsenstrompreis</a>.</p></details>
      </Karte>
      <Karte titel="Einspeisung">
        <Formular><ZahlFeld label="Vergütung" einheit="ct/kWh" min={0} hinweis="bei mehreren Anlagen der gewichtete Mittelwert" wert={rund(eeg.einspeiseverguetung * 100)} onChange={(v) => setzeEeg({ einspeiseverguetung: rund((v === "" ? 0 : v) / 100) })} />
          <WahlFeld label="Inbetriebnahme der Anlage" wert={eeg.eegRegelung} optionen={[["vor2502", "vor dem 25.2.2025"], ["ab2502", "ab dem 25.2.2025"]]} hinweis={eeg.eegRegelung === "ab2502" ? "keine Vergütung bei negativem Börsenpreis" : "Vergütung auch bei negativem Börsenpreis"} onChange={(eegRegelung) => setzeEeg({ eegRegelung })} /></Formular>
        <p className="ui-neben">Diese Angaben gelten dauerhaft und haben keine Zeiträume.</p>
      </Karte>
      <Karte titel="§ 14a Modul 1" info={<p>Modul 1 senkt das Netzentgelt um einen festen Betrag im Jahr.</p>} rechts={<Schalter an={m1.paragraf14aModul1Aktiv === true} label="Modul 1" onChange={(v) => setze("modul1", { paragraf14aModul1Aktiv: v })} />}>
        {zeitraum("modul1")}
        <Formular>{zahl("modul1", "modul1PauschaleNetto", "Ermäßigung", "€ im Jahr", { hinweis: `netto, entspricht ${nf((m1.modul1PauschaleNetto ?? 0) * (1 + ust / 100), 2)} € brutto` })}</Formular>
      </Karte>
      <Karte titel="Netzentgelt, § 14a Modul 3" rechts={<Schalter an={nw.paragraf14aAktiv === true} label="Modul 3" onChange={(v) => setze("modul3", { paragraf14aAktiv: v })} />} info={<p>Mit Modul 3 ist das Netzentgelt zu bestimmten Uhrzeiten höher oder niedriger. Es gilt der Standardpreis, solange kein Zeitfenster zutrifft. Modul 3 gibt es nur zusammen mit Modul 1.</p>}>
        {zeitraum("modul3")}
        {fehlt1 && <Hinweisbox art="fehler">Modul 3 ist ab {datum(fehlt1.gueltigAb)} eingeschaltet, Modul 1 in dieser Zeit aber nicht durchgehend.</Hinweisbox>}
        <Formular>{zahl("modul3", "netzentgeltStandard", "Standard", "ct/kWh", { hinweis: "netto, gilt auch ohne Modul 3" })}{zahl("modul3", "netzentgeltHoch", "Hochlast", "ct/kWh")}{zahl("modul3", "netzentgeltNiedrig", "Niedriglast", "ct/kWh")}</Formular>
        <h4 className="ui-zwischentitel">Zeitfenster</h4>
        {fenster.map((w, i) => (
          <Klappzeile key={i} punkt={w.kind === "hoch" ? "#c0503f" : "#3d9142"} name={`${w.kind === "hoch" ? "Hochlast" : "Niedriglast"} ${zuZeit(w.startMin)} bis ${zuZeit(w.endMin)} Uhr`} neben={w.startMin === w.endMin ? <span className="rg-fehlt">Beginn und Ende sind gleich, das Fenster wirkt nicht</span> : !w.quarters.length ? <span className="rg-fehlt">kein Quartal gewählt, das Fenster wirkt nicht</span> : w.quarters.length === 4 ? "ganzjährig" : `Quartal ${w.quarters.join(", ")}`}>
            <Formular eng><WahlFeld label="Art" wert={w.kind} optionen={[["hoch", "Hochlast"], ["niedrig", "Niedriglast"]]} onChange={(kind) => setzeF(i, { kind })} /><DatumFeld art="time" label="von" wert={zuZeit(w.startMin)} onChange={(v) => { if (v) setzeF(i, { startMin: zuMin(v) }); }} /><DatumFeld art="time" label="bis" wert={zuZeit(w.endMin)} onChange={(v) => { if (v) setzeF(i, { endMin: zuMin(v) }); }} /></Formular>
            <div className="ui-reihe pf-quartale"><Mehrfach label="Quartale" optionen={[1, 2, 3, 4].map((q) => ({ v: q, l: `Q${q}` }))} an={(q) => w.quarters.includes(q)} onToggle={(q) => setzeF(i, { quarters: w.quarters.includes(q) ? w.quarters.filter((x) => x !== q) : [...w.quarters, q].sort() })} /><button type="button" className="ui-btn gefahr" onClick={() => setze("modul3", { lastWindows: fenster.filter((_, k) => k !== i) })}>Entfernen</button></div>
          </Klappzeile>))}
        <div className="ui-reihe" style={{ margin: "8px 0 12px" }}>{(["hoch", "niedrig"] as const).map((kind) => <button key={kind} type="button" className="ui-btn" onClick={() => setze("modul3", { lastWindows: [...fenster, { kind, startMin: 0, endMin: 0, quarters: [1, 2, 3, 4] }] })}>{kind === "hoch" ? "Hochlast" : "Niedriglast"} hinzufügen</button>)}</div>
        <NetzentgeltChart standard={nw.netzentgeltStandard ?? 0} hoch={nw.netzentgeltHoch ?? 0} niedrig={nw.netzentgeltNiedrig ?? 0} fenster={fenster} />
      </Karte>
      <Karte titel="Wasserkosten">{zeitraum("wasser")}<Formular>{zahl("wasser", "wasserFrischEuroM3", "Frischwasser", "€/m³")}{zahl("wasser", "wasserAbwasserEuroM3", "Abwasser", "€/m³")}{zahl("wasser", "wasserGrundpreisMonat", "Grundpreis", "€ im Monat")}</Formular></Karte>
      <SpeicherLeiste offen={!!entwurf} busy={busy} onSpeichern={speichern} onVerwerfen={() => { setEntwurf(null); setWahl({}); }} />
      <Meldung m={m} onZu={zu} />
    </Seite>
  );
}
