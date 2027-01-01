// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Nutzer anlegen und ändern, Teil der Seite „Zugriffsschutz“.

import { useState, type FormEvent } from "react";
import { EXTRAS, STUFEN, type Extra, type Stufe } from "./rechte";
import { Hinweisbox, Karte } from "./ui/Bausteine";
import { setzeKachelFuer } from "./SortableGrid";
import { Formular, Haken, TextFeld, WahlFeld } from "./ui/Formular";

export interface Nutzer { id: string; name: string; stufe: Stufe; extras: Extra[]; geraete?: number; zuletzt?: string | null; kacheln?: boolean }
type Tue = (pfad: string, body: unknown, gut: string, method?: string) => Promise<any>;
type Entwurf = { name: string; stufe: Stufe; extras: Extra[]; passwort: string; kachelnWie?: string };
// Die Gesamtansicht öffnen und dort die Kacheln dieses Nutzers bearbeiten.
const kachelnVon = (id: string) => { setzeKachelFuer(id); window.location.hash = "#/"; };
// Wann und auf wie vielen Geräten jemand angemeldet ist.
function unterwegs(n: Nutzer): string { if (!n.geraete) return "auf keinem Gerät angemeldet"; const t = n.zuletzt ? new Date(n.zuletzt) : null, heute = t?.toDateString() === new Date().toDateString(); return `${n.geraete} ${n.geraete === 1 ? "Gerät" : "Geräte"}${t ? `, zuletzt ${heute ? "heute" : `am ${t.toLocaleDateString("de-DE", { day: "numeric", month: "numeric", year: "numeric" })}`}` : ""}`; }
const wahl = (Object.keys(STUFEN) as Stufe[]).map((s): [string, string] => [s, STUFEN[s][0]]);

function Felder({ e, setze, neu, andere = [] }: { e: Entwurf; setze: (p: Partial<Entwurf>) => void; neu?: boolean; andere?: Nutzer[] }) {
  return <>
    <Formular><TextFeld label="Name" wert={e.name} platzhalter="z. B. Anna" onChange={(name) => setze({ name })} /><WahlFeld label="Darf" wert={e.stufe} optionen={wahl} hinweis={STUFEN[e.stufe][1]} onChange={(v) => setze({ stufe: v as Stufe })} />
      <label className="ui-feld"><span>{neu ? "Passwort" : "Neues Passwort"}</span><input className="ui-eingabe" type="password" autoComplete="new-password" placeholder={neu ? "mindestens 8 Zeichen" : "leer lassen, um es zu behalten"} value={e.passwort} onChange={(x) => setze({ passwort: x.target.value })} /></label>
      {neu && andere.length > 1 && <WahlFeld label="Kacheln am Anfang" wert={e.kachelnWie ?? ""} optionen={[["", "Vorlage für alle"], ...andere.filter((n) => n.kacheln).map((n): [string, string] => [n.id, `wie ${n.name}`])]} hinweis="Lassen sich danach selbst anpassen." onChange={(kachelnWie) => setze({ kachelnWie })} />}</Formular>
    {e.stufe !== "verwalten" && <div className="ui-abstand"><div className="ui-neben">Zusätzlich erlauben</div>{(Object.keys(EXTRAS) as Extra[]).map((x) => <div key={x}><Haken an={e.extras.includes(x)} label={`${EXTRAS[x][0]}, ${EXTRAS[x][1]}`} onChange={(an) => setze({ extras: an ? [...e.extras, x] : e.extras.filter((y) => y !== x) })} /></div>)}</div>}
  </>;
}
export function NutzerKarte({ nutzer, ich, busy, tue }: { nutzer: Nutzer[]; ich: string | undefined; busy: boolean; tue: Tue }) {
  const LEER: Entwurf = { name: "", stufe: "bedienen", extras: [], passwort: "" }, [neu, setNeu] = useState<Entwurf | null>(null), [auf, setAuf] = useState<{ id: string; e: Entwurf } | null>(null);
  const kurz = (p: string) => p.length > 0 && p.length < 8;
  const anlegen = async (x: FormEvent) => { x.preventDefault(); if (neu && (await tue("api/auth/nutzer", neu, `„${neu.name.trim()}“ kann sich jetzt anmelden.`)).ok) setNeu(null); };
  const aendern = async (x: FormEvent) => { x.preventDefault(); if (auf && (await tue(`api/auth/nutzer/${auf.id}`, auf.e, "Gespeichert.")).ok) setAuf(null); };
  return (
    <Karte titel="Nutzer" info={<><p>Jeder meldet sich mit eigenem Namen und Passwort an. So lässt sich einzeln festlegen, was jemand darf, und im Verlauf steht, wer etwas geschaltet hat.</p><p>Jeder stellt sich auf der Übersicht über „Anpassen“ eigene Kacheln zusammen. Wer das nicht tut, sieht die Vorlage für alle. Über „Kacheln“ richtest du sie für jemanden ein.</p>{(Object.keys(STUFEN) as Stufe[]).map((s) => <p key={s}><b>{STUFEN[s][0]}:</b> {STUFEN[s][1]}.</p>)}</>}>
      {nutzer.map((n) => auf?.id === n.id ? <form key={n.id} className="zg-formular ui-abstand" onSubmit={aendern}><Felder e={auf.e} setze={(p) => setAuf({ ...auf, e: { ...auf.e, ...p } })} />{kurz(auf.e.passwort) && <p className="ui-neben">Das Passwort braucht mindestens 8 Zeichen.</p>}
        <div className="ui-reihe ui-abstand"><button type="submit" className="ui-btn haupt" disabled={busy || !auf.e.name.trim() || kurz(auf.e.passwort)}>Speichern</button><button type="button" className="ui-btn" onClick={() => setAuf(null)}>Abbrechen</button>
          {n.id !== ich && <button type="button" className="ui-btn gefahr" disabled={busy} onClick={async () => { if (window.confirm(`„${n.name}“ löschen? Alle angemeldeten Geräte verlieren den Zugriff.`) && (await tue(`api/auth/nutzer/${n.id}`, undefined, `„${n.name}“ gelöscht.`, "DELETE")).ok) setAuf(null); }}>Löschen</button>}</div></form>
        : <div key={n.id} className="ui-wahlzeile"><div><b>{n.name}</b>{n.id === ich && " (du)"}<div className="ui-neben">{[STUFEN[n.stufe][0], ...(n.stufe === "verwalten" ? [] : n.extras.map((x) => EXTRAS[x][0]))].join(", ")}</div><div className="ui-neben">{unterwegs(n)}{nutzer.length > 1 && `, ${n.kacheln ? "eigene Kacheln" : "Kacheln nach Vorlage"}`}</div></div><span className="ui-reihe">{nutzer.length > 1 && n.id !== ich && <button type="button" className="ui-btn" onClick={() => kachelnVon(n.id)}>Kacheln</button>}<button type="button" className="ui-btn" onClick={() => { setNeu(null); setAuf({ id: n.id, e: { name: n.name, stufe: n.stufe, extras: n.extras, passwort: "" } }); }}>Ändern</button></span></div>)}
      {neu ? <form className="zg-formular ui-abstand" onSubmit={anlegen}><Felder neu andere={nutzer} e={neu} setze={(p) => setNeu({ ...neu, ...p })} />
        {nutzer.length === 1 && <Hinweisbox>Danach fragt FLUX beim Anmelden auch nach dem Namen. Du heißt zurzeit „{nutzer[0].name}“, das kannst du oben ändern. Geräte, die schon angemeldet sind, bleiben es.</Hinweisbox>}
        <div className="ui-reihe ui-abstand"><button type="submit" className="ui-btn haupt" disabled={busy || !neu.name.trim() || neu.passwort.length < 8}>Nutzer anlegen</button><button type="button" className="ui-btn" onClick={() => setNeu(null)}>Abbrechen</button></div></form>
        : <button type="button" className="ui-btn ui-abstand" onClick={() => { setAuf(null); setNeu(LEER); }}>Neuer Nutzer</button>}
    </Karte>
  );
}
// Anmeldungen und Änderungen am Zugriffsschutz.
export function VerlaufKarte() {
  const [l, setL] = useState<Array<{ ts: string; text: string }> | null>(null);
  const lade = () => { fetch("api/auth/verlauf").then((r) => r.json()).then((j) => setL(j.eintraege ?? [])).catch(() => setL([])); };
  return (
    <details className="ui-karte ui-klapp" onToggle={(e) => { if (e.currentTarget.open) lade(); }}><summary>Wer hat was geschaltet?</summary>
      <p className="ui-neben">Die letzten 100 Schaltvorgänge in FLUX. Was Regeln von selbst schalten, steht unter Automatisierungsregeln.</p>
      {l == null ? <div className="ui-leer">Wird geladen …</div> : !l.length ? <div className="ui-leer">Bisher wurde nichts geschaltet.</div> : l.map((x, i) => <div key={i} className="ui-wahlzeile"><span>{x.text}</span><span className="ui-neben">{new Date(x.ts).toLocaleString("de-DE", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })}</span></div>)}
    </details>
  );
}
