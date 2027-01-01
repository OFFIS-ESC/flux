// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Zähler“: welcher Strom-, Gas- oder Wasserzähler wann eingebaut war, und der Wechsel zu einem Stichtag.

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { nf } from "./chartUtils";
import { Dialog } from "./KachelTeile";
import { datum } from "./KostenZeitraum";
import { Hinweisbox, Karte, Meldung, Seite, Werteliste, type Rueckmeldung } from "./ui/Bausteine";
import { DatumFeld, Formular, TextFeld, WahlFeld, ZahlFeld } from "./ui/Formular";
import { isoLokal } from "./ui/zeitraum";
import { sende } from "./wpSteuerung";

type Werk = "bezug" | "einspeisung" | "stand";
type Staende = Partial<Record<Werk, number>>;
type Eingabe = Partial<Record<Werk, number | "">>;
interface Geraet { id: string; stelle: string; nummer: string; betreiber: string; einbau: string | null; ausbau: string | null; anfang: Staende; ende: Staende; notiz: string }
interface Stelle { id: string; name: string; art: string; einheit: string; werke: Werk[]; quelle: boolean; stand: Partial<Record<Werk, { stand: number; ts: number } | null>>; zaehler: Geraet[] }
const ARTEN: Array<[string, string]> = [["strom", "Stromzähler"], ["gas", "Gaszähler"], ["wasser", "Wasserzähler"], ["waerme", "Wärmezähler"], ["sonstiges", "Anderer Zähler"]], artName = (a: string) => ARTEN.find(([k]) => k === a)?.[1] ?? "Zähler";
const werkName = (s: Stelle, w: Werk) => (w === "bezug" ? "Bezug" : w === "einspeisung" ? "Einspeisung" : "Zählerstand"), stellen = (s: Stelle) => (s.einheit === "m³" ? 3 : 1);
const betreiberName = (s: Stelle) => (s.art === "strom" || s.art === "gas" ? "Messstellenbetreiber" : "Betreiber");

export function ZaehlerPage() {
  const [l, setL] = useState<Stelle[] | null>(null), [fehler, setFehler] = useState(false), [m, setM] = useState<Rueckmeldung | null>(null), zu = useCallback(() => setM(null), []);
  const [wechsel, setWechsel] = useState<Stelle | null>(null), [form, setForm] = useState<{ s: Stelle; g: Geraet | null } | null>(null), [neu, setNeu] = useState(false);
  const lade = useCallback(() => fetch("api/zaehler").then((r) => { if (!r.ok) throw 0; return r.json(); }).then((j) => { setL(j.stellen); setFehler(false); }).catch(() => setFehler(true)), []);
  useEffect(() => { void lade(); }, [lade]);
  const schicke = async (pfad: string, body: object, ok: string): Promise<string | null> => { const r = await sende(pfad, body); if (!r.ok) return r.error ?? "Das hat nicht geklappt."; setM({ ok: true, text: ok }); await lade(); return null; };
  const loesche = async (pfad: string, id: string, frage: string, ok: string) => { if (!window.confirm(frage)) return; const e = await schicke(pfad, { id }, ok); if (e) setM({ ok: false, text: e }); };
  const ziel = document.querySelector(".content") ?? document.body;
  return (
    <Seite titel="Zähler" info={<><p>Hier verwaltest du deine Strom-, Gas- und Wasserzähler: Nummer, Messstellenbetreiber, Einbau und Ausbau. Zähler, die FLUX über eine Quelle liest, erscheinen von selbst.</p><p>Zähler werden alle paar Jahre getauscht, der neue beginnt meist bei 0. Trage den Wechsel mit dem Endstand des alten und dem Anfangsstand des neuen ein, beide stehen auf dem Wechselschein. FLUX zählt dann ohne Lücke weiter.</p><p>Am besten trägst du ihn am selben Tag ein. Liest FLUX den neuen Zähler schon länger, ändert der Eintrag an gespeicherten Werten nichts mehr. Bei Zählern, die du von Hand abliest, gilt er immer rückwirkend.</p></>}
      aktionen={<button type="button" className="ui-btn" onClick={() => setNeu(true)}>Weiteren Zähler anlegen</button>}>
      {fehler && <Hinweisbox art="fehler">Die Zähler konnten nicht geladen werden. <button type="button" className="ui-btn" onClick={() => void lade()}>Erneut versuchen</button></Hinweisbox>}
      {!l ? !fehler && <Karte><div className="ui-leer">Wird geladen …</div></Karte> : !l.length && <Karte><div className="ui-leer">Noch kein Zähler. Lege unter <a href="#/quellen">Quellen</a> einen Strom-, Gas- oder Wasserzähler an, oder trage hier einen ein, den FLUX nicht liest.</div></Karte>}
      {l?.map((s) => { const jetzt = s.zaehler.find((g) => !g.ausbau), alte = s.zaehler.filter((g) => g.ausbau).reverse(); return (
        <Karte key={s.id} titel={s.name} zusatz={s.art === "sonstiges" || s.name.toLowerCase().includes("zähler") ? undefined : artName(s.art)}>
          <Werteliste zeilen={[
            ...s.werke.map((w): [string, string] | false => { const x = s.stand[w]; return !!x && [werkName(s, w), `${nf(x.stand, stellen(s))} ${s.einheit}`]; }),
            jetzt ? ["Zählernummer", jetzt.nummer || "nicht eingetragen"] : ["Zähler", "noch nicht eingetragen"], !!jetzt?.betreiber && [betreiberName(s), jetzt.betreiber], !!jetzt?.einbau && ["Eingebaut am", datum(jetzt.einbau)], !!jetzt?.notiz && ["Notiz", jetzt.notiz]]} />
          <div className="ui-reihe ui-abstand"><button type="button" className="ui-btn haupt" onClick={() => setWechsel(s)}>Zähler gewechselt</button><button type="button" className="ui-btn" onClick={() => setForm({ s, g: jetzt ?? null })}>{jetzt ? "Angaben ändern" : "Zähler eintragen"}</button>{!s.quelle && !s.zaehler.length && <button type="button" className="ui-btn gefahr" onClick={() => void loesche("api/zaehler/stelle/loeschen", s.id, `„${s.name}“ löschen?`, "Gelöscht.")}>Löschen</button>}</div>
          {alte.length > 0 && <><h4 className="ui-zwischentitel">Frühere Zähler</h4><div className="ui-tabrahmen"><table className="ui-tab ui-tab-umbruch"><thead><tr><th scope="col">Zählernummer</th><th scope="col">Eingebaut</th><th scope="col">Ausgebaut</th>{s.werke.map((w) => <th key={w} scope="col">{s.werke.length > 1 ? `Endstand ${werkName(s, w)}` : "Endstand"}</th>)}</tr></thead>
            <tbody>{alte.map((g) => <tr key={g.id}><th scope="row"><button type="button" className="ui-link" aria-label={`Zähler ${g.nummer || "ohne Nummer"} bearbeiten`} onClick={() => setForm({ s, g })}>{g.nummer || "ohne Nummer"}</button>{g.betreiber && <div className="ui-neben">{g.betreiber}</div>}</th><td>{g.einbau ? datum(g.einbau) : "–"}</td><td>{datum(g.ausbau!)}</td>{s.werke.map((w) => <td key={w}>{g.ende[w] != null ? `${nf(g.ende[w]!, stellen(s))} ${s.einheit}` : "–"}</td>)}</tr>)}</tbody></table></div></>}
        </Karte>); })}
      {wechsel && createPortal(<WechselDialog s={wechsel} zu={() => setWechsel(null)} speichern={(b) => schicke("api/zaehler/wechsel", b, "Der Wechsel ist eingetragen.")} />, ziel)}
      {form && createPortal(<GeraetDialog s={form.s} g={form.g} zu={() => setForm(null)} speichern={(b) => schicke("api/zaehler", b, "Gespeichert.")} loeschen={form.g ? () => { const g = form.g!; setForm(null); void loesche("api/zaehler/loeschen", g.id, `Zähler ${g.nummer || "ohne Nummer"} aus der Liste löschen? Messwerte bleiben erhalten.`, "Gelöscht."); } : undefined} />, ziel)}
      {neu && createPortal(<StelleDialog zu={() => setNeu(false)} speichern={(b) => schicke("api/zaehler/stelle", b, "Angelegt. Trage jetzt den Zähler ein.")} />, ziel)}
      <Meldung m={m} onZu={zu} />
    </Seite>
  );
}

type Speichern = (b: object) => Promise<string | null>;
// Rahmen der Dialoge: speichern, Fehler im Dialog zeigen, bei Erfolg schließen.
function Rahmen({ titel, zu, b, speichern, bereit = true, loeschen, children }: { titel: string; zu: () => void; b: object; speichern: Speichern; bereit?: boolean; loeschen?: () => void; children: React.ReactNode }) {
  const [busy, setBusy] = useState(false), [fehler, setFehler] = useState("");
  return <Dialog titel={titel} onZu={zu} fuss={<>{loeschen && <button type="button" className="ui-btn gefahr" disabled={busy} onClick={loeschen}>Löschen</button>}<button type="button" className="ui-btn" onClick={zu}>Abbrechen</button><button type="button" className="ui-btn haupt" disabled={busy || !bereit} onClick={async () => { setBusy(true); const e = await speichern(b); setBusy(false); if (e) setFehler(e); else zu(); }}>Speichern</button></>}>{fehler && <Hinweisbox art="fehler">{fehler}</Hinweisbox>}{children}</Dialog>;
}
const StaendeFelder = ({ s, titel, w, onChange, hinweis }: { s: Stelle; titel: string; w: Eingabe; onChange: (x: Eingabe) => void; hinweis?: string }) => <>{s.werke.map((k) => <ZahlFeld key={k} label={s.werke.length > 1 ? `${titel} ${werkName(s, k)}` : titel} einheit={s.einheit || undefined} min={0} wert={w[k] ?? ""} hinweis={hinweis} onChange={(v) => onChange({ ...w, [k]: v })} />)}</>;

function WechselDialog({ s, zu, speichern }: { s: Stelle; zu: () => void; speichern: Speichern }) {
  const alt = s.zaehler.find((g) => !g.ausbau), [tag, setTag] = useState(isoLokal()), [ende, setEnde] = useState<Eingabe>({}), [anfang, setAnfang] = useState<Eingabe>(() => Object.fromEntries(s.werke.map((w) => [w, 0]))), [nummer, setNummer] = useState(""), [betreiber, setBetreiber] = useState(alt?.betreiber ?? "");
  const gelesen = s.werke.flatMap((w) => (s.stand[w] ? [`${s.werke.length > 1 ? `${werkName(s, w)} ` : ""}${nf(s.stand[w]!.stand, stellen(s))} ${s.einheit}`] : []));
  return <Rahmen titel={`${s.name}: Zähler gewechselt`} zu={zu} speichern={speichern} bereit={!!tag && s.werke.some((w) => ende[w] != null && ende[w] !== "" && anfang[w] !== "")} b={{ stelle: s.id, tag, ende, anfang, nummer, betreiber }}>
    <h4 className="ui-zwischentitel">Alter Zähler{alt?.nummer ? ` ${alt.nummer}` : ""}</h4>
    <Formular><DatumFeld label="Gewechselt am" wert={tag} onChange={setTag} /><StaendeFelder s={s} titel="Endstand" w={ende} onChange={setEnde} /></Formular>
    {gelesen.length > 0 && <p className="ui-neben">Zuletzt gelesen: {gelesen.join(", ")}. Maßgeblich ist der Stand auf dem Wechselschein.</p>}
    <h4 className="ui-zwischentitel">Neuer Zähler</h4>
    <Formular><StaendeFelder s={s} titel="Anfangsstand" w={anfang} onChange={setAnfang} /><TextFeld label="Zählernummer" wert={nummer} onChange={setNummer} /><TextFeld label={betreiberName(s)} wert={betreiber} onChange={setBetreiber} /></Formular>
  </Rahmen>;
}
function GeraetDialog({ s, g, zu, speichern, loeschen }: { s: Stelle; g: Geraet | null; zu: () => void; speichern: Speichern; loeschen?: () => void }) {
  const [x, setX] = useState<Omit<Geraet, "id" | "anfang" | "ende"> & { id?: string; anfang: Eingabe; ende: Eingabe }>(() => g ?? { stelle: s.id, nummer: "", betreiber: "", einbau: null, ausbau: null, anfang: {}, ende: {}, notiz: "" }), set = (p: Partial<typeof x>) => setX({ ...x, ...p });
  return <Rahmen titel={g ? `${s.name}: Zähler ändern` : `${s.name}: Zähler eintragen`} zu={zu} speichern={speichern} loeschen={loeschen} b={{ zaehler: x }}>
    <Formular><TextFeld label="Zählernummer" wert={x.nummer} onChange={(nummer) => set({ nummer })} /><TextFeld label={betreiberName(s)} wert={x.betreiber} onChange={(betreiber) => set({ betreiber })} />
      <DatumFeld label="Eingebaut am" wert={x.einbau ?? ""} onChange={(v) => set({ einbau: v || null })} /><StaendeFelder s={s} titel="Anfangsstand" w={x.anfang} hinweis="beim Einbau, falls bekannt" onChange={(anfang) => set({ anfang })} />
      {g?.ausbau && <><DatumFeld label="Ausgebaut am" wert={x.ausbau ?? ""} onChange={(v) => set({ ausbau: v || null })} /><StaendeFelder s={s} titel="Endstand" w={x.ende} onChange={(ende) => set({ ende })} /></>}
      <TextFeld label="Notiz" wert={x.notiz} onChange={(notiz) => set({ notiz })} /></Formular>
  </Rahmen>;
}
function StelleDialog({ zu, speichern }: { zu: () => void; speichern: Speichern }) {
  const [name, setName] = useState(""), [art, setArt] = useState("strom");
  return <Rahmen titel="Weiteren Zähler anlegen" zu={zu} speichern={speichern} bereit={!!name.trim()} b={{ name, art }}><p className="ui-neben">Für Zähler, die FLUX nicht liest, zum Beispiel einen Gartenwasserzähler. So behältst du auch hier Nummer und Einbau im Blick.</p><Formular><TextFeld label="Name" wert={name} platzhalter="Gartenwasser" onChange={setName} /><WahlFeld label="Art" wert={art} optionen={ARTEN} onChange={setArt} /></Formular></Rahmen>;
}
