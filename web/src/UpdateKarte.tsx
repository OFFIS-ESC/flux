// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import { useState } from "react";
import { Hinweisbox, Karte, Schalter } from "./ui/Bausteine";
import { useUpdate, type UpdateStand } from "./useVersion";

export function UpdateKarte() {
  const [s, setS] = useUpdate();
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState(false);
  if (!s) return null;
  const sende = async (pfad: string, body?: unknown) => {
    setBusy(true); setFehler(false);
    try { const r = await fetch(pfad, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) }), j = await r.json(); if (r.ok && j?.aktuell) setS(j as UpdateStand); else setFehler(true); } catch { setFehler(true); }
    setBusy(false);
  };
  const zeit = s.geprueft && new Date(s.geprueft).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" });
  return (
    <Karte titel="Version und Updates">
      {s.verfuegbar ? <>
        <p><b>Version {s.neueste} ist verfügbar.</b> Installiert ist {s.aktuell}.</p>
        {s.notizen && <details className="qu-mehr"><summary>Was ist neu?</summary><div className="ui-code">{s.notizen}</div></details>}
        <h4 className="ui-zwischentitel">So aktualisierst du</h4>
        {s.art === "container"
          ? <p>Im Ordner mit der <code>docker-compose.yml</code>:<code className="zg-schluessel">docker compose pull && docker compose up -d</code></p>
          : <p>Im Ordner von FLUX im Terminal:<code className="zg-schluessel">./update-online.sh</code></p>}
        <p className="ui-neben zg-link">Einstellungen und Messdaten bleiben erhalten. <a href={s.url} target="_blank" rel="noopener noreferrer">Version auf GitHub ansehen</a></p>
      </> : <p>Installiert ist {s.aktuell}.{s.fehler ? "" : s.neueste ? " Das ist die neueste Version." : s.geprueft ? " Auf GitHub ist noch keine Version veröffentlicht." : ""}</p>}
      {(s.fehler || fehler) && <Hinweisbox>Die Suche hat nicht geklappt{s.fehler ? `: ${s.fehler}` : ""}. FLUX läuft normal weiter.</Hinweisbox>}
      <div className="ui-reihe ui-abstand"><button type="button" className="ui-btn" disabled={busy} onClick={() => sende("/api/update/suchen")}>{busy ? "Suche läuft …" : "Jetzt suchen"}</button>{zeit && <span className="ui-neben">Zuletzt geprüft: {zeit}</span>}</div>
      <div className="ui-reihe ui-abstand"><Schalter an={s.an} label="Täglich nach Updates suchen" disabled={busy} onChange={(an) => sende("/api/update/einstellung", { an })} /><span>Täglich nach Updates suchen</span></div>
      <p className="ui-neben">Dafür fragt FLUX bei GitHub nach der neuesten Version. Installiert wird nie von selbst.</p>
    </Karte>
  );
}
