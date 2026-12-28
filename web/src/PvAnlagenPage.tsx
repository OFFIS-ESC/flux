// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import { useCallback, useEffect, useState } from "react";
import { nf } from "./chartUtils";
import { PvPrognose } from "./PvPrognose";
import { StandortFehlt } from "./AnlageHaus";
import { Hinweisbox, Karte, Klappzeile, Meldung, Seite, type Rueckmeldung } from "./ui/Bausteine";
import { SpeicherLeiste } from "./ui/entwurf";
import { Formular, Mehrfach, TextFeld, ZahlFeld } from "./ui/Formular";
import { sende } from "./wpSteuerung";

interface Strang { id: string; nr: number; moduleCount: number; moduleWp: number; azimuth: number; tilt: number } // azimuth: 0 = Süd, -90 = Ost
interface Anlage { id: string; name: string; lat?: number; lon?: number; sourceIds: string[]; strings: Strang[] }
const uid = () => Math.random().toString(36).slice(2, 10);
const kwp = (s: Strang) => (s.moduleCount * s.moduleWp) / 1000, summe = (a: Anlage) => a.strings.reduce((n, s) => n + kwp(s), 0);
const richtung = (az: number) => ["Nord", "Nordost", "Ost", "Südost", "Süd", "Südwest", "West", "Nordwest", "Nord"][Math.max(0, Math.min(8, Math.round((az + 180) / 45)))];
const hole = async (u: string) => { const r = await fetch(u), j = await r.json(); if (!r.ok || !Array.isArray(j)) throw new Error(); return j; };

export function PvAnlagenPage() {
  const [stand, setStand] = useState<Anlage[] | null>(null);
  const [entwurf, setEntwurf] = useState<Anlage[] | null>(null);
  const [quellen, setQuellen] = useState<Array<{ id: string; label: string }>>([]);
  const [fehler, setFehler] = useState(false);
  const [neu, setNeu] = useState("");
  const [busy, setBusy] = useState(false);
  const [m, setM] = useState<Rueckmeldung | null>(null);
  const zu = useCallback(() => setM(null), []);
  const lade = useCallback(() => { setFehler(false); hole("api/pvanlagen").then(setStand).catch(() => setFehler(true)); }, []);
  useEffect(() => { lade(); hole("api/sources").then((l) => setQuellen(l.filter((s: any) => s.role === "pv").map((s: any) => ({ id: s.id, label: s.label ?? s.id })))).catch(() => {}); }, [lade]);

  const l = entwurf ?? stand ?? [];
  const setze = (id: string, p: Partial<Anlage>) => setEntwurf(l.map((a) => (a.id === id ? { ...a, ...p } : a)));
  // Eine Quelle gehört zu höchstens einer Anlage.
  const zuordnen = (id: string, q: string) => setEntwurf(l.map((a) => ({ ...a, sourceIds: a.id === id && !a.sourceIds.includes(q) ? [...a.sourceIds, q] : a.sourceIds.filter((x) => x !== q) })));
  const speichern = async () => { setBusy(true); const r = await sende("api/pvanlagen", { anlagen: entwurf }); if (r.ok) { setStand(entwurf); setEntwurf(null); setNeu(""); } setM(r.ok ? { ok: true, text: "Anlagen gespeichert. Mit „Jetzt abrufen“ wird die Prognose neu berechnet." } : { ok: false, text: `Nicht gespeichert: ${r.error}` }); setBusy(false); };
  const frei = quellen.filter((q) => !l.some((a) => a.sourceIds.includes(q.id)));
  return (
    <Seite titel="PV-Anlagen" info={<p>Technische Daten der PV-Anlagen. Aus Größe, Ausrichtung und Neigung der Modulstränge berechnet FLUX die Ertragsprognose. Ordne jeder Anlage die Quellen zu, die ihre Erzeugung messen.</p>}>
      <Karte titel="Anlagen" zusatz={stand && l.length ? `zusammen ${nf(l.reduce((n, a) => n + summe(a), 0), 2)} kWp` : undefined} rechts={<button type="button" className="ui-btn" disabled={!stand} onClick={() => { const id = uid(); setNeu(id); setEntwurf([...l, { id, name: `Anlage ${l.length + 1}`, sourceIds: [], strings: [{ id: uid(), nr: 1, moduleCount: 10, moduleWp: 400, azimuth: 0, tilt: 30 }] }]); }}>Neue Anlage</button>}>
        {fehler ? <Hinweisbox art="fehler">Die Anlagen konnten nicht geladen werden. <button type="button" className="ui-btn" onClick={lade}>Erneut versuchen</button></Hinweisbox> : !stand ? <div className="ui-leer">Anlagen werden geladen …</div> : l.length === 0 ? <div className="ui-leer">Es ist noch keine Anlage angelegt.</div> : l.map((a) => { const strang = (id: string, p: Partial<Strang>) => setze(a.id, { strings: a.strings.map((s) => (s.id === id ? { ...s, ...p } : s)) }), fremd = a.sourceIds.filter((x) => !quellen.some((q) => q.id === x)); return (
          <Klappzeile key={a.id} auf={a.id === neu && "hin"} name={a.name || "ohne Namen"} neben={[...new Set(a.strings.map((s) => richtung(s.azimuth)))].join(" und ") || "noch keine Modulstränge"} wert={`${nf(summe(a), 2)} kWp`}>
            <Formular><TextFeld label="Bezeichnung" wert={a.name} onChange={(name) => setze(a.id, { name })} /></Formular>
            <div className="ui-zwischen">Gemessen von</div>
            {quellen.length + fremd.length === 0 ? <div className="ui-neben">Es gibt noch keine Quelle mit der Rolle „PV-Erzeugung“.</div> : <Mehrfach label="Quellen dieser Anlage" optionen={[...quellen.map((q) => ({ v: q.id, l: q.label })), ...fremd.map((x) => ({ v: x, l: "gelöschte Quelle" }))]} an={(q) => a.sourceIds.includes(q)} onToggle={(q) => zuordnen(a.id, q)} />}
            <div className="ui-zwischen">Modulstränge</div>
            {a.strings.map((s) => <Klappzeile key={s.id} auf={s.id === neu} name={`Strang ${s.nr}`} neben={`${s.moduleCount} Module, ${richtung(s.azimuth)}, ${s.tilt}° geneigt`} wert={`${nf(kwp(s), 2)} kWp`}>
              <Formular eng>
                <ZahlFeld label="Module" min={0} wert={s.moduleCount} onChange={(v) => { if (v !== "") strang(s.id, { moduleCount: v }); }} /><ZahlFeld label="Leistung je Modul" einheit="Wp" min={0} wert={s.moduleWp} onChange={(v) => { if (v !== "") strang(s.id, { moduleWp: v }); }} />
                <ZahlFeld label="Ausrichtung" einheit="°" min={-180} max={180} wert={s.azimuth} hinweis="0 Süd, −90 Ost, 90 West" onChange={(v) => { if (v !== "") strang(s.id, { azimuth: v }); }} /><ZahlFeld label="Neigung" einheit="°" min={0} max={90} wert={s.tilt} hinweis="0 flach, 90 senkrecht" onChange={(v) => { if (v !== "") strang(s.id, { tilt: v }); }} /></Formular>
              <button type="button" className="ui-btn gefahr" style={{ marginTop: 10 }} onClick={() => setze(a.id, { strings: a.strings.filter((x) => x.id !== s.id) })}>Strang löschen</button></Klappzeile>)}
            <div className="ui-reihe" style={{ marginTop: 10 }}><button type="button" className="ui-btn" onClick={() => { const id = uid(); setNeu(id); setze(a.id, { strings: [...a.strings, { id, nr: a.strings.reduce((n, s) => Math.max(n, s.nr), 0) + 1, moduleCount: 10, moduleWp: 400, azimuth: 0, tilt: 30 }] }); }}>Neuer Strang</button><button type="button" className="ui-btn gefahr" onClick={() => { if (window.confirm(`Anlage „${a.name}“ löschen?`)) setEntwurf(l.filter((x) => x.id !== a.id)); }}>Anlage löschen</button></div>
          </Klappzeile>); })}
        {stand && frei.length > 0 && <Hinweisbox>Noch keiner Anlage zugeordnet: {frei.map((q) => q.label).join(", ")}</Hinweisbox>}
      </Karte>
      <StandortFehlt wofuer="die Ertragsprognose" />
      <PvPrognose melde={setM} />
      <SpeicherLeiste offen={!!entwurf} busy={busy} onSpeichern={speichern} onVerwerfen={() => { setEntwurf(null); setNeu(""); }} />
      <Meldung m={m} onZu={zu} />
    </Seite>
  );
}
