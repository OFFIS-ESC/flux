// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import { useCallback, useEffect, useState } from "react";
import { Dialog } from "./KachelTeile";
import { MesswertAuswahl, type Punktwahl } from "./QuellenTeile";
import { darf, Nur } from "./rechte";
import { Hinweisbox, Karte, Klappzeile, Meldung, Schalter, Seite, type Rueckmeldung } from "./ui/Bausteine";
import { SpeicherLeiste } from "./ui/entwurf";
import { DatumFeld, Formular, Haken, WahlFeld, ZahlFeld } from "./ui/Formular";
import { isoLokal } from "./ui/zeitraum";
import { sende } from "./wpSteuerung";

interface Einstellungen { schwelleWatt: number; bestaetigungMin: number; verbraucher: string[]; hue: string[]; wasser: boolean; regel: string | null }
export interface Urlaub extends Einstellungen {
  zustand: "aus" | "geplant" | "laeuft"; start: string | null; ende: string | null; merker: { id: string; name: string; nutzer: string[] } | null; meldungen: Array<{ id: string; name: string; detail: string; seit: string }>;
  auswahl: { verbraucher: Array<{ id: string; label: string }>; wasserzaehler: boolean };
}
const tag = (s: string) => new Date(`${s}T12:00:00`).toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "numeric" });
export const urlaubText = (u: Urlaub): string => (u.zustand === "aus" ? "Aus" : u.zustand === "geplant" ? `ab ${tag(u.start!)}${u.ende ? ` bis ${tag(u.ende)}` : ""}` : u.ende ? `bis ${tag(u.ende)}` : "läuft, ohne Enddatum");
export const darfUrlaub = () => darf("bedienen", "zugang");

// Zeitraum festlegen und einschalten, von der Kachel und der Seite aus.
export function UrlaubDialog({ u, onZu, onFertig }: { u: Urlaub; onZu: () => void; onFertig: (u: Urlaub) => void }) {
  const heute = isoLokal(), [start, setStart] = useState(u.start ?? heute), [ende, setEnde] = useState(u.ende ?? ""), [fehler, setFehler] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const falsch = ende && ende < heute ? "Der letzte Tag liegt in der Vergangenheit." : ende && start && ende < start ? "Der letzte Tag liegt vor dem ersten." : null;
  const los = async () => { setBusy(true); const r: any = await sende("api/urlaub/schalten", { an: true, start: start > heute ? start : null, ende: ende || null }); setBusy(false); if (r.ok) { onFertig(r); onZu(); } else setFehler(r.error ?? "Das hat nicht geklappt."); };
  return (
    <Dialog titel="Urlaubsmodus" onZu={onZu} fuss={<><button type="button" className="ui-btn" onClick={onZu}>Abbrechen</button><button type="button" className="ui-btn haupt" disabled={busy || !!falsch} onClick={los}>{u.zustand === "aus" ? "Einschalten" : "Übernehmen"}</button></>}>
      <Formular eng><DatumFeld label="erster Tag" wert={start} onChange={setStart} /><DatumFeld label="letzter Tag" wert={ende} onChange={setEnde} /></Formular>
      <p className="ui-neben">{ende ? "Danach schaltet er sich um Mitternacht selbst aus." : "Ohne letzten Tag läuft er, bis du ihn ausschaltest."}</p>
      {(falsch ?? fehler) && <p role="alert" className="ui-schlecht">{falsch ?? fehler}</p>}
    </Dialog>
  );
}

export function UrlaubPage() {
  const [u, setU] = useState<Urlaub | null>(null), [ladefehler, setLadefehler] = useState(false), [entwurf, setEntwurf] = useState<Einstellungen | null>(null);
  const [hue, setHue] = useState<Punktwahl[]>([]), [regeln, setRegeln] = useState<Array<[string, string]>>([]), [dialog, setDialog] = useState(false), [busy, setBusy] = useState(false), [m, setM] = useState<Rueckmeldung | null>(null);
  const zu = useCallback(() => setM(null), []), dialogZu = useCallback(() => setDialog(false), []);
  const lade = useCallback(async () => { try { const r = await fetch("api/urlaub"), j = await r.json(); if (!r.ok) throw 0; setU(j); setLadefehler(false); } catch { setLadefehler(true); } }, []);
  useEffect(() => { void lade(); const t = setInterval(lade, 15000); return () => clearInterval(t); }, [lade]);
  useEffect(() => {
    // Bewegung melden auch die Sensoren einer Zentrale oder aus Home Assistant.
    const hole = (u: string) => fetch(u).then((r) => r.json()).then((j) => j.devices ?? []).catch(() => []);
    void Promise.all([hole("api/hue/devices"), hole("api/ccu/devices")]).then(([h, c]) => setHue([...h, ...c.filter((x: any) => x.kind === "motion").map((x: any) => ({ ...x, serviceId: x.id }))].filter((x: any) => x.kind === "light" || x.kind === "motion").map((x: any) => ({ id: x.serviceId, l: x.name, h: x.room, gruppe: x.kind === "motion" ? "Bewegungsmelder, melden bei Bewegung" : "Leuchten, melden beim Einschalten" }))));
    fetch("api/rules").then((r) => r.json()).then((j) => setRegeln((Array.isArray(j) ? j : []).map((r: any): [string, string] => [r.id, r.name]))).catch(() => {});
  }, []);
  if (!u) return <Seite titel="Urlaubsmodus">{ladefehler ? <Hinweisbox art="fehler">Der Urlaubsmodus konnte nicht geladen werden. <button type="button" className="ui-btn" onClick={lade}>Erneut versuchen</button></Hinweisbox> : <Karte><div className="ui-leer">Wird geladen …</div></Karte>}</Seite>;

  const e: Einstellungen = entwurf ?? { schwelleWatt: u.schwelleWatt, bestaetigungMin: u.bestaetigungMin, verbraucher: u.verbraucher, hue: u.hue, wasser: u.wasser, regel: u.regel }, setze = (p: Partial<Einstellungen>) => setEntwurf({ ...e, ...p });
  const an = u.zustand !== "aus", gewaehlt = [...e.verbraucher, ...e.hue], hueIds = new Set([...hue.map((h) => h.id), ...e.hue]);
  const aus = async () => { setBusy(true); const r: any = await sende("api/urlaub/schalten", { an: false }); setBusy(false); if (r.ok) setU(r); setM(r.ok ? { ok: true, text: "Urlaubsmodus ausgeschaltet." } : { ok: false, text: r.error ?? "Das hat nicht geklappt." }); };
  const loeseAb = async () => { setBusy(true); const r: any = await sende("api/urlaub/regel-abloesen", {}); setBusy(false); if (r.ok) { setU(r); setEntwurf(null); setRegeln((l) => l.filter(([id]) => id !== u.merker?.id)); } setM(r.ok ? { ok: true, text: "Die Regel ist gelöscht, der Schalter übernimmt." } : { ok: false, text: r.error ?? "Das hat nicht geklappt." }); };
  const speichern = async () => { setBusy(true); const r: any = await sende("api/urlaub", entwurf); setBusy(false); if (r.ok) { setU(r); setEntwurf(null); } setM(r.ok ? { ok: true, text: "Einstellungen gespeichert." } : { ok: false, text: `Nicht gespeichert: ${r.error}` }); };
  return (
    <Seite titel="Urlaubsmodus" info={<><p>Solange der Urlaubsmodus läuft, meldet FLUX, wenn ein ausgewähltes Gerät Strom zieht, Licht angeht, sich etwas bewegt oder Wasser fließt.</p><p>Schneller schaltest du ihn auf der Übersicht: „Anpassen“, „Kachel“, „Urlaubsmodus“.</p><p>Wohin die Meldungen gehen, legst du unter Benachrichtigungen fest.</p></>}>
      <Karte titel={u.zustand === "laeuft" ? "Läuft" : u.zustand === "geplant" ? "Geplant" : "Ausgeschaltet"} zusatz={an ? urlaubText(u) : undefined} rechts={<Schalter an={an} disabled={busy || !darfUrlaub()} label="Urlaubsmodus" onChange={(v) => (v ? setDialog(true) : void aus())} />}>
        {u.zustand === "laeuft" && !u.meldungen.length && <div className="ui-neben">Bisher ist nichts Auffälliges passiert.</div>}
        {u.zustand === "aus" && <div className="ui-neben">Beim Einschalten legst du fest, wie lange er läuft.</div>}
        {u.meldungen.map((x) => <Klappzeile key={x.id} punkt="#c62f26" name={x.name} neben={`seit ${new Date(x.seit).toLocaleString("de-DE", { weekday: "short", hour: "2-digit", minute: "2-digit" })} Uhr`}><p>{x.detail}</p><a href="#/anomalie">Bewerten oder ausblenden</a></Klappzeile>)}
        {an && darfUrlaub() && <button type="button" className="ui-btn ui-abstand" onClick={() => setDialog(true)}>Zeitraum ändern</button>}
        {!gewaehlt.length && !(e.wasser && u.auswahl.wasserzaehler) && <Hinweisbox>Es ist noch nichts ausgewählt, das FLUX überwachen soll.</Hinweisbox>}
      </Karte>
      <Nur ab="verwalten">
        <Karte titel="Was überwacht wird" info={<p>Geräte, die immer laufen, wie den Kühlschrank, wählst du nicht aus.</p>}>
          {u.auswahl.wasserzaehler && <Haken an={e.wasser} label="Melden, wenn Wasser fließt" onChange={(wasser) => setze({ wasser })} />}
          <details className="qu-mehr"><summary>Geräte ({gewaehlt.length} gewählt)</summary><MesswertAuswahl liste={[...u.auswahl.verbraucher.map((v) => ({ id: v.id, l: v.label, gruppe: "Verbraucher, melden bei Stromverbrauch" })), ...hue]} gewaehlt={gewaehlt} leer="Keine Geräte vorhanden." onChange={(l) => setze({ verbraucher: l.filter((x) => !hueIds.has(x)), hue: l.filter((x) => hueIds.has(x)) })} /></details>
          <Formular eng><ZahlFeld label="Gerät läuft ab" einheit="W" min={1} wert={e.schwelleWatt} onChange={(v) => { if (v !== "") setze({ schwelleWatt: v }); }} /><ZahlFeld label="Mindestens seit" einheit="min" min={0} wert={e.bestaetigungMin} onChange={(v) => { if (v !== "") setze({ bestaetigungMin: v }); }} /></Formular>
        </Karte>
        {u.merker ? <Karte titel={`Regel „${u.merker.name}“ ist doppelt`} info={<p>Startest du die Regel von außen, zum Beispiel über einen Taster oder einen Kurzbefehl, dann stelle das vorher um. Nach dem Löschen gibt es sie nicht mehr.</p>}>
          <p>Sie schaltet selbst nichts und merkt sich nur, dass Urlaub ist. Das übernimmt der Schalter oben. {u.merker.nutzer.length > 0 && <>{u.merker.nutzer.map((n) => `„${n}“`).join(", ")} {u.merker.nutzer.length === 1 ? "fragt" : "fragen"} sie noch ab und {u.merker.nutzer.length === 1 ? "richtet" : "richten"} sich danach nach dem Schalter.</>}</p>
          <button type="button" className="ui-btn haupt ui-abstand" disabled={busy || !!entwurf} onClick={() => { if (window.confirm(`Regel „${u.merker!.name}“ löschen${u.merker!.nutzer.length ? " und die anderen Regeln umstellen" : ""}?`)) void loeseAb(); }}>{u.merker.nutzer.length ? "Umstellen und Regel löschen" : "Regel löschen"}</button>
        </Karte> : e.regel ? <Karte titel="Regel, die mitläuft" info={<p>Sie startet mit dem Urlaub und endet mit ihm. Ihre eigenen Bedingungen gelten weiter. Einfacher geht es inzwischen mit der Bedingung „Urlaubsmodus“ in der Regel selbst.</p>}>
          <Formular><WahlFeld label="Regel" breit wert={e.regel} onChange={(v) => setze({ regel: v || null })} optionen={[["", "keine"], ...regeln, ...(regeln.length && !regeln.some(([id]) => id === e.regel) ? [[e.regel, "gelöschte Regel"] as [string, string]] : [])]} /></Formular>
        </Karte> : <Karte titel="Was zusätzlich passieren soll"><p>Lege dafür eine <a href="#/automatisierung">Regel</a> mit der Bedingung „Urlaubsmodus läuft“ an, zum Beispiel um die Heizung abzusenken oder abends das Licht zu schalten.</p></Karte>}
      </Nur>
      {dialog && <UrlaubDialog u={u} onZu={dialogZu} onFertig={(n) => { setU(n); setM({ ok: true, text: n.zustand === "geplant" ? "Urlaub ist geplant." : "Urlaubsmodus läuft." }); }} />}
      <SpeicherLeiste offen={!!entwurf} busy={busy} onSpeichern={speichern} onVerwerfen={() => setEntwurf(null)} />
      <Meldung m={m} onZu={zu} />
    </Seite>
  );
}
