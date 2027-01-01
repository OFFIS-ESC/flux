// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Hinweis auf eine neue Version und die Karte „Version und Updates“.

import { useEffect, useRef, useState } from "react";
import { Hinweisbox, Karte, Schalter } from "./ui/Bausteine";
import { sende } from "./wpSteuerung";
import { updateNeuLaden, useUpdate, type UpdateLauf, type UpdateStand } from "./useVersion";

const SCHRITT: Record<UpdateLauf["schritt"], string> = {
  laden: "Paket wird geladen",
  pruefen: "Paket wird geprüft",
  entpacken: "Paket wird entpackt",
  bauen: "Version wird vorbereitet",
  umschalten: "FLUX startet neu",
};

function useAktionen() {
  const [s, setS] = useUpdate();
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const tue = async (pfad: string, body: unknown = {}) => {
    setBusy(true);
    setFehler(null);
    const r = await sende(pfad, body);
    if (r.ok && r.einspielen) {
      setS(r as UpdateStand);
    } else {
      setFehler(r.error ?? "unbekannter Fehler");
      void updateNeuLaden();
    }

    setBusy(false);
  };

  const installieren = () => {
    if (
      s &&
      window.confirm(
        `Version ${s.neueste} jetzt einspielen? FLUX sichert vorher deine Daten und ist etwa eine Minute nicht erreichbar. In dieser Zeit laufen keine Regeln.`,
      )
    ) {
      void tue("api/update/installieren");
    }
  };

  const paket = async (datei: File, ohneSignatur = false): Promise<void> => {
    if (
      !ohneSignatur &&
      !window.confirm(
        `„${datei.name}“ einspielen? Nimm nur Pakete aus einer Quelle, der du vertraust. FLUX sichert vorher deine Daten und ist etwa eine Minute nicht erreichbar.`,
      )
    ) {
      return;
    }

    setBusy(true);
    setFehler(null);
    window.setTimeout(updateNeuLaden, 500);
    try {
      const r = await fetch("api/update/paket", {
        method: "POST",
        headers: { "Content-Type": "application/zip", ...(ohneSignatur ? { "X-Flux-Ohne-Signatur": "ja" } : {}) },
        body: datei,
      });

      const j = await r.json();
      if (r.ok && j.einspielen) {
        setS(j);
      } else if (
        j.ohneSignatur &&
        window.confirm(
          "Das Paket ist nicht signiert. FLUX kann nicht prüfen, ob es vom FLUX-Projekt stammt. Spiele es nur ein, wenn du es selbst gebaut hast. Trotzdem einspielen?",
        )
      ) {
        return void (await paket(datei, true));
      } else {
        setFehler(j.error ?? "unbekannter Fehler");
      }
    } catch {
      setFehler("Das Hochladen wurde abgebrochen.");
    }

    setBusy(false);
  };

  return { s, busy, fehler, tue, installieren, paket };
}

function Fortschritt({ lauf }: { lauf: UpdateLauf }) {
  const p = lauf.anteil == null ? null : Math.round(lauf.anteil * 100);
  return (
    <div className="up-lauf" role="status">
      <div className="ui-reihe up-text">
        <b>
          {SCHRITT[lauf.schritt]}
          {lauf.version ? `: ${lauf.version}` : ""}
        </b>
        {p != null && <span className="ui-neben">{p} %</span>}
      </div>
      <div
        className={`up-balken${p == null ? " offen" : ""}`}
        role="progressbar"
        aria-label={SCHRITT[lauf.schritt]}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={p ?? undefined}
      >
        <span style={p == null ? undefined : { width: `${p}%` }} />
      </div>
      <p className="ui-neben">
        {lauf.schritt === "umschalten"
          ? "Deine Daten werden gesichert. Die Seite lädt danach von selbst neu."
          : "FLUX läuft so lange normal weiter."}
      </p>
    </div>
  );
}

const Neues = ({ s }: { s: UpdateStand }) =>
  s.notizen ? (
    <details className="qu-mehr">
      <summary>Was ist neu?</summary>
      <div className="up-neues">{notizen(s.notizen)}</div>
    </details>
  ) : null;

// Das Änderungsprotokoll ist einfaches Markdown: Zwischentitel, Aufzählungen, Absätze.
function notizen(t: string) {
  const bloecke: Array<{ art: "titel" | "punkt" | "text"; t: string }> = [];
  for (const z of t.replace(/\r/g, "").split("\n")) {
    const titel = /^(?:#+\s+(.*)|\*\*(.+)\*\*)$/.exec(z.trim());
    const punkt = /^[-*]\s+(.*)$/.exec(z);
    const letzter = bloecke[bloecke.length - 1];
    if (titel) {
      bloecke.push({ art: "titel", t: titel[1] ?? titel[2] });
    } else if (punkt) {
      bloecke.push({ art: "punkt", t: punkt[1] });
    } else if (!z.trim()) {
      bloecke.push({ art: "text", t: "" });
    } else if (letzter && letzter.art !== "titel" && letzter.t) {
      letzter.t += ` ${z.trim()}`;
    } else {
      bloecke.push({ art: "text", t: z.trim() });
    }
  }

  return bloecke
    .filter((b) => b.t)
    .map((b, i) => {
      const x = b.t.replace(/[`*]/g, "");
      if (b.art === "titel") return <h5 key={i}>{x}</h5>;
      if (b.art === "punkt") {
        return (
          <p key={i} className="up-punkt">
            {x}
          </p>
        );
      }

      return <p key={i}>{x}</p>;
    });
}

// Hinweis auf der Gesamtansicht. Erscheint nur, wenn es etwas zu sagen gibt.
export function UpdateBanner({ navigate }: { navigate: (r: string) => void }) {
  const { s, busy, fehler, tue, installieren } = useAktionen();
  if (!s) return null;
  const { lauf, ergebnis, moeglich } = s.einspielen;
  const f = fehler ?? s.einspielen.fehler;
  if (lauf) {
    return (
      <section className="up-banner" aria-label="Update">
        <Fortschritt lauf={lauf} />
      </section>
    );
  }

  if (ergebnis || f) {
    return (
      <section className={`up-banner${!f && ergebnis?.ok ? "" : " warnung"}`} aria-label="Update">
        <p>
          {f ? (
            <>
              <b>Das Update wurde nicht eingespielt.</b> {f}
            </>
          ) : ergebnis!.ok ? (
            <b>FLUX läuft jetzt mit Version {ergebnis!.nach}.</b>
          ) : (
            <>
              <b>Das Update auf {ergebnis!.nach} hat nicht geklappt.</b> FLUX läuft wieder mit {ergebnis!.von}, deine
              Daten sind auf dem Stand vor dem Update. {ergebnis!.grund}
            </>
          )}
        </p>
        <div className="ui-reihe">
          <button
            type="button"
            className="ui-btn"
            disabled={busy}
            onClick={() => tue("api/update/gesehen", { was: "ergebnis" })}
          >
            Verstanden
          </button>
        </div>
      </section>
    );
  }

  if (!s.verfuegbar || s.ausgeblendet) return null;
  return (
    <section className="up-banner" aria-label="Update">
      <p>
        <b>Version {s.neueste} ist da.</b> Installiert ist {s.aktuell}.
        {s.nachts && s.an && moeglich ? ` FLUX spielt sie nachts nach ${s.nachtsUhr} Uhr ein.` : ""}
      </p>
      <Neues s={s} />
      <div className="ui-reihe">
        {moeglich && s.paket ? (
          <button type="button" className="ui-btn haupt" disabled={busy} onClick={installieren}>
            {busy ? "Einen Moment …" : "Jetzt einspielen"}
          </button>
        ) : (
          <button type="button" className="ui-btn haupt" onClick={() => navigate("hilfe-ueber")}>
            So geht das Update
          </button>
        )}
        <button
          type="button"
          className="ui-btn"
          disabled={busy}
          onClick={() => tue("api/update/gesehen", { was: "version" })}
        >
          Ausblenden
        </button>
      </div>
    </section>
  );
}

// Installierte Version, Suche nach Updates und Einspielen.
export function UpdateKarte() {
  const { s, busy, fehler, tue, installieren, paket } = useAktionen();
  const gesucht = useRef(false);
  // Beim Öffnen der Seite gleich nachsehen, außer gerade eben war schon jemand hier.
  useEffect(() => {
    if (!s || gesucht.current) return;
    gesucht.current = true;
    if (!s.einspielen.lauf && !(s.geprueft && Date.now() - Date.parse(s.geprueft) < 60_000)) {
      void tue("api/update/suchen");
    }
  }, [s]);

  if (!s) return null;
  const { lauf, ergebnis, moeglich, hindernis } = s.einspielen;
  const f = fehler ?? s.einspielen.fehler;
  const zeit = s.geprueft && new Date(s.geprueft).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" });
  return (
    <Karte titel="Version und Updates">
      {lauf ? (
        <Fortschritt lauf={lauf} />
      ) : (
        <>
          {ergebnis && !ergebnis.ok && (
            <Hinweisbox art="fehler">
              Das Update auf {ergebnis.nach} hat nicht geklappt. FLUX läuft wieder mit {ergebnis.von}. {ergebnis.grund}
            </Hinweisbox>
          )}
          {f && <Hinweisbox art="fehler">{f}</Hinweisbox>}
          {s.verfuegbar ? (
            <>
              <p>
                <b>Version {s.neueste} ist verfügbar.</b> Installiert ist {s.aktuell}.
              </p>
              <Neues s={s} />
              {moeglich && s.paket && (
                <div className="ui-reihe ui-abstand">
                  <button type="button" className="ui-btn haupt" disabled={busy} onClick={installieren}>
                    {busy ? "Einen Moment …" : "Jetzt einspielen"}
                  </button>
                </div>
              )}
              {moeglich && !s.paket && (
                <p className="ui-neben">
                  Zu dieser Version gibt es noch kein fertiges Paket. Versuche es später noch einmal.
                </p>
              )}
              <p className="ui-neben zg-link">
                Einstellungen und Messdaten bleiben erhalten.{" "}
                <a href={s.url} target="_blank" rel="noopener noreferrer">
                  Version auf GitHub ansehen
                </a>
              </p>
            </>
          ) : (
            <p>
              Installiert ist {s.aktuell}.
              {s.fehler
                ? ""
                : s.neueste
                  ? " Das ist die neueste Version."
                  : s.geprueft
                    ? " Auf GitHub ist noch keine Version veröffentlicht."
                    : ""}
            </p>
          )}
          {s.art === "homeassistant"
            ? s.verfuegbar && (
                <p>
                  In Home Assistant unter <i>Einstellungen, Apps, FLUX</i> auf „Aktualisieren“ tippen. Es kann etwas
                  dauern, bis die Version dort erscheint.
                </p>
              )
            : hindernis === "container" && (
                <>
                  <h4 className="ui-zwischentitel">Aktualisieren mit Docker</h4>
                  <p>
                    Im Ordner mit der <code>docker-compose.yml</code>:
                    <code className="zg-schluessel">docker compose pull && docker compose up -d</code>
                  </p>
                  <p className="ui-neben">Wie das regelmäßig von selbst läuft, steht im Handbuch unter „Docker“.</p>
                </>
              )}
          {hindernis === "starter" && (
            <Hinweisbox>
              Damit du Updates hier einspielen kannst und FLUX nach einem Rechnerneustart von selbst startet, richte es
              einmal dauerhaft ein. Rufe dazu im Ordner von FLUX im Terminal auf:
              <code className="zg-schluessel">bash einrichten.sh</code>
            </Hinweisbox>
          )}
          {hindernis === "passwort" && (
            <Hinweisbox>
              Zum Einspielen von Updates braucht FLUX ein Passwort. Sonst könnte jedes Gerät im Heimnetz ein fremdes
              Programm einspielen. <a href="#/zugriff">Passwort festlegen</a>
            </Hinweisbox>
          )}
          {moeglich && (
            <details className="qu-mehr">
              <summary>Paket von Hand einspielen</summary>
              <p>Wähle die ZIP-Datei einer neueren FLUX-Version. Sie wird vor dem Einspielen geprüft.</p>
              <label className="ui-btn up-datei">
                ZIP-Datei wählen
                <input
                  type="file"
                  accept=".zip,application/zip"
                  disabled={busy}
                  onChange={(e) => {
                    const d = e.target.files?.[0];
                    e.target.value = "";
                    if (d) void paket(d);
                  }}
                />
              </label>
            </details>
          )}
        </>
      )}
      {s.fehler && <Hinweisbox>Die Suche hat nicht geklappt: {s.fehler}. FLUX läuft normal weiter.</Hinweisbox>}
      <div className="ui-reihe ui-abstand">
        <button type="button" className="ui-btn" disabled={busy || !!lauf} onClick={() => tue("api/update/suchen")}>
          {busy ? "Einen Moment …" : "Jetzt suchen"}
        </button>
        {zeit && <span className="ui-neben">Zuletzt geprüft: {zeit}</span>}
      </div>
      <div className="ui-reihe ui-abstand">
        <Schalter
          an={s.an}
          label="Täglich nach Updates suchen"
          disabled={busy}
          onChange={(an) => tue("api/update/einstellung", { an })}
        />
        <span>Täglich nach Updates suchen</span>
      </div>
      {s.art === "direkt" && s.an && (
        <div className="ui-reihe ui-abstand">
          <Schalter
            an={s.nachts}
            label="Updates nachts von selbst einspielen"
            disabled={busy || (!moeglich && !s.nachts)}
            onChange={(nachts) => tue("api/update/einstellung", { nachts })}
          />
          <span>Nachts von selbst einspielen</span>
          {s.nachts && (
            <select
              className="ui-auswahl"
              aria-label="Uhrzeit"
              style={{ width: "auto" }}
              disabled={busy}
              value={s.nachtsUhr}
              onChange={(e) => tue("api/update/einstellung", { nachts: true, uhr: Number(e.target.value) })}
            >
              {[0, 1, 2, 3, 4, 5, 6].map((h) => (
                <option key={h} value={h}>
                  nach {h} Uhr
                </option>
              ))}
            </select>
          )}
        </div>
      )}
      <p className="ui-neben zg-link">
        Dafür fragt FLUX bei GitHub nach der neuesten Version.{" "}
        {s.an && s.nachts
          ? "Eingespielt werden nur signierte Versionen, während des Urlaubsmodus keine. Klappt ein Update nicht, kehrt FLUX zur alten Version zurück und versucht diese Version nicht noch einmal von selbst."
          : "Eingespielt wird erst, wenn du es auslöst."}{" "}
        Eine Nachricht aufs Handy stellst du unter <a href="#/benachrichtigungen">Benachrichtigungen</a> ein.
      </p>
    </Karte>
  );
}
