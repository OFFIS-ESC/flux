// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Anmeldung der Geräte am eingebauten MQTT-Broker, Teil der Seite „Nutzer & Zugriff“.

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Hinweisbox, Karte, type Rueckmeldung } from "./ui/Bausteine";
import { Formular, TextFeld, WahlFeld } from "./ui/Formular";
import { sende } from "./wpSteuerung";

type Stufe = "aus" | "zugang" | "alle";

interface Zugang {
  id: string;
  name: string;
  benutzer: string;
  leser: boolean;
  verbunden: number;
}

interface Geraet {
  ip: string;
  id: string;
  name: string | null;
  grund: "ok" | "ohne" | "falsch";
  abgelehnt: boolean;
  themen: string[];
  leser: boolean;
  verbunden: boolean;
}

export interface MqttSchutzStand {
  stufe: Stufe;
  leserDa: boolean;
  zugaenge: Zugang[];
  geraete: Geraet[];
}

// Zustand des Brokers laden und aktuell halten. Die zweite Angabe lädt sofort neu.
export function useMqttSchutz(alleMs = 5000): [MqttSchutzStand | null, () => void] {
  const [d, setD] = useState<MqttSchutzStand | null>(null);
  const lade = useCallback(() => {
    fetch("api/mqtt/schutz")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j?.stufe) setD(j);
      })
      .catch(() => {
        /* der Ausfall wird schon angezeigt */
      });
  }, []);

  useEffect(() => {
    lade();
    const t = setInterval(lade, alleMs);
    return () => clearInterval(t);
  }, [lade, alleMs]);

  return [d, lade];
}

const STUFEN: Record<Stufe, [string, string]> = {
  aus: ["Aus", "Jedes Gerät im Heimnetz darf senden und mitlesen."],
  zugang: [
    "Nur RFID-Leser",
    "Karten und PINs nimmt FLUX nur vom angemeldeten Leser an, und niemand sonst kann sie mitlesen. Alle anderen Geräte laufen unverändert weiter.",
  ],
  alle: ["Alle Geräte", "Jedes Gerät braucht einen Zugang, alle anderen werden getrennt."],
};

const wer = (g: Geraet) => g.name ?? (g.id || "unbekanntes Gerät");

export function MqttSchutz({ melde, passwort }: { melde: (m: Rueckmeldung) => void; passwort: boolean }) {
  const [d, lade] = useMqttSchutz();
  const [name, setName] = useState("");
  const [art, setArt] = useState<"geraet" | "leser">("geraet");
  const [busy, setBusy] = useState(false);
  const [frisch, setFrisch] = useState<{ name: string; benutzer: string; passwort: string } | null>(null);
  if (!d) return null;
  const tue = async (pfad: string, body: unknown, gut: string, method = "POST") => {
    setBusy(true);
    const r = await sende(`api/mqtt/schutz${pfad}`, body, method);
    setBusy(false);
    melde(r.ok ? { ok: true, text: gut } : { ok: false, text: r.error });
    lade();
    return r;
  };

  const anlegen = async (e: FormEvent) => {
    e.preventDefault();
    const n = name.trim();
    const r = await tue("/zugang", { name: n, leser: art === "leser" }, "Zugang angelegt.");
    if (r.ok) {
      setFrisch({ name: n, benutzer: r.benutzer, passwort: r.passwort });
      setName("");
    }
  };

  const fehlen = d.geraete.filter((g) => g.verbunden && g.grund !== "ok");
  const leserOhne = fehlen.filter((g) => g.leser);
  const keinLeser = d.leserDa && !d.zugaenge.some((z) => z.leser && z.verbunden);
  const waehle = (s: Stufe) => {
    const betroffen = s === "alle" ? fehlen : s === "zugang" ? leserOhne : [];
    const text =
      s === "aus"
        ? "Danach kann wieder jedes Gerät im Heimnetz senden und mitlesen, auch Karten und PINs. Schutz ausschalten?"
        : [
            betroffen.length
              ? `Noch ohne gültigen Zugang: ${betroffen.map(wer).join(", ")}. ${s === "alle" ? "Diese Geräte werden getrennt." : "Dieser Leser öffnet dann nicht mehr."}`
              : keinLeser
                ? "Es ist kein RFID-Leser mit Zugang verbunden. Ohne ihn öffnet er nicht mehr."
                : "",
            betroffen.length || keinLeser ? "Trotzdem einschalten?" : "",
          ]
            .filter(Boolean)
            .join(" ");

    if (!text || window.confirm(text)) {
      void tue("", { stufe: s }, s === "aus" ? "Schutz ausgeschaltet." : "Schutz eingeschaltet.");
    }
  };

  return (
    <Karte
      titel="Geräte am MQTT-Broker"
      rechts={
        <span className={`ui-marke${d.stufe === "aus" ? "" : " an"}`}>
          {d.stufe === "aus" ? "Schutz aus" : STUFEN[d.stufe][0]}
        </span>
      }
      info={
        <>
          <p>
            Manche Geräte senden ihre Werte per MQTT direkt an FLUX, zum Beispiel RFID-Leser, Lüftung, Klimaanlagen oder
            HeishaMon. Das Passwort von FLUX gilt für sie nicht, sie bekommen hier eigene Zugänge.
          </p>
          <p>
            So stellst du um: Zugang anlegen, Benutzer und Passwort im Gerät eintragen, unten nachsehen, ob es
            angemeldet ist, dann den Schutz einschalten.
          </p>
        </>
      }
    >
      {d.stufe === "aus" && d.leserDa && (
        <Hinweisbox art="fehler">
          Der RFID-Leser ist nicht geschützt. Wer im Heimnetz ist, kann Karten und PINs mitlesen und damit womöglich die
          Tür öffnen.
        </Hinweisbox>
      )}
      {!passwort && (
        <Hinweisbox>
          Lege oben zuerst ein Passwort für FLUX fest. Ohne kann jeder im Heimnetz auch hier Zugänge anlegen.
        </Hinweisbox>
      )}
      {(Object.keys(STUFEN) as Stufe[])
        .filter((s) => s !== "zugang" || d.leserDa || d.stufe === s)
        .map((s) => (
          <label key={s} className="ui-wahlzeile ha-zeile" style={{ justifyContent: "flex-start", cursor: "pointer" }}>
            <input type="radio" name="mqttstufe" checked={d.stufe === s} disabled={busy} onChange={() => waehle(s)} />
            <span>
              <b>{STUFEN[s][0]}</b>
              <span className="ui-neben" style={{ display: "block" }}>
                {STUFEN[s][1]}
              </span>
            </span>
          </label>
        ))}
      <h4 className="ui-zwischentitel">Zugänge</h4>
      {frisch && (
        <Hinweisbox>
          Trage das jetzt im Gerät „{frisch.name}“ ein, FLUX zeigt das Passwort nicht noch einmal:
          <code className="zg-schluessel">
            Benutzer: {frisch.benutzer}
            <br />
            Passwort: {frisch.passwort}
          </code>
          <button type="button" className="ui-btn" onClick={() => setFrisch(null)}>
            Eingetragen
          </button>
        </Hinweisbox>
      )}
      {d.zugaenge.map((z) => (
        <div key={z.id} className="ui-wahlzeile">
          <div>
            <b>{z.name}</b>
            <div className="ui-neben">
              {z.benutzer}
              {z.leser && ", RFID-Leser"}, {z.verbunden ? "verbunden" : "nicht verbunden"}
            </div>
          </div>
          <div className="ui-reihe">
            <button
              type="button"
              className="ui-btn"
              disabled={busy}
              onClick={async () => {
                if (!window.confirm(`Neues Passwort für „${z.name}“? Das bisherige gilt dann nicht mehr.`)) return;
                const r = await tue(`/zugang/${z.id}/passwort`, {}, "Neues Passwort erzeugt.");
                if (r.ok) setFrisch({ name: z.name, benutzer: r.benutzer, passwort: r.passwort });
              }}
            >
              Neues Passwort
            </button>
            <button
              type="button"
              className="ui-btn gefahr"
              disabled={busy}
              onClick={() => {
                if (window.confirm(`Zugang „${z.name}“ löschen?`)) {
                  void tue(`/zugang/${z.id}`, undefined, "Zugang gelöscht.", "DELETE");
                }
              }}
            >
              Löschen
            </button>
          </div>
        </div>
      ))}
      <form className="zg-formular ui-abstand" onSubmit={anlegen}>
        <Formular>
          <TextFeld label="Name" wert={name} onChange={setName} platzhalter="z. B. Leser Haustür" />
          <WahlFeld
            label="Art"
            wert={art}
            optionen={[
              ["geraet", "Gerät"],
              ["leser", "RFID-Leser"],
            ]}
            onChange={(v) => setArt(v as typeof art)}
          />
        </Formular>
        <div className="ui-reihe ui-abstand">
          <button type="submit" className="ui-btn" disabled={busy || !name.trim()}>
            Zugang anlegen
          </button>
        </div>
      </form>
      <h4 className="ui-zwischentitel">Gesehene Geräte</h4>
      {d.geraete.map((g) => (
        <div key={`${g.ip}|${g.name}`} className="ui-wahlzeile">
          <div>
            <b>{wer(g)}</b>
            <div className="ui-neben">
              {[g.ip, g.themen.join(", "), g.verbunden ? "" : "nicht verbunden"].filter(Boolean).join(" · ")}
            </div>
          </div>
          <span className={`ui-marke${g.grund === "ok" ? " an" : ""}`}>
            {g.abgelehnt
              ? "abgewiesen"
              : g.grund === "ok"
                ? "angemeldet"
                : g.grund === "falsch"
                  ? "falsches Passwort"
                  : "ohne Anmeldung"}
          </span>
        </div>
      ))}
      {!d.geraete.length && <div className="ui-leer">Seit dem Start von FLUX hat sich kein Gerät verbunden.</div>}
    </Karte>
  );
}
