// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Einstellungen, Home Assistant: Verbindung zum MQTT-Broker und Auswahl der Geräte.

import { useCallback, useEffect, useState } from "react";
import { Hinweisbox, Karte, Kennzahl, Kennzahlen, Meldung, Schalter, Seite, type Rueckmeldung } from "./ui/Bausteine";
import { AnlageZuerst } from "./anlageStand";
import { HaHaus } from "./HaHaus";
import { EnergieDashboard } from "./HaUebernahme";
import { Formular, GeheimFeld, TextFeld } from "./ui/Formular";
import { sende } from "./wpSteuerung";

interface Geraet { id: string; name: string; art: string; raum: string | null; da: boolean; an: boolean; zaehler: string[]; werte: number }
interface Stand { konfig: { an: boolean; adresse: string; benutzer: string; praefix: string; ohne: string[]; bedienung: string[]; passwortGesetzt: boolean }; app: boolean; demo: boolean; verbunden: boolean; fehler: { text: string; tun?: string } | null; zuletzt: number | null; geraete: Geraet[]; bedienung: Funktion[]; letzter: { zeit: number; name: string; wert: string; ok: boolean; error?: string } | null }
interface Funktion { id: string; gruppe: string; name: string; hinweis: string | null; frei: boolean; gesendet: boolean }
type Entwurf = { adresse: string; benutzer: string; praefix: string; passwort: string };
const P = "api/homeassistant";

// Geräte aus Home Assistant in FLUX nutzen: Adresse und Zugriffstoken.
interface EinStand { an: boolean; app: boolean; adresse: string; tokenGesetzt: boolean; verbunden: boolean; version: string | null; entitaeten: number; fehler: { text: string; tun?: string } | null }
function Eingang({ melde }: { melde: (m: Rueckmeldung) => void }) {
  const [d, setD] = useState<EinStand | null>(null), [e, setE] = useState<{ adresse: string; token: string } | null>(null), [busy, setBusy] = useState(false);
  const E = `${P}/eingang`, nimm = (j: any, neu = false) => { if (typeof j?.tokenGesetzt !== "boolean") return; setD(j); setE((x) => (x && !neu ? x : { adresse: j.adresse, token: "" })); };
  useEffect(() => { const lade = () => fetch(E).then((r) => r.json()).then((j) => nimm(j)).catch(() => { /* die Seite zeigt den Ausfall schon an */ }); lade(); const t = setInterval(lade, 5000); return () => clearInterval(t); }, []);
  if (!d || !e) return null;
  const setze = async (body: object, gut: string) => { setBusy(true); const r = await sende(E, body); setBusy(false); if (r.ok) nimm(r, true); melde(r.ok ? { ok: true, text: gut } : { ok: false, text: r.error }); };
  const verbinde = async () => { setBusy(true); const r = await sende(`${E}/pruefen`, e); setBusy(false); if (!r.ok) return melde({ ok: false, text: `${r.error}. ${r.tun ?? ""}` }); await setze({ ...e, an: true }, "Verbunden. Jetzt kannst du Geräte aus Home Assistant als Quellen hinzufügen."); };
  const geaendert = e.adresse !== d.adresse || !!e.token;
  // Als App ist FLUX schon angemeldet, Adresse und Token braucht es dann nicht.
  const felder = <Formular><TextFeld label="Home Assistant" wert={e.adresse} platzhalter="192.168.1.5" hinweis="Adresse, ohne Angabe mit Port 8123" onChange={(adresse) => setE({ ...e, adresse })} /><GeheimFeld label="Zugriffstoken" breit wert={e.token} platzhalter={d.tokenGesetzt ? "gespeichert" : ""} onChange={(token) => setE({ ...e, token })} /></Formular>, selbst = d.app && !e.adresse.trim();
  return (<>
    <Karte titel="Geräte aus Home Assistant nutzen" rechts={<span className={`ui-marke${d.verbunden ? " an" : ""}`}>{d.verbunden ? "verbunden" : d.an ? "nicht verbunden" : "aus"}</span>}>
      {d.an && !d.verbunden && d.fehler && <Hinweisbox art="fehler">{d.fehler.text}. {d.fehler.tun} FLUX versucht es weiter.</Hinweisbox>}
      {!d.app && !d.tokenGesetzt && <ol className="ha-schritte"><li>Lege in Home Assistant am besten einen eigenen Benutzer für FLUX an und melde dich damit an.</li><li>Öffne unten links sein Profil, dort <i>Sicherheit, Langlebige Zugriffstoken</i>, und erzeuge ein Token.</li><li>Trage es hier zusammen mit der Adresse von Home Assistant ein.</li></ol>}
      {d.app ? <>{!d.verbunden && !d.an && <p>FLUX läuft als App in Home Assistant und meldet sich dort selbst an.</p>}<details className="qu-mehr"><summary>Anderes Home Assistant verwenden</summary>{felder}</details></> : felder}
      {d.verbunden && <p className="ui-neben">Home Assistant {d.version}, {d.entitaeten} Entitäten. Geschaltet wird nur, was du dafür auswählst. Schlösser, Alarmanlagen und Tore kann FLUX nicht schalten.</p>}
      <div className="ui-reihe ui-abstand">
        {(!d.an || geaendert) && <button type="button" className="ui-btn haupt" disabled={busy || !(selbst || (e.adresse.trim() && (e.token.trim() || d.tokenGesetzt)))} onClick={verbinde}>{busy ? "Einen Moment …" : d.an ? "Prüfen und übernehmen" : "Prüfen und verbinden"}</button>}
        {d.verbunden && !geaendert && <a className="ui-btn haupt" href="#/quellen" onClick={() => window.sessionStorage.setItem("fluxHaAuswahl", "1")}>Einzelne Geräte hinzufügen</a>}
        {d.an && <button type="button" className="ui-btn" disabled={busy} onClick={() => setze({ an: false }, "Verbindung beendet. Quellen aus Home Assistant liefern jetzt keine Werte.")}>Verbindung beenden</button>}
      </div>
    </Karte>
    {d.verbunden && <AnlageZuerst><EnergieDashboard melde={melde} /><HaHaus melde={melde} /></AnlageZuerst>}
  </>);
}

// Freigabe der einzelnen Funktionen, je Gerät ein aufklappbarer Block.
function Bedienung({ d, busy, onWahl }: { d: Stand; busy: boolean; onWahl: (f: Funktion, frei: boolean) => void }) {
  const gruppen = [...new Set(d.bedienung.map((f) => f.gruppe))], n = d.bedienung.filter((f) => f.frei).length;
  return (
    <Karte titel="FLUX aus Home Assistant bedienen" rechts={<span className={`ui-marke${n ? " an" : ""}`}>{n ? `${n} frei` : "gesperrt"}</span>} info={<><p>Freigegebene Funktionen erscheinen in Home Assistant als Schalter, Auswahl oder Regler am passenden Gerät. Es gelten dieselben Grenzen wie in FLUX.</p><p>Türschlösser und die Alarmanlage lassen sich nicht freigeben. Regeln, die sie schalten, fehlen deshalb in der Liste.</p></>}>
      <p className="ui-neben">Gib nur frei, was du brauchst. Wer in Home Assistant oder am MQTT-Broker angemeldet ist, kann diese Funktionen nutzen, auch ohne das Passwort von FLUX.</p>
      {d.letzter && <p className="ui-neben">Letzter Befehl {new Date(d.letzter.zeit).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })} Uhr: {d.letzter.name}, {d.letzter.wert}{d.letzter.ok ? "" : `. Nicht ausgeführt: ${d.letzter.error}`}</p>}
      {gruppen.map((g) => { const l = d.bedienung.filter((f) => f.gruppe === g), frei = l.filter((f) => f.frei).length; return (
        <details key={g} className="qu-mehr"><summary>{g}{frei > 0 && ` (${frei} frei)`}</summary>
          {!l[0].gesendet && <p className="ui-neben">Dieses Gerät wird nicht gesendet. Schalte es unter „Gesendete Geräte“ ein.</p>}
          {l.map((f) => <div key={f.id} className="ui-wahlzeile ha-zeile"><div><b>{f.name}</b>{f.hinweis && <div className="ui-neben">{f.hinweis}</div>}</div><Schalter an={f.frei} label={`${f.name} freigeben`} disabled={busy} onChange={(v) => onWahl(f, v)} /></div>)}
        </details>); })}
      {!d.bedienung.length && <div className="ui-leer">Es gibt noch nichts zu bedienen. Schaltbare Quellen und Regeln erscheinen hier.</div>}
    </Karte>
  );
}

export function HomeAssistantPage() {
  const [d, setD] = useState<Stand | null>(null), [e, setE] = useState<Entwurf | null>(null), [fehler, setFehler] = useState(false), [busy, setBusy] = useState(false), [m, setM] = useState<Rueckmeldung | null>(null);
  const zu = useCallback(() => setM(null), []);
  const nimm = useCallback((j: any, neu = false) => { if (!j?.konfig) return; setD(j); setFehler(false); setE((x) => (x && !neu ? x : { adresse: j.konfig.adresse, benutzer: j.konfig.benutzer, praefix: j.konfig.praefix, passwort: "" })); }, []);
  const lade = useCallback(() => { fetch(P).then((r) => { if (!r.ok) throw 0; return r.json(); }).then((j) => nimm(j)).catch(() => setFehler(true)); }, [nimm]);
  useEffect(() => { lade(); const t = setInterval(lade, 5000); return () => clearInterval(t); }, [lade]);

  const tue = async (body: object, gut: string) => { setBusy(true); const r = await sende(P, body); setBusy(false); if (r.ok) nimm(r, true); setM(r.ok ? { ok: true, text: gut } : { ok: false, text: r.error }); return r.ok; };
  const verbinde = async () => {
    setBusy(true); const r = await sende(`${P}/pruefen`, e); setBusy(false);
    if (!r.ok) return setM({ ok: false, text: `${r.error}. ${r.tun ?? ""}` });
    await tue({ ...e, an: true }, "Verbunden. In Home Assistant erscheint jetzt unter Einstellungen, Geräte das Gerät „FLUX“.");
  };
  const entfernen = async () => {
    if (!window.confirm("Alle Geräte von FLUX aus Home Assistant entfernen? Dashboards und Automatisierungen damit funktionieren dann nicht mehr. FLUX beendet die Verbindung.")) return;
    setBusy(true); const r = await sende(`${P}/entfernen`, {}); setBusy(false); if (r.ok) nimm(r, true); setM(r.ok ? { ok: true, text: "Aus Home Assistant entfernt." } : { ok: false, text: r.error });
  };
  const waehle = (g: Geraet, an: boolean) => { if (!d) return; const ohne = an ? d.konfig.ohne.filter((x) => x !== g.id) : [...d.konfig.ohne, g.id]; setD({ ...d, geraete: d.geraete.map((x) => (x.id === g.id ? { ...x, an } : x)) }); void tue({ ohne }, an ? `„${g.name}“ wird gesendet.` : `„${g.name}“ ist aus Home Assistant entfernt.`); };
  const gibFrei = (f: Funktion, frei: boolean) => { if (!d) return; const bedienung = frei ? [...d.konfig.bedienung, f.id] : d.konfig.bedienung.filter((x) => x !== f.id); setD({ ...d, bedienung: d.bedienung.map((x) => (x.id === f.id ? { ...x, frei } : x)) }); void tue({ bedienung }, frei ? `„${f.name}“ ist freigegeben.` : `„${f.name}“ ist gesperrt.`); };
  const k = d?.konfig, geaendert = !!k && !!e && (e.adresse !== k.adresse || e.benutzer !== k.benutzer || e.praefix !== k.praefix || !!e.passwort), an = d?.geraete.filter((g) => g.an) ?? [];
  const zugang = e && k && <Formular>
            <TextFeld label="MQTT-Broker" wert={e.adresse} platzhalter="192.168.1.5" hinweis="Adresse, meist die von Home Assistant" onChange={(adresse) => setE({ ...e, adresse })} />
            <TextFeld label="Benutzer" wert={e.benutzer} platzhalter="flux" onChange={(benutzer) => setE({ ...e, benutzer })} />
            <GeheimFeld label="Passwort" breit wert={e.passwort} platzhalter={k.passwortGesetzt ? "gespeichert" : ""} onChange={(passwort) => setE({ ...e, passwort })} />
          </Formular>;

  return (
    <Seite titel="Home Assistant" info={<>
      <p>Die Bereiche lassen sich unabhängig voneinander nutzen.</p>
      <p><b>Geräte aus Home Assistant nutzen:</b> Sensoren von dort werden Quellen in FLUX, Schalter werden Ziele für Regeln und Kacheln.</p>
      <p><b>Werte an Home Assistant senden:</b> FLUX meldet sich dort als Gerät an und sendet dorthin seine Werte: Netz, PV, Speicher, Verbraucher, Wärmepumpe, Preise, Prognose und Störungen. Die Zählerstände passen für das Energie-Dashboard.</p>
      <p><b>FLUX aus Home Assistant bedienen:</b> geht nur mit Funktionen, die du einzeln freigibst. Daten von Nachbarn, Kameras, Zugang und Alarmanlage sendet FLUX nie.</p></>}>
      {fehler && <Hinweisbox art="fehler">Der Stand konnte nicht geladen werden. <button type="button" className="ui-btn" onClick={lade}>Erneut versuchen</button></Hinweisbox>}
      <Eingang melde={setM} />
      {d && e && k && <>
        {d.demo && <Hinweisbox>In der Demo gibt es keine Verbindung nach außen. Hier siehst du nur, welche Geräte FLUX senden würde.</Hinweisbox>}
        <Karte titel="Werte an Home Assistant senden" rechts={<span className={`ui-marke${d.verbunden ? " an" : ""}`}>{d.verbunden ? "verbunden" : k.an ? "nicht verbunden" : "aus"}</span>}>
          {k.an && !d.verbunden && d.fehler && <Hinweisbox art="fehler">{d.fehler.text}. {d.fehler.tun} FLUX versucht es weiter.</Hinweisbox>}
          {!d.app && !k.adresse && <ol className="ha-schritte"><li>Installiere in Home Assistant die App „Mosquitto broker“ und starte sie.</li><li>Lege dort unter <i>Einstellungen, Personen, Benutzer</i> einen Benutzer für FLUX an, zum Beispiel „flux“.</li><li>Füge unter <i>Einstellungen, Geräte &amp; Dienste</i> die Integration „MQTT“ hinzu, falls Home Assistant sie nicht schon anbietet.</li><li>Trage hier die Adresse von Home Assistant und den Benutzer ein.</li></ol>}
          {d.app ? <>{!k.an && <p>FLUX verwendet den „Mosquitto broker“ von Home Assistant und meldet sich dort selbst an. Installiere und starte ihn vorher unter <i>Einstellungen, Apps</i>.</p>}<details className="qu-mehr"><summary>Anderen MQTT-Broker verwenden</summary>{zugang}</details></> : zugang}
          <details className="qu-mehr"><summary>Erweitert</summary><Formular><TextFeld label="Discovery-Präfix" wert={e.praefix} platzhalter="homeassistant" hinweis="nur ändern, wenn es in Home Assistant geändert wurde" onChange={(praefix) => setE({ ...e, praefix })} /></Formular>
            <p className="ui-neben">Verschlüsselt geht es mit <code>mqtts://</code> vor der Adresse. Der eingebaute Broker von FLUX eignet sich nicht, weil Home Assistant MQTT 5 verlangt.</p></details>
          <div className="ui-reihe ui-abstand">
            {(!k.an || geaendert) && <button type="button" className="ui-btn haupt" disabled={busy || d.demo || !(d.app || e.adresse.trim())} onClick={verbinde}>{busy ? "Einen Moment …" : k.an ? "Prüfen und übernehmen" : "Prüfen und verbinden"}</button>}
            {k.an && <button type="button" className="ui-btn" disabled={busy} onClick={() => tue({ an: false }, "Verbindung beendet. Die Geräte bleiben in Home Assistant, sind dort aber nicht verfügbar.")}>Verbindung beenden</button>}
            {d.verbunden && <button type="button" className="ui-btn gefahr" disabled={busy} onClick={entfernen}>Aus Home Assistant entfernen</button>}
          </div>
        </Karte>
        {d.verbunden && <Kennzahlen><Kennzahl label="Geräte" wert={String(an.length)} /><Kennzahl label="Werte" wert={String(an.reduce((a, g) => a + g.werte, 0))} neben="manche sind in Home Assistant zunächst ausgeblendet" /></Kennzahlen>}
        <Karte titel="Gesendete Geräte" info={<p>Jeder Eintrag wird in Home Assistant ein eigenes Gerät. „Zähler“ eignet sich für das Energie-Dashboard. Bindest du ein Gerät dort schon direkt an, schalte es hier aus, sonst taucht es doppelt auf.</p>}>
          {d.geraete.map((g) => <div key={g.id} className="ui-wahlzeile ha-zeile"><div><b>{g.name}</b><div className="ui-neben">{[g.art, g.raum, g.zaehler.length ? `Zähler: ${g.zaehler.join(", ")}` : null, g.da ? null : "liefert gerade nichts"].filter(Boolean).join(" · ")}</div></div>{g.id !== "haus" && <Schalter an={g.an} label={`${g.name} senden`} disabled={busy} onChange={(v) => waehle(g, v)} />}</div>)}
        </Karte>
        <Bedienung d={d} busy={busy} onWahl={gibFrei} />
        <Karte titel="FLUX im Energie-Dashboard verwenden">
          <p>Öffne in Home Assistant <i>Einstellungen, Dashboards, Energie</i> und wähle:</p>
          <ul className="ha-schritte"><li><b>Stromnetz:</b> „Netzbezug“ und „Einspeisung“, als Preis „Strompreis“ und „Einspeisevergütung“</li><li><b>Solarmodule:</b> bei jeder PV-Anlage „Ertrag“</li><li><b>Batteriespeicher:</b> „Entladen“ und „Geladen“</li><li><b>Einzelne Geräte:</b> „Verbrauch“</li><li><b>Wasser:</b> „Wasserzähler“</li></ul>
          <p className="ui-neben">Neue Zähler bietet Home Assistant dort erst nach einigen Minuten an. Vergangene Tage überträgt FLUX nicht.</p>
        </Karte>
      </>}
      <Meldung m={m} onZu={zu} />
    </Seite>
  );
}
