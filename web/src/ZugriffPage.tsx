// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Zugriffsschutz“: Anmeldung, Nutzer, angemeldete Geräte, Schlüssel und MQTT-Zugang.

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Hinweisbox, Karte, Meldung, Seite, type Rueckmeldung } from "./ui/Bausteine";
import { Formular, TextFeld, WahlFeld } from "./ui/Formular";
import { sende } from "./wpSteuerung";
import { MqttSchutz } from "./MqttSchutz";
import { useDirekt } from "./useVersion";
import { NutzerKarte, VerlaufKarte, type Nutzer } from "./NutzerKarte";
import { darf, useIch, type Stufe } from "./rechte";

type Recht = "lesen" | "regeln" | "bedienen" | "alles";
interface Uebersicht { aktiv: boolean; start?: boolean; ich: { id: string; name: string; stufe: Stufe } | null; nutzer: Nutzer[]; sitzungen: Array<{ id: string; wer: string; geraet: string; erstellt: string; zuletzt: string; dieses: boolean }>; schluessel: Array<{ id: string; name: string; recht: Recht; erstellt: string; zuletzt: string | null }> }
const RECHT: Record<Recht, string> = { regeln: "Nur Regeln auslösen", lesen: "Nur Messwerte lesen", bedienen: "Lesen und schalten", alles: "Alles, auch Einstellungen ändern" };
const tag = (s: string | null) => (s ? new Date(s).toLocaleDateString("de-DE", { day: "numeric", month: "numeric", year: "numeric" }) : "noch nie");

function PasswortFeld({ label, wert, onChange, neu }: { label: string; wert: string; onChange: (v: string) => void; neu?: boolean }) {
  return <label className="ui-feld"><span>{label}</span><input className="ui-eingabe" type="password" autoComplete={neu ? "new-password" : "current-password"} value={wert} onChange={(e) => onChange(e.target.value)} /></label>;
}

export function ZugriffPage() {
  const direkt = useDirekt();
  const [u, setU] = useState<Uebersicht | null>(null);
  const [fehler, setFehler] = useState(false);
  const [m, setM] = useState<Rueckmeldung | null>(null);
  const [busy, setBusy] = useState(false);
  const [alt, setAlt] = useState(""), [neu, setNeu] = useState(""), [nochmal, setNochmal] = useState("");
  const [name, setName] = useState(""), [recht, setRecht] = useState<Recht>("regeln"), [frisch, setFrisch] = useState<{ name: string; wert: string } | null>(null);
  const lade = useCallback(() => { fetch("api/auth/uebersicht").then((r) => { if (!r.ok) throw 0; return r.json(); }).then((j) => { setU(j); setFehler(false); }).catch(() => setFehler(true)); }, []);
  useEffect(lade, [lade]);

  const tue = async (pfad: string, body: unknown, gut: string, method = "POST") => {
    setBusy(true); const r: any = await sende(pfad, body, method); setBusy(false);
    setM(r.ok ? { ok: true, text: gut } : { ok: false, text: r.error ?? "Das hat nicht geklappt." });
    lade(); return r;
  };
  const speichern = async (e: FormEvent) => { e.preventDefault(); const r = await tue("api/auth/passwort", { alt, neu }, u?.aktiv ? "Passwort geändert. Deine anderen Geräte sind abgemeldet." : "Zugriffsschutz ist eingeschaltet."); if (r.ok) { setAlt(""); setNeu(""); setNochmal(""); } };
  const ausschalten = async () => { if (!window.confirm("Danach kann jeder im Heimnetz FLUX wieder ohne Passwort bedienen. Alle Geräte werden abgemeldet. Zugriffsschutz ausschalten?")) return; const r = await tue("api/auth/aus", { alt }, "Zugriffsschutz ist ausgeschaltet."); if (r.ok) setAlt(""); };
  const anlegen = async (e: FormEvent) => { e.preventDefault(); const r = await tue("api/auth/schluessel", { name: name.trim(), recht }, "Schlüssel angelegt."); if (r.ok) { setFrisch({ name: name.trim(), wert: r.schluessel }); setName(""); } };
  const voll = darf("verwalten", undefined, useIch());
  const kurz = neu.length > 0 && neu.length < 8, ungleich = nochmal.length > 0 && neu !== nochmal;

  return (
    <Seite titel="Zugriffsschutz" info={<><p>Ohne Passwort kann jedes Gerät im Heimnetz FLUX ansehen und bedienen. Mit Passwort meldet sich jedes Gerät einmal an und bleibt dann angemeldet. Nach 180 Tagen ohne Nutzung ist eine neue Anmeldung nötig.</p><p>Der Schutz ersetzt kein VPN. Mache FLUX nicht direkt über das Internet erreichbar, denn die Verbindung ist nicht verschlüsselt.</p><p>Geräte, die per MQTT an FLUX senden, brauchen eigene Zugänge. Die legst du unten fest.</p></>}>
      {fehler && <Hinweisbox art="fehler">Der Stand konnte nicht geladen werden. <button type="button" className="ui-btn" onClick={lade}>Erneut versuchen</button></Hinweisbox>}
      {u && <>
        <Karte titel={u.aktiv && !u.start ? "Dein Passwort" : "Passwort festlegen"} rechts={<span className={`ui-marke${u.aktiv ? " an" : ""}`}>{u.aktiv ? "Schutz ein" : "Schutz aus"}</span>}>
          {u.start && <Hinweisbox>Damit öffnest du FLUX auch außerhalb der Seitenleiste von Home Assistant. Bis dahin ist der direkte Zugang gesperrt.</Hinweisbox>}
          {!u.aktiv && <Hinweisbox>Taster, Kurzbefehle und Programme, die FLUX aufrufen, brauchen danach einen eigenen Schlüssel. Adressen mit dem Token aus den Automatisierungsregeln funktionieren weiter.</Hinweisbox>}
          <form className="zg-formular" onSubmit={speichern}><input type="text" name="username" autoComplete="username" value="FLUX" readOnly hidden />
            <Formular>{u.aktiv && !u.start && <PasswortFeld label="Bisheriges Passwort" wert={alt} onChange={setAlt} />}<PasswortFeld label="Neues Passwort" wert={neu} onChange={setNeu} neu /><PasswortFeld label="Passwort wiederholen" wert={nochmal} onChange={setNochmal} neu /></Formular>
            {(kurz || ungleich) && <p className="ui-neben ui-abstand">{kurz ? "Das Passwort braucht mindestens 8 Zeichen." : "Die beiden Eingaben stimmen nicht überein."}</p>}
            <div className="ui-reihe ui-abstand"><button type="submit" className="ui-btn haupt" disabled={busy || neu.length < 8 || neu !== nochmal || (u.aktiv && !u.start && !alt)}>{u.start ? "Passwort festlegen" : u.aktiv ? "Passwort ändern" : "Zugriffsschutz einschalten"}</button>
              {u.aktiv && !u.start && voll && <button type="button" className="ui-btn gefahr" disabled={busy || !alt} onClick={ausschalten}>Schutz ausschalten</button>}</div>
            {u.aktiv && !u.start && voll && <p className="ui-neben ui-abstand">Zum Ausschalten genügt das bisherige Passwort.</p>}
          </form>
          <details className="qu-mehr"><summary>Passwort vergessen?</summary><p>Ein Verwalter kann es für andere unter „Nutzer“ neu setzen. Hat der einzige Verwalter seines vergessen: Auf dem Rechner, auf dem FLUX läuft, im Ordner <code>server</code>:<code className="zg-schluessel">npm run passwort-zuruecksetzen</code>Danach meldet sich der erste Verwalter mit <b>flux</b> an und legt gleich ein neues Passwort fest. Alles andere bleibt erhalten.</p></details>
        </Karte>
        {u.aktiv && <>
          {voll && !u.start && <NutzerKarte nutzer={u.nutzer} ich={u.ich?.id} busy={busy} tue={tue} />}
          <Karte titel="Angemeldete Geräte">
            {u.sitzungen.map((s) => <div key={s.id} className="ui-wahlzeile"><div><b>{s.geraet}</b><div className="ui-neben">{u.nutzer.length > 1 && `${s.wer}, `}{s.dieses ? "dieses Gerät" : `zuletzt am ${tag(s.zuletzt)}`}</div></div>
              <button type="button" className="ui-btn" disabled={busy} onClick={() => (s.dieses ? sende("api/auth/abmelden", {}).then(() => window.dispatchEvent(new Event("fluxabgemeldet"))) : tue(`api/auth/sitzung/${s.id}`, undefined, "Gerät abgemeldet.", "DELETE"))}>Abmelden</button></div>)}
          </Karte>
          {voll && <><Karte titel="Schlüssel für Taster und Programme" info="Ein Schlüssel ersetzt die Anmeldung für alles, was kein Passwort eingeben kann. Gib jedem Gerät einen eigenen, dann lässt er sich einzeln löschen.">
            {frisch && <Hinweisbox><b>Schlüssel „{frisch.name}“</b><br />Er wird nur jetzt angezeigt. Kopiere ihn gleich.<code className="zg-schluessel">{frisch.wert}</code>
              <span className="ui-reihe">{navigator.clipboard && <button type="button" className="ui-btn" onClick={() => navigator.clipboard.writeText(frisch.wert).then(() => setM({ ok: true, text: "Schlüssel kopiert." }), () => setM({ ok: false, text: "Kopieren ist hier gesperrt." }))}>Kopieren</button>}<button type="button" className="ui-btn" onClick={() => setFrisch(null)}>Fertig</button></span></Hinweisbox>}
            {u.schluessel.map((s) => <div key={s.id} className="ui-wahlzeile"><div><b>{s.name}</b><div className="ui-neben">{RECHT[s.recht]}, zuletzt genutzt: {tag(s.zuletzt)}</div></div><button type="button" className="ui-btn gefahr" disabled={busy} onClick={() => window.confirm(`Schlüssel „${s.name}“ löschen? Was ihn nutzt, hat danach keinen Zugriff mehr.`) && tue(`api/auth/schluessel/${s.id}`, undefined, "Schlüssel gelöscht.", "DELETE")}>Löschen</button></div>)}
            {!u.schluessel.length && !frisch && <p className="ui-neben">Noch kein Schlüssel angelegt.</p>}
            <form className="zg-formular" style={{ marginTop: 14 }} onSubmit={anlegen}><Formular><TextFeld label="Name" wert={name} onChange={setName} platzhalter="z. B. Taster Flur" /><WahlFeld label="Darf" wert={recht} onChange={setRecht} optionen={Object.entries(RECHT) as Array<[Recht, string]>} /></Formular>
              <button type="submit" className="ui-btn ui-abstand" disabled={busy || !name.trim()}>Schlüssel anlegen</button></form>
            <details className="qu-mehr"><summary>So wird er verwendet</summary><p>Am einfachsten hinten an der Adresse:<code className="zg-schluessel">{direkt}/api/trigger?name=Regelname&amp;schluessel=…</code>Programme schicken ihn besser im Kopf der Anfrage:<code className="zg-schluessel">Authorization: Bearer …</code></p></details>
          </Karte><VerlaufKarte /></>}</>}
        {voll && <MqttSchutz melde={setM} passwort={u.aktiv} />}
      </>}
      <Meldung m={m} onZu={() => setM(null)} />
    </Seite>
  );
}
