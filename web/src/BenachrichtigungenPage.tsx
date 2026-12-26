// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import { useCallback, useEffect, useState } from "react";
import { Hinweisbox, Karte, Klappzeile, Meldung, Schalter, Seite, type Rueckmeldung } from "./ui/Bausteine";
import { SpeicherLeiste } from "./ui/entwurf";
import { Formular, GeheimFeld, Mehrfach, TextFeld, WahlFeld } from "./ui/Formular";
import { sende } from "./wpSteuerung";

interface Kanal { id: string; name: string; server: string; topic: string; priority: number; enabled: boolean }
interface Gruppe { kategorie: string; triggers: Array<{ id: string; label: string }> }
type Wege = Record<string, string[]>;
interface Stand { kanaele: Kanal[]; wege: Wege }
const FARBEN = ["#2f6b00", "#3f6fb5", "#c77f14", "#8a57b0", "#c0503f", "#1794a5", "#5c6b73", "#a0527c"];
const PRIO: Array<[number, string]> = [[1, "sehr niedrig, ohne Ton"], [2, "niedrig, ohne Ton"], [3, "normal"], [4, "hoch"], [5, "dringend"]];
const hole = async (u: string) => { const r = await fetch(u), j = await r.json(); if (!r.ok || !j.ok) throw new Error(); return j; };
const adresse = (k: Kanal) => `${(k.server || "https://ntfy.sh").replace(/\/+$/, "")}/${k.topic}`;

export function BenachrichtigungenPage() {
  const [stand, setStand] = useState<Stand | null>(null);
  const [entwurf, setEntwurf] = useState<Stand | null>(null);
  const [gruppen, setGruppen] = useState<Gruppe[]>([]);
  const [fehler, setFehler] = useState(false);
  const [neu, setNeu] = useState("");
  const [busy, setBusy] = useState(false);
  const [m, setM] = useState<Rueckmeldung | null>(null);
  const zu = useCallback(() => setM(null), []);
  const lade = useCallback(async () => { setFehler(false); try { const [a, b, c] = await Promise.all([hole("/api/notify/channels"), hole("/api/notify/routing"), hole("/api/notify/triggers")]); setStand({ kanaele: a.channels ?? [], wege: b.routing ?? {} }); setGruppen(c.gruppen ?? []); } catch { setFehler(true); } }, []);
  useEffect(() => { lade(); }, [lade]);

  const { kanaele, wege } = entwurf ?? stand ?? { kanaele: [], wege: {} };
  const setze = (id: string, p: Partial<Kanal>) => setEntwurf({ kanaele: kanaele.map((k) => (k.id === id ? { ...k, ...p } : k)), wege });
  const schalte = (t: string, id: string) => { const l = wege[t] ?? [], n = l.includes(id) ? l.filter((x) => x !== id) : [...l, id], w = { ...wege }; if (n.length) w[t] = n; else delete w[t]; setEntwurf({ kanaele, wege: w }); };
  const loeschen = (k: Kanal) => { const n = Object.values(wege).filter((l) => l.includes(k.id)).length; if (window.confirm(`Kanal „${k.name}“ löschen?${n ? ` ${n} Meldungen gehen dann nicht mehr dorthin.` : ""}`)) setEntwurf({ kanaele: kanaele.filter((x) => x.id !== k.id), wege: Object.fromEntries(Object.entries(wege).map(([t, l]) => [t, l.filter((x) => x !== k.id)] as [string, string[]]).filter(([, l]) => l.length)) }); };
  const speichern = async () => {
    if (!entwurf) return; setBusy(true);
    const a = await sende("/api/notify/channels", { channels: entwurf.kanaele.map((k) => ({ ...k, topic: k.topic.trim(), server: k.server.trim() })) }), b = a.ok ? await sende("/api/notify/routing", { routing: entwurf.wege }) : a;
    if (b.ok) { setStand(entwurf); setEntwurf(null); setNeu(""); }
    setM(b.ok ? { ok: true, text: "Benachrichtigungen gespeichert." } : { ok: false, text: `Nicht gespeichert: ${b.error}` }); setBusy(false);
  };
  const teste = async (k: Kanal) => { setBusy(true); const r = await sende("/api/notify/test", { channelId: k.id }); setM(r.ok ? { ok: true, text: `Testnachricht an „${k.name}“ gesendet.` } : { ok: false, text: `Test fehlgeschlagen: ${r.error}` }); setBusy(false); };
  const optionen = kanaele.map((k, i) => ({ v: k.id, l: k.name || "ohne Namen", farbe: FARBEN[i % FARBEN.length] }));
  return (
    <Seite titel="Benachrichtigungen" info={<><p>FLUX sendet Meldungen über den kostenlosen Dienst ntfy. Installiere die ntfy-App und abonniere dort das Topic eines Kanals.</p><p>Jede Meldung kann an mehrere Kanäle gehen. So bekommt jede Person nur, was sie interessiert. Ohne Kanal wird eine Meldung nicht gesendet.</p></>}>
      {fehler && <Hinweisbox art="fehler">Die Benachrichtigungen konnten nicht geladen werden. <button type="button" className="ui-btn" onClick={lade}>Erneut versuchen</button></Hinweisbox>}
      {!stand ? !fehler && <Karte><div className="ui-leer">Wird geladen …</div></Karte> : <>
        <Karte titel="Kanäle" rechts={<button type="button" className="ui-btn" onClick={() => { const id = `ch_${Date.now()}`; setNeu(id); setEntwurf({ kanaele: [...kanaele, { id, name: "Neuer Kanal", server: "https://ntfy.sh", topic: "", priority: 3, enabled: true }], wege }); }}>Neuer Kanal</button>}>
          {kanaele.length === 0 && <div className="ui-leer">Noch kein Kanal angelegt.</div>}
          {kanaele.map((k, i) => { const alt = stand.kanaele.find((x) => x.id === k.id), gleich = !!alt && JSON.stringify(alt) === JSON.stringify(k), n = Object.values(wege).filter((l) => l.includes(k.id)).length; return (
            <Klappzeile key={k.id} auf={k.id === neu && "hin"} punkt={FARBEN[i % FARBEN.length]} ruht={!k.enabled} name={k.name || "ohne Namen"} neben={!k.topic ? "Topic fehlt, es wird nichts gesendet" : `${n} ${n === 1 ? "Meldung" : "Meldungen"}${k.enabled ? "" : ", ausgeschaltet"}`} rechts={<Schalter an={k.enabled} label={`Kanal ${k.name} aktiv`} onChange={(enabled) => setze(k.id, { enabled })} />}>
              <Formular><TextFeld label="Name" wert={k.name} onChange={(name) => setze(k.id, { name })} /><WahlFeld label="Priorität" wert={k.priority} optionen={PRIO} onChange={(priority) => setze(k.id, { priority })} />
                <GeheimFeld label="Topic" wert={k.topic} platzhalter="flux-haus-7k3m9x" hinweis="schwer zu erraten wählen: Wer das Topic kennt, kann mitlesen" onChange={(topic) => setze(k.id, { topic })} /><TextFeld label="Server" wert={k.server} platzhalter="https://ntfy.sh" onChange={(server) => setze(k.id, { server })} /></Formular>
              <div className="ui-reihe" style={{ marginTop: 10 }}><button type="button" className="ui-btn" disabled={busy || !gleich || !k.topic} onClick={() => teste(k)}>Testnachricht senden</button>{k.topic && navigator.clipboard && <button type="button" className="ui-btn" onClick={() => navigator.clipboard.writeText(adresse(k)).then(() => setM({ ok: true, text: "Adresse zum Abonnieren kopiert." }), () => setM({ ok: false, text: "Kopieren ist hier gesperrt." }))}>Adresse kopieren</button>}<button type="button" className="ui-btn gefahr" onClick={() => loeschen(k)}>Kanal löschen</button>{!gleich && <span className="ui-neben">erst speichern, dann testen</span>}</div>
            </Klappzeile>); })}
        </Karte>
        {kanaele.length > 0 && gruppen.map((g) => { const ohne = g.triggers.filter((t) => !wege[t.id]?.length).length; return (
          <Karte key={g.kategorie} titel={g.kategorie} zusatz={ohne ? `${ohne} ohne Kanal` : undefined}>{g.triggers.map((t) => (
            <div key={t.id} className="ui-wahlzeile"><div className={`ui-schritt-text${wege[t.id]?.length ? "" : " ui-neben"}`}>{t.label}</div><Mehrfach label={`Kanäle für ${t.label}`} optionen={optionen} an={(k) => (wege[t.id] ?? []).includes(k)} onToggle={(k) => schalte(t.id, k)} /></div>))}</Karte>); })}
      </>}
      <SpeicherLeiste offen={!!entwurf} busy={busy} onSpeichern={speichern} onVerwerfen={() => { setEntwurf(null); setNeu(""); }} />
      <Meldung m={m} onZu={zu} />
    </Seite>
  );
}
