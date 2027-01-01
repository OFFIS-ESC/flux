// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Zugangskontrolle“: Codes und Karten, und was sie auslösen.

import { useCallback, useEffect, useState } from "react";
import { Aktionen } from "./RegelEditor";
import { useRegelDaten } from "./regelModell";
import { Hinweisbox, Karte, Klappzeile, Meldung, Schalter, Seite, Werteliste, type Rueckmeldung } from "./ui/Bausteine";
import { DatumFeld, Formular, Mehrfach, TextFeld, WahlFeld, ZahlFeld } from "./ui/Formular";
import { sende } from "./wpSteuerung";
import { useMqttSchutz } from "./MqttSchutz";

type Art = "card" | "pin" | "kombi";

interface Eintrag {
  id: string;
  art: Art;
  wert: string;
  pinWert?: string;
  kombiTimeoutSek?: number;
  name: string;
  aktiv: boolean;
  wochentage?: number[];
  vonUhr?: string;
  bisUhr?: string;
  ablauf?: string;
  aktionen: any[];
  ausloeseRegeln?: string[];
}

interface Ereignis {
  id: number;
  ts: string;
  art: string;
  wert: string;
  bits: number | null;
  ergebnis: string | null;
  name: string | null;
}

interface Leser {
  sourceId: string;
  label: string;
  online: boolean | null;
  uptimeS?: number | null;
  topicBasis?: string;
  nachrichtenEmpfangen?: boolean;
  letztesEreignis?: { art: string; ts: string };
  gesperrtBis?: number | null;
  mqtt?: {
    extern: boolean;
    verbunden: boolean;
    offlineSeitMs?: number | null;
    fehler?: string | null;
    brokerLaeuft?: boolean;
    clients?: number;
    clientListe?: Array<{ id: string; seitMs: number }>;
  };
}

const ART: Array<[Art, string]> = [
  ["card", "Karte oder Anhänger"],
  ["pin", "PIN"],
  ["kombi", "Karte und PIN"],
];

const TAGE = [
  { v: 1, l: "Mo" },
  { v: 2, l: "Di" },
  { v: 3, l: "Mi" },
  { v: 4, l: "Do" },
  { v: 5, l: "Fr" },
  { v: 6, l: "Sa" },
  { v: 0, l: "So" },
];

const ERGEBNIS: Record<string, string> = {
  ok: "Zutritt",
  denied: "abgewiesen",
  granted: "Zutritt",
  gesperrt: "Tastenfeld gesperrt",
  abgelaufen: "gilt gerade nicht",
  "kombi-zeit": "PIN zu spät",
  "pin-erwartet": "wartet auf PIN",
};

const zeit = (s: string) => {
  const d = new Date(s);
  return isNaN(d.getTime())
    ? s
    : d.toLocaleString("de-DE", {
        day: "numeric",
        month: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
};

const dauer = (s: number) => {
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min`;
  if (s < 172800) return `${Math.floor(s / 3600)} h`;
  return `${Math.floor(s / 86400)} Tagen`;
};

// Ältere Einträge führten auszulösende Regeln getrennt. Sie erscheinen hier als
// Aktion „Regel ausführen" und werden beim nächsten Speichern so übernommen.
const angepasst = (l: Eintrag[]): Eintrag[] =>
  l.map((e) =>
    e.ausloeseRegeln?.length
      ? {
          ...e,
          aktionen: [...(e.aktionen ?? []), ...e.ausloeseRegeln.map((ruleId) => ({ type: "rule", ruleId }))],
          ausloeseRegeln: undefined,
        }
      : e,
  );

const gilt = (e: Eintrag) => {
  const t = e.wochentage;
  const teile = [
    !t || t.length === 7
      ? ""
      : t.length === 0
        ? "kein Tag gewählt"
        : TAGE.filter((x) => t.includes(x.v))
            .map((x) => x.l)
            .join(", "),
    e.vonUhr || e.bisUhr ? `${e.vonUhr ?? "0:00"} bis ${e.bisUhr ?? "24:00"} Uhr` : "",
    e.ablauf ? `bis ${new Date(`${e.ablauf}T12:00:00`).toLocaleDateString("de-DE")}` : "",
  ].filter(Boolean);

  return teile.length ? teile.join(", ") : "immer gültig";
};

export function ZugangskontrollePage() {
  const [gespeichert, setGespeichert] = useState<Eintrag[] | null>(null);
  const [entwurf, setEntwurf] = useState<Eintrag[] | null>(null); // null = nichts geändert
  const [neu, setNeu] = useState<string | null>(null);
  const [regeln, setRegeln] = useState<Array<[string, string]>>([]);
  const [log, setLog] = useState<Ereignis[] | null>(null);
  const [leser, setLeser] = useState<Leser[]>([]);
  const [zeigen, setZeigen] = useState(false);
  const [mehr, setMehr] = useState(25);
  const [ladefehler, setLadefehler] = useState(false);
  const [busy, setBusy] = useState(false);
  const [m, setM] = useState<Rueckmeldung | null>(null);
  const zu = useCallback(() => setM(null), []);

  useEffect(() => {
    fetch("api/access/entries")
      .then((r) => r.json())
      .then((j) => {
        if (!j.ok) throw new Error();
        setGespeichert(angepasst(j.entries ?? []));
      })
      .catch(() => setLadefehler(true));

    fetch("api/rules")
      .then((r) => r.json())
      .then((j) =>
        setRegeln((Array.isArray(j) ? j : (j.rules ?? [])).map((r: any) => [r.id, r.name] as [string, string])),
      )
      .catch(() => {});

    const lade = () => {
      fetch("api/access/log?limit=200")
        .then((r) => r.json())
        .then((j) => setLog(j.eintraege ?? []))
        .catch(() => setLog((p) => p ?? []));
      fetch("api/access/status")
        .then((r) => r.json())
        .then((j) => setLeser(j.reader ?? []))
        .catch(() => {});
    };

    lade();
    const t = setInterval(lade, 3000);
    return () => clearInterval(t);
  }, []);

  const liste = entwurf ?? gespeichert ?? [];
  const setze = (id: string, p: Partial<Eintrag>) => setEntwurf(liste.map((e) => (e.id === id ? { ...e, ...p } : e)));
  const anlegen = (p: Partial<Eintrag>) => {
    const id = String(Date.now());
    setNeu(id);
    setEntwurf([...liste, { id, art: "card", wert: "", name: "", aktiv: true, aktionen: [], ...p }]);
  };

  const schreibe = async (l: Eintrag[], text: string) => {
    setBusy(true);
    const r = await sende("api/access/entries", {
      entries: l.map((e) => (e.wochentage?.length === 7 ? { ...e, wochentage: undefined } : e)),
    });
    if (r.ok) {
      setGespeichert(angepasst(r.entries ?? l));
      setEntwurf(null);
    }
    setM(r.ok ? { ok: true, text } : { ok: false, text: `Nicht gespeichert: ${r.error}` });
    setBusy(false);
  };

  const speichern = () => {
    // Eine leere Tagesliste bedeutet für den Server „jeden Tag gültig". Deshalb nie leer speichern.
    const ohneTag = liste.find((e) => e.wochentage?.length === 0);
    const ohneWert = liste.find((e) => e.aktiv && (!e.wert.trim() || (e.art === "kombi" && !e.pinWert?.trim())));
    if (ohneTag) {
      return setM({
        ok: false,
        text: `Bei „${ohneTag.name || "ohne Name"}“ ist kein Wochentag gewählt. Zum Sperren schalte den Eintrag aus.`,
      });
    }

    if (ohneWert) {
      return setM({ ok: false, text: `Bei „${ohneWert.name || "ohne Name"}“ fehlt die Kartennummer oder PIN.` });
    }
    schreibe(liste, "Berechtigungen gespeichert.");
  };

  const daten = useRegelDaten(regeln);
  const [schutz] = useMqttSchutz(30_000);
  const geheim = (art: string, w: string) => (art !== "card" && !zeigen ? "••••" : w);

  return (
    <Seite
      titel="Zugangskontrolle"
      info={
        <>
          <p>
            Hier legst du fest, welche Karten und PINs gelten und was sie auslösen. Der Leser bestätigt gültige Eingaben
            mit Licht und Ton, alle anderen weist er ab. Nach fünf falschen Eingaben in Folge nimmt das Tastenfeld für
            einige Minuten keine PIN mehr an.
          </p>
          <p>
            Eine neue Karte trägst du am einfachsten so ein: an den Leser halten und unten im Protokoll „Übernehmen“
            wählen.
          </p>
          <p>
            Bei falschen Eingaben kann FLUX dich aufs Handy benachrichtigen. Wähle dazu in{" "}
            <a href="#/profil">deinem Profil</a> im Kanal „Zugangskontrolle“ die Meldung „Falsche PIN oder unbekannte
            Karte“.
          </p>
        </>
      }
    >
      {schutz?.stufe === "aus" && leser.some((r) => r.mqtt && !r.mqtt.extern) && (
        <Hinweisbox art="fehler">
          Die Verbindung zum Leser ist nicht geschützt. Wer im Heimnetz ist, kann Karten und PINs mitlesen und damit
          womöglich die Tür öffnen. <a href="#/zugriff">Jetzt schützen</a>
        </Hinweisbox>
      )}
      {leser
        .filter((r) => r.gesperrtBis)
        .map((r) => (
          <Hinweisbox key={r.sourceId} art="fehler">
            Zu viele falsche Eingaben an „{r.label}“. PINs gelten dort bis{" "}
            {new Date(r.gesperrtBis!).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })} Uhr nicht,
            Karten öffnen weiter.{" "}
            <button
              type="button"
              className="ui-btn"
              onClick={async () => {
                const x = await sende("api/access/entsperren", { sourceId: r.sourceId });
                if (x.ok) setLeser((l) => l.map((y) => (y.sourceId === r.sourceId ? { ...y, gesperrtBis: null } : y)));
                setM(
                  x.ok ? { ok: true, text: "Sperre aufgehoben." } : { ok: false, text: `Nicht aufgehoben: ${x.error}` },
                );
              }}
            >
              Sperre aufheben
            </button>
          </Hinweisbox>
        ))}
      {leser.length > 0 && (
        <Karte titel="Leser">
          {leser.map((r) => {
            const q = r.mqtt;
            return (
              <Klappzeile
                key={r.sourceId}
                punkt={r.online ? "#3d9142" : r.online === false ? "#c62f26" : "#a9b6ae"}
                name={r.label}
                neben={r.letztesEreignis ? `zuletzt benutzt ${zeit(r.letztesEreignis.ts)}` : undefined}
                wert={r.online ? "bereit" : r.online === false ? "nicht erreichbar" : "unbekannt"}
              >
                {q?.extern && !q.verbunden && (
                  <Hinweisbox art="fehler">
                    Keine Verbindung zum externen MQTT-Broker
                    {q.offlineSeitMs != null && `, seit ${dauer(q.offlineSeitMs / 1000)}`}. FLUX versucht es weiter.
                    {q.fehler && ` Letzter Fehler: ${q.fehler}`}
                  </Hinweisbox>
                )}
                {q && !q.extern && q.brokerLaeuft && !q.clients && (
                  <Hinweisbox>
                    Am eingebauten MQTT-Broker ist kein Gerät angemeldet. Prüfe, ob der Leser diesen Rechner und Port
                    1883 verwendet.
                  </Hinweisbox>
                )}
                {r.nachrichtenEmpfangen === false && (
                  <Hinweisbox>
                    Vom Leser kam noch keine Nachricht. Erwartet werden {r.topicBasis}/status, /card und /pin.
                  </Hinweisbox>
                )}
                <Werteliste
                  zeilen={[
                    r.uptimeS != null && r.online === true && ["In Betrieb seit", dauer(r.uptimeS)],
                    q && [
                      "MQTT-Broker",
                      q.extern
                        ? `extern, ${q.verbunden ? "verbunden" : "getrennt"}`
                        : q.brokerLaeuft
                          ? `eingebaut, ${q.clients ?? 0} Geräte`
                          : "aus",
                    ],
                    ...(q?.clientListe ?? []).map((c): [string, string] => [c.id, `seit ${dauer(c.seitMs / 1000)}`]),
                  ]}
                />
              </Klappzeile>
            );
          })}
        </Karte>
      )}
      <Karte
        titel="Berechtigungen"
        rechts={
          <button type="button" className="ui-btn" disabled={!gespeichert} onClick={() => anlegen({})}>
            Neuer Eintrag
          </button>
        }
      >
        {ladefehler ? (
          <Hinweisbox art="fehler">
            Die Berechtigungen konnten nicht geladen werden. Bitte lade die Seite neu.
          </Hinweisbox>
        ) : !gespeichert ? (
          <div className="ui-leer">Wird geladen …</div>
        ) : liste.length === 0 ? (
          <div className="ui-leer">Es gibt noch keine Berechtigungen.</div>
        ) : (
          liste.map((e) => (
            <Klappzeile
              key={e.id}
              auf={e.id === neu && "hin"}
              name={e.name || "ohne Name"}
              neben={`${ART.find(([v]) => v === e.art)?.[1]}, ${gilt(e)}`}
              ruht={!e.aktiv}
              rechts={
                <Schalter
                  an={e.aktiv}
                  label={`${e.name || "Eintrag"} gültig`}
                  onChange={(aktiv) => setze(e.id, { aktiv })}
                />
              }
            >
              <Formular>
                <TextFeld
                  label="Name"
                  wert={e.name}
                  platzhalter="z. B. Schlüsselanhänger"
                  onChange={(name) => setze(e.id, { name })}
                />
                <WahlFeld label="Art" wert={e.art} optionen={ART} onChange={(art) => setze(e.id, { art })} />
                <TextFeld
                  label={e.art === "pin" ? "PIN" : "Kartennummer"}
                  wert={e.wert}
                  verdeckt={e.art === "pin" && !zeigen}
                  onChange={(wert) => setze(e.id, { wert: wert.trim() })}
                />
                {e.art === "kombi" && (
                  <>
                    <TextFeld
                      label="danach PIN"
                      wert={e.pinWert ?? ""}
                      verdeckt={!zeigen}
                      onChange={(v) => setze(e.id, { pinWert: v.trim() })}
                    />
                    <ZahlFeld
                      label="Zeit für die PIN"
                      einheit="s"
                      min={2}
                      max={60}
                      wert={e.kombiTimeoutSek ?? 8}
                      onChange={(v) => {
                        if (v !== "") setze(e.id, { kombiTimeoutSek: v });
                      }}
                    />
                  </>
                )}
              </Formular>
              <div className="ui-zwischen">Gültig an</div>
              <Mehrfach
                label="Wochentage"
                optionen={TAGE}
                an={(t) => !e.wochentage || e.wochentage.includes(t)}
                onToggle={(t) => {
                  const c = e.wochentage ?? TAGE.map((x) => x.v);
                  setze(e.id, { wochentage: c.includes(t) ? c.filter((x) => x !== t) : [...c, t] });
                }}
              />
              <div style={{ marginTop: 10 }}>
                <Formular eng>
                  <DatumFeld
                    art="time"
                    label="von"
                    wert={e.vonUhr}
                    onChange={(v) => setze(e.id, { vonUhr: v || undefined })}
                  />
                  <DatumFeld
                    art="time"
                    label="bis"
                    wert={e.bisUhr}
                    onChange={(v) => setze(e.id, { bisUhr: v || undefined })}
                  />
                  <DatumFeld
                    label="letzter Tag"
                    wert={e.ablauf}
                    onChange={(v) => setze(e.id, { ablauf: v || undefined })}
                  />
                </Formular>
              </div>
              <div className="ui-zwischen">Bei gültigem Zutritt</div>
              <Aktionen
                l={e.aktionen ?? []}
                d={daten}
                phase="on"
                ohne={["timer"]}
                leer="Noch keine Aktion. Der Zutritt wird nur protokolliert."
                onChange={(aktionen) => setze(e.id, { aktionen })}
              />
              <button
                type="button"
                className="ui-btn gefahr"
                style={{ marginTop: 12 }}
                onClick={() => setEntwurf(liste.filter((x) => x.id !== e.id))}
              >
                Eintrag löschen
              </button>
            </Klappzeile>
          ))
        )}
        {entwurf && (
          <div className="wp-speichern">
            <span>Es gibt nicht gespeicherte Änderungen.</span>
            <button type="button" className="ui-btn haupt" disabled={busy} onClick={speichern}>
              Speichern
            </button>
            <button type="button" className="ui-btn" disabled={busy} onClick={() => setEntwurf(null)}>
              Verwerfen
            </button>
          </div>
        )}
      </Karte>
      <Karte
        titel="Protokoll"
        rechts={
          <button type="button" className="ui-btn" aria-pressed={zeigen} onClick={() => setZeigen(!zeigen)}>
            {zeigen ? "PINs verbergen" : "PINs zeigen"}
          </button>
        }
      >
        {!log ? (
          <div className="ui-leer">Wird geladen …</div>
        ) : log.length === 0 ? (
          <div className="ui-leer">Bisher wurde keine Karte gelesen und keine PIN eingegeben.</div>
        ) : (
          <>
            {log.slice(0, mehr).map((e) => {
              const art = e.art === "pin" ? "pin" : "card";
              const bekannt = liste.some((x) => x.wert === e.wert || x.pinWert === e.wert);
              const erg = e.ergebnis ? (ERGEBNIS[e.ergebnis] ?? e.ergebnis) : null;
              return (
                <Klappzeile
                  key={e.id}
                  punkt={e.ergebnis === "ok" ? "#3d9142" : "#a9b6ae"}
                  name={e.name || (bekannt ? "bekannt" : "unbekannt")}
                  neben={`${zeit(e.ts)}, ${art === "pin" ? "PIN" : "Karte"} ${geheim(art, e.wert)}${e.bits ? `, ${e.bits} Bit` : ""}${!bekannt && erg && erg !== "unbekannt" ? `, ${erg}` : ""}`}
                  wert={bekannt ? (erg ?? undefined) : undefined}
                  rechts={
                    !bekannt && gespeichert ? (
                      <button
                        type="button"
                        className="ui-btn"
                        onClick={() => {
                          anlegen({ art, wert: e.wert });
                          setM({
                            ok: true,
                            text: "Als neue Berechtigung angelegt. Bitte Name und Aktionen ergänzen und speichern.",
                          });
                        }}
                      >
                        Übernehmen
                      </button>
                    ) : undefined
                  }
                />
              );
            })}
            {log.length > mehr && (
              <button type="button" className="ui-btn" style={{ marginTop: 10 }} onClick={() => setMehr(mehr + 50)}>
                Ältere anzeigen
              </button>
            )}
          </>
        )}
      </Karte>
      <Meldung m={m} onZu={zu} />
    </Seite>
  );
}
