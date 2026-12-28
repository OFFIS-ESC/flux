// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import { useCallback, useEffect, useState } from "react";
import { effectiveIcon } from "./iconDefaults";
import { QuellenDetail } from "./QuellenDetail";
import { GRUPPEN, anbindung, freieAnbindung, netzKonflikt, neueQuelle, rolle, type Quelle } from "./quellenModell";
import { Hinweisbox, Karte, Klappzeile, Meldung, Seite, type Rueckmeldung } from "./ui/Bausteine";
import { SpeicherLeiste } from "./ui/entwurf";
import { HaAuswahl } from "./HaEntitaet";
import { Haken } from "./ui/Formular";
import { AnlageHinweis, AnlageZuerst } from "./anlageStand";
import { sende } from "./wpSteuerung";

const WEGE: Record<string, string> = { mqtt: "MQTT", udp: "UDP", modbus: "Modbus", heishamon: "HeishaMon", "heishamon-mqtt": "HeishaMon über MQTT", homeassistant: "Home Assistant" };
const hole = async (u: string) => { const r = await fetch(u); if (!r.ok) throw new Error(); return r.json(); };

export function QuellenPage() {
  const [stand, setStand] = useState<Quelle[] | null>(null);       // zuletzt gespeichert
  const [entwurf, setEntwurf] = useState<Quelle[] | null>(null);   // null = nichts geändert
  const [fehler, setFehler] = useState(false);
  const [raeume, setRaeume] = useState<string[] | null>(null);
  const [profile, setProfile] = useState<string[]>([]);
  const [erzeugung, setErzeugung] = useState<string[]>([]);
  const [suche, setSuche] = useState("");
  const [gruppe, setGruppe] = useState("");
  const [neu, setNeu] = useState("");
  const [busy, setBusy] = useState(false);
  const [m, setM] = useState<Rueckmeldung | null>(null);
  const zu = useCallback(() => setM(null), []);
  const [haDa, setHaDa] = useState(false), [haAuf, setHaAuf] = useState(false);
  useEffect(() => { fetch("api/homeassistant/eingang").then((r) => r.json()).then((j) => { setHaDa(!!j.an); if (j.an && window.sessionStorage.getItem("fluxHaAuswahl")) { window.sessionStorage.removeItem("fluxHaAuswahl"); setHaAuf(true); } }).catch(() => {}); }, []);

  // Schlägt das Laden fehl, bleibt die Seite gesperrt: Sonst würde Speichern alle
  // Quellen durch eine leere Liste ersetzen.
  const lade = useCallback(async () => { setFehler(false); try { const l = await hole("api/sources"); if (!Array.isArray(l)) throw new Error(); setStand(l); } catch { setFehler(true); } }, []);
  useEffect(() => {
    lade();
    hole("api/rooms").then((l) => setRaeume(Array.isArray(l) ? l : null)).catch(() => {});
    hole("api/profiles").then((d) => setProfile((d.profiles ?? []).map((p: any) => p.name))).catch(() => {});
    hole("api/genprofiles").then((d) => setErzeugung((d.profiles ?? []).map((p: any) => p.name))).catch(() => {});
  }, [lade]);

  const l = entwurf ?? stand ?? [];
  // Neue Installation: erst die Anlage, dann die Quellen.
  const [erfasst, setErfasst] = useState(true), zuerst = !!stand && !stand.length && !erfasst;
  useEffect(() => { hole("api/anlage").then((j) => setErfasst(j.gespeichert !== false)).catch(() => {}); }, []);
  const setze = (id: string, p: Partial<Quelle>) => { setEntwurf((e) => (e ?? stand ?? []).map((s) => (s.id === id ? { ...s, ...p } : s))); };
  const anlegen = () => { const s = neueQuelle(); setSuche(""); setGruppe(""); setNeu(s.id); setEntwurf([...l, s]); };
  const loeschen = (s: Quelle) => {
    const nutzer = l.filter((q) => q.id !== s.id && (q.powerSourceId === s.id || q.dcLinkedPv === s.id || q.dcLinkedBatteryOut === s.id || q.dcLinkedCharger === s.id || (q.powerCorrections ?? []).some((k) => k.sourceId === s.id)));
    if (window.confirm(`„${s.label}“ löschen?${nutzer.length ? ` Sie wird noch verwendet von: ${nutzer.map((q) => q.label).join(", ")}.` : ""}`)) setEntwurf(l.filter((q) => q.id !== s.id));
  };
  const konflikt = netzKonflikt(l);
  const speichern = async () => {
    if (!entwurf || !stand) return;
    if (konflikt) return setM({ ok: false, text: "Nicht gespeichert. Bitte zuerst den Hinweis zu den Netz-Quellen oben auf der Seite beheben." });
    setBusy(true);
    try {
      const jetzt = await hole("api/sources");
      if (JSON.stringify(jetzt) !== JSON.stringify(stand) && !window.confirm("Die Quellen wurden inzwischen an anderer Stelle geändert. Trotzdem speichern und diese Änderungen überschreiben?")) { setBusy(false); return; }
    } catch { setM({ ok: false, text: "Nicht gespeichert: FLUX ist nicht erreichbar." }); setBusy(false); return; }
    const r = await sende("api/sources", { sources: entwurf });
    if (r.ok) {
      const neueRaeume = raeume ? [...new Set(entwurf.map((s) => s.room?.trim()).filter((x): x is string => !!x && !raeume.includes(x)))] : [];
      if (raeume && neueRaeume.length) { const alle = [...raeume, ...neueRaeume]; if ((await sende("api/rooms", { rooms: alle })).ok) setRaeume(alle); }
      setStand(entwurf); setEntwurf(null); setNeu(""); lade();
    }
    setM(r.ok ? { ok: true, text: "Quellen gespeichert." } : { ok: false, text: `Nicht gespeichert: ${r.error}` }); setBusy(false);
  };

  const q = suche.trim().toLowerCase();
  const trifft = (s: Quelle) => ((!gruppe || rolle(s.role).gruppe === gruppe) && (!q || `${s.label} ${rolle(s.role).l} ${s.room ?? ""} ${s.id} ${s.url ?? ""}`.toLowerCase().includes(q)));
  // Beim Umbenennen darf die Zeile nicht aus der gefilterten Liste verschwinden.
  const passt = (s: Quelle) => { const alt = stand?.find((x) => x.id === s.id); return s.id === neu || trifft(s) || (!!alt && trifft(alt)); };
  const raumliste = [...new Set([...(raeume ?? []), ...l.map((s) => s.room?.trim()).filter((r): r is string => !!r)])];
  return (
    <Seite titel="Quellen" aktionen={<><button type="button" className="ui-btn haupt" disabled={!stand || zuerst} onClick={anlegen}>Neue Quelle</button>{haDa && <button type="button" className="ui-btn" disabled={!stand || zuerst} aria-expanded={haAuf} onClick={() => setHaAuf(!haAuf)}>Aus Home Assistant</button>}</>}
      info={<><p>Quellen sind alle Geräte und Dienste, die FLUX abfragt. Die Rolle bestimmt, wie eine Quelle in die Auswertung eingeht.</p><p>Tippe auf eine Quelle, um sie zu bearbeiten. Mit „Verbindung testen“ prüfst du Adresse und Felder schon vor dem Speichern.</p></>}>
      {fehler && <Hinweisbox art="fehler">Die Quellen konnten nicht geladen werden. <button type="button" className="ui-btn" onClick={lade}>Erneut versuchen</button></Hinweisbox>}
      {zuerst ? <AnlageZuerst>{null}</AnlageZuerst> : !entwurf && <AnlageHinweis />}
      {konflikt && <Hinweisbox art="fehler">{konflikt}</Hinweisbox>}
      {haAuf && stand && <HaAuswahl vorhanden={l} onZu={() => setHaAuf(false)} onWahl={(q) => { const s = { ...neueQuelle(), ...q } as Quelle; setSuche(""); setGruppe(""); setNeu(s.id); setEntwurf([...l, s]); }} />}
      {!stand ? !fehler && <Karte><div className="ui-leer">Quellen werden geladen …</div></Karte> : <>
        <Karte><div className="ui-reihe"><input type="search" className="ui-eingabe" style={{ flex: "2 1 200px" }} aria-label="Quelle suchen" placeholder={`${l.length} Quellen durchsuchen`} value={suche} onChange={(e) => setSuche(e.target.value)} />
          <select className="ui-auswahl" style={{ flex: "1 1 170px" }} aria-label="Bereich" value={gruppe} onChange={(e) => setGruppe(e.target.value)}><option value="">Alle Bereiche</option>{GRUPPEN.map((g) => <option key={g} value={g}>{g}</option>)}</select></div></Karte>
        {GRUPPEN.map((g) => { const z = l.filter((s) => rolle(s.role).gruppe === g && passt(s)); return z.length > 0 && (
          <Karte key={g} titel={g} zusatz={`${z.length}`}>{z.map((s) => (
            <Klappzeile key={s.id} auf={s.id === neu && "hin"} ruht={!s.enabled} icon={effectiveIcon({ icon: s.icon, deviceType: s.deviceType, role: s.role })} name={s.label || "ohne Namen"}
              neben={[s.deviceType === "heatpump" ? "Wärmepumpe" : rolle(s.role).l, s.room, freieAnbindung(s) && WEGE[anbindung(s)], s.subordinateOf && `misst für ${l.find((x) => x.id === s.subordinateOf)?.label ?? "eine andere Quelle"}`, !s.enabled && "nicht aktiv"].filter(Boolean).join(", ")}>
              <Haken an={s.enabled} label="Quelle ist aktiv" onChange={(enabled) => setze(s.id, { enabled })} />
              <QuellenDetail s={s} set={(p) => { if (p.role) setNeu(s.id); setze(s.id, p); }} alle={l} raeume={raumliste} profile={profile} erzeugung={erzeugung} geaendert={!!entwurf} onWeg={() => loeschen(s)} />
            </Klappzeile>))}</Karte>); })}
        {!l.some(passt) && !zuerst && <Karte><div className="ui-leer">{l.length ? "Keine Quelle passt zur Suche." : <>Es ist noch keine Quelle angelegt. <a href="#/einrichtung">Mit dem Assistenten beginnen</a></>}</div></Karte>}
      </>}
      <SpeicherLeiste offen={!!entwurf} busy={busy} onSpeichern={speichern} onVerwerfen={() => { setEntwurf(null); setNeu(""); }} />
      <Meldung m={m} onZu={zu} />
    </Seite>
  );
}
