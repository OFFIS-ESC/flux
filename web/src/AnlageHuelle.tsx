// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Gebäudehülle erfassen: Aufbauten für das ganze Haus und Außenflächen je Raum. Gerechnet wird damit auf der Seite „Heizlast“.

import { nf } from "./chartUtils";
import type { Setze } from "./AnlageTeile";
import type { AnlageStand } from "./anlageStand";
import { aendere, neueId, type Anlage, type Teil } from "./anlage/modell";
import { AUFBAUTEN, FLAECHEN, GRENZEN, HOEHE, RICHTUNGEN, bruttoM2, nettoM2, oeffnungM2, vorlage, type Aufbau, type AufbauArt, type Flaeche, type FlaechenArt, type Grenze, type Oeffnung, type Richtung } from "./anlage/huelle";
import { Hinweisbox, Karte, Klappzeile } from "./ui/Bausteine";
import { Formular, TextFeld, WahlFeld, ZahlFeld } from "./ui/Formular";

const zahl = (v: number | ""): number | undefined => (v === "" ? undefined : v), qm = (x: number | null) => (x == null ? "Größe fehlt" : `${nf(x, 1)} m²`);
const richtung = (r?: Richtung) => RICHTUNGEN.find(([k]) => k === r)?.[1];
const raumhoehe = (t: Teil) => (typeof t.werte.hoehe === "number" ? t.werte.hoehe : HOEHE), raumflaeche = (t: Teil) => (typeof t.werte.flaeche === "number" ? t.werte.flaeche : undefined);
// Gibt es für diese Art genau einen Aufbau, ist er vorausgewählt. Sonst entscheidet der Nutzer.
const einziger = (a: Anlage, art: AufbauArt): { aufbau?: string } => { const l = (a.aufbauten ?? []).filter((x) => x.art === art); return l.length === 1 ? { aufbau: l[0].id } : {}; };

export function AufbautenKarte({ s, a }: { s: AnlageStand; a: Anlage }) {
  const l = a.aufbauten ?? [], v = vorlage(a.gebaeude), fehlt = v ? (Object.keys(AUFBAUTEN) as AufbauArt[]).filter((k) => !l.some((x) => x.art === k)) : [], neu = (f: (l: Aufbau[]) => Aufbau[]) => s.setze((x) => ({ ...x, aufbauten: f(x.aufbauten ?? []) }));
  const nutzt = (id: string) => a.teile.reduce((n, t) => n + (t.flaechen ?? []).filter((f) => f.aufbau === id || f.oeffnungen?.some((o) => o.aufbau === id)).length, 0);
  return <Karte titel="Aufbauten" zusatz={l.length ? String(l.length) : undefined} info={<><p>Ein Aufbau beschreibt, wie gut ein Bauteil dämmt. Du legst ihn einmal an und wählst ihn dann bei den Außenflächen der Räume aus.</p><p>Der U-Wert steht im Energieausweis, im Wärmeschutznachweis oder im Datenblatt der Fenster. Je kleiner er ist, desto besser dämmt das Bauteil.</p><p>Die Vorlagen sind amtliche Pauschalwerte für das Baualter, ab 2009 die Werte des Referenzgebäudes. Für Fenster meinen sie das ganze Fenster mit Rahmen.</p></>}>
    {l.map((x) => <Klappzeile key={x.id} name={x.name || AUFBAUTEN[x.art]} neben={[x.name !== AUFBAUTEN[x.art] && AUFBAUTEN[x.art], x.vorlage && "Wert aus der Vorlage", nutzt(x.id) ? `an ${nutzt(x.id)} ${nutzt(x.id) === 1 ? "Fläche" : "Flächen"}` : "noch nicht verwendet"].filter(Boolean).join(", ")} wert={x.u != null ? `${nf(x.u, 2)} W/(m²K)` : "U-Wert fehlt"}>
      <div className="ui-wahlzeile"><div className="ui-neben">{AUFBAUTEN[x.art]}</div><button type="button" className="ui-btn" aria-label={`${x.name} entfernen`} onClick={() => { if (!nutzt(x.id) || window.confirm(`„${x.name}“ wird noch verwendet. Trotzdem entfernen?`)) neu((y) => y.filter((z) => z.id !== x.id)); }}>Entfernen</button></div>
      <Formular><TextFeld label="Name" wert={x.name} onChange={(name) => neu((y) => y.map((z) => (z.id === x.id ? { ...z, name } : z)))} /><ZahlFeld label="U-Wert" einheit="W/(m²K)" min={0} max={10} wert={x.u ?? ""} onChange={(u) => neu((y) => y.map((z) => { if (z.id !== x.id) return z; const { vorlage: _v, ...r } = z; return { ...r, u: zahl(u) }; }))} /></Formular></Klappzeile>)}
    {!l.length && <p className="ui-neben">Noch kein Aufbau angelegt.</p>}
    {!v && <p className="ui-neben">Mit Baujahr oder energetischem Standard schlägt FLUX übliche U-Werte vor.</p>}
    <div className="ui-reihe ui-abstand">{v && fehlt.length > 0 && <button type="button" className="ui-btn haupt" onClick={() => neu((y) => [...y, ...fehlt.map((art): Aufbau => ({ id: neueId("bau"), art, name: AUFBAUTEN[art], u: v.werte[art], vorlage: true }))])}>Vorlagen „{v.l}“ übernehmen</button>}
      <select className="ui-auswahl" aria-label="Aufbau hinzufügen" value="" onChange={(e) => { const art = e.target.value as AufbauArt; if (art) neu((y) => [...y, { id: neueId("bau"), art, name: AUFBAUTEN[art] + (y.some((z) => z.art === art) ? ` ${y.filter((z) => z.art === art).length + 1}` : "") }]); }}><option value="">Hinzufügen …</option>{Object.entries(AUFBAUTEN).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div></Karte>;
}

function AufbauWahl({ a, art, wert, onChange }: { a: Anlage; art: AufbauArt; wert?: string; onChange: (v?: string) => void }) {
  const l = (a.aufbauten ?? []).filter((x) => x.art === art);
  return <WahlFeld label="Aufbau" wert={wert ?? ""} hinweis={l.length ? undefined : "lege ihn zuerst unter Haus, Aufbauten an"} optionen={[["", "bitte wählen"], ...l.map((x) => [x.id, `${x.name}${x.u != null ? ` (${nf(x.u, 2)})` : ""}`] as [string, string])]} onChange={(v) => onChange(v || undefined)} />;
}
export function Aussenflaechen({ a, t, setze }: { a: Anlage; t: Teil; setze: Setze }) {
  const l = t.flaechen, h = raumhoehe(t), m2 = raumflaeche(t), neu = (f: (l: Flaeche[]) => Flaeche[] | undefined) => setze((x) => { const r = x.teile.find((y) => y.id === t.id); return r ? aendere(x, t.id, { flaechen: f(r.flaechen ?? []) }) : x; });
  const um = (id: string, p: Partial<Flaeche>) => neu((x) => x.map((f) => (f.id === id ? { ...f, ...p } : f)));
  const wand = (r?: Richtung): Flaeche => ({ id: neueId("fl"), art: "wand", grenzt: "aussen", ...(r ? { richtung: r } : {}), ...(m2 ? { laenge: Math.round(Math.sqrt(m2) * 10) / 10, geschaetzt: true } : {}), ...einziger(a, "wand") });
  const andere = (art: FlaechenArt): Flaeche => (art === "wand" ? wand() : { id: neueId("fl"), art, grenzt: FLAECHEN[art].grenzt[0], ...(FLAECHEN[art].aufRaum && m2 ? { m2, ...(art === "dach" ? { geschaetzt: true } : {}) } : {}), ...einziger(a, art) });
  const da = new Set((l ?? []).filter((f) => f.art === "wand" && f.richtung).map((f) => f.richtung));
  return (<><h4 className="ui-zwischentitel">Außenflächen</h4>
    <p className="ui-neben">Tippe an, auf welchen Seiten der Raum eine Außenwand hat.{m2 ? " Die Länge schätzt FLUX zuerst aus der Raumfläche." : " Mit der Raumfläche schätzt FLUX auch die Länge."}</p>
    <div className="ui-reihe" role="group" aria-label={`Außenwände von ${t.name}`}>{RICHTUNGEN.map(([k, n]) => <button key={k} type="button" className="ui-btn" aria-pressed={da.has(k)} aria-label={`Außenwand nach ${n}`} style={da.has(k) ? { background: "var(--c-aktiv)", color: "#fff" } : undefined} onClick={() => { if (!da.has(k)) return neu((x) => [...x, wand(k)]); const f = l!.find((x) => x.art === "wand" && x.richtung === k)!; if ((f.geschaetzt && !f.oeffnungen?.length) || window.confirm(`Außenwand nach ${n} mit allen Angaben entfernen?`)) neu((x) => x.filter((y) => y.id !== f.id)); }}>{k.toUpperCase()}</button>)}</div>
    {l?.map((f) => { const i = FLAECHEN[f.art], brutto = bruttoM2(f, h), netto = nettoM2(f, h), oe = f.oeffnungen ?? [], mitOe = f.art === "wand" || f.art === "dach", setzeOe = (g: (o: Oeffnung[]) => Oeffnung[]) => neu((x) => x.map((y) => (y.id === f.id ? { ...y, oeffnungen: g(y.oeffnungen ?? []) } : y))); return (
      <div key={f.id} className="an-heizflaeche"><div className="ui-wahlzeile"><div><b>{i.l}{f.richtung ? ` nach ${richtung(f.richtung)}` : ""}</b><div className="ui-neben">{qm(brutto)}{oe.length > 0 && brutto != null && `, ohne Öffnungen ${qm(netto)}`}{f.geschaetzt && ", geschätzt"}</div></div><button type="button" className="ui-btn" aria-label={`${i.l} entfernen`} onClick={() => { if (window.confirm(`${i.l} mit allen Angaben entfernen?`)) neu((x) => x.filter((y) => y.id !== f.id)); }}>Entfernen</button></div>
        <Formular>
          {i.mitRichtung && <WahlFeld label="Richtung" wert={f.richtung ?? ""} optionen={[["", "bitte wählen"], ...RICHTUNGEN]} onChange={(v) => um(f.id, { richtung: (v || undefined) as Richtung | undefined })} />}
          {f.art === "wand" ? <><ZahlFeld label="Länge" einheit="m" min={0} max={200} wert={f.laenge ?? ""} onChange={(v) => um(f.id, { laenge: zahl(v), geschaetzt: undefined })} /><ZahlFeld label="Höhe" einheit="m" min={0} max={30} platzhalter={nf(h, 2)} wert={f.hoehe ?? ""} onChange={(v) => um(f.id, { hoehe: zahl(v) })} /></> : <ZahlFeld label="Fläche" einheit="m²" min={0} max={10000} wert={f.m2 ?? ""} onChange={(v) => um(f.id, { m2: zahl(v), geschaetzt: undefined })} />}
          {f.art === "dach" && <ZahlFeld label="Neigung" einheit="°" min={0} max={90} wert={f.neigung ?? ""} onChange={(v) => um(f.id, { neigung: zahl(v) })} />}
          {i.grenzt.length > 1 && <WahlFeld label="Grenzt an" wert={f.grenzt} optionen={i.grenzt.map((g) => [g, GRENZEN[g]] as [Grenze, string])} onChange={(grenzt) => um(f.id, { grenzt })} />}
          <AufbauWahl a={a} art={f.art} wert={f.aufbau} onChange={(aufbau) => um(f.id, { aufbau })} /></Formular>
        {oe.map((o) => { const uo = (p: Partial<Oeffnung>) => setzeOe((x) => x.map((y) => (y.id === o.id ? { ...y, ...p } : y))); return <div key={o.id} className="an-oeffnung"><div className="ui-wahlzeile"><div>{o.art === "tuer" ? "Außentür" : f.art === "dach" ? "Dachfenster" : "Fenster oder Glastür"} <span className="ui-neben">{qm(oeffnungM2(o) || null)}</span></div><button type="button" className="ui-btn" onClick={() => setzeOe((x) => x.filter((y) => y.id !== o.id))}>Entfernen</button></div>
          <Formular><ZahlFeld label="Breite" einheit="m" min={0} max={50} wert={o.breite ?? ""} onChange={(v) => uo({ breite: zahl(v) })} /><ZahlFeld label="Höhe" einheit="m" min={0} max={20} wert={o.hoehe ?? ""} onChange={(v) => uo({ hoehe: zahl(v) })} /><ZahlFeld label="Anzahl" min={1} max={50} wert={o.anzahl ?? 1} onChange={(v) => uo({ anzahl: zahl(v) })} /><AufbauWahl a={a} art={o.art} wert={o.aufbau} onChange={(aufbau) => uo({ aufbau })} /></Formular></div>; })}
        {brutto != null && oe.reduce((n, o) => n + oeffnungM2(o), 0) > brutto && <Hinweisbox art="fehler">Die Öffnungen sind größer als die Fläche selbst.</Hinweisbox>}
        {mitOe && f.grenzt === "aussen" && <div className="ui-reihe ui-abstand"><button type="button" className="ui-btn" onClick={() => setzeOe((x) => [...x, { id: neueId("oe"), art: "fenster", ...einziger(a, "fenster") }])}>Fenster hinzufügen</button>{f.art === "wand" && <button type="button" className="ui-btn" onClick={() => setzeOe((x) => [...x, { id: neueId("oe"), art: "tuer", ...einziger(a, "tuer") }])}>Außentür hinzufügen</button>}</div>}
      </div>); })}
    {l && !l.length && <p className="ui-neben ui-abstand">Dieser Raum hat keine Außenflächen. <button type="button" className="ui-btn" onClick={() => neu(() => undefined)}>Doch, erfassen</button></p>}
    <div className="ui-reihe ui-abstand"><select className="ui-auswahl" aria-label={`Fläche in ${t.name} hinzufügen`} value="" onChange={(e) => { const art = e.target.value as FlaechenArt; if (art) neu((x) => [...x, andere(art)]); }}><option value="">Boden, Dach oder andere Fläche …</option>{(Object.keys(FLAECHEN) as FlaechenArt[]).map((k) => <option key={k} value={k}>{k === "decke" ? "Decke zu Dachraum oder Außenluft" : k === "boden" ? "Boden zu Erdreich, Keller oder Außenluft" : FLAECHEN[k].l}</option>)}</select>{!l && <button type="button" className="ui-btn" onClick={() => neu(() => [])}>Hat keine Außenflächen</button>}</div></>);
}

// Alle Außenwände und Fenster nach Himmelsrichtung. Fehlt eine Seite des Hauses, fällt es hier auf.
export function HuelleUebersicht({ a }: { a: Anlage }) {
  const raeume = a.teile.filter((t) => t.art === "raum" && t.status === "betrieb" && t.werte.unbeheizt !== true), erfasst = raeume.filter((t) => t.flaechen); if (!erfasst.some((t) => t.flaechen!.length)) return null;
  const m = new Map<string, { brutto: number; fenster: number }>(), plus = (k: string, b: number, f: number) => { const x = m.get(k) ?? { brutto: 0, fenster: 0 }; m.set(k, { brutto: x.brutto + b, fenster: x.fenster + f }); };
  for (const t of erfasst) for (const f of t.flaechen!) { if (f.grenzt !== "aussen" && f.art === "wand") { plus("Wand am Erdreich", bruttoM2(f, raumhoehe(t)) ?? 0, 0); continue; } plus(f.art === "wand" ? `Wand nach ${richtung(f.richtung) ?? "unbekannt"}` : f.art === "dach" ? "Dach" : FLAECHEN[f.art].l, bruttoM2(f, raumhoehe(t)) ?? 0, (f.oeffnungen ?? []).reduce((n, o) => n + oeffnungM2(o), 0)); }
  const folge = [...RICHTUNGEN.map(([, n]) => `Wand nach ${n}`), "Wand nach unbekannt", "Wand am Erdreich", "Dach", "Decke", "Boden", FLAECHEN.innenwand.l], z = [...m].sort((x, y) => folge.indexOf(x[0]) - folge.indexOf(y[0]));
  return <Karte titel="Gebäudehülle" zusatz={`${erfasst.length} von ${raeume.length} Räumen erfasst`} info={<p>Summe über alle Räume. Vergleiche sie mit deinem Haus: Fehlt eine Seite oder ist sie viel zu klein, ist bei einem Raum noch eine Wand offen.</p>}><div className="ui-tabrahmen"><table className="ui-tab"><thead><tr><th scope="col">in m²</th><th scope="col">gesamt</th><th scope="col">Fenster, Türen</th></tr></thead><tbody>{z.map(([k, x]) => <tr key={k}><th scope="row">{k}</th><td>{nf(x.brutto, 1)}</td><td>{x.fenster ? nf(x.fenster, 1) : "–"}</td></tr>)}</tbody></table></div><p className="ui-neben ui-abstand">Was das für jeden Raum bedeutet, zeigt die Seite <a href="#/heizlast">Heizlast</a>.</p></Karte>;
}
