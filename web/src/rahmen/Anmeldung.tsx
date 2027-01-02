// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.
// Zeigt die Oberfläche erst, wenn dieses Gerät angemeldet ist. Ist kein Passwort
// gesetzt, erscheint sie wie gewohnt sofort. Mit dem Startpasswort geht es erst weiter, wenn ein eigenes festgelegt
// ist.

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { FluxLogo } from "../ui/FluxLogo";
import { setzeIch } from "./rechte";
import { Haken } from "../ui/Formular";

export function Anmeldung({ children }: { children: ReactNode }) {
  const [stand, setStand] = useState<"laedt" | "auf" | "zu" | "neu">("laedt");
  const [passwort, setPasswort] = useState("");
  const [name, setName] = useState("");
  const [mitName, setMitName] = useState(false);
  const [bleiben, setBleiben] = useState(true);
  const [weg, setWeg] = useState(false);
  const [vonVerwalter, setVonVerwalter] = useState(false);
  const [start, setStart] = useState<string | null>(null);
  const [neu, setNeu] = useState("");
  const [nochmal, setNochmal] = useState("");
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pruefe = useCallback(
    () =>
      fetch("api/auth/status")
        .then((r) => r.json())
        .then((j) => {
          setzeIch(j.ich);
          setMitName(!!j.mitName);
          setVonVerwalter(j.vonVerwalter === true);
          setStart(j.start ?? null);
          setStand(j.aktiv && !j.angemeldet ? "zu" : j.passwortAendern ? "neu" : "auf");
        })
        .catch(() => setStand((s) => (s === "laedt" ? "auf" : s))),
    [],
  );

  useEffect(() => {
    void pruefe();
    // Geänderte Rechte auch ohne neue Anmeldung bemerken.
    const sperre = (e: Event) => {
      setWeg((e as CustomEvent).detail === "selbst");
      setName("");
      setFehler(null);
      setStand("zu");
      void pruefe();
    };

    const wecker = setInterval(pruefe, 60_000);
    window.addEventListener("fluxabgemeldet", sperre);
    window.addEventListener("fluxstromweg", pruefe);
    return () => {
      clearInterval(wecker);
      window.removeEventListener("fluxabgemeldet", sperre);
      window.removeEventListener("fluxstromweg", pruefe);
    };
  }, [pruefe]);

  const anmelden = async (ereignis: FormEvent) => {
    ereignis.preventDefault();
    setBusy(true);
    setFehler(null);
    try {
      const antwort = await fetch("api/auth/anmelden", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: mitName ? name : undefined, passwort, bleiben }),
      });

      const ergebnis = await antwort.json().catch(() => ({}));
      if (antwort.ok) {
        setPasswort("");
        setWeg(false);
        await pruefe();
      } else {
        if (ergebnis.mitName) setMitName(true);
        setFehler(ergebnis.error ?? "Die Anmeldung hat nicht geklappt.");
      }
    } catch {
      setFehler("FLUX ist nicht erreichbar.");
    }

    setBusy(false);
  };

  const festlegen = async (ereignis: FormEvent) => {
    ereignis.preventDefault();
    setBusy(true);
    setFehler(null);
    try {
      const antwort = await fetch("api/auth/passwort", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ neu }),
      });

      const ergebnis = await antwort.json().catch(() => ({}));
      if (antwort.ok) {
        setNeu("");
        setNochmal("");
      } else {
        setFehler(ergebnis.error ?? "Das hat nicht geklappt.");
      }

      if (antwort.ok || antwort.status === 401) await pruefe();
    } catch {
      setFehler("FLUX ist nicht erreichbar.");
    }

    setBusy(false);
  };

  if (stand === "laedt") return null;
  if (stand === "auf") return <>{children}</>;
  if (stand === "neu") {
    return (
      <div className="anmeldung">
        <form className="content" style={{ margin: 0 }} onSubmit={festlegen}>
          <FluxLogo />
          <p>
            <b>Lege dein eigenes Passwort fest</b>
            <br />
            {vonVerwalter
              ? "Dein jetziges Passwort hat ein Verwalter vergeben. Danach kennst nur du es."
              : "Das Startpasswort kennt jeder. Danach geht es los."}
          </p>
          <input type="text" name="username" autoComplete="username" value="FLUX" readOnly hidden />
          <label>
            Neues Passwort
            <input
              className="ui-eingabe"
              type="password"
              autoComplete="new-password"
              autoFocus
              value={neu}
              onChange={(e) => setNeu(e.target.value)}
            />
          </label>
          <label>
            Passwort wiederholen
            <input
              className="ui-eingabe"
              type="password"
              autoComplete="new-password"
              value={nochmal}
              onChange={(e) => setNochmal(e.target.value)}
            />
          </label>
          {fehler && (
            <p role="alert" style={{ color: "var(--c-warnung)" }}>
              {fehler}
            </p>
          )}
          <button type="submit" className="ui-btn haupt" disabled={busy || neu.length < 8 || neu !== nochmal}>
            Festlegen
          </button>
          <p className="ui-neben">
            {nochmal && neu !== nochmal ? "Die beiden Eingaben stimmen nicht überein." : "Mindestens 8 Zeichen."}
          </p>
        </form>
      </div>
    );
  }

  if (start === "seitenleiste" && !mitName) {
    return (
      <div className="anmeldung">
        <div className="content" style={{ margin: 0 }}>
          <FluxLogo />
          <p>
            Hier ist noch kein Zugang eingerichtet. Öffne FLUX in der Seitenleiste von Home Assistant und lege dort
            unter <i>Einstellungen, Nutzer & Zugriff</i> ein Passwort fest.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="anmeldung">
      <form className="content" style={{ margin: 0 }} onSubmit={anmelden}>
        <FluxLogo />
        {weg && <p role="status">Du bist abgemeldet.</p>}
        {mitName ? (
          <label>
            Name
            <input
              className="ui-eingabe"
              type="text"
              name="username"
              autoComplete="username"
              autoCapitalize="words"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
        ) : (
          <input type="text" name="username" autoComplete="username" value="FLUX" readOnly hidden />
        )}
        <label>
          Passwort
          <input
            className="ui-eingabe"
            type="password"
            name="password"
            autoComplete="current-password"
            autoFocus={!mitName}
            value={passwort}
            onChange={(e) => setPasswort(e.target.value)}
            aria-invalid={fehler ? true : undefined}
          />
        </label>
        {fehler && (
          <p role="alert" style={{ color: "var(--c-warnung)" }}>
            {fehler}
          </p>
        )}
        <Haken aktiv={bleiben} onChange={setBleiben} label="Auf diesem Gerät angemeldet bleiben" />
        <button type="submit" className="ui-btn haupt" disabled={busy || !passwort || (mitName && !name.trim())}>
          {busy ? "Anmeldung läuft …" : "Anmelden"}
        </button>
        <p className="ui-neben">
          {start === "flux" ? (
            <>
              Beim ersten Mal lautet das Passwort <b>flux</b>. Danach legst du ein eigenes fest.
            </>
          ) : bleiben ? (
            "Passwort vergessen? Ein Verwalter kann dir ein neues geben."
          ) : (
            "Die Anmeldung endet mit dem Schließen des Browsers, spätestens nach 12 Stunden ohne Nutzung."
          )}
        </p>
      </form>
    </div>
  );
}
