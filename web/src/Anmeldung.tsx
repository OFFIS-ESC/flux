// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { FluxLogo } from "./FluxLogo";
import { setzeIch } from "./rechte";

// Zeigt die Oberfläche erst, wenn dieses Gerät angemeldet ist. Ist kein Passwort
// gesetzt, erscheint sie wie gewohnt sofort.
export function Anmeldung({ children }: { children: ReactNode }) {
  const [stand, setStand] = useState<"laedt" | "auf" | "zu">("laedt");
  const [passwort, setPasswort] = useState(""), [name, setName] = useState(""), [mitName, setMitName] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pruefe = useCallback(() => fetch("api/auth/status").then((r) => r.json()).then((j) => { setzeIch(j.ich); setMitName(!!j.mitName); setStand(j.aktiv && !j.angemeldet ? "zu" : "auf"); }).catch(() => setStand((s) => (s === "laedt" ? "auf" : s))), []);
  useEffect(() => {
    pruefe();
    // Geänderte Rechte auch ohne neue Anmeldung bemerken.
    const zu = () => { setStand("zu"); void pruefe(); }, t = setInterval(pruefe, 60_000);
    window.addEventListener("fluxabgemeldet", zu); window.addEventListener("fluxstromweg", pruefe);
    return () => { clearInterval(t); window.removeEventListener("fluxabgemeldet", zu); window.removeEventListener("fluxstromweg", pruefe); };
  }, [pruefe]);

  const anmelden = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setFehler(null);
    try {
      const r = await fetch("api/auth/anmelden", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: mitName ? name : undefined, passwort }) }), j = await r.json().catch(() => ({}));
      if (r.ok) { setPasswort(""); await pruefe(); } else { if (j.mitName) setMitName(true); setFehler(j.error ?? "Die Anmeldung hat nicht geklappt."); }
    } catch { setFehler("FLUX ist nicht erreichbar."); }
    setBusy(false);
  };
  if (stand === "laedt") return null;
  if (stand === "auf") return <>{children}</>;
  return (
    <div className="anmeldung"><form className="content" style={{ margin: 0 }} onSubmit={anmelden}>
      <FluxLogo />
      {mitName ? <label>Name<input className="ui-eingabe" type="text" name="username" autoComplete="username" autoCapitalize="words" autoFocus value={name} onChange={(e) => setName(e.target.value)} /></label> : <input type="text" name="username" autoComplete="username" value="FLUX" readOnly hidden />}
      <label>Passwort<input className="ui-eingabe" type="password" name="password" autoComplete="current-password" autoFocus={!mitName} value={passwort} onChange={(e) => setPasswort(e.target.value)} aria-invalid={fehler ? true : undefined} /></label>
      {fehler && <p role="alert" style={{ color: "var(--c-warnung)" }}>{fehler}</p>}
      <button type="submit" className="ui-btn haupt" disabled={busy || !passwort || (mitName && !name.trim())}>{busy ? "Anmeldung läuft …" : "Anmelden"}</button>
      <p className="ui-neben">Dieses Gerät bleibt danach angemeldet.</p>
    </form></div>
  );
}
