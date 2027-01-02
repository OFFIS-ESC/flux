// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Hinweis auf eine neue Version und die Karte „Version und Updates“.

import { useEffect, useRef, useState } from "react";
import { Hinweisbox, Karte, Schalter } from "../ui/Bausteine";
import { sende } from "../rahmen/server";
import { updateNeuLaden, useUpdate, type UpdateLauf, type UpdateStand } from "../rahmen/useVersion";

const SCHRITT: Record<UpdateLauf["schritt"], string> = {
  laden: "Paket wird geladen",
  pruefen: "Paket wird geprüft",
  entpacken: "Paket wird entpackt",
  bauen: "Version wird vorbereitet",
  umschalten: "FLUX startet neu",
};

function useAktionen() {
  const [stand, setStand] = useUpdate();
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const tue = async (pfad: string, body: unknown = {}) => {
    setBusy(true);
    setFehler(null);
    const ergebnis = await sende(pfad, body);
    if (ergebnis.ok && ergebnis.einspielen) {
      setStand(ergebnis as UpdateStand);
    } else {
      setFehler(ergebnis.error ?? "unbekannter Fehler");
      void updateNeuLaden();
    }

    setBusy(false);
  };

  const installieren = () => {
    if (
      stand &&
      window.confirm(
        `Version ${stand.neueste} jetzt einspielen? FLUX sichert vorher deine Daten und ist etwa eine Minute nicht erreichbar. In dieser Zeit laufen keine Regeln.`,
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
      const antwort = await fetch("api/update/paket", {
        method: "POST",
        headers: { "Content-Type": "application/zip", ...(ohneSignatur ? { "X-Flux-Ohne-Signatur": "ja" } : {}) },
        body: datei,
      });

      const daten = await antwort.json();
      if (antwort.ok && daten.einspielen) {
        setStand(daten);
      } else if (
        daten.ohneSignatur &&
        window.confirm(
          "Das Paket ist nicht signiert. FLUX kann nicht prüfen, ob es vom FLUX-Projekt stammt. Spiele es nur ein, wenn du es selbst gebaut hast. Trotzdem einspielen?",
        )
      ) {
        return void (await paket(datei, true));
      } else {
        setFehler(daten.error ?? "unbekannter Fehler");
      }
    } catch {
      setFehler("Das Hochladen wurde abgebrochen.");
    }

    setBusy(false);
  };

  return { s: stand, busy, fehler, tue, installieren, paket };
}

function Fortschritt({ lauf }: { lauf: UpdateLauf }) {
  const prozent = lauf.anteil == null ? null : Math.round(lauf.anteil * 100);
  return (
    <div className="up-lauf" role="status">
      <div className="ui-reihe up-text">
        <b>
          {SCHRITT[lauf.schritt]}
          {lauf.version ? `: ${lauf.version}` : ""}
        </b>
        {prozent != null && <span className="ui-neben">{prozent} %</span>}
      </div>
      <div
        className={`up-balken${prozent == null ? " offen" : ""}`}
        role="progressbar"
        aria-label={SCHRITT[lauf.schritt]}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={prozent ?? undefined}
      >
        <span style={prozent == null ? undefined : { width: `${prozent}%` }} />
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
function notizen(text: string) {
  const bloecke: Array<{ art: "titel" | "punkt" | "text"; t: string }> = [];
  for (const zeile of text.replace(/\r/g, "").split("\n")) {
    const titel = /^(?:#+\s+(.*)|\*\*(.+)\*\*)$/.exec(zeile.trim());
    const punkt = /^[-*]\s+(.*)$/.exec(zeile);
    const letzter = bloecke[bloecke.length - 1];
    if (titel) {
      bloecke.push({ art: "titel", t: titel[1] ?? titel[2] });
    } else if (punkt) {
      bloecke.push({ art: "punkt", t: punkt[1] });
    } else if (!zeile.trim()) {
      bloecke.push({ art: "text", t: "" });
    } else if (letzter && letzter.art !== "titel" && letzter.t) {
      letzter.t += ` ${zeile.trim()}`;
    } else {
      bloecke.push({ art: "text", t: zeile.trim() });
    }
  }

  return bloecke
    .filter((b) => b.t)
    .map((block, i) => {
      const reinerText = block.t.replace(/[`*]/g, "");
      if (block.art === "titel") return <h5 key={i}>{reinerText}</h5>;
      if (block.art === "punkt") {
        return (
          <p key={i} className="up-punkt">
            {reinerText}
          </p>
        );
      }

      return <p key={i}>{reinerText}</p>;
    });
}

// Hinweis auf der Gesamtansicht. Erscheint nur, wenn es etwas zu sagen gibt.
export function UpdateBanner({ navigate }: { navigate: (r: string) => void }) {
  const { s: stand, busy, fehler, tue, installieren } = useAktionen();
  if (!stand) return null;
  const { lauf, ergebnis, moeglich } = stand.einspielen;
  const meldungstext = fehler ?? stand.einspielen.fehler;
  if (lauf) {
    return (
      <section className="up-banner" aria-label="Update">
        <Fortschritt lauf={lauf} />
      </section>
    );
  }

  if (ergebnis || meldungstext) {
    return (
      <section className={`up-banner${!meldungstext && ergebnis?.ok ? "" : " warnung"}`} aria-label="Update">
        <p>
          {meldungstext ? (
            <>
              <b>Das Update wurde nicht eingespielt.</b> {meldungstext}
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

  if (!stand.verfuegbar || stand.ausgeblendet) return null;
  return (
    <section className="up-banner" aria-label="Update">
      <p>
        <b>Version {stand.neueste} ist da.</b> Installiert ist {stand.aktuell}.
        {stand.nachts && stand.an && moeglich ? ` FLUX spielt sie nachts nach ${stand.nachtsUhr} Uhr ein.` : ""}
      </p>
      <Neues s={stand} />
      <div className="ui-reihe">
        {moeglich && stand.paket ? (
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
  const { s: stand, busy, fehler, tue, installieren, paket } = useAktionen();
  const gesucht = useRef(false);
  // Beim Öffnen der Seite gleich nachsehen, außer gerade eben war schon jemand hier.
  useEffect(() => {
    if (!stand || gesucht.current) return;
    gesucht.current = true;
    if (!stand.einspielen.lauf && !(stand.geprueft && Date.now() - Date.parse(stand.geprueft) < 60_000)) {
      void tue("api/update/suchen");
    }
    // oxlint-disable-next-line react/exhaustive-deps -- sucht einmal, sobald der Stand da ist
  }, [stand]);

  if (!stand) return null;
  const { lauf, ergebnis, moeglich, hindernis } = stand.einspielen;
  const meldungstext = fehler ?? stand.einspielen.fehler;
  const zeit =
    stand.geprueft && new Date(stand.geprueft).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" });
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
          {meldungstext && <Hinweisbox art="fehler">{meldungstext}</Hinweisbox>}
          {stand.verfuegbar ? (
            <>
              <p>
                <b>Version {stand.neueste} ist verfügbar.</b> Installiert ist {stand.aktuell}.
              </p>
              <Neues s={stand} />
              {moeglich && stand.paket && (
                <div className="ui-reihe ui-abstand">
                  <button type="button" className="ui-btn haupt" disabled={busy} onClick={installieren}>
                    {busy ? "Einen Moment …" : "Jetzt einspielen"}
                  </button>
                </div>
              )}
              {moeglich && !stand.paket && (
                <p className="ui-neben">
                  Zu dieser Version gibt es noch kein fertiges Paket. Versuche es später noch einmal.
                </p>
              )}
              <p className="ui-neben zg-link">
                Einstellungen und Messdaten bleiben erhalten.{" "}
                <a href={stand.url} target="_blank" rel="noopener noreferrer">
                  Version auf GitHub ansehen
                </a>
              </p>
            </>
          ) : (
            <p>
              Installiert ist {stand.aktuell}.
              {stand.fehler
                ? ""
                : stand.neueste
                  ? " Das ist die neueste Version."
                  : stand.geprueft
                    ? " Auf GitHub ist noch keine Version veröffentlicht."
                    : ""}
            </p>
          )}
          {stand.art === "homeassistant"
            ? stand.verfuegbar && (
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
      {stand.fehler && <Hinweisbox>Die Suche hat nicht geklappt: {stand.fehler}. FLUX läuft normal weiter.</Hinweisbox>}
      <div className="ui-reihe ui-abstand">
        <button type="button" className="ui-btn" disabled={busy || !!lauf} onClick={() => tue("api/update/suchen")}>
          {busy ? "Einen Moment …" : "Jetzt suchen"}
        </button>
        {zeit && <span className="ui-neben">Zuletzt geprüft: {zeit}</span>}
      </div>
      <div className="ui-reihe ui-abstand">
        <Schalter
          aktiv={stand.an}
          label="Täglich nach Updates suchen"
          disabled={busy}
          onChange={(an) => tue("api/update/einstellung", { an })}
        />
        <span>Täglich nach Updates suchen</span>
      </div>
      {stand.art === "direkt" && stand.an && (
        <div className="ui-reihe ui-abstand">
          <Schalter
            aktiv={stand.nachts}
            label="Updates nachts von selbst einspielen"
            disabled={busy || (!moeglich && !stand.nachts)}
            onChange={(nachts) => tue("api/update/einstellung", { nachts })}
          />
          <span>Nachts von selbst einspielen</span>
          {stand.nachts && (
            <select
              className="ui-auswahl"
              aria-label="Uhrzeit"
              style={{ width: "auto" }}
              disabled={busy}
              value={stand.nachtsUhr}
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
        {stand.an && stand.nachts
          ? "Eingespielt werden nur signierte Versionen, während des Urlaubsmodus keine. Klappt ein Update nicht, kehrt FLUX zur alten Version zurück und versucht diese Version nicht noch einmal von selbst."
          : "Eingespielt wird erst, wenn du es auslöst."}{" "}
        Eine Nachricht aufs Handy stellst du unter <a href="#/benachrichtigungen">Benachrichtigungen</a> ein.
      </p>
    </Karte>
  );
}
