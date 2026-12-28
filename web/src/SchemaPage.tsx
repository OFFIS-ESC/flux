// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import { useEffect, useMemo, useState } from "react";
import { ARTEN, teil, type Anlage, type Art } from "./anlage/modell";
import type { Live } from "./anlage/fluss";
import { stromBild, waermeBild } from "./anlage/schema";
import { Zeichnung } from "./AnlagenSchema";
import { SEITEN } from "./ausstattung";
import { useAusstattung } from "./haus";
import { darf, darfSeite } from "./rechte";
import { Hinweisbox, Karte, Seite, Werteliste } from "./ui/Bausteine";

// Die ganze Wärme- oder Stromseite des Hauses mit aktuellen Werten, gezeichnet aus dem Anlagenmodell.
const ZIEL: Partial<Record<Art, [string, string]>> = {
  waermepumpe: ["wp-energiefluss", "Liveansicht"], kessel: ["wp-energiefluss", "Liveansicht"], fernwaerme: ["wp-energiefluss", "Liveansicht"], bhkw: ["wp-energiefluss", "Liveansicht"], speicher: ["warmwasser", "Warmwasser"], heizstab: ["warmwasser", "Warmwasser"], solarthermie: ["warmwasser", "Warmwasser"], wwwp: ["warmwasser", "Warmwasser"], zapfstellen: ["warmwasser", "Warmwasser"],
  netz: ["stromverbrauch", "Stromverbrauch"], pv: ["stromerzeugung", "Stromerzeugung"], batterie: ["marstek", "Speicher"], wallbox: ["elektroauto", "Elektroauto"], fahrzeug: ["elektroauto", "Elektroauto"], smgw: ["smgw", "Smart Meter Gateway"], steuerbox: ["eebus", "Netzsteuerung"], verbraucher: ["verbraucher", "Verbraucher"], klima: ["status", "Status"], lueftung: ["status", "Status"],
};
const TITEL = { waerme: "Wärmeschema", strom: "Stromschema" };

export function SchemaPage({ art, navigate }: { art: "waerme" | "strom"; navigate: (r: string) => void }) {
  const [d, setD] = useState<(Live & { anlage: Anlage | null }) | null>(null), [fehler, setFehler] = useState(false), [wahl, setWahl] = useState<string | null>(null), haus = useAusstattung();
  useEffect(() => {
    let ab = false; const lade = () => fetch("api/anlage/live").then((r) => { if (!r.ok) throw 0; return r.json(); }).then((j) => { if (!ab) { setD(j); setFehler(false); } }).catch(() => { if (!ab) setFehler(true); });
    void lade(); const t = setInterval(lade, 5000); return () => { ab = true; clearInterval(t); };
  }, []);
  const a = d?.anlage ?? null, plan = a && JSON.stringify(a), b = useMemo(() => (plan ? (art === "waerme" ? waermeBild : stromBild)(JSON.parse(plan)) : null), [plan, art]);
  const raeume = a && !fehler ? a.teile.filter((x) => x.art === "raum" && d?.teile[x.id]) : [];
  const t = a && wahl ? teil(a, wahl) : undefined, l = t && d?.teile[t.id], z = t && ZIEL[t.art], ziel = z && darfSeite(z[0]) && (!SEITEN[z[0]] || SEITEN[z[0]].da(haus)) ? z : undefined;
  return (
    <Seite titel={TITEL[art]} info={<><p>Das Schema entsteht aus deiner Anlage. Bewegung zeigt, wo gerade etwas fließt. Blasse Leitungen ruhen, oder FLUX weiß es nicht, weil dort niemand misst.</p><p>„≈“ steht vor geschätzten Werten. Tippe auf ein Gerät für Einzelheiten.</p></>} aktionen={darf("verwalten") ? <a className="ui-btn" href="#/anlage">Anlage bearbeiten</a> : undefined}>
      {fehler && <Hinweisbox art="fehler">Die Werte konnten nicht geladen werden.</Hinweisbox>}
      {!d ? !fehler && <Karte><div className="ui-leer">Wird geladen …</div></Karte> : !a || !b ? <Karte><div className="ui-leer">{darf("verwalten") ? <>Das Schema erscheint, sobald deine Anlage bestätigt ist. <a href="#/anlage">Anlage ansehen</a></> : "Das Schema erscheint, sobald ein Verwalter die Anlage bestätigt hat."}</div></Karte> : <Karte><Zeichnung b={b} titel={TITEL[art]} live={fehler ? { teile: {}, aussen: null, raum: null } : d} a={a} art={art} gewaehlt={wahl} onWahl={(id) => { setWahl(id === wahl ? null : id); if (id !== wahl) setTimeout(() => document.getElementById("an-wahl")?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 60); }} /></Karte>}
      {a && art === "waerme" && raeume.length > 0 && <Karte titel="Räume" zusatz={`${raeume.length}`}><Werteliste zeilen={raeume.map((r) => [r.name, [d!.teile[r.id].wert ?? "keine Temperatur", ...(d!.teile[r.id].neben ?? [])].join(", ")])} /></Karte>}
      {t && <div id="an-wahl"><Karte titel={t.name} zusatz={t.name === ARTEN[t.art].l ? undefined : ARTEN[t.art].l} rechts={ziel && <button type="button" className="ui-btn haupt" onClick={() => navigate(ziel[0])}>{ziel[1]}</button>}>
        <p>{l?.wert ? `${l.schaetzung ? "geschätzt " : ""}${l.wert}` : t.status === "geplant" ? "Dieses Gerät ist erst geplant." : "Für dieses Gerät gibt es keine Messwerte."}{l?.neben?.length ? `, ${l.neben.join(", ")}` : ""}</p></Karte></div>}
    </Seite>
  );
}
