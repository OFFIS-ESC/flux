// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import { useCallback, useEffect, useState } from "react";
import { haNeuLaden } from "./HaEntitaet";
import { Hinweisbox, Karte, Schalter, type Rueckmeldung } from "./ui/Bausteine";
import { sende } from "./wpSteuerung";

// Übernahme aus Home Assistant: die Zuordnung des Energie-Dashboards und die vergangenen Werte.
interface Posten { schluessel: string; name: string; raum: string | null; rolleText: string; werte: string[]; hinweis?: string; gewaehlt: boolean; sperre?: string }
interface Vorschau { ok: boolean; verbunden: boolean; eingerichtet: boolean; posten: Posten[]; error?: string }
interface Verlauf { laeuft: boolean; anteil: number; monat: string | null; ergebnis: Array<{ label: string; von: string }>; hinweise: string[]; fehler: string | null; fertigAm: number | null; uebernommen: { von: string; bis: string } | null }
const P = "api/homeassistant", datum = (s: string) => s.slice(0, 10).split("-").reverse().join(".");
type Melde = (m: Rueckmeldung) => void;

export function EnergieDashboard({ melde, fertig, imAssistent }: { melde: Melde; fertig?: () => void; imAssistent?: boolean }) {
  const [v, setV] = useState<Vorschau | null>(null), [app, setApp] = useState(false), [wahl, setWahl] = useState<Set<string>>(new Set()), [alt, setAlt] = useState(true), [busy, setBusy] = useState(false), [runde, setRunde] = useState(0);
  const lade = useCallback(async () => {
    try { const s = await (await fetch(`${P}/eingang`)).json(); setApp(s.app === true && !s.verbunden); if (!s.verbunden) return setV(null);
      const j: Vorschau = await (await fetch(`${P}/energie`)).json(); if (!Array.isArray(j?.posten)) return; setV(j); setWahl(new Set(j.posten.filter((p) => p.gewaehlt).map((p) => p.schluessel))); } catch { /* die Seite zeigt den Ausfall schon an */ }
  }, []);
  useEffect(() => { void lade(); }, [lade]);
  const verbinde = async () => { setBusy(true); const r = await sende(`${P}/eingang`, { an: true }) as any; setBusy(false); haNeuLaden(); if (!r.ok || !r.verbunden) melde({ ok: false, text: r.fehler?.text ?? r.error ?? "Die Verbindung kam nicht zustande." }); await lade(); };
  const uebernimm = async () => {
    setBusy(true); const r = await sende(`${P}/energie/uebernehmen`, { schluessel: [...wahl], vergangenheit: alt }) as any; setBusy(false);
    melde(r.ok ? { ok: true, text: `${r.angelegt.length === 1 ? "Eine Quelle ist" : `${r.angelegt.length} Quellen sind`} angelegt.` } : { ok: false, text: r.error }); if (r.ok) { haNeuLaden(); setRunde((n) => n + 1); fertig?.(); await lade(); }
  };
  if (!v) return imAssistent && app ? <Karte titel="Aus Home Assistant übernehmen"><p>Nutzt du dort das Energie-Dashboard, legt FLUX alle Geräte daraus auf einmal an und übernimmt die vergangenen Werte.</p><button type="button" className="ui-btn haupt ui-abstand" disabled={busy} onClick={verbinde}>{busy ? "Verbindet …" : "Mit Home Assistant verbinden"}</button></Karte> : null;
  const offen = v.posten.filter((p) => !p.sperre), da = v.posten.filter((p) => p.sperre?.startsWith("Schon in FLUX")), gesperrt = v.posten.filter((p) => p.sperre && !da.includes(p)), n = offen.filter((p) => wahl.has(p.schluessel)).length;
  const zeile = (p: Posten) => <div key={p.schluessel} className="ui-wahlzeile ha-zeile"><div><b>{p.name}</b><div className="ui-neben">{[p.rolleText, p.raum].filter(Boolean).join(", ")}: {p.werte.join(", ")}</div>{(p.hinweis || p.sperre) && <div className="ui-neben">{p.hinweis ?? p.sperre}</div>}</div>
    {!p.sperre && <Schalter an={wahl.has(p.schluessel)} label={`${p.name} übernehmen`} disabled={busy} onChange={(an) => setWahl((w) => { const x = new Set(w); if (an) x.add(p.schluessel); else x.delete(p.schluessel); return x; })} />}</div>;
  return (<>
    {(offen.length > 0 || !imAssistent) && <Karte titel="Aus dem Energie-Dashboard übernehmen" info={<p>FLUX liest, welche Zähler du in Home Assistant unter Einstellungen, Dashboards, Energie ausgewählt hast, und legt daraus Quellen an. In Home Assistant ändert sich nichts.</p>}>
      {v.error && <Hinweisbox art="fehler">{v.error}</Hinweisbox>}
      {!v.error && !v.eingerichtet && <p className="ui-neben">Das Energie-Dashboard ist in Home Assistant noch nicht eingerichtet. Du kannst Geräte auch einzeln hinzufügen.</p>}
      {offen.map(zeile)}
      {offen.length > 0 && <>{n > 0 && <div className="ui-wahlzeile ha-zeile"><div><b>Auch vergangene Werte</b><div className="ui-neben">Auswertungen sind dann sofort gefüllt, so weit Home Assistant zurückreicht.</div></div><Schalter an={alt} label="Vergangene Werte übernehmen" disabled={busy} onChange={setAlt} /></div>}
        <button type="button" className="ui-btn haupt ui-abstand" disabled={busy || !n} onClick={uebernimm}>{busy ? "Einen Moment …" : n === 0 ? "Quellen anlegen" : n === 1 ? "Eine Quelle anlegen" : `${n} Quellen anlegen`}</button></>}
      {v.eingerichtet && !offen.length && <p className="ui-neben">Alles, was FLUX übernehmen kann, ist schon angelegt.</p>}
      {da.length > 0 && <details className="qu-mehr"><summary>Schon in FLUX ({da.length})</summary>{da.map(zeile)}</details>}
      {gesperrt.length > 0 && <details className="qu-mehr"><summary>Nicht zu übernehmen ({gesperrt.length})</summary>{gesperrt.map(zeile)}</details>}
    </Karte>}
    <Vergangenheit key={runde} melde={melde} nurWennAktiv={imAssistent} />
  </>);
}

function Vergangenheit({ melde, nurWennAktiv }: { melde: Melde; nurWennAktiv?: boolean }) {
  const [s, setS] = useState<Verlauf | null>(null), [busy, setBusy] = useState(false), laeuft = s?.laeuft;
  const lade = useCallback(() => fetch(`${P}/historie`).then((r) => r.json()).then((j) => { if (typeof j?.laeuft === "boolean") setS(j); }).catch(() => { /* nächster Versuch folgt */ }), []);
  useEffect(() => { void lade(); if (!laeuft) return; const t = setInterval(lade, 1000); return () => clearInterval(t); }, [lade, laeuft]);
  if (!s || (nurWennAktiv && !s.laeuft && !s.fertigAm)) return null;
  const tue = async (weg: string) => { setBusy(true); const r = await sende(weg, {}) as any; setBusy(false); if (r.ok) setS(r); else melde({ ok: false, text: r.error }); return !!r.ok; };
  const entferne = async () => { if (window.confirm("Die aus Home Assistant übernommenen vergangenen Werte aus FLUX entfernen? Was FLUX selbst aufgezeichnet hat, bleibt.") && await tue(`${P}/historie/entfernen`)) melde({ ok: true, text: "Die übernommenen Werte sind entfernt." }); };
  return (
    <Karte titel="Vergangene Werte" rechts={<span className={`ui-marke${s.uebernommen ? " an" : ""}`}>{s.laeuft ? "läuft" : s.uebernommen ? `ab ${datum(s.uebernommen.von)}` : "nicht übernommen"}</span>} info={<><p>Home Assistant hebt Stundenwerte dauerhaft auf. FLUX rechnet daraus Viertelstunden für die Zeit vor der eigenen Aufzeichnung. Eigene Werte bleiben unberührt.</p><p>Innerhalb einer Stunde ist der Verlauf gleichmäßig verteilt. Autarkie, Eigenverbrauch und Kosten mit dynamischem Tarif sind für diese Zeit deshalb etwas ungenauer, die Mengen stimmen.</p></>}>
      {s.laeuft ? <><div className="up-balken" role="progressbar" aria-label="Fortschritt" aria-valuenow={Math.round(s.anteil * 100)}><span style={{ width: `${Math.max(2, s.anteil * 100)}%` }} /></div><p className="ui-neben">{s.monat ? `${s.monat} wird übernommen.` : "Home Assistant wird gefragt."} Du kannst die Seite verlassen.</p></> : <>
        {s.fehler && <Hinweisbox art="fehler">{s.fehler}</Hinweisbox>}
        {[...new Set(s.ergebnis.map((e) => e.von))].sort().map((von) => <p key={von}>Ab {datum(von)}: {s.ergebnis.filter((e) => e.von === von).map((e) => e.label).join(", ")}</p>)}
        {s.hinweise.map((h) => <p key={h} className="ui-neben">{h}</p>)}
        {s.uebernommen && <p>Für die Kosten zählt der Tarif, der damals galt. Frühere Tarife trägst du unter <a className="ha-link" href="#/energiekosten">Stromtarif</a> ein.</p>}
        {!s.uebernommen && !s.ergebnis.length && <p className="ui-neben">Für alle Quellen aus Home Assistant mit einem Zähler, so weit die Aufzeichnung dort zurückreicht.</p>}
        <div className="ui-reihe ui-abstand"><button type="button" className="ui-btn" disabled={busy} onClick={() => tue(`${P}/historie`)}>{s.uebernommen ? "Erneut übernehmen" : "Vergangene Werte übernehmen"}</button>{s.uebernommen && <button type="button" className="ui-btn gefahr" disabled={busy} onClick={entferne}>Entfernen</button>}</div>
      </>}
    </Karte>
  );
}
